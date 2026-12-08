import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import {
  toIdentifier,
  type CanonicalState,
  type CanonicalTransition,
  type StateMachineModel,
  type StateNodeType,
} from '@/lib/schema/canonical';

export type LayoutMode = 'AUTO' | 'LR' | 'TB' | 'HIERARCHICAL' | 'COMPACT' | 'RADIAL';
export type LayoutDirection = LayoutMode;

export interface Point2D {
  x: number;
  y: number;
}

export interface ElkEdgeSection {
  startPoint: Point2D;
  bendPoints?: Point2D[];
  endPoint: Point2D;
}

export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TransitionSemanticRole = 'main' | 'branch' | 'retry' | 'exception' | 'self_loop';

export interface StateFlowNodeData extends Record<string, unknown> {
  state: CanonicalState;
  isActiveInSim?: boolean;
  isErrorState?: boolean;
  validationSeverity?: 'critical' | 'warning' | 'info' | 'unverified_assumption' | null;
  childCount?: number;
  isCollapsed?: boolean;
}

export interface TransitionFlowEdgeData extends Record<string, unknown> {
  transition: CanonicalTransition;
  semanticRole?: TransitionSemanticRole;
  isActiveInSim?: boolean;
  isSelfLoop?: boolean;
  parallelIndex?: number;
  parallelTotal?: number;
  elkSections?: ElkEdgeSection[];
  labelPosition?: Point2D;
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
                    action: [inc[0].action, out[0].action, `step: ${st.name}`]
                      .filter(Boolean)
                      .join(' · '),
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

/** Identifies whether a state represents an error, emergency, fault, or cancellation outcome. */
export function isErrorOrAlertState(state: CanonicalState): boolean {
  if (state.isInitial || state.type === 'initial') return false;
  return /\b(error|fail(?:ed|ure)?|fault|emergency|halt|lock(?:ed)?|cancel(?:l?ed)?|reject(?:ed)?|abort(?:ed)?|denied|declin(?:ed)?|retain(?:ed)?|quarantin(?:ed)?|alarm|shutdown)\b/i.test(
    `${state.id} ${state.name}`
  );
}

/** Automatically selects optimal direction & layout mode based on graph structure. */
export function resolveLayoutPlan(
  model: StateMachineModel,
  mode: LayoutMode
): {
  effectiveMode: Exclude<LayoutMode, 'AUTO'>;
  direction: 'LR' | 'TB';
  algorithm: 'layered' | 'radial';
  compact: boolean;
} {
  const hasHierarchy = model.states.some(
    (s) => s.parentId !== null || s.type === 'composite' || s.type === 'parallel'
  );
  const maxOut = model.states.reduce(
    (max, st) => Math.max(max, model.transitions.filter((t) => t.source === st.id).length),
    0
  );

  if (mode === 'LR') {
    return { effectiveMode: 'LR', direction: 'LR', algorithm: 'layered', compact: false };
  }
  if (mode === 'TB') {
    return { effectiveMode: 'TB', direction: 'TB', algorithm: 'layered', compact: false };
  }
  if (mode === 'HIERARCHICAL') {
    return {
      effectiveMode: 'HIERARCHICAL',
      direction: hasHierarchy ? 'TB' : 'LR',
      algorithm: 'layered',
      compact: false,
    };
  }
  if (mode === 'COMPACT') {
    return {
      effectiveMode: 'COMPACT',
      direction: model.states.length > 18 ? 'TB' : 'LR',
      algorithm: 'layered',
      compact: true,
    };
  }
  if (mode === 'RADIAL') {
    return {
      effectiveMode: 'RADIAL',
      direction: 'LR',
      algorithm: hasHierarchy ? 'layered' : 'radial',
      compact: false,
    };
  }

  // AUTO (Recommended)
  if (hasHierarchy) {
    return { effectiveMode: 'HIERARCHICAL', direction: 'TB', algorithm: 'layered', compact: false };
  }
  if (model.states.length >= 20) {
    return { effectiveMode: 'COMPACT', direction: 'TB', algorithm: 'layered', compact: true };
  }
  if (model.states.length >= 11 && maxOut >= 3) {
    return { effectiveMode: 'TB', direction: 'TB', algorithm: 'layered', compact: false };
  }
  return { effectiveMode: 'LR', direction: 'LR', algorithm: 'layered', compact: false };
}

export function chooseAutoDirection(model: StateMachineModel): 'LR' | 'TB' {
  return resolveLayoutPlan(model, 'AUTO').direction;
}

function estimateNodeDimensions(state: CanonicalState, childCount: number): { width: number; height: number } {
  if (state.type === 'initial') return { width: 48, height: 48 };
  if (state.type === 'choice' || state.type === 'junction') return { width: 76, height: 76 };
  if (state.type === 'fork' || state.type === 'join') return { width: 136, height: 24 };
  if (state.type === 'history_shallow' || state.type === 'history_deep') return { width: 52, height: 52 };
  if (childCount > 0 || state.type === 'composite' || state.type === 'parallel') {
    return { width: 340, height: 230 };
  }
  const titleLen = state.name.length;
  const descLen = state.description ? Math.min(48, state.description.length) : 0;
  const width = Math.min(250, Math.max(185, Math.max(titleLen * 8.4, descLen * 5.0) + 52));
  const hasActions = state.entryActions.length > 0 || state.exitActions.length > 0;
  const hasDesc = Boolean(state.description && state.description.trim());
  const height = 66 + (hasDesc ? 26 : 0) + (hasActions ? Math.min(2, state.entryActions.length + state.exitActions.length) * 16 + 10 : 0);
  return { width, height };
}

/** Estimates a multi-line transition label bounding box for ELK collision-free placement. */
export function estimateTransitionLabelSize(tr: CanonicalTransition): { width: number; height: number } {
  const eventStr = tr.afterMs
    ? `after ${Math.round(tr.afterMs / 1000)}s`
    : tr.isEventless
      ? '(always)'
      : tr.event || 'NEXT';
  const guardStr = tr.guard ? `[${tr.guard}]` : '';
  const actionStr = tr.action ? `/ ${tr.action}` : '';

  const lines = [eventStr, guardStr, actionStr].filter(Boolean);
  if (lines.length === 0) return { width: 40, height: 20 };

  const maxChars = Math.min(28, Math.max(...lines.map((l) => l.length)));
  const width = Math.max(88, Math.min(210, maxChars * 7.2 + 22));
  const height = lines.length * 16 + 14;
  return { width, height };
}

/** Classifies transitions semantically (main path vs branch vs retry loop vs exception path). */
function classifyTransitions(
  states: CanonicalState[],
  transitions: CanonicalTransition[]
): {
  orderedStates: CanonicalState[];
  roles: Map<string, TransitionSemanticRole>;
} {
  const stateMap = new Map(states.map((s) => [s.id, s]));
  const initials = states.filter((s) => s.isInitial || s.type === 'initial');
  const visited = new Set<string>();
  const bfsOrder: CanonicalState[] = [];

  // BFS from initial states prioritizing non-exception, non-retry forward progression
  const queue: CanonicalState[] = [...initials];
  for (const s of initials) visited.add(s.id);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    bfsOrder.push(curr);
    const outgoing = transitions
      .filter((t) => t.source === curr.id)
      .sort((a, b) => {
        const aExc = a.isExceptionPath || /fail|reject|cancel|error|return/i.test(`${a.event} ${a.target}`) ? 1 : 0;
        const bExc = b.isExceptionPath || /fail|reject|cancel|error|return/i.test(`${b.event} ${b.target}`) ? 1 : 0;
        return aExc - bExc;
      });
    for (const t of outgoing) {
      const tgt = stateMap.get(t.target);
      if (tgt && !visited.has(tgt.id)) {
        visited.add(tgt.id);
        queue.push(tgt);
      }
    }
  }

