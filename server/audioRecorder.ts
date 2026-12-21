import fs from 'fs';
import path from 'path';

const TARGET_SAMPLE_RATE = 24000;
const MAX_RECORDING_SAMPLES = TARGET_SAMPLE_RATE * 60 * 10; // 10 minutes max cap

export function writePcm16MonoWav(samples: Int16Array, sampleRate: number, outPath: string): void {
  const dataByteLength = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataByteLength);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20); // AudioFormat 1 = PCM
  buffer.writeUInt16LE(1, 22); // Channels = 1 (mono)
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  buffer.writeUInt16LE(2, 32); // BlockAlign
  buffer.writeUInt16LE(16, 34); // BitsPerSample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < samples.length; i++) {
    buffer.writeInt16LE(samples[i], 44 + i * 2);
  }

  fs.writeFileSync(outPath, buffer);
}

function resampleInt16Linear(input: Int16Array, fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate || fromRate <= 0 || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const low = Math.floor(pos);
    const high = Math.min(low + 1, input.length - 1);
    const frac = pos - low;
    out[i] = Math.round(input[low] * (1 - frac) + input[high] * frac);
  }
  return out;
}

export function readWavAsPcm24kMono(filePath: string): Int16Array | null {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44) return null;

  const isRiff = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
  if (!isRiff) {
    // Fallback: assume raw 24kHz 16-bit LE PCM
    const count = Math.floor(buf.length / 2);
    const out = new Int16Array(count);
    for (let i = 0; i < count; i++) out[i] = buf.readInt16LE(i * 2);
    return out;
  }

  let sampleRate = TARGET_SAMPLE_RATE;
  let channels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(bodyStart + 2) || 1;
      sampleRate = buf.readUInt32LE(bodyStart + 4) || TARGET_SAMPLE_RATE;
      bitsPerSample = buf.readUInt16LE(bodyStart + 14) || 16;
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, buf.length - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) return null;
  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const frameCount = Math.floor(dataSize / (bytesPerSample * channels));
  const mono = new Int16Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const pos = dataOffset + (i * channels + ch) * bytesPerSample;
      if (bytesPerSample === 2 && pos + 2 <= buf.length) {
        sum += buf.readInt16LE(pos);
      } else if (bytesPerSample === 1 && pos + 1 <= buf.length) {
        sum += (buf.readUInt8(pos) - 128) * 256;
      }
    }
    mono[i] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }

  return resampleInt16Linear(mono, sampleRate, TARGET_SAMPLE_RATE);
}

export function stitchCallTurnWavs(
  audioUrls: string[],
  audioDir: string,
  outFilename: string
): string | null {
  const segments: Int16Array[] = [];
  const gapSamples = Math.round(TARGET_SAMPLE_RATE * 0.35); // 350ms pause between turns

  for (const url of audioUrls) {
    if (!url) continue;
    const base = path.basename(url.split('?')[0]);
    const filePath = path.join(audioDir, base);
    const pcm = readWavAsPcm24kMono(filePath);
    if (pcm && pcm.length > 0) {
      segments.push(pcm);
    }
  }

  if (segments.length === 0) return null;

  const totalLength =
    segments.reduce((acc, s) => acc + s.length, 0) + gapSamples * Math.max(0, segments.length - 1);
  const combined = new Int16Array(Math.min(totalLength, MAX_RECORDING_SAMPLES));

  let cursor = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const copyLen = Math.min(seg.length, combined.length - cursor);
    if (copyLen <= 0) break;
    combined.set(seg.subarray(0, copyLen), cursor);
    cursor += copyLen;
    if (i < segments.length - 1) {
      cursor += gapSamples;
    }
  }

  const outPath = path.join(audioDir, outFilename);
  writePcm16MonoWav(combined, TARGET_SAMPLE_RATE, outPath);
  return `/api/audio/${outFilename}`;
}

interface TimelineSegment {
  startSample: number;
  samples: Int16Array;
}

const MULAW_BIAS = 0x84;
function decodeMulawByte(mulawByte: number): number {
  const byte = ~mulawByte & 0xff;
  const sign = byte & 0x80;
  const exponent = (byte >> 4) & 0x07;
  const mantissa = byte & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  return sign ? -sample : sample;
}

export class LiveAudioTimelineRecorder {
  private readonly startMs = Date.now();
  private calleeCursor = 0;
  private agentCursor = 0;
  private calleeSegments: TimelineSegment[] = [];
  private agentSegments: TimelineSegment[] = [];

