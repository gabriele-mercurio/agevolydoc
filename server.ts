import express from 'express';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import { createHash } from 'crypto';
import { createServer as createViteServer } from 'vite';
import axios from 'axios';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { initializeApp, cert, getApps, getApp, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getFirestore, Firestore, FieldValue } from 'firebase-admin/firestore';
import { applyClientItemChange } from './src/utils/checklistClientOps';
import { describeItemChanges } from './src/utils/checklistActivity';
import { parseServiceAccountKey } from './src/utils/serviceAccount';
import { canonicalIncentiviUrl, isIncentiviSchedaUrl, parseIncentiviScheda } from './src/utils/incentiviScheda';
import { projectRow } from './src/utils/clientDashboard';
import { clientCompanies } from './src/utils/accessControl';
import { encryptSecret, decryptSecret, signOAuthState, verifyOAuthState, sanitizeDriveName, listDrivePermissions, addDriveReader, removeDrivePermission } from './src/utils/serverGoogleDrive';
import { DROPBOX_REQUIRED_SCOPES, describeCloudError } from './src/utils/serverDropbox';
import {
  getStorageProvider, isStorageProviderName, isPlausibleExternalId, STORAGE_PROVIDER_NAMES, PROVIDER_LABELS, PROVIDER_SLUGS, providerSlug,
  StorageProvider, StorageProviderName, ActiveStorage, FolderRef,
} from './src/utils/serverStorageProviders';

dotenv.config();



// =========================================================================
// FIREBASE ADMIN SDK INITIALIZATION (LAZY INITIALIZATION)
// =========================================================================
let firebaseAdminApp: App | null = null;
// true se FIREBASE_SERVICE_ACCOUNT_KEY è stato letto: senza, il server non può scrivere su Firestore né gestire utenti.
let serviceAccountLoaded = false;

function getFirebaseAdmin(): {
  adminApp: App;
  auth: Auth;
  firestore: Firestore | null;
  databaseId: string;
  hasServiceAccount: boolean;
} | null {
  const dbId = process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    '(default)';

  const hasServiceAccount = Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)
  );

  const getFirestoreInstance = (app: App): Firestore | null => {
    if (!hasServiceAccount) {
      // In container sandbox without dedicated service account credentials, avoid direct gRPC calls that produce NOT_FOUND/PERMISSION_DENIED
      return null;
    }
    try {
      return dbId && dbId !== '(default)'
        ? getFirestore(app, dbId)
        : getFirestore(app);
    } catch {
      return null;
    }
  };

  if (firebaseAdminApp) {
    return {
      adminApp: firebaseAdminApp,
      auth: getAuth(firebaseAdminApp),
      firestore: getFirestoreInstance(firebaseAdminApp),
      databaseId: dbId,
      hasServiceAccount
    };
  }

  try {
    const existingApps = getApps();
    const existing = existingApps.find(a => a.name === 'serverAdmin') || existingApps[0];
    if (existing) {
      firebaseAdminApp = existing;
    } else if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      try {
        const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
        firebaseAdminApp = initializeApp({
          credential: cert(creds),
          projectId: creds.project_id || process.env.FIREBASE_PROJECT_ID
        }, 'serverAdmin');
        serviceAccountLoaded = true;
      } catch (parseErr: any) {
        // Niente dettagli: il messaggio di JSON.parse può contenere un pezzo della chiave.
        console.error('[Firebase Admin] FIREBASE_SERVICE_ACCOUNT_KEY non leggibile: incolla il JSON del service account così com\'è, senza virgolette esterne. Tipo di errore:', parseErr?.name);
      }
    } else if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
      try {
        firebaseAdminApp = initializeApp({
          credential: cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
          }),
          projectId: process.env.FIREBASE_PROJECT_ID
        }, 'serverAdmin');
        serviceAccountLoaded = true;
      } catch (certErr) {
        console.warn('Note initializing Firebase with env cert:', certErr);
      }
    }

    if (!firebaseAdminApp) {
      // Senza credenziali basta il project ID (pubblico) per verificare i token degli utenti.
      const targetProjectId = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.VITE_FIREBASE_PROJECT_ID;
      if (targetProjectId) {
        firebaseAdminApp = initializeApp({
          projectId: targetProjectId
        }, 'serverAdmin');
      } else {
        firebaseAdminApp = initializeApp();
      }
    }

    return {
      adminApp: firebaseAdminApp,
      auth: getAuth(firebaseAdminApp),
      firestore: getFirestoreInstance(firebaseAdminApp),
      databaseId: dbId,
      hasServiceAccount
    };
  } catch (err) {
    console.log('Firebase Admin setup notice:', err);
    return null;
  }
}

