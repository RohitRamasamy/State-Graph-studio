import { evaluateGuard } from '@/lib/guards/evaluator';
import type {
  CanonicalState,
  CanonicalTransition,
  ContextUpdate,
  StateMachineModel,
} from '@/lib/schema/canonical';

export interface SimulationStepLog {
  step: number;
  timestamp: string;
  event: string;
  transitionId: string | null;
  fromStates: string[];
  toStates: string[];
  guard?: string | null;
  actionsExecuted: string[];
  contextSnapshot: Record<string, unknown>;
  note?: string;
}

export interface SimulationSession {
  activeStateIds: string[];
  context: Record<string, unknown>;
  history: Record<string, string[]>;
  stepCount: number;
  isTerminated: boolean;
  logs: SimulationStepLog[];
}

export interface CandidateTransitionInfo {
  transition: CanonicalTransition;
  enabled: boolean;
  blockedReason?: string;
}

function buildInitialContext(model: StateMachineModel): Record<string, unknown> {
  const ctx: Record<string, unknown> = {};
  for (const v of model.contextVariables) {
    ctx[v.name] = v.initialValue ?? (v.type === 'number' ? 0 : v.type === 'boolean' ? false : '');
  }
  return ctx;
}

function findInitialChildren(model: StateMachineModel, parentId: string | null): CanonicalState[] {
  const children = model.states.filter((s) => (s.parentId ?? null) === parentId);
  const inits = children.filter((s) => s.isInitial || s.type === 'initial');
  if (inits.length > 0) return inits;
  return children.length > 0 ? [children[0]] : [];
}

function enterStateRecursive(
  model: StateMachineModel,
  stateId: string,
  active: Set<string>,
  actionsExecuted: string[],
  history: Record<string, string[]>
): void {
  const stateMap = new Map(model.states.map((s) => [s.id, s]));
  const state = stateMap.get(stateId);
  if (!state) return;

  // Ensure ancestors are marked active too
  let ancId = state.parentId;
  const ancestorsToEnter: CanonicalState[] = [];
  while (ancId) {
    const anc = stateMap.get(ancId);
    if (!anc) break;
    if (!active.has(anc.id)) ancestorsToEnter.unshift(anc);
    ancId = anc.parentId;
  }
  for (const anc of ancestorsToEnter) {
    active.add(anc.id);
    for (const act of anc.entryActions) actionsExecuted.push(`${anc.id}.entry: ${act}`);
  }

  if (!active.has(state.id)) {
    active.add(state.id);
    for (const act of state.entryActions) actionsExecuted.push(`${state.id}.entry: ${act}`);
  }

  if (state.type === 'history_shallow' || state.type === 'history_deep') {
    const parentId = state.parentId;
    const saved = parentId ? history[parentId] : undefined;
    if (saved && saved.length > 0) {
      active.delete(state.id);
      for (const hId of saved) {
        enterStateRecursive(model, hId, active, actionsExecuted, history);
      }
      return;
    }
  }

  if (state.type === 'composite') {
    const alreadyActiveChild = model.states.some(
      (s) => s.parentId === state.id && active.has(s.id)
    );
    if (!alreadyActiveChild) {
      const initChildren = findInitialChildren(model, state.id);
      for (const ch of initChildren) {
        enterStateRecursive(model, ch.id, active, actionsExecuted, history);
      }
    }
  } else if (state.type === 'parallel') {
    const regions = model.states.filter((s) => s.parentId === state.id);
    for (const region of regions) {
      enterStateRecursive(model, region.id, active, actionsExecuted, history);
    }
  }
}

function applyContextUpdates(
  model: StateMachineModel,
  context: Record<string, unknown>,
  updates: ContextUpdate[] | undefined,
  actionStr: string | null
): void {
  const next = context;
  if (updates && updates.length > 0) {
    for (const upd of updates) {
      if (upd.op === 'set') {
        next[upd.variable] = upd.value ?? null;
      } else if (upd.op === 'increment') {
        const cur = Number(next[upd.variable] ?? 0);
        next[upd.variable] = cur + (typeof upd.value === 'number' ? upd.value : 1);
      } else if (upd.op === 'decrement') {
        const cur = Number(next[upd.variable] ?? 0);
        next[upd.variable] = cur - (typeof upd.value === 'number' ? upd.value : 1);
      } else if (upd.op === 'reset') {
        const decl = model.contextVariables.find((v) => v.name === upd.variable);
        next[upd.variable] = decl?.initialValue ?? 0;
      }
    }
    return;
  }

  // Fallback: safely parse simple inline assignment patterns like "retryCount++" or "attempts += 1" or "paid = true"
  if (!actionStr) return;
  const parts = actionStr.split(/[;,]/).map((s) => s.trim());
  for (const part of parts) {
    const incMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*\+\+$/.exec(part);
    if (incMatch) {
      const k = incMatch[1];
      next[k] = Number(next[k] ?? 0) + 1;
      continue;
    }
    const plusEq = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*\+=\s*([0-9]+)$/.exec(part);
    if (plusEq) {
      const k = plusEq[1];
      next[k] = Number(next[k] ?? 0) + Number(plusEq[2]);
      continue;
    }
    const assignMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(true|false|[0-9.]+|"[^"]*"|'[^']*')$/.exec(part);
    if (assignMatch) {
      const [, k, raw] = assignMatch;
      if (raw === 'true') next[k] = true;
      else if (raw === 'false') next[k] = false;
      else if (/^[0-9.]+$/.test(raw)) next[k] = Number(raw);
      else next[k] = raw.slice(1, -1);
    }
  }
}

