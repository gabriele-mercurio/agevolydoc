import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CompanySizeInput,
  CompanySizeResult,
  CompanySizeBreakdownRow,
  CompanySizePeerLink,
  EnterpriseEntity,
  COMPANY_SIZE_ROOT_ID,
  PdfBrandingData,
} from '../types';
import { COMPANY_SIZE_THRESHOLDS } from './companySizeCalculations';
import { formatEuro } from './deMinimisCalculations';
import { drawPdfBrandingHeader } from './pdfBrandingHeader';

export interface CompanySizePdfReportOptions {
  company: EnterpriseEntity;
  input: CompanySizeInput;
  result: CompanySizeResult;
  branding?: PdfBrandingData;
}

const CATEGORY_BANNER_COLOR: Record<CompanySizeResult['category'], [number, number, number]> = {
  micro: [30, 74, 154], // #1F3A5F
  piccola: [60, 110, 71], // #3C6E47
  media: [180, 83, 9], // amber-700, come la categoria "media" nell'app
  grande: [159, 18, 57], // rose-800
};

// -------------------------------------------------------------------------
// DIAGRAMMA DELLE PARTECIPAZIONI (ricalca, in mm/vettoriale jsPDF, lo stesso
// layout ad albero "a spicchi" di CompanySizeDiagram.tsx: stessa logica di
// posizionamento subtree-width, stessi colori per relazione, stesso
// trattamento delle righe escluse e dei legami tra soci).
// -------------------------------------------------------------------------

const DIAG_NODE_R = 7; // mm
const DIAG_H_SPACING = 30; // mm
const DIAG_LEVEL_HEIGHT = 32; // mm
const DIAG_TOP_PADDING = 10; // mm
const DIAG_SIDE_PADDING = 10; // mm

const DIAG_COLORS: Record<'richiedente' | 'collegata' | 'associata' | 'esclusa', { fill: [number, number, number]; stroke: [number, number, number]; text: [number, number, number] }> = {
  richiedente: { fill: [31, 58, 95], stroke: [18, 32, 47], text: [255, 255, 255] },
  collegata: { fill: [184, 134, 46], stroke: [138, 101, 32], text: [255, 255, 255] },
  associata: { fill: [60, 110, 71], stroke: [42, 78, 50], text: [255, 255, 255] },
  esclusa: { fill: [226, 232, 240], stroke: [148, 163, 184], text: [100, 116, 139] },
};

interface DiagNode {
  id: string;
  kind: 'richiedente' | 'collegata' | 'associata' | 'esclusa';
  name: string;
  weight?: number;
  localPercent?: number;
  depth: number;
  children: DiagNode[];
  x: number;
  y: number;
  subtreeWidth: number;
}

function diagTruncateName(name: string, max: number = 18): string {
  const clean = name.trim() || 'Impresa senza nome';
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

// Disegna uno spicchio di torta pieno (0-1 = frazione del cerchio, partendo dalle ore 12,
// in senso orario) approssimando l'arco con una spezzata poligonale chiusa sul centro.
function drawPieWedge(doc: jsPDF, cx: number, cy: number, r: number, fraction: number, fill: [number, number, number]) {
  const clamped = Math.max(0, Math.min(1, fraction));
  if (clamped <= 0.0005) return;
  doc.setFillColor(fill[0], fill[1], fill[2]);
  if (clamped >= 0.9995) {
    doc.circle(cx, cy, r, 'F');
    return;
  }
  const startAngle = -90;
  const endAngle = startAngle + clamped * 360;
  const steps = Math.max(2, Math.ceil(clamped * 48));
  const pts: [number, number][] = [[cx, cy]];
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + ((endAngle - startAngle) * i) / steps;
    const rad = (a * Math.PI) / 180;
    pts.push([cx + r * Math.cos(rad), cy + r * Math.sin(rad)]);
  }
  const deltas: number[][] = [];
  for (let i = 1; i < pts.length; i++) {
    deltas.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
  }
  doc.lines(deltas, pts[0][0], pts[0][1], [1, 1], 'F', true);
}

