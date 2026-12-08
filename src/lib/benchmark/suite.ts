import { generateStateMachine, type AiProviderId } from '@/lib/ai/providers';
import { buildReactFlowElements } from '@/lib/diagram/layout';
import { generateMermaidFromModel } from '@/lib/diagram/mermaid';
import { exportModelToScxml } from '@/lib/diagram/scxml';
import { validateCanonicalSchema } from '@/lib/schema/canonical';
import { createSimulationSession } from '@/lib/simulator/engine';

export interface BenchmarkCase {
  id: string;
  number: number;
  title: string;
  domain: string;
  complexity: 'simple' | 'medium' | 'complex' | 'ambiguous';
  problemDescription: string;
  expectedStateKeywords: string[];
  expectedTransitionKeywords: string[];
  expectedConditionKeywords: string[];
  expectClarificationQuestions?: boolean;
  expectConcurrent?: boolean;
}

export const BENCHMARK_CASES: BenchmarkCase[] = [
  {
    id: 'bm_01_login',
    number: 1,
    title: 'Login Authentication',
    domain: 'Authentication & Security',
    complexity: 'medium',
    problemDescription:
      'A user enters credentials to log in. The system verifies the password. If credentials are valid, the user session becomes authenticated. If verification fails, the user can retry 3 times. If all attempts fail, the account is locked.',
    expectedStateKeywords: ['verify', 'authenticated', 'retry', 'lock'],
    expectedTransitionKeywords: ['fail', 'retry', 'lock', 'valid'],
    expectedConditionKeywords: ['retry', '3'],
  },
  {
    id: 'bm_02_password_reset',
    number: 2,
    title: 'Password Reset',
    domain: 'Authentication & Security',
    complexity: 'medium',
    problemDescription:
      'A user requests a password reset. The system sends a verification token and waits for confirmation. If the token is valid, the user enters password update and the reset completes. If the token expires, the request expires.',
    expectedStateKeywords: ['reset', 'token', 'complete', 'expir'],
    expectedTransitionKeywords: ['valid', 'expir'],
    expectedConditionKeywords: ['valid', 'expir'],
  },
  {
    id: 'bm_03_atm',
    number: 3,
    title: 'ATM Withdrawal',
    domain: 'Banking & FinTech',
    complexity: 'complex',
    problemDescription:
      'A customer inserts an ATM card and enters PIN verification. If PIN fails, the user can retry 3 times. If all attempts fail, the card is retained. Once verified, the ATM checks account balance. If funds are sufficient, cash is dispensed and the transaction completes. If funds are insufficient, the withdrawal is declined.',
    expectedStateKeywords: ['pin', 'retain', 'balance', 'dispens', 'declin'],
    expectedTransitionKeywords: ['retry', 'fail', 'dispens', 'declin'],
    expectedConditionKeywords: ['retry', '3', 'sufficient', 'insufficient'],
  },
  {
    id: 'bm_04_loan',
    number: 4,
    title: 'Bank Loan Processing',
    domain: 'Banking & FinTech',
    complexity: 'complex',
    problemDescription:
      'An applicant submits a loan application. The system runs credit verification. If credit check fails, the loan is rejected. If credit passes, underwriting reviews the file. If underwriting approves, funds are disbursed and loan becomes active. If underwriting declines, the loan is rejected.',
    expectedStateKeywords: ['loan', 'credit', 'underwrit', 'disburs', 'reject'],
    expectedTransitionKeywords: ['fail', 'approv', 'declin'],
    expectedConditionKeywords: ['credit', 'approv'],
  },
  {
    id: 'bm_05_ecommerce_order',
    number: 5,
    title: 'E-Commerce Order Lifecycle',
    domain: 'E-Commerce & Logistics',
    complexity: 'complex',
    problemDescription:
      'A customer places an order. The system checks whether payment is successful. If payment succeeds, the order is confirmed and sent for processing. If payment fails, the customer can retry three times. If all attempts fail, the order is cancelled. Once processing begins, the order can be shipped. If delivery fails, it should be returned.',
    expectedStateKeywords: ['order', 'payment', 'confirm', 'process', 'ship', 'cancel', 'return'],
    expectedTransitionKeywords: ['retry', 'fail', 'cancel', 'ship', 'return'],
    expectedConditionKeywords: ['payment', 'retry', '3', 'delivery'],
  },
  {
    id: 'bm_06_payment_retry',
    number: 6,
    title: 'Payment Failure and Retry',
    domain: 'Banking & FinTech',
    complexity: 'medium',
    problemDescription:
      'A checkout initiates payment authorization. If authorization succeeds, payment is captured. If authorization fails, the gateway allows retry 3 times. If all attempts fail, payment is aborted.',
    expectedStateKeywords: ['payment', 'captur', 'retry', 'abort'],
    expectedTransitionKeywords: ['fail', 'retry', 'abort'],
    expectedConditionKeywords: ['retry', '3'],
  },
  {
    id: 'bm_07_hospital_admission',
    number: 7,
    title: 'Hospital Admission',
    domain: 'Healthcare',
    complexity: 'medium',
    problemDescription:
      'A patient arrives at reception for registration. Triage evaluates urgency. If emergency, the patient is admitted to ICU. If stable, the patient is assigned to a general ward. Once stabilized, the patient is discharged.',
    expectedStateKeywords: ['patient', 'triage', 'icu', 'ward', 'discharg'],
    expectedTransitionKeywords: ['emergency', 'stable', 'discharg'],
    expectedConditionKeywords: ['emergency', 'stable'],
  },
  {
    id: 'bm_08_patient_treatment',
    number: 8,
    title: 'Patient Treatment Workflow',
    domain: 'Healthcare',
    complexity: 'medium',
    problemDescription:
      'A doctor begins patient diagnosis. Lab tests are ordered and reviewed. Once diagnosis is confirmed, treatment is administered. If recovery is verified, the patient is discharged. If complications occur, the patient is escalated to specialist care.',
    expectedStateKeywords: ['diagnos', 'test', 'treatment', 'discharg', 'specialist'],
    expectedTransitionKeywords: ['confirm', 'verif', 'complication'],
    expectedConditionKeywords: ['recovery', 'complication'],
  },
  {
    id: 'bm_09_railway_reservation',
    number: 9,
    title: 'Railway Reservation',
    domain: 'Transportation & Logistics',
    complexity: 'medium',
    problemDescription:
      'A passenger selects a train and requests seat reservation. The system checks seat availability. If seats are available, the ticket is confirmed after payment. If seats are full, the booking enters waitlist. If the passenger cancels, the ticket is cancelled.',
    expectedStateKeywords: ['seat', 'confirm', 'waitlist', 'cancel'],
    expectedTransitionKeywords: ['avail', 'full', 'cancel'],
    expectedConditionKeywords: ['seat', 'full'],
  },
  {
    id: 'bm_10_food_delivery',
    number: 10,
    title: 'Food Delivery',
    domain: 'Transportation & Logistics',
    complexity: 'medium',
    problemDescription:
      'A customer places a food order. The restaurant prepares the meal. Once ready, a courier picks up the order for delivery. If delivery succeeds, the order is delivered. If the restaurant rejects the order, the order is cancelled.',
    expectedStateKeywords: ['food', 'prepar', 'deliver', 'cancel'],
    expectedTransitionKeywords: ['ready', 'reject', 'succeed'],
    expectedConditionKeywords: ['delivery', 'reject'],
  },
  {
    id: 'bm_11_college_admission',
    number: 11,
    title: 'College Admission',
    domain: 'Education & Administration',
    complexity: 'medium',
    problemDescription:
      'A student submits an admission application. Admissions verifies transcripts. If eligible, an offer letter is issued and student enrollment completes after fee payment. If ineligible, the application is rejected.',
    expectedStateKeywords: ['application', 'verif', 'offer', 'enroll', 'reject'],
    expectedTransitionKeywords: ['eligib', 'ineligib', 'enroll'],
    expectedConditionKeywords: ['eligib'],
  },
  {
    id: 'bm_12_employee_onboarding',
    number: 12,
    title: 'Employee Onboarding',
    domain: 'Enterprise Workflows',
    complexity: 'medium',
    problemDescription:
      'A new hire accepts an offer. HR initiates background verification. If verification fails, the offer is rescinded. If verification passes, IT provisions accounts and equipment, and onboarding completes after orientation.',
    expectedStateKeywords: ['offer', 'verif', 'provision', 'rescind', 'complet'],
    expectedTransitionKeywords: ['fail', 'pass', 'complet'],
    expectedConditionKeywords: ['verif'],
  },
  {
    id: 'bm_13_library_management',
    number: 13,
    title: 'Library Management',
    domain: 'Education & Administration',
    complexity: 'simple',
    problemDescription:
      'A book starts available on the shelf. A member borrows the book and it becomes checked out. If returned on time, it becomes available. If overdue, it enters overdue penalty state until returned.',
    expectedStateKeywords: ['book', 'check', 'overdue', 'avail'],
    expectedTransitionKeywords: ['borrow', 'return', 'overdue'],
    expectedConditionKeywords: ['overdue', 'time'],
  },
  {
    id: 'bm_14_manufacturing',
    number: 14,
    title: 'Manufacturing Workflow',
    domain: 'Embedded & Industrial Systems',
    complexity: 'medium',
    problemDescription:
      'Raw material enters assembly. The unit moves to quality inspection. If inspection passes, it goes to packaging and completed inventory. If inspection fails, it enters rework.',
    expectedStateKeywords: ['assembl', 'inspect', 'packag', 'rework'],
    expectedTransitionKeywords: ['pass', 'fail'],
    expectedConditionKeywords: ['inspection'],
  },
  {
    id: 'bm_15_traffic_signal',
    number: 15,
    title: 'Traffic Signal Controller',
    domain: 'Embedded & Industrial Systems',
    complexity: 'simple',
    problemDescription:
      'The traffic signal starts in Red state. After timer expires, it transitions to Green. After green timer expires, it transitions to Yellow. After yellow timer expires, it returns to Red. If fault occurs, it enters Flashing Amber maintenance mode.',
    expectedStateKeywords: ['red', 'green', 'yellow', 'amber'],
    expectedTransitionKeywords: ['timer', 'fault'],
    expectedConditionKeywords: ['timer', 'fault'],
  },
  {
    id: 'bm_16_elevator',
    number: 16,
    title: 'Elevator Controller',
    domain: 'Embedded & Industrial Systems',
    complexity: 'medium',
    problemDescription:
      'The elevator idles with doors closed. When a floor button is pressed, it moves to the target floor. Upon arrival, doors open for boarding and close after timeout. If emergency stop is triggered, it enters emergency halt.',
    expectedStateKeywords: ['idle', 'mov', 'door', 'emergency'],
    expectedTransitionKeywords: ['press', 'arriv', 'emergency'],
    expectedConditionKeywords: ['emergency', 'timeout'],
  },
  {
    id: 'bm_17_industrial_machine',
    number: 17,
    title: 'Industrial Machine Operation',
    domain: 'Embedded & Industrial Systems',
    complexity: 'medium',
    problemDescription:
      'The CNC machine powers on into standby. Operator starts calibration. Once calibrated, machining runs. If overheating or sensor fault occurs, it transitions to emergency shutdown. Upon job finish, it returns to standby.',
    expectedStateKeywords: ['standby', 'calibrat', 'machin', 'shutdown'],
    expectedTransitionKeywords: ['calibrat', 'fault', 'finish'],
    expectedConditionKeywords: ['overheat', 'fault'],
  },
  {
    id: 'bm_18_network_connection',
    number: 18,
    title: 'Network Connection Lifecycle',
    domain: 'Software Engineering & SaaS',
    complexity: 'medium',
    problemDescription:
      'A client socket starts disconnected and initiates handshake connecting. If handshake succeeds, connection becomes established. If connection drops, client can retry 3 times. If all attempts fail, connection is closed.',
    expectedStateKeywords: ['disconnect', 'connect', 'establish', 'retry', 'clos'],
    expectedTransitionKeywords: ['handshake', 'retry', 'fail', 'clos'],
    expectedConditionKeywords: ['handshake', 'retry', '3'],
  },
  {
    id: 'bm_19_deployment',
    number: 19,
    title: 'Software Deployment',
    domain: 'Software Engineering & SaaS',
    complexity: 'complex',
    problemDescription:
      'CI pipeline builds an artifact. Automated tests execute. If tests fail, the build is marked failed. If tests pass, staging deployment runs and awaits manual approval. Once approved, production rollout succeeds. If health checks fail, automatic rollback executes.',
    expectedStateKeywords: ['build', 'test', 'fail', 'stag', 'production', 'rollback'],
    expectedTransitionKeywords: ['fail', 'pass', 'approv', 'rollback'],
    expectedConditionKeywords: ['tests', 'health'],
  },
  {
    id: 'bm_20_bug_tracking',
    number: 20,
    title: 'Bug Tracking',
    domain: 'Software Engineering & SaaS',
    complexity: 'medium',
    problemDescription:
      'A bug is reported as New and triaged. If invalid, it is closed as wont-fix. If valid, a developer moves it to In Progress and submits a fix for QA verification. If QA passes, the bug is closed. If QA fails, it is reopened.',
    expectedStateKeywords: ['bug', 'triag', 'progress', 'qa', 'clos', 'reopen'],
    expectedTransitionKeywords: ['invalid', 'valid', 'pass', 'fail'],
    expectedConditionKeywords: ['qa', 'valid'],
  },
  {
    id: 'bm_21_insurance_claims',
    number: 21,
    title: 'Insurance Claims',
    domain: 'Banking & FinTech',
    complexity: 'medium',
    problemDescription:
      'A policyholder files a claim. Claims adjuster investigates evidence. If fraud is detected, claim is denied. If valid, payout is approved and settled.',
    expectedStateKeywords: ['claim', 'investigat', 'deni', 'settl'],
    expectedTransitionKeywords: ['fraud', 'valid', 'settl'],
    expectedConditionKeywords: ['fraud', 'valid'],
  },
  {
    id: 'bm_22_warehouse_inventory',
    number: 22,
    title: 'Warehouse Inventory',
    domain: 'E-Commerce & Logistics',
    complexity: 'simple',
    problemDescription:
      'Stock batch is received and inspected. If damaged, batch is quarantined. If intact, stock becomes available in bin. When order reserves stock, it moves to allocated and then picked for shipment.',
    expectedStateKeywords: ['stock', 'inspect', 'quarantin', 'allocat', 'pick'],
    expectedTransitionKeywords: ['damag', 'intact', 'reserv'],
    expectedConditionKeywords: ['damag', 'intact'],
  },
  {
    id: 'bm_23_vehicle_rental',
    number: 23,
    title: 'Vehicle Rental',
    domain: 'Transportation & Logistics',
    complexity: 'medium',
    problemDescription:
      'A customer books a vehicle reservation. At pickup, the vehicle becomes rented. When returned, staff inspects the vehicle. If undamaged, the rental closes. If damaged, it enters maintenance repair.',
    expectedStateKeywords: ['reserv', 'rent', 'inspect', 'clos', 'repair'],
    expectedTransitionKeywords: ['pickup', 'return', 'damag'],
    expectedConditionKeywords: ['damag'],
  },
  {
    id: 'bm_24_subscription',
    number: 24,
    title: 'Subscription Management',
    domain: 'Software Engineering & SaaS',
    complexity: 'medium',
    problemDescription:
      'A user starts a free trial subscription. If payment succeeds, subscription becomes active. If billing fails, it enters grace period with retry 3 times. If all attempts fail, subscription is suspended or cancelled.',
    expectedStateKeywords: ['trial', 'active', 'grace', 'retry', 'suspend'],
    expectedTransitionKeywords: ['fail', 'retry', 'cancel'],
    expectedConditionKeywords: ['payment', 'retry', '3'],
  },
  {
    id: 'bm_25_support_ticket',
    number: 25,
    title: 'Customer Support Ticket',
    domain: 'Software Engineering & SaaS',
    complexity: 'medium',
    problemDescription:
      'Customer opens a support ticket. Agent begins investigation. If waiting on customer info, ticket enters pending customer reply. Once resolved, ticket moves to resolved and closes after confirmation.',
    expectedStateKeywords: ['ticket', 'investigat', 'pending', 'resolv', 'clos'],
    expectedTransitionKeywords: ['open', 'wait', 'resolv', 'clos'],
    expectedConditionKeywords: ['customer', 'confirm'],
  },
  {
    id: 'bm_26_exam_evaluation',
    number: 26,
    title: 'Examination Evaluation',
    domain: 'Education & Administration',
    complexity: 'medium',
    problemDescription:
      'Student submits an exam script. Automated grading scores objective sections, then examiner reviews subjective answers. Results are published. If student requests re-evaluation, script enters regrading before final grade lock.',
    expectedStateKeywords: ['exam', 'grad', 'review', 'publish', 'regrad'],
    expectedTransitionKeywords: ['submit', 'publish', 're-?evaluat'],
    expectedConditionKeywords: ['re-?evaluat'],
  },
  {
    id: 'bm_27_shopping_returns',
    number: 27,
    title: 'Online Shopping Returns',
    domain: 'E-Commerce & Logistics',
    complexity: 'medium',
    problemDescription:
      'Customer requests a return authorization. System checks return window eligibility. If expired, return is rejected. If eligible, item is shipped back and inspected. Once approved, refund is issued.',
    expectedStateKeywords: ['return', 'eligib', 'reject', 'inspect', 'refund'],
    expectedTransitionKeywords: ['expir', 'eligib', 'approv'],
    expectedConditionKeywords: ['expir', 'eligib'],
  },
  {
    id: 'bm_28_multi_stage_approval',
    number: 28,
    title: 'Multi-Stage Approval Workflow',
    domain: 'Enterprise Workflows',
    complexity: 'complex',
    problemDescription:
      'Employee submits an expense request. Manager reviews level one. If manager rejects, request is rejected. If manager approves, Finance reviews level two. If Finance approves, reimbursement completes. If Finance rejects, request is rejected.',
    expectedStateKeywords: ['expense', 'manager', 'finance', 'reimburs', 'reject'],
    expectedTransitionKeywords: ['approv', 'reject'],
    expectedConditionKeywords: ['manager', 'finance'],
  },
  {
    id: 'bm_29_concurrent_workflow',
    number: 29,
    title: 'Concurrent Workflow',
    domain: 'Enterprise Workflows',
    complexity: 'complex',
    problemDescription:
      'An enterprise release starts preparation. In parallel: security audit, performance benchmarking, and documentation review execute concurrently. Once all parallel regions complete, final release sign-off completes.',
    expectedStateKeywords: ['prepar', 'concurrent', 'security', 'performance', 'documentation'],
    expectedTransitionKeywords: ['parallel', 'complete'],
    expectedConditionKeywords: [],
    expectConcurrent: true,
  },
  {
    id: 'bm_30_ambiguous',
    number: 30,
    title: 'Deliberately Ambiguous Problem',
    domain: 'Enterprise Workflows',
    complexity: 'ambiguous',
    problemDescription: 'User submits an application and the application gets reviewed.',
    expectedStateKeywords: ['submi', 'review'],
    expectedTransitionKeywords: ['review'],
    expectedConditionKeywords: [],
    expectClarificationQuestions: true,
  },
];

