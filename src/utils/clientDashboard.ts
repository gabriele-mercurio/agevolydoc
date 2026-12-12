// Dashboard Cliente: situazione dei progetti di un'azienda (stati e importi) e totali.
// Funzioni pure (collaudo: npm run check:dashboard).
//
// Totali (contributo e finanziamento):
// - erogati: somma delle erogazioni confermate;
// - in attesa di erogazione: approvato − erogato, per i progetti approvati non ancora chiusi;
// - in attesa di approvazione: importi presentati dei progetti in "Attesa esito domanda".
import type { ProjectAmounts, ProjectRecord } from '../types';

export interface DashboardProjectRow {
  id: string;
  title: string;
  status: ProjectRecord['status'];
  statusNumber?: number;
  createdAt: string;
  closedAt?: string;
  submitted?: ProjectAmounts;
  approved?: ProjectAmounts;
  reported: number;              // somma degli importi rendicontati
  disbursed: ProjectAmounts;     // somma delle erogazioni confermate (contributo, finanziamento, ESL)
}

export interface DashboardTotals {
  disbursed: { contribution: number; financing: number };
  awaitingDisbursement: { contribution: number; financing: number };
  awaitingApproval: { contribution: number; financing: number };
}

const round = (v: number) => Math.round(v * 100) / 100;
const isClosed = (p: Pick<ProjectRecord, 'status'>) => p.status === 'chiuso_positivo' || p.status === 'chiuso_negativo';

export function projectRow(p: ProjectRecord): DashboardProjectRow {
  const disbursements = Object.values(p.disbursements || {});
  const sum = (key: keyof ProjectAmounts) => round(disbursements.reduce((acc, d) => acc + (d[key] || 0), 0));
  return {
    id: p.id,
    title: p.title,
    status: p.status,
    statusNumber: p.statusNumber,
    createdAt: p.createdAt,
    closedAt: p.closure?.at,
    submitted: p.submitted ? { investment: p.submitted.investment, contribution: p.submitted.contribution, financing: p.submitted.financing, esl: p.submitted.esl } : undefined,
    approved: p.approved ? { investment: p.approved.investment, contribution: p.approved.contribution, financing: p.approved.financing, esl: p.approved.esl } : undefined,
    reported: round(Object.values(p.reportRequests || {}).reduce((acc, r) => acc + (r.investment || 0), 0)),
    disbursed: { contribution: sum('contribution'), financing: sum('financing'), esl: sum('esl') },
  };
}

/** Righe dei progetti, dal più recente al più vecchio. */
export function dashboardRows(projects: ProjectRecord[]): DashboardProjectRow[] {
  return projects.map(projectRow).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function dashboardTotals(rows: DashboardProjectRow[]): DashboardTotals {
  const t: DashboardTotals = {
    disbursed: { contribution: 0, financing: 0 },
    awaitingDisbursement: { contribution: 0, financing: 0 },
    awaitingApproval: { contribution: 0, financing: 0 },
  };
  for (const r of rows) {
    t.disbursed.contribution += r.disbursed.contribution || 0;
    t.disbursed.financing += r.disbursed.financing || 0;
    if (r.approved && !isClosed(r)) {
      t.awaitingDisbursement.contribution += Math.max(0, (r.approved.contribution || 0) - (r.disbursed.contribution || 0));
      t.awaitingDisbursement.financing += Math.max(0, (r.approved.financing || 0) - (r.disbursed.financing || 0));
    }
    if (r.status === 'attesa_esito_domanda' && r.submitted) {
      t.awaitingApproval.contribution += r.submitted.contribution || 0;
      t.awaitingApproval.financing += r.submitted.financing || 0;
    }
  }
  for (const group of Object.values(t)) {
    group.contribution = round(group.contribution);
    group.financing = round(group.financing);
  }
  return t;
}
