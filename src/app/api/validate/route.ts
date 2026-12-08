import { NextResponse } from 'next/server';
import { apiError, enforceRateLimit } from '@/lib/api/http';
import { validateCanonicalSchema, type StateMachineModel } from '@/lib/schema/canonical';
import { validateStateMachineModel } from '@/lib/validator/engine';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const body = (await request.json()) as { model?: unknown };
    if (!body?.model) {
      return NextResponse.json({ error: 'Request must include a canonical model.' }, { status: 400 });
    }
    const schemaCheck = validateCanonicalSchema(body.model);
    if (!schemaCheck.valid) {
      return NextResponse.json(
        { error: 'Canonical schema validation failed.', schemaErrors: schemaCheck.errors },
        { status: 422 }
      );
    }
    const validation = validateStateMachineModel(body.model as StateMachineModel);
    return NextResponse.json({ schemaValid: true, validation });
  } catch (err) {
    return apiError(err, 500);
  }
}
