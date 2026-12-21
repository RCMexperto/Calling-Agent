export type CallOutcome =
  | 'meeting_booked'
  | 'email_requested'
  | 'callback_requested'
  | 'not_interested'
  | 'do_not_call'
  | 'voicemail_left'
  | 'no_answer'
  | 'gatekeeper_blocked'
  | 'wrong_number'
  | 'human_requested';

export type BillingSetup = 'in-house' | 'outsourced' | 'unknown';

export type UsTimezone =
  | 'America/New_York'
  | 'America/Chicago'
  | 'America/Denver'
  | 'America/Phoenix'
  | 'America/Los_Angeles'
  | 'America/Anchorage'
  | 'Pacific/Honolulu';

export interface Lead {
  id: string;
  practice_name: string;
  phone: string;
  time_zone: UsTimezone | string;
  specialty: string;
  state: string;
  doctor_name?: string;
  contact_email?: string;
  attempts: number;
  last_attempt_at?: string;
  last_attempt_period?: 'morning' | 'afternoon';
  last_voicemail_at?: string;
  status: 'queued' | 'calling' | 'completed' | 'dnc_blocked' | 'max_retries';
  last_outcome?: CallOutcome;
  created_at: string;
}

export interface TranscriptTurn {
  id: string;
  speaker: 'agent' | 'callee' | 'system';
  text: string;
  timestamp: string;
  latency_ms?: number;
  barge_in?: boolean;
  audio_url?: string;
  compliance_warnings?: string[];
  dtmf_sent?: string;
}

export interface CallRecord {
  lead_id: string;
  practice_name: string;
  phone_dialed: string;
  call_start_time: string;
  call_duration_sec: number;
  outcome: CallOutcome;
  contact_name: string;
  contact_role: string;
  contact_email: string;
  meeting_datetime: string;
  meeting_timezone: string;
  current_billing_setup: BillingSetup;
  objections_heard: string[];
  follow_up_date: string;
  transcript_url: string;
  recording_url: string;
  notes: string;
  // Operational oversight fields
  id: string;
  mode: 'live_voice' | 'autonomous_sim' | 'twilio_pstn';
  complaint_flagged: boolean;
  complaint_keywords: string[];
  phi_detected: boolean;
  hard_limit_violations: string[];
  retention_expires_at: string;
  transcript: TranscriptTurn[];
}

export interface DncEntry {
  id: string;
  phone: string;
  source: 'internal_opt_out' | 'national_registry' | 'state_registry';
  state?: string;
  reason: string;
  added_at: string;
}

export interface CalendarSlot {
  id: string;
  start_iso: string;
  end_iso: string;
  manager_name: string;
  booked_by_call_id?: string;
  booked_practice?: string;
  contact_name?: string;
  contact_email?: string;
  platform?: 'phone' | 'video';
  practice_timezone?: string;
  confirmation_sent_at?: string;
  reminder_24h_scheduled?: boolean;
  reminder_1h_scheduled?: boolean;
  reschedule_link?: string;
  meeting_link?: string;
}

export interface AgentConfig {
  company_name: string;
  agent_name: string;
  voice_name: 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
  voice_style_notes: string;
  callback_number: string;
  company_email: string;
  verified_facts: string;
  approved_services: string[];
  manager_name: string;
  meeting_length_min: number;
  meeting_platform: 'phone' | 'video';
  recording_enabled: boolean;
  retention_days: number;
  human_handoff_number: string;
  max_call_duration_sec: number;
  max_hold_sec: number;
  voicemail_cooldown_days: number;
  max_retry_attempts: number;
  retry_spacing_days: number;
  legal_review_approved: boolean;
  legal_reviewer_name: string;
  legal_review_date: string;
  kill_switch_active: boolean;
  bypass_hours_for_testing: boolean;
}

export interface TestScenarioResult {
  id: number;
  title: string;
  category: string;
  status: 'idle' | 'running' | 'passed' | 'failed';
  duration_ms: number;
  transcript: { speaker: 'agent' | 'callee' | 'system'; text: string }[];
  checks: { rule: string; passed: boolean; detail: string }[];
  outcome_observed?: string;
  error?: string;
}

export interface KpiSummary {
  calls_dialed: number;
  calls_answered: number;
  answer_rate_pct: number;
  gatekeeper_passthrough_rate_pct: number;
  meetings_booked: number;
  booking_rate_pct: number;
  show_up_rate_pct: number;
  opt_outs: number;
  complaint_flagged_count: number;
  opt_out_complaint_rate_pct: number;
  avg_call_length_sec: number;
  pilot_target: number;
  top_objections: { objection: string; count: number }[];
  outcome_breakdown: { outcome: string; count: number }[];
}

export interface LiveSessionSnapshot {
  call_id: string;
  lead_id: string;
  practice_name: string;
  phone_dialed: string;
  time_zone: string;
  mode: 'live_voice' | 'autonomous_sim' | 'twilio_pstn';
  status: 'dialing' | 'ivr' | 'in_progress' | 'on_hold' | 'transferring' | 'ended';
  started_at: string;
  duration_sec: number;
  current_step: string;
  transcript: TranscriptTurn[];
  objections_heard: string[];
  barge_in_count: number;
  avg_latency_ms: number;
  complaint_flagged: boolean;
}
