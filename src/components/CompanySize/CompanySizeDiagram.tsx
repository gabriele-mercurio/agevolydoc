import React, { useMemo } from 'react';
import { GitBranch } from 'lucide-react';
import { CompanySizeResult, CompanySizePeerLink, CompanySizeBreakdownRow, COMPANY_SIZE_ROOT_ID } from '../../types';

interface CompanySizeDiagramProps {
  result: CompanySizeResult;
  peerLinks: CompanySizePeerLink[];
}

const NODE_R = 34;
const H_SPACING = 122;
const LEVEL_HEIGHT = 150;
const TOP_PADDING = 46;
const SIDE_PADDING = 50;

const COLORS: Record<'richiedente' | 'collegata' | 'associata' | 'esclusa', { fill: string; stroke: string; text: string }> = {
  richiedente: { fill: '#1F3A5F', stroke: '#12202F', text: '#FFFFFF' },
  collegata: { fill: '#B8862E', stroke: '#8A6520', text: '#FFFFFF' },
  associata: { fill: '#3C6E47', stroke: '#2A4E32', text: '#FFFFFF' },
  esclusa: { fill: '#E2E8F0', stroke: '#94A3B8', text: '#64748B' },
};

interface DiagramNode {
  id: string;
  kind: 'richiedente' | 'collegata' | 'associata' | 'esclusa';
  name: string;
  weight?: number;
  localPercent?: number;
  reason?: string;
  depth: number;
  children: DiagramNode[];
  x: number;
  y: number;
  subtreeWidth: number;
}

function describePieSlice(cx: number, cy: number, r: number, fraction: number): string {
  const clamped = Math.max(0, Math.min(1, fraction));
  if (clamped >= 0.9995) {
    return `M ${cx - r},${cy} A ${r},${r} 0 1,1 ${cx + r},${cy} A ${r},${r} 0 1,1 ${cx - r},${cy} Z`;
  }
  if (clamped <= 0.0005) return '';
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const startAngle = -90;
  const endAngle = startAngle + clamped * 360;
  const x1 = cx + r * Math.cos(toRad(startAngle));
  const y1 = cy + r * Math.sin(toRad(startAngle));
  const x2 = cx + r * Math.cos(toRad(endAngle));
  const y2 = cy + r * Math.sin(toRad(endAngle));
  const largeArc = clamped > 0.5 ? 1 : 0;
  return `M ${cx},${cy} L ${x1},${y1} A ${r},${r} 0 ${largeArc},1 ${x2},${y2} Z`;
}

