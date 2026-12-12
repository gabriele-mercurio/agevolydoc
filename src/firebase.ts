import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  User as FirebaseUser,
  Auth
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  updateDoc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  Firestore,
  serverTimestamp,
  getDocFromServer,
  deleteDoc,
  deleteField,
  arrayRemove,
  runTransaction,
  orderBy,
  Timestamp
} from 'firebase/firestore';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, FirebaseStorage } from 'firebase/storage';
import { AppUser, PdfBrandingData, ManagedCompany, ChecklistCustomTemplate, CompanyDocumentChecklist, ChecklistDocumentItem, DocumentAttachedFile, CompanyOperationLock, SavedSimestAnalysis, SimestVerificationInput, ProjectRecord, BandoRecord, BandoScheda, BandoPhaseKey, BandoTemplate, BandoProposal, BandoChange, ChecklistCustomTemplateItem, ContractRecord, ContractStatus, ContractEvent, CompanyMasterDocument, CompensationStatement, StatementItem, CompensationPlan, ToscanaInternazSimulation, ProjectUploadNotify } from './types';
import type { LifecycleResult } from './utils/projectLifecycle';
import { computeCompanyVisibleUserIds, computeChecklistVisibleUserIds, hasFullAccess, isStaff, readsEverything, companyConsultantIds, toChecklistRefs } from './utils/accessControl';
import { describeChecklistChanges } from './utils/checklistActivity';
import { formatContractNumber, nextContractProgressive } from './utils/contracts';
import { formatStatementNumber } from './utils/compensation';
import type { DashboardProjectRow } from './utils/clientDashboard';

/**
 * Firestore rifiuta in blocco (l'intera scrittura, non solo il campo incriminato) qualunque
 * `setDoc`/`updateDoc` il cui payload contenga da qualche parte un valore letterale `undefined`
 * — a differenza di una chiave semplicemente ASSENTE, che in una scrittura con merge:true lascia
 * il campo lato server invariato (la semantica che quasi sempre si intende quando un oggetto
 * locale porta un campo opzionale a `undefined`). Diversi punti dell'app costruiscono oggetti con
 * campi opzionali esplicitamente a `undefined` (es. una nuova azienda con `simestInput:
 * undefined`, o un aggiornamento che azzera `mccRatingDraft: undefined` lasciando alla scrittura
 * mirata separata il compito di cancellarlo davvero con deleteField()) — un bug già capitato in
 * pratica, che fallisce l'intero salvataggio in silenzio (solo un console.warn) mentre lo stato
 * locale sembra comunque aggiornato correttamente. Questa funzione è la rete di sicurezza usata
 * ai punti di scrittura più generici (saveCompanyToFirestore, saveChecklistToFirestore): rimuove
 * ricorsivamente le chiavi il cui valore è `undefined`, così il comportamento torna quello
 * realmente inteso (campo lasciato invariato) invece di far fallire la scrittura.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(v => stripUndefinedDeep(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const result: Record<string, any> = {};
    for (const [key, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        result[key] = stripUndefinedDeep(v);
      }
    }
    return result as T;
  }
  return value;
}

// ==================== FIRESTORE ERROR HANDLING PROTOCOL ====================
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const isOffline = errorMessage.toLowerCase().includes('offline') ||
                    errorMessage.toLowerCase().includes('unavailable') ||
                    (error as any)?.code === 'unavailable';

  // If the client is offline or network is disconnected, handle gracefully without triggering permissions audit error
  if (isOffline) {
    console.warn(`Firestore is offline (${errorMessage}) during ${operationType} on ${path}. Gracefully falling back to local state.`);
    throw error;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Configurazione Firebase letta dalle variabili d'ambiente (.env)
const firebaseConfig = {
  apiKey: (import.meta as any).env?.VITE_FIREBASE_API_KEY || '',
  authDomain: (import.meta as any).env?.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: (import.meta as any).env?.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: (import.meta as any).env?.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: (import.meta as any).env?.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: (import.meta as any).env?.VITE_FIREBASE_APP_ID || '',
};

export const firestoreDatabaseId: string =
  (import.meta as any).env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
  '(default)';

// Initialize Firebase App instance
export const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firebase Authentication
export const auth: Auth = getAuth(app);

// Initialize Cloud Firestore (supporting custom databaseId when provided)
export const db: Firestore = firestoreDatabaseId && firestoreDatabaseId !== '(default)'
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);

// Archivio file (Firebase Storage): documenti aziendali come la visura camerale.
export const storage: FirebaseStorage = getStorage(app);

/**
 * Carica un documento dell'azienda in Storage (companies/{id}/documents/{chiave}/...) e ne restituisce
 * il riferimento da salvare su Firestore. Le regole di Storage consentono il caricamento solo al
 * personale con accesso all'azienda.
 */
export async function uploadCompanyDocumentFile(
  companyId: string,
  documentKey: string,
  file: File,
  uploadedBy: string
): Promise<DocumentAttachedFile> {
  const safeName = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const storagePath = `companies/${companyId}/documents/${documentKey}/${Date.now()}_${safeName}`;
  const fileRef = storageRef(storage, storagePath);
  await uploadBytes(fileRef, file, { contentType: file.type || 'application/pdf' });
  return {
    name: file.name,
    size: file.size,
    type: file.type || 'application/pdf',
    uploadedAt: new Date().toISOString(),
    uploadedBy,
    storagePath,
    url: await getDownloadURL(fileRef),
  };
}

/**
 * File di un documento di una fase (caricato dal personale o dal cliente) in Firebase Storage:
 * checklists/{fase}/{documento}/. Nel documento resta solo il riferimento (percorso e indirizzo).
 * Le regole di Storage lo consentono all'admin e a chi vede la fase (visibleToUserIds).
 */
// ---------------------------------------------------------------------------------------------
// Archivio Google Drive della società (vedi server.ts): se collegato, i file delle fasi vanno lì.
// ---------------------------------------------------------------------------------------------

export interface DriveStatus {
  configured: boolean;
  connected: boolean;
  revoked: boolean;
  accountEmail?: string;
  connectedAt?: string;
  connectedByName?: string;
}

let driveStatusCache: { at: number; value: DriveStatus } | null = null;

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Sessione scaduta: accedi di nuovo per continuare.');
  return fetch(path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${idToken}` } });
}

async function driveApi<T>(path: string, body: unknown): Promise<T> {
  const res = await authedFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(data?.error || `Operazione non riuscita (HTTP ${res.status}).`);
  return data as T;
}

export async function getDriveStatus(force = false): Promise<DriveStatus> {
  if (!force && driveStatusCache && Date.now() - driveStatusCache.at < 60_000) return driveStatusCache.value;
  const res = await authedFetch('/api/drive/status');
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Stato del Google Drive non disponibile.');
  const value: DriveStatus = {
    configured: Boolean(data.configured), connected: Boolean(data.connected), revoked: Boolean(data.revoked),
    accountEmail: data.accountEmail || '', connectedAt: data.connectedAt || '', connectedByName: data.connectedByName || '',
  };
  driveStatusCache = { at: Date.now(), value };
  return value;
}

/** Indirizzo della pagina di consenso di Google per collegare il Drive (solo admin). */
export async function getDriveConnectUrl(): Promise<string> {
  return (await driveApi<{ url: string }>('/api/drive/connect', {})).url;
}

export async function disconnectDrive(): Promise<void> {
  await driveApi('/api/drive/disconnect', {});
  driveStatusCache = null;
}

/** Riallinea le condivisioni delle cartelle: di alcune fasi o (solo admin) di tutte. */
export async function syncDriveAccess(params: { checklistIds?: string[]; all?: boolean }): Promise<{ folders?: number; added?: number; removed?: number; skipped?: boolean }> {
  return driveApi('/api/drive/sync-access', params);
}

/**
 * Crea la cartella della fase appena creata (già condivisa). La fase si salva in modo asincrono:
 * se il server non la trova ancora, riprova qualche volta. Un errore non blocca nulla.
 */
export async function initChecklistDriveFolder(checklistId: string): Promise<void> {
  const status = await getDriveStatus().catch(() => null);
  if (!status?.connected) return;
  for (let attempt = 0; attempt < 4; attempt++) {
    await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
    try {
      await driveApi('/api/drive/checklist-init', { checklistId });
      return;
    } catch (err: any) {
      if (!/non trovato/i.test(err?.message || '') || attempt === 3) {
        console.warn('Cartella Drive della fase non creata', err);
        return;
      }
    }
  }
}

/** Riallinea la condivisione delle cartelle di alcune fasi dopo che sono state salvate. */
export function syncDriveAccessLater(checklistIds: string[], delayMs = 2500): void {
  if (checklistIds.length === 0) return;
  setTimeout(() => {
    getDriveStatus()
      .then(s => (s.connected ? syncDriveAccess({ checklistIds }) : undefined))
      .catch(err => console.warn('Condivisioni Drive non riallineate', err));
  }, delayMs);
}

/** Apre un file caricato: dal Drive (tramite il server), da Storage (url) o incorporato (dataUrl). */
export async function openAttachedFile(file: DocumentAttachedFile, context: { checklistId?: string; companyId?: string }): Promise<void> {
  if (file.provider === 'google_drive' && file.externalId) {
    // La finestra si apre subito (dentro il clic), altrimenti il browser la blocca dopo l'attesa.
    const win = window.open('', '_blank');
    try {
      const params = new URLSearchParams({ fileId: file.externalId });
      const checklistId = context.checklistId || file.externalChecklistId;
      if (checklistId) params.set('checklistId', checklistId);
      if (context.companyId) params.set('companyId', context.companyId);
      const res = await authedFetch(`/api/drive/file?${params.toString()}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || `Download non riuscito (HTTP ${res.status}).`);
      }
      const url = URL.createObjectURL(await res.blob());
      if (win) {
        win.location.href = url;
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      win?.close();
      throw err;
    }
    return;
  }
  if (file.url) {
    window.open(file.url, '_blank', 'noopener,noreferrer');
  } else if (file.dataUrl) {
    const a = document.createElement('a');
    a.href = file.dataUrl;
    a.download = file.name;
    a.click();
  } else {
    throw new Error(`Il file "${file.name}" non è disponibile.`);
  }
}

