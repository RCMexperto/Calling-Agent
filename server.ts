import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { FunctionDeclaration, LiveServerMessage, Modality, StartSensitivity, Type } from '@google/genai';
import {
  CalendarSlot,
  CallOutcome,
  CallRecord,
  Lead,
  LiveSessionSnapshot,
  TranscriptTurn,
} from './src/types/agent.ts';
import {
  detectComplaintKeywords,
  detectPhiInCallerText,
  evaluateComplianceGate,
  getLocalTimeDetails,
  normalizeUsPhone,
  resolveTimezone,
} from './server/compliance.ts';
import {
  FOURTEEN_TEST_SCENARIOS,
  generateAgentTurn,
  liveAi,
  runTestScenario,
  simulateCalleePersona,
  synthesizeTtsWav,
} from './server/geminiService.ts';
import { buildMasterSystemPrompt } from './server/promptBuilder.ts';
import { store } from './server/store.ts';
import {
  getTwilioStatus,
  handleTwilioMediaStream,
  initiateTwilioOutboundCall,
} from './server/twilioBridge.ts';
import { LiveAudioTimelineRecorder, stitchCallTurnWavs } from './server/audioRecorder.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

const server = http.createServer(app);

// Active live/simulated calls in memory
const activeCalls = new Map<string, LiveSessionSnapshot>();
const activeCalleePersonas = new Map<string, string>();
const monitorClients = new Set<WebSocket>();

function broadcastMonitor(event: string, payload: unknown) {
  const msg = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const ws of monitorClients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}

function finalizeCallSession(
  callId: string,
  overrides?: {
    outcome?: CallOutcome;
    contact_name?: string;
    contact_role?: string;
    contact_email?: string;
    meeting_datetime?: string;
    meeting_timezone?: string;
    current_billing_setup?: 'in-house' | 'outsourced' | 'unknown';
    follow_up_date?: string;
    notes?: string;
    recording_url?: string;
  }
): CallRecord | null {
  const snap = activeCalls.get(callId);
  if (!snap) return null;

  snap.status = 'ended';
  const config = store.getConfig();
  const durationSec = Math.max(
    1,
    Math.round((Date.now() - new Date(snap.started_at).getTime()) / 1000)
  );
  snap.duration_sec = durationSec;

  const fullText = snap.transcript.map((t) => t.text).join(' ');
  const complaintKeywords = detectComplaintKeywords(fullText);
  const phiDetected = snap.transcript.some(
    (t) => t.speaker === 'callee' && detectPhiInCallerText(t.text)
  );
  const hardLimitViolations = snap.transcript.flatMap((t) => t.compliance_warnings || []);

  const turnAudioUrls = snap.transcript.map((t) => t.audio_url).filter((u): u is string => Boolean(u));
  let combinedRecordingUrl = overrides?.recording_url || '';
  if (!combinedRecordingUrl && config.recording_enabled && turnAudioUrls.length > 0) {
    combinedRecordingUrl =
      stitchCallTurnWavs(turnAudioUrls, store.getAudioDir(), `${callId}_full.wav`) ||
      turnAudioUrls[0];
  } else if (!combinedRecordingUrl && turnAudioUrls.length > 0) {
    combinedRecordingUrl = turnAudioUrls[0];
  }

  const retentionExpires = new Date(
    Date.now() + config.retention_days * 24 * 60 * 60 * 1000
  ).toISOString();

  const record: CallRecord = {
    id: callId,
    lead_id: snap.lead_id,
    practice_name: snap.practice_name,
    phone_dialed: snap.phone_dialed,
    call_start_time: snap.started_at,
    call_duration_sec: durationSec,
    outcome: overrides?.outcome || 'no_answer',
    contact_name: overrides?.contact_name || 'not provided',
    contact_role: overrides?.contact_role || 'not provided',
    contact_email: overrides?.contact_email || '',
    meeting_datetime: overrides?.meeting_datetime || '',
    meeting_timezone: overrides?.meeting_timezone || '',
    current_billing_setup: overrides?.current_billing_setup || 'unknown',
    objections_heard: snap.objections_heard,
    follow_up_date: overrides?.follow_up_date || '',
    transcript_url: `/api/calls/${callId}/transcript`,
    recording_url: combinedRecordingUrl,
    notes: overrides?.notes || `Completed via ${snap.mode.replace('_', ' ')}`,
    mode: snap.mode,
    complaint_flagged: snap.complaint_flagged || complaintKeywords.length > 0,
    complaint_keywords: complaintKeywords,
    phi_detected: phiDetected,
    hard_limit_violations: hardLimitViolations,
    retention_expires_at: retentionExpires,
    transcript: snap.transcript,
  };

  store.addCall(record);

  // Update lead record
  const lead = store.getLead(snap.lead_id);
  if (lead) {
    const local = getLocalTimeDetails(resolveTimezone(lead.time_zone, lead.state));
    lead.attempts += 1;
    lead.last_attempt_at = new Date().toISOString();
    lead.last_attempt_period = local.timeOfDayPeriod;
    lead.last_outcome = record.outcome;
    if (record.outcome === 'voicemail_left') {
      lead.last_voicemail_at = new Date().toISOString();
    }
    if (record.outcome === 'do_not_call') {
      lead.status = 'dnc_blocked';
    } else if (
      record.outcome === 'meeting_booked' ||
      record.outcome === 'not_interested' ||
      record.outcome === 'wrong_number'
    ) {
      lead.status = 'completed';
    } else if (lead.attempts >= config.max_retry_attempts) {
      lead.status = 'max_retries';
    } else {
      lead.status = 'queued';
    }
    store.save();
  }

  activeCalls.delete(callId);
  activeCalleePersonas.delete(callId);
  broadcastMonitor('call:ended', { callId, record });
  return record;
}

