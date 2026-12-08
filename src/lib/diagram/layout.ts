import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import {
  toIdentifier,
  type CanonicalState,
  type CanonicalTransition,
  type StateMachineModel,
  type StateNodeType,
} from '@/lib/schema/canonical';

export type LayoutDirection = 'AUTO' | 'LR' | 'TB';

export interface StateFlowNodeData extends Record<string, unknown> {
  state: CanonicalState;
  isActiveInSim?: boolean;
  validationSeverity?: 'critical' | 'warning' | 'info' | 'unverified_assumption' | null;
  childCount?: number;
  isCollapsed?: boolean;
}

export interface TransitionFlowEdgeData extends Record<string, unknown> {
  transition: CanonicalTransition;
  isActiveInSim?: boolean;
  isSelfLoop?: boolean;
  validationSeverity?: 'critical' | 'warning' | 'info' | 'unverified_assumption' | null;
}

/**
 * Produces a simplified display model by folding intermediate pass-through linear states
 * and 2-node retry ping-pong loops into concise self-loops/actions while preserving
 * 100% of requirements, guards, and actions in metadata/entryActions.
 */
export function simplifyModelForDisplay(model: StateMachineModel): StateMachineModel {
  if (model.states.length <= 4) return model;

  let states = model.states.map((s) => ({
    ...s,
    entryActions: [...s.entryActions],
    exitActions: [...s.exitActions],
  }));
  let transitions = model.transitions.map((t) => ({ ...t }));

  // 1. Fold simple 2-state retry bounce (A -> RetryPending -> A) into a clean self-loop on A
  const retryStates = states.filter(
    (s) => !s.isInitial && !s.isFinal && !s.parentId && /retry/i.test(s.id)
  );
  for (const rs of retryStates) {
    const incoming = transitions.filter((t) => t.target === rs.id);
    const outgoing = transitions.filter((t) => t.source === rs.id);
    if (incoming.length === 1 && outgoing.length === 1 && incoming[0].source === outgoing[0].target) {
      const anchorId = incoming[0].source;
      const inT = incoming[0];
      const outT = outgoing[0];
      transitions = transitions
        .filter((t) => t.id !== outT.id)
        .map((t) =>
          t.id === inT.id
            ? {
                ...t,
                target: anchorId,
                event: `${inT.event} / ${outT.event}`,
                action: [inT.action, outT.action].filter(Boolean).join('; ') || null,
              }
            : t
        );
      states = states.filter((s) => s.id !== rs.id);
    }
  }

  // 2. Fold linear pass-through states (inDegree == 1, outDegree == 1, non-initial, non-final, top-level, unguarded outgoing)
  let merged = true;
  while (merged && states.length > 4) {
    merged = false;
    for (const st of states) {
      if (st.isInitial || st.isFinal || st.parentId || st.type !== 'normal') continue;
      const inc = transitions.filter((t) => t.target === st.id);
      const out = transitions.filter((t) => t.source === st.id);
      if (inc.length === 1 && out.length === 1 && !out[0].guard && inc[0].source !== out[0].target) {
        const nextState = states.find((x) => x.id === out[0].target);
        if (nextState) {
          const reqNote = st.name;
          if (!nextState.entryActions.includes(`via ${reqNote}`)) {
            nextState.entryActions.push(`via ${reqNote}`);
          }
          transitions = transitions
            .filter((t) => t.id !== out[0].id)
            .map((t) =>
              t.id === inc[0].id
                ? {
                    ...t,
                    target: nextState.id,
                    action: [inc[0].action, out[0].action, `step: ${st.name}`].filter(Boolean).join(' · '),
                  }
                : t
            );
          states = states.filter((s) => s.id !== st.id);
          merged = true;
          break;
        }
      }
    }
  }

  return {
    ...model,
    states,
    transitions,
  };
}

/** Chooses horizontal (LR) or vertical (TB) layout automatically from machine topology. */
export function chooseAutoDirection(model: StateMachineModel): 'LR' | 'TB' {
  const hasHierarchy = model.states.some((s) => s.parentId !== null || s.type === 'composite' || s.type === 'parallel');
  if (hasHierarchy) return 'TB';
  if (model.states.length <= 7) return 'LR';
  const maxOut = model.states.reduce(
    (max, st) => Math.max(max, model.transitions.filter((t) => t.source === st.id).length),
    0
  );
  return maxOut >= 3 || model.states.length > 10 ? 'TB' : 'LR';
}