  for (const s of states) {
    if (!visited.has(s.id)) bfsOrder.push(s);
  }

  const orderIndex = new Map(bfsOrder.map((s, idx) => [s.id, idx]));
  const roles = new Map<string, TransitionSemanticRole>();

  for (const t of transitions) {
    if (t.source === t.target) {
      roles.set(t.id, 'self_loop');
      continue;
    }
    const srcIdx = orderIndex.get(t.source) ?? 0;
    const tgtIdx = orderIndex.get(t.target) ?? 0;
    const isRetry = /retr|attempt|reopen|reset/i.test(`${t.event} ${t.guard ?? ''} ${t.action ?? ''}`) || tgtIdx < srcIdx;
    const isExc =
      Boolean(t.isExceptionPath) ||
      /fail|error|reject|cancel|timeout|abort|return|declin|lock|emergency|fault/i.test(
        `${t.event} ${t.target}`
      );

    if (isRetry && tgtIdx <= srcIdx) {
      roles.set(t.id, 'retry');
    } else if (isExc) {
      roles.set(t.id, 'exception');
    } else if (t.guard) {
      roles.set(t.id, 'branch');
    } else {
      roles.set(t.id, 'main');
    }
  }

  return { orderedStates: bfsOrder, roles };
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

  const { orderedStates: bfsOrdered, roles } = classifyTransitions(visibleStates, model.transitions);

