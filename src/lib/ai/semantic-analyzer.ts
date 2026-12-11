import {
  CANONICAL_SCHEMA_VERSION,
  toIdentifier,
  type CanonicalState,
  type CanonicalTransition,
  type ClarificationQuestion,
  type ContextVariable,
  type ModellingType,
  type ModelAssumption,
  type ProblemClassification,
  type RequirementReference,
  type StateMachineModel,
} from '@/lib/schema/canonical';

export interface ClarificationInput {
  id: string;
  question: string;
  status: 'answered' | 'skipped' | 'assumed';
  answer?: string;
}

export interface EditableAssumptionInput {
  id: string;
  statement: string;
  enabled: boolean;
}

export interface AnalysisResult {
  classification: ProblemClassification;
  classificationConfidence: number;
  classificationSummary: string;
  isStateBased: boolean;
  nonStateBasedReason?: string;
  suggestedAlternative?: string;
  detectedDomain: string;
  modellingType: ModellingType;
  clarificationQuestions: ClarificationQuestion[];
  assumptions: ModelAssumption[];
  requirementReferences: RequirementReference[];
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function parseRetryLimit(text: string): number | null {
  const numMatch = /\b(?:retry|retries|attempts?|tries)\s*(?:up\s+to\s+|max(?:imum)?\s*(?:of\s+)?|at\s+most\s+)?(\d+)\s*(?:times?|attempts?|tries)?/i.exec(
    text
  ) ?? /(\d+)\s*(?:times?|attempts?|tries)\s*(?:to\s+retry|retry|max)/i.exec(text);
  if (numMatch) return Number(numMatch[1]);

  const wordPattern = new RegExp(
    `\\b(?:retry|retries|attempts?|tries)\\s*(?:up\\s+to\\s+|at\\s+most\\s+)?(${Object.keys(NUMBER_WORDS).join('|')})\\s*(?:times?|attempts?|tries)?`,
    'i'
  );
  const wordMatch = wordPattern.exec(text);
  if (wordMatch) return NUMBER_WORDS[wordMatch[1].toLowerCase()] ?? 3;

  if (/\bretry|retries\b/i.test(text)) return 3;
  return null;
}

export function detectDomain(text: string): string {
  const rules: Array<[RegExp, string]> = [
    [/\b(fire|smoke|heat\s+sensor|sprinkler|suppression|thermostat|hvac)\b/i, 'Safety & Fire Detection'],
    [/\b(login|password|auth|otp|mfa|session|token|sso|lockout)\b/i, 'Authentication & Security'],
    [/\b(order|cart|checkout|refund|return|e-?commerce|shopping|shipping|warehouse|inventory|sku)\b/i, 'E-Commerce & Logistics'],
    [/\b(bank|atm|loan|credit|debit|withdraw|payment|transaction|fraud|insurance|claim)\b/i, 'Banking & FinTech'],
    [/\b(patient|hospital|triage|doctor|treatment|diagnosis|prescription|discharge|icu)\b/i, 'Healthcare'],
    [/\b(railway|train|ticket|booking|flight|rental|vehicle|delivery|courier|dispatch)\b/i, 'Transportation & Logistics'],
    [/\b(traffic|signal|elevator|sensor|sensing|motor|plc|conveyor|embedded|robot|firmware|valve|machine|controller)\b/i, 'Embedded & Industrial Systems'],
    [/\b(deploy|ci\/cd|build|pipeline|bug|ticket|support|network|socket|tcp|subscription)\b/i, 'Software Engineering & SaaS'],
    [/\b(college|admission|exam|student|grade|course|library|book|borrow)\b/i, 'Education & Administration'],
    [/\b(employee|onboarding|hr|leave|approval|manager|compliance)\b/i, 'Enterprise Workflows'],
  ];
  for (const [re, dom] of rules) {
    if (re.test(text)) return dom;
  }
  return 'General Systems';
}

function extractSubjectPhrase(text: string): string {
  const cleaned = text
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/^(a|an|the)\s+/i, '')
    .trim();
  if (!cleaned) return 'this system';
  const words = cleaned.split(/\s+/);
  if (words.length <= 6) {
    const article = /^[aeiou]/i.test(cleaned) ? 'an' : 'a';
    return `${article} ${cleaned.toLowerCase()}`;
  }
  return 'this system';
}

function detectSystemOrBehavioralIntent(text: string): {
  hasSystemNoun: boolean;
  hasBehavioralVerb: boolean;
  hasExplicitTransitions: boolean;
  isBroadMultiWorkflowApp: boolean;
} {
  const hasSystemNoun =
    /\b(machine|system|controller|sensor|detector|monitor|alarm|device|app|application|platform|portal|workflow|process|pipeline|engine|protocol|service|gateway|terminal|kiosk|gate|lock|valve|robot|drone|elevator|signal|light|atm|checkout|reservation|booking|admission|onboarding|tracker|manager|scheduler|server|client|socket|connection|printer|thermostat|camera|sprinkler|heater|pump|scanner|dispenser)\b/i.test(
      text
    );

  const hasBehavioralVerb =
    /\b(sense|sensing|detect|detects|monitor|monitors|activate|activates|trigger|triggers|switch|switches|control|controls|withdraw|deposit|admit|discharge|submit|review|approve|reject|retry|cancel|ship|return|verify|authenticate|lock|unlock|open|close|start|stop|reset|halt|connect|disconnect)\b/i.test(
      text
    );

  const hasExplicitTransitions =
    /\b(if|when|whenever|once|after|until|unless|then|otherwise)\b/i.test(text) ||
    text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim().length > 0).length >= 3;

  const isBroadMultiWorkflowApp =
    /\b(application|app|platform|portal|software)\b/i.test(text) &&
    text.trim().split(/\s+/).length <= 8 &&
    !/\b(if|when|once|after|step|first|then)\b/i.test(text);

  return { hasSystemNoun, hasBehavioralVerb, hasExplicitTransitions, isBroadMultiWorkflowApp };
}

