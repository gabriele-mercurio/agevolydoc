/**
 * Riallinea i dati già salvati alla regola "un tecnico vede solo i progetti a cui è assegnato".
 *
 *   npm run migrate-project-access            # simulazione: mostra cosa cambierebbe
 *   npm run migrate-project-access -- --apply # scrive su Firestore
 *
 * 0. Progetti presenti solo come copia nel documento azienda: li copia nella collezione `checklists`
 *    (senza, il passo 2 li cancellerebbe).
 * 1. Progetti (`checklists`): ricalcola `visibleToUserIds` (solo tecnici assegnati e clienti
 *    invitati), togliendo i tecnici dell'azienda non assegnati e chi l'ha creato.
 * 2. Aziende (`companies`): sostituisce le copie complete dei progetti in `documentChecklists` con
 *    riferimenti minimi (id, P.IVA, tecnici assegnati), così titoli, documenti e file non restano
 *    leggibili dai tecnici dell'azienda.
 * Le aziende eliminate dall'app (`_deleted: true`, restano su Firestore) non vengono toccate.
 * Segnala anche i progetti creati da un tecnico che non vi è assegnato: dopo la migrazione non li
 * vedrà più (va assegnato dal consulente, se deve continuare a lavorarci).
 */
import dotenv from 'dotenv';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';
import { computeChecklistVisibleUserIds, toChecklistRefs } from '../src/utils/accessControl';
import type { AppUser, CompanyDocumentChecklist } from '../src/types';

dotenv.config();

function initDb() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    throw new Error('Credenziali mancanti: imposta FIREBASE_SERVICE_ACCOUNT_KEY nel file .env.');
  }
  const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  const app = initializeApp({ credential: cert(creds), projectId: creds.project_id });
  const dbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every(x => b.includes(x));

async function main() {
  const apply = process.argv.includes('--apply');
  const db = initDb();

  const users = (await db.collection('users').get()).docs.map(d => ({ id: d.id, ...d.data() } as AppUser));
  const userName = (id: string) => users.find(u => u.id === id)?.name || id;

  // 0. Progetti che esistono solo come copia nel documento azienda (es. importati da AgevolyApp):
  //    vanno prima copiati nella collezione, altrimenti ridurre le copie a riferimenti li perderebbe.
  const existingIds = new Set((await db.collection('checklists').get()).docs.map(d => d.id));
  let copied = 0;
  for (const doc of (await db.collection('companies').get()).docs) {
    const company = doc.data();
    if (company._deleted) continue; // aziende eliminate dall'app: lasciate come sono
    for (const chk of (company.documentChecklists || []) as CompanyDocumentChecklist[]) {
      if (!chk?.id || !Array.isArray(chk.items) || existingIds.has(chk.id)) continue;
      const full: CompanyDocumentChecklist = {
        ...chk,
        companyVat: chk.companyVat || company.vatNumber,
        companyName: chk.companyName || company.companyName,
      };
      copied++;
      console.log(`Progetto "${chk.name}" (${full.companyName}): presente solo nel documento azienda, copiato nella collezione progetti`);
      if (apply) {
        await db.collection('checklists').doc(chk.id).set(JSON.parse(JSON.stringify({
          ...full,
          visibleToUserIds: computeChecklistVisibleUserIds(full, users),
          _deleted: false,
        })));
      }
      existingIds.add(chk.id);
    }
  }

  // 1. Progetti
  const checklists = await db.collection('checklists').get();
  let checklistChanges = 0;
  const unassignedCreators: string[] = [];
  for (const doc of checklists.docs) {
    const chk = doc.data() as CompanyDocumentChecklist & { _deleted?: boolean };
    if (chk._deleted) continue;
    const current = chk.visibleToUserIds || [];
    const next = computeChecklistVisibleUserIds(chk, users);
    const creator = users.find(u => u.id === chk.createdByUserId);
    if (creator?.role === 'collaboratore' && !(chk.assignedCollaboratorIds || []).includes(creator.id)) {
      unassignedCreators.push(`  - "${chk.name}" (${chk.companyName || chk.companyVat}): creato da ${creator.name}, non assegnato`);
    }
    if (sameSet(current, next)) continue;
    checklistChanges++;
    // Admin e consulenti leggono i progetti per ruolo: toglierli dall'elenco non cambia nulla per loro.
    const lost = current
      .filter(id => !next.includes(id))
      .filter(id => !['admin', 'consulente'].includes(users.find(u => u.id === id)?.role || ''))
      .map(userName);
    console.log(`Progetto "${chk.name}" (${chk.companyName || chk.companyVat}): elenco di accesso riallineato` +
      (lost.length ? `, non lo vedranno più: ${lost.join(', ')}` : ' (nessun tecnico o cliente perde l\'accesso)'));
    if (apply) await doc.ref.update({ visibleToUserIds: next });
  }

  // 2. Aziende
  const companies = await db.collection('companies').get();
  let companyChanges = 0;
  for (const doc of companies.docs) {
    if (doc.data()._deleted) continue;
    const list = doc.data().documentChecklists;
    if (!Array.isArray(list) || list.length === 0) continue;
    const refs = toChecklistRefs(list);
    if (JSON.stringify(refs) === JSON.stringify(list)) continue;
    companyChanges++;
    console.log(`Azienda "${doc.data().companyName}": ${list.length} copie di progetti ridotte a riferimenti`);
    if (apply) await doc.ref.update({ documentChecklists: JSON.parse(JSON.stringify(refs)) });
  }

  console.log('');
  console.log(`Progetti copiati nella collezione: ${copied}`);
  console.log(`Progetti da riallineare: ${checklistChanges} su ${checklists.size}`);
  console.log(`Aziende da ripulire: ${companyChanges} su ${companies.size}`);
  if (unassignedCreators.length) {
    console.log('\nProgetti creati da un tecnico che non vi è assegnato (dopo la migrazione non li vedrà):');
    unassignedCreators.forEach(l => console.log(l));
  }
  console.log(apply ? '\nModifiche scritte su Firestore.' : '\nSimulazione: nessuna modifica scritta. Rilancia con --apply per applicarle.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
