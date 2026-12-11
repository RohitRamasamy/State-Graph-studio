'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Cpu,
  LayoutDashboard,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Save,
  Settings,
  Workflow,
} from 'lucide-react';
import { BenchmarkView } from '@/components/dashboard/BenchmarkView';
import { DashboardView } from '@/components/dashboard/DashboardView';
import { SettingsModal, type ProviderStatusPayload } from '@/components/dashboard/SettingsModal';
import { DiagramCanvas } from '@/components/diagram/DiagramCanvas';
import { LeftPanel, QUICK_EXAMPLES, type ChatTurn } from '@/components/workspace/LeftPanel';
import { RightPanel, type RightTabId } from '@/components/workspace/RightPanel';
import type {
  ClarificationInput,
  EditableAssumptionInput,
} from '@/lib/ai/semantic-analyzer';
import type { DiagramRecord, DiagramVersionRecord, ProjectRecord } from '@/lib/db/sqlite';
import {
  addStateToModel,
  addTransitionToModel,
  deleteStateFromModel,
  deleteTransitionFromModel,
  updateStateInModel,
  updateTransitionInModel,
} from '@/lib/diagram/layout';
import {
  createEmptyModel,
  type CanonicalState,
  type CanonicalTransition,
  type StateMachineModel,
  type StateNodeType,
} from '@/lib/schema/canonical';
import {
  createSimulationSession,
  stepSimulation,
  type SimulationSession,
} from '@/lib/simulator/engine';
import { validateStateMachineModel } from '@/lib/validator/engine';

type AppView = 'dashboard' | 'workspace' | 'benchmark';