function detectNonStateBased(text: string): {
  isNonState: boolean;
  reason?: string;
  suggestedAlternative?: string;
  confidence: number;
} {
  const lower = text.toLowerCase();
  const intent = detectSystemOrBehavioralIntent(text);
  const hasLifecycleRules =
    /\b(state|status|phase|stage|workflow|lifecycle|transition|if|when|once|retry|idle|pending|active|completed|failed|parallel|concurrent)\b/i.test(
      text
    );

  const nonStatePatterns: Array<[RegExp, string, string]> = [
    [
      /\b(sort\s+an\s+array|quicksort|mergesort|binary\s+search|calculate\s+fibonacci|prime\s+numbers|matrix\s+multiplication|big-?o\s+complexity|factorial|hash\s+table\s+collision)\b/i,
      'This describes a deterministic computational algorithm over data structures rather than an event-driven lifecycle of discrete persistent states.',
      'Flowchart, pseudocode, or algorithmic complexity diagram.',
    ],
    [
      /\b(database\s+schema|entity\s+relationship|foreign\s+key|one-to-many|many-to-many|normalize\s+tables|sql\s+table\s+design)\b/i,
      'This describes static relational data entities and schema relationships rather than behavioral state transitions over time.',
      'Entity-Relationship Diagram (ERD) or UML Class Diagram.',
    ],
    [
      /\b(write\s+a\s+poem|summarize\s+this\s+essay|compare\s+pros\s+and\s+cons|what\s+is\s+the\s+capital\s+of|explain\s+photosynthesis)\b/i,
      'This is an informational or creative request without discrete system states, events, or transition rules.',
      'Structured markdown document or comparison matrix.',
    ],
    [
      /\b(start\s+a\s+business|lose\s+weight|learn\s+guitar|get\s+a\s+job|plan\s+a\s+vacation|personal\s+goal)\b/i,
      'This describes an open-ended human life or entrepreneurial goal rather than a bounded technical/operational system with discrete states and formal transition triggers. (If you want a business registration or compliance approval workflow, describe the submission and review steps.)',
      'Milestone roadmap, Kanban board, or project checklist.',
    ],
  ];

  for (const [re, reason, alt] of nonStatePatterns) {
    if (re.test(lower) && !hasLifecycleRules && !intent.hasSystemNoun) {
      return { isNonState: true, reason, suggestedAlternative: alt, confidence: 88 };
    }
  }

  // Only reject ultra-short gibberish or non-system queries that have neither system nouns nor behavioral verbs
  if (
    text.trim().split(/\s+/).length < 2 &&
    !intent.hasSystemNoun &&
    !intent.hasBehavioralVerb &&
    !hasLifecycleRules
  ) {
    return {
      isNonState: true,
      reason: 'Input is a single word with no identifiable system, device, workflow, or behavioral lifecycle.',
      suggestedAlternative: 'Describe a system, device, or workflow (e.g., "fire sensing machine" or "order checkout lifecycle").',
      confidence: 80,
    };
  }

  if (!intent.hasSystemNoun && !intent.hasBehavioralVerb && !hasLifecycleRules && text.trim().split(/\s+/).length <= 8) {
    return {
      isNonState: true,
      reason: 'The description does not identify a stateful system, controller, device, or operational workflow with discrete transitions.',
      suggestedAlternative: 'Clarify the system or workflow you want to model, or use a mind map / checklist.',
      confidence: 74,
    };
  }

  return { isNonState: false, confidence: 0 };
}

function chooseModellingType(text: string): ModellingType {
  if (/\b(parallel|concurrently|simultaneously|orthogonal|meanwhile|fork|join|at\s+the\s+same\s+time)\b/i.test(text)) {
    return 'concurrent';
  }
  if (/\b(substate|nested|composite|within\s+the\s+\w+\s+phase|hierarchy|sub-?process|history)\b/i.test(text)) {
    return 'hierarchical';
  }
  if (/\b(retry|attempts?|count|balance|amount|threshold|timeout|timer|seconds?|minutes?|hours?|days?|>=|<=|<|>|temperature|sensor)\b/i.test(text)) {
    return 'efsm';
  }
  return 'fsm';
}

/**
 * Dynamically generates domain-appropriate clarification questions based on semantic facets
 * present or missing in the problem description (never a static hardcoded lookup table).
 */