export interface BenchmarkCaseResult {
  caseId: string;
  number: number;
  title: string;
  domain: string;
  complexity: string;
  stateAccuracy: number;
  transitionAccuracy: number;
  guardAccuracy: number;
  unsupportedAssumptionRate: number;
  structuralValid: boolean;
  reachabilityRate: number;
  diagramRendered: boolean;
  scxmlExported: boolean;
  simulatorInitialized: boolean;
  clarificationDetected: boolean;
  generatedStateCount: number;
  generatedTransitionCount: number;
  unresolvedAssumptionsCount: number;
  validationScore: number;
  issuesCount: number;
}

export interface BenchmarkSuiteReport {
  provider: string;
  isMockDevMode: boolean;
  totalCases: number;
  executedAt: string;
  aggregateMetrics: {
    avgStateAccuracy: number;
    avgTransitionAccuracy: number;
    avgGuardAccuracy: number;
    avgUnsupportedAssumptionRate: number;
    structuralValidityRate: number;
    avgReachabilityRate: number;
    diagramRenderingSuccessRate: number;
    clarificationDetectionRate: number;
  };
  results: BenchmarkCaseResult[];
}

function keywordCoverage(expected: string[], actualTexts: string[]): number {
  if (expected.length === 0) return 1;
  const hay = actualTexts.join(' ').toLowerCase();
  let hits = 0;
  for (const kw of expected) {
    if (new RegExp(kw, 'i').test(hay)) hits++;
  }
  return Number((hits / expected.length).toFixed(3));
}

