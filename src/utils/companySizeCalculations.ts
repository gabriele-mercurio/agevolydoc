/**
 * Calcolo della Dimensione d'Impresa secondo la Raccomandazione 2003/361/CE della Commissione
 * Europea (allegato I al Reg. UE 651/2014 e richiamata nei Reg. De Minimis 2023/2831 e 2023/2832),
 * inclusa la "Guida all'utente alla definizione di PMI" della Commissione Europea.
 *
 * Criteri (Art. 2 dell'allegato):
 * - Effettivi (ULA - Unità Lavorative Annue)
 * - Fatturato annuo, OPPURE Totale di bilancio annuo (attivo dello stato patrimoniale)
 *   (basta soddisfare UNO dei due criteri finanziari, non entrambi)
 *
 * Soglie dimensionali:
 *  Microimpresa:  < 10 ULA  e (fatturato <= 2 Mln €  o bilancio <= 2 Mln €)
 *  Piccola:       < 50 ULA  e (fatturato <= 10 Mln € o bilancio <= 10 Mln €)
 *  Media:         < 250 ULA e (fatturato <= 50 Mln € o bilancio <= 43 Mln €)
 *  Grande:        supera le soglie della Media Impresa
 *
 * Tipologie di impresa (Art. 3 dell'allegato) e regole di aggregazione dei dati (Guida
 * dell'utente, pag. 18-19 "Dati da tenere in considerazione"):
 * - Collegata: relazione di controllo (es. partecipazione > 50%, maggioranza dei diritti di
 *   voto, potere di nomina/revoca degli organi) - i dati si sommano al 100%, a QUALSIASI
 *   profondità (catene di collegate illimitate).
 * - Associata: partecipazione tra il 25% e il 50% (in entrata o in uscita) - i dati si sommano
 *   in proporzione alla quota di partecipazione. Si include anche il 100% delle imprese
 *   COLLEGATE all'associata (la sua "famiglia" si considera un unico blocco), ma NON i dati di
 *   una ulteriore associata a monte dell'associata stessa ("associata di un'associata" esclusa).
 * - Legami (peerLinks) fra due imprese associate/collegate CON LO STESSO genitore: la FORZA del
 *   legame ne determina l'effetto sul calcolo (tre fasce, stesse soglie 25%/50% di sempre):
 *     • legame < 25%: irrilevante, nessun effetto (le due imprese restano indipendenti).
 *     • legame 25%-50%: eredità additiva. Ciascuna delle due riceve, IN AGGIUNTA alla propria
 *       quota diretta, una quota pari a (% del legame) × (quota nativa dell'altra) — es. B
 *       collegata alla richiedente (100%) e C associata diretta al 30%: un legame B-C al 30%
 *       porta C a 30% (diretta) + 30% (ereditata da B) = 60%. La somma NON promuove a collegata
 *       anche se supera il 50%: resta un'associata "potenziata".
 *     • legame > 50%: fusione piena. Le due imprese diventano un'unica famiglia (collegata fra
 *       loro): la loro quota nativa combinata decide la classificazione del blocco (collegata
 *       se >50%, associata se 25%-50%), e SE il blocco risulta collegata tutti i suoi membri
 *       vengono inclusi al 100% (es. B già collegata alla richiedente + legame di controllo con
 *       C => anche C al 100%). Corrisponde al caso di più soci di minoranza singolarmente sotto
 *       soglia ma collegati fra loro (Guida, pag. 18: la loro quota combinata nella richiedente
 *       determina la relazione del gruppo).
 * - Art. 3 § 2: le imprese esenti (università, investitori istituzionali pubblici, business
 *   angel, società di capitale di rischio, ecc.) sono escluse dal calcolo SE non sono collegate
 *   (fusione piena, legame > 50%) ad altre imprese con cui, sommate, la partecipazione supera
 *   il 50%.
 */
import {
  CompanySizeInput,
  CompanySizeCategory,
  CompanySizeBreakdownRow,
  CompanySizeExcludedRow,
  CompanySizeResult,
  RelatedEnterpriseInput,
  CompanySizePeerLink,
  ManagedCompany,
  COMPANY_SIZE_ROOT_ID,
} from '../types';

