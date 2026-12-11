'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Loader2,
  Play,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type {
  ClarificationInput,
  EditableAssumptionInput,
} from '@/lib/ai/semantic-analyzer';
import type {
  CanonicalTransition,
  ClarificationQuestion,
  ProblemClassification,
  RequirementReference,
} from '@/lib/schema/canonical';

export interface ExamplePrompt {
  id: string;
  label: string;
  domain: string;
  prompt: string;
}

export const QUICK_EXAMPLES: ExamplePrompt[] = [
  {
    id: 'ex_ecommerce',
    label: 'E-Commerce Order + Retry',
    domain: 'E-Commerce & Logistics',
    prompt:
      'A customer places an order. The system checks whether payment is successful. If payment succeeds, the order is confirmed and sent for processing. If payment fails, the customer can retry three times. If all attempts fail, the order is cancelled. Once processing begins, the order can be shipped. If delivery fails, it should be returned.',
  },
  {
    id: 'ex_fire_sensing',
    label: 'Fire Sensing Machine',
    domain: 'Safety & Fire Detection',
    prompt: 'fire sensing machine',
  },
  {
    id: 'ex_traffic',
    label: 'Traffic Light Controller',
    domain: 'Embedded & Industrial Systems',
    prompt: 'Traffic light controller',
  },
  {
    id: 'ex_concurrent',
    label: 'Concurrent Release Workflow',
    domain: 'Enterprise Workflows',
    prompt:
      'An enterprise release starts preparation. In parallel: security audit, performance benchmarking, and documentation review execute concurrently. Once all parallel regions complete, final release sign-off completes.',
  },
  {
    id: 'ex_ambiguous',
    label: 'Ambiguous Review',
    domain: 'Enterprise Workflows',
    prompt: 'User submits an application and the application gets reviewed.',
  },
  {
    id: 'ex_non_state',
    label: 'Non-State-Based (Algorithm)',
    domain: 'Computer Science',
    prompt: 'Write a quicksort algorithm to sort an array of integers and compute its Big-O complexity.',
  },
];

interface LeftPanelProps {
  machineName: string;
  problemDescription: string;
  classification?: ProblemClassification;
  classificationConfidence?: number;
  classificationSummary?: string;
  clarificationQuestions: ClarificationQuestion[];
  requirementReferences?: RequirementReference[];
  transitions?: CanonicalTransition[];
  generationStage: string | null;
  isGenerating: boolean;
  isMockDevMode: boolean;
  configurationWarning: string | null;
  securityWarnings: string[];
  onChangeName: (name: string) => void;
  onChangeDescription: (desc: string) => void;
  onGenerate: (options: {
    clarifications?: ClarificationInput[];
    editedAssumptions?: EditableAssumptionInput[];
    draftWithUnresolved?: boolean;
    skipAnalysisGate?: boolean;
    overrideName?: string;
    overrideDescription?: string;
  }) => Promise<void>;
}

