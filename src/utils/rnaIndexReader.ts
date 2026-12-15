// Lettura dell'indice degli aiuti De Minimis costruito da EdiGest dagli Open Data del Registro
// Nazionale Aiuti (solo lato server).
//
// La consultazione "Trasparenza" di rna.gov.it si è spostata su incentivitalia.gov.it ed è protetta
// da reCAPTCHA: non si interroga più per P.IVA. EdiGest scarica ogni settimana gli Open Data
// (un file per mese di concessione, i mesi grandi divisi in parti), tiene le sole componenti de
// minimis degli ultimi 40 mesi e pubblica l'indice nel bucket Google Cloud dedicato
// RNA_INDEX_BUCKET (default edigest-rna-opendata, progetto edigest-988a9):
//   rna-index/manifest.json            { build, builtAt, months: [...] } (mesi coperti)
//   rna-index/<build>/<00..ff>.json.gz { <cf>: { name, region, aids: [...] } } (256 gruppi di CF)
// AgevolyApp lo legge soltanto: il suo service account ha "Storage Object Viewer" su quel bucket.
// Il formato deve restare allineato a src/utils/rnaOpenData.ts di EdiGest.
import zlib from 'zlib';
import { createHash } from 'crypto';

export const RNA_INDEX_PREFIX = 'rna-index';
export const DEFAULT_RNA_INDEX_BUCKET = 'edigest-rna-opendata';
export const rnaIndexBucketName = () => (process.env.RNA_INDEX_BUCKET || DEFAULT_RNA_INDEX_BUCKET).trim();
/** Mesi che devono esserci perché un calcolo sia affidabile (3 anni pieni prima del mese in corso). */
export const RNA_REQUIRED_MONTHS = 37;

export interface RnaIndexedAid {
  cor: string;
  car: string;
  date: string;          // aaaa-mm-gg (data di concessione)
  grantor: string;       // soggetto concedente, com'è nel registro
  measure: string;       // titolo della misura
  project: string;       // titolo del progetto
  regulations: string[]; // codici dei regolamenti de minimis delle componenti (es. CE2831/23)
  general: boolean;      // de minimis "generale" (Reg. 1407/2013 o 2831/2023)
  esl: number;           // elemento di aiuto delle componenti de minimis
  nominal: number;       // importo nominale delle componenti de minimis
}

export interface RnaManifestMonth { month: string; published: boolean; aids: number; beneficiaries: number; parts?: Array<{ name: string; lastModified?: string }> }
// hasNames: l'indice contiene anche la ricerca per denominazione (rna-index/<build>/names/<00..ff>.json.gz).
export interface RnaManifest { build: string; builtAt: string; months: RnaManifestMonth[]; hasNames?: boolean }
export interface RnaCoverage { complete: boolean; missing: string[]; tolerated: string[]; months: RnaManifestMonth[]; lastImportAt?: string; dataUpdatedAt?: string }

/**
 * Data dell'ultima esportazione degli Open Data sul portale del RNA per il mese più recente, ricavata
 * dalla data di modifica dei suoi file: gli aiuti registrati o concessi dopo questa data non possono
 * esserci. Se il manifest non riporta le date dei file, si usa la data di costruzione dell'indice.
 */
export function rnaDataUpdatedAt(manifest: RnaManifest | null): string | undefined {
  if (!manifest) return undefined;
  // Conta il file del mese PIÙ RECENTE pubblicato: il portale rigenera a rotazione anche i mesi vecchi
  // (date più recenti), ma gli aiuti nuovi stanno nel file dell'ultimo mese, che può essere fermo da
  // settimane. Prendere la data massima di tutti i file sovrastimerebbe l'aggiornamento.
  const newest = (manifest.months || [])
    .filter(m => m.published && (m.parts || []).some(p => p.lastModified))
    .sort((a, b) => b.month.localeCompare(a.month))[0];
  let latest = 0;
  for (const part of newest?.parts || []) {
    const t = part.lastModified ? Date.parse(part.lastModified) : NaN;
    if (!isNaN(t) && t > latest) latest = t;
  }
  if (latest > 0) return new Date(latest).toISOString();
  return manifest.builtAt || undefined;
}