function resolveEventlessAndPseudostates(
  model: StateMachineModel,
  active: Set<string>,
  context: Record<string, unknown>,
  actionsExecuted: string[],
  history: Record<string, string[]>
): void {
  const stateMap = new Map(model.states.map((s) => [s.id, s]));
  for (let hop = 0; hop < 16; hop++) {
    const autoCandidates = model.transitions
      .filter((t) => {
        if (!active.has(t.source)) return false;
        const src = stateMap.get(t.source);
        const isAutoSource = src?.type === 'initial' || src?.type === 'choice' || src?.type === 'junction' || src?.type === 'fork';
        return t.isEventless || isAutoSource;
      })
      .sort((a, b) => b.priority - a.priority);

    const chosen = autoCandidates.find((t) => evaluateGuard(t.guard, context).passed);
    if (!chosen) break;

    const srcState = stateMap.get(chosen.source);
    if (srcState?.type === 'fork') {
      // Fork fires all matching outgoing branches concurrently
      const branches = autoCandidates.filter((t) => t.source === srcState.id && evaluateGuard(t.guard, context).passed);
      active.delete(srcState.id);
      for (const b of branches) {
        if (b.action) actionsExecuted.push(`transition(${b.id}): ${b.action}`);
        applyContextUpdates(model, context, b.contextUpdates, b.action);
        enterStateRecursive(model, b.target, active, actionsExecuted, history);
      }
      continue;
    }

    if (srcState) {
      for (const act of srcState.exitActions) actionsExecuted.push(`${srcState.id}.exit: ${act}`);
      active.delete(srcState.id);
    }
    if (chosen.action) actionsExecuted.push(`transition(${chosen.id}): ${chosen.action}`);
    applyContextUpdates(model, context, chosen.contextUpdates, chosen.action);
    enterStateRecursive(model, chosen.target, active, actionsExecuted, history);
  }
}

function computeIsTerminated(model: StateMachineModel, active: Set<string>): boolean {
  if (active.size === 0) return true;
  const activeStates = model.states.filter((s) => active.has(s.id));
  const atomicActives = activeStates.filter((s) => s.type !== 'composite' && s.type !== 'parallel');
  return atomicActives.length > 0 && atomicActives.every((s) => s.isFinal || s.type === 'final');
}

/** Creates a fresh deterministic simulation session starting at the machine's initial configuration. */
export function createSimulationSession(model: StateMachineModel): SimulationSession {
  const context = buildInitialContext(model);
  const active = new Set<string>();
  const actionsExecuted: string[] = [];
  const history: Record<string, string[]> = {};

  const rootInits = findInitialChildren(model, null);
  for (const init of rootInits) {
    enterStateRecursive(model, init.id, active, actionsExecuted, history);
  }
  resolveEventlessAndPseudostates(model, active, context, actionsExecuted, history);

  const activeStateIds = Array.from(active);
  return {
    activeStateIds,
    context,
    history,
    stepCount: 0,
    isTerminated: computeIsTerminated(model, active),
    logs: [
      {
        step: 0,
        timestamp: new Date().toISOString(),
        event: '__INIT__',
        transitionId: null,
        fromStates: [],
        toStates: activeStateIds,
        actionsExecuted,
        contextSnapshot: { ...context },
        note: 'Initialized simulation at starting state configuration.',
      },
    ],
  };
}

/** Lists all outgoing transitions from the active state configuration and evaluates their guards. */
export function getAvailableTransitions(
  model: StateMachineModel,
  session: SimulationSession
): CandidateTransitionInfo[] {
  const activeSet = new Set(session.activeStateIds);
  const candidates = model.transitions
    .filter((t) => activeSet.has(t.source) && !t.isEventless)
    .sort((a, b) => b.priority - a.priority);

  return candidates.map((transition) => {
    const evalRes = evaluateGuard(transition.guard, session.context);
    return {
      transition,
      enabled: evalRes.passed,
      blockedReason: evalRes.passed ? undefined : evalRes.reason,
    };
  });
}

export interface SimulationStepResult {
  fired: boolean;
  session: SimulationSession;
  transition?: CanonicalTransition;
  blockedReasons: string[];
}

