# REST API Documentation

All endpoints run on the Next.js Node.js runtime (`export const runtime = 'nodejs'`), enforce sliding-window rate limiting (`RATE_LIMIT_MAX_REQUESTS` / `RATE_LIMIT_WINDOW_MS`), validate payloads with Zod / Ajv, and never expose server-side API keys to the client.

---

## `GET /api/health`
Returns service health, SQLite connectivity, and active AI provider status.

## `GET /api/settings/status` & `POST /api/settings/status`
- `GET`: Returns `{ activeProvider, isMockDevMode, configuredProviders, models, configurationWarning }` (booleans only; never returns secrets).
- `POST`: Updates server-side in-memory provider selection or runtime API key override (`preferredProvider`, `openaiApiKey`, `geminiApiKey`, `anthropicApiKey`).

## `POST /api/generate`
Analyzes a natural-language problem description and generates a validated Canonical State Machine Model.
- **Request**:
  ```json
  {
    "problemDescription": "string",
    "name": "string (optional)",
    "analyzeOnly": false,
    "draftWithUnresolved": false,
    "providerOverride": "mock_dev | openai | gemini | anthropic (optional)",
    "clarifications": [
      { "id": "q_1", "question": "...", "status": "answered | skipped | assumed", "answer": "..." }
    ]
  }
  ```
- **Response**: `{ mode, provider, analysis, model, validation, repairAttempts, securityWarnings }`.

## `POST /api/validate`
Validates a canonical model against JSON Schema `1.0.0` and runs all 20 independent checks.
- **Request**: `{ "model": StateMachineModel }`
- **Response**: `{ "schemaValid": true, "validation": ValidationSummary }`

## `POST /api/reason`
Executes model-grounded reasoning operations (`explain_diagram`, `explain_transition`, `missing_scenarios`, `edge_cases`, `improve`, `compare_versions`, `regenerate_section`, `ask`).
- **Request**: `{ "action": "...", "model": StateMachineModel, ...actionParams }`
- **Response**: `{ "result": ... }`

## `GET /api/diagrams` & `POST /api/diagrams`
- `GET ?search=<query>`: Lists projects and saved diagrams.
- `POST`: Creates a project (`kind: "project"`) or saves a canonical diagram (`model`), automatically incrementing `modelVersion` and inserting an immutable snapshot in `diagram_versions`.

## `GET /api/diagrams/[id]` & `DELETE /api/diagrams/[id]`
- `GET`: Fetches a saved diagram and its full version history.
- `DELETE`: Deletes a diagram and its version snapshots.

## `GET /api/benchmark` & `POST /api/benchmark`
- `GET`: Returns all 30 benchmark case definitions and the latest persisted benchmark runs.
- `POST`: Executes the 30-domain benchmark suite and persists the run report to SQLite.
