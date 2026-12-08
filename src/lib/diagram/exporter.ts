import { toPng, toSvg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { generateMermaidFromModel } from '@/lib/diagram/mermaid';
import {
  exportModelToScxml,
  exportModelToStandaloneSvg,
  exportModelToXStateV5,
} from '@/lib/diagram/scxml';
import type { StateMachineModel } from '@/lib/schema/canonical';

function triggerDownload(filename: string, content: BlobPart, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function triggerDataUrlDownload(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function exportJsonModel(model: StateMachineModel): void {
  triggerDownload(`${model.id}.json`, JSON.stringify(model, null, 2), 'application/json');
}

export function exportMermaidSource(model: StateMachineModel, direction: 'LR' | 'TB'): void {
  const mmd = generateMermaidFromModel(model, direction);
  triggerDownload(`${model.id}.mmd`, mmd, 'text/plain;charset=utf-8');
}

export function exportScxmlSource(model: StateMachineModel): { warnings: string[] } {
  const res = exportModelToScxml(model);
  triggerDownload(`${model.id}.scxml`, res.xml, 'application/scxml+xml');
  return { warnings: res.warnings };
}

export function exportXStateSource(model: StateMachineModel): void {
  const code = exportModelToXStateV5(model);
  triggerDownload(`${model.id}.xstate.ts`, code, 'text/typescript;charset=utf-8');
}

export async function exportCanvasPng(viewportEl: HTMLElement | null, model: StateMachineModel): Promise<void> {
  if (!viewportEl) throw new Error('Diagram viewport element not ready.');
  const dataUrl = await toPng(viewportEl, {
    backgroundColor: '#0f172a',
    pixelRatio: 2,
    filter: (node) => {
      if (!(node instanceof HTMLElement)) return true;
      return !node.classList.contains('react-flow__minimap') && !node.classList.contains('react-flow__controls');
    },
  });
  triggerDataUrlDownload(`${model.id}.png`, dataUrl);
}

export async function exportCanvasSvg(
  viewportEl: HTMLElement | null,
  model: StateMachineModel
): Promise<void> {
  try {
    if (viewportEl) {
      const dataUrl = await toSvg(viewportEl, {
        backgroundColor: '#0f172a',
        filter: (node) => {
          if (!(node instanceof HTMLElement)) return true;
          return !node.classList.contains('react-flow__minimap') && !node.classList.contains('react-flow__controls');
        },
      });
      triggerDataUrlDownload(`${model.id}.svg`, dataUrl);
      return;
    }
  } catch {
    // Fallback to standalone SVG generator
  }
  const svg = exportModelToStandaloneSvg(model);
  triggerDownload(`${model.id}.svg`, svg, 'image/svg+xml;charset=utf-8');
}

export async function exportModelPdf(
  viewportEl: HTMLElement | null,
  model: StateMachineModel
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(16);
  doc.text(`${model.name} (v${model.modelVersion})`, 36, 38);
  doc.setFontSize(10);
  doc.text(`Domain: ${model.domain} | Modelling Type: ${model.modellingType} | States: ${model.states.length} | Transitions: ${model.transitions.length}`, 36, 56);

  let yOffset = 74;
  if (viewportEl) {
    try {
      const imgData = await toPng(viewportEl, { backgroundColor: '#0f172a', pixelRatio: 1.5 });
      doc.addImage(imgData, 'PNG', 36, yOffset, 770, 320, undefined, 'FAST');
      yOffset += 338;
    } catch {
      doc.text('(Visual canvas snapshot unavailable; see transition table below.)', 36, yOffset);
      yOffset += 20;
    }
  }

  doc.setFontSize(11);
  doc.text('Transitions Summary:', 36, yOffset);
  yOffset += 16;
  doc.setFontSize(8.5);
  for (const t of model.transitions.slice(0, 14)) {
    if (yOffset > 560) {
      doc.addPage();
      yOffset = 40;
    }
    const line = `[${t.id}] ${t.source} --(${t.event || '(always)'}${t.guard ? ` [${t.guard}]` : ''})--> ${t.target}${t.action ? ` / ${t.action}` : ''}`;
    doc.text(line.slice(0, 130), 36, yOffset);
    yOffset += 13;
  }

  doc.save(`${model.id}.pdf`);
}