/** Runs all 30 benchmark cases and measures formal structural & accuracy metrics. */
export async function runBenchmarkSuite(options?: {
  providerOverride?: AiProviderId;
  limit?: number;
}): Promise<BenchmarkSuiteReport> {
  const cases = options?.limit ? BENCHMARK_CASES.slice(0, options.limit) : BENCHMARK_CASES;
  const results: BenchmarkCaseResult[] = [];
  let usedProvider = 'mock_dev';
  let isMockDev = true;

  for (const c of cases) {
    const out = await generateStateMachine({
      problemDescription: c.problemDescription,
      name: c.title,
      providerOverride: options?.providerOverride ?? 'mock_dev',
    });
    usedProvider = out.provider;
    isMockDev = out.mode === 'mock_dev';

    const schemaOk = validateCanonicalSchema(out.model).valid;
    const mermaidSrc = generateMermaidFromModel(out.model);
    const flow = buildReactFlowElements(out.model);
    const scxml = exportModelToScxml(out.model);
    const sim = createSimulationSession(out.model);

    const diagramRendered =
      mermaidSrc.includes('stateDiagram-v2') &&
      flow.nodes.length === out.model.states.length &&
      flow.edges.length <= out.model.transitions.length;

    const stateTexts = out.model.states.map((s) => `${s.id} ${s.name} ${s.description}`);
    const transTexts = out.model.transitions.map(
      (t) => `${t.event} ${t.guard ?? ''} ${t.action ?? ''} ${t.description} ${t.target}`
    );
    const guardTexts = out.model.transitions.map((t) => `${t.guard ?? ''} ${t.event}`);

    const stateAccuracy = keywordCoverage(c.expectedStateKeywords, stateTexts);
    const transitionAccuracy = keywordCoverage(c.expectedTransitionKeywords, transTexts);
    const guardAccuracy = keywordCoverage(c.expectedConditionKeywords, guardTexts);

    const unresolvedAssumptions = out.model.assumptions.filter((a) => !a.verified).length;
    const totalSignals = Math.max(1, out.model.states.length + out.model.transitions.length);
    const unsupportedAssumptionRate = Number((unresolvedAssumptions / totalSignals).toFixed(3));

    const reachabilityRate =
      out.model.states.length > 0
        ? Number((out.validation.reachableStateIds.length / out.model.states.length).toFixed(3))
        : 1;

    results.push({
      caseId: c.id,
      number: c.number,
      title: c.title,
      domain: c.domain,
      complexity: c.complexity,
      stateAccuracy,
      transitionAccuracy,
      guardAccuracy,
      unsupportedAssumptionRate,
      structuralValid: schemaOk && out.validation.valid,
      reachabilityRate,
      diagramRendered,
      scxmlExported: scxml.xml.includes('<scxml'),
      simulatorInitialized: sim.activeStateIds.length > 0 || out.model.states.length === 0,
      clarificationDetected: out.analysis.clarificationQuestions.length > 0,
      generatedStateCount: out.model.states.length,
      generatedTransitionCount: out.model.transitions.length,
      unresolvedAssumptionsCount: unresolvedAssumptions,
      validationScore: out.validation.score ?? 0,
      issuesCount: out.validation.issues.length,
    });
  }

  const avg = (arr: number[]) =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(3)) : 0;

  const ambigCases = results.filter((_, i) => cases[i].expectClarificationQuestions);

  return {
    provider: usedProvider,
    isMockDevMode: isMockDev,
    totalCases: results.length,
    executedAt: new Date().toISOString(),
    aggregateMetrics: {
      avgStateAccuracy: avg(results.map((r) => r.stateAccuracy)),
      avgTransitionAccuracy: avg(results.map((r) => r.transitionAccuracy)),
      avgGuardAccuracy: avg(results.map((r) => r.guardAccuracy)),
      avgUnsupportedAssumptionRate: avg(results.map((r) => r.unsupportedAssumptionRate)),
      structuralValidityRate: avg(results.map((r) => (r.structuralValid ? 1 : 0))),
      avgReachabilityRate: avg(results.map((r) => r.reachabilityRate)),
      diagramRenderingSuccessRate: avg(results.map((r) => (r.diagramRendered ? 1 : 0))),
      clarificationDetectionRate: ambigCases.length
        ? avg(ambigCases.map((r) => (r.clarificationDetected ? 1 : 0)))
        : 1,
    },
    results,
  };
}