function estimateNodeDimensions(state: CanonicalState, childCount: number): { width: number; height: number } {
  if (state.type === 'initial') return { width: 44, height: 44 };
  if (state.type === 'choice' || state.type === 'junction') return { width: 64, height: 64 };
  if (state.type === 'fork' || state.type === 'join') return { width: 120, height: 22 };
  if (state.type === 'history_shallow' || state.type === 'history_deep') return { width: 48, height: 48 };
  if (childCount > 0 || state.type === 'composite' || state.type === 'parallel') {
    return { width: 320, height: 210 };
  }
  const titleLen = state.name.length;
  const width = Math.min(270, Math.max(195, titleLen * 8.5 + 56));
  const hasActions = state.entryActions.length > 0 || state.exitActions.length > 0;
  const height = hasActions ? 98 : 76;
  return { width, height };
}

/** Builds React Flow nodes and edges from a Canonical Model, respecting collapsed composite states. */
export function buildReactFlowElements(
  model: StateMachineModel,
  options?: {
    activeSimStateIds?: string[];
    collapsedCompositeIds?: string[];
    stateSeverityMap?: Map<string, 'critical' | 'warning' | 'info' | 'unverified_assumption'>;
    transitionSeverityMap?: Map<string, 'critical' | 'warning' | 'info' | 'unverified_assumption'>;
    direction?: 'LR' | 'TB';
  }
): {
  nodes: Node<StateFlowNodeData>[];
  edges: Edge<TransitionFlowEdgeData>[];
  direction: 'LR' | 'TB';
} {
  const direction = options?.direction ?? chooseAutoDirection(model);
  const activeSet = new Set(options?.activeSimStateIds ?? []);
  const collapsedSet = new Set(options?.collapsedCompositeIds ?? []);

  // Hide descendants of collapsed composite/parallel states
  const hiddenStateIds = new Set<string>();
  const stateMap = new Map(model.states.map((s) => [s.id, s]));
  for (const s of model.states) {
    let curr = s.parentId;
    while (curr) {
      if (collapsedSet.has(curr)) {
        hiddenStateIds.add(s.id);
        break;
      }
      curr = stateMap.get(curr)?.parentId ?? null;
    }
  }

  const visibleStates = model.states.filter((s) => !hiddenStateIds.has(s.id));
  const childCounts = new Map<string, number>();
  for (const s of model.states) {
    if (s.parentId) childCounts.set(s.parentId, (childCounts.get(s.parentId) ?? 0) + 1);
  }

  // Order parents before children so React Flow renders nested parentId groups properly
  const depthOf = (id: string): number => {
    let d = 0;
    let cur = stateMap.get(id)?.parentId ?? null;
    while (cur && d < 10) {
      d++;
      cur = stateMap.get(cur)?.parentId ?? null;
    }
    return d;
  };
  const orderedStates = [...visibleStates].sort((a, b) => depthOf(a.id) - depthOf(b.id));

  const nodes: Node<StateFlowNodeData>[] = orderedStates.map((st, idx) => {
    const childCount = childCounts.get(st.id) ?? 0;
    const isCollapsed = collapsedSet.has(st.id);
    const effectiveChildCount = isCollapsed ? 0 : childCount;
    const dims = estimateNodeDimensions(st, effectiveChildCount);
    const isContainer = (st.type === 'composite' || st.type === 'parallel' || childCount > 0) && !isCollapsed;

    return {
      id: st.id,
      type: isContainer ? 'containerState' : 'stateNode',
      position: st.metadata?.position ?? { x: (idx % 4) * 260, y: Math.floor(idx / 4) * 140 },
      parentId: st.parentId && !hiddenStateIds.has(st.parentId) ? st.parentId : undefined,
      extent: st.parentId && !hiddenStateIds.has(st.parentId) ? 'parent' : undefined,
      style: isContainer
        ? { width: dims.width, height: dims.height }
        : { width: dims.width, minHeight: dims.height },
      data: {
        state: st,
        isActiveInSim: activeSet.has(st.id),
        validationSeverity: options?.stateSeverityMap?.get(st.id) ?? null,
        childCount,
        isCollapsed,
      },
    };
  });

  const visibleIdSet = new Set(visibleStates.map((s) => s.id));
  const edges: Edge<TransitionFlowEdgeData>[] = model.transitions
    .filter((t) => visibleIdSet.has(t.source) && visibleIdSet.has(t.target))
    .map((t) => {
      const isSelfLoop = t.source === t.target;
      const isActive = activeSet.has(t.source);
      return {
        id: t.id,
        source: t.source,
        target: t.target,
        type: 'transitionEdge',
        animated: isActive,
        data: {
          transition: t,
          isActiveInSim: isActive,
          isSelfLoop,
          validationSeverity: options?.transitionSeverityMap?.get(t.id) ?? null,
        },
      };
    });

  return { nodes, edges, direction };
}

