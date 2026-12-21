import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  ClipboardCheck,
  FileAudio,
  Menu,
  OctagonAlert,
  Play,
  Settings,
  Users,
  X,
} from 'lucide-react';
import {
  AgentConfig,
  CalendarSlot,
  CallRecord,
  DncEntry,
  KpiSummary,
  Lead,
  LiveSessionSnapshot,
  TestScenarioResult,
} from './types/agent';
import { OverviewAnalytics } from './components/OverviewAnalytics';
import { LiveMonitorView } from './components/LiveMonitorView';
import { LeadsDncView } from './components/LeadsDncView';
import { CallLogsView } from './components/CallLogsView';
import { CalendarBookingsView } from './components/CalendarBookingsView';
import { TestHarnessView } from './components/TestHarnessView';
import { SettingsComplianceView } from './components/SettingsComplianceView';

type TabKey = 'overview' | 'monitor' | 'leads' | 'logs' | 'calendar' | 'tests' | 'settings';

interface BootstrapData {
  config: AgentConfig;
  leads: Lead[];
  calls: CallRecord[];
  dncList: DncEntry[];
  calendarSlots: CalendarSlot[];
  kpis: KpiSummary;
  activeCalls: LiveSessionSnapshot[];
  telephonyStatus: {
    configured: boolean;
    from_number_masked: string;
    provider: string;
  };
  scenarios: {
    id: number;
    title: string;
    category: string;
    expectedCriteria: string;
  }[];
}

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof BarChart3 }[] = [
  { key: 'overview', label: 'Overview & Dialer', icon: BarChart3 },
  { key: 'monitor', label: 'Live Monitor', icon: Activity },
  { key: 'leads', label: 'Leads & DNC', icon: Users },
  { key: 'logs', label: 'Call Logs & Audio', icon: FileAudio },
  { key: 'calendar', label: 'Calendar', icon: Calendar },
  { key: 'tests', label: '14-Scenario Tests', icon: ClipboardCheck },
  { key: 'settings', label: 'Settings & Legal', icon: Settings },
];

