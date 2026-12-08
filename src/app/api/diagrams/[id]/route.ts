import { NextResponse } from 'next/server';
import { apiError, enforceRateLimit } from '@/lib/api/http';
import { deleteDiagram, getDiagram, listDiagramVersions } from '@/lib/db/sqlite';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const diagram = getDiagram(id);
    if (!diagram) {
      return NextResponse.json({ error: 'Diagram not found.' }, { status: 404 });
    }
    const versions = listDiagramVersions(id);
    return NextResponse.json({ diagram, versions });
  } catch (err) {
    return apiError(err, 500);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const { id } = await context.params;
    const deleted = deleteDiagram(id);
    if (!deleted) {
      return NextResponse.json({ error: 'Diagram not found.' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return apiError(err, 500);
  }
}