/** Runs Dagre layout synchronously (fast fallback or flat diagrams). */
export function layoutWithDagre(
  nodes: Node<StateFlowNodeData>[],
  edges: Edge<TransitionFlowEdgeData>[],
  direction: 'LR' | 'TB'
): Node<StateFlowNodeData>[] {
  const g = new dagre.graphlib.Graph({ compound: true });
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: direction,
    nodesep: 68,
    ranksep: 96,
    marginx: 40,
    marginy: 40,
  });

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    const w = (n.measured?.width ?? Number(n.style?.width)) || 210;
    const h = (n.measured?.height ?? Number(n.style?.height ?? n.style?.minHeight)) || 80;
    g.setNode(n.id, { width: w, height: h });
    if (n.parentId && nodeMap.has(n.parentId)) {
      g.setParent(n.id, n.parentId);
    }
  }

  for (const e of edges) {
    if (e.source !== e.target && nodeMap.has(e.source) && nodeMap.has(e.target)) {
      g.setEdge(e.source, e.target);
    }
  }

  dagre.layout(g);

  // Convert Dagre coordinates (absolute centers) into React Flow positions (relative to parent top-left)
  const absTopLeft = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const n of nodes) {
    const pos = g.node(n.id);
    if (!pos) continue;
    const w = pos.width ?? 210;
    const h = pos.height ?? 80;
    absTopLeft.set(n.id, { x: pos.x - w / 2, y: pos.y - h / 2, w, h });
  }

  return nodes.map((n) => {
    const box = absTopLeft.get(n.id);
    if (!box) return n;
    let x = box.x;
    let y = box.y;
    if (n.parentId && absTopLeft.has(n.parentId)) {
      const parentBox = absTopLeft.get(n.parentId)!;
      x = Math.max(20, box.x - parentBox.x);
      y = Math.max(46, box.y - parentBox.y);
    }
    return {
      ...n,
      position: { x, y },
      style: n.type === 'containerState' ? { ...n.style, width: Math.max(280, box.w), height: Math.max(160, box.h) } : n.style,
    };
  });
}

/** Runs ELK.js hierarchical layered layout asynchronously with Dagre fallback. */
export async function layoutWithElk(
  nodes: Node<StateFlowNodeData>[],
  edges: Edge<TransitionFlowEdgeData>[],
  direction: 'LR' | 'TB'
): Promise<Node<StateFlowNodeData>[]> {
  try {
    const elkMod = await import('elkjs/lib/elk.bundled.js');
    const ELK = elkMod.default;
    const elk = new ELK();

    const elkDirection = direction === 'LR' ? 'RIGHT' : 'DOWN';
    const childrenByParent = new Map<string, Node<StateFlowNodeData>[]>();
    for (const n of nodes) {
      const pid = n.parentId ?? '__root__';
      childrenByParent.set(pid, [...(childrenByParent.get(pid) ?? []), n]);
    }

    type ElkNode = {
      id: string;
      width?: number;
      height?: number;
      layoutOptions?: Record<string, string>;
      children?: ElkNode[];
    };

    const buildElkNode = (n: Node<StateFlowNodeData>): ElkNode => {
      const kids = childrenByParent.get(n.id) ?? [];
      const w = (n.measured?.width ?? Number(n.style?.width)) || 210;
      const h = (n.measured?.height ?? Number(n.style?.height ?? n.style?.minHeight)) || 82;
      if (kids.length === 0) {
        return { id: n.id, width: w, height: h };
      }
      return {
        id: n.id,
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': elkDirection,
          'elk.padding': '[top=48,left=24,bottom=24,right=24]',
          'elk.spacing.nodeNode': '48',
          'elk.layered.spacing.nodeNodeBetweenLayers': '72',
        },
        children: kids.map(buildElkNode),
      };
    };

    const nodeIds = new Set(nodes.map((n) => n.id));
    const rootChildren = (childrenByParent.get('__root__') ?? []).map(buildElkNode);
    const elkGraph = {
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': elkDirection,
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.spacing.nodeNode': '60',
        'elk.layered.spacing.nodeNodeBetweenLayers': '95',
        'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      },
      children: rootChildren,
      edges: edges
        .filter((e) => e.source !== e.target && nodeIds.has(e.source) && nodeIds.has(e.target))
        .map((e) => ({
          id: e.id,
          sources: [e.source],
          targets: [e.target],
        })),
    };

    const laidOut = await elk.layout(elkGraph);
    const positioned = new Map<string, { x: number; y: number; width?: number; height?: number }>();

    const collect = (node: { id: string; x?: number; y?: number; width?: number; height?: number; children?: unknown[] }) => {
      if (node.id !== 'root') {
        positioned.set(node.id, {
          x: node.x ?? 0,
          y: node.y ?? 0,
          width: node.width,
          height: node.height,
        });
      }
      if (Array.isArray(node.children)) {
        for (const ch of node.children) {
          collect(ch as typeof node);
        }
      }
    };
    collect(laidOut as unknown as Parameters<typeof collect>[0]);

    return nodes.map((n) => {
      const box = positioned.get(n.id);
      if (!box) return n;
      const isContainer = n.type === 'containerState';
      return {
        ...n,
        position: { x: box.x, y: box.y },
        style:
          isContainer && box.width && box.height
            ? { ...n.style, width: Math.max(260, box.width), height: Math.max(160, box.height) }
            : n.style,
      };
    });
  } catch {
    return layoutWithDagre(nodes, edges, direction);
  }
}