export function LeftPanel(props: LeftPanelProps) {
  const {
    machineName,
    problemDescription,
    classification,
    classificationConfidence,
    classificationSummary,
    clarificationQuestions,
    requirementReferences = [],
    transitions = [],
    generationStage,
    isGenerating,
    isMockDevMode,
    configurationWarning,
    securityWarnings,
    onChangeName,
    onChangeDescription,
    onGenerate,
  } = props;

  const [answers, setAnswers] = useState<
    Record<string, { status: 'answered' | 'skipped' | 'assumed'; answer: string }>
  >({});
  const [editedAssumptions, setEditedAssumptions] = useState<
    Record<string, { statement: string; enabled: boolean }>
  >({});
  const [showAssumptionsEditor, setShowAssumptionsEditor] = useState(false);
  const [showReqChecklist, setShowReqChecklist] = useState(false);

  const setQuestionState = (
    id: string,
    status: 'answered' | 'skipped' | 'assumed',
    answer = ''
  ) => {
    setAnswers((prev) => ({ ...prev, [id]: { status, answer } }));
  };

  const buildClarificationsPayload = (): ClarificationInput[] =>
    clarificationQuestions.map((q) => {
      const local = answers[q.id];
      if (local) {
        return {
          id: q.id,
          question: q.question,
          status: local.status,
          answer: local.answer || undefined,
        };
      }
      return {
        id: q.id,
        question: q.question,
        status: q.status === 'pending' ? 'assumed' : q.status,
        answer: q.answer ?? undefined,
      };
    });

  const buildEditedAssumptionsPayload = (): EditableAssumptionInput[] =>
    clarificationQuestions.map((q) => {
      const ed = editedAssumptions[q.id];
      return {
        id: q.id,
        statement: ed?.statement ?? q.defaultAssumption ?? `Unresolved: ${q.question}`,
        enabled: ed?.enabled ?? true,
      };
    });

  const coveredReqIds = new Set(transitions.map((t) => t.requirementRef).filter(Boolean));

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-slate-800 bg-slate-950/95">
      {/* Compact Header */}
      <div className="border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={machineName}
            onChange={(e) => onChangeName(e.target.value)}
            placeholder="Untitled Idea"
            className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-100 placeholder-slate-500 focus:outline-none"
            title="Click to rename machine"
          />
          {isMockDevMode ? (
            <span
              className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300"
              title={configurationWarning ?? 'Heuristic Mode'}
            >
              Dev Mode
            </span>
          ) : (
            <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              Live AI
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {/* ChatGPT-style Prompt Composer */}
        <div className="rounded-2xl border border-slate-700/80 bg-slate-900/90 p-3 shadow-lg focus-within:border-indigo-500">
          <textarea
            value={problemDescription}
            onChange={(e) => onChangeDescription(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && problemDescription.trim()) {
                e.preventDefault();
                onGenerate({ skipAnalysisGate: false });
              }
            }}
            rows={5}
            placeholder="Describe your idea like you'd tell ChatGPT... (e.g., 'fire sensing machine' or 'customer orders food, pays, retries 3 times if failed...')"
            className="w-full resize-none bg-transparent text-xs leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
            <select
              value=""
              onChange={(e) => {
                const ex = QUICK_EXAMPLES.find((x) => x.id === e.target.value);
                if (!ex) return;
                onChangeName(ex.label);
                onChangeDescription(ex.prompt);
                setAnswers({});
                setEditedAssumptions({});
                onGenerate({
                  overrideName: ex.label,
                  overrideDescription: ex.prompt,
                  skipAnalysisGate: false,
                });
              }}
              className="max-w-[140px] truncate rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600 focus:outline-none"
              title="Load an example problem"
            >
              <option value="" disabled>
                Examples ▾
              </option>
              {QUICK_EXAMPLES.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={isGenerating || !problemDescription.trim()}
              onClick={() => onGenerate({ skipAnalysisGate: false })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
              title="Generate State Machine (⌘+Enter)"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Thinking...
                </>
              ) : (
                <>
                  <ArrowUp className="h-3.5 w-3.5" />
                  Generate
                </>
              )}
            </button>
          </div>
        </div>

        {securityWarnings.length > 0 && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-2.5 text-[11px] text-rose-200">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertCircle className="h-3.5 w-3.5" /> Security Notice
            </div>
            <ul className="mt-1 list-disc pl-4">
              {securityWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Conversational Assistant Response Bubble */}
        {(classificationSummary || generationStage) && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" /> Assistant
              </span>
              {classification && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    classification === 'VALID_STATE_BASED'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : classification === 'INCOMPLETE_STATE_BASED'
                        ? 'bg-indigo-500/15 text-indigo-300'
                        : classification === 'AMBIGUOUS'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {classification === 'VALID_STATE_BASED'
                    ? 'Ready'
                    : classification === 'INCOMPLETE_STATE_BASED'
                      ? 'Needs Details'
                      : classification === 'AMBIGUOUS'
                        ? 'Multiple Paths'
                        : 'Not State-Based'}
                </span>
              )}
            </div>
            {classificationSummary ? (
              <p className="mt-1.5 leading-relaxed text-slate-200">{classificationSummary}</p>
            ) : (
              generationStage && (
                <p className="mt-1.5 leading-relaxed text-slate-300">{generationStage}</p>
              )
            )}
          </div>
        )}

        {/* Lossless Requirements Checklist (guarantees zero missed user details) */}
        {requirementReferences.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50">
            <button
              type="button"
              onClick={() => setShowReqChecklist((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-slate-200 hover:bg-slate-900/80"
            >
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Requirements Preserved ({requirementReferences.length})
              </span>
              {showReqChecklist ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>
            {showReqChecklist && (
              <div className="space-y-1.5 border-t border-slate-800 p-2.5 text-[10px]">
                {requirementReferences.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-start gap-2 rounded bg-slate-950/70 px-2 py-1.5"
                  >
                    <span className="shrink-0 font-mono text-indigo-300">{req.id}</span>
                    <span className="flex-1 text-slate-300">{req.text}</span>
                    {coveredReqIds.has(req.id) && (
                      <span className="shrink-0 text-emerald-400">✓</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Conversational Clarifications & Optional Assumption Editor */}
        {clarificationQuestions.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-slate-900/80 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <HelpCircle className="h-3.5 w-3.5" />
                Quick Clarifications ({clarificationQuestions.length})
              </div>
              <button
                type="button"
                onClick={() => setShowAssumptionsEditor((v) => !v)}
                className="text-[10px] text-sky-300 hover:underline"
              >
                {showAssumptionsEditor ? 'Hide Assumptions' : 'Edit Assumptions'}
              </button>
            </div>

            <div className="space-y-2">
              {clarificationQuestions.map((q) => {
                const local = answers[q.id];
                const effectiveStatus = local?.status ?? q.status;
                const edited = editedAssumptions[q.id];
                const assumptionEnabled = edited?.enabled ?? true;
                const assumptionText =
                  edited?.statement ?? q.defaultAssumption ?? `Unresolved: ${q.question}`;

                return (
                  <div
                    key={q.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-[11px]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-slate-200">{q.question}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                          q.impact === 'critical'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {q.impact}
                      </span>
                    </div>

                    <input
                      type="text"
                      value={local?.answer ?? q.answer ?? ''}
                      onChange={(e) => setQuestionState(q.id, 'answered', e.target.value)}
                      placeholder="Reply naturally..."
                      className="mt-1.5 w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                    />

                    {showAssumptionsEditor && (
                      <div className="mt-2 rounded border border-slate-800/80 bg-slate-900/50 p-1.5">
                        <label className="flex items-center gap-1.5 text-[10px] text-sky-300">
                          <input
                            type="checkbox"
                            checked={assumptionEnabled}
                            onChange={(e) =>
                              setEditedAssumptions((prev) => ({
                                ...prev,
                                [q.id]: { statement: assumptionText, enabled: e.target.checked },
                              }))
                            }
                            className="accent-sky-500"
                          />
                          Draft Assumption (Unconfirmed):
                        </label>
                        <input
                          type="text"
                          disabled={!assumptionEnabled}
                          value={assumptionText}
                          onChange={(e) =>
                            setEditedAssumptions((prev) => ({
                              ...prev,
                              [q.id]: { statement: e.target.value, enabled: assumptionEnabled },
                            }))
                          }
                          className="mt-1 w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[10px] text-slate-300 disabled:opacity-40"
                        />
                      </div>
                    )}

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setQuestionState(q.id, 'assumed', assumptionText)}
                        className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] ${
                          effectiveStatus === 'assumed'
                            ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" /> Assume Default
                      </button>
                      {q.impact === 'optional' && (
                        <button
                          type="button"
                          onClick={() => setQuestionState(q.id, 'skipped', '')}
                          className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] ${
                            effectiveStatus === 'skipped'
                              ? 'bg-slate-700 text-slate-100'
                              : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                          }`}
                        >
                          <SkipForward className="h-2.5 w-2.5" /> Skip
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-1.5 pt-1">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() =>
                  onGenerate({
                    clarifications: buildClarificationsPayload(),
                    editedAssumptions: buildEditedAssumptionsPayload(),
                    draftWithUnresolved: false,
                    skipAnalysisGate: true,
                  })
                }
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Play className="h-3 w-3" /> Apply Answers &amp; Generate
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() =>
                  onGenerate({
                    clarifications: buildClarificationsPayload(),
                    editedAssumptions: buildEditedAssumptionsPayload(),
                    draftWithUnresolved: true,
                    skipAnalysisGate: true,
                  })
                }
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Generate Preliminary Draft (with Assumed Rules)
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
