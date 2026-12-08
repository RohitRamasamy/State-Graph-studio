/**
 * Safe recursive-descent parser, static analyzer, and evaluator for guard expressions.
 * Supports:
 *   - Logical: &&, ||, !, AND, OR, NOT
 *   - Relational: ==, !=, ===, !==, <, <=, >, >=
 *   - Arithmetic: +, -, *, /, %
 *   - Identifiers (including dot paths like order.total), numbers, booleans, strings, null
 *   - Special natural-language fallback keyword: else / default
 * Never uses eval() or dynamic code execution.
 */

export type GuardTokenType =
  | 'IDENT'
  | 'NUMBER'
  | 'STRING'
  | 'BOOLEAN'
  | 'NULL'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'EOF';

export interface GuardToken {
  type: GuardTokenType;
  value: string;
}

export type GuardAst =
  | { kind: 'literal'; value: number | string | boolean | null }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: '!' | '-'; arg: GuardAst }
  | { kind: 'binary'; op: string; left: GuardAst; right: GuardAst };

export interface GuardParseResult {
  evaluable: boolean;
  ast?: GuardAst;
  identifiers: string[];
  error?: string;
}

const WORD_OPERATORS: Record<string, string> = {
  and: '&&',
  or: '||',
  not: '!',
};

export function tokenizeGuard(input: string): GuardToken[] {
  const tokens: GuardToken[] = [];
  let i = 0;
  const s = input.trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i++;
      continue;
    }

    const three = s.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'OP', value: three === '===' ? '==' : '!=' });
      i += 3;
      continue;
    }

    const two = s.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '<=', '>='].includes(two)) {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }

    if (['<', '>', '!', '+', '-', '*', '/', '%'].includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    if (ch === '=' && s[i + 1] !== '=') {
      tokens.push({ type: 'OP', value: '==' });
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let str = '';
      while (i < s.length && s[i] !== quote) {
        if (s[i] === '\\' && i + 1 < s.length) {
          i++;
        }
        str += s[i];
        i++;
      }
      if (s[i] !== quote) {
        throw new Error(`Unterminated string literal in guard: ${input}`);
      }
      i++;
      tokens.push({ type: 'STRING', value: str });
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let num = '';
      while (i < s.length && /[0-9.]/.test(s[i])) {
        num += s[i];
        i++;
      }
      if (Number.isNaN(Number(num))) {
        throw new Error(`Invalid number literal "${num}"`);
      }
      tokens.push({ type: 'NUMBER', value: num });
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      let ident = '';
      while (i < s.length && /[a-zA-Z0-9_$.]/.test(s[i])) {
        ident += s[i];
        i++;
      }
      const lower = ident.toLowerCase();
      if (lower === 'true' || lower === 'false') {
        tokens.push({ type: 'BOOLEAN', value: lower });
      } else if (lower === 'null') {
        tokens.push({ type: 'NULL', value: 'null' });
      } else if (WORD_OPERATORS[lower]) {
        tokens.push({ type: 'OP', value: WORD_OPERATORS[lower] });
      } else {
        tokens.push({ type: 'IDENT', value: ident });
      }
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in guard "${input}"`);
  }

  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

class Parser {
  private pos = 0;
  private readonly idents = new Set<string>();

  constructor(private readonly tokens: GuardToken[]) {}

  private peek(): GuardToken {
    return this.tokens[this.pos] ?? { type: 'EOF', value: '' };
  }

  private next(): GuardToken {
    const tok = this.peek();
    this.pos++;
    return tok;
  }

  parse(): { ast: GuardAst; identifiers: string[] } {
    const ast = this.parseOr();
    if (this.peek().type !== 'EOF') {
      throw new Error(`Unexpected token "${this.peek().value}"`);
    }
    return { ast, identifiers: Array.from(this.idents) };
  }

  private parseOr(): GuardAst {
    let node = this.parseAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      this.next();
      node = { kind: 'binary', op: '||', left: node, right: this.parseAnd() };
    }
    return node;
  }

  private parseAnd(): GuardAst {
    let node = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      this.next();
      node = { kind: 'binary', op: '&&', left: node, right: this.parseEquality() };
    }
    return node;
  }

  private parseEquality(): GuardAst {
    let node = this.parseRelational();
    while (this.peek().type === 'OP' && (this.peek().value === '==' || this.peek().value === '!=')) {
      const op = this.next().value;
      node = { kind: 'binary', op, left: node, right: this.parseRelational() };
    }
    return node;
  }

  private parseRelational(): GuardAst {
    let node = this.parseAdditive();
    while (
      this.peek().type === 'OP' &&
      ['<', '<=', '>', '>='].includes(this.peek().value)
    ) {
      const op = this.next().value;
      node = { kind: 'binary', op, left: node, right: this.parseAdditive() };
    }
    return node;
  }

  private parseAdditive(): GuardAst {
    let node = this.parseMultiplicative();
    while (this.peek().type === 'OP' && ['+', '-'].includes(this.peek().value)) {
      const op = this.next().value;
      node = { kind: 'binary', op, left: node, right: this.parseMultiplicative() };
    }
    return node;
  }

  private parseMultiplicative(): GuardAst {
    let node = this.parseUnary();
    while (this.peek().type === 'OP' && ['*', '/', '%'].includes(this.peek().value)) {
      const op = this.next().value;
      node = { kind: 'binary', op, left: node, right: this.parseUnary() };
    }
    return node;
  }

  private parseUnary(): GuardAst {
    if (this.peek().type === 'OP' && (this.peek().value === '!' || this.peek().value === '-')) {
      const op = this.next().value as '!' | '-';
      return { kind: 'unary', op, arg: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): GuardAst {
    const tok = this.peek();
    if (tok.type === 'LPAREN') {
      this.next();
      const expr = this.parseOr();
      if (this.peek().type !== 'RPAREN') {
        throw new Error('Missing closing parenthesis ")"');
      }
      this.next();
      return expr;
    }
    if (tok.type === 'NUMBER') {
      this.next();
      return { kind: 'literal', value: Number(tok.value) };
    }
    if (tok.type === 'STRING') {
      this.next();
      return { kind: 'literal', value: tok.value };
    }
    if (tok.type === 'BOOLEAN') {
      this.next();
      return { kind: 'literal', value: tok.value === 'true' };
    }
    if (tok.type === 'NULL') {
      this.next();
      return { kind: 'literal', value: null };
    }
    if (tok.type === 'IDENT') {
      this.next();
      this.idents.add(tok.value);
      return { kind: 'ident', name: tok.value };
    }
    throw new Error(`Expected value or identifier, found "${tok.value || 'EOF'}"`);
  }
}

/** Parses a guard string into an AST if formally structured, or flags it as non-evaluable prose. */
export function parseGuardExpression(guard: string | null | undefined): GuardParseResult {
  if (!guard || !guard.trim()) {
    return { evaluable: true, identifiers: [] };
  }
  const trimmed = guard.trim();
  if (trimmed.toLowerCase() === 'else' || trimmed.toLowerCase() === 'default') {
    return { evaluable: true, identifiers: [], ast: { kind: 'literal', value: true } };
  }
  try {
    const tokens = tokenizeGuard(trimmed);
    const { ast, identifiers } = new Parser(tokens).parse();
    return { evaluable: true, ast, identifiers };
  } catch (err) {
    return {
      evaluable: false,
      identifiers: [],
      error: err instanceof Error ? err.message : 'Unparseable guard expression',
    };
  }
}

function resolveIdentifier(name: string, context: Record<string, unknown>): unknown {
  if (Object.prototype.hasOwnProperty.call(context, name)) {
    return context[name];
  }
  const parts = name.split('.');
  let current: unknown = context;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function evalAst(ast: GuardAst, context: Record<string, unknown>): unknown {
  switch (ast.kind) {
    case 'literal':
      return ast.value;
    case 'ident':
      return resolveIdentifier(ast.name, context);
    case 'unary': {
      const v = evalAst(ast.arg, context);
      return ast.op === '!' ? !v : -Number(v);
    }
    case 'binary': {
      if (ast.op === '&&') return Boolean(evalAst(ast.left, context)) && Boolean(evalAst(ast.right, context));
      if (ast.op === '||') return Boolean(evalAst(ast.left, context)) || Boolean(evalAst(ast.right, context));
      const l = evalAst(ast.left, context);
      const r = evalAst(ast.right, context);
      switch (ast.op) {
        case '==':
          return l == r; // eslint-disable-line eqeqeq
        case '!=':
          return l != r; // eslint-disable-line eqeqeq
        case '<':
          return Number(l) < Number(r);
        case '<=':
          return Number(l) <= Number(r);
        case '>':
          return Number(l) > Number(r);
        case '>=':
          return Number(l) >= Number(r);
        case '+':
          return typeof l === 'string' || typeof r === 'string' ? `${l ?? ''}${r ?? ''}` : Number(l) + Number(r);
        case '-':
          return Number(l) - Number(r);
        case '*':
          return Number(l) * Number(r);
        case '/':
          return Number(r) === 0 ? NaN : Number(l) / Number(r);
        case '%':
          return Number(r) === 0 ? NaN : Number(l) % Number(r);
        default:
          return false;
      }
    }
  }
}

export interface GuardEvaluationOutcome {
  passed: boolean;
  evaluable: boolean;
  reason?: string;
}

/** Evaluates a guard string against runtime simulation context variables. */
export function evaluateGuard(
  guard: string | null | undefined,
  context: Record<string, unknown>
): GuardEvaluationOutcome {
  if (!guard || !guard.trim()) {
    return { passed: true, evaluable: true };
  }
  const parsed = parseGuardExpression(guard);
  if (!parsed.evaluable || !parsed.ast) {
    return {
      passed: false,
      evaluable: false,
      reason: `Guard "${guard}" is descriptive / non-formal and requires manual context or toggle.`,
    };
  }
  const missing = parsed.identifiers.filter((id) => resolveIdentifier(id, context) === undefined);
  if (missing.length > 0) {
    return {
      passed: false,
      evaluable: false,
      reason: `Missing context variable(s): ${missing.join(', ')}`,
    };
  }
  const raw = evalAst(parsed.ast, context);
  const passed = Boolean(raw);
  return {
    passed,
    evaluable: true,
    reason: passed ? undefined : `Condition "${guard}" evaluated to false`,
  };
}

/**
 * Extracts simple single-variable numeric intervals or boolean/equality constraints
 * from a guard AST for decidable contradiction and overlap detection.
 */
export interface ConstraintSummary {
  decidable: boolean;
  intervals: Record<string, { min: number; minInc: boolean; max: number; maxInc: boolean }>;
  equals: Record<string, string | number | boolean | null>;
  notEquals: Record<string, Array<string | number | boolean | null>>;
}

function mergeIntervals(
  a: { min: number; minInc: boolean; max: number; maxInc: boolean },
  b: { min: number; minInc: boolean; max: number; maxInc: boolean }
) {
  let min = a.min;
  let minInc = a.minInc;
  if (b.min > a.min) {
    min = b.min;
    minInc = b.minInc;
  } else if (b.min === a.min) {
    minInc = a.minInc && b.minInc;
  }

  let max = a.max;
  let maxInc = a.maxInc;
  if (b.max < a.max) {
    max = b.max;
    maxInc = b.maxInc;
  } else if (b.max === a.max) {
    maxInc = a.maxInc && b.maxInc;
  }
  return { min, minInc, max, maxInc };
}

export function isIntervalEmpty(iv: { min: number; minInc: boolean; max: number; maxInc: boolean }): boolean {
  if (iv.min > iv.max) return true;
  if (iv.min === iv.max && (!iv.minInc || !iv.maxInc)) return true;
  return false;
}

export function extractConjunctionConstraints(ast: GuardAst): ConstraintSummary | null {
  const summary: ConstraintSummary = {
    decidable: true,
    intervals: {},
    equals: {},
    notEquals: {},
  };

  function applyAtom(node: GuardAst): boolean {
    if (node.kind === 'binary' && node.op === '&&') {
      return applyAtom(node.left) && applyAtom(node.right);
    }
    if (node.kind === 'ident') {
      summary.equals[node.name] = true;
      return true;
    }
    if (node.kind === 'unary' && node.op === '!' && node.arg.kind === 'ident') {
      summary.equals[node.arg.name] = false;
      return true;
    }
    if (node.kind === 'binary') {
      const { op, left, right } = node;
      let identName: string | null = null;
      let litVal: number | string | boolean | null = null;
      let flipped = false;

      if (left.kind === 'ident' && right.kind === 'literal') {
        identName = left.name;
        litVal = right.value;
      } else if (right.kind === 'ident' && left.kind === 'literal') {
        identName = right.name;
        litVal = left.value;
        flipped = true;
      }

      if (!identName) return false;

      if (op === '==' && litVal !== undefined) {
        if (identName in summary.equals && summary.equals[identName] !== litVal) {
          // Contradictory equality: force empty interval sentinel
          summary.intervals[identName] = { min: 1, minInc: true, max: 0, maxInc: true };
          return true;
        }
        summary.equals[identName] = litVal;
        if (typeof litVal === 'number') {
          const iv = { min: litVal, minInc: true, max: litVal, maxInc: true };
          summary.intervals[identName] = summary.intervals[identName]
            ? mergeIntervals(summary.intervals[identName], iv)
            : iv;
        }
        return true;
      }

      if (op === '!=' && litVal !== undefined) {
        summary.notEquals[identName] = [...(summary.notEquals[identName] ?? []), litVal];
        return true;
      }

      if (typeof litVal === 'number' && ['<', '<=', '>', '>='].includes(op)) {
        const effectiveOp = !flipped
          ? op
          : op === '<'
            ? '>'
            : op === '<='
              ? '>='
              : op === '>'
                ? '<'
                : '<=';

        const iv =
          effectiveOp === '<'
            ? { min: -Infinity, minInc: false, max: litVal, maxInc: false }
            : effectiveOp === '<='
              ? { min: -Infinity, minInc: false, max: litVal, maxInc: true }
              : effectiveOp === '>'
                ? { min: litVal, minInc: false, max: Infinity, maxInc: false }
                : { min: litVal, minInc: true, max: Infinity, maxInc: false };

        summary.intervals[identName] = summary.intervals[identName]
          ? mergeIntervals(summary.intervals[identName], iv)
          : iv;
        return true;
      }
    }
    return false;
  }

  const ok = applyAtom(ast);
  if (!ok) return null;
  return summary;
}

/** Checks if a single guard conjunction is self-contradictory (unsatisfiable). */
export function isGuardContradictory(guard: string | null | undefined): {
  contradictory: boolean;
  decidable: boolean;
  reason?: string;
} {
  if (!guard || !guard.trim()) return { contradictory: false, decidable: true };
  const parsed = parseGuardExpression(guard);
  if (!parsed.evaluable || !parsed.ast) return { contradictory: false, decidable: false };

  const constraints = extractConjunctionConstraints(parsed.ast);
  if (!constraints) return { contradictory: false, decidable: false };

  for (const [varName, iv] of Object.entries(constraints.intervals)) {
    if (isIntervalEmpty(iv)) {
      return {
        contradictory: true,
        decidable: true,
        reason: `Numeric bounds on "${varName}" cannot be simultaneously satisfied.`,
      };
    }
    if (varName in constraints.equals && typeof constraints.equals[varName] === 'number') {
      const val = constraints.equals[varName] as number;
      if (val < iv.min || val > iv.max || (val === iv.min && !iv.minInc) || (val === iv.max && !iv.maxInc)) {
        return {
          contradictory: true,
          decidable: true,
          reason: `Equality "${varName} == ${val}" conflicts with range constraint.`,
        };
      }
    }
  }

  for (const [varName, eqVal] of Object.entries(constraints.equals)) {
    if ((constraints.notEquals[varName] ?? []).includes(eqVal)) {
      return {
        contradictory: true,
        decidable: true,
        reason: `Variable "${varName}" cannot be both equal and not equal to ${String(eqVal)}.`,
      };
    }
  }

  return { contradictory: false, decidable: true };
}

/** Checks whether two decidable guards can be simultaneously true (overlap). */
export function doGuardsOverlap(guardA: string | null, guardB: string | null): {
  overlap: boolean;
  decidable: boolean;
  reason?: string;
} {
  const aEmpty = !guardA || !guardA.trim();
  const bEmpty = !guardB || !guardB.trim();
  if (aEmpty && bEmpty) {
    return { overlap: true, decidable: true, reason: 'Both transitions have unguarded conditions.' };
  }
  if (aEmpty || bEmpty) {
    return {
      overlap: true,
      decidable: true,
      reason: 'An unguarded transition overlaps with a guarded transition unless prioritized.',
    };
  }
  if (guardA!.trim() === guardB!.trim()) {
    return { overlap: true, decidable: true, reason: 'Both transitions share the identical guard expression.' };
  }

  const parsedA = parseGuardExpression(guardA);
  const parsedB = parseGuardExpression(guardB);
  if (!parsedA.evaluable || !parsedB.evaluable || !parsedA.ast || !parsedB.ast) {
    return { overlap: false, decidable: false };
  }

  const cA = extractConjunctionConstraints(parsedA.ast);
  const cB = extractConjunctionConstraints(parsedB.ast);
  if (!cA || !cB) return { overlap: false, decidable: false };

  // Check if any shared variable makes the conjunction of A and B unsatisfiable (mutually exclusive)
  const allVars = new Set([
    ...Object.keys(cA.intervals),
    ...Object.keys(cB.intervals),
    ...Object.keys(cA.equals),
    ...Object.keys(cB.equals),
  ]);

  for (const v of allVars) {
    if (v in cA.equals && v in cB.equals && cA.equals[v] !== cB.equals[v]) {
      return { overlap: false, decidable: true };
    }
    if (v in cA.equals && (cB.notEquals[v] ?? []).includes(cA.equals[v])) {
      return { overlap: false, decidable: true };
    }
    if (v in cB.equals && (cA.notEquals[v] ?? []).includes(cB.equals[v])) {
      return { overlap: false, decidable: true };
    }
    if (v in cA.intervals && v in cB.intervals) {
      const merged = mergeIntervals(cA.intervals[v], cB.intervals[v]);
      if (isIntervalEmpty(merged)) {
        return { overlap: false, decidable: true };
      }
    }
  }

  // Only report overlap when they constrain at least one shared variable or have overlapping intervals
  const sharedIntervals = Object.keys(cA.intervals).filter((k) => k in cB.intervals);
  const sharedEquals = Object.keys(cA.equals).filter((k) => k in cB.equals);
  if (sharedIntervals.length > 0 || sharedEquals.length > 0) {
    return {
      overlap: true,
      decidable: true,
      reason: `Guards "${guardA}" and "${guardB}" are not mutually exclusive on shared variable(s).`,
    };
  }

  return { overlap: false, decidable: false };
}
