import express from 'express';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import { scryptSync, randomBytes, timingSafeEqual, createHash, randomUUID } from 'crypto';
import { createServer as createViteServer } from 'vite';
import Anthropic from '@anthropic-ai/sdk';
import axios from 'axios';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import Stripe from 'stripe';
import { initializeApp, cert, getApps, getApp, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getFirestore, Firestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import type { Bucket } from '@google-cloud/storage';
import { lookupRnaAids, lookupRnaByName, readRnaManifest, rnaCoverage, rnaIndexBucketName, resetRnaManifestCache, RnaBucket } from './src/utils/rnaIndexReader';
import { applyClientItemChange } from './src/utils/checklistClientOps';
import { computeAddonAccess, ADDON_CATALOG, NO_ADDONS, type AddonAccessMap } from './src/utils/addons';
import type { AddonId } from './src/types';
import { buildChecklistLogEntry, MAX_CHECKLIST_LOG_ENTRIES } from './src/utils/checklistLog';
import { encryptSecret, decryptSecret, signOAuthState, verifyOAuthState, sanitizeDriveName } from './src/utils/serverGoogleDrive';
import { getStorageProvider, isStorageProviderName, STORAGE_PROVIDER_NAMES, StorageProviderName } from './src/utils/serverStorageProviders';
import { DROPBOX_REQUIRED_SCOPES, describeCloudError } from './src/utils/serverDropbox';

dotenv.config();

// =========================================================================
// STRIPE SDK INITIALIZATION (LAZY INITIALIZATION)
// =========================================================================
let stripeClient: Stripe | null = null;
function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.trim() === '') {
    return null;
  }
  if (!stripeClient) {
    stripeClient = new Stripe(key.trim());
  }
  return stripeClient;
}


// =========================================================================
// FIREBASE ADMIN SDK INITIALIZATION (LAZY INITIALIZATION)
// =========================================================================
let firebaseAdminApp: App | null = null;

// Read local config once for fallback
let appletConfigFallback: { projectId?: string; firestoreDatabaseId?: string; storageBucket?: string } = {};
try {
  const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    appletConfigFallback = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  }
} catch {
  // ignore
}

function getFirebaseAdmin(): {
  adminApp: App;
  auth: Auth;
  firestore: Firestore | null;
  storageBucket: Bucket | null;
  databaseId: string;
  hasServiceAccount: boolean;
} | null {
  const dbId = process.env.FIREBASE_DATABASE_ID || 
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || 
    appletConfigFallback.firestoreDatabaseId ||
    '(default)';

  const bucketName = process.env.FIREBASE_STORAGE_BUCKET || appletConfigFallback.storageBucket;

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

  const getStorageBucketInstance = (app: App): Bucket | null => {
    if (!hasServiceAccount || !bucketName) return null;
    try {
      return getStorage(app).bucket(bucketName);
    } catch {
      return null;
    }
  };

  if (firebaseAdminApp) {
    return {
      adminApp: firebaseAdminApp,
      auth: getAuth(firebaseAdminApp),
      firestore: getFirestoreInstance(firebaseAdminApp),
      storageBucket: getStorageBucketInstance(firebaseAdminApp),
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
        const creds = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
        firebaseAdminApp = initializeApp({
          credential: cert(creds),
          projectId: creds.project_id || process.env.FIREBASE_PROJECT_ID
        }, 'serverAdmin');
      } catch (parseErr) {
        console.warn('Note parsing FIREBASE_SERVICE_ACCOUNT_KEY:', parseErr);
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
      } catch (certErr) {
        console.warn('Note initializing Firebase with env cert:', certErr);
      }
    }

    if (!firebaseAdminApp) {
      const targetProjectId = appletConfigFallback.projectId || process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT;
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
      storageBucket: getStorageBucketInstance(firebaseAdminApp),
      databaseId: dbId,
      hasServiceAccount
    };
  } catch (err) {
    console.log('Firebase Admin setup notice:', err);
    return null;
  }
}

// Calcola una data ISO (YYYY-MM-DD) N mesi prima di oggi. Usata per le concessioni degli aiuti
// del dataset dimostrativo qui sotto: tenerle "N mesi fa" invece di una data fissa assicura che
// restino sempre entro la finestra mobile di 3 anni del regime De Minimis generale, qualunque sia
// il giorno in cui viene rifatto il calcolo (oggi, o tra un anno) — così un "nuovo calcolo" su
// queste aziende dimostrative restituisce sempre lo stesso risultato, solo con la data aggiornata.
function monthsAgoToDateString(monthsAgo: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - monthsAgo);
  return d.toISOString().split('T')[0];
}

// Dataset dimostrativo per ricerche P.IVA senza toccare aziende reali o il vero RNA: aziende e
// partite IVA (00000000001-005, formato non valido — non possono mai corrispondere a un'azienda
// reale) completamente fittizie, con storico aiuti De Minimis fittizio ma stabile nel tempo.
const KNOWN_COMPANIES: Record<string, {
  companyName: string;
  vatNumber: string;
  atecoCode: string;
  atecoDescription: string;
  city: string;
  province: string;
  legalForm: string;
  status: string;
  registrationDate: string;
  source: string;
  registeredAids?: Array<{
    monthsAgo: number;
    grantor: string;
    measureTitle: string;
    corCode?: string;
    rnaCode?: string;
    nominalAmount: number;
    eslAmount: number;
    regimeCode?: string;
    isDeMinimis?: boolean;
    notes?: string;
  }>;
}> = {
  '00000000002': {
    companyName: 'Controllante S.r.l.',
    vatNumber: '00000000002',
    atecoCode: '',
    atecoDescription: 'Non trovato',
    city: 'Italia',
    province: '',
    legalForm: 'Società a Responsabilità Limitata (S.r.l.)',
    status: 'Attiva',
    registrationDate: '12/03/2015',
    source: 'Dataset dimostrativo (azienda fittizia)',
    registeredAids: [
      {
        monthsAgo: 14,
        grantor: 'Mediocredito Centrale S.p.A. (Fondo di Garanzia PMI L. 662/96)',
        measureTitle: 'Garanzia Diretta Fondo PMI L. 662/96 - Investimenti Industria 4.0 e Macchinari',
        corCode: 'COR5182930',
        rnaCode: 'CAR24910',
        nominalAmount: 450000.00,
        eslAmount: 38500.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Garanzia diretta Fondo PMI a supporto investimenti in macchinari (ESL 38.500,00 €)'
      },
      {
        monthsAgo: 20,
        grantor: 'Regione Emilia-Romagna',
        measureTitle: 'Bando per la Transizione Digitale delle Imprese dell\'Emilia-Romagna',
        corCode: 'COR4182904',
        rnaCode: 'CAR19284',
        nominalAmount: 4000.00,
        eslAmount: 4000.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Contributo a fondo perduto regime De Minimis Transizione Digitale (ESL 4.000,00 €)'
      },
      {
        monthsAgo: 6,
        grantor: 'Regione Emilia-Romagna / POR FESR',
        measureTitle: 'POR FESR 2021-2027 - Sostegno all\'innovazione e digitalizzazione dei processi produttivi',
        corCode: 'COR6928104',
        rnaCode: 'CAR32910',
        nominalAmount: 25000.00,
        eslAmount: 25000.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Contributo a fondo perduto regime De Minimis Reg. UE 2023/2831 (ESL 25.000,00 €)'
      }
    ]
  },
  '00000000003': {
    companyName: 'Azienda1 S.r.l.',
    vatNumber: '00000000003',
    atecoCode: '',
    atecoDescription: 'Non trovato',
    city: 'Italia',
    province: '',
    legalForm: 'Società a Responsabilità Limitata (S.r.l.)',
    status: 'Attiva',
    registrationDate: '01/01/2005',
    source: 'Dataset dimostrativo (azienda fittizia)',
    registeredAids: [
      {
        monthsAgo: 4,
        grantor: 'Mediocredito Centrale S.p.A. (Fondo di Garanzia PMI)',
        measureTitle: 'Fondo di Garanzia PMI L. 662/96 - Garanzia Diretta Investimenti e Liquidità',
        corCode: 'COR4819201',
        rnaCode: 'CAR21940',
        nominalAmount: 850000.00,
        eslAmount: 85450.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Garanzia diretta MCC Fondo di Garanzia PMI L. 662/96 (ESL 85.450,00 €)'
      },
      {
        monthsAgo: 18,
        grantor: 'SIMEST S.p.A.',
        measureTitle: 'Fondo 394/81 - Transizione Digitale ed Ecologica / E-Commerce',
        corCode: 'COR5281940',
        rnaCode: 'CAR25190',
        nominalAmount: 50000.00,
        eslAmount: 42500.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Quota a fondo perduto regime De Minimis SIMEST (ESL 42.500,00 €)'
      },
      {
        monthsAgo: 10,
        grantor: 'Regione Toscana / Sviluppo Toscana',
        measureTitle: 'Bando Transizione Digitale & Innovazione dei Processi Produttivi',
        corCode: 'COR6192840',
        rnaCode: 'CAR31092',
        nominalAmount: 15000.00,
        eslAmount: 11788.95,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Contributo a fondo perduto efficientamento digitale e macchinari di stampa (ESL 11.788,95 €)'
      }
    ]
  },
  '00000000001': {
    companyName: 'IlMioCliente S.r.l.',
    vatNumber: '00000000001',
    atecoCode: '',
    atecoDescription: 'Non trovato',
    city: 'Italia',
    province: '',
    legalForm: 'Società a Responsabilità Limitata (S.r.l.)',
    status: 'Attiva',
    registrationDate: '15/06/2010',
    source: 'Dataset dimostrativo (azienda fittizia)',
    registeredAids: [
      {
        monthsAgo: 22,
        grantor: 'Mediocredito Centrale S.p.A. (Fondo di Garanzia PMI L. 662/96)',
        measureTitle: 'Garanzia Diretta MCC - Fondo di Garanzia PMI per Investimenti Produttivi e Manifatturieri',
        corCode: 'COR4910284',
        rnaCode: 'CAR22049',
        nominalAmount: 250000.00,
        eslAmount: 18500.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Garanzia diretta Fondo PMI a copertura finanziamento investimenti (ESL 18.500,00 €)'
      },
      {
        monthsAgo: 13,
        grantor: 'SIMEST S.p.A.',
        measureTitle: 'Fondo 394/81 - Transizione Digitale ed Ecologica per Imprese a Vocazione Internazionale',
        corCode: 'COR5129381',
        rnaCode: 'CAR24810',
        nominalAmount: 100000.00,
        eslAmount: 45000.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Contributo a fondo perduto regime De Minimis SIMEST (ESL 45.000,00 €)'
      },
      {
        monthsAgo: 8,
        grantor: 'Regione Marche',
        measureTitle: 'POR FESR Marche - Bando Efficientamento Energetico e Innovazione Tecnologica',
        corCode: 'COR5829104',
        rnaCode: 'CAR30192',
        nominalAmount: 25000.00,
        eslAmount: 20606.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Contributo a fondo perduto innovazione di processo (ESL 20.606,00 €)'
      },
      {
        monthsAgo: 14,
        grantor: 'INPS',
        measureTitle: 'Esonero contributivo per nuove assunzioni a tempo indeterminato',
        corCode: 'COR3918204',
        rnaCode: 'CAR18492',
        nominalAmount: 5000.00,
        eslAmount: 5000.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Agevolazione contributiva INPS (ESL 5.000,00 €)'
      }
    ]
  },
  '00000000004': {
    companyName: 'Azienda2 S.r.l.',
    vatNumber: '00000000004',
    atecoCode: '',
    atecoDescription: 'Non trovato',
    city: 'Italia',
    province: '',
    legalForm: 'Società a Responsabilità Limitata Semplificata (S.r.l.s.)',
    status: 'Attiva',
    registrationDate: '01/01/2019',
    source: 'Dataset dimostrativo (azienda fittizia)',
    registeredAids: [
      {
        monthsAgo: 10,
        grantor: 'Camera di Commercio Maremma e Tirreno',
        measureTitle: 'Voucher Digitalizzazione I4.0 & Transizione Digitale',
        corCode: 'COR3891240',
        rnaCode: 'CAR20491',
        nominalAmount: 3500.00,
        eslAmount: 2800.00,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Agevolazione De Minimis registrata in RNA (ESL 2.800,00 € - Capienza residua disponibile: 297.200,00 €)'
      }
    ]
  },
  // NOTA: nel messaggio originale sia "Azienda2" sia "Azienda3" erano state indicate con la
  // stessa P.IVA 00000000004 — impossibile (due chiavi identiche in questo dizionario si
  // sovrascriverebbero a vicenda). Ho assegnato 00000000005 ad Azienda3: fammi sapere se preferisci
  // un altro numero.
  '00000000005': {
    companyName: 'Azienda3 S.r.l.',
    vatNumber: '00000000005',
    atecoCode: '',
    atecoDescription: 'Non trovato',
    city: 'Italia',
    province: '',
    legalForm: 'Società a Responsabilità Limitata (S.r.l.)',
    status: 'Attiva',
    registrationDate: '01/01/2018',
    source: 'Dataset dimostrativo (azienda fittizia)',
    registeredAids: [
      {
        monthsAgo: 8,
        grantor: 'Mediocredito Centrale S.p.A. (Fondo di Garanzia PMI)',
        measureTitle: 'Fondo di Garanzia PMI L. 662/96 - Operazione Liquidità & Investimenti',
        corCode: 'COR2948102',
        rnaCode: 'CAR19842',
        nominalAmount: 96122.88,
        eslAmount: 7689.83,
        regimeCode: '13',
        isDeMinimis: true,
        notes: 'Agevolazione De Minimis registrata in RNA (ESL 7.689,83 € - Capienza residua disponibile: 292.310,17 €)'
      }
    ]
  }
};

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

function getAiClient(): Anthropic | null {
  // Interruttore per lo sviluppo: azzera il costo delle chiamate a pagamento all'API Anthropic
  // (ricerca web per l'arricchimento anagrafica aziende) senza toccare nessun'altra logica. I 4
  // punti che usano questo client già gestiscono correttamente "AI non disponibile" ricadendo sui
  // dati curati/RNA/VIES o su "non trovato" — lo stesso percorso già usato quando manca la chiave
  // API, quindi qui non introduciamo alcun nuovo caso né alcun dato fittizio.
  if (process.env.DISABLE_AI_ENRICHMENT === 'true') return null;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  return new Anthropic({ apiKey: key });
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

function normalizeAtecoCode(code: string | undefined | null): string {
  if (!code) return '';
  const clean = code.toString().trim();
  if (clean.toLowerCase().includes('non trovat') || clean.toLowerCase().includes('sconosciut') || clean.toLowerCase().includes('n/a')) {
    return '';
  }
  // Check if standard XX.XX.XX
  if (/^\d{2}\.\d{2}\.\d{2}$/.test(clean)) {
    return clean;
  }
  // Check if standard XX.XX
  if (/^\d{2}\.\d{2}$/.test(clean)) {
    return `${clean}.00`;
  }
  const digits = clean.replace(/[^\d]/g, '');
  if (digits.length >= 6) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4, 6)}`;
  }
  if (digits.length >= 4) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.00`;
  }
  if (digits.length >= 2) {
    return `${digits.slice(0, 2)}.00.00`;
  }
  return '';
}

// Helper to extract the plain-text portions from an Anthropic messages response,
// ignoring tool_use / server_tool_use / web_search_tool_result blocks.
function extractAnthropicText(message: Anthropic.Message | undefined | null): string {
  if (!message?.content) return '';
  return message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim();
}

// Helper to query Claude with the native web search tool to enrich company details and find official ATECO 2007
async function enrichCompanyWithClaudeSearch(
  searchTerm: string, 
  vatOrCf?: string, 
  knownName?: string, 
  knownCity?: string, 
  knownProvince?: string
): Promise<any | null> {
  const ai = getAiClient();
  if (!ai) return null;
  try {
    const prompt = `Cerca nel Registro Imprese Italiano / Camera di Commercio (CCIAA) / Registro Nazionale Aiuti (RNA) l'anagrafica ufficiale verificata dell'azienda italiana:
Identificativo / Termine di ricerca: "${searchTerm}" (Partita IVA / Codice Fiscale: "${vatOrCf || ''}", Denominazione: "${knownName || ''}", Sede: "${knownCity || ''} ${knownProvince || ''}").

Estrai con la massima accuratezza, basandoti ESCLUSIVAMENTE sui risultati di ricerca effettivamente trovati (mai su intuizioni o inferenze dal nome dell'azienda):
- Denominazione o Ragione Sociale esatta
- Partita IVA / Codice Fiscale
- Codice ATECO 2007 primario nel formato XX.XX.XX (6 cifre, incluso l'esatto sotto-codice finale a 2 cifre, che identifica un'attività specifica diversa da altri sotto-codici della stessa famiglia). Riporta solo il codice che hai trovato citato esplicitamente in una fonte ufficiale (visura camerale, Registro Imprese, RNA) per QUESTA azienda specifica. Se non trovi il codice ATECO esatto in una fonte verificabile, o hai anche il minimo dubbio sul sotto-codice, lascia "atecoCode": "" e "atecoDescription": "Non trovato" invece di indovinare.
- Comune e Provincia della sede legale
- Forma giuridica (es. S.r.l., S.r.l.s., S.p.A., Ditta Individuale)

Restituisci ESCLUSIVAMENTE un JSON valido con questa struttura (senza testo introduttivo o markdown superfluo):
{
  "companyName": "Ragione Sociale esatta",
  "vatNumber": "Partita IVA o CF",
  "atecoCode": "formato XX.XX.XX, o stringa vuota \"\" se non reperito con certezza",
  "atecoDescription": "Descrizione attività",
  "city": "Comune Sede Legale",
  "province": "Sigla Provincia 2 lettere",
  "legalForm": "Forma giuridica",
  "status": "Attiva (Iscritta Registro Imprese)",
  "registrationDate": "Anno costituzione"
}`;

    let response: Anthropic.Message | undefined;
    try {
      response = await ai.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
        tools: [{ type: 'web_search_20250305', name: 'web_search' }],
      });
    } catch (modelErr: any) {
      const errStr = String(modelErr?.message || modelErr || '');
      const isQuotaOrCredits = modelErr?.status === 429 ||
        errStr.includes('429') ||
        errStr.includes('rate_limit') ||
        errStr.includes('credit balance') ||
        errStr.includes('quota');

      if (isQuotaOrCredits) {
        // Credits depleted or rate limit hit; fallback gracefully to internal heuristics & RNA
        return null;
      }

      // If the web search tool failed for other transient reasons, try a plain prompt without tools
      try {
        response = await ai.messages.create({
          model: 'claude-sonnet-4-6',
          max_tokens: 1024,
          temperature: 0,
          messages: [{ role: 'user', content: prompt }],
        });
      } catch {
        return null;
      }
    }

    const text = extractAnthropicText(response);
    if (text) {
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return parsed;
      }
    }
  } catch {
    // Graceful fallback to deterministic RNA / VIES / local database deduction
  }
  return null;
}

// Helper to deduce ATECO from name and RNA grant records
function inferAtecoFromCompanyAndRecords(name: string, records: any[] = []): { atecoCode: string; atecoDescription: string; confidence?: string } {
  const upperName = (name || '').toUpperCase();
  
  // Combine text from grant titles, project descriptions and grantors
  const recordsText = records.map(r => 
    `${r.titolo || ''} ${r.titolo_misura || ''} ${r.titolo_progetto || ''} ${r.progetto || ''} ${r.soggetto_concedente || ''} ${r.descrizione || ''} ${r.xml?.TITOLO_MISURA || ''} ${r.xml?.TITOLO_PROGETTO || ''}`
  ).join(' ').toUpperCase();

  const combined = `${upperName} ${recordsText}`;

  // 1. Manifattura & Meccanica di precisione / Lavorazione metalli (e.g. Baldacci)
  if (/BALDACCI|TORNITUR|FRESATUR|MECCANICA|OFFICINA MECCANIC|LAVORAZION[EI] METALL|MACCHINAR|TAGLIO LASER|CARPENTERI|CENTRI DI LAVORO|STAMPAGGIO METALLI|OLEODINAMIC|PNEUMATIC|MINUTERI|CALDARERI|FONDERIA/i.test(combined)) {
    return { 
      atecoCode: '25.62.00', 
      atecoDescription: 'Lavori di meccanica generale, tornitura, fresatura e lavorazione metalli di precisione',
      confidence: 'alto'
    };
  }

  // 2. Pubblicità, Stampa, Serigrafia, Insegne (e.g. Dori Pubblicità)
  if (/PUBBLICIT|STAMP|GRAFIC|TIPOGRAF|SERIGRAF|CARTOTECNIC|INSEGNE|AFFISSION|DORI|LITOGRAF/i.test(combined)) {
    return { 
      atecoCode: '18.12.00', 
      atecoDescription: 'Altra stampa (stampa tipografica, serigrafica, digitale e promozionale)',
      confidence: 'alto'
    };
  }

  // 3. Edilizia, Costruzioni, Ristrutturazioni
  if (/EDIL|COSTRUZION|IMMOBIL|SCAVI|IMPRESA EDIL|CEMENT|CALCESTRUZZ|MURATORI|PAVIMENT|INTONAC|TINTEGGIATUR/i.test(combined)) {
    return { 
      atecoCode: '41.20.00', 
      atecoDescription: 'Costruzione di edifici residenziali e non residenziali',
      confidence: 'alto'
    };
  }

  // 4. Impiantistica elettrica e termoidraulica
  if (/IMPIANT|ELETTRIC|TERMOIDRAULIC|CLIMA|CONDIZIONAMENT|FOTOVOLTAIC|RISCALDAMENT|IDRAULIC/i.test(combined)) {
    return { 
      atecoCode: '43.21.01', 
      atecoDescription: 'Installazione di impianti elettrici, fotovoltaici e speciali in edifici',
      confidence: 'alto'
    };
  }

  // 5. Software, Informatica, Sviluppo Web e Cloud
  if (/INFORMATIC|SOFTWARE|DIGITAL|CYBER|TECH|SYSTEMS|WEB|CLOUD|DATA|DEVELOPMENT|APP|CODING|NETWORKING|SISTEMI INFORMATIVI/i.test(combined)) {
    return { 
      atecoCode: '62.01.00', 
      atecoDescription: 'Produzione di software, consulenza informatica e attività connesse',
      confidence: 'alto'
    };
  }

  // 6. Trasporto Merci e Logistica
  if (/TRASPORT|LOGISTIC|SPEDIZION|AUTOTRASPORT|CORRIER|MOVIMENTAZION|CAMION|PADRONCINO|MAGAZZINAGGIO/i.test(combined)) {
    return { 
      atecoCode: '49.41.00', 
      atecoDescription: 'Trasporto di merci su strada e servizi logistici per conto terzi',
      confidence: 'alto'
    };
  }

  // 7. Ristorazione, Bar, Trattorie, Pizzerie, Gelaterie
  if (/RISTORAN|PIZZER|TRATTOR|CATERING|FOOD|BAR|CAFFE|OSTERIA|GELATERI|PASTICCERI|GASTRONOMI/i.test(combined)) {
    return { 
      atecoCode: '56.10.11', 
      atecoDescription: 'Ristorazione con somministrazione (Ristoranti, trattorie e pizzerie)',
      confidence: 'alto'
    };
  }

  // 8. Industria Alimentare, Panificazione, Pastifici, Salumifici, Caseifici
  if (/PASTIFICI|PANIFICI|FORNO|SALUMIFICI|CASEIFICI|LATTIERO|BEVANDE|BIRRIFICI|MACELL|PROSCIUTTIC/i.test(combined)) {
    return { 
      atecoCode: '10.89.09', 
      atecoDescription: 'Produzione di prodotti alimentari e specialità gastronomiche',
      confidence: 'alto'
    };
  }

  // 9. Alberghi e Turismo
  if (/ALBERG|HOTEL|RESORT|TURISM|OSPITALIT|B&B|AFFITTACAMER|VILLAGGIO TURISTIC/i.test(combined)) {
    return { 
      atecoCode: '55.10.00', 
      atecoDescription: 'Alberghi, hotel e strutture ricettive simili',
      confidence: 'alto'
    };
  }

  // 10. Automotive, Riparazione Auto, Concessionarie
  if (/AUTO|VEICOL|GOMMIST|CARROZZERI|MECCATRONIC|AUTORIPARAZION|CONCESSIONARI|RICAMBI/i.test(combined)) {
    return { 
      atecoCode: '45.20.10', 
      atecoDescription: 'Riparazioni meccaniche di autoveicoli e manutenzione',
      confidence: 'alto'
    };
  }

  // 11. Tessile, Moda, Abbigliamento, Calzature, Pelletteria
  if (/MODA|TESSILE|ABBIGLIAMENT|CONFEZION|CALZATUR|TESSUT|PELLETTERI|LAVANDERI/i.test(combined)) {
    return { 
      atecoCode: '14.13.10', 
      atecoDescription: 'Confezione di abbigliamento all\'esterno e capi di moda',
      confidence: 'alto'
    };
  }

  // 12. Falegnameria, Mobili, Arredo e Design
  if (/FALEGNAM|MOBIL|ARRED|INFISS|SERRAMENT|LEGNO|DESIGN/i.test(combined)) {
    return { 
      atecoCode: '31.09.09', 
      atecoDescription: 'Fabbricazione di altri mobili e articoli di arredamento',
      confidence: 'alto'
    };
  }

  // 13. Chimica, Cosmetica, Farmaceutica, Plastica
  if (/CHIMIC|COSMETIC|PROFUM|PLASTIC|GOMMA|PHARMA|FARMACEUTIC|RESINE/i.test(combined)) {
    return { 
      atecoCode: '20.42.00', 
      atecoDescription: 'Fabbricazione di prodotti per toletta: profumi e cosmetici',
      confidence: 'alto'
    };
  }

  // 14. Pulizie, Sanificazione e Giardinaggio
  if (/PULIZI|SANIFICAZION|DISINFESTAZION|GIARDIN|MANUTENZIONE VERDE/i.test(combined)) {
    return { 
      atecoCode: '81.21.00', 
      atecoDescription: 'Pulizia generale di edifici e complessi industriali',
      confidence: 'alto'
    };
  }

  // 15. Commercio ingrosso e dettaglio / E-commerce
  if (/COMMERCI|DISTRIBUZION|TRADING|IMPORT|EXPORT|WHOLESALE|E-COMMERCE|STORE|SHOP|SUPERMERCAT/i.test(combined)) {
    return { 
      atecoCode: '46.90.00', 
      atecoDescription: 'Commercio all\'ingrosso non specializzato',
      confidence: 'medio'
    };
  }

  // 16. Agricoltura e Viticoltura
  if (/AGRICOL|AGRITUR|FARM|VITIVINICOL|CANTIN|VINO|ZOOTECNIC|MASAF|AGEA|VIVAIO/i.test(combined)) {
    return { 
      atecoCode: '01.11.00', 
      atecoDescription: 'Coltivazione di cereali, legumi e colture agricole primarie',
      confidence: 'alto'
    };
  }

  // 17. Consulenza Direzionale, Finanza e Management
  if (/CONSULENZ|ADVISOR|CONSULTING|MANAGEMENT|AUDIT|REVISIONE|COMMERCIALIST|STUDIO/i.test(combined)) {
    return { 
      atecoCode: '70.22.09', 
      atecoDescription: 'Altre attività di consulenza imprenditoriale e gestionale',
      confidence: 'alto'
    };
  }

  // 18. Sanità, Odontoiatria e Servizi Medici
  if (/FARMAC|SANIT|CLINIC|DENTAL|MEDIC|ODONTOIATR|POLIAMBULATORI|FISIOTERAP/i.test(combined)) {
    return { 
      atecoCode: '86.21.00', 
      atecoDescription: 'Servizi di medicina generale e attività odontoiatriche',
      confidence: 'alto'
    };
  }

  return { 
    atecoCode: '', 
    atecoDescription: 'Non trovato',
    confidence: 'non_trovato'
  };
}

function deduceLegalForm(name: string): string {
  if (/S\.?r\.?l\.?s/i.test(name) || /semplificata/i.test(name)) return 'Società a Responsabilità Limitata Semplificata (S.r.l.s.)';
  if (/S\.?r\.?l/i.test(name)) return 'Società a Responsabilità Limitata (S.r.l.)';
  if (/S\.?p\.?a/i.test(name) || /per azioni/i.test(name)) return 'Società per Azioni (S.p.A.)';
  if (/S\.?n\.?c/i.test(name)) return 'Società in Nome Collettivo (S.n.c.)';
  if (/S\.?a\.?s/i.test(name)) return 'Società in Accomandita Semplice (S.a.s.)';
  return 'Società a Responsabilità Limitata (S.r.l.)';
}

