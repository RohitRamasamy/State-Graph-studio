'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Play, ShieldAlert } from 'lucide-react';
import type { BenchmarkCase, BenchmarkSuiteReport } from '@/lib/benchmark/suite';

export function BenchmarkView({
  onLaunchCase,
}: {
  onLaunchCase: (title: string, prompt: string) => void;
}) {
  const [cases, setCases] = useState<BenchmarkCase[]>([]);
  const [report, setReport] = useState<BenchmarkSuiteReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/benchmark')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.cases)) setCases(d.cases);
        if (Array.isArray(d.recentRuns) && d.recentRuns.length > 0) {
          const latest = d.recentRuns[0];
          setReport({
            provider: latest.provider,
            isMockDevMode: latest.provider === 'mock_dev',
            totalCases: latest.totalCases,
            executedAt: latest.createdAt,
            aggregateMetrics: latest.metrics,
            results: latest.results,
          });
        }
      })
      .catch(() => {});
  }, []);

  const runAll = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Benchmark failed');
      setReport(json.report);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to run benchmark');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#090d16] p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950 p-5">
          <div>
            <h1 className="text-lg font-bold text-slate-100">
              30-Domain State Machine QA Benchmark Suite
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Evaluates state, transition, and guard identification accuracy, unsupported assumptions, structural validity, reachability, SCXML export, and simulator initialization across 30 real-world domains.
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={runAll}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {running ? 'Running 30 Benchmarks...' : 'Run Full 30-Case Benchmark'}
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {report && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['State Accuracy', `${Math.round(report.aggregateMetrics.avgStateAccuracy * 100)}%`],
                ['Transition Accuracy', `${Math.round(report.aggregateMetrics.avgTransitionAccuracy * 100)}%`],
                ['Guard Accuracy', `${Math.round(report.aggregateMetrics.avgGuardAccuracy * 100)}%`],
                ['Structural Validity', `${Math.round(report.aggregateMetrics.structuralValidityRate * 100)}%`],
                ['Reachability Rate', `${Math.round(report.aggregateMetrics.avgReachabilityRate * 100)}%`],
                ['Render Success', `${Math.round(report.aggregateMetrics.diagramRenderingSuccessRate * 100)}%`],
                ['Unsupported Assumption Rate', `${Math.round(report.aggregateMetrics.avgUnsupportedAssumptionRate * 100)}%`],
                ['Ambiguity Detection', `${Math.round(report.aggregateMetrics.clarificationDetectionRate * 100)}%`],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
                >
                  <div className="text-[11px] text-slate-400">{label}</div>
                  <div className="mt-1 text-xl font-bold text-slate-100">{value}</div>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">Problem</th>
                    <th className="px-3 py-2.5">Domain</th>
                    <th className="px-3 py-2.5">States / Trans</th>
                    <th className="px-3 py-2.5">State Acc</th>
                    <th className="px-3 py-2.5">Trans Acc</th>
                    <th className="px-3 py-2.5">Guard Acc</th>
                    <th className="px-3 py-2.5">Reachable</th>
                    <th className="px-3 py-2.5">Valid</th>
                    <th className="px-3 py-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {report.results.map((r) => {
                    const orig = cases.find((c) => c.id === r.caseId);
                    return (
                      <tr key={r.caseId} className="hover:bg-slate-900/40">
                        <td className="px-3 py-2 font-mono text-slate-400">{r.number}</td>
                        <td className="px-3 py-2 font-medium text-slate-100">{r.title}</td>
                        <td className="px-3 py-2 text-slate-400">{r.domain}</td>
                        <td className="px-3 py-2 font-mono text-slate-300">
                          {r.generatedStateCount} / {r.generatedTransitionCount}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-200">
                          {Math.round(r.stateAccuracy * 100)}%
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-200">
                          {Math.round(r.transitionAccuracy * 100)}%
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-200">
                          {Math.round(r.guardAccuracy * 100)}%
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-200">
                          {Math.round(r.reachabilityRate * 100)}%
                        </td>
                        <td className="px-3 py-2">
                          {r.structuralValid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Pass
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-400">
                              <ShieldAlert className="h-3.5 w-3.5" /> Fail
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {orig && (
                            <button
                              type="button"
                              onClick={() => onLaunchCase(orig.title, orig.problemDescription)}
                              className="text-indigo-400 hover:text-indigo-300"
                            >
                              Open
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
