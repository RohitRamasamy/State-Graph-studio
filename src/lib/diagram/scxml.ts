import type { CanonicalState, CanonicalTransition, StateMachineModel } from '@/lib/schema/canonical';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface ScxmlExportResult {
  xml: string;
  executableSupported: boolean;
  warnings: string[];
}

/**
 * Exports a Canonical State Machine Model to W3C SCXML 1.0 XML.
 * Reports explicit semantic warnings if natural-language guards or UML pseudostates
 * require adaptation for strict SCXML execution engines.
 */
export function exportModelToScxml(model: StateMachineModel): ScxmlExportResult {
  const warnings: string[] = [];
  const topStates = model.states.filter((s) => !s.parentId);
  const initialState =
    topStates.find((s) => s.isInitial && s.type !== 'initial') ??
    topStates.find((s) => s.type === 'initial') ??
    topStates[0];

  const unsupportedPseudos = model.states.filter((s) =>
    ['choice', 'junction', 'fork', 'join'].includes(s.type)
  );
  if (unsupportedPseudos.length > 0) {
    warnings.push(
      `UML pseudostates (${unsupportedPseudos.map((s) => s.id).join(', ')}) are represented as SCXML <state> nodes with comment annotations.`
    );
  }

  const nonEvaluableGuards = model.transitions.filter((t) => t.guard && !t.guardEvaluable);
  if (nonEvaluableGuards.length > 0) {
    warnings.push(
      `${nonEvaluableGuards.length} transition(s) have descriptive natural-language guards that require ECMAScript expressions before direct SCXML runtime execution.`
    );
  }

  const transitionsBySource = new Map<string, CanonicalTransition[]>();
  for (const t of model.transitions) {
    const list = transitionsBySource.get(t.source) ?? [];
    list.push(t);
    transitionsBySource.set(t.source, list);
  }

  const childrenByParent = new Map<string, CanonicalState[]>();
  for (const s of model.states) {
    if (s.parentId) {
      const list = childrenByParent.get(s.parentId) ?? [];
      list.push(s);
      childrenByParent.set(s.parentId, list);
    }
  }

  const renderTransitions = (stateId: string, indent: string): string[] => {
    const list = transitionsBySource.get(stateId) ?? [];
    return list.map((t) => {
      const attrs: string[] = [];
      if (!t.isEventless && t.event) attrs.push(`event="${escapeXml(t.event)}"`);
      if (t.guard) attrs.push(`cond="${escapeXml(t.guard)}"`);
      attrs.push(`target="${escapeXml(t.target)}"`);
      if (t.action || (t.contextUpdates && t.contextUpdates.length > 0)) {
        const inner: string[] = [];
        for (const upd of t.contextUpdates ?? []) {
          if (upd.op === 'increment') {
            inner.push(`${indent}  <assign location="${escapeXml(upd.variable)}" expr="${escapeXml(upd.variable)} + ${upd.value ?? 1}" />`);
          } else if (upd.op === 'decrement') {
            inner.push(`${indent}  <assign location="${escapeXml(upd.variable)}" expr="${escapeXml(upd.variable)} - ${upd.value ?? 1}" />`);
          } else if (upd.op === 'set') {
            inner.push(`${indent}  <assign location="${escapeXml(upd.variable)}" expr="${escapeXml(JSON.stringify(upd.value ?? null))}" />`);
          }
        }
        if (t.action) {
          inner.push(`${indent}  <log label="action" expr="${escapeXml(JSON.stringify(t.action))}" />`);
        }
        return `${indent}<transition ${attrs.join(' ')}>\n${inner.join('\n')}\n${indent}</transition>`;
      }
      return `${indent}<transition ${attrs.join(' ')} />`;
    });
  };

  const renderState = (state: CanonicalState, indent: string): string => {
    const children = childrenByParent.get(state.id) ?? [];
    const tag =
      state.type === 'parallel'
        ? 'parallel'
        : state.isFinal || state.type === 'final'
          ? 'final'
          : 'state';

    const attrs = [`id="${escapeXml(state.id)}"`];
    if (state.type === 'composite' && children.length > 0) {
      const childInit = children.find((c) => c.isInitial) ?? children[0];
      attrs.push(`initial="${escapeXml(childInit.id)}"`);
    }

    const lines: string[] = [];
    if (['choice', 'junction', 'fork', 'join'].includes(state.type)) {
      lines.push(`${indent}<!-- UML pseudostate: ${state.type} (${escapeXml(state.name)}) -->`);
    }
    lines.push(`${indent}<${tag} ${attrs.join(' ')}>`);

    if (state.entryActions.length > 0) {
      lines.push(`${indent}  <onentry>`);
      for (const act of state.entryActions) {
        lines.push(`${indent}    <log label="onentry" expr="${escapeXml(JSON.stringify(act))}" />`);
      }
      lines.push(`${indent}  </onentry>`);
    }

    if (state.exitActions.length > 0) {
      lines.push(`${indent}  <onexit>`);
      for (const act of state.exitActions) {
        lines.push(`${indent}    <log label="onexit" expr="${escapeXml(JSON.stringify(act))}" />`);
      }
      lines.push(`${indent}  </onexit>`);
    }

    lines.push(...renderTransitions(state.id, `${indent}  `));

    for (const ch of children) {
      if (ch.type === 'history_shallow' || ch.type === 'history_deep') {
        lines.push(
          `${indent}  <history id="${escapeXml(ch.id)}" type="${ch.type === 'history_deep' ? 'deep' : 'shallow'}" />`
        );
      } else {
        lines.push(renderState(ch, `${indent}  `));
      }
    }

    lines.push(`${indent}</${tag}>`);
    return lines.join('\n');
  };

  const xmlLines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<scxml xmlns="http://www.w3.org/2005/07/scxml" version="1.0" datamodel="ecmascript" name="${escapeXml(model.name)}"${initialState ? ` initial="${escapeXml(initialState.id)}"` : ''}>`,
  ];

  if (model.contextVariables.length > 0) {
    xmlLines.push('  <datamodel>');
    for (const v of model.contextVariables) {
      xmlLines.push(
        `    <data id="${escapeXml(v.name)}" expr="${escapeXml(JSON.stringify(v.initialValue ?? null))}" />`
      );
    }
    xmlLines.push('  </datamodel>');
  }

  for (const s of topStates) {
    xmlLines.push(renderState(s, '  '));
  }
  xmlLines.push('</scxml>');

  return {
    xml: xmlLines.join('\n'),
    executableSupported: warnings.length === 0,
    warnings,
  };
}

/** Exports an XState v5 TypeScript definition skeleton derived from the Canonical Model. */
export function exportModelToXStateV5(model: StateMachineModel): string {
  const initialState =
    model.states.find((s) => !s.parentId && s.isInitial) ?? model.states.find((s) => !s.parentId);

  const contextObj: Record<string, unknown> = {};
  for (const v of model.contextVariables) {
    contextObj[v.name] = v.initialValue ?? null;
  }

  const buildNodeConfig = (state: CanonicalState): Record<string, unknown> => {
    const node: Record<string, unknown> = {};
    if (state.isFinal || state.type === 'final') node.type = 'final';
    if (state.type === 'parallel') node.type = 'parallel';

    const children = model.states.filter((s) => s.parentId === state.id);
    if (children.length > 0) {
      if (state.type !== 'parallel') {
        const initChild = children.find((c) => c.isInitial) ?? children[0];
        if (initChild) node.initial = initChild.id;
      }
      const childMap: Record<string, unknown> = {};
      for (const ch of children) {
        childMap[ch.id] = buildNodeConfig(ch);
      }
      node.states = childMap;
    }

    const outgoing = model.transitions.filter((t) => t.source === state.id);
    const onMap: Record<string, unknown[]> = {};
    const alwaysList: unknown[] = [];

    for (const t of outgoing) {
      const entry: Record<string, unknown> = { target: t.target };
      if (t.guard) entry.guard = t.guard;
      if (t.action) entry.actions = [t.action];
      if (t.isEventless) {
        alwaysList.push(entry);
      } else {
        const ev = t.event || 'NEXT';
        onMap[ev] = [...(onMap[ev] ?? []), entry];
      }
    }

    if (Object.keys(onMap).length > 0) {
      node.on = Object.fromEntries(
        Object.entries(onMap).map(([k, arr]) => [k, arr.length === 1 ? arr[0] : arr])
      );
    }
    if (alwaysList.length > 0) {
      node.always = alwaysList.length === 1 ? alwaysList[0] : alwaysList;
    }
    return node;
  };

  const topStates: Record<string, unknown> = {};
  for (const s of model.states.filter((st) => !st.parentId)) {
    topStates[s.id] = buildNodeConfig(s);
  }

  const machineConfig = {
    id: model.id,
    initial: initialState?.id ?? 'idle',
    context: contextObj,
    states: topStates,
  };

  return `import { createMachine } from 'xstate';\n\nexport const stateMachine = createMachine(${JSON.stringify(machineConfig, null, 2)});\n`;
}

/**
 * Generates a standalone clean SVG diagram directly from positioned nodes/states,
 * ensuring reliable vector export both in browser and headless test environments.
 */
export function exportModelToStandaloneSvg(
  model: StateMachineModel,
  positions?: Map<string, { x: number; y: number; width: number; height: number }>
): string {
  const defaultPositions = new Map<string, { x: number; y: number; width: number; height: number }>();
  const cols = Math.max(2, Math.ceil(Math.sqrt(model.states.length)));
  model.states.forEach((s, idx) => {
    const existing = positions?.get(s.id);
    if (existing) {
      defaultPositions.set(s.id, existing);
    } else if (s.metadata?.position) {
      defaultPositions.set(s.id, { x: s.metadata.position.x, y: s.metadata.position.y, width: 200, height: 76 });
    } else {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      defaultPositions.set(s.id, { x: 60 + col * 260, y: 80 + row * 140, width: 200, height: 76 });
    }
  });

  let maxX = 800;
  let maxY = 500;
  for (const box of defaultPositions.values()) {
    maxX = Math.max(maxX, box.x + box.width + 80);
    maxY = Math.max(maxY, box.y + box.height + 80);
  }

  const edgeLines: string[] = [];
  for (const t of model.transitions) {
    const src = defaultPositions.get(t.source);
    const tgt = defaultPositions.get(t.target);
    if (!src || !tgt) continue;
    const x1 = src.x + src.width / 2;
    const y1 = src.y + src.height / 2;
    const x2 = tgt.x + tgt.width / 2;
    const y2 = tgt.y + tgt.height / 2;
    const label = [t.event || (t.isEventless ? '(always)' : ''), t.guard ? `[${t.guard}]` : '']
      .filter(Boolean)
      .join(' ');
    if (t.source === t.target) {
      const lx = src.x + src.width;
      const ly = src.y + src.height / 2;
      edgeLines.push(
        `<path d="M ${lx} ${ly - 12} C ${lx + 45} ${ly - 40}, ${lx + 45} ${ly + 40}, ${lx} ${ly + 12}" fill="none" stroke="#64748b" stroke-width="1.8" marker-end="url(#arrow)" />`
      );
      if (label) {
        edgeLines.push(
          `<text x="${lx + 38}" y="${ly}" font-family="Inter, sans-serif" font-size="11" fill="#334155">${escapeXml(label)}</text>`
        );
      }
    } else {
      edgeLines.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${t.isExceptionPath ? '#dc2626' : '#64748b'}" stroke-width="1.8" marker-end="url(#arrow)" />`
      );
      if (label) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2 - 6;
        edgeLines.push(
          `<rect x="${mx - 58}" y="${my - 12}" width="116" height="18" rx="4" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.8" />`,
          `<text x="${mx}" y="${my + 1}" text-anchor="middle" font-family="Inter, sans-serif" font-size="10.5" fill="#1e293b">${escapeXml(label.slice(0, 26))}</text>`
        );
      }
    }
  }

  const nodeLines: string[] = [];
  for (const s of model.states) {
    const box = defaultPositions.get(s.id)!;
    const fill = s.isFinal ? '#ecfdf5' : s.isInitial ? '#eef2ff' : '#ffffff';
    const stroke = s.isFinal ? '#10b981' : s.isInitial ? '#4f46e5' : '#334155';
    nodeLines.push(
      `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="${s.isFinal || s.isInitial ? '2.4' : '1.5'}" />`,
      `<text x="${box.x + box.width / 2}" y="${box.y + 28}" text-anchor="middle" font-family="Inter, sans-serif" font-weight="600" font-size="13" fill="#0f172a">${escapeXml(s.name)}</text>`,
      `<text x="${box.x + box.width / 2}" y="${box.y + 48}" text-anchor="middle" font-family="monospace" font-size="10" fill="#64748b">${escapeXml(s.id)}${s.isInitial ? ' • initial' : ''}${s.isFinal ? ' • final' : ''}</text>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}">
  <defs>
    <marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto">
      <path d="M0,0 L0,6 L9,3 z" fill="#64748b" />
    </marker>
  </defs>
  <rect width="100%" height="100%" fill="#f8fafc" />
  <text x="24" y="34" font-family="Inter, sans-serif" font-weight="700" font-size="16" fill="#0f172a">${escapeXml(model.name)} (${escapeXml(model.modellingType)})</text>
  ${edgeLines.join('\n  ')}
  ${nodeLines.join('\n  ')}
</svg>`;
}
