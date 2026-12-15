/**
 * Migrazione: separazione dei dati del cliente.
 *
 * Da ora un cliente NON legge più il documento azienda (`companies`) solo perché invitato a una
 * check-list: riceve le proprie check-list dalla collezione `checklists`, una per una. Il documento
 * azienda resta accessibile a un cliente soltanto se gli è stata rivolta una richiesta di
 * compilazione (companySizeRequest / mccRatingRequest) su quell'azienda.
 *
 * Questo script porta i dati esistenti nel nuovo modello, in due passi:
 *   1. Per ogni check-list incorporata in un documento azienda che NON esiste ancora nella collezione
 *      `checklists`, la crea (con la sua ACL): così nessun cliente perde una check-list che finora
 *      vedeva solo attraverso il documento azienda. Non tocca quelle già presenti.
 *   2. Per ogni azienda, toglie da `visibleToUserIds` gli utenti con ruolo `client` che non hanno una
 *      richiesta di compilazione su quell'azienda.
 *
 * ESEGUIRE PRIMA di pubblicare le nuove regole Firestore (passo 1 va completato prima).
 * Sicuro da rieseguire: dopo la prima esecuzione non ha più nulla da fare.
 *
 * DRY-RUN DI DEFAULT: senza --apply non scrive nulla, stampa solo cosa farebbe.
 *
 * Uso (bash):
 *   GOOGLE_APPLICATION_CREDENTIALS="/c/Users/Gabriele/service-account.json" npx tsx scripts/migrate-client-data-separation.ts
 *   GOOGLE_APPLICATION_CREDENTIALS="/c/Users/Gabriele/service-account.json" npx tsx scripts/migrate-client-data-separation.ts --apply
 *
 * Non stampa mai il contenuto di documenti o file: solo conteggi e identificativi.
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { computeChecklistVisibleUserIds } from '../src/utils/accessControl';
import type { AppUser, ManagedCompany, CompanyDocumentChecklist } from '../src/types';
import appletConfig from '../firebase-applet-config.json';
import fs from 'fs';

const BATCH_LIMIT = 400;
const APPLY = process.argv.includes('--apply');
const LEGACY_PLACEHOLDER_IDS = new Set(['chk_sample_default', 'default_sample', 'test_legacy_placeholder']);

async function main() {
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyPath || !fs.existsSync(keyPath)) {
    console.error('Imposta GOOGLE_APPLICATION_CREDENTIALS sul percorso del file JSON del service account.');
    process.exit(1);
  }
  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf-8'));
  const app = initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.project_id || appletConfig.projectId,
  });
  const dbId = appletConfig.firestoreDatabaseId;
  const db = dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);

  console.log(APPLY ? '*** MODALITÀ APPLY: le modifiche verranno scritte ***' : '*** DRY-RUN: nessuna scrittura ***');

  const usersSnap = await db.collection('users').get();
  const allUsers: AppUser[] = usersSnap.docs.map(d => d.data() as AppUser);
  const clientIds = new Set(allUsers.filter(u => u.role === 'client').map(u => u.id));
  console.log(`Utenti: ${allUsers.length} (di cui clienti: ${clientIds.size})`);

  const companiesSnap = await db.collection('companies').get();
  const checklistsSnap = await db.collection('checklists').get();
  const existingChecklistIds = new Set(checklistsSnap.docs.map(d => d.id));
  console.log(`Aziende: ${companiesSnap.size} — check-list in collezione: ${checklistsSnap.size}`);

  let batch = db.batch();
  let opsInBatch = 0;
  let written = 0;
  const flush = async (force = false) => {
    if (opsInBatch > 0 && (opsInBatch >= BATCH_LIMIT || force)) {
      if (APPLY) await batch.commit();
      written += opsInBatch;
      batch = db.batch();
      opsInBatch = 0;
    }
  };

  // Passo 1: check-list presenti solo dentro il documento azienda
  let checklistsToCreate = 0;
  for (const companySnap of companiesSnap.docs) {
    const company = companySnap.data() as ManagedCompany;
    if ((company as any)._deleted) continue;
    for (const chk of company.documentChecklists || []) {
      if (!chk || !chk.id || LEGACY_PLACEHOLDER_IDS.has(chk.id) || existingChecklistIds.has(chk.id)) continue;

      // Per associare gli indirizzi dei clienti a un utente, considera solo i clienti dello stesso
      // consulente (stesso indirizzo può esistere come cliente di studi diversi).
      const consultantId = chk.consultantId || company.consultantId || company.ownerId;
      const scopedUsers = allUsers
        .filter(u => u.role !== 'client' || !consultantId || u.parentConsultantId === consultantId || u.createdByUserId === consultantId)
        .sort((a, b) => Number(b.role === 'client') - Number(a.role === 'client'));

      const toCreate: CompanyDocumentChecklist & Record<string, any> = {
        ...chk,
        companyVat: chk.companyVat || company.vatNumber,
        companyName: chk.companyName || company.companyName,
        consultantId: chk.consultantId || company.consultantId,
        visibleToUserIds: computeChecklistVisibleUserIds({ ...chk, consultantId: chk.consultantId || company.consultantId }, scopedUsers),
        _deleted: false,
      };
      // Firestore rifiuta i campi undefined
      const clean = JSON.parse(JSON.stringify(toCreate));
      console.log(`  [1] crea checklists/${chk.id} (azienda ${company.id}) — ACL: ${clean.visibleToUserIds.length} utenti`);
      batch.set(db.collection('checklists').doc(chk.id), clean);
      opsInBatch++;
      checklistsToCreate++;
      await flush();
    }
  }
  await flush(true);

  // Passo 2: togli dall'ACL delle aziende i clienti senza richiesta di compilazione
  let companiesToFix = 0;
  let clientEntriesRemoved = 0;
  for (const companySnap of companiesSnap.docs) {
    const company = companySnap.data() as ManagedCompany & { visibleToUserIds?: string[] };
    const current = Array.isArray(company.visibleToUserIds) ? company.visibleToUserIds : [];
    const requestClientIds = new Set(
      [company.companySizeRequest?.clientUserId, company.mccRatingRequest?.clientUserId].filter(Boolean) as string[]
    );
    const next = current.filter(id => !clientIds.has(id) || requestClientIds.has(id));
    requestClientIds.forEach(id => { if (!next.includes(id)) next.push(id); });
    if (next.length === current.length && next.every(id => current.includes(id))) continue;
    const removed = current.filter(id => !next.includes(id));
    console.log(`  [2] azienda ${companySnap.id}: rimossi ${removed.length} clienti dall'ACL`);
    batch.update(companySnap.ref, { visibleToUserIds: next });
    opsInBatch++;
    companiesToFix++;
    clientEntriesRemoved += removed.length;
    await flush();
  }
  await flush(true);

  console.log('\n===== RIEPILOGO =====');
  console.log(`Check-list ${APPLY ? 'create' : 'da creare'} in collezione: ${checklistsToCreate}`);
  console.log(`Aziende ${APPLY ? 'aggiornate' : 'da aggiornare'}: ${companiesToFix} (accessi cliente ${APPLY ? 'rimossi' : 'da rimuovere'}: ${clientEntriesRemoved})`);
  console.log(APPLY ? `Scritture eseguite: ${written}` : 'DRY-RUN: nessuna scrittura eseguita. Rilancia con --apply per applicare.');
  process.exit(0);
}

main().catch(err => {
  console.error('Migrazione fallita:', err);
  process.exit(1);
});
