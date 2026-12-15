import { ManagedCompany, SavedDnshAssessment } from '../types';

/**
 * Elenco delle valutazioni DNSH di un'azienda, più recente prima. A differenza di
 * getSimestAnalysesList non esiste un array legacy da unire: la funzionalità è nuova, la mappa è
 * l'unica fonte di verità fin dall'inizio.
 */
export function getDnshAssessmentsList(
  company: Pick<ManagedCompany, 'dnshAssessments'>
): SavedDnshAssessment[] {
  const map = company.dnshAssessments || {};
  return Object.values(map).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
}
