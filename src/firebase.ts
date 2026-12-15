import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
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
  runTransaction
} from 'firebase/firestore';
import { AppUser, ManagedCompany, CreditTransaction, ChecklistCustomTemplate, CompanyDocumentChecklist, ChecklistDocumentItem, DocumentAttachedFile, CompanyOperationLock, SavedSimestAnalysis, SimestVerificationInput, SavedDnshAssessment, DnshClientRequest, DnshAssessmentDraft } from './types';
import { withGrantEndMs } from './utils/addons';
import { computeCompanyVisibleUserIds, computeChecklistVisibleUserIds, resolveTemplateStudioOwnerId } from './utils/accessControl';
import appletConfig from '../firebase-applet-config.json';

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

// Resolves Firebase configuration prioritizing environment variables, falling back to applet config
const firebaseConfig = {
  apiKey: (import.meta as any).env?.VITE_FIREBASE_API_KEY || appletConfig.apiKey || '',
  authDomain: (import.meta as any).env?.VITE_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain || '',
  projectId: (import.meta as any).env?.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId || '',
  storageBucket: (import.meta as any).env?.VITE_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket || '',
  messagingSenderId: (import.meta as any).env?.VITE_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId || '',
  appId: (import.meta as any).env?.VITE_FIREBASE_APP_ID || appletConfig.appId || '',
};

export const firestoreDatabaseId: string = 
  (import.meta as any).env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID || 
  appletConfig.firestoreDatabaseId || 
  '(default)';

// Initialize Firebase App instance
export const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firebase Authentication
export const auth: Auth = getAuth(app);

// Initialize Cloud Firestore (supporting custom databaseId when provided)
export const db: Firestore = firestoreDatabaseId && firestoreDatabaseId !== '(default)'
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);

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

/**
 * Check whether a VAT number is already registered in local state or Firestore registered_vats index.
 * If the VAT belongs to the current user (same UID or same email), it returns isOwnVat: true and exists: false.
 */
export async function checkVatExists(
  vatNumber: string, 
  localUsers?: AppUser[],
  currentUserId?: string,
  currentUserEmail?: string
): Promise<{ exists: boolean; message?: string; isOwnVat?: boolean; existingData?: any }> {
  const { cleanedVat, isValid, error } = validateVatNumber(vatNumber);
  if (!isValid) {
    return { exists: false, message: error };
  }

  const cleanCurrentEmail = (currentUserEmail || '').trim().toLowerCase();
  const isAdminUser = cleanCurrentEmail === 'c.gabriele@gmail.com' || currentUserId === 'user_admin_gabriele';

  // Master Admin is never blocked by duplicate VAT
  if (isAdminUser) {
    return { exists: false, isOwnVat: true };
  }

  // 1. Check in local users state (only consultants, avoid false positive collisions with company VATs)
  if (localUsers && localUsers.length > 0) {
    const duplicate = localUsers.find(u => 
      u.role === 'consulente' &&
      Boolean(u.partitaIva && u.partitaIva.replace(/\s+/g, '').toUpperCase() === cleanedVat)
    );
    if (duplicate) {
      const dupEmail = (duplicate.email || '').trim().toLowerCase();
      const isSame = 
        (currentUserId && duplicate.id === currentUserId) ||
        (cleanCurrentEmail && dupEmail && dupEmail === cleanCurrentEmail);
      if (isSame) {
        return { exists: false, isOwnVat: true, existingData: duplicate };
      }
      return {
        exists: true,
        isOwnVat: false,
        message: `La Partita IVA ${cleanedVat} risulta già registrata nella piattaforma (associata a ${duplicate.name || duplicate.email}).`,
        existingData: duplicate
      };
    }
  }

  // 2. Check in Firestore registered_vats index with strict timeout guard
  try {
    const vatDocRef = doc(db, 'registered_vats', cleanedVat);
    const snap = await Promise.race([
      getDoc(vatDocRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
    ]);
    if (snap && snap.exists()) {
      const vatData = snap.data();
      const vatEmail = (vatData.userEmail || vatData.email || '').trim().toLowerCase();
      const isSame = 
        (currentUserId && (vatData.userId === currentUserId || vatData.uid === currentUserId)) ||
        (cleanCurrentEmail && vatEmail && vatEmail === cleanCurrentEmail);
      
      if (isSame) {
        return { exists: false, isOwnVat: true, existingData: vatData };
      }

      return {
        exists: true,
        isOwnVat: false,
        message: `La Partita IVA ${cleanedVat} risulta già registrata nella piattaforma (associata all'account di ${vatData.userName || vatEmail || 'un altro studio'}).`,
        existingData: vatData
      };
    }
  } catch (err) {
    console.warn('Firestore registered_vats check warning:', err);
  }

  return { exists: false };
}

/**
 * Provisions a real Firebase Auth account (same uid as the Firestore users/{uid} document) for a
 * collaboratore/client created on someone else's behalf, via server.ts's
 * POST /api/auth/provision-managed-account. Without this, an invited collaborator/client can only
 * ever "log in" through the local-array-matching fallback in LoginPage.tsx, which only works from
 * a browser that already has their account cached (e.g. the inviting admin/consultant's own
 * session) — a genuinely fresh session (their own device, or an incognito window) gets "Nessun
 * account trovato". Call this right after writing the new user's Firestore document, passing the
 * SAME id as `uid` so it lines up with how Firestore security rules resolve `request.auth.uid`
 * against `users/{uid}` elsewhere in the app. Best-effort: throws only on a genuine failure the
 * caller should surface (e.g. so credits can be refunded); network/transient issues are still
 * thrown, but the caller decides how to react — this function does not silently swallow errors,
 * unlike most other Firestore sync calls in this file, because an account that never gets
 * provisioned is unable to log in at all, not just unsynced across devices.
 */
export async function provisionManagedAccount(params: {
  uid: string;
  email: string;
  password: string;
  name?: string;
  role?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    const res = await fetch('/api/auth/provision-managed-account', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
      },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data?.error || `Errore HTTP ${res.status}` };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Errore di rete durante la creazione dell\'account.' };
  }
}

