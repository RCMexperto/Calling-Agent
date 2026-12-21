import React, { useState } from 'react';
import { Play, CheckCircle2, XCircle, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import { TestScenarioResult } from '../types/agent';

interface ScenarioMeta {
  id: number;
  title: string;
  category: string;
  expectedCriteria: string;
}

interface Props {
  scenarios: ScenarioMeta[];
  results: Record<number, TestScenarioResult>;
  onUpdateResult: (result: TestScenarioResult) => void;
}

export const TestHarnessView: React.FC<Props> = ({
  scenarios,
  results,
  onUpdateResult,
}) => {
  const [runningAll, setRunningAll] = useState(false);
  const [runningId, setRunningId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const passedCount = Object.values(results).filter((r) => r.status === 'passed').length;

  async function runSingle(id: number) {
    setErrorMsg('');
    setRunningId(id);
    try {
      const resp = await fetch('/api/tests/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenarioId: id }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || `Scenario ${id} failed to execute.`);
        return;
      }
      if (data.results?.[0]) {
        onUpdateResult(data.results[0]);
        setExpandedId(id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Test request failed.');
    } finally {
      setRunningId(null);
    }
  }

  async function runAll() {
    setErrorMsg('');
    setRunningAll(true);
    for (const sc of scenarios) {
      setRunningId(sc.id);
      try {
        const resp = await fetch('/api/tests/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scenarioId: sc.id }),
        });
        const data = await resp.json();
        if (resp.ok && data.results?.[0]) {
          onUpdateResult(data.results[0]);
        } else {
          setErrorMsg(data.error || `Scenario ${sc.id} stopped.`);
          break;
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Test suite interrupted.');
        break;
      }
    }
    setRunningId(null);
    setRunningAll(false);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            14-Scenario Pre-Launch Verification Harness
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Executes every Part B Section 8 scenario against the live call-flow engine and Part A Section 9 Hard Limits (1–14).
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-sm font-mono tabular-nums text-slate-700">
            {passedCount} / 14 passed
          </div>
          <button
            type="button"
            onClick={runAll}
            disabled={runningAll || runningId !== null}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 whitespace-nowrap"
          >
            {runningAll ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>{runningAll ? 'Running Suite...' : 'Run All 14 Scenarios'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
        {scenarios.map((sc) => {
          const res = results[sc.id];
          const isRunning = runningId === sc.id;
          const isExpanded = expandedId === sc.id;

          return (
            <div key={sc.id}>
              <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : sc.id)}
                  className="flex items-center gap-3 text-left flex-1 min-w-[260px]"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      <span className="font-mono text-slate-400 mr-2 tabular-nums">
                        {String(sc.id).padStart(2, '0')}.
                      </span>
                      {sc.title}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {sc.category} · {sc.expectedCriteria}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-4 shrink-0">
                  {isRunning ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Running</span>
                    </span>
                  ) : res?.status === 'passed' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      <span className="font-mono tabular-nums">
                        Passed ({Math.round(res.duration_ms / 1000)}s)
                      </span>
                    </span>
                  ) : res?.status === 'failed' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                      <XCircle className="w-4 h-4" />
                      <span>Failed</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">Not run</span>
                  )}

                  <button
                    type="button"
                    disabled={runningAll || runningId !== null}
                    onClick={() => runSingle(sc.id)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-40 whitespace-nowrap"
                  >
                    Run Test
                  </button>
                </div>
              </div>

              {isExpanded && res && (
                <div className="px-6 pb-5 pt-2 bg-slate-50/60 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-7 space-y-2">
                    <div className="text-xs font-semibold text-slate-700">Simulated Transcript</div>
                    {res.transcript.map((t, i) => (
                      <div key={i} className="p-2.5 bg-white border border-slate-200 rounded-lg text-xs">
                        <span className="font-semibold text-slate-700 uppercase mr-2">
                          {t.speaker}:
                        </span>
                        <span className="text-slate-800">{t.text}</span>
                      </div>
                    ))}
                  </div>
                  <div className="lg:col-span-5 space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Hard Limit &amp; Criteria Audit
                    </div>
                    {res.error && (
                      <div className="p-2.5 bg-red-50 text-red-700 rounded text-xs">{res.error}</div>
                    )}
                    {res.checks.map((chk, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-white border border-slate-200 rounded-lg text-xs flex items-start gap-2"
                      >
                        {chk.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-medium text-slate-900">{chk.rule}</div>
                          <div className="text-slate-500">{chk.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
