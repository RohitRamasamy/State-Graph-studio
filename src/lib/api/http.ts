import { NextResponse } from 'next/server';
import { checkRateLimit, redactSecrets } from '@/lib/security/guardrails';

export function getClientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') ?? 'local-client';
}

export function enforceRateLimit(request: Request): NextResponse | null {
  const res = checkRateLimit(getClientKey(request));
  if (!res.allowed) {
    return NextResponse.json(
      {
        error: 'Rate limit exceeded. Please wait before retrying.',
        resetAfterMs: res.resetAfterMs,
      },
      { status: 429 }
    );
  }
  return null;
}

export function apiError(err: unknown, status = 500): NextResponse {
  const raw = err instanceof Error ? err.message : 'Unexpected server error';
  const safe = redactSecrets(raw);
  return NextResponse.json({ error: safe }, { status });
}
