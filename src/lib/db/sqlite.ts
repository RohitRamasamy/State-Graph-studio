import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StateMachineModel } from '@/lib/schema/canonical';
import type { ValidationSummary } from '@/lib/validator/engine';

let dbInstance: DatabaseSync | null = null;

function getDbPath(): string {
  const configured = process.env.DATABASE_PATH ?? 'platform.db';
  return path.isAbsolute(configured)
    ? configured
    : path.join(/*turbopackIgnore: true*/ process.cwd(), 'data', path.basename(configured));
}

export function getDatabase(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS diagrams (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      domain TEXT NOT NULL,
      modelling_type TEXT NOT NULL,
      current_version INTEGER NOT NULL DEFAULT 1,
      model_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS diagram_versions (
      id TEXT PRIMARY KEY,
      diagram_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      model_json TEXT NOT NULL,
      validation_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS benchmark_runs (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      total_cases INTEGER NOT NULL,
      metrics_json TEXT NOT NULL,
      results_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM projects').get() as { cnt: number };
  if (countRow.cnt === 0) {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      'proj_default',
      'Default Engineering Workspace',
      'Primary project for state transition architecture models.',
      now,
      now
    );
  }

  dbInstance = db;
  return db;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramRecord {
  id: string;
  projectId: string;
  name: string;
  domain: string;
  modellingType: string;
  currentVersion: number;
  model: StateMachineModel;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramVersionRecord {
  id: string;
  diagramId: string;
  version: number;
  summary: string;
  model: StateMachineModel;
  validation: ValidationSummary | null;
  createdAt: string;
}

export function listProjects(): ProjectRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT id, name, description, created_at, updated_at FROM projects ORDER BY updated_at DESC')
    .all() as Array<Record<string, string>>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function createProject(name: string, description = ''): ProjectRecord {
  const db = getDatabase();
  const now = new Date().toISOString();
  const id = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(
    'INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, name.trim() || 'Untitled Project', description.trim(), now, now);
  return { id, name: name.trim() || 'Untitled Project', description: description.trim(), createdAt: now, updatedAt: now };
}

export function listDiagrams(search?: string): DiagramRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      'SELECT id, project_id, name, domain, modelling_type, current_version, model_json, created_at, updated_at FROM diagrams ORDER BY updated_at DESC'
    )
    .all() as Array<Record<string, unknown>>;

  const mapped = rows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    name: String(r.name),
    domain: String(r.domain),
    modellingType: String(r.modelling_type),
    currentVersion: Number(r.current_version),
    model: JSON.parse(String(r.model_json)) as StateMachineModel,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  if (!search || !search.trim()) return mapped;
  const q = search.trim().toLowerCase();
  return mapped.filter(
    (d) =>
      d.name.toLowerCase().includes(q) ||
      d.domain.toLowerCase().includes(q) ||
      d.model.problemDescription.toLowerCase().includes(q)
  );
}

export function getDiagram(id: string): DiagramRecord | null {
  const db = getDatabase();
  const r = db
    .prepare(
      'SELECT id, project_id, name, domain, modelling_type, current_version, model_json, created_at, updated_at FROM diagrams WHERE id = ?'
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    name: String(r.name),
    domain: String(r.domain),
    modellingType: String(r.modelling_type),
    currentVersion: Number(r.current_version),
    model: JSON.parse(String(r.model_json)) as StateMachineModel,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function saveDiagram(params: {
  model: StateMachineModel;
  projectId?: string;
  summary?: string;
  validation?: ValidationSummary | null;
}): DiagramRecord {
  const db = getDatabase();
  const now = new Date().toISOString();
  const projectId = params.projectId ?? 'proj_default';
  const existing = getDiagram(params.model.id);

  const nextVersion = existing ? existing.currentVersion + 1 : params.model.modelVersion || 1;
  const updatedModel: StateMachineModel = {
    ...params.model,
    modelVersion: nextVersion,
    updatedAt: now,
    createdAt: existing?.createdAt ?? params.model.createdAt ?? now,
  };

  if (existing) {
    db.prepare(
      'UPDATE diagrams SET project_id = ?, name = ?, domain = ?, modelling_type = ?, current_version = ?, model_json = ?, updated_at = ? WHERE id = ?'
    ).run(
      projectId,
      updatedModel.name,
      updatedModel.domain,
      updatedModel.modellingType,
      nextVersion,
      JSON.stringify(updatedModel),
      now,
      updatedModel.id
    );
  } else {
    db.prepare(
      'INSERT INTO diagrams (id, project_id, name, domain, modelling_type, current_version, model_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      updatedModel.id,
      projectId,
      updatedModel.name,
      updatedModel.domain,
      updatedModel.modellingType,
      nextVersion,
      JSON.stringify(updatedModel),
      now,
      now
    );
  }

  const verId = `ver_${updatedModel.id}_v${nextVersion}_${Date.now()}`;
  db.prepare(
    'INSERT INTO diagram_versions (id, diagram_id, version, summary, model_json, validation_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    verId,
    updatedModel.id,
    nextVersion,
    params.summary ?? (existing ? `Updated to v${nextVersion}` : 'Initial generated version'),
    JSON.stringify(updatedModel),
    JSON.stringify(params.validation ?? null),
    now
  );

  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);

  return {
    id: updatedModel.id,
    projectId,
    name: updatedModel.name,
    domain: updatedModel.domain,
    modellingType: updatedModel.modellingType,
    currentVersion: nextVersion,
    model: updatedModel,
    createdAt: updatedModel.createdAt,
    updatedAt: now,
  };
}

export function deleteDiagram(id: string): boolean {
  const db = getDatabase();
  db.prepare('DELETE FROM diagram_versions WHERE diagram_id = ?').run(id);
  const res = db.prepare('DELETE FROM diagrams WHERE id = ?').run(id);
  return Number(res.changes ?? 0) > 0;
}

export function listDiagramVersions(diagramId: string): DiagramVersionRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      'SELECT id, diagram_id, version, summary, model_json, validation_json, created_at FROM diagram_versions WHERE diagram_id = ? ORDER BY version DESC'
    )
    .all(diagramId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    diagramId: String(r.diagram_id),
    version: Number(r.version),
    summary: String(r.summary),
    model: JSON.parse(String(r.model_json)) as StateMachineModel,
    validation: r.validation_json ? (JSON.parse(String(r.validation_json)) as ValidationSummary | null) : null,
    createdAt: String(r.created_at),
  }));
}

export function saveBenchmarkRun(params: {
  provider: string;
  totalCases: number;
  metrics: Record<string, unknown>;
  results: unknown[];
}): string {
  const db = getDatabase();
  const id = `bench_${Date.now()}`;
  db.prepare(
    'INSERT INTO benchmark_runs (id, provider, total_cases, metrics_json, results_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    params.provider,
    params.totalCases,
    JSON.stringify(params.metrics),
    JSON.stringify(params.results),
    new Date().toISOString()
  );
  return id;
}

export function listBenchmarkRuns(): Array<{
  id: string;
  provider: string;
  totalCases: number;
  metrics: Record<string, unknown>;
  results: unknown[];
  createdAt: string;
}> {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT id, provider, total_cases, metrics_json, results_json, created_at FROM benchmark_runs ORDER BY created_at DESC LIMIT 20')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    provider: String(r.provider),
    totalCases: Number(r.total_cases),
    metrics: JSON.parse(String(r.metrics_json)) as Record<string, unknown>,
    results: JSON.parse(String(r.results_json)) as unknown[],
    createdAt: String(r.created_at),
  }));
}