  // Order parents before children while preserving BFS topological order inside each depth
  const depthOf = (id: string): number => {
    let d = 0;
    let cur = stateMap.get(id)?.parentId ?? null;
    while (cur && d < 10) {
      d++;
      cur = stateMap.get(cur)?.parentId ?? null;
    }
    return d;
  };
  const orderedStates = [...bfsOrdered].sort((a, b) => depthOf(a.id) - depthOf(b.id));

  const nodes: Node<StateFlowNodeData>[] = orderedStates.map((st, idx) => {
    const childCount = childCounts.get(st.id) ?? 0;
    const isCollapsed = collapsedSet.has(st.id);
    const effectiveChildCount = isCollapsed ? 0 : childCount;
    const dims = estimateNodeDimensions(st, effectiveChildCount);
    const isContainer =
      (st.type === 'composite' || st.type === 'parallel' || childCount > 0) && !isCollapsed;

    return {
      id: st.id,
      type: isContainer ? 'containerState' : 'stateNode',
      position: st.metadata?.position ?? { x: (idx % 4) * 300, y: Math.floor(idx / 4) * 160 },
      parentId: st.parentId && !hiddenStateIds.has(st.parentId) ? st.parentId : undefined,
      extent: st.parentId && !hiddenStateIds.has(st.parentId) ? 'parent' : undefined,
      style: isContainer
        ? { width: dims.width, height: dims.height }
        : { width: dims.width, minHeight: dims.height },
      data: {
        state: st,
        isActiveInSim: activeSet.has(st.id),
        isErrorState: isErrorOrAlertState(st),
        validationSeverity: options?.stateSeverityMap?.get(st.id) ?? null,
        childCount,
        isCollapsed,
      },
    };
  });

  const visibleIdSet = new Set(visibleStates.map((s) => s.id));
  const visibleTransitions = model.transitions.filter(
    (t) => visibleIdSet.has(t.source) && visibleIdSet.has(t.target)
  );

  // Group parallel edges between the same unordered pair of states for separate offsets
  const pairGroups = new Map<string, CanonicalTransition[]>();
  for (const t of visibleTransitions) {
    const pairKey = [t.source, t.target].sort().join('::');
    pairGroups.set(pairKey, [...(pairGroups.get(pairKey) ?? []), t]);
  }

  const edges: Edge<TransitionFlowEdgeData>[] = visibleTransitions.map((t) => {
    const isSelfLoop = t.source === t.target;
    const isActive = activeSet.has(t.source);
    const pairKey = [t.source, t.target].sort().join('::');
    const group = pairGroups.get(pairKey) ?? [t];
    const parallelIndex = group.findIndex((x) => x.id === t.id);
    const role = roles.get(t.id) ?? 'main';

    return {
      id: t.id,
      source: t.source,
      target: t.target,
      sourceHandle: isSelfLoop ? 'top-src' : direction === 'LR' ? 'right' : 'bottom',
      targetHandle: isSelfLoop ? 'top' : direction === 'LR' ? 'left' : 'top',
      type: 'transitionEdge',
      animated: isActive,
      data: {
        transition: t,
        semanticRole: role,
        isActiveInSim: isActive,
        isSelfLoop,
        parallelIndex,
        parallelTotal: group.length,
        validationSeverity: options?.transitionSeverityMap?.get(t.id) ?? null,
      },
    };
  });