  private currentTimelineSample(): number {
    return Math.max(0, Math.round(((Date.now() - this.startMs) / 1000) * TARGET_SAMPLE_RATE));
  }

  appendCalleePcm16k(base64Pcm16k: string) {
    const buf = Buffer.from(base64Pcm16k, 'base64');
    const inCount = Math.floor(buf.length / 2);
    if (inCount === 0) return;

    const inSamples = new Int16Array(inCount);
    for (let i = 0; i < inCount; i++) {
      inSamples[i] = buf.readInt16LE(i * 2);
    }

    const upSamples = resampleInt16Linear(inSamples, 16000, TARGET_SAMPLE_RATE);
    const nowSample = this.currentTimelineSample();
    const startSample =
      Math.abs(nowSample - this.calleeCursor) > TARGET_SAMPLE_RATE * 0.2
        ? nowSample
        : this.calleeCursor;

    if (startSample < MAX_RECORDING_SAMPLES) {
      this.calleeSegments.push({ startSample, samples: upSamples });
      this.calleeCursor = startSample + upSamples.length;
    }
  }

  appendCalleeMulaw8k(base64Mulaw8k: string) {
    const ulaw = Buffer.from(base64Mulaw8k, 'base64');
    if (ulaw.length === 0) return;
    const pcm8k = new Int16Array(ulaw.length);
    for (let i = 0; i < ulaw.length; i++) {
      pcm8k[i] = decodeMulawByte(ulaw[i]);
    }
    const upSamples = resampleInt16Linear(pcm8k, 8000, TARGET_SAMPLE_RATE);
    const nowSample = this.currentTimelineSample();
    const startSample =
      Math.abs(nowSample - this.calleeCursor) > TARGET_SAMPLE_RATE * 0.2
        ? nowSample
        : this.calleeCursor;

    if (startSample < MAX_RECORDING_SAMPLES) {
      this.calleeSegments.push({ startSample, samples: upSamples });
      this.calleeCursor = startSample + upSamples.length;
    }
  }

  appendAgentPcm24k(base64Pcm24k: string) {
    const buf = Buffer.from(base64Pcm24k, 'base64');
    const count = Math.floor(buf.length / 2);
    if (count === 0) return;

    const samples = new Int16Array(count);
    for (let i = 0; i < count; i++) {
      samples[i] = buf.readInt16LE(i * 2);
    }

    const nowSample = this.currentTimelineSample();
    const startSample = Math.max(this.agentCursor, nowSample);
    if (startSample < MAX_RECORDING_SAMPLES) {
      this.agentSegments.push({ startSample, samples });
      this.agentCursor = startSample + samples.length;
    }
  }

  markInterrupted() {
    const nowSample = this.currentTimelineSample();
    // Clip any queued agent segments beyond interruption moment so recording reflects barge-in
    const kept: TimelineSegment[] = [];
    for (const seg of this.agentSegments) {
      if (seg.startSample >= nowSample) continue;
      const end = seg.startSample + seg.samples.length;
      if (end > nowSample) {
        kept.push({
          startSample: seg.startSample,
          samples: seg.samples.subarray(0, Math.max(0, nowSample - seg.startSample)),
        });
      } else {
        kept.push(seg);
      }
    }
    this.agentSegments = kept;
    this.agentCursor = nowSample;
  }

  saveWav(audioDir: string, outFilename: string): string | null {
    const maxCallee = this.calleeSegments.reduce(
      (max, s) => Math.max(max, s.startSample + s.samples.length),
      0
    );
    const maxAgent = this.agentSegments.reduce(
      (max, s) => Math.max(max, s.startSample + s.samples.length),
      0
    );
    const totalSamples = Math.min(Math.max(maxCallee, maxAgent), MAX_RECORDING_SAMPLES);
    if (totalSamples <= 0) return null;

    const mixed = new Int16Array(totalSamples);

    const mixIn = (segments: TimelineSegment[]) => {
      for (const seg of segments) {
        const limit = Math.min(seg.samples.length, totalSamples - seg.startSample);
        for (let i = 0; i < limit; i++) {
          const idx = seg.startSample + i;
          const sum = mixed[idx] + seg.samples[i];
          mixed[idx] = sum > 32767 ? 32767 : sum < -32768 ? -32768 : sum;
        }
      }
    };

    mixIn(this.calleeSegments);
    mixIn(this.agentSegments);

    const outPath = path.join(audioDir, outFilename);
    writePcm16MonoWav(mixed, TARGET_SAMPLE_RATE, outPath);
    return `/api/audio/${outFilename}`;
  }
}
