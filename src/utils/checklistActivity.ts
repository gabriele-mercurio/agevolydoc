// Registro attività delle check-list: ogni salvataggio viene confrontato con la versione precedente
// e le differenze diventano voci leggibili ("Visura camerale: caricato il documento ..."). Il
// confronto avviene nel punto in cui si scrive (transazione lato app per il personale, server per i
// clienti), quindi nessuna azione sfugge al registro, qualunque pulsante l'abbia generata.
// Funzione pura (nessun accesso a database), usata sia dall'app sia dal server.

/** Voce del registro, così come viene scritta in `checklists/{id}/activity`. */
export interface ChecklistActivityChange {
  itemId?: string;
  itemTitle?: string; // assente per le modifiche alla check-list nel suo insieme
  changes: string[];
}

const STATUS_LABELS: Record<string, string> = {
  da_compilare: 'Da compilare',
  da_verificare: 'Da verificare',
  da_firmare: 'Da firmare',
  verificato: 'Verificato',
  non_applicabile: 'Non applicabile',
};

const FILE_FIELDS: Array<{ key: 'draftFile' | 'uploadedFile' | 'signedFile'; label: string }> = [
  { key: 'draftFile', label: 'la bozza' },
  { key: 'uploadedFile', label: 'il documento' },
  { key: 'signedFile', label: 'il file firmato' },
];

const statusLabel = (s: unknown) => STATUS_LABELS[String(s)] || String(s || '—');
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
// Le note finiscono nel registro per intero solo se brevi: il registro non deve diventare una copia.
const quote = (v: unknown) => {
  const s = text(v);
  return s.length > 160 ? `${s.slice(0, 157)}...` : s;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : []);

function formatDate(value: unknown): string {
  const s = text(value);
  if (!s) return '';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('it-IT');
}

function sameFile(a: any, b: any): boolean {
  return a?.name === b?.name && a?.uploadedAt === b?.uploadedAt && a?.size === b?.size;
}

/** Differenze di un singolo documento della check-list (vuoto se non è cambiato nulla di rilevante). */
export function describeItemChanges(before: any, after: any): string[] {
  const changes: string[] = [];

  for (const { key, label } of FILE_FIELDS) {
    const prev = before?.[key];
    const next = after?.[key];
    if (!prev && next) changes.push(`caricato ${label} "${next.name}"`);
    else if (prev && !next) changes.push(`eliminato ${label} "${prev.name}"`);
    else if (prev && next && !sameFile(prev, next)) changes.push(`sostituito ${label}: "${prev.name}" → "${next.name}"`);
  }

  if (Boolean(before?.isVerifiedByConsultant) !== Boolean(after?.isVerifiedByConsultant)) {
    // Un nuovo caricamento azzera la verifica da solo: in quel caso non serve dirlo due volte.
    const fileChanged = changes.length > 0;
    if (after?.isVerifiedByConsultant) changes.push('segnato come verificato');
    else if (!fileChanged) changes.push('tolta la verifica');
  }

  if (before?.status !== after?.status) {
    changes.push(`stato ${statusLabel(before?.status)} → ${statusLabel(after?.status)}`);
  }

  if (text(before?.title) !== text(after?.title)) changes.push(`titolo cambiato da "${text(before?.title)}"`);
  if (text(before?.description) !== text(after?.description)) changes.push('descrizione modificata');
  if (Boolean(before?.required) !== Boolean(after?.required)) {
    changes.push(after?.required ? 'reso obbligatorio' : 'reso facoltativo');
  }
  if (Boolean(before?.requiresSignature) !== Boolean(after?.requiresSignature)) {
    changes.push(after?.requiresSignature ? 'richiesta la firma digitale' : 'tolta la richiesta di firma digitale');
  }
  if (text(before?.category) !== text(after?.category)) changes.push('categoria cambiata');

  const prevExpiry = formatDate(before?.expiryDate);
  const nextExpiry = formatDate(after?.expiryDate);
  if (prevExpiry !== nextExpiry) {
    changes.push(nextExpiry ? `scadenza impostata al ${nextExpiry}` : 'tolta la scadenza');
  }

  if (text(before?.notes) !== text(after?.notes)) changes.push('modificate le istruzioni per il cliente');
  if (text(before?.clientNotes) !== text(after?.clientNotes)) {
    changes.push(text(after?.clientNotes) ? `nota del cliente: "${quote(after?.clientNotes)}"` : 'tolta la nota del cliente');
  }
  if (text(before?.feedback) !== text(after?.feedback)) {
    changes.push(text(after?.feedback) ? `commento di verifica: "${quote(after?.feedback)}"` : 'tolto il commento di verifica');
  }

  return changes;
}

