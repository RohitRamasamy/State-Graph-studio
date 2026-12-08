# Technical Architecture — StateGraph Intelligence Platform

## 1. System Overview

**StateGraph Intelligence Platform** is an engineering-grade SaaS application that converts natural-language problem descriptions into formally structured, logically validated, interactively editable, and deterministically simulatable state transition models.

**Core Architectural Principle:**  
The **Canonical State Machine Model (versioned JSON Schema `1.0.0`)** is the single source of truth. Diagram renderers (React Flow + ELK/Dagre, Mermaid), the independent validation engine, the statechart simulator, AI reasoning tools, and exporters (SCXML, JSON, Mermaid, PNG, SVG, PDF) all read from and synchronize with the canonical model.

---

## 2. Technology Stack (Verified Package Versions)

| Layer | Technology | Version | Rationale |
|---|---|---|---|
| Framework | Next.js (App Router) + React + TypeScript | `16.5.1` / `19.3.1` | Unified full-stack runtime, server-side API key isolation, React 19 UI |
| Styling | Tailwind CSS + Lucide React | `4.x` / `1.89.0` | Clean precision engineering UI with utility tokens |
| Diagram Canvas | `@xyflow/react` | `13.0.3` | Interactive pan/zoom, custom statechart nodes, handles, minimap, editing |
| Graph Auto-Layout | `elkjs` + `@dagrejs/dagre` | `0.12.2` / `3.1.4` | Hierarchical compound/parallel layout (ELK) and fast DAG layout (Dagre) |
| Diagram Serialization | `mermaid` | `12.4.1` | `stateDiagram-v2` syntax generation and preview |
| Statechart Semantics | W3C SCXML / OMG UML / XState v5 aligned | `xstate 5.33.5` | Formal hierarchical, parallel, guard, action, and history semantics |
| Schema Validation | `ajv` + `zod` | `8.20.0` / `4.6.7` | Strict JSON Schema validation + TypeScript runtime boundary checks |
| Persistence | Node built-in `node:sqlite` (`DatabaseSync`) | Node `26.0.0` | Zero-native-build embedded SQLite with ACID persistence |
| Exports | `html-to-image`, `jspdf`, custom SVG/SCXML | `1.11.13` / `4.2.1` | High-DPI PNG, clean SVG, multi-section PDF, executable SCXML |
| Testing | `vitest` | `5.1.2` | Fast unit, integration, and 30-domain benchmark evaluation |

---

## 3. High-Level Architecture

```
+-------------------------------------------------------------------------+
|                           Client Workspace UI                           |
|  +------------------+  +---------------------+  +--------------------+  |
|  | Left Panel       |  | Centre Canvas       |  | Right Inspector    |  |
|  | - Problem Editor |  | - React Flow + ELK  |  | - State/Edge Edit  |  |
|  | - Clarifications |  | - Mermaid / JSON    |  | - 20-Check Audit   |  |
|  | - Async Status   |  | - Undo/Redo Stack   |  | - AI Reasoning     |  |
|  |                  |  | - Sim Highlight     |  | - Live Simulator   |  |
|  +--------+---------+  +----------+----------+  +---------+----------+  |
|           |                       |                       |             |
|           +-----------------------+-----------------------+             |
|                                   |                                     |
|                    Canonical Model Store (Client Sync)                  |
+-----------------------------------+-------------------------------------+
                                    | HTTPS / JSON API
+-----------------------------------v-------------------------------------+
|                       Next.js Server API Layer                          |
|  - Rate Limiter & Input Sanitizer (Prompt Injection Boundary)           |
|  - Server-Side Provider Router (OpenAI | Gemini | Anthropic | MockDev)  |
|  - Schema Validator (Ajv) + Bounded Repair Loop (max 2 retries)         |
|  - Independent 20-Check Formal Validation Engine                        |
|  - Deterministic Simulator & Graph-Grounded Reasoning Engine            |
|  - Persistence Layer (node:sqlite: projects, diagrams, versions, runs)  |
+-------------------------------------------------------------------------+
```

---

## 4. Canonical Intermediate Representation (Schema `1.0.0`)

Every state machine is stored as a strict JSON document validated against `canonicalModelSchema`:

- **Metadata**: `schemaVersion`, `id`, `name`, `problemDescription`, `domain`, `modellingType` (`fsm | efsm | hierarchical | uml_statechart | concurrent | non_state_based`), `modelVersion`, `nonStateBasedReasoning`, `assumptions[]`, `requirementReferences[]`, `contextVariables[]`, `clarificationQuestions[]`.
- **States[]**: `id`, `name`, `description`, `type` (`initial | normal | final | composite | parallel | choice | junction | fork | join | history_shallow | history_deep`), `isInitial`, `isFinal`, `parentId`, `entryActions[]`, `exitActions[]`, `metadata`.
- **Transitions[]**: `id`, `source`, `target`, `event`, `guard`, `guardEvaluable`, `action`, `contextUpdates[]`, `description`, `priority`, `requirementRef`, `isEventless`, `afterMs`, `isExceptionPath`.