function generateDynamicClarifications(
  text: string,
  intent: ReturnType<typeof detectSystemOrBehavioralIntent>,
  sentences: string[]
): ClarificationQuestion[] {
  const questions: ClarificationQuestion[] = [];
  const seen = new Set<string>();
  let qIdx = 1;

  const addQuestion = (
    question: string,
    reason: string,
    impact: 'critical' | 'optional',
    defaultAssumption: string
  ) => {
    if (seen.has(question)) return;
    seen.add(question);
    questions.push({
      id: `q_${qIdx++}`,
      question,
      reason,
      impact,
      status: 'pending',
      answer: null,
      defaultAssumption,
    });
  };

  const lower = text.toLowerCase();

  // Facet 1: Sensing / Hazard Detection / Monitoring Systems
  if (/\b(fire|smoke|sens|detect|heat|gas|alarm|monitor|sprinkler|suppression)\b/i.test(lower)) {
    const mentionsFireOrSmoke = /\b(fire|smoke|flame|heat)\b/i.test(lower);
    const mentionsTempAndSmoke = /\btemperature\b/i.test(lower) && /\bsmoke\b/i.test(lower);
    const mentionsSmokeOnly = /\bsmoke\b/i.test(lower) && !/\btemperature\b/i.test(lower);

    if (mentionsFireOrSmoke && !mentionsTempAndSmoke && !mentionsSmokeOnly) {
      addQuestion(
        'Does the machine continuously monitor temperature, smoke, or both?',
        'Sensor inputs determine transition guards and multi-sensor confirmation states.',
        'critical',
        'Continuously monitors both smoke and temperature sensors in Monitoring state.'
      );
    }

    if (!/\b(when\s+.*detected|if\s+.*detected|activates?\s+an?\s+alarm|triggers?\s+alarm)\b/i.test(lower)) {
      addQuestion(
        mentionsFireOrSmoke
          ? 'What happens when smoke or fire is detected?'
          : 'What happens when the sensor detects a threshold breach?',
        'Detection must transition into a specific alert, verification, or response state.',
        'critical',
        'Transitions from Monitoring to Alert / Smoke Detected state upon threshold breach.'
      );
    }

    if (!/\balarm\b/i.test(lower) || !/\bautomatic/i.test(lower)) {
      if (!/\bactivates?\s+an?\s+alarm\b/i.test(lower)) {
        addQuestion(
          'Does it activate an alarm automatically?',
          'Clarifies whether alarm activation is immediate or requires confirmation delay.',
          'critical',
          'Automatically activates an audible/visual alarm upon confirmed detection.'
        );
      }
    }

    if (mentionsFireOrSmoke && !/\b(suppress|sprinkler|extinguish|valve)\b/i.test(lower)) {
      addQuestion(
        'Does it activate a fire suppression system?',
        'Determines whether an automated suppression or sprinkler state should be modelled.',
        'optional',
        'Fire suppression system activates if hazard persists or reaches critical threshold.'
      );
    }

    if (!/\b(reset|silence|clear|acknowledge|recover)\b/i.test(lower)) {
      addQuestion(
        'How is the system reset after an alarm?',
        'Defines the recovery path back to normal monitoring or standby.',
        'critical',
        'Manual operator reset returns the system to Monitoring once hazard clears.'
      );
    }
  }

  // Facet 2: Cyclic Controllers (traffic lights, elevators, motors, valves)
  if (/\b(traffic|signal|light|elevator|lift|motor|valve|thermostat|conveyor)\b/i.test(lower)) {
    if (!/\b(timer|seconds?|timeout|delay|duration)\b/i.test(lower)) {
      addQuestion(
        'What timing intervals or sensor triggers govern transitions between operating states?',
        'Controllers depend on explicit timers or sensor inputs to advance states.',
        'critical',
        'Standard timed transitions advance phases sequentially.'
      );
    }
    if (!/\b(fault|emergency|maintenance|amber|halt|stop|override)\b/i.test(lower)) {
      addQuestion(
        'Is there an emergency override, fault, or maintenance mode?',
        'Safety-critical controllers require explicit fault and override states.',
        'optional',
        'A fault or emergency signal transitions the controller to Safe / Maintenance mode.'
      );
    }
  }

  // Facet 3: Financial, ATM, Payment & Authentication Systems
  if (/\b(atm|withdraw|bank|loan|payment|pay|charge|transaction|login|auth|pin)\b/i.test(lower)) {
    if (!/\b(fail|declin|error|insufficient|invalid)\b/i.test(lower)) {
      addQuestion(
        'What happens if authentication, balance check, or payment fails?',
        'Financial and auth flows require explicit failure and rejection paths.',
        'critical',
        'Failed verification transitions to Declined / Failed state.'
      );
    }
    if (!/\b(retry|retries|attempt|lock|retain)\b/i.test(lower) && /\b(atm|pin|login|auth|payment)\b/i.test(lower)) {
      addQuestion(
        'Are retries allowed on failure, and what happens when attempts are exhausted?',
        'Determines retry counter bounds and lockout or card-retention states.',
        'optional',
        'Up to 3 retry attempts allowed before lockout or cancellation.'
      );
    } else if (/\b(retry|retries|attempt)\b/i.test(lower) && parseRetryLimit(text) === null) {
      addQuestion(
        'What is the maximum number of retry attempts allowed?',
        'Retry loops must be bounded to avoid infinite retry cycles.',
        'critical',
        'Maximum 3 retry attempts before cancellation.'
      );
    }
  }

  // Facet 4: Healthcare / Admission / Triage Systems
  if (/\b(hospital|patient|admission|triage|clinic|ward|icu)\b/i.test(lower)) {
    if (!/\b(triage|emergency|urgent|ward|icu)\b/i.test(lower)) {
      addQuestion(
        'How are incoming patients triaged and routed (e.g., general ward vs emergency/ICU)?',
        'Admission routing determines conditional branching after registration.',
        'critical',
        'Triage routes patients to Emergency/ICU or General Ward based on severity.'
      );
    }
    if (!/\b(discharg|transfer|cancel)\b/i.test(lower)) {
      addQuestion(
        'What are the discharge, transfer, or cancellation outcomes?',
        'Defines terminal and exit transitions for the patient lifecycle.',
        'critical',
        'Stabilized patients transition to Discharged terminal state.'
      );
    }
  }

  // Facet 5: Broad Multi-Workflow Applications (e.g. "An online shopping application")
  if (intent.isBroadMultiWorkflowApp) {
    addQuestion(
      'Which primary lifecycle should this state machine focus on (e.g., cart & checkout, order fulfillment, or returns)?',
      'A full application contains multiple subsystems; scoping one machine keeps the model accurate.',
      'critical',
      'Models the end-to-end customer Order Checkout & Fulfillment lifecycle.'
    );
    addQuestion(
      'What happens when payment or inventory verification fails?',
      'Specifies exception and retry transitions.',
      'critical',
      'Payment failure allows retry or transitions to Cancelled.'
    );
  }

  // Facet 6: Review / Evaluation Ambiguity
  if (/\b(review|reviewed|evaluat|assess|inspect|screen|audit)\b/i.test(lower)) {
    const hasApprove = /\b(approv|accept|pass|confirm|verified|valid)\b/i.test(lower);
    const hasReject = /\b(reject|declin|deny|fail|invalid)\b/i.test(lower);
    if (!hasApprove) {
      addQuestion(
        'What happens when the review or evaluation succeeds / is approved?',
        'The problem mentions a review step without specifying the positive outcome state.',
        'critical',
        'Approved transitions to an Approved / Completed terminal state.'
      );
    }
    if (!hasReject) {
      addQuestion(
        'What happens when the review or evaluation is rejected?',
        'Failure/rejection paths are essential for logical completeness.',
        'critical',
        'Rejected transitions to a Rejected terminal state.'
      );
    }
    if (!/\b(resubmit|reapply|appeal|revise|re-?submit)\b/i.test(lower)) {
      addQuestion(
        'Can a rejected or returned item be resubmitted or revised?',
        'Determines whether rejection is terminal or loops back to submission.',
        'optional',
        'Rejection is treated as terminal unless resubmission is enabled.'
      );
    }
  }

  // Facet 7: Cancellation on Initiated Requests
  if (
    /\b(submit|submitted|apply|order|request|book|reserve|ticket)\b/i.test(lower) &&
    !/\b(withdraw|cancel|cancelled|canceled|abort)\b/i.test(lower)
  ) {
    addQuestion(
      'Can the user or initiator cancel/withdraw while the request is pending?',
      'Clarifies whether an explicit cancellation path should exist before completion.',
      'optional',
      'User cancellation is not modelled unless specified.'
    );
  }

  // Facet 8: Generic Domain-Independent Fallback for any short/underspecified system without specific facet hits
  if (questions.length === 0 && !intent.hasExplicitTransitions) {
    const subj = extractSubjectPhrase(text);
    addQuestion(
      `What is the initial idle or standby state of ${subj}?`,
      'Every state machine requires a clearly defined starting configuration.',
      'critical',
      'Starts in an Idle / Standby initial state.'
    );
    addQuestion(
      `What primary events or conditions trigger transitions in ${subj}?`,
      'Transitions require explicit triggers and guard conditions.',
      'critical',
      'Standard operational trigger transitions to Active / Processing.'
    );
    addQuestion(
      `What failure, fault, or reset transitions should ${subj} support?`,
      'Ensures safe error recovery and terminal/reset behavior.',
      'optional',
      'Fault transitions to Error state with manual Reset back to Idle.'
    );
  } else if (/\b(timeout|expire|deadline|sla)\b/i.test(lower) === false && sentences.length <= 2 && questions.length < 4) {
    addQuestion(
      'Are there any timeout or expiration rules for waiting states?',
      'Helps determine whether timed transitions (`afterMs`) should be modelled.',
      'optional',
      'No automatic expiration timeouts assumed.'
    );
  }

  return questions;
}

/**
 * Classifies and analyzes problem text for state-machine suitability, domain,
 * behavioral completeness, ambiguities, and dynamic clarification questions.
 */
export function analyzeProblemDescription(problemDescription: string): AnalysisResult {
  const nonState = detectNonStateBased(problemDescription);
  const detectedDomain = detectDomain(problemDescription);
  const subjectPhrase = extractSubjectPhrase(problemDescription);
  const intent = detectSystemOrBehavioralIntent(problemDescription);

  if (nonState.isNonState) {
    return {
      classification: 'NOT_NATURALLY_STATE_BASED',
      classificationConfidence: nonState.confidence,
      classificationSummary:
        nonState.reason || 'Input does not naturally describe a stateful system.',
      isStateBased: false,
      nonStateBasedReason: nonState.reason,
      suggestedAlternative: nonState.suggestedAlternative,
      detectedDomain,
      modellingType: 'non_state_based',
      clarificationQuestions: [],
      assumptions: [],
      requirementReferences: [],
    };
  }

  const modellingType = chooseModellingType(problemDescription);
  const sentences = problemDescription
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const requirementReferences: RequirementReference[] = sentences.map((text, idx) => ({
    id: `REQ-${idx + 1}`,
    text,
    category: detectedDomain,
  }));

  const questions = generateDynamicClarifications(problemDescription, intent, sentences);
  const criticalCount = questions.filter((q) => q.impact === 'critical').length;

  let classification: ProblemClassification = 'VALID_STATE_BASED';
  let classificationConfidence = 90;
  let classificationSummary = `I can model ${subjectPhrase} as a ${modellingType.toUpperCase()} state machine.`;

  if (intent.isBroadMultiWorkflowApp || /\b(review|reviewed)\b/i.test(problemDescription) && criticalCount >= 2 && sentences.length <= 2) {
    classification = 'AMBIGUOUS';
    classificationConfidence = 78;
    classificationSummary = `I can model ${subjectPhrase} as a state machine, but multiple interpretations or workflows are possible. Let me clarify its scope and outcomes.`;
  } else if (!intent.hasExplicitTransitions || criticalCount > 0 || sentences.length <= 1) {
    classification = 'INCOMPLETE_STATE_BASED';
    classificationConfidence = intent.hasSystemNoun ? 86 : 75;
    classificationSummary = `I can model ${subjectPhrase} as a state machine. Let me understand its operation.`;
  }

  return {
    classification,
    classificationConfidence,
    classificationSummary,
    isStateBased: true,
    detectedDomain,
    modellingType,
    clarificationQuestions: questions,
    assumptions: [],
    requirementReferences,
  };
}