/**
 * File di un documento di una fase: sul Google Drive della società se collegato, altrimenti su
 * Firebase Storage. Se il Drive è collegato ma l'accesso è stato revocato il caricamento si ferma
 * (nessun ripiego silenzioso su Storage).
 */
export async function uploadChecklistFile(checklistId: string, itemId: string, file: File, uploadedBy: string, isP7m = false): Promise<DocumentAttachedFile> {
  const drive = await getDriveStatus().catch(() => null);
  if (drive?.revoked) throw new Error("L'accesso di EdiGest al Google Drive è stato revocato: l'amministratore deve ricollegarlo.");
  if (drive?.connected) {
    const type = file.type || (isP7m ? 'application/pkcs7-mime' : 'application/octet-stream');
    const params = new URLSearchParams({ checklistId, itemId, name: file.name, type });
    const res = await authedFetch(`/api/drive/upload?${params.toString()}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data.file) throw new Error(data?.error || `Caricamento non riuscito (HTTP ${res.status}).`);
    return { ...data.file, uploadedBy, ...(isP7m ? { isP7m: true } : {}) } as DocumentAttachedFile;
  }
  return uploadChecklistFileToStorage(checklistId, itemId, file, uploadedBy, isP7m);
}

async function uploadChecklistFileToStorage(checklistId: string, itemId: string, file: File, uploadedBy: string, isP7m = false): Promise<DocumentAttachedFile> {
  const safeName = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const storagePath = `checklists/${checklistId}/${itemId.replace(/[^\w-]+/g, '_')}/${Date.now()}_${safeName}`;
  const fileRef = storageRef(storage, storagePath);
  const type = file.type || (isP7m ? 'application/pkcs7-mime' : 'application/octet-stream');
  await uploadBytes(fileRef, file, { contentType: type });
  return {
    name: file.name,
    size: file.size,
    type,
    uploadedAt: new Date().toISOString(),
    uploadedBy,
    storagePath,
    url: await getDownloadURL(fileRef),
    ...(isP7m ? { isP7m: true } : {}),
  };
}

/**
 * Un file "caricato" con un indirizzo blob: non è mai stato salvato (ne esisteva solo un
 * riferimento temporaneo nel browser di chi l'ha caricato): va caricato di nuovo.
 */
export const isLostFile = (file?: DocumentAttachedFile | null) =>
  Boolean(file && !file.url && !file.externalId && (!file.dataUrl || file.dataUrl.startsWith('blob:')));

/**
 * Mette un documento societario appena caricato (es. la visura) nelle fasi APERTE dei progetti
 * dell'azienda in cui quel documento è ancora vuoto (o ha un file mai salvato): stato "Da verificare", con la scadenza. Non
 * sostituisce file già presenti e non tocca le fasi chiuse. Restituisce quante fasi ha aggiornato.
 */
export async function attachMasterDocumentToOpenChecklists(
  company: ManagedCompany,
  documentKey: string,
  file: DocumentAttachedFile,
  expiryDate: string | undefined,
  currentUser: AppUser,
  allUsers: AppUser[]
): Promise<number> {
  const rawVats = [company.vatNumber, company.applicant?.vatNumber].filter(Boolean) as string[];
  const vats = Array.from(new Set(rawVats.flatMap(v => [v, v.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '')]))).filter(Boolean);
  if (vats.length === 0) return 0;
  // I tecnici possono leggere solo le fasi a cui sono assegnati: la ricerca va filtrata di conseguenza.
  const q = readsEverything(currentUser)
    ? query(collection(db, 'checklists'), where('companyVat', 'in', vats.slice(0, 10)))
    : query(collection(db, 'checklists'), where('companyVat', 'in', vats.slice(0, 10)), where('visibleToUserIds', 'array-contains', currentUser.id));
  const snap = await getDocs(q);
  const now = new Date().toISOString();
  let updated = 0;
  for (const d of snap.docs) {
    const chk = d.data() as CompanyDocumentChecklist & { _deleted?: boolean };
    if (chk._deleted || chk.status === 'chiusa') continue;
    // Solo documenti vuoti o con un file mai salvato: un file presente (verificato o no) non si
    // sostituisce mai, così i progetti già avviati restano come sono.
    const idx = (chk.items || []).findIndex(i => i.key === documentKey && (
      (!i.uploadedFile && i.status === 'da_compilare') || (!!i.uploadedFile && isLostFile(i.uploadedFile))));
    if (idx < 0) continue;
    const items = chk.items.map((item, i) => (i !== idx ? item : {
      ...item,
      uploadedFile: file,
      status: 'da_verificare' as const,
      // La scadenza è quella del file nuovo (nessuna = nessuna): mai quella del file precedente.
      expiryDate,
      isMasterCompanyDoc: true,
      isVerifiedByConsultant: false,
      notes: item.notes || 'Documento societario caricato nei dati anagrafici dell\'azienda (da verificare)',
      updatedAt: now,
    }));
    await saveChecklistToFirestore({ ...chk, items, updatedAt: now }, allUsers, currentUser);
    updated++;
  }
  return updated;
}

// Connection test on boot
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Please check your Firebase configuration.');
    }
  }
}
testConnection();

// ==================== AUTH & VALIDATION METHODS ====================

export interface PasswordValidationResult {
  isValid: boolean;
  score: number; // 0-5
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecialChar: boolean;
  errors: string[];
}

/**
 * Strict password security validator:
 * - At least 8 characters
 * - At least 1 uppercase letter
 * - At least 1 lowercase letter
 * - At least 1 number
 * - At least 1 special character
 */
export function validateSecurePassword(password: string): PasswordValidationResult {
  const hasMinLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecialChar = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~`]/.test(password);

  const errors: string[] = [];
  if (!hasMinLength) errors.push('Almeno 8 caratteri');
  if (!hasUppercase) errors.push('Almeno una lettera maiuscola (A-Z)');
  if (!hasLowercase) errors.push('Almeno una lettera minuscola (a-z)');
  if (!hasNumber) errors.push('Almeno un numero (0-9)');
  if (!hasSpecialChar) errors.push('Almeno un carattere speciale (es. !@#$%&*?)');

  const passedChecks = [hasMinLength, hasUppercase, hasLowercase, hasNumber, hasSpecialChar].filter(Boolean).length;

  return {
    isValid: errors.length === 0,
    score: passedChecks,
    hasMinLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecialChar,
    errors,
  };
}

/**
 * Validates Italian VAT (11 digits with Luhn/control digit) or Fiscal Code (16 alphanumeric)
 */
export function validateVatNumber(vat: string): { isValid: boolean; cleanedVat: string; error?: string } {
  const cleaned = (vat || '').replace(/\s+/g, '').toUpperCase();
  if (!cleaned) {
    return { isValid: false, cleanedVat: '', error: 'Inserisci la Partita IVA o Codice Fiscale dello studio.' };
  }

  // Standard Italian VAT: 11 digits
  const isVat11 = /^[0-9]{11}$/.test(cleaned);
  // Italian individual Fiscal Code: 16 alphanumeric characters
  const isCf16 = /^[A-Z0-9]{16}$/.test(cleaned);

  if (!isVat11 && !isCf16) {
    return {
      isValid: false,
      cleanedVat: cleaned,
      error: 'La Partita IVA deve essere composta da 11 cifre numeriche (o 16 caratteri per Codice Fiscale).'
    };
  }

  // Formal check digit algorithm for 11-digit Italian VAT
  if (isVat11) {
    let s = 0;
    for (let i = 0; i <= 9; i += 2) {
      s += parseInt(cleaned.charAt(i), 10);
    }
    for (let i = 1; i <= 9; i += 2) {
      let c = 2 * parseInt(cleaned.charAt(i), 10);
      if (c > 9) c -= 9;
      s += c;
    }
    const checkDigit = (10 - (s % 10)) % 10;
    if (checkDigit !== parseInt(cleaned.charAt(10), 10)) {
      return {
        isValid: false,
        cleanedVat: cleaned,
        error: 'Il codice di controllo della Partita IVA non risulta valido. Verifica le cifre inserite.'
      };
    }
  }

  return { isValid: true, cleanedVat: cleaned };
}

/**
 * Strict Italian VAT number validation (11 numeric digits + official check-digit algorithm).
 * Unlike validateVatNumber, this rejects a 16-character Codice Fiscale: used where the field
 * is explicitly "Partita IVA" and must not be confused with a personal Codice Fiscale.
 */
export function validateItalianVat(vat: string): { isValid: boolean; cleaned: string; error?: string } {
  // A differenza di validateVatNumber (che gestisce anche il Codice Fiscale a 16 caratteri, dove
  // "IT" iniziale potrebbe far parte del codice reale), questa funzione valida SOLO la Partita
  // IVA: qui è sicuro togliere un eventuale prefisso "IT" (formato UE/VIES).
  const cleaned = (vat || '').replace(/\s+/g, '').replace(/[-]/g, '').toUpperCase().replace(/^IT/, '');
  if (!cleaned) {
    return { isValid: false, cleaned: '', error: 'Inserisci la Partita IVA.' };
  }
  if (!/^[0-9]{11}$/.test(cleaned)) {
    return { isValid: false, cleaned, error: 'La Partita IVA deve essere composta da 11 cifre numeriche.' };
  }
  let s = 0;
  for (let i = 0; i <= 9; i += 2) {
    s += parseInt(cleaned.charAt(i), 10);
  }
  for (let i = 1; i <= 9; i += 2) {
    let c = 2 * parseInt(cleaned.charAt(i), 10);
    if (c > 9) c -= 9;
    s += c;
  }
  const checkDigit = (10 - (s % 10)) % 10;
  if (checkDigit !== parseInt(cleaned.charAt(10), 10)) {
    return { isValid: false, cleaned, error: 'Il codice di controllo della Partita IVA non risulta valido. Verifica le cifre inserite.' };
  }
  return { isValid: true, cleaned };
}

/**
 * Italian Codice Fiscale validation: accepts either the standard 16-character alphanumeric
 * personal format, or an 11-digit societario Codice Fiscale (which coincides with the Partita IVA).
 */
export function validateCodiceFiscale(cf: string): { isValid: boolean; cleaned: string; error?: string } {
  const cleaned = (cf || '').replace(/\s+/g, '').toUpperCase();
  if (!cleaned) {
    return { isValid: false, cleaned: '', error: 'Inserisci il Codice Fiscale.' };
  }
  if (/^[0-9]{11}$/.test(cleaned)) {
    const vatCheck = validateItalianVat(cleaned);
    return vatCheck.isValid
      ? { isValid: true, cleaned }
      : { isValid: false, cleaned, error: 'Il Codice Fiscale numerico a 11 cifre (societario) non è valido.' };
  }
  const CF_PATTERN = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRT][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;
  if (!CF_PATTERN.test(cleaned)) {
    return { isValid: false, cleaned, error: 'Il Codice Fiscale deve avere il formato standard a 16 caratteri (o essere un Codice Fiscale societario a 11 cifre).' };
  }
  return { isValid: true, cleaned };
}

/**
 * Codice Destinatario SDI validation: always 7 alphanumeric characters per specifica FatturaPA.
 */
export function validateSdiCode(sdi: string): { isValid: boolean; cleaned: string; error?: string } {
  const cleaned = (sdi || '').replace(/\s+/g, '').toUpperCase();
  if (!cleaned) {
    return { isValid: false, cleaned: '', error: 'Inserisci il Codice Destinatario SDI.' };
  }
  if (!/^[A-Z0-9]{7}$/.test(cleaned)) {
    return { isValid: false, cleaned, error: 'Il Codice Destinatario SDI deve essere composto da 7 caratteri alfanumerici.' };
  }
  return { isValid: true, cleaned };
}

/**
 * Basic e-mail / PEC format validation (RFC-5322-ish, pragmatic subset).
 */
export function validateEmailFormat(email: string): { isValid: boolean; cleaned: string; error?: string } {
  const cleaned = (email || '').trim().toLowerCase();
  if (!cleaned) {
    return { isValid: false, cleaned: '', error: 'Inserisci un indirizzo PEC.' };
  }
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!EMAIL_PATTERN.test(cleaned)) {
    return { isValid: false, cleaned, error: 'Inserisci un indirizzo PEC in un formato valido (es. nome@pec-provider.it).' };
  }
  return { isValid: true, cleaned };
}

