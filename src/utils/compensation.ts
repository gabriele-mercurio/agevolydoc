// Compensi: quanto matura su ogni contratto e a chi (organizzazione, commerciale, tecnici).
// Tutto si ricalcola da contratti, progetti e assegnatari delle fasi: un passo indietro dell'admin
// sul progetto toglie anche i compensi di quel passo. Si congelano solo negli estratti conto emessi.
//
// Modulo 1 (compenso fisso): quote di organizzazione e commerciale quando il contratto è "Pagato";
// quote del tecnico e del tecnico della Domanda (per il fisso sono la stessa persona, l'assegnatario
// della Domanda) quando il progetto collegato passa in "Attesa esito domanda".
// Moduli 2 e 3 (variabile): si consolida con la domanda approvata (percentuali del contratto sugli
// importi ammessi) e matura a ogni rendicontazione chiusa in proporzione al rendicontato sull'importo
// approvato; la rendicontazione finale porta al 100%. Quote: organizzazione, tecnico della
// rendicontazione, commerciale, tecnico della Domanda.
// Le percentuali vengono dal piano dei compensi valido nel giorno in cui la quota matura (vedi
// planFor); senza piani vale DEFAULT_PLAN: fisso 1/3 ciascuno a organizzazione, commerciale e
// tecnico; variabile 30% organizzazione, 30% tecnico, 25% commerciale, 15% tecnico della Domanda.
// Se manca il destinatario, o è un dipendente (o "Dipendente" non è indicato), la quota va
// all'organizzazione.   Collaudo: npm run check:compensation

import type { AppUser, CompensationPlan, CompensationShares, ContractFeeBase, ContractRecord, ProjectAmounts, ProjectRecord } from '../types';
import { computeProgressiveFee } from './contracts';
import { reportKey } from './projectLifecycle';

export const ORGANIZATION_ID = 'organizzazione';
export const ORGANIZATION_NAME = 'Organizzazione';

export type CreditRole = 'organizzazione' | 'commerciale' | 'tecnico' | 'tecnico_domanda';
export const CREDIT_ROLE_LABELS: Record<CreditRole, string> = {
  organizzazione: 'organizzazione',
  commerciale: 'commerciale',
  tecnico: 'tecnico',
  tecnico_domanda: 'tecnico della domanda',
};

export interface CompensationCredit {
  id: string;                 // stabile: stesso compenso, stesso id a ogni ricalcolo
  at: string;                 // quando è maturato (ISO)
  kind: 'fisso' | 'variabile';
  role: CreditRole;
  beneficiaryId: string;      // utente oppure ORGANIZATION_ID
  intendedUserId?: string;    // a chi sarebbe andato, se è passato all'organizzazione
  redirect?: 'dipendente' | 'mancante';
  amount: number;
  contractId: string;
  contractNumber: string;
  companyName: string;
  projectId?: string;
  projectTitle?: string;
  description: string;
}

export interface ContractCompensationSummary {
  contract: ContractRecord;
  project?: ProjectRecord;
  fixed: number;
  variable?: number;          // consolidato con la domanda approvata
  credited: number;
}

export interface CompensationInput {
  contracts: ContractRecord[];
  projects: ProjectRecord[];
  users: AppUser[];
  /** Piani dei compensi (in qualsiasi ordine); vuoto = DEFAULT_PLAN. */
  plans?: CompensationPlan[];
  /** Assegnatario (uno solo) della fase, cioè della sua check-list. */
  phaseAssignee: (phaseId: string) => string | undefined;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Piano in vigore prima di qualsiasi piano definito dall'admin. */
export const DEFAULT_PLAN: CompensationPlan = {
  id: 'iniziale',
  validFrom: '',
  fixed: { organization: 100 / 3, sales: 100 / 3, technician: 100 / 3, applicationTechnician: 0 },
  variable: { organization: 30, sales: 25, technician: 30, applicationTechnician: 15 },
  createdAt: '', createdById: '', createdByName: '',
};

/** Giorno locale (aaaa-mm-gg) di una data ISO. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Piano valido nel giorno in cui matura un compenso: l'ultimo con validFrom non successivo. */
export function planFor(plans: CompensationPlan[] | undefined, at: string): CompensationPlan {
  const day = localDay(at);
  return [...(plans || [])]
    .filter(p => p.validFrom && p.validFrom <= day)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom) || b.createdAt.localeCompare(a.createdAt))[0] || DEFAULT_PLAN;
}