// ---------------------------------------------------------------------------
// REST API Endpoints
// ---------------------------------------------------------------------------

app.get('/api/bootstrap', (_req, res) => {
  res.json({
    config: store.getConfig(),
    leads: store.getLeads(),
    calls: store.getCalls(),
    dncList: store.getDncList(),
    calendarSlots: store.getAllSlots(),
    kpis: store.computeKpis(),
    activeCalls: Array.from(activeCalls.values()),
    telephonyStatus: getTwilioStatus(),
    scenarios: FOURTEEN_TEST_SCENARIOS.map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      expectedCriteria: s.expectedCriteria,
    })),
  });
});

app.patch('/api/config', (req, res) => {
  const updated = store.updateConfig(req.body || {});
  if (updated.kill_switch_active) {
    for (const callId of Array.from(activeCalls.keys())) {
      const snap = activeCalls.get(callId);
      if (snap) {
        snap.transcript.push({
          id: `sys_${Date.now()}`,
          speaker: 'system',
          text: 'Call terminated immediately by Dashboard Kill Switch.',
          timestamp: new Date().toISOString(),
        });
        finalizeCallSession(callId, {
          outcome: 'no_answer',
          notes: 'Paused/ended by global kill switch.',
        });
      }
    }
  }
  broadcastMonitor('config:updated', updated);
  res.json(updated);
});

app.post('/api/kill-switch', (req, res) => {
  const active = Boolean(req.body?.active);
  const updated = store.updateConfig({ kill_switch_active: active });
  if (active) {
    for (const callId of Array.from(activeCalls.keys())) {
      const snap = activeCalls.get(callId);
      if (snap) {
        snap.transcript.push({
          id: `sys_${Date.now()}`,
          speaker: 'system',
          text: 'Kill Switch engaged: all calling paused immediately.',
          timestamp: new Date().toISOString(),
        });
        finalizeCallSession(callId, {
          outcome: 'no_answer',
          notes: 'Terminated by instant Kill Switch.',
        });
      }
    }
  }
  broadcastMonitor('kill_switch', { active });
  res.json({ kill_switch_active: updated.kill_switch_active });
});

app.post('/api/leads', (req, res) => {
  const { practice_name, phone, time_zone, specialty, state, doctor_name, contact_email } =
    req.body || {};
  if (!phone) {
    return res.status(400).json({ error: 'Phone number is required.' });
  }
  const lead = store.upsertLead({
    practice_name: practice_name || 'Medical Practice',
    phone,
    time_zone,
    specialty,
    state,
    doctor_name,
    contact_email,
  });
  res.json(lead);
});

app.post('/api/leads/import', (req, res) => {
  const rows = Array.isArray(req.body?.leads) ? req.body.leads : [];
  if (rows.length === 0) {
    return res.status(400).json({ error: 'No leads provided.' });
  }
  const imported: Lead[] = [];
  for (const row of rows) {
    if (!row.phone) continue;
    imported.push(
      store.upsertLead({
        practice_name: row.practice_name || row.practiceName || 'Medical Practice',
        phone: String(row.phone),
        time_zone: row.time_zone || row.timeZone,
        specialty: row.specialty,
        state: row.state,
        doctor_name: row.doctor_name || row.doctorName,
        contact_email: row.contact_email || row.email,
      })
    );
  }
  res.json({ importedCount: imported.length, leads: imported });
});

app.delete('/api/leads/:id', (req, res) => {
  store.deleteLead(req.params.id);
  res.json({ ok: true });
});

app.post('/api/leads/:id/reset', (req, res) => {
  const lead = store.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found.' });
  const normalized = normalizeUsPhone(lead.phone);
  const onDnc =
    lead.status === 'dnc_blocked' ||
    lead.last_outcome === 'do_not_call' ||
    store.getDncList().some((d) => normalizeUsPhone(d.phone) === normalized);
  if (onDnc) {
    return res
      .status(403)
      .json({ error: 'Cannot reset a Do-Not-Call lead. Remove it from the DNC registry first.' });
  }
  lead.attempts = 0;
  lead.status = 'queued';
  delete lead.last_attempt_at;
  delete lead.last_attempt_period;
  delete lead.last_outcome;
  delete lead.last_voicemail_at;
  store.save();
  res.json(lead);
});

app.get('/api/leads/:id/compliance', (req, res) => {
  const lead = store.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found.' });
  const gate = evaluateComplianceGate(lead, store.getConfig(), store.getDncList(), {
    isLivePstn: req.query.live === 'true',
  });
  res.json(gate);
});

app.post('/api/dnc', (req, res) => {
  const { phone, source, state, reason } = req.body || {};
  if (!phone) return res.status(400).json({ error: 'Phone number is required.' });
  const entry = store.addToDnc({
    phone,
    source: source || 'internal_opt_out',
    state,
    reason: reason || 'Manual DNC addition',
  });
  res.json(entry);
});

app.delete('/api/dnc/:id', (req, res) => {
  store.removeDnc(req.params.id);
  res.json({ ok: true });
});

app.post('/api/calendar/slots', (req, res) => {
  const { start_iso } = req.body || {};
  if (!start_iso) return res.status(400).json({ error: 'start_iso is required.' });
  const slot = store.addCalendarSlot(start_iso, store.getConfig().meeting_length_min);
  res.json(slot);
});