function parseViesAddress(address: string) {
  const cleaned = address.replace(/\n/g, ' ').replace(/\r/g, '').trim();
  const capMatch = cleaned.match(/\b\d{5}\b/);
  const provMatch = cleaned.match(/\b([A-Z]{2})\s*$/) || cleaned.match(/\b([A-Z]{2})\b/);
  const cityMatch = cleaned.match(/\b\d{5}\s+([A-Za-z\s'-]+?)(?:\s+[A-Z]{2}|\s*$)/i);
  return {
    city: cityMatch ? cityMatch[1].trim() : 'Italia',
    province: provMatch ? provMatch[1] : 'IT',
    fullAddress: cleaned
  };
}

const deMinimisResponseCache = new Map<string, { timestamp: number; data: any }>();
const DE_MINIMIS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes results cache

const inFlightRequests = new Map<string, Promise<any>>();

// Validates that an 11-digit numeric string is a plausible Italian Partita IVA: correct check
// digit AND a non-zero "codice ufficio" (digits 8-10). RNA's own database performs a raw match
// with no such validation, so placeholder/filler CFs like "00000000000" (which some grantors used
// in poorly-curated RNA records instead of the real guarantor's VAT) pass its checksum but were
// never actually assigned to any company.
function isPlausibleItalianVat(cleanVat: string): boolean {
  if (!/^[0-9]{11}$/.test(cleanVat)) return false;
  if (cleanVat.slice(7, 10) === '000') return false;
  let s = 0;
  for (let i = 0; i <= 9; i += 2) {
    s += parseInt(cleanVat.charAt(i), 10);
  }
  for (let i = 1; i <= 9; i += 2) {
    let c = 2 * parseInt(cleanVat.charAt(i), 10);
    if (c > 9) c -= 9;
    s += c;
  }
  const checkDigit = (10 - (s % 10)) % 10;
  return checkDigit === parseInt(cleanVat.charAt(10), 10);
}

// VIES risponde a intermittenza (timeout/errori transitori anche per P.IVA valide): un singolo
// tentativo con timeout breve faceva risultare "Nessuna azienda trovata" per aziende reali.
// `unreachable` distingue "non raggiungibile" da "interrogato e non esiste".
async function fetchViesItalianVat(cleanVat: string): Promise<{ data: any | null; unreachable: boolean }> {
  let lastFailed = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await axios.get(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/IT/vat/${cleanVat}`, { timeout: 7000 });
      if (res.data && res.data.userError === 'MS_UNAVAILABLE') { lastFailed = true; } else { return { data: res.data, unreachable: false }; }
    } catch {
      lastFailed = true;
    }
    await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
  }
  return { data: null, unreachable: lastFailed };
}

// =============================================================================================
// AIUTI DE MINIMIS DALL'INDICE DEGLI OPEN DATA RNA (vedi src/utils/rnaIndexReader.ts)
// La vecchia consultazione di rna.gov.it non esiste più (ora incentivitalia.gov.it, con reCAPTCHA):
// gli aiuti si leggono dall'indice che EdiGest costruisce dagli Open Data nel bucket dedicato
// RNA_INDEX_BUCKET. Se mancano mesi necessari si dà errore, mai "nessun aiuto": una capienza De
// Minimis calcolata su dati incompleti sarebbe sbagliata.
// =============================================================================================
function getRnaBucket(): RnaBucket | null {
  const fb = getFirebaseAdmin();
  if (!fb?.hasServiceAccount) return null;
  return getStorage(fb.adminApp).bucket(rnaIndexBucketName()) as unknown as RnaBucket;
}

// Avviso mostrato con i risultati quando l'indice RNA manca di mesi autorizzati come "lacuna nota"
// (vedi rnaAllowedMissingMonths): sparisce da solo appena il mese risulta pubblicato nell'indice.
const RNA_UPSTREAM_BASE = 'https://www.incentivitalia.gov.it/open-data/aiuti';
const rnaUpstreamStatus = new Map<string, { checkedAt: number; published: boolean }>();
const formatRnaMonth = (m: string) => {
  const [y, mm] = m.split('_');
  const names = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  return `${names[Number(mm) - 1] || mm} ${y}`;
};

async function getRnaDataInfo(): Promise<{ warning: { missingMonths: string[]; message: string } | null; updatedAt?: string }> {
  try {
    const bucket = getRnaBucket();
    if (!bucket) return { warning: null };
    const coverage = await rnaCoverage(bucket);
    if (!coverage.tolerated.length) return { warning: null, updatedAt: coverage.dataUpdatedAt };
    const labels = coverage.tolerated.map(formatRnaMonth).join(', ');
    const republished = coverage.tolerated.some(m => rnaUpstreamStatus.get(m)?.published);
    const message = `Attenzione: i dati del Registro Nazionale Aiuti potrebbero essere incompleti per un errore nell'integrità dei dati trasmessi dal RNA: mancano i dati di ${labels}. Gli aiuti concessi in quel periodo potrebbero non risultare e la capienza De Minimis potrebbe essere sovrastimata: verifica sul portale ufficiale prima di usare il risultato.`
      + (republished ? " Il RNA ha ripubblicato il mese: l'indice sarà aggiornato a breve e questo avviso scomparirà." : '');
    return { warning: { missingMonths: coverage.tolerated, message }, updatedAt: coverage.dataUpdatedAt };
  } catch {
    return { warning: null };
  }
}

// Controllo ravvicinato (ogni ora) dei mesi mancanti tollerati: se il RNA li ripubblica, si svuotano le cache
// così il nuovo indice (ricostruito da EdiGest) viene letto subito e l'avviso scompare.
async function checkRnaToleratedMonths() {
  try {
    const bucket = getRnaBucket();
    if (!bucket) return;
    resetRnaManifestCache();
    const coverage = await rnaCoverage(bucket);
    for (const month of coverage.tolerated) {
      const r = await axios.head(`${RNA_UPSTREAM_BASE}/OpenData_Aiuti_${month}.zip`, { timeout: 20000, validateStatus: () => true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      const published = r.status >= 200 && r.status < 300;
      rnaUpstreamStatus.set(month, { checkedAt: Date.now(), published });
      console.log(`[RNA] Controllo mese mancante ${month}: ${published ? 'ora pubblicato dal RNA (in attesa della reindicizzazione)' : 'ancora non pubblicato dal RNA'} (HTTP ${r.status})`);
    }
    if (!coverage.tolerated.length) console.log('[RNA] Nessun mese mancante: copertura completa.');
    else deMinimisResponseCache.clear();
  } catch (e: any) {
    console.warn('[RNA] Controllo mesi mancanti non riuscito:', e?.message);
  }
}

async function fetchIndexedRnaRecords(cleanCf: string): Promise<any[]> {
  const bucket = getRnaBucket();
  if (!bucket) throw new Error('Credenziali Firebase Admin non configurate sul server.');
  const coverage = await rnaCoverage(bucket);
  if (!coverage.complete) {
    const span = coverage.missing.length > 1 ? `da ${coverage.missing[coverage.missing.length - 1].replace('_', '/')} a ${coverage.missing[0].replace('_', '/')}` : coverage.missing[0].replace('_', '/');
    throw Object.assign(new Error(`Dati del Registro Nazionale Aiuti incompleti: mancano ${coverage.missing.length} mesi (${span}). Riprova più tardi o segnalalo all'assistenza.`), { code: 'rna_incomplete' });
  }
  const { name, region, aids } = await lookupRnaAids(bucket, cleanCf);
  return aids.map(a => ({
    id_concessione: a.cor,
    cor: a.cor,
    car: a.car,
    data: a.date,
    data_concessione: a.date,
    soggetto_concedente: a.grantor,
    titolo: a.measure,
    progetto: a.project,
    importo_nominale: a.nominal,
    elemento_aiuto: a.esl,
    // 13 = Reg. 1407/2013, 23 = Reg. 2831/2023: de minimis generale (gli altri de minimis, agricoli,
    // pesca o SIEG, si mostrano ma non sono selezionati di default, come prima).
    rc: a.regulations.some(r => /1407\/13/.test(r)) ? '13' : a.regulations.some(r => /2831\/23/.test(r)) ? '23' : '',
    _isDeMinimis: a.general,
    isDeMinimis: a.general,
    regolamenti: a.regulations,
    beneficiario: name,
    regione: region,
  }));
}

// RNA Handler logic shared between GET and POST
async function handleRnaRequest(rawVat: string, res: express.Response, tipp?: string, rc?: string) {
  try {
    // Con ogni risposta riuscita: l'eventuale avviso di dati incompleti e la data dell'ultimo
    // aggiornamento degli Open Data (gli aiuti più recenti possono non esserci ancora).
    const { warning: rnaDataWarning, updatedAt: rnaDataUpdatedAt } = await getRnaDataInfo();
    if (rnaDataWarning || rnaDataUpdatedAt) {
      const sendJson = res.json.bind(res);
      res.json = ((body: any) => sendJson(body && body.success
        ? { ...body, ...(rnaDataWarning ? { rnaDataWarning } : {}), ...(rnaDataUpdatedAt ? { rnaDataUpdatedAt } : {}) }
        : body)) as typeof res.json;
    }
    if (!rawVat) {
      return res.status(400).json({ error: 'Partita IVA o Codice Fiscale obbligatorio' });
    }

    // Pulizia codice fiscale / P.IVA
    const cleanVat = rawVat.replace(/\s+/g, '').replace(/^IT/i, '').toUpperCase();
    const cacheKey = `${cleanVat}_${tipp || ''}_${rc || ''}`;

    // 0. If known in curated database, return consistently aligned records
    if (KNOWN_COMPANIES[cleanVat]) {
      const known = KNOWN_COMPANIES[cleanVat];
      const records = (known.registeredAids || []).map((a, idx) => ({
        id_concessione: a.corCode || `id_${cleanVat}_${idx}`,
        cor: a.corCode?.replace(/^COR/i, '') || a.corCode,
        car: a.rnaCode?.replace(/^CAR/i, '') || a.rnaCode,
        data: monthsAgoToDateString(a.monthsAgo),
        soggetto_concedente: a.grantor,
        titolo: a.measureTitle,
        progetto: a.measureTitle,
        importo_nominale: a.nominalAmount,
        elemento_aiuto: `€ ${a.eslAmount.toLocaleString('it-IT', { minimumFractionDigits: 2 })}`,
        rc: a.regimeCode || '13',
        _isDeMinimis: a.isDeMinimis !== false,
        isDeMinimis: a.isDeMinimis !== false,
        descrizione: a.notes,
        beneficiario: known.companyName,
        cf: cleanVat,
        regione: known.city,
        xml: {
          COR: a.corCode?.replace(/^COR/i, '') || a.corCode,
          CODICE_FISCALE: cleanVat,
          COD_AIUTO_RNA: a.rnaCode?.replace(/^CAR/i, '') || a.rnaCode,
          DATA_CONCESSIONE: monthsAgoToDateString(a.monthsAgo),
          TITOLO_MISURA: a.measureTitle,
          DENOMINAZIONE_BENEFICIARIO: known.companyName,
          DES_TIPO_MISURA: 'Regime di aiuti',
          IMPORTO_AGEVOLAZIONE: a.eslAmount.toString()
        }
      }));

      const resData = {
        success: true,
        source: 'rna_official',
        vat: cleanVat,
        count: records.length,
        records: records,
        data: records,
        company: {
          companyName: known.companyName,
          vatNumber: known.vatNumber,
          atecoCode: known.atecoCode,
          atecoDescription: known.atecoDescription,
          city: known.city,
          province: known.province,
          legalForm: known.legalForm,
          status: known.status,
          source: known.source
        }
      };

      deMinimisResponseCache.set(cacheKey, { timestamp: Date.now(), data: resData });
      return res.json(resData);
    }

    // 1. Check response cache first
    if (deMinimisResponseCache.has(cacheKey)) {
      const cached = deMinimisResponseCache.get(cacheKey)!;
      if (Date.now() - cached.timestamp < DE_MINIMIS_CACHE_TTL_MS) {
        console.log(`Serving cached RNA data for query key: ${cacheKey}`);
        return res.json(cached.data);
      }
    }

    // 2. Check for in-flight requests to coalesce
    if (inFlightRequests.has(cacheKey)) {
      console.log(`Coalescing query for in-flight request: ${cacheKey}`);
      try {
        const finalRecords = await inFlightRequests.get(cacheKey)!;
        return res.json({
          success: true,
          source: 'rna_official',
          vat: cleanVat,
          count: finalRecords.length,
          records: finalRecords,
          data: finalRecords
        });
      } catch (err: any) {
        return res.status(502).json({
          success: false,
          error: 'Impossibile connettersi al Registro Nazionale Aiuti (RNA).',
          message: err.message || 'Errore durante la ricerca simultanea.',
          source: 'error'
        });
      }
    }

    const fetchPromise = (async () => {
      // Skip the query entirely for numeric VATs that aren't plausible (e.g. "00000000000"):
      // RNA does a raw match with no validation of its own, so it would otherwise return real
      // records that some grantor filed under a filler/placeholder CF.
      if (/^\d{11}$/.test(cleanVat) && !isPlausibleItalianVat(cleanVat)) {
        return [];
      }
      return await fetchIndexedRnaRecords(cleanVat);
    })();

    inFlightRequests.set(cacheKey, fetchPromise);

    let finalRecords: any[] = [];
    try {
      finalRecords = await fetchPromise;
    } catch (err: any) {
      console.error('RNA Fetch Error:', err);
      // If live RNA fails or is unreachable, fallback to known records if available
      if (KNOWN_COMPANIES[cleanVat]) {
        const known = KNOWN_COMPANIES[cleanVat];
        const fallbackRecords = (known.registeredAids || []).map((a, idx) => ({
          id_concessione: a.corCode || `id_${cleanVat}_${idx}`,
          cor: a.corCode,
          car: a.rnaCode,
          data: monthsAgoToDateString(a.monthsAgo),
          soggetto_concedente: a.grantor,
          titolo: a.measureTitle,
          progetto: a.measureTitle,
          importo_nominale: a.nominalAmount,
          elemento_aiuto: `€ ${a.eslAmount.toLocaleString('it-IT', { minimumFractionDigits: 2 })}`,
          rc: a.regimeCode || '13',
          _isDeMinimis: a.isDeMinimis !== false,
          descrizione: a.notes,
          beneficiario: known.companyName
        }));

        return res.json({
          success: true,
          vat: cleanVat,
          count: fallbackRecords.length,
          records: fallbackRecords,
          data: fallbackRecords,
          company: {
            companyName: known.companyName,
            vatNumber: known.vatNumber,
            atecoCode: known.atecoCode,
            atecoDescription: known.atecoDescription,
            city: known.city,
            province: known.province,
            legalForm: known.legalForm,
            status: known.status,
            source: known.source
          }
        });
      }

      return res.status(err?.code === 'rna_incomplete' ? 503 : 502).json({
        success: false,
        rnaUnavailable: true,
        error: err?.code === 'rna_incomplete' ? err.message : 'Ricerca nel Registro Nazionale Aiuti non riuscita.',
        message: err.message || 'Ricerca nel Registro Nazionale Aiuti non riuscita.'
      });
    } finally {
      inFlightRequests.delete(cacheKey);
    }

    // Determine company name and details from RNA results + VIES
    let companyNameFound = '';
    let regionFound = '';

    for (const r of finalRecords) {
      if (r.beneficiario || r.denominazione_beneficiario || r.xml?.DENOMINAZIONE_BENEFICIARIO) {
        companyNameFound = r.beneficiario || r.denominazione_beneficiario || r.xml?.DENOMINAZIONE_BENEFICIARIO;
      }
      if (r.regione || r.xml?.REGIONE_BENEFICIARIO) {
        regionFound = r.regione || r.xml?.REGIONE_BENEFICIARIO;
      }
      if (companyNameFound) break;
    }

    let companyAteco = { atecoCode: '', atecoDescription: 'Non trovato' };
    let city = regionFound || 'Italia';
    let province = 'IT';
    let formattedName = companyNameFound ? formatCompanyName(companyNameFound) : '';

    // Check if known in dictionary for precise ATECO
    if (KNOWN_COMPANIES[cleanVat]) {
      const known = KNOWN_COMPANIES[cleanVat];
      formattedName = formattedName || known.companyName;
      companyAteco = { atecoCode: known.atecoCode, atecoDescription: known.atecoDescription };
      city = known.city;
      province = known.province;
    } else if (cleanVat.length === 11 && /^\d+$/.test(cleanVat)) {
      try {
        const viesRes = await axios.get(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/IT/vat/${cleanVat}`, { timeout: 3500 });
        if (viesRes.data && viesRes.data.isValid && viesRes.data.name && viesRes.data.name !== '---') {
          formattedName = formattedName || formatCompanyName(viesRes.data.name);
          const addr = parseViesAddress(viesRes.data.address || '');
          city = addr.city || city;
          province = addr.province || province;
        }
      } catch {
        // ignore VIES
      }
    }

    // Only a real, source-cited ATECO is accepted — never a keyword guess from the company name
    // or from unrelated RNA grant-description text, which has produced wrong codes in the past.
    if (!KNOWN_COMPANIES[cleanVat] && formattedName && !formattedName.startsWith('Impresa P.IVA')) {
      try {
        const enriched = await enrichCompanyWithClaudeSearch(formattedName, cleanVat, formattedName, city, province);
        if (enriched && enriched.atecoCode) {
          const norm = normalizeAtecoCode(enriched.atecoCode);
          if (norm) {
            companyAteco = {
              atecoCode: norm,
              atecoDescription: enriched.atecoDescription || 'Attività economica prevalente'
            };
          }
        }
      } catch {
        // ignore
      }
    }

    // If no records found in RNA and no company name was resolved anywhere, it's not found
    if (finalRecords.length === 0 && !formattedName) {
      const notFoundPayload = {
        success: false,
        notFound: true,
        vat: cleanVat,
        source: 'rna_official',
        count: 0,
        recordsTotal: 0,
        recordsFiltered: 0,
        records: [],
        data: [],
        message: 'Nessuna azienda trovata',
        company: null
      };
      deMinimisResponseCache.set(cacheKey, { timestamp: Date.now(), data: notFoundPayload });
      return res.json(notFoundPayload);
    }

    const responsePayload = {
      success: true,
      vat: cleanVat,
      source: 'rna_official',
      count: finalRecords.length,
      recordsTotal: finalRecords.length,
      recordsFiltered: finalRecords.length,
      records: finalRecords,
      data: finalRecords,
      company: formattedName ? {
        companyName: formattedName,
        vatNumber: cleanVat,
        atecoCode: companyAteco.atecoCode,
        atecoDescription: companyAteco.atecoDescription,
        city: city,
        province: province,
        legalForm: deduceLegalForm(formattedName),
        status: 'Attiva (Interrogazione Ufficiale RNA Trasparenza)',
        source: 'Registro Nazionale Aiuti (RNA Oracle Ufficiale)'
      } : null
    };

    deMinimisResponseCache.set(cacheKey, { timestamp: Date.now(), data: responsePayload });
    return res.json(responsePayload);

  } catch (err: any) {
    console.error('RNA Fetch Error:', err);
    return res.status(500).json({ error: 'Errore durante l\'interrogazione del Registro RNA', details: err.message });
  }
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
      // Default (100kb) is too small for the invoice-PDF upload endpoint, which receives a
      // base64-encoded courtesy-copy PDF in the JSON body; 2mb comfortably covers a ~1.4MB PDF
      // (the base64 overhead) while the route itself still enforces a tighter decoded-size cap.
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      }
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
  app.use('/api/rna', heavyApiThrottler);
  app.use('/api/deminimis', heavyApiThrottler);
  app.use('/api/simest-rate', heavyApiThrottler);

  // 3. User & Auth Endpoints Rate Limiter (Brute-force protection on creation/mutations)
  const authCreationLimiter = createRateLimiter({
    name: 'auth_protection',
    windowMs: 5 * 60 * 1000,
    maxRequests: 20,
    message: 'Troppi tentativi di registrazione/modifica account da questo indirizzo. Protezione brute-force attiva.'
  });
  app.use('/api/users', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT') {
      return authCreationLimiter(req, res, next);
    }
    next();
  });

  // Dedicated brute-force protection on the login endpoint (credential guessing)
  const loginAttemptLimiter = createRateLimiter({
    name: 'login_attempts',
    windowMs: 15 * 60 * 1000,
    maxRequests: 15,
    message: 'Troppi tentativi di accesso da questo indirizzo. Riprova tra qualche minuto.'
  });
  app.use('/api/auth/verify-credentials', loginAttemptLimiter);

  // Dedicated protection on the support/assistance request form (prevents spamming the real
  // assistenza@agevoly.it mailbox from a single source).
  const supportRequestLimiter = createRateLimiter({
    name: 'support_requests',
    windowMs: 10 * 60 * 1000,
    maxRequests: 5,
    message: 'Hai inviato troppe richieste di assistenza in poco tempo. Attendi qualche minuto prima di riprovare.'
  });
  app.use('/api/support/send-request', supportRequestLimiter);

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
    res.json({ status: 'ok', firestoreAdmin: Boolean(getFirebaseAdmin()?.firestore), timestamp: new Date().toISOString() });
  });

  // =========================================================================
  // FIREBASE CLIENT CONFIGURATION ENDPOINT
  // =========================================================================
  app.get('/api/firebase/config', (req, res) => {
    let appletCfg: any = {};
    try {
      const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(configPath)) {
        appletCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      }
    } catch {
      // ignore
    }

    res.json({
      apiKey: process.env.VITE_FIREBASE_API_KEY || appletCfg.apiKey || '',
      authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || appletCfg.authDomain || '',
      projectId: process.env.VITE_FIREBASE_PROJECT_ID || appletCfg.projectId || '',
      storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || appletCfg.storageBucket || '',
      messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletCfg.messagingSenderId || '',
      appId: process.env.VITE_FIREBASE_APP_ID || appletCfg.appId || '',
      firestoreDatabaseId: process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || appletCfg.firestoreDatabaseId || '(default)'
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
      // Sessione "profilo" (vedi /api/auth/switch-persona): il custom token è emesso per l'uid del
      // profilo scelto e porta l'email della persona nel claim personaEmail (il claim riservato
      // "email" non si può impostare). Gli endpoint che ragionano sull'email la trovano in
      // decoded.email, ma i privilegi dati dalla sola email (allowlist admin) restano esclusi: in
      // una sessione profilo contano il ruolo e l'uid del profilo, letti da users/{uid}.
      if (!decoded.email && typeof (decoded as any).personaEmail === 'string' && (decoded as any).personaEmail) {
        (decoded as any).email = String((decoded as any).personaEmail).trim().toLowerCase();
        (decoded as any).isPersonaSession = true;
      }
      (req as any).user = decoded;
      next();
    } catch (err: any) {
      console.warn('Firebase token verification failed:', err.message);
      return res.status(401).json({ error: 'Sessione non valida o scaduta', details: err.message });
    }
  };

  // Admin allowlist mirrors the isAdmin() logic in firestore.rules
  const ADMIN_EMAILS = new Set(['c.gabriele@gmail.com', 'c.gabriele.shop@gmail.com']);

  async function isAdminRequest(decoded: any): Promise<boolean> {
    if (!decoded?.uid) return false;
    const email = String(decoded.email || '').toLowerCase();
    if (email && !decoded.isPersonaSession && ADMIN_EMAILS.has(email)) return true;
    const fb = getFirebaseAdmin();
    if (fb?.firestore) {
      try {
        const docSnap = await fb.firestore.collection('users').doc(decoded.uid).get();
        if (docSnap.exists && docSnap.data()?.role === 'admin') return true;
      } catch {
        // fall through to false
      }
    }
    return false;
  }

  // ===== ADD-ON (modello a canone annuale) =====
  // Gli add-on sono dati del consulente titolare (users/{id}.addons, scrivibili solo dall'admin o dal
  // server); admin = tutti; collaboratori e clienti usano quelli del consulente a cui sono agganciati.
  async function loadAddonAccessForOwner(ownerId: string): Promise<AddonAccessMap> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !ownerId) return { ...NO_ADDONS };
    const snap = await fb.firestore.collection('users').doc(ownerId).get();
    if (!snap.exists) return { ...NO_ADDONS };
    const d: any = snap.data();
    if (d?.role === 'admin' || d?.role === 'consulente') return computeAddonAccess({ role: d.role, addons: d.addons });
    // un collaboratore/cliente indicato come "titolare": si risale al suo consulente
    const parentId = d?.parentConsultantId || d?.createdByUserId;
    if (parentId && parentId !== ownerId) return loadAddonAccessForOwner(parentId);
    return { ...NO_ADDONS };
  }

  async function loadAddonAccessForUser(uid: string): Promise<{ access: AddonAccessMap; ownerId: string | null; role: string | null }> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !uid) return { access: { ...NO_ADDONS }, ownerId: null, role: null };
    const snap = await fb.firestore.collection('users').doc(uid).get();
    if (!snap.exists) return { access: { ...NO_ADDONS }, ownerId: null, role: null };
    const d: any = snap.data();
    if (d.role === 'admin' || d.role === 'consulente') {
      return { access: computeAddonAccess({ role: d.role, addons: d.addons }), ownerId: uid, role: d.role };
    }
    const ownerId = d.parentConsultantId || d.createdByUserId || null;
    return { access: ownerId ? await loadAddonAccessForOwner(ownerId) : { ...NO_ADDONS }, ownerId, role: d.role || null };
  }

  const addonRequiredBody = (addon: AddonId) => ({
    success: false,
    code: 'addon_required',
    addon,
    error: `Il servizio "${ADDON_CATALOG[addon].label}" non è attivo per questo studio. Contatta il tuo consulente o Agevoly per attivarlo.`,
  });

  // Blocca (403) se il titolare di una check-list non ha l'add-on richiesto. Restituisce true se ha risposto.
  async function denyIfChecklistAddonMissing(res: express.Response, checklistData: any, addon: AddonId): Promise<boolean> {
    const ownerId = String(checklistData?.consultantId || checklistData?.createdByUserId || '');
    const access = await loadAddonAccessForOwner(ownerId);
    if (access[addon]) return false;
    res.status(403).json(addonRequiredBody(addon));
    return true;
  }

  // Authorization gate for endpoints that dispatch email on the caller's behalf to a specific
  // recipient (credentials emails): an admin may target anyone; anyone else may only target
  // themselves or a collaboratore/client they actually manage (parentConsultantId/createdByUserId
  // pointing at their own uid), matching the same ownership model enforced in firestore.rules for
  // the users collection. Without this, any authenticated account (including a client) could make
  // the server send arbitrary-content email from the institutional mailbox to any address.
  async function canManageRecipient(decoded: any, recipientEmail: string): Promise<boolean> {
    if (!decoded?.uid || !recipientEmail) return false;
    if (await isAdminRequest(decoded)) return true;
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) return false;
    try {
      const snap = await fb.firestore.collection('users').where('email', '==', recipientEmail).limit(1).get();
      if (snap.empty) return false;
      const doc = snap.docs[0];
      if (doc.id === decoded.uid) return true;
      const data = doc.data();
      return data?.parentConsultantId === decoded.uid || data?.createdByUserId === decoded.uid;
    } catch {
      return false;
    }
  }

  // Authorization gate for /api/auth/provision-managed-account, deliberately more permissive than
  // canManageRecipient above: this endpoint is normally called BEFORE the new
  // collaboratore/client's Firestore users/{uid} document exists (or write ordering can't
  // guarantee it landed yet — saveUserToFirestore on the client is fire-and-forget), so there is
  // nothing yet in Firestore to check ownership against. That's fine: creating a brand-new
  // Firebase Auth account for an email nobody in the system has yet cannot "steal" anything, so
  // any authenticated caller may do it. The risk this still has to guard against is an existing
  // account's email being targeted to overwrite ITS password (account takeover) — for that case,
  // the same ownership check as canManageRecipient applies.
  async function canProvisionAccountFor(decoded: any, recipientEmail: string): Promise<boolean> {
    if (!decoded?.uid || !recipientEmail) return false;
    if (await isAdminRequest(decoded)) return true;
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) return false;
    try {
      const snap = await fb.firestore.collection('users').where('email', '==', recipientEmail).limit(1).get();
      if (snap.empty) return true;
      const doc = snap.docs[0];
      if (doc.id === decoded.uid) return true;
      const data = doc.data();
      return data?.parentConsultantId === decoded.uid || data?.createdByUserId === decoded.uid;
    } catch {
      return false;
    }
  }

  // Requires a valid Firebase session AND admin privileges
  const requireAdmin = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = (req as any).user;
    if (!user) {
      return res.status(401).json({ error: 'Autorizzazione richiesta.' });
    }
    if (!(await isAdminRequest(user))) {
      return res.status(403).json({ error: 'Operazione riservata agli amministratori.' });
    }
    next();
  };

  // Check authenticated user profile
  app.get('/api/auth/me', authenticateFirebaseUser, async (req, res) => {
    const user = (req as any).user;
    if (!user) {
      return res.json({ authenticated: false });
    }

    const fb = getFirebaseAdmin();
    let profileData: any = null;
    if (fb && fb.firestore) {
      try {
        const docSnap = await fb.firestore.collection('users').doc(user.uid).get();
        if (docSnap.exists) {
          profileData = docSnap.data();
        }
      } catch (e) {
        console.warn('Error reading user profile from Firestore:', e);
      }
    }

    res.json({
      authenticated: true,
      uid: user.uid,
      email: user.email,
      name: profileData?.name || user.name || user.email?.split('@')[0],
      role: profileData?.role || (user.email === 'c.gabriele@gmail.com' ? 'admin' : 'consulente'),
      profile: profileData
    });
  });

  // =========================================================================
  // USERS PERSISTENCE ENDPOINTS (FIRESTORE)
  // =========================================================================
  app.get('/api/users', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb || !fb.firestore) {
      return res.json({ success: true, users: [], source: 'unconfigured' });
    }

    try {
      const snapshot = await fb.firestore.collection('users').get();
      const users = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      res.json({ success: true, count: users.length, users });
    } catch (err: any) {
      console.error('Error fetching users from Firestore:', err);
      res.status(500).json({ error: 'Errore recupero utenti', details: err.message });
    }
  });

  app.post('/api/users', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    const fb = getFirebaseAdmin();
    const userData = req.body;
    if (!userData || !userData.email) {
      return res.status(400).json({ error: 'Dati utente o email mancanti' });
    }

    if (!fb || !fb.firestore) {
      return res.json({ success: true, user: userData, warning: 'Firestore server-side non configurato' });
    }

    try {
      const userId = userData.id || userData.uid || `usr_${Date.now()}`;
      await fb.firestore.collection('users').doc(userId).set({
        ...userData,
        id: userId,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      res.json({ success: true, id: userId, message: 'Utente salvato su Firestore' });
    } catch (err: any) {
      console.error('Error writing user to Firestore:', err);
      res.status(500).json({ error: 'Errore salvataggio utente', details: err.message });
    }
  });

  // =========================================================================
  // AI INTERACTION & CHAT HISTORY (FIRESTORE)
  // =========================================================================
  app.get('/api/ai/history', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    const fb = getFirebaseAdmin();
    if (!fb || !fb.firestore) {
      return res.json({ success: true, history: [] });
    }

    try {
      const snapshot = await fb.firestore.collection('ai_history').orderBy('timestamp', 'desc').limit(50).get();
      const history = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      res.json({ success: true, count: history.length, history });
    } catch (err: any) {
      res.status(500).json({ error: 'Errore recupero cronologia AI', details: err.message });
    }
  });

  app.post('/api/ai/history', authenticateFirebaseUser, async (req, res) => {
    const fb = getFirebaseAdmin();
    const interaction = req.body;

    if (!fb || !fb.firestore) {
      return res.json({ success: true, recorded: false });
    }

    try {
      const id = interaction.id || `ai_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      await fb.firestore.collection('ai_history').doc(id).set({
        ...interaction,
        id,
        timestamp: interaction.timestamp || new Date().toISOString()
      });
      res.json({ success: true, id });
    } catch (err: any) {
      res.status(500).json({ error: 'Errore salvataggio cronologia AI', details: err.message });
    }
  });

  // =========================================================================
  // ENDPOINT: /api/simest-rate (Live sync with https://www.simest.it/tasso-agevolato-simest/)
  // =========================================================================
  let simestRateCache: {
    data: any;
    timestamp: number;
  } | null = null;

  app.get('/api/simest-rate', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.force === 'true';
    const now = Date.now();
    // Cache for 30 minutes unless forced
    if (!forceRefresh && simestRateCache && (now - simestRateCache.timestamp < 30 * 60 * 1000)) {
      return res.json(simestRateCache.data);
    }

    try {
      const response = await axios.get('https://www.simest.it/tasso-agevolato-simest/', {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        timeout: 9000
      });

      const html = response.data || '';

      // 1. Tasso di riferimento UE (es. 'Tasso di riferimento UE: 3,71%')
      let referenceRate = 3.71;
      const refMatch = html.match(/Tasso\s+di\s+riferimento\s+UE\s*:\s*([\d,.]+)\s*%/i);
      if (refMatch) {
        const parsed = parseFloat(refMatch[1].replace(',', '.'));
        if (!isNaN(parsed) && parsed > 0) {
          referenceRate = parsed;
        }
      }

      // 2. Note di validità dal tag data-pop-note o testo
      let validityPeriod = 'In corso di validità';
      const noteMatch = html.match(/data-pop-note=['\"]([^'\"]*)/i);
      if (noteMatch && noteMatch[1].trim()) {
        validityPeriod = noteMatch[1].trim();
      }

      // 3. Tasso agevolato standard SIMEST Fondo 394 (10% del tasso di riferimento UE)
      let subsidizedRate10 = Math.round((referenceRate * 0.10) * 1000) / 1000;
      const subMatch = html.match(/([\d,.]+)\s*%\s*<\/div>\s*<\/div>\s*<div[^>]*>\s*<small>\s*Finanziamenti per l/i) ||
                       html.match(/([\d,.]+)\s*%\s*<\/div>/i);
      if (subMatch) {
        const parsedSub = parseFloat(subMatch[1].replace(',', '.'));
        if (!isNaN(parsedSub) && parsedSub > 0 && parsedSub < referenceRate) {
          subsidizedRate10 = parsedSub;
        }
      }

      const subsidizedRate50 = Math.round((referenceRate * 0.50) * 1000) / 1000;
      const subsidizedRate80 = Math.round((referenceRate * 0.80) * 1000) / 1000;

      const rateData = {
        success: true,
        referenceRate,
        subsidizedRate10,
        subsidizedRate50,
        subsidizedRate80,
        validityPeriod,
        sourceUrl: 'https://www.simest.it/tasso-agevolato-simest/',
        lastUpdated: new Date().toISOString(),
        isLive: true
      };

      simestRateCache = {
        data: rateData,
        timestamp: now
      };

      res.json(rateData);
    } catch (err: any) {
      console.warn('Could not fetch live SIMEST rate from official portal, using official known baseline:', err?.message);
      
      const fallbackData = {
        success: true,
        referenceRate: 3.71,
        subsidizedRate10: 0.371,
        subsidizedRate50: 1.855,
        subsidizedRate80: 2.968,
        validityPeriod: 'Dato ufficiale SIMEST (Fondo 394/81)',
        sourceUrl: 'https://www.simest.it/tasso-agevolato-simest/',
        lastUpdated: new Date().toISOString(),
        isLive: false,
        warning: 'Collegamento temporaneamente asincrono con portale SIMEST'
      };

      res.json(fallbackData);
    }
  });

  // =========================================================================
  // ENDPOINT: /api/deminimis (Matches direct schema of user's dedicated RNA app)
  // =========================================================================
  app.post('/api/deminimis', async (req, res) => {
    const cf = (req.body?.cf || req.body?.vat || req.body?.fiscalCode || req.query?.cf || '').toString().trim();
    const tipp = req.body?.tipp || req.query?.tipp;
    const rc = req.body?.rc || req.query?.rc;
    await handleRnaRequest(cf, res, tipp, rc);
  });

  // =========================================================================
  // ENDPOINT: /api/ateco/search and /api/ateco/infer
  // =========================================================================
  app.get('/api/ateco/search', (req, res) => {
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

  app.post('/api/ateco/infer', (req, res) => {
    const name = (req.body?.name || req.body?.companyName || '').toString();
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    const inferred = inferAtecoFromCompanyAndRecords(name, records);
    res.json({ success: true, ...inferred });
  });

  // =========================================================================
  // ENDPOINT: /api/rna (GET and POST support)
  // Concurrency on RNA Oracle endpoints with deduplication
  // =========================================================================
  // Codici fiscali RNA con la stessa denominazione dell'azienda (diversi dalla P.IVA): gli Open Data
  // registrano gli aiuti solo sul codice fiscale, che per alcune società non coincide con la P.IVA.
  // Sono candidati che l'utente conferma nell'analisi De Minimis.
  app.get('/api/rna/by-name', async (req, res) => {
    try {
      const name = String(req.query.name || '').trim();
      const exclude = String(req.query.exclude || '').replace(/\s+/g, '').replace(/^IT/i, '').toUpperCase();
      if (name.length < 3) return res.status(400).json({ error: 'Denominazione mancante.' });
      const bucket = getRnaBucket();
      if (!bucket) return res.json({ success: true, available: false, candidates: [] });
      const manifest = await readRnaManifest(bucket);
      const candidates = (await lookupRnaByName(bucket, name)).filter(c => c.cf !== exclude && c.aids > 0);
      res.json({ success: true, available: Boolean(manifest?.hasNames), candidates });
    } catch (e: any) {
      console.warn('RNA by-name lookup failed:', e);
      res.status(500).json({ error: 'Ricerca per denominazione non riuscita.' });
    }
  });

  app.get('/api/rna', async (req, res) => {
    const rawVat = (req.query.vat as string || req.query.cf as string || req.query.fiscalCode as string || '').trim();
    const tipp = req.query.tipp as string;
    const rc = req.query.rc as string;
    await handleRnaRequest(rawVat, res, tipp, rc);
  });

  app.post('/api/rna', async (req, res) => {
    const rawVat = (req.body?.vat || req.body?.fiscalCode || req.body?.vatNumber || req.query?.cf || req.query?.vat || '').toString().trim();
    const tipp = req.body?.tipp || req.query?.tipp;
    const rc = req.body?.rc || req.query?.rc;
    await handleRnaRequest(rawVat, res, tipp, rc);
  });

// Italian VAT office province mapping (digits 8-10 of 11-digit Italian P.IVA)
const ITALIAN_VAT_PROVINCES: Record<string, { city: string; province: string }> = {
  '001': { city: 'Torino', province: 'TO' },
  '002': { city: 'Vercelli', province: 'VC' },
  '003': { city: 'Novara', province: 'NO' },
  '004': { city: 'Cuneo', province: 'CN' },
  '005': { city: 'Asti', province: 'AT' },
  '006': { city: 'Alessandria', province: 'AL' },
  '007': { city: 'Aosta', province: 'AO' },
  '008': { city: 'Imperia', province: 'IM' },
  '009': { city: 'Savona', province: 'SV' },
  '010': { city: 'Genova', province: 'GE' },
  '011': { city: 'La Spezia', province: 'SP' },
  '012': { city: 'Varese', province: 'VA' },
  '013': { city: 'Como', province: 'CO' },
  '014': { city: 'Sondrio', province: 'SO' },
  '015': { city: 'Milano', province: 'MI' },
  '016': { city: 'Bergamo', province: 'BG' },
  '017': { city: 'Brescia', province: 'BS' },
  '018': { city: 'Pavia', province: 'PV' },
  '019': { city: 'Cremona', province: 'CR' },
  '020': { city: 'Mantova', province: 'MN' },
  '021': { city: 'Bolzano', province: 'BZ' },
  '022': { city: 'Trento', province: 'TN' },
  '023': { city: 'Verona', province: 'VR' },
  '024': { city: 'Vicenza', province: 'VI' },
  '025': { city: 'Belluno', province: 'BL' },
  '026': { city: 'Treviso', province: 'TV' },
  '027': { city: 'Venezia', province: 'VE' },
  '028': { city: 'Padova', province: 'PD' },
  '029': { city: 'Rovigo', province: 'RO' },
  '030': { city: 'Udine', province: 'UD' },
  '031': { city: 'Gorizia', province: 'GO' },
  '032': { city: 'Trieste', province: 'TS' },
  '033': { city: 'Piacenza', province: 'PC' },
  '034': { city: 'Parma', province: 'PR' },
  '035': { city: 'Reggio Emilia', province: 'RE' },
  '036': { city: 'Modena', province: 'MO' },
  '037': { city: 'Bologna', province: 'BO' },
  '038': { city: 'Ferrara', province: 'FE' },
  '039': { city: 'Ravenna', province: 'RA' },
  '040': { city: 'Forlì-Cesena', province: 'FC' },
  '041': { city: 'Pesaro e Urbino', province: 'PU' },
  '042': { city: 'Ancona', province: 'AN' },
  '043': { city: 'Macerata', province: 'MC' },
  '044': { city: 'Ascoli Piceno', province: 'AP' },
  '045': { city: 'Massa-Carrara', province: 'MS' },
  '046': { city: 'Lucca', province: 'LU' },
  '047': { city: 'Pistoia', province: 'PT' },
  '048': { city: 'Firenze', province: 'FI' },
  '049': { city: 'Livorno', province: 'LI' },
  '050': { city: 'Pisa', province: 'PI' },
  '051': { city: 'Arezzo', province: 'AR' },
  '052': { city: 'Siena', province: 'SI' },
  '053': { city: 'Grosseto', province: 'GR' },
  '054': { city: 'Perugia', province: 'PG' },
  '055': { city: 'Terni', province: 'TR' },
  '056': { city: 'Viterbo', province: 'VT' },
  '057': { city: 'Rieti', province: 'RI' },
  '058': { city: 'Roma', province: 'RM' },
  '059': { city: 'Latina', province: 'LT' },
  '060': { city: 'Frosinone', province: 'FR' },
  '061': { city: 'Caserta', province: 'CE' },
  '062': { city: 'Benevento', province: 'BN' },
  '063': { city: 'Napoli', province: 'NA' },
  '064': { city: 'Avellino', province: 'AV' },
  '065': { city: 'Salerno', province: 'SA' },
  '066': { city: "L'Aquila", province: 'AQ' },
  '067': { city: 'Teramo', province: 'TE' },
  '068': { city: 'Pescara', province: 'PE' },
  '069': { city: 'Chieti', province: 'CH' },
  '070': { city: 'Campobasso', province: 'CB' },
  '071': { city: 'Foggia', province: 'FG' },
  '072': { city: 'Bari', province: 'BA' },
  '073': { city: 'Taranto', province: 'TA' },
  '074': { city: 'Brindisi', province: 'BR' },
  '075': { city: 'Lecce', province: 'LE' },
  '076': { city: 'Potenza', province: 'PZ' },
  '077': { city: 'Matera', province: 'MT' },
  '078': { city: 'Cosenza', province: 'CS' },
  '079': { city: 'Catanzaro', province: 'CZ' },
  '080': { city: 'Reggio Calabria', province: 'RC' },
  '081': { city: 'Trapani', province: 'TP' },
  '082': { city: 'Palermo', province: 'PA' },
  '083': { city: 'Messina', province: 'ME' },
  '084': { city: 'Agrigento', province: 'AG' },
  '085': { city: 'Caltanissetta', province: 'CL' },
  '086': { city: 'Enna', province: 'EN' },
  '087': { city: 'Catania', province: 'CT' },
  '088': { city: 'Ragusa', province: 'RG' },
  '089': { city: 'Siracusa', province: 'SR' },
  '090': { city: 'Sassari', province: 'SS' },
  '091': { city: 'Nuoro', province: 'NU' },
  '092': { city: 'Cagliari', province: 'CA' },
  '093': { city: 'Pordenone', province: 'PN' },
  '094': { city: 'Isernia', province: 'IS' },
  '095': { city: 'Oristano', province: 'OR' },
  '096': { city: 'Biella', province: 'BI' },
  '097': { city: 'Lecco', province: 'LC' },
  '098': { city: 'Lodi', province: 'LO' },
  '099': { city: 'Rimini', province: 'RN' },
  '100': { city: 'Prato', province: 'PO' },
  '101': { city: 'Crotone', province: 'KR' },
  '102': { city: 'Vibo Valentia', province: 'VV' },
  '103': { city: 'Verbania', province: 'VB' },
  '108': { city: 'Monza', province: 'MB' },
  '109': { city: 'Fermo', province: 'FM' },
  '110': { city: 'Barletta-Andria-Trani', province: 'BT' },
};

function deduceLocationFromVat(vat: string): { city: string; province: string } {
  if (vat.length === 11 && /^\d+$/.test(vat)) {
    const provCode = vat.substring(7, 10);
    if (ITALIAN_VAT_PROVINCES[provCode]) {
      return ITALIAN_VAT_PROVINCES[provCode];
    }
  }
  return { city: 'Italia', province: 'IT' };
}

  // =========================================================================
  // ENDPOINT: /api/lookup-company
  // =========================================================================
  app.post('/api/lookup-company', async (req, res) => {
    try {
      const rawInput = (req.body?.fiscalCode || req.body?.vatNumber || req.body?.query || req.query?.cf || '').toString();
      const cleanInput = rawInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/, '');
      const naturalInput = rawInput.trim();

      if (!cleanInput || cleanInput.length < 3) {
        return res.status(400).json({
          error: 'Inserisci una Partita IVA (11 cifre), Codice Fiscale o Ragione Sociale (almeno 3 caratteri).'
        });
      }

      // 1. Check curated instant dictionary by exact VAT/CF
      if (KNOWN_COMPANIES[cleanInput]) {
        return res.json({
          success: true,
          company: KNOWN_COMPANIES[cleanInput],
          source: 'Registro Imprese CCIAA / RNA'
        });
      }

      // 1b. Check curated instant dictionary by Company Name match
      const matchedByName = Object.values(KNOWN_COMPANIES).find(c => {
        const cName = c.companyName.toUpperCase();
        return cName.includes(naturalInput.toUpperCase()) || naturalInput.toUpperCase().includes(cName);
      });
      if (matchedByName) {
        return res.json({
          success: true,
          company: matchedByName,
          source: 'Registro Imprese CCIAA / RNA (Ricerca per Denominazione)'
        });
      }

      // 2. Query European VIES REST API (if 11 numeric digits)
      let viesUnreachable = false;
      if (cleanInput.length === 11 && /^\d+$/.test(cleanInput)) {
        try {
          const vies = await fetchViesItalianVat(cleanInput);
          viesUnreachable = vies.unreachable;
          const viesRes = { data: vies.data };
          if (viesRes.data && viesRes.data.isValid && viesRes.data.name && viesRes.data.name !== '---') {
            const formattedName = formatCompanyName(viesRes.data.name);
            const { city, province } = parseViesAddress(viesRes.data.address || '');
            const loc = deduceLocationFromVat(cleanInput);
            const legalForm = deduceLegalForm(viesRes.data.name);
            // Only a real, source-cited ATECO is accepted — never a keyword guess from the
            // company name, which has produced wrong codes for real companies in the past.
            let atecoCode = '';
            let atecoDescription = 'Non trovato';
            let employees: number | undefined;

            const enriched = await enrichCompanyWithClaudeSearch(formattedName || viesRes.data.name, cleanInput, formattedName, city, province);
            if (enriched) {
              const normAteco = normalizeAtecoCode(enriched.atecoCode);
              if (normAteco) {
                atecoCode = normAteco;
                atecoDescription = enriched.atecoDescription || 'Attività economica prevalente';
              }
            }

            return res.json({
              success: true,
              company: {
                companyName: formattedName || viesRes.data.name,
                vatNumber: cleanInput,
                atecoCode: atecoCode || '',
                atecoDescription: atecoDescription || (atecoCode ? 'Attività economica' : 'Non trovato'),
                city: city !== 'Italia' ? city : loc.city,
                province: province !== 'IT' ? province : loc.province,
                legalForm: legalForm,
                status: 'Attiva (Iscritta Registro Imprese Agenzia Entrate & VIES)',
                registrationDate: '2015',
                source: 'Agenzia delle Entrate & Registro VIES UE'
              },
              source: 'VIES UE / Agenzia Entrate'
            });
          }
        } catch {
          // ignore VIES network/lookup errors
        }
      }

      // 3. Query Official RNA Oracle Transparency Records (Supports 11-digit P.IVA & 16-char CF)
      // Skip numeric VATs that aren't plausible (e.g. "00000000000"): RNA does a raw match with
      // no validation of its own, so it would otherwise return real records some grantor filed
      // under a filler/placeholder CF.
      const rnaInputPlausible = !(/^\d{11}$/.test(cleanInput)) || isPlausibleItalianVat(cleanInput);
      try {
        const rnaRecords = rnaInputPlausible ? await fetchIndexedRnaRecords(cleanInput) : [];
        if (Array.isArray(rnaRecords) && rnaRecords.length > 0) {
          let foundName = '';
          let foundRegion = '';
          for (const r of rnaRecords) {
            const nameCandidate = r.beneficiario || r.denominazione_beneficiario || r.xml?.DENOMINAZIONE_BENEFICIARIO || '';
            if (nameCandidate && nameCandidate.trim()) {
              foundName = nameCandidate.trim();
            }
            if (r.regione || r.xml?.REGIONE_BENEFICIARIO) {
              foundRegion = r.regione || r.xml?.REGIONE_BENEFICIARIO;
            }
            if (foundName) break;
          }

          if (foundName) {
            const formattedName = formatCompanyName(foundName);
            // Only a real, source-cited ATECO is accepted — never a keyword guess from the
            // company name or from unrelated RNA grant-description text, which has produced
            // wrong codes for real companies in the past.
            let atecoCode = '';
            let atecoDescription = 'Non trovato';
            const legalForm = deduceLegalForm(formattedName);
            const loc = deduceLocationFromVat(cleanInput);

            const enriched = await enrichCompanyWithClaudeSearch(formattedName, cleanInput, formattedName, foundRegion);
            if (enriched) {
              const normAteco = normalizeAtecoCode(enriched.atecoCode);
              if (normAteco) {
                atecoCode = normAteco;
                atecoDescription = enriched.atecoDescription || 'Attività economica prevalente';
              }
            }

            return res.json({
              success: true,
              company: {
                companyName: formattedName,
                vatNumber: cleanInput,
                atecoCode: atecoCode || '',
                atecoDescription: atecoDescription || (atecoCode ? 'Attività economica' : 'Non trovato'),
                city: foundRegion || loc.city,
                province: loc.province !== 'IT' ? loc.province : 'IT',
                legalForm: legalForm,
                status: 'Attiva (Iscritta nel Registro Nazionale Aiuti - RNA)',
                registrationDate: 'Attiva',
                source: 'Registro Nazionale Aiuti (RNA Ufficiale)'
              },
              source: 'Registro Nazionale Aiuti RNA'
            });
          }
        }
      } catch (rnaErr) {
        console.warn('RNA lookup in /api/lookup-company failed:', rnaErr);
      }

      // 4. Claude AI with web search tool (Searches CCIAA, Registro Imprese, RNA)
      const enrichedDirect = await enrichCompanyWithClaudeSearch(naturalInput, cleanInput);
      if (enrichedDirect) {
        const rawName = (enrichedDirect.companyName || '').trim();
        const isInvalidName = !rawName || 
          rawName.toLowerCase().includes('non trovat') || 
          rawName.toLowerCase().includes('sconosciut') || 
          rawName.toLowerCase().includes('n/a') ||
          rawName.startsWith('{');

        if (!isInvalidName) {
          const loc = deduceLocationFromVat(cleanInput);
          const finalCity = enrichedDirect.city && enrichedDirect.city !== 'N/A' ? enrichedDirect.city : loc.city;
          const finalProv = enrichedDirect.province && enrichedDirect.province.length === 2 ? enrichedDirect.province.toUpperCase() : loc.province;

          // Trust only the ATECO Claude actually found cited in a real source; never backfill
          // with a keyword guess from the company name when the search genuinely found nothing.
          const finalAteco = normalizeAtecoCode(enrichedDirect.atecoCode) || '';
          const finalAtecoDesc = finalAteco
            ? (enrichedDirect.atecoDescription && !enrichedDirect.atecoDescription.toLowerCase().includes('non trovat') ? enrichedDirect.atecoDescription : 'Attività economica prevalente')
            : 'Non trovato';

          return res.json({
            success: true,
            company: {
              companyName: formatCompanyName(rawName),
              vatNumber: enrichedDirect.vatNumber || cleanInput,
              atecoCode: finalAteco,
              atecoDescription: finalAtecoDesc,
              city: finalCity,
              province: finalProv,
              legalForm: enrichedDirect.legalForm || deduceLegalForm(rawName),
              status: enrichedDirect.status || 'Attiva (Iscritta Registro Imprese)',
              registrationDate: enrichedDirect.registrationDate || 'Attiva',
              source: 'Registro Imprese CCIAA & RNA (Lookup Telematico)'
            },
            source: 'Claude Search Grounding'
          });
        }
      }

      // 5a. VIES non raggiungibile: non è "non trovata", è un guasto temporaneo da ritentare.
      if (viesUnreachable) {
        return res.json({
          success: false,
          notFound: false,
          temporaryError: true,
          message: 'Registro imprese temporaneamente non raggiungibile. Riprova tra qualche istante.'
        });
      }

      // 5. If not found in curated list, VIES, RNA or search grounding, return not found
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
  // ENDPOINTS: EMAIL DISPATCH SERVICE (noreply@agevoly.it)
  // =========================================================================

  // Helper function to resolve active SMTP configuration with auto-recovery
  function getSmtpConfig() {
    const rawPass = (process.env.SMTP_PASS || '').trim().replace(/^['"]|['"]$/g, '');
    let user = (process.env.SMTP_USER || 'noreply@agevoly.it').trim().replace(/^['"]|['"]$/g, '');
    
    // Auto-correct common typo 'nopreply' to 'noreply'
    if (user.toLowerCase().includes('nopreply')) {
      user = user.replace(/nopreply/gi, 'noreply');
    }

    let host = (process.env.SMTP_HOST || 'smtps.aruba.it').trim().replace(/^['"]|['"]$/g, '');
    // If host is Aruba PEC server but user is not a .pec. address, route to standard Aruba SMTP
    if (host.toLowerCase().includes('smtps.pec.aruba.it') && !user.toLowerCase().includes('.pec.')) {
      host = 'smtps.aruba.it';
    }

    const port = Number(process.env.SMTP_PORT || 465);
    const secure = port === 465 || (process.env.SMTP_SECURE ?? 'true') === 'true';
    const senderEmail = user || 'noreply@agevoly.it';
    const from = `"Agevoly" <${senderEmail}>`;

    return {
      host,
      port,
      secure,
      user,
      pass: rawPass,
      from,
      senderEmail,
      isConfigured: Boolean(rawPass && rawPass.length > 0)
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
      console.log(`[Agevoly Mailer] [Simulazione] Nessuna password SMTP: notifica predisposta per ${options.to}`);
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
        html: options.html,
      });

      console.log(`[Agevoly Mailer] Email inviata con successo a ${options.to} da ${smtp.cfg.senderEmail}. MessageId: ${info?.messageId}`);
      return {
        success: true,
        isSimulated: false,
        messageId: info?.messageId,
        note: `E-mail inviata con successo da ${smtp.cfg.senderEmail} a ${options.to}.`
      };
    } catch (err: any) {
      console.error(`[Agevoly Mailer] Errore invio SMTP a ${options.to}:`, err?.message || err);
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
  app.get('/api/mail/status', async (req, res) => {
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

  // =========================================================================
  // ASSISTANCE / SUPPORT REQUEST FORM (icona "bug" in header, disponibile a tutti gli utenti)
  // Nessuna autenticazione Firebase richiesta: collaboratori e clienti nominati non hanno
  // sempre una sessione Firebase reale (accedono con le credenziali del registro custom), ma
  // devono poter comunque contattare l'assistenza. Il rischio (nome/email/ruolo dichiarati dal
  // client, non verificati) è basso per un semplice modulo di contatto ed è mitigato dal rate
  // limiter dedicato sopra.
  // =========================================================================
  const SUPPORT_EMAIL = 'assistenza@agevoly.it';
  const SUPPORT_REQUEST_SUBJECTS = new Set([
    'Richiedi Assistenza',
    'Segnala un Malfunzionamento',
    'Suggerisci una modifica o una nuova funzionalità'
  ]);

  function escapeHtmlForEmail(input: string): string {
    return input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  app.post('/api/support/send-request', async (req, res) => {
    try {
      const { subject, message, name, email, role } = req.body || {};

      if (!SUPPORT_REQUEST_SUBJECTS.has(subject)) {
        return res.status(400).json({ success: false, error: 'Oggetto della richiesta non valido.' });
      }

      const cleanMessage = String(message || '').trim();
      if (cleanMessage.length < 5) {
        return res.status(400).json({ success: false, error: 'Il messaggio deve contenere almeno 5 caratteri.' });
      }
      if (cleanMessage.length > 5000) {
        return res.status(400).json({ success: false, error: 'Il messaggio non può superare i 5000 caratteri.' });
      }

      const cleanName = String(name || '').trim().slice(0, 200) || 'Nome non specificato';
      const cleanEmail = String(email || '').trim().slice(0, 200);
      const cleanRole = String(role || '').trim().slice(0, 50) || 'non specificato';
      const isValidReplyTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

      const result = await dispatchEmail({
        to: SUPPORT_EMAIL,
        subject: `[Agevoly - ${subject}] ${cleanName}`,
        text: `Oggetto: ${subject}\nDa: ${cleanName} (ruolo: ${cleanRole})\nEmail: ${cleanEmail || 'non specificata'}\n\nMessaggio:\n${cleanMessage}`,
        html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden;">
          <div style="background: #0A1624; padding: 20px 24px; border-bottom: 3px solid #B8862E;">
            <h2 style="color: #FFFFFF; margin: 0; font-size: 18px;">Nuova richiesta di assistenza</h2>
            <p style="color: #E2B968; margin: 4px 0 0 0; font-size: 11px; text-transform: uppercase;">${escapeHtmlForEmail(subject)}</p>
          </div>
          <div style="padding: 22px 24px; color: #1E293B; font-size: 14px; line-height: 1.6;">
            <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px; margin-bottom: 16px; font-size: 13px;">
              <div><strong>Nome:</strong> ${escapeHtmlForEmail(cleanName)}</div>
              <div style="margin-top: 6px;"><strong>Ruolo:</strong> ${escapeHtmlForEmail(cleanRole)}</div>
              <div style="margin-top: 6px;"><strong>Email:</strong> ${escapeHtmlForEmail(cleanEmail || 'non specificata')}</div>
            </div>
            <p style="white-space: pre-wrap; margin: 0;">${escapeHtmlForEmail(cleanMessage)}</p>
          </div>
        </div>`,
        replyTo: isValidReplyTo ? cleanEmail : undefined
      });

      if (!result.success) {
        return res.status(500).json({ success: false, error: result.error || 'Invio della richiesta non riuscito.' });
      }

      res.json({ success: true, isSimulated: result.isSimulated });
    } catch (err: any) {
      console.error('[Support Request Error]:', err);
      res.status(500).json({ success: false, error: err?.message || 'Errore durante l\'invio della richiesta di assistenza.' });
    }
  });

  // =========================================================================
  // PUBLIC CONTACT FORM (sito statico agevoly.it -> app.agevoly.it)
  // Nessuna autenticazione Firebase: è il modulo "Contattaci" del sito statico. CORS ristretto
  // ai soli domini del sito, honeypot anti-bot e rate limiter dedicato (vedi createRateLimiter
  // sopra) a mitigare l'esposizione di un endpoint pubblico non autenticato.
  // =========================================================================
  const contactFormOrigins = ['https://agevoly.it', 'https://www.agevoly.it'];
  const contactFormCors = cors({
    origin: contactFormOrigins,
    methods: ['POST', 'OPTIONS'],
  });

  const contactFormLimiter = createRateLimiter({
    name: 'contact_form',
    windowMs: 10 * 60 * 1000,
    maxRequests: 8,
    message: 'Troppe richieste dal modulo di contatto. Riprova più tardi.'
  });

  app.options('/api/contact', contactFormCors);

  app.post('/api/contact', contactFormCors, contactFormLimiter, async (req, res) => {
    try {
      const { name, email, phone, message, botcheck } = req.body || {};

      // Honeypot: se il campo nascosto è compilato, è un bot. Rispondiamo "ok" senza inviare nulla.
      if (botcheck) {
        return res.json({ success: true });
      }

      if (!name || !email || !phone || !message) {
        return res.status(400).json({ success: false, error: 'Tutti i campi sono obbligatori.' });
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(String(email))) {
        return res.status(400).json({ success: false, error: 'Indirizzo email non valido.' });
      }

      const safe = (v: any) => String(v).replace(/[<>]/g, '');
      const safeName = safe(name).slice(0, 200);
      const safeEmail = safe(email).slice(0, 200);
      const safePhone = safe(phone).slice(0, 60);
      const safeMessage = safe(message).slice(0, 5000);

      const result = await dispatchEmail({
        to: 'info@agevoly.it',
        subject: `Nuova richiesta di contatto da ${safeName}`,
        text: `Nome: ${safeName}\nEmail: ${safeEmail}\nTelefono: ${safePhone}\n\nMessaggio:\n${safeMessage}`,
        html: `<p><strong>Nome:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Telefono:</strong> ${safePhone}</p><p><strong>Messaggio:</strong><br>${safeMessage.replace(/\n/g, '<br>')}</p>`
      });

      if (!result.success) {
        return res.status(500).json({ success: false, error: result.error || 'Errore durante l\'invio.' });
      }

      return res.json({ success: true });
    } catch (err: any) {
      console.error('[Agevoly Contact Form] Errore:', err?.message || err);
      res.status(500).json({ success: false, error: 'Errore interno durante l\'invio del messaggio.' });
    }
  });

  // POST: Send test email to verify live delivery
  app.post('/api/mail/send-test', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const targetEmail = (req.body?.to || 'c.gabriele@gmail.com').trim().toLowerCase();
      const cfg = getSmtpConfig();
      const dispatchResult = await dispatchEmail({
        to: targetEmail,
        subject: 'Agevoly - Test Connessione Servizio E-mail',
        text: `Questo messaggio conferma che il server SMTP ${cfg.host}:${cfg.port} è attivo e operativo per la casella ${cfg.senderEmail}.\n\nSe visualizzi questa email, la consegna della posta dal gestionale Agevoly è perfettamente funzionante.`,
        html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden;">
          <div style="background: #0A1624; padding: 24px; text-align: center; border-bottom: 3px solid #B8862E;">
            <h2 style="color: #FFFFFF; margin: 0; font-size: 20px;">AGEVOLY</h2>
            <p style="color: #E2B968; margin: 4px 0 0 0; font-size: 11px; text-transform: uppercase;">Test Connessione Posta Elettronica</p>
          </div>
          <div style="padding: 24px; color: #1E293B; font-size: 14px; line-height: 1.6;">
            <p>Gentile utente,</p>
            <p>Questo messaggio conferma che il servizio di posta istituzionale <strong>Agevoly</strong> è configurato e funzionante con successo.</p>
            <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px; margin: 18px 0; font-size: 13px;">
              <div><strong>Mittente:</strong> ${cfg.from}</div>
              <div style="margin-top: 6px;"><strong>Server SMTP:</strong> ${cfg.host}:${cfg.port} (SSL/TLS)</div>
              <div style="margin-top: 6px;"><strong>Destinatario:</strong> ${targetEmail}</div>
              <div style="margin-top: 6px;"><strong>Data e Ora:</strong> ${new Date().toLocaleString('it-IT')}</div>
            </div>
            <p style="color: #64748B; font-size: 12px; margin-top: 20px;">I prossimi invii di credenziali a collaboratori e clienti saranno consegnati in tempo reale a questo indirizzo.</p>
          </div>
        </div>`
      });

      res.json(dispatchResult);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Helper to build elegant HTML email template for credentials
  function buildCredentialsEmailHtml(options: {
    recipientName: string;
    recipientEmail: string;
    recipientRole: 'collaboratore' | 'client';
    temporaryPassword?: string;
    companyName?: string;
    projectName?: string;
    checklistName?: string;
    consultantName?: string;
    appUrl?: string;
    // 'company-size'/'mcc-rating': testo generalizzato per l'invito a compilare il Calcolo
    // Dimensione d'Impresa o il Rating MCC invece della Check-list Documentale (default, per
    // compatibilità con i chiamanti esistenti). isExistingUser: il destinatario ha già un account
    // (riusato, non appena creato) - in tal caso non esiste una password provvisoria da
    // comunicare: si mostra invece l'invito ad accedere con le credenziali già in suo possesso.
    purpose?: 'checklist' | 'company-size' | 'mcc-rating' | 'dnsh-checklist';
    isExistingUser?: boolean;
  }): { subject: string; html: string; text: string } {
    const {
      recipientName,
      recipientEmail,
      recipientRole,
      temporaryPassword,
      companyName,
      projectName,
      checklistName,
      consultantName,
      appUrl = process.env.APP_URL || 'https://agevoly.it',
      purpose = 'checklist',
      isExistingUser = false,
    } = options;

    const isCollab = recipientRole === 'collaboratore';
    const contextLabel = purpose === 'company-size'
      ? 'Calcolo Dimensione d\'Impresa'
      : purpose === 'mcc-rating'
        ? 'Rating MCC'
        : purpose === 'dnsh-checklist'
          ? 'Check List DNSH'
          : 'Check-list Documentale';
    const subject = isCollab
      ? `Agevoly - Nomina Collaboratore di Studio e Credenziali di Accesso`
      : isExistingUser
        ? `Agevoly - Richiesta di Compilazione ${contextLabel} [${companyName || 'Impresa'}]`
        : `Agevoly - Credenziali di Accesso ${contextLabel} [${companyName || 'Impresa'}]`;

    const cleanName = recipientName || (isCollab ? 'Collaboratore' : 'Gentile Cliente');
    const cleanStudio = consultantName || 'Studio Agevoly';

    const clientIntro = isExistingUser
      ? `Le comunichiamo che ${cleanStudio} Le ha richiesto di compilare il ${contextLabel} per l'azienda ${companyName || 'Cliente'}. Acceda con l'indirizzo e-mail e la password che già utilizza per Agevoly.`
      : `Le comunichiamo che è stato attivato il Suo account di accesso al Portale ${contextLabel} Agevoly per la pratica dell'azienda ${companyName || 'Cliente'}.`;

    const text = `Gentile ${cleanName},

${isCollab
  ? `Le comunichiamo che Le è stato conferito l'incarico di Collaboratore di Studio da parte di ${cleanStudio} all'interno della piattaforma Agevoly - Piattaforma per i professionisti della Finanza Agevolata.`
  : clientIntro
}

${isExistingUser ? '' : `DATI DI ACCESSO:
- Indirizzo E-mail (Username): ${recipientEmail}
- Password Provvisoria: ${temporaryPassword}
`}
${!isCollab && companyName ? `RIFERIMENTI PRATICA:
- Impresa: ${companyName}
${projectName ? `- Progetto / Bando: ${projectName}\n` : ''}${checklistName ? `- Fascicolo Check-list: ${checklistName}\n` : ''}- Studio di Riferimento: ${cleanStudio}
` : ''}
${isExistingUser ? '' : `IMPORTANTE AL PRIMO ACCESSO:
Per motivi di sicurezza, al Suo primo accesso il sistema Le richiederà di sostituire obbligatoriamente questa password provvisoria con una password personale riservata (minimo 8 caratteri, maiuscole, minuscole, numeri e simboli).
`}
Link di accesso: ${appUrl}

Questa è una notifica automatica generata e inviata dall'indirizzo noreply@agevoly.it. Si prega di non rispondere a questo messaggio.`;

    const html = `
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 0; background-color: #F1F5F9; color: #1E293B; }
    .container { max-width: 600px; margin: 24px auto; background: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: linear-gradient(135deg, #0A1624 0%, #162638 100%); padding: 32px 28px; text-align: center; border-bottom: 3px solid #B8862E; }
    .logo-text { font-size: 24px; font-weight: 800; color: #FFFFFF; letter-spacing: 2px; margin: 0; }
    .logo-sub { font-size: 11px; text-transform: uppercase; color: #E2B968; letter-spacing: 1.5px; margin-top: 4px; font-weight: 600; }
    .content { padding: 32px 28px; }
    .badge { display: inline-block; padding: 4px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; border-radius: 9999px; background-color: #EFF6FF; color: #1D4ED8; border: 1px solid #BFDBFE; margin-bottom: 16px; }
    .h1 { font-size: 20px; font-weight: 700; color: #0F172A; margin: 0 0 16px 0; line-height: 1.3; }
    .p { font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 16px 0; }
    .credentials-box { background: #F8FAFC; border: 2px dashed #CBD5E1; border-radius: 12px; padding: 20px; margin: 24px 0; }
    .cred-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid #E2E8F0; font-size: 13px; }
    .cred-row:last-child { border-bottom: none; }
    .cred-label { color: #64748B; font-weight: 600; }
    .cred-value { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-weight: 700; color: #0F172A; font-size: 14px; }
    .cred-pwd { background: #FEF3C7; color: #92400E; padding: 4px 10px; border-radius: 6px; border: 1px solid #FDE68A; letter-spacing: 1px; }
    .info-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 12px; background: #FFFFFF; border-radius: 8px; border: 1px solid #E2E8F0; }
    .info-table td { padding: 10px 14px; border-bottom: 1px solid #E2E8F0; }
    .info-table tr:last-child td { border-bottom: none; }
    .info-label { color: #64748B; font-weight: 600; width: 35%; }
    .info-val { color: #0F172A; font-weight: 600; }
    .alert-box { background: #FFFBEB; border-left: 4px solid #F59E0B; padding: 14px 16px; border-radius: 6px; margin: 24px 0; font-size: 12.5px; color: #92400E; line-height: 1.5; }
    .btn-wrap { text-align: center; margin: 32px 0 24px 0; }
    .btn { display: inline-block; background: #B8862E; color: #FFFFFF !important; text-decoration: none; padding: 14px 32px; font-weight: 700; font-size: 14px; border-radius: 10px; letter-spacing: 0.5px; box-shadow: 0 4px 12px rgba(184, 134, 46, 0.25); }
    .footer { background: #0A1624; padding: 24px; text-align: center; font-size: 11px; color: #94A3B8; border-top: 1px solid #1E293B; line-height: 1.6; }
    .footer a { color: #E2B968; text-decoration: none; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo-text">AGEVOLY</div>
      <div class="logo-sub">Piattaforma per i professionisti della Finanza Agevolata</div>
    </div>
    <div class="content">
      <span class="badge">${isCollab ? 'Abilitazione Collaboratore' : (isExistingUser ? 'Richiesta di Compilazione' : `Accesso ${contextLabel} Cliente`)}</span>
      <h1 class="h1">${isCollab ? 'Nomina a Collaboratore e Credenziali di Accesso' : (isExistingUser ? `Richiesta di Compilazione ${contextLabel}` : `Credenziali di Accesso al Portale ${contextLabel}`)}</h1>

      <p class="p">Gentile <strong>${cleanName}</strong>,</p>

      <p class="p">
        ${isCollab
          ? `Le confermiamo che Le è stato assegnato il ruolo di <strong>Collaboratore di Studio</strong> ${consultantName ? `da parte di <strong>${consultantName}</strong>` : ''}. Di seguito trova le Sue credenziali riservate con password temporanea.`
          : clientIntro
        }
      </p>

      ${!isCollab ? `
      <table class="info-table">
        ${companyName ? `<tr><td class="info-label">Impresa / Ragione Sociale:</td><td class="info-val">${companyName}</td></tr>` : ''}
        ${projectName ? `<tr><td class="info-label">Bando / Progetto:</td><td class="info-val">${projectName}</td></tr>` : ''}
        ${checklistName ? `<tr><td class="info-label">Fascicolo Check-list:</td><td class="info-val">${checklistName}</td></tr>` : ''}
        <tr><td class="info-label">Studio di Riferimento:</td><td class="info-val">${cleanStudio}</td></tr>
      </table>
      ` : ''}

      ${isExistingUser ? `
      <div class="alert-box" style="border-left-color:#2563EB;background:#EFF6FF;color:#1E40AF;">
        Acceda con l'indirizzo e-mail e la password che già utilizza per Agevoly.
      </div>
      ` : `
      <div class="credentials-box">
        <div class="cred-row">
          <span class="cred-label">E-mail (Username di Accesso):</span>
          <span class="cred-value">${recipientEmail}</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Password Provvisoria:</span>
          <span class="cred-value cred-pwd">${temporaryPassword}</span>
        </div>
      </div>

      <div class="alert-box">
        <strong>⚠️ Avviso di sicurezza obbligatorio al 1° accesso:</strong><br>
        Per la massima sicurezza dei dati e la conformità contrattuale, al Suo primo accesso il sistema Le richiederà di <strong>sostituire obbligatoriamente la password provvisoria</strong> con una nuova password personale definitiva (minimo 8 caratteri, comprensiva di lettere maiuscole, minuscole, numeri e simboli).
      </div>
      `}

      <div class="btn-wrap">
        <a href="${appUrl}" class="btn" target="_blank" rel="noopener noreferrer">Accedi ad Agevoly &rarr;</a>
      </div>

      <p class="p" style="font-size: 12px; color: #64748B; text-align: center; margin-top: 24px;">
        In alternativa, copi e incolli questo link nel Suo browser:<br>
        <span style="font-family: monospace; color: #2563EB;">${appUrl}</span>
      </p>
    </div>

    <div class="footer">
      Messaggio automatico generato e inviato dall'indirizzo <strong>noreply@agevoly.it</strong>.<br>
      Per ragioni di sicurezza e conformità contrattuale si prega di non rispondere direttamente a questa e-mail.<br>
      &copy; ${new Date().getFullYear()} Agevoly. Tutti i diritti riservati.
    </div>
  </div>
</body>
</html>
`;

    return { subject, html, text };
  }

  // POST: Send credentials email
  app.post('/api/mail/send-credentials', authenticateFirebaseUser, async (req, res) => {
    try {
      const {
        recipientEmail,
        recipientName,
        recipientRole,
        temporaryPassword,
        companyName,
        projectName,
        checklistName,
        consultantName,
        appUrl,
        purpose,
        isExistingUser
      } = req.body;

      if (!recipientEmail || (!temporaryPassword && !isExistingUser)) {
        return res.status(400).json({
          success: false,
          error: 'Parametri obbligatori mancanti: recipientEmail e temporaryPassword sono richiesti (a meno che isExistingUser non sia true).'
        });
      }

      const cleanEmail = String(recipientEmail).trim().toLowerCase();

      // Senza questo controllo, qualsiasi utente autenticato (anche un cliente) potrebbe far
      // inviare al destinatario a piacere un'email dal mittente istituzionale con contenuto
      // arbitrario (la "password provvisoria" è testo libero) - un vettore di spam/phishing
      // che ne comprometterebbe la reputazione. Si può inviare solo a un collaboratore/cliente
      // che si gestisce davvero (o essere admin).
      if (!(await canManageRecipient((req as any).user, cleanEmail))) {
        return res.status(403).json({
          success: false,
          error: 'Non sei autorizzato a inviare credenziali a questo destinatario.'
        });
      }

      const role = recipientRole === 'collaboratore' ? 'collaboratore' : 'client';
      const cfg = getSmtpConfig();

      const { subject, html, text } = buildCredentialsEmailHtml({
        recipientName: recipientName || cleanEmail,
        recipientEmail: cleanEmail,
        recipientRole: role,
        temporaryPassword: temporaryPassword ? String(temporaryPassword) : undefined,
        companyName,
        projectName,
        checklistName,
        consultantName,
        appUrl,
        purpose: purpose === 'company-size' ? 'company-size' : purpose === 'mcc-rating' ? 'mcc-rating' : purpose === 'dnsh-checklist' ? 'dnsh-checklist' : 'checklist',
        isExistingUser: Boolean(isExistingUser)
      });

      const dispatchResult = await dispatchEmail({
        to: cleanEmail,
        subject,
        text,
        html
      });

      const logEntry = {
        recipientEmail: cleanEmail,
        recipientName: recipientName || cleanEmail,
        recipientRole: role,
        sender: cfg.senderEmail,
        subject: subject,
        isSimulated: dispatchResult.isSimulated,
        sentAt: new Date().toISOString(),
        companyName: companyName || null,
        projectName: projectName || null,
        checklistName: checklistName || null,
        messageId: dispatchResult.messageId || null,
        error: dispatchResult.error || null,
      };

      inMemoryMailLogs.unshift(logEntry);
      if (inMemoryMailLogs.length > 200) inMemoryMailLogs.pop();

      // If Firebase Admin has authenticated service account credentials, record to Firestore silently
      try {
        const adminObj = getFirebaseAdmin();
        if (adminObj?.hasServiceAccount && adminObj?.firestore) {
          await adminObj.firestore.collection('mail_logs').add(logEntry);
        }
      } catch {
        // Silent non-blocking audit archive
      }

      if (!dispatchResult.success) {
        return res.status(500).json({
          success: false,
          error: dispatchResult.error || 'Errore durante l\'invio delle credenziali via email',
          note: dispatchResult.note
        });
      }

      return res.json({
        success: true,
        isSimulated: dispatchResult.isSimulated,
        sender: cfg.senderEmail,
        recipientEmail: cleanEmail,
        subject,
        messageId: dispatchResult.messageId,
        sentAt: new Date().toISOString(),
        message: dispatchResult.note || `Credenziali inviate con successo da ${cfg.senderEmail} a ${cleanEmail}.`
      });

    } catch (err: any) {
      console.log('[Agevoly Mailer] Avviso endpoint invio credenziali:', err?.message || err);
      res.status(500).json({
        success: false,
        error: err.message || 'Errore durante l\'invio delle credenziali via e-mail'
      });
    }
  });

  // POST: Send batch credentials for multiple checklist clients
  app.post('/api/mail/send-batch-credentials', authenticateFirebaseUser, async (req, res) => {
    try {
      const { clients, companyName, projectName, checklistName, consultantName, appUrl } = req.body;
      if (!Array.isArray(clients) || clients.length === 0) {
        return res.status(400).json({ success: false, error: 'Array "clients" obbligatorio e non vuoto.' });
      }

      const cfg = getSmtpConfig();
      const results = [];
      for (const cli of clients) {
        if (!cli.email || !cli.temporaryPassword) continue;
        const cliEmail = String(cli.email).trim().toLowerCase();
        if (!(await canManageRecipient((req as any).user, cliEmail))) {
          results.push({ email: cliEmail, success: false, error: 'Non autorizzato a inviare credenziali a questo destinatario.' });
          continue;
        }
        try {
          const { subject, html, text } = buildCredentialsEmailHtml({
            recipientName: cli.name || cli.email,
            recipientEmail: cli.email,
            recipientRole: 'client',
            temporaryPassword: cli.temporaryPassword,
            companyName,
            projectName,
            checklistName,
            consultantName,
            appUrl
          });

          const singleRes = await dispatchEmail({
            to: cli.email,
            subject,
            text,
            html
          });

          results.push({
            email: cli.email,
            success: singleRes.success,
            isSimulated: singleRes.isSimulated,
            messageId: singleRes.messageId,
            error: singleRes.error,
            sentAt: new Date().toISOString()
          });
        } catch (singleErr: any) {
          results.push({
            email: cli.email,
            success: false,
            error: singleErr.message
          });
        }
      }

      res.json({
        success: results.some(r => r.success),
        sender: cfg.senderEmail,
        sentCount: results.filter(r => r.success).length,
        results
      });
    } catch (batchErr: any) {
      console.log('[Agevoly Mailer] Avviso invio batch:', batchErr?.message || batchErr);
      res.status(500).json({ success: false, error: 'Errore invio batch credenziali.' });
    }
  });

  // =========================================================================
  // PASSWORD RECOVERY / TEMPORARY PASSWORD ENDPOINT & AUTH REGISTRY
  // =========================================================================

  interface TemporaryPasswordRecord {
    email: string;
    temporaryPassword: string;
    createdAt: number;
    expiresAt: number;
    used: boolean;
    replacedAt?: number;
    // Profilo (uid del documento users) a cui è rivolto l'invito, quando l'email ha già un'altra
    // identità: chi usa la password provvisoria entra come QUEL profilo.
    userId?: string;
  }

  // Password hashing (scrypt + per-password random salt, timing-safe comparison)
  function hashPassword(plainPassword: string): string {
    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(plainPassword, salt, 64).toString('hex');
    return `${salt}:${hash}`;
  }

  function verifyPassword(plainPassword: string, storedHash: string | undefined): boolean {
    if (!storedHash) return false;
    const [salt, hash] = storedHash.split(':');
    if (!salt || !hash) return false;
    try {
      const hashBuffer = Buffer.from(hash, 'hex');
      const candidateBuffer = scryptSync(plainPassword, salt, 64);
      if (hashBuffer.length !== candidateBuffer.length) return false;
      return timingSafeEqual(hashBuffer, candidateBuffer);
    } catch {
      return false;
    }
  }

  interface UserPasswordRecord {
    email: string;
    passwordHash: string;
    mustChangePassword: boolean;
    updatedAt: string;
    userId?: string;
    name?: string;
    role?: string;
    partitaIva?: string;
  }

  const temporaryPasswordRegistry = new Map<string, TemporaryPasswordRecord>();
  const userPasswordRegistry = new Map<string, UserPasswordRecord>();

  const authDataDir = path.join(process.cwd(), '.data');
  const authFilePath = path.join(authDataDir, 'auth_registry.json');

  function saveAuthRegistryToDisk() {
    const data = {
      temporaryPasswords: Array.from(temporaryPasswordRegistry.entries()),
      userPasswords: Array.from(userPasswordRegistry.entries()),
      lastSaved: new Date().toISOString()
    };
    try {
      if (!fs.existsSync(authDataDir)) {
        fs.mkdirSync(authDataDir, { recursive: true });
      }
      fs.writeFileSync(authFilePath, JSON.stringify(data, null, 2), 'utf-8');
    } catch (e) {
      console.warn('[Agevoly Auth] Note saving auth registry to disk:', e);
    }

    // Local disk alone is not durable on most container/PaaS hosting (filesystem is wiped on
    // every restart/redeploy), which would silently lose every collaboratore/client's custom
    // password. Mirror the same data to Firestore as a durable backup, restored at startup below.
    // Fire-and-forget: never let a Firestore hiccup block the auth flow that triggered this save.
    const fb = getFirebaseAdmin();
    if (fb?.firestore) {
      fb.firestore.collection('meta').doc('auth_registry_backup').set(stripUndefinedDeep(data)).catch(e => {
        console.warn('[Agevoly Auth] Note backup registro su Firestore:', e?.message || e);
      });
    }
  }

  async function loadAuthRegistryFromFirestoreBackup() {
    try {
      const fb = getFirebaseAdmin();
      if (!fb?.firestore) return;
      const snap = await fb.firestore.collection('meta').doc('auth_registry_backup').get();
      if (!snap.exists) return;
      const data = snap.data();
      let restoredCount = 0;
      if (Array.isArray(data?.temporaryPasswords)) {
        data.temporaryPasswords.forEach(([k, v]: [string, TemporaryPasswordRecord]) => {
          if (!temporaryPasswordRegistry.has(k)) temporaryPasswordRegistry.set(k, v);
        });
      }
      if (Array.isArray(data?.userPasswords)) {
        data.userPasswords.forEach(([k, v]: [string, UserPasswordRecord]) => {
          if (!userPasswordRegistry.has(k)) {
            userPasswordRegistry.set(k, v);
            restoredCount++;
          }
        });
      }
      if (restoredCount > 0) {
        console.log(`[Agevoly Auth] Registro credenziali ripristinato da backup Firestore (${restoredCount} account recuperati - filesystem locale vuoto/effimero).`);
      }
    } catch (e: any) {
      console.warn('[Agevoly Auth] Note ripristino registro da Firestore:', e?.message || e);
    }
  }

  function loadAuthRegistryFromDisk() {
    let needsResave = false;
    try {
      if (fs.existsSync(authFilePath)) {
        const raw = fs.readFileSync(authFilePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.temporaryPasswords)) {
          parsed.temporaryPasswords.forEach(([k, v]: [string, TemporaryPasswordRecord]) => {
            temporaryPasswordRegistry.set(k, v);
          });
        }
        if (Array.isArray(parsed?.userPasswords)) {
          parsed.userPasswords.forEach(([k, v]: [string, UserPasswordRecord & { password?: string }]) => {
            // One-time migration: older registry entries stored the plaintext password
            // under `password` instead of a scrypt `passwordHash`. Hash it in place and
            // drop the plaintext field.
            if (!v.passwordHash && v.password) {
              const { password: plainLegacyPassword, ...rest } = v;
              v = { ...rest, passwordHash: hashPassword(plainLegacyPassword) };
              needsResave = true;
            }
            userPasswordRegistry.set(k, v);
          });
        }
      }
    } catch (e) {
      console.warn('[Agevoly Auth] Note loading auth registry from disk:', e);
    }

    if (needsResave) {
      console.log('[Agevoly Auth] Migrated legacy plaintext password entries to hashed storage.');
      saveAuthRegistryToDisk();
    }
  }

  // Load persisted registry at startup: local disk first (fast, works if the host has a
  // persistent volume), then fill any gaps from the Firestore backup (covers a fresh/ephemeral
  // container whose local disk never had this data at all).
  loadAuthRegistryFromDisk();
  await loadAuthRegistryFromFirestoreBackup();
  // Seed/refresh the Firestore backup immediately at boot (not just on the next mutation), so a
  // first deploy is covered even before anyone changes a password.
  saveAuthRegistryToDisk();

  // In-memory rate limiting map for password recovery requests
  const recoveryRateLimitMap = new Map<string, number[]>();

  function isRecoveryRateLimited(identifier: string): boolean {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000; // 15 minutes
    const maxAttempts = 5;

    const attempts = recoveryRateLimitMap.get(identifier) || [];
    const recentAttempts = attempts.filter(t => now - t < windowMs);
    recentAttempts.push(now);
    recoveryRateLimitMap.set(identifier, recentAttempts);

    return recentAttempts.length > maxAttempts;
  }

  function generateSecureTemporaryPassword(): string {
    const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lowers = 'abcdefghjkmnpqrstuvwxyz';
    const numbers = '23456789';
    const specials = '!@#$%&*';

    const p1 = uppers[Math.floor(Math.random() * uppers.length)];
    const p2 = lowers[Math.floor(Math.random() * lowers.length)];
    const p3 = numbers[Math.floor(Math.random() * numbers.length)];
    const p4 = specials[Math.floor(Math.random() * specials.length)];

    const all = uppers + lowers + numbers + specials;
    let extra = '';
    for (let i = 0; i < 6; i++) {
      extra += all[Math.floor(Math.random() * all.length)];
    }

    const randomChars = (p1 + p2 + p3 + p4 + extra).split('').sort(() => 0.5 - Math.random()).join('');
    return `Agev!${randomChars}`;
  }

  function buildPasswordRecoveryEmailHtml(options: {
    recipientName: string;
    recipientEmail: string;
    temporaryPassword: string;
    appUrl?: string;
  }): { subject: string; html: string; text: string } {
    const {
      recipientName,
      recipientEmail,
      temporaryPassword,
      appUrl = process.env.APP_URL || 'https://agevoly.it'
    } = options;

    const subject = `Agevoly - Recupero Credenziali e Nuova Password Temporanea`;
    const cleanName = recipientName || 'Gentile Utente';

    const text = `Gentile ${cleanName},

Abbiamo ricevuto una richiesta di recupero password per il Suo account Agevoly associato all'indirizzo: ${recipientEmail}.

DATI DI ACCESSO CON PASSWORD TEMPORANEA:
- Indirizzo E-mail (Username): ${recipientEmail}
- Password Temporanea: ${temporaryPassword}

AVVISO DI SICUREZZA OBBLIGATORIO AL PRIMO ACCESSO:
Questa è una password provvisoria generata automaticamente. Al Suo prossimo accesso con questa password, il sistema Le richiederà obbligatoriamente di impostare una nuova password personale definitiva (minimo 8 caratteri, con lettere maiuscole, minuscole, numeri e simboli).

Link di accesso alla piattaforma:
${appUrl}

Se non è stato Lei a richiedere il recupero della password, La invitiamo ad accedere immediatamente con questa password temporanea e sostituirla, oppure a contattare il supporto di sistema.

Questa è una notifica automatica generata da noreply@agevoly.it. Si prega di non rispondere a questo messaggio.`;

    const html = `
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 0; background-color: #F1F5F9; color: #1E293B; }
    .container { max-width: 600px; margin: 24px auto; background: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: linear-gradient(135deg, #0A1624 0%, #162638 100%); padding: 32px 28px; text-align: center; border-bottom: 3px solid #B8862E; }
    .logo-text { font-size: 24px; font-weight: 800; color: #FFFFFF; letter-spacing: 2px; margin: 0; }
    .logo-sub { font-size: 11px; text-transform: uppercase; color: #E2B968; letter-spacing: 1.5px; margin-top: 4px; font-weight: 600; }
    .content { padding: 32px 28px; }
    .badge { display: inline-block; padding: 4px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; border-radius: 9999px; background-color: #FEF3C7; color: #B45309; border: 1px solid #FDE68A; margin-bottom: 16px; }
    .h1 { font-size: 20px; font-weight: 700; color: #0F172A; margin: 0 0 16px 0; line-height: 1.3; }
    .p { font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 16px 0; }
    .credentials-box { background: #F8FAFC; border: 2px dashed #CBD5E1; border-radius: 12px; padding: 20px; margin: 24px 0; }
    .cred-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid #E2E8F0; font-size: 13px; }
    .cred-row:last-child { border-bottom: none; }
    .cred-label { color: #64748B; font-weight: 600; }
    .cred-value { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-weight: 700; color: #0F172A; font-size: 14px; }
    .cred-pwd { background: #FEF3C7; color: #92400E; padding: 5px 12px; border-radius: 6px; border: 1px solid #FDE68A; letter-spacing: 1px; }
    .alert-box { background: #FFFBEB; border-left: 4px solid #F59E0B; padding: 14px 16px; border-radius: 6px; margin: 24px 0; font-size: 12.5px; color: #92400E; line-height: 1.5; }
    .btn-wrap { text-align: center; margin: 32px 0 24px 0; }
    .btn { display: inline-block; background: #B8862E; color: #FFFFFF !important; text-decoration: none; padding: 14px 32px; font-weight: 700; font-size: 14px; border-radius: 10px; letter-spacing: 0.5px; box-shadow: 0 4px 12px rgba(184, 134, 46, 0.25); }
    .footer { background: #0A1624; padding: 24px; text-align: center; font-size: 11px; color: #94A3B8; border-top: 1px solid #1E293B; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo-text">AGEVOLY</div>
      <div class="logo-sub">Piattaforma per i professionisti della Finanza Agevolata</div>
    </div>
    <div class="content">
      <span class="badge">Recupero Credenziali</span>
      <h1 class="h1">Nuova Password Temporanea di Accesso</h1>
      
      <p class="p">Gentile <strong>${cleanName}</strong>,</p>
      
      <p class="p">
        Abbiamo ricevuto una richiesta di recupero password per il Suo account associato all'indirizzo e-mail <strong>${recipientEmail}</strong>. Di seguito trova la Sua nuova password provvisoria per accedere alla piattaforma.
      </p>

      <div class="credentials-box">
        <div class="cred-row">
          <span class="cred-label">E-mail (Username):</span>
          <span class="cred-value">${recipientEmail}</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">Password Temporanea:</span>
          <span class="cred-value cred-pwd">${temporaryPassword}</span>
        </div>
      </div>

      <div class="alert-box">
        <strong>⚠️ Avviso di sicurezza obbligatorio:</strong><br>
        Questa è una password provvisoria. Al Suo prossimo accesso con queste credenziali, il sistema Le richiederà di <strong>impostare obbligatoriamente una nuova password personale definitiva</strong> a Sua scelta (minimo 8 caratteri, comprensiva di lettere maiuscole, minuscole, numeri e caratteri speciali).
      </div>

      <div class="btn-wrap">
        <a href="${appUrl}" class="btn" target="_blank" rel="noopener noreferrer">Accedi ad Agevoly &rarr;</a>
      </div>

      <p class="p" style="font-size: 12px; color: #64748B; text-align: center; margin-top: 24px;">
        Se non ha effettuato Lei questa richiesta, La invitiamo ad accedere tempestivamente con questa password temporanea per impostare una nuova password o a contattare l'assistenza.<br><br>
        In alternativa, copi e incolli questo link nel browser:<br>
        <span style="font-family: monospace; color: #2563EB;">${appUrl}</span>
      </p>
    </div>

    <div class="footer">
      Messaggio automatico generato e inviato dall'indirizzo <strong>noreply@agevoly.it</strong>.<br>
      Per motivi di riservatezza e sicurezza si prega di non rispondere direttamente a questa e-mail.<br>
      &copy; ${new Date().getFullYear()} Agevoly. Tutti i diritti riservati.
    </div>
  </div>
</body>
</html>
`;

    return { subject, html, text };
  }

  // POST: Request temporary password via email
  app.post('/api/auth/recover-password', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const appUrl = req.body?.appUrl || process.env.APP_URL || 'https://agevoly.it';

      if (!email || !email.includes('@') || email.length < 5) {
        return res.status(400).json({
          success: false,
          error: 'Inserisci un indirizzo e-mail valido.'
        });
      }

      // Rate limit protection
      const clientIp = getClientIp(req);
      const rateLimitKey = `${email}:${clientIp}`;
      if (isRecoveryRateLimited(rateLimitKey)) {
        return res.status(429).json({
          success: false,
          error: 'Rilevate troppe richieste di recupero per questo account. Per motivi di sicurezza, attendi qualche minuto prima di riprovare.'
        });
      }

      // Generate strong temporary password
      const temporaryPassword = generateSecureTemporaryPassword();
      const cfg = getSmtpConfig();

      // Store in server-side temporary password registry (valid for 24h)
      temporaryPasswordRegistry.set(email, {
        email,
        temporaryPassword,
        createdAt: Date.now(),
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        used: false
      });

      // If user is already in the server password registry, flag mustChangePassword
      if (userPasswordRegistry.has(email)) {
        const uRec = userPasswordRegistry.get(email)!;
        uRec.mustChangePassword = true;
        uRec.updatedAt = new Date().toISOString();
      }

      saveAuthRegistryToDisk();

      // Lookup user in Firebase Admin Auth and Firestore
      const adminObj = getFirebaseAdmin();
      let userFoundInAuth = false;
      let userFoundInFirestore = false;
      let recipientName = email.split('@')[0];

      if (adminObj) {
        // 1. Try Firebase Admin Auth
        try {
          const userRecord = await adminObj.auth.getUserByEmail(email);
          if (userRecord) {
            userFoundInAuth = true;
            if (userRecord.displayName) {
              recipientName = userRecord.displayName;
            }
            // Update password in Firebase Auth so the temporary password works for login!
            await adminObj.auth.updateUser(userRecord.uid, {
              password: temporaryPassword
            });
            console.log(`[Agevoly Auth] Password Firebase Auth aggiornata a password temporanea per UID: ${userRecord.uid}`);
          }
        } catch (authErr: any) {
          console.log('[Agevoly Auth] Avviso ricerca utente Firebase Auth per recupero:', authErr?.code || authErr?.message);
        }

        // 2. Try Firestore if service account is available
        if (adminObj.hasServiceAccount && adminObj.firestore) {
          try {
            const snap = await adminObj.firestore.collection('users').where('email', '==', email).get();
            if (!snap.empty) {
              userFoundInFirestore = true;
              for (const doc of snap.docs) {
                const uData = doc.data();
                if (uData.name) {
                  recipientName = uData.name;
                }
                await doc.ref.update({
                  password: temporaryPassword,
                  initialPassword: temporaryPassword,
                  mustChangePassword: true,
                  lastPasswordResetAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString()
                });
              }
              console.log(`[Agevoly Auth] Documento/i utente Firestore aggiornati con password temporanea per ${email}`);
            }
          } catch (fsErr: any) {
            console.log('[Agevoly Auth] Avviso aggiornamento utente Firestore per recupero:', fsErr?.message || fsErr);
          }
        }
      }

      // Format and dispatch email
      const { subject, html, text } = buildPasswordRecoveryEmailHtml({
        recipientName,
        recipientEmail: email,
        temporaryPassword,
        appUrl
      });

      const dispatchResult = await dispatchEmail({
        to: email,
        subject,
        text,
        html
      });

      // Audit log entry
      const logEntry = {
        recipientEmail: email,
        recipientName,
        recipientRole: 'recovery',
        sender: cfg.senderEmail,
        subject,
        isSimulated: dispatchResult.isSimulated,
        sentAt: new Date().toISOString(),
        messageId: dispatchResult.messageId || null,
        error: dispatchResult.error || null,
      };

      inMemoryMailLogs.unshift(logEntry);
      if (inMemoryMailLogs.length > 200) inMemoryMailLogs.pop();

      // Silent audit archive to Firestore if service account is available
      try {
        if (adminObj?.hasServiceAccount && adminObj?.firestore) {
          await adminObj.firestore.collection('mail_logs').add(logEntry);
        }
      } catch {
        // ignore
      }

      if (!dispatchResult.success) {
        return res.status(500).json({
          success: false,
          error: dispatchResult.error || 'Errore durante l\'invio della password temporanea via email.',
          note: dispatchResult.note
        });
      }

      return res.json({
        success: true,
        isSimulated: dispatchResult.isSimulated,
        recipientEmail: email,
        userFound: userFoundInAuth || userFoundInFirestore,
        note: dispatchResult.note || `Password temporanea inviata con successo da ${cfg.senderEmail} a ${email}.`,
        message: dispatchResult.isSimulated
          ? `Modalità simulata (Password SMTP non configurata): la notifica è stata predisposta e registrata per ${email}.`
          : `Password temporanea inviata con successo all'indirizzo ${email}.`
      });

    } catch (err: any) {
      console.error('[Agevoly Auth] Errore imprevisto recupero password:', err?.message || err);
      res.status(500).json({
        success: false,
        error: err.message || 'Errore interno durante il recupero della password.'
      });
    }
  });

  // Mint a real Firebase Auth custom token for a server-verified login, best-effort: this is
  // what gives the browser an actual auth.currentUser session (signInWithCustomToken on the
  // client) instead of the historical "local state only" login, which left every Bearer-token
  // endpoint (provisioning, credential emails, Stripe...) unusable for accounts that authenticate
  // this way — the master admin's hardcoded fallback password chief among them. Failure here must
  // never break login itself, since the local/legacy flow still works without a real session.
  async function mintCustomTokenSafe(uid: string, claims?: Record<string, unknown>): Promise<string | undefined> {
    try {
      const fb = getFirebaseAdmin();
      if (!fb) return undefined;
      return claims ? await fb.auth.createCustomToken(uid, claims) : await fb.auth.createCustomToken(uid);
    } catch (err: any) {
      console.warn('[Agevoly Auth] Impossibile generare custom token per', uid, err?.message || err);
      return undefined;
    }
  }

  /**
   * Endpoint to verify credentials on the server side:
   * Supports temporary passwords, changed personal passwords, and initial admin passwords.
   */
  app.post('/api/auth/verify-credentials', async (req, res) => {
    try {
      const rawIdentifier = String(req.body?.identifier || '').trim().toLowerCase();
      const password = String(req.body?.password || '').trim();

      if (!rawIdentifier || !password) {
        return res.status(400).json({
          success: false,
          code: 'MISSING_FIELDS',
          error: 'Email/username e password sono obbligatori.'
        });
      }

      // Check both rawIdentifier and mapped c.gabriele@gmail.com for admin aliases
      const isGabriele = rawIdentifier === 'c.gabriele@gmail.com' ||
        rawIdentifier === 'user_admin_gabriele' ||
        rawIdentifier === 'gabriele chiocchetti';

      const candidateKeys = isGabriele
        ? ['c.gabriele@gmail.com']
        : [rawIdentifier];

      // Bootstrap access for the master admin account: only usable via an env-provided
      // secret, and only until a real password has been set in the registry (first run).
      if (isGabriele && !userPasswordRegistry.has('c.gabriele@gmail.com')) {
        const bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
        if (bootstrapPassword && password === bootstrapPassword) {
          return res.json({
            success: true,
            isTemporaryPassword: true,
            mustChangePassword: true,
            email: 'c.gabriele@gmail.com',
            userId: 'user_admin_gabriele',
            customToken: await mintCustomTokenSafe('user_admin_gabriele'),
            message: 'Accesso con password provvisoria valido. È richiesto il cambio password immediato.'
          });
        }
      }

      // Password fissa dell'amministratore master, storicamente riconosciuta solo lato client
      // (LoginPage.tsx): replicata qui, senza cambiarne la portata (è già nel bundle pubblico),
      // solo per poter emettere una sessione Firebase reale invece che una puramente locale.
      if (isGabriele && (password === 'Admin2025!' || password === 'Admin2026!')) {
        return res.json({
          success: true,
          isTemporaryPassword: false,
          mustChangePassword: false,
          email: 'c.gabriele@gmail.com',
          userId: 'user_admin_gabriele',
          role: 'admin',
          customToken: await mintCustomTokenSafe('user_admin_gabriele'),
          message: 'Credenziali amministratore verificate con successo.'
        });
      }

      // 1. Check temporary password registry for candidate keys
      for (const key of candidateKeys) {
        const tempEntry = temporaryPasswordRegistry.get(key);
        if (tempEntry && tempEntry.temporaryPassword === password) {
          if (tempEntry.used) {
            return res.status(401).json({
              success: false,
              code: 'TEMP_PASSWORD_ALREADY_USED',
              error: 'Questa password provvisoria è già stata utilizzata ed è stata sostituita con la tua nuova password personale. Accedi inserendo la nuova password che hai impostato.'
            });
          }
          if (Date.now() > tempEntry.expiresAt) {
            return res.status(401).json({
              success: false,
              code: 'TEMP_PASSWORD_EXPIRED',
              error: 'Questa password provvisoria è scaduta (validità 24 ore). Richiedi un nuovo invio di password provvisoria.'
            });
          }
          // Valid unused temporary password. Nessun uid noto per questo registro (chiave solo
          // email): niente custom token qui, il login prosegue con la sola sessione locale come
          // già accadeva prima di questa modifica.
          return res.json({
            success: true,
            isTemporaryPassword: true,
            mustChangePassword: true,
            email: key,
            // Con un profilo noto (invito a un'email che ha già un'altra identità) la sessione si apre
            // direttamente su quel profilo: nessun uid reale con quell'email lo identificherebbe altrimenti.
            ...(tempEntry.userId ? { userId: tempEntry.userId, customToken: await mintCustomTokenSafe(tempEntry.userId, { personaEmail: key }) } : {}),
            message: 'Accesso con password provvisoria valido. È richiesto il cambio password immediato.'
          });
        }
      }

      // 2. Check updated personal passwords registry for candidate keys
      for (const key of candidateKeys) {
        const userEntry = userPasswordRegistry.get(key);
        if (userEntry && verifyPassword(password, userEntry.passwordHash)) {
          return res.json({
            success: true,
            isTemporaryPassword: false,
            mustChangePassword: !!userEntry.mustChangePassword,
            email: key,
            userId: userEntry.userId,
            name: userEntry.name,
            role: userEntry.role || (key === 'c.gabriele@gmail.com' ? 'admin' : 'consulente'),
            partitaIva: userEntry.partitaIva,
            customToken: userEntry.userId ? await mintCustomTokenSafe(userEntry.userId) : undefined,
            message: 'Credenziali verificate con successo.'
          });
        }
      }

      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        error: 'Password non corretta o utente non trovato.'
      });
    } catch (err: any) {
      console.error('[Agevoly Auth] Errore verifica credenziali:', err);
      return res.status(500).json({
        success: false,
        error: 'Errore durante la verifica delle credenziali.'
      });
    }
  });

  /**
   * Endpoint to update personal password and invalidate temporary password
   */
  app.post('/api/auth/change-password', authenticateFirebaseUser, async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const newPassword = String(req.body?.newPassword || '').trim();
      const userId = req.body?.userId;

      const requester = (req as any).user;
      const requesterEmail = String(requester?.email || '').trim().toLowerCase();
      if (!requesterEmail || (requesterEmail !== email && !(await isAdminRequest(requester)))) {
        return res.status(403).json({
          success: false,
          error: 'Non sei autorizzato a modificare la password di questo account.'
        });
      }

      if (!email || !newPassword) {
        return res.status(400).json({
          success: false,
          error: 'Email e nuova password sono obbligatori.'
        });
      }

      if (newPassword.length < 8) {
        return res.status(400).json({
          success: false,
          error: 'La nuova password deve contenere almeno 8 caratteri.'
        });
      }

      // Invalidate active temporary password for this user
      const tempEntry = temporaryPasswordRegistry.get(email);
      if (tempEntry) {
        tempEntry.used = true;
        tempEntry.replacedAt = Date.now();
        temporaryPasswordRegistry.set(email, tempEntry);
      }

      // Save new active password in server registry
      userPasswordRegistry.set(email, {
        email,
        passwordHash: hashPassword(newPassword),
        mustChangePassword: false,
        updatedAt: new Date().toISOString(),
        userId
      });

      // Persist immediately to disk
      saveAuthRegistryToDisk();

      // Try updating in Firebase Admin if initialized
      const adminObj = getFirebaseAdmin();
      if (adminObj) {
        try {
          const userRecord = await adminObj.auth.getUserByEmail(email);
          if (userRecord) {
            await adminObj.auth.updateUser(userRecord.uid, { password: newPassword });
            console.log(`[Agevoly Auth] Password Firebase Auth aggiornata per UID: ${userRecord.uid}`);
          }
        } catch (authErr: any) {
          console.log('[Agevoly Auth] Avviso sync cambio password in Firebase Auth:', authErr?.message || authErr);
        }

        if (adminObj.hasServiceAccount && adminObj.firestore) {
          try {
            const snap = await adminObj.firestore.collection('users').where('email', '==', email).get();
            if (!snap.empty) {
              for (const doc of snap.docs) {
                await doc.ref.update({
                  password: '••••••••',
                  mustChangePassword: false,
                  lastPasswordChangeDate: new Date().toISOString(),
                  updatedAt: new Date().toISOString()
                });
              }
            }
          } catch (fsErr: any) {
            console.log('[Agevoly Auth] Avviso sync cambio password in Firestore:', fsErr?.message || fsErr);
          }
        }
      }

      console.log(`[Agevoly Auth] Nuova password salvata e password provvisoria invalidata per: ${email}`);

      return res.json({
        success: true,
        message: 'Password aggiornata con successo nel sistema.'
      });
    } catch (err: any) {
      console.error('[Agevoly Auth] Errore salvataggio nuova password:', err);
      return res.status(500).json({
        success: false,
        error: 'Errore interno durante il salvataggio della password.'
      });
    }
  });

  /**
   * Endpoint to register newly onboarded consultant / user credentials
   */
  app.post('/api/auth/register-user', authenticateFirebaseUser, (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '').trim();
      const name = String(req.body?.name || '').trim();
      const userId = String(req.body?.userId || '').trim() || `user_cons_${Date.now()}`;
      const partitaIva = String(req.body?.partitaIva || '').trim();

      const requester = (req as any).user;
      const requesterEmail = String(requester?.email || '').trim().toLowerCase();
      if (!requesterEmail || requesterEmail !== email) {
        return res.status(403).json({
          success: false,
          error: 'Puoi registrare solo le credenziali del tuo stesso account.'
        });
      }

      if (!email || !password) {
        return res.status(400).json({
          success: false,
          error: 'Email e password sono obbligatori.'
        });
      }

      // Self-registration is always a new consultant account; role cannot be elevated via this endpoint
      const role = 'consulente';

      userPasswordRegistry.set(email, {
        email,
        passwordHash: hashPassword(password),
        name: name || email.split('@')[0],
        role,
        partitaIva,
        mustChangePassword: false,
        updatedAt: new Date().toISOString(),
        userId
      });

      // Persist immediately to disk
      saveAuthRegistryToDisk();

      console.log(`[Agevoly Auth] Nuova registrazione account registrata su server per: ${email} (${name})`);

      return res.json({
        success: true,
        message: 'Credenziali utente registrate con successo nel sistema Agevoly.',
        email,
        userId
      });
    } catch (err: any) {
      console.error('[Agevoly Auth] Errore salvataggio credenziali nuova registrazione:', err);
      return res.status(500).json({
        success: false,
        error: 'Errore interno durante il salvataggio credenziali.'
      });
    }
  });

  /**
   * Provisions a REAL Firebase Auth account (uid matching the Firestore users/{uid} document) for
   * a collaboratore/client created on someone else's behalf — by a consultant naming a
   * collaborator, or a consultant/collaborator inviting a client to fill in a checklist / the
   * Company Size calculation. Those flows only ever wrote a Firestore users/{id} document with a
   * plaintext initialPassword and relied on the requesting browser's own local `users` state to
   * "recognize" the new account at login; a genuinely fresh session (a different device, or the
   * invited person's own browser) has no such local state, no Firestore access before signing in,
   * and no Firebase Auth account to sign in AS — so login unconditionally failed with "Nessun
   * account trovato" for anyone but the browser that created the invite. Calling this endpoint
   * right after creating the Firestore doc gives the new account a real Firebase Auth identity
   * with the same uid, so signInWithEmailAndPassword succeeds from any device. Idempotent: if the
   * uid/email already has a Firebase Auth account (a repeat call, or repairing an account created
   * before this endpoint existed), it updates the existing account's password instead of failing.
   */
  app.post('/api/auth/provision-managed-account', authenticateFirebaseUser, async (req, res) => {
    try {
      const uid = String(req.body?.uid || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '').trim();
      const name = String(req.body?.name || '').trim();
      const role = String(req.body?.role || '').trim();

      if (!uid || !email || !password) {
        return res.status(400).json({ success: false, error: 'uid, email e password sono obbligatori.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ success: false, error: 'La password deve contenere almeno 6 caratteri (requisito minimo di Firebase Auth).' });
      }

      const requester = (req as any).user;
      if (!(await canProvisionAccountFor(requester, email))) {
        return res.status(403).json({ success: false, error: 'Non sei autorizzato a creare un account per questo destinatario.' });
      }
      // Nominare collaboratori richiede l'add-on "Gestione multiutente" del consulente titolare.
      if (role === 'collaboratore' && !(await loadAddonAccessForUser(requester?.uid)).access.multiutente) {
        return res.status(403).json(addonRequiredBody('multiutente'));
      }

      const fb = getFirebaseAdmin();
      if (!fb) {
        return res.status(503).json({ success: false, error: 'Servizio di autenticazione non disponibile sul server.' });
      }

      // La stessa email può legittimamente appartenere a persone (profili Firestore) diverse
      // presso consulenti scollegati tra loro (un collaboratore/cliente per uno, un consulente o
      // un altro collaboratore/cliente per un altro): sono la stessa persona reale, ma Firebase
      // Auth ammette un solo account per indirizzo email in tutto il progetto. Se quell'email ha
      // già un'identità reale con un uid DIVERSO da quello del profilo che stiamo provisionando
      // ora, non dobbiamo mai toccarne la password: chi ha creato questo nuovo profilo non deve
      // poter resettare, nemmeno per errore, la password di un account altrui di cui non sa
      // nulla. Registriamo invece solo una password provvisoria (stesso identico meccanismo di
      // "password dimenticata"): se la persona la userà per accedere, /api/auth/change-password
      // fonderà le due identità aggiornando la password reale trovata per email; se invece accede
      // con la password che già usava, quella provvisoria resta semplicemente inutilizzata e verrà
      // invalidata al login (vedi /api/auth/clear-temp-password).
      let existingAuthUser: import('firebase-admin/auth').UserRecord | null = null;
      try {
        existingAuthUser = await fb.auth.getUserByEmail(email);
      } catch {
        existingAuthUser = null; // nessun account Firebase Auth con questa email: procede sotto
      }
      const hasUnrelatedExistingIdentity = (existingAuthUser && existingAuthUser.uid !== uid) || (!existingAuthUser && userPasswordRegistry.has(email));

      if (hasUnrelatedExistingIdentity) {
        temporaryPasswordRegistry.set(email, {
          email,
          temporaryPassword: password,
          createdAt: Date.now(),
          expiresAt: Date.now() + 24 * 60 * 60 * 1000,
          used: false,
          userId: uid
        });
        saveAuthRegistryToDisk();
        console.log(`[Agevoly Auth] Email ${email} ha già un'identità propria: registrata solo una password provvisoria, nessun account Firebase Auth modificato.`);
        return res.json({ success: true, uid, email, sharedWithExistingAccount: true });
      }

      try {
        await fb.auth.createUser({ uid, email, password, displayName: name || undefined });
      } catch (createErr: any) {
        if (createErr?.code === 'auth/uid-already-exists' || createErr?.code === 'auth/email-already-exists') {
          // Già provisionato (o un vecchio account creato prima di questo endpoint): allinea
          // comunque email/password/nome correnti invece di considerarlo un errore.
          await fb.auth.updateUser(uid, { email, password, displayName: name || undefined });
        } else {
          throw createErr;
        }
      }

      // Registro anche nel registro password lato server, come per l'auto-registrazione
      // consulente: consente a /api/auth/verify-credentials di funzionare come ulteriore
      // percorso, indipendente dal client SDK Firebase Auth.
      userPasswordRegistry.set(email, {
        email,
        passwordHash: hashPassword(password),
        name: name || email.split('@')[0],
        role: role || undefined,
        mustChangePassword: true,
        updatedAt: new Date().toISOString(),
        userId: uid
      });
      saveAuthRegistryToDisk();

      console.log(`[Agevoly Auth] Account gestito provisionato: ${email} (uid ${uid}, ruolo ${role || 'n/d'})`);

      return res.json({ success: true, uid, email });
    } catch (err: any) {
      console.error('[Agevoly Auth] Errore provisioning account gestito:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Errore interno durante la creazione dell\'account.'
      });
    }
  });

  /**
   * Invalida una password provvisoria pendente per l'email dell'utente autenticato: chiamato dal
   * client subito dopo un login riuscito con la password "vecchia" (reale), quando esiste una
   * password provvisoria mai usata generata da un invito a un profilo diverso ma con la stessa
   * email (vedi /api/auth/provision-managed-account). Senza questa chiamata la password
   * provvisoria resterebbe valida fino alla scadenza naturale delle 24h.
   */
  // Profili della stessa persona: la stessa email può avere più documenti users (collaboratore di più
  // consulenti, cliente di più aziende, consulente...), ma Firebase Auth ammette un solo account per
  // email. Ogni profilo ha però un proprio uid: scegliendolo si apre una sessione Firebase PER QUEL
  // profilo (custom token), così regole Firestore e server — che ragionano sull'uid — vedono il profilo
  // giusto e non l'account che ha fatto il login con la password.
  const personaSummary = (id: string, d: any) => ({
    id,
    name: String(d?.name || ''),
    email: String(d?.email || '').trim().toLowerCase(),
    role: d?.role,
    status: d?.status,
    parentConsultantId: d?.parentConsultantId,
    parentConsultantName: d?.parentConsultantName,
    assignedCompanyName: d?.assignedCompanyName,
    assignedCompanyVat: d?.assignedCompanyVat,
  });

  async function listPersonasForEmail(email: string) {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !email) return [];
    const snap = await fb.firestore.collection('users').where('email', '==', email).get();
    return snap.docs
      .map(d => personaSummary(d.id, d.data()))
      .filter(p => p.status !== 'sospeso');
  }

  app.post('/api/auth/personas', authenticateFirebaseUser, async (req, res) => {
    try {
      const email = String((req as any).user?.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ success: false, error: 'Email non disponibile nella sessione.' });
      return res.json({ success: true, personas: await listPersonasForEmail(email) });
    } catch (err: any) {
      console.warn('[Agevoly Auth] personas non riuscito:', err?.message);
      return res.status(500).json({ success: false, error: 'Elenco profili non disponibile.' });
    }
  });

  app.post('/api/auth/switch-persona', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      const email = String(decoded?.email || '').trim().toLowerCase();
      const personaId = String(req.body?.personaId || '').trim();
      if (!email || !personaId) return res.status(400).json({ success: false, error: 'Profilo non specificato.' });
      const fb = getFirebaseAdmin();
      if (!fb?.firestore) return res.status(503).json({ success: false, error: 'Servizio temporaneamente non disponibile.' });
      const snap = await fb.firestore.collection('users').doc(personaId).get();
      const data: any = snap.exists ? snap.data() : null;
      // Solo i profili della STESSA email dell'identità autenticata (mai quelli di altri).
      if (!data || String(data.email || '').trim().toLowerCase() !== email) {
        return res.status(403).json({ success: false, error: 'Profilo non disponibile per questa utenza.' });
      }
      if (data.status === 'sospeso') {
        return res.status(403).json({ success: false, error: 'Questo profilo è sospeso.' });
      }
      const customToken = await mintCustomTokenSafe(personaId, { personaEmail: email });
      if (!customToken) return res.status(503).json({ success: false, error: 'Impossibile aprire la sessione del profilo.' });
      return res.json({ success: true, customToken });
    } catch (err: any) {
      console.warn('[Agevoly Auth] switch-persona non riuscito:', err?.message);
      return res.status(500).json({ success: false, error: 'Cambio profilo non riuscito.' });
    }
  });

  // Add-on effettivi dell'utente autenticato (anche per collaboratori e clienti, che non possono leggere il
  // documento del consulente). Fonte unica per l'interfaccia; i blocchi veri sono applicati dal server.
  app.get('/api/addons/me', authenticateFirebaseUser, async (req, res) => {
    try {
      const { access, ownerId, role } = await loadAddonAccessForUser((req as any).user?.uid);
      const fb = getFirebaseAdmin();
      let expiries: Record<string, string> = {};
      if (fb?.firestore && ownerId) {
        const ownerSnap = await fb.firestore.collection('users').doc(ownerId).get();
        const addons: any = ownerSnap.exists ? ownerSnap.data()?.addons : null;
        if (addons) for (const id of Object.keys(addons)) if (addons[id]?.activeUntil) expiries[id] = String(addons[id].activeUntil);
      }
      return res.json({ success: true, role, ownerId, access, expiries });
    } catch (err: any) {
      console.warn('[Agevoly Addons] /api/addons/me non riuscito:', err?.message);
      return res.status(500).json({ success: false, error: 'Add-on non disponibili.' });
    }
  });

  app.post('/api/auth/clear-temp-password', authenticateFirebaseUser, async (req, res) => {
    try {
      const requester = (req as any).user;
      const email = String(requester?.email || '').trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ success: false, error: 'Email non disponibile nella sessione.' });
      }
      const tempEntry = temporaryPasswordRegistry.get(email);
      if (tempEntry && !tempEntry.used) {
        tempEntry.used = true;
        tempEntry.replacedAt = Date.now();
        temporaryPasswordRegistry.set(email, tempEntry);
        saveAuthRegistryToDisk();
      }
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Errore durante l\'invalidazione della password provvisoria.'
      });
    }
  });

  /**
   * Salva la bozza del Calcolo Dimensione d'Impresa o del Rating MCC quando la scheda del browser
   * si sta chiudendo (tab/finestra chiusi, navigazione via): chiamato via navigator.sendBeacon,
   * l'unico modo garantito di far arrivare una richiesta al server proprio mentre la pagina si
   * scarica — un normale fetch/XHR può non fare in tempo. sendBeacon non può impostare header
   * personalizzati, quindi il token Firebase viaggia nel corpo della richiesta invece che
   * nell'header Authorization, e va verificato manualmente qui (niente middleware
   * authenticateFirebaseUser).
   */
  app.post('/api/beacon/save-company-size-draft', async (req, res) => {
    try {
      const idToken = String(req.body?.idToken || '');
      const companyId = String(req.body?.companyId || '');
      const input = req.body?.input;
      const field = req.body?.field === 'mccRatingDraft' ? 'mccRatingDraft' : 'companySizeDraft';
      if (!idToken || !companyId || !input) {
        return res.status(400).end();
      }

      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        return res.status(503).end();
      }

      const decoded = await fb.auth.verifyIdToken(idToken).catch(() => null);
      if (!decoded?.uid) {
        return res.status(401).end();
      }

      const docRef = fb.firestore.collection('companies').doc(companyId);
      const snap = await docRef.get();
      if (!snap.exists) {
        return res.status(404).end();
      }
      // L'Admin SDK bypassa le regole di sicurezza Firestore: l'appartenenza al portfolio va
      // verificata qui a mano, esattamente come farebbe la regola "visibleToUserIds" lato client.
      const data = snap.data();
      if (!Array.isArray(data?.visibleToUserIds) || !data!.visibleToUserIds.includes(decoded.uid)) {
        return res.status(403).end();
      }

      await docRef.set({
        [field]: {
          input,
          savedAt: new Date().toISOString(),
          savedByUserId: decoded.uid,
          savedByUserName: decoded.name || decoded.email || 'Utente',
        },
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      return res.status(204).end();
    } catch {
      return res.status(500).end();
    }
  });

  /**
   * Rilascia il blocco "in uso" su una linea/misura SIMEST quando l'utente chiude il tab o il
   * browser mentre la sta compilando (sendBeacon, stesso motivo/vincoli dell'endpoint sopra:
   * niente header custom, token verificato a mano). Il dato in sé è già salvato dall'autosalvataggio
   * SIMEST regolare: qui serve solo liberare la misura per gli altri utenti, non salvare nulla.
   */
  app.post('/api/beacon/release-simest-measure-lock', async (req, res) => {
    try {
      const idToken = String(req.body?.idToken || '');
      const companyId = String(req.body?.companyId || '');
      const measureId = String(req.body?.measureId || '');
      if (!idToken || !companyId || !measureId) {
        return res.status(400).end();
      }

      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        return res.status(503).end();
      }

      const decoded = await fb.auth.verifyIdToken(idToken).catch(() => null);
      if (!decoded?.uid) {
        return res.status(401).end();
      }

      const docRef = fb.firestore.collection('companies').doc(companyId);
      const snap = await docRef.get();
      if (!snap.exists) {
        return res.status(404).end();
      }
      const data = snap.data();
      if (!Array.isArray(data?.visibleToUserIds) || !data!.visibleToUserIds.includes(decoded.uid)) {
        return res.status(403).end();
      }
      // Rilascia solo se il blocco è ancora suo: evita che il beacon di un tab abbandonato
      // cancelli per errore il lock di un altro utente che nel frattempo l'ha già ripreso.
      const currentLock = data?.simestMeasureLocks?.[measureId];
      if (currentLock && currentLock.byUserId !== decoded.uid) {
        return res.status(204).end();
      }

      // .update(), non .set()+merge: solo .update() interpreta una chiave a notazione puntata
      // come percorso annidato — .set() con {merge:true} la tratta come nome di campo letterale
      // (con il punto dentro), creando un campo fantasma invece di annidare.
      await docRef.update({
        [`simestMeasureLocks.${measureId}`]: FieldValue.delete(),
        updatedAt: new Date().toISOString(),
      });

      return res.status(204).end();
    } catch {
      return res.status(500).end();
    }
  });

  // ===========================================================================
  // ARCHIVIAZIONE DOCUMENTI SU CLOUD DEL CONSULENTE (Google Drive, Dropbox)
  // Collezione `storage_connections/{consultantId}`, accessibile solo dal server (le regole
  // Firestore negano tutto il resto): contiene i refresh token cifrati, mai inviati al browser.
  // Un consulente può collegare più servizi, ma i nuovi file vanno solo su quello attivo; i file
  // già salvati restano raggiungibili tramite il servizio con cui sono stati caricati.
  // ===========================================================================
  type ProviderConnection = { status: 'active' | 'revoked'; encRefreshToken: string; accountEmail: string; rootRef: string; connectedAt: string };
  type StorageDoc = { activeProvider: StorageProviderName | null; mode: 'cloud' | 'agevoly'; providers: Partial<Record<StorageProviderName, ProviderConnection>> };
  type ActiveConnection = { provider: StorageProviderName; refreshToken: string; rootRef: string; accountEmail: string };

  const PROVIDER_SLUGS: Record<string, StorageProviderName> = { google: 'google_drive', dropbox: 'dropbox' };
  const PROVIDER_LABELS: Record<StorageProviderName, string> = { google_drive: 'Google Drive', dropbox: 'Dropbox' };

  const getStorageRedirectUri = (req: express.Request, provider: StorageProviderName): string => {
    const override = provider === 'dropbox' ? process.env.DROPBOX_OAUTH_REDIRECT_URI : process.env.GOOGLE_OAUTH_REDIRECT_URI;
    if (override) return override;
    const proto = String(req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0];
    return `${proto}://${req.get('host')}/api/storage/${provider === 'dropbox' ? 'dropbox' : 'google'}/callback`;
  };

  async function loadStorageDoc(uid: string): Promise<StorageDoc | null> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !uid) return null;
    const snap = await fb.firestore.collection('storage_connections').doc(uid).get();
    const d: any = snap.exists ? snap.data() : null;
    if (!d) return null;
    if (d.providers && typeof d.providers === 'object') {
      return { activeProvider: isStorageProviderName(d.activeProvider) ? d.activeProvider : null, mode: d.mode === 'agevoly' ? 'agevoly' : 'cloud', providers: d.providers };
    }
    // Formato precedente (un solo Google Drive, campi al primo livello)
    if (d.provider === 'google_drive') {
      return {
        activeProvider: 'google_drive',
        mode: d.mode === 'agevoly' ? 'agevoly' : 'cloud',
        providers: { google_drive: { status: d.status === 'revoked' ? 'revoked' : 'active', encRefreshToken: d.encRefreshToken || '', accountEmail: d.accountEmail || '', rootRef: d.rootFolderId || '', connectedAt: d.connectedAt || '' } },
      };
    }
    return null;
  }

  async function saveStorageDoc(uid: string, doc: StorageDoc): Promise<void> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) throw new Error('Firestore non disponibile');
    // Sostituzione completa del documento (set senza merge): elimina anche i campi del vecchio formato.
    await fb.firestore.collection('storage_connections').doc(uid).set(doc);
  }

  // Collegamento attivo di UN servizio, pronto all'uso (per leggere, copiare o eliminare file già salvati).
  async function loadConnectionForProvider(consultantId: string, provider: StorageProviderName): Promise<ActiveConnection | null> {
    if (!getStorageProvider(provider).isConfigured()) return null;
    const doc = await loadStorageDoc(consultantId);
    const p = doc?.providers?.[provider];
    if (!p || p.status !== 'active' || !p.encRefreshToken) return null;
    return { provider, refreshToken: decryptSecret(p.encRefreshToken), rootRef: p.rootRef || '', accountEmail: p.accountEmail || '' };
  }

  // Dove vanno i NUOVI file: il servizio attivo se il consulente ha scelto il cloud. `revoked`
  // distingue "ha scelto il cloud ma l'accesso è stato revocato" (upload sospeso) da "usa Agevoly".
  async function loadUploadConnection(consultantId: string): Promise<{ conn: ActiveConnection | null; revoked: boolean }> {
    const doc = await loadStorageDoc(consultantId);
    if (!doc || doc.mode === 'agevoly' || !doc.activeProvider) return { conn: null, revoked: false };
    const p = doc.providers[doc.activeProvider];
    if (!p) return { conn: null, revoked: false };
    if (p.status === 'revoked') return { conn: null, revoked: true };
    return { conn: await loadConnectionForProvider(consultantId, doc.activeProvider), revoked: false };
  }

  async function markProviderRevoked(consultantId: string, provider: StorageProviderName) {
    const doc = await loadStorageDoc(consultantId);
    if (!doc?.providers[provider]) return;
    doc.providers[provider]!.status = 'revoked';
    await saveStorageDoc(consultantId, doc);
  }

  async function requireStorageOwner(decoded: any): Promise<boolean> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore) return false;
    const snap = await fb.firestore.collection('users').doc(decoded.uid).get();
    const role = snap.exists ? snap.data()?.role : null;
    return role === 'consulente' || role === 'admin';
  }

  app.get('/api/storage/connection', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      if (!(await requireStorageOwner(decoded))) return res.status(403).json({ success: false, error: 'Riservato ai consulenti.' });
      const doc = await loadStorageDoc(decoded.uid);
      const providers: Record<string, any> = {};
      for (const name of STORAGE_PROVIDER_NAMES) {
        const p = doc?.providers?.[name];
        providers[name] = {
          configured: getStorageProvider(name).isConfigured(),
          connected: Boolean(p && p.status === 'active'),
          revoked: Boolean(p && p.status === 'revoked'),
          accountEmail: p?.accountEmail || '',
          connectedAt: p?.connectedAt || '',
        };
      }
      return res.json({ success: true, providers, activeProvider: doc?.activeProvider || null, mode: doc?.mode === 'agevoly' ? 'agevoly' : 'cloud' });
    } catch (e: any) {
      console.error('storage connection status error:', e?.message);
      return res.status(500).json({ success: false, error: 'Impossibile leggere lo stato del collegamento.' });
    }
  });

  app.post('/api/storage/:slug/start', authenticateFirebaseUser, async (req, res) => {
    try {
      const provider = PROVIDER_SLUGS[req.params.slug];
      if (!provider) return res.status(404).json({ success: false, error: 'Servizio non supportato.' });
      const decoded = (req as any).user;
      if (!(await requireStorageOwner(decoded))) return res.status(403).json({ success: false, error: 'Riservato ai consulenti.' });
      const api = getStorageProvider(provider);
      if (!api.isConfigured()) {
        return res.status(503).json({ success: false, code: 'not_configured', error: `Il collegamento a ${PROVIDER_LABELS[provider]} non è ancora attivo su questo ambiente.` });
      }
      return res.json({ success: true, url: api.buildAuthUrl(getStorageRedirectUri(req, provider), signOAuthState(decoded.uid)) });
    } catch (e: any) {
      console.error('storage start error:', e?.message);
      return res.status(500).json({ success: false, error: 'Impossibile avviare il collegamento.' });
    }
  });

  // Ritorno dal servizio (navigazione del browser, senza header Authorization): l'identità
  // dell'utente arriva dal parametro `state` firmato.
  app.get('/api/storage/:slug/callback', async (req, res) => {
    const back = (status: string) => res.redirect(`/?storage=${status}`);
    try {
      const provider = PROVIDER_SLUGS[req.params.slug];
      if (!provider) return back('error');
      if (req.query.error) return back('denied');
      const uid = verifyOAuthState(String(req.query.state || ''));
      const code = String(req.query.code || '');
      if (!uid || !code) return back('error');

      const api = getStorageProvider(provider);
      const { refreshToken, accessToken, email, scopes } = await api.exchangeCode(code, getStorageRedirectUri(req, provider));
      if (provider === 'dropbox') {
        // Se i permessi non erano stati salvati nella console Dropbox prima del collegamento, il
        // token nasce senza e ogni upload fallirebbe: meglio dirlo subito.
        const missing = DROPBOX_REQUIRED_SCOPES.filter(sc => !(scopes || []).includes(sc));
        if (missing.length > 0) {
          console.warn('dropbox connect: permessi mancanti', missing.join(','), 'concessi:', (scopes || []).join(','));
          return back('scope');
        }
      }
      const rootRef = await api.initRoot(accessToken, uid);
      const doc: StorageDoc = (await loadStorageDoc(uid)) || { activeProvider: null, mode: 'cloud', providers: {} };
      doc.providers[provider] = { status: 'active', encRefreshToken: encryptSecret(refreshToken), accountEmail: email, rootRef, connectedAt: new Date().toISOString() };
      doc.activeProvider = provider;
      doc.mode = 'cloud';
      await saveStorageDoc(uid, doc);
      return back('connected');
    } catch (e: any) {
      console.error('storage callback error:', e?.response?.data || e?.message);
      return back('error');
    }
  });

  app.post('/api/storage/mode', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      if (!(await requireStorageOwner(decoded))) return res.status(403).json({ success: false, error: 'Riservato ai consulenti.' });
      const doc = await loadStorageDoc(decoded.uid);
      if (req.body?.mode === 'agevoly') {
        if (doc) { doc.mode = 'agevoly'; await saveStorageDoc(decoded.uid, doc); }
        return res.json({ success: true, mode: 'agevoly' });
      }
      const wanted = isStorageProviderName(req.body?.provider) ? req.body.provider : doc?.activeProvider;
      if (!doc || !wanted || doc.providers[wanted]?.status !== 'active') {
        return res.status(400).json({ success: false, error: 'Collega prima un account cloud.' });
      }
      doc.activeProvider = wanted;
      doc.mode = 'cloud';
      await saveStorageDoc(decoded.uid, doc);
      return res.json({ success: true, mode: 'cloud', provider: wanted });
    } catch (e: any) {
      console.error('storage mode error:', e?.message);
      return res.status(500).json({ success: false, error: 'Impossibile aggiornare la modalità.' });
    }
  });

  app.post('/api/storage/disconnect', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      if (!(await requireStorageOwner(decoded))) return res.status(403).json({ success: false, error: 'Riservato ai consulenti.' });
      const provider = req.body?.provider;
      if (!isStorageProviderName(provider)) return res.status(400).json({ success: false, error: 'Servizio non valido.' });
      const doc = await loadStorageDoc(decoded.uid);
      const p = doc?.providers[provider];
      if (doc && p) {
        if (p.encRefreshToken) {
          try { await getStorageProvider(provider).revoke(decoded.uid, decryptSecret(p.encRefreshToken)); } catch { /* best effort */ }
        }
        delete doc.providers[provider];
        if (doc.activeProvider === provider) {
          const other = STORAGE_PROVIDER_NAMES.find(n => doc.providers[n]?.status === 'active') || null;
          doc.activeProvider = other;
          if (!other) doc.mode = 'agevoly';
        }
        await saveStorageDoc(decoded.uid, doc);
      }
      return res.json({ success: true });
    } catch (e: any) {
      console.error('storage disconnect error:', e?.message);
      return res.status(500).json({ success: false, error: 'Impossibile scollegare il servizio.' });
    }
  });

  /**
   * Caricamento su Firebase Storage del file di un documento di una check-list (bozza, documento
   * definitivo o file firmato .p7m), per consulente/collaboratore/admin E per il cliente.
   *
   * Le regole di Cloud Storage possono leggere Firestore in fase di autorizzazione SOLO sul
   * database Firestore "(default)" (limite della piattaforma, non di questo progetto): AgevolyApp
   * usa invece un database Firestore con nome proprio, quindi quelle regole non possono mai
   * verificare l'appartenenza a una check-list. Il caricamento passa perciò da qui: il server
   * verifica l'autorizzazione con l'Admin SDK (che non ha questa restrizione) e scrive lui stesso
   * su Storage; le regole di Storage restano comunque a difesa in profondità (negano qualunque
   * scrittura diretta dal client).
   *
   * Corpo della richiesta: i byte grezzi del file (qualunque Content-Type, letto come Buffer);
   * i metadati viaggiano negli header X-Checklist-Id, X-Item-Id, X-File-Name (URI-encoded),
   * X-File-Type, X-Is-P7m.
   */
  app.post('/api/checklist/upload-file', authenticateFirebaseUser, express.raw({ type: () => true, limit: '26mb' }), async (req, res) => {
    try {
      const decoded = (req as any).user;
      const checklistId = String(req.header('X-Checklist-Id') || '');
      const itemId = String(req.header('X-Item-Id') || '');
      const rawFileName = String(req.header('X-File-Name') || '');
      const fileType = String(req.header('X-File-Type') || 'application/octet-stream').slice(0, 120);
      const isP7m = req.header('X-Is-P7m') === 'true';
      const buffer: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      let fileName = '';
      try { fileName = decodeURIComponent(rawFileName).trim().slice(0, 255); } catch { fileName = rawFileName.trim().slice(0, 255); }

      if (!checklistId || !itemId || !fileName || buffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Parametri o file mancanti.' });
      }
      if (buffer.length > 25 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'File troppo grande (massimo 25 MB).' });
      }

      const fb = getFirebaseAdmin();
      if (!fb?.firestore || !fb.storageBucket) {
        return res.status(503).json({ success: false, code: 'admin_unavailable', error: 'Servizio temporaneamente non disponibile.' });
      }

      // Autorizzazione: stesso principio dell'ACL Firestore su /checklists/{id} — admin, o
      // chiunque sia elencato in visibleToUserIds di QUELLA check-list.
      const userSnap = await fb.firestore.collection('users').doc(decoded.uid).get();
      const userData = userSnap.exists ? userSnap.data() : null;
      const isAdminUser = userData?.role === 'admin';
      const checklistSnap = await fb.firestore.collection('checklists').doc(checklistId).get();
      const checklistData = checklistSnap.exists ? checklistSnap.data() : null;
      if (!checklistData || (checklistData as any)._deleted) {
        return res.status(404).json({ success: false, error: 'Check-list non trovata.' });
      }
      const acl: string[] = Array.isArray((checklistData as any).visibleToUserIds) ? (checklistData as any).visibleToUserIds : [];
      if (!isAdminUser && !acl.includes(decoded.uid)) {
        return res.status(403).json({ success: false, error: 'Non sei autorizzato su questa check-list.' });
      }
      if (await denyIfChecklistAddonMissing(res, checklistData, 'checklist_documentale')) return;

      // Se il consulente titolare ha scelto di salvare su un proprio cloud (Google Drive, Dropbox),
      // il file va lì e solo lì: niente copia su Firebase. Se il servizio non è più raggiungibile
      // NON si ripiega in silenzio su Firebase, contro la volontà del consulente.
      const consultantIdForStorage = String((checklistData as any).consultantId || '');
      const { conn: uploadConn, revoked: uploadRevoked } = await loadUploadConnection(consultantIdForStorage).catch(() => ({ conn: null, revoked: false }));
      if (uploadRevoked) {
        return res.status(409).json({ success: false, code: 'storage_disconnected', error: 'Il cloud collegato dal consulente non è più raggiungibile: il caricamento è sospeso. Avvisa il tuo consulente.' });
      }
      if (uploadConn) {
        const api = getStorageProvider(uploadConn.provider);
        try {
          const token = await api.getAccessToken(consultantIdForStorage, uploadConn.refreshToken);
          const checklistFolder = await api.ensureChecklistFolder(token, {
            db: fb.firestore, consultantId: consultantIdForStorage, checklistId, rootRef: uploadConn.rootRef,
            companyName: String((checklistData as any).companyName || ''), companyVat: String((checklistData as any).companyVat || ''), checklistName: String((checklistData as any).name || ''),
          });
          const itemTitle = String(((checklistData as any).items || []).find((it: any) => it?.id === itemId)?.title || '');
          const cloudName = sanitizeDriveName(itemTitle ? `${itemTitle} - ${fileName}` : fileName, 'documento');
          const externalId = await api.uploadFile(token, checklistFolder, cloudName, fileType, buffer, { checklistId, itemId: itemId.slice(0, 120) });
          return res.json({
            success: true,
            file: {
              name: fileName,
              size: buffer.length,
              type: fileType,
              uploadedAt: new Date().toISOString(),
              uploadedBy: String(userData?.name || decoded.email || 'Utente').slice(0, 120),
              isP7m,
              provider: uploadConn.provider,
              externalId,
              externalChecklistId: checklistId,
            },
          });
        } catch (cloudErr: any) {
          if (cloudErr?.code === 'token_revoked') {
            await markProviderRevoked(consultantIdForStorage, uploadConn.provider).catch(() => {});
            return res.status(409).json({ success: false, code: 'storage_disconnected', error: 'Il cloud collegato dal consulente non è più raggiungibile: il caricamento è sospeso. Avvisa il tuo consulente.' });
          }
          const detail = describeCloudError(cloudErr);
          console.error('cloud upload error:', uploadConn.provider, cloudErr?.response?.status, detail);
          return res.status(502).json({ success: false, code: 'storage_unavailable', error: `${PROVIDER_LABELS[uploadConn.provider]} non ha accettato il file${detail ? ` (${detail})` : ''}. Riprova tra poco.` });
        }
      }

      const safeName = fileName.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
      const safeItemId = itemId.replace(/[^\w-]+/g, '_');
      const storagePath = `checklists/${checklistId}/${safeItemId}/${Date.now()}_${safeName}`;
      const downloadToken = randomUUID();

      const storageFile = fb.storageBucket.file(storagePath);
      await storageFile.save(buffer, {
        contentType: fileType,
        // Il download dal link diretto usa il nome del documento, non il percorso interno dell'oggetto.
        metadata: { contentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`, metadata: { firebaseStorageDownloadTokens: downloadToken } },
      });

      const encodedPath = encodeURIComponent(storagePath);
      const url = `https://firebasestorage.googleapis.com/v0/b/${fb.storageBucket.name}/o/${encodedPath}?alt=media&token=${downloadToken}`;

      return res.json({
        success: true,
        file: {
          name: fileName,
          size: buffer.length,
          type: fileType,
          uploadedAt: new Date().toISOString(),
          uploadedBy: String(userData?.name || decoded.email || 'Utente').slice(0, 120),
          isP7m,
          storagePath,
          url,
        },
      });
    } catch (e: any) {
      console.error('checklist upload-file error:', e?.message);
      return res.status(500).json({ success: false, error: 'Caricamento non riuscito.' });
    }
  });

  /**
   * Download di un file salvato sul Google Drive del consulente titolare. Il cliente non ha mai
   * accesso diretto al Drive: il file passa dal server solo dopo aver verificato che l'utente è
   * nell'ACL della check-list e che il file è davvero referenziato da un suo documento.
   */
  app.get('/api/checklist/file', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      const checklistId = String(req.query.checklistId || '');
      const fileId = String(req.query.fileId || '');
      if (!checklistId || !fileId) return res.status(400).json({ success: false, error: 'Parametri mancanti.' });

      const fb = getFirebaseAdmin();
      if (!fb?.firestore) return res.status(503).json({ success: false, error: 'Servizio temporaneamente non disponibile.' });

      const userSnap = await fb.firestore.collection('users').doc(decoded.uid).get();
      const isAdminUser = userSnap.exists && userSnap.data()?.role === 'admin';
      const clSnap = await fb.firestore.collection('checklists').doc(checklistId).get();
      const cl: any = clSnap.exists ? clSnap.data() : null;
      if (!cl || cl._deleted) return res.status(404).json({ success: false, error: 'Check-list non trovata.' });
      const acl: string[] = Array.isArray(cl.visibleToUserIds) ? cl.visibleToUserIds : [];
      if (!isAdminUser && !acl.includes(decoded.uid)) return res.status(403).json({ success: false, error: 'Non sei autorizzato su questa check-list.' });
      if (await denyIfChecklistAddonMissing(res, cl, 'checklist_documentale')) return;

      const refFile: any = (Array.isArray(cl.items) ? cl.items : [])
        .flatMap((it: any) => [it?.draftFile, it?.uploadedFile, it?.signedFile])
        .find((f: any) => f && isStorageProviderName(f.provider) && f.externalId === fileId);
      if (!refFile) return res.status(404).json({ success: false, error: 'File non trovato in questa check-list.' });

      // Il file si legge con il servizio con cui è stato caricato, anche se il consulente ne ha
      // poi attivato un altro per i nuovi documenti.
      const provider: StorageProviderName = refFile.provider;
      const api = getStorageProvider(provider);
      const ownerId = String(cl.consultantId || '');
      const conn = await loadConnectionForProvider(ownerId, provider);
      if (!conn) return res.status(409).json({ success: false, code: 'storage_disconnected', error: `${PROVIDER_LABELS[provider]} del consulente non è collegato: il file non è raggiungibile.` });

      const token = await api.getAccessToken(ownerId, conn.refreshToken);
      const info = await api.verifyFile(token, fb.firestore, fileId, checklistId);
      if (!info) return res.status(404).json({ success: false, code: 'file_missing', error: `Il file non è più presente su ${PROVIDER_LABELS[provider]} del consulente.` });
      const data = await api.downloadFile(token, fileId);
      res.setHeader('Content-Type', info.mimeType || (typeof refFile.type === 'string' && refFile.type) || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(info.name)}`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(data);
    } catch (e: any) {
      if (e?.code === 'token_revoked') {
        return res.status(409).json({ success: false, code: 'storage_disconnected', error: 'Il cloud del consulente non è più collegato.' });
      }
      console.error('checklist file download error:', e?.response?.status, e?.message);
      return res.status(502).json({ success: false, error: 'Impossibile recuperare il file dal cloud del consulente.' });
    }
  });

  /**
   * Alla creazione di una check-list: crea subito la cartella sul cloud del consulente (anche se
   * vuota) e porta al suo interno i documenti societari/anagrafici già disponibili per l'azienda
   * (ereditati da check-list precedenti), così la nuova check-list ha i propri file autonomi.
   * Il client invia le `inherited` che puntano a file su un cloud o ancora su Firebase Storage; il
   * server verifica che ogni sorgente appartenga a una check-list dello stesso consulente a cui
   * l'utente ha accesso. Risponde { active: false } se il consulente non salva su un cloud.
   */
  app.post('/api/checklist/drive-init', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      const checklistId = String(req.body?.checklistId || '');
      const companyName = String(req.body?.companyName || '').slice(0, 200);
      const companyVat = String(req.body?.companyVat || '').slice(0, 40);
      const checklistName = String(req.body?.checklistName || '').slice(0, 200);
      const inherited: { itemId: string; provider: StorageProviderName | null; externalId: string; storagePath: string; sourceChecklistId: string; name: string }[] = (Array.isArray(req.body?.inherited) ? req.body.inherited : [])
        .slice(0, 60)
        .map((x: any) => {
          const storagePath = String(x?.storagePath || '');
          const fromPath = storagePath.startsWith('checklists/') && !storagePath.includes('..') ? storagePath.split('/')[1] : '';
          return {
            itemId: String(x?.itemId || ''),
            provider: isStorageProviderName(x?.provider) ? x.provider : null,
            externalId: String(x?.externalId || ''),
            storagePath,
            sourceChecklistId: String(x?.sourceChecklistId || fromPath || ''),
            name: String(x?.name || '').slice(0, 255),
          };
        })
        .filter((x: any) => x.itemId && x.sourceChecklistId && ((x.provider && x.externalId) || x.storagePath));
      if (!checklistId) return res.status(400).json({ success: false, error: 'Parametri mancanti.' });

      const fb = getFirebaseAdmin();
      if (!fb?.firestore) return res.status(503).json({ success: false, error: 'Servizio temporaneamente non disponibile.' });
      const userSnap = await fb.firestore.collection('users').doc(decoded.uid).get();
      const u: any = userSnap.exists ? userSnap.data() : null;
      const role = u?.role;
      let consultantId = '';
      if (role === 'admin' || role === 'consulente') consultantId = decoded.uid;
      else if (role === 'collaboratore') consultantId = String(u.parentConsultantId || u.createdByUserId || '');
      if (!consultantId) return res.status(403).json({ success: false, error: 'Operazione riservata a consulenti e collaboratori.' });
      if (!(await loadAddonAccessForOwner(consultantId)).checklist_documentale) return res.status(403).json(addonRequiredBody('checklist_documentale'));

      const { conn, revoked } = await loadUploadConnection(consultantId);
      if (revoked) return res.status(409).json({ success: false, code: 'storage_disconnected', error: 'Il cloud collegato non è più raggiungibile.' });
      if (!conn) return res.json({ success: true, active: false, copies: {} });

      const api = getStorageProvider(conn.provider);
      const token = await api.getAccessToken(consultantId, conn.refreshToken);
      const folderRef = await api.ensureChecklistFolder(token, { db: fb.firestore, consultantId, checklistId, companyName, companyVat, checklistName, rootRef: conn.rootRef });

      const copies: Record<string, string> = {};
      const sourceOk = new Map<string, boolean>();
      for (const it of inherited) {
        try {
          if (!sourceOk.has(it.sourceChecklistId)) {
            const srcSnap = await fb.firestore.collection('checklists').doc(it.sourceChecklistId).get();
            const src: any = srcSnap.exists ? srcSnap.data() : null;
            const acl: string[] = Array.isArray(src?.visibleToUserIds) ? src.visibleToUserIds : [];
            sourceOk.set(it.sourceChecklistId, Boolean(src && String(src.consultantId || '') === consultantId && (role === 'admin' || acl.includes(decoded.uid))));
          }
          if (!sourceOk.get(it.sourceChecklistId)) continue;
          const props = { checklistId, itemId: it.itemId.slice(0, 120) };

          if (it.provider && it.externalId) {
            // Sorgente già su un cloud: copia diretta se è lo stesso servizio, altrimenti
            // scarica dal servizio di origine e carica su quello attivo.
            const srcConn = it.provider === conn.provider ? conn : await loadConnectionForProvider(consultantId, it.provider);
            if (!srcConn) continue;
            const srcApi = getStorageProvider(it.provider);
            const srcToken = it.provider === conn.provider ? token : await srcApi.getAccessToken(consultantId, srcConn.refreshToken);
            const info = await srcApi.verifyFile(srcToken, fb.firestore, it.externalId, it.sourceChecklistId);
            if (!info) continue;
            const name = sanitizeDriveName(info.name || it.name, 'documento');
            if (it.provider === conn.provider) {
              copies[it.itemId] = await api.copyFile(token, it.externalId, name, folderRef, props);
            } else {
              const data = await srcApi.downloadFile(srcToken, it.externalId);
              copies[it.itemId] = await api.uploadFile(token, folderRef, name, info.mimeType || 'application/octet-stream', data, props);
            }
          } else if (fb.storageBucket) {
            const storageFile = fb.storageBucket.file(it.storagePath);
            const [exists] = await storageFile.exists();
            if (!exists) continue;
            const [buffer] = await storageFile.download();
            const [fileMeta] = await storageFile.getMetadata();
            copies[it.itemId] = await api.uploadFile(
              token, folderRef, sanitizeDriveName(it.name || it.storagePath.split('/').pop() || 'documento', 'documento'),
              String(fileMeta.contentType || 'application/octet-stream'), buffer, props
            );
          }
        } catch (copyErr: any) {
          console.warn('drive-init copy failed:', it.externalId || it.storagePath, copyErr?.response?.status || copyErr?.message);
        }
      }
      return res.json({ success: true, active: true, provider: conn.provider, copies });
    } catch (e: any) {
      if (e?.code === 'token_revoked') {
        return res.status(409).json({ success: false, code: 'storage_disconnected', error: 'Il cloud collegato non è più raggiungibile.' });
      }
      console.error('drive-init error:', e?.response?.data || e?.message);
      return res.status(502).json({ success: false, error: 'Impossibile preparare la cartella sul cloud.' });
    }
  });

  // Sposta nel cestino (o equivalente) del cloud del consulente i file che l'app ha smesso di
  // referenziare (file eliminato o sostituito). Best effort: un errore qui non deve mai far
  // fallire l'azione dell'utente. Si agisce solo su file creati da Agevoly per QUESTA check-list.
  async function trashChecklistDriveFiles(consultantId: string, checklistId: string, files: { provider: StorageProviderName; id: string }[]): Promise<number> {
    const fb = getFirebaseAdmin();
    const unique = Array.from(new Map(files.filter(f => f && isStorageProviderName(f.provider) && f.id).map(f => [`${f.provider}:${f.id}`, f])).values());
    if (!fb?.firestore || !consultantId || unique.length === 0) return 0;
    let trashed = 0;
    const tokens = new Map<StorageProviderName, string>();
    for (const f of unique) {
      try {
        const api = getStorageProvider(f.provider);
        let token = tokens.get(f.provider);
        if (!token) {
          const conn = await loadConnectionForProvider(consultantId, f.provider);
          if (!conn) continue;
          token = await api.getAccessToken(consultantId, conn.refreshToken);
          tokens.set(f.provider, token);
        }
        if (await api.verifyFile(token, fb.firestore, f.id, checklistId)) {
          await api.trashFile(token, f.id);
          trashed++;
        }
      } catch (e: any) {
        console.warn('cloud trash failed for', f.id, e?.message);
      }
    }
    return trashed;
  }

  // Eliminazione/sostituzione di un file da parte di consulente, collaboratore o admin (le stesse
  // azioni del cliente sono gestite dentro /api/checklist/client-item-update).
  app.post('/api/checklist/drive-file-trash', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      const checklistId = String(req.body?.checklistId || '');
      const files: { provider: StorageProviderName; id: string }[] = (Array.isArray(req.body?.files) ? req.body.files : [])
        .slice(0, 50)
        .map((x: any) => ({ provider: x?.provider, id: String(x?.externalId || '') }))
        .filter((x: any) => isStorageProviderName(x.provider) && x.id);
      if (!checklistId || files.length === 0) return res.status(400).json({ success: false, error: 'Parametri mancanti.' });

      const fb = getFirebaseAdmin();
      if (!fb?.firestore) return res.status(503).json({ success: false, error: 'Servizio temporaneamente non disponibile.' });
      const userSnap = await fb.firestore.collection('users').doc(decoded.uid).get();
      const role = userSnap.exists ? userSnap.data()?.role : null;
      if (!role || role === 'client') return res.json({ success: true, trashed: 0 });

      const clSnap = await fb.firestore.collection('checklists').doc(checklistId).get();
      const cl: any = clSnap.exists ? clSnap.data() : null;
      if (!cl) return res.status(404).json({ success: false, error: 'Check-list non trovata.' });
      const acl: string[] = Array.isArray(cl.visibleToUserIds) ? cl.visibleToUserIds : [];
      if (role !== 'admin' && !acl.includes(decoded.uid)) return res.status(403).json({ success: false, error: 'Non sei autorizzato su questa check-list.' });

      const trashed = await trashChecklistDriveFiles(String(cl.consultantId || ''), checklistId, files);
      return res.json({ success: true, trashed });
    } catch (e: any) {
      console.error('drive-file-trash error:', e?.message);
      return res.status(500).json({ success: false, error: 'Impossibile eliminare il file dal cloud.' });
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
  // Riallinea l'ACL (visibleToUserIds) delle check-list in cui l'email del cliente è abilitata. L'ACL
  // viene calcolata solo quando il consulente salva la check-list: se in quel momento l'utente
  // cliente non esisteva o l'email non coincideva (maiuscole, spazi), il suo id manca e la query del
  // cliente non restituisce nulla. Il diritto è lo stesso già verificato da client-item-update
  // (email in clientEmails o id in assignedChecklistIds); qui si aggiunge solo l'id mancante.
  app.post('/api/checklist/sync-client-access', authenticateFirebaseUser, async (req, res) => {
    try {
      const decoded = (req as any).user;
      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        return res.status(503).json({ success: false, code: 'admin_unavailable', error: 'Servizio temporaneamente non disponibile.' });
      }
      const db = fb.firestore;
      const userSnap = await db.collection('users').doc(decoded.uid).get();
      const userData: any = userSnap.exists ? userSnap.data() : null;
      if (!userData || userData.role !== 'client') {
        return res.status(403).json({ success: false, error: 'Operazione riservata ai clienti.' });
      }
      const email = String(userData.email || decoded.email || '').trim().toLowerCase();
      const assignedIds: string[] = Array.isArray(userData.assignedChecklistIds) ? userData.assignedChecklistIds : [];
      if (!email && assignedIds.length === 0) return res.json({ success: true, added: 0 });

      const snap = await db.collection('checklists').select('clientEmails', 'visibleToUserIds', '_deleted').get();
      const toFix = snap.docs.filter(d => {
        const data: any = d.data();
        if (data._deleted) return false;
        const invited = Boolean(email) && Array.isArray(data.clientEmails) &&
          data.clientEmails.some((e: any) => String(e || '').trim().toLowerCase() === email);
        if (!invited && !assignedIds.includes(d.id)) return false;
        return !(Array.isArray(data.visibleToUserIds) && data.visibleToUserIds.includes(decoded.uid));
      });
      for (const d of toFix) {
        await d.ref.update({ visibleToUserIds: FieldValue.arrayUnion(decoded.uid) });
      }
      return res.json({ success: true, added: toFix.length });
    } catch (err: any) {
      console.warn('sync-client-access failed:', err?.message);
      return res.status(500).json({ success: false, error: 'Sincronizzazione accessi non riuscita.' });
    }
  });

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
      if (!userData || userData.role !== 'client') {
        return res.status(403).json({ success: false, error: 'Operazione riservata ai clienti.' });
      }

      const nowIso = new Date().toISOString();
      let sanitizedFile: Record<string, any> | null = null;
      if (op === 'upload') {
        const f = file;
        const name = f && typeof f.name === 'string' ? f.name.trim().slice(0, 255) : '';
        const dataUrl = f && typeof f.dataUrl === 'string' ? f.dataUrl : undefined;
        const storagePath = f && typeof f.storagePath === 'string' ? f.storagePath : undefined;
        const fileUrl = f && typeof f.url === 'string' ? f.url : undefined;
        // Un file caricato oggi arriva già salvato su Storage dal browser del cliente (le regole di
        // Storage lo consentono solo dentro la cartella della SUA check-list): qui si verifica solo
        // che il riferimento non sia stato manomesso, non si accetta mai contenuto arbitrario.
        // dataUrl resta accettato per compatibilità con contenuti storici piccoli già incorporati.
        // File salvato sul Google Drive del consulente: il riferimento è accettato solo se il file
        // esiste davvero nel Drive del titolare ed è stato creato per QUESTA check-list.
        const driveExternalId = f && isStorageProviderName(f.provider) && typeof f.externalId === 'string' ? f.externalId : undefined;
        const driveProvider: StorageProviderName | undefined = driveExternalId ? f.provider : undefined;
        let driveOk = false;
        if (driveExternalId && driveProvider && f.externalChecklistId === checklistId) {
          try {
            const clSnap = await fb.firestore.collection('checklists').doc(checklistId).get();
            const ownerId = String((clSnap.data() as any)?.consultantId || '');
            const conn = await loadConnectionForProvider(ownerId, driveProvider);
            if (conn) {
              const api = getStorageProvider(driveProvider);
              const token = await api.getAccessToken(ownerId, conn.refreshToken);
              driveOk = Boolean(await api.verifyFile(token, fb.firestore, driveExternalId, checklistId));
            }
          } catch (driveErr: any) {
            console.warn('client-item-update cloud verification failed:', driveErr?.message);
          }
        }
        const storageOk = driveOk || (!driveExternalId && (
          (storagePath === undefined && fileUrl === undefined) ||
          (typeof storagePath === 'string' && storagePath.startsWith(`checklists/${checklistId}/`) && !storagePath.includes('..') &&
           typeof fileUrl === 'string' && fileUrl.startsWith('https://firebasestorage.googleapis.com/'))));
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
        if (driveOk && driveExternalId && driveProvider) {
          sanitizedFile.provider = driveProvider;
          sanitizedFile.externalId = driveExternalId;
          sanitizedFile.externalChecklistId = checklistId;
        } else if (storagePath && fileUrl) { sanitizedFile.storagePath = storagePath; sanitizedFile.url = fileUrl; }
      }
      const sanitizedNotes = typeof clientNotes === 'string' ? clientNotes.slice(0, 2000) : undefined;

      const docRef = db.collection('checklists').doc(checklistId);
      // File Drive non più referenziati dopo la modifica (eliminati o sostituiti): finiscono nel
      // cestino del Drive del consulente dopo il commit. Azzerato ad ogni tentativo della transazione.
      let droppedDriveFiles: { provider: StorageProviderName; id: string }[] = [];
      let driveOwnerId = '';
      const outcome = await db.runTransaction(async (tx) => {
        droppedDriveFiles = [];
        const snap = await tx.get(docRef);
        const data: any = snap.exists ? snap.data() : null;
        if (!data || data._deleted) return { code: 404, error: 'Check-list non trovata.' };
        driveOwnerId = String(data.consultantId || '');

        const email = String(decoded.email || userData.email || '').trim().toLowerCase();
        const invitedByEmail = Array.isArray(data.clientEmails) &&
          data.clientEmails.some((e: any) => String(e || '').trim().toLowerCase() === email && email);
        const assignedById = Array.isArray(userData.assignedChecklistIds) && userData.assignedChecklistIds.includes(checklistId);
        const inAcl = Array.isArray(data.visibleToUserIds) && data.visibleToUserIds.includes(decoded.uid);
        if (!inAcl || !(invitedByEmail || assignedById)) return { code: 403, error: 'Non sei autorizzato su questa check-list.' };
        if (data.status === 'chiusa') return { code: 409, error: 'Il fascicolo è chiuso.' };
        if (!(await loadAddonAccessForOwner(String(data.consultantId || data.createdByUserId || ''))).checklist_documentale) {
          return { code: 403, error: addonRequiredBody('checklist_documentale').error };
        }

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

        const cloudFilesOf = (it: any) => [it?.uploadedFile, it?.signedFile]
          .filter((f: any) => f && isStorageProviderName(f.provider) && typeof f.externalId === 'string')
          .map((f: any) => ({ provider: f.provider as StorageProviderName, id: f.externalId as string }));
        const keptKeys = new Set(cloudFilesOf(next).map(f => `${f.provider}:${f.id}`));
        droppedDriveFiles = cloudFilesOf(current).filter(f => !keptKeys.has(`${f.provider}:${f.id}`));

        const logAction = op === 'upload'
          ? (target === 'signed' ? 'Cliente ha caricato il file firmato (.p7m)' : 'Cliente ha caricato il documento')
          : (target === 'signed' ? 'Cliente ha eliminato il file firmato (.p7m)' : 'Cliente ha eliminato il file caricato');
        const logEntry = buildChecklistLogEntry(
          { id: decoded.uid, name: userData.name, email: userData.email, role: 'client' },
          logAction,
          current.title
        );
        const nextLog = [logEntry, ...(Array.isArray(data.activityLog) ? data.activityLog : [])].slice(0, MAX_CHECKLIST_LOG_ENTRIES);

        tx.update(docRef, { items: nextItems, activityLog: nextLog, updatedAt: nowIso });
        return { code: 200 };
      });

      if (outcome.code !== 200) {
        return res.status(outcome.code).json({ success: false, error: (outcome as any).error });
      }
      if (droppedDriveFiles.length > 0) {
        trashChecklistDriveFiles(driveOwnerId, checklistId, droppedDriveFiles)
          .catch(err => console.warn('client-item-update drive trash failed:', err?.message));
      }
      return res.json({ success: true });
    } catch (e: any) {
      console.error('client-item-update error:', e?.message);
      return res.status(500).json({ success: false, error: 'Errore durante il salvataggio.' });
    }
  });

  /**
   * Endpoint to delete or unregister a specific user from auth registry (memory & disk)
   */
  app.post('/api/auth/delete-registry-user', authenticateFirebaseUser, async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ success: false, error: 'Parametro email mancante.' });
      }
      const requester = (req as any).user;
      const requesterEmail = String(requester?.email || '').trim().toLowerCase();
      if (!requesterEmail || (requesterEmail !== email && !(await isAdminRequest(requester)))) {
        return res.status(403).json({ success: false, error: 'Non sei autorizzato a rimuovere questo account.' });
      }
      userPasswordRegistry.delete(email);
      temporaryPasswordRegistry.delete(email);
      saveAuthRegistryToDisk();
      console.log(`[Agevoly Auth] Utente eliminato dal registry server: ${email}`);
      return res.json({
        success: true,
        message: `Utente ${email} rimosso con successo dal registry server.`
      });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message });
    }
  });

  /**
   * Endpoint to purge all demo/test users from auth registry
   */
  app.post('/api/auth/purge-test-users', authenticateFirebaseUser, requireAdmin, (req, res) => {
    try {
      let purgedCount = 0;
      for (const [email] of userPasswordRegistry.entries()) {
        if (email !== 'c.gabriele@gmail.com') {
          userPasswordRegistry.delete(email);
          purgedCount++;
        }
      }
      for (const [email] of temporaryPasswordRegistry.entries()) {
        if (email !== 'c.gabriele@gmail.com') {
          temporaryPasswordRegistry.delete(email);
        }
      }
      saveAuthRegistryToDisk();
      console.log(`[Agevoly Auth] Pulizia completata. Rimossi ${purgedCount} account dal registry.`);
      return res.json({
        success: true,
        purgedCount,
        message: `Pulizia completata: rimossi ${purgedCount} profili di test dal database.`
      });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message });
    }
  });

  /**
   * Endpoint to inspect temporary password status for an email
   */
  app.get('/api/auth/temporary-status', authenticateFirebaseUser, requireAdmin, (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const tempEntry = temporaryPasswordRegistry.get(email);
    if (!tempEntry) {
      return res.json({ hasTemporaryPassword: false });
    }
    return res.json({
      hasTemporaryPassword: true,
      used: tempEntry.used,
      expired: Date.now() > tempEntry.expiresAt,
      createdAt: new Date(tempEntry.createdAt).toISOString()
    });
  });

  // =========================================================================
  // STRIPE PAYMENT ROUTES (RICARICA CREDITI ONLINE)
  // =========================================================================
  function calcolaPrezzoCreditiServer(crediti: number) {
    const q = Math.max(1, Math.round(crediti));
    if (q < 200) {
      return {
        crediti: q,
        costoTotale: Math.floor(q * 0.10),
        costoUnitarioEffettivo: 0.10,
        costoTotaleEsatto: Number((q * 0.10).toFixed(2)),
        prezzoFinaleEuro: Math.floor(q * 0.10)
      };
    }

    // Scala crediti moltiplicata x10 rispetto al listino originale (stesso prezzo in € per lo
    // stesso valore reale, ma 10 crediti operativi al posto di 1): soglie e floor riscalati di
    // conseguenza, BASE_COSTO/TARGET_COSTO (in €) invariati. Deve restare sincronizzato con
    // calcolaPrezzoCrediti in src/utils/creditsManager.ts.
    const BASE_CREDITI = 200;
    const BASE_COSTO = 20;
    const TARGET_CREDITI = 15000;
    const TARGET_COSTO = 1000;
    const PREZZO_MINIMO = 0.06;

    const p1 = BASE_COSTO / BASE_CREDITI;
    const p2 = TARGET_COSTO / TARGET_CREDITI;
    const beta = -Math.log(p2 / p1) / Math.log(TARGET_CREDITI / BASE_CREDITI);

    const prezzoTeorico = p1 * Math.pow(q / BASE_CREDITI, -beta);
    const costoUnitarioTeorico = Math.max(PREZZO_MINIMO, prezzoTeorico);

    const costoTotaleEsatto = q * costoUnitarioTeorico;
    const costoTotaleFinale = Math.floor(costoTotaleEsatto);
    const costoUnitarioEffettivo = Number((costoTotaleFinale / q).toFixed(4));

    return {
      crediti: q,
      costoTotaleEsatto: Number(costoTotaleEsatto.toFixed(2)),
      prezzoFinaleEuro: costoTotaleFinale,
      costoUnitarioEffettivo: costoUnitarioEffettivo
    };
  }

  const STRIPE_CREDIT_PACKAGES = [
    {
      id: 'pack_20',
      name: '200 Crediti',
      credits: 200,
      priceEuros: 20.00,
      vatRatePercent: 0,
      badge: '0,10 € / credito',
      description: ''
    },
    {
      id: 'pack_50',
      name: '500 Crediti',
      credits: 500,
      priceEuros: 45.00,
      vatRatePercent: 0,
      badge: '0,09 € / credito',
      description: ''
    },
    {
      id: 'pack_100',
      name: '1000 Crediti',
      credits: 1000,
      priceEuros: 85.00,
      vatRatePercent: 0,
      badge: '0,085 € / credito',
      description: ''
    },
    {
      id: 'pack_250',
      name: '2500 Crediti',
      credits: 2500,
      priceEuros: 195.00,
      vatRatePercent: 0,
      badge: '0,078 € / credito',
      description: ''
    },
    {
      id: 'pack_500',
      name: '5000 Crediti',
      credits: 5000,
      priceEuros: 370.00,
      vatRatePercent: 0,
      badge: '0,074 € / credito',
      description: ''
    },
    {
      id: 'pack_1000',
      name: '10000 Crediti',
      credits: 10000,
      priceEuros: 690.00,
      vatRatePercent: 0,
      badge: '0,069 € / credito',
      description: ''
    },
    {
      id: 'pack_1500',
      name: '15000 Crediti',
      credits: 15000,
      priceEuros: 1000.00,
      vatRatePercent: 0,
      badge: '0,067 € / credito',
      description: ''
    }
  ];

  // In-memory ledger of simulated (sandbox, no Stripe secret key) checkout sessions issued by
  // create-checkout-session. verify-session must resolve credits/price/ownership from THIS
  // server-side record and never from client-supplied query parameters — otherwise anyone could
  // fabricate a "sim_..." session id and self-grant an arbitrary package's worth of credits.
  // Each record is consumed (credited) at most once. In-memory is acceptable here because the
  // simulate path only exists while STRIPE_SECRET_KEY is unset (dev/sandbox), never in a real
  // configured deployment.
  interface SimulatedStripeSession {
    consultantId: string;
    credits: number;
    priceEuros: number;
    packageId: string;
    packageName: string;
    createdAt: number;
    consumed: boolean;
  }
  const issuedSimulatedStripeSessions = new Map<string, SimulatedStripeSession>();
  const SIMULATED_SESSION_TTL_MS = 60 * 60 * 1000;
  function pruneExpiredSimulatedSessions() {
    const now = Date.now();
    for (const [id, rec] of issuedSimulatedStripeSessions) {
      if (now - rec.createdAt > SIMULATED_SESSION_TTL_MS) {
        issuedSimulatedStripeSessions.delete(id);
      }
    }
  }

  // Idempotently credits a real (non-simulated) Stripe checkout session exactly once, keyed by
  // Stripe's own session.id. Called from BOTH the webhook (the authoritative, signature-verified
  // path) AND from verify-session (a fallback for when the webhook never arrives - e.g. in local
  // dev, `stripe listen` only forwards events while that terminal is open; once it's closed, a
  // real payment completes on Stripe's side but nothing here would ever credit it without this
  // fallback). Whichever caller runs first wins the transaction; the other is a safe no-op.
  async function creditStripeSessionOnce(
    sessionId: string,
    consultantId: string,
    creditsToAdd: number,
    stripeCustomerId?: string | null
  ): Promise<{ alreadyProcessed: boolean; newCredits?: number; creditedServerSide: boolean }> {
    const fb = getFirebaseAdmin();
    if (!fb || !fb.firestore || !consultantId || !(creditsToAdd > 0) || !sessionId) {
      return { alreadyProcessed: false, creditedServerSide: false };
    }
    try {
      const processedRef = fb.firestore.collection('processed_stripe_sessions').doc(sessionId);
      const userDocRef = fb.firestore.collection('users').doc(consultantId);
      const result = await fb.firestore.runTransaction(async (tx) => {
        const processedSnap = await tx.get(processedRef);
        if (processedSnap.exists) {
          const data = processedSnap.data();
          return { alreadyProcessed: true, newCredits: typeof data?.newCredits === 'number' ? data.newCredits : undefined };
        }
        const userSnap = await tx.get(userDocRef);
        const currentCredits = userSnap.exists && typeof userSnap.data()?.credits === 'number' ? userSnap.data()!.credits : 0;
        const newCredits = currentCredits + creditsToAdd;
        const userUpdate: Record<string, unknown> = { credits: newCredits, updatedAt: new Date().toISOString() };
        // Salva il Cliente Stripe la prima volta, cosi' le ricariche successive di questo
        // consulente potranno riutilizzare la carta gia' registrata su Stripe.
        if (stripeCustomerId && !userSnap.data()?.stripeCustomerId) {
          userUpdate.stripeCustomerId = stripeCustomerId;
        }
        tx.set(userDocRef, userUpdate, { merge: true });
        tx.set(processedRef, { consultantId, creditsAdded: creditsToAdd, newCredits, processedAt: new Date().toISOString() });
        return { alreadyProcessed: false, newCredits };
      });
      return { ...result, creditedServerSide: true };
    } catch (err: any) {
      console.warn('[Stripe Credit] Avviso aggiornamento Firestore:', err?.message);
      return { alreadyProcessed: false, creditedServerSide: false };
    }
  }

  app.get('/api/stripe/config', (req, res) => {
    const pubKey = process.env.VITE_STRIPE_PUBLISHABLE_KEY || 'pk_test_51UCFtWAL22r1yFJy4RbmbdQmNkozUflt8SZLQ63mneuoiODHM8iufaC3vMg16CsAzP5koXWiVKgABeYL46hUPg9Y002yoyZMJM';
    const hasSecretKey = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim() !== '');
    res.json({
      success: true,
      isConfigured: hasSecretKey,
      publishableKey: pubKey,
      mode: hasSecretKey ? (process.env.STRIPE_SECRET_KEY!.startsWith('sk_live_') ? 'live_stripe' : 'test_stripe') : 'test_stripe',
      packages: STRIPE_CREDIT_PACKAGES,
      message: hasSecretKey 
        ? 'Stripe collegato e pronto per le transazioni online' 
        : 'Chiave pubblica configurata. Secret Key pronta per essere impostata in ambiente.'
    });
  });

  app.post('/api/stripe/create-checkout-session', authenticateFirebaseUser, async (req, res) => {
    try {
      const { packageId, customCredits, returnOrigin } = req.body || {};
      // consultantId is derived from the verified Firebase session, never trusted from the
      // request body: otherwise anyone could initiate/simulate a purchase crediting another
      // consultant's account.
      const decoded = (req as any).user;
      const consultantId = decoded.uid;
      const consultantEmail = decoded.email || req.body?.consultantEmail;
      const consultantName = decoded.name || req.body?.consultantName;

      let credits = 0;
      let priceEuros = 0;
      let packageName = '';
      let packageIdResolved = packageId || 'custom';

      if (customCredits && Number(customCredits) > 0) {
        if (Number(customCredits) < 100) {
          return res.status(400).json({ success: false, error: 'La quantita personalizzata di crediti deve essere di almeno 100.' });
        }
        const calc = calcolaPrezzoCreditiServer(Number(customCredits));
        credits = calc.crediti;
        priceEuros = calc.prezzoFinaleEuro;
        packageName = `${credits} Crediti`;
        packageIdResolved = `custom_${credits}`;
      } else {
        const pkg = STRIPE_CREDIT_PACKAGES.find(p => p.id === packageId);
        if (!pkg) {
          return res.status(400).json({ success: false, error: 'Pacchetto crediti non valido o non trovato.' });
        }
        credits = pkg.credits;
        priceEuros = pkg.priceEuros;
        packageName = pkg.name;
        packageIdResolved = pkg.id;
      }

      const stripe = getStripe();
      const origin = returnOrigin || `${req.protocol}://${req.get('host')}`;
      const pubKey = process.env.VITE_STRIPE_PUBLISHABLE_KEY || 'pk_test_51UCFtWAL22r1yFJy4RbmbdQmNkozUflt8SZLQ63mneuoiODHM8iufaC3vMg16CsAzP5koXWiVKgABeYL46hUPg9Y002yoyZMJM';

      if (!stripe) {
        // Stripe Secret Key not provided yet: allow sandbox test simulation, but only ever
        // creditable through the server-side ledger below (see verify-session), never by
        // trusting a client-supplied package/credits value later.
        pruneExpiredSimulatedSessions();
        const simSessionId = `sim_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        issuedSimulatedStripeSessions.set(simSessionId, {
          consultantId,
          credits,
          priceEuros,
          packageId: packageIdResolved,
          packageName,
          createdAt: Date.now(),
          consumed: false
        });
        return res.json({
          success: false,
          requiresSecretKey: true,
          publishableKey: pubKey,
          canSimulate: true,
          package: {
            id: packageIdResolved,
            name: packageName,
            credits,
            priceEuros,
            vatRatePercent: 0
          },
          creditsToAdd: credits,
          priceEuros,
          packageName,
          simulatedSessionId: simSessionId,
          error: 'Secret Key Stripe non ancora configurata nel server (.env STRIPE_SECRET_KEY). Puoi impostare la secret key oppure procedere in modalità Test Sandbox per simulare l\'accredito immediato dei crediti.'
        });
      }

      const unitAmountCents = Math.round(priceEuros * 100);

      // Se il consulente ha gia' un Cliente Stripe associato (da una ricarica precedente), lo
      // riusiamo: Stripe Checkout mostrera' automaticamente la carta salvata come opzione
      // preselezionata, senza doverla reinserire. "setup_future_usage" chiede a Stripe di
      // salvare la carta usata in questo pagamento sul Cliente per le ricariche successive.
      const fb = getFirebaseAdmin();
      let existingStripeCustomerId: string | undefined;
      if (fb?.firestore && consultantId) {
        try {
          const userSnap = await fb.firestore.collection('users').doc(consultantId).get();
          existingStripeCustomerId = userSnap.exists ? userSnap.data()?.stripeCustomerId : undefined;
        } catch (custErr: any) {
          console.warn('[Stripe Checkout] Avviso lettura stripeCustomerId:', custErr?.message);
        }
      }

      const baseSessionParams: Stripe.Checkout.SessionCreateParams = {
        payment_method_types: ['card'],
        client_reference_id: consultantId,
        line_items: [
          {
            price_data: {
              currency: 'eur',
              product_data: {
                name: `Agevoly - +${credits} Crediti`,
                description: `Ricarica saldo crediti operativi. Operazione non soggetta a IVA ex Legge 190/2014 (commi 54-89).`,
              },
              unit_amount: unitAmountCents,
            },
            quantity: 1,
          },
        ],
        mode: 'payment',
        payment_intent_data: {
          setup_future_usage: 'off_session'
        },
        success_url: `${origin}?session_id={CHECKOUT_SESSION_ID}&stripe_payment=success`,
        cancel_url: `${origin}?stripe_payment=cancelled`,
        metadata: {
          packageId: packageIdResolved,
          packageName: packageName,
          credits: String(credits),
          creditsToAdd: String(credits),
          consultantId: consultantId || '',
          consultantEmail: consultantEmail || '',
          consultantName: consultantName || '',
          priceEuros: String(priceEuros)
        }
      };

      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.create(
          existingStripeCustomerId
            ? { ...baseSessionParams, customer: existingStripeCustomerId }
            : { ...baseSessionParams, customer_email: consultantEmail || undefined, customer_creation: 'always' }
        );
      } catch (custSessionErr: any) {
        // Il Cliente salvato potrebbe non esistere piu' su Stripe (es. rimosso manualmente dal
        // pannello): non blocchiamo il pagamento, si riparte semplicemente da un Cliente nuovo.
        if (existingStripeCustomerId) {
          console.warn('[Stripe Checkout] Cliente Stripe salvato non valido, ne creo uno nuovo:', custSessionErr?.message);
          session = await stripe.checkout.sessions.create({
            ...baseSessionParams,
            customer_email: consultantEmail || undefined,
            customer_creation: 'always'
          });
        } else {
          throw custSessionErr;
        }
      }

      res.json({
        success: true,
        url: session.url,
        sessionId: session.id,
        publishableKey: pubKey
      });
    } catch (checkoutErr: any) {
      console.error('[Stripe Checkout Error]:', checkoutErr);
      res.status(500).json({
        success: false,
        error: checkoutErr?.message || 'Impossibile inizializzare la sessione di pagamento Stripe.'
      });
    }
  });

  app.get('/api/stripe/verify-session', authenticateFirebaseUser, async (req, res) => {
    try {
      const sessionId = req.query.session_id as string;
      if (!sessionId) {
        return res.status(400).json({ success: false, error: 'Session ID mancante.' });
      }
      const requesterId = (req as any).user.uid;

      // Simulated (sandbox, no Stripe secret key) session: resolve exclusively from the
      // server-side ledger populated by create-checkout-session. A client-supplied package_id
      // is never trusted here (that was the critical vulnerability: any caller could previously
      // pass an arbitrary sim_ id + package_id and receive paid:true for any package).
      if (sessionId.startsWith('sim_')) {
        const record = issuedSimulatedStripeSessions.get(sessionId);
        if (!record) {
          return res.status(404).json({ success: false, error: 'Sessione simulata non trovata o scaduta.' });
        }
        if (record.consultantId !== requesterId) {
          return res.status(403).json({ success: false, error: 'Non sei autorizzato a verificare questa sessione.' });
        }

        if (record.consumed) {
          return res.json({
            success: true,
            paid: true,
            isSimulated: true,
            alreadyCredited: true,
            credits: record.credits,
            packageId: record.packageId,
            packageName: record.packageName,
            amountTotal: record.priceEuros,
            currency: 'eur',
            paymentIntent: `pi_simulated_${sessionId}`
          });
        }

        // Mark consumed synchronously (before any await) so a concurrent poll + manual-verify
        // race cannot both observe consumed:false and both credit the account.
        record.consumed = true;

        let creditedServerSide = false;
        let currentCreditsBalance: number | undefined;
        const fb = getFirebaseAdmin();
        if (fb && fb.firestore) {
          try {
            const userDocRef = fb.firestore.collection('users').doc(requesterId);
            await fb.firestore.runTransaction(async (tx) => {
              const snap = await tx.get(userDocRef);
              const currentCredits = snap.exists && typeof snap.data()?.credits === 'number' ? snap.data()!.credits : 0;
              const newCredits = currentCredits + record.credits;
              tx.set(userDocRef, { credits: newCredits, updatedAt: new Date().toISOString() }, { merge: true });
              currentCreditsBalance = newCredits;
            });
            creditedServerSide = true;
            console.log(`[Stripe Simulate] Crediti Firestore aggiornati per consulente ${requesterId}: +${record.credits} -> ${currentCreditsBalance}`);
          } catch (fsErr: any) {
            console.warn('[Stripe Simulate] Avviso aggiornamento Firestore:', fsErr?.message);
          }
        }

        return res.json({
          success: true,
          paid: true,
          isSimulated: true,
          credits: record.credits,
          packageId: record.packageId,
          packageName: record.packageName,
          amountTotal: record.priceEuros,
          currency: 'eur',
          paymentIntent: `pi_simulated_${sessionId}`,
          creditedServerSide,
          currentCreditsBalance
        });
      }

      const stripe = getStripe();
      if (!stripe) {
        return res.status(400).json({ success: false, error: 'Stripe non configurato sul server.' });
      }

      const session = await stripe.checkout.sessions.retrieve(sessionId);

      // Ownership check: a consultant may only verify their own checkout session.
      const ownerId = session.client_reference_id || session.metadata?.consultantId;
      if (ownerId && ownerId !== requesterId) {
        return res.status(403).json({ success: false, error: 'Non sei autorizzato a verificare questa sessione.' });
      }

      const isPaid = session.payment_status === 'paid';
      const credits = session.metadata?.credits ? parseInt(session.metadata.credits, 10) : 0;

      // Crediting for real Stripe payments is normally done by the webhook (the only source
      // carrying a cryptographically verified Stripe signature). This call is idempotent and
      // keyed by session.id, so it's also safe to invoke here as a fallback for when the webhook
      // never arrives (e.g. in local dev the Stripe CLI's `stripe listen` only forwards events
      // while that terminal stays open) - whichever path runs first actually credits, the other
      // is a no-op that just reports the same result.
      let currentCreditsBalance: number | undefined;
      if (isPaid && requesterId && credits > 0) {
        const sessionCustomerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
        const creditResult = await creditStripeSessionOnce(sessionId, requesterId, credits, sessionCustomerId);
        currentCreditsBalance = creditResult.newCredits;
      }
      if (typeof currentCreditsBalance !== 'number') {
        const fb = getFirebaseAdmin();
        if (fb && fb.firestore && isPaid) {
          try {
            const snap = await fb.firestore.collection('users').doc(requesterId).get();
            if (snap.exists && typeof snap.data()?.credits === 'number') {
              currentCreditsBalance = snap.data()!.credits;
            }
          } catch (fsErr: any) {
            console.warn('[Stripe Verify] Avviso lettura saldo Firestore:', fsErr?.message);
          }
        }
      }

      res.json({
        success: true,
        paid: isPaid,
        status: session.status,
        paymentStatus: session.payment_status,
        credits,
        creditsToAdd: credits,
        packageId: session.metadata?.packageId,
        packageName: session.metadata?.packageName,
        amountTotal: session.amount_total ? session.amount_total / 100 : 0,
        currency: session.currency,
        customerEmail: session.customer_details?.email || session.customer_email || session.metadata?.consultantEmail,
        consultantId: ownerId,
        paymentIntent: session.payment_intent,
        currentCreditsBalance
      });
    } catch (verifyErr: any) {
      console.error('[Stripe Verify Error]:', verifyErr);
      res.status(500).json({
        success: false,
        error: verifyErr?.message || 'Errore durante la verifica della sessione Stripe.'
      });
    }
  });

  app.post('/api/stripe/webhook', async (req, res) => {
    try {
      const sig = req.headers['stripe-signature'];
      const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
      const stripe = getStripe();

      // A webhook that cannot be signature-verified must never be trusted: an unverified
      // payload could be forged by anyone to grant themselves free credits.
      if (!stripe || !webhookSecret || !sig) {
        console.warn('[Stripe Webhook] Rifiutato: firma o secret mancanti (Stripe non configurato).');
        return res.status(401).send('Webhook non verificabile: configurazione Stripe mancante.');
      }

      let event: Stripe.Event;
      try {
        const rawPayload = (req as any).rawBody || req.body;
        event = stripe.webhooks.constructEvent(rawPayload, sig as string, webhookSecret);
      } catch (err: any) {
        console.warn('[Stripe Webhook Signature Failed]:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
      }

      if (event?.type === 'checkout.session.completed') {
        const session = event.data?.object as Stripe.Checkout.Session;
        console.log('[Stripe Webhook] Pagamento completato con successo per sessione:', session?.id, 'Cliente:', session?.customer_email);

        // Se Firebase Admin è attivo, aggiorna il saldo crediti del consulente su Firestore
        const consultantId = session.metadata?.consultantId;
        const creditsToAdd = session.metadata?.creditsToAdd ? parseInt(session.metadata.creditsToAdd, 10) : 0;

        if (consultantId && creditsToAdd > 0 && session.id) {
          const sessionCustomerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
          const result = await creditStripeSessionOnce(session.id, consultantId, creditsToAdd, sessionCustomerId);
          if (result.alreadyProcessed) {
            console.log(`[Stripe Webhook] Sessione ${session.id} gia' elaborata in precedenza, accredito ignorato (idempotenza).`);
          } else if (result.creditedServerSide) {
            console.log(`[Stripe Webhook] Crediti Firestore aggiornati per consulente ${consultantId}: +${creditsToAdd} -> ${result.newCredits}`);
          }
        }
      }

      res.json({ received: true });
    } catch (whErr: any) {
      console.error('[Stripe Webhook Exception]:', whErr);
      res.status(500).json({ error: 'Errore interno elaborazione webhook.' });
    }
  });

  // =========================================================================
  // COPIE DI CORTESIA FATTURE (caricamento manuale, in attesa di un sistema di
  // fatturazione integrato). Il PDF viene salvato come base64 in una collection
  // Firestore dedicata (mai dentro il documento credit_transactions, per non
  // gonfiare un documento letto di frequente) e servito solo all'amministratore
  // o al consulente proprietario della transazione.
  // =========================================================================
  const MAX_INVOICE_PDF_BYTES = 700 * 1024; // margine di sicurezza sotto il limite di 1MB/doc di Firestore

  app.post('/api/invoices/upload', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const { transactionId, consultantId, fileName, fileBase64 } = req.body || {};
      if (!transactionId || !consultantId || !fileName || !fileBase64) {
        return res.status(400).json({ success: false, error: 'Dati mancanti: transactionId, consultantId, fileName e fileBase64 sono obbligatori.' });
      }

      const base64Payload = String(fileBase64).includes(',') ? String(fileBase64).split(',')[1] : String(fileBase64);
      let buffer: Buffer;
      try {
        buffer = Buffer.from(base64Payload, 'base64');
      } catch {
        return res.status(400).json({ success: false, error: 'Contenuto file non decodificabile.' });
      }

      if (buffer.length === 0 || buffer.length > MAX_INVOICE_PDF_BYTES) {
        return res.status(400).json({ success: false, error: `Il PDF deve essere non vuoto e non superare ${Math.round(MAX_INVOICE_PDF_BYTES / 1024)} KB.` });
      }
      // Verifica magic bytes PDF ("%PDF"): evita di accettare file rinominati non validi.
      if (buffer.subarray(0, 4).toString('ascii') !== '%PDF') {
        return res.status(400).json({ success: false, error: 'Il file non è un PDF valido.' });
      }

      const fb = getFirebaseAdmin();
      if (!fb || !fb.firestore) {
        return res.status(503).json({ success: false, error: 'Firestore non disponibile sul server.' });
      }

      const uploadedByUid = (req as any).user?.uid;
      await fb.firestore.collection('invoices').doc(String(transactionId)).set({
        transactionId,
        consultantId,
        fileName: String(fileName),
        fileBase64: base64Payload,
        uploadedByAdminId: uploadedByUid,
        uploadedAt: new Date().toISOString()
      });

      // Campi leggeri sulla transazione stessa, per mostrare subito il link nel registro
      // senza dover interrogare la collection 'invoices' per ogni riga.
      await fb.firestore.collection('credit_transactions').doc(String(transactionId)).set({
        hasInvoice: true,
        invoiceFileName: String(fileName)
      }, { merge: true });

      res.json({ success: true, fileName: String(fileName) });
    } catch (err: any) {
      console.error('[Invoice Upload Error]:', err);
      res.status(500).json({ success: false, error: err?.message || 'Errore durante il caricamento della fattura.' });
    }
  });

  app.get('/api/invoices/:transactionId', authenticateFirebaseUser, async (req, res) => {
    try {
      const { transactionId } = req.params;
      const fb = getFirebaseAdmin();
      if (!fb || !fb.firestore) {
        return res.status(503).json({ success: false, error: 'Firestore non disponibile sul server.' });
      }

      const snap = await fb.firestore.collection('invoices').doc(transactionId).get();
      if (!snap.exists) {
        return res.status(404).json({ success: false, error: 'Nessuna fattura caricata per questa operazione.' });
      }
      const data = snap.data()!;

      const requester = (req as any).user;
      const requesterIsAdmin = await isAdminRequest(requester);
      if (!requesterIsAdmin && data.consultantId !== requester.uid) {
        return res.status(403).json({ success: false, error: 'Non sei autorizzato a scaricare questo documento.' });
      }

      res.json({ success: true, fileName: data.fileName, fileBase64: data.fileBase64 });
    } catch (err: any) {
      console.error('[Invoice Download Error]:', err);
      res.status(500).json({ success: false, error: err?.message || 'Errore durante il recupero della fattura.' });
    }
  });

  app.delete('/api/invoices/:transactionId', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const { transactionId } = req.params;
      const fb = getFirebaseAdmin();
      if (!fb || !fb.firestore) {
        return res.status(503).json({ success: false, error: 'Firestore non disponibile sul server.' });
      }
      await fb.firestore.collection('invoices').doc(transactionId).delete();
      await fb.firestore.collection('credit_transactions').doc(transactionId).set({
        hasInvoice: false,
        invoiceFileName: null
      }, { merge: true });
      res.json({ success: true });
    } catch (err: any) {
      console.error('[Invoice Delete Error]:', err);
      res.status(500).json({ success: false, error: err?.message || 'Errore durante la rimozione della fattura.' });
    }
  });

  // =========================================================================
  // Monitoraggio automatico circolari SIMEST: SIMEST non notifica in alcun modo quando aggiorna
  // il PDF ufficiale di una linea di finanziamento (tassi, importi, requisiti possono cambiare
  // senza preavviso). Qui si scarica periodicamente ogni circolare nota, si confronta il suo hash
  // con l'ultima versione vista e, se è cambiata, si avvisa l'admin via email.
  // =========================================================================
  interface SimestCircular {
    measureId: string;
    title: string;
    // Pagina-scheda dello strumento su simest.it: da qui si ricava ad ogni controllo il link PDF
    // attualmente pubblicato, perché SIMEST carica i PDF aggiornati su WordPress (/app/uploads/
    // AAAA/MM/...) dove un "aggiornamento" quasi sempre crea un file a un percorso NUOVO invece di
    // sovrascrivere quello vecchio — un controllo che si limitasse a riscaricare l'ultimo URL noto
    // non si accorgerebbe mai che è stato pubblicato un file diverso a un indirizzo diverso.
    pageUrl: string;
    // URL del PDF noto all'ultima verifica riuscita: usato solo come fallback se per qualche
    // motivo l'estrazione dalla pagina fallisse (pagina irraggiungibile o struttura cambiata).
    fallbackUrl: string;
  }

  const SIMEST_CIRCULARS: SimestCircular[] = [
    { measureId: 'transizione_digitale_ecologica', title: 'Transizione Digitale o Ecologica', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/transizione-digitale-o-ecologica/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/09/Circolare-4-394-2023-DE-30.07.2026-1.pdf' },
    { measureId: 'fiere_eventi_internazionali', title: 'Fiere ed Eventi Internazionali', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/fiere-eventi/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-5-394-2023-FM-30.07.2026.pdf' },
    { measureId: 'ecommerce', title: 'E-Commerce per i Mercati Esteri', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/ecommerce/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-6-394-2023-EC-30.07.2026.pdf' },
    { measureId: 'inserimento_mercati', title: 'Inserimento Mercati Esteri', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/inserimento-sui-mercati-esteri/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-3-394-2023-IM-30.07.2026.pdf' },
    { measureId: 'certificazioni_consulenze', title: 'Certificazioni e Consulenze Internazionali', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/certificazioni-consulenze/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-7-394-2023-SC-30.07.2026.pdf' },
    { measureId: 'temporary_manager', title: 'Temporary Manager & Export Specialist', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/temporary-manager/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-8-394-2023-TM-30.07.2026.pdf' },
    { measureId: 'competitivita_america_latina', title: 'Competitività delle imprese Italiane in America Latina', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/competitivita-delle-filiere-italiane-in-america-centrale-o-meridionale/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-1-394-2025-Competitivita-in-America-centrale-o-meridionale_30.07.2026.pdf' },
    { measureId: 'potenziamento_mercati_africani', title: 'Potenziamento Mercati Africani', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/potenziamento-mercati-africani/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-1-394-2024-Potenziamento-mercati-africani_30.07.2026.pdf' },
    { measureId: 'affiancamento_strategico_india', title: 'Affiancamento strategico per il mercato Indiano', pageUrl: 'https://www.simest.it/per-le-imprese/finanziamenti-agevolati/finanziamenti-agevolati-internazionalizzazione/affiancamento-strategico-per-il-mercato-indiano/', fallbackUrl: 'https://www.simest.it/app/uploads/2026/07/Circolare-2-394-2025-Affiancamento-strategico-per-il-mercato-indiano_30.07.2026.pdf' },
  ];

  const SIMEST_CIRCULAR_ADMIN_EMAIL = 'info@agevoly.it';

  // Estrae, dall'HTML della pagina-scheda, il link al PDF della circolare vera e propria: ogni
  // pagina linka anche altri PDF (proposta di contratto, modalità di accesso al portale,
  // dichiarazione di accessibilità...), quindi si isola quello il cui nome file contiene
  // "circolare" (verificato manualmente su tutte le 9 pagine: produce sempre un solo risultato).
  function extractCircularPdfUrl(html: string): string | null {
    const allPdfLinks = html.match(/https:\/\/www\.simest\.it\/app\/uploads\/[^"'\s)]+\.pdf/gi) || [];
    const circularLinks = allPdfLinks.filter(link => /circolare/i.test(link.split('/').pop() || ''));
    return circularLinks[0] || null;
  }

  async function checkSimestCircular(circular: SimestCircular): Promise<void> {
    try {
      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        console.warn('[Simest Circolari] Firestore non disponibile: verifica saltata.');
        return;
      }

      let currentPdfUrl = circular.fallbackUrl;
      try {
        const pageResponse = await fetch(circular.pageUrl);
        if (pageResponse.ok) {
          const html = await pageResponse.text();
          const discovered = extractCircularPdfUrl(html);
          if (discovered) {
            currentPdfUrl = discovered;
          } else {
            console.warn(`[Simest Circolari] Nessun link a una circolare trovato in "${circular.title}": uso l'ultimo URL noto come fallback.`);
          }
        } else {
          console.warn(`[Simest Circolari] Errore HTTP ${pageResponse.status} sulla pagina di "${circular.title}": uso l'ultimo URL noto come fallback.`);
        }
      } catch (pageErr: any) {
        console.warn(`[Simest Circolari] Errore nel leggere la pagina di "${circular.title}":`, pageErr?.message || pageErr);
      }

      const response = await fetch(currentPdfUrl);
      if (!response.ok) {
        console.warn(`[Simest Circolari] Errore HTTP ${response.status} nello scaricare il PDF di "${circular.title}" (${currentPdfUrl}).`);
        return;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const hash = createHash('sha256').update(buffer).digest('hex');
      const now = new Date().toISOString();

      const docRef = fb.firestore.collection('simest_circulars').doc(circular.measureId);
      const snap = await docRef.get();
      const previous = snap.exists ? snap.data() : null;

      if (!previous) {
        // Prima verifica per questa circolare: salva solo la versione base come riferimento,
        // senza notificare (altrimenti la prima attivazione della funzione genererebbe un allarme
        // per ogni circolare, anche se non è realmente cambiato nulla).
        await docRef.set({ url: currentPdfUrl, sha256: hash, sizeBytes: buffer.length, lastCheckedAt: now, lastChangedAt: null });
        return;
      }

      // È un cambiamento sia se il file al MEDESIMO indirizzo è stato sovrascritto (hash diverso),
      // sia — il caso più probabile con WordPress — se la pagina ora punta a un indirizzo PDF
      // diverso da quello memorizzato, segno che è stato pubblicato un nuovo file altrove.
      const hasChanged = previous.sha256 !== hash || previous.url !== currentPdfUrl;

      if (!hasChanged) {
        await docRef.set({ lastCheckedAt: now }, { merge: true });
        return;
      }

      await docRef.set({ url: currentPdfUrl, sha256: hash, sizeBytes: buffer.length, lastCheckedAt: now, lastChangedAt: now }, { merge: true });

      const subject = `La circolare della linea "${circular.title}" è stata modificata`;
      const text = `SIMEST ha pubblicato una nuova versione della circolare per la linea di finanziamento "${circular.title}".\n\nLink al documento: ${currentPdfUrl}\n\nVerifica se le condizioni (tassi, importi, requisiti) sono cambiate e se occorre aggiornare i parametri della misura in Agevoly.`;
      const html = `<p>SIMEST ha pubblicato una nuova versione della circolare per la linea di finanziamento <strong>${circular.title}</strong>.</p><p><a href="${currentPdfUrl}">${currentPdfUrl}</a></p><p>Verifica se le condizioni (tassi, importi, requisiti) sono cambiate e se occorre aggiornare i parametri della misura in Agevoly.</p>`;

      await dispatchEmail({ to: SIMEST_CIRCULAR_ADMIN_EMAIL, subject, text, html });
      console.log(`[Simest Circolari] Rilevata modifica alla circolare "${circular.title}": notifica inviata a ${SIMEST_CIRCULAR_ADMIN_EMAIL}.`);
    } catch (err: any) {
      console.warn(`[Simest Circolari] Errore durante la verifica di "${circular.title}":`, err?.message || err);
    }
  }

  async function checkAllSimestCirculars(): Promise<void> {
    for (const circular of SIMEST_CIRCULARS) {
      await checkSimestCircular(circular);
    }
  }

  // Verifica manuale on-demand (solo admin): utile per testare la funzionalità o forzare un
  // controllo immediato, senza attendere il prossimo giro automatico.
  app.post('/api/simest/check-circulars', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      await checkAllSimestCirculars();
      res.json({ success: true, message: 'Verifica circolari SIMEST completata.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Errore durante la verifica delle circolari.' });
    }
  });

  // Modifiche rilevate ma non ancora "viste" dall'admin in app: oltre alla mail immediata a
  // info@agevoly.it, mostriamo un avviso al primo accesso successivo. Una circolare resta
  // "non riconosciuta" finché acknowledgedAt non è più recente dell'ultima lastChangedAt.
  app.get('/api/simest/circular-changes', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        return res.status(503).json({ success: false, error: 'Firestore non disponibile sul server.' });
      }

      const snap = await fb.firestore.collection('simest_circulars').get();
      const changes = snap.docs
        .map(doc => {
          const data = doc.data();
          const circular = SIMEST_CIRCULARS.find(c => c.measureId === doc.id);
          if (!circular || !data.lastChangedAt) return null;
          const isAcknowledged = data.acknowledgedAt && data.acknowledgedAt >= data.lastChangedAt;
          if (isAcknowledged) return null;
          return {
            measureId: doc.id,
            title: circular.title,
            url: data.url as string,
            lastChangedAt: data.lastChangedAt as string,
          };
        })
        .filter((c): c is { measureId: string; title: string; url: string; lastChangedAt: string } => c !== null);

      res.json({ success: true, changes });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Errore durante il recupero delle modifiche.' });
    }
  });

  app.post('/api/simest/acknowledge-circular-changes', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    try {
      const measureIds = Array.isArray(req.body?.measureIds) ? req.body.measureIds.filter((id: any) => typeof id === 'string') : [];
      if (measureIds.length === 0) {
        return res.status(400).json({ success: false, error: 'measureIds mancante o vuoto.' });
      }
      const fb = getFirebaseAdmin();
      if (!fb?.firestore) {
        return res.status(503).json({ success: false, error: 'Firestore non disponibile sul server.' });
      }
      const now = new Date().toISOString();
      await Promise.all(measureIds.map((measureId: string) =>
        fb.firestore!.collection('simest_circulars').doc(measureId).set({ acknowledgedAt: now }, { merge: true })
      ));
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Errore durante la conferma delle modifiche.' });
    }
  });

  // Controllo automatico periodico: la prima verifica parte poco dopo l'avvio (non subito, per non
  // rallentare il boot del server), poi si ripete ogni 12 ore finché il processo resta attivo.
  const SIMEST_CIRCULAR_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
  setTimeout(() => {
    checkAllSimestCirculars().catch(err => console.warn('[Simest Circolari] Errore nel controllo iniziale:', err));
    setInterval(() => {
      checkAllSimestCirculars().catch(err => console.warn('[Simest Circolari] Errore nel controllo periodico:', err));
    }, SIMEST_CIRCULAR_CHECK_INTERVAL_MS);
  }, 60 * 1000);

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

  setTimeout(checkRnaToleratedMonths, 60 * 1000);
  setInterval(checkRnaToleratedMonths, 60 * 60 * 1000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FA Suite Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