function exitStateAndDescendants(
  model: StateMachineModel,
  stateId: string,
  active: Set<string>,
  actionsExecuted: string[],
  history: Record<string, string[]>
): void {
  const stateMap = new Map(model.states.map((s) => [s.id, s]));
  const children = model.states.filter((s) => s.parentId === stateId);
  // Save active direct children into history before exiting composite
  const activeChildren = children.filter((c) => active.has(c.id)).map((c) => c.id);
  if (activeChildren.length > 0) {
    history[stateId] = activeChildren;
  }
  for (const ch of children) {
    if (active.has(ch.id)) {
      exitStateAndDescendants(model, ch.id, active, actionsExecuted, history);
    }
  }
  if (active.has(stateId)) {
    const st = stateMap.get(stateId);
    if (st) {
      for (const act of st.exitActions) actionsExecuted.push(`${st.id}.exit: ${act}`);
    }
    active.delete(stateId);
  }
}

/** Fires an event (or specific transitionId) against the active state configuration and context. */
export function stepSimulation(
  model: StateMachineModel,
  session: SimulationSession,
  params: { event?: string; transitionId?: string; contextOverrides?: Record<string, unknown> }
): SimulationStepResult {
  const workingContext: Record<string, unknown> = {
    ...session.context,
    ...(params.contextOverrides ?? {}),
  };
  const active = new Set(session.activeStateIds);
  const history: Record<string, string[]> = { ...session.history };

  const candidates = model.transitions
    .filter((t) => {
      if (!active.has(t.source)) return false;
      if (params.transitionId) return t.id === params.transitionId;
      if (params.event !== undefined) return t.event === params.event;
      return false;
    })
    .sort((a, b) => b.priority - a.priority);

  const blockedReasons: string[] = [];
  let selected: CanonicalTransition | undefined;

  for (const c of candidates) {
    const evalRes = evaluateGuard(c.guard, workingContext);
    if (evalRes.passed) {
      selected = c;
      break;
    } else if (evalRes.reason) {
      blockedReasons.push(`${c.id} (${c.source} -> ${c.target}): ${evalRes.reason}`);
    }
  }

  if (!selected) {
    if (candidates.length === 0) {
      blockedReasons.push(
        `No transition matches event "${params.event ?? params.transitionId}" from active state(s): ${session.activeStateIds.join(', ')}.`
      );
    }
    return {
      fired: false,
      session: { ...session, context: workingContext },
      blockedReasons,
    };
  }

  const fromStates = Array.from(active);
  const actionsExecuted: string[] = [];
  const stateMap = new Map(model.states.map((s) => [s.id, s]));

  // Self-transition or standard transition exit
  const srcState = stateMap.get(selected.source);
  const tgtState = stateMap.get(selected.target);

  if (selected.source === selected.target) {
    if (srcState) {
      for (const act of srcState.exitActions) actionsExecuted.push(`${srcState.id}.exit: ${act}`);
      if (selected.action) actionsExecuted.push(`transition(${selected.id}): ${selected.action}`);
      applyContextUpdates(model, workingContext, selected.contextUpdates, selected.action);
      for (const act of srcState.entryActions) actionsExecuted.push(`${srcState.id}.entry: ${act}`);
    }
  } else {
    // If leaving a state outside a parallel sibling region, exit source subtree unless target is inside same source
    if (srcState && tgtState && tgtState.parentId === srcState.id) {
      // Entering child of current parent
      if (selected.action) actionsExecuted.push(`transition(${selected.id}): ${selected.action}`);
      applyContextUpdates(model, workingContext, selected.contextUpdates, selected.action);
      enterStateRecursive(model, selected.target, active, actionsExecuted, history);
    } else {
      exitStateAndDescendants(model, selected.source, active, actionsExecuted, history);
      if (selected.action) actionsExecuted.push(`transition(${selected.id}): ${selected.action}`);
      applyContextUpdates(model, workingContext, selected.contextUpdates, selected.action);
      enterStateRecursive(model, selected.target, active, actionsExecuted, history);
    }
  }

  resolveEventlessAndPseudostates(model, active, workingContext, actionsExecuted, history);

  const nextActiveIds = Array.from(active);
  const nextStep = session.stepCount + 1;
  const nextLog: SimulationStepLog = {
    step: nextStep,
    timestamp: new Date().toISOString(),
    event: selected.event || (selected.isEventless ? '(always)' : selected.id),
    transitionId: selected.id,
    fromStates,
    toStates: nextActiveIds,
    guard: selected.guard,
    actionsExecuted,
    contextSnapshot: { ...workingContext },
  };

  return {
    fired: true,
    transition: selected,
    blockedReasons: [],
    session: {
      activeStateIds: nextActiveIds,
      context: workingContext,
      history,
      stepCount: nextStep,
      isTerminated: computeIsTerminated(model, active),
      logs: [...session.logs, nextLog],
    },
  };
}