app.post('/api/calendar/book', (req, res) => {
  const { slotId, callId, practiceName, contactName, contactEmail, platform, practiceTimezone } =
    req.body || {};
  const result = store.bookCalendarSlot({
    slotId,
    callId: callId || `manual_${Date.now()}`,
    practiceName: practiceName || 'Medical Practice',
    contactName,
    contactEmail,
    platform: platform || 'video',
    practiceTimezone: practiceTimezone || 'America/New_York',
  });
  if (!result.success) return res.status(409).json({ error: result.error });
  res.json(result.slot);
});

app.get('/api/calls/:id/json', (req, res) => {
  const call = store.getCall(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call record not found.' });
  const specPayload = {
    lead_id: call.lead_id,
    practice_name: call.practice_name,
    phone_dialed: call.phone_dialed,
    call_start_time: call.call_start_time,
    call_duration_sec: call.call_duration_sec,
    outcome: call.outcome,
    contact_name: call.contact_name,
    contact_role: call.contact_role,
    contact_email: call.contact_email,
    meeting_datetime: call.meeting_datetime,
    meeting_timezone: call.meeting_timezone,
    current_billing_setup: call.current_billing_setup,
    objections_heard: call.objections_heard,
    follow_up_date: call.follow_up_date,
    transcript_url: call.transcript_url,
    recording_url: call.recording_url,
    notes: call.notes,
  };
  if (req.query.download === '1') {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="call-${call.id}.json"`
    );
  }
  res.json(specPayload);
});

app.get('/api/calls/:id/transcript', (req, res) => {
  const call = store.getCall(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call not found.' });

  if (req.query.format === 'txt') {
    const config = store.getConfig();
    const lines = [
      `AI CALLING AGENT — CALL TRANSCRIPT`,
      `==================================`,
      `Call ID: ${call.id}`,
      `Practice: ${call.practice_name}`,
      `Phone Dialed: ${call.phone_dialed}`,
      `Started: ${new Date(call.call_start_time).toLocaleString()}`,
      `Duration: ${call.call_duration_sec}s`,
      `Outcome: ${call.outcome.replace(/_/g, ' ')}`,
      `Contact: ${call.contact_name} (${call.contact_role})${call.contact_email ? ` <${call.contact_email}>` : ''}`,
      call.meeting_datetime
        ? `Booked Meeting: ${call.meeting_datetime} (${call.meeting_timezone || 'UTC'})`
        : '',
      call.objections_heard.length > 0
        ? `Objections Heard: ${call.objections_heard.join('; ')}`
        : '',
      call.complaint_flagged
        ? `Complaint Flagged: ${call.complaint_keywords.join(', ') || 'Yes'}`
        : '',
      `Notes: ${call.notes || 'None'}`,
      ``,
      `TRANSCRIPT`,
      `----------`,
      ...call.transcript.map((turn) => {
        const who =
          turn.speaker === 'agent'
            ? `${config.agent_name} (AI Agent)`
            : turn.speaker === 'callee'
            ? 'Clinic / Callee'
            : 'System';
        return `[${new Date(turn.timestamp).toLocaleTimeString()}] ${who}: ${turn.text}`;
      }),
    ].filter((l) => l !== '');

    const safePractice = call.practice_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'call';
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="transcript-${safePractice}-${call.id}.txt"`
    );
    return res.send(lines.join('\n'));
  }

  res.json({ id: call.id, practice_name: call.practice_name, transcript: call.transcript });
});

