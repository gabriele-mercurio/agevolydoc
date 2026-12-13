// Titolari effettivi dell'impresa: pulizia e controllo dei dati inseriti nei Dati anagrafici.
// Funzioni pure, usate dal modal e dal collaudo (npm run check:beneficial-owners).
import type { BeneficialOwner, BeneficialOwnerControl, BeneficialOwnerIdDocType } from '../types';

export const CONTROL_LABELS: Record<BeneficialOwnerControl, string> = {
  diretto: 'Diretto',
  indiretto: 'Indiretto (tramite altre società)',
  altro: 'Altro (es. controllo di fatto)',
};

export const ID_DOC_LABELS: Record<BeneficialOwnerIdDocType, string> = {
  carta_identita: "Carta d'identità",
  passaporto: 'Passaporto',
  patente: 'Patente',
  altro: 'Altro documento',
};

/** Soglia oltre la quale la partecipazione indica di norma la titolarità effettiva (D.Lgs. 231/2007). */
export const OWNERSHIP_THRESHOLD = 25;

export function newBeneficialOwner(id: string): BeneficialOwner {
  return { id, name: '', controlType: 'diretto' };
}

const trimOrUndef = (v?: string) => (v || '').trim() || undefined;

/** Percentuale "12,5" o "12.5" → numero; vuoto o non valido → undefined. */
export function parsePercent(raw: string): number | undefined {
  const n = Number(raw.trim().replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(n) ? n : undefined;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Documento scaduto (data passata) oppure in scadenza entro 60 giorni. */
export function idDocumentState(expiry?: string, now: string = today()): 'scaduto' | 'in_scadenza' | 'valido' | 'non_indicato' {
  if (!expiry) return 'non_indicato';
  if (expiry < now) return 'scaduto';
  const limit = new Date(`${now}T12:00:00`);
  limit.setDate(limit.getDate() + 60);
  return expiry <= limit.toISOString().slice(0, 10) ? 'in_scadenza' : 'valido';
}

/** Somma delle quote indicate (solo titolari con quota). */
export function totalShare(owners: BeneficialOwner[]): number {
  return Math.round(owners.reduce((sum, o) => sum + (typeof o.sharePercent === 'number' ? o.sharePercent : 0), 0) * 100) / 100;
}

export interface CleanOwnersResult {
  owners: BeneficialOwner[];
  error?: string;
}

/**
 * Pulisce l'elenco (spazi, maiuscole, righe vuote tolte) e ne controlla i dati. Al primo errore
 * restituisce il messaggio da mostrare, nominando il titolare.
 */
export function cleanBeneficialOwners(input: BeneficialOwner[], now: string = today()): CleanOwnersResult {
  const owners: BeneficialOwner[] = [];
  for (const raw of input) {
    const o: BeneficialOwner = {
      id: raw.id,
      name: raw.name.trim().replace(/\s+/g, ' '),
      fiscalCode: trimOrUndef((raw.fiscalCode || '').toUpperCase().replace(/[\s-]/g, '')),
      birthDate: trimOrUndef(raw.birthDate),
      birthPlace: trimOrUndef(raw.birthPlace),
      citizenship: trimOrUndef(raw.citizenship),
      residence: trimOrUndef(raw.residence),
      role: trimOrUndef(raw.role),
      sharePercent: typeof raw.sharePercent === 'number' ? raw.sharePercent : undefined,
      controlType: raw.controlType,
      idDocType: raw.idDocType,
      idDocNumber: trimOrUndef((raw.idDocNumber || '').toUpperCase()),
      idDocExpiry: trimOrUndef(raw.idDocExpiry),
    };
    // Riga completamente vuota (anche senza il tipo di controllo predefinito): si scarta.
    const filled = [o.name, o.fiscalCode, o.birthDate, o.birthPlace, o.citizenship, o.residence, o.role, o.idDocNumber, o.idDocExpiry]
      .some(Boolean) || o.sharePercent !== undefined;
    if (!filled) continue;

    const who = o.name ? `"${o.name}"` : 'un titolare effettivo';
    if (!o.name) return { owners: [], error: 'Ogni titolare effettivo deve avere nome e cognome.' };
    if (o.fiscalCode && !/^[A-Z0-9]{16}$/.test(o.fiscalCode)) return { owners: [], error: `Il codice fiscale di ${who} è di 16 caratteri.` };
    if (o.sharePercent !== undefined && (o.sharePercent < 0 || o.sharePercent > 100)) return { owners: [], error: `La quota di ${who} deve essere tra 0 e 100%.` };
    if (o.birthDate && (!/^\d{4}-\d{2}-\d{2}$/.test(o.birthDate) || o.birthDate > now)) return { owners: [], error: `La data di nascita di ${who} non è valida.` };
    if (o.idDocExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(o.idDocExpiry)) return { owners: [], error: `La scadenza del documento di ${who} non è valida.` };
    if ((o.idDocNumber || o.idDocExpiry) && !o.idDocType) return { owners: [], error: `Indica il tipo di documento d'identità di ${who}.` };
    if (!o.idDocNumber && !o.idDocExpiry) delete o.idDocType;
    owners.push(o);
  }
  // Stesso codice fiscale due volte: quasi certamente un doppione.
  const seen = new Set<string>();
  for (const o of owners) {
    if (!o.fiscalCode) continue;
    if (seen.has(o.fiscalCode)) return { owners: [], error: `Il codice fiscale ${o.fiscalCode} è inserito due volte.` };
    seen.add(o.fiscalCode);
  }
  return { owners };
}