// Testo con un piccolo "contorno" nel colore del bordo del nodo (4 copie offset dietro al
// testo bianco): nella versione SVG la percentuale al centro del nodo resta leggibile anche
// sopra lo sfondo chiaro non colorato grazie a un contorno via paintOrder/stroke, qui
// replicato disegnando più copie leggermente spostate prima del testo bianco in primo piano.
function drawOutlinedCenterText(doc: jsPDF, text: string, x: number, y: number, fontSize: number, fill: [number, number, number], stroke: [number, number, number]) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize);
  const offsets: [number, number][] = [[-0.22, 0], [0.22, 0], [0, -0.22], [0, 0.22], [-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]];
  doc.setTextColor(stroke[0], stroke[1], stroke[2]);
  offsets.forEach(([dx, dy]) => doc.text(text, x + dx, y + dy, { align: 'center' } as any));
  doc.setTextColor(fill[0], fill[1], fill[2]);
  doc.text(text, x, y, { align: 'center' } as any);
}

// Piccola etichetta con sfondo bianco arrotondato, centrata su (cx,cy) — usata per le
// etichette degli archi ("Collegata", "Associata 38%", "Esclusa") e dei legami (%).
function drawEdgeLabel(doc: jsPDF, cx: number, cy: number, text: string, color: [number, number, number]) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  const w = doc.getTextWidth(text) + 3;
  doc.setFillColor(250, 251, 250);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(cx - w / 2, cy - 2.6, w, 5.2, 0.8, 0.8, 'FD');
  doc.setTextColor(color[0], color[1], color[2]);
  doc.text(text, cx, cy + 1.2, { align: 'center' } as any);
}