  return { nodes, edges, direction };
}

function boxesOverlap(a: LabelBox, b: LabelBox, margin = 10): boolean {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  );
}

/**
 * Resolves any remaining label-to-label or label-to-node overlaps using deterministic spiral/vertical offsets.
 */
function resolveLabelCollisions(
  nodes: Node<StateFlowNodeData>[],
  edges: Edge<TransitionFlowEdgeData>[],
  direction: 'LR' | 'TB'
): Edge<TransitionFlowEdgeData>[] {
  // Compute absolute node boxes
  const absPos = new Map<string, Point2D>();
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const getAbs = (n: Node<StateFlowNodeData>): Point2D => {
    if (absPos.has(n.id)) return absPos.get(n.id)!;
    const p = n.parentId && nodeById.has(n.parentId) ? getAbs(nodeById.get(n.parentId)!) : { x: 0, y: 0 };
    const res = { x: p.x + n.position.x, y: p.y + n.position.y };
    absPos.set(n.id, res);
    return res;
  };

  const occupiedNodeBoxes: LabelBox[] = nodes
    .filter((n) => n.type !== 'containerState')
    .map((n) => {
      const p = getAbs(n);
      const w = (n.measured?.width ?? Number(n.style?.width)) || 210;
      const h = (n.measured?.height ?? Number(n.style?.height ?? n.style?.minHeight)) || 84;
      return { x: p.x, y: p.y, width: w, height: h };
    });

  const placedLabels: LabelBox[] = [];

  return edges.map((e) => {
    const tr = e.data?.transition;
    if (!tr) return e;

    const lblSize = estimateTransitionLabelSize(tr);
    let center: Point2D | undefined = e.data?.labelPosition;

    if (!center) {
      if (e.source === e.target) {
        const srcNode = nodeById.get(e.source);
        if (srcNode) {
          const p = getAbs(srcNode);
          const w = (srcNode.measured?.width ?? Number(srcNode.style?.width)) || 210;
          const idx = e.data?.parallelIndex ?? 0;
          center = { x: p.x + w / 2 + idx * 40, y: p.y - 68 - idx * 38 };
        }
      } else {
        const srcNode = nodeById.get(e.source);
        const tgtNode = nodeById.get(e.target);
        if (srcNode && tgtNode) {
          const sp = getAbs(srcNode);
          const tp = getAbs(tgtNode);
          const sw = (srcNode.measured?.width ?? Number(srcNode.style?.width)) || 210;
          const sh = (srcNode.measured?.height ?? Number(srcNode.style?.height ?? srcNode.style?.minHeight)) || 84;
          const tw = (tgtNode.measured?.width ?? Number(tgtNode.style?.width)) || 210;
          const th = (tgtNode.measured?.height ?? Number(tgtNode.style?.height ?? tgtNode.style?.minHeight)) || 84;
          const pIdx = e.data?.parallelIndex ?? 0;
          const pTot = e.data?.parallelTotal ?? 1;
          const spread = pTot > 1 ? (pIdx - (pTot - 1) / 2) * 34 : 0;
          center = {
            x: (sp.x + sw / 2 + tp.x + tw / 2) / 2 + (direction === 'TB' ? spread : 0),
            y: (sp.y + sh / 2 + tp.y + th / 2) / 2 + (direction === 'LR' ? spread : 0),
          };
        }
      }
    }

    if (!center) return e;

    let candidate: LabelBox = {
      x: center.x - lblSize.width / 2,
      y: center.y - lblSize.height / 2,
      width: lblSize.width,
      height: lblSize.height,
    };

    // Probe offsets if overlapping an existing label or node box
    const offsets: Point2D[] = [
      { x: 0, y: 0 },
      { x: 0, y: -32 },
      { x: 0, y: 32 },
      { x: 0, y: -62 },
      { x: 0, y: 62 },
      { x: 48, y: -36 },
      { x: -48, y: 36 },
      { x: 0, y: -92 },
      { x: 0, y: 92 },
    ];

    for (const off of offsets) {
      const testBox: LabelBox = {
        x: center.x + off.x - lblSize.width / 2,
        y: center.y + off.y - lblSize.height / 2,
        width: lblSize.width,
        height: lblSize.height,
      };
      const hitsLabel = placedLabels.some((b) => boxesOverlap(testBox, b, 8));
      const hitsNode = occupiedNodeBoxes.some((b) => boxesOverlap(testBox, b, 6));
      if (!hitsLabel && !hitsNode) {
        candidate = testBox;
        break;
      }
      if (!hitsLabel && off.y !== 0) {
        candidate = testBox;
      }
    }

    placedLabels.push(candidate);

    return {
      ...e,
      data: {
        ...e.data!,
        labelPosition: {
          x: candidate.x + candidate.width / 2,
          y: candidate.y + candidate.height / 2,
        },
      },
    };
  });
}

