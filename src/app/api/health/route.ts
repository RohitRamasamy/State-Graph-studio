import { NextResponse } from 'next/server';
import { getPublicProviderStatus } from '@/lib/ai/providers';
import { getDatabase } from '@/lib/db/sqlite';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const db = getDatabase();
    db.prepare('SELECT 1').get();
    const ai = getPublicProviderStatus();
    return NextResponse.json({
      status: 'ok',
      database: 'connected',
      ai,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { status: 'error', error: err instanceof Error ? err.message : 'Health check failed' },
      { status: 500 }
    );
  }
}