function drawParticipationDiagram(doc: jsPDF, result: CompanySizeResult, peerLinks: CompanySizePeerLink[], sectionNumber: number) {
  doc.addPage();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let currentY = 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text(`${sectionNumber}. DIAGRAMMA DELLE PARTECIPAZIONI`, 14, currentY);
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.4);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 7;

  // Legenda
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  const legendItems: [string, [number, number, number]][] = [
    ['Richiedente', DIAG_COLORS.richiedente.fill],
    ['Collegata', DIAG_COLORS.collegata.fill],
    ['Associata', DIAG_COLORS.associata.fill],
    ['Esclusa dal calcolo', DIAG_COLORS.esclusa.fill],
  ];
  let legendX = 14;
  legendItems.forEach(([label, color]) => {
    doc.setFillColor(color[0], color[1], color[2]);
    doc.circle(legendX + 1, currentY - 1, 1, 'F');
    doc.setTextColor(71, 85, 105);
    doc.text(label, legendX + 3.5, currentY);
    legendX += doc.getTextWidth(label) + 10;
  });
  currentY += 6;

  // --- Costruzione dell'albero (stessa logica di CompanySizeDiagram.tsx) ---
  const rootRow = result.breakdown.find(r => r.relationType === 'richiedente');
  const nodesById = new Map<string, DiagNode>();
  const rootNode: DiagNode = {
    id: rootRow?.id || 'root',
    kind: 'richiedente',
    name: rootRow?.source || 'Impresa richiedente',
    weight: 1,
    depth: 0,
    children: [],
    x: 0,
    y: 0,
    subtreeWidth: 1,
  };
  nodesById.set(rootNode.id, rootNode);

  const isFilled = (name: string) => Boolean(name?.trim());

  for (const row of result.breakdown) {
    if (row.relationType === 'richiedente') continue;
    if (!isFilled(row.source)) continue;
    nodesById.set(row.id, {
      id: row.id,
      kind: row.relationType as 'collegata' | 'associata',
      name: row.source,
      weight: row.weight,
      localPercent: row.localPercent,
      depth: row.depth,
      children: [],
      x: 0,
      y: 0,
      subtreeWidth: 1,
    });
  }
  function findDisplayParent(row: CompanySizeBreakdownRow): DiagNode {
    let currentParentId = row.parentId;
    const visitedIds = new Set<string>();
    while (currentParentId && currentParentId !== COMPANY_SIZE_ROOT_ID && !visitedIds.has(currentParentId)) {
      visitedIds.add(currentParentId);
      const candidate = nodesById.get(currentParentId);
      if (candidate) return candidate;
      const parentRow = result.breakdown.find(r => r.id === currentParentId);
      if (!parentRow) break;
      currentParentId = parentRow.parentId;
    }
    return rootNode;
  }
  for (const row of result.breakdown) {
    if (row.relationType === 'richiedente') continue;
    if (!isFilled(row.source)) continue;
    findDisplayParent(row).children.push(nodesById.get(row.id)!);
  }
  result.excluded.forEach((exc, idx) => {
    if (!isFilled(exc.source)) return;
    const node: DiagNode = {
      id: `excluded_${idx}`,
      kind: 'esclusa',
      name: exc.source,
      depth: exc.depth,
      children: [],
      x: 0,
      y: 0,
      subtreeWidth: 1,
    };
    const parent = nodesById.get(exc.parentId) || rootNode;
    parent.children.push(node);
  });

  function computeWidth(node: DiagNode): number {
    node.subtreeWidth = node.children.length === 0 ? 1 : node.children.reduce((sum, c) => sum + computeWidth(c), 0);
    return node.subtreeWidth;
  }
  computeWidth(rootNode);

  let maxDepthFound = 0;
  (function findMaxDepth(node: DiagNode) {
    maxDepthFound = Math.max(maxDepthFound, node.depth);
    node.children.forEach(findMaxDepth);
  })(rootNode);

  function assignPositions(node: DiagNode, xStart: number) {
    const slotWidth = node.subtreeWidth * DIAG_H_SPACING;
    node.x = xStart + slotWidth / 2;
    node.y = (maxDepthFound - node.depth) * DIAG_LEVEL_HEIGHT + DIAG_TOP_PADDING;
    let childX = xStart;
    for (const child of node.children) {
      assignPositions(child, childX);
      childX += child.subtreeWidth * DIAG_H_SPACING;
    }
  }
  assignPositions(rootNode, DIAG_SIDE_PADDING);

  const allNodes: DiagNode[] = [];
  const edges: { from: DiagNode; to: DiagNode }[] = [];
  (function collect(node: DiagNode) {
    allNodes.push(node);
    for (const child of node.children) {
      edges.push({ from: node, to: child });
      collect(child);
    }
  })(rootNode);

  const nodesByOriginalId = new Map(allNodes.filter(n => !n.id.startsWith('excluded_')).map(n => [n.id, n]));
  const validPeerLinks = (peerLinks || [])
    .map(link => ({ link, from: nodesByOriginalId.get(link.fromId), to: nodesByOriginalId.get(link.toId) }))
    .filter((l): l is { link: CompanySizePeerLink; from: DiagNode; to: DiagNode } => Boolean(l.from && l.to));

  // Scala il disegno "naturale" (in mm) per farlo rientrare nella larghezza pagina e
  // nell'altezza residua della pagina corrente (la sezione occupa sempre una pagina intera).
  const naturalWidth = rootNode.subtreeWidth * DIAG_H_SPACING + DIAG_SIDE_PADDING * 2;
  const naturalHeight = (maxDepthFound + 1) * DIAG_LEVEL_HEIGHT + DIAG_TOP_PADDING + DIAG_NODE_R + 14;
  const availableWidth = pageWidth - 28;
  const availableHeight = pageHeight - currentY - 16;
  const scale = Math.min(1, availableWidth / naturalWidth, availableHeight / naturalHeight);

  const originX = 14 + Math.max(0, (availableWidth - naturalWidth * scale) / 2);
  const originY = currentY;
  const tx = (x: number) => originX + x * scale;
  const ty = (y: number) => originY + y * scale;
  const r = DIAG_NODE_R * scale;

  // Legami reciproci fra soci (dietro tutto): stessa curva a "pancia" della versione SVG,
  // approssimata con una bezier cubica costruita dal punto di controllo quadratico.
  validPeerLinks.forEach(({ link, from, to }) => {
    const x1 = tx(from.x), y1 = ty(from.y);
    const x2 = tx(to.x), y2 = ty(to.y);
    const qx = (x1 + x2) / 2;
    const qy = Math.min(y1, y2) - 9 * scale;
    const c1x = x1 + (2 / 3) * (qx - x1);
    const c1y = y1 + (2 / 3) * (qy - y1);
    const c2x = x2 + (2 / 3) * (qx - x2);
    const c2y = y2 + (2 / 3) * (qy - y2);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([1, 1], 0);
    doc.lines([[c1x - x1, c1y - y1, c2x - x1, c2y - y1, x2 - x1, y2 - y1]], x1, y1, [1, 1], 'S');
    doc.setLineDashPattern([], 0);
    drawEdgeLabel(doc, qx, qy, `${link.percent}%`, [100, 116, 139]);
  });

  // Rami dell'albero
  edges.forEach(({ from, to }) => {
    const color = to.kind === 'esclusa' ? [148, 163, 184] as [number, number, number] : DIAG_COLORS[to.kind].stroke;
    const label = to.kind === 'collegata'
      ? 'Collegata'
      : to.kind === 'associata'
        ? `Associata${to.localPercent !== undefined ? ` ${Math.round(to.localPercent)}%` : ''}`
        : 'Esclusa';
    const x1 = tx(from.x), y1 = ty(from.y), x2 = tx(to.x), y2 = ty(to.y);
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setLineWidth(0.35);
    doc.setLineDashPattern([1.2, 1], 0);
    doc.line(x1, y1, x2, y2);
    doc.setLineDashPattern([], 0);
    drawEdgeLabel(doc, (x1 + x2) / 2, (y1 + y2) / 2, label, color);
  });

  // Nodi
  allNodes.forEach(node => {
    const colors = DIAG_COLORS[node.kind];
    const cx = tx(node.x), cy = ty(node.y);
    if (node.kind === 'esclusa') {
      doc.setFillColor(colors.fill[0], colors.fill[1], colors.fill[2]);
      doc.setDrawColor(colors.stroke[0], colors.stroke[1], colors.stroke[2]);
      doc.setLineWidth(0.4);
      doc.setLineDashPattern([1, 1], 0);
      doc.circle(cx, cy, r, 'FD');
      doc.setLineDashPattern([], 0);
      doc.setTextColor(colors.text[0], colors.text[1], colors.text[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(6, 11 * scale));
      doc.text('X', cx, cy + 1, { align: 'center' } as any);
      doc.setFontSize(Math.max(5, 6.5 * scale));
      doc.setTextColor(185, 28, 28);
      doc.text('STOP', cx, cy + r + 4.5, { align: 'center' } as any);
    } else {
      const fraction = node.weight ?? 0;
      const pct = Math.round(fraction * 10000) / 100;
      doc.setFillColor(241, 245, 249);
      doc.circle(cx, cy, r, 'F');
      drawPieWedge(doc, cx, cy, r, fraction, colors.fill);
      doc.setDrawColor(colors.stroke[0], colors.stroke[1], colors.stroke[2]);
      doc.setLineWidth(0.4);
      doc.circle(cx, cy, r, 'S');
      drawOutlinedCenterText(doc, `${pct}%`, cx, cy + 1, Math.max(6, 8.5 * scale), colors.text, colors.stroke);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(5.5, 7 * scale));
    doc.setTextColor(18, 32, 47);
    doc.text(diagTruncateName(node.name), cx, cy + r + (node.kind === 'esclusa' ? 8 : 5.5), { align: 'center' } as any);
  });
}

