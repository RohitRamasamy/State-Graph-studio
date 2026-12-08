import { describe, expect, it } from 'vitest';
import { generateStateMachine } from '@/lib/ai/providers';
import {
  analyzeRenderedLayoutQuality,
  buildReactFlowElements,
  layoutWithElk,
  resolveLayoutPlan,
  simplifyModelForDisplay,
} from '@/lib/diagram/layout';
import { CANONICAL_SCHEMA_VERSION, type StateMachineModel } from '@/lib/schema/canonical';

const ACCEPTANCE_CASES: Array<{ key: string; title: string; prompt: string }> = [
  {
    key: 'A_ATM',
    title: 'ATM Withdrawal',
    prompt:
      'A customer inserts an ATM card and enters PIN verification. If PIN fails, the user can retry 3 times. If all attempts fail, the card is retained. Once verified, the ATM checks account balance. If funds are sufficient, cash is dispensed and the transaction completes. If funds are insufficient, the withdrawal is declined.',
  },
  {
    key: 'B_ECOMMERCE',
    title: 'E-Commerce Order Processing',
    prompt:
      'A customer places an order. The system checks whether payment is successful. If payment succeeds, the order is confirmed and sent for processing. If payment fails, the customer can retry three times. If all attempts fail, the order is cancelled. Once processing begins, the order can be shipped. If delivery fails, it should be returned.',
  },
  {
    key: 'C_SMOKE_DETECTION',
    title: 'Smoke Detection System',
    prompt:
      'Smoke detector monitors air quality in standby. When level one smoke threshold triggers, system enters pre-alarm warning. When level two threshold triggers, audible alarm activates. When level three critical threshold triggers, system enters emergency mode and activates suppression.',
  },
  {
    key: 'D_TRAFFIC_LIGHT',
    title: 'Traffic Light Controller',
    prompt:
      'The traffic signal starts in Red state. After timer expires, it transitions to Green. After green timer expires, it transitions to Yellow. After yellow timer expires, it returns to Red. If fault occurs, it enters Flashing Amber maintenance mode.',
  },
  {
    key: 'E_HOSPITAL_CONCURRENT',
    title: 'Hospital Admission Concurrent',
    prompt:
      'Patient arrives at hospital reception. In parallel: patient registration and insurance verification execute concurrently. Once both complete, patient proceeds to triage assessment and ward admission.',
  },
  {
    key: 'F_AUTH_OTP',
    title: 'Authentication OTP & Lockout',
    prompt:
      'User submits credentials for login. System sends OTP verification challenge. If OTP succeeds, session becomes authenticated. If OTP fails, user can retry 3 times. If all attempts fail, account is locked and user can initiate password reset.',
  },
];

function buildSyntheticGraph(stateCount: number): StateMachineModel {
  const now = new Date().toISOString();
  const states = Array.from({ length: stateCount }, (_, i) => ({
    id: `state_${i}`,
    name: `Stage ${i}`,
    description: `Stage ${i} description`,
    type: (i === stateCount - 1 ? 'final' : 'normal') as 'normal' | 'final',
    isInitial: i === 0,
    isFinal: i === stateCount - 1,
    parentId: null,
    entryActions: [],
    exitActions: [],
  }));

  const transitions = [];
  for (let i = 0; i < stateCount - 1; i++) {
    transitions.push({
      id: `t_${i}`,
      source: `state_${i}`,
      target: `state_${i + 1}`,
      event: `STEP_${i}`,
      guard: i % 3 === 0 ? `flag_${i} == true` : null,
      guardEvaluable: true,
      action: null,
      description: '',
      priority: 0,
      requirementRef: null,
      isEventless: false,
    });
    if (i > 2 && i % 5 === 0) {
      transitions.push({
        id: `t_err_${i}`,
        source: `state_${i}`,
        target: `state_${stateCount - 1}`,
        event: `ABORT_${i}`,
        guard: null,
        guardEvaluable: true,
        action: 'abort()',
        description: '',
        priority: 0,
        requirementRef: null,
        isEventless: false,
        isExceptionPath: true,
      });
    }
  }

  return {
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    id: `synth_${stateCount}`,
    name: `Synthetic ${stateCount}-State Machine`,
    problemDescription: 'Scalability test',
    domain: 'General',
    modellingType: 'fsm',
    modelVersion: 1,
    createdAt: now,
    updatedAt: now,
    nonStateBasedReasoning: null,
    assumptions: [],
    requirementReferences: [],
    contextVariables: [],
    clarificationQuestions: [],
    states,
    transitions,
  };
}

describe('ELK Orthogonal Layout Engine & Visual Quality Acceptance Tests', () => {
  it.each(ACCEPTANCE_CASES)(
    'produces zero node/label overlaps and zero edge-through-node intersections for $key',
    async ({ title, prompt }) => {
      const gen = await generateStateMachine({ problemDescription: prompt, name: title });
      expect(gen.model.states.length).toBeGreaterThanOrEqual(3);

      for (const view of [gen.model, simplifyModelForDisplay(gen.model)]) {
        const built = buildReactFlowElements(view);
        const laid = await layoutWithElk(built.nodes, built.edges, {
          mode: 'AUTO',
          model: view,
        });

        expect(laid.nodes.length).toBe(view.states.length);
        expect(laid.edges.length).toBe(view.transitions.length);

        const quality = analyzeRenderedLayoutQuality(laid.nodes, laid.edges);
        expect(quality.nodeOverlapCount).toBe(0);
        expect(quality.labelOverlapCount).toBe(0);
        expect(quality.edgeNodeIntersectionCount).toBe(0);
        expect(quality.boundingBox.width).toBeGreaterThan(200);
        expect(quality.boundingBox.height).toBeGreaterThan(60);
      }
    }
  );

  it('scales cleanly with zero node/label overlaps for 5, 15, 30, and 50+ states', async () => {
    for (const count of [5, 15, 30, 52]) {
      const m = buildSyntheticGraph(count);
      const mode = count >= 20 ? 'COMPACT' : 'AUTO';
      const built = buildReactFlowElements(m);
      const laid = await layoutWithElk(built.nodes, built.edges, { mode, model: m });

      const quality = analyzeRenderedLayoutQuality(laid.nodes, laid.edges);
      expect(laid.nodes.length).toBe(count);
      expect(quality.nodeOverlapCount).toBe(0);
      expect(quality.labelOverlapCount).toBe(0);
    }
  });

  it('supports all 6 layout modes (AUTO, LR, TB, HIERARCHICAL, COMPACT, RADIAL)', async () => {
    const m = buildSyntheticGraph(6);
    const built = buildReactFlowElements(m);

    for (const mode of ['AUTO', 'LR', 'TB', 'HIERARCHICAL', 'COMPACT', 'RADIAL'] as const) {
      const plan = resolveLayoutPlan(m, mode);
      expect(['LR', 'TB', 'HIERARCHICAL', 'COMPACT', 'RADIAL']).toContain(plan.effectiveMode);

      const laid = await layoutWithElk(built.nodes, built.edges, { mode, model: m });
      expect(laid.nodes.length).toBe(6);
      const quality = analyzeRenderedLayoutQuality(laid.nodes, laid.edges);
      expect(quality.nodeOverlapCount).toBe(0);
    }
  });
});
