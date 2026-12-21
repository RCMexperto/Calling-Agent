import React, { useState } from 'react';
import { PhoneCall, ArrowRight, ShieldCheck, AlertTriangle } from 'lucide-react';
import { AgentConfig, KpiSummary } from '../types/agent';

interface Props {
  kpis: KpiSummary;
  config: AgentConfig;
  telephonyConfigured: boolean;
  testsPassedCount: number;
  onQuickDial: (payload: {
    phone: string;
    practice_name: string;
    specialty: string;
    state: string;
    mode: 'live_voice' | 'autonomous_sim' | 'twilio_pstn';
  }) => Promise<void>;
  onNavigate: (tab: string) => void;
}

const US_STATES = [
  'NY', 'FL', 'TX', 'CA', 'IL', 'AZ', 'PA', 'OH', 'GA', 'NC', 'NJ', 'WA', 'CO', 'MA', 'MI', 'VA',
];

export const OverviewAnalytics: React.FC<Props> = ({
  kpis,
  config,
  telephonyConfigured,
  testsPassedCount,
  onQuickDial,
  onNavigate,
}) => {
  const [phone, setPhone] = useState('+1 (312) 555-0184');
  const [practiceName, setPracticeName] = useState('Lakeshore Cardiology Partners');
  const [specialty, setSpecialty] = useState('Cardiology');
  const [stateCode, setStateCode] = useState('IL');
  const [mode, setMode] = useState<'live_voice' | 'autonomous_sim' | 'twilio_pstn'>('autonomous_sim');
  const [dialing, setDialing] = useState(false);
  const [dialError, setDialError] = useState('');

  const handleDialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDialError('');
    setDialing(true);
    try {
      await onQuickDial({
        phone,
        practice_name: practiceName,
        specialty,
        state: stateCode,
        mode,
      });
    } catch (err) {
      setDialError(err instanceof Error ? err.message : 'Unable to place call.');
    } finally {
      setDialing(false);
    }
  };

  const pilotPct = Math.min(100, Math.round((kpis.calls_dialed / kpis.pilot_target) * 100));

  return (
    <div className="space-y-8">
      {/* Quick-Dial Command Strip + Readiness Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Direct Outbound Dialer</h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Enter any U.S. practice phone number to run the RCM pitch and free billing audit flow.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('autonomous_sim')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'autonomous_sim'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Autonomous AI Call
              </button>
              <button
                type="button"
                onClick={() => setMode('live_voice')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'live_voice'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Live Mic Test
              </button>
              <button
                type="button"
                onClick={() => setMode('twilio_pstn')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'twilio_pstn'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Twilio PSTN
              </button>
            </div>
          </div>

          <form onSubmit={handleDialSubmit} className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Phone or Test Number
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPhone('40404');
                    setPracticeName('Sandbox Test Clinic');
                  }}
                  className="text-[11px] font-medium text-sky-700 hover:text-sky-800"
                >
                  Use 40404
                </button>
              </div>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="40404 or +1 (312) 555-0184"
                required
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Practice Name
              </label>
              <input
                type="text"
                value={practiceName}
                onChange={(e) => setPracticeName(e.target.value)}
                placeholder="Clinic or Doctor Office"
                required
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Specialty
              </label>
              <input
                type="text"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="e.g. Cardiology"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                State (Time Zone)
              </label>
              <select
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              >
                {US_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="text-xs text-slate-500">
                Agent: <span className="font-medium text-slate-800">{config.agent_name}</span>
                <span className="mx-2 text-slate-300">·</span>
                Voice: <span className="font-medium text-slate-800">{config.voice_name}</span>
                <span className="mx-2 text-slate-300">·</span>
                {mode === 'twilio_pstn' && !telephonyConfigured ? (
                  <span className="text-amber-700 font-medium">
                    Requires Twilio secrets in environment
                  </span>
                ) : (
                  <span>DNC &amp; local calling-hour gate active</span>
                )}
              </div>
              <button
                type="submit"
                disabled={dialing || config.kill_switch_active}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <PhoneCall className="w-4 h-4" />
                <span>
                  {config.kill_switch_active
                    ? 'Calling Paused'
                    : dialing
                    ? 'Connecting...'
                    : mode === 'live_voice'
                    ? 'Open Live Voice Call'
                    : 'Dial Practice Now'}
                </span>
              </button>
            </div>
          </form>

          {dialError && (
            <div className="mt-4 px-3.5 py-2.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{dialError}</span>
            </div>
          )}
        </div>

        {/* Pre-Launch Gate & Pilot Readiness */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Launch Readiness</h2>
              <ShieldCheck className="w-4 h-4 text-slate-500" />
            </div>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-600">TCPA &amp; Healthcare Legal Review</span>
                <span
                  className={`font-medium ${
                    config.legal_review_approved ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {config.legal_review_approved ? 'Approved' : 'Pending Sign-Off'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-600">14 Test Scenarios</span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    testsPassedCount === 14 ? 'text-emerald-700' : 'text-slate-800'
                  }`}
                >
                  {testsPassedCount} / 14 passed
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-600">PSTN Telephony Trunk</span>
                <span
                  className={`font-medium ${
                    telephonyConfigured ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {telephonyConfigured ? 'Connected' : 'Simulator Mode'}
                </span>
              </div>
              <div className="pt-1">
                <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
                  <span>Pilot Review Target (50–100 calls)</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {kpis.calls_dialed} / {kpis.pilot_target}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 transition-all"
                    style={{ width: `${pilotPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('tests')}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <span>Open 14-Scenario Test Harness</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Strip (Part B Section 9) */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Calls Dialed</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {kpis.calls_dialed}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.calls_answered} answered ({kpis.answer_rate_pct}%)
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Gatekeeper Pass</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {kpis.gatekeeper_passthrough_rate_pct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">Reached decision-maker</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Meetings Booked</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {kpis.meetings_booked}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.booking_rate_pct}% of answered calls
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Meeting Show-Up</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {kpis.show_up_rate_pct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">Confirmed audit slots</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Avg Call Length</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {Math.floor(kpis.avg_call_length_sec / 60)}:
            {String(kpis.avg_call_length_sec % 60).padStart(2, '0')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Max limit 6:00</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Opt-Out &amp; Flagged</div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              kpis.complaint_flagged_count > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {kpis.opt_out_complaint_rate_pct}%
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.opt_outs} DNC · {kpis.complaint_flagged_count} flagged
          </div>
        </div>
      </div>

      {/* Breakdown Grid: Outcomes + Objections + Approved RCM Services */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900">Call Outcome Distribution</h3>
          <p className="text-xs text-slate-500 mt-0.5">All captured outcomes across outreach logs</p>
          <div className="mt-5 space-y-3">
            {kpis.outcome_breakdown.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No calls recorded yet.</p>
            ) : (
              kpis.outcome_breakdown.map((item) => {
                const pct = Math.round((item.count / Math.max(1, kpis.calls_dialed)) * 100);
                return (
                  <div key={item.outcome}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700 capitalize">
                        {item.outcome.replace(/_/g, ' ')}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-slate-800" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900">Most Common Objections</h3>
          <p className="text-xs text-slate-500 mt-0.5">Tracked to refine gatekeeper &amp; manager scripts</p>
          <div className="mt-5 space-y-3">
            {kpis.top_objections.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No objections captured yet.
              </p>
            ) : (
              kpis.top_objections.map((obj) => (
                <div
                  key={obj.objection}
                  className="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0 text-sm"
                >
                  <span className="text-slate-700 truncate pr-3">{obj.objection}</span>
                  <span className="font-mono tabular-nums text-xs font-medium text-slate-900">
                    {obj.count}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Approved RCM Pitch Scope</h3>
              <p className="text-xs text-slate-500 mt-0.5">Part A Section 4 authorized services</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
            >
              Edit
            </button>
          </div>
          <ul className="mt-4 space-y-1.5 text-xs text-slate-700 max-h-72 overflow-y-auto pr-1">
            {(config.approved_services || []).map((svc, idx) => (
              <li key={`${svc}-${idx}`} className="flex items-baseline gap-2">
                <span className="font-mono text-slate-400 tabular-nums shrink-0">
                  {String(idx + 1).padStart(2, '0')}.
                </span>
                <span>{svc}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