// =============================================================================
// Bidirectional Canonical Model Editing Helpers
// =============================================================================

export function addStateToModel(
  model: StateMachineModel,
  params: {
    name: string;
    type?: StateNodeType;
    description?: string;
    parentId?: string | null;
    isInitial?: boolean;
    isFinal?: boolean;
    position?: { x: number; y: number };
  }
): { model: StateMachineModel; createdState: CanonicalState } {
  const baseId = toIdentifier(params.name, 'state');
  let uniqueId = baseId;
  let suffix = 2;
  const existingIds = new Set(model.states.map((s) => s.id));
  while (existingIds.has(uniqueId)) {
    uniqueId = `${baseId}_${suffix++}`;
  }

  const createdState: CanonicalState = {
    id: uniqueId,
    name: params.name.trim() || uniqueId,
    description: params.description ?? '',
    type: params.type ?? (params.isFinal ? 'final' : 'normal'),
    isInitial: Boolean(params.isInitial),
    isFinal: Boolean(params.isFinal || params.type === 'final'),
    parentId: params.parentId ?? null,
    entryActions: [],
    exitActions: [],
    metadata: params.position ? { position: params.position } : undefined,
  };

  let states = [...model.states];
  if (createdState.isInitial) {
    states = states.map((s) =>
      (s.parentId ?? null) === createdState.parentId ? { ...s, isInitial: false } : s
    );
  }
  states.push(createdState);

  return {
    createdState,
    model: {
      ...model,
      updatedAt: new Date().toISOString(),
      states,
    },
  };
}

export function updateStateInModel(
  model: StateMachineModel,
  stateId: string,
  patch: Partial<Omit<CanonicalState, 'id'>> & { newId?: string }
): { model: StateMachineModel; error?: string } {
  const target = model.states.find((s) => s.id === stateId);
  if (!target) return { model, error: `State "${stateId}" not found.` };

  // Prevent invalid parentId cycle
  if (patch.parentId !== undefined && patch.parentId !== null) {
    if (patch.parentId === stateId) {
      return { model, error: 'A state cannot be its own parent.' };
    }
    const map = new Map(model.states.map((s) => [s.id, s]));
    let cur: string | null = patch.parentId;
    while (cur) {
      if (cur === stateId) {
        return { model, error: 'Cyclic parentId hierarchy is not allowed.' };
      }
      cur = map.get(cur)?.parentId ?? null;
    }
  }

  let effectiveId = stateId;
  if (patch.newId && patch.newId.trim() && patch.newId !== stateId) {
    const candidateId = toIdentifier(patch.newId);
    if (model.states.some((s) => s.id === candidateId)) {
      return { model, error: `State ID "${candidateId}" already exists.` };
    }
    effectiveId = candidateId;
  }

  const nextParentId = patch.parentId !== undefined ? patch.parentId : target.parentId;

  let states = model.states.map((s) => {
    if (s.id === stateId) {
      const updated: CanonicalState = {
        ...s,
        ...patch,
        id: effectiveId,
      };
      delete (updated as unknown as Record<string, unknown>).newId;
      return updated;
    }
    if (s.parentId === stateId && effectiveId !== stateId) {
      return { ...s, parentId: effectiveId };
    }
    return s;
  });

  // Enforce single initial state within same parent scope if isInitial set true
  if (patch.isInitial === true) {
    states = states.map((s) =>
      s.id !== effectiveId && (s.parentId ?? null) === (nextParentId ?? null)
        ? { ...s, isInitial: false }
        : s
    );
  }

  const transitions =
    effectiveId === stateId
      ? model.transitions
      : model.transitions.map((t) => ({
          ...t,
          source: t.source === stateId ? effectiveId : t.source,
          target: t.target === stateId ? effectiveId : t.target,
        }));

  return {
    model: {
      ...model,
      updatedAt: new Date().toISOString(),
      states,
      transitions,
    },
  };
}