export interface SimestCircularChange {
  measureId: string;
  title: string;
  url: string;
  lastChangedAt: string;
}

export async function getUnacknowledgedSimestCircularChanges(): Promise<SimestCircularChange[]> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return [];
    const res = await fetch('/api/simest/circular-changes', {
      headers: { Authorization: `Bearer ${idToken}` }
    });
    const data = await res.json();
    if (!res.ok || !data.success) return [];
    return data.changes || [];
  } catch {
    return [];
  }
}

export async function acknowledgeSimestCircularChanges(measureIds: string[]): Promise<boolean> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return false;
    const res = await fetch('/api/simest/acknowledge-circular-changes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ measureIds })
    });
    const data = await res.json();
    return res.ok && data.success;
  } catch {
    return false;
  }
}

export async function triggerSimestCircularCheck(): Promise<{ success: boolean; error?: string }> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return { success: false, error: 'Sessione non valida: effettua di nuovo il login.' };
    const res = await fetch('/api/simest/check-circulars', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` }
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data?.error || `Errore HTTP ${res.status}` };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Errore di rete durante la verifica delle circolari.' };
  }
}

/**
 * Sign in with email and password using Firebase Authentication
 */
export async function loginWithEmail(email: string, password: string): Promise<FirebaseUser> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

// ==================== ACCOUNT UTENTE (via server) ====================
//
// Gli account non si registrano da soli: li crea il personale autorizzato tramite il server, che
// crea l'utente Firebase Auth, scrive il profilo users/{uid} con il ruolo e invia all'utente un
// link per impostare la propria password. Nessuna password passa mai dal browser di chi crea.

async function callUsersApi<T>(path: string, body: unknown): Promise<T> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Sessione scaduta: accedi di nuovo per continuare.');
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Operazione non riuscita (HTTP ${res.status}).`);
  }
  return data as T;
}

export interface CreateManagedUserParams {
  email: string;
  name: string;
  role: AppUser['role'];
  assignedCompanyVat?: string;
  assignedCompanyName?: string;
  /** Check-list a cui il nuovo cliente ha accesso fin da subito. */
  assignedChecklistIds?: string[];
  /** Contesto mostrato nell'email di invito (es. la check-list o il calcolo richiesto). */
  inviteContext?: string;
  /** false per non inviare l'email (il link resta disponibile nella risposta). Default true. */
  sendEmail?: boolean;
  phone?: string;
  /** Solo personale: dipendente sì/no. */
  isEmployee?: boolean;
}

export interface CreateManagedUserResult {
  user: AppUser;
  /** true se esisteva già un cliente con questa email ed è stato riutilizzato. */
  existing: boolean;
  /** Cliente esistente: true se l'azienda dell'invito è stata aggiunta alle sue. */
  companyAdded?: boolean;
  emailSent: boolean;
  /** Link per impostare la password, restituito solo se l'email non è partita. */
  accessLink?: string;
}

export async function createManagedUser(params: CreateManagedUserParams): Promise<CreateManagedUserResult> {
  return callUsersApi<CreateManagedUserResult>('/api/users/create', params);
}

/**
 * Link per impostare la password: con send (predefinito) lo invia di nuovo per email; senza, lo crea
 * soltanto e lo restituisce perché chi lo chiede lo inoltri a mano ("Copia link di accesso").
 */
export async function resendAccessLink(userId: string, send = true): Promise<{ emailSent: boolean; accessLink?: string }> {
  return callUsersApi('/api/users/access-link', { userId, send });
}

/** Elimina definitivamente account di accesso e profilo (riservato agli amministratori). */
export async function deleteManagedUser(userId: string): Promise<void> {
  await callUsersApi('/api/users/delete', { userId });
}

/** True se in EdiGest c'è già un'azienda con questa P.IVA, anche non visibile a chi chiede. */
export async function companyVatExists(vat: string): Promise<boolean> {
  const data = await callUsersApi<{ exists: boolean }>('/api/companies/vat-exists', { vat });
  return Boolean(data.exists);
}

/** Email di Firebase per reimpostare la password dimenticata. */
export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

/**
 * Sign out current user
 */
export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

// ==================== FIRESTORE DATA PERSISTENCE ====================

/**
 * Save or update AppUser profile in Firestore
 */