/** Controlla un gruppo di percentuali: numeri tra 0 e 100 con somma 100. */
export function validateShares(s: CompensationShares, label: string): string | null {
  const values = [s.organization, s.sales, s.technician, s.applicationTechnician];
  if (values.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100)) return `${label}: le percentuali vanno da 0 a 100.`;
  if (Math.abs(values.reduce((a, b) => a + b, 0) - 100) > 0.01) return `${label}: la somma delle percentuali deve essere 100.`;
  return null;
}

/** Percentuale leggibile: 33,33%, 30%. */
export const pctLabel = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString('it-IT')}%`;

/** Data in cui il contratto è stato segnato "Pagato" (dalla cronologia). */
export function contractPaidAt(c: Pick<ContractRecord, 'status' | 'events' | 'updatedAt'>): string | undefined {
  if (c.status !== 'pagato') return undefined;
  const ev = [...(c.events || [])].reverse().find(e => e.text === 'Pagato');
  return ev?.at || c.updatedAt;
}

const BASE_FIELD: Record<ContractFeeBase, keyof ProjectAmounts> = {
  importo_progetto: 'investment',
  esl: 'esl',
  fondo_perduto: 'contribution',
  finanziamento: 'financing',
};

/** Compenso variabile (Moduli 2 e 3) sugli importi ammessi; undefined se la domanda non è approvata. */
export function variableFee(c: Pick<ContractRecord, 'module23Rules'>, approved?: ProjectAmounts): number | undefined {
  if (!approved) return undefined;
  return round2((c.module23Rules || []).reduce((sum, rule) => {
    const base = approved[BASE_FIELD[rule.base]];
    return sum + (typeof base === 'number' && base > 0 ? computeProgressiveFee(rule, base) : 0);
  }, 0));
}

/** Divide un importo in quote percentuali; i centesimi di arrotondamento vanno alla prima quota. */
export function splitAmount(amount: number, percents: number[]): number[] {
  const parts = percents.map(p => round2(amount * p / 100));
  parts[0] = round2(parts[0] + round2(amount - parts.reduce((a, b) => a + b, 0)));
  return parts;
}

/** A chi va una quota: all'utente se esiste e non è dipendente, altrimenti all'organizzazione. */
export function resolveBeneficiary(userId: string | undefined, users: AppUser[]): Pick<CompensationCredit, 'beneficiaryId' | 'intendedUserId' | 'redirect'> {
  if (!userId) return { beneficiaryId: ORGANIZATION_ID, redirect: 'mancante' };
  const user = users.find(u => u.id === userId);
  if (!user) return { beneficiaryId: ORGANIZATION_ID, intendedUserId: userId, redirect: 'mancante' };
  // "Dipendente" non indicato vale come dipendente: il compenso resta all'organizzazione.
  if (user.isEmployee !== false) return { beneficiaryId: ORGANIZATION_ID, intendedUserId: userId, redirect: 'dipendente' };
  return { beneficiaryId: userId };
}

export function computeCompensation(input: CompensationInput): { credits: CompensationCredit[]; summaries: ContractCompensationSummary[] } {
  const { contracts, projects, users, phaseAssignee, plans } = input;
  const credits: CompensationCredit[] = [];
  const summaries: ContractCompensationSummary[] = [];

  for (const c of contracts) {
    const project = projects.find(p => p.contractId === c.id);
    const base = {
      contractId: c.id,
      contractNumber: c.number,
      companyName: c.companyName,
      ...(project ? { projectId: project.id, projectTitle: project.title } : {}),
    };
    const add = (id: string, at: string, kind: CompensationCredit['kind'], role: CreditRole, userId: string | undefined, amount: number, description: string) => {
      if (!(amount > 0)) return;
      const who = role === 'organizzazione' ? { beneficiaryId: ORGANIZATION_ID } : resolveBeneficiary(userId, users);
      credits.push({ id: `${c.id}__${id}`, at, kind, role, ...who, amount: round2(amount), ...base, description });
    };

    const domanda = project?.phases.find(ph => ph.type === 'domanda');
    const domandaAssignee = domanda ? phaseAssignee(domanda.id) : undefined;

    // Modulo 1: compenso fisso, quote secondo il piano valido quando ciascuna matura.
    const fixed = c.module1Fee > 0 ? round2(c.module1Fee) : 0;
    const paidAt = contractPaidAt(c);
    const planPaid = paidAt ? planFor(plans, paidAt).fixed : undefined;
    const planApp = domanda?.closedAt ? planFor(plans, domanda.closedAt).fixed : undefined;
    const part = (pct: number) => round2(fixed * pct / 100);
    if (fixed > 0 && planPaid) {
      let org = part(planPaid.organization);
      // Stesso piano per tutte le quote (o Domanda non ancora presentata): i centesimi di arrotondamento vanno all'organizzazione.
      if (!planApp || planApp === planPaid) {
        org = round2(fixed - part(planPaid.sales) - part(planPaid.technician) - part(planPaid.applicationTechnician));
      }
      add('m1__org', paidAt!, 'fisso', 'organizzazione', undefined, org, `Modulo 1 · quota organizzazione ${pctLabel(planPaid.organization)} (contratto pagato)`);
      add('m1__comm', paidAt!, 'fisso', 'commerciale', c.salesUserId, part(planPaid.sales), `Modulo 1 · quota commerciale ${pctLabel(planPaid.sales)} (contratto pagato)`);
    }
    if (fixed > 0 && planApp) {
      add('m1__tec', domanda!.closedAt!, 'fisso', 'tecnico', domandaAssignee, part(planApp.technician), `Modulo 1 · quota tecnico ${pctLabel(planApp.technician)} (domanda presentata)`);
      add('m1__tecdom', domanda!.closedAt!, 'fisso', 'tecnico_domanda', domandaAssignee, part(planApp.applicationTechnician), `Modulo 1 · quota tecnico della domanda ${pctLabel(planApp.applicationTechnician)} (domanda presentata)`);
    }

    // Moduli 2 e 3: variabile, a quote per ogni rendicontazione chiusa.
    const variable = variableFee(c, project?.approved);
    if (project && variable && variable > 0) {
      const approvedInvestment = project.approved?.investment || 0;
      const reports = project.phases
        .filter(ph => (ph.type === 'rendicontazione_intermedia' || ph.type === 'rendicontazione_finale') && ph.closedAt)
        .sort((a, b) => (a.closedAt || '').localeCompare(b.closedAt || ''));
      let reportedSoFar = 0;
      let creditedSoFar = 0;
      for (const ph of reports) {
        const key = reportKey(ph);
        reportedSoFar += project.reportRequests?.[key]?.investment || 0;
        const target = ph.type === 'rendicontazione_finale'
          ? variable
          : approvedInvestment > 0 ? round2(Math.min(variable, variable * reportedSoFar / approvedInvestment)) : creditedSoFar;
        const tranche = round2(target - creditedSoFar);
        if (tranche <= 0) continue;
        creditedSoFar = target;
        const at = ph.closedAt!;
        const plan = planFor(plans, at).variable;
        const [org, tec, comm, tecDomanda] = splitAmount(tranche, [plan.organization, plan.technician, plan.sales, plan.applicationTechnician]);
        const what = `Moduli 2-3 · ${ph.label}`;
        add(`var__${key}__org`, at, 'variabile', 'organizzazione', undefined, org, `${what} · quota organizzazione (${pctLabel(plan.organization)})`);
        add(`var__${key}__tec`, at, 'variabile', 'tecnico', phaseAssignee(ph.id), tec, `${what} · quota tecnico (${pctLabel(plan.technician)})`);
        add(`var__${key}__comm`, at, 'variabile', 'commerciale', c.salesUserId, comm, `${what} · quota commerciale (${pctLabel(plan.sales)})`);
        add(`var__${key}__tecdom`, at, 'variabile', 'tecnico_domanda', domandaAssignee, tecDomanda, `${what} · quota tecnico della domanda (${pctLabel(plan.applicationTechnician)})`);
      }
    }

    summaries.push({
      contract: c,
      project,
      fixed,
      ...(variable !== undefined ? { variable } : {}),
      credited: round2(credits.filter(cr => cr.contractId === c.id).reduce((s, cr) => s + cr.amount, 0)),
    });
  }

  credits.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  return { credits, summaries };
}

/** Numero dell'estratto conto: EC001/2026. */
export const formatStatementNumber = (progressive: number, year: number) => `EC${String(progressive).padStart(3, '0')}/${year}`;
