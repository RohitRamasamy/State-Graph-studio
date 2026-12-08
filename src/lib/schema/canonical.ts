import Ajv, { type ErrorObject } from 'ajv';

export const CANONICAL_SCHEMA_VERSION = '1.0.0' as const;

export type ModellingType =
  | 'fsm'
  | 'efsm'
  | 'hierarchical'
  | 'uml_statechart'
  | 'concurrent'
  | 'non_state_based';

export type ProblemClassification =
  | 'VALID_STATE_BASED'
  | 'INCOMPLETE_STATE_BASED'
  | 'AMBIGUOUS'
  | 'NOT_NATURALLY_STATE_BASED';

export type StateNodeType =
  | 'initial'
  | 'normal'
  | 'final'
  | 'composite'
  | 'parallel'
  | 'choice'
  | 'junction'
  | 'fork'
  | 'join'
  | 'history_shallow'
  | 'history_deep';

export type AssumptionSource = 'ai_inferred' | 'user_confirmed' | 'unresolved';

export interface ModelAssumption {
  id: string;
  statement: string;
  source: AssumptionSource;
  verified: boolean;
  requirementRef?: string | null;
}

export interface RequirementReference {
  id: string;
  text: string;
  category?: string;
}

export type ContextVarType = 'number' | 'string' | 'boolean' | 'enum' | 'object';

export interface ContextVariable {
  name: string;
  type: ContextVarType;
  initialValue: number | string | boolean | Record<string, unknown> | null;
  description: string;
  isRetryCounter?: boolean;
  maxRetries?: number | null;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  reason: string;
  impact: 'critical' | 'optional';
  status: 'pending' | 'answered' | 'skipped' | 'assumed';
  answer?: string | null;
  defaultAssumption?: string | null;
}

export interface StateMetadata {
  color?: string;
  requirementRef?: string | null;
  isDraftUnresolved?: boolean;
  position?: { x: number; y: number };
}

export interface CanonicalState {
  id: string;
  name: string;
  description: string;
  type: StateNodeType;
  isInitial: boolean;
  isFinal: boolean;
  parentId: string | null;
  entryActions: string[];
  exitActions: string[];
  metadata?: StateMetadata;
}

export interface ContextUpdate {
  variable: string;
  op: 'set' | 'increment' | 'decrement' | 'reset';
  value?: number | string | boolean | null;
}

export interface CanonicalTransition {
  id: string;
  source: string;
  target: string;
  event: string;
  guard: string | null;
  guardEvaluable: boolean;
  action: string | null;
  contextUpdates?: ContextUpdate[];
  description: string;
  priority: number;
  requirementRef: string | null;
  isEventless: boolean;
  afterMs?: number | null;
  isExceptionPath?: boolean;
}

export interface NonStateBasedReasoning {
  isStateBased: boolean;
  reason: string;
  suggestedAlternative: string;
}

export interface StateMachineModel {
  schemaVersion: string;
  id: string;
  name: string;
  problemDescription: string;
  domain: string;
  modellingType: ModellingType;
  classification?: ProblemClassification;
  classificationConfidence?: number;
  classificationSummary?: string;
  modelVersion: number;
  createdAt: string;
  updatedAt: string;
  nonStateBasedReasoning?: NonStateBasedReasoning | null;
  assumptions: ModelAssumption[];
  requirementReferences: RequirementReference[];
  contextVariables: ContextVariable[];
  clarificationQuestions: ClarificationQuestion[];
  states: CanonicalState[];
  transitions: CanonicalTransition[];
}

