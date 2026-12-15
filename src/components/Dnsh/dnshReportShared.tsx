import React from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, Wrench, XCircle } from 'lucide-react';
import { DnshCespiteResult, DnshCespiteStatus, DnshDocRowOutcome } from '../../types';
import { DNSH_OBJECTIVES, DnshObjective } from '../../data/dnshSchema';
import { DnshOutcomeCounts, DnshObjectiveStatus } from '../../utils/dnshCalculations';

// Pezzi di UI condivisi tra il Report Investimento (DnshDocumentsModal) e il frame indicatori di
// progetto (DnshModule): stessi colori/etichette ovunque compaia un esito, un obiettivo o lo stato
// di un investimento, per non doverli tenere sincronizzati a mano in più file.

export const OUTCOME_STYLES: Record<DnshDocRowOutcome, { badge: string; label: string; dot: string; Icon: React.ElementType }> = {
  conforme: { badge: 'bg-emerald-50 border-emerald-300 text-emerald-900', dot: 'bg-emerald-500', label: 'Conforme', Icon: CheckCircle2 },
  conforme_con_prescrizione: { badge: 'bg-amber-50 border-amber-300 text-amber-900', dot: 'bg-amber-500', label: 'Conforme con prescrizione', Icon: AlertTriangle },
  verifica_tecnica_necessaria: { badge: 'bg-orange-50 border-orange-300 text-orange-900', dot: 'bg-orange-500', label: 'Verifica tecnica necessaria', Icon: Wrench },
  potenzialmente_non_conforme: { badge: 'bg-rose-50 border-rose-300 text-rose-900', dot: 'bg-rose-500', label: 'Potenzialmente non conforme', Icon: XCircle },
};

export const OBJECTIVE_STATUS_STYLES: Record<DnshObjectiveStatus, { badge: string; label: string }> = {
  conforme: { badge: 'bg-emerald-50 border-emerald-200 text-emerald-800', label: 'Conforme' },
  con_prescrizioni: { badge: 'bg-amber-50 border-amber-200 text-amber-800', label: 'Con prescrizioni' },
  potenzialmente_non_conforme: { badge: 'bg-rose-50 border-rose-200 text-rose-800', label: 'Potenzialmente non conforme' },
  non_applicabile: { badge: 'bg-slate-50 border-slate-200 text-slate-400', label: 'Non applicabile' },
};

// Stato di un investimento mostrato come etichetta: "Questionario da completare" (neutro) ha
// priorità assoluta su Conforme/Con prescrizioni/Potenzialmente non conforme finché il questionario
// non è completo — coerente ovunque compaia (card del modulo, Report Investimento, frame di progetto).
export function getInvestmentStatusDisplay(status: DnshCespiteStatus, questionnaireComplete: boolean): { badge: string; label: string; Icon: React.ElementType } {
  if (!questionnaireComplete) return { badge: 'bg-slate-100 border border-slate-300 text-slate-600', label: 'Questionario da completare', Icon: HelpCircle };
  if (status === 'non_ammissibile') return { badge: 'bg-rose-100 border border-rose-300 text-rose-900', label: 'Potenzialmente non conforme', Icon: XCircle };
  if (status === 'condizionato') return { badge: 'bg-amber-100 border border-amber-300 text-amber-900', label: 'Con prescrizioni', Icon: AlertTriangle };
  return { badge: 'bg-emerald-100 border border-emerald-300 text-emerald-900', label: 'Conforme', Icon: CheckCircle2 };
}

// Stato aggregato dell'intera valutazione (tutti gli investimenti insieme), per la card nell'elenco
// delle valutazioni salvate (DnshVatLookup): stessa priorità già usata altrove (questionario
// incompleto vince su tutto, poi il peggiore tra gli stati dei singoli investimenti).
export function getProjectStatusDisplay(cespiti: DnshCespiteResult[]): { badge: string; label: string; Icon: React.ElementType } {
  if (cespiti.length === 0) {
    return { badge: 'bg-slate-100 border border-slate-300 text-slate-600', label: 'Nessun investimento', Icon: HelpCircle };
  }
  if (cespiti.some(c => !c.questionnaireComplete)) {
    return { badge: 'bg-slate-100 border border-slate-300 text-slate-600', label: 'Questionario da completare', Icon: HelpCircle };
  }
  if (cespiti.some(c => c.status === 'non_ammissibile')) {
    return { badge: 'bg-rose-100 border border-rose-300 text-rose-900', label: 'Potenzialmente non conforme', Icon: XCircle };
  }
  if (cespiti.some(c => c.status === 'condizionato')) {
    return { badge: 'bg-amber-100 border border-amber-300 text-amber-900', label: 'Con prescrizioni', Icon: AlertTriangle };
  }
  return { badge: 'bg-emerald-100 border border-emerald-300 text-emerald-900', label: 'Conforme', Icon: CheckCircle2 };
}

export const OUTCOME_ITEMS: { key: keyof DnshOutcomeCounts; label: string }[] = [
  { key: 'conforme', label: 'Conforme' },
  { key: 'conforme_con_prescrizione', label: 'Conforme con prescrizione' },
  { key: 'verifica_tecnica_necessaria', label: 'Verifica tecnica necessaria' },
  { key: 'potenzialmente_non_conforme', label: 'Potenzialmente non conforme' },
];

// I 4 esiti in verticale con il relativo conteggio — usata sia nel Report Investimento sia nel
// frame indicatori di progetto.
export const VerticalOutcomeList: React.FC<{ counts: DnshOutcomeCounts }> = ({ counts }) => (
  <div className="space-y-1">
    {OUTCOME_ITEMS.map(item => (
      <div key={item.key} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <span className={`w-2 h-2 rounded-full shrink-0 ${OUTCOME_STYLES[item.key].dot}`} />
          {item.label}
        </span>
        <span className="text-xs font-bold text-slate-900">{counts[item.key]}</span>
      </div>
    ))}
  </div>
);

// I 6 obiettivi DNSH con il relativo esito — usata sia nel Report Investimento (righe di un solo
// investimento) sia nel frame indicatori di progetto (righe di tutti gli investimenti insieme).
export const ObjectiveSummaryList: React.FC<{ summary: Record<DnshObjective, DnshObjectiveStatus> }> = ({ summary }) => (
  <div className="space-y-1">
    {DNSH_OBJECTIVES.map(objective => {
      const { badge, label } = OBJECTIVE_STATUS_STYLES[summary[objective]];
      return (
        <div key={objective} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-100 text-xs">
          <span className="text-slate-700 font-medium">{objective}</span>
          <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${badge}`}>{label}</span>
        </div>
      );
    })}
  </div>
);
