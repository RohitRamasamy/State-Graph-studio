'use client';

import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  GitCompare,
  HelpCircle,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import type { DiagramVersionRecord } from '@/lib/db/sqlite';
import type { ModelDiffResult } from '@/lib/reasoning/engine';
import type {
  CanonicalState,
  CanonicalTransition,
  StateMachineModel,
  StateNodeType,
} from '@/lib/schema/canonical';
import { getAvailableTransitions, type SimulationSession } from '@/lib/simulator/engine';
import type { ValidationSummary } from '@/lib/validator/engine';

export type RightTabId = 'inspect' | 'validate' | 'reason' | 'simulate';

interface RightPanelProps {
  activeTab: RightTabId;
  onTabChange: (tab: RightTabId) => void;
  model: StateMachineModel;
  validation: ValidationSummary;
  selectedStateId: string | null;
  selectedTransitionId: string | null;
  simulation: SimulationSession;
  savedVersions: DiagramVersionRecord[];
  onSelectState: (id: string | null) => void;
  onSelectTransition: (id: string | null) => void;
  onUpdateState: (id: string, patch: Partial<CanonicalState> & { newId?: string }) => void;
  onDeleteState: (id: string) => void;
  onAddTransition: (params: {
    source: string;
    target: string;
    event: string;
    guard?: string;
    action?: string;
  }) => void;
  onUpdateTransition: (id: string, patch: Partial<CanonicalTransition>) => void;
  onDeleteTransition: (id: string) => void;
  onVerifyAssumption: (assumptionId: string, verified: boolean) => void;
  onStepSimulation: (params: {
    event?: string;
    transitionId?: string;
    contextOverrides?: Record<string, unknown>;
  }) => { fired: boolean; blockedReasons: string[] };
  onUpdateSimContext: (ctx: Record<string, unknown>) => void;
  onResetSimulation: () => void;
  onApplyRegeneratedModel: (nextModel: StateMachineModel) => void;
}

