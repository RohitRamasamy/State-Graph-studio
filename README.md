# StateGraph Studio

**AI-Powered State Transition Intelligence Platform**

> *Describe any system in plain English. Understand its behavior. Generate, validate, edit, simulate, and export a complete formal state machine model.*

[![Next.js](https://img.shields.io/badge/Next.js-16.5-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React Flow](https://img.shields.io/badge/React_Flow-v13-FF0072)](https://reactflow.dev/)
[![ELK.js](https://img.shields.io/badge/Layout-ELK.js_Orthogonal-4F46E5)](https://eclipse.dev/elk/)
[![Tests](https://img.shields.io/badge/Tests-27%2F27_Passing-10B981)](tests/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Overview

**StateGraph Studio** turns unstructured ideas and technical requirements into formally validated, interactive state transition models—not fragile text-to-Mermaid prompts.

You interact with it as effortlessly as ChatGPT or Gemini: type a brief idea like *"fire sensing machine"* or a full business specification, and StateGraph Studio immediately synthesizes a canonical statechart (transparently marking any auto-filled defaults as `ASSUMED`), validates it with an independent 20-check formal verifier, lays it out using **ELK.js orthogonal routing**, and lets you **simulate**, **edit**, **query**, and **export** it to **W3C SCXML**, **XState v5**, **Mermaid**, **JSON**, **PNG**, **SVG**, and **PDF**.

---

## System Architecture

```mermaid
flowchart LR
    A[Natural Language Idea / Spec] --> B[4-Way Classifier & Security Boundary]
    B --> C{AI Synthesis Engine}
    C -->|OpenAI / Gemini / Anthropic| D[Canonical JSON IR v1.0.0]
    C -->|Offline Dev Heuristic Mode| D
    D --> E[Independent 20-Check Validator]
    D --> F[ELK.js Orthogonal Layout Engine]
    D --> G[Statechart Simulator & Reasoning]
    F --> H[Interactive React Flow Canvas]
    H <-->|Bidirectional Sync + Undo/Redo| D
    D --> I[Exports: SCXML · XState v5 · Mermaid · PDF · SVG · PNG]
```

---

## Key Capabilities

| Pillar | Capabilities |
|---|---|
| **Conversational AI Engine** | ChatGPT/Gemini-style prompt bar with **instant auto-fill** for brief ideas (`fire sensing machine`, `ATM withdrawal`, `Traffic light controller`, `vending machine`) and **conversational follow-up refinement** (`"Add timeout path"`, `"Rename Alarm Active to Siren On"`, `"Remove Suppression Active"`). |
| **4-Way Problem Classification** | Distinguishes `VALID_STATE_BASED`, `INCOMPLETE_STATE_BASED`, `AMBIGUOUS`, and `NOT_NATURALLY_STATE_BASED` (never falsely rejecting short system names, while advising alternatives like Flowcharts/ERDs for pure algorithms or static schemas). |
| **Canonical IR (`1.0.0`)** | Versioned JSON Schema enforced via **Ajv** (`src/lib/schema/canonical.ts`). Supports flat FSM, EFSM (context variables & retry counters), hierarchical composite states, concurrent parallel regions, choice/junction/fork/join pseudostates, history (`H`/`H*`), timed (`afterMs`), and eventless transitions. |
| **Independent 20-Check Validator** | Deterministic verification of single initial state, dangling references, unique IDs, reachability, dead-ends, duplicate transitions, contradictory/overlapping guards (via safe recursive-descent AST parser with zero `eval()`), retry bounds, trap cycles, hierarchy, and parallel region soundness. |
| **Separated Quality Metrics** | Reports **Classification Confidence**, **Model Completeness**, **Structural Validation**, **Requirement Coverage**, and **Overall Quality Assessment** independently (`N/A` for non-state-based inputs). |
| **ELK.js Orthogonal Layout** | Automatic horizontal/vertical direction, LCA nested edge routing inside composite/parallel containers, outside-routed retry loops, 2D collision-free multi-line transition labels, **6 layout modes** (`Auto`, `LR`, `TB`, `Hierarchical`, `Compact`, `Radial`), and **Simple / Detailed** view switching. |
| **Interactive Statechart Simulator** | Live active-state configurations (supporting nested composite & simultaneous parallel regions), guard evaluation with exact blocked-reason diagnostics, context variable overrides, and step-by-step execution trace. |
| **Model-Grounded Reasoning** | Explain Diagram, Explain Transition, Find Missing Scenarios, Edge-Case Analysis, Improve Recommendations, Version Diff, Regenerate Selected Section, and Ask the Diagram. |
| **Visual & Executable Exports** | **Visual**: PNG (`2x`), SVG, PDF report. **Executable / Source**: Canonical JSON, W3C SCXML (`1.0`), XState v5 TypeScript, Mermaid `stateDiagram-v2`. |
| **Persistence & Security** | Embedded `node:sqlite` (`projects`, `diagrams`, `diagram_versions`, `benchmark_runs`), server-only API keys, sliding-window rate limiting, and prompt-injection XML boundaries. |

---

## Quick Start

### Prerequisites
- **Node.js `>= 22.5`** (uses Node's built-in `node:sqlite` — verified on Node `v26.0.0`)
- **npm `>= 10`**

### Installation
```bash
git clone https://github.com/RohitRamasamy/State-Graph-studio.git
cd State-Graph-studio

npm install
cp .env.example .env
```

### Run Development or Production Server
```bash
# Development mode
npm run dev

# Production build & start
npm run build
npm run start
```
Open **`http://localhost:3000`** in your browser.

---

## AI Provider Configuration

StateGraph Studio keeps all LLM credentials strictly on the server (`.env` or in-memory server configuration via the **Settings** modal—never exposed to browser bundles or `localStorage`).

| Variable | Values | Description |
|---|---|---|
| `AI_PROVIDER` | `mock_dev` \| `openai` \| `gemini` \| `anthropic` | Active generation provider (defaults to `mock_dev` if no key is set) |
| `OPENAI_API_KEY` | `sk-...` | Optional OpenAI key (`OPENAI_MODEL`, default `gpt-4.1-mini`) |
| `GEMINI_API_KEY` | `AIza...` | Optional Google Gemini key (`GEMINI_MODEL`, default `gemini-2.5-flash`) |
| `ANTHROPIC_API_KEY` | `sk-ant-...` | Optional Anthropic key (`ANTHROPIC_MODEL`, default `claude-sonnet-4-5`) |
| `DATABASE_PATH` | `./data/platform.db` | Embedded SQLite database path |

> When no external API key is configured, StateGraph Studio runs transparently in **Dev AI / Heuristic Mode (`mock_dev`)** using a deterministic domain-independent clause and statechart synthesizer.

---

## Testing & Benchmark Results

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Full Vitest suite (27 tests across 4 files)
npm run benchmark   # 30-Domain QA benchmark evaluation
```

### Verified Test & Benchmark Summary
- **Unit, Integration & Classification Tests**: `27 / 27` passing across `4` test suites ([core.test.ts](tests/core.test.ts), [classification.test.ts](tests/classification.test.ts), [layout.test.ts](tests/layout.test.ts), [benchmark.test.ts](tests/benchmark.test.ts)).
- **Visual Acceptance Suite (Cases A–F + 5 to 52-State Scalability)**: `0` sibling node overlaps, `0` transition label overlaps, and `0` edge-through-node intersections verified geometrically via `analyzeRenderedLayoutQuality`.
- **30-Domain Benchmark (`mock_dev`)**:
  - State Keyword Accuracy: **98.5%**
  - Transition Keyword Accuracy: **93.6%**
  - Guard Keyword Accuracy: **95.0%**
  - Structural Validity & Reachability: **100%** (`30 / 30`)
  - Diagram Rendering & SCXML Export: **100%** (`30 / 30`)

---

## Project Structure

```text
├── docs/
│   ├── ARCHITECTURE.md               # System architecture & canonical IR design
│   ├── API.md                        # REST endpoint reference
│   ├── DATABASE.md                   # SQLite schema documentation
│   └── TEST_AND_BENCHMARK_REPORT.md  # Full QA metrics & known limitations
├── src/
│   ├── app/
│   │   ├── api/                      # generate, validate, reason, diagrams, benchmark, settings, health
│   │   └── page.tsx                  # Workspace, Dashboard & Benchmark shell
│   ├── components/
│   │   ├── dashboard/                # Dashboard, Benchmark Runner & Settings Modal
│   │   ├── diagram/                  # React Flow canvas, custom nodes/edges & exporters
│   │   └── workspace/                # ChatGPT-style LeftPanel & Right Inspector/Simulator
│   └── lib/
│       ├── ai/                       # Multi-provider LLM router & semantic analyzer
│       ├── benchmark/                # 30-domain benchmark dataset & evaluator
│       ├── db/                       # Embedded node:sqlite persistence
│       ├── diagram/                  # ELK.js layout engine, Mermaid & SCXML/XState exporters
│       ├── guards/                   # Safe recursive-descent guard parser & AST analyzer
│       ├── reasoning/                # 8 model-grounded reasoning tools + chat refinement
│       ├── schema/                   # Canonical State Machine JSON Schema v1.0.0 (Ajv)
│       ├── security/                 # Prompt-injection guardrails & rate limiting
│       ├── simulator/                # Active-configuration statechart execution engine
│       └── validator/                # Independent 20-check formal validation engine
└── tests/                            # Core, Classification, Layout Acceptance & Benchmark suites
```

---

## Documentation

- [Technical Architecture](docs/ARCHITECTURE.md)
- [REST API Reference](docs/API.md)
- [Database Schema](docs/DATABASE.md)
- [Test & Benchmark Report](docs/TEST_AND_BENCHMARK_REPORT.md)
- [Contributing Guide](CONTRIBUTING.md)

---

## License

Released under the [MIT License](LICENSE).
