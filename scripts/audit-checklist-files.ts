/**
 * Diagnostica READ-ONLY: nessuna scrittura. Conta, in tutte le check-list (collezione
 * `checklists`) e nei masterDocuments delle aziende (collezione `companies`), i file allegati
 * (uploadedFile, signedFile, draftFile / file) per categoria:
 *   - storage: ha un campo url che punta a Firebase Storage (contenuto vero, riferimento)
 *   - embedded: ha un dataUrl che inizia con "data:" (contenuto vero, incorporato nel documento)
 *   - blob_lost: ha un dataUrl che inizia con "blob:" (riferimento locale al browser di chi l'ha
 *     caricato — il contenuto reale non è mai stato salvato, e non è più recuperabile)
 *   - empty: il record del file esiste (nome, dimensione...) ma non ha né url né dataUrl
 *     utilizzabile (probabile "file segnaposto" creato senza che nessun file fosse stato scelto)
 *
 * Stampa il riepilogo per tipo e l'elenco di azienda/check-list/documento per ogni file perso
 * (blob_lost o empty), senza mai stampare il contenuto dei file.
 *
 * Uso: GOOGLE_APPLICATION_CREDENTIALS="..." npx tsx scripts/audit-checklist-files.ts
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import appletConfig from '../firebase-applet-config.json';
import fs from 'fs';

type Category = 'storage' | 'embedded' | 'blob_lost' | 'empty';

function classify(file: any): Category {
  if (!file) return 'empty';
  if (typeof file.url === 'string' && file.url.startsWith('https://firebasestorage.googleapis.com/')) return 'storage';
  if (typeof file.dataUrl === 'string' && file.dataUrl.startsWith('data:')) return 'embedded';
  if (typeof file.dataUrl === 'string' && file.dataUrl.startsWith('blob:')) return 'blob_lost';
  return 'empty';
}

async function main() {
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyPath || !fs.existsSync(keyPath)) {
    console.error('Imposta GOOGLE_APPLICATION_CREDENTIALS sul percorso del file JSON del service account.');
    process.exit(1);
  }
  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf-8'));
  const app = initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || appletConfig.projectId });
  const dbId = appletConfig.firestoreDatabaseId;
  const db = dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);

  const counts: Record<Category, number> = { storage: 0, embedded: 0, blob_lost: 0, empty: 0 };
  const lost: { source: string; company: string; checklist?: string; docTitle: string; fileKind: string; category: Category }[] = [];

  console.log('Leggo la collezione checklists...');
  const checklistsSnap = await db.collection('checklists').get();
  console.log(`  -> ${checklistsSnap.size} check-list.`);

  for (const doc of checklistsSnap.docs) {
    const chk: any = doc.data();
    if (chk._deleted) continue;
    const items = Array.isArray(chk.items) ? chk.items : [];
    for (const item of items) {
      for (const kind of ['uploadedFile', 'signedFile', 'draftFile'] as const) {
        const file = item?.[kind];
        if (!file) continue; // nessun file allegato per questo slot: non è un caso "perso", è vuoto per scelta
        const cat = classify(file);
        counts[cat]++;
        if (cat === 'blob_lost' || cat === 'empty') {
          lost.push({
            source: 'checklists',
            company: chk.companyName || chk.companyVat || '(sconosciuta)',
            checklist: chk.name || doc.id,
            docTitle: item.title || item.id || '(senza titolo)',
            fileKind: kind,
            category: cat,
          });
        }
      }
    }
  }

  console.log('Leggo la collezione companies (masterDocuments)...');
  const companiesSnap = await db.collection('companies').get();
  console.log(`  -> ${companiesSnap.size} aziende.`);

  for (const doc of companiesSnap.docs) {
    const comp: any = doc.data();
    if (comp._deleted) continue;
    const masterDocs = Array.isArray(comp.masterDocuments) ? comp.masterDocuments : [];
    for (const md of masterDocs) {
      const file = md?.file;
      if (!file) continue;
      const cat = classify(file);
      counts[cat]++;
      if (cat === 'blob_lost' || cat === 'empty') {
        lost.push({
          source: 'companies.masterDocuments',
          company: comp.companyName || comp.vatNumber || doc.id,
          docTitle: md.title || md.documentKey || '(senza titolo)',
          fileKind: 'file',
          category: cat,
        });
      }
    }
  }

  console.log('\n===== RIEPILOGO =====');
  console.log(`Su Storage (url):        ${counts.storage}`);
  console.log(`Incorporati (data:):     ${counts.embedded}`);
  console.log(`PERSI (blob:):           ${counts.blob_lost}`);
  console.log(`Vuoti/segnaposto:        ${counts.empty}`);
  console.log(`Totale file esaminati:   ${counts.storage + counts.embedded + counts.blob_lost + counts.empty}`);

  if (lost.length > 0) {
    console.log('\n===== ELENCO FILE PERSI O VUOTI =====');
    lost.forEach(l => {
      console.log(`[${l.category}] ${l.source} — Azienda: "${l.company}"${l.checklist ? ` — Check-list: "${l.checklist}"` : ''} — Documento: "${l.docTitle}" (${l.fileKind})`);
    });
  }

  process.exit(0);
}

main().catch(err => { console.error('Errore diagnostica:', err); process.exit(1); });
