# Database Schema Documentation

Persistence uses Node's built-in `node:sqlite` (`DatabaseSync`) with Write-Ahead Logging (`PRAGMA journal_mode = WAL`) stored at `DATABASE_PATH` (default `./data/platform.db`).

---

## Tables

### 1. `projects`
| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `TEXT` | `PRIMARY KEY` | Project identifier (e.g., `proj_default`) |
| `name` | `TEXT` | `NOT NULL` | Display name |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` | Project summary |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp |

### 2. `diagrams`
| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `TEXT` | `PRIMARY KEY` | Machine ID matching `model.id` |
| `project_id` | `TEXT` | `NOT NULL` | Associated project ID |
| `name` | `TEXT` | `NOT NULL` | Diagram title |
| `domain` | `TEXT` | `NOT NULL` | Classified domain |
| `modelling_type` | `TEXT` | `NOT NULL` | `fsm`, `efsm`, `hierarchical`, `uml_statechart`, `concurrent`, `non_state_based` |
| `current_version` | `INTEGER` | `NOT NULL DEFAULT 1` | Latest saved version number |
| `model_json` | `TEXT` | `NOT NULL` | Serialized Canonical State Machine Model (`1.0.0`) |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp |

### 3. `diagram_versions`
| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `TEXT` | `PRIMARY KEY` | Snapshot identifier |
| `diagram_id` | `TEXT` | `NOT NULL` | Parent diagram ID |
| `version` | `INTEGER` | `NOT NULL` | Version number |
| `summary` | `TEXT` | `NOT NULL DEFAULT ''` | Change summary |
| `model_json` | `TEXT` | `NOT NULL` | Immutable canonical model snapshot |
| `validation_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | Validation summary at save time |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp |

### 4. `benchmark_runs`
| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `TEXT` | `PRIMARY KEY` | Benchmark run ID |
| `provider` | `TEXT` | `NOT NULL` | `mock_dev`, `openai`, `gemini`, or `anthropic` |
| `total_cases` | `INTEGER` | `NOT NULL` | Number of benchmark cases evaluated |
| `metrics_json` | `TEXT` | `NOT NULL` | Aggregate accuracy and validity metrics |
| `results_json` | `TEXT` | `NOT NULL` | Per-case evaluation results |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp |
