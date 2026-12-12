/**
 * Trasforma le check-list create prima dei progetti in progetti con fasi (vedi projectLifecycle).
 *
 *   npm run migrate-checklists-to-projects            # simulazione
 *   npm run migrate-checklists-to-projects -- --apply # scrive su Firestore
 *
 * Ogni check-list "Domanda" diventa un progetto la cui unica fase è quella check-list:
 * - aperta → stato "Elaborazione domanda";
 * - chiusa → Domanda chiusa, stato "Attesa esito domanda". Gli importi della domanda non esistevano:
 *   restano vuoti e l'app chiede di inserirli ("Inserisci importi della domanda"). Nessun dato inventato.
 * Le check-list di altre fasi (Erogazione, Altro) vengono solo segnalate: vanno collegate a mano al
 * progetto giusto, perché non si può dedurre con certezza a quale domanda appartengano.
 */
import dotenv from 'dotenv';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';
import type { AppUser, CompanyDocumentChecklist, ProjectRecord } from '../src/types';

dotenv.config();

function initDb() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) throw new Error('Credenziali mancanti: FIREBASE_SERVICE_ACCOUNT_KEY nel file .env.');
  const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  const app = initializeApp({ credential: cert(creds), projectId: creds.project_id });
  const dbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

// "20/09/2026" o ISO -> ISO (mezzogiorno, per non cambiare giorno col fuso orario)
function toIso(value?: string | null): string | undefined {
  if (!value) return undefined;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (m) return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12)).toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

async function main() {
  const apply = process.argv.includes('--apply');
  const db = initDb();
  const users = (await db.collection('users').get()).docs.map(d => ({ id: d.id, ...d.data() } as AppUser));
  const nameOf = (id?: string, email?: string) => users.find(u => u.id === id)?.name || email || 'Utente';
  const nowIso = new Date().toISOString();

  let created = 0;
  const skipped: string[] = [];
  for (const doc of (await db.collection('checklists').get()).docs) {
    const chk = doc.data() as CompanyDocumentChecklist & { _deleted?: boolean };
    if (chk._deleted || chk.projectId) continue;
    const phase = (chk.projectPhase || '').trim();
    if (phase && phase !== 'Domanda') {
      skipped.push(`"${chk.name}" (${chk.companyName}): fase "${phase}", da collegare a mano`);
      continue;
    }

    const createdAt = toIso(chk.createdAt) || nowIso;
    const closedAt = chk.status === 'chiusa' ? toIso(chk.closedAt) || nowIso : undefined;
    const creator = { id: chk.createdByUserId || 'migrazione', name: nameOf(chk.createdByUserId, chk.createdByEmail) };
    const projectId = `prj_mig_${doc.id}`;
    const project: ProjectRecord = {
      id: projectId,
      title: (chk.projectName || chk.name).trim(),
      companyVat: chk.companyVat || '',
      companyName: chk.companyName || '',
      createdAt,
      createdById: creator.id,
      createdByName: creator.name,
      status: closedAt ? 'attesa_esito_domanda' : 'elaborazione_domanda',
      phases: [{
        id: doc.id, type: 'domanda', label: 'Domanda',
        openedAt: createdAt, openedById: creator.id, openedByName: creator.name,
        ...(closedAt ? { closedAt, closedById: creator.id, closedByName: creator.name } : {}),
      }],
      events: [
        { at: createdAt, byId: creator.id, byName: creator.name, text: `Progetto creato (dalla check-list "${chk.name}"), aperta la fase Domanda` },
        ...(closedAt ? [{ at: closedAt, byId: creator.id, byName: creator.name, text: 'Chiusa la fase Domanda: importi della domanda da inserire' }] : []),
      ],
      visibleToUserIds: (chk.assignedCollaboratorIds || []).filter(Boolean),
      updatedAt: nowIso,
    };

    created++;
    console.log(`Progetto "${project.title}" (${project.companyName}) dalla check-list "${chk.name}": stato ${closedAt ? 'Attesa esito domanda (importi da inserire)' : 'Elaborazione domanda'}`);
    if (apply) {
      await db.collection('projects').doc(projectId).set(JSON.parse(JSON.stringify(project)));
      await doc.ref.update({ projectId, phaseType: 'domanda', projectPhase: 'Domanda' });
    }
  }

  console.log(`\nProgetti da creare: ${created}`);
  if (skipped.length) {
    console.log('Check-list non migrate automaticamente:');
    skipped.forEach(s => console.log('  - ' + s));
  }
  console.log(apply ? '\nModifiche scritte su Firestore.' : '\nSimulazione: nessuna modifica scritta. Rilancia con --apply per applicarle.');
}

main().catch(err => { console.error(err); process.exit(1); });
