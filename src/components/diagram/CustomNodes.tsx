'use client';

import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  Position,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  GitFork,
  Layers,
} from 'lucide-react';
import type {
  ElkEdgeSection,
  Point2D,
  StateFlowNodeData,
  TransitionFlowEdgeData,
} from '@/lib/diagram/layout';

function severityRing(sev?: 'critical' | 'warning' | 'info' | 'unverified_assumption' | null): string {
  if (sev === 'critical') return 'ring-2 ring-rose-500/80';
  if (sev === 'warning') return 'ring-2 ring-amber-400/70';
  if (sev === 'unverified_assumption') return 'ring-1 ring-sky-400/70';
  return '';
}

/** Converts ELK orthogonal polyline sections into a crisp SVG path with 8px rounded corners. */
function buildRoundedOrthogonalPath(sections: ElkEdgeSection[], radius = 8): { path: string; mid: Point2D } {
  const sec = sections[0];
  const pts: Point2D[] = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
  if (pts.length < 2) {
    return { path: '', mid: sec.startPoint };
  }

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1 || len2 < 1) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;

  // Midpoint along polyline segments
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLens.push(l);
    totalLen += l;
  }
  let target = totalLen / 2;
  let mid: Point2D = pts[0];
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const ratio = segLens[i] > 0 ? target / segLens[i] : 0.5;
      mid = {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * ratio,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * ratio,
      };
      break;
    }
    target -= segLens[i];
  }

  return { path: d, mid };
}

