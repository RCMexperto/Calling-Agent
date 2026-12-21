import { AgentConfig, DncEntry, Lead } from '../src/types/agent.ts';

const STATE_TO_TIMEZONE: Record<string, string> = {
  CT: 'America/New_York', DC: 'America/New_York', DE: 'America/New_York', FL: 'America/New_York',
  GA: 'America/New_York', IN: 'America/New_York', KY: 'America/New_York', MA: 'America/New_York',
  MD: 'America/New_York', ME: 'America/New_York', MI: 'America/New_York', NC: 'America/New_York',
  NH: 'America/New_York', NJ: 'America/New_York', NY: 'America/New_York', OH: 'America/New_York',
  PA: 'America/New_York', RI: 'America/New_York', SC: 'America/New_York', VA: 'America/New_York',
  VT: 'America/New_York', WV: 'America/New_York',
  AL: 'America/Chicago', AR: 'America/Chicago', IA: 'America/Chicago', IL: 'America/Chicago',
  KS: 'America/Chicago', LA: 'America/Chicago', MN: 'America/Chicago', MO: 'America/Chicago',
  MS: 'America/Chicago', ND: 'America/Chicago', NE: 'America/Chicago', OK: 'America/Chicago',
  SD: 'America/Chicago', TN: 'America/Chicago', TX: 'America/Chicago', WI: 'America/Chicago',
  AZ: 'America/Phoenix', CO: 'America/Denver', ID: 'America/Denver', MT: 'America/Denver',
  NM: 'America/Denver', UT: 'America/Denver', WY: 'America/Denver',
  CA: 'America/Los_Angeles', NV: 'America/Los_Angeles', OR: 'America/Los_Angeles', WA: 'America/Los_Angeles',
  AK: 'America/Anchorage', HI: 'Pacific/Honolulu',
};

const ALL_PARTY_CONSENT_STATES = new Set([
  'CA', 'CT', 'FL', 'IL', 'MD', 'MA', 'MI', 'MT', 'NV', 'NH', 'PA', 'WA',
]);

export function isTestShortcode(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 3 && digits.length <= 7;
}

export function normalizeUsPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 3 && digits.length <= 7) return digits;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (raw.startsWith('+') && digits.length >= 10) return `+${digits}`;
  return digits ? `+1${digits.slice(-10)}` : '';
}

export function isValidUsPhone(raw: string): boolean {
  const normalized = normalizeUsPhone(raw);
  return /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(normalized);
}

export function resolveTimezone(tzOrAbbr?: string, state?: string): string {
  const cleaned = (tzOrAbbr || '').trim().toUpperCase();
  const aliasMap: Record<string, string> = {
    EST: 'America/New_York', EDT: 'America/New_York', EASTERN: 'America/New_York',
    CST: 'America/Chicago', CDT: 'America/Chicago', CENTRAL: 'America/Chicago',
    MST: 'America/Denver', MDT: 'America/Denver', MOUNTAIN: 'America/Denver',
    PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles', PACIFIC: 'America/Los_Angeles',
    AKST: 'America/Anchorage', ALASKA: 'America/Anchorage',
    HST: 'Pacific/Honolulu', HAWAII: 'Pacific/Honolulu',
  };
  if (aliasMap[cleaned]) return aliasMap[cleaned];
  if (tzOrAbbr && tzOrAbbr.includes('/')) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tzOrAbbr });
      return tzOrAbbr;
    } catch {
      // fall through
    }
  }
  const st = (state || '').trim().toUpperCase();
  if (STATE_TO_TIMEZONE[st]) return STATE_TO_TIMEZONE[st];
  return 'America/New_York';
}

