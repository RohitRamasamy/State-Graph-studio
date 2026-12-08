import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, enforceRateLimit } from '@/lib/api/http';
import { BENCHMARK_CASES, runBenchmarkSuite } from '@/lib/benchmark/suite';
import { listBenchmarkRuns, saveBenchmarkRun } from '@/lib/db/sqlite';

export const runtime = 'nodejs';

export async function GET() {
  try {
    return NextResponse.json({
      cases: BENCHMARK_CASES,
      recentRuns: listBenchmarkRuns(),
    });
  } catch (err) {
    return apiError(err, 500);
  }
}

const runBenchSchema = z.object({
  providerOverride: z.enum(['openai', 'gemini', 'anthropic', 'mock_dev']).optional(),
  limit: z.number().int().min(1).max(30).optional(),
});

export async function POST(request: Request) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = runBenchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid benchmark payload' }, { status: 400 });
    }
    const report = await runBenchmarkSuite(parsed.data);
    const runId = saveBenchmarkRun({
      provider: report.provider,
      totalCases: report.totalCases,
      metrics: report.aggregateMetrics,
      results: report.results,
    });
    return NextResponse.json({ runId, report });
  } catch (err) {
    return apiError(err, 500);
  }
}