/**
 * Da chiamare subito dopo un login riuscito con la password Firebase Auth "vera": invalida
 * un'eventuale password provvisoria pendente per la stessa email, generata da un invito a un
 * profilo diverso (altro consulente) mai utilizzato. Best-effort: un suo fallimento non deve mai
 * bloccare il login già avvenuto.
 */
export async function clearPendingTemporaryPassword(): Promise<void> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    await fetch('/api/auth/clear-temp-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` }
    });
  } catch {
    // Non critico: la password provvisoria, se non usata, scade comunque da sola entro 24h.
  }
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
 * Look up a registered VAT record in Firestore registered_vats index by email or userId
 */
export async function getRegisteredVatByEmailOrUid(
  email?: string | null,
  userId?: string | null
): Promise<{ vatNumber: string; userName?: string; userEmail?: string; userId?: string; registeredAt?: string } | null> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail && !userId) return null;

  try {
    // 1. If cleanEmail is provided, query registered_vats by userEmail or email
    if (cleanEmail) {
      const q = query(
        collection(db, 'registered_vats'),
        where('userEmail', '==', cleanEmail),
        limit(1)
      );
      const snap = await Promise.race([
        getDocs(q),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
      ]);
      if (snap && !snap.empty) {
        const d = snap.docs[0].data();
        if (d && d.vatNumber) {
          return {
            vatNumber: d.vatNumber,
            userName: d.userName,
            userEmail: d.userEmail || d.email,
            userId: d.userId,
            registeredAt: d.registeredAt
          };
        }
      }

      // Fallback query by 'email' field in registered_vats
      try {
        const qEmail = query(
          collection(db, 'registered_vats'),
          where('email', '==', cleanEmail),
          limit(1)
        );
        const snapEmail = await Promise.race([
          getDocs(qEmail),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000))
        ]);
        if (snapEmail && !snapEmail.empty) {
          const d = snapEmail.docs[0].data();
          if (d && d.vatNumber) {
            return {
              vatNumber: d.vatNumber,
              userName: d.userName,
              userEmail: d.userEmail || d.email,
              userId: d.userId,
              registeredAt: d.registeredAt
            };
          }
        }
      } catch (e) {
        // ignore
      }

      // Also check if any existing user doc in 'users' has this email and a partitaIva
      try {
        const qUsers = query(
          collection(db, 'users'),
          where('email', '==', cleanEmail),
          limit(1)
        );
        const snapUsers = await Promise.race([
          getDocs(qUsers),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000))
        ]);
        if (snapUsers && !snapUsers.empty) {
          const u = snapUsers.docs[0].data();
          if (u && u.partitaIva) {
            return {
              vatNumber: u.partitaIva,
              userName: u.name,
              userEmail: u.email,
              userId: u.id,
              registeredAt: u.b2bVerifiedAt || u.createdAt
            };
          }
        }
      } catch (e) {
        // ignore
      }
    }

    // 2. If userId is provided, query registered_vats by userId
    if (userId) {
      const qUser = query(
        collection(db, 'registered_vats'),
        where('userId', '==', userId),
        limit(1)
      );
      const snapUser = await Promise.race([
        getDocs(qUser),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
      ]);
      if (snapUser && !snapUser.empty) {
        const d = snapUser.docs[0].data();
        if (d && d.vatNumber) {
          return {
            vatNumber: d.vatNumber,
            userName: d.userName,
            userEmail: d.userEmail || d.email,
            userId: d.userId,
            registeredAt: d.registeredAt
          };
        }
      }
    }
  } catch (err) {
    console.warn('getRegisteredVatByEmailOrUid warning:', err);
  }
  return null;
}

/**
 * Sign in with email and password using Firebase Authentication
 */
export async function loginWithEmail(email: string, password: string): Promise<FirebaseUser> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

/**
 * Register a new user with email, password, and custom role in Firebase Authentication + Firestore.
 * Self-registration is strictly reserved for 'consulente'.
 */
