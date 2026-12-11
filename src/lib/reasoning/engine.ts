import {
  buildModelFromSemantics,
  detectDomain,
} from '@/lib/ai/semantic-analyzer';
import { getPublicProviderStatus, invokeProviderJson } from '@/lib/ai/providers';
import {
  deleteStateFromModel,
  updateStateInModel,
} from '@/lib/diagram/layout';
import {
  toIdentifier,
  validateCanonicalSchema,
  type CanonicalState,
  type CanonicalTransition,
  type StateMachineModel,
} from '@/lib/schema/canonical';
import { sanitizeUserInput, wrapUntrustedPromptData } from '@/lib/security/guardrails';
import { validateStateMachineModel, type ValidationSummary } from '@/lib/validator/engine';

export interface ModelDiffResult {
  addedStates: CanonicalState[];
  removedStates: CanonicalState[];
  modifiedStates: Array<{ id: string; changes: string[] }>;
  addedTransitions: CanonicalTransition[];
  removedTransitions: CanonicalTransition[];
  modifiedTransitions: Array<{ id: string; changes: string[] }>;
  summary: string;
}

/** 1. Explain Diagram: Produces a structured lifecycle walkthrough grounded in the canonical model. */
export function explainDiagram(model: StateMachineModel): {
  overview: string;
  lifecycleFlow: string[];
  guardsAndRetries: string[];
  terminalOutcomes: string[];
} {
  const initialStates = model.states.filter((s) => s.isInitial);
  const finalStates = model.states.filter((s) => s.isFinal || s.type === 'final');
  const parallelStates = model.states.filter((s) => s.type === 'parallel');
  const compositeStates = model.states.filter((s) => s.type === 'composite');

  const overview = [
    `"${model.name}" models a ${model.modellingType.toUpperCase()} in the ${model.domain} domain with ${model.states.length} state(s) and ${model.transitions.length} transition(s).`,
    initialStates.length > 0
      ? `Execution starts at ${initialStates.map((s) => `"${s.name}" (${s.id})`).join(', ')}.`
      : 'No initial state is currently marked.',
    compositeStates.length > 0 ? `Includes ${compositeStates.length} composite container(s).` : '',
    parallelStates.length > 0 ? `Includes ${parallelStates.length} concurrent parallel region container(s).` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const lifecycleFlow = model.transitions.map((t) => {
    const src = model.states.find((s) => s.id === t.source)?.name ?? t.source;
    const tgt = model.states.find((s) => s.id === t.target)?.name ?? t.target;
    const ev = t.isEventless ? 'automatically' : `on event "${t.event}"`;
    const g = t.guard ? ` when [${t.guard}]` : '';
    const a = t.action ? ` (action: ${t.action})` : '';
    return `[${t.id}] From "${src}" -> "${tgt}" ${ev}${g}${a}.`;
  });

  const guardsAndRetries = model.transitions
    .filter((t) => t.guard || t.contextUpdates?.length)
    .map((t) => `Transition ${t.id} (${t.source} -> ${t.target}): guard="${t.guard ?? 'none'}", updates=${JSON.stringify(t.contextUpdates ?? [])}`);

  const terminalOutcomes =
    finalStates.length > 0
      ? finalStates.map((s) => `"${s.name}" (${s.id}): ${s.description || 'Terminal state'}`)
      : ['No explicit terminal/final state is defined (continuous or cyclic machine).'];

  return { overview, lifecycleFlow, guardsAndRetries, terminalOutcomes };
}

/** 2. Explain Individual Transition */
export function explainTransition(model: StateMachineModel, transitionId: string): string {
  const t = model.transitions.find((tr) => tr.id === transitionId);
  if (!t) return `Transition "${transitionId}" was not found in the canonical model.`;
  const src = model.states.find((s) => s.id === t.source);
  const tgt = model.states.find((s) => s.id === t.target);

  const parts = [
    `Transition "${t.id}" moves the system from "${src?.name ?? t.source}" (${t.source}) to "${tgt?.name ?? t.target}" (${t.target}).`,
    t.isEventless
      ? 'It is an eventless (automatic) transition that fires immediately if its guard holds.'
      : t.afterMs
        ? `It is a timed transition triggered after ${t.afterMs}ms.`
        : `Triggering event: "${t.event}".`,
    t.guard
      ? `Guard condition: [${t.guard}] (${t.guardEvaluable ? 'formally evaluable' : 'descriptive / requires review'}).`
      : 'No guard condition restricts this transition.',
    t.action ? `Side-effect action: "${t.action}".` : 'No transition action specified.',
    t.isExceptionPath ? 'Classified as an exception / error-recovery path.' : '',
    t.requirementRef ? `Requirement trace: ${t.requirementRef}.` : '',
  ].filter(Boolean);

  return parts.join(' ');
}

/** 3. Find Missing Scenarios */
export function findMissingScenarios(
  model: StateMachineModel,
  validation: ValidationSummary
): Array<{ title: string; rationale: string; affectedIds: string[] }> {
  const findings: Array<{ title: string; rationale: string; affectedIds: string[] }> = [];

  for (const iss of validation.issues) {
    if (iss.checkNumber === 8 || iss.checkNumber === 14 || iss.checkNumber === 15 || iss.checkNumber === 16) {
      findings.push({
        title: iss.checkName,
        rationale: `${iss.message}${iss.recommendation ? ` Recommendation: ${iss.recommendation}` : ''}`,
        affectedIds: [...iss.affectedStateIds, ...iss.affectedTransitionIds],
      });
    }
  }

  // Check if active non-final states lack cancellation/timeout paths when domain expects it
  const hasCancelState = model.states.some((s) => /cancel|abort|withdraw|timeout|expire/i.test(s.id + s.name));
  if (!hasCancelState && model.states.length >= 3) {
    findings.push({
      title: 'Missing Cancellation or Timeout Path',
      rationale:
        'No cancelled, aborted, or timed-out state exists. Consider whether users or system timers can abort in-flight work.',
      affectedIds: [],
    });
  }

  return findings;
}

/** 4. Edge-Case Analysis */
export function analyzeEdgeCases(model: StateMachineModel): Array<{
  id: string;
  scenario: string;
  triggerPath: string;
  expectedOutcome: string;
}> {
  const cases: Array<{ id: string; scenario: string; triggerPath: string; expectedOutcome: string }> = [];
  let idx = 1;

  // Retry boundary cases
  for (const v of model.contextVariables) {
    if (v.isRetryCounter || /retr|attempt/i.test(v.name)) {
      const limit = v.maxRetries ?? 3;
      cases.push({
        id: `EC-${idx++}`,
        scenario: `Retry boundary at ${v.name} == ${limit}`,
        triggerPath: `Trigger failure ${limit} consecutive times`,
        expectedOutcome: `Retry loop must stop and route to exhaustion/cancelled state once ${v.name} >= ${limit}.`,
      });
    }
  }

  // Exception transitions
  for (const t of model.transitions.filter((tr) => tr.isExceptionPath)) {
    cases.push({
      id: `EC-${idx++}`,
      scenario: `Exception handling on ${t.source} via ${t.event}`,
      triggerPath: `Enter "${t.source}", fire "${t.event}"${t.guard ? ` with [${t.guard}]` : ''}`,
      expectedOutcome: `System transitions safely to "${t.target}" (${t.action ?? 'no side effects'}).`,
    });
  }

  // Self-transitions
  for (const t of model.transitions.filter((tr) => tr.source === tr.target)) {
    cases.push({
      id: `EC-${idx++}`,
      scenario: `Repeated self-transition on "${t.source}"`,
      triggerPath: `Fire "${t.event}" repeatedly while in "${t.source}"`,
      expectedOutcome: `Verify entry/exit actions and counter bounds prevent an infinite loop.`,
    });
  }

  // Parallel concurrency case
  for (const p of model.states.filter((s) => s.type === 'parallel')) {
    const regions = model.states.filter((s) => s.parentId === p.id);
    cases.push({
      id: `EC-${idx++}`,
      scenario: `Concurrent events inside parallel state "${p.name}"`,
      triggerPath: `Dispatch events targeting ${regions.map((r) => r.name).join(' and ')} simultaneously`,
      expectedOutcome: `Each orthogonal region maintains independent active substate until parent exit or join.`,
    });
  }

  if (cases.length === 0) {
    cases.push({
      id: `EC-${idx++}`,
      scenario: 'Unexpected event in initial state',
      triggerPath: `Send unknown or out-of-order event from initial configuration`,
      expectedOutcome: 'Machine remains in current state with no unintended side effects.',
    });
  }

  return cases;
}

/** 5. Improve Diagram Recommendations */
export function improveDiagram(
  model: StateMachineModel,
  validation: ValidationSummary
): Array<{ priority: 'high' | 'medium' | 'low'; title: string; actionDetail: string }> {
  const recs: Array<{ priority: 'high' | 'medium' | 'low'; title: string; actionDetail: string }> = [];

  for (const iss of validation.issues) {
    recs.push({
      priority: iss.severity === 'critical' ? 'high' : iss.severity === 'warning' ? 'medium' : 'low',
      title: iss.checkName,
      actionDetail: `${iss.message}${iss.recommendation ? ` -> ${iss.recommendation}` : ''}`,
    });
  }

  if (model.states.length > 10 && !model.states.some((s) => s.type === 'composite')) {
    recs.push({
      priority: 'low',
      title: 'Hierarchical Grouping Opportunity',
      actionDetail: `With ${model.states.length} states, grouping related sub-steps into composite parent states will improve readability.`,
    });
  }

  return recs;
}

/** 6. Compare Versions */
export function compareVersions(modelA: StateMachineModel, modelB: StateMachineModel): ModelDiffResult {
  const statesA = new Map(modelA.states.map((s) => [s.id, s]));
  const statesB = new Map(modelB.states.map((s) => [s.id, s]));

  const addedStates = modelB.states.filter((s) => !statesA.has(s.id));
  const removedStates = modelA.states.filter((s) => !statesB.has(s.id));
  const modifiedStates: Array<{ id: string; changes: string[] }> = [];

  for (const sb of modelB.states) {
    const sa = statesA.get(sb.id);
    if (!sa) continue;
    const changes: string[] = [];
    if (sa.name !== sb.name) changes.push(`name: "${sa.name}" -> "${sb.name}"`);
    if (sa.type !== sb.type) changes.push(`type: ${sa.type} -> ${sb.type}`);
    if (sa.isInitial !== sb.isInitial) changes.push(`isInitial: ${sa.isInitial} -> ${sb.isInitial}`);
    if (sa.isFinal !== sb.isFinal) changes.push(`isFinal: ${sa.isFinal} -> ${sb.isFinal}`);
    if (sa.parentId !== sb.parentId) changes.push(`parentId: ${sa.parentId} -> ${sb.parentId}`);
    if (sa.description !== sb.description) changes.push('description updated');
    if (changes.length > 0) modifiedStates.push({ id: sb.id, changes });
  }

  const transA = new Map(modelA.transitions.map((t) => [t.id, t]));
  const transB = new Map(modelB.transitions.map((t) => [t.id, t]));

  const addedTransitions = modelB.transitions.filter((t) => !transA.has(t.id));
  const removedTransitions = modelA.transitions.filter((t) => !transB.has(t.id));
  const modifiedTransitions: Array<{ id: string; changes: string[] }> = [];

  for (const tb of modelB.transitions) {
    const ta = transA.get(tb.id);
    if (!ta) continue;
    const changes: string[] = [];
    if (ta.source !== tb.source) changes.push(`source: ${ta.source} -> ${tb.source}`);
    if (ta.target !== tb.target) changes.push(`target: ${ta.target} -> ${tb.target}`);
    if (ta.event !== tb.event) changes.push(`event: "${ta.event}" -> "${tb.event}"`);
    if (ta.guard !== tb.guard) changes.push(`guard: "${ta.guard ?? 'none'}" -> "${tb.guard ?? 'none'}"`);
    if (ta.action !== tb.action) changes.push(`action: "${ta.action ?? 'none'}" -> "${tb.action ?? 'none'}"`);
    if (changes.length > 0) modifiedTransitions.push({ id: tb.id, changes });
  }

  const summary = `v${modelA.modelVersion} -> v${modelB.modelVersion}: +${addedStates.length}/-${removedStates.length}/~${modifiedStates.length} states, +${addedTransitions.length}/-${removedTransitions.length}/~${modifiedTransitions.length} transitions.`;

  return {
    addedStates,
    removedStates,
    modifiedStates,
    addedTransitions,
    removedTransitions,
    modifiedTransitions,
    summary,
  };
}

/** 7. Regenerate Selected Section without replacing unrelated model states */
export async function regenerateSelectedSection(params: {
  model: StateMachineModel;
  selectedStateIds: string[];
  instruction: string;
}): Promise<{ model: StateMachineModel; mode: 'live_llm' | 'mock_dev'; note: string }> {
  const sanitized = sanitizeUserInput(params.instruction, 'question');
  const status = getPublicProviderStatus();

  if (!status.isMockDevMode) {
    try {
      const prompt = [
        'Modify ONLY the selected states and their directly connected transitions inside this Canonical State Machine JSON.',
        'Do NOT delete or rename unselected states.',
        wrapUntrustedPromptData('selected_state_ids', JSON.stringify(params.selectedStateIds)),
        wrapUntrustedPromptData('instruction', sanitized.cleanText),
        wrapUntrustedPromptData('canonical_model', JSON.stringify(params.model)),
        'Output ONLY the updated complete Canonical State Machine JSON.',
      ].join('\n\n');
      const raw = await invokeProviderJson(status.activeProvider, prompt);
      const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?|```$/gi, '')) as StateMachineModel;
      const schemaCheck = validateCanonicalSchema(parsed);
      if (schemaCheck.valid) {
        return {
          model: { ...parsed, modelVersion: params.model.modelVersion + 1, updatedAt: new Date().toISOString() },
          mode: 'live_llm',
          note: `Section updated via ${status.activeProvider}.`,
        };
      }
    } catch {
      // Fall through cleanly to deterministic local refinement
    }
  }

  // Deterministic section refinement (preserves all unselected states & transitions)
  const anchorId = params.selectedStateIds[0] ?? params.model.states[0]?.id;
  const miniModel = buildModelFromSemantics({
    problemDescription: sanitized.cleanText,
    name: params.model.name,
  });

  const existingIds = new Set(params.model.states.map((s) => s.id));
  const addedStates: CanonicalState[] = [];
  const idRemap = new Map<string, string>();

  for (const st of miniModel.states) {
    let nextId = st.id;
    let i = 2;
    while (existingIds.has(nextId)) nextId = `${st.id}_${i++}`;
    existingIds.add(nextId);
    idRemap.set(st.id, nextId);
    addedStates.push({
      ...st,
      id: nextId,
      isInitial: false,
      parentId: null,
    });
  }

  const existingTransIds = new Set(params.model.transitions.map((t) => t.id));
  let tIdx = params.model.transitions.length + 1;
  const addedTransitions: CanonicalTransition[] = miniModel.transitions.map((t) => {
    let tid = `t_${tIdx++}`;
    while (existingTransIds.has(tid)) tid = `t_${tIdx++}`;
    existingTransIds.add(tid);
    return {
      ...t,
      id: tid,
      source: idRemap.get(t.source) ?? t.source,
      target: idRemap.get(t.target) ?? t.target,
    };
  });

  if (anchorId && addedStates.length > 0) {
    let tid = `t_${tIdx++}`;
    while (existingTransIds.has(tid)) tid = `t_${tIdx++}`;
    addedTransitions.unshift({
      id: tid,
      source: anchorId,
      target: addedStates[0].id,
      event: toIdentifier(addedStates[0].name).toUpperCase(),
      guard: null,
      guardEvaluable: false,
      action: null,
      description: `Refined section from ${anchorId}`,
      priority: 0,
      requirementRef: null,
      isEventless: false,
    });
  }

  const updated: StateMachineModel = {
    ...params.model,
    modelVersion: params.model.modelVersion + 1,
    updatedAt: new Date().toISOString(),
    domain: params.model.domain || detectDomain(sanitized.cleanText),
    states: [...params.model.states, ...addedStates],
    transitions: [...params.model.transitions, ...addedTransitions],
  };

  return {
    model: updated,
    mode: 'mock_dev',
    note: `Added ${addedStates.length} state(s) and ${addedTransitions.length} transition(s) anchored to "${anchorId}" while preserving all unrelated states.`,
  };
}

function findShortestPath(
  model: StateMachineModel,
  fromIds: string[],
  targetId: string
): CanonicalTransition[] | null {
  const queue: Array<{ stateId: string; path: CanonicalTransition[] }> = fromIds.map((id) => ({
    stateId: id,
    path: [],
  }));
  const visited = new Set<string>(fromIds);

  while (queue.length > 0) {
    const { stateId, path } = queue.shift()!;
    if (stateId === targetId) return path;
    for (const t of model.transitions.filter((tr) => tr.source === stateId)) {
      if (!visited.has(t.target)) {
        visited.add(t.target);
        queue.push({ stateId: t.target, path: [...path, t] });
      }
    }
  }
  return null;
}

/** 8. Ask the Diagram: Graph-grounded Q&A referencing only actual states, transitions, and validation results. */
export async function askTheDiagram(params: {
  model: StateMachineModel;
  validation: ValidationSummary;
  question: string;
}): Promise<{ answer: string; referencedStateIds: string[]; referencedTransitionIds: string[] }> {
  const cleanQ = sanitizeUserInput(params.question, 'question').cleanText;
  const qLower = cleanQ.toLowerCase();
  const { model, validation } = params;

  const referencedStateIds = new Set<string>();
  const referencedTransitionIds = new Set<string>();

  // 1. Unreachable states query
  if (/\bunreachable|orphan|never\s+reached\b/i.test(qLower)) {
    const unreach = validation.unreachableStateIds;
    unreach.forEach((id) => referencedStateIds.add(id));
    return {
      answer:
        unreach.length === 0
          ? `All ${model.states.length} state(s) in "${model.name}" are reachable from the initial configuration.`
          : `Found ${unreach.length} unreachable state(s): ${unreach.join(', ')}. They have no path from the initial state(s).`,
      referencedStateIds: Array.from(referencedStateIds),
      referencedTransitionIds: [],
    };
  }

  // 2. Concurrent events query
  if (/\bconcurrent|parallel|simultaneous|two\s+events\b/i.test(qLower)) {
    const parallels = model.states.filter((s) => s.type === 'parallel');
    parallels.forEach((p) => referencedStateIds.add(p.id));
    if (parallels.length > 0) {
      const details = parallels.map((p) => {
        const regions = model.states.filter((s) => s.parentId === p.id).map((r) => `${r.name} (${r.id})`);
        return `Parallel state "${p.name}" (${p.id}) maintains independent active regions: ${regions.join(', ')}`;
      });
      return {
        answer: `${details.join('; ')}. Events targeting distinct orthogonal regions execute independently without cancelling sibling regions unless a parent-level transition fires.`,
        referencedStateIds: Array.from(referencedStateIds),
        referencedTransitionIds: [],
      };
    }
    return {
      answer: `"${model.name}" is modelled as a single-region ${model.modellingType.toUpperCase()} without parallel orthogonal states. Events are processed sequentially in run-to-completion order.`,
      referencedStateIds: [],
      referencedTransitionIds: [],
    };
  }

  // 3. Retry query
  if (/\bretr|attempts?\b/i.test(qLower)) {
    const retryVars = model.contextVariables.filter((v) => v.isRetryCounter || /retr|attempt/i.test(v.name));
    const retryTrans = model.transitions.filter((t) =>
      /retr|attempt/i.test(`${t.event} ${t.guard ?? ''} ${t.action ?? ''} ${t.description}`)
    );
    retryTrans.forEach((t) => {
      referencedTransitionIds.add(t.id);
      referencedStateIds.add(t.source);
      referencedStateIds.add(t.target);
    });
    if (retryTrans.length === 0) {
      return {
        answer: `No retry transitions or retry counter variables were found in "${model.name}".`,
        referencedStateIds: [],
        referencedTransitionIds: [],
      };
    }
    const summary = retryTrans
      .map((t) => `[${t.id}] ${t.source} --(${t.event}${t.guard ? ` [${t.guard}]` : ''})--> ${t.target}`)
      .join('; ');
    return {
      answer: `Retry behavior uses variable(s) ${retryVars.map((v) => `${v.name} (max=${v.maxRetries ?? 'unspecified'})`).join(', ') || 'none declared'}. Matching transitions: ${summary}.`,
      referencedStateIds: Array.from(referencedStateIds),
      referencedTransitionIds: Array.from(referencedTransitionIds),
    };
  }

  // 4. Reachability to a named state ("Can this system reach cancelled?")
  const reachMatch = /\breach\s+(?:the\s+)?([a-zA-Z0-9_\s-]+?)(?:\s+state|\?|$)/i.exec(qLower);
  if (reachMatch) {
    const term = toIdentifier(reachMatch[1]);
    const target = model.states.find(
      (s) => s.id.includes(term) || toIdentifier(s.name).includes(term)
    );
    if (!target) {
      return {
        answer: `No state matching "${reachMatch[1].trim()}" exists in "${model.name}". Available states: ${model.states.map((s) => s.id).join(', ')}.`,
        referencedStateIds: [],
        referencedTransitionIds: [],
      };
    }
    const initIds = model.states.filter((s) => s.isInitial).map((s) => s.id);
    const path = findShortestPath(model, initIds, target.id);
    referencedStateIds.add(target.id);
    if (!path) {
      return {
        answer: `No. State "${target.name}" (${target.id}) is NOT reachable from initial state(s) [${initIds.join(', ')}].`,
        referencedStateIds: [target.id],
        referencedTransitionIds: [],
      };
    }
    path.forEach((t) => {
      referencedTransitionIds.add(t.id);
      referencedStateIds.add(t.source);
      referencedStateIds.add(t.target);
    });
    const pathStr = path
      .map((t) => `${t.source} --(${t.event || '(always)'}${t.guard ? ` [${t.guard}]` : ''})--> ${t.target}`)
      .join(' | ');
    return {
      answer: `Yes, "${target.name}" (${target.id}) is reachable in ${path.length} step(s): ${pathStr}.`,
      referencedStateIds: Array.from(referencedStateIds),
      referencedTransitionIds: Array.from(referencedTransitionIds),
    };
  }

  // 5. General event/keyword match across transitions & states
  const tokens = qLower
    .replace(/[^a-z0-9_\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['what', 'happens', 'when', 'does', 'the', 'this', 'state', 'system', 'with', 'from', 'into'].includes(w));

  const matchedTransitions = model.transitions.filter((t) => {
    const hay = `${t.id} ${t.event} ${t.guard ?? ''} ${t.action ?? ''} ${t.description} ${t.source} ${t.target}`.toLowerCase();
    return tokens.some((tok) => hay.includes(tok));
  });

  if (matchedTransitions.length > 0) {
    matchedTransitions.forEach((t) => {
      referencedTransitionIds.add(t.id);
      referencedStateIds.add(t.source);
      referencedStateIds.add(t.target);
    });
    const details = matchedTransitions
      .slice(0, 6)
      .map(
        (t) =>
          `• [${t.id}] From "${t.source}" to "${t.target}" on "${t.event || '(always)'}"${t.guard ? ` when [${t.guard}]` : ''}${t.action ? ` -> action: ${t.action}` : ''}`
      )
      .join('\n');
    return {
      answer: `Based on the canonical model "${model.name}", here are the matching transition rules:\n${details}`,
      referencedStateIds: Array.from(referencedStateIds),
      referencedTransitionIds: Array.from(referencedTransitionIds),
    };
  }

  // Optional live LLM grounded synthesis if no direct deterministic keyword matched
  const status = getPublicProviderStatus();
  if (!status.isMockDevMode) {
    try {
      const prompt = [
        'Answer the user question strictly using ONLY the provided canonical state machine JSON and validation summary. Cite exact state IDs and transition IDs.',
        wrapUntrustedPromptData('question', cleanQ),
        wrapUntrustedPromptData('canonical_model', JSON.stringify(model)),
        wrapUntrustedPromptData('validation', JSON.stringify({ valid: validation.valid, issues: validation.issues })),
        'Return JSON: { "answer": string, "referencedStateIds": string[], "referencedTransitionIds": string[] }',
      ].join('\n\n');
      const raw = await invokeProviderJson(status.activeProvider, prompt);
      const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?|```$/gi, '')) as {
        answer: string;
        referencedStateIds?: string[];
        referencedTransitionIds?: string[];
      };
      return {
        answer: parsed.answer,
        referencedStateIds: parsed.referencedStateIds ?? [],
        referencedTransitionIds: parsed.referencedTransitionIds ?? [],
      };
    } catch {
      // Fallback below
    }
  }

  return {
    answer: `Model "${model.name}" contains ${model.states.length} states (${model.states.map((s) => s.id).join(', ')}) and ${model.transitions.length} transitions. Try asking about a specific state name, event (e.g., "payment fails"), reachability ("Can it reach cancelled?"), retries, or unreachable states.`,
    referencedStateIds: [],
    referencedTransitionIds: [],
  };
}

