import { toIdentifier, type CanonicalState, type CanonicalTransition, type StateMachineModel } from '@/lib/schema/canonical';

function sanitizeLabel(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
}

function formatTransitionLabel(t: CanonicalTransition): string {
  const parts: string[] = [];
  if (t.afterMs && t.afterMs > 0) {
    parts.push(`after ${Math.round(t.afterMs / 1000)}s`);
  } else if (t.isEventless) {
    parts.push('(always)');
  } else if (t.event) {
    parts.push(t.event);
  }
  if (t.guard) {
    parts.push(`[${t.guard}]`);
  }
  if (t.action) {
    parts.push(`/ ${t.action}`);
  }
  return sanitizeLabel(parts.join(' '));
}

function emitStateBlock(
  state: CanonicalState,
  model: StateMachineModel,
  indent: string,
  lines: string[]
): void {
  const children = model.states.filter((s) => s.parentId === state.id);

  if (state.type === 'choice' || state.type === 'junction') {
    lines.push(`${indent}state ${state.id} <<choice>>`);
    return;
  }
  if (state.type === 'fork') {
    lines.push(`${indent}state ${state.id} <<fork>>`);
    return;
  }
  if (state.type === 'join') {
    lines.push(`${indent}state ${state.id} <<join>>`);
    return;
  }

  if (state.type === 'composite' || state.type === 'parallel' || children.length > 0) {
    lines.push(`${indent}state "${sanitizeLabel(state.name)}" as ${state.id} {`);
    const childIds = new Set(children.map((c) => c.id));
    const initChildren = children.filter((c) => c.isInitial || c.type === 'initial');
    for (const ic of initChildren) {
      if (ic.type !== 'initial') {
        lines.push(`${indent}  [*] --> ${ic.id}`);
      }
    }
    if (state.type === 'parallel') {
      children.forEach((child, idx) => {
        if (idx > 0) lines.push(`${indent}  --`);
        emitStateBlock(child, model, `${indent}  `, lines);
      });
    } else {
      for (const child of children) {
        emitStateBlock(child, model, `${indent}  `, lines);
      }
      for (const t of model.transitions) {
        if (childIds.has(t.source) && childIds.has(t.target)) {
          const lbl = formatTransitionLabel(t);
          lines.push(`${indent}  ${t.source} --> ${t.target}${lbl ? ` : ${lbl}` : ''}`);
        }
      }
      for (const fc of children.filter((c) => c.isFinal || c.type === 'final')) {
        lines.push(`${indent}  ${fc.id} --> [*]`);
      }
    }
    lines.push(`${indent}}`);
    return;
  }

  if (state.type !== 'initial' && state.type !== 'final') {
    lines.push(`${indent}state "${sanitizeLabel(state.name)}" as ${state.id}`);
  }
}

/** Generates valid Mermaid `stateDiagram-v2` source code directly from the Canonical Model. */
export function generateMermaidFromModel(
  model: StateMachineModel,
  direction: 'LR' | 'TB' = 'LR'
): string {
  const lines: string[] = ['stateDiagram-v2', `  direction ${direction}`];

  const topLevelStates = model.states.filter((s) => !s.parentId);
  const topIds = new Set(topLevelStates.map((s) => s.id));

  for (const init of topLevelStates.filter((s) => s.isInitial || s.type === 'initial')) {
    if (init.type !== 'initial') {
      lines.push(`  [*] --> ${init.id}`);
    }
  }

  for (const s of topLevelStates) {
    emitStateBlock(s, model, '  ', lines);
  }

  // Emit transitions not already emitted strictly inside a composite container
  const parentOf = new Map(model.states.map((s) => [s.id, s.parentId]));
  for (const t of model.transitions) {
    const pSrc = parentOf.get(t.source);
    const pTgt = parentOf.get(t.target);
    const bothInsideSameComposite = pSrc && pSrc === pTgt && !topIds.has(t.source);
    if (bothInsideSameComposite) continue;

    const srcState = model.states.find((s) => s.id === t.source);
    const tgtState = model.states.find((s) => s.id === t.target);
    const srcExpr = srcState?.type === 'initial' ? '[*]' : t.source;
    const tgtExpr = tgtState?.type === 'final' ? '[*]' : t.target;
    const lbl = formatTransitionLabel(t);
    lines.push(`  ${srcExpr} --> ${tgtExpr}${lbl ? ` : ${lbl}` : ''}`);
  }

  for (const fin of topLevelStates.filter((s) => s.isFinal || s.type === 'final')) {
    if (fin.type !== 'final') {
      lines.push(`  ${fin.id} --> [*]`);
    }
  }

  return lines.join('\n');
}