export default function HomePage() {
  const [view, setView] = useState<AppView>('workspace');
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [diagrams, setDiagrams] = useState<DiagramRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Active workspace model + Undo/Redo stack
  const [model, setModel] = useState<StateMachineModel>(() =>
    createEmptyModel({
      name: QUICK_EXAMPLES[0].label,
      problemDescription: QUICK_EXAMPLES[0].prompt,
    })
  );
  const [past, setPast] = useState<StateMachineModel[]>([]);
  const [future, setFuture] = useState<StateMachineModel[]>([]);
  const [savedVersions, setSavedVersions] = useState<DiagramVersionRecord[]>([]);

  // Selection & UI state
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightTabId>('inspect');
  const [showInspector, setShowInspector] = useState(true);

  // Generation & conversational chat state
  const [isGenerating, setIsGenerating] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);
  const [securityWarnings, setSecurityWarnings] = useState<string[]>([]);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Settings
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatusPayload>({
    activeProvider: 'mock_dev',
    isMockDevMode: true,
    configuredProviders: { openai: false, gemini: false, anthropic: false },
    models: { openai: 'gpt-4.1-mini', gemini: 'gemini-2.5-flash', anthropic: 'claude-sonnet-4-5' },
    configurationWarning: null,
  });

  // Live simulation session
  const [simulation, setSimulation] = useState<SimulationSession>(() =>
    createSimulationSession(model)
  );

  const validation = useMemo(() => validateStateMachineModel(model), [model]);

  const refreshLibrary = useCallback(async () => {
    try {
      const res = await fetch('/api/diagrams');
      if (!res.ok) return;
      const data = await res.json();
      setProjects(data.projects ?? []);
      setDiagrams(data.diagrams ?? []);
    } catch {
      // Ignore transient load error
    }
  }, []);

  useEffect(() => {
    refreshLibrary();
    fetch('/api/settings/status')
      .then((r) => r.json())
      .then((s) => setProviderStatus(s))
      .catch(() => {});
  }, [refreshLibrary]);

  // Helper to commit a model edit onto undo stack
  const commitModelEdit = useCallback(
    (nextModel: StateMachineModel, resetSim = false) => {
      setPast((p) => [...p.slice(-49), model]);
      setFuture([]);
      setModel(nextModel);
      setEditError(null);
      if (resetSim) {
        setSimulation(createSimulationSession(nextModel));
      }
    },
    [model]
  );

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [model, ...f.slice(0, 49)]);
    setPast((p) => p.slice(0, -1));
    setModel(prev);
    setSimulation(createSimulationSession(prev));
  }, [past, model]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p.slice(-49), model]);
    setFuture((f) => f.slice(1));
    setModel(next);
    setSimulation(createSimulationSession(next));
  }, [future, model]);

  const handleGenerate = useCallback(
    async (options: {
      clarifications?: ClarificationInput[];
      editedAssumptions?: EditableAssumptionInput[];
      draftWithUnresolved?: boolean;
      skipAnalysisGate?: boolean;
      overrideName?: string;
      overrideDescription?: string;
    }) => {
      const targetName = options.overrideName ?? model.name;
      const targetDesc = options.overrideDescription ?? model.problemDescription;
      if (!targetDesc.trim()) return;

      setIsGenerating(true);
      setSecurityWarnings([]);

      try {
        const genRes = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            problemDescription: targetDesc,
            name: targetName,
            clarifications: options.clarifications,
            editedAssumptions: options.editedAssumptions,
            // Auto-fill sensible defaults immediately like ChatGPT/Gemini so users are never blocked on a form
            draftWithUnresolved: options.draftWithUnresolved ?? true,
          }),
        });
        const genJson = await genRes.json();
        if (!genRes.ok) {
          throw new Error(genJson.error || 'Generation failed.');
        }

        if (genJson.securityWarnings?.length) {
          setSecurityWarnings(genJson.securityWarnings);
        }

        const nextModel = genJson.model as StateMachineModel;
        commitModelEdit(nextModel, true);
        setSelectedStateId(null);
        setSelectedTransitionId(null);

        const assumedCount = nextModel.assumptions.filter((a) => !a.verified).length;
        const assistantText =
          nextModel.modellingType === 'non_state_based' && nextModel.nonStateBasedReasoning
            ? `${nextModel.nonStateBasedReasoning.reason}\n\nSuggested alternative: ${nextModel.nonStateBasedReasoning.suggestedAlternative}`
            : `Created "${nextModel.name}" with ${nextModel.states.length} states and ${nextModel.transitions.length} transitions.${
                assumedCount > 0
                  ? ` I automatically filled in ${assumedCount} standard detail(s) (marked ASSUMED) where your description was brief—just tell me below if you'd like to change anything!`
                  : ' Everything from your requirements is mapped cleanly. Tell me below if you want to add or tweak anything.'
              }`;

        const badge =
          nextModel.modellingType === 'non_state_based'
            ? 'Not State-Based'
            : assumedCount > 0
              ? `${nextModel.states.length} states · auto-filled`
              : `${nextModel.states.length} states · ready`;

        setChatHistory([
          { id: `u_${Date.now()}`, role: 'user', text: targetDesc },
          { id: `a_${Date.now() + 1}`, role: 'assistant', text: assistantText, badge },
        ]);
      } catch (e) {
        setChatHistory((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            text: e instanceof Error ? `Error: ${e.message}` : 'Generation error',
            badge: 'Error',
          },
        ]);
      } finally {
        setIsGenerating(false);
      }
    },
    [model.name, model.problemDescription, commitModelEdit]
  );

  const handleFollowUpRefine = useCallback(
    async (instruction: string) => {
      if (!instruction.trim()) return;
      setIsGenerating(true);
      setChatHistory((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: 'user', text: instruction },
      ]);

      try {
        const res = await fetch('/api/reason', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'refine_chat',
            model,
            instruction,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not refine diagram.');
        const refined = json.result as { model: StateMachineModel; reply: string };
        commitModelEdit(refined.model, true);
        setChatHistory((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant',
            text: refined.reply,
            badge: `${refined.model.states.length} states`,
          },
        ]);
      } catch (e) {
        setChatHistory((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            text: e instanceof Error ? e.message : 'Refinement failed',
            badge: 'Error',
          },
        ]);
      } finally {
        setIsGenerating(false);
      }
    },
    [model, commitModelEdit]
  );

  // Auto-generate initial example on first mount so canvas opens populated and immediately interactive
  useEffect(() => {
    handleGenerate({
      skipAnalysisGate: true,
      overrideName: QUICK_EXAMPLES[0].label,
      overrideDescription: QUICK_EXAMPLES[0].prompt,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveDiagram = async () => {
    try {
      const res = await fetch('/api/diagrams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          projectId: projects[0]?.id ?? 'proj_default',
          summary: `Manual save (${model.states.length} states, ${model.transitions.length} transitions)`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      setModel(json.diagram.model);
      await refreshLibrary();
      const verRes = await fetch(`/api/diagrams/${json.diagram.id}`);
      if (verRes.ok) {
        const verJson = await verRes.json();
        setSavedVersions(verJson.versions ?? []);
      }
      setSaveToast(`Saved "${json.diagram.name}" (v${json.diagram.currentVersion})`);
    } catch (e) {
      setSaveToast(e instanceof Error ? e.message : 'Save error');
    }
    setTimeout(() => setSaveToast(null), 3500);
  };

  const handleOpenDiagram = async (rec: DiagramRecord) => {
    setModel(rec.model);
    setPast([]);
    setFuture([]);
    setSimulation(createSimulationSession(rec.model));
    setSelectedStateId(null);
    setSelectedTransitionId(null);
    setView('workspace');
    try {
      const res = await fetch(`/api/diagrams/${rec.id}`);
      if (res.ok) {
        const j = await res.json();
        setSavedVersions(j.versions ?? []);
      }
    } catch {
      // Ignore
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090d16] text-slate-100">
      {/* Clean Top Navigation */}
      <header className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-2">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Cpu className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold tracking-tight text-slate-100">
              StateGraph Studio
            </span>
          </div>

          <nav className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                view === 'dashboard'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5" /> Dashboard
            </button>
            <button
              type="button"
              onClick={() => setView('workspace')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                view === 'workspace'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <Workflow className="h-3.5 w-3.5" /> Workspace
            </button>
            <button
              type="button"
              onClick={() => setView('benchmark')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                view === 'benchmark'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" /> Benchmark
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-1.5">
          {saveToast && (
            <span className="rounded-md border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1 text-xs text-emerald-300">
              {saveToast}
            </span>
          )}
          {editError && (
            <span className="rounded-md border border-rose-500/40 bg-rose-950/60 px-2.5 py-1 text-xs text-rose-300">
              {editError}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              const blank = createEmptyModel();
              setModel(blank);
              setChatHistory([]);
              setPast([]);
              setFuture([]);
              setSavedVersions([]);
              setSimulation(createSimulationSession(blank));
              setView('workspace');
            }}
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> New
          </button>

          {view === 'workspace' && (
            <>
              <button
                type="button"
                onClick={handleSaveDiagram}
                className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <Save className="h-3.5 w-3.5" /> Save
              </button>
              <button
                type="button"
                onClick={() => setShowInspector((s) => !s)}
                title={showInspector ? 'Hide Inspector Panel' : 'Show Inspector Panel'}
                className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
              >
                {showInspector ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="min-h-0 flex-1">
        {view === 'dashboard' && (
          <DashboardView
            projects={projects}
            diagrams={diagrams}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onNewDiagram={() => {
              const blank = createEmptyModel();
              setModel(blank);
              setSimulation(createSimulationSession(blank));
              setView('workspace');
            }}
            onCreateProject={async (name) => {
              await fetch('/api/diagrams', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind: 'project', name }),
              });
              await refreshLibrary();
            }}
            onOpenDiagram={handleOpenDiagram}
            onDeleteDiagram={async (id) => {
              await fetch(`/api/diagrams/${id}`, { method: 'DELETE' });
              await refreshLibrary();
            }}
            onLaunchTemplate={(title, prompt) => {
              setView('workspace');
              handleGenerate({
                overrideName: title,
                overrideDescription: prompt,
                skipAnalysisGate: false,
              });
            }}
          />
        )}

        {view === 'benchmark' && (
          <BenchmarkView
            onLaunchCase={(title, prompt) => {
              setView('workspace');
              handleGenerate({
                overrideName: title,
                overrideDescription: prompt,
                skipAnalysisGate: true,
              });
            }}
          />
        )}

        {view === 'workspace' && (
          <div
            className={`grid h-full grid-cols-1 overflow-y-auto lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden ${
              showInspector ? 'lg:grid-cols-[300px_1fr_320px]' : 'lg:grid-cols-[300px_1fr]'
            }`}
          >
            <LeftPanel
              machineName={model.name}
              problemDescription={model.problemDescription}
              classification={model.classification}
              clarificationQuestions={model.clarificationQuestions}
              assumptions={model.assumptions}
              requirementReferences={model.requirementReferences}
              transitions={model.transitions}
              chatHistory={chatHistory}
              isGenerating={isGenerating}
              isMockDevMode={providerStatus.isMockDevMode}
              configurationWarning={providerStatus.configurationWarning}
              securityWarnings={securityWarnings}
              onChangeName={(name) => setModel((m) => ({ ...m, name }))}
              onChangeDescription={(problemDescription) =>
                setModel((m) => ({ ...m, problemDescription }))
              }
              onGenerate={handleGenerate}
              onFollowUpRefine={handleFollowUpRefine}
              onStartNewIdea={() => {
                const blank = createEmptyModel({ name: 'New State Machine' });
                setModel(blank);
                setChatHistory([]);
                setPast([]);
                setFuture([]);
                setSimulation(createSimulationSession(blank));
              }}
            />

            <DiagramCanvas
              model={model}
              validation={validation}
              activeSimStateIds={
                rightTab === 'simulate' ? simulation.activeStateIds : []
              }
              selectedStateId={selectedStateId}
              selectedTransitionId={selectedTransitionId}
              canUndo={past.length > 0}
              canRedo={future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSelectState={(id) => {
                setSelectedStateId(id);
                if (id) {
                  setRightTab('inspect');
                  setShowInspector(true);
                }
              }}
              onSelectTransition={(id) => {
                setSelectedTransitionId(id);
                if (id) {
                  setRightTab('inspect');
                  setShowInspector(true);
                }
              }}
              onAddState={(type: StateNodeType) => {
                const label =
                  type === 'composite'
                    ? 'Composite Phase'
                    : type === 'choice'
                      ? 'Decision'
                      : `State ${model.states.length + 1}`;
                const res = addStateToModel(model, { name: label, type });
                commitModelEdit(res.model, true);
                setSelectedStateId(res.createdState.id);
                setSelectedTransitionId(null);
              }}
              onConnectTransition={(source, target) => {
                const res = addTransitionToModel(model, {
                  source,
                  target,
                  event: source === target ? 'SELF_EVENT' : 'EVENT',
                });
                if (res.error) {
                  setEditError(res.error);
                  return;
                }
                commitModelEdit(res.model, true);
                if (res.createdTransition) {
                  setSelectedStateId(null);
                  setSelectedTransitionId(res.createdTransition.id);
                  setRightTab('inspect');
                }
              }}
              onPersistNodePosition={(stateId, pos) => {
                setModel((prev) => ({
                  ...prev,
                  states: prev.states.map((s) =>
                    s.id === stateId
                      ? { ...s, metadata: { ...s.metadata, position: pos } }
                      : s
                  ),
                }));
              }}
            />

            {showInspector && (
              <RightPanel
                activeTab={rightTab}
                onTabChange={setRightTab}
                model={model}
                validation={validation}
                selectedStateId={selectedStateId}
                selectedTransitionId={selectedTransitionId}
                simulation={simulation}
                savedVersions={savedVersions}
                onSelectState={setSelectedStateId}
                onSelectTransition={setSelectedTransitionId}
                onUpdateState={(id, patch: Partial<CanonicalState> & { newId?: string }) => {
                  const res = updateStateInModel(model, id, patch);
                  if (res.error) {
                    setEditError(res.error);
                    return;
                  }
                  commitModelEdit(res.model, true);
                }}
                onDeleteState={(id) => {
                  const next = deleteStateFromModel(model, id);
                  commitModelEdit(next, true);
                  setSelectedStateId(null);
                }}
                onAddTransition={(params) => {
                  const res = addTransitionToModel(model, params);
                  if (res.error) {
                    setEditError(res.error);
                    return;
                  }
                  commitModelEdit(res.model, true);
                  if (res.createdTransition) {
                    setSelectedStateId(null);
                    setSelectedTransitionId(res.createdTransition.id);
                  }
                }}
                onUpdateTransition={(id, patch: Partial<CanonicalTransition>) => {
                  const res = updateTransitionInModel(model, id, patch);
                  if (res.error) {
                    setEditError(res.error);
                    return;
                  }
                  commitModelEdit(res.model, true);
                }}
                onDeleteTransition={(id) => {
                  const next = deleteTransitionFromModel(model, id);
                  commitModelEdit(next, true);
                  setSelectedTransitionId(null);
                }}
                onVerifyAssumption={(assumptionId, verified) => {
                  const next: StateMachineModel = {
                    ...model,
                    assumptions: model.assumptions.map((a) =>
                      a.id === assumptionId
                        ? {
                            ...a,
                            verified,
                            source: verified ? 'user_confirmed' : 'ai_inferred',
                          }
                        : a
                    ),
                  };
                  commitModelEdit(next, false);
                }}
                onStepSimulation={(params) => {
                  const res = stepSimulation(model, simulation, params);
                  setSimulation(res.session);
                  return { fired: res.fired, blockedReasons: res.blockedReasons };
                }}
                onUpdateSimContext={(ctx) =>
                  setSimulation((s) => ({ ...s, context: ctx }))
                }
                onResetSimulation={() => setSimulation(createSimulationSession(model))}
                onApplyRegeneratedModel={(nextModel) => {
                  commitModelEdit(nextModel, true);
                }}
              />
            )}
          </div>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        status={providerStatus}
        onClose={() => setSettingsOpen(false)}
        onUpdated={(next) => setProviderStatus(next)}
      />
    </div>
  );
}