/**
 * Firestore (client e Admin SDK) rifiuta l'intera scrittura, non solo il campo incriminato, se un
 * valore letterale `undefined` compare da qualche parte nel payload — a differenza di una chiave
 * semplicemente assente, che con merge:true lascia il campo lato server invariato. Usata come rete
 * di sicurezza sui pochi punti di questo file che costruiscono un oggetto da salvare a partire da
 * variabili locali (non da JSON.parse di una request, che non può mai produrre `undefined`).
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

// Format company names
function formatCompanyName(name: string): string {
  if (!name) return '';
  if (/S\.?R\.?L\.?S/i.test(name) || /SEMPLIFICATA/i.test(name)) {
    const base = name.replace(/S\.?R\.?L\.?S\.?/i, '').replace(/SOCIETA'?\s+A\s+RESPONSABILITA'?\s+LIMITATA\s+SEMPLIFICATA/i, '').replace(/[\s\.\-]+$/, '').trim();
    const formattedBase = base.split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    return `${formattedBase} S.r.l.s.`;
  }
  if (/S\.?R\.?L/i.test(name)) {
    const base = name.replace(/\bS\.?R\.?L\.?\b/i, '').replace(/SOCIETA'?\s+A\s+RESPONSABILITA'?\s+LIMITATA/i, '').replace(/[\s\.\-]+$/, '').trim();
    const formattedBase = base.split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    return `${formattedBase} S.r.l.`;
  }
  if (/S\.?P\.?A/i.test(name)) {
    const base = name.replace(/\bS\.?P\.?A\.?\b/i, '').replace(/SOCIETA'?\s+PER\s+AZIONI/i, '').replace(/[\s\.\-]+$/, '').trim();
    const formattedBase = base.split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    return `${formattedBase} S.p.A.`;
  }
  return name.split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

function deduceLegalForm(name: string): string {
  if (/S\.?r\.?l\.?s/i.test(name) || /semplificata/i.test(name)) return 'Società a Responsabilità Limitata Semplificata (S.r.l.s.)';
  if (/S\.?r\.?l/i.test(name)) return 'Società a Responsabilità Limitata (S.r.l.)';
  if (/S\.?p\.?a/i.test(name) || /per azioni/i.test(name)) return 'Società per Azioni (S.p.A.)';
  if (/S\.?n\.?c/i.test(name)) return 'Società in Nome Collettivo (S.n.c.)';
  if (/S\.?a\.?s/i.test(name)) return 'Società in Accomandita Semplice (S.a.s.)';
  return 'Società a Responsabilità Limitata (S.r.l.)';
}

// Indirizzo VIES italiano, di solito "VIA ROMA 12 \n20121 MILANO MI": via, CAP, comune e sigla
// della provincia. Si legge solo ciò che c'è davvero; ciò che non si riconosce resta vuoto.
function parseViesAddress(address: string) {
  const cleaned = address.replace(/\r/g, '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const m = cleaned.match(/^(.*?)\s*\b(\d{5})\s+(.+?)(?:\s+([A-Z]{2}))?$/);
  return {
    street: m ? m[1].trim() : '',
    postalCode: m ? m[2] : '',
    city: m ? m[3].trim() : '',
    province: m && m[4] ? m[4] : '',
    fullAddress: cleaned
  };
}

const DE_MINIMIS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes results cache

const inFlightRequests = new Map<string, Promise<any>>();

// Interroga VIES per una P.IVA italiana. VIES a volte impiega 4 secondi e più (o risponde che il
// servizio nazionale non è disponibile): un limite troppo stretto faceva dire "Nessuna azienda
// trovata" per aziende esistenti. Fino a 12 secondi per tentativo, con un secondo tentativo.
async function fetchVies(vat: string): Promise<any | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await axios.get(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/IT/vat/${vat}`, { timeout: 12000 });
      const data = res.data;
      // Servizio italiano momentaneamente non disponibile: si riprova.
      if (data && !data.isValid && /UNAVAILABLE|TIMEOUT|BUSY/i.test(String(data.userError || ''))) continue;
      return data || null;
    } catch {
      // rete o timeout: si riprova
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Trust exactly one reverse-proxy hop (typical single-proxy PaaS deployment: Vercel/Render/
  // Railway). This makes Express parse X-Forwarded-For safely (only the hop appended by our
  // own proxy is trusted), instead of blindly accepting a client-supplied header value that
  // anyone could spoof to bypass all IP-based rate limiting below.
  app.set('trust proxy', 1);

  app.use(
    express.json({
      limit: '2mb',
    })
  );

  // =========================================================================
  // SECURITY: IN-MEMORY RATE LIMITING, THROTTLING & HONEYPOT BOT SHIELD
  // =========================================================================
  interface RateLimitBucket {
    timestamps: number[];
    lastRequestTime: number;
  }

  const rateLimitStores = new Map<string, Map<string, RateLimitBucket>>();

  function getClientIp(req: express.Request): string {
    // req.ip is resolved by Express using the 'trust proxy' setting above: only the
    // X-Forwarded-For hop actually appended by our own reverse proxy is honored, so a
    // client can no longer spoof this value to evade rate limiting.
    return req.ip || req.socket?.remoteAddress || '127.0.0.1';
  }

  function createRateLimiter(options: {
    name: string;
    windowMs: number;
    maxRequests: number;
    burstSpacingMs?: number;
    message?: string;
  }) {
    const { name, windowMs, maxRequests, burstSpacingMs = 0, message } = options;
    if (!rateLimitStores.has(name)) {
      rateLimitStores.set(name, new Map());
    }
    const store = rateLimitStores.get(name)!;

    // Periodic cleanup of stale IP buckets
    setInterval(() => {
      const now = Date.now();
      for (const [ip, bucket] of store.entries()) {
        bucket.timestamps = bucket.timestamps.filter(t => now - t < windowMs);
        if (bucket.timestamps.length === 0 && now - bucket.lastRequestTime > windowMs) {
          store.delete(ip);
        }
      }
    }, 5 * 60 * 1000);

    return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = getClientIp(req);
      const now = Date.now();

      let bucket = store.get(ip);
      if (!bucket) {
        bucket = { timestamps: [], lastRequestTime: 0 };
        store.set(ip, bucket);
      }

      // Filter out timestamps older than current window
      bucket.timestamps = bucket.timestamps.filter(t => now - t < windowMs);

      // Burst throttling (inter-request spacing)
      if (burstSpacingMs > 0 && bucket.lastRequestTime > 0) {
        const elapsed = now - bucket.lastRequestTime;
        if (elapsed < burstSpacingMs) {
          const waitMs = burstSpacingMs - elapsed;
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }
      }

      bucket.lastRequestTime = Date.now();

      // Check quota limit
      if (bucket.timestamps.length >= maxRequests) {
        const oldest = bucket.timestamps[0] || now;
        const resetTime = Math.ceil((oldest + windowMs - now) / 1000);
        const retryAfter = Math.max(1, resetTime);

        res.setHeader('X-RateLimit-Limit', maxRequests);
        res.setHeader('X-RateLimit-Remaining', 0);
        res.setHeader('X-RateLimit-Reset', Math.ceil((oldest + windowMs) / 1000));
        res.setHeader('Retry-After', retryAfter);

        return res.status(429).json({
          success: false,
          error: 'Too Many Requests',
          message: message || `Frequenza richieste troppo elevata. Riprova tra ${retryAfter} secondi.`,
          retryAfter
        });
      }

      // Record request
      bucket.timestamps.push(now);

      res.setHeader('X-RateLimit-Limit', maxRequests);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - bucket.timestamps.length));
      res.setHeader('X-RateLimit-Reset', Math.ceil((now + windowMs) / 1000));

      next();
    };
  }

  // 1. Honeypot Bot Trap Inspector
  app.use((req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT') {
      const body = req.body || {};
      const hpFields = ['auth_user_hp_check', 'reg_agency_sec_code', 'hp_check', 'security_hp_field'];
      for (const field of hpFields) {
        if (body[field] && typeof body[field] === 'string' && body[field].trim().length > 0) {
          console.warn(`[Honeypot Shield] Bot blocked: trap field "${field}" filled by ${getClientIp(req)}`);
          return res.status(403).json({
            success: false,
            error: 'Forbidden: Bot Detected',
            message: 'Rilevata attività automatizzata anomala tramite Honeypot. Richiesta respinta.'
          });
        }
      }
    }
    next();
  });

  // 2. Heavy API Throttler and Rate Limiter (RNA, Lookup, De Minimis, Simest Rate)
  const heavyApiThrottler = createRateLimiter({
    name: 'heavy_apis',
    windowMs: 60 * 1000,
    maxRequests: 50,
    burstSpacingMs: 150,
    message: 'Frequenza richieste verso i Registri Aiuti ed Enti elevata. Attendi qualche secondo prima di rieseguire la ricerca.'
  });
  app.use('/api/lookup-company', heavyApiThrottler);
  // 3. User & Auth Endpoints Rate Limiter (Brute-force protection on creation/mutations)
  const authCreationLimiter = createRateLimiter({
    name: 'auth_protection',
    windowMs: 5 * 60 * 1000,
    maxRequests: 60,
    message: 'Troppe creazioni di account in poco tempo da questo indirizzo. Riprova tra qualche minuto.'
  });
  app.use('/api/users', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT') {
      return authCreationLimiter(req, res, next);
    }
    next();
  });

  // 4. General Global API Rate Limiter
  const generalApiLimiter = createRateLimiter({
    name: 'general_api',
    windowMs: 60 * 1000,
    maxRequests: 200,
    message: 'Limite complessivo richieste API per minuto superato.'
  });
  app.use('/api', generalApiLimiter);

  // Security Status & Diagnostics Endpoint
  app.get('/api/security/status', (req, res) => {
    const ip = getClientIp(req);
    res.json({
      success: true,
      ip,
      honeypotProtection: 'active',
      rateLimiting: {
        generalApi: { maxRequestsPerMinute: 200 },
        heavyApiThrottler: { maxRequestsPerMinute: 50, burstSpacingMs: 150 },
        authCreationLimiter: { maxRequestsPer5Min: 20 }
      },
      status: 'operational',
      timestamp: new Date().toISOString()
    });
  });

  // API Health Check
  app.get('/api/health', (req, res) => {
    // firestoreAdmin: se il server può scrivere su Firestore con le proprie credenziali (serve alle
    // operazioni che devono essere validate lato server, es. i caricamenti dei clienti sulle check-list).
    const fb = getFirebaseAdmin();
    res.json({
      status: 'ok',
      firestoreAdmin: Boolean(fb?.firestore),
      // Credenziali del service account lette davvero (senza, falliscono gestione utenti e caricamenti dei clienti).
      serviceAccount: serviceAccountLoaded,
      timestamp: new Date().toISOString(),
    });
  });

  // =========================================================================
  // FIREBASE CLIENT CONFIGURATION ENDPOINT
  // =========================================================================
  app.get('/api/firebase/config', (req, res) => {
    res.json({
      apiKey: process.env.VITE_FIREBASE_API_KEY || '',
      authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || '',
      projectId: process.env.VITE_FIREBASE_PROJECT_ID || '',
      storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || '',
      messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: process.env.VITE_FIREBASE_APP_ID || '',
      firestoreDatabaseId: process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)'
    });
  });

  // =========================================================================
  // FIREBASE AUTHENTICATION MIDDLEWARE
  // =========================================================================
  const authenticateFirebaseUser = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Autorizzazione richiesta: Bearer token mancante' });
    }

    const token = authHeader.split('Bearer ')[1].trim();
    const fb = getFirebaseAdmin();
    if (!fb) {
      // Without the Admin SDK there is no way to cryptographically verify the token,
      // so it must never be treated as authenticated (fail closed, not open).
      return res.status(503).json({ error: 'Servizio di autenticazione non disponibile sul server.' });
    }

    try {
      const decoded = await fb.auth.verifyIdToken(token);
      (req as any).user = decoded;
      next();
    } catch (err: any) {
      console.warn('Firebase token verification failed:', err.message);
      return res.status(401).json({ error: 'Sessione non valida o scaduta', details: err.message });
    }
  };

  // =========================================================================
  // RUOLI E PROFILI UTENTE
  // =========================================================================
  // Il ruolo di ogni utente è il campo `role` del profilo users/{uid}: lo scrivono solo queste
  // route (Admin SDK) o un amministratore, ed è lo stesso campo letto da firestore.rules.
  // Il primo amministratore si crea con `npm run create-admin` (scripts/create-admin.ts).
  type UserRole = 'admin' | 'consulente' | 'collaboratore' | 'client';
  const USER_ROLES: UserRole[] = ['admin', 'consulente', 'collaboratore', 'client'];

  async function getActiveProfile(uid: string): Promise<any | null> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !uid) return null;
    try {
      const snap = await fb.firestore.collection('users').doc(uid).get();
      const data = snap.exists ? snap.data() : null;
      if (!data || data.status === 'sospeso') return null;
      return data;
    } catch {
      return null;
    }
  }

  async function isAdminRequest(decoded: any): Promise<boolean> {
    const profile = await getActiveProfile(decoded?.uid);
    return profile?.role === 'admin';
  }

  // Richiede una sessione Firebase valida e un profilo attivo con uno dei ruoli indicati.
  // Il profilo viene esposto in (req as any).profile per le route successive.
  const requireRole = (...roles: UserRole[]) =>
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const user = (req as any).user;
      if (!user) {
        return res.status(401).json({ success: false, error: 'Autorizzazione richiesta.' });
      }
      const profile = await getActiveProfile(user.uid);
      if (!profile || !roles.includes(profile.role)) {
        return res.status(403).json({ success: false, error: 'Operazione non consentita per il tuo ruolo.' });
      }
      (req as any).profile = profile;
      next();
    };

  // Stessa logica delle regole Firestore su companies: l'admin vede tutto, consulenti, tecnici e
  // clienti solo i documenti in cui compaiono in visibleToUserIds.
  async function canAccessCompanyDoc(uid: string, data: any): Promise<boolean> {
    const profile = await getActiveProfile(uid);
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    return Array.isArray(data?.visibleToUserIds) && data.visibleToUserIds.includes(uid);
  }

  const requireAdmin = requireRole('admin');
  const requireStaff = requireRole('admin', 'consulente', 'collaboratore');
  const requireActiveUser = requireRole('admin', 'consulente', 'collaboratore', 'client');

  // Stessa regola di creatableRoles() in src/utils/accessControl.ts.
  function canCreateRole(creatorRole: UserRole, targetRole: UserRole): boolean {
    if (creatorRole === 'admin') return true;
    if (creatorRole === 'consulente') return targetRole === 'client';
    if (creatorRole === 'collaboratore') return targetRole === 'client';
    return false;
  }

  // Link per impostare la password (lo stesso meccanismo di "password dimenticata" di Firebase):
  // l'utente sceglie la propria password, nessuna password provvisoria viene generata o inviata.
  async function sendAccessLink(options: {
    email: string;
    name: string;
    invitedBy: string;
    context?: string;
  }, send = true): Promise<{ emailSent: boolean; accessLink: string }> {
    const fb = getFirebaseAdmin();
    if (!fb) throw new Error('Firebase Admin non configurato sul server.');
    const appUrl = (process.env.APP_URL || '').trim();
    const accessLink = await fb.auth.generatePasswordResetLink(
      options.email,
      appUrl ? { url: appUrl } : undefined
    );

    const safeName = escapeHtmlForEmail(options.name);
    const safeInviter = escapeHtmlForEmail(options.invitedBy);
    const safeContext = options.context ? escapeHtmlForEmail(options.context) : '';
    const subject = 'AgevolyDoc - Il tuo accesso';
    const text =
      `Ciao ${options.name},\n\n${options.invitedBy} ti ha dato accesso a AgevolyDoc` +
      (options.context ? ` (${options.context})` : '') +
      `.\n\nImposta la tua password da questo link:\n${accessLink}\n\n` +
      `Poi accedi con il tuo indirizzo email ${options.email}` + (appUrl ? ` su ${appUrl}` : '') + '.';
    const html =
      `<p>Ciao ${safeName},</p>` +
      `<p>${safeInviter} ti ha dato accesso a AgevolyDoc${safeContext ? ` (${safeContext})` : ''}.</p>` +
      `<p><a href="${accessLink}">Imposta la tua password</a></p>` +
      `<p>Poi accedi con il tuo indirizzo email <strong>${escapeHtmlForEmail(options.email)}</strong>` +
      (appUrl ? ` su <a href="${appUrl}">${escapeHtmlForEmail(appUrl)}</a>` : '') + '.</p>';

    if (!send) return { emailSent: false, accessLink };
    const result = await dispatchEmail({ to: options.email, subject, text, html });
    return { emailSent: result.success && !result.isSimulated, accessLink };
  }

  // Profilo dell'utente autenticato. Nessun profilo = account non abilitato (nessun ruolo di default).
  app.get('/api/auth/me', authenticateFirebaseUser, async (req, res) => {
    const user = (req as any).user;
    const profile = await getActiveProfile(user.uid);
    res.json({
      authenticated: true,
      uid: user.uid,
      email: user.email,
      enabled: Boolean(profile),
      role: profile?.role || null,
      profile,
    });
  });

  // =========================================================================
  // GESTIONE UTENTI (FIREBASE AUTH + PROFILO FIRESTORE)
  // =========================================================================
  app.post('/api/users/create', authenticateFirebaseUser, requireStaff, async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) {
      return res.status(503).json({ success: false, error: 'Firebase Admin non configurato sul server.' });
    }
    const creator = (req as any).profile;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim() || email.split('@')[0];
    const role = String(req.body?.role || '') as UserRole;
    const assignedCompanyVat = req.body?.assignedCompanyVat ? String(req.body.assignedCompanyVat).trim() : undefined;
    const assignedCompanyName = req.body?.assignedCompanyName ? String(req.body.assignedCompanyName).trim() : undefined;
    const inviteContext = req.body?.inviteContext ? String(req.body.inviteContext).slice(0, 200) : undefined;
    const assignedChecklistIds: string[] = Array.isArray(req.body?.assignedChecklistIds)
      ? req.body.assignedChecklistIds.filter((id: unknown) => typeof id === 'string' && id).slice(0, 50)
      : [];
    const shouldSendEmail = req.body?.sendEmail !== false;
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
    const isEmployee = typeof req.body?.isEmployee === 'boolean' ? req.body.isEmployee : undefined;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Indirizzo email non valido.' });
    }
    if (!USER_ROLES.includes(role)) {
      return res.status(400).json({ success: false, error: 'Ruolo non valido.' });
    }
    if (!canCreateRole(creator.role, role)) {
      return res.status(403).json({ success: false, error: 'Non puoi creare utenti con questo ruolo.' });
    }
    // Un cliente nasce sempre da un'azienda (calcoli, progetti, Dati anagrafici), mai da solo.
    if (role === 'client' && !assignedCompanyVat) {
      return res.status(400).json({ success: false, error: 'Un cliente si invita da un\'azienda: calcoli, progetti o Dati anagrafici.' });
    }

    // Consulenti e tecnici collegano un cliente solo ad aziende a cui hanno accesso.
    if (assignedCompanyVat && creator.role !== 'admin') {
      const vat = assignedCompanyVat.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const creatorUid = (req as any).user.uid;
      try {
        const snap = await fb.firestore.collection('companies').where('vatNumber', 'in', [vat, `IT${vat}`]).get();
        let allowed = false;
        for (const d of snap.docs) {
          if (d.data()?._deleted) continue;
          if (await canAccessCompanyDoc(creatorUid, d.data())) { allowed = true; break; }
        }
        if (!allowed) {
          return res.status(403).json({ success: false, error: 'Non hai accesso all\'azienda indicata.' });
        }
      } catch (err: any) {
        console.error('[Utenti] Verifica azienda non riuscita:', err?.code, err?.message || err);
        return res.status(500).json({ success: false, error: 'Verifica dell\'azienda non riuscita.' });
      }
    }

    try {
      // Una email = un account. Un cliente già esistente viene riutilizzato (es. invitato a una
      // seconda check-list); qualunque altro caso di email già in uso è un errore.
      let existingAuthUser: any = null;
      try {
        existingAuthUser = await fb.auth.getUserByEmail(email);
      } catch (e: any) {
        if (e?.code !== 'auth/user-not-found') throw e;
      }
      if (existingAuthUser) {
        const existingSnap = await fb.firestore.collection('users').doc(existingAuthUser.uid).get();
        const existingProfile = existingSnap.exists ? existingSnap.data() : null;
        if (role === 'client' && existingProfile?.role === 'client') {
          // Cliente già registrato: nessun nuovo link, solo un avviso della nuova richiesta. Se l'invito è
          // per un'altra azienda, la si aggiunge alle sue (all'accesso sceglierà quale).
          let profileOut = existingProfile;
          let companyAdded = false;
          if (assignedCompanyVat) {
            const current = clientCompanies(existingProfile as any);
            const vat = assignedCompanyVat.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
            if (!current.some(c => c.vat === vat)) {
              const assignedCompanies = [...current, { vat, name: assignedCompanyName || vat }];
              await existingSnap.ref.update({ assignedCompanies, updatedAt: new Date().toISOString() });
              profileOut = { ...existingProfile, assignedCompanies };
              companyAdded = true;
            }
          }
          let emailSent = false;
          if (shouldSendEmail) {
            const appUrl = (process.env.APP_URL || '').trim();
            const inviter = creator.name || 'AgevolyDoc';
            const result = await dispatchEmail({
              to: email,
              subject: 'AgevolyDoc - Nuova richiesta',
              text: `${inviter} ti ha inviato una nuova richiesta su AgevolyDoc` +
                (inviteContext ? ` (${inviteContext})` : '') + '.' +
                (appUrl ? `\n\nAccedi con il tuo account: ${appUrl}` : ''),
              html: `<p>${escapeHtmlForEmail(inviter)} ti ha inviato una nuova richiesta su AgevolyDoc` +
                (inviteContext ? ` (${escapeHtmlForEmail(inviteContext)})` : '') + '.</p>' +
                (appUrl ? `<p><a href="${appUrl}">Accedi con il tuo account</a></p>` : ''),
            });
            emailSent = result.success && !result.isSimulated;
          }
          return res.json({ success: true, existing: true, companyAdded, emailSent, user: profileOut });
        }
        return res.status(409).json({ success: false, error: 'Esiste già un account con questo indirizzo email.' });
      }

      const authUser = await fb.auth.createUser({ email, displayName: name, emailVerified: false });
      const now = new Date().toISOString();
      const profile: Record<string, any> = {
        id: authUser.uid,
        email,
        name,
        role,
        status: 'attivo',
        createdAt: now,
        updatedAt: now,
        createdByUserId: creator.id,
      };
      if (phone) profile.phone = phone;
      if (role !== 'client' && isEmployee !== undefined) profile.isEmployee = isEmployee;
      if (role === 'client') {
        if (assignedCompanyVat) profile.assignedCompanyVat = assignedCompanyVat;
        if (assignedCompanyName) profile.assignedCompanyName = assignedCompanyName;
        if (assignedCompanyVat) {
          profile.assignedCompanies = [{
            vat: assignedCompanyVat.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, ''),
            name: assignedCompanyName || assignedCompanyVat,
          }];
        }
        profile.assignedChecklistIds = assignedChecklistIds;
      }
      await fb.firestore.collection('users').doc(authUser.uid).set(profile);

      let emailSent = false;
      let accessLink: string | undefined;
      try {
        const sent = await sendAccessLink({ email, name, invitedBy: creator.name || 'AgevolyDoc', context: inviteContext }, shouldSendEmail);
        emailSent = sent.emailSent;
        // Il link torna a chi ha creato l'utente solo se l'email non è partita, per inoltrarlo a mano.
        if (!emailSent) accessLink = sent.accessLink;
      } catch (linkErr: any) {
        console.warn('[Utenti] Link di accesso non generato:', linkErr?.message || linkErr);
      }

      return res.json({ success: true, existing: false, emailSent, accessLink, user: profile });
    } catch (err: any) {
      console.error('[Utenti] Creazione utente non riuscita:', err?.message || err);
      return res.status(500).json({ success: false, error: 'Creazione dell\'utente non riuscita.' });
    }
  });

  // Nuovo invio del link per impostare la password: admin per chiunque, consulente per tecnici e
  // clienti, tecnico per i clienti.
  app.post('/api/users/access-link', authenticateFirebaseUser, requireStaff, async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) {
      return res.status(503).json({ success: false, error: 'Firebase Admin non configurato sul server.' });
    }
    const requester = (req as any).profile;
    const userId = String(req.body?.userId || '');
    try {
      const snap = await fb.firestore.collection('users').doc(userId).get();
      const target = snap.exists ? snap.data() : null;
      if (!target) {
        return res.status(404).json({ success: false, error: 'Utente non trovato.' });
      }
      if (!canCreateRole(requester.role, target.role)) {
        return res.status(403).json({ success: false, error: 'Non puoi gestire l\'accesso di questo utente.' });
      }
      // send: false = "Copia link di accesso": il link non parte per email, lo inoltra chi lo chiede.
      const send = req.body?.send !== false;
      const sent = await sendAccessLink({ email: target.email, name: target.name || target.email, invitedBy: requester.name || 'AgevolyDoc' }, send);
      return res.json({ success: true, emailSent: sent.emailSent, accessLink: sent.emailSent ? undefined : sent.accessLink });
    } catch (err: any) {
      console.error('[Utenti] Invio link di accesso non riuscito:', err?.message || err);
      return res.status(500).json({ success: false, error: 'Invio del link di accesso non riuscito.' });
    }
  });

  // Eliminazione definitiva di account di accesso e profilo (solo admin, mai sé stesso).
  // Dashboard Cliente per un utente cliente: i progetti della SUA azienda (P.IVA del profilo), solo
  // stati e importi (utils/clientDashboard), mai documenti, fasi o assegnazioni. Il cliente non legge
  // i progetti da Firestore: li prepara il server, che ne verifica l'appartenenza.
  app.post('/api/client/dashboard', authenticateFirebaseUser, requireRole('client'), async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) return res.status(503).json({ success: false, error: 'Firebase Admin non configurato sul server.' });
    const profile = (req as any).profile;
    const companies = clientCompanies(profile);
    const requested = String(req.body?.vat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (requested && !companies.some(c => c.vat === requested)) {
      return res.status(403).json({ success: false, error: 'Questa azienda non è tra le tue.' });
    }
    const chosen = companies.find(c => c.vat === requested) || companies[0];
    const vat = chosen?.vat || '';
    if (vat.length < 8) return res.json({ success: true, companyName: chosen?.name || '', projects: [] });
    try {
      const snap = await fb.firestore.collection('projects').where('companyVat', 'in', [vat, `IT${vat}`]).get();
      const projects = snap.docs.map(d => d.data()).filter(p => !p._deleted).map(p => projectRow(p as any));
      const companyName = chosen?.name || (snap.docs[0]?.data()?.companyName) || '';
      return res.json({ success: true, companyName, companyVat: vat, projects });
    } catch (err: any) {
      console.error('[Dashboard] Lettura dei progetti del cliente non riuscita:', err?.code, err?.message);
      return res.status(500).json({ success: false, error: 'Lettura della dashboard non riuscita.' });
    }
  });

  // Bandi: legge una scheda del catalogo di Incentivi Italia e ne restituisce i dati (utils/incentiviScheda).
  // Solo indirizzi del catalogo di incentivitalia.gov.it: il server non scarica pagine arbitrarie.
  app.post('/api/bandi/scheda', authenticateFirebaseUser, requireRole('admin', 'consulente'), async (req, res) => {
    const raw = String(req.body?.url || '').trim();
    if (!isIncentiviSchedaUrl(raw)) {
      return res.status(400).json({ success: false, error: "Incolla l'indirizzo di una scheda di Incentivi Italia (https://www.incentivitalia.gov.it/incentivo/...). Il vecchio sito incentivi.gov.it non è più in uso." });
    }
    // Sempre https://www.incentivitalia.gov.it/incentivo/<numero>, senza parametri né barra finale.
    const url = canonicalIncentiviUrl(raw);
    try {
      const response = await axios.get<string>(url, {
        timeout: 20000,
        maxContentLength: 5 * 1024 * 1024,
        maxRedirects: 0,
        responseType: 'text',
        headers: { 'User-Agent': 'Mozilla/5.0 (AgevolyDoc)', Accept: 'text/html' },
        validateStatus: s => s === 200,
      });
      const scheda = parseIncentiviScheda(response.data);
      if (!scheda.title || (!scheda.openingDate && !scheda.supportForm)) {
        return res.status(422).json({ success: false, error: 'La pagina non sembra una scheda di incentivo: controlla il link.' });
      }
      return res.json({ success: true, scheda, url });
    } catch (err: any) {
      const status = err?.response?.status;
      console.error('[Bandi] Lettura scheda non riuscita:', status || err?.code, err?.message);
      return res.status(502).json({
        success: false,
        error: status === 404 || status === 403
          ? 'Scheda non trovata o non pubblica su Incentivi Italia: controlla il link.'
          : 'Incentivi Italia non risponde: riprova tra poco.',
      });
    }
  });

  // Il consulente vede solo le proprie aziende: prima di inserirne una, verifica che la P.IVA non sia
  // già in AgevolyDoc (altrimenti nascerebbe un doppione). Risponde solo sì/no, senza dati dell'azienda.
  app.post('/api/companies/vat-exists', authenticateFirebaseUser, requireRole('admin', 'consulente', 'collaboratore'), async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) {
      return res.status(503).json({ success: false, error: 'Firebase Admin non configurato sul server.' });
    }
    const vat = String(req.body?.vat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (vat.length < 8) return res.status(400).json({ success: false, error: 'Partita IVA o codice fiscale non valido.' });
    try {
      const snap = await fb.firestore.collection('companies').where('vatNumber', 'in', [vat, `IT${vat}`]).get();
      const exists = snap.docs.some(d => !d.data()?._deleted);
      return res.json({ success: true, exists });
    } catch (err: any) {
      console.error('[Aziende] Verifica P.IVA non riuscita:', err?.code, err?.message || err);
      return res.status(500).json({ success: false, error: 'Verifica della partita IVA non riuscita.' });
    }
  });

  app.post('/api/users/delete', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) {
      return res.status(503).json({ success: false, error: 'Firebase Admin non configurato sul server.' });
    }
    const requester = (req as any).user;
    const userId = String(req.body?.userId || '');
    if (!userId || userId === requester.uid) {
      return res.status(400).json({ success: false, error: 'Non puoi eliminare il tuo stesso account.' });
    }
    try {
      try {
        await fb.auth.deleteUser(userId);
      } catch (e: any) {
        if (e?.code !== 'auth/user-not-found') throw e;
      }
      await fb.firestore.collection('users').doc(userId).delete();
      return res.json({ success: true });
    } catch (err: any) {
      console.error('[Utenti] Eliminazione utente non riuscita:', err?.code, err?.message || err);
      return res.status(500).json({ success: false, error: `Eliminazione dell'utente non riuscita${err?.code ? ` (${err.code})` : ''}.` });
    }
  });

  // =========================================================================
  // ENDPOINT: /api/ateco/search
  // =========================================================================
  app.get('/api/ateco/search', authenticateFirebaseUser, requireActiveUser, (req, res) => {
    const q = (req.query.q as string || '').toLowerCase().trim();
    // Return sample matches from internal inference
    const matches = [
      { code: '25.62.00', description: 'Lavori di meccanica generale, tornitura, fresatura e lavorazione metalli di precisione', sector: 'C - Manifattura' },
      { code: '25.11.00', description: 'Fabbricazione di strutture metalliche e parti di strutture', sector: 'C - Manifattura' },
      { code: '18.12.00', description: 'Altra stampa (stampa tipografica, serigrafica, digitale e promozionale)', sector: 'C - Manifattura' },
      { code: '41.20.00', description: 'Costruzione di edifici residenziali e non residenziali', sector: 'F - Costruzioni' },
      { code: '43.21.01', description: 'Installazione di impianti elettrici, fotovoltaici e speciali in edifici', sector: 'F - Costruzioni' },
      { code: '62.01.00', description: 'Produzione di software, consulenza informatica e attività connesse', sector: 'J - Software e IT' },
      { code: '70.22.09', description: 'Altre attività di consulenza imprenditoriale e gestionale', sector: 'M - Servizi Professionali' },
      { code: '49.41.00', description: 'Trasporto di merci su strada e servizi logistici per conto terzi', sector: 'H - Trasporti' },
      { code: '56.10.11', description: 'Ristorazione con somministrazione (Ristoranti, trattorie e pizzerie)', sector: 'I - Ristorazione' },
      { code: '01.11.00', description: 'Coltivazione di cereali, legumi e colture agricole primarie', sector: 'A - Agricoltura' }
    ];
    if (!q) {
      return res.json({ success: true, count: matches.length, data: matches });
    }
    const filtered = matches.filter(m =>
      m.code.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q) ||
      m.sector.toLowerCase().includes(q)
    );
    res.json({ success: true, count: filtered.length, data: filtered });
  });


  // =========================================================================
  // ENDPOINT: /api/lookup-company
  // Denominazione e sede di un'azienda dalla partita IVA (registro VIES dell'Unione Europea). Se la
  // partita IVA non si trova risponde "non trovata": l'ATECO non viene mai ipotizzato.
  // =========================================================================
  app.post('/api/lookup-company', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    try {
      const rawInput = (req.body?.fiscalCode || req.body?.vatNumber || req.body?.query || req.query?.cf || '').toString();
      const cleanInput = rawInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/, '');

      if (!cleanInput || cleanInput.length < 3) {
        return res.status(400).json({
          error: 'Inserisci una Partita IVA (11 cifre) o un Codice Fiscale (almeno 3 caratteri).'
        });
      }

      if (cleanInput.length === 11 && /^\d+$/.test(cleanInput)) {
        try {
          const vies = await fetchVies(cleanInput);
          if (vies && vies.isValid && vies.name && vies.name !== '---') {
            const formattedName = formatCompanyName(vies.name);
            const { city, province } = parseViesAddress(vies.address || '');
            return res.json({
              success: true,
              company: {
                companyName: formattedName || vies.name,
                vatNumber: cleanInput,
                atecoCode: '',
                atecoDescription: 'Non trovato',
                city,
                province,
                legalForm: deduceLegalForm(vies.name),
                source: 'Agenzia delle Entrate & Registro VIES UE'
              },
              source: 'VIES UE / Agenzia Entrate'
            });
          }
        } catch {
          // errori di rete o del servizio VIES: si risponde "non trovata"
        }
      }

      return res.json({
        success: false,
        notFound: true,
        message: 'Nessuna azienda trovata'
      });

    } catch (err: any) {
      console.error('Lookup endpoint error:', err);
      res.status(500).json({ success: false, notFound: true, error: 'Errore durante la ricerca anagrafica aziendale' });
    }
  });

  // =========================================================================
  // ENDPOINTS: EMAIL DISPATCH SERVICE
  // =========================================================================

  // Helper function to resolve active SMTP configuration with auto-recovery
  function getSmtpConfig() {
    const rawPass = (process.env.SMTP_PASS || '').trim().replace(/^['"]|['"]$/g, '');
    let user = (process.env.SMTP_USER || '').trim().replace(/^['"]|['"]$/g, '');

    // Auto-correct common typo 'nopreply' to 'noreply'
    if (user.toLowerCase().includes('nopreply')) {
      user = user.replace(/nopreply/gi, 'noreply');
    }

    let host = (process.env.SMTP_HOST || '').trim().replace(/^['"]|['"]$/g, '');
    // If host is Aruba PEC server but user is not a .pec. address, route to standard Aruba SMTP
    if (host.toLowerCase().includes('smtps.pec.aruba.it') && !user.toLowerCase().includes('.pec.')) {
      host = 'smtps.aruba.it';
    }

    const port = Number(process.env.SMTP_PORT || 465);
    const secure = port === 465 || (process.env.SMTP_SECURE ?? 'true') === 'true';
    const senderEmail = user;
    const from = (process.env.SMTP_FROM || '').trim() || `"AgevolyDoc" <${senderEmail}>`;

    return {
      host,
      port,
      secure,
      user,
      pass: rawPass,
      from,
      senderEmail,
      isConfigured: Boolean(rawPass && user && host)
    };
  }

  function createSmtpTransporter() {
    const cfg = getSmtpConfig();
    if (!cfg.isConfigured) return null;

    return {
      transporter: nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
        tls: {
          rejectUnauthorized: false
        }
      }),
      cfg
    };
  }

  // Cornice comune di tutte le email: intestazione con il nome dell'app e corpo del messaggio.
  function wrapEmailHtml(body: string): string {
    return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #D6DCD4; border-radius: 12px; overflow: hidden;">` +
      `<div style="padding: 20px 24px; background: #12202F; border-bottom: 3px solid #B8862E;"><strong style="color: #FFFFFF; font-size: 18px; font-family: Georgia, serif;">AgevolyDoc</strong></div>` +
      `<div style="padding: 22px 24px; color: #1E293B; font-size: 14px; line-height: 1.6;">${body}</div>` +
      `</div>`;
  }

  // Helper to dispatch email via real SMTP with error details
  async function dispatchEmail(options: {
    to: string;
    subject: string;
    text: string;
    html: string;
    replyTo?: string;
  }): Promise<{ success: boolean; isSimulated: boolean; messageId?: string; error?: string; note?: string }> {
    const smtp = createSmtpTransporter();

    if (!smtp) {
      console.log(`[Mailer] [Simulazione] Nessuna password SMTP: notifica predisposta per ${options.to}`);
      return {
        success: true,
        isSimulated: true,
        note: `Modalità simulata (Password SMTP non configurata). Notifica registrata per ${options.to}.`
      };
    }

    try {
      const info = await smtp.transporter.sendMail({
        from: smtp.cfg.from,
        replyTo: options.replyTo || smtp.cfg.senderEmail,
        to: options.to,
        subject: options.subject,
        text: options.text,
        html: wrapEmailHtml(options.html),
      });

      console.log(`[Mailer] Email inviata con successo a ${options.to} da ${smtp.cfg.senderEmail}. MessageId: ${info?.messageId}`);
      return {
        success: true,
        isSimulated: false,
        messageId: info?.messageId,
        note: `E-mail inviata con successo da ${smtp.cfg.senderEmail} a ${options.to}.`
      };
    } catch (err: any) {
      console.error(`[Mailer] Errore invio SMTP a ${options.to}:`, err?.message || err);
      return {
        success: false,
        isSimulated: false,
        error: err?.message || 'Errore durante l\'invio SMTP',
        note: `Invio non riuscito (${err?.message || 'Verificare parametri SMTP'}).`
      };
    }
  }

  // In-memory audit log for email dispatches
  const inMemoryMailLogs: any[] = [];

  // Status check for outgoing mail service with live SMTP verification
  app.get('/api/mail/status', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    const cfg = getSmtpConfig();
    let verified = false;
    let verifyError: string | null = null;

    if (cfg.isConfigured) {
      try {
        const smtp = createSmtpTransporter();
        if (smtp) {
          await smtp.transporter.verify();
          verified = true;
        }
      } catch (err: any) {
        verifyError = err.message || 'Autenticazione SMTP fallita';
      }
    }

    res.json({
      success: true,
      sender: cfg.senderEmail,
      host: cfg.host,
      port: cfg.port,
      isConfigured: cfg.isConfigured,
      verified,
      verifyError,
      mode: cfg.isConfigured ? (verified ? 'live_smtp' : 'live_error') : 'simulated_ready',
      message: cfg.isConfigured
        ? (verified
            ? `Server SMTP (${cfg.host}:${cfg.port}) connesso e verificato per ${cfg.senderEmail}`
            : `Errore connessione SMTP (${cfg.host}:${cfg.port}): ${verifyError}`)
        : `Servizio di posta predisposto per ${cfg.senderEmail} (configurare SMTP_PASS per invio reale)`
    });
  });

  // Testo inserito nell'HTML delle email.
  function escapeHtmlForEmail(input: string): string {
    return input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // POST: Send test email to verify live delivery
  app.post('/api/mail/send-test', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const targetEmail = (req.body?.to || 'c.gabriele@gmail.com').trim().toLowerCase();
      const cfg = getSmtpConfig();
      const dispatchResult = await dispatchEmail({
        to: targetEmail,
        subject: 'AgevolyDoc - Test Connessione Servizio E-mail',
        text: `Questo messaggio conferma che il server SMTP ${cfg.host}:${cfg.port} è attivo e operativo per la casella ${cfg.senderEmail}.\n\nSe visualizzi questa email, la consegna della posta dal gestionale AgevolyDoc è perfettamente funzionante.`,
        html: `
          <h2 style="color: #12202F; margin: 0; font-size: 18px;">AgevolyDoc</h2>
          <p style="color: #B8862E; margin: 4px 0 16px 0; font-size: 11px; text-transform: uppercase;">Test Connessione Posta Elettronica</p>
          <p>Gentile utente,</p>
          <p>Questo messaggio conferma che il servizio di posta di <strong>AgevolyDoc</strong> è configurato e funzionante con successo.</p>
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px; margin: 18px 0; font-size: 13px;">
            <div><strong>Mittente:</strong> ${escapeHtmlForEmail(cfg.from)}</div>
            <div style="margin-top: 6px;"><strong>Server SMTP:</strong> ${cfg.host}:${cfg.port} (SSL/TLS)</div>
            <div style="margin-top: 6px;"><strong>Destinatario:</strong> ${escapeHtmlForEmail(targetEmail)}</div>
            <div style="margin-top: 6px;"><strong>Data e Ora:</strong> ${new Date().toLocaleString('it-IT')}</div>
          </div>
          <p style="color: #64748B; font-size: 12px; margin-top: 20px;">I prossimi invii di credenziali a collaboratori e clienti saranno consegnati in tempo reale a questo indirizzo.</p>`
      });

      res.json(dispatchResult);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // =========================================================================
  // ARCHIVIAZIONE DEI DOCUMENTI (Firebase Storage, Google Drive, Dropbox)
  // L'amministratore sceglie UNA destinazione attiva per i nuovi file: Firebase Storage (default,
  // lo scrive il browser) oppure un cloud collegato (Google Drive o Dropbox), dove le cartelle sono
  // <Azienda>/<Progetto>/<Fase>. I file già caricati restano dove sono e si aprono sempre: ognuno
  // porta `provider` ed `externalId`. Su Google Drive ogni cartella di fase è condivisa in sola
  // lettura con amministratori, consulenti dell'azienda e assegnatario (syncChecklistDriveAccess).
  // I token stanno cifrati in serverSecrets/storage (le regole negano ogni accesso dal browser).
  // Caricamenti e download passano da qui, con i controlli di accesso: i clienti non vedono mai il
  // cloud. Vedi src/utils/serverStorageProviders.ts e serverGoogleDrive.ts / serverDropbox.ts.
  // =========================================================================
  interface ProviderConnection {
    status: 'active' | 'revoked';
    encRefreshToken: string;
    accountEmail?: string;
    connectedAt?: string;
    connectedById?: string;
    connectedByName?: string;
  }
  interface StorageDoc {
    activeProvider: ActiveStorage;
    providers: Partial<Record<StorageProviderName, ProviderConnection>>;
  }
  const storageDocRef = () => getFirebaseAdmin()!.firestore!.collection('serverSecrets').doc('storage');
  const normVatServer = (v?: string) => String(v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

  async function loadStorageDoc(): Promise<StorageDoc> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) return { activeProvider: 'firebase', providers: {} };
    const snap = await storageDocRef().get();
    const d: any = snap.exists ? snap.data() : {};
    const providers: StorageDoc['providers'] = {};
    for (const name of STORAGE_PROVIDER_NAMES) {
      const c = d?.providers?.[name];
      if (c && c.encRefreshToken && getStorageProvider(name).isConfigured()) providers[name] = c as ProviderConnection;
    }
    const wanted = d?.activeProvider;
    const activeProvider: ActiveStorage = isStorageProviderName(wanted) && providers[wanted]?.status === 'active' ? wanted
      : isStorageProviderName(wanted) && providers[wanted]?.status === 'revoked' ? wanted
      : 'firebase';
    return { activeProvider, providers };
  }

  async function saveStorageDoc(doc: StorageDoc): Promise<void> {
    await storageDocRef().set(doc);
  }

  // Token di accesso di un cloud collegato. Se l'accesso è stato revocato lo segna e rilancia l'errore.
  async function providerAccessToken(provider: StorageProviderName, conn: ProviderConnection): Promise<string> {
    try {
      return await getStorageProvider(provider).getAccessToken('agevolydoc', decryptSecret(conn.encRefreshToken));
    } catch (e: any) {
      if (e?.code === 'token_revoked') {
        const doc = await loadStorageDoc();
        if (doc.providers[provider]) {
          doc.providers[provider]!.status = 'revoked';
          await saveStorageDoc(doc).catch(() => {});
        }
      }
      throw e;
    }
  }

  /** Destinazione dei nuovi file se è un cloud (null = Firebase Storage). */
  async function activeCloud(): Promise<{ provider: StorageProviderName; conn: ProviderConnection } | null> {
    const doc = await loadStorageDoc();
    if (doc.activeProvider === 'firebase') return null;
    const conn = doc.providers[doc.activeProvider];
    return conn ? { provider: doc.activeProvider, conn } : null;
  }

  /** Token e provider per leggere un file già salvato su un certo cloud (anche se non è quello attivo). */
  async function cloudContext(provider: StorageProviderName): Promise<{ api: StorageProvider; token: string } | null> {
    const conn = (await loadStorageDoc()).providers[provider];
    if (!conn || conn.status !== 'active') return null;
    return { api: getStorageProvider(provider), token: await providerAccessToken(provider, conn) };
  }

  const storageRedirectUri = (req: express.Request, provider: StorageProviderName) =>
    `${(process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')}/api/storage/${providerSlug(provider)}/callback`;

  // Fase (check-list) accessibile all'utente: l'admin sempre, gli altri se nel suo elenco di accesso.
  async function loadChecklistForUser(uid: string, checklistId: string): Promise<{ data: any; profile: any } | null> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !checklistId || typeof checklistId !== 'string') return null;
    const profile = await getActiveProfile(uid);
    if (!profile) return null;
    const snap = await fb.firestore.collection('checklists').doc(checklistId).get();
    const data = snap.exists ? snap.data() : null;
    if (!data || data._deleted) return null;
    if (profile.role !== 'admin' && !(Array.isArray(data.visibleToUserIds) && data.visibleToUserIds.includes(uid))) return null;
    return { data: { ...data, id: checklistId }, profile };
  }

  // Cartella della fase sul cloud attivo. La cartella si ricorda sulla fase (`storageFolder`): se la
  // destinazione cambia se ne crea una nuova sul nuovo servizio.
  async function ensureChecklistFolder(provider: StorageProviderName, token: string, chk: any): Promise<{ folder: FolderRef; isNew: boolean }> {
    const api = getStorageProvider(provider);
    const db = getFirebaseAdmin()!.firestore!;
    const folder = await api.ensureChecklistFolder(token, db, {
      id: chk.id, name: chk.name, companyVat: chk.companyVat, companyName: chk.companyName,
      projectId: chk.projectId, projectName: chk.projectName, projectPhase: chk.projectPhase,
    });
    const known = chk.storageFolder;
    const isNew = !(known?.provider === provider && known?.ref === folder.ref);
    if (isNew) {
      await db.collection('checklists').doc(chk.id).update({ storageFolder: { provider, ref: folder.ref, ...(folder.url ? { url: folder.url } : {}) } });
    }
    return { folder, isNew };
  }

  /**
   * Condivisione della cartella di una fase su Google Drive, in sola lettura: amministratori attivi,
   * consulenti dell'azienda e assegnatario (se attivi e non clienti). Aggiunge chi manca e toglie i
   * lettori che non sono più coinvolti; non tocca proprietario e permessi dati a mano su Drive.
   * Dropbox non ha condivisioni per persona: i file si aprono solo dall'app.
   */
  async function syncChecklistDriveAccess(token: string, conn: ProviderConnection, folderId: string, chk: any, users: any[]): Promise<{ added: number; removed: number }> {
    const active = users.filter(u => u.status !== 'sospeso' && u.role !== 'client' && u.email);
    const involved = new Set<string>([...(chk.companyConsultantIds || []), ...(chk.assignedCollaboratorIds || [])]);
    const owner = String(conn.accountEmail || '').toLowerCase();
    const wanted = new Set(active
      .filter(u => u.role === 'admin' || involved.has(u.id))
      .map(u => String(u.email).trim().toLowerCase())
      .filter(e => e && e !== owner));
    const perms = await listDrivePermissions(token, folderId);
    let added = 0;
    let removed = 0;
    for (const p of perms) {
      const email = String(p.emailAddress || '').toLowerCase();
      if (p.type === 'user' && p.role === 'reader' && email && !wanted.has(email)) {
        await removeDrivePermission(token, folderId, p.id);
        removed++;
      }
    }
    const present = new Set(perms.map(p => String(p.emailAddress || '').toLowerCase()));
    for (const email of wanted) {
      if (present.has(email)) continue;
      try {
        await addDriveReader(token, folderId, email);
        added++;
      } catch (e: any) {
        console.warn('[Archiviazione] Condivisione non riuscita per', email, e?.response?.data?.error?.message || e?.message);
      }
    }
    return { added, removed };
  }

  async function allUsersForSharing(): Promise<any[]> {
    return (await getFirebaseAdmin()!.firestore!.collection('users').get()).docs.map(d => ({ id: d.id, ...d.data() }));
  }

  const storageErrorMessage = (e: any, provider?: StorageProviderName) => e?.code === 'token_revoked'
    ? `L'accesso di AgevolyDoc a ${provider ? PROVIDER_LABELS[provider] : 'al cloud'} è stato revocato: l'amministratore deve ricollegarlo.`
    : `Operazione su ${provider ? PROVIDER_LABELS[provider] : 'cloud'} non riuscita. Riprova.`;

  const parseSlug = (slug: string): StorageProviderName | null => PROVIDER_SLUGS[String(slug || '')] || null;

  app.get('/api/storage/status', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    try {
      const doc = await loadStorageDoc();
      const isAdminUser = (req as any).profile?.role === 'admin';
      const providers: Record<string, any> = {};
      for (const name of STORAGE_PROVIDER_NAMES) {
        const c = doc.providers[name];
        providers[name] = {
          configured: getStorageProvider(name).isConfigured(),
          connected: c?.status === 'active',
          revoked: c?.status === 'revoked',
          accountEmail: isAdminUser ? (c?.accountEmail || '') : '',
          connectedAt: isAdminUser ? (c?.connectedAt || '') : '',
          connectedByName: isAdminUser ? (c?.connectedByName || '') : '',
        };
      }
      return res.json({ success: true, activeProvider: doc.activeProvider, providers });
    } catch (e: any) {
      console.error('[Archiviazione] Stato non disponibile:', e?.message);
      return res.status(500).json({ success: false, error: "Stato dell'archiviazione non disponibile." });
    }
  });

  app.post('/api/storage/:slug/connect', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    const provider = parseSlug(req.params.slug);
    if (!provider) return res.status(404).json({ success: false, error: 'Servizio non valido.' });
    const api = getStorageProvider(provider);
    if (!api.isConfigured()) {
      return res.status(503).json({ success: false, error: `Credenziali di ${api.label} non configurate sul server (vedi .env.example).` });
    }
    return res.json({ success: true, url: api.buildAuthUrl(storageRedirectUri(req, provider), signOAuthState((req as any).user.uid)) });
  });

  // Ritorno dal servizio: salva il collegamento (token cifrato) e torna all'app.
  app.get('/api/storage/:slug/callback', async (req, res) => {
    const back = (outcome: string) => res.redirect(`${(process.env.APP_URL || '').replace(/\/$/, '') || ''}/?storage=${outcome}`);
    try {
      const provider = parseSlug(req.params.slug);
      if (!provider) return back('error');
      if (req.query.error) return back('denied');
      const uid = verifyOAuthState(String(req.query.state || ''));
      const profile = uid ? await getActiveProfile(uid) : null;
      if (!uid || profile?.role !== 'admin' || !req.query.code) return back('error');
      const api = getStorageProvider(provider);
      const { refreshToken, accessToken, email, scopes } = await api.exchangeCode(String(req.query.code), storageRedirectUri(req, provider));
      if (provider === 'dropbox') {
        // Se i permessi non erano stati salvati nella console Dropbox prima del collegamento, il token è incompleto.
        const missing = DROPBOX_REQUIRED_SCOPES.filter(s => !(scopes || []).includes(s));
        if (missing.length > 0) {
          console.warn('[Archiviazione] Dropbox: permessi mancanti', missing.join(','), 'concessi:', (scopes || []).join(','));
          return back('error');
        }
      }
      await api.initRoot(accessToken);
      const doc = await loadStorageDoc();
      doc.providers[provider] = {
        status: 'active',
        encRefreshToken: encryptSecret(refreshToken),
        accountEmail: email,
        connectedAt: new Date().toISOString(),
        connectedById: uid,
        connectedByName: String(profile.name || profile.email || ''),
      };
      await saveStorageDoc(doc);
      return back('connected');
    } catch (e: any) {
      console.error('[Archiviazione] Collegamento non riuscito:', describeCloudError(e));
      return back('error');
    }
  });

  app.post('/api/storage/disconnect', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const provider = req.body?.provider;
      if (!isStorageProviderName(provider)) return res.status(400).json({ success: false, error: 'Servizio non valido.' });
      const doc = await loadStorageDoc();
      const conn = doc.providers[provider];
      if (conn?.encRefreshToken) {
        try { await getStorageProvider(provider).revoke('agevolydoc', decryptSecret(conn.encRefreshToken)); } catch { /* best effort */ }
      }
      delete doc.providers[provider];
      if (doc.activeProvider === provider) doc.activeProvider = 'firebase';
      await saveStorageDoc(doc);
      return res.json({ success: true });
    } catch (e: any) {
      console.error('[Archiviazione] Scollegamento non riuscito:', e?.message);
      return res.status(500).json({ success: false, error: 'Scollegamento non riuscito.' });
    }
  });

  // Destinazione dei nuovi file: Firebase Storage oppure un cloud collegato.
  app.post('/api/storage/active', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const wanted = req.body?.provider;
      if (wanted !== 'firebase' && !isStorageProviderName(wanted)) return res.status(400).json({ success: false, error: 'Destinazione non valida.' });
      const doc = await loadStorageDoc();
      if (wanted !== 'firebase' && doc.providers[wanted]?.status !== 'active') {
        return res.status(409).json({ success: false, error: `${PROVIDER_LABELS[wanted]} non è collegato.` });
      }
      doc.activeProvider = wanted;
      await saveStorageDoc(doc);
      return res.json({ success: true, activeProvider: wanted });
    } catch (e: any) {
      console.error('[Archiviazione] Cambio di destinazione non riuscito:', e?.message);
      return res.status(500).json({ success: false, error: 'Cambio di destinazione non riuscito.' });
    }
  });

  // Cartella creata alla creazione della fase (su Google Drive già condivisa con le persone coinvolte).
  app.post('/api/storage/checklist-init', authenticateFirebaseUser, requireStaff, async (req, res) => {
    try {
      const active = await activeCloud();
      if (!active || active.conn.status !== 'active') return res.json({ success: true, skipped: true });
      const found = await loadChecklistForUser((req as any).user.uid, String(req.body?.checklistId || ''));
      if (!found) return res.status(404).json({ success: false, error: 'Progetto non trovato.' });
      const token = await providerAccessToken(active.provider, active.conn);
      const { folder } = await ensureChecklistFolder(active.provider, token, found.data);
      const result = active.provider === 'google_drive'
        ? await syncChecklistDriveAccess(token, active.conn, folder.ref, found.data, await allUsersForSharing())
        : { added: 0, removed: 0 };
      return res.json({ success: true, folderRef: folder.ref, ...result });
    } catch (e: any) {
      console.error('[Archiviazione] Cartella della fase non creata:', describeCloudError(e));
      return res.status(500).json({ success: false, error: storageErrorMessage(e) });
    }
  });

  // Riallinea le condivisioni su Google Drive: di alcune fasi (dopo un cambio di assegnatario o di
  // consulenti) o di tutte le cartelle già create (solo admin: utenti sospesi, eliminati, nuovi admin).
  app.post('/api/storage/sync-access', authenticateFirebaseUser, requireStaff, async (req, res) => {
    try {
      const conn = (await loadStorageDoc()).providers.google_drive;
      if (conn?.status !== 'active') return res.json({ success: true, skipped: true });
      const uid = (req as any).user.uid;
      const profile = (req as any).profile;
      const all = req.body?.all === true;
      if (all && profile.role !== 'admin') return res.status(403).json({ success: false, error: 'Solo l\'amministratore.' });
      const db = getFirebaseAdmin()!.firestore!;
      let targets: any[] = [];
      if (all) {
        targets = (await db.collection('checklists').where('storageFolder.provider', '==', 'google_drive').get()).docs
          .map(d => ({ ...d.data(), id: d.id })).filter((c: any) => !c._deleted);
      } else {
        const ids: string[] = Array.isArray(req.body?.checklistIds) ? req.body.checklistIds.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [];
        for (const id of ids) {
          const found = await loadChecklistForUser(uid, id);
          if (found?.data.storageFolder?.provider === 'google_drive') targets.push(found.data);
        }
      }
      if (targets.length === 0) return res.json({ success: true, folders: 0, added: 0, removed: 0 });
      const token = await providerAccessToken('google_drive', conn);
      const users = await allUsersForSharing();
      let added = 0;
      let removed = 0;
      for (const chk of targets) {
        const r = await syncChecklistDriveAccess(token, conn, chk.storageFolder.ref, chk, users);
        added += r.added;
        removed += r.removed;
      }
      return res.json({ success: true, folders: targets.length, added, removed });
    } catch (e: any) {
      console.error('[Archiviazione] Riallineamento condivisioni non riuscito:', describeCloudError(e));
      return res.status(500).json({ success: false, error: storageErrorMessage(e, 'google_drive') });
    }
  });

  // Caricamento di un file di una fase sul cloud attivo (personale e clienti con accesso alla fase aperta).
  app.post('/api/storage/upload', authenticateFirebaseUser, requireActiveUser, express.raw({ type: () => true, limit: '26mb' }), async (req, res) => {
    let provider: StorageProviderName | undefined;
    try {
      const active = await activeCloud();
      if (!active) return res.status(409).json({ success: false, error: 'Nessun cloud attivo: i file vanno su Firebase Storage.' });
      provider = active.provider;
      if (active.conn.status === 'revoked') return res.status(503).json({ success: false, error: storageErrorMessage({ code: 'token_revoked' }, provider) });
      const checklistId = String(req.query.checklistId || '');
      const itemId = String(req.query.itemId || '').replace(/[^\w-]+/g, '_').slice(0, 80);
      const name = String(req.query.name || '').trim().slice(0, 200);
      const type = String(req.query.type || 'application/octet-stream').slice(0, 120);
      const body = req.body as Buffer;
      if (!itemId || !name || !Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ success: false, error: 'File non valido.' });
      if (body.length > 25 * 1024 * 1024) return res.status(413).json({ success: false, error: 'Il file supera i 25 MB.' });
      const found = await loadChecklistForUser((req as any).user.uid, checklistId);
      if (!found) return res.status(404).json({ success: false, error: 'Progetto non trovato.' });
      if (found.data.status === 'chiusa') return res.status(409).json({ success: false, error: 'La fase è chiusa: i documenti non si modificano.' });
      const item = (found.data.items || []).find((i: any) => String(i.id).replace(/[^\w-]+/g, '_') === itemId);
      const token = await providerAccessToken(provider, active.conn);
      const { folder, isNew } = await ensureChecklistFolder(provider, token, found.data);
      if (isNew && provider === 'google_drive') {
        await syncChecklistDriveAccess(token, active.conn, folder.ref, found.data, await allUsersForSharing()).catch(() => {});
      }
      const fileName = sanitizeDriveName(item?.title ? `${item.title} - ${name}` : name, 'documento');
      const externalId = await getStorageProvider(provider).uploadFile(token, folder.ref, fileName, type, body, { checklistId, itemId });
      return res.json({
        success: true,
        file: {
          name,
          size: body.length,
          type,
          uploadedAt: new Date().toISOString(),
          provider,
          externalId,
          externalChecklistId: checklistId,
        },
      });
    } catch (e: any) {
      console.error('[Archiviazione] Caricamento non riuscito:', describeCloudError(e));
      return res.status(500).json({ success: false, error: storageErrorMessage(e, provider) });
    }
  });

  /**
   * Download di un file dal cloud: solo se l'utente vede la fase (o l'azienda, per i documenti
   * societari) in cui il file è citato.
   */
  app.get('/api/storage/file', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    try {
      const provider = req.query.provider;
      if (!isStorageProviderName(provider)) return res.status(400).json({ success: false, error: 'Servizio non valido.' });
      const fileId = String(req.query.fileId || '');
      if (!isPlausibleExternalId(fileId)) return res.status(400).json({ success: false, error: 'File non valido.' });
      const uid = (req as any).user.uid;
      const db = getFirebaseAdmin()!.firestore!;
      let allowed = false;
      if (req.query.checklistId) {
        const found = await loadChecklistForUser(uid, String(req.query.checklistId));
        allowed = Boolean(found && JSON.stringify(found.data.items || []).includes(fileId));
      }
      if (!allowed && req.query.companyId) {
        const snap = await db.collection('companies').doc(String(req.query.companyId)).get();
        const data = snap.exists ? snap.data() : null;
        allowed = Boolean(data && !data._deleted && await canAccessCompanyDoc(uid, data) &&
          JSON.stringify(data.masterDocuments || []).includes(fileId));
      }
      if (!allowed) return res.status(403).json({ success: false, error: 'Non hai accesso a questo file.' });
      const ctx = await cloudContext(provider);
      if (!ctx) return res.status(409).json({ success: false, error: `${PROVIDER_LABELS[provider]} non è collegato: il file non è raggiungibile.` });
      const meta = await ctx.api.fileMeta(ctx.token, fileId);
      if (!meta) return res.status(404).json({ success: false, error: `Il file non è più su ${PROVIDER_LABELS[provider]}.` });
      const data = await ctx.api.downloadFile(ctx.token, fileId);
      res.setHeader('Content-Type', meta.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'documento')}`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(data);
    } catch (e: any) {
      console.error('[Archiviazione] Download non riuscito:', describeCloudError(e));
      return res.status(500).json({ success: false, error: storageErrorMessage(e, isStorageProviderName(req.query.provider) ? req.query.provider : undefined) });
    }
  });


  /**
   * Scrittura di un CLIENTE su UN singolo documento di una check-list.
   *
   * Le regole Firestore non riescono a limitare un cliente a un solo elemento dell'array `items`
   * (né a impedirgli di impostare "Verificato", cambiare note/feedback del consulente o toccare gli
   * altri documenti): per questo le scritture del cliente passano da qui e le regole gli negano la
   * scrittura diretta. Il server applica SOLO due operazioni, entrambe su un documento a cui il
   * cliente è stato invitato e non ancora verificato: caricare un file e togliere un file. Stato,
   * verifica e data sono calcolati qui: il cliente non può mai impostarli.
   */
  /**
   * Email all'indirizzo indicato nel progetto quando un cliente carica un documento in una sua fase
   * (projects/{id}.uploadNotify, di default disattivato).
   */
  async function notifyClientUpload(info: {
    projectId: string; phaseName: string; companyName: string; itemTitle: string; fileName: string;
    signed: boolean; clientName: string; clientEmail: string; notes?: string;
  }): Promise<void> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) return;
    const snap = await fb.firestore.collection('projects').doc(info.projectId).get();
    const project: any = snap.exists ? snap.data() : null;
    if (!project || project._deleted) return;
    const settings = project.uploadNotify;
    const to = typeof settings?.email === 'string' ? settings.email.trim() : '';
    if (!settings?.enabled || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return;

    const appUrl = (process.env.APP_URL || '').trim();
    const who = info.clientName ? `${info.clientName} (${info.clientEmail})` : info.clientEmail;
    const company = info.companyName || String(project.companyName || '');
    const projectTitle = String(project.title || '');
    const rows: Array<[string, string]> = [
      ['Cliente', who],
      ['Azienda', company],
      ['Progetto', projectTitle],
      ['Fase', info.phaseName],
      ['Documento', info.itemTitle + (info.signed ? ' (versione firmata)' : '')],
      ['File', info.fileName],
    ];
    if (info.notes) rows.push(['Note del cliente', info.notes]);
    const shown = rows.filter(([, v]) => v);
    const subject = `AgevolyDoc - Nuovo documento caricato: ${info.itemTitle}${company ? ` (${company})` : ''}`;
    const text = 'Un cliente ha caricato un documento.\n\n' + shown.map(([k, v]) => `${k}: ${v}`).join('\n') +
      (appUrl ? `\n\nApri AgevolyDoc: ${appUrl}` : '') +
      '\n\nRicevi questa email perché l\'avviso è attivo nel progetto. Si disattiva dalla testata del progetto.';
    const html = '<p>Un cliente ha caricato un documento.</p>' +
      '<table cellpadding="4" style="border-collapse:collapse;font-size:14px">' +
      shown.map(([k, v]) => `<tr><td style="color:#64748b">${escapeHtmlForEmail(k)}</td><td><strong>${escapeHtmlForEmail(v)}</strong></td></tr>`).join('') +
      '</table>' +
      (appUrl ? `<p><a href="${appUrl}">Apri AgevolyDoc</a></p>` : '') +
      '<p style="color:#64748b;font-size:12px">Ricevi questa email perché l\'avviso è attivo nel progetto. Si disattiva dalla testata del progetto.</p>';
    const result = await dispatchEmail({ to, subject, text, html });
    if (!result.success) console.error('[Avviso caricamento] Email non inviata:', result.error || result.note);
  }

  app.post('/api/checklist/client-item-update', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      const { checklistId, itemId, op, target, file, clientNotes } = req.body || {};
      if (typeof checklistId !== 'string' || !checklistId || typeof itemId !== 'string' || !itemId ||
          (op !== 'upload' && op !== 'delete_file') ||
          (target !== undefined && target !== 'uploaded' && target !== 'signed')) {
        return res.status(400).json({ success: false, error: 'Parametri non validi.' });
      }

      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        return res.status(503).json({ success: false, code: 'admin_unavailable', error: 'Servizio temporaneamente non disponibile.' });
      }
      const db = fb.firestore;

      const userSnap = await db.collection('users').doc(decoded.uid).get();
      const userData = userSnap.exists ? userSnap.data() : null;
      if (!userData || userData.role !== 'client' || userData.status === 'sospeso') {
        return res.status(403).json({ success: false, error: 'Operazione riservata ai clienti.' });
      }

      const nowIso = new Date().toISOString();
      let sanitizedFile: Record<string, any> | null = null;
      if (op === 'upload') {
        const f = file;
        const name = f && typeof f.name === 'string' ? f.name.trim().slice(0, 255) : '';
        const dataUrl = f && typeof f.dataUrl === 'string' ? f.dataUrl : undefined;
        // File in Firebase Storage: solo nella cartella di questa fase, con l'indirizzo di Storage.
        const storagePath = f && typeof f.storagePath === 'string' ? f.storagePath : undefined;
        const storageBucketName = (process.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim();
        const fileUrl = f && typeof f.url === 'string' ? f.url : undefined;
        // File su un cloud collegato (Google Drive o Dropbox): accettato solo se esiste ed è stato creato per questa fase.
        const extProvider = f && isStorageProviderName(f.provider) ? f.provider : undefined;
        const extId = extProvider && isPlausibleExternalId(f.externalId) ? f.externalId : undefined;
        let extOk = false;
        if (extProvider && extId && f.externalChecklistId === checklistId && storagePath === undefined && fileUrl === undefined) {
          try {
            const ctx = await cloudContext(extProvider);
            if (ctx) extOk = Boolean(await ctx.api.verifyFile(ctx.token, db, extId, checklistId));
          } catch (cloudErr: any) {
            console.warn('client-item-update: verifica del file sul cloud non riuscita:', cloudErr?.message);
          }
        }
        const storageOk = extOk || (!extId && storagePath === undefined && fileUrl === undefined) ||
          (typeof storagePath === 'string' && storagePath.startsWith(`checklists/${checklistId}/`) && !storagePath.includes('..') &&
           typeof fileUrl === 'string' && fileUrl.startsWith('https://firebasestorage.googleapis.com/') &&
           fileUrl.split('?')[0].endsWith('/o/' + encodeURIComponent(storagePath)) &&
           (!storageBucketName || fileUrl.startsWith(`https://firebasestorage.googleapis.com/v0/b/${storageBucketName}/o/`)));
        if (!name || !storageOk || (dataUrl !== undefined && (!dataUrl.startsWith('data:') || dataUrl.length > 900000))) {
          return res.status(400).json({ success: false, error: 'File non valido o troppo grande.' });
        }
        sanitizedFile = {
          name,
          uploadedAt: typeof f.uploadedAt === 'string' ? f.uploadedAt.slice(0, 40) : nowIso,
          uploadedBy: String(userData.name || decoded.email || 'Cliente').slice(0, 120),
          isP7m: Boolean(f.isP7m),
        };
        if (typeof f.size === 'number' && Number.isFinite(f.size)) sanitizedFile.size = f.size;
        if (typeof f.type === 'string') sanitizedFile.type = f.type.slice(0, 120);
        if (dataUrl !== undefined) sanitizedFile.dataUrl = dataUrl;
        if (storagePath && fileUrl) { sanitizedFile.storagePath = storagePath; sanitizedFile.url = fileUrl; }
        if (extOk && extProvider && extId) { sanitizedFile.provider = extProvider; sanitizedFile.externalId = extId; sanitizedFile.externalChecklistId = checklistId; }
      }
      const sanitizedNotes = typeof clientNotes === 'string' ? clientNotes.slice(0, 2000) : undefined;

      const docRef = db.collection('checklists').doc(checklistId);
      const outcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const data: any = snap.exists ? snap.data() : null;
        if (!data || data._deleted) return { code: 404, error: 'Progetto non trovato.' };

        const email = String(decoded.email || userData.email || '').trim().toLowerCase();
        const invitedByEmail = Array.isArray(data.clientEmails) &&
          data.clientEmails.some((e: any) => String(e || '').trim().toLowerCase() === email && email);
        const assignedById = Array.isArray(userData.assignedChecklistIds) && userData.assignedChecklistIds.includes(checklistId);
        const inAcl = Array.isArray(data.visibleToUserIds) && data.visibleToUserIds.includes(decoded.uid);
        if (!inAcl || !(invitedByEmail || assignedById)) return { code: 403, error: 'Non sei autorizzato su questo progetto.' };
        if (data.status === 'chiusa') return { code: 409, error: 'Il fascicolo è chiuso.' };

        const items: any[] = Array.isArray(data.items) ? data.items : [];
        const idx = items.findIndex(it => it && it.id === itemId);
        if (idx < 0) return { code: 404, error: 'Documento non trovato.' };
        const current = items[idx];
        const change = op === 'upload'
          ? { op: 'upload' as const, target, file: sanitizedFile!, clientNotes: sanitizedNotes }
          : { op: 'delete_file' as const, target };
        const applied = applyClientItemChange(current, change, nowIso);
        if ('error' in applied) return { code: applied.code, error: applied.error };
        const next = applied.item;

        const nextItems = items.slice();
        nextItems[idx] = next;
        tx.update(docRef, { items: nextItems, updatedAt: nowIso });

        // Registro attività della check-list (visibile ad admin e consulenti).
        const changes = describeItemChanges(current, next);
        if (changes.length) {
          tx.create(docRef.collection('activity').doc(), {
            itemId,
            itemTitle: String(current.title || 'Documento'),
            changes,
            userId: decoded.uid,
            userName: String(userData.name || decoded.email || 'Cliente').slice(0, 120),
            userRole: 'client',
            at: FieldValue.serverTimestamp(),
          });
        }
        return {
          code: 200,
          projectId: typeof data.projectId === 'string' ? data.projectId : undefined,
          phaseName: String(data.name || ''),
          companyName: String(data.companyName || ''),
          itemTitle: String(current.title || 'Documento'),
        };
      });

      if (outcome.code !== 200) {
        return res.status(outcome.code).json({ success: false, error: (outcome as any).error });
      }
      res.json({ success: true });
      // Avviso via email del caricamento, se attivato nel progetto. Non blocca né cambia la risposta al cliente.
      if (op === 'upload' && (outcome as any).projectId) {
        notifyClientUpload({
          projectId: (outcome as any).projectId,
          phaseName: (outcome as any).phaseName,
          companyName: (outcome as any).companyName,
          itemTitle: (outcome as any).itemTitle,
          fileName: String(sanitizedFile?.name || ''),
          signed: target === 'signed',
          clientName: String(userData.name || ''),
          clientEmail: String(decoded.email || userData.email || ''),
          notes: sanitizedNotes,
        }).catch(err => console.error('[Avviso caricamento] Invio non riuscito:', err?.message || err));
      }
      return;
    } catch (e: any) {
      console.error('client-item-update error:', e?.message);
      return res.status(500).json({ success: false, error: 'Errore durante il salvataggio.' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AgevolyDoc in ascolto su http://0.0.0.0:${PORT}`);
  });
}

startServer();
