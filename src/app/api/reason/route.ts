import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, enforceRateLimit } from '@/lib/api/http';
import {
  analyzeEdgeCases,
  askTheDiagram,
  compareVersions,
  explainDiagram,
  explainTransition,
  findMissingScenarios,
  improveDiagram,
  refineModelConversationally,
  regenerateSelectedSection,
} from '@/lib/reasoning/engine';
import { validateCanonicalSchema, type StateMachineModel } from '@/lib/schema/canonical';
import { validateStateMachineModel } from '@/lib/validator/engine';

export const runtime = 'nodejs';

const reasonSchema = z.object({
  action: z.enum([
    'explain_diagram',
    'explain_transition',
    'missing_scenarios',
    'edge_cases',
    'improve',
    'compare_versions',
    'regenerate_section',
    'ask',
    'refine_chat',
  ]),
  model: z.unknown(),
  transitionId: z.string().optional(),
  compareWithModel: z.unknown().optional(),
  selectedStateIds: z.array(z.string()).optional(),
  instruction: z.string().max(2000).optional(),
  question: z.string().max(2000).optional(),
});

export async function POST(request: Request) {
  const limited = enforceRateLimit(request);
  if (limited) return limited;

  try {
    const body = await request.json();
    const parsed = reasonSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid reasoning request', details: parsed.error.issues },
        { status: 400 }
      );
    }

    const schemaCheck = validateCanonicalSchema(parsed.data.model);
    if (!schemaCheck.valid) {
      return NextResponse.json(
        { error: 'Canonical model failed schema validation.', details: schemaCheck.errors },
        { status: 422 }
      );
    }

    const model = parsed.data.model as StateMachineModel;
    const validation = validateStateMachineModel(model);

    switch (parsed.data.action) {
      case 'explain_diagram':
        return NextResponse.json({ result: explainDiagram(model) });

      case 'explain_transition':
        if (!parsed.data.transitionId) {
          return NextResponse.json({ error: 'transitionId is required.' }, { status: 400 });
        }
        return NextResponse.json({
          result: explainTransition(model, parsed.data.transitionId),
        });

      case 'missing_scenarios':
        return NextResponse.json({ result: findMissingScenarios(model, validation) });

      case 'edge_cases':
        return NextResponse.json({ result: analyzeEdgeCases(model) });

      case 'improve':
        return NextResponse.json({ result: improveDiagram(model, validation) });

      case 'compare_versions': {
        const checkB = validateCanonicalSchema(parsed.data.compareWithModel);
        if (!checkB.valid) {
          return NextResponse.json({ error: 'Invalid comparison model.' }, { status: 400 });
        }
        return NextResponse.json({
          result: compareVersions(model, parsed.data.compareWithModel as StateMachineModel),
        });
      }

      case 'regenerate_section':
        return NextResponse.json({
          result: await regenerateSelectedSection({
            model,
            selectedStateIds: parsed.data.selectedStateIds ?? [],
            instruction: parsed.data.instruction ?? 'Add missing validation and recovery path',
          }),
        });

      case 'ask':
        if (!parsed.data.question) {
          return NextResponse.json({ error: 'question is required.' }, { status: 400 });
        }
        return NextResponse.json({
          result: await askTheDiagram({
            model,
            validation,
            question: parsed.data.question,
          }),
        });

      case 'refine_chat':
        if (!parsed.data.instruction) {
          return NextResponse.json({ error: 'instruction is required.' }, { status: 400 });
        }
        return NextResponse.json({
          result: await refineModelConversationally({
            model,
            instruction: parsed.data.instruction,
          }),
        });
    }
  } catch (err) {
    return apiError(err, 500);
  }
}