/**
 * Mesi che il RNA non pubblica (errore d'integrità dei dati trasmessi) e che si accettano mancanti, con
 * avviso esplicito. L'eccezione vale solo finché il mese manca davvero: appena risulta pubblicato torna
 * tutto alla normalità. Sovrascrivibile con RNA_ALLOWED_MISSING_MONTHS (es. "2025_11,2025_12"; vuoto = nessuna).
 */
export const DEFAULT_RNA_ALLOWED_MISSING_MONTHS = ['2025_11'];
export const rnaAllowedMissingMonths = (): string[] =>
  process.env.RNA_ALLOWED_MISSING_MONTHS === undefined
    ? DEFAULT_RNA_ALLOWED_MISSING_MONTHS
    : process.env.RNA_ALLOWED_MISSING_MONTHS.split(',').map(m => m.trim()).filter(Boolean);

export function resetRnaManifestCache() { manifestCache = null; shardCache.clear(); namesCache.clear(); }

/** Il minimo che serve del bucket (firebase-admin / @google-cloud/storage). */
export interface RnaBucket {
  file(path: string): { download(): Promise<[Buffer]>; exists(): Promise<[boolean]> };
}

interface ShardEntry { name: string; region: string; aids: RnaIndexedAid[] }

export function recentMonths(now: Date, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}_${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/** Gruppo (0-255) di un codice fiscale: decide in quale file dell'indice sta. */
export const rnaShardOf = (cf: string) => createHash('sha1').update(cf).digest('hex').slice(0, 2);

let manifestCache: { at: number; value: RnaManifest | null } | null = null;
const shardCache = new Map<string, { at: number; value: Record<string, ShardEntry> }>();

export async function readRnaManifest(bucket: RnaBucket): Promise<RnaManifest | null> {
  if (manifestCache && Date.now() - manifestCache.at < 5 * 60 * 1000) return manifestCache.value;
  const file = bucket.file(`${RNA_INDEX_PREFIX}/manifest.json`);
  const [exists] = await file.exists();
  const value = exists ? (JSON.parse((await file.download())[0].toString('utf8')) as RnaManifest) : null;
  manifestCache = { at: Date.now(), value };
  return value;
}

/** Mesi necessari: i 36 precedenti al mese in corso (il mese in corso è facoltativo). */
export async function rnaCoverage(bucket: RnaBucket, now = new Date()): Promise<RnaCoverage> {
  const manifest = await readRnaManifest(bucket);
  const months = manifest?.months || [];
  const have = new Set(months.filter(m => m.published).map(m => m.month));
  const allowed = new Set(rnaAllowedMissingMonths());
  const allMissing = recentMonths(now, RNA_REQUIRED_MONTHS).slice(1).filter(m => !have.has(m));
  const missing = allMissing.filter(m => !allowed.has(m));
  const tolerated = allMissing.filter(m => allowed.has(m));
  const dataUpdatedAt = rnaDataUpdatedAt(manifest);
  return { complete: missing.length === 0, missing, tolerated, months, ...(manifest?.builtAt ? { lastImportAt: manifest.builtAt } : {}), ...(dataUpdatedAt ? { dataUpdatedAt } : {}) };
}

/** Aiuti de minimis indicizzati per un codice fiscale / P.IVA. */
export async function lookupRnaAids(bucket: RnaBucket, cf: string): Promise<{ name: string; region: string; aids: RnaIndexedAid[] }> {
  const manifest = await readRnaManifest(bucket);
  if (!manifest) return { name: '', region: '', aids: [] };
  const key = `${RNA_INDEX_PREFIX}/${manifest.build}/${rnaShardOf(cf)}.json.gz`;
  let cached = shardCache.get(key);
  if (!cached || Date.now() - cached.at > 60 * 60 * 1000) {
    const [buf] = await bucket.file(key).download();
    cached = { at: Date.now(), value: JSON.parse(zlib.gunzipSync(buf).toString('utf8')) };
    shardCache.set(key, cached);
    while (shardCache.size > 24) shardCache.delete(shardCache.keys().next().value as string);
  }
  const entry = cached.value[cf];
  const aids = [...(entry?.aids || [])].sort((a, b) => b.date.localeCompare(a.date));
  return { name: entry?.name || '', region: entry?.region || '', aids };
}

// ---------------------------------------------------------------------------------------------
// Ricerca per denominazione. Gli Open Data registrano gli aiuti solo sul codice fiscale, che per
// alcune società è diverso dalla P.IVA: chi ha lo stesso nome è un candidato da far confermare
// all'utente, mai da usare d'ufficio. normalizeRnaName deve restare identica a quella di EdiGest
// (src/utils/rnaOpenData.ts), che costruisce i file dei nomi.
// ---------------------------------------------------------------------------------------------
const LEGAL_FORM_TOKENS = new Set([
  'SRL', 'SRLS', 'SPA', 'SNC', 'SAS', 'SAPA', 'SCARL', 'SCRL', 'SCPA', 'SC', 'SS', 'SCA', 'ARL', 'SOC', 'SOCIETA',
  'COOP', 'COOPERATIVA', 'RESPONSABILITA', 'LIMITATA', 'SEMPLIFICATA', 'AZIONI', 'PER', 'IN', 'NOME', 'COLLETTIVO',
  'ACCOMANDITA', 'SEMPLICE', 'UNIPERSONALE', 'CONSORTILE', 'A', 'E', 'DI', 'R', 'L', 'ONLUS', 'IMPRESA', 'SOCIALE',
]);

/** Denominazione ridotta per il confronto: maiuscole, senza accenti, punteggiatura e forma giuridica. */
export function normalizeRnaName(name: string): string {
  const tokens = String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/&/g, ' E ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const merged: string[] = [];
  let run = '';
  const flush = () => {
    let cut = run.length;
    for (let i = 0; i < run.length - 1; i++) {
      if (LEGAL_FORM_TOKENS.has(run.slice(i))) { cut = i; break; }
    }
    merged.push(...run.slice(0, cut).split(''));
    if (cut < run.length) merged.push(run.slice(cut));
    run = '';
  };
  for (const t of tokens) {
    if (/^[A-Z]$/.test(t)) { run += t; continue; }
    if (run) flush();
    merged.push(t);
  }
  if (run) flush();
  return merged.filter(t => !LEGAL_FORM_TOKENS.has(t)).join(' ');
}

interface NameEntry { cf: string; name: string; region: string }
const namesCache = new Map<string, { at: number; value: Record<string, NameEntry[]> }>();

/** Beneficiari RNA con la stessa denominazione (normalizzata), con il numero di aiuti de minimis. */
export async function lookupRnaByName(bucket: RnaBucket, name: string): Promise<Array<NameEntry & { aids: number }>> {
  const norm = normalizeRnaName(name);
  if (norm.length < 3) return [];
  const manifest = await readRnaManifest(bucket);
  if (!manifest?.hasNames) return [];
  const key = `${RNA_INDEX_PREFIX}/${manifest.build}/names/${rnaShardOf(norm)}.json.gz`;
  let cached = namesCache.get(key);
  if (!cached || Date.now() - cached.at > 60 * 60 * 1000) {
    const [buf] = await bucket.file(key).download();
    cached = { at: Date.now(), value: JSON.parse(zlib.gunzipSync(buf).toString('utf8')) };
    namesCache.set(key, cached);
    while (namesCache.size > 24) namesCache.delete(namesCache.keys().next().value as string);
  }
  const matches = cached.value[norm] || [];
  return Promise.all(matches.slice(0, 10).map(async m => ({ ...m, aids: (await lookupRnaAids(bucket, m.cf)).aids.length })));
}
