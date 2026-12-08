import {
  doGuardsOverlap,
  isGuardContradictory,
  parseGuardExpression,
} from '@/lib/guards/evaluator';
import type { CanonicalState, CanonicalTransition, StateMachineModel } from '@/lib/schema/canonical';

export type ValidationSeverity = 'critical' | 'warning' | 'info' | 'unverified_assumption';

export interface ValidationIssue {
  id: string;
  checkNumber: number;
  checkName: string;
  severity: ValidationSeverity;
  message: string;
  recommendation?: string;
  affectedStateIds: string[];
  affectedTransitionIds: string[];
  requiresHumanReview?: boolean;
}

export interface SeparatedQualityMetrics {
  classificationConfidence: number | null;
  modelCompleteness: number | null;
  structuralValidation: number | null;
  requirementCoverage: number | null;
  overallQuality: {
    score: number | null;
    label: 'Production Ready' | 'Needs Verification' | 'Incomplete Draft' | 'Not Applicable';
    summary: string;
  };
}

export interface ValidationSummary {
  applicable: boolean;
  valid: boolean;
  score: number | null;
  metrics: SeparatedQualityMetrics;
  counts: Record<ValidationSeverity, number>;
  issues: ValidationIssue[];
  reachableStateIds: string[];
  unreachableStateIds: string[];
  deadEndStateIds: string[];
  checkedAt: string;
}

function getEffectiveInitialStates(
  states: CanonicalState[],
  transitions: CanonicalTransition[],
  parentId: string | null
): CanonicalState[] {
  const scoped = states.filter((s) => (s.parentId ?? null) === parentId);
  const flagged = scoped.filter((s) => s.isInitial || s.type === 'initial');
  if (flagged.length > 0) return flagged;
  // Also recognize transitions from an initial pseudostate
  const initPseudoIds = new Set(scoped.filter((s) => s.type === 'initial').map((s) => s.id));
  if (initPseudoIds.size > 0) {
    const targets = transitions
      .filter((t) => initPseudoIds.has(t.source))
      .map((t) => scoped.find((s) => s.id === t.target))
      .filter((s): s is CanonicalState => Boolean(s));
    if (targets.length > 0) return targets;
  }
  return [];
}

/**
 * Independent 20-check formal validation engine for Canonical State Machine Models.
 * Evaluates structural integrity, reachability, guard decidability, retry soundness,
 * hierarchy, concurrency, and modelling completeness without relying on LLM self-checks.
 */