---

## 5. Core Subsystems

### 5.1 AI Intelligence Engine (`src/lib/ai/`)
1. **Stage 1 — Problem & Ambiguity Analysis**:
   - Detects whether the problem is naturally state-based. If not, returns structured explanation + suggested alternative representation (flowchart, ER diagram, data pipeline, etc.).
   - Selects appropriate modelling paradigm (`fsm`, `efsm`, `hierarchical`, `uml_statechart`, `concurrent`).
   - Detects missing critical branches (e.g., approval without rejection, retry without cap, review without withdrawal) and produces targeted clarification questions.
2. **Stage 2 — Structured Synthesis & Bounded Repair**:
   - Supports OpenAI, Anthropic, and Google Gemini via server-side credentials.
   - When no API key is configured, runs an explicitly badged **Development / Heuristic Mode** (`mock_dev`) powered by a deterministic domain-independent NLP clause & rule extractor—never mislabeled as live LLM inference.
   - Validates output via Ajv; if structural errors exist, executes bounded repair attempts (up to 2) before returning.

### 5.2 Independent Validation Engine (`src/lib/validator/`)
Implements all 20 deterministic structural, reachability, guard-consistency, retry-logic, hierarchical, and concurrent checks categorized into:
- `critical` (structural impossibility or broken references)
- `warning` (dead-ends, unreachable states, inconsistent retries, overlapping guards)
- `info` (missing exceptional/timeout/cancel paths, optimization hints)
- `unverified_assumption` (undecidable natural-language guards or inferred business rules requiring human review)

### 5.3 Diagram Engine & Bidirectional Editor (`src/lib/diagram/`)
- Converts Canonical Model -> React Flow nodes & edges with `elkjs` hierarchical layout (auto-selecting horizontal `RIGHT` vs vertical `DOWN` layout based on graph shape) and `@dagrejs/dagre` fallback.
- Synchronizes visual edits (add/delete/rename states, rewire/add/delete transitions, self-loops, composite nesting) directly back to the canonical model with a 50-step Undo/Redo stack.
- Generates synchronized `stateDiagram-v2` Mermaid syntax.

### 5.4 Deterministic Statechart Simulator (`src/lib/simulator/`)
- Maintains an **active state configuration** (`string[]`) supporting flat, hierarchical (entering parent + default initial child), and parallel (activating all orthogonal regions simultaneously) states.
- Evaluates boolean, numeric, relational, and logical guards against live `context` variables.
- Explains blocked transitions with the exact failed guard expression and variable values.
- Executes `contextUpdates` (e.g., `increment retryCount`, `set status`) and chains eventless/choice transitions safely (loop-bounded).

### 5.5 AI Reasoning Features (`src/lib/reasoning/`)
- Graph-grounded analysis for: Explain Diagram, Explain Transition, Find Missing Scenarios, Edge-Case Analysis, Improve Diagram, Compare Versions, Regenerate Selected Section, and Ask the Diagram.
- All structural claims (reachability, retry limits, concurrent conflicts, paths to terminal states) are computed deterministically from the canonical model so answers never hallucinate non-existent states or edges.

### 5.6 Security & Reliability (`src/lib/security/`)
- Server-side API keys only (`.env` or server runtime config); never serialized in client bundles or logs.
- Input length & rate limiting per client IP.
- Prompt-injection boundary framing and strict output schema validation.
- Zero `eval()` / arbitrary code execution (custom safe recursive-descent guard expression parser!).

---

## 6. Database Schema (`node:sqlite`)

- `projects`: `(id TEXT PRIMARY KEY, name TEXT, description TEXT, created_at TEXT, updated_at TEXT)`
- `diagrams`: `(id TEXT PRIMARY KEY, project_id TEXT, name TEXT, domain TEXT, modelling_type TEXT, current_version INTEGER, model_json TEXT, created_at TEXT, updated_at TEXT)`
- `diagram_versions`: `(id TEXT PRIMARY KEY, diagram_id TEXT, version INTEGER, summary TEXT, model_json TEXT, validation_json TEXT, created_at TEXT)`
- `benchmark_runs`: `(id TEXT PRIMARY KEY, provider TEXT, total_cases INTEGER, metrics_json TEXT, results_json TEXT, created_at TEXT)`
