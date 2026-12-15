/**
 * Attivazione massiva degli add-on (es. per gli utenti già presenti quando si passa al modello a canone).
 *
 * Di default NON scrive nulla: elenca i consulenti e i loro add-on. Con --apply attiva gli add-on indicati.
 *
 * Uso (da questa cartella):
 *   GOOGLE_APPLICATION_CREDENTIALS="C:/percorso/chiave-service-account.json" npx tsx scripts/grant-addons.ts
 *   ... --apply --addons=all --months=12                       tutti gli add-on a tutti i consulenti (solo quelli mancanti/scaduti)
 *   ... --apply --addons=analisi_aziendale,simulazione_simest --months=6 --email=studio@esempio.it
 *
 * Sicurezza: rifiuta di girare se il progetto della chiave non è "agevolydoc" (il progetto dedicato a questa versione);
 * per un altro progetto serve --allow-project=<id> esplicito.
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import appletConfig from '../firebase-applet-config.json';
import { ADDON_IDS, buildGrant, isGrantActive } from '../src/utils/addons';
import type { AddonId } from '../src/types';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

async function main() {
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyPath || !fs.existsSync(keyPath)) {
    console.error('Imposta GOOGLE_APPLICATION_CREDENTIALS sul percorso del file JSON del service account.');
    process.exit(1);
  }
  const sa = JSON.parse(fs.readFileSync(keyPath, 'utf-8'));
  const allowed = opt('allow-project') || 'agevolydoc';
  if (sa.project_id !== allowed) {
    console.error(`Rifiuto di procedere: la chiave è del progetto "${sa.project_id}", atteso "${allowed}".`);
    process.exit(1);
  }
  const app = initializeApp({ credential: cert(sa), projectId: sa.project_id });
  const db = getFirestore(app, (appletConfig as any).firestoreDatabaseId || '(default)');

  const wanted: AddonId[] = (opt('addons') || '') === 'all' ? ADDON_IDS : ((opt('addons') || '').split(',').filter(Boolean) as AddonId[]);
  const bad = wanted.filter(a => !ADDON_IDS.includes(a));
  if (bad.length) { console.error('Add-on sconosciuti:', bad.join(', ')); process.exit(1); }
  const months = Number(opt('months') || 12);
  const onlyEmail = (opt('email') || '').toLowerCase();
  const apply = flag('apply');

  const snap = await db.collection('users').where('role', '==', 'consulente').get();
  const now = new Date();
  let changed = 0;
  for (const d of snap.docs) {
    const u: any = d.data();
    if (onlyEmail && String(u.email || '').toLowerCase() !== onlyEmail) continue;
    const current: Record<string, any> = u.addons || {};
    const summary = ADDON_IDS.map(id => `${id}:${isGrantActive(current[id], now) ? 'attivo fino ' + String(current[id].activeUntil).slice(0, 10) : current[id] ? 'scaduto' : '-'}`).join('  ');
    console.log(`${u.name} <${u.email}> (${d.id})\n   ${summary}`);
    if (!apply || wanted.length === 0) continue;
    const next = { ...current };
    for (const id of wanted) {
      if (isGrantActive(current[id], now)) continue; // già attivo: non si tocca
      next[id] = buildGrant({ months, from: now, grantedBy: 'script-grant-addons', source: 'admin', note: 'Attivazione massiva' });
    }
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      await d.ref.set({ addons: next }, { mergeFields: ['addons'] });
      changed++;
      console.log('   → add-on attivati');
    }
  }
  console.log(apply ? `\nFatto: ${changed} consulenti aggiornati.` : '\n(Anteprima: nessuna scrittura. Aggiungi --apply --addons=all [--months=12] per attivare.)');
}
main().catch(e => { console.error('ERRORE', e.message); process.exit(1); });
