import React, { useState } from 'react';
import { Save, ShieldCheck, CheckCircle2, Phone } from 'lucide-react';
import { AgentConfig } from '../types/agent';

interface Props {
  config: AgentConfig;
  telephonyStatus: {
    configured: boolean;
    from_number_masked: string;
    provider: string;
  };
  onSaveConfig: (patch: Partial<AgentConfig>) => Promise<void>;
}

export const SettingsComplianceView: React.FC<Props> = ({
  config,
  telephonyStatus,
  onSaveConfig,
}) => {
  const [form, setForm] = useState<AgentConfig>(config);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveConfig(form);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  }

  const webhookBase = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Part B Section 10: Information MD Claimo Must Provide */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Agent &amp; Pre-Launch Configuration
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Populates Part A system prompt variables and Part B compliance controls.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Agent Name</label>
              <input
                type="text"
                value={form.agent_name}
                onChange={(e) => setForm({ ...form, agent_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Approved Voice Style (Gemini Live / TTS)
              </label>
              <select
                value={form.voice_name}
                onChange={(e) =>
                  setForm({ ...form, voice_name: e.target.value as AgentConfig['voice_name'] })
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                <option value="Zephyr">Zephyr (Warm, Calm American English)</option>
                <option value="Kore">Kore (Clear, Confident Professional)</option>
                <option value="Puck">Puck (Conversational, Approachable)</option>
                <option value="Charon">Charon (Steady, Authoritative)</option>
                <option value="Fenrir">Fenrir (Composed, Direct)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Callback Number (U.S.)
              </label>
              <input
                type="tel"
                value={form.callback_number}
                onChange={(e) => setForm({ ...form, callback_number: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Company Email</label>
              <input
                type="email"
                value={form.company_email}
                onChange={(e) => setForm({ ...form, company_email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Human Handoff Number
              </label>
              <input
                type="tel"
                value={form.human_handoff_number}
                onChange={(e) => setForm({ ...form, human_handoff_number: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Manager Name &amp; Meeting Platform
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={form.manager_name}
                  onChange={(e) => setForm({ ...form, manager_name: e.target.value })}
                  className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <select
                  value={form.meeting_platform}
                  onChange={(e) =>
                    setForm({ ...form, meeting_platform: e.target.value as 'phone' | 'video' })
                  }
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                >
                  <option value="video">Video</option>
                  <option value="phone">Phone</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Verified Company Facts &amp; Real Case Results (leave blank to strictly restrict agent to service list)
            </label>
            <textarea
              rows={3}
              value={form.verified_facts}
              onChange={(e) => setForm({ ...form, verified_facts: e.target.value })}
              placeholder="Leave empty if unverified. Never include unverified percentages like '20% increase'."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-600">
                Approved RCM Services (Part A Section 4 — one per line)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {(form.approved_services || []).length} services
              </span>
            </div>
            <textarea
              rows={6}
              value={(form.approved_services || []).join('\n')}
              onChange={(e) =>
                setForm({
                  ...form,
                  approved_services: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Retention Period (Days)
              </label>
              <input
                type="number"
                min={7}
                max={365}
                value={form.retention_days}
                onChange={(e) => setForm({ ...form, retention_days: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Max Call Length (sec)
              </label>
              <input
                type="number"
                min={60}
                max={600}
                value={form.max_call_duration_sec}
                onChange={(e) =>
                  setForm({ ...form, max_call_duration_sec: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Retry Spacing (Days)
              </label>
              <input
                type="number"
                min={1}
                max={14}
                value={form.retry_spacing_days}
                onChange={(e) =>
                  setForm({ ...form, retry_spacing_days: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2.5 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.recording_enabled}
                onChange={(e) => setForm({ ...form, recording_enabled: e.target.checked })}
                className="rounded border-slate-300"
              />
              <span>
                Enable call recording &amp; mandatory opening disclosure ("This call may be recorded for quality purposes.")
              </span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.bypass_hours_for_testing}
                onChange={(e) =>
                  setForm({ ...form, bypass_hours_for_testing: e.target.checked })
                }
                className="rounded border-slate-300"
              />
              <span>
                Testing bypass in Simulator / Live Mic mode: allow off-hours, retry cooldown, max attempts, and prior-outcome re-dials (DNC always enforced; Live PSTN always enforces all rules)
              </span>
            </label>
          </div>
        </div>

        {/* Right Column: Legal Gate + Telephony Integration Readiness */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                U.S. Legal &amp; TCPA Sign-Off Gate
              </h3>
              <ShieldCheck className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Per Part B Section 4, live PSTN dialing stays locked until a U.S. telemarketing and healthcare lawyer reviews TCPA artificial-voice rules for cell/VoIP lines, FTC TSR, state AI-disclosure rules, and recording consent.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Counsel Reviewer Name
                </label>
                <input
                  type="text"
                  value={form.legal_reviewer_name}
                  onChange={(e) => setForm({ ...form, legal_reviewer_name: e.target.value })}
                  placeholder="Attorney / Law Firm"
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Review Date</label>
                <input
                  type="date"
                  value={form.legal_review_date}
                  onChange={(e) => setForm({ ...form, legal_review_date: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-900 cursor-pointer">
              <input
                type="checkbox"
                checked={form.legal_review_approved}
                onChange={(e) => setForm({ ...form, legal_review_approved: e.target.checked })}
                className="rounded border-slate-300"
              />
              <span>Unlock Live PSTN Outbound Dialing (Legal Review Complete)</span>
            </label>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Telephony Provider &amp; Webhooks
              </h3>
              <Phone className="w-4 h-4 text-slate-500" />
            </div>
            <div className="text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Provider</span>
                <span className="font-medium text-slate-800">{telephonyStatus.provider}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Secrets Store Status</span>
                <span
                  className={`font-medium ${
                    telephonyStatus.configured ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {telephonyStatus.configured
                    ? `Configured (${telephonyStatus.from_number_masked})`
                    : 'Not configured in server env'}
                </span>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 space-y-2 text-xs">
              <div className="text-slate-600 font-medium">Server Webhook Endpoints</div>
              <div className="p-2 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] break-all text-slate-700">
                POST {webhookBase}/api/twilio/voice
              </div>
              <div className="p-2 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] break-all text-slate-700">
                WSS {webhookBase.replace(/^http/, 'ws')}/ws/twilio-stream
              </div>
              <p className="text-[11px] text-slate-500">
                Configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in your environment secrets store—never in client code.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                <span>Saved</span>
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};
