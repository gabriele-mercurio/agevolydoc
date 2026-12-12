// Funnel di vendita delle aziende del portfolio: fasi, etichette e colori delle label.
// La fase la vedono tutti sulle card; la cambiano e vedono la pagina "Funnel di vendita" solo
// admin e consulenti (hasFullAccess), come nelle regole Firestore.
import { AppUser, ManagedCompany, SalesStage } from '../types';
import { hasFullAccess } from './accessControl';

export interface SalesStageInfo {
  id: SalesStage;
  label: string;
  /** Classi della label sulle card. */
  badge: string;
  /** Colore della testata della colonna nella pagina del funnel. */
  column: string;
}

// Colori distinti per fase, senza ambra (riservata ad avvisi e stati da verificare).
export const SALES_STAGES: SalesStageInfo[] = [
  { id: 'prospect', label: 'Prospect', badge: 'bg-slate-100 text-slate-700 border-slate-300', column: 'border-slate-400' },
  { id: 'lead', label: 'Lead', badge: 'bg-[#EBF1F8] text-[#1F3A5F] border-[#A6BFDC]', column: 'border-[#B8862E]' },
  { id: 'negotiation', label: 'Negotiation', badge: 'bg-violet-50 text-violet-800 border-violet-300', column: 'border-violet-500' },
  { id: 'client', label: 'Client', badge: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]', column: 'border-[#3C6E47]' },
];

/** Aziende senza fase indicata: nessuna fase viene dedotta o assegnata d'ufficio. */
export const NO_STAGE_BADGE = 'bg-white text-slate-500 border-dashed border-slate-300';

export const salesStageInfo = (stage?: SalesStage) => SALES_STAGES.find(s => s.id === stage);

export const canEditSalesStage = (user: AppUser | null | undefined) => hasFullAccess(user);

/** L'azienda con la nuova fase e chi l'ha cambiata. */
export function withSalesStage(company: ManagedCompany, stage: SalesStage, user: AppUser): ManagedCompany {
  const now = new Date().toISOString();
  return {
    ...company,
    salesStage: stage,
    salesStageChangedAt: now,
    salesStageChangedById: user.id,
    salesStageChangedByName: user.name || user.email,
    updatedAt: now,
  };
}
