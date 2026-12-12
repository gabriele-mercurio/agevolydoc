/**
 * Copia aziende (con analisi e check-list) da AgevolyApp a EdiGest.
 *
 *   npx tsx scripts/import-from-agevoly.ts "Nome azienda" "Altra azienda"          (simulazione)
 *   npx tsx scripts/import-from-agevoly.ts "Nome azienda" "Altra azienda" --apply  (scrive)
 *
 * Ogni nome è cercato (senza distinzione di maiuscole) dentro la denominazione dell'azienda.
 * Opzioni: --source <cartella di AgevolyApp> (default quella su Google Drive), --owner <email
 * dell'admin EdiGest a cui intestare i dati> (default: il primo admin), --overwrite per sostituire
 * aziende o check-list già presenti in EdiGest (altrimenti vengono saltate).
 *
 * I dati vengono adattati al modello di EdiGest: le aziende sono intestate all'admin e non sono
 * assegnate a nessun tecnico, i blocchi "in uso" e le richieste di compilazione rivolte a clienti
 * di AgevolyApp vengono tolti. Le email dei clienti delle check-list restano: i clienti già
 * presenti in EdiGest con quell'email ottengono subito l'accesso.
 * Legge le credenziali di AgevolyApp dal suo .env e quelle di EdiGest dal .env di questo progetto.
 * Non stampa mai il contenuto dei documenti: solo nomi e conteggi.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { initializeApp, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';
import { computeChecklistVisibleUserIds, computeCompanyVisibleUserIds } from '../src/utils/accessControl';
import type { AppUser, ManagedCompany, CompanyDocumentChecklist } from '../src/types';

dotenv.config({ quiet: true } as any);

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const OVERWRITE = args.includes('--overwrite');
const optionValue = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const SOURCE_DIR = optionValue('--source') || 'C:/Users/Gabriele/Il mio Drive/Agevoly/AgevolyApp';
const OWNER_EMAIL = optionValue('--owner')?.toLowerCase();
const optionArgs = new Set(['--source', '--owner'].flatMap(f => (optionValue(f) ? [f, optionValue(f)!] : [f])));
const NAMES = args.filter(a => !a.startsWith('--') && !optionArgs.has(a));

const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

function sourceDb(): Firestore {
  const env = dotenv.parse(fs.readFileSync(path.join(SOURCE_DIR, '.env')));
  const cfg = JSON.parse(fs.readFileSync(path.join(SOURCE_DIR, 'firebase-applet-config.json'), 'utf8'));
  const credential = env.FIREBASE_SERVICE_ACCOUNT_KEY
    ? cert(parseServiceAccountKey(env.FIREBASE_SERVICE_ACCOUNT_KEY))
    : cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
      });
  const app: App = initializeApp({ credential }, 'agevoly');
  const dbId = env.FIREBASE_DATABASE_ID || cfg.firestoreDatabaseId;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

function targetDb(): Firestore {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY mancante nel .env di EdiGest.');
  const creds = parseServiceAccountKey(raw);
  const app: App = initializeApp({ credential: cert(creds), projectId: creds.project_id }, 'edigest');
  const dbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

// Toglie i campi che in EdiGest non hanno senso o che potrebbero bloccare il lavoro.
function adaptCompany(c: any, owner: AppUser, now: string): ManagedCompany {
  const {
    deMinimisLock, mccRatingLock, companySizeLock, simestMeasureLocks,
    companySizeRequest, mccRatingRequest, companySizeDraft, mccRatingDraft,
    ...rest
  } = c;
  const company: ManagedCompany = {
    ...rest,
    ownerId: owner.id,
    ownerEmail: owner.email,
    ownerName: owner.name,
    consultantId: '',
    addedByUserId: owner.id,
    addedByUserName: owner.name,
    addedByUserRole: 'admin',
    sharedWithCollaboratorIds: [],
    documentChecklists: (c.documentChecklists || []).map((chk: any) => ({
      ...chk,
      assignedCollaboratorIds: [],
      assignedCollaboratorNames: [],
    })),
    _deleted: false,
    updatedAt: now,
  } as ManagedCompany;
  (company as any).visibleToUserIds = computeCompanyVisibleUserIds(company);
  return company;
}

function adaptChecklist(chk: any, owner: AppUser, users: AppUser[], now: string): CompanyDocumentChecklist {
  const checklist: CompanyDocumentChecklist = {
    ...chk,
    assignedCollaboratorIds: [],
    assignedCollaboratorNames: [],
    consultantId: owner.id,
    consultantName: owner.name,
    createdByUserId: owner.id,
    createdByEmail: owner.email,
    _deleted: false,
    updatedAt: now,
  };
  (checklist as any).visibleToUserIds = computeChecklistVisibleUserIds(checklist, users);
  return checklist;
}

async function main() {
  if (NAMES.length === 0) {
    console.error('Uso: npx tsx scripts/import-from-agevoly.ts "Nome azienda" [...] [--apply] [--overwrite] [--owner email]');
    process.exit(1);
  }
  console.log(APPLY ? '*** SCRITTURA SU EDIGEST ***' : '*** SIMULAZIONE: nessuna scrittura (aggiungi --apply) ***');

  const src = sourceDb();
  const dst = targetDb();

  const dstUsers = (await dst.collection('users').get()).docs.map(d => d.data() as AppUser);
  const owner = OWNER_EMAIL
    ? dstUsers.find(u => u.email?.toLowerCase() === OWNER_EMAIL)
    : dstUsers.find(u => u.role === 'admin' && u.status !== 'sospeso');
  if (!owner || owner.role !== 'admin') {
    throw new Error('Nessun amministratore EdiGest trovato a cui intestare i dati (usa --owner).');
  }
  console.log(`Intestatario in EdiGest: ${owner.name} <${owner.email}>`);

  const sourceCompanies = (await src.collection('companies').get()).docs
    .map(d => ({ id: d.id, ...d.data() } as any))
    .filter(c => !c._deleted);
  const sourceChecklists = (await src.collection('checklists').get()).docs
    .map(d => ({ id: d.id, ...d.data() } as any))
    .filter(c => !c._deleted);

  const now = new Date().toISOString();
  for (const name of NAMES) {
    const matches = sourceCompanies.filter(c => String(c.companyName || '').toLowerCase().includes(name.toLowerCase()));
    if (matches.length !== 1) {
      console.log(`\n"${name}": ${matches.length === 0 ? 'nessuna azienda trovata' : `${matches.length} aziende corrispondono (${matches.map(m => m.companyName).join(', ')}): usa un nome più preciso`}. Saltata.`);
      continue;
    }
    const source = matches[0];
    const vats = new Set([normalizeVat(source.vatNumber), normalizeVat(source.applicant?.vatNumber)].filter(Boolean));
    const checklists = sourceChecklists.filter(chk => vats.has(normalizeVat(chk.companyVat)));

    console.log(`\n${source.companyName} (P.IVA ${source.vatNumber})`);
    const companyRef = dst.collection('companies').doc(source.id);
    const companyExists = (await companyRef.get()).exists;
    if (companyExists && !OVERWRITE) {
      console.log('  azienda già presente in EdiGest: saltata (usa --overwrite per sostituirla)');
    } else {
      console.log(`  azienda: ${companyExists ? 'sostituita' : 'copiata'}`);
      if (APPLY) await companyRef.set(adaptCompany(source, owner, now));
    }

    for (const chk of checklists) {
      const ref = dst.collection('checklists').doc(chk.id);
      const exists = (await ref.get()).exists;
      const files = (chk.items || []).filter((it: any) => it?.uploadedFile || it?.signedFile || it?.draftFile).length;
      if (exists && !OVERWRITE) {
        console.log(`  check-list "${chk.name}": già presente, saltata`);
        continue;
      }
      const adapted = adaptChecklist(chk, owner, dstUsers, now);
      const clientEmails: string[] = (chk.clientEmails || []).map((e: string) => e.trim().toLowerCase());
      const clientsInEdiGest = dstUsers.filter(u => u.role === 'client' && clientEmails.includes(u.email.toLowerCase())).length;
      console.log(`  check-list "${chk.name}": ${exists ? 'sostituita' : 'copiata'} (${(chk.items || []).length} documenti, ${files} con file; clienti invitati: ${clientEmails.length}, di cui già registrati in EdiGest: ${clientsInEdiGest})`);
      if (APPLY) await ref.set(adapted);
    }
  }

  console.log(APPLY ? '\nImportazione completata.' : '\nSimulazione completata: rilancia con --apply per scrivere.');
}

main().then(() => process.exit(0)).catch(err => {
  console.error('Errore:', err?.message || err);
  process.exit(1);
});
