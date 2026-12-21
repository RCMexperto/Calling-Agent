import React, { useState } from 'react';
import {
  Volume2,
  AlertTriangle,
  Copy,
  Check,
  FileJson,
  Download,
  FileText,
  FileSpreadsheet,
} from 'lucide-react';
import { CallOutcome, CallRecord } from '../types/agent';

interface Props {
  calls: CallRecord[];
}

const OUTCOMES: { value: 'all' | 'flagged' | CallOutcome; label: string }[] = [
  { value: 'all', label: 'All Calls' },
  { value: 'flagged', label: 'Complaint Flagged' },
  { value: 'meeting_booked', label: 'Meeting Booked' },
  { value: 'email_requested', label: 'Email Requested' },
  { value: 'callback_requested', label: 'Callback Requested' },
  { value: 'do_not_call', label: 'Do Not Call' },
  { value: 'not_interested', label: 'Not Interested' },
  { value: 'voicemail_left', label: 'Voicemail Left' },
  { value: 'human_requested', label: 'Human Requested' },
];

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const CallLogsView: React.FC<Props> = ({ calls }) => {
  const [filter, setFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string>(calls[0]?.id || '');
  const [copied, setCopied] = useState(false);

  const filtered = calls.filter((c) => {
    if (filter === 'all') return true;
    if (filter === 'flagged') return c.complaint_flagged;
    return c.outcome === filter;
  });

  const active = filtered.find((c) => c.id === selectedId) || filtered[0];

  function getSpecJson(call: CallRecord) {
    return JSON.stringify(
      {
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
      },
      null,
      2
    );
  }

  function copyJson(call: CallRecord) {
    void navigator.clipboard.writeText(getSpecJson(call));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function triggerBlobDownload(filename: string, content: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportFilteredCsv() {
    const headers = [
      'Call ID',
      'Lead ID',
      'Practice Name',
      'Phone Dialed',
      'Start Time',
      'Duration (sec)',
      'Outcome',
      'Contact Name',
      'Contact Role',
      'Contact Email',
      'Meeting Datetime',
      'Meeting Timezone',
      'Billing Setup',
      'Objections Heard',
      'Complaint Flagged',
      'Transcript',
      'Recording URL',
      'Notes',
    ];
    const rows = filtered.map((c) => [
      c.id,
      c.lead_id,
      c.practice_name,
      c.phone_dialed,
      c.call_start_time,
      c.call_duration_sec,
      c.outcome,
      c.contact_name,
      c.contact_role,
      c.contact_email,
      c.meeting_datetime,
      c.meeting_timezone,
      c.current_billing_setup,
      c.objections_heard.join(' | '),
      c.complaint_flagged ? 'Yes' : 'No',
      c.transcript.map((t) => `${t.speaker.toUpperCase()}: ${t.text}`).join(' || '),
      c.recording_url,
      c.notes,
    ]);
    const csv = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join(
      '\n'
    );
    triggerBlobDownload(
      `call-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  }

  function hasAnyAudio(call: CallRecord): boolean {
    return Boolean(call.recording_url) || call.transcript.some((t) => Boolean(t.audio_url));
  }

  return (
    <div className="space-y-6">
      {/* Outcome Filter Strip + One-Click CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {OUTCOMES.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setFilter(o.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === o.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={exportFilteredCsv}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
          <span>Export CSV ({filtered.length})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Call List */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-medium text-slate-500 flex items-center justify-between">
            <span>Call Records ({filtered.length})</span>
            <span>Click to inspect audio &amp; JSON</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No call records match this filter.
              </div>
            ) : (
              filtered.map((call) => (
                <button
                  key={call.id}
                  type="button"
                  onClick={() => setSelectedId(call.id)}
                  className={`w-full text-left p-4 transition-colors ${
                    active?.id === call.id ? 'bg-sky-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-sm text-slate-900 truncate">
                      {call.practice_name}
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 capitalize ${
                        call.outcome === 'meeting_booked'
                          ? 'text-emerald-700'
                          : call.outcome === 'do_not_call' || call.complaint_flagged
                          ? 'text-red-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {call.outcome.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                    <span>{call.phone_dialed}</span>
                    <span>·</span>
                    <span>{call.call_duration_sec}s</span>
                    <span>·</span>
                    <span>{new Date(call.call_start_time).toLocaleString()}</span>
                    {hasAnyAudio(call) && (
                      <>
                        <span>·</span>
                        <span className="font-sans text-sky-700 font-medium">Audio WAV</span>
                      </>
                    )}
                  </div>
                  {call.complaint_flagged && (
                    <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-red-700">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>
                        Complaint flagged: {call.complaint_keywords.join(', ') || 'human review'}
                      </span>
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Detailed Transcript, Audio & Part B Section 5 JSON Inspector */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {!active ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Select a call log to review transcript, audio recording, and compliance audit.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{active.practice_name}</h3>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    {active.phone_dialed} · Duration {active.call_duration_sec}s · Retention expires{' '}
                    {new Date(active.retention_expires_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="text-right text-xs">
                  <div className="font-medium text-slate-900">
                    Contact: {active.contact_name} ({active.contact_role})
                  </div>
                  <div className="text-slate-500 font-mono">
                    {active.contact_email || 'No email captured'}
                  </div>
                </div>
              </div>

              {/* One-Click Download Action Strip */}
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`/api/calls/${active.id}/transcript?format=txt`}
                  download
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Download Transcript (.txt)</span>
                </a>

                {hasAnyAudio(active) ? (
                  <a
                    href={`/api/calls/${active.id}/recording`}
                    download
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Audio (.wav)</span>
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-slate-400 border border-slate-200 rounded-lg whitespace-nowrap shrink-0">
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>No Audio Recorded</span>
                  </span>
                )}

                <a
                  href={`/api/calls/${active.id}/json?download=1`}
                  download
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  <span>Download JSON</span>
                </a>
              </div>

              {active.recording_url && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <Volume2 className="w-4 h-4 text-slate-600" />
                    <span>Full Call Audio Recording</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <audio controls src={active.recording_url} className="h-8" />
                    <a
                      href={`/api/calls/${active.id}/recording`}
                      download
                      title="Download full call WAV recording"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:text-sky-800 bg-white border border-slate-200 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>WAV</span>
                    </a>
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-2">Call Transcript</h4>
                <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1">
                  {active.transcript.map((turn) => (
                    <div key={turn.id} className="p-3 bg-slate-50 rounded-lg text-sm">
                      <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                        <span className="font-medium text-slate-700 capitalize">
                          {turn.speaker}
                        </span>
                        <span className="font-mono tabular-nums">
                          {new Date(turn.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-slate-800">{turn.text}</p>
                      {turn.audio_url && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <audio controls src={turn.audio_url} className="h-7 max-w-xs" />
                          <a
                            href={`${turn.audio_url}?download=1`}
                            download
                            className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
                          >
                            <Download className="w-3 h-3" />
                            <span>Save clip</span>
                          </a>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <FileJson className="w-3.5 h-3.5" />
                    <span>Captured Call Record (Part B Section 5 JSON)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyJson(active)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy JSON'}</span>
                  </button>
                </div>
                <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto max-h-56">
                  {getSpecJson(active)}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