export default function App() {
  const [tab, setTab] = useState<TabKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [testResults, setTestResults] = useState<Record<number, TestScenarioResult>>({});
  const [liveSeed, setLiveSeed] = useState<{
    leadId?: string;
    phone?: string;
    practice_name?: string;
    state?: string;
  } | null>(null);

  const fetchBootstrap = useCallback(async () => {
    try {
      const resp = await fetch('/api/bootstrap');
      if (!resp.ok) throw new Error(`Server returned ${resp.status}`);
      const json = (await resp.json()) as BootstrapData;
      setData(json);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchBootstrap();
  }, [fetchBootstrap]);

  // Real-time WebSocket monitor sync
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/ws/monitor`);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            event: string;
            payload: Record<string, unknown>;
          };
          if (msg.event === 'call:started' || msg.event === 'call:turn') {
            const snap = (msg.payload.snapshot || msg.payload) as LiveSessionSnapshot;
            setData((prev) => {
              if (!prev) return prev;
              const others = prev.activeCalls.filter((c) => c.call_id !== snap.call_id);
              return { ...prev, activeCalls: [snap, ...others] };
            });
          } else if (msg.event === 'call:ended' || msg.event === 'kill_switch' || msg.event === 'config:updated') {
            void fetchBootstrap();
          }
        } catch {
          // ignore malformed event
        }
      };
      ws.onclose = () => {
        if (!unmounted) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [fetchBootstrap]);

  async function toggleKillSwitch() {
    if (!data) return;
    const next = !data.config.kill_switch_active;
    await fetch('/api/kill-switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: next }),
    });
    await fetchBootstrap();
  }

  async function handleQuickDial(payload: {
    phone: string;
    practice_name: string;
    specialty: string;
    state: string;
    mode: 'live_voice' | 'autonomous_sim' | 'twilio_pstn';
  }) {
    if (payload.mode === 'live_voice') {
      setLiveSeed({
        phone: payload.phone,
        practice_name: payload.practice_name,
        state: payload.state,
      });
      setTab('monitor');
      return;
    }

    const resp = await fetch('/api/calls/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        autoRun: payload.mode === 'autonomous_sim',
      }),
    });
    const body = await resp.json();
    if (!resp.ok) {
      throw new Error(body.error || 'Call blocked by compliance gate.');
    }
    await fetchBootstrap();
    setTab('monitor');
  }

  async function handleDialLead(
    lead: Lead,
    mode: 'autonomous_sim' | 'live_voice' | 'twilio_pstn'
  ) {
    if (mode === 'live_voice') {
      setLiveSeed({
        leadId: lead.id,
        phone: lead.phone,
        practice_name: lead.practice_name,
        state: lead.state,
      });
      setTab('monitor');
      return;
    }
    const resp = await fetch('/api/calls/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leadId: lead.id,
        mode,
        autoRun: mode === 'autonomous_sim',
      }),
    });
    const body = await resp.json();
    if (!resp.ok) {
      throw new Error(body.error || 'Call blocked by compliance gate.');
    }
    await fetchBootstrap();
    setTab('monitor');
  }

  async function handleSaveConfig(patch: Partial<AgentConfig>) {
    await fetch('/api/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await fetchBootstrap();
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="h-5 w-40 bg-slate-100 rounded animate-pulse" />
          <div className="h-4 w-64 bg-slate-100 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-red-200 rounded-xl p-6 space-y-3">
          <h1 className="text-base font-semibold text-red-700">Workspace Unavailable</h1>
          <p className="text-sm text-slate-600">{loadError || 'Unable to connect to backend.'}</p>
          <button
            type="button"
            onClick={() => void fetchBootstrap()}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((n) => n.key === tab)!;
  const testsPassedCount = Object.values(testResults).filter((r) => r.status === 'passed').length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            AI Calling Agent
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.key === 'monitor' && data.activeCalls.length > 0 && (
                  <span className="font-mono tabular-nums text-xs">
                    {data.activeCalls.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-800">
            Agent {data.config.agent_name} · {data.config.voice_name}
          </div>
          <div>
            {data.config.legal_review_approved ? 'Live PSTN Unlocked' : 'Pre-Launch Sandbox'}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">AI Calling Agent</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {activeNav.label}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleKillSwitch}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                data.config.kill_switch_active
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-white text-red-700 border border-red-200 hover:bg-red-50'
              }`}
            >
              {data.config.kill_switch_active ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Kill Switch Active — Resume Calling</span>
                </>
              ) : (
                <>
                  <OctagonAlert className="w-3.5 h-3.5" />
                  <span>Kill Switch: Pause All Calling</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {tab === 'overview' && (
            <OverviewAnalytics
              kpis={data.kpis}
              config={data.config}
              telephonyConfigured={data.telephonyStatus.configured}
              testsPassedCount={testsPassedCount}
              onQuickDial={handleQuickDial}
              onNavigate={(t) => setTab(t as TabKey)}
            />
          )}
          {tab === 'monitor' && (
            <LiveMonitorView
              activeCalls={data.activeCalls}
              latestCall={data.calls[0]}
              config={data.config}
              initialLeadOrPhone={liveSeed}
              onRefresh={fetchBootstrap}
              onOpenLogs={() => setTab('logs')}
            />
          )}
          {tab === 'leads' && (
            <LeadsDncView
              leads={data.leads}
              dncList={data.dncList}
              config={data.config}
              onDialLead={handleDialLead}
              onRefresh={fetchBootstrap}
            />
          )}
          {tab === 'logs' && <CallLogsView calls={data.calls} />}
          {tab === 'calendar' && (
            <CalendarBookingsView
              slots={data.calendarSlots}
              config={data.config}
              onRefresh={fetchBootstrap}
            />
          )}
          {tab === 'tests' && (
            <TestHarnessView
              scenarios={data.scenarios}
              results={testResults}
              onUpdateResult={(res) =>
                setTestResults((prev) => ({ ...prev, [res.id]: res }))
              }
            />
          )}
          {tab === 'settings' && (
            <SettingsComplianceView
              config={data.config}
              telephonyStatus={data.telephonyStatus}
              onSaveConfig={handleSaveConfig}
            />
          )}
        </main>
      </div>
    </div>
  );
}