export const canonicalModelJsonSchema = {
  type: 'object',
  required: [
    'schemaVersion',
    'id',
    'name',
    'problemDescription',
    'domain',
    'modellingType',
    'modelVersion',
    'assumptions',
    'requirementReferences',
    'contextVariables',
    'clarificationQuestions',
    'states',
    'transitions',
  ],
  additionalProperties: false,
  properties: {
    schemaVersion: { type: 'string', minLength: 1 },
    id: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1 },
    problemDescription: { type: 'string' },
    domain: { type: 'string', minLength: 1 },
    modellingType: {
      type: 'string',
      enum: ['fsm', 'efsm', 'hierarchical', 'uml_statechart', 'concurrent', 'non_state_based'],
    },
    classification: {
      type: 'string',
      enum: [
        'VALID_STATE_BASED',
        'INCOMPLETE_STATE_BASED',
        'AMBIGUOUS',
        'NOT_NATURALLY_STATE_BASED',
      ],
    },
    classificationConfidence: { type: 'number', minimum: 0, maximum: 100 },
    classificationSummary: { type: 'string' },
    modelVersion: { type: 'integer', minimum: 1 },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
    nonStateBasedReasoning: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          required: ['isStateBased', 'reason', 'suggestedAlternative'],
          properties: {
            isStateBased: { type: 'boolean' },
            reason: { type: 'string' },
            suggestedAlternative: { type: 'string' },
          },
          additionalProperties: false,
        },
      ],
    },
    assumptions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'statement', 'source', 'verified'],
        properties: {
          id: { type: 'string', minLength: 1 },
          statement: { type: 'string', minLength: 1 },
          source: { type: 'string', enum: ['ai_inferred', 'user_confirmed', 'unresolved'] },
          verified: { type: 'boolean' },
          requirementRef: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
        additionalProperties: false,
      },
    },
    requirementReferences: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'text'],
        properties: {
          id: { type: 'string', minLength: 1 },
          text: { type: 'string', minLength: 1 },
          category: { type: 'string' },
        },
        additionalProperties: false,
      },
    },
    contextVariables: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'type', 'initialValue', 'description'],
        properties: {
          name: { type: 'string', minLength: 1 },
          type: { type: 'string', enum: ['number', 'string', 'boolean', 'enum', 'object'] },
          initialValue: {},
          description: { type: 'string' },
          isRetryCounter: { type: 'boolean' },
          maxRetries: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
        },
        additionalProperties: false,
      },
    },
    clarificationQuestions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'question', 'reason', 'impact', 'status'],
        properties: {
          id: { type: 'string', minLength: 1 },
          question: { type: 'string', minLength: 1 },
          reason: { type: 'string' },
          impact: { type: 'string', enum: ['critical', 'optional'] },
          status: { type: 'string', enum: ['pending', 'answered', 'skipped', 'assumed'] },
          answer: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          defaultAssumption: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
        additionalProperties: false,
      },
    },
    states: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'name', 'description', 'type', 'isInitial', 'isFinal', 'parentId', 'entryActions', 'exitActions'],
        properties: {
          id: { type: 'string', minLength: 1 },
          name: { type: 'string', minLength: 1 },
          description: { type: 'string' },
          type: {
            type: 'string',
            enum: [
              'initial',
              'normal',
              'final',
              'composite',
              'parallel',
              'choice',
              'junction',
              'fork',
              'join',
              'history_shallow',
              'history_deep',
            ],
          },
          isInitial: { type: 'boolean' },
          isFinal: { type: 'boolean' },
          parentId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          entryActions: { type: 'array', items: { type: 'string' } },
          exitActions: { type: 'array', items: { type: 'string' } },
          metadata: {
            type: 'object',
            properties: {
              color: { type: 'string' },
              requirementRef: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              isDraftUnresolved: { type: 'boolean' },
              position: {
                type: 'object',
                required: ['x', 'y'],
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                },
                additionalProperties: false,
              },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
    transitions: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'source',
          'target',
          'event',
          'guard',
          'guardEvaluable',
          'action',
          'description',
          'priority',
          'requirementRef',
          'isEventless',
        ],
        properties: {
          id: { type: 'string', minLength: 1 },
          source: { type: 'string', minLength: 1 },
          target: { type: 'string', minLength: 1 },
          event: { type: 'string' },
          guard: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          guardEvaluable: { type: 'boolean' },
          action: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          contextUpdates: {
            type: 'array',
            items: {
              type: 'object',
              required: ['variable', 'op'],
              properties: {
                variable: { type: 'string', minLength: 1 },
                op: { type: 'string', enum: ['set', 'increment', 'decrement', 'reset'] },
                value: {},
              },
              additionalProperties: false,
            },
          },
          description: { type: 'string' },
          priority: { type: 'integer' },
          requirementRef: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          isEventless: { type: 'boolean' },
          afterMs: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
          isExceptionPath: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    },
  },
} as const;

const ajv = new Ajv({ allErrors: true, strict: false });
const compiledSchemaValidator = ajv.compile(canonicalModelJsonSchema);

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
  rawErrors?: ErrorObject[] | null;
}

/** Validates a candidate object against the Canonical State Machine JSON Schema v1.0.0. */
export function validateCanonicalSchema(candidate: unknown): SchemaValidationResult {
  const valid = compiledSchemaValidator(candidate);
  if (valid) {
    return { valid: true, errors: [], rawErrors: null };
  }
  const errors = (compiledSchemaValidator.errors ?? []).map((err) => {
    const path = err.instancePath || '(root)';
    return `${path}: ${err.message ?? 'schema mismatch'}`;
  });
  return { valid: false, errors, rawErrors: compiledSchemaValidator.errors };
}

/** Sanitizes an arbitrary string into a stable state/transition identifier slug. */
export function toIdentifier(input: string, fallback = 'item'): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `s_${cleaned}` : cleaned;
}

/** Creates a minimal empty canonical state machine model. */
export function createEmptyModel(params?: {
  id?: string;
  name?: string;
  problemDescription?: string;
  domain?: string;
}): StateMachineModel {
  const now = new Date().toISOString();
  return {
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    id: params?.id ?? `sm_${Date.now()}`,
    name: params?.name ?? 'Untitled State Machine',
    problemDescription: params?.problemDescription ?? '',
    domain: params?.domain ?? 'General',
    modellingType: 'fsm',
    modelVersion: 1,
    createdAt: now,
    updatedAt: now,
    nonStateBasedReasoning: null,
    assumptions: [],
    requirementReferences: [],
    contextVariables: [],
    clarificationQuestions: [],
    states: [
      {
        id: 'idle',
        name: 'Idle',
        description: 'Initial waiting state.',
        type: 'normal',
        isInitial: true,
        isFinal: false,
        parentId: null,
        entryActions: [],
        exitActions: [],
      },
    ],
    transitions: [],
  };
}
