// Modello commerciale a add-on: versione base gratuita (Portfolio aziende + Calcolo De Minimis) e quattro
// add-on a canone annuale. Logica pura, usata sia dall'app sia dal server (nessuna dipendenza da React).
import type { AddonGrant, AddonId, AppUser } from '../types';

export const ADDON_IDS: AddonId[] = ['analisi_aziendale', 'checklist_documentale', 'simulazione_simest', 'multiutente'];

export interface AddonDefinition {
  id: AddonId;
  label: string;
  description: string;
  features: string[];
}

export const ADDON_CATALOG: Record<AddonId, AddonDefinition> = {
  analisi_aziendale: {
    id: 'analisi_aziendale',
    label: 'Analisi dati aziendali',
    description: "Strumenti per analizzare l'impresa prima di una domanda di agevolazione.",
    features: ['Calcolo Rating MCC', "Calcolo Dimensione d'Impresa", 'Check List DNSH'],
  },
  checklist_documentale: {
    id: 'checklist_documentale',
    label: 'Check-list documentale',
    description: 'Fascicoli documentali condivisi con i clienti, con archiviazione su cloud.',
    features: ['Check-list e fascicoli per cliente', 'Caricamento documenti da parte del cliente', 'Archiviazione Firebase, Google Drive, Dropbox'],
  },
  simulazione_simest: {
    id: 'simulazione_simest',
    label: 'Simulazioni SIMEST',
    description: 'Verifica di ammissibilità e simulazione dei finanziamenti agevolati SIMEST.',
    features: ['Simulazioni SIMEST', 'Scenari ottimali', 'Report PDF'],
  },
  multiutente: {
    id: 'multiutente',
    label: 'Gestione multiutente',
    description: 'Collaboratori che lavorano nel tuo studio con permessi personalizzabili.',
    features: ['Nomina dei collaboratori', 'Permessi per collaboratore', 'Portfolio condiviso con il team'],
  },
};

export const BASE_FEATURES = ['Portfolio aziende', 'Calcolo De Minimis'];

// Schede (tab) che richiedono un add-on. Le schede assenti da questa mappa sono della versione base.
export const TAB_ADDON: Record<string, AddonId> = {
  'mcc-rating': 'analisi_aziendale',
  'company-size': 'analisi_aziendale',
  'dnsh-checklist': 'analisi_aziendale',
  'document-checklist': 'checklist_documentale',
  simest: 'simulazione_simest',
  collaborators: 'multiutente',
};

export const addonForTab = (tab: string): AddonId | undefined => TAB_ADDON[tab];

export type AddonAccessMap = Record<AddonId, boolean>;

/** L'add-on è attivo se la data di fine non è passata (il giorno di scadenza è incluso). */
export function isGrantActive(grant: AddonGrant | undefined | null, now: Date = new Date()): boolean {
  if (!grant || !grant.activeUntil) return false;
  const end = new Date(grant.activeUntil);
  if (isNaN(end.getTime())) return false;
  // Se la data è senza orario (aaaa-mm-gg) vale fino a fine giornata.
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(grant.activeUntil);
  const endMs = isDateOnly ? end.getTime() + 24 * 60 * 60 * 1000 - 1 : end.getTime();
  return endMs >= now.getTime();
}

/** Fine validità in millisecondi (il giorno di scadenza è incluso). 0 se la data non è valida. */
export function grantEndMs(grant: AddonGrant | undefined | null): number {
  if (!grant || !grant.activeUntil) return 0;
  const end = new Date(grant.activeUntil);
  if (isNaN(end.getTime())) return 0;
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(grant.activeUntil);
  return isDateOnly ? end.getTime() + 24 * 60 * 60 * 1000 - 1 : end.getTime();
}

/** Aggiunge `activeUntilMs` a ogni add-on della mappa (da usare prima di scriverla su Firestore). */
export function withGrantEndMs<T extends Partial<Record<AddonId, AddonGrant>>>(addons: T | undefined | null): T {
  const out: any = {};
  for (const [id, g] of Object.entries(addons || {})) out[id] = g ? { ...g, activeUntilMs: grantEndMs(g) } : g;
  return out as T;
}

export function daysUntilExpiry(grant: AddonGrant | undefined | null, now: Date = new Date()): number | null {
  if (!grant?.activeUntil) return null;
  const end = new Date(grant.activeUntil);
  if (isNaN(end.getTime())) return null;
  return Math.ceil((end.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
}

/**
 * Titolare del piano: l'admin e il consulente valgono per sé; collaboratori e clienti usano gli add-on
 * del consulente a cui sono agganciati. Restituisce undefined se il consulente non è nell'elenco.
 */
export function resolveAddonOwner(user: AppUser | null | undefined, allUsers: AppUser[]): AppUser | undefined {
  if (!user) return undefined;
  if (user.role === 'admin' || user.role === 'consulente') return user;
  const ownerId = user.parentConsultantId || user.createdByUserId;
  return ownerId ? allUsers.find(u => u.id === ownerId) : undefined;
}

/** Add-on attivi per l'utente, a partire dai dati dell'utente titolare del piano (admin: tutti). */
export function computeAddonAccess(owner: Pick<AppUser, 'role' | 'addons'> | undefined | null, now: Date = new Date()): AddonAccessMap {
  const result = {} as AddonAccessMap;
  for (const id of ADDON_IDS) {
    result[id] = owner?.role === 'admin' ? true : isGrantActive(owner?.addons?.[id], now);
  }
  return result;
}

export const NO_ADDONS: AddonAccessMap = {
  analisi_aziendale: false,
  checklist_documentale: false,
  simulazione_simest: false,
  multiutente: false,
};

/** Nuova concessione: per 12 mesi dalla data indicata, oppure rinnovo a partire dalla scadenza attuale se ancora valida. */
export function buildGrant(opts: {
  months?: number;
  from?: Date;
  current?: AddonGrant;
  grantedBy?: string;
  source?: 'admin' | 'stripe';
  note?: string;
}): AddonGrant {
  const now = opts.from || new Date();
  const base = opts.current && isGrantActive(opts.current, now) ? new Date(opts.current.activeUntil) : now;
  const end = new Date(base.getTime());
  end.setMonth(end.getMonth() + (opts.months ?? 12));
  return {
    activeUntil: end.toISOString(),
    activeUntilMs: end.getTime(),
    grantedAt: now.toISOString(),
    ...(opts.grantedBy ? { grantedBy: opts.grantedBy } : {}),
    source: opts.source || 'admin',
    ...(opts.note ? { note: opts.note } : {}),
  };
}