/** Runs Dagre layout synchronously (fast fallback). */
export function layoutWithDagre(
  nodes: Node<StateFlowNodeData>[],
  edges: Edge<TransitionFlowEdgeData>[],
  direction: 'LR' | 'TB',
  compact = false
): { nodes: Node<StateFlowNodeData>[]; edges: Edge<TransitionFlowEdgeData>[] } {
  const g = new dagre.graphlib.Graph({ compound: true });
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: direction,
    nodesep: compact ? 55 : 88,
    ranksep: compact ? 95 : 135,
    edgesep: 32,
    marginx: 40,
    marginy: 40,
  });

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const containerIds = new Set<string>();
  for (const n of nodes) {
    if (n.parentId && nodeMap.has(n.parentId)) {
      containerIds.add(n.parentId);
    }
  }

  for (const n of nodes) {
    const w = (n.measured?.width ?? Number(n.style?.width)) || 220;
    const h = (n.measured?.height ?? Number(n.style?.height ?? n.style?.minHeight)) || 84;
    g.setNode(n.id, { width: w, height: h });
    if (n.parentId && nodeMap.has(n.parentId)) {
      g.setParent(n.id, n.parentId);
    }
  }

  for (const e of edges) {
    if (
      e.source !== e.target &&
      nodeMap.has(e.source) &&
      nodeMap.has(e.target) &&
      !containerIds.has(e.source) &&
      !containerIds.has(e.target)
    ) {
      g.setEdge(e.source, e.target);
    }
  }

  dagre.layout(g);

  const absTopLeft = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const n of nodes) {
    const pos = g.node(n.id);
    if (!pos) continue;
    const w = pos.width ?? 220;
    const h = pos.height ?? 84;
    absTopLeft.set(n.id, { x: pos.x - w / 2, y: pos.y - h / 2, w, h });
  }

  const laidNodes = nodes.map((n) => {
    const box = absTopLeft.get(n.id);
    if (!box) return n;
    let x = box.x;
    let y = box.y;
    if (n.parentId && absTopLeft.has(n.parentId)) {
      const parentBox = absTopLeft.get(n.parentId)!;
      x = Math.max(24, box.x - parentBox.x);
      y = Math.max(52, box.y - parentBox.y);
    }
    return {
      ...n,
      position: { x, y },
      style:
        n.type === 'containerState'
          ? { ...n.style, width: Math.max(300, box.w), height: Math.max(180, box.h) }
          : n.style,
    };
  });

  const laidEdges = resolveLabelCollisions(laidNodes, edges, direction);
  return { nodes: laidNodes, edges: laidEdges };
}

/**
 * Runs ELK.js orthogonal layered (or radial) layout with hierarchy handling,
 * semantic cycle breaking, edge bend-point routing, and collision-free label placement.
 */
