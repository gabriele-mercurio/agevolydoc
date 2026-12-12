/**
 * Recupera i campi scritti per errore con un punto nel NOME (es. "simestAnalyses.<id>") da
 * setDoc/set con merge: il valore va nel percorso annidato (simestAnalyses[<id>]) e il campo piatto
 * si cancella. Controlla tutte le collezioni di primo livello e le loro sottocollezioni.
 *
 *   npx tsx scripts/fix-dotted-fields.ts            # solo elenco (nessuna scrittura)
 *   npx tsx scripts/fix-dotted-fields.ts --apply    # applica
 *   npx tsx scripts/fix-dotted-fields.ts --test     # prova su un documento dedicato (_test_dotted/...), poi lo elimina
 */
import dotenv from 'dotenv';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldPath, FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';

dotenv.config();
const APPLY = process.argv.includes('--apply');
const TEST = process.argv.includes('--test');

// Prefissi delle chiavi puntate che il codice scriveva con setDoc+merge (corretti con updateDoc/update).
const PREFIXES = ['simestAnalyses.', 'simestMeasureLocks.'];

function initDb(): Firestore {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) throw new Error('Credenziali mancanti: FIREBASE_SERVICE_ACCOUNT_KEY nel file .env.');
  const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  const app = initializeApp({ credential: cert(creds), projectId: creds.project_id });
  const dbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

const short = (v: unknown) => { const s = JSON.stringify(v); return s.length > 120 ? s.slice(0, 120) + '…' : s; };

/**
 * Sposta ogni campo piatto "a.b" in a[b]. Il nuovo percorso è una stringa puntata (interpretata
 * come percorso); il vecchio campo si cancella con un FieldPath di UN solo segmento letterale, nella
 * firma a coppie di update(): mai come chiave dello stesso oggetto, dove le due assegnazioni sulla
 * stessa stringa si annullerebbero. Se il percorso annidato ha già un valore, non lo sovrascrive.
 */
async function migrateDoc(ref: DocumentReference, data: Record<string, any>, flatKeys: string[]): Promise<string[]> {
  const notes: string[] = [];
  const args: any[] = [];
  for (const key of flatKeys) {
    const [parent, ...rest] = key.split('.');
    const child = rest.join('.');
    const existing = data[parent]?.[child];
    if (existing !== undefined) {
      notes.push(`  ${key}: ${parent}[${child}] esiste già (${short(existing)}): tengo quello, tolgo solo il campo piatto`);
    } else {
      notes.push(`  ${key} → ${parent}[${child}] = ${short(data[key])}`);
      args.push(new FieldPath(parent, child), data[key]);
    }
    args.push(new FieldPath(key), FieldValue.delete());
  }
  if (APPLY || TEST) await (ref.update as any)(...args);
  return notes;
}

const scanned = new Map<string, number>();
async function scanCollection(db: Firestore, path: string, found: Array<{ ref: DocumentReference; keys: string[] }>) {
  const snap = await db.collection(path).get();
  const group = path.split('/').map((part, i) => (i % 2 === 1 ? '*' : part)).join('/');
  scanned.set(group, (scanned.get(group) || 0) + snap.size);
  for (const d of snap.docs) {
    const keys = Object.keys(d.data()).filter(k => k.includes('.'));
    if (keys.length) found.push({ ref: d.ref, keys });
    for (const sub of await d.ref.listCollections()) await scanCollection(db, sub.path, found);
  }
}

async function runTest(db: Firestore) {
  const ref = db.collection('_test_dotted').doc('prova');
  // Riproduce il bug: set con merge e chiave puntata crea un campo piatto.
  await ref.set({ simestAnalyses: { gia: { v: 0 } } });
  await ref.set({ ['simestAnalyses.nuova']: { v: 1 }, ['simestAnalyses.gia']: { v: 9 } }, { merge: true });
  const before = (await ref.get()).data()!;
  console.log('Prima :', JSON.stringify(before));
  const keys = Object.keys(before).filter(k => k.includes('.'));
  (await migrateDoc(ref, before, keys)).forEach(n => console.log(n));
  const after = (await ref.get()).data()!;
  console.log('Dopo  :', JSON.stringify(after));
  const ok = after.simestAnalyses?.nuova?.v === 1 && after.simestAnalyses?.gia?.v === 0 && !Object.keys(after).some(k => k.includes('.'));
  console.log(ok ? 'PROVA RIUSCITA' : 'PROVA FALLITA');
  await ref.delete();
  if (!ok) process.exit(1);
}

(async () => {
  const db = initDb();
  if (TEST) return runTest(db);

  const found: Array<{ ref: DocumentReference; keys: string[] }> = [];
  for (const col of await db.listCollections()) await scanCollection(db, col.id, found);
  console.log('Documenti controllati: ' + Array.from(scanned).map(([c, n]) => `${c} ${n}`).join(', '));

  if (found.length === 0) {
    console.log('Nessun campo con il punto nel nome: niente da recuperare.');
    return;
  }
  for (const { ref, keys } of found) {
    const data = (await ref.get()).data()!;
    const known = keys.filter(k => PREFIXES.some(p => k.startsWith(p)));
    const other = keys.filter(k => !known.includes(k));
    console.log(`${ref.path} (${data.companyName || data.name || ''})`);
    if (known.length) (await migrateDoc(ref, data, known)).forEach(n => console.log(n));
    other.forEach(k => console.log(`  ${k}: prefisso non previsto, lasciato com'è`));
  }
  console.log(APPLY ? '\nApplicato.' : '\nSimulazione: nessuna scrittura. Per applicare: --apply');
})().catch(err => { console.error(err); process.exit(1); });
