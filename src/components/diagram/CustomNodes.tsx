'use client';

import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  Position,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleDot, GitFork, Layers } from 'lucide-react';
import type { StateFlowNodeData, TransitionFlowEdgeData } from '@/lib/diagram/layout';

function severityRing(sev?: 'critical' | 'warning' | 'info' | 'unverified_assumption' | null): string {
  if (sev === 'critical') return 'ring-2 ring-rose-500/80 border-rose-500';
  if (sev === 'warning') return 'ring-2 ring-amber-400/70 border-amber-400';
  if (sev === 'unverified_assumption') return 'ring-1 ring-sky-400/70 border-sky-500/70';
  return '';
}

export function StateNode({ data, selected }: NodeProps) {
  const nodeData = data as StateFlowNodeData;
  const st = nodeData.state;
  const isActive = Boolean(nodeData.isActiveInSim);
  const sevClass = severityRing(nodeData.validationSeverity);

  if (st.type === 'initial') {
    return (
      <div
        className={`relative flex h-11 w-11 items-center justify-center rounded-full border-2 bg-indigo-500/20 ${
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
      <div className="relative flex h-16 w-16 items-center justify-center" title={`${st.name} (${st.type})`}>
        <div
          className={`h-11 w-11 rotate-45 rounded-sm border-2 bg-slate-900 shadow-lg ${
            selected ? 'border-indigo-400 ring-2 ring-indigo-400/40' : 'border-amber-400/80'
          } ${isActive ? 'border-emerald-400 bg-emerald-950/60' : ''}`}
        />
        <span className="pointer-events-none absolute text-[10px] font-semibold text-amber-200">
          {st.type === 'choice' ? '◇' : '●'}
        </span>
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
        className={`relative flex h-5 w-28 items-center justify-center rounded-sm border bg-slate-200 text-[9px] font-bold uppercase tracking-wider text-slate-900 ${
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

  const baseBorder = isActive
    ? 'border-emerald-400 ring-4 ring-emerald-500/25 shadow-emerald-950/60'
    : selected
      ? 'border-indigo-400 ring-2 ring-indigo-500/35'
      : st.isFinal
        ? 'border-emerald-500/70'
        : st.isInitial
          ? 'border-indigo-500/80'
          : 'border-slate-700';

  return (
    <div
      className={`group relative rounded-xl border bg-slate-900/95 px-3.5 py-2.5 shadow-xl transition-all ${baseBorder} ${sevClass}`}
      style={{ minWidth: 190, maxWidth: 270 }}
    >
      <Handle type="target" position={Position.Top} id="top" className="!h-2.5 !w-2.5 !border-slate-900 !bg-slate-400 group-hover:!bg-indigo-400" />
      <Handle type="target" position={Position.Left} id="left" className="!h-2.5 !w-2.5 !border-slate-900 !bg-slate-400 group-hover:!bg-indigo-400" />
      <Handle type="source" position={Position.Right} id="right" className="!h-2.5 !w-2.5 !border-slate-900 !bg-indigo-400" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!h-2.5 !w-2.5 !border-slate-900 !bg-indigo-400" />

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {st.isInitial && (
              <span
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300"
                title="Initial State"
              >
                <CircleDot className="h-3 w-3" />
              </span>
            )}
            {st.isFinal && (
              <span
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-emerald-400 bg-emerald-500/20 text-emerald-300"
                title="Final Terminal State"
              >
                <CheckCircle2 className="h-2.5 w-2.5" />
              </span>
            )}
            <span className="truncate text-xs font-semibold text-slate-100">{st.name}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
            <span className="truncate">{st.id}</span>
            {st.metadata?.isDraftUnresolved && (
              <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] text-amber-300">
                UNRESOLVED
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          {isActive && (
            <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300">
              Active
            </span>
          )}
          {nodeData.validationSeverity === 'critical' && (
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
          )}
          {nodeData.validationSeverity === 'warning' && (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
          )}
          {nodeData.isCollapsed && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300">
              +{nodeData.childCount} nested
            </span>
          )}
        </div>
      </div>

      {(st.entryActions.length > 0 || st.exitActions.length > 0) && (
        <div className="mt-2 space-y-0.5 border-t border-slate-800 pt-1.5 font-mono text-[10px] text-slate-300">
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
              ? 'border-violet-500/60 bg-violet-950/10'
              : 'border-slate-600/80 bg-slate-900/40'
      }`}
    >
      <Handle type="target" position={Position.Top} id="top" className="!h-2.5 !w-2.5 !bg-slate-400" />
      <Handle type="target" position={Position.Left} id="left" className="!h-2.5 !w-2.5 !bg-slate-400" />
      <Handle type="source" position={Position.Right} id="right" className="!h-2.5 !w-2.5 !bg-indigo-400" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!h-2.5 !w-2.5 !bg-indigo-400" />

      <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/80 px-3 py-1.5 rounded-t-xl">
        <div className="flex items-center gap-2">
          {isParallel ? (
            <GitFork className="h-3.5 w-3.5 text-violet-400" />
          ) : (
            <Layers className="h-3.5 w-3.5 text-sky-400" />
          )}
          <span className="text-xs font-semibold text-slate-100">{st.name}</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-400">
            {isParallel ? 'Parallel' : 'Composite'}
          </span>
        </div>
        {typeof nodeData.onToggleCollapse === 'function' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              nodeData.onToggleCollapse?.(st.id);
            }}
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title="Collapse / Expand Substates"
          >
            {nodeData.isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            {nodeData.childCount ?? 0}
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
  const edgeData = data as TransitionFlowEdgeData | undefined;
  const tr = edgeData?.transition;
  const isSelfLoop = Boolean(edgeData?.isSelfLoop);

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;

  if (isSelfLoop) {
    const r = 46;
    edgePath = `M ${sourceX} ${sourceY - 10} C ${sourceX + r} ${sourceY - 75}, ${targetX - r} ${targetY - 75}, ${targetX} ${targetY - 10}`;
    labelX = (sourceX + targetX) / 2;
    labelY = sourceY - 62;
  } else {
    const [path, lx, ly] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.25,
    });
    edgePath = path;
    labelX = lx;
    labelY = ly;
  }

  const isException = Boolean(tr?.isExceptionPath);
  const isActive = Boolean(edgeData?.isActiveInSim);
  const stroke = selected
    ? '#818cf8'
    : isActive
      ? '#34d399'
      : isException
        ? '#f43f5e'
        : '#64748b';

  const eventText = tr?.afterMs
    ? `after ${Math.round(tr.afterMs / 1000)}s`
    : tr?.isEventless
      ? '(always)'
      : tr?.event || '';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: selected ? 2.6 : isActive ? 2.4 : 1.7,
          strokeDasharray: tr?.isEventless ? '5 4' : undefined,
        }}
      />
      {(eventText || tr?.guard || tr?.action) && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={`nodrag nopan max-w-[230px] cursor-pointer rounded-md border px-2 py-0.5 text-[10px] shadow-md backdrop-blur-sm transition-colors ${
              selected
                ? 'border-indigo-400 bg-indigo-950/95 text-indigo-100'
                : isException
                  ? 'border-rose-500/60 bg-slate-950/90 text-rose-200'
                  : isActive
                    ? 'border-emerald-400/70 bg-emerald-950/90 text-emerald-200'
                    : 'border-slate-700 bg-slate-950/90 text-slate-200 hover:border-slate-500'
            }`}
            title={`${eventText}${tr?.guard ? ` [${tr.guard}]` : ''}${tr?.action ? ` / ${tr.action}` : ''}`}
          >
            <div className="truncate font-semibold">{eventText}</div>
            {tr?.guard && (
              <div className="truncate font-mono text-[9px] text-amber-300">[{tr.guard}]</div>
            )}
            {tr?.action && (
              <div className="truncate font-mono text-[9px] text-sky-300">/ {tr.action}</div>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