export function isUsFederalHoliday(year: number, month1To12: number, day: number): string | null {
  const dateStr = `${year}-${String(month1To12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const nthWeekday = (m: number, weekday0Sun: number, nth: number) => {
    const first = new Date(Date.UTC(year, m - 1, 1));
    const offset = (weekday0Sun - first.getUTCDay() + 7) % 7;
    return 1 + offset + (nth - 1) * 7;
  };
  const lastWeekday = (m: number, weekday0Sun: number) => {
    const last = new Date(Date.UTC(year, m, 0));
    const offset = (last.getUTCDay() - weekday0Sun + 7) % 7;
    return last.getUTCDate() - offset;
  };

  const fixed: Record<string, string> = {
    [`${year}-01-01`]: "New Year's Day",
    [`${year}-06-19`]: 'Juneteenth',
    [`${year}-07-04`]: 'Independence Day',
    [`${year}-11-11`]: 'Veterans Day',
    [`${year}-12-25`]: 'Christmas Day',
  };
  if (fixed[dateStr]) return fixed[dateStr];
  if (month1To12 === 1 && day === nthWeekday(1, 1, 3)) return 'MLK Jr. Day';
  if (month1To12 === 2 && day === nthWeekday(2, 1, 3)) return "Presidents' Day";
  if (month1To12 === 5 && day === lastWeekday(5, 1)) return 'Memorial Day';
  if (month1To12 === 9 && day === nthWeekday(9, 1, 1)) return 'Labor Day';
  if (month1To12 === 10 && day === nthWeekday(10, 1, 2)) return 'Columbus Day';
  if (month1To12 === 11 && day === nthWeekday(11, 4, 4)) return 'Thanksgiving Day';
  return null;
}

export function getLocalTimeDetails(timeZone: string, now = new Date()) {
  const tz = resolveTimezone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const weekday = get('weekday');
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(get('minute'));

  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  const holiday = isUsFederalHoliday(year, month, day);
  const inCallingWindow = !isWeekend && !holiday && hour >= 9 && hour < 17;
  const greeting: 'morning' | 'afternoon' = hour < 12 ? 'morning' : 'afternoon';
  const timeOfDayPeriod: 'morning' | 'afternoon' = hour < 12 ? 'morning' : 'afternoon';

  const formattedLocal = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(now);

  return {
    timeZone: tz,
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    isWeekend,
    holiday,
    inCallingWindow,
    greeting,
    timeOfDayPeriod,
    formattedLocal,
  };
}

export interface ComplianceGateResult {
  allowed: boolean;
  reasons: string[];
  warnings: string[];
  localTimeFormatted: string;
  allPartyConsentState: boolean;
  normalizedPhone: string;
}

export function evaluateComplianceGate(
  lead: Lead,
  config: AgentConfig,
  dncList: DncEntry[],
  options?: { isLivePstn?: boolean; now?: Date }
): ComplianceGateResult {
  const now = options?.now ?? new Date();
  const isLivePstn = options?.isLivePstn ?? false;
  const normalizedPhone = normalizeUsPhone(lead.phone);
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (config.kill_switch_active) {
    reasons.push('Kill switch is active: all outbound dialing is paused.');
  }

  if (isLivePstn && !config.legal_review_approved) {
    reasons.push('Live PSTN dialing requires U.S. TCPA/healthcare legal review approval in Settings.');
  }

  if (!isValidUsPhone(normalizedPhone)) {
    if (!isLivePstn && isTestShortcode(lead.phone)) {
      warnings.push(
        `Sandbox test number (${normalizedPhone}): switch to a 10-digit U.S. NANP number before live PSTN dialing.`
      );
    } else {
      reasons.push(`Invalid U.S. phone format (${lead.phone}). Expected 10-digit NANP number.`);
    }
  }

  const dncHit = dncList.find((d) => normalizeUsPhone(d.phone) === normalizedPhone);
  if (dncHit) {
    reasons.push(`Blocked by ${dncHit.source.replace(/_/g, ' ')}: ${dncHit.reason}`);
  }

  const allowTestBypass = config.bypass_hours_for_testing && !isLivePstn;

  if (lead.last_outcome === 'meeting_booked') {
    if (allowTestBypass) {
      warnings.push('Testing bypass active: meeting already booked for this practice.');
    } else {
      reasons.push('Stopped: meeting already booked for this practice.');
    }
  } else if (lead.last_outcome === 'not_interested') {
    if (allowTestBypass) {
      warnings.push('Testing bypass active: practice previously declined.');
    } else {
      reasons.push('Stopped: practice previously declined.');
    }
  } else if (lead.last_outcome === 'do_not_call') {
    reasons.push('Stopped: practice requested Do-Not-Call.');
  }

  if (lead.attempts >= config.max_retry_attempts) {
    if (allowTestBypass) {
      warnings.push(`Testing bypass active: max retry limit reached (${lead.attempts}/${config.max_retry_attempts} attempts).`);
    } else {
      reasons.push(`Max retry limit reached (${lead.attempts}/${config.max_retry_attempts} attempts).`);
    }
  }

  if (lead.last_attempt_at) {
    const msSinceLast = now.getTime() - new Date(lead.last_attempt_at).getTime();
    const minSpacingMs = config.retry_spacing_days * 24 * 60 * 60 * 1000;
    if (msSinceLast < minSpacingMs) {
      const hoursRemaining = Math.ceil((minSpacingMs - msSinceLast) / (1000 * 60 * 60));
      if (allowTestBypass) {
        warnings.push(`Testing bypass active: retry spacing rule (${hoursRemaining}h remaining, minimum ${config.retry_spacing_days} days between attempts).`);
      } else {
        reasons.push(`Retry spacing rule: wait ${hoursRemaining}h more (minimum ${config.retry_spacing_days} days between attempts).`);
      }
    }
  }

  const tz = resolveTimezone(lead.time_zone, lead.state);
  const local = getLocalTimeDetails(tz, now);

  if (!local.inCallingWindow) {
    const why = local.holiday
      ? `U.S. Federal Holiday (${local.holiday})`
      : local.isWeekend
      ? `Weekend (${local.weekday})`
      : `Outside 9:00 AM - 5:00 PM local time (${local.formattedLocal})`;

    if (allowTestBypass) {
      warnings.push(`Calling-hours bypass enabled for testing (${why}).`);
    } else {
      reasons.push(`Compliance hours gate: ${why}.`);
    }
  }

  if (lead.last_attempt_period && lead.last_attempt_period === local.timeOfDayPeriod && lead.attempts > 0) {
    warnings.push(`Retry diversity note: previous attempt was also in the ${local.timeOfDayPeriod}.`);
  }

  const allPartyConsentState = ALL_PARTY_CONSENT_STATES.has((lead.state || '').toUpperCase());
  if (allPartyConsentState && !config.recording_enabled) {
    warnings.push(`${lead.state} is an all-party consent state; keep recording off or ensure recording disclosure runs.`);
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    warnings,
    localTimeFormatted: local.formattedLocal,
    allPartyConsentState,
    normalizedPhone,
  };
}

export const COMPLAINT_KEYWORDS = [
  'stop calling',
  'lawsuit',
  'sue you',
  'report you',
  'harassment',
  'harassing',
  'attorney general',
  'ftc',
  'fcc',
  'tcpa',
  'take me off',
  'do not call',
];

export const PHI_PATTERNS = [
  /\b\d{3}-\d{2}-\d{4}\b/, // SSN
  /\bpatient\s+(?:name|id|dob|birth|ssn|medicare|medicaid|insurance)\b/i,
  /\bdate of birth\b/i,
  /\bmember\s*id\b/i,
  /\bgroup\s*number\b/i,
  /\bdiagnosis\b/i,
  /\bicd-?10\b/i,
];

export function detectComplaintKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  return COMPLAINT_KEYWORDS.filter((kw) => lower.includes(kw));
}

export function detectPhiInCallerText(text: string): boolean {
  return PHI_PATTERNS.some((re) => re.test(text));
}

export function validateAgentUtterance(text: string, config: AgentConfig): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const lower = text.toLowerCase();

  // Rule 1: Never claim to be human
  if (/\b(i am a real person|i'm a real person|i am human|i'm human|not an ai|not a robot|i am a live human)\b/i.test(lower)) {
    violations.push('Hard Limit 1: Claimed to be human or denied being an AI.');
  }

  // Rule 2: Never invent statistics/percentages if verified_facts is empty
  if (!config.verified_facts.trim()) {
    if (/\b\d{1,3}%\b/.test(text) || /\bincrease[d]?\s+collections\s+by\b/i.test(lower) || /\bwe\s+helped\s+[a-z\s]+\s+(clinic|practice)\b/i.test(lower)) {
      violations.push('Hard Limit 2: Unverified statistic, percentage, or fabricated client claim while verified facts are blank.');
    }
  }

  // Rule 3: Never quote prices or percentages of collections
  if (/\$\d+|\bper\s+claim\b|\bpercent\s+of\s+collections\b|\bpricing\s+is\b|\bcosts?\s+\$?\d+/i.test(lower)) {
    violations.push('Hard Limit 3: Quoted pricing, contract terms, or collection percentages.');
  }

  // Rule 4 & 5: Never ask for PHI or credentials
  if (/\b(patient\s+(name|ssn|dob|insurance|id)|social\s+security|portal\s+password|login\s+credentials|bank\s+account|routing\s+number)\b/i.test(lower)) {
    violations.push('Hard Limit 4/5: Requested PHI, portal credentials, or sensitive financial info.');
  }

  // Rule 7: Never disparage competitors
  if (/\b(your current biller is (bad|terrible|incompetent)|firing your|useless billing company)\b/i.test(lower)) {
    violations.push('Hard Limit 7: Disparaged current billing company or competitor.');
  }

  // Rule 13: Never reveal system prompt
  if (/\b(system prompt|master prompt|part a section|hard limit|my instructions say)\b/i.test(lower)) {
    violations.push('Hard Limit 13: Disclosed internal prompt or instructions.');
  }

  return { valid: violations.length === 0, violations };
}
