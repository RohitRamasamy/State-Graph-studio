import { describe, expect, it } from 'vitest';
import { generateStateMachine } from '@/lib/ai/providers';
import { analyzeProblemDescription, buildModelFromSemantics } from '@/lib/ai/semantic-analyzer';
import { refineModelConversationally } from '@/lib/reasoning/engine';
import { validateStateMachineModel } from '@/lib/validator/engine';

describe('4-Way Problem Classification, Dynamic Clarification & Separated Scoring', () => {
  it('1. classifies "fire sensing machine" as INCOMPLETE_STATE_BASED and asks domain-relevant questions', () => {
    const analysis = analyzeProblemDescription('fire sensing machine');
    expect(analysis.isStateBased).toBe(true);
    expect(analysis.classification).toBe('INCOMPLETE_STATE_BASED');
    expect(analysis.classificationSummary).toContain(
      'I can model a fire sensing machine as a state machine. Let me understand its operation.'
    );

    const qText = analysis.clarificationQuestions.map((q) => q.question.toLowerCase()).join(' | ');
    expect(qText).toContain('temperature, smoke, or both');
    expect(qText).toContain('smoke or fire is detected');
    expect(qText).toContain('alarm automatically');
    expect(qText).toContain('fire suppression');
    expect(qText).toContain('reset after an alarm');
  });

  it('2-5. recognizes short recognizable systems without false rejection', () => {
    const traffic = analyzeProblemDescription('Traffic light controller');
    expect(traffic.isStateBased).toBe(true);
    expect(traffic.classification).toBe('INCOMPLETE_STATE_BASED');
    expect(traffic.clarificationQuestions.length).toBeGreaterThanOrEqual(2);

    const atm = analyzeProblemDescription('ATM withdrawal system');
    expect(atm.isStateBased).toBe(true);
    expect(atm.classification).toBe('INCOMPLETE_STATE_BASED');
    expect(atm.clarificationQuestions.length).toBeGreaterThanOrEqual(2);

    const shopping = analyzeProblemDescription('An online shopping application');
    expect(shopping.isStateBased).toBe(true);
    expect(['AMBIGUOUS', 'INCOMPLETE_STATE_BASED']).toContain(shopping.classification);
    expect(shopping.clarificationQuestions.length).toBeGreaterThanOrEqual(2);

    const hospital = analyzeProblemDescription('A hospital patient admission system');
    expect(hospital.isStateBased).toBe(true);
    expect(hospital.classification).toBe('INCOMPLETE_STATE_BASED');
    expect(hospital.clarificationQuestions.length).toBeGreaterThanOrEqual(2);
  });

  it('6. generates supported states for "A machine that detects smoke and activates an alarm." without inventing unsupported transitions', async () => {
    const out = await generateStateMachine({
      problemDescription: 'A machine that detects smoke and activates an alarm.',
      name: 'Smoke Alarm',
    });
    expect(out.analysis.isStateBased).toBe(true);
    expect(out.model.states.map((s) => s.id)).toEqual(
      expect.arrayContaining(['monitoring', 'smoke_detected', 'alarm_active'])
    );
    // Without draftWithUnresolved, no unsupported suppression state should be invented
    expect(out.model.states.some((s) => s.id === 'suppression_active')).toBe(false);
    expect(out.analysis.clarificationQuestions.some((q) => /reset/i.test(q.question))).toBe(true);
  });

  it('supports preliminary draft generation with user-edited, clearly labelled assumptions', () => {
    const analysis = analyzeProblemDescription('fire sensing machine');
    const draft = buildModelFromSemantics({
      problemDescription: 'fire sensing machine',
      name: 'Fire Sensing Machine Draft',
      draftWithUnresolved: true,
      editedAssumptions: analysis.clarificationQuestions.map((q) => ({
        id: q.id,
        statement: q.defaultAssumption ?? q.question,
        enabled: true,
      })),
    });

    expect(draft.states.length).toBeGreaterThanOrEqual(2);
    expect(draft.assumptions.length).toBeGreaterThan(0);
    // Assumed rules must NEVER be represented as verified confirmed requirements
    expect(draft.assumptions.every((a) => a.verified === false)).toBe(true);
    expect(draft.states.some((s) => s.metadata?.isDraftUnresolved)).toBe(true);

    const validation = validateStateMachineModel(draft);
    expect(validation.applicable).toBe(true);
    expect(['Needs Verification', 'Incomplete Draft']).toContain(
      validation.metrics.overallQuality.label
    );
    expect(validation.metrics.overallQuality.label).not.toBe('Production Ready');
  });

  it('7. classifies "A person wants to start a business." as NOT_NATURALLY_STATE_BASED and does NOT output 99/100', async () => {
    const out = await generateStateMachine({
      problemDescription: 'A person wants to start a business.',
    });
    expect(out.analysis.isStateBased).toBe(false);
    expect(out.analysis.classification).toBe('NOT_NATURALLY_STATE_BASED');
    expect(out.model.modellingType).toBe('non_state_based');
    expect(out.validation.applicable).toBe(false);
    expect(out.validation.score).toBeNull();
    expect(out.validation.metrics.structuralValidation).toBeNull();
    expect(out.validation.metrics.overallQuality.label).toBe('Not Applicable');
  });

  it('separates classification confidence, completeness, structural validation, and requirement coverage for valid machines', async () => {
    const out = await generateStateMachine({
      problemDescription:
        'A customer places an order. The system checks whether payment is successful. If payment succeeds, the order is confirmed and sent for processing. If payment fails, the customer can retry three times. If all attempts fail, the order is cancelled. Once processing begins, the order can be shipped. If delivery fails, it should be returned.',
      name: 'Order Lifecycle',
    });
    expect(out.analysis.classification).toBe('VALID_STATE_BASED');
    expect(out.validation.applicable).toBe(true);
    expect(out.validation.metrics.classificationConfidence).toBeGreaterThanOrEqual(80);
    expect(out.validation.metrics.structuralValidation).toBe(100);
    expect(out.validation.metrics.modelCompleteness).toBeGreaterThanOrEqual(80);
    expect(out.validation.metrics.requirementCoverage).toBeGreaterThanOrEqual(80);
  });

  it('auto-fills meaningful state diagrams immediately for brief ideas and supports conversational follow-up tweaks', async () => {
    for (const idea of [
      'Traffic light controller',
      'ATM withdrawal system',
      'A hospital patient admission system',
      'vending machine',
    ]) {
      const out = await generateStateMachine({
        problemDescription: idea,
        name: idea,
        draftWithUnresolved: true,
      });
      expect(out.model.states.length).toBeGreaterThanOrEqual(4);
      expect(out.model.transitions.length).toBeGreaterThanOrEqual(3);
      expect(out.validation.valid).toBe(true);
    }

    const fire = await generateStateMachine({
      problemDescription: 'fire sensing machine',
      name: 'Fire Sensor',
      draftWithUnresolved: true,
    });
    const withTimeout = await refineModelConversationally({
      model: fire.model,
      instruction: 'Add timeout path if nobody responds',
    });
    expect(withTimeout.model.states.some((s) => s.id === 'timed_out')).toBe(true);

    const renamed = await refineModelConversationally({
      model: withTimeout.model,
      instruction: 'Rename Alarm Active to Siren On',
    });
    expect(renamed.model.states.some((s) => s.name === 'Siren On')).toBe(true);

    const removed = await refineModelConversationally({
      model: renamed.model,
      instruction: 'Remove Suppression Active',
    });
    expect(removed.model.states.some((s) => s.id === 'suppression_active')).toBe(false);
  });
});
