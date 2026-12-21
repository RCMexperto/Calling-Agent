import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  PhoneForwarded,
  Send,
  Volume2,
  ShieldAlert,
  Play,
  Download,
  FileText,
} from 'lucide-react';
import { AgentConfig, CallRecord, LiveSessionSnapshot } from '../types/agent';
import {
  computeRmsLevel,
  float32ToPcm16Base64,
  Pcm24kPlayer,
  resampleTo16k,
} from '../lib/audioClient';

interface Props {
  activeCalls: LiveSessionSnapshot[];
  latestCall?: CallRecord;
  config: AgentConfig;
  initialLeadOrPhone?: {
    leadId?: string;
    phone?: string;
    practice_name?: string;
    state?: string;
  } | null;
  onRefresh: () => Promise<void>;
  onOpenLogs: () => void;
}

export const LiveMonitorView: React.FC<Props> = ({
  activeCalls,
  latestCall,
  config,
  initialLeadOrPhone,
  onRefresh,
  onOpenLogs,
}) => {
  const [selectedCallId, setSelectedCallId] = useState<string>('');
  const [calleeReply, setCalleeReply] = useState('');
  const [bargeInMode, setBargeInMode] = useState(false);
  const [sendingTurn, setSendingTurn] = useState(false);

  // Live Browser Microphone Voice Call (Gemini Live WebSocket)
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [liveError, setLiveError] = useState('');
  const [livePhone, setLivePhone] = useState(initialLeadOrPhone?.phone || '+13125550177');
  const [livePractice, setLivePractice] = useState(
    initialLeadOrPhone?.practice_name || 'Lakeshore Cardiology Partners'
  );
  const [liveState, setLiveState] = useState(initialLeadOrPhone?.state || 'IL');
  const [liveTranscript, setLiveTranscript] = useState<
    { speaker: 'agent' | 'callee' | 'system'; text: string }[]
  >([]);
  const [liveTextInput, setLiveTextInput] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  mutedRef.current = muted;

  const wsRef = useRef<WebSocket | null>(null);
  const playerRef = useRef<Pcm24kPlayer | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (initialLeadOrPhone?.phone) setLivePhone(initialLeadOrPhone.phone);
    if (initialLeadOrPhone?.practice_name) setLivePractice(initialLeadOrPhone.practice_name);
    if (initialLeadOrPhone?.state) setLiveState(initialLeadOrPhone.state);
  }, [initialLeadOrPhone]);

  useEffect(() => {
    if (activeCalls.length > 0 && !activeCalls.some((c) => c.call_id === selectedCallId)) {
      setSelectedCallId(activeCalls[0].call_id);
    }
  }, [activeCalls, selectedCallId]);

  useEffect(() => {
    return () => {
      stopLiveVoiceCall();
    };
  }, []);

  const currentCall = activeCalls.find((c) => c.call_id === selectedCallId) || activeCalls[0];

  function appendTranscriptChunk(speaker: 'agent' | 'callee' | 'system', text: string) {
    setLiveTranscript((prev) => {
      if (speaker !== 'system' && prev.length > 0 && prev[prev.length - 1].speaker === speaker) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          speaker,
          text: `${updated[updated.length - 1].text}${text}`,
        };
        return updated;
      }
      return [...prev, { speaker, text }];
    });
  }

  async function startLiveVoiceCall() {
    if (config.kill_switch_active) {
      setLiveError('Kill switch is active. Disable it in the top bar before calling.');
      return;
    }
    setLiveError('');
    setLiveTranscript([]);
    setMicLevel(0);
    setLiveStatus('connecting');

    try {
      // Unlock 24kHz playback AudioContext inside click gesture
      playerRef.current = new Pcm24kPlayer();
      await playerRef.current.unlock();

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      micStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }
      audioCtxRef.current = inputCtx;

      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const params = new URLSearchParams({
        phone: livePhone,
        practice: livePractice,
        state: liveState,
      });
      if (initialLeadOrPhone?.leadId) params.set('leadId', initialLeadOrPhone.leadId);

      const ws = new WebSocket(`${proto}://${window.location.host}/ws/live-voice?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setLiveStatus('connected');
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        // Route through silent gain node so mic audio never echoes into speakers
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const rawChannel = e.inputBuffer.getChannelData(0);
          if (mutedRef.current) {
            setMicLevel(0);
            return;
          }
          setMicLevel(computeRmsLevel(rawChannel));
          const pcm16kFloat = resampleTo16k(rawChannel, inputCtx.sampleRate);
          const b64 = float32ToPcm16Base64(pcm16kFloat);
          ws.send(JSON.stringify({ audio: b64 }));
        };
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data) as {
          audio?: string;
          interrupted?: boolean;
          inputTranscript?: string;
          outputTranscript?: string;
          toolEvent?: string;
          error?: string;
        };
        if (msg.error) {
          setLiveError(msg.error);
          setLiveStatus('error');
          return;
        }
        if (msg.interrupted) {
          playerRef.current?.clearQueue();
          appendTranscriptChunk('system', 'Barge-in detected: agent stopped speaking immediately.');
        }
        if (msg.audio) {
          playerRef.current?.enqueueBase64Pcm(msg.audio);
        }
        if (msg.inputTranscript) {
          appendTranscriptChunk('callee', msg.inputTranscript);
        }
        if (msg.outputTranscript) {
          appendTranscriptChunk('agent', msg.outputTranscript);
        }
        if (msg.toolEvent) {
          appendTranscriptChunk('system', `Tool executed: ${msg.toolEvent}`);
          void onRefresh();
        }
      };

      ws.onerror = () => {
        setLiveError('Live voice WebSocket connection failed.');
        setLiveStatus('error');
      };

      ws.onclose = () => {
        setMicLevel(0);
        setLiveStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
        void onRefresh();
      };
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Microphone or WebSocket failed.');
      setLiveStatus('error');
    }
  }

  function sendLiveVoiceText(e: React.FormEvent) {
    e.preventDefault();
    if (!liveTextInput.trim() || wsRef.current?.readyState !== WebSocket.OPEN) return;
    const text = liveTextInput.trim();
    appendTranscriptChunk('callee', text);
    wsRef.current.send(JSON.stringify({ text }));
    setLiveTextInput('');
  }

  function stopLiveVoiceCall() {
    wsRef.current?.close();
    wsRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
    playerRef.current?.dispose();
    playerRef.current = null;
    setMicLevel(0);
    setLiveStatus('idle');
    void onRefresh();
    setTimeout(() => {
      void onRefresh();
    }, 400);
  }

  function downloadLiveTranscriptTxt() {
    if (liveTranscript.length === 0) return;
    const lines = [
      `AI Calling Agent — Live Voice Console Transcript`,
      `Practice: ${livePractice} (${liveState})`,
      `Phone: ${livePhone}`,
      `Captured: ${new Date().toLocaleString()}`,
      ``,
      ...liveTranscript.map((t) => {
        const who =
          t.speaker === 'agent'
            ? `${config.agent_name} (AI Agent)`
            : t.speaker === 'callee'
            ? 'Other Side (You)'
            : 'System';
        return `${who}: ${t.text}`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `live-transcript-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function sendInteractiveCalleeReply(e: React.FormEvent) {
    e.preventDefault();
    if (!currentCall || !calleeReply.trim()) return;
    setSendingTurn(true);
    try {
      await fetch(`/api/calls/${currentCall.call_id}/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: calleeReply.trim(), bargeIn: bargeInMode }),
      });
      setCalleeReply('');
      setBargeInMode(false);
      await onRefresh();
    } finally {
      setSendingTurn(false);
    }
  }

  async function sendDtmf(digit: string) {
    if (!currentCall) return;
    await fetch(`/api/calls/${currentCall.call_id}/dtmf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ digit }),
    });
    await onRefresh();
  }

  async function transferToHuman() {
    if (!currentCall) return;
    await fetch(`/api/calls/${currentCall.call_id}/transfer`, { method: 'POST' });
    await onRefresh();
  }

  async function endActiveCall(asDnc = false) {
    if (!currentCall) return;
    if (asDnc) {
      await fetch('/api/dnc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: currentCall.phone_dialed,
          source: 'internal_opt_out',
          reason: 'Operator triggered immediate DNC during live monitor',
        }),
      });
    }
    await fetch(`/api/calls/${currentCall.call_id}/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome: asDnc ? 'do_not_call' : 'callback_requested' }),
    });
    await onRefresh();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Real-Time Browser Voice Bench (Gemini Live 16k/24k) */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live Voice Console (Gemini Live)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Speak directly via microphone to test barge-in, objections, and live calendar booking.
            </p>
          </div>
          {liveStatus === 'connected' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Live Audio
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Practice Name</label>
            <input
              type="text"
              value={livePractice}
              onChange={(e) => setLivePractice(e.target.value)}
              disabled={liveStatus === 'connected'}
              className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">State</label>
            <input
              type="text"
              value={liveState}
              onChange={(e) => setLiveState(e.target.value.toUpperCase().slice(0, 2))}
              disabled={liveStatus === 'connected'}
              className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-600 mb-1">Target Phone</label>
            <input
              type="tel"
              value={livePhone}
              onChange={(e) => setLivePhone(e.target.value)}
              disabled={liveStatus === 'connected'}
              className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {liveStatus !== 'connected' ? (
            <button
              type="button"
              onClick={startLiveVoiceCall}
              disabled={liveStatus === 'connecting' || config.kill_switch_active}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Mic className="w-4 h-4" />
              <span>{liveStatus === 'connecting' ? 'Connecting Live Audio...' : 'Start Live Mic Call'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                {muted ? <MicOff className="w-4 h-4 text-red-600" /> : <Mic className="w-4 h-4" />}
                <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>
              <button
                type="button"
                onClick={stopLiveVoiceCall}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
              >
                <PhoneOff className="w-4 h-4" />
                <span>Hang Up &amp; Save Call</span>
              </button>
            </>
          )}
        </div>

        {liveStatus === 'connected' && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Microphone Input Signal</span>
              <span className="font-mono tabular-nums">{muted ? 'Muted' : `${Math.round(micLevel * 100)}%`}</span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-75"
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </div>
          </div>
        )}

        {liveError && (
          <div className="px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {liveError}
          </div>
        )}

        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Live Voice Transcript</div>
            {liveTranscript.length > 0 && (
              <button
                type="button"
                onClick={downloadLiveTranscriptTxt}
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .txt</span>
              </button>
            )}
          </div>
          <div className="h-60 overflow-y-auto space-y-2.5 pr-1 text-sm">
            {liveTranscript.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Start a live mic call to speak with {config.agent_name} and test real-time barge-in.
              </p>
            ) : (
              liveTranscript.map((t, idx) => (
                <div
                  key={idx}
                  className={`p-2.5 rounded-lg ${
                    t.speaker === 'agent'
                      ? 'bg-slate-50 text-slate-900'
                      : t.speaker === 'system'
                      ? 'bg-amber-50 text-amber-800 text-xs font-mono'
                      : 'bg-sky-50 text-sky-950'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-500 mb-0.5 uppercase">
                    {t.speaker === 'agent' ? config.agent_name : t.speaker === 'callee' ? 'Other Side (You)' : 'System'}
                  </div>
                  <div>{t.text}</div>
                </div>
              ))
            )}
          </div>

          {liveStatus === 'connected' && (
            <form onSubmit={sendLiveVoiceText} className="flex gap-2 pt-1">
              <input
                type="text"
                value={liveTextInput}
                onChange={(e) => setLiveTextInput(e.target.value)}
                placeholder="Or type as the clinic if no mic..."
                className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
              <button
                type="submit"
                disabled={!liveTextInput.trim()}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 whitespace-nowrap"
              >
                Send
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Right Column: Active Calls Supervisor & Interactive Step/DTMF Control */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active Calls Monitor ({activeCalls.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time stream of ongoing outbound calls, audio turns, IVR DTMF, and warm handoff.
            </p>
          </div>
          {activeCalls.length > 1 && (
            <select
              value={currentCall?.call_id || ''}
              onChange={(e) => setSelectedCallId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
            >
              {activeCalls.map((c) => (
                <option key={c.call_id} value={c.call_id}>
                  {c.practice_name} ({c.phone_dialed})
                </option>
              ))}
            </select>
          )}
        </div>

        {!currentCall ? (
          latestCall ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    Most Recently Completed Call
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">
                    {latestCall.practice_name}
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                    {latestCall.phone_dialed} · {latestCall.call_duration_sec}s · Outcome:{' '}
                    <span className="font-sans font-medium text-slate-800 capitalize">
                      {latestCall.outcome.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/calls/${latestCall.id}/transcript?format=txt`}
                    download
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Transcript (.txt)</span>
                  </a>
                  {(latestCall.recording_url || latestCall.transcript.some((t) => Boolean(t.audio_url))) && (
                    <a
                      href={`/api/calls/${latestCall.id}/recording`}
                      download
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Audio (.wav)</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={onOpenLogs}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                  >
                    Open Full Call Logs
                  </button>
                </div>
              </div>
              {latestCall.recording_url && (
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <Volume2 className="w-4 h-4 text-slate-600" />
                    <span>Full Call Recording</span>
                  </div>
                  <audio controls src={latestCall.recording_url} className="h-8" />
                </div>
              )}
              <div className="h-72 overflow-y-auto space-y-2.5 pr-1">
                {latestCall.transcript.map((turn) => (
                  <div
                    key={turn.id}
                    className={`p-3 rounded-lg border ${
                      turn.speaker === 'agent'
                        ? 'bg-slate-50 border-slate-200'
                        : turn.speaker === 'system'
                        ? 'bg-amber-50 border-amber-200 text-xs font-mono text-amber-900'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span className="font-medium text-slate-700">
                        {turn.speaker === 'agent'
                          ? `${config.agent_name} (AI Agent)`
                          : turn.speaker === 'callee'
                          ? 'Clinic / Callee'
                          : 'System Event'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {turn.latency_ms ? `${turn.latency_ms}ms` : ''}
                      </span>
                    </div>
                    <p className="text-sm text-slate-800">{turn.text}</p>
                    {turn.audio_url && (
                      <div className="mt-2 flex items-center gap-2">
                        <Volume2 className="w-3.5 h-3.5 text-slate-500" />
                        <audio controls src={turn.audio_url} className="h-7 max-w-xs" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">No calls currently in progress</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Launch an Autonomous AI Call or Direct Dial from Overview or Leads to monitor transcripts, latency, DTMF navigation, and audio playback in real time.
              </p>
            </div>
          )
        ) : (
          <div className="space-y-5">
            {/* Call Header Telemetry */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <div className="text-sm font-semibold text-slate-900">{currentCall.practice_name}</div>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  {currentCall.phone_dialed} · {currentCall.time_zone} · {currentCall.current_step}
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
                <span>Avg Latency: {currentCall.avg_latency_ms}ms</span>
                <span>Barge-ins: {currentCall.barge_in_count}</span>
                {currentCall.complaint_flagged && (
                  <span className="inline-flex items-center gap-1 text-red-700 font-sans font-medium">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Complaint Flagged
                  </span>
                )}
              </div>
            </div>

            {/* Transcript Stream with Real Playable WAV Audio */}
            <div className="h-72 overflow-y-auto space-y-3 pr-1">
              {currentCall.transcript.map((turn) => (
                <div
                  key={turn.id}
                  className={`p-3 rounded-lg border ${
                    turn.speaker === 'agent'
                      ? 'bg-slate-50 border-slate-200'
                      : turn.speaker === 'system'
                      ? 'bg-amber-50 border-amber-200 text-xs font-mono text-amber-900'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-medium text-slate-700">
                      {turn.speaker === 'agent'
                        ? `${config.agent_name} (AI Agent)`
                        : turn.speaker === 'callee'
                        ? 'Clinic / Callee'
                        : 'System Event'}
                      {turn.barge_in ? ' · Barge-in' : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      {turn.latency_ms ? `${turn.latency_ms}ms` : ''}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800">{turn.text}</p>
                  {turn.audio_url && (
                    <div className="mt-2 flex items-center gap-2">
                      <Volume2 className="w-3.5 h-3.5 text-slate-500" />
                      <audio controls src={turn.audio_url} className="h-7 max-w-xs" />
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Manual Callee Simulator Input + Supervisor Actions */}
            <form onSubmit={sendInteractiveCalleeReply} className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">
                  Inject Clinic Response (Interactive Stepper)
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bargeInMode}
                    onChange={(e) => setBargeInMode(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Simulate Barge-In</span>
                </label>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={calleeReply}
                  onChange={(e) => setCalleeReply(e.target.value)}
                  placeholder='e.g. "We already have a billing company" or "Press 3 for billing"'
                  className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
                <button
                  type="submit"
                  disabled={sendingTurn || !calleeReply.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingTurn ? 'Thinking...' : 'Send'}</span>
                </button>
              </div>
            </form>

            {/* DTMF Keypad + Warm Handoff + Hangup / DNC */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex items-center gap-1">
                <span className="text-xs text-slate-500 mr-1.5">IVR DTMF:</span>
                {['1', '2', '3', '0', '*', '#'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => sendDtmf(d)}
                    className="w-7 h-7 text-xs font-mono font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={transferToHuman}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg whitespace-nowrap"
                >
                  <PhoneForwarded className="w-3.5 h-3.5" />
                  <span>Warm Handoff</span>
                </button>
                <button
                  type="button"
                  onClick={() => endActiveCall(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg whitespace-nowrap"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Stop &amp; Add DNC</span>
                </button>
                <button
                  type="button"
                  onClick={() => endActiveCall(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 rotate-90" />
                  <span>End Call</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
