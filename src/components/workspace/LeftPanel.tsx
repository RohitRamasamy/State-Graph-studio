'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import type {
  ClarificationInput,
  EditableAssumptionInput,
} from '@/lib/ai/semantic-analyzer';
import type {
  CanonicalTransition,
  ClarificationQuestion,
  ModelAssumption,
  ProblemClassification,
  RequirementReference,
} from '@/lib/schema/canonical';

export interface ExamplePrompt {
  id: string;
  label: string;
  domain: string;
  prompt: string;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  badge?: string;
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
    id: 'ex_atm',
    label: 'ATM Withdrawal',
    domain: 'Banking & FinTech',
    prompt: 'ATM withdrawal system',
  },
  {
    id: 'ex_hospital',
    label: 'Hospital Admission',
    domain: 'Healthcare',
    prompt: 'A hospital patient admission system',
  },
  {
    id: 'ex_concurrent',
    label: 'Concurrent Release Workflow',
    domain: 'Enterprise Workflows',
    prompt:
      'An enterprise release starts preparation. In parallel: security audit, performance benchmarking, and documentation review execute concurrently. Once all parallel regions complete, final release sign-off completes.',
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
  clarificationQuestions: ClarificationQuestion[];
  assumptions?: ModelAssumption[];
  requirementReferences?: RequirementReference[];
  transitions?: CanonicalTransition[];
  chatHistory: ChatTurn[];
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
  onFollowUpRefine: (instruction: string) => Promise<void>;
  onStartNewIdea: () => void;
}