export function validateStateMachineModel(model: StateMachineModel): ValidationSummary {
  const issues: ValidationIssue[] = [];
  let issueSeq = 1;

  const pushIssue = (issue: Omit<ValidationIssue, 'id'>) => {
    issues.push({ id: `val_${issueSeq++}`, ...issue });
  };

  if (model.modellingType === 'non_state_based' || model.nonStateBasedReasoning?.isStateBased === false) {
    pushIssue({
      checkNumber: 0,
      checkName: 'Paradigm Suitability',
      severity: 'info',
      message:
        model.nonStateBasedReasoning?.reason ||
        'Input was classified as not naturally state-based.',
      recommendation:
        model.nonStateBasedReasoning?.suggestedAlternative ||
        'Consider using a flowchart, sequence diagram, or entity-relationship diagram.',
      affectedStateIds: [],
      affectedTransitionIds: [],
    });
  }

  // Check 3: Unique state IDs
  const stateMap = new Map<string, CanonicalState>();
  const duplicateStateIds = new Set<string>();
  for (const s of model.states) {
    if (stateMap.has(s.id)) {
      duplicateStateIds.add(s.id);
    } else {
      stateMap.set(s.id, s);
    }
  }
  if (duplicateStateIds.size > 0) {
    pushIssue({
      checkNumber: 3,
      checkName: 'Unique State IDs',
      severity: 'critical',
      message: `Duplicate state ID(s) detected: ${Array.from(duplicateStateIds).join(', ')}.`,
      recommendation: 'Ensure every state has a globally unique ID.',
      affectedStateIds: Array.from(duplicateStateIds),
      affectedTransitionIds: [],
    });
  }

  // Check 4: Unique transition IDs
  const transitionMap = new Map<string, CanonicalTransition>();
  const duplicateTransitionIds = new Set<string>();
  for (const t of model.transitions) {
    if (transitionMap.has(t.id)) {
      duplicateTransitionIds.add(t.id);
    } else {
      transitionMap.set(t.id, t);
    }
  }
  if (duplicateTransitionIds.size > 0) {
    pushIssue({
      checkNumber: 4,
      checkName: 'Unique Transition IDs',
      severity: 'critical',
      message: `Duplicate transition ID(s) detected: ${Array.from(duplicateTransitionIds).join(', ')}.`,
      recommendation: 'Assign a unique identifier to every transition.',
      affectedStateIds: [],
      affectedTransitionIds: Array.from(duplicateTransitionIds),
    });
  }

  // Check 1: Exactly one initial state for single-region root (and composite containers)
  const rootInitials = getEffectiveInitialStates(model.states, model.transitions, null);
  if (model.states.length > 0 && rootInitials.length === 0) {
    pushIssue({
      checkNumber: 1,
      checkName: 'Single Initial State',
      severity: 'critical',
      message: 'No root initial state is defined for this state machine.',
      recommendation: 'Mark exactly one top-level state with isInitial = true.',
      affectedStateIds: [],
      affectedTransitionIds: [],
    });
  } else if (rootInitials.length > 1) {
    pushIssue({
      checkNumber: 1,
      checkName: 'Single Initial State',
      severity: 'critical',
      message: `Multiple root initial states found (${rootInitials.map((s) => s.id).join(', ')}). A single-region machine must have exactly one root initial state.`,
      recommendation: 'Keep only one root initial state or wrap concurrent regions in a parallel state.',
      affectedStateIds: rootInitials.map((s) => s.id),
      affectedTransitionIds: [],
    });
  }

  // Check 2: Every transition references existing states
  for (const t of model.transitions) {
    const missingSrc = !stateMap.has(t.source);
    const missingTgt = !stateMap.has(t.target);
    if (missingSrc || missingTgt) {
      pushIssue({
        checkNumber: 2,
        checkName: 'Valid Transition References',
        severity: 'critical',
        message: `Transition "${t.id}" references non-existent ${missingSrc ? `source "${t.source}"` : ''}${missingSrc && missingTgt ? ' and ' : ''}${missingTgt ? `target "${t.target}"` : ''}.`,
        recommendation: 'Update or remove the dangling transition reference.',
        affectedStateIds: [],
        affectedTransitionIds: [t.id],
      });
    }
  }

  // Check 5: No invalid initial or final-state configuration
  for (const s of model.states) {
    const outgoing = model.transitions.filter((t) => t.source === s.id);
    if ((s.isFinal || s.type === 'final') && outgoing.length > 0) {
      pushIssue({
        checkNumber: 5,
        checkName: 'Initial / Final Configuration',
        severity: 'critical',
        message: `Final state "${s.name}" (${s.id}) has ${outgoing.length} outgoing transition(s). Final states must be terminal.`,
        recommendation: 'Remove outgoing transitions from final states or unmark isFinal.',
        affectedStateIds: [s.id],
        affectedTransitionIds: outgoing.map((t) => t.id),
      });
    }
    if ((s.isInitial || s.type === 'initial') && (s.isFinal || s.type === 'final') && model.states.length > 1) {
      pushIssue({
        checkNumber: 5,
        checkName: 'Initial / Final Configuration',
        severity: 'warning',
        message: `State "${s.name}" (${s.id}) is marked both initial and final in a multi-state machine.`,
        recommendation: 'Verify whether the machine can terminate immediately without intermediate steps.',
        affectedStateIds: [s.id],
        affectedTransitionIds: [],
      });
    }
  }

  // Check 19: Invalid hierarchical relationships
  const childrenByParent = new Map<string, CanonicalState[]>();
  for (const s of model.states) {
    if (s.parentId) {
      const parent = stateMap.get(s.parentId);
      if (!parent) {
        pushIssue({
          checkNumber: 19,
          checkName: 'Valid Hierarchical Relationships',
          severity: 'critical',
          message: `State "${s.id}" references missing parentId "${s.parentId}".`,
          recommendation: 'Set parentId to null or an existing composite/parallel state.',
          affectedStateIds: [s.id],
          affectedTransitionIds: [],
        });
      } else if (parent.type !== 'composite' && parent.type !== 'parallel') {
        pushIssue({
          checkNumber: 19,
          checkName: 'Valid Hierarchical Relationships',
          severity: 'critical',
          message: `State "${s.id}" has parent "${parent.id}" of type "${parent.type}", which cannot contain child states.`,
          recommendation: `Change "${parent.id}" type to "composite" or "parallel", or unnest "${s.id}".`,
          affectedStateIds: [s.id, parent.id],
          affectedTransitionIds: [],
        });
      }
      // Cycle check
      const visited = new Set<string>([s.id]);
      let curr: CanonicalState | undefined = s;
      while (curr?.parentId) {
        if (visited.has(curr.parentId)) {
          pushIssue({
            checkNumber: 19,
            checkName: 'Valid Hierarchical Relationships',
            severity: 'critical',
            message: `Circular parentId hierarchy detected involving state "${s.id}".`,
            recommendation: 'Break the cycle in parentId assignments.',
            affectedStateIds: Array.from(visited),
            affectedTransitionIds: [],
          });
          break;
        }
        visited.add(curr.parentId);
        curr = stateMap.get(curr.parentId);
      }

      const list = childrenByParent.get(s.parentId) ?? [];
      list.push(s);
      childrenByParent.set(s.parentId, list);
    }
  }

  for (const s of model.states) {
    if (s.type === 'composite') {
      const children = childrenByParent.get(s.id) ?? [];
      if (children.length === 0) {
        pushIssue({
          checkNumber: 19,
          checkName: 'Valid Hierarchical Relationships',
          severity: 'warning',
          message: `Composite state "${s.name}" (${s.id}) has no child substates.`,
          recommendation: 'Add nested child states or convert it to a normal atomic state.',
          affectedStateIds: [s.id],
          affectedTransitionIds: [],
        });
      } else {
        const compInitials = getEffectiveInitialStates(model.states, model.transitions, s.id);
        if (compInitials.length !== 1) {
          pushIssue({
            checkNumber: 1,
            checkName: 'Composite Initial State',
            severity: 'warning',
            message: `Composite state "${s.name}" (${s.id}) has ${compInitials.length} initial child states (expected 1).`,
            recommendation: 'Designate exactly one default initial child inside each composite state.',
            affectedStateIds: [s.id, ...children.map((c) => c.id)],
            affectedTransitionIds: [],
          });
        }
      }
    }
  }

  // Check 20: Invalid concurrent-state configurations
  for (const s of model.states) {
    if (s.type === 'parallel') {
      const regions = childrenByParent.get(s.id) ?? [];
      if (regions.length < 2) {
        pushIssue({
          checkNumber: 20,
          checkName: 'Valid Concurrent Configuration',
          severity: 'critical',
          message: `Parallel state "${s.name}" (${s.id}) has ${regions.length} child region(s); at least 2 orthogonal regions are required.`,
          recommendation: 'Add at least two composite child regions or convert to a composite/normal state.',
          affectedStateIds: [s.id],
          affectedTransitionIds: [],
        });
      }
      for (const r of regions) {
        if (r.type !== 'composite' && r.type !== 'normal') {
          pushIssue({
            checkNumber: 20,
            checkName: 'Valid Concurrent Configuration',
            severity: 'warning',
            message: `Region "${r.id}" inside parallel state "${s.id}" has unexpected type "${r.type}".`,
            affectedStateIds: [s.id, r.id],
            affectedTransitionIds: [],
          });
        }
      }
      // Cross-region direct transitions between sibling regions inside same parallel state
      const regionMap = new Map<string, string>();
      const assignRegion = (nodeId: string, topRegionId: string) => {
        regionMap.set(nodeId, topRegionId);
        for (const ch of childrenByParent.get(nodeId) ?? []) {
          assignRegion(ch.id, topRegionId);
        }
      };
      for (const r of regions) assignRegion(r.id, r.id);

      for (const t of model.transitions) {
        const rSrc = regionMap.get(t.source);
        const rTgt = regionMap.get(t.target);
        if (rSrc && rTgt && rSrc !== rTgt) {
          pushIssue({
            checkNumber: 20,
            checkName: 'Valid Concurrent Configuration',
            severity: 'critical',
            message: `Transition "${t.id}" crosses directly between orthogonal regions "${rSrc}" and "${rTgt}" inside parallel state "${s.id}".`,
            recommendation: 'Communicate between orthogonal regions via events or exit via a join/parent transition.',
            affectedStateIds: [t.source, t.target, s.id],
            affectedTransitionIds: [t.id],
          });
        }
      }
    }

    if (s.type === 'fork') {
      const out = model.transitions.filter((t) => t.source === s.id);
      if (out.length < 2) {
        pushIssue({
          checkNumber: 20,
          checkName: 'Valid Concurrent Configuration',
          severity: 'warning',
          message: `Fork pseudostate "${s.id}" has ${out.length} outgoing transition(s); a fork should split into 2+ concurrent targets.`,
          affectedStateIds: [s.id],
          affectedTransitionIds: out.map((t) => t.id),
        });
      }
    }
    if (s.type === 'join') {
      const inc = model.transitions.filter((t) => t.target === s.id);
      if (inc.length < 2) {
        pushIssue({
          checkNumber: 20,
          checkName: 'Valid Concurrent Configuration',
          severity: 'warning',
          message: `Join pseudostate "${s.id}" has ${inc.length} incoming transition(s); a join should synchronize 2+ concurrent sources.`,
          affectedStateIds: [s.id],
          affectedTransitionIds: inc.map((t) => t.id),
        });
      }
    }
  }

  // Check 6 & 7: Reachability from initial configuration (hierarchy-aware BFS)
  const adjacency = new Map<string, string[]>();
  for (const s of model.states) adjacency.set(s.id, []);
  for (const t of model.transitions) {
    if (stateMap.has(t.source) && stateMap.has(t.target)) {
      adjacency.get(t.source)!.push(t.target);
    }
  }

  const reachable = new Set<string>();
  const queue: string[] = [];

  const enqueueState = (id: string) => {
    if (reachable.has(id) || !stateMap.has(id)) return;
    reachable.add(id);
    queue.push(id);
    const st = stateMap.get(id)!;
    // Entering a composite state also enters its initial child
    if (st.type === 'composite') {
      const compInits = getEffectiveInitialStates(model.states, model.transitions, st.id);
      for (const ci of compInits) enqueueState(ci.id);
      if (compInits.length === 0) {
        const firstChild = (childrenByParent.get(st.id) ?? [])[0];
        if (firstChild) enqueueState(firstChild.id);
      }
    }
    // Entering a parallel state enters all its child regions
    if (st.type === 'parallel') {
      for (const region of childrenByParent.get(st.id) ?? []) {
        enqueueState(region.id);
      }
    }
    // If child is reached directly, its parent container is active (allows parent-level transitions)
    if (st.parentId && stateMap.has(st.parentId)) {
      if (!reachable.has(st.parentId)) {
        reachable.add(st.parentId);
        queue.push(st.parentId);
      }
    }
  };

  for (const init of rootInitials) {
    enqueueState(init.id);
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adjacency.get(curr) ?? []) {
      enqueueState(next);
    }
  }

  const unreachableStateIds = model.states.filter((s) => !reachable.has(s.id)).map((s) => s.id);
  if (unreachableStateIds.length > 0 && rootInitials.length > 0) {
    pushIssue({
      checkNumber: 7,
      checkName: 'Unreachable State Detection',
      severity: 'warning',
      message: `${unreachableStateIds.length} state(s) cannot be reached from the initial configuration: ${unreachableStateIds.join(', ')}.`,
      recommendation: 'Add incoming transitions from reachable states or remove orphaned states.',
      affectedStateIds: unreachableStateIds,
      affectedTransitionIds: [],
    });
  }

  // Check 8: Dead-end detection (non-final atomic states with 0 outgoing and no ancestor outgoing)
  const deadEndStateIds: string[] = [];
  for (const s of model.states) {
    if (s.isFinal || s.type === 'final' || s.type === 'composite' || s.type === 'parallel') continue;
    const directOut = model.transitions.filter((t) => t.source === s.id);
    let ancestorOut = 0;
    let pId = s.parentId;
    while (pId) {
      ancestorOut += model.transitions.filter((t) => t.source === pId).length;
      pId = stateMap.get(pId)?.parentId ?? null;
    }
    if (directOut.length === 0 && ancestorOut === 0) {
      deadEndStateIds.push(s.id);
    }
  }

  if (deadEndStateIds.length > 0) {
    pushIssue({
      checkNumber: 8,
      checkName: 'Dead-End Detection',
      severity: 'warning',
      message: `Non-final state(s) have no outgoing transitions: ${deadEndStateIds.join(', ')}.`,
      recommendation:
        'Mark them as final states if they are terminal outcomes, or add outgoing transitions if work continues.',
      affectedStateIds: deadEndStateIds,
      affectedTransitionIds: [],
    });
  }

  // Check 9: Missing transitions on pseudostates / choice nodes
  for (const s of model.states) {
    const out = model.transitions.filter((t) => t.source === s.id);
    if (s.type === 'choice' || s.type === 'junction') {
      if (out.length < 2) {
        pushIssue({
          checkNumber: 9,
          checkName: 'Missing Transition Detection',
          severity: 'warning',
          message: `${s.type} pseudostate "${s.name}" (${s.id}) has only ${out.length} outgoing branch(es).`,
          recommendation: 'Ensure decision pseudostates define at least two mutually exclusive outcome branches.',
          affectedStateIds: [s.id],
          affectedTransitionIds: out.map((t) => t.id),
        });
      }
    }
    if (s.type === 'initial' && out.length === 0) {
      pushIssue({
        checkNumber: 9,
        checkName: 'Missing Transition Detection',
        severity: 'critical',
        message: `Initial pseudostate "${s.id}" has no outgoing transition to a starting state.`,
        affectedStateIds: [s.id],
        affectedTransitionIds: [],
      });
    }
  }

  // Check 10, 11, 12, 13: Duplicate transitions, Contradictory guards, Overlapping guards, Invalid conditions
  const knownVars = new Set(model.contextVariables.map((v) => v.name));
  const bySourceEvent = new Map<string, CanonicalTransition[]>();

  for (const t of model.transitions) {
    const key = `${t.source}::${(t.event || (t.isEventless ? '__always__' : '')).trim().toLowerCase()}`;
    const list = bySourceEvent.get(key) ?? [];
    list.push(t);
    bySourceEvent.set(key, list);

    if (t.guard && t.guard.trim()) {
      const parsed = parseGuardExpression(t.guard);
      if (!parsed.evaluable) {
        pushIssue({
          checkNumber: 13,
          checkName: 'Transition Condition Evaluability',
          severity: 'unverified_assumption',
          message: `Guard "${t.guard}" on transition "${t.id}" cannot be formally parsed (${parsed.error ?? 'natural-language condition'}).`,
          recommendation: 'Express guard using formal variables/operators (e.g., attempts < 3) or review manually.',
          affectedStateIds: [t.source, t.target],
          affectedTransitionIds: [t.id],
          requiresHumanReview: true,
        });
      } else {
        // Check undefined variable references if contextVariables are declared
        if (knownVars.size > 0) {
          const unknown = parsed.identifiers.filter(
            (id) => !knownVars.has(id) && !knownVars.has(id.split('.')[0])
          );
          if (unknown.length > 0) {
            pushIssue({
              checkNumber: 13,
              checkName: 'Invalid Transition Conditions',
              severity: 'warning',
              message: `Guard "${t.guard}" on "${t.id}" references undeclared context variable(s): ${unknown.join(', ')}.`,
              recommendation: 'Add missing variable(s) to contextVariables so the simulator can evaluate this guard.',
              affectedStateIds: [t.source],
              affectedTransitionIds: [t.id],
            });
          }
        }

        // Check 11: Contradictory guard
        const contra = isGuardContradictory(t.guard);
        if (contra.contradictory) {
          pushIssue({
            checkNumber: 11,
            checkName: 'Contradictory Guard Detection',
            severity: 'critical',
            message: `Guard "${t.guard}" on transition "${t.id}" is self-contradictory and can never be satisfied. ${contra.reason ?? ''}`,
            recommendation: 'Fix the conflicting constraints so the transition is reachable.',
            affectedStateIds: [t.source, t.target],
            affectedTransitionIds: [t.id],
          });
        }
      }
    }
  }

  for (const [, group] of bySourceEvent.entries()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        const normGuardA = (a.guard ?? '').trim();
        const normGuardB = (b.guard ?? '').trim();

        // Check 10: Duplicate transition
        if (a.target === b.target && normGuardA === normGuardB) {
          pushIssue({
            checkNumber: 10,
            checkName: 'Duplicate Transition Detection',
            severity: 'warning',
            message: `Duplicate transitions "${a.id}" and "${b.id}" from "${a.source}" to "${a.target}" on event "${a.event || '(eventless)'}".`,
            recommendation: 'Merge or remove the redundant transition.',
            affectedStateIds: [a.source, a.target],
            affectedTransitionIds: [a.id, b.id],
          });
          continue;
        }

        // Check 12: Overlapping guards
        if (a.priority === b.priority) {
          const overlap = doGuardsOverlap(a.guard, b.guard);
          if (overlap.overlap) {
            pushIssue({
              checkNumber: 12,
              checkName: 'Overlapping Guard Detection',
              severity: 'warning',
              message: `Transitions "${a.id}" and "${b.id}" from "${a.source}" on "${a.event || '(eventless)'}" have overlapping guards at equal priority. ${overlap.reason ?? ''}`,
              recommendation: 'Make the guards mutually exclusive or set distinct transition priorities.',
              affectedStateIds: [a.source],
              affectedTransitionIds: [a.id, b.id],
            });
          } else if (!overlap.decidable && normGuardA && normGuardB) {
            pushIssue({
              checkNumber: 12,
              checkName: 'Guard Mutual Exclusion Review',
              severity: 'unverified_assumption',
              message: `Multiple transitions from "${a.source}" on "${a.event || '(eventless)'}" use natural-language guards ("${normGuardA}" vs "${normGuardB}") that cannot be formally proven disjoint.`,
              recommendation: 'Confirm manually that these guard conditions cannot both hold simultaneously.',
              affectedStateIds: [a.source],
              affectedTransitionIds: [a.id, b.id],
              requiresHumanReview: true,
            });
          }
        }
      }
    }
  }

  // Check 14: Missing exceptional paths (only advisory info for external/payment/review steps)
  const riskyStepRegex = /\b(payment|pay|charge|auth|verify|api|network|upload|delivery|ship|review|approve|submit|checkout)\b/i;
  for (const s of model.states) {
    if (s.isFinal || s.type === 'final' || s.type === 'initial') continue;
    if (riskyStepRegex.test(s.name) || riskyStepRegex.test(s.description)) {
      const outgoing = model.transitions.filter((t) => t.source === s.id);
      const hasException = outgoing.some(
        (t) =>
          t.isExceptionPath ||
          /\b(fail|error|reject|cancel|timeout|abort|return|deny|expired|retry)\b/i.test(
            `${t.event} ${t.guard ?? ''} ${t.target}`
          )
      );
      if (!hasException && outgoing.length > 0) {
        pushIssue({
          checkNumber: 14,
          checkName: 'Missing Exceptional Paths',
          severity: 'info',
          message: `State "${s.name}" (${s.id}) appears to represent an external/failable operation without an explicit failure, timeout, or cancellation path.`,
          recommendation: 'Consider whether failure, rejection, timeout, or user cancellation should transition to a recovery or terminal state.',
          affectedStateIds: [s.id],
          affectedTransitionIds: [],
        });
      }
    }
  }

  // Check 15: Inconsistent retry logic
  const retryVars = model.contextVariables.filter(
    (v) => v.isRetryCounter || /retr|attempt/i.test(v.name)
  );
  const retryTransitions = model.transitions.filter((t) =>
    /retr|attempt/i.test(`${t.event} ${t.guard ?? ''} ${t.action ?? ''}`)
  );
  if (retryTransitions.length > 0) {
    const hasUpperBound = retryTransitions.some((t) =>
      /<|<=|>=|>|max/i.test(t.guard ?? '')
    );
    const hasIncrement = retryTransitions.some(
      (t) =>
        (t.contextUpdates ?? []).some((u) => u.op === 'increment') ||
        /\+\+|increment|add\s*1|\+=\s*1/i.test(t.action ?? '')
    );
    const hasExhaustedPath = model.transitions.some(
      (t) =>
        />=|==|exhaust|max|cancel|fail/i.test(`${t.guard ?? ''} ${t.event} ${t.target}`) &&
        /retr|attempt/i.test(`${t.guard ?? ''} ${t.event} ${t.description}`)
    );

    if (!hasUpperBound) {
      pushIssue({
        checkNumber: 15,
        checkName: 'Inconsistent Retry Logic',
        severity: 'warning',
        message: 'Retry transition(s) detected without a bounded maximum attempt guard (e.g. retryCount < 3).',
        recommendation: 'Add an explicit attempt threshold guard to prevent unbounded retries.',
        affectedStateIds: [],
        affectedTransitionIds: retryTransitions.map((t) => t.id),
      });
    }
    if (!hasIncrement && retryVars.length > 0) {
      pushIssue({
        checkNumber: 15,
        checkName: 'Inconsistent Retry Logic',
        severity: 'warning',
        message: 'Retry counter variable is declared, but no retry transition increments it.',
        recommendation: 'Add a context update incrementing the retry counter on retry.',
        affectedStateIds: [],
        affectedTransitionIds: retryTransitions.map((t) => t.id),
      });
    }
    if (!hasExhaustedPath) {
      pushIssue({
        checkNumber: 15,
        checkName: 'Inconsistent Retry Logic',
        severity: 'warning',
        message: 'Retry behavior is present without a clear fallback path when all retry attempts are exhausted.',
        recommendation: 'Add a transition for retry exhaustion (e.g., retryCount >= maxRetries -> Cancelled/Failed).',
        affectedStateIds: [],
        affectedTransitionIds: retryTransitions.map((t) => t.id),
      });
    }
  }

  // Check 16 & 17: Terminal conditions & Unreachable final states
  const finalStates = model.states.filter((s) => s.isFinal || s.type === 'final');
  const isCyclicController = /\b(traffic|signal|elevator|controller|daemon|loop|heartbeat|monitor|clock)\b/i.test(
    `${model.domain} ${model.name} ${model.problemDescription}`
  );
  if (finalStates.length === 0 && model.states.length > 1) {
    pushIssue({
      checkNumber: 16,
      checkName: 'Terminal Condition Check',
      severity: isCyclicController ? 'info' : 'warning',
      message: isCyclicController
        ? 'No final state defined (acceptable for continuously running controller systems).'
        : 'No terminal/final state is defined in this state machine.',
      recommendation: isCyclicController
        ? 'Confirm that continuous cyclic operation without a terminal state is intentional.'
        : 'Identify and mark completed, cancelled, or closed terminal state(s) with isFinal = true.',
      affectedStateIds: [],
      affectedTransitionIds: [],
    });
  } else {
    const unreachableFinals = finalStates.filter((f) => !reachable.has(f.id));
    if (unreachableFinals.length > 0) {
      pushIssue({
        checkNumber: 17,
        checkName: 'Unreachable Final States',
        severity: 'critical',
        message: `Final state(s) cannot be reached from the initial state: ${unreachableFinals.map((s) => s.id).join(', ')}.`,
        recommendation: 'Connect a reachable path to each terminal state.',
        affectedStateIds: unreachableFinals.map((s) => s.id),
        affectedTransitionIds: [],
      });
    }
  }

  // Check 18: Potential infinite loops (SCC / cycles with no outgoing exit to outside or final)
  // Find strongly connected components of size >= 2 or self-loops with eventless transitions
  for (const t of model.transitions) {
    if (t.source === t.target && t.isEventless && (!t.guard || !t.guard.trim())) {
      pushIssue({
        checkNumber: 18,
        checkName: 'Potential Infinite Loop',
        severity: 'critical',
        message: `Unconditional eventless self-loop "${t.id}" on state "${t.source}" will loop infinitely.`,
        recommendation: 'Add a triggering event or terminating guard condition.',
        affectedStateIds: [t.source],
        affectedTransitionIds: [t.id],
      });
    }
  }

  // Check trap cycles: states that can reach themselves but cannot reach any final state (when finals exist)
  if (finalStates.length > 0) {
    const canReachFinal = new Set<string>(finalStates.map((f) => f.id));
    const revAdj = new Map<string, string[]>();
    for (const s of model.states) revAdj.set(s.id, []);
    for (const t of model.transitions) {
      if (stateMap.has(t.source) && stateMap.has(t.target)) {
        revAdj.get(t.target)!.push(t.source);
      }
    }
    const revQ = [...canReachFinal];
    while (revQ.length > 0) {
      const curr = revQ.shift()!;
      for (const prev of revAdj.get(curr) ?? []) {
        if (!canReachFinal.has(prev)) {
          canReachFinal.add(prev);
          revQ.push(prev);
        }
      }
    }
    // Also consider parent outgoing transitions
    const trapped = model.states.filter((s) => {
      if (!reachable.has(s.id) || s.isFinal || s.type === 'final' || s.type === 'composite' || s.type === 'parallel') {
        return false;
      }
      if (canReachFinal.has(s.id)) return false;
      // If state has outgoing transitions (a cycle) and cannot reach any final state
      return (adjacency.get(s.id)?.length ?? 0) > 0;
    });
    if (trapped.length > 0) {
      pushIssue({
        checkNumber: 18,
        checkName: 'Potential Infinite Loop / Trap Cycle',
        severity: 'warning',
        message: `State(s) form a cycle with no path to any final state: ${trapped.map((s) => s.id).join(', ')}.`,
        recommendation: 'Add an exit transition toward a completion or cancellation state if termination is expected.',
        affectedStateIds: trapped.map((s) => s.id),
        affectedTransitionIds: [],
      });
    }
  }

  // Surface unresolved assumptions & unanswered critical clarifications
  for (const a of model.assumptions) {
    if (!a.verified || a.source === 'unresolved') {
      pushIssue({
        checkNumber: 0,
        checkName: 'Unverified Assumption',
        severity: 'unverified_assumption',
        message: a.statement,
        recommendation: 'Verify or override this assumption in the Assumptions inspector.',
        affectedStateIds: [],
        affectedTransitionIds: [],
        requiresHumanReview: true,
      });
    }
  }

  const counts: Record<ValidationSeverity, number> = {
    critical: 0,
    warning: 0,
    info: 0,
    unverified_assumption: 0,
  };
  for (const iss of issues) counts[iss.severity]++;

  const isNonStateModel =
    model.modellingType === 'non_state_based' ||
    model.nonStateBasedReasoning?.isStateBased === false ||
    model.states.length === 0;

  if (isNonStateModel) {
    return {
      applicable: false,
      valid: false,
      score: null,
      metrics: {
        classificationConfidence: model.classificationConfidence ?? null,
        modelCompleteness: null,
        structuralValidation: null,
        requirementCoverage: null,
        overallQuality: {
          score: null,
          label: 'Not Applicable',
          summary:
            model.nonStateBasedReasoning?.reason ||
            'No state machine model generated yet — structural validation is not applicable.',
        },
      },
      counts,
      issues,
      reachableStateIds: [],
      unreachableStateIds: [],
      deadEndStateIds: [],
      checkedAt: new Date().toISOString(),
    };
  }

  const penalty =
    counts.critical * 25 +
    counts.warning * 8 +
    counts.unverified_assumption * 3 +
    counts.info * 1;
  const structuralValidation = Math.max(0, Math.min(100, 100 - penalty));

  // Model completeness: states, transitions, no pending critical clarifications, exception/terminal coverage
  const pendingCritical = model.clarificationQuestions.filter(
    (q) => q.impact === 'critical' && q.status === 'pending'
  ).length;
  const draftStates = model.states.filter((s) => s.metadata?.isDraftUnresolved).length;
  let completeness = 100;
  if (model.states.length < 2) completeness -= 35;
  if (model.transitions.length === 0) completeness -= 40;
  completeness -= pendingCritical * 18;
  completeness -= draftStates * 8;
  completeness -= deadEndStateIds.length * 10;
  const modelCompleteness = Math.max(0, Math.min(100, completeness));

  // Requirement coverage: verified assumptions & answered clarifications vs unresolved assumptions
  const totalReqs = Math.max(
    1,
    model.requirementReferences.length + model.assumptions.length
  );
  const unverifiedAssumptions = model.assumptions.filter((a) => !a.verified).length;
  const coveredTransitions = model.transitions.filter((t) => Boolean(t.requirementRef)).length;
  const rawCoverage =
    model.requirementReferences.length === 0 && model.assumptions.length === 0
      ? 100
      : Math.round(
          ((totalReqs - unverifiedAssumptions) / totalReqs) * 75 +
            Math.min(1, coveredTransitions / Math.max(1, model.requirementReferences.length)) * 25
        );
  const requirementCoverage = Math.max(0, Math.min(100, rawCoverage));

  const overallScore = Math.round(
    structuralValidation * 0.45 + modelCompleteness * 0.35 + requirementCoverage * 0.2
  );
  const label: SeparatedQualityMetrics['overallQuality']['label'] =
    counts.critical > 0 || modelCompleteness < 50
      ? 'Incomplete Draft'
      : unverifiedAssumptions > 0 || pendingCritical > 0 || counts.warning > 0
        ? 'Needs Verification'
        : 'Production Ready';

  return {
    applicable: true,
    valid: counts.critical === 0,
    score: structuralValidation,
    metrics: {
      classificationConfidence: model.classificationConfidence ?? null,
      modelCompleteness,
      structuralValidation,
      requirementCoverage,
      overallQuality: {
        score: overallScore,
        label,
        summary:
          label === 'Production Ready'
            ? 'Structurally sound with verified requirements and complete transitions.'
            : label === 'Needs Verification'
              ? 'Valid graph structure, but contains unverified assumptions or open warnings.'
              : 'Model has critical structural errors or missing behavioral requirements.',
      },
    },
    counts,
    issues,
    reachableStateIds: Array.from(reachable),
    unreachableStateIds,
    deadEndStateIds,
    checkedAt: new Date().toISOString(),
  };
}
