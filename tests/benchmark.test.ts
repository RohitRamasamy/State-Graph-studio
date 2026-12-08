import { describe, expect, it } from 'vitest';
import { BENCHMARK_CASES, runBenchmarkSuite } from '@/lib/benchmark/suite';

describe('30-Domain State Machine Benchmark Suite', () => {
  it('defines at least 30 distinct realistic benchmark cases', () => {
    expect(BENCHMARK_CASES.length).toBeGreaterThanOrEqual(30);
  });

  it('executes all 30 benchmark cases with structural validity, reachability, rendering, and SCXML export', async () => {
    const report = await runBenchmarkSuite({ providerOverride: 'mock_dev' });

    const invalidCases = report.results.filter((r) => !r.structuralValid);
    if (invalidCases.length > 0) {
      const { generateStateMachine } = await import('@/lib/ai/providers');
      for (const inv of invalidCases) {
        const bc = BENCHMARK_CASES.find((c) => c.id === inv.caseId)!;
        const debugOut = await generateStateMachine({ problemDescription: bc.problemDescription, name: bc.title, providerOverride: 'mock_dev' });
        console.error('DEBUG INVALID:', inv.caseId, {
          states: debugOut.model.states.map((s) => ({ id: s.id, isInitial: s.isInitial, isFinal: s.isFinal })),
          transitions: debugOut.model.transitions.map((t) => `${t.id}: ${t.source} -> ${t.target} (${t.event})`),
          issues: debugOut.validation.issues,
        });
      }
    }

    expect(report.totalCases).toBe(30);
    expect(report.aggregateMetrics.structuralValidityRate).toBe(1);
    expect(report.aggregateMetrics.diagramRenderingSuccessRate).toBe(1);
    expect(report.aggregateMetrics.avgReachabilityRate).toBeGreaterThanOrEqual(0.95);
    expect(report.aggregateMetrics.clarificationDetectionRate).toBe(1);

    for (const r of report.results) {
      expect(r.structuralValid).toBe(true);
      expect(r.diagramRendered).toBe(true);
      expect(r.scxmlExported).toBe(true);
      expect(r.simulatorInitialized).toBe(true);
    }

    // Print benchmark metrics summary for verifiable test reporting
    console.log('=== 30-DOMAIN BENCHMARK METRICS ===');
    console.log(JSON.stringify(report.aggregateMetrics, null, 2));
  });
});