export async function saveUserToFirestore(user: AppUser): Promise<void> {
  // If user is not authenticated in Firebase Auth, keep in local state to prevent permission rejection
  if (!auth.currentUser) {
    return;
  }
  const path = `users/${user.id}`;
  try {
    const userRef = doc(db, 'users', user.id);
    const dataToSave: Record<string, any> = {
      ...stripUndefinedDeep(user),
      updatedAt: serverTimestamp()
    };
    // Le password vivono solo in Firebase Auth: non vanno mai scritte nel profilo.
    delete dataToSave.password;
    delete dataToSave.initialPassword;
    await Promise.race([
      setDoc(userRef, dataToSave, { merge: true }),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Fetch a user profile by UID
 */
export async function getUserFromFirestore(userId: string): Promise<AppUser | null> {
  if (!auth.currentUser) {
    return null;
  }
  const path = `users/${userId}`;
  try {
    // Nessun timeout: un profilo "non trovato" per lentezza di rete verrebbe scambiato per un
    // account non abilitato e l'utente sarebbe disconnesso.
    const snap = await getDoc(doc(db, 'users', userId));
    if (snap.exists()) {
      return snap.data() as AppUser;
    }
    return null;
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('offline') || err?.code === 'unavailable') {
      console.warn('Firestore offline: recupero profilo utente fallback su cache locale.');
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

/**
 * Listen to real-time users list updates from Firestore
 */
export function subscribeToUsers(callback: (users: AppUser[]) => void, currentUser?: AppUser | null): () => void {
  const path = 'users';
  if (!currentUser?.id) {
    callback([]);
    return () => {};
  }

  const onErr = (error: any) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione utenti in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  };

  // Il personale vede l'elenco completo (assegnazioni, inviti ai clienti); un cliente solo sé stesso.
  if (isStaff(currentUser)) {
    return onSnapshot(collection(db, path), (snapshot) => {
      const usersList: AppUser[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data() as any;
        if (!data._deleted) usersList.push(data as AppUser);
      });
      callback(usersList);
    }, onErr);
  }

  return onSnapshot(doc(db, path, currentUser.id), snap => {
    callback(snap.exists() ? [snap.data() as AppUser] : []);
  }, onErr);
}

/**
 * Save or update a ManagedCompany in Firestore
 */
export async function saveCompanyToFirestore(company: ManagedCompany, allUsers: AppUser[] = []): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `companies/${company.id}`;
  try {
    const compRef = doc(db, 'companies', company.id);
    const previous = await getDoc(compRef).catch(() => null);
    // Un'azienda eliminata (_deleted) non torna: una copia rimasta in memoria o nella cache del
    // browser non deve riscriverla.
    if (previous?.exists() && previous.data()?._deleted) {
      console.warn(`Azienda ${company.id} eliminata: salvataggio ignorato.`);
      return;
    }
    const previousTechnicians: string[] = (previous?.exists() ? previous.data()?.sharedWithCollaboratorIds : undefined) || [];
    await setDoc(compRef, stripUndefinedDeep({
      ...company,
      // Nel documento azienda (letto da tutti i suoi tecnici) solo riferimenti minimi ai progetti:
      // i progetti veri stanno in `checklists`, ciascuno visibile solo ai tecnici assegnati.
      documentChecklists: company.documentChecklists ? toChecklistRefs(company.documentChecklists) : undefined,
      visibleToUserIds: computeCompanyVisibleUserIds(company, allUsers),
      // La fase del funnel si scrive solo con saveCompanySalesStage: da una copia non aggiornata
      // qui la si riporterebbe indietro (e per i tecnici le regole rifiuterebbero l'intero salvataggio).
      salesStage: undefined,
      salesStageChangedAt: undefined,
      salesStageChangedById: undefined,
      salesStageChangedByName: undefined,
      _deleted: undefined, // mai scritto qui: lo imposta solo l'eliminazione
      updatedAt: new Date().toISOString()
    }), { merge: true });

    // Un tecnico tolto dall'azienda viene tolto anche dai progetti dell'azienda (e perde l'accesso).
    const currentTechnicians = company.sharedWithCollaboratorIds || [];
    const removedTechnicians = previousTechnicians.filter(id => !currentTechnicians.includes(id));
    if (removedTechnicians.length > 0) {
      await unassignTechniciansFromCompanyChecklists(company, removedTechnicians, allUsers);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Tecnici assegnati direttamente all'azienda (anche senza progetti): scrive solo quel campo e
 * l'elenco di accesso. Lo fanno admin e consulenti dell'azienda (anche nelle regole). Togliere un
 * tecnico da qui non lo toglie dalle fasi dei progetti a cui è assegnato.
 */
export async function setCompanyTechnicians(company: ManagedCompany, technicianIds: string[], allUsers: AppUser[] = []): Promise<void> {
  const ids = Array.from(new Set(technicianIds.filter(Boolean)));
  await updateDoc(doc(db, 'companies', company.id), {
    assignedTechnicianIds: ids,
    visibleToUserIds: computeCompanyVisibleUserIds({ ...company, assignedTechnicianIds: ids }, allUsers),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Toglie uno o più tecnici dai progetti di un'azienda quando vengono tolti dall'azienda. Passa da
 * saveChecklistToFirestore, così ricalcola l'elenco di accesso e scrive la voce nel registro
 * attività. Lo esegue chi assegna (admin o consulente), che può leggere e scrivere ogni progetto.
 */
async function unassignTechniciansFromCompanyChecklists(
  company: ManagedCompany,
  technicianIds: string[],
  allUsers: AppUser[]
): Promise<void> {
  const rawVats = [company.vatNumber, company.applicant?.vatNumber].filter(Boolean) as string[];
  const vats = Array.from(new Set(rawVats.flatMap(v => [v, normalizeVat(v)]))).filter(Boolean);
  if (vats.length === 0) return;
  const snap = await getDocs(query(collection(db, 'checklists'), where('companyVat', 'in', vats.slice(0, 10))));
  await Promise.all(snap.docs.map(d => {
    const chk = d.data() as CompanyDocumentChecklist;
    if ((chk as any)._deleted) return Promise.resolve();
    const ids = chk.assignedCollaboratorIds || [];
    if (!ids.some(id => technicianIds.includes(id))) return Promise.resolve();
    const names = chk.assignedCollaboratorNames || [];
    const keep = ids.map((id, i) => ({ id, name: names[i] })).filter(t => !technicianIds.includes(t.id));
    return saveChecklistToFirestore({
      ...chk,
      assignedCollaboratorIds: keep.map(t => t.id),
      assignedCollaboratorNames: keep.map(t => t.name).filter((n): n is string => Boolean(n)),
    }, allUsers);
  }));
}

function normalizeVat(vat: string): string {
  return vat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
}

/**
 * Rimuove esplicitamente uno o più campi (companySizeRequest, companySizeDraft) dal documento
 * azienda su Firestore. Un merge:true di setDoc con la chiave semplicemente assente (es. spread
 * di un oggetto da cui è stata tolta con destructuring) NON cancella il campo lato server — lo
 * lascia invariato. Serve il sentinel deleteField() per farlo sparire davvero: usato quando il
 * consulente annulla la richiesta al cliente (scarta anche l'eventuale bozza) o quando il
 * calcolo viene confermato definitivamente (la bozza non serve più).
 */
export async function clearCompanySizeFieldsInFirestore(
  companyId: string,
  fields: Array<'companySizeRequest' | 'companySizeDraft' | 'mccRatingRequest' | 'mccRatingDraft'>
): Promise<void> {
  if (!auth.currentUser || fields.length === 0) {
    return;
  }
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    const clearedFields: Record<string, any> = {};
    fields.forEach(f => { clearedFields[f] = deleteField(); });
    await setDoc(compRef, {
      ...clearedFields,
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Salva un singolo progetto/analisi SIMEST scrivendo SOLO la sua chiave dentro la mappa
 * `simestAnalyses` (notazione a punto con updateDoc: setDoc la scriverebbe come campo col punto nel nome) — mai l'intero oggetto azienda o l'intero
 * storico. Così due progetti diversi della stessa azienda salvati in concorrenza da utenti
 * diversi non si sovrascrivono più a vicenda (era il bug: l'array `simestAnalysesHistory`
 * veniva riscritto per intero da uno snapshot locale potenzialmente stale).
 */
export async function saveSimestAnalysisToFirestore(
  companyId: string,
  analysis: SavedSimestAnalysis,
  extraFields?: { simestInput?: SimestVerificationInput; lastAnalysisDate?: string }
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`simestAnalyses.${analysis.id}`]: stripUndefinedDeep(analysis),
      ...(extraFields?.simestInput !== undefined ? { simestInput: stripUndefinedDeep(extraFields.simestInput) } : {}),
      ...(extraFields?.lastAnalysisDate !== undefined ? { lastAnalysisDate: extraFields.lastAnalysisDate } : {}),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Fase del funnel di vendita: scrive solo i suoi campi (mai l'intera azienda, per non sovrascrivere
 * modifiche fatte nel frattempo da altri). Le regole la consentono solo ad admin e consulenti.
 */
export async function saveCompanySalesStage(
  companyId: string,
  fields: Pick<ManagedCompany, 'salesStage' | 'salesStageChangedAt' | 'salesStageChangedById' | 'salesStageChangedByName' | 'updatedAt'>
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'companies', companyId), stripUndefinedDeep(fields));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `companies/${companyId}`);
  }
}

/**
 * Elimina un singolo progetto/analisi SIMEST: deleteField() sulla sua chiave nella mappa
 * `simestAnalyses` (se già migrato) e arrayRemove(analysis) sul vecchio array
 * `simestAnalysesHistory` (se ancora lì, dato che una parte delle aziende in produzione non è
 * mai stata toccata dopo la migrazione a mappa). Entrambe le operazioni sono no-op innocue se il
 * progetto non è presente in quel campo.
 */
export async function deleteSimestAnalysisFromFirestore(
  companyId: string,
  analysis: SavedSimestAnalysis,
  fallbackSimestInput?: SimestVerificationInput
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    const updates: Record<string, any> = {
      [`simestAnalyses.${analysis.id}`]: deleteField(),
      simestAnalysesHistory: arrayRemove(analysis),
      updatedAt: new Date().toISOString(),
    };
    if (fallbackSimestInput !== undefined) {
      updates.simestInput = fallbackSimestInput;
    }
    await updateDoc(compRef, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Imposta o rilascia (lock = null) il blocco di "operazione in corso" su un'azienda per uno dei
 * tre calcoli a pagamento. Scrive SOLO questo campo (mai l'intero oggetto azienda) proprio per
 * evitare che due utenti che salvano quasi in contemporanea si sovrascrivano a vicenda campi non
 * correlati con una copia locale non ancora aggiornata.
 */
export async function setCompanyOperationLock(
  companyId: string,
  lockField: 'deMinimisLock' | 'mccRatingLock' | 'companySizeLock',
  lock: CompanyOperationLock | null
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await setDoc(compRef, {
      [lockField]: lock ?? deleteField(),
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Imposta o rilascia (lock = null) il blocco di "in uso" su una singola LINEA/misura SIMEST per
 * un'azienda (notazione a punto su `simestMeasureLocks`, scrittura mirata alla sola misura
 * coinvolta). A differenza degli altri 3 calcoli il blocco qui non è sull'intera azienda: due
 * utenti possono lavorare in parallelo su misure diverse della stessa azienda, ma non sulla
 * stessa misura contemporaneamente (altrimenti due persone potrebbero avviare la stessa
 * simulazione "nuova" senza saperlo, ottenendo due progetti paralleli sulla stessa linea).
 */
export async function setSimestMeasureLock(
  companyId: string,
  measureId: string,
  lock: CompanyOperationLock | null
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`simestMeasureLocks.${measureId}`]: lock ?? deleteField(),
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Delete a ManagedCompany in Firestore
 */
export async function deleteCompanyFromFirestore(companyId: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await setDoc(compRef, { _deleted: true }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Listen to real-time managed companies updates from Firestore
 */
export function subscribeToCompanies(callback: (companies: ManagedCompany[]) => void, currentUser?: AppUser | null): () => void {
  const path = 'companies';
  if (!currentUser?.id) {
    callback([]);
    return () => {};
  }
  // L'admin legge tutto; tutti gli altri solo i documenti in cui compaiono (visibleToUserIds).
  const q = readsEverything(currentUser)
    ? collection(db, path)
    : query(collection(db, path), where('visibleToUserIds', 'array-contains', currentUser.id));
  return onSnapshot(q, (snapshot) => {
    const list: ManagedCompany[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data() as any;
      if (!data._deleted) {
        list.push(data as ManagedCompany);
      }
    });
    callback(list);
  }, (error) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione aziende in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  });
}

/**
 * Save AI chat or analysis interaction history to Firestore
 */
export async function saveAiInteractionToFirestore(interaction: {
  id?: string;
  userId: string;
  userEmail?: string;
  queryType: string;
  input: any;
  result: any;
  timestamp?: string;
}): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const id = interaction.id || `ai_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `ai_history/${id}`;
  try {
    const historyRef = doc(db, 'ai_history', id);
    await setDoc(historyRef, {
      ...stripUndefinedDeep(interaction),
      id,
      timestamp: interaction.timestamp || new Date().toISOString()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Save a custom reusable checklist template to Firestore
 */
export async function saveChecklistTemplateToFirestore(template: ChecklistCustomTemplate): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `checklist_templates/${template.id}`;
  try {
    const docRef = doc(db, 'checklist_templates', template.id);
    await setDoc(docRef, {
      ...stripUndefinedDeep(template),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Delete a custom reusable checklist template from Firestore
 */
export async function deleteChecklistTemplateFromFirestore(templateId: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `checklist_templates/${templateId}`;
  try {
    const docRef = doc(db, 'checklist_templates', templateId);
    await deleteDoc(docRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Subscribe to real-time updates for reusable checklist templates.
 *
 * I modelli sono dati riservati allo studio che li ha creati: un consulente/collaboratore legge
 * solo quelli del proprio studio (studioOwnerId) o creati da lui (createdByUserId, per i modelli
 * precedenti all'introduzione di studioOwnerId); un cliente non ne legge nessuno; solo l'admin
 * li legge tutti. Le query sono sempre vincolate, in modo da essere compatibili con le regole
 * Firestore che negano qualsiasi lettura non filtrata.
 */
export function subscribeToChecklistTemplates(
  callback: (templates: ChecklistCustomTemplate[]) => void,
  currentUser?: AppUser | null
): () => void {
  const path = 'checklist_templates';
  // I modelli sono condivisi da tutto il personale della società; i clienti non li vedono.
  if (!isStaff(currentUser)) {
    callback([]);
    return () => {};
  }
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ChecklistCustomTemplate[] = [];
    snapshot.forEach(docSnap => list.push(docSnap.data() as ChecklistCustomTemplate));
    list.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    callback(list);
  }, (error) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione template check-list in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  });
}

/**
 * Assegna lo studio proprietario a un modello creato prima dell'introduzione di studioOwnerId,
 * senza toccare altro (né updatedAt): serve a rendere il modello visibile anche ai collaboratori.
 */
export async function backfillChecklistTemplateStudioOwner(templateId: string, studioOwnerId: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `checklist_templates/${templateId}`;
  try {
    await setDoc(doc(db, 'checklist_templates', templateId), { studioOwnerId }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Save or update a CompanyDocumentChecklist directly in Firestore.
 *
 * Ogni chiamante (consulente, collaboratore o cliente) passa sempre l'intero array `items`
 * ricostruito dal proprio stato locale, ma solo l'item che ha appena toccato ha un `updatedAt`
 * davvero fresco: un `setDoc` diretto sovrascriverebbe l'intero campo `items`, cancellando in
 * silenzio la modifica di un ALTRO utente su un ALTRO item della stessa check-list se il suo
 * salvataggio arriva nel mezzo. Per questo si usa una transazione: si rilegge la versione più
 * recente sul server e, item per item (per id), vince chi ha l'`updatedAt` più recente — non
 * semplicemente chi salva per ultimo.
 *
 * Rischio residuo accettato (non peggiore di prima): se un item viene aggiunto da un altro utente
 * esattamente nella finestra tra la lettura locale e questo salvataggio, e la copia locale di
 * QUESTO utente non lo contiene ancora, il nuovo item non compare in `finalItems` — l'aggiunta di
 * un item è un'azione amministrativa rara, non la casistica di editing concorrente che questa
 * funzione mira a risolvere (verifica/upload/note su item differenti in contemporanea).
 */
export async function saveChecklistToFirestore(
  checklist: CompanyDocumentChecklist,
  allUsers: AppUser[] = [],
  actor?: Pick<AppUser, 'id' | 'name' | 'role'>
): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `checklists/${checklist.id}`;
  try {
    const docRef = doc(db, 'checklists', checklist.id);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      // Fase eliminata (_deleted): una copia rimasta in memoria non deve ricrearla.
      if (snap.exists() && (snap.data() as any)?._deleted) return;
      const serverItems: ChecklistDocumentItem[] = (snap.exists() ? (snap.data() as any)?.items : undefined) || [];
      const serverItemsById = new Map(serverItems.map(si => [si.id, si]));

      const finalItems: ChecklistDocumentItem[] = checklist.items.map(localItem => {
        const serverItem = serverItemsById.get(localItem.id);
        if (!serverItem) return localItem;
        const serverTime = serverItem.updatedAt ? new Date(serverItem.updatedAt).getTime() : 0;
        const localTime = localItem.updatedAt ? new Date(localItem.updatedAt).getTime() : 0;
        return serverTime > localTime ? serverItem : localItem;
      });

      const finalChecklist: CompanyDocumentChecklist = { ...checklist, items: finalItems };

      // Registro attività: le differenze rispetto alla versione sul server, nella stessa transazione.
      const serverData = snap.exists() && !(snap.data() as any)?._deleted ? snap.data() : null;
      const uid = auth.currentUser!.uid;
      for (const entry of describeChecklistChanges(serverData, finalChecklist)) {
        // L'ora va aggiunta dopo stripUndefinedDeep, che altrimenti smonterebbe il segnaposto serverTimestamp.
        tx.set(doc(collection(db, 'checklists', checklist.id, 'activity')), {
          ...stripUndefinedDeep({
            ...entry,
            userId: uid,
            userName: actor?.name || auth.currentUser!.displayName || auth.currentUser!.email || 'Utente',
            userRole: actor?.role,
          }),
          at: serverTimestamp(),
        });
      }

      tx.set(docRef, stripUndefinedDeep({
        ...finalChecklist,
        visibleToUserIds: computeChecklistVisibleUserIds(finalChecklist, allUsers),
        _deleted: undefined, // mai scritto qui: lo imposta solo l'eliminazione
        updatedAt: new Date().toISOString()
      }), { merge: true });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Operazione di un CLIENTE su un singolo documento di una check-list (carica / elimina un file).
 * Non scrive su Firestore: la invia al server, che la valida e la applica (il cliente non può
 * scrivere direttamente sulle check-list, altrimenti potrebbe alterare anche gli altri documenti).
 */
export interface ClientChecklistItemOperation {
  checklistId: string;
  itemId: string;
  op: 'upload' | 'delete_file';
  target?: 'uploaded' | 'signed';
  file?: DocumentAttachedFile;
  clientNotes?: string;
}

export async function applyClientChecklistItemOperation(
  operation: ClientChecklistItemOperation
): Promise<{ success: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { success: false, error: 'Sessione scaduta: accedi di nuovo per continuare.' };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const res = await fetch('/api/checklist/client-item-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(operation),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error || 'Salvataggio non riuscito. Riprova.' };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Connessione non riuscita. Controlla la rete e riprova.' };
  }
}

// ==================== PROGETTI (fasi, eventi, importi) ====================

/**
 * Progetti visibili all'utente: tutti per admin e consulenti, per i tecnici quelli in cui hanno
 * almeno una fase assegnata (visibleToUserIds).
 */
export function subscribeToProjects(
  callback: (projects: ProjectRecord[]) => void,
  currentUser?: AppUser | null
): () => void {
  if (!currentUser?.id || !isStaff(currentUser)) {
    callback([]);
    return () => {};
  }
  const q = readsEverything(currentUser)
    ? collection(db, 'projects')
    : query(collection(db, 'projects'), where('visibleToUserIds', 'array-contains', currentUser.id));
  return onSnapshot(q, snapshot => {
    callback(snapshot.docs.map(d => d.data() as ProjectRecord).filter(p => !(p as any)._deleted));
  }, error => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') return;
    handleFirestoreError(error, OperationType.LIST, 'projects');
  });
}

/** Salva un progetto appena creato (la sua fase Domanda è la check-list con id phases[0].id). */
export async function createProjectInFirestore(project: ProjectRecord): Promise<void> {
  await setDoc(doc(db, 'projects', project.id), stripUndefinedDeep(project));
}

/** Associa (o toglie, con null) il contratto di un progetto: scrive solo quei campi. */
export async function setProjectContract(projectId: string, contract: Pick<ContractRecord, 'id' | 'number'> | null): Promise<void> {
  await updateDoc(doc(db, 'projects', projectId), {
    contractId: contract ? contract.id : deleteField(),
    contractNumber: contract ? contract.number : deleteField(),
    updatedAt: new Date().toISOString(),
  });
}

/** Avviso via email dei caricamenti dei clienti nelle fasi del progetto (solo admin e consulenti). */
export async function setProjectUploadNotify(projectId: string, value: ProjectUploadNotify): Promise<void> {
  await updateDoc(doc(db, 'projects', projectId), {
    uploadNotify: stripUndefinedDeep(value),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Applica un'azione del ciclo di vita (vedi utils/projectLifecycle) sulla versione più recente del
 * progetto, in una transazione: se nel frattempo qualcun altro ha cambiato lo stato, l'azione viene
 * rivalutata sul nuovo stato (e rifiutata se non è più consentita). Restituisce il progetto salvato.
 */
export async function runProjectAction(
  projectId: string,
  action: (current: ProjectRecord) => LifecycleResult
): Promise<ProjectRecord> {
  const ref = doc(db, 'projects', projectId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Progetto non trovato.');
    const result = action(snap.data() as ProjectRecord);
    if ('error' in result) throw new Error(result.error);
    const next = stripUndefinedDeep(result.project);
    tx.set(ref, next);
    return next;
  });
}

/**
 * Chi vede il progetto = i tecnici assegnati ad almeno una sua fase + i consulenti dell'azienda.
 * Da chiamare dopo aver cambiato le assegnazioni di una fase (lo fanno admin e consulenti, che
 * leggono tutte le fasi dei progetti delle proprie aziende).
 */
export async function syncProjectAccess(projectId: string, phaseChecklists: CompanyDocumentChecklist[]): Promise<void> {
  const ids = Array.from(new Set(phaseChecklists
    .flatMap(c => [...(c.assignedCollaboratorIds || []), ...(c.companyConsultantIds || [])])
    .filter(Boolean)));
  await setDoc(doc(db, 'projects', projectId), { visibleToUserIds: ids, updatedAt: new Date().toISOString() }, { merge: true });
}

/**
 * Dopo che l'admin ha cambiato i consulenti di un'azienda: li riporta su tutte le fasi (check-list)
 * e su tutti i progetti dell'azienda, così i consulenti tolti non li vedono più e i nuovi sì.
 * Solo l'admin: è l'unico che legge tutte le fasi dell'azienda.
 */
export async function syncCompanyConsultantsAccess(company: ManagedCompany, allUsers: AppUser[]): Promise<void> {
  const consultants = companyConsultantIds(company);
  const vats = Array.from(new Set([company.vatNumber, company.applicant?.vatNumber]
    .filter(Boolean)
    .flatMap(v => [v as string, (v as string).trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '')])))
    .filter(Boolean).slice(0, 10);
  if (vats.length === 0) return;
  const phases = (await getDocs(query(collection(db, 'checklists'), where('companyVat', 'in', vats)))).docs;
  const byProject = new Map<string, CompanyDocumentChecklist[]>();
  for (const d of phases) {
    const chk = { ...(d.data() as CompanyDocumentChecklist), companyConsultantIds: consultants };
    await updateDoc(d.ref, {
      companyConsultantIds: consultants,
      visibleToUserIds: computeChecklistVisibleUserIds(chk, allUsers),
    });
    if (chk.projectId) byProject.set(chk.projectId, [...(byProject.get(chk.projectId) || []), chk]);
  }
  for (const [projectId, list] of byProject) await syncProjectAccess(projectId, list);
  syncDriveAccessLater(phases.map(d => d.id), 0);
  // Contratti dell'azienda: li vedono il commerciale e i consulenti dell'azienda.
  for (const d of (await getDocs(query(collection(db, 'contracts'), where('companyId', '==', company.id)))).docs) {
    const c = d.data() as ContractRecord;
    const ids = Array.from(new Set([c.salesUserId, ...consultants]));
    if (ids.join() !== (c.visibleToUserIds || []).join()) await updateDoc(d.ref, { visibleToUserIds: ids, updatedAt: new Date().toISOString() });
  }
}

/** Voce del registro attività di una check-list (vedi utils/checklistActivity). */
export interface ChecklistActivityEntry {
  id: string;
  at: Date | null; // null per un attimo, finché il server non assegna l'ora
  userId: string;
  userName: string;
  userRole?: string;
  itemId?: string;
  itemTitle?: string;
  changes: string[];
}

/** Registro attività di una check-list, dal più recente. Leggibile solo da admin e consulenti. */
export function subscribeToChecklistActivity(
  checklistId: string,
  callback: (entries: ChecklistActivityEntry[]) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(collection(db, 'checklists', checklistId, 'activity'), orderBy('at', 'desc'), limit(1000));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(d => {
      const data = d.data({ serverTimestamps: 'estimate' }) as any;
      return {
        id: d.id,
        at: data.at instanceof Timestamp ? data.at.toDate() : null,
        userId: data.userId,
        userName: data.userName || 'Utente',
        userRole: data.userRole,
        itemId: data.itemId,
        itemTitle: data.itemTitle,
        changes: Array.isArray(data.changes) ? data.changes : [],
      };
    }));
  }, (error) => {
    console.error('Lettura del registro attività non riuscita:', error);
    onError?.('Impossibile leggere il registro attività.');
  });
}

/**
 * Delete a CompanyDocumentChecklist in Firestore
 */
export async function deleteChecklistFromFirestore(checklistId: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `checklists/${checklistId}`;
  try {
    // Resta marcata come eliminata (nascosta ovunque) invece di sparire: così una copia rimasta in
    // memoria a un altro utente non la ricrea salvando.
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'checklists', checklistId), { _deleted: true, deletedAt: now, updatedAt: now });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Elimina un progetto con tutte le sue fasi (check-list). Solo l'admin: è l'unico che legge tutte
 * le fasi. Restituisce gli id delle fasi eliminate, da togliere dai riferimenti dell'azienda. I file
 * in Storage restano (es. la visura, che appartiene all'azienda).
 */
export async function deleteProjectWithPhases(projectId: string): Promise<string[]> {
  const phases = (await getDocs(query(collection(db, 'checklists'), where('projectId', '==', projectId)))).docs;
  const now = new Date().toISOString();
  // Le fasi restano marcate come eliminate (vedi deleteChecklistFromFirestore).
  for (const d of phases) await updateDoc(d.ref, { _deleted: true, deletedAt: now, updatedAt: now });
  await deleteDoc(doc(db, 'projects', projectId));
  return phases.map(d => d.id);
}

/**
 * Subscribe to real-time updates for checklists stored in Firestore
 */
export function subscribeToChecklists(callback: (checklists: CompanyDocumentChecklist[]) => void, currentUser?: AppUser | null): () => void {
  const path = 'checklists';
  if (!currentUser?.id) {
    callback([]);
    return () => {};
  }
  const q = readsEverything(currentUser)
    ? collection(db, path)
    : query(collection(db, path), where('visibleToUserIds', 'array-contains', currentUser.id));
  return onSnapshot(q, (snapshot) => {
    const list: CompanyDocumentChecklist[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data() as any;
      if (!data._deleted) {
        list.push(data as CompanyDocumentChecklist);
      }
    });
    callback(list);
  }, (error) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione check-list in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  });
}

// ==================== IMPOSTAZIONI DELLA SOCIETÀ ====================

export interface OrganizationSettings {
  /** Intestazione dei PDF generati da tutti gli utenti (logo, denominazione, contatti). */
  pdfBranding?: PdfBrandingData;
  updatedAt?: string;
}

const ORGANIZATION_SETTINGS_PATH = ['settings', 'organization'] as const;

/** Le leggono tutti gli utenti con un profilo attivo; le modifica solo l'amministratore. */
export function subscribeToOrganizationSettings(callback: (settings: OrganizationSettings) => void): () => void {
  return onSnapshot(doc(db, ...ORGANIZATION_SETTINGS_PATH), snap => {
    callback(snap.exists() ? (snap.data() as OrganizationSettings) : {});
  }, (error) => {
    console.warn('Impostazioni della società non disponibili:', error?.message || error);
    callback({});
  });
}

export async function saveOrganizationPdfBranding(pdfBranding: PdfBrandingData): Promise<void> {
  const path = ORGANIZATION_SETTINGS_PATH.join('/');
  try {
    await setDoc(doc(db, ...ORGANIZATION_SETTINGS_PATH), stripUndefinedDeep({
      pdfBranding,
      updatedAt: new Date().toISOString(),
    }), { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// =============================================================================================
// BANDI (vedi utils/bandi.ts): bandi/{id}, modelli per fase in bandi/{id}/templates/{fase},
// modifiche proposte dalle fasi chiuse in bandi/{id}/proposals/{id}. Tutto il personale legge i
// bandi (serve per creare i progetti); admin e consulenti li ingegnerizzano.
// =============================================================================================

/** Dati di una scheda di incentivi.gov.it, letti dal server. */
export async function fetchIncentiviScheda(url: string): Promise<{ scheda: BandoScheda; url: string }> {
  return callUsersApi<{ scheda: BandoScheda; url: string }>('/api/bandi/scheda', { url });
}

export function subscribeToBandi(callback: (bandi: BandoRecord[]) => void, currentUser?: AppUser | null): () => void {
  if (!currentUser?.id || !isStaff(currentUser)) {
    callback([]);
    return () => {};
  }
  return onSnapshot(collection(db, 'bandi'), snap => {
    callback(snap.docs.map(d => d.data() as BandoRecord).filter(b => !b._deleted));
  }, err => {
    console.warn('Lettura dei bandi non riuscita', err);
    callback([]);
  });
}

export async function saveBando(bando: BandoRecord): Promise<void> {
  await setDoc(doc(db, 'bandi', bando.id), stripUndefinedDeep(bando), { merge: true });
}

/** Aggiorna solo i campi indicati (es. la scadenza), senza riscrivere il bando; undefined toglie il campo. */
export async function updateBandoFields(bandoId: string, fields: Partial<BandoRecord>): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  for (const [key, value] of Object.entries(fields)) payload[key] = value === undefined ? deleteField() : stripUndefinedDeep(value);
  await updateDoc(doc(db, 'bandi', bandoId), payload);
}

/**
 * Bozza (format / fac-simile) di un documento della check-list modello di un bando, in Firebase
 * Storage (bandi/{id}/drafts/): nel modello resta solo il riferimento, così il documento Firestore
 * non cresce. Le fasi create dal modello ne copiano il riferimento e la scaricano dall'indirizzo.
 */
export async function uploadBandoDraftFile(bandoId: string, file: File, uploadedBy: string): Promise<DocumentAttachedFile> {
  const safeName = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const storagePath = `bandi/${bandoId}/drafts/${Date.now()}_${safeName}`;
  const fileRef = storageRef(storage, storagePath);
  const type = file.type || 'application/octet-stream';
  await uploadBytes(fileRef, file, { contentType: type });
  return {
    name: file.name,
    size: file.size,
    type,
    uploadedAt: new Date().toISOString(),
    uploadedBy,
    storagePath,
    url: await getDownloadURL(fileRef),
  };
}

export function subscribeToBandoTemplates(
  bandoId: string,
  callback: (templates: Partial<Record<BandoPhaseKey, BandoTemplate>>) => void
): () => void {
  return onSnapshot(collection(db, 'bandi', bandoId, 'templates'), snap => {
    const map: Partial<Record<BandoPhaseKey, BandoTemplate>> = {};
    snap.docs.forEach(d => { map[d.id as BandoPhaseKey] = d.data() as BandoTemplate; });
    callback(map);
  }, err => {
    console.warn('Lettura dei modelli del bando non riuscita', err);
    callback({});
  });
}

export async function getBandoTemplate(bandoId: string, phase: BandoPhaseKey): Promise<BandoTemplate | null> {
  const snap = await getDoc(doc(db, 'bandi', bandoId, 'templates', phase));
  return snap.exists() ? (snap.data() as BandoTemplate) : null;
}

/** Salva il modello di una fase e segna sul bando che quella fase ha un modello. */
export async function saveBandoTemplate(bandoId: string, template: BandoTemplate): Promise<void> {
  const bandoRef = doc(db, 'bandi', bandoId);
  await runTransaction(db, async tx => {
    const bando = await tx.get(bandoRef);
    const phases = new Set<BandoPhaseKey>((bando.data() as BandoRecord | undefined)?.templatePhases || []);
    if (template.items.length > 0) phases.add(template.phase); else phases.delete(template.phase);
    tx.set(doc(db, 'bandi', bandoId, 'templates', template.phase), stripUndefinedDeep(template));
    tx.update(bandoRef, { templatePhases: Array.from(phases), updatedAt: new Date().toISOString() });
  });
}

export async function addBandoProposal(proposal: BandoProposal): Promise<void> {
  await setDoc(doc(db, 'bandi', proposal.bandoId, 'proposals', proposal.id), stripUndefinedDeep(proposal));
}

/** Proposte già inviate da una fase (solo admin e consulenti possono leggerle). */
export async function getBandoProposalsForChecklist(bandoId: string, checklistId: string): Promise<BandoProposal[]> {
  const snap = await getDocs(query(collection(db, 'bandi', bandoId, 'proposals'), where('checklistId', '==', checklistId)));
  return snap.docs.map(d => d.data() as BandoProposal);
}

/**
 * Prima di inviare di nuovo le modifiche di una fase: le proposte precedenti ancora da decidere
 * si tolgono (una proposta tutta da decidere si elimina, nelle altre restano solo le modifiche già
 * decise), così le nuove differenze le sostituiscono senza doppioni.
 */
export async function clearPendingBandoProposals(bandoId: string, proposals: BandoProposal[]): Promise<void> {
  for (const p of proposals) {
    const decided = p.changes.filter(c => c.status !== 'pending');
    if (decided.length === p.changes.length) continue;
    const ref = doc(db, 'bandi', bandoId, 'proposals', p.id);
    if (decided.length === 0) await deleteDoc(ref);
    else await updateDoc(ref, { changes: decided.map(c => stripUndefinedDeep(c)) });
  }
}

export function subscribeToBandoProposals(bandoId: string, callback: (proposals: BandoProposal[]) => void): () => void {
  return onSnapshot(collection(db, 'bandi', bandoId, 'proposals'), snap => {
    callback(snap.docs.map(d => d.data() as BandoProposal).sort((a, b) => b.closedAt.localeCompare(a.closedAt)));
  }, err => {
    console.warn('Lettura delle modifiche proposte non riuscita', err);
    callback([]);
  });
}

/**
 * Decide una modifica proposta: se accettata la applica al modello della fase, nella stessa
 * transazione in cui la segna come decisa (così due persone non la applicano due volte).
 */
export async function decideBandoChange(
  bandoId: string,
  proposalId: string,
  changeId: string,
  accept: boolean,
  applyChange: (items: ChecklistCustomTemplateItem[], change: BandoChange) => ChecklistCustomTemplateItem[],
  actorName: string
): Promise<void> {
  const proposalRef = doc(db, 'bandi', bandoId, 'proposals', proposalId);
  const bandoRef = doc(db, 'bandi', bandoId);
  await runTransaction(db, async tx => {
    const proposalSnap = await tx.get(proposalRef);
    if (!proposalSnap.exists()) throw new Error('Proposta non trovata.');
    const proposal = proposalSnap.data() as BandoProposal;
    const change = proposal.changes.find(c => c.id === changeId);
    if (!change || change.status !== 'pending') return;
    const now = new Date().toISOString();
    if (accept) {
      const templateRef = doc(db, 'bandi', bandoId, 'templates', proposal.phase);
      const [templateSnap, bandoSnap] = [await tx.get(templateRef), await tx.get(bandoRef)];
      const current = templateSnap.exists() ? (templateSnap.data() as BandoTemplate).items : [];
      const items = applyChange(current, change);
      tx.set(templateRef, stripUndefinedDeep({ phase: proposal.phase, items, updatedAt: now, updatedByName: actorName }));
      const phases = new Set<BandoPhaseKey>((bandoSnap.data() as BandoRecord | undefined)?.templatePhases || []);
      if (items.length > 0) phases.add(proposal.phase); else phases.delete(proposal.phase);
      tx.update(bandoRef, { templatePhases: Array.from(phases), updatedAt: now });
    }
    tx.update(proposalRef, {
      changes: proposal.changes.map(c => (c.id === changeId
        ? stripUndefinedDeep({ ...c, status: accept ? 'accepted' : 'ignored', decidedAt: now, decidedByName: actorName })
        : c)),
    });
  });
}

// =============================================================================================
// CONTRATTI (vedi utils/contracts.ts): contracts/{id}, numerati con il contatore counters/contracts.
// Li vede l'admin (tutti) e il consulente commerciale (i suoi, tramite visibleToUserIds).
// =============================================================================================

export function subscribeToContracts(callback: (contracts: ContractRecord[]) => void, currentUser?: AppUser | null): () => void {
  if (!currentUser?.id || (currentUser.role !== 'admin' && currentUser.role !== 'consulente')) {
    callback([]);
    return () => {};
  }
  const q = currentUser.role === 'admin'
    ? collection(db, 'contracts')
    : query(collection(db, 'contracts'), where('visibleToUserIds', 'array-contains', currentUser.id));
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => d.data() as ContractRecord).filter(c => !c._deleted));
  }, err => {
    console.warn('Lettura dei contratti non riuscita', err);
    callback([]);
  });
}

/** Crea il contratto assegnandogli il numero successivo (A + progressivo + anno) in una transazione. */
export async function createContract(contract: Omit<ContractRecord, 'number'>): Promise<ContractRecord> {
  const counterRef = doc(db, 'counters', 'contracts');
  const year = new Date(`${contract.date}T12:00:00`).getFullYear();
  return runTransaction(db, async tx => {
    const counter = await tx.get(counterRef);
    const progressive = nextContractProgressive(counter.exists() ? (counter.data() as { year?: number; last?: number }) : undefined, year);
    const full: ContractRecord = { ...contract, number: formatContractNumber(progressive, year) };
    tx.set(counterRef, { year, last: progressive });
    tx.set(doc(db, 'contracts', full.id), stripUndefinedDeep(full));
    return full;
  });
}

/** Salva le modifiche di un contratto ancora "Creato" (le regole rifiutano gli altri stati). */
export async function saveContractDraft(contract: ContractRecord): Promise<void> {
  await setDoc(doc(db, 'contracts', contract.id), stripUndefinedDeep(contract));
}

/**
 * Fa avanzare lo stato del contratto in una transazione: si applica solo se lo stato è ancora
 * quello atteso (due persone non fanno lo stesso passo due volte).
 */
export async function advanceContract(
  contractId: string,
  from: ContractStatus,
  to: ContractStatus,
  fields: Partial<Pick<ContractRecord, 'clientSignedPdf' | 'fullySignedPdf'>>,
  event: ContractEvent
): Promise<void> {
  const ref = doc(db, 'contracts', contractId);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Contratto non trovato.');
    const current = snap.data() as ContractRecord;
    if (current.status !== from) throw new Error('Il contratto è stato aggiornato nel frattempo: ricarica la pagina.');
    tx.update(ref, stripUndefinedDeep({
      ...fields,
      status: to,
      events: [...(current.events || []), event],
      updatedAt: event.at,
    }));
  });
}

/** PDF firmato (dal cliente o da entrambe le parti) in Firebase Storage: contracts/{id}/{tipo}/. */
export async function uploadContractPdf(contractId: string, kind: 'firmato_cliente' | 'firmato', file: File, uploadedBy: string): Promise<DocumentAttachedFile> {
  const safeName = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const storagePath = `contracts/${contractId}/${kind}/${Date.now()}_${safeName}`;
  const fileRef = storageRef(storage, storagePath);
  await uploadBytes(fileRef, file, { contentType: 'application/pdf' });
  return {
    name: file.name,
    size: file.size,
    type: 'application/pdf',
    uploadedAt: new Date().toISOString(),
    uploadedBy,
    storagePath,
    url: await getDownloadURL(fileRef),
  };
}

/** Telefono del proprio profilo (es. del commerciale nei contratti): le regole lo consentono al titolare. */
export async function updateOwnPhone(userId: string, phone: string): Promise<void> {
  await updateDoc(doc(db, 'users', userId), { phone: phone.trim() || deleteField() });
}

/** Contatore dei numeri dei contratti (anno e ultimo progressivo usato). */
export function subscribeToContractCounter(callback: (counter: { year: number; last: number } | null) => void): () => void {
  return onSnapshot(doc(db, 'counters', 'contracts'), snap => {
    callback(snap.exists() ? (snap.data() as { year: number; last: number }) : null);
  }, err => {
    console.warn('Lettura del contatore dei contratti non riuscita', err);
    callback(null);
  });
}

/** Imposta il contatore (solo l'admin: le regole lo consentono solo a lui). */
export async function setContractCounter(year: number, last: number): Promise<void> {
  await setDoc(doc(db, 'counters', 'contracts'), { year, last });
}

/**
 * Documenti societari dell'azienda: scrive solo questi campi (mai l'intera azienda). Con
 * removedMasterFiles registra anche i file eliminati, che non devono tornare.
 */
export async function saveCompanyMasterDocuments(
  companyId: string,
  masterDocuments: CompanyMasterDocument[],
  removedMasterFiles?: Array<{ name: string; uploadedAt: string }>
): Promise<void> {
  await updateDoc(doc(db, 'companies', companyId), {
    masterDocuments: stripUndefinedDeep(masterDocuments),
    ...(removedMasterFiles ? { removedMasterFiles } : {}),
    updatedAt: new Date().toISOString(),
  });
}

/** True se il file è stato eliminato dai documenti societari dell'azienda. */
export const isRemovedMasterFile = (company: Pick<ManagedCompany, 'removedMasterFiles'> | null | undefined, file?: DocumentAttachedFile) =>
  Boolean(file && (company?.removedMasterFiles || []).some(r => r.name === file.name && r.uploadedAt === file.uploadedAt));

/** Dashboard Cliente per un utente cliente: i progetti della sua azienda, preparati dal server. */
export async function fetchClientDashboard(vat?: string): Promise<{ companyName: string; companyVat?: string; projects: DashboardProjectRow[] }> {
  return callUsersApi('/api/client/dashboard', vat ? { vat } : {});
}

// =============================================================================================
// ESTRATTI CONTO DEI COMPENSI (statements/{id}): li gestisce solo l'admin; l'utente legge i propri
// emessi o pagati. Il numero (EC001/2026) nasce all'emissione dal contatore counters/statements.
// =============================================================================================

export function subscribeToStatements(callback: (statements: CompensationStatement[]) => void, currentUser?: AppUser | null): () => void {
  if (!currentUser?.id || currentUser.role === 'client') {
    callback([]);
    return () => {};
  }
  const q = currentUser.role === 'admin'
    ? collection(db, 'statements')
    : query(collection(db, 'statements'), where('userId', '==', currentUser.id), where('status', 'in', ['emesso', 'pagato']));
  return onSnapshot(q, snap => {
    callback(snap.docs.map(d => d.data() as CompensationStatement)
      .sort((a, b) => (b.issuedAt || b.createdAt).localeCompare(a.issuedAt || a.createdAt)));
  }, err => {
    console.warn('Lettura degli estratti conto non riuscita', err);
    callback([]);
  });
}

export async function createStatementDraft(user: Pick<AppUser, 'id' | 'name' | 'email'>, creditIds: string[], actor: Pick<AppUser, 'id' | 'name' | 'email'>): Promise<string> {
  const id = 'ec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  const now = new Date().toISOString();
  const statement: CompensationStatement = {
    id, userId: user.id, userName: user.name || user.email, status: 'bozza', creditIds,
    createdAt: now, createdById: actor.id, createdByName: actor.name || actor.email, updatedAt: now,
  };
  await setDoc(doc(db, 'statements', id), statement);
  return id;
}

export async function saveStatementDraftCredits(statementId: string, creditIds: string[]): Promise<void> {
  await updateDoc(doc(db, 'statements', statementId), { creditIds, updatedAt: new Date().toISOString() });
}

export async function deleteStatementDraft(statementId: string): Promise<void> {
  await deleteDoc(doc(db, 'statements', statementId));
}

/** Emette la bozza: numero progressivo dell'anno e voci congelate. */
export async function issueStatement(statementId: string, items: StatementItem[]): Promise<void> {
  const ref = doc(db, 'statements', statementId);
  const counterRef = doc(db, 'counters', 'statements');
  const now = new Date();
  const year = now.getFullYear();
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists() || (snap.data() as CompensationStatement).status !== 'bozza') throw new Error("L'estratto conto non è più una bozza: ricarica la pagina.");
    const counter = await tx.get(counterRef);
    const c = counter.exists() ? (counter.data() as { year?: number; last?: number }) : {};
    const progressive = c.year === year ? (c.last || 0) + 1 : 1;
    const total = Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    tx.set(counterRef, { year, last: progressive });
    tx.update(ref, stripUndefinedDeep({
      status: 'emesso', number: formatStatementNumber(progressive, year), items, total,
      creditIds: items.map(i => i.creditId), issuedAt: now.toISOString(), updatedAt: now.toISOString(),
    }));
  });
}

export async function markStatementPaid(statementId: string): Promise<void> {
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'statements', statementId), { status: 'pagato', paidAt: now, updatedAt: now });
}

/** Piani dei compensi (compensationPlans/{id}): solo l'admin li legge e li scrive. */
export function subscribeToCompensationPlans(callback: (plans: CompensationPlan[]) => void, currentUser?: AppUser | null): () => void {
  if (currentUser?.role !== 'admin') {
    callback([]);
    return () => {};
  }
  return onSnapshot(collection(db, 'compensationPlans'), snap => {
    callback(snap.docs.map(d => d.data() as CompensationPlan).sort((a, b) => a.validFrom.localeCompare(b.validFrom)));
  }, err => {
    console.warn('Lettura dei piani dei compensi non riuscita', err);
    callback([]);
  });
}

export async function saveCompensationPlan(plan: CompensationPlan): Promise<void> {
  await setDoc(doc(db, 'compensationPlans', plan.id), plan);
}

export async function deleteCompensationPlan(planId: string): Promise<void> {
  await deleteDoc(doc(db, 'compensationPlans', planId));
}

/**
 * Simulazione "Internazionalizzazione - Regione Toscana 2026": scrive solo la sua chiave dentro
 * toscanaInternazSimulations (updateDoc: la chiave puntata è un percorso annidato).
 */
export async function saveToscanaInternazSimulation(companyId: string, simulation: ToscanaInternazSimulation): Promise<void> {
  await updateDoc(doc(db, 'companies', companyId), {
    [`toscanaInternazSimulations.${simulation.id}`]: stripUndefinedDeep(simulation),
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteToscanaInternazSimulation(companyId: string, simulationId: string): Promise<void> {
  await updateDoc(doc(db, 'companies', companyId), {
    [`toscanaInternazSimulations.${simulationId}`]: deleteField(),
    updatedAt: new Date().toISOString(),
  });
}
