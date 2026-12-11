'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type OnNodeDrag,
  type OnNodesChange,
} from '@xyflow/react';
import {
  ChevronDown,
  Code2,
  Crosshair,
  Download,
  FileCode2,
  GitBranch,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Plus,
  Redo2,
  RefreshCw,
  Scan,
  Undo2,
} from 'lucide-react';
import { ContainerStateNode, StateNode, TransitionEdge } from '@/components/diagram/CustomNodes';
import {
  exportCanvasPng,
  exportCanvasSvg,
  exportJsonModel,
  exportMermaidSource,
  exportModelPdf,
  exportScxmlSource,
  exportXStateSource,
} from '@/lib/diagram/exporter';
import {
  buildReactFlowElements,
  layoutWithDagre,
  layoutWithElk,
  resolveLayoutPlan,
  simplifyModelForDisplay,
  type LayoutMode,
  type Point2D,
  type StateFlowNodeData,
  type TransitionFlowEdgeData,
} from '@/lib/diagram/layout';
import { generateMermaidFromModel } from '@/lib/diagram/mermaid';
import type { StateMachineModel, StateNodeType } from '@/lib/schema/canonical';
import type { ValidationSummary } from '@/lib/validator/engine';

const nodeTypes = {
  stateNode: StateNode,
  containerState: ContainerStateNode,
};

const edgeTypes = {
  transitionEdge: TransitionEdge,
};

interface DiagramCanvasProps {
  model: StateMachineModel;
  validation: ValidationSummary | null;
  activeSimStateIds: string[];
  selectedStateId: string | null;
  selectedTransitionId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectState: (stateId: string | null) => void;
  onSelectTransition: (transitionId: string | null) => void;
  onAddState: (type: StateNodeType) => void;
  onConnectTransition: (source: string, target: string) => void;
  onPersistNodePosition: (stateId: string, pos: { x: number; y: number }) => void;
}

