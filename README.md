# StateGraph Studio — AI State Transition Intelligence Platform

> *"Describe any system. Understand its behavior. Generate its complete state transition model instantly."*

StateGraph Studio is a full-stack state machine engineering platform built with **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **React Flow (`@xyflow/react`)**, **ELK.js / Dagre**, **Ajv**, **Node built-in SQLite (`node:sqlite`)**, and **Vitest**.

---

## Core Capabilities

1. **Canonical Intermediate Representation (`1.0.0`)**: Strict versioned JSON Schema (`src/lib/schema/canonical.ts`) validated via Ajv. Free-form diagram syntax is never used as the source of truth.
2. **Multi-Provider AI Intelligence Engine (`src/lib/ai/`)**:
   - Supports **OpenAI**, **Google Gemini**, and **Anthropic Claude** via server-side credentials with structured JSON output and up to 2 bounded repair attempts.
   - Includes an explicitly badged **Development / Heuristic Mode (`mock_dev`)** using a deterministic domain-independent clause & rule parser when no API key is configured.
   - Detects non-state-based inputs (e.g., sorting algorithms, static ERDs) and suggests appropriate alternatives.
   - Detects ambiguities and presents targeted clarification questions (Answer, Skip, Accept Assumption, or Generate Draft with Unresolved Marked).
3. **Independent 20-Check Validation Engine (`src/lib/validator/engine.ts`)**:
   - Checks single initial state, dangling transition references, unique IDs, final-state integrity, reachability, dead-ends, missing pseudostate branches, duplicate transitions, contradictory/overlapping guards, invalid conditions, missing exceptional paths, retry bounds, terminal conditions, unreachable final states, trap cycles, hierarchy, and parallel region validity.
   - Categorizes issues into `critical`, `warning`, `info`, and `unverified_assumption`, flagging non-formal guards as requiring human review.
4. **Interactive Diagram & Bidirectional Editor (`src/components/diagram/`)**:
   - Custom React Flow nodes for Initial, Normal, Final, Composite, Parallel, Choice/Junction, Fork/Join, and History (`H`/`H*`).
   - ELK.js hierarchical auto-layout (Auto LR/TB orientation) with Dagre fallback, minimap, zoom/pan, fit-to-screen, fullscreen, and 50-step Undo/Redo.
   - Synchronized Mermaid `stateDiagram-v2` and Canonical JSON viewers.
5. **Model-Grounded AI Reasoning (`src/lib/reasoning/engine.ts`)**:
   - Explain Diagram, Explain Transition, Find Missing Scenarios, Edge-Case Analysis, Improve Recommendations, Version Diff, Regenerate Selected Section, and Ask the Diagram.
6. **Deterministic Statechart Simulator (`src/lib/simulator/engine.ts`)**:
   - Supports flat, hierarchical composite, and simultaneous parallel orthogonal active-state configurations, safe guard evaluation, blocked-guard explanations, retry counters, and step traces.
7. **Multi-Format Exports (`src/lib/diagram/exporter.ts`, `scxml.ts`)**:
   - Visual: **PNG**, **SVG**, **PDF**.
   - Executable / Source: **Canonical JSON**, **W3C SCXML**, **XState v5 TypeScript**, **Mermaid `stateDiagram-v2`**.

---

## Installation & Running Locally

### Prerequisites
- **Node.js `>= 22.5`** (tested on Node `v26.0.0` with native `node:sqlite`)
- **npm `>= 10`**

### Setup
```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables (optional for live LLM; defaults to mock_dev)
cp .env.example .env
# Edit .env to add OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY and set AI_PROVIDER

# 3. Run development server
npm run dev
# App runs at http://localhost:3000

# 4. Production build & start
npm run build
npm run start
```

---

## Testing & 30-Domain Benchmark

```bash
# TypeScript typecheck
npm run typecheck

# Run all unit, integration, and 30-domain benchmark tests
npm test

# Run only the 30-domain benchmark suite
npm run benchmark
```

---

## Documentation Index

- [Architecture Specification](docs/ARCHITECTURE.md)
- [REST API Documentation](docs/API.md)
- [Database Schema Documentation](docs/DATABASE.md)
- [Test & Benchmark Report + Known Limitations](docs/TEST_AND_BENCHMARK_REPORT.md)