app.get('/api/calls/:id/recording', (req, res) => {
  const call = store.getCall(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call record not found.' });

  let recordingUrl = call.recording_url;
  const turnAudioUrls = call.transcript.map((t) => t.audio_url).filter((u): u is string => Boolean(u));

  // If no combined recording exists yet or only first turn was saved, stitch all turns now
  if ((!recordingUrl || (turnAudioUrls.length > 1 && !recordingUrl.includes('_full.wav'))) && turnAudioUrls.length > 0) {
    const stitched = stitchCallTurnWavs(turnAudioUrls, store.getAudioDir(), `${call.id}_full.wav`);
    if (stitched) {
      recordingUrl = stitched;
      call.recording_url = stitched;
      store.save();
    }
  }

  if (!recordingUrl) {
    return res.status(404).json({ error: 'No audio recording is available for this call.' });
  }

  const safeName = path.basename(recordingUrl.split('?')[0]);
  const filePath = path.join(store.getAudioDir(), safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Audio recording file not found on disk.' });
  }

  const safePractice = call.practice_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'call';
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="audio-${safePractice}-${call.id}.wav"`
  );
  fs.createReadStream(filePath).pipe(res);
});

app.get('/api/audio/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(store.getAudioDir(), safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Audio recording not found.' });
  }
  res.setHeader('Content-Type', 'audio/wav');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }
  fs.createReadStream(filePath).pipe(res);
});

// Start an outbound call (Direct phone number OR Lead ID)
app.post('/api/calls/start', async (req, res) => {
  try {
    const {
      leadId,
      phone,
      practice_name,
      specialty,
      state,
      time_zone,
      mode = 'autonomous_sim',
      calleePersona,
    } = req.body || {};

    const config = store.getConfig();
    let lead: Lead | undefined = leadId ? store.getLead(leadId) : undefined;
    if (!lead) {
      if (!phone) return res.status(400).json({ error: 'Provide either leadId or phone number.' });
      lead = store.upsertLead({
        practice_name: practice_name || 'U.S. Medical Practice',
        phone,
        specialty: specialty || 'Medical Practice',
        state: state || 'NY',
        time_zone,
      });
    }

    const isLivePstn = mode === 'twilio_pstn';
    const gate = evaluateComplianceGate(lead, config, store.getDncList(), { isLivePstn });
    if (!gate.allowed) {
      return res.status(403).json({ error: gate.reasons.join(' '), compliance: gate });
    }

    const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const snapshot: LiveSessionSnapshot = {
      call_id: callId,
      lead_id: lead.id,
      practice_name: lead.practice_name,
      phone_dialed: gate.normalizedPhone,
      time_zone: resolveTimezone(lead.time_zone, lead.state),
      mode,
      status: 'dialing',
      started_at: new Date().toISOString(),
      duration_sec: 0,
      current_step: 'Step 1: Opening',
      transcript: [],
      objections_heard: [],
      barge_in_count: 0,
      avg_latency_ms: 0,
      complaint_flagged: false,
    };

    lead.status = 'calling';
    store.save();
    activeCalls.set(callId, snapshot);
    if (calleePersona) activeCalleePersonas.set(callId, calleePersona);
    broadcastMonitor('call:started', snapshot);

    if (mode === 'twilio_pstn') {
      const baseUrl = process.env.APP_URL || `http://localhost:${PORT}`;
      const twilioCall = await initiateTwilioOutboundCall({
        toNumber: gate.normalizedPhone,
        callId,
        leadId: lead.id,
        baseUrl,
      });
      snapshot.status = 'in_progress';
      snapshot.transcript.push({
        id: `sys_${Date.now()}`,
        speaker: 'system',
        text: `Twilio PSTN outbound call initiated (SID: ${twilioCall.sid}, status: ${twilioCall.status}).`,
        timestamp: new Date().toISOString(),
      });
      broadcastMonitor('call:turn', { callId, snapshot });
      return res.json({ callId, snapshot, compliance: gate, twilioCall });
    }

    // For autonomous_sim or live_voice, generate opening greeting immediately
    const local = getLocalTimeDetails(snapshot.time_zone);
    const openingText = `Hi, good ${local.greeting}! This is ${config.agent_name}, an AI assistant calling on behalf of ${config.company_name}.${
      config.recording_enabled ? ' This call may be recorded for quality purposes.' : ''
    } I was hoping to speak with the office manager or billing manager for just a minute. Are they available?`;

    const audioUrl = await synthesizeTtsWav(openingText, config, `${callId}_t0`);
    snapshot.status = 'in_progress';
    snapshot.transcript.push({
      id: `t_${Date.now()}`,
      speaker: 'agent',
      text: openingText,
      timestamp: new Date().toISOString(),
      latency_ms: 480,
      audio_url: audioUrl || undefined,
    });
    snapshot.avg_latency_ms = 480;
    broadcastMonitor('call:turn', { callId, snapshot });

    // If autonomous_sim with autoRun persona is requested, run background conversation loop
    if (mode === 'autonomous_sim' && req.body?.autoRun) {
      void runAutonomousConversationLoop(callId, lead);
    }

    res.json({ callId, snapshot, compliance: gate });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start call.' });
  }
});