export function StateNode({ data, selected }: NodeProps) {
  const nodeData = data as StateFlowNodeData & { compactDisplay?: boolean };
  const st = nodeData.state;
  const isActive = Boolean(nodeData.isActiveInSim);
  const isError = Boolean(nodeData.isErrorState);
  const compactDisplay = Boolean(nodeData.compactDisplay);
  const sevClass = severityRing(nodeData.validationSeverity);

  if (st.type === 'initial') {
    return (
      <div
        className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 bg-indigo-500/20 shadow-lg ${
          selected ? 'border-indigo-300 ring-2 ring-indigo-400/50' : 'border-indigo-400'
        } ${isActive ? 'ring-4 ring-emerald-400/70' : ''}`}
        title={`${st.name} (Initial Pseudostate)`}
      >
        <div className="h-5 w-5 rounded-full bg-indigo-400" />
        <Handle type="source" position={Position.Right} id="right" className="!h-2.5 !w-2.5 !bg-indigo-400" />
        <Handle type="source" position={Position.Bottom} id="bottom" className="!h-2.5 !w-2.5 !bg-indigo-400" />
      </div>
    );
  }

  if (st.type === 'choice' || st.type === 'junction') {
    return (
      <div
        className="relative flex h-[76px] w-[76px] items-center justify-center"
        title={`${st.name} (${st.type})`}
      >
        <div
          className={`h-12 w-12 rotate-45 rounded-md border-2 bg-slate-900 shadow-lg ${
            selected ? 'border-indigo-400 ring-2 ring-indigo-400/40' : 'border-amber-400/85'
          } ${isActive ? 'border-emerald-400 bg-emerald-950/60' : ''}`}
        />
        <div className="pointer-events-none absolute flex flex-col items-center">
          <span className="text-[11px] font-bold text-amber-200">
            {st.type === 'choice' ? '◇' : '●'}
          </span>
          <span className="max-w-[54px] truncate text-[9px] font-medium text-amber-200/90">
            {st.name}
          </span>
        </div>
        <Handle type="target" position={Position.Top} id="top" className="!h-2.5 !w-2.5 !bg-amber-400" />
        <Handle type="target" position={Position.Left} id="left" className="!h-2.5 !w-2.5 !bg-amber-400" />
        <Handle type="source" position={Position.Right} id="right" className="!h-2.5 !w-2.5 !bg-amber-400" />
        <Handle type="source" position={Position.Bottom} id="bottom" className="!h-2.5 !w-2.5 !bg-amber-400" />
      </div>
    );
  }

  if (st.type === 'fork' || st.type === 'join') {
    return (
      <div
        className={`relative flex h-6 w-32 items-center justify-center rounded border bg-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-900 ${
          selected ? 'ring-2 ring-indigo-400' : ''
        }`}
        title={`${st.name} (${st.type})`}
      >
        {st.type}
        <Handle type="target" position={Position.Top} id="top" className="!h-2 !w-2 !bg-indigo-500" />
        <Handle type="source" position={Position.Bottom} id="bottom" className="!h-2 !w-2 !bg-indigo-500" />
      </div>
    );
  }

  if (st.type === 'history_shallow' || st.type === 'history_deep') {
    return (
      <div
        className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 bg-slate-900 font-mono text-xs font-bold text-sky-300 ${
          selected ? 'border-indigo-400' : 'border-sky-400'
        }`}
        title={`${st.name} (${st.type})`}
      >
        {st.type === 'history_deep' ? 'H*' : 'H'}
        <Handle type="target" position={Position.Left} id="left" className="!h-2 !w-2 !bg-sky-400" />
        <Handle type="source" position={Position.Right} id="right" className="!h-2 !w-2 !bg-sky-400" />
      </div>
    );
  }

  const cardSurface = isActive
    ? 'border-emerald-400 bg-emerald-950/25 ring-4 ring-emerald-500/20 shadow-emerald-950/60'
    : selected
      ? 'border-indigo-400 bg-slate-900 ring-2 ring-indigo-500/35'
      : isError
        ? 'border-rose-500/75 bg-rose-950/20'
        : st.isFinal
          ? 'border-2 border-emerald-500/80 bg-emerald-950/15 ring-1 ring-inset ring-emerald-400/25'
          : st.isInitial
            ? 'border-slate-700 border-l-4 border-l-indigo-500 bg-slate-900'
            : 'border-slate-700/90 bg-slate-900/95';

  return (
    <div
      className={`group relative rounded-xl border px-4 py-3 shadow-xl transition-all ${cardSurface} ${sevClass}`}
      style={{ minWidth: 185, maxWidth: 250 }}
    >
      {/* Top/Left Targets + Right/Bottom Sources + Dedicated Top-Right Self-Loop Source */}
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        style={{ left: '35%' }}
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-slate-400 group-hover:!bg-indigo-400"
      />
      <Handle
        type="source"
        position={Position.Top}
        id="top-src"
        style={{ left: '68%' }}
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-amber-400 opacity-0 group-hover:opacity-100"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left"
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-slate-400 group-hover:!bg-indigo-400"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-indigo-400"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom"
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-indigo-400"
      />

      {/* Header Row: Type Indicator + Readable State Title + Status Pill */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {st.isInitial && (
              <span
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300"
                title="Initial State"
              >
                <CircleDot className="h-3.5 w-3.5" />
              </span>
            )}
            {st.isFinal && !isError && (
              <span
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-emerald-400 bg-emerald-500/20 text-emerald-300"
                title="Final Terminal State"
              >
                <CheckCircle2 className="h-3 w-3" />
              </span>
            )}
            {isError && (
              <span
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-300"
                title="Error / Alert / Exception State"
              >
                <AlertOctagon className="h-3.5 w-3.5" />
              </span>
            )}
            <span className="truncate text-[13.5px] font-semibold leading-tight text-slate-100">
              {st.name}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {st.isInitial && (
              <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-indigo-300">
                Initial
              </span>
            )}
            {st.isFinal && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide ${
                  isError
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                Final
              </span>
            )}
            {!st.isFinal && isError && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-rose-300">
                Alert
              </span>
            )}
            {st.metadata?.isDraftUnresolved && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                ASSUMED
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          {isActive && (
            <span className="rounded-full bg-emerald-500/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
              Active
            </span>
          )}
          {nodeData.validationSeverity === 'critical' && (
            <AlertTriangle className="h-4 w-4 text-rose-400" />
          )}
          {nodeData.validationSeverity === 'warning' && (
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          )}
          {nodeData.isCollapsed && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
              +{nodeData.childCount} hidden
            </span>
          )}
        </div>
      </div>

      {/* Optional Short Description (hidden in Simple View unless selected) */}
      {(!compactDisplay || selected) && st.description && (
        <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-snug text-slate-400">
          {st.description}
        </p>
      )}

      {/* Entry / Exit Actions (hidden in Simple View unless selected) */}
      {(!compactDisplay || selected) && (st.entryActions.length > 0 || st.exitActions.length > 0) && (
        <div className="mt-2 space-y-0.5 border-t border-slate-800/90 pt-1.5 font-mono text-[10.5px]">
          {st.entryActions.slice(0, 2).map((act, i) => (
            <div key={i} className="truncate text-sky-300/90">
              entry / {act}
            </div>
          ))}
          {st.exitActions.slice(0, 2).map((act, i) => (
            <div key={i} className="truncate text-slate-400">
              exit / {act}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ContainerStateNode({ data, selected }: NodeProps) {
  const nodeData = data as StateFlowNodeData & { onToggleCollapse?: (id: string) => void };
  const st = nodeData.state;
  const isParallel = st.type === 'parallel';
  const isActive = Boolean(nodeData.isActiveInSim);

  return (
    <div
      className={`h-full w-full rounded-xl border-2 border-dashed transition-colors ${
        isActive
          ? 'border-emerald-400/80 bg-emerald-950/10'
          : selected
            ? 'border-indigo-400 bg-indigo-950/10'
            : isParallel
              ? 'border-violet-500/65 bg-violet-950/10'
              : 'border-sky-600/55 bg-slate-900/35'
      }`}
    >
      <Handle type="target" position={Position.Top} id="top" className="!h-2.5 !w-2.5 !bg-slate-400" />
      <Handle type="target" position={Position.Left} id="left" className="!h-2.5 !w-2.5 !bg-slate-400" />
      <Handle type="source" position={Position.Right} id="right" className="!h-2.5 !w-2.5 !bg-indigo-400" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!h-2.5 !w-2.5 !bg-indigo-400" />

      <div className="flex items-center justify-between rounded-t-[10px] border-b border-slate-800/90 bg-slate-900/90 px-3.5 py-2">
        <div className="flex items-center gap-2">
          {isParallel ? (
            <GitFork className="h-4 w-4 text-violet-400" />
          ) : (
            <Layers className="h-4 w-4 text-sky-400" />
          )}
          <span className="text-[13px] font-semibold text-slate-100">{st.name}</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
              isParallel
                ? 'bg-violet-500/20 text-violet-300'
                : 'bg-sky-500/20 text-sky-300'
            }`}
          >
            {isParallel ? 'Parallel Regions' : 'Composite'}
          </span>
        </div>
        {typeof nodeData.onToggleCollapse === 'function' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              nodeData.onToggleCollapse?.(st.id);
            }}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-700 hover:text-white"
            title="Collapse / Expand Substates"
          >
            {nodeData.isCollapsed ? (
              <>
                <ChevronRight className="h-3 w-3" /> +{nodeData.childCount ?? 0}
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3" /> {nodeData.childCount ?? 0}
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export function TransitionEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
  markerEnd,
}: EdgeProps) {
  const edgeData = data as (TransitionFlowEdgeData & { compactDisplay?: boolean }) | undefined;
  const tr = edgeData?.transition;
  const isSelfLoop = Boolean(edgeData?.isSelfLoop);
  const compactDisplay = Boolean(edgeData?.compactDisplay);
  const role = edgeData?.semanticRole ?? 'main';

  let edgePath = '';
  let labelX = edgeData?.labelPosition?.x ?? (sourceX + targetX) / 2;
  let labelY = edgeData?.labelPosition?.y ?? (sourceY + targetY) / 2;

  if (isSelfLoop) {
    // Clean arc above the top edge of the node (exiting top-right, entering top-left)
    const idx = edgeData?.parallelIndex ?? 0;
    const arcHeight = 56 + idx * 28;
    const spread = 32;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX + spread} ${sourceY - arcHeight}, ${targetX - spread} ${targetY - arcHeight}, ${targetX} ${targetY}`;
    if (!edgeData?.labelPosition) {
      labelX = (sourceX + targetX) / 2;
      labelY = Math.min(sourceY, targetY) - arcHeight + 6;
    }
  } else if (edgeData?.elkSections && edgeData.elkSections.length > 0) {
    const ortho = buildRoundedOrthogonalPath(edgeData.elkSections, 10);
    edgePath = ortho.path;
    if (!edgeData?.labelPosition) {
      labelX = ortho.mid.x;
      labelY = ortho.mid.y;
    }
  } else {
    const pIdx = edgeData?.parallelIndex ?? 0;
    const pTot = edgeData?.parallelTotal ?? 1;
    const offset = pTot > 1 ? 24 + pIdx * 22 : 20;
    const [path, lx, ly] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 10,
      offset,
    });
    edgePath = path;
    if (!edgeData?.labelPosition) {
      labelX = lx;
      labelY = ly;
    }
  }

  const isException = Boolean(tr?.isExceptionPath) || role === 'exception';
  const isRetry = role === 'retry';
  const isActive = Boolean(edgeData?.isActiveInSim);

  const stroke = selected
    ? '#818cf8'
    : isActive
      ? '#34d399'
      : isException
        ? '#f43f5e'
        : isRetry
          ? '#f59e0b'
          : '#64748b';

  const eventText = tr?.afterMs
    ? `after ${Math.round(tr.afterMs / 1000)}s`
    : tr?.isEventless
      ? '(always)'
      : tr?.event || '';

  const actionText = tr?.action ?? '';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: selected ? 2.8 : isActive ? 2.5 : 1.9,
          strokeDasharray: tr?.isEventless ? '5 4' : isRetry ? '7 3' : undefined,
        }}
      />
      {(eventText || tr?.guard || actionText) && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={`nodrag nopan cursor-pointer rounded-lg border px-2.5 py-1.5 text-center shadow-lg backdrop-blur-md transition-all ${
              selected
                ? 'z-30 max-w-[280px] border-indigo-400 bg-indigo-950/95 text-indigo-100 ring-2 ring-indigo-500/35'
                : isException
                  ? 'max-w-[210px] border-rose-500/55 bg-slate-950/95 text-rose-200 hover:border-rose-400'
                  : isRetry
                    ? 'max-w-[210px] border-amber-500/55 bg-slate-950/95 text-amber-200 hover:border-amber-400'
                    : isActive
                      ? 'max-w-[210px] border-emerald-400/70 bg-emerald-950/95 text-emerald-100'
                      : 'max-w-[210px] border-slate-700/90 bg-slate-950/95 text-slate-100 hover:border-slate-500'
            }`}
            title={`${eventText}${tr?.guard ? `\n[${tr.guard}]` : ''}${actionText ? `\n/ ${actionText}` : ''}`}
          >
            {eventText && (
              <div className="break-words text-[11px] font-semibold leading-tight tracking-tight">
                {eventText}
              </div>
            )}
            {tr?.guard && (
              <div className="mt-0.5 break-words font-mono text-[10.5px] leading-tight text-amber-300">
                [{tr.guard}]
              </div>
            )}
            {(!compactDisplay || selected) && actionText && (
              <div
                className={`mt-0.5 font-mono text-[10.5px] leading-tight text-sky-300 ${
                  selected ? 'whitespace-normal break-words' : 'truncate'
                }`}
              >
                / {actionText}
              </div>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
