/**
 * Ricalcola gli elenchi di accesso (visibleToUserIds) con il modello per consulenti:
 * - aziende: consulenti (creatore + assegnati dall'admin), tecnici dei progetti, clienti con una
 *   richiesta di compilazione; la vecchia condivisione con i tecnici (sharedWithCollaboratorIds)
 *   viene svuotata, perché i tecnici vedono le aziende solo tramite i progetti;
 * - fasi (check-list): companyConsultantIds copiati dall'azienda + tecnici + clienti invitati;
 * - progetti: tecnici delle fasi + consulenti dell'azienda.
 *
 *   npm run migrate-consultant-access            # simulazione
 *   npm run migrate-consultant-access -- --apply # scrive su Firestore
 */
import dotenv from 'dotenv';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';
import { companyConsultantIds, computeChecklistVisibleUserIds, computeCompanyVisibleUserIds } from '../src/utils/accessControl';
import type { AppUser, CompanyDocumentChecklist, ManagedCompany } from '../src/types';

dotenv.config();

function initDb() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) throw new Error('Credenziali mancanti: FIREBASE_SERVICE_ACCOUNT_KEY nel file .env.');
  const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  const app = initializeApp({ credential: cert(creds), projectId: creds.project_id });
  const dbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

const normVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
const same = (a: string[] = [], b: string[] = []) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

async function main() {
  const apply = process.argv.includes('--apply');
  const db = initDb();
  const users = (await db.collection('users').get()).docs.map(d => ({ id: d.id, ...d.data() } as AppUser));
  const nameOf = (id: string) => users.find(u => u.id === id)?.email || id;
  const names = (ids: string[]) => ids.map(nameOf).join(', ') || '—';
  let changes = 0;

  const companies = (await db.collection('companies').get()).docs
    .map(d => ({ ref: d.ref, data: d.data() as ManagedCompany & { _deleted?: boolean } }))
    .filter(c => !c.data._deleted);
  for (const c of companies) {
    const visible = computeCompanyVisibleUserIds(c.data, users);
    const shared = c.data.sharedWithCollaboratorIds || [];
    if (same(visible, c.data.visibleToUserIds) && shared.length === 0) continue;
    changes++;
    console.log(`Azienda ${c.data.companyName}: accesso ${names(c.data.visibleToUserIds || [])} → ${names(visible)}${shared.length ? ` (tolta la condivisione con ${names(shared)})` : ''}`);
    if (apply) await c.ref.update({ visibleToUserIds: visible, sharedWithCollaboratorIds: [] });
  }

  const companyOf = (vat?: string) => companies.find(c => normVat(c.data.vatNumber) === normVat(vat) || normVat(c.data.applicant?.vatNumber) === normVat(vat))?.data;
  const phasesByProject = new Map<string, CompanyDocumentChecklist[]>();
  for (const d of (await db.collection('checklists').get()).docs) {
    const chk = d.data() as CompanyDocumentChecklist & { _deleted?: boolean };
    if (chk._deleted) continue;
    const company = companyOf(chk.companyVat);
    const consultants = company ? companyConsultantIds(company) : (chk.companyConsultantIds || []);
    const updated = { ...chk, companyConsultantIds: consultants };
    const visible = computeChecklistVisibleUserIds(updated, users);
    if (chk.projectId) phasesByProject.set(chk.projectId, [...(phasesByProject.get(chk.projectId) || []), updated]);
    if (same(visible, chk.visibleToUserIds) && same(consultants, chk.companyConsultantIds)) continue;
    changes++;
    console.log(`Fase "${chk.name}" (${chk.companyName}): accesso ${names(chk.visibleToUserIds || [])} → ${names(visible)}${company ? '' : ' (azienda non trovata: consulenti invariati)'}`);
    if (apply) await d.ref.update({ companyConsultantIds: consultants, visibleToUserIds: visible });
  }

  for (const d of (await db.collection('projects').get()).docs) {
    const p = d.data() as { title: string; companyName: string; visibleToUserIds?: string[]; _deleted?: boolean };
    if (p._deleted) continue;
    const phases = phasesByProject.get(d.id) || [];
    const visible = Array.from(new Set(phases.flatMap(ph => [...(ph.assignedCollaboratorIds || []), ...(ph.companyConsultantIds || [])]).filter(Boolean)));
    if (same(visible, p.visibleToUserIds)) continue;
    changes++;
    console.log(`Progetto "${p.title}" (${p.companyName}): accesso ${names(p.visibleToUserIds || [])} → ${names(visible)}`);
    if (apply) await d.ref.update({ visibleToUserIds: visible });
  }

  console.log(`\nDocumenti da aggiornare: ${changes}`);
  console.log(apply ? 'Modifiche scritte su Firestore.' : 'Simulazione: nessuna modifica scritta. Rilancia con --apply per applicarle.');
}

main().catch(err => { console.error(err); process.exit(1); });