function truncateName(name: string, max: number = 16): string {
  const clean = name.trim() || 'Impresa senza nome';
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

export const CompanySizeDiagram: React.FC<CompanySizeDiagramProps> = ({ result, peerLinks }) => {
  const layout = useMemo(() => {
    const rootRow = result.breakdown.find(r => r.relationType === 'richiedente');
    const nodesById = new Map<string, DiagramNode>();
    const rootNode: DiagramNode = {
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

    // Un'impresa compare nel diagramma solo dopo essere stata effettivamente compilata (Ragione
    // Sociale inserita): una riga appena aggiunta con "+ Aggiungi impresa", ancora senza nome, non
    // deve apparire come nodo vuoto/fuorviante.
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
    // Se il genitore diretto di una riga compilata non è (ancora) compilato, agganciala
    // visivamente al primo antenato compilato disponibile (o alla richiedente), senza alterare
    // il peso/percentuale già calcolati.
    function findDisplayParent(row: CompanySizeBreakdownRow): DiagramNode {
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
      const node = nodesById.get(row.id)!;
      findDisplayParent(row).children.push(node);
    }
    result.excluded.forEach((exc, idx) => {
      if (!isFilled(exc.source)) return;
      const node: DiagramNode = {
        id: `excluded_${idx}`,
        kind: 'esclusa',
        name: exc.source,
        reason: exc.reason,
        depth: exc.depth,
        children: [],
        x: 0,
        y: 0,
        subtreeWidth: 1,
      };
      const parent = nodesById.get(exc.parentId) || rootNode;
      parent.children.push(node);
    });

    function computeWidth(node: DiagramNode): number {
      node.subtreeWidth = node.children.length === 0
        ? 1
        : node.children.reduce((sum, c) => sum + computeWidth(c), 0);
      return node.subtreeWidth;
    }
    computeWidth(rootNode);

    let maxDepthFound = 0;
    (function findMaxDepth(node: DiagramNode) {
      maxDepthFound = Math.max(maxDepthFound, node.depth);
      node.children.forEach(findMaxDepth);
    })(rootNode);

    function assignPositions(node: DiagramNode, xStart: number) {
      const slotWidth = node.subtreeWidth * H_SPACING;
      node.x = xStart + slotWidth / 2;
      node.y = (maxDepthFound - node.depth) * LEVEL_HEIGHT + TOP_PADDING;
      let childX = xStart;
      for (const child of node.children) {
        assignPositions(child, childX);
        childX += child.subtreeWidth * H_SPACING;
      }
    }
    assignPositions(rootNode, SIDE_PADDING);

    const allNodes: DiagramNode[] = [];
    const edges: { from: DiagramNode; to: DiagramNode }[] = [];
    (function collect(node: DiagramNode) {
      allNodes.push(node);
      for (const child of node.children) {
        edges.push({ from: node, to: child });
        collect(child);
      }
    })(rootNode);

    const nodesByOriginalId = new Map(allNodes.filter(n => !n.id.startsWith('excluded_')).map(n => [n.id, n]));

    const svgWidth = rootNode.subtreeWidth * H_SPACING + SIDE_PADDING * 2;
    const svgHeight = (maxDepthFound + 1) * LEVEL_HEIGHT + TOP_PADDING + NODE_R + 30;

    return { rootNode, allNodes, edges, nodesByOriginalId, svgWidth, svgHeight, maxDepthFound };
  }, [result]);

  const { allNodes, edges, nodesByOriginalId, svgWidth, svgHeight } = layout;

  const validPeerLinks = useMemo(() => {
    return (peerLinks || [])
      .map(link => ({
        link,
        from: nodesByOriginalId.get(link.fromId),
        to: nodesByOriginalId.get(link.toId),
      }))
      .filter((l): l is { link: CompanySizePeerLink; from: DiagramNode; to: DiagramNode } => Boolean(l.from && l.to));
  }, [peerLinks, nodesByOriginalId]);

  const totalsList = useMemo(() => {
    const nonRoot = result.breakdown
      .filter(r => r.relationType !== 'richiedente' && r.source?.trim())
      .sort((a, b) => b.depth - a.depth);
    const rootRow = result.breakdown.find(r => r.relationType === 'richiedente');
    return rootRow ? [...nonRoot, rootRow] : nonRoot;
  }, [result.breakdown]);

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-2xs overflow-hidden">
      <div className="px-4 py-3 border-b border-[#D6DCD4] flex items-center gap-2">
        <GitBranch className="w-4 h-4 text-[#1F3A5F]" />
        <h3 className="text-sm font-bold text-[#12202F]">Diagramma delle partecipazioni</h3>
      </div>

      {/* Legenda */}
      <div className="px-4 py-2.5 border-b border-[#D6DCD4] bg-[#F0F2EF]/40 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-slate-600">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS.richiedente.fill }} /> Richiedente</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS.collegata.fill }} /> Collegata</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS.associata.fill }} /> Associata</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full border border-dashed border-slate-400" style={{ background: COLORS.esclusa.fill }} /> Esclusa dal calcolo</span>
        <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-slate-400" /> Legame reciproco tra soci</span>
      </div>

      <div className="flex flex-col lg:flex-row">
        {/* Pannello "Il mio totale" */}
        <div className="lg:w-56 shrink-0 border-b lg:border-b-0 lg:border-r border-[#D6DCD4] p-4">
          <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Il mio totale</h4>
          <div className="border-l-2 border-dashed border-[#B8862E]/50 pl-3 space-y-1.5">
            {totalsList.map((row, idx) => {
              const prevDepth = idx > 0 ? totalsList[idx - 1].depth : null;
              const showDivider = prevDepth !== null && prevDepth !== row.depth;
              return (
                <React.Fragment key={row.id + idx}>
                  {showDivider && <div className="h-px bg-slate-200 my-1.5" />}
                  <div className="text-xs text-slate-700">
                    <span className="font-mono font-bold text-[#12202F]">{Math.round(row.weight * 10000) / 100}%</span>
                    {' '}di <span className="font-semibold">{row.source}</span>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Diagramma SVG */}
        <div className="flex-1 overflow-x-auto p-4 bg-[#FAFBFA]">
          <svg width={svgWidth} height={svgHeight} style={{ minWidth: svgWidth }}>
            {/* Legami reciproci tra soci (dietro tutto) */}
            {validPeerLinks.map(({ link, from, to }) => {
              const midX = (from.x + to.x) / 2;
              const bulgeY = Math.min(from.y, to.y) - 34;
              return (
                <g key={link.id}>
                  <path
                    d={`M ${from.x},${from.y} Q ${midX},${bulgeY} ${to.x},${to.y}`}
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth={1.5}
                    strokeDasharray="4,3"
                  />
                  <rect x={midX - 20} y={bulgeY - 18} width={40} height={16} rx={4} fill="white" stroke="#E2E8F0" />
                  <text x={midX} y={bulgeY - 6} textAnchor="middle" fontSize={9} fill="#64748B" fontWeight={600}>
                    {link.percent}%
                  </text>
                </g>
              );
            })}

            {/* Rami dell'albero */}
            {edges.map(({ from, to }, idx) => {
              const color = to.kind === 'esclusa' ? '#94A3B8' : COLORS[to.kind].stroke;
              const label = to.kind === 'collegata'
                ? 'Collegata'
                : to.kind === 'associata'
                  ? `Associata${to.localPercent !== undefined ? ` ${Math.round(to.localPercent)}%` : ''}`
                  : 'Esclusa';
              const midX = (from.x + to.x) / 2;
              const midY = (from.y + to.y) / 2;
              return (
                <g key={`edge_${idx}`}>
                  <line
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={color}
                    strokeWidth={1.5}
                    strokeDasharray="5,4"
                  />
                  <rect x={midX - label.length * 3} y={midY - 8} width={label.length * 6} height={14} rx={3} fill="#FAFBFA" />
                  <text x={midX} y={midY + 3} textAnchor="middle" fontSize={9} fontWeight={700} fill={color}>
                    {label}
                  </text>
                </g>
              );
            })}

            {/* Nodi */}
            {allNodes.map(node => {
              const colors = COLORS[node.kind];
              const fraction = node.kind === 'esclusa' ? 0 : (node.weight ?? 0);
              const pct = node.kind === 'esclusa' ? null : Math.round((node.weight ?? 0) * 10000) / 100;
              return (
                <g key={node.id}>
                  {node.kind === 'esclusa' ? (
                    <>
                      <circle cx={node.x} cy={node.y} r={NODE_R} fill={colors.fill} stroke={colors.stroke} strokeWidth={1.5} strokeDasharray="4,3" />
                      <text x={node.x} y={node.y + 1} textAnchor="middle" fontSize={14} fontWeight={700} fill={colors.text}>✕</text>
                      <text x={node.x} y={node.y + 20} textAnchor="middle" fontSize={8} fontWeight={700} fill="#B91C1C">STOP</text>
                    </>
                  ) : (
                    <>
                      <circle cx={node.x} cy={node.y} r={NODE_R} fill="#F1F5F9" stroke={colors.stroke} strokeWidth={1.5} />
                      <path d={describePieSlice(node.x, node.y, NODE_R, fraction)} fill={colors.fill} />
                      <circle cx={node.x} cy={node.y} r={NODE_R} fill="none" stroke={colors.stroke} strokeWidth={1.5} />
                      <text x={node.x} y={node.y + 4} textAnchor="middle" fontSize={12} fontWeight={800} fill={colors.text} style={{ paintOrder: 'stroke', stroke: colors.stroke, strokeWidth: 2 }}>
                        {pct}%
                      </text>
                    </>
                  )}
                  <text x={node.x} y={node.y + NODE_R + 14} textAnchor="middle" fontSize={10} fontWeight={700} fill="#12202F">
                    {truncateName(node.name)}
                  </text>
                  <title>{node.kind === 'esclusa' ? `${node.name}: ${node.reason}` : `${node.name} — ${pct}% del totale`}</title>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