/** 9. Conversational Follow-Up Refinement: updates the canonical model from a chat-like instruction. */
export async function refineModelConversationally(params: {
  model: StateMachineModel;
  instruction: string;
}): Promise<{ model: StateMachineModel; reply: string; mode: 'live_llm' | 'mock_dev' }> {
  const cleanInst = sanitizeUserInput(params.instruction, 'question').cleanText;
  const status = getPublicProviderStatus();

  if (!status.isMockDevMode) {
    try {
      const prompt = [
        'Apply the user follow-up request to this Canonical State Machine JSON.',
        'Keep existing valid states/transitions unless the user asked to modify or remove them.',
        'Update problemDescription or assumptions if the user clarified or added new behavior.',
        wrapUntrustedPromptData('follow_up_instruction', cleanInst),
        wrapUntrustedPromptData('canonical_model', JSON.stringify(params.model)),
        'Return JSON: { "reply": string, "model": StateMachineModel }',
      ].join('\n\n');
      const raw = await invokeProviderJson(status.activeProvider, prompt);
      const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?|```$/gi, '')) as {
        reply?: string;
        model?: StateMachineModel;
      };
      if (parsed.model && validateCanonicalSchema(parsed.model).valid) {
        return {
          model: {
            ...parsed.model,
            modelVersion: params.model.modelVersion + 1,
            updatedAt: new Date().toISOString(),
          },
          reply: parsed.reply || `Updated the diagram based on: "${cleanInst}".`,
          mode: 'live_llm',
        };
      }
    } catch {
      // Fall back cleanly to deterministic refinement
    }
  }

  let nextModel: StateMachineModel = {
    ...params.model,
    problemDescription: params.model.problemDescription
      ? `${params.model.problemDescription.trim()} ${cleanInst}`.trim()
      : cleanInst,
    modelVersion: params.model.modelVersion + 1,
    updatedAt: new Date().toISOString(),
  };

  // 1. Handle "rename X to Y"
  const renameMatch = /\brename\s+["']?([a-zA-Z0-9_\s-]+?)["']?\s+(?:to|as)\s+["']?([a-zA-Z0-9_\s-]+?)["']?$/i.exec(
    cleanInst
  );
  if (renameMatch) {
    const [, fromTerm, toName] = renameMatch;
    const matchState = nextModel.states.find(
      (s) =>
        s.id === toIdentifier(fromTerm) ||
        s.name.toLowerCase() === fromTerm.trim().toLowerCase() ||
        s.name.toLowerCase().includes(fromTerm.trim().toLowerCase())
    );
    if (matchState) {
      const upd = updateStateInModel(nextModel, matchState.id, { name: toName.trim() });
      return {
        model: upd.model,
        reply: `Renamed "${matchState.name}" to "${toName.trim()}".`,
        mode: 'mock_dev',
      };
    }
  }

  // 2. Handle "remove / delete X"
  const removeMatch = /\b(?:remove|delete|drop)\s+(?:the\s+)?(?:state\s+)?["']?([a-zA-Z0-9_\s-]+?)["']?$/i.exec(
    cleanInst
  );
  if (removeMatch) {
    const term = removeMatch[1].trim().toLowerCase();
    const matchState = nextModel.states.find(
      (s) => s.id === toIdentifier(term) || s.name.toLowerCase().includes(term)
    );
    if (matchState && nextModel.states.length > 1) {
      nextModel = deleteStateFromModel(nextModel, matchState.id);
      return {
        model: nextModel,
        reply: `Removed "${matchState.name}" and cleaned up its connected transitions.`,
        mode: 'mock_dev',
      };
    }
  }

  // 3. Handle adding timeout / cancellation / approval / rejection / custom step cleanly
  if (/\b(timeout|expire|timed?\s*out)\b/i.test(cleanInst) && !nextModel.states.some((s) => /timeout|expir/i.test(s.id))) {
    const anchor =
      nextModel.states.find((s) => !s.isFinal && !s.isInitial && !s.parentId) ??
      nextModel.states.find((s) => !s.isFinal);
    if (anchor) {
      const tState: CanonicalState = {
        id: 'timed_out',
        name: 'Timed Out',
        description: `Timeout added: ${cleanInst}`,
        type: 'final',
        isInitial: false,
        isFinal: true,
        parentId: null,
        entryActions: [],
        exitActions: [],
      };
      const tEdge: CanonicalTransition = {
        id: `t_${nextModel.transitions.length + 1}`,
        source: anchor.id,
        target: tState.id,
        event: 'TIMEOUT',
        guard: null,
        guardEvaluable: true,
        action: 'Notify timeout',
        description: cleanInst,
        priority: 0,
        requirementRef: `REQ-${nextModel.requirementReferences.length + 1}`,
        isEventless: false,
        afterMs: 30000,
        isExceptionPath: true,
      };
      nextModel = {
        ...nextModel,
        states: [...nextModel.states, tState],
        transitions: [...nextModel.transitions, tEdge],
        requirementReferences: [
          ...nextModel.requirementReferences,
          { id: tEdge.requirementRef!, text: cleanInst, category: nextModel.domain },
        ],
      };
      return {
        model: nextModel,
        reply: `Added a "Timed Out" terminal state connected from "${anchor.name}" on TIMEOUT.`,
        mode: 'mock_dev',
      };
    }
  }

  if (/\b(cancel|withdraw|abort)\b/i.test(cleanInst) && !nextModel.states.some((s) => /cancel|withdraw|abort/i.test(s.id))) {
    const anchor =
      nextModel.states.find((s) => !s.isFinal && !s.isInitial && !s.parentId) ??
      nextModel.states.find((s) => !s.isFinal);
    if (anchor) {
      const cState: CanonicalState = {
        id: 'cancelled',
        name: 'Cancelled',
        description: `Cancellation path: ${cleanInst}`,
        type: 'final',
        isInitial: false,
        isFinal: true,
        parentId: null,
        entryActions: [],
        exitActions: [],
      };
      const cEdge: CanonicalTransition = {
        id: `t_${nextModel.transitions.length + 1}`,
        source: anchor.id,
        target: cState.id,
        event: 'CANCEL',
        guard: null,
        guardEvaluable: true,
        action: 'Release resources & cancel',
        description: cleanInst,
        priority: 0,
        requirementRef: `REQ-${nextModel.requirementReferences.length + 1}`,
        isEventless: false,
        isExceptionPath: true,
      };
      nextModel = {
        ...nextModel,
        states: [...nextModel.states, cState],
        transitions: [...nextModel.transitions, cEdge],
        requirementReferences: [
          ...nextModel.requirementReferences,
          { id: cEdge.requirementRef!, text: cleanInst, category: nextModel.domain },
        ],
      };
      return {
        model: nextModel,
        reply: `Added a "Cancelled" terminal path from "${anchor.name}".`,
        mode: 'mock_dev',
      };
    }
  }

  // 4. General follow-up: re-synthesize with combined prompt or regenerate section
  const rebuilt = buildModelFromSemantics({
    problemDescription: nextModel.problemDescription,
    name: nextModel.name,
    draftWithUnresolved: true,
  });
  if (rebuilt.states.length >= nextModel.states.length) {
    return {
      model: {
        ...rebuilt,
        id: params.model.id,
        modelVersion: params.model.modelVersion + 1,
      },
      reply: `Updated the state diagram with your new detail (${rebuilt.states.length} states, ${rebuilt.transitions.length} transitions).`,
      mode: 'mock_dev',
    };
  }

  const regen = await regenerateSelectedSection({
    model: nextModel,
    selectedStateIds: [],
    instruction: cleanInst,
  });
  return {
    model: { ...regen.model, id: params.model.id },
    reply: regen.note,
    mode: regen.mode,
  };
}
