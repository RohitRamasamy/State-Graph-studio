'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  FolderKanban,
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BENCHMARK_CASES } from '@/lib/benchmark/suite';
import type { DiagramRecord, ProjectRecord } from '@/lib/db/sqlite';

interface DashboardViewProps {
  projects: ProjectRecord[];
  diagrams: DiagramRecord[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNewDiagram: () => void;
  onCreateProject: (name: string) => Promise<void>;
  onOpenDiagram: (diagram: DiagramRecord) => void;
  onDeleteDiagram: (id: string) => Promise<void>;
  onLaunchTemplate: (title: string, prompt: string) => void;
}

export function DashboardView(props: DashboardViewProps) {
  const {
    projects,
    diagrams,
    searchQuery,
    onSearchChange,
    onNewDiagram,
    onCreateProject,
    onOpenDiagram,
    onDeleteDiagram,
    onLaunchTemplate,
  } = props;

  const [newProjName, setNewProjName] = useState('');

  const q = searchQuery.trim().toLowerCase();
  const filteredDiagrams = q
    ? diagrams.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.domain.toLowerCase().includes(q) ||
          d.model.problemDescription.toLowerCase().includes(q)
      )
    : diagrams;

  const filteredTemplates = q
    ? BENCHMARK_CASES.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.domain.toLowerCase().includes(q) ||
          c.problemDescription.toLowerCase().includes(q)
      )
    : BENCHMARK_CASES.slice(0, 12);

  return (
    <div className="h-full overflow-y-auto bg-[#090d16] p-6">
      <div className="mx-auto max-w-7xl space-y-8">
        {/* Hero Bar */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/30 p-6 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
              <Sparkles className="h-3 w-3" /> Formal Statechart &amp; Behavioral Modelling
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-100">
              Describe any system. Generate its validated state transition model.
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Canonical JSON Schema v1.0, 20-check formal verification, ELK hierarchical layout, live active-configuration simulation, and SCXML / Mermaid / PDF export.
            </p>
          </div>
          <button
            type="button"
            onClick={onNewDiagram}
            className="flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/60 transition hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" /> New State Machine
          </button>
        </section>

        {/* Search Bar */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search saved diagrams, domains, or 30 problem templates..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900/80 py-2.5 pl-10 pr-4 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* Projects & Saved Diagrams */}
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Projects Column */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <FolderKanban className="h-4 w-4 text-indigo-400" /> Projects ({projects.length})
              </h2>
            </div>
            <div className="mb-3 flex gap-1.5">
              <input
                type="text"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="New project name..."
                className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                disabled={!newProjName.trim()}
                onClick={async () => {
                  await onCreateProject(newProjName);
                  setNewProjName('');
                }}
                className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                Create
              </button>
            </div>
            <div className="space-y-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2.5"
                >
                  <div className="text-xs font-semibold text-slate-200">{p.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{p.description}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Saved Diagrams Column */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 lg:col-span-2">
            <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Layers className="h-4 w-4 text-emerald-400" /> Saved State Machines ({filteredDiagrams.length})
            </h2>
            {filteredDiagrams.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                No saved diagrams yet. Generate a model in the workspace or launch a template below and click Save.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredDiagrams.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 transition hover:border-indigo-500/60"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">{d.name}</h3>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          v{d.currentVersion}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-300">
                          {d.domain}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-400">
                          {d.model.states.length} states · {d.model.transitions.length} transitions
                        </span>
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs text-slate-400">
                        {d.model.problemDescription}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2.5">
                      <button
                        type="button"
                        onClick={() => onDeleteDiagram(d.id)}
                        className="rounded p-1 text-slate-500 hover:bg-rose-950/40 hover:text-rose-400"
                        title="Delete diagram"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenDiagram(d)}
                        className="flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
                      >
                        Open in Workspace <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Curated Templates & Example Problems */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Domain Templates &amp; Example Problems ({filteredTemplates.length} shown of {BENCHMARK_CASES.length})
            </h2>
          </div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onLaunchTemplate(tpl.title, tpl.problemDescription)}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/90 p-4 text-left transition hover:border-indigo-500/60 hover:bg-slate-900"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      #{tpl.number} {tpl.title}
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                      {tpl.complexity}
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] font-medium text-indigo-300">{tpl.domain}</div>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-400">
                    {tpl.problemDescription}
                  </p>
                </div>
                <div className="mt-3 flex items-center gap-1 text-[11px] font-medium text-indigo-400">
                  Load &amp; Generate <ArrowRight className="h-3 w-3" />
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
