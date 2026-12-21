import { LiveServerMessage, Modality, StartSensitivity } from '@google/genai';
import WebSocket from 'ws';
import { LiveAudioTimelineRecorder } from './audioRecorder.ts';
import { buildMasterSystemPrompt } from './promptBuilder.ts';
import { liveAi } from './geminiService.ts';
import { store } from './store.ts';

// ITU-T G.711 mu-law <-> 16-bit linear PCM conversion for Twilio Media Streams (8kHz mu-law)
const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function mulawDecodeSample(mulawByte: number): number {
  const byte = ~mulawByte & 0xff;
  const sign = byte & 0x80;
  const exponent = (byte >> 4) & 0x07;
  const mantissa = byte & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  return sign ? -sample : sample;
}

function mulawEncodeSample(pcmSample: number): number {
  let sign = (pcmSample >> 8) & 0x80;
  let sample = sign ? -pcmSample : pcmSample;
  if (sample > MULAW_CLIP) sample = MULAW_CLIP;
  sample += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // find highest bit
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

// Upsample 8kHz mu-law base64 -> 16kHz 16-bit LE PCM base64
function mulaw8kToPcm16kBase64(base64Mulaw: string): string {
  const ulaw = Buffer.from(base64Mulaw, 'base64');
  const pcm16k = Buffer.alloc(ulaw.length * 4); // 2x samples * 2 bytes
  for (let i = 0; i < ulaw.length; i++) {
    const s = mulawDecodeSample(ulaw[i]);
    const nextS = i + 1 < ulaw.length ? mulawDecodeSample(ulaw[i + 1]) : s;
    const mid = Math.round((s + nextS) / 2);
    pcm16k.writeInt16LE(s, i * 4);
    pcm16k.writeInt16LE(mid, i * 4 + 2);
  }
  return pcm16k.toString('base64');
}

// Downsample 24kHz 16-bit LE PCM base64 -> 8kHz mu-law base64 (take every 3rd sample)
function pcm24kToMulaw8kBase64(base64Pcm24k: string): string {
  const pcm = Buffer.from(base64Pcm24k, 'base64');
  const totalSamples = Math.floor(pcm.length / 2);
  const outSamples = Math.floor(totalSamples / 3);
  const ulaw = Buffer.alloc(outSamples);
  for (let i = 0; i < outSamples; i++) {
    const sample = pcm.readInt16LE(i * 3 * 2);
    ulaw[i] = mulawEncodeSample(sample);
  }
  return ulaw.toString('base64');
}

export function getTwilioStatus() {
  const sid = process.env.TWILIO_ACCOUNT_SID || '';
  const token = process.env.TWILIO_AUTH_TOKEN || '';
  const from = process.env.TWILIO_FROM_NUMBER || '';
  return {
    configured: Boolean(sid && token && from),
    from_number_masked: from ? `${from.slice(0, 5)}••••${from.slice(-2)}` : '',
    provider: 'Twilio Programmable Voice + Media Streams',
  };
}

export async function initiateTwilioOutboundCall(params: {
  toNumber: string;
  callId: string;
  leadId: string;
  baseUrl: string;
}): Promise<{ sid: string; status: string }> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_FROM_NUMBER;

  if (!accountSid || !authToken || !fromNumber) {
    throw new Error(
      'Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER) are not configured in server secrets.'
    );
  }

  const voiceUrl = `${params.baseUrl}/api/twilio/voice?callId=${encodeURIComponent(params.callId)}&leadId=${encodeURIComponent(params.leadId)}`;
  const statusUrl = `${params.baseUrl}/api/twilio/status?callId=${encodeURIComponent(params.callId)}`;

  const form = new URLSearchParams({
    To: params.toNumber,
    From: fromNumber,
    Url: voiceUrl,
    StatusCallback: statusUrl,
    MachineDetection: 'Enable',
    Timeout: '30',
  });

  const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const data = (await resp.json()) as { sid?: string; status?: string; message?: string };
  if (!resp.ok || !data.sid) {
    throw new Error(data.message || `Twilio API error (${resp.status})`);
  }

  return { sid: data.sid, status: data.status || 'queued' };
}

