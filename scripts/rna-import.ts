/**
 * Ricostruisce l'indice De Minimis su Firebase Storage dagli Open Data del Registro Nazionale Aiuti
 * (vedi src/utils/rnaOpenData.ts). Lo fa anche il server da solo; lo script serve per lanciarlo dal PC.
 *
 *   npm run rna-import             # solo se qualche file Open Data è cambiato
 *   npm run rna-import -- --force  # comunque
 */
import dotenv from 'dotenv';
import { initializeApp, cert } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';
import { coverageOf, rebuildRnaIndex, rnaIndexBucketName, RnaBucket } from '../src/utils/rnaOpenData';

dotenv.config();

(async () => {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) throw new Error('Credenziali mancanti: FIREBASE_SERVICE_ACCOUNT_KEY nel file .env.');
  const bucketName = rnaIndexBucketName();
  const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  const app = initializeApp({ credential: cert(creds), projectId: creds.project_id });
  const bucket = getStorage(app).bucket(bucketName) as unknown as RnaBucket;
  const log = (msg: string) => console.log(`${new Date().toLocaleTimeString('it-IT')} ${msg}`);
  const { rebuilt, manifest } = await rebuildRnaIndex(bucket, { force: process.argv.includes('--force'), log });
  const coverage = coverageOf(manifest);
  log(rebuilt ? 'Indice ricostruito.' : 'Indice invariato.');
  log(coverage.complete ? 'Copertura completa: il calcolo De Minimis è disponibile.' : `Mancano ancora ${coverage.missing.length} mesi: ${coverage.missing.join(', ')}`);
})().catch(err => { console.error(err); process.exit(1); });