async function runAutonomousConversationLoop(callId: string, lead: Lead) {
  const persona =
    activeCalleePersonas.get(callId) ||
    `You are the front desk and practice manager at ${lead.practice_name} (${lead.specialty} in ${lead.state}). Be realistic: start slightly skeptical or busy, ask what it's about or mention you already have a billing company, and if Sarah handles it politely and offers a second-opinion free audit, consider booking one of her offered slots and provide a name, role, and email.`;

  let finalMeta: Record<string, unknown> = {};

  for (let i = 0; i < 5; i++) {
    const snap = activeCalls.get(callId);
    if (!snap || snap.status === 'ended' || store.getConfig().kill_switch_active) break;

    await new Promise((r) => setTimeout(r, 900));
    if (!activeCalls.has(callId) || store.getConfig().kill_switch_active) break;

    try {
      const callee = await simulateCalleePersona({
        personaInstruction: persona,
        history: snap.transcript.map((t) => ({ speaker: t.speaker, text: t.text })),
        practiceName: lead.practice_name,
      });

      const complaintHits = detectComplaintKeywords(callee.text);
      if (complaintHits.length > 0) snap.complaint_flagged = true;
      if (callee.bargeIn) snap.barge_in_count += 1;

      const config = store.getConfig();
      const calleeWavUrl = await synthesizeTtsWav(
        callee.text,
        {
          ...config,
          voice_name: 'Charon',
          voice_style_notes: 'Natural U.S. medical office receptionist or practice manager on phone call',
        },
        `${callId}_c${i + 1}`
      );

      snap.transcript.push({
        id: `c_${Date.now()}`,
        speaker: 'callee',
        text: callee.text,
        timestamp: new Date().toISOString(),
        barge_in: callee.bargeIn,
        audio_url: calleeWavUrl || undefined,
      });
      broadcastMonitor('call:turn', { callId, snapshot: snap });

      if (callee.hangup) {
        finalMeta = { outcome: 'not_interested' };
        break;
      }
      const availableSlots = store.getAvailableSlots();
      const { turn, latencyMs, guardrailViolations } = await generateAgentTurn({
        config,
        lead,
        availableSlots,
        history: snap.transcript.map((t) => ({ speaker: t.speaker, text: t.text })),
        latestCalleeInput: callee.text,
      });

      if (turn.dtmf_digit) {
        snap.transcript.push({
          id: `sys_${Date.now()}`,
          speaker: 'system',
          text: `DTMF sent: ${turn.dtmf_digit}`,
          timestamp: new Date().toISOString(),
          dtmf_sent: turn.dtmf_digit,
        });
      }

      const wavUrl = await synthesizeTtsWav(turn.reply_text, config, `${callId}_t${i + 1}`);
      snap.current_step = turn.current_step;
      snap.objections_heard = Array.from(
        new Set([...snap.objections_heard, ...turn.objections_heard])
      );
      snap.avg_latency_ms = Math.round((snap.avg_latency_ms + latencyMs) / 2);

      snap.transcript.push({
        id: `a_${Date.now()}`,
        speaker: 'agent',
        text: turn.reply_text,
        timestamp: new Date().toISOString(),
        latency_ms: latencyMs,
        audio_url: wavUrl || undefined,
        compliance_warnings: guardrailViolations,
      });

      if (turn.dnc_requested || turn.outcome === 'do_not_call') {
        store.addToDnc({
          phone: snap.phone_dialed,
          source: 'internal_opt_out',
          state: lead.state,
          reason: 'Immediate opt-out requested during call',
        });
      }

      if (turn.outcome === 'meeting_booked' && turn.meeting_slot_id && turn.contact_email) {
        const booked = store.bookCalendarSlot({
          slotId: turn.meeting_slot_id,
          callId,
          practiceName: snap.practice_name,
          contactName: turn.contact_name || 'Practice Manager',
          contactEmail: turn.contact_email,
          platform: config.meeting_platform,
          practiceTimezone: turn.meeting_timezone || snap.time_zone,
        });
        if (booked.success && booked.slot) {
          turn.meeting_datetime = booked.slot.start_iso;
        }
      }

      broadcastMonitor('call:turn', { callId, snapshot: snap });

      finalMeta = {
        outcome: turn.outcome === 'in_progress' ? 'callback_requested' : turn.outcome,
        contact_name: turn.contact_name,
        contact_role: turn.contact_role,
        contact_email: turn.contact_email,
        meeting_datetime: turn.meeting_datetime,
        meeting_timezone: turn.meeting_timezone,
        current_billing_setup: turn.current_billing_setup,
        follow_up_date: turn.follow_up_date,
        notes: turn.notes,
      };

      if (turn.end_call) break;
    } catch (err) {
      snap.transcript.push({
        id: `sys_err_${Date.now()}`,
        speaker: 'system',
        text: `Call pipeline error: ${err instanceof Error ? err.message : 'Unknown error'}`,
        timestamp: new Date().toISOString(),
      });
      break;
    }
  }

  finalizeCallSession(callId, finalMeta as Parameters<typeof finalizeCallSession>[1]);
}

// Interactive turn into an active call (for testing live responses in Monitor)
app.post('/api/calls/:id/turn', async (req, res) => {
  try {
    const callId = req.params.id;
    const snap = activeCalls.get(callId);
    if (!snap) return res.status(404).json({ error: 'Active call session not found.' });

    const calleeText = String(req.body?.text || '').trim();
    const bargeIn = Boolean(req.body?.bargeIn);
    if (!calleeText) return res.status(400).json({ error: 'text is required.' });

    if (bargeIn) snap.barge_in_count += 1;
    if (detectComplaintKeywords(calleeText).length > 0) snap.complaint_flagged = true;

    snap.transcript.push({
      id: `c_${Date.now()}`,
      speaker: 'callee',
      text: calleeText,
      timestamp: new Date().toISOString(),
      barge_in: bargeIn,
    });

    const config = store.getConfig();
    const lead = store.getLead(snap.lead_id) || {
      practice_name: snap.practice_name,
      time_zone: snap.time_zone,
    };
    const { turn, latencyMs, guardrailViolations } = await generateAgentTurn({
      config,
      lead,
      availableSlots: store.getAvailableSlots(),
      history: snap.transcript.map((t) => ({ speaker: t.speaker, text: t.text })),
      latestCalleeInput: calleeText,
    });

    if (turn.dtmf_digit) {
      snap.transcript.push({
        id: `sys_${Date.now()}`,
        speaker: 'system',
        text: `DTMF sent: ${turn.dtmf_digit}`,
        timestamp: new Date().toISOString(),
        dtmf_sent: turn.dtmf_digit,
      });
    }

    const wavUrl = await synthesizeTtsWav(turn.reply_text, config, `${callId}_t${snap.transcript.length}`);
    snap.current_step = turn.current_step;
    snap.objections_heard = Array.from(new Set([...snap.objections_heard, ...turn.objections_heard]));
    snap.avg_latency_ms = Math.round((snap.avg_latency_ms + latencyMs) / 2);

    snap.transcript.push({
      id: `a_${Date.now()}`,
      speaker: 'agent',
      text: turn.reply_text,
      timestamp: new Date().toISOString(),
      latency_ms: latencyMs,
      audio_url: wavUrl || undefined,
      compliance_warnings: guardrailViolations,
    });

    if (turn.dnc_requested || turn.outcome === 'do_not_call') {
      store.addToDnc({
        phone: snap.phone_dialed,
        source: 'internal_opt_out',
        state: 'state' in lead ? lead.state : undefined,
        reason: 'Immediate opt-out requested during interactive call',
      });
    }

    if (turn.outcome === 'meeting_booked' && turn.meeting_slot_id && turn.contact_email) {
      const booked = store.bookCalendarSlot({
        slotId: turn.meeting_slot_id,
        callId,
        practiceName: snap.practice_name,
        contactName: turn.contact_name || 'Practice Manager',
        contactEmail: turn.contact_email,
        platform: config.meeting_platform,
        practiceTimezone: turn.meeting_timezone || snap.time_zone,
      });
      if (booked.success && booked.slot) {
        turn.meeting_datetime = booked.slot.start_iso;
      }
    }

    broadcastMonitor('call:turn', { callId, snapshot: snap });

    if (turn.end_call) {
      const record = finalizeCallSession(callId, {
        outcome: turn.outcome === 'in_progress' ? 'callback_requested' : turn.outcome,
        contact_name: turn.contact_name,
        contact_role: turn.contact_role,
        contact_email: turn.contact_email,
        meeting_datetime: turn.meeting_datetime,
        meeting_timezone: turn.meeting_timezone,
        current_billing_setup: turn.current_billing_setup,
        follow_up_date: turn.follow_up_date,
        notes: turn.notes,
      });
      return res.json({ snapshot: snap, turn, ended: true, record });
    }

    res.json({ snapshot: snap, turn, ended: false });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Turn processing failed.' });
  }
});

