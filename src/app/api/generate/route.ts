import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateStateMachine, getPublicProviderStatus } from '@/lib/ai/providers';
import { analyzeProblemDescription } from '@/lib/ai/semantic-analyzer';
import { apiError, enforceRateLimit } from '@/lib/api/http';
import { sanitizeUserInput } from '@/lib/security/guardrails';

export const runtime = 'nodejs';

const generateRequestSchema = z.object({
  problemDescription: z.string().min(2, 'Problem description is required.').max(20000),
  name: z.string().max(160).optional(),
  analyzeOnly: z.boolean().optional(),
  draftWithUnresolved: z.boolean().optional(),
  providerOverride: z.enum(['openai', 'gemini', 'anthropic', 'mock_dev']).optional(),
  clarifications: z
    .array(
      z.object({
        id: z.string(),
        question: z.string(),
        status: z.enum(['answered', 'skipped', 'assumed']),
        answer: z.string().max(2000).optional(),
      })
    )
    .optional(),
  editedAssumptions: z
    .array(
      z.object({
        id: z.string(),
        statement: z.string().max(1000),
        enabled: z.boolean(),
      })
    )
    .optional(),
});

export async function POST(request: Request) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const body = await request.json();
    const parsed = generateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid generation request', details: parsed.error.issues },
        { status: 400 }
      );
    }

    const { problemDescription, analyzeOnly, ...rest } = parsed.data;
    const sanitized = sanitizeUserInput(problemDescription, 'problem');

    if (analyzeOnly) {
      const analysis = analyzeProblemDescription(sanitized.cleanText);
      const status = getPublicProviderStatus();
      return NextResponse.json({
        mode: status.isMockDevMode ? 'mock_dev' : 'live_llm',
        provider: status.activeProvider,
        analysis,
        securityWarnings: sanitized.warnings,
      });
    }

    const result = await generateStateMachine({
      problemDescription: sanitized.cleanText,
      ...rest,
    });
    return NextResponse.json(result);
  } catch (err) {
    return apiError(err, 500);
  }
}
