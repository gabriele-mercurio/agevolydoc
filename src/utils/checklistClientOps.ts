// Regole con cui il server applica le modifiche di un CLIENTE a un singolo documento di una
// check-list. Il cliente può solo caricare o togliere un file: stato, verifica e data non sono mai
// decisi da lui. Funzione pura (nessun accesso a database) per poterla collaudare.

export const CLIENT_EDITABLE_STATUSES = ['da_compilare', 'da_verificare', 'da_firmare'] as const;

export type ClientItemChange =
  | { op: 'upload'; target?: 'uploaded' | 'signed'; file: Record<string, any>; clientNotes?: string }
  | { op: 'delete_file'; target?: 'uploaded' | 'signed' };

export type ClientItemChangeResult =
  | { ok: true; item: Record<string, any> }
  | { ok: false; code: 409; error: string };

export function applyClientItemChange(
  current: Record<string, any>,
  change: ClientItemChange,
  nowIso: string
): ClientItemChangeResult {
  if (!CLIENT_EDITABLE_STATUSES.includes(current.status)) {
    return { ok: false, code: 409, error: 'Il documento non è più modificabile.' };
  }

  // Parte da quello che c'è sul server: gli unici campi che possono cambiare sono elencati sotto.
  const next: Record<string, any> = { ...current, isVerifiedByConsultant: false, updatedAt: nowIso };

  if (change.op === 'upload') {
    if (change.target === 'signed' || change.file.isP7m) next.signedFile = change.file;
    else next.uploadedFile = change.file;
    next.status = 'da_verificare';
    if (change.clientNotes !== undefined) next.clientNotes = change.clientNotes;
  } else if (change.target === 'signed') {
    delete next.signedFile;
    next.status =
      current.requiresSignature && (current.uploadedFile || current.isVerifiedByConsultant)
        ? 'da_firmare'
        : current.uploadedFile
        ? 'da_verificare'
        : 'da_compilare';
  } else {
    // Senza il documento base cade anche la versione firmata: non resta nulla da verificare.
    delete next.uploadedFile;
    delete next.signedFile;
    next.status = 'da_compilare';
  }

  return { ok: true, item: next };
}