export async function handleTwilioMediaStream(
  ws: WebSocket,
  onTranscriptUpdate: (callId: string, speaker: 'agent' | 'callee', text: string) => void,
  onRecordingSaved?: (callId: string, recordingUrl: string) => void
) {
  let streamSid = '';
  let callId = '';
  let leadId = '';
  let geminiSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let connecting = false;
  let savedRecording = false;
  let recorder: LiveAudioTimelineRecorder | null = null;
  const pendingAudioFrames: string[] = [];

  const finalizeRecording = () => {
    if (savedRecording || !recorder || !callId) return;
    savedRecording = true;
    const url = recorder.saveWav(store.getAudioDir(), `${callId}_full.wav`);
    if (url && onRecordingSaved) {
      onRecordingSaved(callId, url);
    }
  };

  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as {
        event: string;
        start?: { streamSid: string; customParameters?: Record<string, string> };
        media?: { payload: string };
      };

      if (msg.event === 'start' && msg.start && !connecting) {
        connecting = true;
        streamSid = msg.start.streamSid;
        callId = msg.start.customParameters?.callId || `twilio_${streamSid}`;
        leadId = msg.start.customParameters?.leadId || '';
        const config = store.getConfig();
        const lead = store.getLead(leadId) || { practice_name: 'Medical Practice' };
        const slots = store.getAvailableSlots();

        if (config.recording_enabled) {
          recorder = new LiveAudioTimelineRecorder();
        }

        geminiSession = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: { languageCodes: ['en-US', 'es-US'] },
            outputAudioTranscription: { languageCodes: ['en-US', 'es-US'] },
            realtimeInputConfig: {
              automaticActivityDetection: {
                startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
                silenceDurationMs: 650,
              },
            },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: config.voice_name || 'Zephyr' },
              },
            },
            systemInstruction: buildMasterSystemPrompt(config, lead, slots),
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                onTranscriptUpdate(callId, 'callee', content.inputTranscription.text);
              }
              if (content?.outputTranscription?.text) {
                onTranscriptUpdate(callId, 'agent', content.outputTranscription.text);
              }
              if (content?.interrupted) {
                recorder?.markInterrupted();
                if (streamSid && ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ event: 'clear', streamSid }));
                }
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  recorder?.appendAgentPcm24k(part.inlineData.data);
                  if (streamSid && ws.readyState === WebSocket.OPEN) {
                    const mulawPayload = pcm24kToMulaw8kBase64(part.inlineData.data);
                    ws.send(
                      JSON.stringify({
                        event: 'media',
                        streamSid,
                        media: { payload: mulawPayload },
                      })
                    );
                  }
                }
              }
            },
            onerror: (err) => {
              console.error('Twilio Gemini Live error:', err);
            },
            onclose: (ev) => {
              console.log('Twilio Gemini Live closed:', ev.code, ev.reason);
            },
          },
        });

        // Flush any buffered audio frames received during connect
        while (pendingAudioFrames.length > 0) {
          const frame = pendingAudioFrames.shift()!;
          recorder?.appendCalleeMulaw8k(frame);
          geminiSession.sendRealtimeInput({
            audio: { data: mulaw8kToPcm16kBase64(frame), mimeType: 'audio/pcm;rate=16000' },
          });
        }

        geminiSession.sendRealtimeInput({
          text: 'The clinic just answered the phone. Deliver your Step 1 opening greeting now.',
        });
      } else if (msg.event === 'media' && msg.media?.payload) {
        if (geminiSession) {
          recorder?.appendCalleeMulaw8k(msg.media.payload);
          const pcm16k = mulaw8kToPcm16kBase64(msg.media.payload);
          geminiSession.sendRealtimeInput({
            audio: { data: pcm16k, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (pendingAudioFrames.length < 50) {
          pendingAudioFrames.push(msg.media.payload);
        }
      } else if (msg.event === 'stop') {
        finalizeRecording();
        geminiSession?.close();
      }
    } catch (err) {
      console.error('Twilio media stream error:', err);
    }
  });

  ws.on('close', () => {
    finalizeRecording();
    geminiSession?.close();
  });
}
