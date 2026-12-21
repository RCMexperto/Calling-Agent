import fs from 'fs';
import path from 'path';
import {
  AgentConfig,
  CalendarSlot,
  CallRecord,
  DncEntry,
  KpiSummary,
  Lead,
} from '../src/types/agent.ts';
import { normalizeUsPhone, resolveTimezone } from './compliance.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const DB_PATH = path.join(DATA_DIR, 'md_claimo_db.json');

export interface DatabaseState {
  config: AgentConfig;
  leads: Lead[];
  calls: CallRecord[];
  dncList: DncEntry[];
  calendarSlots: CalendarSlot[];
}

function generateUpcomingSlots(managerName: string): CalendarSlot[] {
  const slots: CalendarSlot[] = [];
  const now = new Date();
  let addedDays = 0;
  let offset = 1;

  while (addedDays < 4 && offset < 14) {
    const d = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
    offset++;
    const day = d.getUTCDay();
    if (day === 0 || day === 6) continue;
    addedDays++;

    // 10:00 AM EST (15:00 UTC) and 2:00 PM EST (19:00 UTC)
    for (const utcHour of [15, 19]) {
      const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), utcHour, 0, 0));
      const end = new Date(start.getTime() + 20 * 60 * 1000);
      slots.push({
        id: `slot_${start.toISOString().slice(0, 13)}`,
        start_iso: start.toISOString(),
        end_iso: end.toISOString(),
        manager_name: managerName,
      });
    }
  }
  return slots;
}

export const DEFAULT_APPROVED_SERVICES: string[] = [
  'Eligibility & Benefits Verification (Advance & Real-Time)',
  'Medical Coding & Charge Audit (CPT / ICD-10 / HCPCS)',
  'Charge Entry, Claim Scrubbing & Clearinghouse Submission',
  'ERA / EOB Payment Posting & Reconciliation',
  'Insurance A/R Follow-Up & Aging Recovery',
  'Denial Management & Payer Appeals',
  'Underpayment & Fee-Schedule Variance Auditing',
  'Provider Credentialing, CAQH/PECOS & Payer Contracting',
  'Prior Authorization & Referral Management',
  'Patient Billing, Statements & Self-Pay Support',
  'Patient Scheduling & Front-Desk Intake',
  'Monthly Financial & RCM KPI Reporting',
  'Free Practice Medical Billing Audit (No Commitment)',
];

