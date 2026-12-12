import express from 'express';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import { createHash } from 'crypto';
import { createServer as createViteServer } from 'vite';
import Anthropic from '@anthropic-ai/sdk';
import axios from 'axios';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { initializeApp, cert, getApps, getApp, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getFirestore, Firestore, FieldValue } from 'firebase-admin/firestore';
import { applyClientItemChange } from './src/utils/checklistClientOps';
import { describeItemChanges } from './src/utils/checklistActivity';
import { parseServiceAccountKey } from './src/utils/serviceAccount';
import { isIncentiviSchedaUrl, parseIncentiviScheda } from './src/utils/incentiviScheda';
import { projectRow } from './src/utils/clientDashboard';
import { clientCompanies } from './src/utils/accessControl';
import {
  getGoogleDriveConfig, encryptSecret, decryptSecret, signOAuthState, verifyOAuthState, buildGoogleAuthUrl, exchangeGoogleCode,
  getGoogleAccessToken, revokeGoogleToken, sanitizeDriveName, ensureDriveFolder, uploadDriveFile, getDriveFileMeta, downloadDriveFile,
  listDrivePermissions, addDriveReader, removeDrivePermission,
} from './src/utils/serverGoogleDrive';
import { lookupRnaAids, lookupRnaByName, rnaCoverage, rebuildRnaIndex, readRnaManifest, rnaIndexBucketName, RnaBucket } from './src/utils/rnaOpenData';
import { getStorage } from 'firebase-admin/storage';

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

const deMinimisResponseCache = new Map<string, { timestamp: number; data: any }>();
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

// =============================================================================================
// AIUTI DE MINIMIS DALL'INDICE DEGLI OPEN DATA RNA (vedi src/utils/rnaOpenData.ts)
// La vecchia consultazione di rna.gov.it non esiste più (ora incentivitalia.gov.it, con reCAPTCHA):
// gli aiuti si leggono dall'indice costruito dagli Open Data. Se mancano mesi necessari si dà
// errore, mai "nessun aiuto": una capienza De Minimis calcolata su dati incompleti sarebbe sbagliata.
// =============================================================================================
// L'indice sta nel bucket dedicato RNA_INDEX_BUCKET (rna-index/), letto anche da AgevolyApp.
function getRnaBucket(): RnaBucket | null {
  const fb = getFirebaseAdmin();
  if (!fb?.hasServiceAccount) return null;
  return getStorage(fb.adminApp).bucket(rnaIndexBucketName()) as unknown as RnaBucket;
}