function titleCase(str: string): string {
  return str
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function cleanPhraseToStateName(phrase: string): string {
  const trimmed = phrase.trim().replace(/[,.;:]+$/g, '');
  if (/\bplaces?\s+(?:an?\s+)?order\b/i.test(trimmed)) return 'Order Placed';
  if (/\bit\s+(?:should|must|will|can)\s+be\s+returned\b/i.test(trimmed)) return 'Returned';

  const cleaned = trimmed
    .replace(/^(the|a|an|this|that|its|their|our|it|they)\s+/i, '')
    .replace(
      /^(?:the\s+)?(system|customer|user|order|application|request|item|machine|process|it|they)\s+(?:is|are|gets|becomes|(?:can|should|will|must|may)\s+be)\s+/i,
      ''
    )
    .replace(/^(?:is|are|gets|becomes|(?:can|should|will|must|may)\s+be)\s+/i, '')
    .replace(/^(?:sent\s+for|moved\s+to|placed\s+in|put\s+in)\s+/i, '')
    .replace(/\b(immediately|automatically|then|next|successfully|properly)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).slice(0, 3);
  return titleCase(words.join(' ')) || 'Processing';
}

interface ExtractedStep {
  stateName: string;
  event: string;
  guard?: string | null;
  action?: string | null;
  isFinal?: boolean;
  isException?: boolean;
  reqRef: string;
  rawClause: string;
}

/**
 * Deterministic domain-independent NLP builder that parses natural language clauses
 * into a canonical StateMachineModel (used in mock_dev mode and as offline structural baseline).
 */
export function buildModelFromSemantics(params: {
  problemDescription: string;
  name?: string;
  clarifications?: ClarificationInput[];
  editedAssumptions?: EditableAssumptionInput[];
  draftWithUnresolved?: boolean;
}): StateMachineModel {
  const now = new Date().toISOString();
  const analysis = analyzeProblemDescription(params.problemDescription);
  const clarificationsMap = new Map((params.clarifications ?? []).map((c) => [c.id, c]));
  const editedAssumptionsMap = new Map((params.editedAssumptions ?? []).map((a) => [a.id, a]));

  // Merge user clarification choices into question objects & assumptions
  const resolvedQuestions: ClarificationQuestion[] = analysis.clarificationQuestions.map((q) => {
    const userReply = clarificationsMap.get(q.id);
    if (!userReply) {
      if (params.draftWithUnresolved) {
        return { ...q, status: 'assumed' };
      }
      return q;
    }
    return {
      ...q,
      status: userReply.status,
      answer: userReply.answer ?? null,
    };
  });

  // Synthesize augmented problem text incorporating ONLY answered clarifications
  // (Assumed/draft rules are processed separately so they remain clearly labelled as unverified assumptions)
  const extraRules = resolvedQuestions
    .filter((q) => q.status === 'answered' && q.answer && q.answer.trim())
    .map((q) => q.answer!.trim())
    .join('. ');

  const fullText = extraRules
    ? `${params.problemDescription.trim()}. ${extraRules}`
    : params.problemDescription.trim();

  if (!analysis.isStateBased) {
    return {
      schemaVersion: CANONICAL_SCHEMA_VERSION,
      id: `sm_${Date.now()}`,
      name: params.name?.trim() || 'Non-State-Based Analysis',
      problemDescription: params.problemDescription,
      domain: analysis.detectedDomain,
      modellingType: 'non_state_based',
      classification: analysis.classification,
      classificationConfidence: analysis.classificationConfidence,
      classificationSummary: analysis.classificationSummary,
      modelVersion: 1,
      createdAt: now,
      updatedAt: now,
      nonStateBasedReasoning: {
        isStateBased: false,
        reason: analysis.nonStateBasedReason ?? 'Not naturally state-based.',
        suggestedAlternative: analysis.suggestedAlternative ?? 'Flowchart or ERD',
      },
      assumptions: [],
      requirementReferences: [],
      contextVariables: [],
      clarificationQuestions: [],
      states: [],
      transitions: [],
    };
  }

  const assumptions: ModelAssumption[] = [...analysis.assumptions];
  for (const q of resolvedQuestions) {
    const edited = editedAssumptionsMap.get(q.id) ?? editedAssumptionsMap.get(`asm_${q.id}`);
    if (edited && !edited.enabled) continue;
    if (q.status === 'assumed' || (params.draftWithUnresolved && q.status === 'pending')) {
      assumptions.push({
        id: `asm_${q.id}`,
        statement: edited?.statement || q.defaultAssumption || `Unresolved: ${q.question}`,
        source: q.status === 'assumed' ? 'ai_inferred' : 'unresolved',
        verified: false,
        requirementRef: null,
      });
    } else if (q.status === 'answered' && q.answer) {
      assumptions.push({
        id: `asm_${q.id}`,
        statement: `Clarified (${q.question}): ${q.answer}`,
        source: 'user_confirmed',
        verified: true,
        requirementRef: null,
      });
    }
  }

  const statesMap = new Map<string, CanonicalState>();
  const transitions: CanonicalTransition[] = [];
  const contextVars = new Map<string, ContextVariable>();

  const ensureState = (
    name: string,
    opts?: {
      description?: string;
      type?: CanonicalState['type'];
      isInitial?: boolean;
      isFinal?: boolean;
      parentId?: string | null;
      entryActions?: string[];
      exitActions?: string[];
      isDraftUnresolved?: boolean;
    }
  ): CanonicalState => {
    const id = toIdentifier(name, 'state');
    let existing = statesMap.get(id);
    if (!existing) {
      existing = {
        id,
        name: titleCase(name),
        description: opts?.description ?? `State representing ${titleCase(name)}.`,
        type: opts?.type ?? (opts?.isFinal ? 'final' : 'normal'),
        isInitial: Boolean(opts?.isInitial),
        isFinal: Boolean(opts?.isFinal),
        parentId: opts?.parentId ?? null,
        entryActions: opts?.entryActions ?? [],
        exitActions: opts?.exitActions ?? [],
        metadata: opts?.isDraftUnresolved ? { isDraftUnresolved: true } : undefined,
      };
      statesMap.set(id, existing);
    } else {
      if (opts?.isFinal) {
        existing.isFinal = true;
        if (existing.type === 'normal') existing.type = 'final';
      }
      if (opts?.isInitial) existing.isInitial = true;
      if (opts?.type && existing.type === 'normal') existing.type = opts.type;
    }
    return existing;
  };

  let tSeq = 1;
  const addTransition = (paramsT: {
    source: string;
    target: string;
    event: string;
    guard?: string | null;
    guardEvaluable?: boolean;
    action?: string | null;
    contextUpdates?: CanonicalTransition['contextUpdates'];
    description?: string;
    priority?: number;
    requirementRef?: string | null;
    isEventless?: boolean;
    afterMs?: number | null;
    isExceptionPath?: boolean;
  }) => {
    const dup = transitions.find(
      (t) =>
        t.source === paramsT.source &&
        t.target === paramsT.target &&
        t.event === paramsT.event &&
        (t.guard ?? null) === (paramsT.guard ?? null)
    );
    if (dup) return dup;
    const t: CanonicalTransition = {
      id: `t_${tSeq++}`,
      source: paramsT.source,
      target: paramsT.target,
      event: paramsT.event,
      guard: paramsT.guard ?? null,
      guardEvaluable: Boolean(paramsT.guardEvaluable),
      action: paramsT.action ?? null,
      contextUpdates: paramsT.contextUpdates,
      description: paramsT.description ?? `${paramsT.source} -> ${paramsT.target}`,
      priority: paramsT.priority ?? 0,
      requirementRef: paramsT.requirementRef ?? null,
      isEventless: Boolean(paramsT.isEventless),
      afterMs: paramsT.afterMs ?? null,
      isExceptionPath: Boolean(paramsT.isExceptionPath),
    };
    transitions.push(t);
    return t;
  };

  // Detect parallel / concurrent workflows
  const parallelSplitMatch =
    /\b(?:in\s+parallel|concurrently|simultaneously)\b[^.]*?:\s*([^.]+)/i.exec(fullText) ??
    /\b(?:both|simultaneously|concurrently)\s+([a-zA-Z0-9\s]+?)\s+and\s+([a-zA-Z0-9\s]+?)(?:\s+(?:run|execute|occur|happen|proceed|start)|\.|,)/i.exec(
      fullText
    );

  // Split into sentences for clause-by-clause state extraction
  const sentences = fullText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const retryLimit = parseRetryLimit(fullText);
  if (retryLimit !== null) {
    contextVars.set('retryCount', {
      name: 'retryCount',
      type: 'number',
      initialValue: 0,
      description: 'Number of retry attempts performed.',
      isRetryCounter: true,
      maxRetries: retryLimit,
    });
  }

  // Extract domain-agnostic sequential & conditional lifecycle
  const primarySteps: ExtractedStep[] = [];
  let activeLastStateId: string | null = null;
  let verificationStateId: string | null = null;
  let retrySourceStateId: string | null = null;

  sentences.forEach((sentence, sIdx) => {
    const reqRef = `REQ-${sIdx + 1}`;
    const lower = sentence.toLowerCase();

    // Check conditional sentence: "If <cond>, <consequence>"
    const ifMatch = /^(?:if|when|whenever|once)\s+([^,]+),\s*(.+)$/i.exec(sentence);
    if (ifMatch) {
      const rawCond = ifMatch[1].trim();
      const rawConseq = ifMatch[2].trim();
      const condLower = rawCond.toLowerCase();

      const findMentionedStateId = (cond: string): string | null => {
        for (const st of statesMap.values()) {
          const idTokens = st.id.split('_').filter((w) => w.length >= 4);
          if (idTokens.some((tok) => cond.includes(tok))) {
            return st.id;
          }
        }
        return null;
      };

      // Detect "all attempts fail" / "retries exhausted"
      if (/\b(all\s+attempts?\s+fail|retries?\s+exhaust|max\s+retries?|attempts?\s+exceed)/i.test(condLower)) {
        const limit = retryLimit ?? 3;
        const tgtName = cleanPhraseToStateName(rawConseq);
        const isTerminal = /\b(cancel|fail|reject|abort|clos|lock|block|terminat|return)/i.test(rawConseq);
        const tgt = ensureState(tgtName, { isFinal: isTerminal, description: rawConseq });
        const srcId = verificationStateId ?? retrySourceStateId ?? activeLastStateId;
        if (srcId) {
          addTransition({
            source: srcId,
            target: tgt.id,
            event: 'RETRY_EXHAUSTED',
            guard: `retryCount >= ${limit}`,
            guardEvaluable: true,
            action: 'Log failure and finalize',
            description: rawConseq,
            requirementRef: reqRef,
            isExceptionPath: true,
          });
        }
        return;
      }

      // Detect retry clause: "If X fails, user can retry N times"
      if (/\b(fail|error|declin|invalid|unsuccessful)/i.test(condLower) && /\bretry|re-?attempt|try\s+again\b/i.test(rawConseq)) {
        const limit = retryLimit ?? 3;
        const srcId = verificationStateId ?? activeLastStateId;
        if (srcId) {
          const retryState = ensureState('Retry Pending', {
            description: 'Waiting for user/system retry attempt.',
          });
          retrySourceStateId = retryState.id;
          addTransition({
            source: srcId,
            target: retryState.id,
            event: 'PAYMENT_FAILED',
            guard: `retryCount < ${limit}`,
            guardEvaluable: true,
            action: 'retryCount++',
            contextUpdates: [{ variable: 'retryCount', op: 'increment', value: 1 }],
            description: rawConseq,
            requirementRef: reqRef,
            isExceptionPath: true,
          });
          addTransition({
            source: retryState.id,
            target: srcId,
            event: 'RETRY',
            guard: `retryCount <= ${limit}`,
            guardEvaluable: true,
            action: 'Re-submit attempt',
            description: 'Retry operation',
            requirementRef: reqRef,
          });
        }
        return;
      }

      // Detect "If X fails, it should be returned / rejected / cancelled"
      if (/\b(fail|error|reject|declin|invalid|timeout|expir|denied|not\s+available)/i.test(condLower)) {
        const isDelivery = /\b(deliver|ship|courier)/i.test(condLower);
        const isTerminal = /\b(cancel|reject|return|abort|fail|clos|terminat|lock|expir)/i.test(rawConseq);
        const resolvedSrcId =
          (isDelivery && statesMap.has('shipped') ? 'shipped' : null) ??
          findMentionedStateId(condLower) ??
          verificationStateId ??
          activeLastStateId;
        const tgtName = cleanPhraseToStateName(rawConseq);
        const tgt = ensureState(tgtName, { isFinal: isTerminal, description: rawConseq });
        if (resolvedSrcId && resolvedSrcId !== tgt.id) {
          const ev = isDelivery
            ? 'DELIVERY_FAILED'
            : /\btimeout|expir/i.test(condLower)
              ? 'TIMEOUT'
              : 'FAILURE';
          addTransition({
            source: resolvedSrcId,
            target: tgt.id,
            event: ev,
            guard: `${toIdentifier(rawCond.slice(0, 28))} == true`,
            guardEvaluable: true,
            description: rawConseq,
            requirementRef: reqRef,
            isExceptionPath: true,
          });
          contextVars.set(toIdentifier(rawCond.slice(0, 28)), {
            name: toIdentifier(rawCond.slice(0, 28)),
            type: 'boolean',
            initialValue: false,
            description: `Condition: ${rawCond}`,
          });
        }
        return;
      }

      // Positive conditional branch: "If payment succeeds, order is confirmed and sent for processing"
      const clauses = rawConseq.split(/\s+and\s+(?:then\s+)?(?:is\s+|are\s+|gets\s+|sent\s+for\s+)?/i).filter(Boolean);
      let prevId = findMentionedStateId(condLower) ?? verificationStateId ?? activeLastStateId;
      const condVar = toIdentifier(rawCond.slice(0, 36));
      contextVars.set(condVar, {
        name: condVar,
        type: 'boolean',
        initialValue: true,
        description: `Condition: ${rawCond}`,
      });

      clauses.forEach((cl, cIdx) => {
        const stName = cleanPhraseToStateName(cl);
        const isTerminal =
          /\b(complet|deliver|clos|finish|approv|fulfill|done|settled|issued|reimburs|enroll)/i.test(cl) &&
          cIdx === clauses.length - 1;
        const st = ensureState(stName, { isFinal: isTerminal, description: cl.trim() });
        if (prevId && prevId !== st.id) {
          addTransition({
            source: prevId,
            target: st.id,
            event: cIdx === 0 ? toIdentifier(rawCond.slice(0, 36)).toUpperCase() : `PROCEED_TO_${st.id.toUpperCase()}`,
            guard: cIdx === 0 ? `${condVar} == true` : null,
            guardEvaluable: cIdx === 0,
            description: cl.trim(),
            requirementRef: reqRef,
          });
        }
        prevId = st.id;
        activeLastStateId = st.id;
      });
      return;
    }

    // Standard declarative / sequential step sentence
    // Detect "checks whether X" / "verifies X"
    if (/\b(checks?\s+whether|verif|validat|evaluat|review|authenticat)\b/i.test(lower)) {
      const checkName = /\bpayment\b/i.test(lower)
        ? 'Payment Verification'
        : /\bauth|credential|password|otp\b/i.test(lower)
          ? 'Credential Verification'
          : /\breview\b/i.test(lower)
            ? 'Under Review'
            : cleanPhraseToStateName(sentence);
      const st = ensureState(checkName, { description: sentence });
      if (activeLastStateId && activeLastStateId !== st.id) {
        addTransition({
          source: activeLastStateId,
          target: st.id,
          event: `START_${st.id.toUpperCase()}`,
          description: sentence,
          requirementRef: reqRef,
        });
      }
      verificationStateId = st.id;
      activeLastStateId = st.id;
      return;
    }

    // Detect multi-action sensing/event phrase: "A machine that detects smoke and activates an alarm."
    const detectActMatch =
      /\b(?:detects?|senses?|monitors?)\s+([^.,]+?)\s+and\s+(?:activates?|triggers?|sounds?|opens?|closes?|starts?|stops?|sends?)\s+([^.]+)/i.exec(
        sentence
      );
    if (detectActMatch) {
      const triggerObj = detectActMatch[1].trim().replace(/^(?:a|an|the)\s+/i, '');
      const actObj = detectActMatch[2].trim().replace(/^(?:a|an|the)\s+/i, '');
      const monState = ensureState('Monitoring', {
        isInitial: statesMap.size === 0,
        description: `Continuously monitoring for ${triggerObj}.`,
      });
      const detState = ensureState(`${titleCase(triggerObj)} Detected`, {
        description: `Triggered when ${triggerObj} is detected.`,
      });
      const actState = ensureState(`${titleCase(actObj)} Active`, {
        description: `Action state: activates ${actObj}.`,
      });
      addTransition({
        source: monState.id,
        target: detState.id,
        event: `${toIdentifier(triggerObj).toUpperCase()}_DETECTED`,
        description: `Detects ${triggerObj}`,
        requirementRef: reqRef,
      });
      addTransition({
        source: detState.id,
        target: actState.id,
        event: `ACTIVATE_${toIdentifier(actObj).toUpperCase()}`,
        description: `Activates ${actObj}`,
        requirementRef: reqRef,
      });
      activeLastStateId = actState.id;
      return;
    }

    // Split "A and B" only when two distinct lifecycle actions occur
    const stName = cleanPhraseToStateName(sentence);
    const isFirst = statesMap.size === 0;
    const isLikelyFinal =
      /\b(complet|finish|closed|discharged|archived|settled|delivered|returned|cancelled|terminated)\b/i.test(
        lower
      ) && sIdx === sentences.length - 1;

    const st = ensureState(stName, {
      isInitial: isFirst,
      isFinal: isLikelyFinal,
      description: sentence,
    });

    if (activeLastStateId && activeLastStateId !== st.id) {
      const ev = toIdentifier(stName).toUpperCase();
      addTransition({
        source: activeLastStateId,
        target: st.id,
        event: ev,
        description: sentence,
        requirementRef: reqRef,
      });
    }
    activeLastStateId = st.id;
    primarySteps.push({ stateName: st.name, event: toIdentifier(stName).toUpperCase(), reqRef, rawClause: sentence });
  });

  // Handle parallel workflow if detected
  if (analysis.modellingType === 'concurrent' && parallelSplitMatch) {
    const parallelParent = ensureState('Concurrent Execution', {
      type: 'parallel',
      description: 'Parallel execution container with orthogonal active regions.',
    });
    const branches = parallelSplitMatch[1]
      .replace(/\s+(?:execute|run|occur|happen)\s+(?:concurrently|simultaneously|in\s+parallel).*$/i, '')
      .split(/,|and/i)
      .map((b) => b.trim())
      .filter((b) => b.length > 2)
      .slice(0, 3);
    const regionNames = branches.length >= 2 ? branches : ['Region A', 'Region B'];

    regionNames.forEach((rName, idx) => {
      const region = ensureState(`${rName} Region`, {
        type: 'composite',
        parentId: parallelParent.id,
        description: `Orthogonal region for ${rName}.`,
      });
      ensureState(`${rName} Active`, {
        isInitial: true,
        parentId: region.id,
        description: `Active execution in ${rName}.`,
      });
      const done = ensureState(`${rName} Complete`, {
        isFinal: true,
        parentId: region.id,
        description: `Completed ${rName}.`,
      });
      addTransition({
        source: toIdentifier(`${rName} Active`),
        target: done.id,
        event: `COMPLETE_REGION_${idx + 1}`,
        description: `Complete ${rName}`,
      });
    });

    const firstTop = Array.from(statesMap.values()).find((s) => !s.parentId && s.id !== parallelParent.id);
    if (firstTop) {
      addTransition({
        source: firstTop.id,
        target: parallelParent.id,
        event: 'BEGIN_PARALLEL',
        description: 'Enter concurrent regions',
      });
    }
  }

  // Incorporate draft/unresolved branches or edited assumptions ONLY when explicitly assumed/drafted
  for (const a of assumptions) {
    if (a.verified) continue;
    const stmt = a.statement.toLowerCase();
    if (
      /monitoring|standby|idle/i.test(stmt) &&
      /\b(fire|smoke|sens|detect|monitor|alarm)\b/i.test(fullText) &&
      !statesMap.has('monitoring') &&
      !statesMap.has('idle')
    ) {
      const baseEntries = Array.from(statesMap.entries());
      const mon = ensureState('Monitoring', {
        isInitial: true,
        description: `Assumed initial state: ${a.statement}`,
        isDraftUnresolved: true,
      });
      if (baseEntries.length === 1 && transitions.length === 0) {
        // Replace bare unlabelled system-title placeholder state with Monitoring in draft mode
        statesMap.delete(baseEntries[0][0]);
      } else if (baseEntries.length > 0 && baseEntries[0][0] !== mon.id) {
        addTransition({
          source: mon.id,
          target: baseEntries[0][0],
          event: 'EVENT_TRIGGERED',
          description: 'Assumed transition from Monitoring',
        });
      }
      activeLastStateId = mon.id;
    }
    if (/\balarm\b/i.test(stmt) && !statesMap.has('alarm_active')) {
      const alarm = ensureState('Alarm Active', {
        description: `Assumed state: ${a.statement}`,
        isDraftUnresolved: true,
      });
      const src: string | null = activeLastStateId ?? Array.from(statesMap.keys())[0] ?? null;
      if (src && src !== alarm.id) {
        addTransition({
          source: src,
          target: alarm.id,
          event: 'HAZARD_DETECTED',
          action: 'Activate audible & visual alarm (assumed)',
          description: a.statement,
        });
        activeLastStateId = alarm.id;
      }
    }
    if (/\bsuppress|sprinkler/i.test(stmt) && !statesMap.has('suppression_active')) {
      const sup = ensureState('Suppression Active', {
        description: `Assumed state: ${a.statement}`,
        isDraftUnresolved: true,
      });
      const src = statesMap.has('alarm_active') ? 'alarm_active' : activeLastStateId;
      if (src && src !== sup.id) {
        addTransition({
          source: src,
          target: sup.id,
          event: 'ESCALATE_SUPPRESSION',
          action: 'Activate fire suppression (assumed)',
          description: a.statement,
        });
      }
    }
    if (/\breset|recover/i.test(stmt)) {
      const resetTarget =
        statesMap.has('monitoring')
          ? 'monitoring'
          : statesMap.has('idle')
            ? 'idle'
            : Array.from(statesMap.keys())[0];
      const src = activeLastStateId ?? Array.from(statesMap.keys()).slice(-1)[0];
      if (resetTarget && src && src !== resetTarget) {
        addTransition({
          source: src,
          target: resetTarget,
          event: 'OPERATOR_RESET',
          action: 'Reset system after hazard cleared (assumed)',
          description: a.statement,
        });
      }
    }
  }

  // General intelligent gap-filling when user gave a brief idea (e.g., "ATM withdrawal", "Traffic light", "Vending machine")
  // and requested/auto-accepted a preliminary draft model
  if (params.draftWithUnresolved && statesMap.size <= 2) {
    const lowerText = fullText.toLowerCase();
    const clearBarePlaceholder = () => {
      if (transitions.length === 0 && statesMap.size === 1) {
        statesMap.clear();
      }
    };

    if (/\b(traffic|signal)\b/i.test(lowerText) && !statesMap.has('red')) {
      clearBarePlaceholder();
      const red = ensureState('Red', { isInitial: true, description: 'Stop signal phase (assumed).', isDraftUnresolved: true });
      const green = ensureState('Green', { description: 'Go signal phase (assumed).', isDraftUnresolved: true });
      const yellow = ensureState('Yellow', { description: 'Caution transition phase (assumed).', isDraftUnresolved: true });
      const amber = ensureState('Flashing Amber', { description: 'Fault / maintenance mode (assumed).', isDraftUnresolved: true });
      addTransition({ source: red.id, target: green.id, event: 'TIMER_EXPIRED', afterMs: 30000, description: 'Red timer elapsed' });
      addTransition({ source: green.id, target: yellow.id, event: 'TIMER_EXPIRED', afterMs: 25000, description: 'Green timer elapsed' });
      addTransition({ source: yellow.id, target: red.id, event: 'TIMER_EXPIRED', afterMs: 5000, description: 'Yellow timer elapsed' });
      addTransition({ source: red.id, target: amber.id, event: 'FAULT', isExceptionPath: true, description: 'Signal fault override' });
      addTransition({ source: amber.id, target: red.id, event: 'REPAIRED', description: 'Return to normal cycle' });
    } else if (/\b(atm|withdraw)\b/i.test(lowerText) && !statesMap.has('pin_verification')) {
      clearBarePlaceholder();
      const card = ensureState('Card Inserted', { isInitial: true, description: 'Awaiting PIN entry (assumed).', isDraftUnresolved: true });
      const pin = ensureState('PIN Verification', { description: 'Verifying customer PIN (assumed).', isDraftUnresolved: true });
      const bal = ensureState('Balance Check', { description: 'Checking account funds (assumed).', isDraftUnresolved: true });
      const cash = ensureState('Cash Dispensed', { isFinal: true, description: 'Withdrawal completed (assumed).', isDraftUnresolved: true });
      const retained = ensureState('Card Retained', { isFinal: true, description: 'Max PIN attempts exceeded (assumed).', isDraftUnresolved: true });
      const declined = ensureState('Declined', { isFinal: true, description: 'Insufficient funds (assumed).', isDraftUnresolved: true });
      contextVars.set('retryCount', { name: 'retryCount', type: 'number', initialValue: 0, description: 'PIN retry counter (assumed).', isRetryCounter: true, maxRetries: 3 });
      addTransition({ source: card.id, target: pin.id, event: 'ENTER_PIN', description: 'Submit PIN' });
      addTransition({ source: pin.id, target: pin.id, event: 'PIN_INVALID', guard: 'retryCount < 3', guardEvaluable: true, action: 'retryCount++', contextUpdates: [{ variable: 'retryCount', op: 'increment', value: 1 }], isExceptionPath: true, description: 'Retry PIN up to 3 times' });
      addTransition({ source: pin.id, target: retained.id, event: 'PIN_LOCKOUT', guard: 'retryCount >= 3', guardEvaluable: true, isExceptionPath: true, description: 'Retain card after 3 failures' });
      addTransition({ source: pin.id, target: bal.id, event: 'PIN_VALID', guard: 'retryCount < 3', guardEvaluable: true, description: 'PIN verified' });
      addTransition({ source: bal.id, target: cash.id, event: 'FUNDS_OK', description: 'Sufficient balance' });
      addTransition({ source: bal.id, target: declined.id, event: 'INSUFFICIENT_FUNDS', isExceptionPath: true, description: 'Decline withdrawal' });
    } else if (/\b(hospital|patient|admission|triage)\b/i.test(lowerText) && !statesMap.has('triage_assessment')) {
      clearBarePlaceholder();
      const reg = ensureState('Registered', { isInitial: true, description: 'Patient registered at intake (assumed).', isDraftUnresolved: true });
      const tri = ensureState('Triage Assessment', { description: 'Evaluating urgency (assumed).', isDraftUnresolved: true });
      const icu = ensureState('Emergency ICU', { description: 'Critical care unit (assumed).', isDraftUnresolved: true });
      const ward = ensureState('General Ward', { description: 'Standard inpatient care (assumed).', isDraftUnresolved: true });
      const dis = ensureState('Discharged', { isFinal: true, description: 'Patient discharged (assumed).', isDraftUnresolved: true });
      addTransition({ source: reg.id, target: tri.id, event: 'START_TRIAGE', description: 'Begin triage' });
      addTransition({ source: tri.id, target: icu.id, event: 'CRITICAL_PRIORITY', guard: 'isEmergency == true', guardEvaluable: true, description: 'Route to ICU' });
      addTransition({ source: tri.id, target: ward.id, event: 'STANDARD_PRIORITY', guard: 'isEmergency == false', guardEvaluable: true, description: 'Route to General Ward' });
      addTransition({ source: icu.id, target: dis.id, event: 'DISCHARGE', description: 'Discharge after stabilization' });
      addTransition({ source: ward.id, target: dis.id, event: 'DISCHARGE', description: 'Discharge patient' });
      contextVars.set('isEmergency', { name: 'isEmergency', type: 'boolean', initialValue: false, description: 'Emergency triage flag (assumed).' });
    } else if (/\b(shopping|e-?commerce|store|cart|checkout)\b/i.test(lowerText) && !statesMap.has('order_placed')) {
      clearBarePlaceholder();
      const cart = ensureState('Cart & Checkout', { isInitial: true, description: 'Items selected for checkout (assumed).', isDraftUnresolved: true });
      const pay = ensureState('Payment Verification', { description: 'Authorizing payment (assumed).', isDraftUnresolved: true });
      const proc = ensureState('Processing', { description: 'Preparing order for shipment (assumed).', isDraftUnresolved: true });
      const ship = ensureState('Shipped', { description: 'In transit to customer (assumed).', isDraftUnresolved: true });
      const del = ensureState('Delivered', { isFinal: true, description: 'Order delivered (assumed).', isDraftUnresolved: true });
      const can = ensureState('Cancelled', { isFinal: true, description: 'Order cancelled (assumed).', isDraftUnresolved: true });
      contextVars.set('retryCount', { name: 'retryCount', type: 'number', initialValue: 0, description: 'Payment retry counter (assumed).', isRetryCounter: true, maxRetries: 3 });
      addTransition({ source: cart.id, target: pay.id, event: 'PLACE_ORDER', description: 'Submit checkout' });
      addTransition({ source: pay.id, target: proc.id, event: 'PAYMENT_SUCCEEDED', description: 'Payment confirmed' });
      addTransition({ source: pay.id, target: pay.id, event: 'PAYMENT_FAILED', guard: 'retryCount < 3', guardEvaluable: true, action: 'retryCount++', contextUpdates: [{ variable: 'retryCount', op: 'increment', value: 1 }], isExceptionPath: true, description: 'Retry payment' });
      addTransition({ source: pay.id, target: can.id, event: 'RETRY_EXHAUSTED', guard: 'retryCount >= 3', guardEvaluable: true, isExceptionPath: true, description: 'Cancel on payment exhaustion' });
      addTransition({ source: proc.id, target: ship.id, event: 'SHIP_ORDER', description: 'Dispatch package' });
      addTransition({ source: ship.id, target: del.id, event: 'DELIVERED', description: 'Customer received order' });
    } else if (statesMap.size <= 1) {
      clearBarePlaceholder();
      const idle = ensureState('Idle / Ready', { isInitial: true, description: `Waiting for trigger in ${params.problemDescription.trim()} (assumed).`, isDraftUnresolved: true });
      const active = ensureState('Processing', { description: 'Primary operation active (assumed).', isDraftUnresolved: true });
      const done = ensureState('Completed', { isFinal: true, description: 'Operation succeeded (assumed).', isDraftUnresolved: true });
      const err = ensureState('Failed / Cancelled', { isFinal: true, description: 'Failure or cancellation outcome (assumed).', isDraftUnresolved: true });
      addTransition({ source: idle.id, target: active.id, event: 'START', description: 'Start primary operation' });
      addTransition({ source: active.id, target: done.id, event: 'SUCCEED', description: 'Complete successfully' });
      addTransition({ source: active.id, target: err.id, event: 'FAIL_OR_CANCEL', isExceptionPath: true, description: 'Handle failure or cancellation' });
      assumptions.push({
        id: 'asm_generic_lifecycle',
        statement: 'Filled in a standard Idle -> Processing -> Completed / Failed lifecycle because operational details were not specified.',
        source: 'ai_inferred',
        verified: false,
        requirementRef: null,
      });
    }
  }

  for (const q of resolvedQuestions) {
    if ((q.status === 'assumed' || (params.draftWithUnresolved && q.status === 'pending')) && q.impact === 'critical') {
      if (/approv/i.test(q.question) && !statesMap.has('approved')) {
        const app = ensureState('Approved', {
          isFinal: true,
          description: 'Assumed approval outcome (unresolved requirement).',
          isDraftUnresolved: true,
        });
        const src = verificationStateId ?? activeLastStateId;
        if (src) {
          addTransition({
            source: src,
            target: app.id,
            event: 'APPROVE',
            guard: 'approved == true',
            guardEvaluable: true,
            description: 'Assumed approval path',
          });
          contextVars.set('approved', {
            name: 'approved',
            type: 'boolean',
            initialValue: true,
            description: 'Approval flag (assumed).',
          });
        }
      }
      if (/reject/i.test(q.question) && !statesMap.has('rejected')) {
        const rej = ensureState('Rejected', {
          isFinal: true,
          description: 'Assumed rejection outcome (unresolved requirement).',
          isDraftUnresolved: true,
        });
        const src = verificationStateId ?? activeLastStateId;
        if (src) {
          addTransition({
            source: src,
            target: rej.id,
            event: 'REJECT',
            guard: 'approved == false',
            guardEvaluable: true,
            description: 'Assumed rejection path',
            isExceptionPath: true,
          });
        }
      }
    }
  }

  // Ensure any state with outgoing transitions is not marked terminal/final
  const statesWithOutgoing = new Set(transitions.map((t) => t.source));
  for (const st of statesMap.values()) {
    if (st.isFinal && statesWithOutgoing.has(st.id)) {
      st.isFinal = false;
      if (st.type === 'final') st.type = 'normal';
    }
  }

  // Ensure exactly one initial top-level state
  const allStates = Array.from(statesMap.values());
  const topStates = allStates.filter((s) => !s.parentId);
  if (topStates.length > 0 && !topStates.some((s) => s.isInitial)) {
    topStates[0].isInitial = true;
  }

  // Ensure at least one final state if non-cyclic and states exist
  const isCyclic = /\b(traffic|signal|elevator|controller|loop|daemon|heartbeat|fire|smoke|alarm|sensor|monitoring)\b/i.test(fullText);
  if (!isCyclic && topStates.length > 1 && !allStates.some((s) => s.isFinal)) {
    const candidate = topStates[topStates.length - 1];
    if (!candidate.isInitial && transitions.filter((t) => t.source === candidate.id).length === 0) {
      candidate.isFinal = true;
      candidate.type = 'final';
    } else {
      const completed = ensureState('Completed', {
        isFinal: true,
        description: 'Terminal completed state.',
      });
      addTransition({
        source: candidate.id,
        target: completed.id,
        event: 'COMPLETE',
        description: 'Finish lifecycle',
      });
    }
  }

  const finalStatesList = Array.from(statesMap.values());
  const inferredTitle =
    params.name?.trim() ||
    `${analysis.detectedDomain.split('&')[0].trim()} State Machine`;

  return {
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    id: `sm_${Date.now()}`,
    name: inferredTitle,
    problemDescription: params.problemDescription,
    domain: analysis.detectedDomain,
    modellingType: analysis.modellingType,
    classification: analysis.classification,
    classificationConfidence: analysis.classificationConfidence,
    classificationSummary: analysis.classificationSummary,
    modelVersion: 1,
    createdAt: now,
    updatedAt: now,
    nonStateBasedReasoning: null,
    assumptions,
    requirementReferences: analysis.requirementReferences,
    contextVariables: Array.from(contextVars.values()),
    clarificationQuestions: resolvedQuestions,
    states: finalStatesList,
    transitions,
  };
}