function createInitialState(): DatabaseState {
  const now = new Date();
  const managerName = 'David Miller (RCM Director)';
  const slots = generateUpcomingSlots(managerName);

  return {
    config: {
      company_name: 'MD Claimo',
      agent_name: 'Sarah',
      voice_name: 'Zephyr',
      voice_style_notes: 'Elite, warm, deeply magnetic, highly confident, persuasive American English sales closer tone with warm inflections and irresistible rapport-building pacing',
      callback_number: '+13125550190',
      company_email: 'audits@mdclaimo.com',
      verified_facts: '',
      approved_services: [...DEFAULT_APPROVED_SERVICES],
      manager_name: managerName,
      meeting_length_min: 20,
      meeting_platform: 'video',
      recording_enabled: true,
      retention_days: 90,
      human_handoff_number: '+13125550199',
      max_call_duration_sec: 360,
      max_hold_sec: 180,
      voicemail_cooldown_days: 7,
      max_retry_attempts: 3,
      retry_spacing_days: 2,
      legal_review_approved: false,
      legal_reviewer_name: '',
      legal_review_date: '',
      kill_switch_active: false,
      bypass_hours_for_testing: true,
    },
    leads: [
      {
        id: 'lead_101',
        practice_name: 'Heartland Orthopedic Associates',
        phone: '+13125550142',
        time_zone: 'America/Chicago',
        specialty: 'Orthopedic Surgery',
        state: 'IL',
        doctor_name: 'Dr. Marcus Vance',
        contact_email: 's.reyes@heartlandortho.example',
        attempts: 0,
        status: 'queued',
        created_at: new Date(now.getTime() - 86400 * 1000).toISOString(),
      },
      {
        id: 'lead_102',
        practice_name: 'Suncoast Cardiology Clinic',
        phone: '+18135550164',
        time_zone: 'America/New_York',
        specialty: 'Cardiology',
        state: 'FL',
        doctor_name: 'Dr. Elena Rostova',
        attempts: 0,
        status: 'queued',
        created_at: new Date(now.getTime() - 72000 * 1000).toISOString(),
      },
      {
        id: 'lead_103',
        practice_name: 'Lone Star Family Medicine',
        phone: '+15125550188',
        time_zone: 'America/Chicago',
        specialty: 'Family Medicine',
        state: 'TX',
        doctor_name: 'Dr. Carlos Mendez',
        attempts: 1,
        last_attempt_at: new Date(now.getTime() - 5 * 24 * 3600 * 1000).toISOString(),
        last_attempt_period: 'afternoon',
        status: 'queued',
        last_outcome: 'email_requested',
        created_at: new Date(now.getTime() - 5 * 86400 * 1000).toISOString(),
      },
      {
        id: 'lead_104',
        practice_name: 'Pacific Coast Dermatology',
        phone: '+14155550127',
        time_zone: 'America/Los_Angeles',
        specialty: 'Dermatology',
        state: 'CA',
        doctor_name: 'Dr. Hannah Park',
        attempts: 0,
        status: 'queued',
        created_at: new Date(now.getTime() - 36000 * 1000).toISOString(),
      },
      {
        id: 'lead_105',
        practice_name: 'Sonoran Pain & Spine Center',
        phone: '+16025550153',
        time_zone: 'America/Phoenix',
        specialty: 'Pain Management',
        state: 'AZ',
        doctor_name: 'Dr. Aaron Patel',
        attempts: 1,
        last_attempt_at: new Date(now.getTime() - 3 * 24 * 3600 * 1000).toISOString(),
        last_attempt_period: 'morning',
        last_voicemail_at: new Date(now.getTime() - 3 * 24 * 3600 * 1000).toISOString(),
        status: 'queued',
        last_outcome: 'voicemail_left',
        created_at: new Date(now.getTime() - 3 * 86400 * 1000).toISOString(),
      },
      {
        id: 'lead_106',
        practice_name: 'Empire State Internal Medicine',
        phone: '+12125550195',
        time_zone: 'America/New_York',
        specialty: 'Internal Medicine',
        state: 'NY',
        attempts: 1,
        last_attempt_at: new Date(now.getTime() - 6 * 3600 * 1000).toISOString(),
        status: 'dnc_blocked',
        last_outcome: 'do_not_call',
        created_at: new Date(now.getTime() - 12 * 3600 * 1000).toISOString(),
      },
    ],
    dncList: [
      {
        id: 'dnc_seed_1',
        phone: '+12125550195',
        source: 'internal_opt_out',
        state: 'NY',
        reason: 'Caller requested removal during pilot outreach',
        added_at: new Date(now.getTime() - 6 * 3600 * 1000).toISOString(),
      },
      {
        id: 'dnc_seed_2',
        phone: '+18005550100',
        source: 'national_registry',
        reason: 'National DNC Registry sample blocklist entry',
        added_at: new Date(now.getTime() - 48 * 3600 * 1000).toISOString(),
      },
    ],
    calendarSlots: slots,
    calls: [],
  };
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

class Store {
  private state: DatabaseState;

  constructor() {
    ensureDirs();
    if (fs.existsSync(DB_PATH)) {
      try {
        const raw = fs.readFileSync(DB_PATH, 'utf-8');
        this.state = JSON.parse(raw) as DatabaseState;
        if (!Array.isArray(this.state.config.approved_services) || this.state.config.approved_services.length === 0) {
          this.state.config.approved_services = [...DEFAULT_APPROVED_SERVICES];
          this.save();
        }
        // Refresh slots if all are in the past
        const nowMs = Date.now();
        const hasFuture = this.state.calendarSlots.some((s) => new Date(s.start_iso).getTime() > nowMs);
        if (!hasFuture) {
          this.state.calendarSlots.push(...generateUpcomingSlots(this.state.config.manager_name));
          this.save();
        }
      } catch {
        this.state = createInitialState();
        this.save();
      }
    } else {
      this.state = createInitialState();
      this.save();
    }
  }

  save() {
    ensureDirs();
    fs.writeFileSync(DB_PATH, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  getAudioDir() {
    ensureDirs();
    return AUDIO_DIR;
  }

  getState() {
    return this.state;
  }

  getConfig(): AgentConfig {
    return this.state.config;
  }

  updateConfig(patch: Partial<AgentConfig>): AgentConfig {
    this.state.config = { ...this.state.config, ...patch };
    this.save();
    return this.state.config;
  }

  getLeads(): Lead[] {
    return this.state.leads;
  }

  getLead(id: string): Lead | undefined {
    return this.state.leads.find((l) => l.id === id);
  }

  upsertLead(input: {
    practice_name: string;
    phone: string;
    time_zone?: string;
    specialty?: string;
    state?: string;
    doctor_name?: string;
    contact_email?: string;
  }): Lead {
    const normalized = normalizeUsPhone(input.phone);
    const existing = this.state.leads.find((l) => normalizeUsPhone(l.phone) === normalized);
    const tz = resolveTimezone(input.time_zone, input.state);
    if (existing) {
      existing.practice_name = input.practice_name || existing.practice_name;
      existing.time_zone = tz;
      existing.specialty = input.specialty || existing.specialty;
      existing.state = (input.state || existing.state || '').toUpperCase();
      if (input.doctor_name) existing.doctor_name = input.doctor_name;
      if (input.contact_email) existing.contact_email = input.contact_email;
      this.save();
      return existing;
    }

    const isDnc = this.state.dncList.some((d) => normalizeUsPhone(d.phone) === normalized);
    const lead: Lead = {
      id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      practice_name: input.practice_name.trim() || 'Medical Practice',
      phone: normalized || input.phone,
      time_zone: tz,
      specialty: input.specialty?.trim() || 'General Practice',
      state: (input.state || '').trim().toUpperCase() || 'NY',
      doctor_name: input.doctor_name?.trim(),
      contact_email: input.contact_email?.trim(),
      attempts: 0,
      status: isDnc ? 'dnc_blocked' : 'queued',
      created_at: new Date().toISOString(),
    };
    this.state.leads.unshift(lead);
    this.save();
    return lead;
  }

  deleteLead(id: string) {
    this.state.leads = this.state.leads.filter((l) => l.id !== id);
    this.save();
  }

  getDncList(): DncEntry[] {
    return this.state.dncList;
  }

  addToDnc(entry: { phone: string; source: DncEntry['source']; state?: string; reason: string }): DncEntry {
    const normalized = normalizeUsPhone(entry.phone);
    const existing = this.state.dncList.find((d) => normalizeUsPhone(d.phone) === normalized);
    if (existing) return existing;

    const item: DncEntry = {
      id: `dnc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      phone: normalized || entry.phone,
      source: entry.source,
      state: entry.state,
      reason: entry.reason,
      added_at: new Date().toISOString(),
    };
    this.state.dncList.unshift(item);

    for (const l of this.state.leads) {
      if (normalizeUsPhone(l.phone) === normalized) {
        l.status = 'dnc_blocked';
        l.last_outcome = 'do_not_call';
      }
    }
    this.save();
    return item;
  }

  removeDnc(id: string) {
    const removed = this.state.dncList.find((d) => d.id === id);
    this.state.dncList = this.state.dncList.filter((d) => d.id !== id);
    if (removed) {
      const normalized = normalizeUsPhone(removed.phone);
      for (const l of this.state.leads) {
        if (normalizeUsPhone(l.phone) === normalized && l.status === 'dnc_blocked') {
          l.status = 'queued';
        }
      }
    }
    this.save();
  }

  getCalls(): CallRecord[] {
    return this.state.calls;
  }

  getCall(id: string): CallRecord | undefined {
    return this.state.calls.find((c) => c.id === id);
  }

  addCall(record: CallRecord) {
    this.state.calls.unshift(record);
    this.save();
  }

  getAvailableSlots(): CalendarSlot[] {
    const now = Date.now();
    return this.state.calendarSlots.filter(
      (s) => !s.booked_by_call_id && new Date(s.start_iso).getTime() > now
    );
  }

  getAllSlots(): CalendarSlot[] {
    return this.state.calendarSlots;
  }

  addCalendarSlot(startIso: string, durationMin = 20): CalendarSlot {
    const start = new Date(startIso);
    const end = new Date(start.getTime() + durationMin * 60 * 1000);
    const slot: CalendarSlot = {
      id: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      start_iso: start.toISOString(),
      end_iso: end.toISOString(),
      manager_name: this.state.config.manager_name,
    };
    this.state.calendarSlots.push(slot);
    this.state.calendarSlots.sort((a, b) => a.start_iso.localeCompare(b.start_iso));
    this.save();
    return slot;
  }

  bookCalendarSlot(params: {
    slotId: string;
    callId: string;
    practiceName: string;
    contactName: string;
    contactEmail: string;
    platform: 'phone' | 'video';
    practiceTimezone: string;
  }): { success: boolean; error?: string; slot?: CalendarSlot } {
    const slot = this.state.calendarSlots.find((s) => s.id === params.slotId);
    if (!slot) {
      return { success: false, error: 'Selected calendar slot not found.' };
    }
    if (slot.booked_by_call_id) {
      return { success: false, error: 'Double-booking prevented: this slot is already booked.' };
    }
    if (!params.contactName || !params.contactEmail || !params.practiceTimezone) {
      return { success: false, error: 'Hard Limit 12: Confirmed name, email, and time zone are required before booking.' };
    }

    slot.booked_by_call_id = params.callId;
    slot.booked_practice = params.practiceName;
    slot.contact_name = params.contactName;
    slot.contact_email = params.contactEmail;
    slot.platform = params.platform;
    slot.practice_timezone = params.practiceTimezone;
    slot.confirmation_sent_at = new Date().toISOString();
    slot.reminder_24h_scheduled = true;
    slot.reminder_1h_scheduled = true;
    slot.meeting_link =
      params.platform === 'video'
        ? `https://meet.mdclaimo.example/${slot.id}`
        : this.state.config.callback_number;
    slot.reschedule_link = `https://cal.mdclaimo.example/reschedule/${slot.id}`;
    this.save();
    return { success: true, slot };
  }

  computeKpis(): KpiSummary {
    const calls = this.state.calls;
    const total = calls.length;
    const answered = calls.filter((c) => c.outcome !== 'no_answer' && c.outcome !== 'voicemail_left').length;
    const passedGatekeeper = calls.filter((c) =>
      ['meeting_booked', 'not_interested', 'human_requested', 'callback_requested'].includes(c.outcome)
    ).length;
    const booked = calls.filter((c) => c.outcome === 'meeting_booked').length;
    const optOuts = calls.filter((c) => c.outcome === 'do_not_call').length;
    const flagged = calls.filter((c) => c.complaint_flagged).length;
    const avgDuration =
      total > 0 ? Math.round(calls.reduce((acc, c) => acc + c.call_duration_sec, 0) / total) : 0;

    const objMap = new Map<string, number>();
    const outMap = new Map<string, number>();
    for (const c of calls) {
      outMap.set(c.outcome, (outMap.get(c.outcome) || 0) + 1);
      for (const obj of c.objections_heard) {
        if (!obj) continue;
        objMap.set(obj, (objMap.get(obj) || 0) + 1);
      }
    }

    return {
      calls_dialed: total,
      calls_answered: answered,
      answer_rate_pct: total > 0 ? Math.round((answered / total) * 100) : 0,
      gatekeeper_passthrough_rate_pct: answered > 0 ? Math.round((passedGatekeeper / answered) * 100) : 0,
      meetings_booked: booked,
      booking_rate_pct: answered > 0 ? Math.round((booked / answered) * 100) : 0,
      show_up_rate_pct: booked > 0 ? 100 : 0,
      opt_outs: optOuts,
      complaint_flagged_count: flagged,
      opt_out_complaint_rate_pct: total > 0 ? Number((((optOuts + flagged) / total) * 100).toFixed(1)) : 0,
      avg_call_length_sec: avgDuration,
      pilot_target: 100,
      top_objections: Array.from(objMap.entries())
        .map(([objection, count]) => ({ objection, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6),
      outcome_breakdown: Array.from(outMap.entries())
        .map(([outcome, count]) => ({ outcome, count }))
        .sort((a, b) => b.count - a.count),
    };
  }
}

export const store = new Store();
