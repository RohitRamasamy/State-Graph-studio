import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getPublicProviderStatus, updateServerAiConfig } from '@/lib/ai/providers';
import { apiError, enforceRateLimit } from '@/lib/api/http';

export const runtime = 'nodejs';

const updateSettingsSchema = z.object({
  preferredProvider: z.enum(['openai', 'gemini', 'anthropic', 'mock_dev']).optional(),
  openaiApiKey: z.string().max(300).optional(),
  geminiApiKey: z.string().max(300).optional(),
  anthropicApiKey: z.string().max(300).optional(),
  openaiModel: z.string().max(100).optional(),
  geminiModel: z.string().max(100).optional(),
  anthropicModel: z.string().max(100).optional(),
});

export async function GET() {
  return NextResponse.json(getPublicProviderStatus());
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const body = await request.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid settings payload', details: parsed.error.issues },
        { status: 400 }
      );
    }
    updateServerAiConfig(parsed.data);
    return NextResponse.json(getPublicProviderStatus());
  } catch (err) {
    return apiError(err, 500);
  }
}