export function generateCompanySizePdfReport({
  company,
  input,
  result,
  branding,
}: CompanySizePdfReportOptions): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const currentDateFormatted = new Date().toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const reportId = `DIM-${Date.now().toString().slice(-8)}`;
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 14;
  currentY = drawPdfBrandingHeader(doc, branding, currentY);

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(14, currentY, pageWidth - 28, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('REPORT CALCOLO DIMENSIONE D\'IMPRESA', 18, currentY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text('Classificazione Micro/Piccola/Media/Grande Impresa ai sensi dell\'Art. 2 e 3, Allegato I, Racc. 2003/361/CE', 18, currentY + 15);

  currentY += 27;

  // Metadata Bar
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, currentY, pageWidth - 28, 10, 1.5, 1.5, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Identificativo Report: ', 18, currentY + 6.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(reportId, 50, currentY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Data e Ora Generazione: ', 110, currentY + 6.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(currentDateFormatted, 146, currentY + 6.5);

  currentY += 15;

  // 1. ANAGRAFICA AZIENDALE
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('1. ANAGRAFICA AZIENDALE', 14, currentY);
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.4);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const relatedCount = input.relatedEnterprises.length;
  const companyRows = [
    ['Ragione Sociale / Denominazione:', input.companyName?.trim() || company.companyName || '-'],
    ['Codice Fiscale / Partita IVA:', company.vatNumber || '-'],
    ['Sede Legale / Territorio:', company.city || '—'],
    ['Imprese Associate/Collegate Dichiarate:', relatedCount > 0 ? `${relatedCount} impresa/e` : 'Nessuna (impresa autonoma)'],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [],
    body: companyRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 70 },
      1: { fontStyle: 'normal' },
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 2. ESITO CLASSIFICAZIONE
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('2. ESITO CLASSIFICAZIONE', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const bannerColor = CATEGORY_BANNER_COLOR[result.category];
  doc.setFillColor(bannerColor[0], bannerColor[1], bannerColor[2]);
  doc.roundedRect(14, currentY, pageWidth - 28, 16, 2, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('DIMENSIONE D\'IMPRESA RISULTANTE', 18, currentY + 6);
  doc.setFontSize(13);
  doc.text(result.categoryLabel, 18, currentY + 12.5);

  currentY += 20;

  // 3 Summary cards (stesso pattern del report De Minimis: etichetta sopra, valore sotto,
  // evita qualunque rischio di sovrapposizione fra etichette e valori lunghi).
  const cardWidth = (pageWidth - 28 - 8) / 3;
  const summaryCards: [string, string][] = [
    ['DIPENDENTI (ULA)', result.aggregatedEmployees.toLocaleString('it-IT', { maximumFractionDigits: 2 })],
    ['FATTURATO ANNUO', formatEuro(result.aggregatedTurnover)],
    ['TOT. BILANCIO ANNUO', formatEuro(result.aggregatedBalanceSheetTotal)],
  ];
  summaryCards.forEach(([label, value], idx) => {
    const cardX = 14 + idx * (cardWidth + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cardX, currentY, cardWidth, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(label, cardX + 3, currentY + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(value, cardX + 3, currentY + 11.5);
  });

  currentY += 20;

  // 3. VERIFICA SOGLIE
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('3. VERIFICA SOGLIE DIMENSIONALI (ART. 2, ALLEGATO I)', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const thresholdRows: { key: 'micro' | 'piccola' | 'media'; label: string }[] = [
    { key: 'micro', label: 'Microimpresa' },
    { key: 'piccola', label: 'Piccola Impresa' },
    { key: 'media', label: 'Media Impresa' },
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Categoria', 'Dipendenti <', 'Fatturato max', 'oppure Bilancio max', 'Esito']],
    body: thresholdRows.map(row => {
      const t = COMPANY_SIZE_THRESHOLDS[row.key];
      const ok = result.employeesThresholdOk[row.key] && result.financialThresholdOk[row.key];
      return [
        row.label,
        t.employees.toString(),
        formatEuro(t.turnover),
        formatEuro(t.balanceSheetTotal),
        ok ? 'Soddisfatta' : 'Non soddisfatta',
      ];
    }),
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 2,
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
    },
    columnStyles: {
      0: { fontStyle: 'bold' },
      4: { halign: 'center' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 4) {
        const isOk = data.cell.raw === 'Soddisfatta';
        data.cell.styles.textColor = isOk ? [16, 150, 105] : [148, 163, 184];
        data.cell.styles.fontStyle = 'bold';
      }
      const rowLabel = thresholdRows[data.row.index]?.label;
      if (data.section === 'body' && rowLabel === result.categoryLabel) {
        data.cell.styles.fillColor = [240, 242, 239];
      }
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 4. DETTAGLIO AGGREGAZIONE (Impresa Unica)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('4. DETTAGLIO AGGREGAZIONE DATI (ASSOCIATE / COLLEGATE)', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  if (result.breakdown.length <= 1) {
    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      head: [['Impresa', 'Relazione', 'Quota', 'Dipendenti', 'Fatturato', 'Tot. Bilancio']],
      body: [[
        {
          content: 'Nessuna impresa associata o collegata: dimensione calcolata sui soli dati dell\'impresa richiedente.',
          colSpan: 6,
          styles: { halign: 'center', textColor: [100, 116, 139], fontStyle: 'italic', cellPadding: 4 },
        },
      ]],
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontSize: 7.5,
        fontStyle: 'bold',
        cellPadding: 2,
      },
    });
  } else {
    const relationLabel = (t: string) => t === 'richiedente' ? 'Richiedente' : t === 'collegata' ? 'Collegata' : 'Associata';
    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      head: [['Impresa', 'Percorso', 'Relazione', 'Quota', 'Dipendenti', 'Fatturato', 'Tot. Bilancio']],
      body: result.breakdown.map(row => [
        row.source,
        row.includedVia.replace(/→/g, '->'),
        relationLabel(row.relationType),
        `${Math.round(row.weight * 10000) / 100}%`,
        row.weightedEmployees.toLocaleString('it-IT', { maximumFractionDigits: 2 }),
        formatEuro(row.weightedTurnover),
        formatEuro(row.weightedBalanceSheetTotal),
      ]),
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontSize: 7,
        fontStyle: 'bold',
        cellPadding: 2,
      },
      styles: {
        fontSize: 7,
        cellPadding: 2,
        textColor: [30, 41, 59],
      },
      columnStyles: {
        0: { cellWidth: 30, fontStyle: 'bold' },
        1: { cellWidth: 44 },
        2: { cellWidth: 20 },
        3: { cellWidth: 16, halign: 'right' },
        4: { cellWidth: 20, halign: 'right' },
        5: { cellWidth: 26, halign: 'right' },
        6: { cellWidth: 26, halign: 'right' },
      },
    });
  }

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 5. DIAGRAMMA DELLE PARTECIPAZIONI (pagina dedicata, solo se ci sono imprese dichiarate)
  let nextSectionNumber = 5;
  if (input.relatedEnterprises.length > 0) {
    drawParticipationDiagram(doc, result, input.peerLinks || [], nextSectionNumber);
    nextSectionNumber++;
    currentY = doc.internal.pageSize.getHeight(); // forza una nuova pagina per la sezione successiva
  }

  // 6. IMPRESE ESCLUSE DAL CALCOLO (se presenti)
  if (result.excluded.length > 0) {
    if (currentY > doc.internal.pageSize.getHeight() - 60) {
      doc.addPage();
      currentY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 58, 138);
    doc.text(`${nextSectionNumber}. IMPRESE ESCLUSE DAL CALCOLO`, 14, currentY);
    doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
    currentY += 5;

    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      head: [['Impresa', 'Motivazione dell\'esclusione']],
      body: result.excluded.map(row => [row.source, row.reason]),
      headStyles: {
        fillColor: [146, 64, 14],
        textColor: [255, 255, 255],
        fontSize: 7.5,
        fontStyle: 'bold',
        cellPadding: 2,
      },
      styles: {
        fontSize: 7.5,
        cellPadding: 2,
        textColor: [51, 39, 15],
        fillColor: [255, 251, 235],
      },
      columnStyles: {
        0: { cellWidth: 45, fontStyle: 'bold' },
      },
    });

    currentY = (doc as any).lastAutoTable.finalY + 6;
  }

  // Ensure enough space for the disclaimer on the current or new page
  if (currentY > doc.internal.pageSize.getHeight() - 40) {
    doc.addPage();
    currentY = 20;
  }

  // Disclaimer Box
  const disclaimerText =
    'Il presente calcolo applica i criteri della Raccomandazione 2003/361/CE della Commissione Europea relativa alla definizione di micro, piccole e medie imprese, sulla base dei dati inseriti dall\'utente. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; NON costituisce un documento ufficiale né una certificazione avente valore legale, e NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell\'Ente Istruttore o dell\'Amministrazione Concedente. La corretta individuazione delle imprese associate/collegate (incluse le relazioni indirette e tramite persone fisiche) richiede un\'analisi puntuale della compagine societaria e dei patti parasociali, che resta responsabilità del compilatore. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore.';

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);

  const disclaimerLines = doc.splitTextToSize(disclaimerText, pageWidth - 36);
  const disclaimerBoxHeight = (disclaimerLines.length * 3.8) + 6;

  doc.roundedRect(14, currentY, pageWidth - 28, disclaimerBoxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(disclaimerLines, 18, currentY + 4.5);

  // Numero di pagina in header e footer standard su tutte le pagine
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`Pag. ${i}/${totalPages}`, pageWidth - 14, 10, { align: 'right' } as any);

    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
    doc.text(
      'Documento elaborato con EdiGest',
      14,
      pageHeight - 6
    );
    doc.text(
      `© ${new Date().getFullYear()}`,
      pageWidth - 14,
      pageHeight - 6,
      { align: 'right' } as any
    );
  }

  // Trigger download
  const cleanName = (company.companyName || input.companyName || 'Impresa').replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `Report_Dimensione_Impresa_${cleanName}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}