export const COMPANY_SIZE_THRESHOLDS = {
  micro: { employees: 10, turnover: 2_000_000, balanceSheetTotal: 2_000_000 },
  piccola: { employees: 50, turnover: 10_000_000, balanceSheetTotal: 10_000_000 },
  media: { employees: 250, turnover: 50_000_000, balanceSheetTotal: 43_000_000 },
};

// Soglie di RELAZIONE (non di dimensione): sotto il 25% l'impresa è autonoma (non si somma),
// tra il 25% e il 50% è associata (si somma in proporzione), oltre il 50% è collegata (100%).
export const RELATIONSHIP_THRESHOLDS = {
  associataMin: 25,
  collegataMin: 50,
};

export const COMPANY_SIZE_CATEGORY_LABELS: Record<CompanySizeCategory, string> = {
  micro: 'Microimpresa',
  piccola: 'Piccola Impresa',
  media: 'Media Impresa',
  grande: 'Grande Impresa',
};

export function createEmptyRelatedEnterprise(parentId: string = COMPANY_SIZE_ROOT_ID): RelatedEnterpriseInput {
  return {
    id: `rel_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    relationType: 'collegata',
    participationPercent: 100,
    employees: 0,
    turnover: 0,
    balanceSheetTotal: 0,
    parentId,
  };
}

export function createEmptyCompanySizeInput(companyName = ''): CompanySizeInput {
  return {
    companyName,
    ownEmployees: 0,
    ownTurnover: 0,
    ownBalanceSheetTotal: 0,
    relatedEnterprises: [],
    peerLinks: [],
  };
}

export interface McFinancialsPrefill {
  turnover: number;
  balanceSheetTotal: number;
  year: number;
}

// Estrae dall'ultimo calcolo Rating MCC salvato per l'impresa i valori A.1) Ricavi delle vendite
// e prestazioni e Totale Attivo dell'esercizio più recente (t), da usare come base per il
// Fatturato Annuo e il Totale di Bilancio Annuo del calcolo Dimensione d'Impresa.
export function getMccFinancialsPrefill(company?: ManagedCompany | null): McFinancialsPrefill | null {
  const exerciseT = company?.mccRatingAnalysis?.input?.exerciseT;
  if (!exerciseT) return null;
  const turnover = exerciseT.ce01_ricavi_vendite;
  const balanceSheetTotal = exerciseT.sp14_totale_attivo;
  if (typeof turnover !== 'number' && typeof balanceSheetTotal !== 'number') return null;
  return {
    turnover: turnover || 0,
    balanceSheetTotal: balanceSheetTotal || 0,
    year: exerciseT.year,
  };
}

// Come createEmptyCompanySizeInput, ma pre-valorizza Fatturato Annuo e Totale di Bilancio
// Annuo con i dati dell'ultimo calcolo Rating MCC dell'impresa, se disponibile.
export function createCompanySizeInputWithMccPrefill(companyName: string, company?: ManagedCompany | null): CompanySizeInput {
  const base = createEmptyCompanySizeInput(companyName);
  const prefill = getMccFinancialsPrefill(company);
  if (prefill) {
    base.ownTurnover = prefill.turnover;
    base.ownBalanceSheetTotal = prefill.balanceSheetTotal;
  }
  return base;
}

export function createEmptyPeerLink(fromId: string = '', toId: string = ''): CompanySizePeerLink {
  return {
    id: `link_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fromId,
    toId,
    percent: 0,
  };
}

// Restituisce gli id delle righe che sono discendenti (dirette o indirette) di `rowId`,
// usato dalla UI per impedire di scegliere come genitore una propria discendente (ciclo).
export function getDescendantIds(rows: RelatedEnterpriseInput[], rowId: string): Set<string> {
  const childrenByParent = new Map<string, RelatedEnterpriseInput[]>();
  for (const r of rows) {
    const list = childrenByParent.get(r.parentId) || [];
    list.push(r);
    childrenByParent.set(r.parentId, list);
  }
  const result = new Set<string>();
  const stack = [rowId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const child of childrenByParent.get(current) || []) {
      if (!result.has(child.id)) {
        result.add(child.id);
        stack.push(child.id);
      }
    }
  }
  return result;
}