function InnerDiagramCanvas(props: DiagramCanvasProps) {
  const {
    model,
    validation,
    activeSimStateIds,
    selectedStateId,
    selectedTransitionId,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onSelectState,
    onSelectTransition,
    onAddState,
    onConnectTransition,
    onPersistNodePosition,
  } = props;

  const { fitView } = useReactFlow();
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const [viewMode, setViewMode] = useState<'graph' | 'mermaid' | 'json'>('graph');
  const [detailMode, setDetailMode] = useState<'simple' | 'detailed'>('simple');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('AUTO');
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [nodes, setNodes] = useState<Node<StateFlowNodeData>[]>([]);
  const [edges, setEdges] = useState<Edge<TransitionFlowEdgeData>[]>([]);
  const [layoutTrigger, setLayoutTrigger] = useState(0);

  const manualPositionsRef = useRef<Map<string, Point2D>>(new Map());
  const prevModelIdRef = useRef<string>(model.id);

  const simpleModel = useMemo(() => simplifyModelForDisplay(model), [model]);
  const displayedModel = useMemo(
    () => (detailMode === 'simple' ? simpleModel : model),
    [detailMode, simpleModel, model]
  );

  const layoutPlan = useMemo(
    () => resolveLayoutPlan(displayedModel, layoutMode),
    [displayedModel, layoutMode]
  );
  const effectiveDirection = layoutPlan.direction;

  const severityMaps = useMemo(() => {
    const stateMap = new Map<string, 'critical' | 'warning' | 'info' | 'unverified_assumption'>();
    const transMap = new Map<string, 'critical' | 'warning' | 'info' | 'unverified_assumption'>();
    const rank = { critical: 4, warning: 3, unverified_assumption: 2, info: 1 };
    for (const iss of validation?.issues ?? []) {
      for (const sid of iss.affectedStateIds) {
        const cur = stateMap.get(sid);
        if (!cur || rank[iss.severity] > rank[cur]) stateMap.set(sid, iss.severity);
      }
      for (const tid of iss.affectedTransitionIds) {
        const cur = transMap.get(tid);
        if (!cur || rank[iss.severity] > rank[cur]) transMap.set(tid, iss.severity);
      }
    }
    return { stateMap, transMap };
  }, [validation]);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  // Reset manual position overrides when switching to a brand-new generated model
  useEffect(() => {
    if (prevModelIdRef.current !== model.id) {
      manualPositionsRef.current.clear();
      prevModelIdRef.current = model.id;
    }
  }, [model.id]);

  // Run ELK orthogonal layout when model topology, detail mode, or layout mode changes
  useEffect(() => {
    let cancelled = false;
    const built = buildReactFlowElements(displayedModel, {
      activeSimStateIds,
      collapsedCompositeIds: collapsedIds,
      stateSeverityMap: severityMaps.stateMap,
      transitionSeverityMap: severityMaps.transMap,
      direction: effectiveDirection,
    });

    const enrichedNodes = built.nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        onToggleCollapse: toggleCollapse,
      },
    }));

    const enrichedEdges = built.edges.map((e) => ({
      ...e,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 17,
        height: 17,
        color: e.data?.transition.isExceptionPath
          ? '#f43f5e'
          : e.data?.semanticRole === 'retry'
            ? '#f59e0b'
            : '#94a3b8',
      },
    }));

    const dagreInit = layoutWithDagre(
      enrichedNodes,
      enrichedEdges,
      effectiveDirection,
      layoutPlan.compact
    );
    setNodes(dagreInit.nodes);
    setEdges(dagreInit.edges);

    layoutWithElk(enrichedNodes, enrichedEdges, {
      mode: layoutMode,
      model: displayedModel,
    }).then((elkResult) => {
      if (cancelled) return;
      const mergedNodes = elkResult.nodes.map((n) => {
        const manualPos = manualPositionsRef.current.get(n.id);
        return manualPos ? { ...n, position: manualPos } : n;
      });
      setNodes(mergedNodes);
      setEdges(elkResult.edges);
      window.requestAnimationFrame(() =>
        fitView({ padding: 0.16, minZoom: 0.25, maxZoom: 1.25, duration: 220 })
      );
    });

    return () => {
      cancelled = true;
    };
  }, [
    displayedModel,
    layoutMode,
    layoutPlan.compact,
    activeSimStateIds,
    collapsedIds,
    severityMaps,
    effectiveDirection,
    layoutTrigger,
    toggleCollapse,
    fitView,
  ]);

  // Apply selection & detail-density props cheaply without triggering ELK re-layout
  const isCompact = detailMode === 'simple';
  const renderedNodes = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        selected: n.id === selectedStateId,
        data: { ...n.data, compactDisplay: isCompact },
      })),
    [nodes, selectedStateId, isCompact]
  );

  const renderedEdges = useMemo(
    () =>
      edges.map((e) => ({
        ...e,
        selected: e.id === selectedTransitionId,
        data: e.data ? { ...e.data, compactDisplay: isCompact } : e.data,
      })),
    [edges, selectedTransitionId, isCompact]
  );

  const handleNodesChange: OnNodesChange<Node<StateFlowNodeData>> = useCallback((changes) => {
    setNodes((nds) => changes.applyTo(nds));
  }, []);

  const handleNodeDragStop: OnNodeDrag<Node<StateFlowNodeData>> = useCallback(
    (_event, node) => {
      manualPositionsRef.current.set(node.id, node.position);
      onPersistNodePosition(node.id, node.position);
    },
    [onPersistNodePosition]
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (conn.source && conn.target) {
        onConnectTransition(conn.source, conn.target);
      }
    },
    [onConnectTransition]
  );

  const toggleFullscreen = async () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      await wrapperRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const mermaidCode = useMemo(
    () => generateMermaidFromModel(model, effectiveDirection),
    [model, effectiveDirection]
  );

  const getViewportNode = () =>
    wrapperRef.current?.querySelector('.react-flow') as HTMLElement | null;

  const runExport = async (kind: 'png' | 'svg' | 'pdf' | 'json' | 'mmd' | 'scxml' | 'xstate') => {
    setExportOpen(false);
    try {
      if (kind === 'json') {
        exportJsonModel(model);
        setExportNotice('Exported Canonical JSON model.');
      } else if (kind === 'mmd') {
        exportMermaidSource(model, effectiveDirection);
        setExportNotice('Exported Mermaid stateDiagram-v2 source.');
      } else if (kind === 'scxml') {
        const res = exportScxmlSource(model);
        setExportNotice(
          res.warnings.length > 0
            ? `Exported SCXML (${res.warnings.length} semantic note(s)).`
            : 'Exported executable W3C SCXML.'
        );
      } else if (kind === 'xstate') {
        exportXStateSource(model);
        setExportNotice('Exported XState v5 TypeScript machine.');
      } else if (kind === 'png') {
        await exportCanvasPng(getViewportNode(), model);
        setExportNotice('Exported PNG snapshot.');
      } else if (kind === 'svg') {
        await exportCanvasSvg(getViewportNode(), model);
        setExportNotice('Exported SVG vector diagram.');
      } else if (kind === 'pdf') {
        await exportModelPdf(getViewportNode(), model);
        setExportNotice('Exported PDF specification report.');
      }
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : 'Export failed');
    }
    setTimeout(() => setExportNotice(null), 4000);
  };

  return (
    <div ref={wrapperRef} className="relative flex h-full min-h-[460px] w-full flex-col bg-[#0b1120] lg:min-h-0">
      {/* Clean Single-Row Canvas Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/90 px-3 py-1.5">
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900/80 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('graph')}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              viewMode === 'graph' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitBranch className="h-3 w-3" /> Graph
          </button>
          <button
            type="button"
            onClick={() => setViewMode('mermaid')}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              viewMode === 'mermaid' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 className="h-3 w-3" /> Mermaid
          </button>
          <button
            type="button"
            onClick={() => setViewMode('json')}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              viewMode === 'json' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileCode2 className="h-3 w-3" /> JSON
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {viewMode === 'graph' && (
            <>
              {/* Compact + Add State Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAddOpen((o) => !o)}
                  className="flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-indigo-500"
                >
                  <Plus className="h-3 w-3" /> Add <ChevronDown className="h-3 w-3 text-slate-400" />
                </button>
                {addOpen && (
                  <div className="absolute left-0 z-50 mt-1 w-36 rounded-lg border border-slate-700 bg-slate-950 p-1 shadow-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setAddOpen(false);
                        onAddState('normal');
                      }}
                      className="w-full rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      + Normal State
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddOpen(false);
                        onAddState('composite');
                      }}
                      className="w-full rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      + Composite
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddOpen(false);
                        onAddState('choice');
                      }}
                      className="w-full rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      + Choice
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>

              <div className="h-4 w-px bg-slate-800" />

              <select
                value={detailMode}
                onChange={(e) => {
                  manualPositionsRef.current.clear();
                  setDetailMode(e.target.value as 'simple' | 'detailed');
                }}
                className="rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                title="Switch between clean Simple View and Full Detail View"
              >
                <option value="simple">Simple ({simpleModel.states.length})</option>
                <option value="detailed">Detailed ({model.states.length})</option>
              </select>

              <select
                value={layoutMode}
                onChange={(e) => {
                  manualPositionsRef.current.clear();
                  setLayoutMode(e.target.value as LayoutMode);
                }}
                className="rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                title="Graph Layout Algorithm & Direction"
              >
                <option value="AUTO">Auto ({layoutPlan.effectiveMode})</option>
                <option value="LR">Left → Right</option>
                <option value="TB">Top → Bottom</option>
                <option value="HIERARCHICAL">Hierarchical</option>
                <option value="COMPACT">Compact</option>
                <option value="RADIAL">Radial</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  manualPositionsRef.current.clear();
                  setLayoutTrigger((n) => n + 1);
                }}
                title="Re-layout Graph"
                className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() =>
                  fitView({ padding: 0.16, minZoom: 0.25, maxZoom: 1.25, duration: 250 })
                }
                title="Fit Diagram to View"
                className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <Scan className="h-3.5 w-3.5" />
              </button>

              {selectedStateId && (
                <button
                  type="button"
                  onClick={() =>
                    fitView({
                      nodes: [{ id: selectedStateId }],
                      padding: 0.45,
                      maxZoom: 1.25,
                      duration: 250,
                    })
                  }
                  title="Focus Selected State"
                  className="rounded-md bg-indigo-950/60 p-1.5 text-indigo-300 hover:bg-indigo-900/70"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMinimap((m) => !m)}
                title="Toggle Minimap"
                className={`rounded-md p-1.5 transition ${
                  showMinimap ? 'bg-slate-800 text-indigo-300' : 'text-slate-400 hover:bg-slate-800'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                title="Toggle Fullscreen"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            </>
          )}

          {/* Export Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((o) => !o)}
              className="flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" /> Export
            </button>
            {exportOpen && (
              <div className="absolute right-0 z-50 mt-1.5 w-60 rounded-lg border border-slate-700 bg-slate-950 p-1.5 shadow-2xl">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Visual Exports
                </div>
                <button
                  type="button"
                  onClick={() => runExport('png')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>PNG Image (2x)</span>
                  <span className="font-mono text-[10px] text-slate-400">.png</span>
                </button>
                <button
                  type="button"
                  onClick={() => runExport('svg')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>SVG Vector</span>
                  <span className="font-mono text-[10px] text-slate-400">.svg</span>
                </button>
                <button
                  type="button"
                  onClick={() => runExport('pdf')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>PDF Engineering Report</span>
                  <span className="font-mono text-[10px] text-slate-400">.pdf</span>
                </button>
                <div className="my-1 border-t border-slate-800" />
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Executable &amp; Source Models
                </div>
                <button
                  type="button"
                  onClick={() => runExport('json')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>Canonical JSON Schema</span>
                  <span className="font-mono text-[10px] text-slate-400">.json</span>
                </button>
                <button
                  type="button"
                  onClick={() => runExport('scxml')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>W3C SCXML Executable</span>
                  <span className="font-mono text-[10px] text-slate-400">.scxml</span>
                </button>
                <button
                  type="button"
                  onClick={() => runExport('xstate')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>XState v5 Machine</span>
                  <span className="font-mono text-[10px] text-slate-400">.ts</span>
                </button>
                <button
                  type="button"
                  onClick={() => runExport('mmd')}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                >
                  <span>Mermaid stateDiagram-v2</span>
                  <span className="font-mono text-[10px] text-slate-400">.mmd</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {exportNotice && (
        <div className="border-b border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 text-xs text-indigo-200">
          {exportNotice}
        </div>
      )}

      {model.modellingType === 'non_state_based' && model.nonStateBasedReasoning ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-lg rounded-xl border border-amber-500/40 bg-slate-900/90 p-6 shadow-xl">
            <h3 className="text-base font-semibold text-amber-300">
              Non-State-Based Problem Detected
            </h3>
            <p className="mt-2 text-sm text-slate-300">{model.nonStateBasedReasoning.reason}</p>
            <div className="mt-4 rounded-lg border border-slate-700 bg-slate-950 p-3 text-xs text-slate-300">
              <span className="font-semibold text-indigo-300">Suggested Alternative: </span>
              {model.nonStateBasedReasoning.suggestedAlternative}
            </div>
          </div>
        </div>
      ) : viewMode === 'graph' ? (
        <div className="relative flex-1">
          <ReactFlow
            nodes={renderedNodes}
            edges={renderedEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={handleNodesChange}
            onNodeDragStop={handleNodeDragStop}
            onConnect={handleConnect}
            onNodeClick={(_, node) => {
              onSelectTransition(null);
              onSelectState(node.id);
            }}
            onEdgeClick={(_, edge) => {
              onSelectState(null);
              onSelectTransition(edge.id);
            }}
            onPaneClick={() => {
              onSelectState(null);
              onSelectTransition(null);
            }}
            fitView
            fitViewOptions={{ padding: 0.16, minZoom: 0.25, maxZoom: 1.25 }}
            minZoom={0.25}
            maxZoom={2.0}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
            <Controls position="bottom-left" showInteractive={false} />
            {showMinimap && (
              <MiniMap
                nodeColor={(n) => {
                  const d = n.data as StateFlowNodeData | undefined;
                  if (d?.isErrorState) return '#f43f5e';
                  if (d?.state?.isFinal) return '#10b981';
                  if (d?.state?.isInitial) return '#6366f1';
                  return '#334155';
                }}
                maskColor="rgba(9, 13, 22, 0.78)"
                style={{
                  backgroundColor: '#0f172a',
                  border: '1px solid #1e293b',
                  width: 120,
                  height: 78,
                }}
              />
            )}
            <Panel position="bottom-center" className="rounded-full border border-slate-800/80 bg-slate-950/85 px-3 py-1 text-[11px] text-slate-400">
              {detailMode === 'simple' && simpleModel.states.length < model.states.length ? (
                <span>
                  Simple View ({simpleModel.states.length}/{model.states.length} states) ·{' '}
                  <button
                    type="button"
                    onClick={() => setDetailMode('detailed')}
                    className="font-medium text-indigo-300 hover:underline"
                  >
                    Show All
                  </button>
                </span>
              ) : (
                <span>
                  {renderedNodes.length} states · {renderedEdges.length} transitions
                </span>
              )}
            </Panel>
          </ReactFlow>
        </div>
      ) : viewMode === 'mermaid' ? (
        <div className="flex-1 overflow-auto p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">
              Synchronized Mermaid stateDiagram-v2 (generated from canonical model)
            </span>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(mermaidCode)}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Copy Mermaid
            </button>
          </div>
          <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
            {mermaidCode}
          </pre>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">
              Canonical State Machine IR (Schema v{model.schemaVersion})
            </span>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(JSON.stringify(model, null, 2))}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Copy JSON
            </button>
          </div>
          <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-sky-300">
            {JSON.stringify(model, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

export function DiagramCanvas(props: DiagramCanvasProps) {
  return (
    <ReactFlowProvider>
      <InnerDiagramCanvas {...props} />
    </ReactFlowProvider>
  );
}