export async function layoutWithElk(
  nodes: Node<StateFlowNodeData>[],
  edges: Edge<TransitionFlowEdgeData>[],
  options: {
    mode?: LayoutMode;
    model?: StateMachineModel;
  } = {}
): Promise<{
  nodes: Node<StateFlowNodeData>[];
  edges: Edge<TransitionFlowEdgeData>[];
  direction: 'LR' | 'TB';
}> {
  const plan = options.model
    ? resolveLayoutPlan(options.model, options.mode ?? 'AUTO')
    : {
        effectiveMode: (options.mode === 'TB' ? 'TB' : 'LR') as Exclude<LayoutMode, 'AUTO'>,
        direction: (options.mode === 'TB' ? 'TB' : 'LR') as 'LR' | 'TB',
        algorithm: (options.mode === 'RADIAL' ? 'radial' : 'layered') as 'layered' | 'radial',
        compact: options.mode === 'COMPACT',
      };

  const { direction, algorithm, compact } = plan;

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

    type ElkEdgeInput = {
      id: string;
      sources: string[];
      targets: string[];
      labels: Array<{ text: string; width: number; height: number }>;
    };

    type ElkNodeInput = {
      id: string;
      width?: number;
      height?: number;
      layoutOptions?: Record<string, string>;
      children?: ElkNodeInput[];
    };

    const nodeSpacing = compact ? '44' : '58';
    const layerSpacing = compact ? '76' : '94';
    const edgeNodeSpacing = compact ? '24' : '36';
    const edgeEdgeSpacing = compact ? '16' : '22';

    const hasHierarchy = nodes.some((n) => Boolean(n.parentId));
    const parentOf = new Map(nodes.map((n) => [n.id, n.parentId ?? '__root__']));

    // Group edges into their lowest common ancestor container so ELK SEPARATE_CHILDREN routes nested edges inside their container!
    const edgesByContainer = new Map<string, ElkEdgeInput[]>();
    const nodeIds = new Set(nodes.map((n) => n.id));
    for (const e of edges) {
      if (e.source === e.target || !nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
      const lbl = e.data?.transition
        ? estimateTransitionLabelSize(e.data.transition)
        : { width: 88, height: 32 };
      const elkEdge: ElkEdgeInput = {
        id: e.id,
        sources: [e.source],
        targets: [e.target],
        labels: [{ text: e.data?.transition?.event || 'NEXT', width: lbl.width, height: lbl.height }],
      };
      const pSrc = parentOf.get(e.source) ?? '__root__';
      const pTgt = parentOf.get(e.target) ?? '__root__';
      const containerId = pSrc === pTgt ? pSrc : '__root__';
      edgesByContainer.set(containerId, [...(edgesByContainer.get(containerId) ?? []), elkEdge]);
    }

    type ElkNodeWithEdges = ElkNodeInput & { edges?: ElkEdgeInput[] };

    const buildElkNode = (n: Node<StateFlowNodeData>): ElkNodeWithEdges => {
      const kids = childrenByParent.get(n.id) ?? [];
      const w = (n.measured?.width ?? Number(n.style?.width)) || 220;
      const h = (n.measured?.height ?? Number(n.style?.height ?? n.style?.minHeight)) || 84;
      if (kids.length === 0) {
        return { id: n.id, width: w, height: h };
      }
      const nestedEdges = edgesByContainer.get(n.id) ?? [];
      return {
        id: n.id,
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': elkDirection,
          'elk.edgeRouting': 'ORTHOGONAL',
          'elk.edgeLabels.placement': 'CENTER',
          'elk.padding': '[top=54,left=26,bottom=26,right=26]',
          'elk.spacing.nodeNode': '48',
          'elk.layered.spacing.nodeNodeBetweenLayers': '88',
        },
        children: kids.map(buildElkNode),
        ...(nestedEdges.length > 0 ? { edges: nestedEdges } : {}),
      };
    };

    const rootChildren = (childrenByParent.get('__root__') ?? []).map(buildElkNode);
    const elkEdges = edgesByContainer.get('__root__') ?? [];

    const rootLayoutOptions: Record<string, string> =
      algorithm === 'radial'
        ? {
            'elk.algorithm': 'radial',
            'elk.radial.radius': '220',
            'elk.spacing.nodeNode': '70',
          }
        : {
            'elk.algorithm': 'layered',
            'elk.direction': elkDirection,
            'elk.edgeRouting': 'ORTHOGONAL',
            'elk.hierarchyHandling': hasHierarchy ? 'SEPARATE_CHILDREN' : 'INCLUDE_CHILDREN',
            ...(hasHierarchy
              ? {}
              : {
                  'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
                  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
                }),
            'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
            'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
            'elk.edgeLabels.placement': 'CENTER',
            'elk.spacing.nodeNode': nodeSpacing,
            'elk.layered.spacing.nodeNodeBetweenLayers': layerSpacing,
            'elk.spacing.edgeNode': edgeNodeSpacing,
            'elk.layered.spacing.edgeNodeBetweenLayers': edgeNodeSpacing,
            'elk.spacing.edgeEdge': edgeEdgeSpacing,
            'elk.layered.spacing.edgeEdgeBetweenLayers': edgeEdgeSpacing,
            'elk.padding': '[top=36,left=36,bottom=36,right=36]',
          };

    const elkGraph = {
      id: 'root',
      layoutOptions: rootLayoutOptions,
      children: rootChildren,
      edges: elkEdges,
    };

    const laidOut = await elk.layout(elkGraph);

    // Collect relative node boxes + compute absolute offsets per container for translating ELK edge sections
    const positioned = new Map<string, { x: number; y: number; width?: number; height?: number }>();
    const absOrigin = new Map<string, Point2D>([['root', { x: 0, y: 0 }]]);
    const containerOffsets = new Map<string, Point2D>();

    type RawElkOutNode = {
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      children?: RawElkOutNode[];
      edges?: RawElkOutEdge[];
    };
    type RawElkOutEdge = {
      id: string;
      container?: string;
      sections?: ElkEdgeSection[];
      labels?: Array<{ x?: number; y?: number; width?: number; height?: number }>;
    };

    const rawEdges: RawElkOutEdge[] = [];

    const collect = (node: RawElkOutNode, parentAbs: Point2D) => {
      const nx = node.x ?? 0;
      const ny = node.y ?? 0;
      const myAbs = node.id === 'root' ? { x: 0, y: 0 } : { x: parentAbs.x + nx, y: parentAbs.y + ny };
      absOrigin.set(node.id, myAbs);

      if (node.id !== 'root') {
        positioned.set(node.id, {
          x: nx,
          y: ny,
          width: node.width,
          height: node.height,
        });
      }
      if (Array.isArray(node.edges)) {
        for (const re of node.edges) {
          containerOffsets.set(re.id, myAbs);
          rawEdges.push(re);
        }
      }
      if (Array.isArray(node.children)) {
        for (const ch of node.children) {
          collect(ch, myAbs);
        }
      }
    };
    collect(laidOut as unknown as RawElkOutNode, { x: 0, y: 0 });

    const laidNodes = nodes.map((n) => {
      const box = positioned.get(n.id);
      if (!box) return n;
      const isContainer = n.type === 'containerState';
      return {
        ...n,
        position: { x: box.x, y: box.y },
        style:
          isContainer && box.width && box.height
            ? { ...n.style, width: Math.max(280, box.width), height: Math.max(170, box.height) }
            : n.style,
      };
    });

    const elkEdgeMap = new Map(rawEdges.map((re) => [re.id, re]));
    const routedEdges = edges.map((e) => {
      const re = elkEdgeMap.get(e.id);
      if (!re) return e;
      const offset = containerOffsets.get(e.id) ?? { x: 0, y: 0 };

      const elkSections: ElkEdgeSection[] | undefined = re.sections?.map((sec) => ({
        startPoint: { x: sec.startPoint.x + offset.x, y: sec.startPoint.y + offset.y },
        bendPoints: sec.bendPoints?.map((bp) => ({ x: bp.x + offset.x, y: bp.y + offset.y })),
        endPoint: { x: sec.endPoint.x + offset.x, y: sec.endPoint.y + offset.y },
      }));

      const rawLbl = re.labels?.[0];
      const labelPosition: Point2D | undefined =
        rawLbl && typeof rawLbl.x === 'number' && typeof rawLbl.y === 'number'
          ? {
              x: rawLbl.x + offset.x + (rawLbl.width ?? 80) / 2,
              y: rawLbl.y + offset.y + (rawLbl.height ?? 30) / 2,
            }
          : undefined;

      return {
        ...e,
        data: {
          ...e.data!,
          elkSections,
          labelPosition,
        },
      };
    });

    const collisionFreeEdges = resolveLabelCollisions(laidNodes, routedEdges, direction);
    return { nodes: laidNodes, edges: collisionFreeEdges, direction };
  } catch (err) {
    console.warn('ELK fallback to Dagre:', err instanceof Error ? err.message : err);
    const fb = layoutWithDagre(nodes, edges, direction, compact);
    return { ...fb, direction };
  }
}