/**
 * Differenze tra due versioni di una check-list. `before` è null quando la check-list viene creata.
 * Ritorna una voce per la check-list nel suo insieme (se cambiata) e una per ogni documento toccato.
 */
export function describeChecklistChanges(before: any | null, after: any): ChecklistActivityChange[] {
  const afterItems: any[] = Array.isArray(after?.items) ? after.items : [];

  if (!before) {
    const count = afterItems.length;
    return [{ changes: [`creato il progetto "${text(after?.name)}" con ${count} ${count === 1 ? 'documento' : 'documenti'}`] }];
  }

  const entries: ChecklistActivityChange[] = [];
  const general: string[] = [];

  if (text(before.name) !== text(after.name)) general.push(`nome cambiato da "${text(before.name)}" a "${text(after.name)}"`);
  if (text(before.projectName) !== text(after.projectName)) general.push(`bando/progetto: "${text(after.projectName)}"`);
  if (text(before.projectPhase) !== text(after.projectPhase)) general.push(`fase: "${text(after.projectPhase)}"`);
  if (before.status !== after.status) general.push(after.status === 'chiusa' ? 'fascicolo chiuso' : 'fascicolo riaperto');
  if (text(before.notes) !== text(after.notes)) general.push('note del progetto modificate');

  const prevEmails = list(before.clientEmails).map(e => e.toLowerCase());
  const nextEmails = list(after.clientEmails).map(e => e.toLowerCase());
  nextEmails.filter(e => !prevEmails.includes(e)).forEach(e => general.push(`dato l'accesso al cliente ${e}`));
  prevEmails.filter(e => !nextEmails.includes(e)).forEach(e => general.push(`tolto l'accesso al cliente ${e}`));

  const prevTechs = list(before.assignedCollaboratorNames);
  const nextTechs = list(after.assignedCollaboratorNames);
  const techIdsChanged = list(before.assignedCollaboratorIds).join(',') !== list(after.assignedCollaboratorIds).join(',');
  if (techIdsChanged || prevTechs.join(',') !== nextTechs.join(',')) {
    general.push(nextTechs.length ? `tecnici assegnati: ${nextTechs.join(', ')}` : 'nessun tecnico assegnato');
  }

  if (general.length) entries.push({ changes: general });

  const beforeItems: any[] = Array.isArray(before.items) ? before.items : [];
  const beforeById = new Map(beforeItems.map(it => [it?.id, it]));
  const afterIds = new Set(afterItems.map(it => it?.id));

  for (const item of afterItems) {
    const prev = beforeById.get(item?.id);
    const title = text(item?.title) || 'Documento';
    if (!prev) {
      entries.push({ itemId: item.id, itemTitle: title, changes: ['documento aggiunto al progetto'] });
      continue;
    }
    const changes = describeItemChanges(prev, item);
    if (changes.length) entries.push({ itemId: item.id, itemTitle: title, changes });
  }
  for (const prev of beforeItems) {
    if (prev && !afterIds.has(prev.id)) {
      entries.push({ itemId: prev.id, itemTitle: text(prev.title) || 'Documento', changes: ['documento tolto dal progetto'] });
    }
  }

  return entries;
}
