import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, enforceRateLimit } from '@/lib/api/http';
import {
  createProject,
  listDiagrams,
  listProjects,
  saveDiagram,
} from '@/lib/db/sqlite';
import { validateCanonicalSchema, type StateMachineModel } from '@/lib/schema/canonical';
import { validateStateMachineModel } from '@/lib/validator/engine';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') ?? undefined;
    return NextResponse.json({
      projects: listProjects(),
      diagrams: listDiagrams(search),
    });
  } catch (err) {
    return apiError(err, 500);
  }
}

const postBodySchema = z.union([
  z.object({
    kind: z.literal('project'),
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional(),
  }),
  z.object({
    kind: z.literal('diagram').optional(),
    projectId: z.string().optional(),
    summary: z.string().max(300).optional(),
    model: z.unknown(),
  }),
]);

export async function POST(request: Request) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const body = await request.json();
    const parsed = postBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid persistence payload', details: parsed.error.issues },
        { status: 400 }
      );
    }

    if ('kind' in parsed.data && parsed.data.kind === 'project') {
      const project = createProject(parsed.data.name, parsed.data.description);
      return NextResponse.json({ project }, { status: 201 });
    }

    const diagData = parsed.data as { model: unknown; projectId?: string; summary?: string };
    const schemaCheck = validateCanonicalSchema(diagData.model);
    if (!schemaCheck.valid) {
      return NextResponse.json(
        { error: 'Cannot save invalid canonical model.', details: schemaCheck.errors },
        { status: 422 }
      );
    }
    const model = diagData.model as StateMachineModel;
    const validation = validateStateMachineModel(model);
    const saved = saveDiagram({
      model,
      projectId: diagData.projectId,
      summary: diagData.summary,
      validation,
    });
    return NextResponse.json({ diagram: saved, validation }, { status: 201 });
  } catch (err) {
    return apiError(err, 500);
  }
}