interface Cluster {
  members: RelatedEnterpriseInput[];
  combinedPercent: number;
}

// Raggruppa le righe collegate allo stesso genitore in cluster, usando SOLO i legami "forti"
// (>50%, fusione piena) come relazione di equivalenza (union-find): due righe collegate
// direttamente o transitivamente da legami di controllo (A-B, B-C => A,B,C nello stesso cluster)
// finiscono nello stesso gruppo, e le loro quote di partecipazione nel genitore comune si sommano.
// I legami più deboli (25%-50%, eredità additiva) NON fondono le righe in un cluster: sono
// gestiti separatamente in calculateCompanySize come contributo aggiuntivo fra cluster distinti.
function groupIntoClusters(children: RelatedEnterpriseInput[], strongLinks: CompanySizePeerLink[]): Cluster[] {
  const links = strongLinks;
  const childIds = new Set(children.map(c => c.id));
  const parentOf = new Map<string, string>();
  const find = (id: string): string => {
    let root = parentOf.get(id) ?? id;
    while (parentOf.has(root) && parentOf.get(root) !== root) {
      root = parentOf.get(root)!;
    }
    parentOf.set(id, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parentOf.set(ra, rb);
  };

  for (const c of children) parentOf.set(c.id, c.id);
  for (const link of links) {
    if (childIds.has(link.fromId) && childIds.has(link.toId)) {
      union(link.fromId, link.toId);
    }
  }

  const groups = new Map<string, RelatedEnterpriseInput[]>();
  for (const c of children) {
    const root = find(c.id);
    const list = groups.get(root) || [];
    list.push(c);
    groups.set(root, list);
  }

  return Array.from(groups.values()).map(members => ({
    members,
    combinedPercent: members.reduce((sum, m) => sum + (m.participationPercent || 0), 0),
  }));
}

function pathLabel(names: string[]): string {
  return names.filter(Boolean).join(' → ');
}

export function calculateCompanySize(input: CompanySizeInput): CompanySizeResult {
  const breakdown: CompanySizeBreakdownRow[] = [{
    id: COMPANY_SIZE_ROOT_ID,
    source: input.companyName?.trim() || 'Impresa richiedente',
    relationType: 'richiedente',
    weight: 1,
    employees: input.ownEmployees || 0,
    turnover: input.ownTurnover || 0,
    balanceSheetTotal: input.ownBalanceSheetTotal || 0,
    weightedEmployees: input.ownEmployees || 0,
    weightedTurnover: input.ownTurnover || 0,
    weightedBalanceSheetTotal: input.ownBalanceSheetTotal || 0,
    includedVia: 'Impresa richiedente',
    parentId: '',
    depth: 0,
  }];
  const excluded: CompanySizeExcludedRow[] = [];

  const childrenByParent = new Map<string, RelatedEnterpriseInput[]>();
  for (const r of input.relatedEnterprises) {
    const list = childrenByParent.get(r.parentId) || [];
    list.push(r);
    childrenByParent.set(r.parentId, list);
  }

  const visitedNodeIds = new Set<string>();

  interface ClusterState {
    members: RelatedEnterpriseInput[];
    clusterNames: string;
    explicitCollegata: boolean;
    basePercent: number; // quota nativa (dal genitore comune), cumulata solo tramite legami "forti" (>50%)
    exempt: boolean;
    delta: number; // quota aggiuntiva ereditata da legami "medi" (25%-50%) con altri cluster fratelli
  }

  // Un cluster (nativamente collegata, o comunque oltre il 50% nativo) fa sempre da "fonte piena"
  // (100%) per l'eredità additiva verso i fratelli con cui ha un legame 25%-50%.
  function effectiveBaseForLink(state: ClusterState): number {
    return state.explicitCollegata || state.basePercent > RELATIONSHIP_THRESHOLDS.collegataMin ? 100 : state.basePercent;
  }

  function walk(nodeId: string, parentMultiplier: number, cameViaAssociata: boolean, pathNames: string[], depth: number) {
    const children = childrenByParent.get(nodeId) || [];
    if (children.length === 0) return;

    const childIds = new Set(children.map(c => c.id));
    const relevantLinks = (input.peerLinks || []).filter(l => childIds.has(l.fromId) && childIds.has(l.toId));
    const strongLinks = relevantLinks.filter(l => l.percent > RELATIONSHIP_THRESHOLDS.collegataMin);
    const mediumLinks = relevantLinks.filter(l => l.percent >= RELATIONSHIP_THRESHOLDS.associataMin && l.percent <= RELATIONSHIP_THRESHOLDS.collegataMin);

    // Passo 1: fondi in un unico cluster solo le righe legate da un legame di controllo (>50%).
    const memberIdToCluster = new Map<string, ClusterState>();
    const clusterStates: ClusterState[] = groupIntoClusters(children, strongLinks).map(({ members, combinedPercent }) => {
      const state: ClusterState = {
        members,
        clusterNames: members.map(m => m.name?.trim() || 'Impresa senza nome').join(' + '),
        explicitCollegata: members.some(m => m.relationType === 'collegata'),
        basePercent: combinedPercent,
        exempt: members.every(m => m.isExemptEntity),
        delta: 0,
      };
      for (const m of members) memberIdToCluster.set(m.id, state);
      return state;
    });

    // Esenzione Art. 3 § 2: valutata sulla quota nativa del cluster (da legami di controllo diretti),
    // non da eventuali quote ereditate da legami più deboli con altri fratelli.
    const activeClusters: ClusterState[] = [];
    for (const state of clusterStates) {
      if (state.exempt && state.basePercent <= RELATIONSHIP_THRESHOLDS.collegataMin) {
        excluded.push({
          source: state.clusterNames,
          reason: `Azienda pubblica o istituzionale esente ex Art. 3 § 2 Racc. 2003/361/CE, quota combinata ${state.basePercent}% non superiore al 50% e non collegata ad altre entità`,
          parentId: nodeId,
          depth: depth + 1,
        });
      } else {
        activeClusters.push(state);
      }
    }

    // Passo 2: legami "medi" (25%-50%) fra cluster distinti = eredità additiva reciproca. Non
    // promuovono mai a collegata da soli, anche se la somma supera il 50% (solo un legame di
    // controllo diretto, gestito al passo 1, può farlo).
    for (const link of mediumLinks) {
      const fromState = memberIdToCluster.get(link.fromId);
      const toState = memberIdToCluster.get(link.toId);
      if (!fromState || !toState || fromState === toState) continue;
      if (!activeClusters.includes(fromState) || !activeClusters.includes(toState)) continue;
      toState.delta += (link.percent / 100) * effectiveBaseForLink(fromState);
      fromState.delta += (link.percent / 100) * effectiveBaseForLink(toState);
    }

    for (const state of activeClusters) {
      const { members, clusterNames, explicitCollegata, basePercent, delta } = state;
      const boosted = Math.min(100, basePercent + delta);

      let effectiveType: 'collegata' | 'associata' | 'none';
      let effectivePercent: number;
      if (explicitCollegata || basePercent > RELATIONSHIP_THRESHOLDS.collegataMin) {
        // Collegata: controllo, per definizione OLTRE il 50% (il 50% esatto resta nella fascia associata).
        effectiveType = 'collegata';
        effectivePercent = 100;
      } else if (boosted >= RELATIONSHIP_THRESHOLDS.associataMin) {
        effectiveType = 'associata';
        effectivePercent = boosted;
      } else {
        effectiveType = 'none';
        effectivePercent = 0;
      }

      if (effectiveType === 'none') {
        excluded.push({
          source: clusterNames,
          reason: delta > 0
            ? `Quota combinata (diretta + ereditata da legami) ${Math.round(boosted * 100) / 100}% inferiore al 25%: impresa autonoma, non rientra nel calcolo`
            : `Quota combinata ${basePercent}% inferiore al 25%: impresa autonoma, non rientra nel calcolo`,
          parentId: nodeId,
          depth: depth + 1,
        });
        continue;
      }

      if (effectiveType === 'associata' && cameViaAssociata) {
        excluded.push({
          source: clusterNames,
          reason: 'Associata di un\'altra associata: esclusa dal calcolo (si considerano solo le associate immediatamente a monte dell\'impresa valutata o di una sua collegata)',
          parentId: nodeId,
          depth: depth + 1,
        });
        continue;
      }

      const clusterWeight = effectivePercent / 100;
      const totalWeight = parentMultiplier * clusterWeight;

      for (const member of members) {
        const inheritedNote = delta > 0
          ? ` (${Math.round(basePercent * 100) / 100}% diretta + ${Math.round(delta * 100) / 100}% ereditata da legami)`
          : '';
        const via = members.length > 1
          ? `${effectiveType === 'collegata' ? 'collegata' : 'associata'} (gruppo di soci collegati fra loro: ${clusterNames})${inheritedNote} di ${pathLabel(pathNames)}`
          : `${effectiveType === 'collegata' ? 'collegata' : 'associata'}${inheritedNote} di ${pathLabel(pathNames)}`;

        breakdown.push({
          id: member.id,
          source: member.name?.trim() || 'Impresa senza nome',
          relationType: effectiveType,
          weight: totalWeight,
          employees: member.employees || 0,
          turnover: member.turnover || 0,
          balanceSheetTotal: member.balanceSheetTotal || 0,
          weightedEmployees: (member.employees || 0) * totalWeight,
          weightedTurnover: (member.turnover || 0) * totalWeight,
          weightedBalanceSheetTotal: (member.balanceSheetTotal || 0) * totalWeight,
          includedVia: via,
          parentId: nodeId,
          depth: depth + 1,
          localPercent: effectiveType === 'associata' ? effectivePercent : undefined,
        });

        if (!visitedNodeIds.has(member.id)) {
          visitedNodeIds.add(member.id);
          walk(
            member.id,
            totalWeight,
            effectiveType === 'associata' ? true : cameViaAssociata,
            [...pathNames, member.name?.trim() || 'Impresa senza nome'],
            depth + 1
          );
        }
      }
    }
  }

  visitedNodeIds.add(COMPANY_SIZE_ROOT_ID);
  walk(COMPANY_SIZE_ROOT_ID, 1, false, [input.companyName?.trim() || 'Impresa richiedente'], 0);

  const aggregatedEmployeesRaw = breakdown.reduce((sum, r) => sum + r.weightedEmployees, 0);
  const aggregatedEmployees = Math.round(aggregatedEmployeesRaw * 100) / 100;
  const aggregatedTurnover = breakdown.reduce((sum, r) => sum + r.weightedTurnover, 0);
  const aggregatedBalanceSheetTotal = breakdown.reduce((sum, r) => sum + r.weightedBalanceSheetTotal, 0);

  const employeesThresholdOk = {
    micro: aggregatedEmployees < COMPANY_SIZE_THRESHOLDS.micro.employees,
    piccola: aggregatedEmployees < COMPANY_SIZE_THRESHOLDS.piccola.employees,
    media: aggregatedEmployees < COMPANY_SIZE_THRESHOLDS.media.employees,
  };
  const financialThresholdOk = {
    micro: aggregatedTurnover <= COMPANY_SIZE_THRESHOLDS.micro.turnover || aggregatedBalanceSheetTotal <= COMPANY_SIZE_THRESHOLDS.micro.balanceSheetTotal,
    piccola: aggregatedTurnover <= COMPANY_SIZE_THRESHOLDS.piccola.turnover || aggregatedBalanceSheetTotal <= COMPANY_SIZE_THRESHOLDS.piccola.balanceSheetTotal,
    media: aggregatedTurnover <= COMPANY_SIZE_THRESHOLDS.media.turnover || aggregatedBalanceSheetTotal <= COMPANY_SIZE_THRESHOLDS.media.balanceSheetTotal,
  };

  let category: CompanySizeCategory;
  if (employeesThresholdOk.micro && financialThresholdOk.micro) {
    category = 'micro';
  } else if (employeesThresholdOk.piccola && financialThresholdOk.piccola) {
    category = 'piccola';
  } else if (employeesThresholdOk.media && financialThresholdOk.media) {
    category = 'media';
  } else {
    category = 'grande';
  }

  return {
    aggregatedEmployees,
    aggregatedTurnover,
    aggregatedBalanceSheetTotal,
    category,
    categoryLabel: COMPANY_SIZE_CATEGORY_LABELS[category],
    employeesThresholdOk,
    financialThresholdOk,
    breakdown,
    excluded,
  };
}
