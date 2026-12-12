import { ManagedCompany, SavedSimestAnalysis } from '../types';

/**
 * Restituisce l'elenco dei progetti/analisi SIMEST di un'azienda, più recente prima, unendo la
 * mappa `simestAnalyses` (fonte di verità attuale, scritta per singola chiave in modo atomico)
 * con le eventuali voci del vecchio array `simestAnalysesHistory` mai migrate (aziende esistenti
 * i cui progetti non sono ancora stati toccati da un salvataggio dopo l'introduzione della
 * mappa). Un progetto presente in entrambi i campi conta solo la versione nella mappa.
 */
export function getSimestAnalysesList(
  company: Pick<ManagedCompany, 'simestAnalyses' | 'simestAnalysesHistory'>
): SavedSimestAnalysis[] {
  const map = company.simestAnalyses || {};
  const mapEntries = Object.values(map).sort((a, b) =>
    (b.savedAt || '').localeCompare(a.savedAt || '')
  );
  const legacyOnly = (company.simestAnalysesHistory || []).filter(a => !(a.id in map));
  return [...mapEntries, ...legacyOnly];
}