/**
 * Computes deterministic geometric quality metrics on laid-out React Flow nodes & edges
 * for automated visual acceptance testing (zero node overlaps, label overlaps, or edge intersections).
 */
export function analyzeRenderedLayoutQuality(
  nodes: Node<StateFlowNodeData>[],
  edges: Edge<TransitionFlowEdgeData>[]
): {
  nodeOverlapCount: number;
  labelOverlapCount: number;
  edgeNodeIntersectionCount: number;
  boundingBox: { width: number; height: number };
} {
  const absPos = new Map<string, Point2D>();
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const getAbs = (n: Node<StateFlowNodeData>): Point2D => {
    if (absPos.has(n.id)) return absPos.get(n.id)!;
    const p = n.parentId && nodeById.has(n.parentId) ? getAbs(nodeById.get(n.parentId)!) : { x: 0, y: 0 };
    const res = { x: p.x + n.position.x, y: p.y + n.position.y };
    absPos.set(n.id, res);
    return res;
  };

  const nodeBoxes = nodes.map((n) => {
    const p = getAbs(n);
    const w = (n.measured?.width ?? Number(n.style?.width)) || 220;
    const h = (n.measured?.height ?? Number(n.style?.height ?? n.style?.minHeight)) || 84;
    return { id: n.id, parentId: n.parentId ?? null, isContainer: n.type === 'containerState', box: { x: p.x, y: p.y, width: w, height: h } };
  });

  // Check sibling non-container node overlaps (containers intentionally surround their children)
  let nodeOverlapCount = 0;
  for (let i = 0; i < nodeBoxes.length; i++) {
    for (let j = i + 1; j < nodeBoxes.length; j++) {
      const a = nodeBoxes[i];
      const b = nodeBoxes[j];
      if (a.parentId === b.parentId && boxesOverlap(a.box, b.box, 2)) {
        nodeOverlapCount++;
      }
    }
  }

  // Check label overlaps
  const labelBoxes: LabelBox[] = [];
  for (const e of edges) {
    const lp = e.data?.labelPosition;
    const tr = e.data?.transition;
    if (!lp || !tr) continue;
    const sz = estimateTransitionLabelSize(tr);
    labelBoxes.push({ x: lp.x - sz.width / 2, y: lp.y - sz.height / 2, width: sz.width, height: sz.height });
  }
  let labelOverlapCount = 0;
  for (let i = 0; i < labelBoxes.length; i++) {
    for (let j = i + 1; j < labelBoxes.length; j++) {
      if (boxesOverlap(labelBoxes[i], labelBoxes[j], 2)) labelOverlapCount++;
    }
  }

  // Check orthogonal ELK edge segments against non-endpoint atomic node boxes
  let edgeNodeIntersectionCount = 0;
  const segIntersectsBox = (p1: Point2D, p2: Point2D, box: LabelBox): boolean => {
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    const pad = 2;
    return (
      maxX > box.x + pad &&
      minX < box.x + box.width - pad &&
      maxY > box.y + pad &&
      minY < box.y + box.height - pad
    );
  };

  for (const e of edges) {
    const secs = e.data?.elkSections;
    if (!secs || secs.length === 0) continue;
    for (const sec of secs) {
      const pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
      for (let k = 0; k < pts.length - 1; k++) {
        for (const nb of nodeBoxes) {
          if (nb.isContainer || nb.id === e.source || nb.id === e.target) continue;
          if (segIntersectsBox(pts[k], pts[k + 1], nb.box)) {
            edgeNodeIntersectionCount++;
          }
        }
      }
    }
  }

  let maxX = 0;
  let maxY = 0;
  let minX = Infinity;
  let minY = Infinity;
  for (const nb of nodeBoxes) {
    minX = Math.min(minX, nb.box.x);
    minY = Math.min(minY, nb.box.y);
    maxX = Math.max(maxX, nb.box.x + nb.box.width);
    maxY = Math.max(maxY, nb.box.y + nb.box.height);
  }

  return {
    nodeOverlapCount,
    labelOverlapCount,
    edgeNodeIntersectionCount,
    boundingBox: {
      width: nodeBoxes.length ? Math.round(maxX - minX) : 0,
      height: nodeBoxes.length ? Math.round(maxY - minY) : 0,
    },
  };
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
