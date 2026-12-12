/**
 * Crea (o promuove) un amministratore di AgevolyDoc.
 *
 *   npm run create-admin -- email@dominio.it "Nome Cognome"
 *   npm run create-admin -- email@dominio.it "Nome Cognome" --password
 *
 * Serve per il primo accesso: dall'app gli utenti li crea solo un amministratore, quindi il primo
 * va creato da qui, con le credenziali del service account (le stesse del server, da .env).
 * Se l'account esiste già gli assegna il ruolo admin; altrimenti lo crea. Poi stampa il link per
 * impostare la password oppure, con --password, imposta e stampa una password provvisoria da
 * cambiare al primo accesso (utile se il link non funziona o l'email non arriva).
 */
import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { parseServiceAccountKey } from '../src/utils/serviceAccount';

dotenv.config();

function initAdmin() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    const creds = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
    return initializeApp({ credential: cert(creds), projectId: creds.project_id });
  }
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return initializeApp({
      credential: cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
  }
  throw new Error('Credenziali mancanti: imposta FIREBASE_SERVICE_ACCOUNT_KEY nel file .env.');
}

async function main() {
  const args = process.argv.slice(2);
  const withPassword = args.includes('--password');
  const [rawEmail = '', rawName = ''] = args.filter(a => a !== '--password');
  const email = rawEmail.trim().toLowerCase();
  const name = rawName.trim() || email.split('@')[0];
  if (!email.includes('@')) {
    console.error('Uso: npm run create-admin -- email@dominio.it "Nome Cognome"');
    process.exit(1);
  }

  const app = initAdmin();
  const auth = getAuth(app);
  const dbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  const db = dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);

  let user;
  try {
    user = await auth.getUserByEmail(email);
    console.log(`Account esistente trovato: ${email}`);
  } catch (e: any) {
    if (e?.code !== 'auth/user-not-found') throw e;
    user = await auth.createUser({ email, displayName: name });
    console.log(`Account creato: ${email}`);
  }

  const now = new Date().toISOString();
  await db.collection('users').doc(user.uid).set({
    id: user.uid,
    email,
    name,
    role: 'admin',
    status: 'attivo',
    createdAt: now,
    updatedAt: now,
  }, { merge: true });
  console.log('Ruolo amministratore assegnato.');

  if (withPassword) {
    const password = randomBytes(12).toString('base64url');
    await auth.updateUser(user.uid, { password });
    console.log(`\nPassword provvisoria: ${password}\nAccedi e cambiala subito da "Modifica dati personali".\n`);
    return;
  }

  const link = await auth.generatePasswordResetLink(email);
  console.log('\nImposta la password da questo link:\n' + link + '\n');
}

main().catch(err => {
  console.error('Errore:', err?.message || err);
  process.exit(1);
});
