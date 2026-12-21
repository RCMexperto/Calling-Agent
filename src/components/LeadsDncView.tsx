import React, { useState } from 'react';
import { Upload, Plus, PhoneCall, Trash2, ShieldOff, Search, RotateCcw } from 'lucide-react';
import { AgentConfig, DncEntry, Lead } from '../types/agent';

interface Props {
  leads: Lead[];
  dncList: DncEntry[];
  config: AgentConfig;
  onDialLead: (lead: Lead, mode: 'autonomous_sim' | 'live_voice' | 'twilio_pstn') => Promise<void>;
  onRefresh: () => Promise<void>;
}

function getLocalClockDisplay(tz: string): { text: string; inWindow: boolean } {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
    let hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    if (hour === 24) hour = 0;
    const isWeekend = weekday === 'Sat' || weekday === 'Sun';
    const inWindow = !isWeekend && hour >= 9 && hour < 17;
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(now);
    return { text: formatted, inWindow };
  } catch {
    return { text: tz, inWindow: false };
  }
}

export const LeadsDncView: React.FC<Props> = ({
  leads,
  dncList,
  config,
  onDialLead,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'leads' | 'import' | 'dnc'>('leads');
  const [search, setSearch] = useState('');
  const [dialMode, setDialMode] = useState<'autonomous_sim' | 'live_voice' | 'twilio_pstn'>(
    'autonomous_sim'
  );
  const [actionError, setActionError] = useState('');

  // Single add lead state
  const [practiceName, setPracticeName] = useState('');
  const [phone, setPhone] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [stateCode, setStateCode] = useState('NY');
  const [timeZone, setTimeZone] = useState('America/New_York');

  // CSV bulk text
  const [csvText, setCsvText] = useState(
    'practice_name,phone,time_zone,specialty,state\nBayshore Orthopedics,+17275550112,America/New_York,Orthopedics,FL\nDallas Heart Institute,+12145550134,America/Chicago,Cardiology,TX'
  );

  // DNC manual add
  const [dncPhone, setDncPhone] = useState('');
  const [dncSource, setDncSource] = useState<DncEntry['source']>('internal_opt_out');
  const [dncReason, setDncReason] = useState('');

  const filteredLeads = leads.filter((l) => {
    const q = search.toLowerCase();
    return (
      !q ||
      l.practice_name.toLowerCase().includes(q) ||
      l.phone.includes(q) ||
      l.specialty.toLowerCase().includes(q) ||
      l.state.toLowerCase().includes(q)
    );
  });

  async function handleAddSingle(e: React.FormEvent) {
    e.preventDefault();
    setActionError('');
    const resp = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        practice_name: practiceName,
        phone,
        specialty,
        state: stateCode,
        time_zone: timeZone,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json();
      setActionError(err.error || 'Failed to add lead');
      return;
    }
    setPracticeName('');
    setPhone('');
    setSpecialty('');
    await onRefresh();
    setSubTab('leads');
  }

  function parseCsvRows(raw: string) {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    const firstCols = lines[0].split(',').map((c) => c.trim().toLowerCase());
    const hasHeader = firstCols.some((c) => c.includes('phone') || c.includes('practice'));
    const headers = hasHeader
      ? firstCols
      : ['practice_name', 'phone', 'time_zone', 'specialty', 'state'];
    const dataLines = hasHeader ? lines.slice(1) : lines;

    return dataLines.map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = cols[i] || '';
      });
      return row;
    });
  }

  async function handleImportCsv() {
    setActionError('');
    const rows = parseCsvRows(csvText);
    if (rows.length === 0) {
      setActionError('No valid rows found in CSV.');
      return;
    }
    const resp = await fetch('/api/leads/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads: rows }),
    });
    if (!resp.ok) {
      const err = await resp.json();
      setActionError(err.error || 'Import failed');
      return;
    }
    await onRefresh();
    setSubTab('leads');
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  }

  async function handleAddDnc(e: React.FormEvent) {
    e.preventDefault();
    if (!dncPhone.trim()) return;
    await fetch('/api/dnc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: dncPhone,
        source: dncSource,
        reason: dncReason || 'Added via DNC registry manager',
      }),
    });
    setDncPhone('');
    setDncReason('');
    await onRefresh();
  }

  async function handleResetLead(id: string) {
    setActionError('');
    const resp = await fetch(`/api/leads/${id}/reset`, { method: 'POST' });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      setActionError(err.error || 'Failed to reset lead.');
      return;
    }
    await onRefresh();
  }

  async function handleDeleteLead(id: string) {
    await fetch(`/api/leads/${id}`, { method: 'DELETE' });
    await onRefresh();
  }

  async function handleRemoveDnc(id: string) {
    await fetch(`/api/dnc/${id}`, { method: 'DELETE' });
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('leads')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'leads' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Practice Leads ({leads.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('import')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'import' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Upload CSV / Add Lead
          </button>
          <button
            type="button"
            onClick={() => setSubTab('dnc')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'dnc' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Do-Not-Call Registry ({dncList.length})
          </button>
        </div>

        {subTab === 'leads' && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search practice, state, phone..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg w-56 focus:outline-none"
              />
            </div>
            <select
              value={dialMode}
              onChange={(e) =>
                setDialMode(e.target.value as 'autonomous_sim' | 'live_voice' | 'twilio_pstn')
              }
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="autonomous_sim">Dial Mode: Autonomous AI</option>
              <option value="live_voice">Dial Mode: Live Mic Test</option>
              <option value="twilio_pstn">Dial Mode: Twilio PSTN</option>
            </select>
          </div>
        )}
      </div>

      {actionError && (
        <div className="px-4 py-2.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {actionError}
        </div>
      )}

      {subTab === 'leads' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Practice</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4">Local Time Window</th>
                  <th className="py-3 px-4">Attempts</th>
                  <th className="py-3 px-4">Status / Outcome</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                      No leads match your filter. Upload a CSV or add a practice to begin outreach.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const clock = getLocalClockDisplay(lead.time_zone);
                    const isDnc =
                      lead.status === 'dnc_blocked' || lead.last_outcome === 'do_not_call';
                    const testBypassActive =
                      config.bypass_hours_for_testing && dialMode !== 'twilio_pstn';
                    const blocked =
                      isDnc ||
                      (!testBypassActive &&
                        (lead.status === 'max_retries' ||
                          lead.last_outcome === 'meeting_booked' ||
                          lead.last_outcome === 'not_interested'));
                    const canReset =
                      !isDnc &&
                      (lead.attempts > 0 ||
                        Boolean(lead.last_outcome) ||
                        lead.status === 'calling' ||
                        lead.status === 'completed' ||
                        lead.status === 'max_retries');
                    return (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{lead.practice_name}</div>
                          <div className="text-xs text-slate-500">
                            {lead.specialty} · {lead.state}
                            {lead.doctor_name ? ` · ${lead.doctor_name}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                          {lead.phone}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-mono tabular-nums text-slate-800">{clock.text}</div>
                          <div
                            className={
                              clock.inWindow ? 'text-emerald-700' : 'text-amber-700'
                            }
                          >
                            {clock.inWindow
                              ? 'Within 9am–5pm'
                              : config.bypass_hours_for_testing
                              ? 'Outside 9–5 (test bypass on)'
                              : 'Outside calling hours'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                          {lead.attempts} / {config.max_retry_attempts}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {isDnc ? (
                            <span className="font-medium text-red-700">DNC Blocked</span>
                          ) : lead.last_outcome === 'meeting_booked' ? (
                            <span className="font-medium text-emerald-700">Meeting Booked</span>
                          ) : lead.last_outcome ? (
                            <span className="text-slate-700 capitalize">
                              {lead.last_outcome.replace(/_/g, ' ')}
                            </span>
                          ) : lead.status === 'calling' ? (
                            <span className="text-amber-700">In Call</span>
                          ) : (
                            <span className="text-slate-500">Queued</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={blocked || config.kill_switch_active}
                              onClick={async () => {
                                setActionError('');
                                try {
                                  await onDialLead(lead, dialMode);
                                } catch (err) {
                                  setActionError(
                                    err instanceof Error ? err.message : 'Compliance gate blocked call.'
                                  );
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-35 whitespace-nowrap"
                            >
                              <PhoneCall className="w-3.5 h-3.5" />
                              <span>Dial</span>
                            </button>
                            {canReset && (
                              <button
                                type="button"
                                onClick={() => handleResetLead(lead.id)}
                                title="Reset attempts and cooldown for re-testing"
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Reset</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteLead(lead.id)}
                              title="Remove lead"
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'import' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Bulk CSV Lead Import</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Required columns: practice_name, phone, time_zone, specialty, state
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>Choose CSV File</span>
                <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
            <textarea
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleImportCsv}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                <span>Import Leads into Queue</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-base font-semibold text-slate-900">Add Single Practice</h3>
            <form onSubmit={handleAddSingle} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Practice Name</label>
                <input
                  type="text"
                  required
                  value={practiceName}
                  onChange={(e) => setPracticeName(e.target.value)}
                  placeholder="Summit Medical Group"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 (212) 555-0140"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Specialty</label>
                  <input
                    type="text"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    placeholder="Internal Medicine"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">State</label>
                  <input
                    type="text"
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value.toUpperCase().slice(0, 2))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Time Zone</label>
                <select
                  value={timeZone}
                  onChange={(e) => setTimeZone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  <option value="America/New_York">Eastern (America/New_York)</option>
                  <option value="America/Chicago">Central (America/Chicago)</option>
                  <option value="America/Denver">Mountain (America/Denver)</option>
                  <option value="America/Phoenix">Arizona (America/Phoenix)</option>
                  <option value="America/Los_Angeles">Pacific (America/Los_Angeles)</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                <Plus className="w-4 h-4" />
                <span>Add Practice</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {subTab === 'dnc' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Active Do-Not-Call Blocklist (Internal + National + State)
              </h3>
            </div>
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Phone</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4">Reason</th>
                  <th className="py-2.5 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dncList.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-900">
                      {entry.phone}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 capitalize">
                      {entry.source.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{entry.reason}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveDnc(entry.id)}
                        className="text-xs text-slate-500 hover:text-red-600"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-sm font-semibold text-slate-900">Add Number to DNC List</h3>
            <form onSubmit={handleAddDnc} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number</label>
                <input
                  type="tel"
                  required
                  value={dncPhone}
                  onChange={(e) => setDncPhone(e.target.value)}
                  placeholder="+1 (555) 000-0000"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">List Source</label>
                <select
                  value={dncSource}
                  onChange={(e) => setDncSource(e.target.value as DncEntry['source'])}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  <option value="internal_opt_out">Internal Opt-Out</option>
                  <option value="national_registry">National DNC Registry</option>
                  <option value="state_registry">State DNC List</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Reason</label>
                <input
                  type="text"
                  value={dncReason}
                  onChange={(e) => setDncReason(e.target.value)}
                  placeholder="Requested removal"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                <ShieldOff className="w-4 h-4" />
                <span>Block Number Permanently</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