export function RightPanel(props: RightPanelProps) {
  const {
    activeTab,
    onTabChange,
    model,
    validation,
    selectedStateId,
    selectedTransitionId,
    simulation,
    savedVersions,
    onSelectState,
    onSelectTransition,
    onUpdateState,
    onDeleteState,
    onAddTransition,
    onUpdateTransition,
    onDeleteTransition,
    onVerifyAssumption,
    onStepSimulation,
    onUpdateSimContext,
    onResetSimulation,
    onApplyRegeneratedModel,
  } = props;

  const selectedState = model.states.find((s) => s.id === selectedStateId) ?? null;
  const selectedTransition = model.transitions.find((t) => t.id === selectedTransitionId) ?? null;

  // Quick transition creator state
  const [newTarget, setNewTarget] = useState<string>('');
  const [newEvent, setNewEvent] = useState<string>('NEXT');
  const [newGuard, setNewGuard] = useState<string>('');

  // Reasoning state
  const [reasonLoading, setReasonLoading] = useState(false);
  const [reasonTitle, setReasonTitle] = useState<string>('AI Model Intelligence');
  const [reasonOutput, setReasonOutput] = useState<unknown>(null);
  const [askQuestion, setAskQuestion] = useState('');
  const [regenInstruction, setRegenInstruction] = useState('');
  const [compareVersionIdx, setCompareVersionIdx] = useState<number>(0);

  // Simulator feedback state
  const [simFeedback, setSimFeedback] = useState<string | null>(null);

  const runReasonAction = async (
    action: string,
    extra: Record<string, unknown> = {},
    title = 'Reasoning Output'
  ) => {
    setReasonLoading(true);
    setReasonTitle(title);
    try {
      const res = await fetch('/api/reason', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, model, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) {
        setReasonOutput({ error: json.error || 'Reasoning request failed.' });
      } else {
        if (action === 'regenerate_section' && json.result?.model) {
          onApplyRegeneratedModel(json.result.model as StateMachineModel);
        }
        setReasonOutput(json.result);
      }
    } catch (e) {
      setReasonOutput({ error: e instanceof Error ? e.message : 'Network error' });
    } finally {
      setReasonLoading(false);
    }
  };

  const availableTransitions = getAvailableTransitions(model, simulation);

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-slate-800 bg-slate-950/95">
      {/* Tabs Header */}
      <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950">
        {(
          [
            ['inspect', 'Inspect', Sliders],
            ['validate', `Audit (${validation.issues.length})`, ShieldCheck],
            ['reason', 'Reason', Brain],
            ['simulate', 'Simulate', Activity],
          ] as Array<[RightTabId, string, React.ComponentType<{ className?: string }>]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => onTabChange(id)}
            className={`flex items-center justify-center gap-1 border-b-2 px-1 py-2.5 text-[11px] font-medium transition ${
              activeTab === id
                ? 'border-indigo-500 bg-slate-900/70 text-indigo-300'
                : 'border-transparent text-slate-400 hover:bg-slate-900/40 hover:text-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {/* ================= INSPECT TAB ================= */}
        {activeTab === 'inspect' && (
          <div className="space-y-4">
            {selectedState ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-300">
                    State Properties
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteState(selectedState.id)}
                    className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">Display Name</label>
                  <input
                    type="text"
                    value={selectedState.name}
                    onChange={(e) => onUpdateState(selectedState.id, { name: e.target.value })}
                    className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">State Type</label>
                    <select
                      value={selectedState.type}
                      onChange={(e) =>
                        onUpdateState(selectedState.id, {
                          type: e.target.value as StateNodeType,
                          isFinal: e.target.value === 'final' ? true : selectedState.isFinal,
                        })
                      }
                      className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="normal">Normal</option>
                      <option value="initial">Initial Pseudo</option>
                      <option value="final">Final</option>
                      <option value="composite">Composite</option>
                      <option value="parallel">Parallel</option>
                      <option value="choice">Choice</option>
                      <option value="junction">Junction</option>
                      <option value="fork">Fork</option>
                      <option value="join">Join</option>
                      <option value="history_shallow">History (H)</option>
                      <option value="history_deep">Deep History (H*)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Parent Container</label>
                    <select
                      value={selectedState.parentId ?? ''}
                      onChange={(e) =>
                        onUpdateState(selectedState.id, {
                          parentId: e.target.value || null,
                        })
                      }
                      className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">(Top Level)</option>
                      {model.states
                        .filter(
                          (s) =>
                            s.id !== selectedState.id &&
                            (s.type === 'composite' || s.type === 'parallel')
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-1.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={selectedState.isInitial}
                      onChange={(e) =>
                        onUpdateState(selectedState.id, { isInitial: e.target.checked })
                      }
                      className="accent-indigo-500"
                    />
                    Initial State
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={selectedState.isFinal}
                      onChange={(e) =>
                        onUpdateState(selectedState.id, { isFinal: e.target.checked })
                      }
                      className="accent-emerald-500"
                    />
                    Final State
                  </label>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">Description</label>
                  <textarea
                    rows={3}
                    value={selectedState.description}
                    onChange={(e) =>
                      onUpdateState(selectedState.id, { description: e.target.value })
                    }
                    className="w-full rounded border border-slate-800 bg-slate-900 p-2 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Entry Actions (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={selectedState.entryActions.join(', ')}
                    onChange={(e) =>
                      onUpdateState(selectedState.id, {
                        entryActions: e.target.value
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-sky-300"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Exit Actions (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={selectedState.exitActions.join(', ')}
                    onChange={(e) =>
                      onUpdateState(selectedState.id, {
                        exitActions: e.target.value
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-300"
                  />
                </div>

                {/* Quick Add Outgoing Transition (including self-loop!) */}
                <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
                  <div className="text-[11px] font-semibold text-slate-300">
                    Add Outgoing Transition / Self-Loop
                  </div>
                  <select
                    value={newTarget || selectedState.id}
                    onChange={(e) => setNewTarget(e.target.value)}
                    className="w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                  >
                    {model.states.map((s) => (
                      <option key={s.id} value={s.id}>
                        Target: {s.name} ({s.id === selectedState.id ? 'Self-Loop' : s.id})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={newEvent}
                      onChange={(e) => setNewEvent(e.target.value)}
                      placeholder="EVENT"
                      className="rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                    />
                    <input
                      type="text"
                      value={newGuard}
                      onChange={(e) => setNewGuard(e.target.value)}
                      placeholder="Guard (optional)"
                      className="rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[11px] text-amber-300"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddTransition({
                        source: selectedState.id,
                        target: newTarget || selectedState.id,
                        event: newEvent,
                        guard: newGuard,
                      });
                      setNewGuard('');
                    }}
                    className="flex w-full items-center justify-center gap-1 rounded bg-indigo-600 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    <Plus className="h-3 w-3" /> Add Transition
                  </button>
                </div>
              </div>
            ) : selectedTransition ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-300">
                    Transition ({selectedTransition.id})
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteTransition(selectedTransition.id)}
                    className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Source State</label>
                    <select
                      value={selectedTransition.source}
                      onChange={(e) =>
                        onUpdateTransition(selectedTransition.id, { source: e.target.value })
                      }
                      className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                    >
                      {model.states.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Target State</label>
                    <select
                      value={selectedTransition.target}
                      onChange={(e) =>
                        onUpdateTransition(selectedTransition.id, { target: e.target.value })
                      }
                      className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                    >
                      {model.states.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">Triggering Event</label>
                  <input
                    type="text"
                    value={selectedTransition.event}
                    onChange={(e) =>
                      onUpdateTransition(selectedTransition.id, { event: e.target.value })
                    }
                    className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Guard Condition (e.g., retryCount &lt; 3)
                  </label>
                  <input
                    type="text"
                    value={selectedTransition.guard ?? ''}
                    onChange={(e) =>
                      onUpdateTransition(selectedTransition.id, {
                        guard: e.target.value || null,
                      })
                    }
                    className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-amber-300"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">Transition Action</label>
                  <input
                    type="text"
                    value={selectedTransition.action ?? ''}
                    onChange={(e) =>
                      onUpdateTransition(selectedTransition.id, {
                        action: e.target.value || null,
                      })
                    }
                    className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-sky-300"
                  />
                </div>

                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={selectedTransition.isEventless}
                      onChange={(e) =>
                        onUpdateTransition(selectedTransition.id, {
                          isEventless: e.target.checked,
                        })
                      }
                      className="accent-indigo-500"
                    />
                    Eventless (always)
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedTransition.isExceptionPath)}
                      onChange={(e) =>
                        onUpdateTransition(selectedTransition.id, {
                          isExceptionPath: e.target.checked,
                        })
                      }
                      className="accent-rose-500"
                    />
                    Exception Path
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onTabChange('reason');
                    runReasonAction(
                      'explain_transition',
                      { transitionId: selectedTransition.id },
                      `Transition ${selectedTransition.id}`
                    );
                  }}
                  className="w-full rounded-md border border-indigo-500/40 bg-indigo-950/40 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-950/80"
                >
                  Explain This Transition
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs">
                  <div className="font-semibold text-slate-100">{model.name}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                    <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-indigo-300">
                      {model.domain}
                    </span>
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-slate-300">
                      {model.states.length} states · {model.transitions.length} transitions
                    </span>
                  </div>
                  <p className="mt-2.5 text-[11px] text-slate-400">
                    Click any state or arrow on the diagram to edit its name, guard, or actions.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => onTabChange('simulate')}
                      className="flex-1 rounded-lg bg-emerald-600/20 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600/30"
                    >
                      Simulate Flow
                    </button>
                    <button
                      type="button"
                      onClick={() => onTabChange('validate')}
                      className="flex-1 rounded-lg bg-slate-800 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                    >
                      Audit ({validation.metrics.overallQuality.label})
                    </button>
                  </div>
                </div>

                {/* Collapsible Context Variables */}
                <details className="rounded-xl border border-slate-800 bg-slate-900/40">
                  <summary className="cursor-pointer px-3 py-2 text-[11px] font-medium text-slate-300 hover:text-white">
                    Context Variables ({model.contextVariables.length})
                  </summary>
                  <div className="space-y-1.5 border-t border-slate-800 p-2.5">
                    {model.contextVariables.length === 0 ? (
                      <p className="text-[11px] text-slate-500">No context variables declared.</p>
                    ) : (
                      model.contextVariables.map((v) => (
                        <div
                          key={v.name}
                          className="rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between font-mono">
                            <span className="text-amber-300">{v.name}</span>
                            <span className="text-slate-400">
                              {v.type} = {JSON.stringify(v.initialValue)}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400">{v.description}</div>
                        </div>
                      ))
                    )}
                  </div>
                </details>

                {/* Collapsible Assumptions */}
                <details className="rounded-xl border border-slate-800 bg-slate-900/40" open={model.assumptions.some((a) => !a.verified)}>
                  <summary className="cursor-pointer px-3 py-2 text-[11px] font-medium text-slate-300 hover:text-white">
                    Assumptions ({model.assumptions.length})
                  </summary>
                  <div className="space-y-1.5 border-t border-slate-800 p-2.5">
                    {model.assumptions.length === 0 ? (
                      <p className="text-[11px] text-slate-500">No unverified assumptions recorded.</p>
                    ) : (
                      model.assumptions.map((a) => (
                        <div
                          key={a.id}
                          className="rounded border border-slate-800 bg-slate-950/70 p-2 text-[11px]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-slate-200">{a.statement}</span>
                            <button
                              type="button"
                              onClick={() => onVerifyAssumption(a.id, !a.verified)}
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                a.verified
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {a.verified ? 'Confirmed' : 'Verify'}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </details>
              </div>
            )}
          </div>
        )}

        {/* ================= VALIDATE TAB ================= */}
        {activeTab === 'validate' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">Overall Quality Assessment</div>
                  <div className="text-lg font-bold text-slate-100">
                    {validation.metrics.overallQuality.label}
                    {validation.metrics.overallQuality.score !== null && (
                      <span className="ml-2 font-mono text-sm text-indigo-300">
                        ({validation.metrics.overallQuality.score}/100)
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                    !validation.applicable
                      ? 'bg-slate-800 text-slate-300'
                      : validation.valid
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {!validation.applicable
                    ? 'N/A'
                    : validation.valid
                      ? 'Structurally Valid'
                      : 'Critical Errors'}
                </div>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {validation.metrics.overallQuality.summary}
              </p>

              <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded border border-slate-800 bg-slate-950/70 p-2">
                  <div className="text-[10px] text-slate-400">Classification Confidence</div>
                  <div className="font-mono font-semibold text-slate-100">
                    {validation.metrics.classificationConfidence !== null
                      ? `${validation.metrics.classificationConfidence}%`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/70 p-2">
                  <div className="text-[10px] text-slate-400">Model Completeness</div>
                  <div className="font-mono font-semibold text-slate-100">
                    {validation.metrics.modelCompleteness !== null
                      ? `${validation.metrics.modelCompleteness}%`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/70 p-2">
                  <div className="text-[10px] text-slate-400">Structural Validation</div>
                  <div className="font-mono font-semibold text-slate-100">
                    {validation.metrics.structuralValidation !== null
                      ? `${validation.metrics.structuralValidation}%`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/70 p-2">
                  <div className="text-[10px] text-slate-400">Requirement Coverage</div>
                  <div className="font-mono font-semibold text-slate-100">
                    {validation.metrics.requirementCoverage !== null
                      ? `${validation.metrics.requirementCoverage}%`
                      : 'N/A'}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
              <div className="rounded border border-rose-500/30 bg-rose-950/30 p-1.5">
                <div className="font-bold text-rose-300">{validation.counts.critical}</div>
                <div className="text-rose-200/70">Critical</div>
              </div>
              <div className="rounded border border-amber-500/30 bg-amber-950/30 p-1.5">
                <div className="font-bold text-amber-300">{validation.counts.warning}</div>
                <div className="text-amber-200/70">Warnings</div>
              </div>
              <div className="rounded border border-sky-500/30 bg-sky-950/30 p-1.5">
                <div className="font-bold text-sky-300">
                  {validation.counts.unverified_assumption}
                </div>
                <div className="text-sky-200/70">Review</div>
              </div>
              <div className="rounded border border-slate-700 bg-slate-900 p-1.5">
                <div className="font-bold text-slate-300">{validation.counts.info}</div>
                <div className="text-slate-400">Info</div>
              </div>
            </div>

            {validation.issues.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                All 20 structural, reachability, guard, and concurrency checks passed.
              </div>
            ) : (
              <div className="space-y-2">
                {validation.issues.map((iss) => (
                  <button
                    key={iss.id}
                    type="button"
                    onClick={() => {
                      if (iss.affectedStateIds[0]) {
                        onSelectTransition(null);
                        onSelectState(iss.affectedStateIds[0]);
                      } else if (iss.affectedTransitionIds[0]) {
                        onSelectState(null);
                        onSelectTransition(iss.affectedTransitionIds[0]);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-left transition hover:border-slate-600"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        <AlertTriangle
                          className={`h-3.5 w-3.5 ${
                            iss.severity === 'critical'
                              ? 'text-rose-400'
                              : iss.severity === 'warning'
                                ? 'text-amber-400'
                                : iss.severity === 'unverified_assumption'
                                  ? 'text-sky-400'
                                  : 'text-slate-400'
                          }`}
                        />
                        {iss.checkName}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-400">
                        {iss.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-300">{iss.message}</p>
                    {iss.recommendation && (
                      <p className="mt-1 text-[10px] text-indigo-300">
                        Tip: {iss.recommendation}
                      </p>
                    )}
                    {iss.requiresHumanReview && (
                      <span className="mt-1 inline-block rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] text-sky-300">
                        Requires Human Review
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= REASON TAB ================= */}
        {activeTab === 'reason' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => runReasonAction('explain_diagram', {}, 'Diagram Explanation')}
                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200 hover:border-indigo-500"
              >
                Explain Diagram
              </button>
              <button
                type="button"
                onClick={() => runReasonAction('missing_scenarios', {}, 'Missing Scenarios')}
                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200 hover:border-indigo-500"
              >
                Find Missing Scenarios
              </button>
              <button
                type="button"
                onClick={() => runReasonAction('edge_cases', {}, 'Edge-Case Analysis')}
                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200 hover:border-indigo-500"
              >
                Edge-Case Analysis
              </button>
              <button
                type="button"
                onClick={() => runReasonAction('improve', {}, 'Improvement Plan')}
                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200 hover:border-indigo-500"
              >
                Improve Diagram
              </button>
            </div>

            {/* Ask the Diagram */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-indigo-300">
                <HelpCircle className="h-3.5 w-3.5" /> Ask the Diagram (Model-Grounded)
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={askQuestion}
                  onChange={(e) => setAskQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && askQuestion.trim()) {
                      runReasonAction('ask', { question: askQuestion }, `Q: ${askQuestion}`);
                    }
                  }}
                  placeholder="e.g., What happens if payment fails?"
                  className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={!askQuestion.trim()}
                  onClick={() =>
                    runReasonAction('ask', { question: askQuestion }, `Q: ${askQuestion}`)
                  }
                  className="rounded bg-indigo-600 px-2.5 py-1 text-white hover:bg-indigo-500 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[
                  'What happens after three retries?',
                  'Are there any unreachable states?',
                  'Can this system reach cancelled?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setAskQuestion(q);
                      runReasonAction('ask', { question: q }, `Q: ${q}`);
                    }}
                    className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Regenerate Selected Section */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
              <div className="text-[11px] font-semibold text-slate-200">
                Regenerate Selected Section
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                Anchor: {selectedStateId ? `State "${selectedStateId}"` : 'First state (select a node to target)'}
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  type="text"
                  value={regenInstruction}
                  onChange={(e) => setRegenInstruction(e.target.value)}
                  placeholder="e.g., Add manual fraud review before shipping"
                  className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={!regenInstruction.trim()}
                  onClick={() =>
                    runReasonAction(
                      'regenerate_section',
                      {
                        selectedStateIds: selectedStateId ? [selectedStateId] : [],
                        instruction: regenInstruction,
                      },
                      'Section Regenerated'
                    )
                  }
                  className="rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  Apply
                </button>
              </div>
            </div>

            {/* Compare Versions */}
            {savedVersions.length > 0 && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                  <GitCompare className="h-3.5 w-3.5" /> Compare with Saved Version
                </div>
                <div className="flex gap-1.5">
                  <select
                    value={compareVersionIdx}
                    onChange={(e) => setCompareVersionIdx(Number(e.target.value))}
                    className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                  >
                    {savedVersions.map((v, idx) => (
                      <option key={v.id} value={idx}>
                        v{v.version} — {v.summary}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const targetVer = savedVersions[compareVersionIdx];
                      if (targetVer) {
                        runReasonAction(
                          'compare_versions',
                          { compareWithModel: targetVer.model },
                          `Version Diff vs v${targetVer.version}`
                        );
                      }
                    }}
                    className="rounded bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    Diff
                  </button>
                </div>
              </div>
            )}

            {/* Output Card */}
            {(reasonLoading || reasonOutput !== null) && (
              <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs">
                <div className="mb-2 font-semibold text-indigo-300">{reasonTitle}</div>
                {reasonLoading ? (
                  <div className="text-slate-400">Analyzing canonical model...</div>
                ) : (
                  <ReasonOutputRenderer output={reasonOutput} />
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= SIMULATE TAB ================= */}
        {activeTab === 'simulate' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-200">
                Active Configuration (Step {simulation.stepCount})
              </div>
              <button
                type="button"
                onClick={() => {
                  onResetSimulation();
                  setSimFeedback(null);
                }}
                className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5">
              {simulation.activeStateIds.map((sid) => {
                const st = model.states.find((s) => s.id === sid);
                return (
                  <span
                    key={sid}
                    className="rounded-md bg-emerald-500/20 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-300"
                  >
                    {st?.name ?? sid} ({sid})
                  </span>
                );
              })}
              {simulation.isTerminated && (
                <span className="ml-auto rounded bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-300">
                  TERMINATED
                </span>
              )}
            </div>

            {/* Context Variables */}
            {Object.keys(simulation.context).length > 0 && (
              <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                <div className="text-[11px] font-semibold text-slate-300">
                  Runtime Context Variables
                </div>
                {Object.entries(simulation.context).map(([key, val]) => (
                  <div key={key} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-amber-300">{key}</span>
                    {typeof val === 'boolean' ? (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSimContext({ ...simulation.context, [key]: !val })
                        }
                        className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                          val
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {String(val)} (toggle)
                      </button>
                    ) : typeof val === 'number' ? (
                      <input
                        type="number"
                        value={val}
                        onChange={(e) =>
                          onUpdateSimContext({
                            ...simulation.context,
                            [key]: Number(e.target.value),
                          })
                        }
                        className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-right font-mono text-xs text-slate-100"
                      />
                    ) : (
                      <input
                        type="text"
                        value={String(val ?? '')}
                        onChange={(e) =>
                          onUpdateSimContext({
                            ...simulation.context,
                            [key]: e.target.value,
                          })
                        }
                        className="w-32 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-100"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {simFeedback && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-2 text-[11px] text-rose-200">
                {simFeedback}
              </div>
            )}

            {/* Available Events / Transitions */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Outgoing Transitions ({availableTransitions.length})
              </div>
              {availableTransitions.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  No outgoing transitions available from current state configuration.
                </p>
              ) : (
                availableTransitions.map(({ transition, enabled, blockedReason }) => (
                  <div
                    key={transition.id}
                    className={`rounded-lg border p-2 text-[11px] ${
                      enabled
                        ? 'border-slate-700 bg-slate-900'
                        : 'border-slate-800/80 bg-slate-950/70 opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-100">
                          {transition.event || '(eventless)'}
                        </span>
                        <span className="ml-1.5 text-slate-400">
                          → {transition.target}
                        </span>
                      </div>
                      {enabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            const res = onStepSimulation({ transitionId: transition.id });
                            setSimFeedback(
                              res.fired ? null : res.blockedReasons.join(' | ')
                            );
                          }}
                          className="flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500"
                        >
                          <Play className="h-2.5 w-2.5" /> Fire
                        </button>
                      ) : (
                        <span className="flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">
                          <Lock className="h-2.5 w-2.5" /> Blocked
                        </span>
                      )}
                    </div>
                    {transition.guard && (
                      <div className="mt-1 font-mono text-[10px] text-amber-300">
                        Guard: [{transition.guard}]
                      </div>
                    )}
                    {blockedReason && (
                      <div className="mt-1 text-[10px] text-rose-300">{blockedReason}</div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Execution Trace */}
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Execution Trace
              </div>
              <div className="space-y-1.5">
                {[...simulation.logs].reverse().map((log) => (
                  <div
                    key={log.step}
                    className="rounded border border-slate-800 bg-slate-900/60 p-2 text-[10px]"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-200">
                      <span>
                        #{log.step} {log.event}
                      </span>
                      <span className="font-mono text-emerald-300">
                        {log.toStates.join(', ')}
                      </span>
                    </div>
                    {log.actionsExecuted.length > 0 && (
                      <div className="mt-0.5 font-mono text-sky-300">
                        Actions: {log.actionsExecuted.join('; ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function ReasonOutputRenderer({ output }: { output: unknown }) {
  if (typeof output === 'string') {
    return <p className="whitespace-pre-wrap text-slate-200">{output}</p>;
  }
  if (!output || typeof output !== 'object') {
    return <pre className="text-slate-300">{String(output)}</pre>;
  }
  const obj = output as Record<string, unknown>;
  if ('error' in obj) {
    return <p className="text-rose-300">{String(obj.error)}</p>;
  }
  if ('answer' in obj) {
    return (
      <div className="space-y-1.5">
        <p className="whitespace-pre-wrap text-slate-100">{String(obj.answer)}</p>
      </div>
    );
  }
  if ('overview' in obj) {
    const flow = (obj.lifecycleFlow as string[]) ?? [];
    const terms = (obj.terminalOutcomes as string[]) ?? [];
    return (
      <div className="space-y-2 text-[11px] text-slate-200">
        <p>{String(obj.overview)}</p>
        {flow.length > 0 && (
          <ul className="list-disc space-y-1 pl-4 text-slate-300">
            {flow.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        )}
        {terms.length > 0 && (
          <div className="border-t border-slate-800 pt-1.5 text-emerald-300">
            Terminal outcomes: {terms.join(' | ')}
          </div>
        )}
      </div>
    );
  }
  if ('summary' in obj && 'addedStates' in obj) {
    const diff = output as ModelDiffResult;
    return (
      <div className="space-y-1.5 text-[11px] text-slate-200">
        <p className="font-semibold text-indigo-300">{diff.summary}</p>
        <pre className="overflow-auto rounded bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
          {JSON.stringify(diff, null, 2)}
        </pre>
      </div>
    );
  }
  if (Array.isArray(output)) {
    return (
      <div className="space-y-1.5">
        {output.map((item, idx) => (
          <div key={idx} className="rounded border border-slate-800 bg-slate-950 p-2 text-[11px]">
            <pre className="whitespace-pre-wrap font-sans text-slate-200">
              {typeof item === 'string' ? item : JSON.stringify(item, null, 2)}
            </pre>
          </div>
        ))}
      </div>
    );
  }
  return (
    <pre className="overflow-auto whitespace-pre-wrap font-mono text-[10px] text-slate-300">
      {JSON.stringify(output, null, 2)}
    </pre>
  );
}