async function fetchIndexedRnaRecords(cleanCf: string): Promise<any[]> {
  const bucket = getRnaBucket();
  if (!bucket) throw new Error('Firebase Storage non configurato sul server.');
  const coverage = await rnaCoverage(bucket);
  if (!coverage.complete) {
    const span = coverage.missing.length > 1 ? `da ${coverage.missing[coverage.missing.length - 1].replace('_', '/')} a ${coverage.missing[0].replace('_', '/')}` : coverage.missing[0].replace('_', '/');
    throw Object.assign(new Error(`Dati del Registro Nazionale Aiuti incompleti: mancano ${coverage.missing.length} mesi (${span}). L'amministratore deve aggiornarli da "Dati RNA (De Minimis)".`), { code: 'rna_incomplete' });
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
    let city = '';
    let province = '';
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
        const viesRes = { data: await fetchVies(cleanVat) };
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
  app.use('/api/rna', heavyApiThrottler);
  app.use('/api/deminimis', heavyApiThrottler);
  app.use('/api/simest-rate', heavyApiThrottler);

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
    const subject = 'EdiGest - Il tuo accesso';
    const text =
      `Ciao ${options.name},\n\n${options.invitedBy} ti ha dato accesso a EdiGest` +
      (options.context ? ` (${options.context})` : '') +
      `.\n\nImposta la tua password da questo link:\n${accessLink}\n\n` +
      `Poi accedi con il tuo indirizzo email ${options.email}` + (appUrl ? ` su ${appUrl}` : '') + '.';
    const html =
      `<p>Ciao ${safeName},</p>` +
      `<p>${safeInviter} ti ha dato accesso a EdiGest${safeContext ? ` (${safeContext})` : ''}.</p>` +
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
            const inviter = creator.name || 'EdiGest';
            const result = await dispatchEmail({
              to: email,
              subject: 'EdiGest - Nuova richiesta',
              text: `${inviter} ti ha inviato una nuova richiesta su EdiGest` +
                (inviteContext ? ` (${inviteContext})` : '') + '.' +
                (appUrl ? `\n\nAccedi con il tuo account: ${appUrl}` : ''),
              html: `<p>${escapeHtmlForEmail(inviter)} ti ha inviato una nuova richiesta su EdiGest` +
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
        const sent = await sendAccessLink({ email, name, invitedBy: creator.name || 'EdiGest', context: inviteContext }, shouldSendEmail);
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
      const sent = await sendAccessLink({ email: target.email, name: target.name || target.email, invitedBy: requester.name || 'EdiGest' }, send);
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

  // Bandi: legge una scheda del catalogo di incentivi.gov.it e ne restituisce i dati (utils/incentiviScheda).
  // Solo indirizzi del catalogo di incentivi.gov.it: il server non scarica pagine arbitrarie.
  app.post('/api/bandi/scheda', authenticateFirebaseUser, requireRole('admin', 'consulente'), async (req, res) => {
    const raw = String(req.body?.url || '').trim();
    if (!isIncentiviSchedaUrl(raw)) {
      return res.status(400).json({ success: false, error: "Incolla l'indirizzo di una scheda del catalogo di incentivi.gov.it (https://www.incentivi.gov.it/it/catalogo/...)." });
    }
    // Sempre https://www.incentivi.gov.it/it/catalogo/<scheda>, senza parametri né barra finale.
    const parsed = new URL(raw);
    const url = `https://www.incentivi.gov.it${parsed.pathname.replace(/\/$/, '')}`;
    try {
      const response = await axios.get<string>(url, {
        timeout: 20000,
        maxContentLength: 5 * 1024 * 1024,
        maxRedirects: 0,
        responseType: 'text',
        headers: { 'User-Agent': 'Mozilla/5.0 (EdiGest)', Accept: 'text/html' },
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
        error: status === 404 ? 'Scheda non trovata su incentivi.gov.it: controlla il link.' : 'incentivi.gov.it non risponde: riprova tra poco.',
      });
    }
  });

  // Il consulente vede solo le proprie aziende: prima di inserirne una, verifica che la P.IVA non sia
  // già in EdiGest (altrimenti nascerebbe un doppione). Risponde solo sì/no, senza dati dell'azienda.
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

  app.post('/api/ai/history', authenticateFirebaseUser, requireStaff, async (req, res) => {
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

  app.get('/api/simest-rate', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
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
  app.post('/api/deminimis', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    const cf = (req.body?.cf || req.body?.vat || req.body?.fiscalCode || req.query?.cf || '').toString().trim();
    const tipp = req.body?.tipp || req.query?.tipp;
    const rc = req.body?.rc || req.query?.rc;
    await handleRnaRequest(cf, res, tipp, rc);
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
  // ENDPOINT: /api/rna (GET and POST support)
  // Concurrency on RNA Oracle endpoints with deduplication
  // =========================================================================
  // Codici fiscali RNA con la stessa denominazione dell'azienda (diversi dalla P.IVA): gli Open Data
  // registrano gli aiuti solo sul codice fiscale, che per alcune società non coincide con la P.IVA.
  // Sono candidati che l'utente conferma prima dell'analisi De Minimis.
  app.get('/api/rna/by-name', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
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

  app.get('/api/rna', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    const rawVat = (req.query.vat as string || req.query.cf as string || req.query.fiscalCode as string || '').trim();
    const tipp = req.query.tipp as string;
    const rc = req.query.rc as string;
    await handleRnaRequest(rawVat, res, tipp, rc);
  });

  app.post('/api/rna', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    const rawVat = (req.body?.vat || req.body?.fiscalCode || req.body?.vatNumber || req.query?.cf || req.query?.vat || '').toString().trim();
    const tipp = req.body?.tipp || req.query?.tipp;
    const rc = req.body?.rc || req.query?.rc;
    await handleRnaRequest(rawVat, res, tipp, rc);
  });


  // =========================================================================
  // ENDPOINT: /api/lookup-company
  // =========================================================================
  app.post('/api/lookup-company', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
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
      if (cleanInput.length === 11 && /^\d+$/.test(cleanInput)) {
        try {
          const viesRes = { data: await fetchVies(cleanInput) };
          if (viesRes.data && viesRes.data.isValid && viesRes.data.name && viesRes.data.name !== '---') {
            const formattedName = formatCompanyName(viesRes.data.name);
            const { city, province } = parseViesAddress(viesRes.data.address || '');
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
                city,
                province,
                legalForm: legalForm,
                source: 'Agenzia delle Entrate & Registro VIES UE'
              },
              source: 'VIES UE / Agenzia Entrate'
            });
          }
        } catch {
          // ignore VIES network/lookup errors
        }
      }

      // 3. Nome dal Registro Nazionale Aiuti (indice degli Open Data; con dati incompleti si salta)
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
                // RNA non riporta comune e provincia della sede: restano vuoti.
                city: '',
                province: '',
                legalForm: legalForm,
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
          const finalCity = enrichedDirect.city && enrichedDirect.city !== 'N/A' ? enrichedDirect.city : '';
          const finalProv = enrichedDirect.province && enrichedDirect.province.length === 2 ? enrichedDirect.province.toUpperCase() : '';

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
              status: enrichedDirect.status || '',
              registrationDate: enrichedDirect.registrationDate || '',
              source: 'Registro Imprese CCIAA & RNA (Lookup Telematico)'
            },
            source: 'Claude Search Grounding'
          });
        }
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
    const from = (process.env.SMTP_FROM || '').trim() || `"EdiGest" <${senderEmail}>`;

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

  // Logo EDI Consulting allegato alle email come immagine incorporata (cid), così si vede anche nei
  // programmi di posta che bloccano le immagini remote. Vite copia public/ in dist/ nella build;
  // in sviluppo si legge da public/. Senza file, l'intestazione mostra il nome in testo.
  const EMAIL_LOGO_CID = 'edi-logo';
  const emailLogoPath = [
    path.join(process.cwd(), 'dist', 'logo-email.png'),
    path.join(process.cwd(), 'public', 'logo-email.png'),
  ].find(p => fs.existsSync(p));

  // Cornice comune di tutte le email: intestazione con il logo e corpo del messaggio.
  function wrapEmailHtml(body: string): string {
    const logo = emailLogoPath
      ? `<img src="cid:${EMAIL_LOGO_CID}" alt="EDI Consulting" width="180" height="61" style="display: block; border: 0; width: 180px; height: auto;">`
      : `<strong style="color: #1E4A9A; font-size: 18px;">EDI Consulting</strong>`;
    return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden;">` +
      `<div style="padding: 20px 24px; border-bottom: 3px solid #1E4A9A;">${logo}</div>` +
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
        attachments: emailLogoPath
          ? [{ filename: 'logo-edi.png', path: emailLogoPath, cid: EMAIL_LOGO_CID }]
          : undefined,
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
        subject: 'EdiGest - Test Connessione Servizio E-mail',
        text: `Questo messaggio conferma che il server SMTP ${cfg.host}:${cfg.port} è attivo e operativo per la casella ${cfg.senderEmail}.\n\nSe visualizzi questa email, la consegna della posta dal gestionale EdiGest è perfettamente funzionante.`,
        html: `
          <h2 style="color: #10275A; margin: 0; font-size: 18px;">EdiGest</h2>
          <p style="color: #1E4A9A; margin: 4px 0 16px 0; font-size: 11px; text-transform: uppercase;">Test Connessione Posta Elettronica</p>
          <p>Gentile utente,</p>
          <p>Questo messaggio conferma che il servizio di posta di <strong>EdiGest</strong> è configurato e funzionante con successo.</p>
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
      // Una bozza è piccola: oltre questa soglia la richiesta non è una bozza legittima.
      if (JSON.stringify(input).length > 200 * 1024) {
        return res.status(413).end();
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
      // L'Admin SDK bypassa le regole di sicurezza Firestore: l'accesso va verificato qui a mano,
      // come farebbero le regole su companies (ruolo con accesso completo o elenco visibleToUserIds).
      const data = snap.data();
      if (!(await canAccessCompanyDoc(decoded.uid, data))) {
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
      if (!idToken || !companyId || !measureId || !/^[\w-]+$/.test(measureId)) {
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
      if (!(await canAccessCompanyDoc(decoded.uid, data))) {
        return res.status(403).end();
      }
      // Rilascia solo se il blocco è ancora suo: evita che il beacon di un tab abbandonato
      // cancelli per errore il lock di un altro utente che nel frattempo l'ha già ripreso.
      const currentLock = data?.simestMeasureLocks?.[measureId];
      if (currentLock && currentLock.byUserId !== decoded.uid) {
        return res.status(204).end();
      }

      // update (non set con merge): solo così la chiave puntata indica il campo annidato.
      await docRef.update({
        [`simestMeasureLocks.${measureId}`]: FieldValue.delete(),
        updatedAt: new Date().toISOString(),
      });

      return res.status(204).end();
    } catch {
      return res.status(500).end();
    }
  });

  // =========================================================================
  // ARCHIVIO GOOGLE DRIVE DELLA SOCIETÀ (vedi src/utils/serverGoogleDrive.ts)
  // L'admin collega una volta un account Google di EDI Consulting; da lì i file delle fasi vanno in
  // EdiGest/<Azienda>/<Progetto>/<Fase>. Ogni cartella di fase è condivisa in sola lettura con gli
  // amministratori, i consulenti dell'azienda e l'assegnatario (syncChecklistDriveAccess). Il token
  // sta cifrato in serverSecrets/googleDrive (le regole negano ogni accesso dal browser). Caricamenti
  // e download passano da qui, con i controlli di accesso: i clienti non vedono mai il Drive.
  // Senza collegamento (o senza credenziali Google sul server) i file restano su Firebase Storage.
  // =========================================================================
  interface DriveConnection {
    status: 'active' | 'revoked';
    encRefreshToken: string;
    accountEmail?: string;
    connectedAt?: string;
    connectedById?: string;
    connectedByName?: string;
  }
  const driveDoc = () => getFirebaseAdmin()!.firestore!.collection('serverSecrets').doc('googleDrive');
  const normVatServer = (v?: string) => String(v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

  async function loadDriveConnection(): Promise<DriveConnection | null> {
    const fb = getFirebaseAdmin();
    if (!fb?.firestore || !getGoogleDriveConfig().configured) return null;
    const snap = await driveDoc().get();
    return snap.exists ? (snap.data() as DriveConnection) : null;
  }

  // Token di accesso del Drive collegato. Se l'accesso è stato revocato lo segna e rilancia l'errore.
  async function driveAccessToken(conn: DriveConnection): Promise<string> {
    try {
      return await getGoogleAccessToken('edigest', decryptSecret(conn.encRefreshToken));
    } catch (e: any) {
      if (e?.code === 'token_revoked') await driveDoc().update({ status: 'revoked' }).catch(() => {});
      throw e;
    }
  }

  const driveRedirectUri = (req: express.Request) =>
    `${(process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')}/api/drive/callback`;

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

  // Cartella della fase: EdiGest/<Azienda>/<Progetto>/<Fase> (le fasi senza progetto stanno sotto l'azienda).
  async function ensureChecklistFolder(token: string, chk: any): Promise<{ folderId: string; isNew: boolean }> {
    const root = await ensureDriveFolder(token, 'root', 'EdiGest');
    const vat = normVatServer(chk.companyVat) || 'senza-piva';
    const company = await ensureDriveFolder(token, `company:${vat}`, sanitizeDriveName(chk.companyName || vat, vat), root);
    const parent = chk.projectId
      ? await ensureDriveFolder(token, `project:${chk.projectId}`, sanitizeDriveName(chk.projectName || 'Progetto', 'Progetto'), company)
      : company;
    const folderId = await ensureDriveFolder(token, `checklist:${chk.id}`, sanitizeDriveName(chk.projectPhase || chk.name, 'Fase'), parent);
    const isNew = chk.driveFolderId !== folderId;
    if (isNew) await getFirebaseAdmin()!.firestore!.collection('checklists').doc(chk.id).update({ driveFolderId: folderId });
    return { folderId, isNew };
  }

  /**
   * Condivisione della cartella di una fase, in sola lettura: amministratori attivi, consulenti
   * dell'azienda e assegnatario (se attivi e non clienti). Aggiunge chi manca e toglie i lettori
   * che non sono più coinvolti; non tocca proprietario e permessi di modifica dati a mano su Drive.
   */
  async function syncChecklistDriveAccess(token: string, conn: DriveConnection, folderId: string, chk: any, users: any[]): Promise<{ added: number; removed: number }> {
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
        console.warn('[Drive] Condivisione non riuscita per', email, e?.response?.data?.error?.message || e?.message);
      }
    }
    return { added, removed };
  }

  async function allUsersForDrive(): Promise<any[]> {
    return (await getFirebaseAdmin()!.firestore!.collection('users').get()).docs.map(d => ({ id: d.id, ...d.data() }));
  }

  const driveErrorMessage = (e: any) => e?.code === 'token_revoked'
    ? "L'accesso di EdiGest al Google Drive è stato revocato: l'amministratore deve ricollegarlo."
    : 'Operazione su Google Drive non riuscita. Riprova.';

  // ------------------------------------------------------------------ Dati RNA (De Minimis)
  // Ricostruzione dell'indice degli Open Data RNA su Firebase Storage: una alla volta, in background.
  // Il server la fa da solo se l'indice manca e poi ogni settimana (solo se qualche file Open Data è
  // cambiato); l'admin può lanciarla da "Dati RNA (De Minimis)" o con `npm run rna-import` dal PC.
  const rnaJob: { running: boolean; startedAt?: string; finishedAt?: string; log: string[]; error?: string } = { running: false, log: [] };
  const runRnaUpdate = (opts: { force?: boolean }) => {
    const bucket = getRnaBucket();
    if (!bucket || rnaJob.running) return false;
    rnaJob.running = true;
    rnaJob.startedAt = new Date().toISOString();
    rnaJob.finishedAt = undefined;
    rnaJob.error = undefined;
    rnaJob.log = [];
    const log = (msg: string) => { rnaJob.log.push(`${new Date().toLocaleTimeString('it-IT')} ${msg}`); rnaJob.log = rnaJob.log.slice(-200); console.log('[RNA]', msg); };
    log('Controllo dei file Open Data…');
    rebuildRnaIndex(bucket, { ...opts, log })
      .catch(e => { rnaJob.error = e?.message || String(e); log(`errore: ${rnaJob.error}`); })
      .finally(() => { rnaJob.running = false; rnaJob.finishedAt = new Date().toISOString(); deMinimisResponseCache.clear(); });
    return true;
  };

  app.get('/api/rna/status', authenticateFirebaseUser, requireAdmin, async (_req, res) => {
    try {
      const bucket = getRnaBucket();
      if (!bucket) return res.status(503).json({ success: false, error: 'Firebase Storage non configurato sul server.' });
      const coverage = await rnaCoverage(bucket);
      return res.json({ success: true, coverage, job: rnaJob });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || 'Stato non disponibile.' });
    }
  });

  app.post('/api/rna/update', authenticateFirebaseUser, requireAdmin, (req, res) => {
    const started = runRnaUpdate({ force: req.body?.force === true });
    return res.json({ success: true, started, job: rnaJob });
  });

  // Controllo all'avvio (dopo qualche minuto) e poi ogni ora: costruisce l'indice se manca o se
  // l'ultimo ha più di 7 giorni; se invece l'indice è recente ma incompleto (il RNA non ha pubblicato
  // qualche mese) ricontrolla ogni ora il portale. In entrambi i casi la ricostruzione parte solo se i
  // file Open Data sono davvero cambiati (rebuildRnaIndex confronta ETag/data/dimensione: a vuoto costa
  // solo una richiesta HEAD per mese), così un mese ripubblicato viene indicizzato entro l'ora.
  const scheduleRnaCheck = async () => {
    try {
      const bucket = getRnaBucket();
      if (!bucket || rnaJob.running) return;
      const manifest = await readRnaManifest(bucket, true);
      const stale = !manifest || Date.now() - new Date(manifest.builtAt).getTime() > 7 * 24 * 60 * 60 * 1000;
      const incomplete = !stale && !(await rnaCoverage(bucket)).complete;
      if (stale || incomplete) runRnaUpdate({});
    } catch (e: any) {
      console.warn('[RNA] Controllo aggiornamento non riuscito:', e?.message);
    }
  };
  setTimeout(scheduleRnaCheck, 5 * 60 * 1000);
  setInterval(scheduleRnaCheck, 60 * 60 * 1000);

  app.get('/api/drive/status', authenticateFirebaseUser, requireActiveUser, async (_req, res) => {
    try {
      const conn = await loadDriveConnection();
      return res.json({
        success: true,
        configured: getGoogleDriveConfig().configured,
        connected: conn?.status === 'active',
        revoked: conn?.status === 'revoked',
        accountEmail: conn?.accountEmail || '',
        connectedAt: conn?.connectedAt || '',
        connectedByName: conn?.connectedByName || '',
      });
    } catch (e: any) {
      console.error('[Drive] Stato non disponibile:', e?.message);
      return res.status(500).json({ success: false, error: 'Stato del Google Drive non disponibile.' });
    }
  });

  app.post('/api/drive/connect', authenticateFirebaseUser, requireAdmin, async (req, res) => {
    if (!getGoogleDriveConfig().configured) {
      return res.status(503).json({ success: false, error: 'Credenziali Google non configurate sul server (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, STORAGE_TOKEN_KEY).' });
    }
    return res.json({ success: true, url: buildGoogleAuthUrl(driveRedirectUri(req), signOAuthState((req as any).user.uid)) });
  });

  // Ritorno da Google: salva il collegamento (token cifrato) e torna all'app.
  app.get('/api/drive/callback', async (req, res) => {
    const back = (outcome: string) => res.redirect(`${(process.env.APP_URL || '').replace(/\/$/, '') || ''}/?drive=${outcome}`);
    try {
      if (req.query.error) return back('denied');
      const uid = verifyOAuthState(String(req.query.state || ''));
      const profile = uid ? await getActiveProfile(uid) : null;
      if (!uid || profile?.role !== 'admin' || !req.query.code) return back('error');
      const { refreshToken, accessToken, email } = await exchangeGoogleCode(String(req.query.code), driveRedirectUri(req));
      await ensureDriveFolder(accessToken, 'root', 'EdiGest');
      const conn: DriveConnection = {
        status: 'active',
        encRefreshToken: encryptSecret(refreshToken),
        accountEmail: email,
        connectedAt: new Date().toISOString(),
        connectedById: uid,
        connectedByName: String(profile.name || profile.email || ''),
      };
      await driveDoc().set(conn);
      return back('connected');
    } catch (e: any) {
      console.error('[Drive] Collegamento non riuscito:', e?.response?.data || e?.message);
      return back('error');
    }
  });

  app.post('/api/drive/disconnect', authenticateFirebaseUser, requireAdmin, async (_req, res) => {
    try {
      const conn = await loadDriveConnection();
      if (conn?.encRefreshToken) await revokeGoogleToken(decryptSecret(conn.encRefreshToken)).catch(() => {});
      await driveDoc().delete();
      return res.json({ success: true });
    } catch (e: any) {
      console.error('[Drive] Scollegamento non riuscito:', e?.message);
      return res.status(500).json({ success: false, error: 'Scollegamento non riuscito.' });
    }
  });

  // Cartella creata alla creazione della fase, già condivisa con le persone coinvolte.
  app.post('/api/drive/checklist-init', authenticateFirebaseUser, requireStaff, async (req, res) => {
    try {
      const conn = await loadDriveConnection();
      if (conn?.status !== 'active') return res.json({ success: true, skipped: true });
      const found = await loadChecklistForUser((req as any).user.uid, String(req.body?.checklistId || ''));
      if (!found) return res.status(404).json({ success: false, error: 'Progetto non trovato.' });
      const token = await driveAccessToken(conn);
      const { folderId } = await ensureChecklistFolder(token, found.data);
      const result = await syncChecklistDriveAccess(token, conn, folderId, found.data, await allUsersForDrive());
      return res.json({ success: true, folderId, ...result });
    } catch (e: any) {
      console.error('[Drive] Cartella della fase non creata:', e?.response?.data || e?.message);
      return res.status(500).json({ success: false, error: driveErrorMessage(e) });
    }
  });

  // Riallinea le condivisioni: di alcune fasi (dopo un cambio di assegnatario o di consulenti) o di
  // tutte le cartelle già create (solo admin: utenti sospesi, eliminati, nuovi amministratori).
  app.post('/api/drive/sync-access', authenticateFirebaseUser, requireStaff, async (req, res) => {
    try {
      const conn = await loadDriveConnection();
      if (conn?.status !== 'active') return res.json({ success: true, skipped: true });
      const uid = (req as any).user.uid;
      const profile = (req as any).profile;
      const all = req.body?.all === true;
      if (all && profile.role !== 'admin') return res.status(403).json({ success: false, error: 'Solo l\'amministratore.' });
      const db = getFirebaseAdmin()!.firestore!;
      let targets: any[] = [];
      if (all) {
        targets = (await db.collection('checklists').where('driveFolderId', '!=', '').get()).docs
          .map(d => ({ ...d.data(), id: d.id })).filter((c: any) => !c._deleted);
      } else {
        const ids: string[] = Array.isArray(req.body?.checklistIds) ? req.body.checklistIds.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [];
        for (const id of ids) {
          const found = await loadChecklistForUser(uid, id);
          if (found?.data.driveFolderId) targets.push(found.data);
        }
      }
      if (targets.length === 0) return res.json({ success: true, folders: 0, added: 0, removed: 0 });
      const token = await driveAccessToken(conn);
      const users = await allUsersForDrive();
      let added = 0;
      let removed = 0;
      for (const chk of targets) {
        const r = await syncChecklistDriveAccess(token, conn, chk.driveFolderId, chk, users);
        added += r.added;
        removed += r.removed;
      }
      return res.json({ success: true, folders: targets.length, added, removed });
    } catch (e: any) {
      console.error('[Drive] Riallineamento condivisioni non riuscito:', e?.response?.data || e?.message);
      return res.status(500).json({ success: false, error: driveErrorMessage(e) });
    }
  });

  // Caricamento di un file di una fase sul Drive (personale e clienti con accesso alla fase aperta).
  app.post('/api/drive/upload', authenticateFirebaseUser, requireActiveUser, express.raw({ type: () => true, limit: '26mb' }), async (req, res) => {
    try {
      const conn = await loadDriveConnection();
      if (conn?.status === 'revoked') return res.status(503).json({ success: false, error: driveErrorMessage({ code: 'token_revoked' }) });
      if (conn?.status !== 'active') return res.status(409).json({ success: false, error: 'Archivio Google Drive non collegato.' });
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
      const token = await driveAccessToken(conn);
      const { folderId, isNew } = await ensureChecklistFolder(token, found.data);
      if (isNew) await syncChecklistDriveAccess(token, conn, folderId, found.data, await allUsersForDrive()).catch(() => {});
      const fileName = sanitizeDriveName(item?.title ? `${item.title} - ${name}` : name, 'documento');
      const uploaded = await uploadDriveFile(token, folderId, fileName, type, body, { edigestChecklistId: checklistId, edigestItemId: itemId });
      return res.json({
        success: true,
        file: {
          name,
          size: body.length,
          type,
          uploadedAt: new Date().toISOString(),
          provider: 'google_drive',
          externalId: uploaded.id,
          externalChecklistId: checklistId,
        },
      });
    } catch (e: any) {
      console.error('[Drive] Caricamento non riuscito:', e?.response?.data || e?.message);
      return res.status(500).json({ success: false, error: driveErrorMessage(e) });
    }
  });

  /**
   * Download di un file dal Drive: solo se l'utente vede la fase (o l'azienda, per i documenti
   * societari) in cui il file è citato. L'admin vede ogni file creato da EdiGest.
   */
  app.get('/api/drive/file', authenticateFirebaseUser, requireActiveUser, async (req, res) => {
    try {
      const fileId = String(req.query.fileId || '');
      if (!/^[\w-]{10,}$/.test(fileId)) return res.status(400).json({ success: false, error: 'File non valido.' });
      const uid = (req as any).user.uid;
      const profile = (req as any).profile;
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
      const conn = await loadDriveConnection();
      if (!conn) return res.status(409).json({ success: false, error: 'Archivio Google Drive non collegato.' });
      const token = await driveAccessToken(conn);
      const meta = await getDriveFileMeta(token, fileId);
      if (!meta || meta.trashed) return res.status(404).json({ success: false, error: 'Il file non è più sul Drive.' });
      if (!allowed && profile.role === 'admin' && meta.appProperties?.edigestChecklistId) allowed = true;
      if (!allowed) return res.status(403).json({ success: false, error: 'Non hai accesso a questo file.' });
      const data = await downloadDriveFile(token, fileId);
      res.setHeader('Content-Type', meta.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'documento')}`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(data);
    } catch (e: any) {
      console.error('[Drive] Download non riuscito:', e?.response?.status || e?.message);
      return res.status(500).json({ success: false, error: driveErrorMessage(e) });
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
    const subject = `EdiGest - Nuovo documento caricato: ${info.itemTitle}${company ? ` (${company})` : ''}`;
    const text = 'Un cliente ha caricato un documento.\n\n' + shown.map(([k, v]) => `${k}: ${v}`).join('\n') +
      (appUrl ? `\n\nApri EdiGest: ${appUrl}` : '') +
      '\n\nRicevi questa email perché l\'avviso è attivo nel progetto. Si disattiva dalla testata del progetto.';
    const html = '<p>Un cliente ha caricato un documento.</p>' +
      '<table cellpadding="4" style="border-collapse:collapse;font-size:14px">' +
      shown.map(([k, v]) => `<tr><td style="color:#64748b">${escapeHtmlForEmail(k)}</td><td><strong>${escapeHtmlForEmail(v)}</strong></td></tr>`).join('') +
      '</table>' +
      (appUrl ? `<p><a href="${appUrl}">Apri EdiGest</a></p>` : '') +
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
        // File sul Google Drive della società: accettato solo se esiste ed è stato creato per questa fase.
        const driveId = f && f.provider === 'google_drive' && typeof f.externalId === 'string' && /^[\w-]{10,}$/.test(f.externalId) ? f.externalId : undefined;
        let driveOk = false;
        if (driveId && f.externalChecklistId === checklistId && storagePath === undefined && fileUrl === undefined) {
          try {
            const conn = await loadDriveConnection();
            if (conn?.status === 'active') {
              const meta = await getDriveFileMeta(await driveAccessToken(conn), driveId);
              driveOk = Boolean(meta && !meta.trashed && meta.appProperties?.edigestChecklistId === checklistId);
            }
          } catch (driveErr: any) {
            console.warn('client-item-update: verifica del file sul Drive non riuscita:', driveErr?.message);
          }
        }
        const storageOk = driveOk || (!driveId && storagePath === undefined && fileUrl === undefined) ||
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
        if (driveOk && driveId) { sanitizedFile.provider = 'google_drive'; sanitizedFile.externalId = driveId; sanitizedFile.externalChecklistId = checklistId; }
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

  // Chi riceve l'avviso quando SIMEST modifica una circolare (vuoto = solo avviso in app).
  const SIMEST_CIRCULAR_ADMIN_EMAIL = (process.env.SIMEST_ALERT_EMAIL || '').trim();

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
      const text = `SIMEST ha pubblicato una nuova versione della circolare per la linea di finanziamento "${circular.title}".\n\nLink al documento: ${currentPdfUrl}\n\nVerifica se le condizioni (tassi, importi, requisiti) sono cambiate e se occorre aggiornare i parametri della misura in EdiGest.`;
      const html = `<p>SIMEST ha pubblicato una nuova versione della circolare per la linea di finanziamento <strong>${circular.title}</strong>.</p><p><a href="${currentPdfUrl}">${currentPdfUrl}</a></p><p>Verifica se le condizioni (tassi, importi, requisiti) sono cambiate e se occorre aggiornare i parametri della misura in EdiGest.</p>`;

      if (SIMEST_CIRCULAR_ADMIN_EMAIL) await dispatchEmail({ to: SIMEST_CIRCULAR_ADMIN_EMAIL, subject, text, html });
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
  // SIMEST_ALERT_EMAIL, mostriamo un avviso al primo accesso successivo. Una circolare resta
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EdiGest in ascolto su http://0.0.0.0:${PORT}`);
  });
}

startServer();
