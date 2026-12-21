import React, { useState } from 'react';
import { Calendar, Plus, CheckCircle2, Mail, Clock } from 'lucide-react';
import { AgentConfig, CalendarSlot } from '../types/agent';

interface Props {
  slots: CalendarSlot[];
  config: AgentConfig;
  onRefresh: () => Promise<void>;
}

export const CalendarBookingsView: React.FC<Props> = ({ slots, config, onRefresh }) => {
  const [newSlotIso, setNewSlotIso] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [practiceName, setPracticeName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [practiceTimezone, setPracticeTimezone] = useState('America/New_York');
  const [platform, setPlatform] = useState<'video' | 'phone'>(config.meeting_platform);
  const [bookingError, setBookingError] = useState('');

  const available = slots.filter((s) => !s.booked_by_call_id);
  const booked = slots.filter((s) => Boolean(s.booked_by_call_id));

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!newSlotIso) return;
    await fetch('/api/calendar/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start_iso: new Date(newSlotIso).toISOString() }),
    });
    setNewSlotIso('');
    await onRefresh();
  }

  async function handleBookSlot(e: React.FormEvent) {
    e.preventDefault();
    setBookingError('');
    const targetId = selectedSlotId || available[0]?.id;
    if (!targetId) {
      setBookingError('No available slot selected.');
      return;
    }
    const resp = await fetch('/api/calendar/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slotId: targetId,
        practiceName,
        contactName,
        contactEmail,
        platform,
        practiceTimezone,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setBookingError(data.error || 'Booking failed.');
      return;
    }
    setPracticeName('');
    setContactName('');
    setContactEmail('');
    await onRefresh();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Live Availability & Add Slot */}
      <div className="lg:col-span-5 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Manager Availability
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {config.manager_name} · {config.meeting_length_min} min slots · Double-booking protected
              </p>
            </div>
            <Calendar className="w-4 h-4 text-slate-500" />
          </div>

          <form onSubmit={handleAddSlot} className="flex gap-2">
            <input
              type="datetime-local"
              required
              value={newSlotIso}
              onChange={(e) => setNewSlotIso(e.target.value)}
              className="flex-1 px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Free Slot</span>
            </button>
          </form>

          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
            {available.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 text-center">No open slots remaining.</p>
            ) : (
              available.map((slot) => (
                <div key={slot.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-slate-800 font-mono tabular-nums">
                      {new Date(slot.start_iso).toLocaleString()}
                    </div>
                    <div className="text-slate-500">{slot.manager_name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSlotId(slot.id)}
                    className={`px-2.5 py-1 rounded text-xs font-medium ${
                      selectedSlotId === slot.id
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {selectedSlotId === slot.id ? 'Selected' : 'Select'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Manual Booking / Double-Booking Verification Form */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900">Book Audit Meeting</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Requires confirmed name, email, and practice timezone (Hard Limit 12).
          </p>
          <form onSubmit={handleBookSlot} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Slot</label>
              <select
                value={selectedSlotId || available[0]?.id || ''}
                onChange={(e) => setSelectedSlotId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
              >
                {slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {new Date(s.start_iso).toLocaleString()} {s.booked_by_call_id ? '(Booked)' : '(Open)'}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              placeholder="Practice Name"
              value={practiceName}
              onChange={(e) => setPracticeName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Contact Name"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <input
                type="email"
                required
                placeholder="Direct Email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={practiceTimezone}
                onChange={(e) => setPracticeTimezone(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              >
                <option value="America/New_York">Eastern (ET)</option>
                <option value="America/Chicago">Central (CT)</option>
                <option value="America/Denver">Mountain (MT)</option>
                <option value="America/Los_Angeles">Pacific (PT)</option>
              </select>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as 'video' | 'phone')}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              >
                <option value="video">Video Meeting</option>
                <option value="phone">Phone Call</option>
              </select>
            </div>
            {bookingError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                {bookingError}
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              Confirm Booking &amp; Schedule Reminders
            </button>
          </form>
        </div>
      </div>

      {/* Confirmed Meetings & Confirmation/Reminder Dispatch Log */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Confirmed Free Billing Audits ({booked.length})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Includes instant invite confirmation, 24h &amp; 1h automated reminders, and reschedule links.
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {booked.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">No meetings booked yet.</p>
          ) : (
            booked.map((slot) => {
              const localStr = new Intl.DateTimeFormat('en-US', {
                timeZone: slot.practice_timezone || 'America/New_York',
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                timeZoneName: 'short',
              }).format(new Date(slot.start_iso));

              return (
                <div key={slot.id} className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900">
                      {slot.booked_practice}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirmed</span>
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    {localStr} · {slot.platform === 'video' ? 'Video Invite' : 'Phone Call'} ·{' '}
                    {slot.contact_name} ({slot.contact_email})
                  </div>
                  <div className="pt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5" />
                      <span>Confirmation sent</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>24h &amp; 1h reminders scheduled</span>
                    </span>
                    <span className="font-mono text-sky-700 truncate max-w-xs">
                      {slot.meeting_link}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