export function LeftPanel(props: LeftPanelProps) {
  const {
    machineName,
    problemDescription,
    classification,
    clarificationQuestions,
    assumptions = [],
    requirementReferences = [],
    transitions = [],
    chatHistory,
    isGenerating,
    isMockDevMode,
    configurationWarning,
    securityWarnings,
    onChangeName,
    onChangeDescription,
    onGenerate,
    onFollowUpRefine,
    onStartNewIdea,
  } = props;

  const [inputText, setInputText] = useState('');
  const [composeMode, setComposeMode] = useState<'refine' | 'new'>('refine');
  const [showQuestions, setShowQuestions] = useState(false);
  const [showReqChecklist, setShowReqChecklist] = useState(false);
  const [answers, setAnswers] = useState<
    Record<string, { status: 'answered' | 'skipped' | 'assumed'; answer: string }>
  >({});

  const hasActiveModel = chatHistory.length > 0 && Boolean(problemDescription.trim());
  const effectiveMode = hasActiveModel && composeMode === 'refine' ? 'refine' : 'new';

  const handleSubmit = async () => {
    const text = inputText.trim();
    if (!text || isGenerating) return;
    setInputText('');

    if (effectiveMode === 'refine') {
      await onFollowUpRefine(text);
    } else {
      onChangeDescription(text);
      setComposeMode('refine');
      await onGenerate({ overrideDescription: text, skipAnalysisGate: true });
    }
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

  const coveredReqIds = new Set(transitions.map((t) => t.requirementRef).filter(Boolean));
  const unverifiedCount = assumptions.filter((a) => !a.verified).length;

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-slate-800 bg-slate-950/95">
      {/* Clean Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
        <input
          type="text"
          value={machineName}
          onChange={(e) => onChangeName(e.target.value)}
          placeholder="Untitled Idea"
          className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-100 placeholder-slate-500 focus:outline-none"
          title="Click to rename"
        />
        <button
          type="button"
          onClick={() => {
            setComposeMode('new');
            setInputText('');
            onStartNewIdea();
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[10.5px] text-slate-300 hover:border-indigo-500 hover:text-white"
          title="Start a brand new idea"
        >
          <MessageSquarePlus className="h-3 w-3" /> New Idea
        </button>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
            isMockDevMode
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          }`}
          title={configurationWarning ?? 'AI Provider Status'}
        >
          {isMockDevMode ? 'Dev AI' : 'Live AI'}
        </span>
      </div>

      {/* ChatGPT / Gemini Conversational Stream */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {chatHistory.length === 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 text-xs leading-relaxed text-slate-300">
            <div className="flex items-center gap-1.5 font-semibold text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" /> Describe any idea
            </div>
            <p className="mt-1.5 text-[11.5px] text-slate-400">
              Tell me what you want to build in plain language—even a short phrase like{' '}
              <span className="text-slate-200">&quot;fire sensing machine&quot;</span> or{' '}
              <span className="text-slate-200">&quot;vending machine&quot;</span>. I&apos;ll generate a complete state diagram immediately and fill any missing steps cleanly.
            </p>
          </div>
        )}

        {chatHistory.map((turn) => (
          <div
            key={turn.id}
            className={`rounded-xl px-3 py-2.5 text-[11.5px] leading-relaxed ${
              turn.role === 'user'
                ? 'ml-4 border border-indigo-500/30 bg-indigo-950/35 text-slate-100'
                : 'mr-2 border border-slate-800 bg-slate-900/75 text-slate-200'
            }`}
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
              <span
                className={`font-semibold ${
                  turn.role === 'user' ? 'text-indigo-300' : 'text-emerald-300'
                }`}
              >
                {turn.role === 'user' ? 'You' : 'StateGraph'}
              </span>
              {turn.badge && (
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[9.5px] text-slate-300">
                  {turn.badge}
                </span>
              )}
            </div>
            <p className="whitespace-pre-wrap">{turn.text}</p>
          </div>
        ))}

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

        {/* Quick 1-click tweak suggestions when a valid diagram is open */}
        {hasActiveModel && classification !== 'NOT_NATURALLY_STATE_BASED' && (
          <div className="flex flex-wrap gap-1.5">
            {['Add timeout path', 'Allow user cancel', 'Add 3 retries on fail'].map((hint) => (
              <button
                key={hint}
                type="button"
                disabled={isGenerating}
                onClick={() => onFollowUpRefine(hint)}
                className="rounded-full border border-slate-800 bg-slate-900/60 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-indigo-500/60 hover:text-white disabled:opacity-40"
              >
                + {hint}
              </button>
            ))}
          </div>
        )}

        {/* Collapsible Requirements Preserved Checklist */}
        {requirementReferences.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/45">
            <button
              type="button"
              onClick={() => setShowReqChecklist((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-slate-200 hover:bg-slate-900/80"
            >
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Requirements ({requirementReferences.length})
                {unverifiedCount > 0 && (
                  <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] text-amber-300">
                    {unverifiedCount} assumed
                  </span>
                )}
              </span>
              {showReqChecklist ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>
            {showReqChecklist && (
              <div className="space-y-1 border-t border-slate-800 p-2 text-[10px]">
                {requirementReferences.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-start gap-2 rounded bg-slate-950/70 px-2 py-1"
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

        {/* Optional Collapsible Refinement Questions (never blocks initial diagram!) */}
        {clarificationQuestions.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/45">
            <button
              type="button"
              onClick={() => setShowQuestions((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-amber-300 hover:bg-slate-900/80"
            >
              <span>Optional Details ({clarificationQuestions.length} questions)</span>
              {showQuestions ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {showQuestions && (
              <div className="space-y-2 border-t border-slate-800 p-2.5 text-[11px]">
                {clarificationQuestions.map((q) => {
                  const local = answers[q.id];
                  return (
                    <div key={q.id} className="rounded-lg border border-slate-800 bg-slate-950/80 p-2">
                      <div className="font-medium text-slate-200">{q.question}</div>
                      <input
                        type="text"
                        value={local?.answer ?? q.answer ?? ''}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: { status: 'answered', answer: e.target.value },
                          }))
                        }
                        placeholder={q.defaultAssumption || 'Type answer...'}
                        className="mt-1.5 w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  );
                })}
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() =>
                    onGenerate({
                      clarifications: buildClarificationsPayload(),
                      draftWithUnresolved: true,
                      skipAnalysisGate: true,
                    })
                  }
                  className="flex w-full items-center justify-center gap-1 rounded-md bg-emerald-600 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                >
                  <Check className="h-3 w-3" /> Update Diagram with Answers
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Sticky ChatGPT / Gemini Composer */}
      <div className="border-t border-slate-800 bg-slate-950 p-3">
        <div className="rounded-2xl border border-slate-700/80 bg-slate-900/95 p-2.5 shadow-xl focus-within:border-indigo-500">
          {hasActiveModel && (
            <div className="mb-1.5 flex items-center justify-between text-[10px]">
              <div className="flex items-center gap-1 rounded-md bg-slate-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setComposeMode('refine')}
                  className={`rounded px-2 py-0.5 font-medium ${
                    effectiveMode === 'refine'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tweak Diagram
                </button>
                <button
                  type="button"
                  onClick={() => setComposeMode('new')}
                  className={`rounded px-2 py-0.5 font-medium ${
                    effectiveMode === 'new'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  New Idea
                </button>
              </div>
              <span className="text-slate-500">Enter to send</span>
            </div>
          )}

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            rows={3}
            placeholder={
              effectiveMode === 'refine'
                ? 'Tell me what to change or add (e.g., "add a timeout", "remove cancelled", "rename Shipped to In Transit")...'
                : 'Tell me your idea like ChatGPT (e.g., "fire sensing machine", "vending machine", or a full spec)...'
            }
            className="w-full resize-none bg-transparent text-xs leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none"
          />

          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
            <select
              value=""
              onChange={(e) => {
                const ex = QUICK_EXAMPLES.find((x) => x.id === e.target.value);
                if (!ex) return;
                onChangeName(ex.label);
                onChangeDescription(ex.prompt);
                setAnswers({});
                setComposeMode('refine');
                onGenerate({
                  overrideName: ex.label,
                  overrideDescription: ex.prompt,
                  draftWithUnresolved: true,
                  skipAnalysisGate: true,
                });
              }}
              className="max-w-[145px] truncate rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600 focus:outline-none"
              title="Try an example idea"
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
              disabled={isGenerating || !inputText.trim()}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUp className="h-3.5 w-3.5" />
              )}
              {effectiveMode === 'refine' ? 'Update' : 'Create'}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