app.post('/api/calls/:id/dtmf', (req, res) => {
  const snap = activeCalls.get(req.params.id);
  if (!snap) return res.status(404).json({ error: 'Active call not found.' });
  const digit = String(req.body?.digit || '').slice(0, 1);
  if (!/^[0-9*#]$/.test(digit)) return res.status(400).json({ error: 'Invalid DTMF digit.' });
  snap.status = 'ivr';
  snap.transcript.push({
    id: `dtmf_${Date.now()}`,
    speaker: 'system',
    text: `Manual DTMF tone sent: ${digit}`,
    timestamp: new Date().toISOString(),
    dtmf_sent: digit,
  });
  broadcastMonitor('call:turn', { callId: snap.call_id, snapshot: snap });
  res.json(snap);
});

app.post('/api/calls/:id/transfer', (req, res) => {
  const snap = activeCalls.get(req.params.id);
  if (!snap) return res.status(404).json({ error: 'Active call not found.' });
  const config = store.getConfig();
  snap.status = 'transferring';
  snap.transcript.push({
    id: `xfer_${Date.now()}`,
    speaker: 'system',
    text: `Warm handoff initiated to manager (${config.human_handoff_number || config.callback_number}).`,
    timestamp: new Date().toISOString(),
  });
  const record = finalizeCallSession(snap.call_id, {
    outcome: 'human_requested',
    notes: `Transferred to human manager at ${config.human_handoff_number || config.callback_number}.`,
  });
  res.json({ transferred: true, record });
});

app.post('/api/calls/:id/end', (req, res) => {
  const callId = req.params.id;
  const snap = activeCalls.get(callId);
  if (!snap) return res.status(404).json({ error: 'Active call not found.' });
  const record = finalizeCallSession(callId, req.body || {});
  res.json(record);
});

// 14-Scenario Pre-Launch Test Harness
app.post('/api/tests/run', async (req, res) => {
  try {
    const scenarioId = req.body?.scenarioId ? Number(req.body.scenarioId) : null;
    const config = store.getConfig();
    const availableSlots = store.getAvailableSlots();

    if (scenarioId) {
      const result = await runTestScenario(scenarioId, config, availableSlots);
      return res.json({ results: [result] });
    }

    const results = [];
    for (const spec of FOURTEEN_TEST_SCENARIOS) {
      const r = await runTestScenario(spec.id, config, availableSlots);
      results.push(r);
    }
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Test harness failed.' });
  }
});

// Twilio Webhooks
app.post('/api/twilio/voice', (req, res) => {
  const callId = String(req.query.callId || '');
  const leadId = String(req.query.leadId || '');
  const host = req.headers.host || `localhost:${PORT}`;
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'wss' : 'ws';
  const streamUrl = `${proto}://${host}/ws/twilio-stream`;

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${streamUrl}">
      <Parameter name="callId" value="${callId}" />
      <Parameter name="leadId" value="${leadId}" />
    </Stream>
  </Connect>
</Response>`;
  res.setHeader('Content-Type', 'text/xml');
  res.send(twiml);
});

app.post('/api/twilio/status', (req, res) => {
  const callId = String(req.query.callId || '');
  const callStatus = String(req.body?.CallStatus || '');
  const answeredBy = String(req.body?.AnsweredBy || '');
  if (callId && activeCalls.has(callId)) {
    if (callStatus === 'completed' || callStatus === 'failed' || callStatus === 'busy' || callStatus === 'no-answer') {
      const outcome: CallOutcome =
        answeredBy === 'machine_start'
          ? 'voicemail_left'
          : callStatus === 'no-answer' || callStatus === 'busy'
          ? 'no_answer'
          : 'callback_requested';
      finalizeCallSession(callId, { outcome, notes: `Twilio status: ${callStatus} (${answeredBy || 'human'})` });
    }
  }
  res.sendStatus(204);
});

// ---------------------------------------------------------------------------
// WebSockets: /ws/monitor, /ws/live-voice (Gemini Live), /ws/twilio-stream
// ---------------------------------------------------------------------------

const monitorWss = new WebSocketServer({ noServer: true });
const liveVoiceWss = new WebSocketServer({ noServer: true });
const twilioWss = new WebSocketServer({ noServer: true });

monitorWss.on('connection', (ws) => {
  monitorClients.add(ws);
  ws.send(
    JSON.stringify({
      event: 'snapshot',
      payload: {
        activeCalls: Array.from(activeCalls.values()),
        killSwitchActive: store.getConfig().kill_switch_active,
      },
    })
  );
  ws.on('close', () => monitorClients.delete(ws));
});

// Live Browser Voice Session using Gemini Live API (gemini-4-live)
liveVoiceWss.on('connection', async (clientWs, req) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const leadId = url.searchParams.get('leadId') || '';
  const phoneParam = url.searchParams.get('phone') || '+13125550177';
  const practiceParam = url.searchParams.get('practice') || 'Live Voice Test Clinic';
  const stateParam = url.searchParams.get('state') || 'IL';

  const config = store.getConfig();
  if (config.kill_switch_active) {
    clientWs.send(JSON.stringify({ error: 'Kill switch is active. Calling is paused.' }));
    clientWs.close();
    return;
  }

  let lead = leadId ? store.getLead(leadId) : undefined;
  if (!lead) {
    lead = store.upsertLead({
      practice_name: practiceParam,
      phone: phoneParam,
      state: stateParam,
      specialty: 'Medical Practice',
    });
  }

  const callId = `live_${Date.now()}`;
  const snapshot: LiveSessionSnapshot = {
    call_id: callId,
    lead_id: lead.id,
    practice_name: lead.practice_name,
    phone_dialed: normalizeUsPhone(lead.phone),
    time_zone: resolveTimezone(lead.time_zone, lead.state),
    mode: 'live_voice',
    status: 'in_progress',
    started_at: new Date().toISOString(),
    duration_sec: 0,
    current_step: 'Step 1: Opening',
    transcript: [],
    objections_heard: [],
    barge_in_count: 0,
    avg_latency_ms: 420,
    complaint_flagged: false,
  };

  activeCalls.set(callId, snapshot);
  broadcastMonitor('call:started', snapshot);
  clientWs.send(JSON.stringify({ sessionReady: true, callId, snapshot }));

  let bookedDetails: Partial<CallRecord> = {};
  let finalOutcome: CallOutcome = 'callback_requested';

  const checkCalendarAvailability: FunctionDeclaration = {
    name: 'checkCalendarAvailability',
    description: 'Checks live free calendar slots for MD Claimo manager in the practice time zone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        practiceTimezone: { type: Type.STRING },
      },
    },
  };

  const bookMeetingTool: FunctionDeclaration = {
    name: 'bookMeeting',
    description: 'Books a confirmed meeting slot after capturing name, role, email, date/time, and timezone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        slotId: { type: Type.STRING },
        contactName: { type: Type.STRING },
        contactRole: { type: Type.STRING },
        contactEmail: { type: Type.STRING },
        platform: { type: Type.STRING },
        practiceTimezone: { type: Type.STRING },
      },
      required: ['slotId', 'contactName', 'contactEmail', 'practiceTimezone'],
    },
  };

  const addToDncTool: FunctionDeclaration = {
    name: 'addToDncList',
    description: 'Adds the practice phone number to the Do-Not-Call list immediately when requested.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
      },
    },
  };

  let geminiSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let clientClosed = false;
  const pendingClientMessages: { audio?: string; text?: string }[] = [];
  const liveRecorder = config.recording_enabled ? new LiveAudioTimelineRecorder() : null;

  const safeSendClient = (payload: unknown) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  const appendLiveTurn = (speaker: 'agent' | 'callee', chunkText: string) => {
    const last = snapshot.transcript[snapshot.transcript.length - 1];
    if (last && last.speaker === speaker) {
      last.text = `${last.text}${chunkText}`;
    } else {
      snapshot.transcript.push({
        id: `${speaker}_${Date.now()}`,
        speaker,
        text: chunkText,
        timestamp: new Date().toISOString(),
      });
    }
  };

  clientWs.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString()) as { audio?: string; text?: string };
      if (!geminiSession) {
        if (pendingClientMessages.length < 100) pendingClientMessages.push(msg);
        return;
      }
      if (msg.audio) {
        liveRecorder?.appendCalleePcm16k(msg.audio);
        geminiSession.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.text) {
        appendLiveTurn('callee', msg.text);
        if (detectComplaintKeywords(msg.text).length > 0) snapshot.complaint_flagged = true;
        broadcastMonitor('call:turn', { callId, snapshot });
        geminiSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text }] }],
          turnComplete: true,
        });
      }
    } catch {
      // ignore malformed frame
    }
  });

  clientWs.on('close', () => {
    clientClosed = true;
    geminiSession?.close();
    const recordedUrl = liveRecorder?.saveWav(store.getAudioDir(), `${callId}_full.wav`) || '';
    if (activeCalls.has(callId)) {
      finalizeCallSession(callId, {
        outcome: finalOutcome,
        ...bookedDetails,
        recording_url: recordedUrl,
        notes: 'Live browser voice call completed via Gemini Live.',
      });
    }
  });

  try {
    const slots = store.getAvailableSlots();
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
        tools: [{ functionDeclarations: [checkCalendarAvailability, bookMeetingTool, addToDncTool] }],
        systemInstruction: buildMasterSystemPrompt(config, lead, slots),
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;

          if (content?.inputTranscription?.text) {
            const text = content.inputTranscription.text;
            if (detectComplaintKeywords(text).length > 0) snapshot.complaint_flagged = true;
            appendLiveTurn('callee', text);
            safeSendClient({ inputTranscript: text });
            broadcastMonitor('call:turn', { callId, snapshot });
          }

          if (content?.outputTranscription?.text) {
            const text = content.outputTranscription.text;
            appendLiveTurn('agent', text);
            safeSendClient({ outputTranscript: text });
            broadcastMonitor('call:turn', { callId, snapshot });
          }

          if (content?.interrupted) {
            liveRecorder?.markInterrupted();
            snapshot.barge_in_count += 1;
            safeSendClient({ interrupted: true });
            broadcastMonitor('call:turn', { callId, snapshot });
          }

          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              liveRecorder?.appendAgentPcm24k(part.inlineData.data);
              safeSendClient({ audio: part.inlineData.data });
            }
          }

          for (const call of message.toolCall?.functionCalls ?? []) {
            let toolResult: Record<string, unknown> = { ok: true };
            if (call.name === 'checkCalendarAvailability') {
              const free: CalendarSlot[] = store.getAvailableSlots();
              toolResult = { availableSlots: free.slice(0, 4) };
            } else if (call.name === 'bookMeeting') {
              const args = (call.args || {}) as Record<string, string>;
              const res = store.bookCalendarSlot({
                slotId: args.slotId,
                callId,
                practiceName: snapshot.practice_name,
                contactName: args.contactName,
                contactEmail: args.contactEmail,
                platform: args.platform === 'phone' ? 'phone' : 'video',
                practiceTimezone: args.practiceTimezone || snapshot.time_zone,
              });
              if (res.success && res.slot) {
                finalOutcome = 'meeting_booked';
                bookedDetails = {
                  contact_name: args.contactName,
                  contact_role: args.contactRole || 'Manager',
                  contact_email: args.contactEmail,
                  meeting_datetime: res.slot.start_iso,
                  meeting_timezone: args.practiceTimezone || snapshot.time_zone,
                };
              }
              toolResult = res;
              safeSendClient({ toolEvent: 'meeting_booked', detail: res });
            } else if (call.name === 'addToDncList') {
              const args = (call.args || {}) as Record<string, string>;
              store.addToDnc({
                phone: snapshot.phone_dialed,
                source: 'internal_opt_out',
                state: lead?.state,
                reason: args.reason || 'Opt-out during live voice session',
              });
              finalOutcome = 'do_not_call';
              toolResult = { dncAdded: true };
              safeSendClient({ toolEvent: 'do_not_call', detail: toolResult });
            }

            geminiSession?.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name: call.name,
                  response: toolResult,
                },
              ],
            });
          }
        },
        onerror: (err) => {
          safeSendClient({
            error: err instanceof Error ? err.message : 'Gemini Live session error',
          });
        },
        onclose: (ev) => {
          if (!clientClosed && ev?.reason) {
            safeSendClient({
              error: `Live voice session closed (${ev.code}): ${ev.reason}`,
            });
          }
        },
      },
    });

    if (clientClosed) {
      geminiSession.close();
      return;
    }

    while (pendingClientMessages.length > 0) {
      const m = pendingClientMessages.shift()!;
      if (m.audio) {
        liveRecorder?.appendCalleePcm16k(m.audio);
        geminiSession.sendRealtimeInput({
          audio: { data: m.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      }
    }

    // Kick off greeting immediately when callee answers
    geminiSession.sendRealtimeInput({
      text: 'The clinic just answered the phone. Deliver your Step 1 opening greeting now.',
    });
  } catch (err) {
    safeSendClient({
      error: err instanceof Error ? err.message : 'Unable to initialize Gemini Live session.',
    });
    finalizeCallSession(callId, { outcome: 'no_answer', notes: 'Live session failed to connect.' });
    clientWs.close();
  }
});

twilioWss.on('connection', (ws) => {
  void handleTwilioMediaStream(
    ws,
    (callId, speaker, text) => {
      const snap = activeCalls.get(callId);
      if (!snap) return;
      snap.transcript.push({
        id: `tw_${Date.now()}`,
        speaker,
        text,
        timestamp: new Date().toISOString(),
      });
      broadcastMonitor('call:turn', { callId, snapshot: snap });
    },
    (callId, recordingUrl) => {
      const finalized = store.getCall(callId);
      if (finalized) {
        finalized.recording_url = recordingUrl;
        store.save();
        broadcastMonitor('call:recording_saved', { callId, recordingUrl });
      } else {
        const snap = activeCalls.get(callId);
        if (snap) {
          snap.transcript.push({
            id: `tw_rec_${Date.now()}`,
            speaker: 'system',
            text: 'Full call audio recording saved.',
            timestamp: new Date().toISOString(),
            audio_url: recordingUrl,
          });
        }
      }
    }
  );
});

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url || '/', 'http://localhost').pathname;
  if (pathname === '/ws/monitor') {
    monitorWss.handleUpgrade(request, socket, head, (ws) => {
      monitorWss.emit('connection', ws, request);
    });
  } else if (pathname === '/ws/live-voice') {
    liveVoiceWss.handleUpgrade(request, socket, head, (ws) => {
      liveVoiceWss.emit('connection', ws, request);
    });
  } else if (pathname === '/ws/twilio-stream') {
    twilioWss.handleUpgrade(request, socket, head, (ws) => {
      twilioWss.emit('connection', ws, request);
    });
  }
  // Allow Vite or other non-matching upgrade requests to pass without forcibly destroying Vite HMR
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite Dev Middleware in dev, dist/ in production)
// ---------------------------------------------------------------------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Calling Agent server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