export interface ParsedMermaidResult {
  states: CanonicalState[];
  transitions: CanonicalTransition[];
  direction: 'LR' | 'TB';
}

/** Parses Mermaid `stateDiagram-v2` transition & state declarations back into canonical structures. */
export function parseMermaidStateDiagram(source: string): ParsedMermaidResult {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%') && !l.startsWith('stateDiagram'));

  let direction: 'LR' | 'TB' = 'TB';
  const stateMap = new Map<string, CanonicalState>();
  const transitions: CanonicalTransition[] = [];
  const parentStack: string[] = [];

  const ensureState = (rawId: string, displayName?: string): CanonicalState => {
    const id = toIdentifier(rawId);
    let existing = stateMap.get(id);
    if (!existing) {
      existing = {
        id,
        name: displayName || rawId.replace(/_/g, ' '),
        description: '',
        type: 'normal',
        isInitial: false,
        isFinal: false,
        parentId: parentStack.length > 0 ? parentStack[parentStack.length - 1] : null,
        entryActions: [],
        exitActions: [],
      };
      stateMap.set(id, existing);
    } else if (displayName) {
      existing.name = displayName;
    }
    return existing;
  };

  let tSeq = 1;
  for (const line of lines) {
    if (line.startsWith('direction ')) {
      const dir = line.replace('direction ', '').trim().toUpperCase();
      direction = dir === 'LR' || dir === 'RL' ? 'LR' : 'TB';
      continue;
    }
    if (line === '}') {
      parentStack.pop();
      continue;
    }
    if (line === '--') {
      continue;
    }

    const compMatch = /^state\s+"([^"]+)"\s+as\s+([a-zA-Z0-9_]+)\s*\{$/.exec(line) ??
      /^state\s+([a-zA-Z0-9_]+)\s*\{$/.exec(line);
    if (compMatch) {
      const hasAlias = compMatch.length === 3;
      const name = hasAlias ? compMatch[1] : compMatch[1];
      const id = hasAlias ? compMatch[2] : compMatch[1];
      const st = ensureState(id, name);
      st.type = 'composite';
      parentStack.push(st.id);
      continue;
    }

    const stereoMatch = /^state\s+([a-zA-Z0-9_]+)\s*<<(\w+)>>$/.exec(line);
    if (stereoMatch) {
      const st = ensureState(stereoMatch[1]);
      const kind = stereoMatch[2].toLowerCase();
      if (kind === 'choice') st.type = 'choice';
      else if (kind === 'fork') st.type = 'fork';
      else if (kind === 'join') st.type = 'join';
      continue;
    }

    const aliasMatch = /^state\s+"([^"]+)"\s+as\s+([a-zA-Z0-9_]+)$/.exec(line);
    if (aliasMatch) {
      ensureState(aliasMatch[2], aliasMatch[1]);
      continue;
    }

    const transMatch = /^(\[\*\]|[a-zA-Z0-9_]+)\s*-->\s*(\[\*\]|[a-zA-Z0-9_]+)(?:\s*:\s*(.+))?$/.exec(
      line
    );
    if (transMatch) {
      const [, rawSrc, rawTgt, rawLabel] = transMatch;
      if (rawSrc === '[*]' && rawTgt !== '[*]') {
        const tgt = ensureState(rawTgt);
        tgt.isInitial = true;
        continue;
      }
      if (rawTgt === '[*]' && rawSrc !== '[*]') {
        const src = ensureState(rawSrc);
        src.isFinal = true;
        continue;
      }
      if (rawSrc !== '[*]' && rawTgt !== '[*]') {
        const src = ensureState(rawSrc);
        const tgt = ensureState(rawTgt);
        const label = (rawLabel ?? '').trim();
        let event = label;
        let guard: string | null = null;
        let action: string | null = null;

        const guardMatch = /\[([^\]]+)\]/.exec(label);
        if (guardMatch) {
          guard = guardMatch[1].trim();
          event = event.replace(guardMatch[0], '').trim();
        }
        const actionIdx = event.indexOf('/');
        if (actionIdx !== -1) {
          action = event.slice(actionIdx + 1).trim();
          event = event.slice(0, actionIdx).trim();
        }

        transitions.push({
          id: `t_${tSeq++}`,
          source: src.id,
          target: tgt.id,
          event: event || 'NEXT',
          guard,
          guardEvaluable: false,
          action,
          description: label || `${src.name} to ${tgt.name}`,
          priority: 0,
          requirementRef: null,
          isEventless: event === '(always)',
        });
      }
    }
  }

  return {
    states: Array.from(stateMap.values()),
    transitions,
    direction,
  };
}
