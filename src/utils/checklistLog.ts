import { AppUser, ChecklistLogEntry, CompanyDocumentChecklist } from '../types';

// Tetto alle voci conservate per fascicolo: il registro vive nello stesso documento Firestore
// della check-list (niente collezione a parte), quindi va troncato per non farlo crescere senza
// limite. 300 voci coprono ampiamente la vita utile di un fascicolo tipico.
export const MAX_CHECKLIST_LOG_ENTRIES = 300;

export function buildChecklistLogEntry(
  user: Pick<AppUser, 'id' | 'name' | 'email' | 'role'> | null | undefined,
  action: string,
  itemTitle?: string
): ChecklistLogEntry {
  return {
    id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
    timestamp: new Date().toISOString(),
    userId: user?.id || '',
    userName: user?.name || user?.email || 'Utente',
    userRole: user?.role || 'client',
    action,
    itemTitle,
  };
}

export function appendChecklistLogEntry(
  checklist: CompanyDocumentChecklist,
  entry: ChecklistLogEntry
): CompanyDocumentChecklist {
  const nextLog = [entry, ...(checklist.activityLog || [])].slice(0, MAX_CHECKLIST_LOG_ENTRIES);
  return { ...checklist, activityLog: nextLog };
}