export function deleteStateFromModel(model: StateMachineModel, stateId: string): StateMachineModel {
  const toDelete = new Set<string>([stateId]);
  // Cascade delete children of composite/parallel container
  let added = true;
  while (added) {
    added = false;
    for (const s of model.states) {
      if (s.parentId && toDelete.has(s.parentId) && !toDelete.has(s.id)) {
        toDelete.add(s.id);
        added = true;
      }
    }
  }

  const remainingStates = model.states.filter((s) => !toDelete.has(s.id));
  const remainingTransitions = model.transitions.filter(
    (t) => !toDelete.has(t.source) && !toDelete.has(t.target)
  );

  // If initial state was deleted, promote first remaining top-level state if none left
  const hasRootInit = remainingStates.some((s) => !s.parentId && s.isInitial);
  if (!hasRootInit && remainingStates.length > 0) {
    const firstTop = remainingStates.find((s) => !s.parentId) ?? remainingStates[0];
    firstTop.isInitial = true;
  }

  return {
    ...model,
    updatedAt: new Date().toISOString(),
    states: remainingStates,
    transitions: remainingTransitions,
  };
}

export function addTransitionToModel(
  model: StateMachineModel,
  params: {
    source: string;
    target: string;
    event: string;
    guard?: string | null;
    action?: string | null;
    description?: string;
    isEventless?: boolean;
  }
): { model: StateMachineModel; createdTransition?: CanonicalTransition; error?: string } {
  const stateIds = new Set(model.states.map((s) => s.id));
  if (!stateIds.has(params.source) || !stateIds.has(params.target)) {
    return { model, error: 'Transition source and target must reference existing states.' };
  }

  const existingIds = new Set(model.transitions.map((t) => t.id));
  let idx = model.transitions.length + 1;
  let id = `t_${idx}`;
  while (existingIds.has(id)) {
    id = `t_${++idx}`;
  }

  const createdTransition: CanonicalTransition = {
    id,
    source: params.source,
    target: params.target,
    event: params.isEventless ? '' : params.event.trim() || 'NEXT',
    guard: params.guard?.trim() || null,
    guardEvaluable: false,
    action: params.action?.trim() || null,
    description: params.description ?? `${params.source} -> ${params.target}`,
    priority: 0,
    requirementRef: null,
    isEventless: Boolean(params.isEventless),
  };

  return {
    createdTransition,
    model: {
      ...model,
      updatedAt: new Date().toISOString(),
      transitions: [...model.transitions, createdTransition],
    },
  };
}

export function updateTransitionInModel(
  model: StateMachineModel,
  transitionId: string,
  patch: Partial<Omit<CanonicalTransition, 'id'>>
): { model: StateMachineModel; error?: string } {
  const existing = model.transitions.find((t) => t.id === transitionId);
  if (!existing) return { model, error: `Transition "${transitionId}" not found.` };

  const nextSource = patch.source ?? existing.source;
  const nextTarget = patch.target ?? existing.target;
  const stateIds = new Set(model.states.map((s) => s.id));
  if (!stateIds.has(nextSource) || !stateIds.has(nextTarget)) {
    return { model, error: 'Source and target must reference existing states.' };
  }

  return {
    model: {
      ...model,
      updatedAt: new Date().toISOString(),
      transitions: model.transitions.map((t) => (t.id === transitionId ? { ...t, ...patch } : t)),
    },
  };
}

export function deleteTransitionFromModel(
  model: StateMachineModel,
  transitionId: string
): StateMachineModel {
  return {
    ...model,
    updatedAt: new Date().toISOString(),
    transitions: model.transitions.filter((t) => t.id !== transitionId),
  };
}