export async function registerWithEmail(
  email: string, 
  password: string, 
  name: string, 
  partitaIva: string,
  extraData: Partial<AppUser> = {}
): Promise<{ firebaseUser: FirebaseUser; appUser: AppUser }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanedVat = (partitaIva || '').replace(/\s+/g, '').toUpperCase();
  
  let firebaseUser: any = null;

  try {
    const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    firebaseUser = credential.user;
    if (name) {
      try {
        await updateProfile(firebaseUser, { displayName: name });
      } catch (e) {
        console.warn('Update profile displayName warning:', e);
      }
    }
  } catch (authErr: any) {
    console.warn('createUserWithEmailAndPassword notice in registerWithEmail:', authErr?.code, authErr?.message);

    // If the email already exists in Firebase Auth (e.g. from previous tests or pre-provisioned accounts)
    if (authErr?.code === 'auth/email-already-in-use') {
      try {
        const signInCred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        firebaseUser = signInCred.user;
        if (name && !firebaseUser.displayName) {
          updateProfile(firebaseUser, { displayName: name }).catch(() => {});
        }
      } catch (signInErr: any) {
        console.log('SignIn fallback after email-already-in-use:', signInErr?.code);
        // Ensure new user gets their OWN unique UID and NEVER borrows auth.currentUser if that was a different user
        const isSameUser = auth.currentUser?.email?.toLowerCase() === cleanEmail;
        firebaseUser = {
          uid: (isSameUser && auth.currentUser?.uid) ? auth.currentUser.uid : `user_cons_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          email: cleanEmail,
          displayName: name
        };
      }
    } else if (authErr?.code === 'auth/operation-not-allowed') {
      const isSameUser = auth.currentUser?.email?.toLowerCase() === cleanEmail;
      firebaseUser = {
        uid: (isSameUser && auth.currentUser?.uid) ? auth.currentUser.uid : `user_cons_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        email: cleanEmail,
        displayName: name
      };
    } else {
      throw authErr;
    }
  }

  // Create persistent AppUser record in Firestore (always 'consulente')
  const newAppUser: AppUser = {
    id: firebaseUser.uid,
    email: cleanEmail,
    name: name || cleanEmail.split('@')[0],
    role: 'consulente',
    partitaIva: cleanedVat,
    password: password, // Retained in session
    mustChangePassword: false,
    status: 'attivo',
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
    ...extraData
  };

  // Register credentials on server-side password registry so future logins & password verification work seamlessly
  try {
    const idToken = firebaseUser?.getIdToken ? await firebaseUser.getIdToken() : await auth.currentUser?.getIdToken();
    await fetch('/api/auth/register-user', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
      },
      body: JSON.stringify({
        email: cleanEmail,
        password: password,
        name: newAppUser.name,
        role: 'consulente',
        partitaIva: cleanedVat,
        userId: newAppUser.id
      })
    });
  } catch (regApiErr) {
    console.warn('Note registering user credentials on server API:', regApiErr);
  }

  // Save to LocalStorage immediately so client state is immediately populated
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = localStorage.getItem('fa_suite_users_v1');
      const list: AppUser[] = stored ? JSON.parse(stored) : [];
      // Filtra solo per id, MAI per email: la stessa email può avere altre "personas" (un
      // profilo collaboratore o cliente per un altro consulente) che vanno preservate, non
      // cancellate silenziosamente perché ci si è appena registrati come consulente.
      const updatedList = [newAppUser, ...list.filter(u => u.id !== newAppUser.id)];
      localStorage.setItem('fa_suite_users_v1', JSON.stringify(updatedList));
      window.dispatchEvent(new CustomEvent('fa_users_updated', { detail: newAppUser }));
    }
  } catch (lsErr) {
    console.warn('Note saving new user to localStorage:', lsErr);
  }

  // Save to Firestore with timeout guard to prevent UI blocking
  try {
    await Promise.race([
      saveUserToFirestore(newAppUser),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
  } catch (err) {
    console.warn('saveUserToFirestore notice in registerWithEmail:', err);
  }

  // Register in the unique registered_vats registry
  if (cleanedVat) {
    saveRegisteredVatToFirestore(cleanedVat, firebaseUser.uid, cleanEmail, name).catch(e => console.warn(e));
  }

  return { firebaseUser, appUser: newAppUser };
}

/**
 * Register a VAT number into the unique registered_vats index in Firestore
 */
export async function saveRegisteredVatToFirestore(
  vatNumber: string,
  userId: string,
  userEmail: string,
  userName?: string
): Promise<void> {
  const { cleanedVat, isValid } = validateVatNumber(vatNumber);
  if (!isValid || !cleanedVat) return;
  try {
    const vatDocRef = doc(db, 'registered_vats', cleanedVat);
    await Promise.race([
      setDoc(vatDocRef, {
        vatNumber: cleanedVat,
        userId,
        userEmail: (userEmail || '').trim().toLowerCase(),
        userName: userName || '',
        registeredAt: new Date().toISOString(),
        role: 'consulente'
      }, { merge: true }),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
  } catch (e) {
    console.warn('Error saving to registered_vats:', e);
  }
}

/**
 * Match a FirebaseUser to an AppUser (ensuring administrator privileges and ID mapping)
 */
export function resolveAppUserFromFirebaseUser(
  firebaseUser: FirebaseUser, 
  existingUsers: AppUser[]
): AppUser {
  const userEmail = (firebaseUser.email || '').trim().toLowerCase();

  // 1. Try to find existing matching user in local state by exact email or UID
  const existing = existingUsers.find(u => 
    u.id === firebaseUser.uid ||
    u.email.toLowerCase() === userEmail
  );

  const now = new Date().toISOString();

  if (existing) {
    return {
      ...existing,
      email: userEmail || existing.email,
      name: existing.name || firebaseUser.displayName || existing.name,
      role: existing.role || 'consulente',
      mustChangePassword: false,
      lastLoginAt: now,
    };
  }

  // 2. New user profile: default to consulente
  return {
    id: firebaseUser.uid,
    email: userEmail,
    name: firebaseUser.displayName || (userEmail.split('@')[0] || 'Utente'),
    role: 'consulente',
    isB2BVerified: false,
    password: '••••••••',
    mustChangePassword: false,
    status: 'attivo',
    createdAt: now,
    lastLoginAt: now,
  };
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
    // The real password is never persisted to Firestore (broadcast to every authenticated
    // session via subscribeToUsers). The hashed server-side registry is the source of truth
    // for authentication; only a placeholder is stored here for display purposes.
    if (user.password) {
      dataToSave.password = '••••••••';
    } else {
      delete dataToSave.password;
    }
    // Gli add-on non si scrivono dal salvataggio generico del profilo: una copia locale non aggiornata
    // sovrascriverebbe quelli attivati dall'admin e le regole rifiuterebbero la scrittura. Li scrive solo
    // saveUserAddonsToFirestore (admin).
    delete dataToSave.addons;
    await Promise.race([
      setDoc(userRef, dataToSave, { merge: true }),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/** Add-on effettivi dell'utente autenticato, calcolati dal server (null se non raggiungibile). */
export async function fetchMyAddons(): Promise<{ access: Record<string, boolean>; expiries: Record<string, string> } | null> {
  try {
    if (!auth.currentUser) return null;
    const token = await auth.currentUser.getIdToken();
    const res = await fetch('/api/addons/me', { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) return null;
    return { access: data.access, expiries: data.expiries || {} } as any;
  } catch {
    return null;
  }
}

/** Scrive gli add-on di un utente (solo admin: lo impongono le regole Firestore). */
export async function saveUserAddonsToFirestore(userId: string, addons: AppUser['addons']): Promise<void> {
  if (!auth.currentUser) throw new Error('Sessione scaduta: esci e accedi di nuovo.');
  const path = `users/${userId}`;
  try {
    // mergeFields sostituisce l'intera mappa `addons` (con merge:true un add-on tolto resterebbe).
    await setDoc(doc(db, 'users', userId), { addons: stripUndefinedDeep(withGrantEndMs(addons || {})), updatedAt: serverTimestamp() }, { mergeFields: ['addons', 'updatedAt'] });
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
    const userRef = doc(db, 'users', userId);
    const snap = await Promise.race([
      getDoc(userRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
    ]);
    if (snap && snap.exists()) {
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
 * Trova tutti i profili (documenti users/) associati a un'email, anche presso consulenti del
 * tutto scollegati tra loro: la stessa persona può avere un profilo collaboratore/cliente presso
 * più consulenti, oltre a un eventuale account consulente proprio. Le regole Firestore permettono
 * questa query solo per la PROPRIA email autenticata (vedi firestore.rules, match /users/), quindi
 * non espone mai i profili di qualcun altro. Usato dal login per mostrare il selettore di profilo.
 */
export async function getAllPersonasByEmail(email: string): Promise<AppUser[]> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !auth.currentUser) return [];
  const path = 'users';
  try {
    const q = query(collection(db, path), where('email', '==', cleanEmail));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as AppUser);
  } catch (err: any) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

// ----------------------------------------------------------------------------------------------
// PROFILI della stessa persona (stessa email, più documenti users: collaboratore di più consulenti,
// cliente di più aziende, consulente...). Firebase Auth ha un solo account per email, ma ogni profilo
// ha un proprio uid: il server apre una sessione PER IL PROFILO scelto (custom token), così regole
// Firestore e server vedono il profilo giusto. Cambiare profilo = nuova sessione + ricaricamento.
// ----------------------------------------------------------------------------------------------
export interface PersonaSummary {
  id: string;
  name: string;
  email: string;
  role: AppUser['role'];
  status?: string;
  parentConsultantId?: string;
  parentConsultantName?: string;
  assignedCompanyName?: string;
  assignedCompanyVat?: string;
}

/** Tutti i profili della persona autenticata (vuoto se la sessione non c'è o il server non risponde). */
export async function fetchMyPersonas(): Promise<PersonaSummary[]> {
  try {
    if (!auth.currentUser) return [];
    const token = await auth.currentUser.getIdToken();
    const res = await fetch('/api/auth/personas', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    return res.ok && data?.success && Array.isArray(data.personas) ? data.personas as PersonaSummary[] : [];
  } catch {
    return [];
  }
}

const lastPersonaKey = (email: string) => 'agevoly_last_persona_' + (email || '').trim().toLowerCase();
export function rememberLastPersona(email: string, personaId: string): void {
  try { if (email && personaId) localStorage.setItem(lastPersonaKey(email), personaId); } catch { /* storage non disponibile */ }
}
export function getLastPersonaId(email: string): string | null {
  try { return email ? localStorage.getItem(lastPersonaKey(email)) : null; } catch { return null; }
}

/** Apre la sessione Firebase del profilo indicato (deve avere la stessa email dell'utenza autenticata). */
export async function switchToPersona(personaId: string): Promise<void> {
  const token = await requireIdToken();
  const res = await fetch('/api/auth/switch-persona', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ personaId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.customToken) {
    throw new Error(data?.error || 'Impossibile passare a questo profilo.');
  }
  await signInWithCustomToken(auth, data.customToken);
}

/** Dopo il cambio di sessione si riparte da zero: l'app entra da sola con il profilo della nuova sessione. */
export function reloadAsPersona(): void {
  try { sessionStorage.removeItem('fa_manual_logout'); } catch { /* ignora */ }
  // L'app ricorda in locale l'ultimo profilo mostrato e al ricaricamento lo riprende al posto di quello
  // della nuova sessione (restava l'interfaccia del profilo precedente con la sessione dell'altro).
  try { localStorage.removeItem('fa_suite_current_user_v1'); } catch { /* ignora */ }
  window.location.reload();
}

/**
 * Fetch all users from Firestore
 */
export async function getAllUsersFromFirestore(): Promise<AppUser[]> {
  if (!auth.currentUser) {
    return [];
  }
  const path = 'users';
  try {
    const snap = await Promise.race([
      getDocs(collection(db, path)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))
    ]);
    if (snap) {
      return snap.docs.map(d => d.data() as AppUser);
    }
    return [];
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('offline') || err?.code === 'unavailable') {
      console.warn('Firestore offline: recupero elenco utenti fallback su cache locale.');
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

/**
 * Delete a user profile from Firestore
 */
export async function deleteUserFromFirestore(userId: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `users/${userId}`;
  try {
    const userRef = doc(db, 'users', userId);
    await deleteDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Delete a registered VAT record from Firestore
 */
export async function deleteRegisteredVatFromFirestore(vatNumber: string): Promise<void> {
  if (!auth.currentUser || !vatNumber) return;
  const cleaned = vatNumber.replace(/\s+/g, '').toUpperCase();
  try {
    const vatDocRef = doc(db, 'registered_vats', cleaned);
    await deleteDoc(vatDocRef);
  } catch (err) {
    console.warn('Error deleting from registered_vats:', err);
  }
}

/**
 * Listen to real-time users list updates from Firestore
 */
export function subscribeToUsers(callback: (users: AppUser[]) => void, currentUser?: AppUser | null): () => void {
  const path = 'users';

  const onErr = (error: any) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione utenti in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  };

  // Admin (or no user context yet): full directory
  if (!currentUser || currentUser.role === 'admin' || !currentUser.id) {
    const q = collection(db, path);
    return onSnapshot(q, (snapshot) => {
      const usersList: AppUser[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data() as any;
        if (!data._deleted) {
          usersList.push(data as AppUser);
        }
      });
      callback(usersList);
    }, onErr);
  }

  // Non-admin: merge own profile + directly managed users (rule-compliant, no blanket read)
  const uid = currentUser.id;
  const resultMap = new Map<string, AppUser>();
  const emit = () => callback(Array.from(resultMap.values()).filter(u => !(u as any)._deleted));

  const unsubs: Array<() => void> = [
    onSnapshot(doc(db, path, uid), snap => {
      if (snap.exists()) resultMap.set(uid, snap.data() as AppUser);
      else resultMap.delete(uid);
      emit();
    }, onErr)
  ];

  if (currentUser.role === 'consulente') {
    const applySnapshot = (snapshot: any) => {
      snapshot.docChanges().forEach((change: any) => {
        if (change.type === 'removed') resultMap.delete(change.doc.id);
        else resultMap.set(change.doc.id, change.doc.data() as AppUser);
      });
      emit();
    };
    unsubs.push(onSnapshot(query(collection(db, path), where('parentConsultantId', '==', uid)), applySnapshot, onErr));
    unsubs.push(onSnapshot(query(collection(db, path), where('createdByUserId', '==', uid)), applySnapshot, onErr));
  }

  // Collaboratore/client: also resolve their managing consultant's basic profile
  const managerId = (currentUser as any).parentConsultantId || (currentUser as any).createdByUserId;
  if (managerId && managerId !== uid) {
    unsubs.push(onSnapshot(doc(db, path, managerId), snap => {
      if (snap.exists()) resultMap.set(managerId, snap.data() as AppUser);
      emit();
    }, onErr));
  }

  return () => unsubs.forEach(u => u());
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
    await setDoc(compRef, stripUndefinedDeep({
      ...company,
      visibleToUserIds: computeCompanyVisibleUserIds(company, allUsers),
      _deleted: false,
      updatedAt: new Date().toISOString()
    }), { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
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
 * `simestAnalyses` (notazione a punto, merge:true) — mai l'intero oggetto azienda o l'intero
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
    // updateDoc, non setDoc+merge: solo updateDoc interpreta una chiave a notazione puntata
    // ("simestAnalyses.<id>") come percorso annidato e crea le mappe intermedie mancanti.
    // setDoc con {merge:true} tratta quella stessa stringa come nome di campo letterale (con il
    // punto dentro), creando un campo fantasma invece di annidare — bug reale scoperto in
    // produzione, vedi migrazione dei dati già scritti così.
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
 * Salva una singola valutazione DNSH: scrittura mirata via dot-notation sulla sua chiave nella
 * mappa `dnshAssessments` (mai l'intero campo), stesso principio di `saveSimestAnalysisToFirestore`
 * — una stessa azienda può avere più valutazioni salvate in parallelo da utenti diversi senza
 * sovrascriversi a vicenda.
 */
export async function saveDnshAssessmentToFirestore(
  companyId: string,
  assessment: SavedDnshAssessment
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessments.${assessment.id}`]: stripUndefinedDeep(assessment),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Elimina una singola valutazione DNSH (deleteField() sulla sua chiave nella mappa).
 */
export async function deleteDnshAssessmentFromFirestore(
  companyId: string,
  assessmentId: string
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessments.${assessmentId}`]: deleteField(),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Imposta o rilascia (lock = null) il blocco di "in uso" su una singola valutazione DNSH per
 * un'azienda — stesso principio di `setSimestMeasureLock`, ma qui la chiave è l'id della
 * valutazione (non esiste un elenco fisso di "misure": ogni valutazione è un'istanza a sé).
 */
export async function setDnshAssessmentLock(
  companyId: string,
  assessmentId: string,
  lock: CompanyOperationLock | null
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessmentLocks.${assessmentId}`]: lock ?? deleteField(),
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Delega al cliente la compilazione di UNA specifica valutazione DNSH: crea la richiesta
 * (status 'pending'), scrittura mirata via dot-notation come le altre funzioni DNSH sopra —
 * MAI saveCompanyToFirestore (sovrascriverebbe l'intero documento, rischiando di perdere
 * scritture concorrenti su altri progetti DNSH della stessa azienda). visibleToUserIds va
 * ricalcolato e scritto nella stessa chiamata: se il cliente è nuovo per questa azienda, le
 * regole di sicurezza Firestore gli negherebbero altrimenti l'accesso al documento.
 */
export async function saveDnshClientRequestToFirestore(companyId: string, request: DnshClientRequest, visibleToUserIds: string[]): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessmentRequests.${request.id}`]: stripUndefinedDeep(request),
      visibleToUserIds,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Il cliente invia la propria bozza di compilazione: scrive dnshAssessmentDrafts.<id> e porta la
 * richiesta a status 'submitted' nella stessa chiamata (due chiavi puntate distinte, nessuna
 * collisione — vedi la lezione imparata sul bug di migrazione dei dati SIMEST).
 */
export async function saveDnshClientDraftToFirestore(
  companyId: string,
  assessmentId: string,
  draft: DnshAssessmentDraft,
  updatedRequest: DnshClientRequest
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessmentDrafts.${assessmentId}`]: stripUndefinedDeep(draft),
      [`dnshAssessmentRequests.${assessmentId}`]: stripUndefinedDeep(updatedRequest),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Il consulente conferma la valutazione DNSH delegata: porta la richiesta a 'confirmed' ed
 * elimina la bozza (la valutazione ufficiale viene scritta a parte da
 * saveDnshAssessmentToFirestore, stesso schema già usato da handleSaveAssessment).
 */
export async function confirmDnshClientRequestInFirestore(
  companyId: string,
  assessmentId: string,
  confirmedRequest: DnshClientRequest
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessmentRequests.${assessmentId}`]: stripUndefinedDeep(confirmedRequest),
      [`dnshAssessmentDrafts.${assessmentId}`]: deleteField(),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Il consulente annulla una richiesta ancora 'pending'/'submitted': cancella sia la richiesta sia
 * l'eventuale bozza, revocando l'accesso del cliente — visibleToUserIds va ricalcolato DOPO la
 * rimozione (passato già pronto dal chiamante, che lo calcola su company senza questa richiesta)
 * perché il cliente potrebbe non avere più alcun accesso valido a questa azienda.
 */
export async function cancelDnshClientRequestInFirestore(companyId: string, assessmentId: string, visibleToUserIds: string[]): Promise<void> {
  if (!auth.currentUser) return;
  const path = `companies/${companyId}`;
  try {
    const compRef = doc(db, 'companies', companyId);
    await updateDoc(compRef, {
      [`dnshAssessmentRequests.${assessmentId}`]: deleteField(),
      [`dnshAssessmentDrafts.${assessmentId}`]: deleteField(),
      visibleToUserIds,
      updatedAt: new Date().toISOString(),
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
  const q = currentUser && currentUser.role !== 'admin' && currentUser.id
    ? query(collection(db, path), where('visibleToUserIds', 'array-contains', currentUser.id))
    : collection(db, path);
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
 * Save a CreditTransaction audit record to Firestore
 */
export async function saveCreditTransactionToFirestore(transaction: CreditTransaction): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `credit_transactions/${transaction.id}`;
  try {
    const txRef = doc(db, 'credit_transactions', transaction.id);
    await setDoc(txRef, {
      ...stripUndefinedDeep(transaction),
      createdAt: serverTimestamp(),
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Listen to real-time credit transactions list from Firestore
 */
export function subscribeToCreditTransactions(callback: (transactions: CreditTransaction[]) => void): () => void {
  const path = 'credit_transactions';
  const q = collection(db, path);
  return onSnapshot(q, (snapshot) => {
    const list: CreditTransaction[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as CreditTransaction);
    });
    // Sort descending by date
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    callback(list);
  }, (error) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || (error as any)?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione transazioni crediti in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  });
}

/**
 * Fetch all credit transactions from Firestore
 */
export async function getAllCreditTransactionsFromFirestore(): Promise<CreditTransaction[]> {
  if (!auth.currentUser) {
    return [];
  }
  const path = 'credit_transactions';
  try {
    const snap = await getDocs(collection(db, path));
    const list: CreditTransaction[] = snap.docs.map(d => d.data() as CreditTransaction);
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return list;
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('offline') || err?.code === 'unavailable') {
      console.warn('Firestore offline: impossibile recuperare transazioni crediti dal cloud.');
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Fetch credit transactions for one consultant from Firestore, scoped by consultantId so the
 * query is permitted by firestore.rules for a non-admin caller reading their own wallet (unlike
 * an unfiltered collection read, which only admins are allowed). Used to pick up fields written
 * server-side (e.g. an admin-uploaded invoice PDF flag) that the browser's local cache of
 * credit_transactions has no other way of learning about.
 */
export async function getCreditTransactionsForConsultant(consultantId: string): Promise<CreditTransaction[]> {
  if (!auth.currentUser || !consultantId) {
    return [];
  }
  const path = 'credit_transactions';
  try {
    const q = query(collection(db, path), where('consultantId', '==', consultantId));
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as CreditTransaction);
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('offline') || err?.code === 'unavailable') {
      console.warn('Firestore offline: impossibile recuperare le transazioni del consulente dal cloud.');
      return [];
    }
    console.warn('getCreditTransactionsForConsultant warning:', err);
    return [];
  }
}

/**
 * Save credit pricing configuration to Firestore
 */
export async function saveCreditPricingToFirestore(costs: Record<string, number>, adminEmail?: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = 'system_settings/credit_costs';
  try {
    const docRef = doc(db, 'system_settings', 'credit_costs');
    await setDoc(docRef, {
      id: 'credit_costs',
      costs,
      updatedAt: serverTimestamp(),
      updatedBy: adminEmail || auth.currentUser.email || 'admin'
    }, { merge: true });
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('offline') || err?.code === 'unavailable') {
      console.warn('Firestore offline: salvataggio costi crediti differito.');
      return;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Fetch credit pricing configuration from Firestore
 */
export async function getCreditPricingFromFirestore(): Promise<Record<string, number> | null> {
  if (!auth.currentUser) {
    return null;
  }
  const path = 'system_settings/credit_costs';
  try {
    const docRef = doc(db, 'system_settings', 'credit_costs');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data();
      return data?.costs || null;
    }
    return null;
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('offline') || err?.code === 'unavailable') {
      console.warn('Firestore offline: impossibile recuperare configurazione costi crediti dal cloud, utilizzo configurazione locale.');
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

/**
 * Real-time subscription to credit pricing configuration from Firestore
 */
export function subscribeToCreditPricing(callback: (costs: Record<string, number>) => void): () => void {
  const path = 'system_settings/credit_costs';
  const docRef = doc(db, 'system_settings', 'credit_costs');
  return onSnapshot(docRef, (snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.data();
      if (data?.costs && typeof data.costs === 'object') {
        callback(data.costs);
      }
    }
  }, (error) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || error?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione costi crediti in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.GET, path);
  });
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
  if (!currentUser || !currentUser.id || currentUser.role === 'client') {
    callback([]);
    return () => {};
  }

  const onError = (error: any) => {
    const msg = error?.message || String(error);
    if (msg.toLowerCase().includes('offline') || error?.code === 'unavailable') {
      console.warn('Firestore offline: sottoscrizione template check-list in attesa di connessione.');
      return;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  };

  const emit = (maps: Map<string, ChecklistCustomTemplate>[]) => {
    const merged = new Map<string, ChecklistCustomTemplate>();
    maps.forEach(m => m.forEach((t, id) => merged.set(id, t)));
    const list = Array.from(merged.values());
    list.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    callback(list);
  };

  if (currentUser.role === 'admin') {
    return onSnapshot(collection(db, path), (snapshot) => {
      const m = new Map<string, ChecklistCustomTemplate>();
      snapshot.forEach(docSnap => m.set(docSnap.id, docSnap.data() as ChecklistCustomTemplate));
      emit([m]);
    }, onError);
  }

  const queries = [query(collection(db, path), where('createdByUserId', '==', currentUser.id))];
  const studioOwnerId = resolveTemplateStudioOwnerId(currentUser);
  if (studioOwnerId) {
    queries.push(query(collection(db, path), where('studioOwnerId', '==', studioOwnerId)));
  }

  const results = queries.map(() => new Map<string, ChecklistCustomTemplate>());
  const unsubs = queries.map((q, idx) => onSnapshot(q, (snapshot) => {
    const m = new Map<string, ChecklistCustomTemplate>();
    snapshot.forEach(docSnap => m.set(docSnap.id, docSnap.data() as ChecklistCustomTemplate));
    results[idx] = m;
    emit(results);
  }, onError));

  return () => unsubs.forEach(u => u());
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

/**
 * Carica su Firebase Storage il file di un documento di una check-list (bozza, documento
 * definitivo o file firmato .p7m — caricati sia dal consulente/collaboratore sia dal cliente), in
 * checklists/{checklistId}/{itemId}/{timestamp}_{nome}. Nel documento Firestore resta solo il
 * riferimento (storagePath + url), mai il contenuto.
 *
 * Passa dal server (POST /api/checklist/upload-file) invece di scrivere su Storage direttamente
 * dal browser: le regole di Cloud Storage possono verificare l'autorizzazione via Firestore SOLO
 * sul database "(default)" (limite della piattaforma), mentre questo progetto usa un database
 * Firestore con nome proprio — quelle regole non potrebbero mai validare l'appartenenza alla
 * check-list. Il server, con l'Admin SDK, non ha questa restrizione.
 */
export async function uploadChecklistFile(
  checklistId: string,
  itemId: string,
  file: File,
  uploadedBy: string,
  isP7m = false
): Promise<DocumentAttachedFile> {
  if (!auth.currentUser) {
    throw new Error('Sessione scaduta: accedi di nuovo per continuare.');
  }
  const token = await auth.currentUser.getIdToken();
  const type = file.type || (isP7m ? 'application/pkcs7-mime' : 'application/octet-stream');

  const res = await fetch('/api/checklist/upload-file', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'X-Checklist-Id': checklistId,
      'X-Item-Id': itemId,
      'X-File-Name': encodeURIComponent(file.name),
      'X-File-Type': type,
      'X-Is-P7m': isP7m ? 'true' : 'false',
    },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || 'Caricamento del file non riuscito.');
    err.code = data?.code;
    throw err;
  }
  return data.file as DocumentAttachedFile;
}

/**
 * Apre un file di check-list salvato sul Google Drive del consulente: passa dal server (che
 * verifica i permessi) e lo mostra in una nuova scheda. Il file viene scaricato con il token
 * dell'utente, quindi non si può aprire con un semplice link.
 */
export async function openExternalChecklistFile(file: DocumentAttachedFile, checklistId: string): Promise<void> {
  if (!file.externalId) throw new Error('Riferimento al file mancante.');
  const token = await requireIdToken();
  const res = await fetch(`/api/checklist/file?checklistId=${encodeURIComponent(checklistId)}&fileId=${encodeURIComponent(file.externalId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Impossibile aprire il file.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  // Sempre un download col nome del file: aprire il blob in una scheda lo mostrerebbe, ma salvandolo da
  // lì il browser userebbe il nome casuale del blob (un hash, senza estensione per i tipi non
  // visualizzabili come i .p7m) invece del nome del documento.
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Sposta nel cestino del Drive del consulente i file eliminati o sostituiti. Best effort: non
 * blocca mai l'azione dell'utente (se fallisce, il file resta nel Drive e va tolto a mano).
 */
export async function trashChecklistDriveFiles(checklistId: string, files: (DocumentAttachedFile | undefined | null)[]): Promise<void> {
  const cloudFiles = files
    .filter((f): f is DocumentAttachedFile => Boolean(f && f.provider && f.externalId))
    .map(f => ({ provider: f.provider!, externalId: f.externalId! }));
  if (cloudFiles.length === 0) return;
  try {
    const token = await requireIdToken();
    await fetch('/api/checklist/drive-file-trash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ checklistId, files: cloudFiles }),
    });
  } catch (e) {
    console.warn('Eliminazione dal Drive non riuscita:', e);
  }
}

/**
 * Alla creazione di una check-list crea subito la cartella sul Drive del consulente e copia al suo
 * interno i documenti societari già esistenti. Restituisce per ogni documento il nuovo id file.
 * Non blocca mai la creazione: in caso di errore o Drive non attivo restituisce null.
 */
export async function initChecklistDriveFolder(params: {
  checklistId: string;
  checklistName: string;
  companyName?: string;
  companyVat?: string;
  inherited: { itemId: string; provider?: 'google_drive' | 'dropbox'; externalId?: string; storagePath?: string; sourceChecklistId?: string; name?: string }[];
}): Promise<{ active: boolean; provider?: 'google_drive' | 'dropbox'; copies: Record<string, string> } | null> {
  try {
    const token = await requireIdToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch('/api/checklist/drive-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(params),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) return null;
      return { active: Boolean(data.active), provider: data.provider, copies: data.copies || {} };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    console.warn('Preparazione cartella Drive non riuscita:', e);
    return null;
  }
}

export type CloudProviderName = 'google_drive' | 'dropbox';

export interface CloudProviderStatus {
  configured: boolean;
  connected: boolean;
  revoked: boolean;
  accountEmail: string;
  connectedAt: string;
}

export interface StorageConnectionStatus {
  providers: Record<CloudProviderName, CloudProviderStatus>;
  activeProvider: CloudProviderName | null;
  mode: 'cloud' | 'agevoly';
}

// Dopo un ricaricamento (es. il ritorno da Google) la sessione Firebase viene ripristinata in modo
// asincrono: si attende che sia pronta prima di concludere che l'utente non è autenticato.
async function requireIdToken(): Promise<string> {
  try {
    await Promise.race([auth.authStateReady(), new Promise(resolve => setTimeout(resolve, 6000))]);
  } catch { /* si valuta comunque currentUser */ }
  if (!auth.currentUser) {
    throw new Error('Sessione Firebase non attiva: esci e accedi di nuovo con email e password (un accesso di prova senza sessione cloud non può usare questa funzione).');
  }
  return auth.currentUser.getIdToken();
}

async function storageApi(path: string, init?: RequestInit): Promise<any> {
  const token = await requireIdToken();
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Operazione non riuscita.');
  return data;
}

export const getStorageConnection = (): Promise<StorageConnectionStatus> => storageApi('/api/storage/connection');
export const startStorageConnection = async (provider: CloudProviderName): Promise<string> =>
  (await storageApi(`/api/storage/${provider === 'dropbox' ? 'dropbox' : 'google'}/start`, { method: 'POST' })).url;
export const setStorageMode = (mode: 'cloud' | 'agevoly', provider?: CloudProviderName): Promise<unknown> =>
  storageApi('/api/storage/mode', { method: 'POST', body: JSON.stringify({ mode, provider }) });
export const disconnectStorage = (provider: CloudProviderName): Promise<unknown> =>
  storageApi('/api/storage/disconnect', { method: 'POST', body: JSON.stringify({ provider }) });

export async function saveChecklistToFirestore(checklist: CompanyDocumentChecklist, allUsers: AppUser[] = []): Promise<void> {
  if (!auth.currentUser) {
    // Senza sessione non si scrive nulla sul cloud: tacere farebbe credere il fascicolo salvato (resta solo
    // nella copia locale, e caricamenti e cliente non lo trovano). L'errore fa comparire l'avviso al consulente.
    throw new Error('Sessione scaduta: esci e accedi di nuovo per salvare il fascicolo sul cloud.');
  }
  const path = `checklists/${checklist.id}`;
  try {
    const docRef = doc(db, 'checklists', checklist.id);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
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

      // L'ACL si ricalcola dalla lista utenti di CHI SALVA: se in quella lista manca un cliente (utente
      // creato da un altro account, lista non ancora caricata) il suo id verrebbe tolto e la check-list
      // sparirebbe dalla sua vista fino al riallineamento. Gli id già presenti sul server che questa
      // sessione non sa riconoscere si conservano; si scartano solo se in questo salvataggio è stata
      // tolta un'email cliente (revoca), perché allora non si può sapere di chi fosse l'id.
      const normEmail = (e: string) => (e || '').toLowerCase().trim();
      const serverData: any = snap.exists() ? snap.data() : {};
      const serverAcl: string[] = Array.isArray(serverData?.visibleToUserIds) ? serverData.visibleToUserIds : [];
      const localEmails = (finalChecklist.clientEmails || []).map(normEmail);
      const clientRemoved = (Array.isArray(serverData?.clientEmails) ? serverData.clientEmails : []).some((e: string) => !localEmails.includes(normEmail(e)));
      const knownUserIds = new Set(allUsers.map(u => u.id));
      const preservedAcl = clientRemoved ? [] : serverAcl.filter(id => id && !knownUserIds.has(id));
      const visibleToUserIds = Array.from(new Set([...computeChecklistVisibleUserIds(finalChecklist, allUsers), ...preservedAcl]));

      tx.set(docRef, stripUndefinedDeep({
        ...finalChecklist,
        visibleToUserIds,
        _deleted: false,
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

// Chiede al server di aggiungere l'id del cliente all'ACL delle check-list in cui la sua email è
// abilitata ma il suo id manca (vedi /api/checklist/sync-client-access). Best-effort: un errore non
// deve bloccare l'ingresso; le check-list riallineate arrivano da sole tramite subscribeToChecklists.
export async function syncClientChecklistAccess(): Promise<number> {
  if (!auth.currentUser) return 0;
  try {
    const token = await auth.currentUser.getIdToken();
    const res = await fetch('/api/checklist/sync-client-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}',
    });
    const data = await res.json().catch(() => ({}));
    return res.ok && data?.success ? Number(data.added) || 0 : 0;
  } catch {
    return 0;
  }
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
    const docRef = doc(db, 'checklists', checklistId);
    await deleteDoc(docRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Subscribe to real-time updates for checklists stored in Firestore
 */
export function subscribeToChecklists(callback: (checklists: CompanyDocumentChecklist[]) => void, currentUser?: AppUser | null): () => void {
  const path = 'checklists';
  const q = currentUser && currentUser.role !== 'admin' && currentUser.id
    ? query(collection(db, path), where('visibleToUserIds', 'array-contains', currentUser.id))
    : collection(db, path);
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

/**
 * Request password recovery: generates a secure temporary password, updates
 * user record with mustChangePassword flag, and dispatches an email notification.
 */
export async function requestPasswordRecovery(
  email: string,
  appUrl?: string
): Promise<{
  success: boolean;
  message: string;
  isSimulated?: boolean;
  userFound?: boolean;
  note?: string;
}> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Inserisci un indirizzo e-mail valido.');
  }

  const resolvedAppUrl = appUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://agevoly.it');

  const res = await fetch('/api/auth/recover-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: cleanEmail,
      appUrl: resolvedAppUrl,
    }),
  });

  const data = await res.json();

  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Impossibile completare il recupero della password.');
  }

  return {
    success: true,
    message: data.message || `Password temporanea inviata con successo all'indirizzo ${cleanEmail}.`,
    isSimulated: data.isSimulated,
    userFound: data.userFound,
    note: data.note
  };
}



