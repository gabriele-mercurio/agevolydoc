/**
 * One-time migration: backfills the `visibleToUserIds` ACL field onto every existing
 * `companies` and `checklists` document, using the same logic the app now applies on
 * every save (computeCompanyVisibleUserIds / computeChecklistVisibleUserIds).
 *
 * Run this BEFORE publishing the new firestore.rules - the new rules require
 * visibleToUserIds to already be present, otherwise existing documents become
 * unreadable for everyone except admins until re-saved.
 *
 * Uses the Firebase Admin SDK (a service account), which bypasses Firestore security
 * rules entirely - no user login (password or Google) is needed.
 *
 * Setup (one-time):
 *   1. Firebase Console -> Project Settings (gear icon) -> Service Accounts
 *   2. "Generate new private key" -> downloads a JSON file
 *   3. Save it somewhere OUTSIDE the repo, e.g. C:\Users\Gabriele\service-account.json
 *
 * Usage (PowerShell):
 *   $env:GOOGLE_APPLICATION_CREDENTIALS="C:\Users\Gabriele\service-account.json"
 *   npx tsx scripts/migrate-visible-to-user-ids.ts
 *
 * Usage (bash):
 *   GOOGLE_APPLICATION_CREDENTIALS="/c/Users/Gabriele/service-account.json" npx tsx scripts/migrate-visible-to-user-ids.ts
 *
 * Never commit the service account JSON file to git.
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { computeCompanyVisibleUserIds, computeChecklistVisibleUserIds } from '../src/utils/accessControl';
import type { AppUser, ManagedCompany, CompanyDocumentChecklist } from '../src/types';
import appletConfig from '../firebase-applet-config.json';
import fs from 'fs';

const BATCH_LIMIT = 400;

async function main() {
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyPath || !fs.existsSync(keyPath)) {
    console.error('Set GOOGLE_APPLICATION_CREDENTIALS to the path of your downloaded service account JSON file.');
    process.exit(1);
  }
  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf-8'));

  const app = initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.project_id || appletConfig.projectId,
  });

  const dbId = appletConfig.firestoreDatabaseId;
  const db = dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);

  console.log(`Connected as service account to project ${serviceAccount.project_id}, database ${dbId}.`);

  console.log('Fetching all users...');
  const usersSnap = await db.collection('users').get();
  const allUsers: AppUser[] = usersSnap.docs.map(d => d.data() as AppUser);
  console.log(`  -> ${allUsers.length} users loaded.`);

  console.log('Fetching all companies...');
  const companiesSnap = await db.collection('companies').get();
  console.log(`  -> ${companiesSnap.size} companies loaded.`);

  console.log('Fetching all checklists...');
  const checklistsSnap = await db.collection('checklists').get();
  console.log(`  -> ${checklistsSnap.size} checklists loaded.`);

  let batch = db.batch();
  let opsInBatch = 0;
  let totalUpdated = 0;

  const commitIfNeeded = async (force = false) => {
    if (opsInBatch > 0 && (opsInBatch >= BATCH_LIMIT || force)) {
      await batch.commit();
      totalUpdated += opsInBatch;
      console.log(`  Committed batch (${opsInBatch} writes) - total so far: ${totalUpdated}`);
      batch = db.batch();
      opsInBatch = 0;
    }
  };

  console.log('Computing and writing visibleToUserIds for companies...');
  for (const docSnap of companiesSnap.docs) {
    const company = docSnap.data() as ManagedCompany;
    const visibleToUserIds = computeCompanyVisibleUserIds(company, allUsers);
    batch.update(docSnap.ref, { visibleToUserIds });
    opsInBatch++;
    await commitIfNeeded();
  }
  await commitIfNeeded(true);

  console.log('Computing and writing visibleToUserIds for checklists...');
  for (const docSnap of checklistsSnap.docs) {
    const checklist = docSnap.data() as CompanyDocumentChecklist;
    const visibleToUserIds = computeChecklistVisibleUserIds(checklist, allUsers);
    batch.update(docSnap.ref, { visibleToUserIds });
    opsInBatch++;
    await commitIfNeeded();
  }
  await commitIfNeeded(true);

  console.log(`\nMigration complete. Updated ${totalUpdated} documents total.`);
  process.exit(0);
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
