// Indice degli aiuti De Minimis dagli Open Data del Registro Nazionale Aiuti (solo lato server).
//
// La consultazione "Trasparenza" di RNA si è spostata su incentivitalia.gov.it ed è protetta da
// reCAPTCHA: non si interroga più per P.IVA. Gli Open Data pubblicano invece un file per mese di
// concessione (OpenData_Aiuti_aaaa_mm.zip, aggiornati ogni settimana; i mesi con più di 500.000 aiuti sono
// divisi in parti: OpenData_Aiuti_aaaa_mm_002.zip, _003…, vanno lette tutte). Qui li scarichiamo, teniamo
// solo gli aiuti con un regolamento de minimis e li salviamo su Firebase Storage come indice:
//   rna-index/manifest.json            { build, builtAt, months: [...] } (mesi coperti)
//   rna-index/<build>/<00..ff>.json.gz { <cf>: { name, region, aids: [...] } } (256 gruppi di CF)
// La ricerca per P.IVA (lookupRnaAids) scarica un solo file; rnaCoverage dice se i mesi necessari
// ci sono tutti. L'indice si ricostruisce solo se qualche file Open Data è cambiato.
//   Collaudo del parser: npm run check:rna
import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import zlib from 'zlib';
import axios from 'axios';
import { pipeline } from 'stream/promises';
import { createHash } from 'crypto';
import type { Readable } from 'stream';

export const RNA_OPEN_DATA_BASE = 'https://www.incentivitalia.gov.it/open-data/aiuti';
/** Cartella dell'indice dentro il bucket. */
export const RNA_INDEX_PREFIX = 'rna-index';
/**
 * Bucket dedicato all'indice (contiene solo questi dati pubblici): lo legge anche AgevolyApp, con
 * il permesso "Storage Object Viewer" su questo solo bucket, senza accesso ai file di EdiGest.
 */
export const DEFAULT_RNA_INDEX_BUCKET = 'edigest-rna-opendata';
export const rnaIndexBucketName = () => (process.env.RNA_INDEX_BUCKET || DEFAULT_RNA_INDEX_BUCKET).trim();
/** Mesi tenuti nell'indice: i 3 anni mobili del De Minimis più un margine. */
export const RNA_INDEX_MONTHS = 40;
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

export interface ParsedRnaAid extends RnaIndexedAid {
  cf: string;
  name: string;
  region: string;
}

const tag = (block: string, name: string): string => {
  const m = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? unescapeXml(m[1].trim()) : '';
};

export function unescapeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
}

const num = (s: string) => {
  const n = Number(String(s || '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

const isDeMinimisRegulation = (code: string, description: string) => /de\s*minimis/i.test(description) ||
  /^CE(1407|1408|717|2831|2832|3118)\//i.test(code) || /^CE360\/12/i.test(code);
const isGeneralDeMinimis = (code: string) => /^CE(1407\/13|2831\/23)/i.test(code);

/**
 * Un blocco <AIUTO>…</AIUTO>: restituisce l'aiuto se almeno una componente è de minimis, con
 * elemento di aiuto e importo nominale delle sole componenti de minimis; altrimenti null.
 */
export function parseAiutoBlock(block: string): ParsedRnaAid | null {
  const components = block.match(/<COMPONENTE_AIUTO>[\s\S]*?<\/COMPONENTE_AIUTO>/g) || [];
  const regulations: string[] = [];
  let esl = 0;
  let nominal = 0;
  let general = false;
  for (const c of components) {
    const code = tag(c, 'COD_REGOLAMENTO');
    if (!isDeMinimisRegulation(code, tag(c, 'DES_REGOLAMENTO'))) continue;
    if (!regulations.includes(code)) regulations.push(code);
    if (isGeneralDeMinimis(code)) general = true;
    for (const s of c.match(/<STRUMENTO_AIUTO>[\s\S]*?<\/STRUMENTO_AIUTO>/g) || []) {
      esl += num(tag(s, 'ELEMENTO_DI_AIUTO'));
      nominal += num(tag(s, 'IMPORTO_NOMINALE'));
    }
  }
  if (regulations.length === 0) return null;
  const cf = tag(block, 'CODICE_FISCALE_BENEFICIARIO').toUpperCase().replace(/\s+/g, '');
  if (!cf) return null;
  return {
    cf,
    name: tag(block, 'DENOMINAZIONE_BENEFICIARIO').replace(/\s+\.?$/, '').replace(/\s{2,}/g, ' ').trim(),
    region: tag(block, 'REGIONE_BENEFICIARIO'),
    cor: tag(block, 'COR'),
    car: tag(block, 'CAR'),
    date: tag(block, 'DATA_CONCESSIONE').slice(0, 10),
    grantor: tag(block, 'SOGGETTO_CONCEDENTE'),
    measure: tag(block, 'TITOLO_MISURA'),
    project: tag(block, 'TITOLO_PROGETTO'),
    regulations,
    general,
    esl: Math.round(esl * 100) / 100,
    nominal: Math.round(nominal * 100) / 100,
  };
}

/** Legge un XML Open Data riga per riga e passa ogni aiuto de minimis a onAid. */
export async function streamDeMinimisAids(input: Readable, onAid: (aid: ParsedRnaAid) => void): Promise<{ total: number; deMinimis: number }> {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let block: string[] | null = null;
  let total = 0;
  let deMinimis = 0;
  for await (const line of rl) {
    if (block === null) {
      if (line.includes('<AIUTO>')) block = [line];
      continue;
    }
    block.push(line);
    if (line.includes('</AIUTO>')) {
      total++;
      const aid = parseAiutoBlock(block.join('\n'));
      block = null;
      if (aid) {
        deMinimis++;
        onAid(aid);
      }
    }
  }
  return { total, deMinimis };
}

/** Mesi (aaaa_mm) dal più recente al più vecchio, a partire dal mese di `now`. */
export function recentMonths(now: Date, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}_${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Indice su Firebase Storage
// ---------------------------------------------------------------------------------------------

/** Gruppo (0-255) di un codice fiscale: decide in quale file dell'indice sta. */
export function rnaShardOf(cf: string): string {
  return createHash('sha1').update(cf).digest('hex').slice(0, 2);
}

/** Un file Open Data (una parte di un mese), con quanto basta per sapere se è cambiato. */
export interface RnaOpenDataPart {
  name: string; // OpenData_Aiuti_aaaa_mm o OpenData_Aiuti_aaaa_mm_002…
  etag?: string;
  lastModified?: string;
  length?: number;
}

export interface RnaManifestMonth {
  month: string;
  published: boolean;
  parts: RnaOpenDataPart[];
  aids: number;
  beneficiaries: number;
  // Il registro non pubblica più questo mese (prima sì): gli aiuti restano quelli già indicizzati,
  // ripresi dall'indice precedente. Data in cui è successo la prima volta.
  keptSince?: string;
}

/** Nome della parte n (1 = file principale) di un mese. */
export const openDataPartName = (month: string, n: number) =>
  n === 1 ? `OpenData_Aiuti_${month}` : `OpenData_Aiuti_${month}_${String(n).padStart(3, '0')}`;

export interface RnaManifest {
  build: string;
  builtAt: string;
  months: RnaManifestMonth[]; // dal più recente
  // L'indice contiene anche la ricerca per denominazione (rna-index/<build>/names/<00..ff>.json.gz).
  hasNames?: boolean;
}

// Forme giuridiche e parole di contorno tolte dalla denominazione per confrontare i nomi
// ("ROSSI S.R.L." e "Rossi srl" diventano entrambi "ROSSI").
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
  // Lettere singole consecutive: la forma giuridica in coda si riconosce unita ("S R L" -> "SRL",
  // "E C S A S" -> "E C SAS"), le altre lettere restano separate.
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

export interface RnaCoverage {
  complete: boolean;
  missing: string[];          // mesi necessari non presenti nell'indice
  months: RnaManifestMonth[];
  lastImportAt?: string;
}

interface ShardEntry { name: string; region: string; aids: RnaIndexedAid[] }

/** Il minimo che serve del bucket di Firebase Storage (firebase-admin). */
export interface RnaBucket {
  file(path: string): {
    download(): Promise<[Buffer]>;
    save(data: Buffer | string, opts?: any): Promise<void>;
    exists(): Promise<[boolean]>;
  };
  deleteFiles(opts: { prefix: string }): Promise<unknown>;
}

const manifestPath = `${RNA_INDEX_PREFIX}/manifest.json`;
const shardPath = (build: string, shard: string) => `${RNA_INDEX_PREFIX}/${build}/${shard}.json.gz`;
const namesShardPath = (build: string, shard: string) => `${RNA_INDEX_PREFIX}/${build}/names/${shard}.json.gz`;
// Voce della ricerca per denominazione: { <nome normalizzato>: [{ cf, name, region }] }
interface NameEntry { cf: string; name: string; region: string }
const namesCache = new Map<string, { at: number; value: Record<string, NameEntry[]> }>();

let manifestCache: { at: number; value: RnaManifest | null } | null = null;
const shardCache = new Map<string, { at: number; value: Record<string, ShardEntry> }>();

export async function readRnaManifest(bucket: RnaBucket, fresh = false): Promise<RnaManifest | null> {
  if (!fresh && manifestCache && Date.now() - manifestCache.at < 5 * 60 * 1000) return manifestCache.value;
  const file = bucket.file(manifestPath);
  const [exists] = await file.exists();
  const value = exists ? (JSON.parse((await file.download())[0].toString('utf8')) as RnaManifest) : null;
  manifestCache = { at: Date.now(), value };
  return value;
}

/** Mesi necessari: i 36 precedenti al mese in corso (il mese in corso è facoltativo). */
export function coverageOf(manifest: RnaManifest | null, now = new Date()): RnaCoverage {
  const months = manifest?.months || [];
  const have = new Set(months.filter(m => m.published).map(m => m.month));
  const missing = recentMonths(now, RNA_REQUIRED_MONTHS).slice(1).filter(m => !have.has(m));
  return { complete: missing.length === 0, missing, months, ...(manifest?.builtAt ? { lastImportAt: manifest.builtAt } : {}) };
}

export async function rnaCoverage(bucket: RnaBucket, now = new Date()): Promise<RnaCoverage> {
  return coverageOf(await readRnaManifest(bucket), now);
}

/** Aiuti de minimis indicizzati per un codice fiscale / P.IVA. */
export async function lookupRnaAids(bucket: RnaBucket, cf: string): Promise<{ name: string; region: string; aids: RnaIndexedAid[] }> {
  const manifest = await readRnaManifest(bucket);
  if (!manifest) return { name: '', region: '', aids: [] };
  const key = shardPath(manifest.build, rnaShardOf(cf));
  let cached = shardCache.get(key);
  if (!cached || Date.now() - cached.at > 60 * 60 * 1000) {
    const [buf] = await bucket.file(key).download();
    cached = { at: Date.now(), value: JSON.parse(zlib.gunzipSync(buf).toString('utf8')) };
    shardCache.set(key, cached);
    // Pochi file in memoria: i più vecchi escono.
    while (shardCache.size > 24) shardCache.delete(shardCache.keys().next().value as string);
  }
  const entry = cached.value[cf];
  const aids = [...(entry?.aids || [])].sort((a, b) => b.date.localeCompare(a.date));
  return { name: entry?.name || '', region: entry?.region || '', aids };
}

/**
 * Beneficiari RNA con la stessa denominazione (normalizzata): servono a trovare il codice fiscale di
 * una società che lo ha diverso dalla P.IVA, perché gli Open Data registrano gli aiuti solo sul codice
 * fiscale. Sono candidati da far confermare all'utente, mai da usare d'ufficio. Vuoto se l'indice non
 * ha ancora la ricerca per denominazione.
 */
export async function lookupRnaByName(bucket: RnaBucket, name: string): Promise<Array<NameEntry & { aids: number }>> {
  const norm = normalizeRnaName(name);
  if (norm.length < 3) return [];
  const manifest = await readRnaManifest(bucket);
  if (!manifest?.hasNames) return [];
  const key = namesShardPath(manifest.build, rnaShardOf(norm));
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

const UA = { 'User-Agent': 'EdiGest (Open Data RNA)' };

// axios (moduli http di Node) e non fetch: con fetch una connessione chiusa a metà dal sito ha
// fatto cadere l'intero processo con un errore interno non intercettabile.
async function headPart(name: string): Promise<RnaOpenDataPart | null> {
  const res = await withRetry(() => axios.head(`${RNA_OPEN_DATA_BASE}/${name}.zip`, {
    headers: UA, timeout: 30000, validateStatus: st => st === 404 || (st >= 200 && st < 300),
  }));
  if (res.status === 404) return null;
  const h = res.headers as Record<string, string | undefined>;
  return {
    name,
    ...(h.etag ? { etag: String(h.etag) } : {}),
    ...(h['last-modified'] ? { lastModified: String(h['last-modified']) } : {}),
    ...(h['content-length'] ? { length: Number(h['content-length']) } : {}),
  };
}

/** Le parti pubblicate di un mese: la principale e poi _002, _003… finché esistono. */
async function headOpenDataMonth(month: string): Promise<RnaOpenDataPart[]> {
  const parts: RnaOpenDataPart[] = [];
  for (let n = 1; n <= 50; n++) {
    const part = await headPart(openDataPartName(month, n));
    if (!part) break;
    parts.push(part);
  }
  return parts;
}

/** Riprova un'operazione di rete (connessioni cadute, risposte 5xx) con attese crescenti. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < attempts - 1) await new Promise(r => setTimeout(r, 3000 * (i + 1)));
    }
  }
  throw last;
}

async function downloadToFile(url: string, file: string): Promise<void> {
  await withRetry(async () => {
    const res = await axios.get(url, { headers: UA, responseType: 'stream', timeout: 60000, maxRedirects: 5 });
    await pipeline(res.data as Readable, fs.createWriteStream(file));
  });
}

async function openZipEntryStream(file: string): Promise<Readable> {
  const yauzl = await import('yauzl');
  const zip = await new Promise<any>((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (err: any, z: any) => (err ? reject(err) : resolve(z))));
  return new Promise<Readable>((resolve, reject) => {
    zip.on('entry', (entry: any) => {
      if (!/\.xml$/i.test(entry.fileName)) { zip.readEntry(); return; }
      zip.openReadStream(entry, (err: any, stream: Readable) => (err ? reject(err) : resolve(stream)));
    });
    zip.on('end', () => reject(new Error('Nessun file XML nello ZIP.')));
    zip.on('error', reject);
    zip.readEntry();
  });
}

/**
 * Ricostruisce l'indice: scarica gli ultimi RNA_INDEX_MONTHS mesi, tiene gli aiuti de minimis
 * (in file temporanei compressi, uno per gruppo di codici fiscali, così la memoria resta bassa),
 * carica i 256 file su Storage in una nuova cartella e solo alla fine sostituisce il manifest (chi
 * cerca nel frattempo usa ancora l'indice precedente). Se nessun file Open Data è cambiato
 * dall'ultima volta (stessi ETag/data/dimensione) non fa nulla, salvo force.
 */
export async function rebuildRnaIndex(bucket: RnaBucket, opts: { force?: boolean; log?: (msg: string) => void } = {}): Promise<{ rebuilt: boolean; manifest: RnaManifest | null }> {
  const log = opts.log || (() => {});
  const previous = await readRnaManifest(bucket, true);
  const months = recentMonths(new Date(), RNA_INDEX_MONTHS);
  const heads = new Map<string, RnaOpenDataPart[]>();
  for (const m of months) heads.set(m, await headOpenDataMonth(m));
  // Mesi che il registro non pubblica più ma che l'indice precedente conteneva: non si perdono, i loro
  // aiuti si riprendono dall'indice precedente (un buco nella pubblicazione renderebbe il De Minimis
  // incalcolabile per tutti).
  const keptMonths = new Map<string, RnaManifestMonth>();
  for (const m of months) {
    const p = previous?.months.find(x => x.month === m);
    if (heads.get(m)!.length === 0 && p?.published) keptMonths.set(m, p);
  }
  // Un indice senza la ricerca per denominazione si rifà anche se gli Open Data non sono cambiati.
  const unchanged = previous && previous.hasNames && months.every(m => {
    const p = previous.months.find(x => x.month === m);
    if (keptMonths.has(m)) return Boolean(p?.keptSince);
    return p && JSON.stringify(p.parts || []) === JSON.stringify(heads.get(m));
  });
  if (unchanged && !opts.force) {
    log('Nessun file Open Data cambiato dall\'ultimo aggiornamento.');
    return { rebuilt: false, manifest: previous };
  }

  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'edigest_rna_'));
  const writers = new Map<string, { gz: zlib.Gzip; out: fs.WriteStream }>();
  const shardFile = (shard: string) => path.join(tmp, `${shard}.ndjson.gz`);
  const writerFor = (shard: string) => {
    let w = writers.get(shard);
    if (!w) {
      const gz = zlib.createGzip();
      const out = fs.createWriteStream(shardFile(shard));
      gz.pipe(out);
      w = { gz, out };
      writers.set(shard, w);
    }
    return w.gz;
  };
  try {
    // Aiuti dei mesi non più pubblicati, ripresi dall'indice precedente (per data di concessione).
    const keptCounts = new Map<string, { aids: number; cfs: Set<string> }>();
    if (keptMonths.size > 0 && previous) {
      log(`Non più pubblicati dal registro: ${[...keptMonths.keys()].map(m => m.replace('_', '/')).join(', ')}. Ripresi dall'indice precedente.`);
      const prefixes = new Map([...keptMonths.keys()].map(m => [m.replace('_', '-'), m]));
      for (const m of keptMonths.keys()) keptCounts.set(m, { aids: 0, cfs: new Set() });
      for (let i = 0; i < 256; i++) {
        const shard = i.toString(16).padStart(2, '0');
        // Se l'indice precedente non si legge, errore: meglio tenerlo che pubblicarne uno con un buco.
        const [buf] = await withRetry(() => bucket.file(shardPath(previous.build, shard)).download());
        const grouped = JSON.parse(zlib.gunzipSync(buf).toString('utf8')) as Record<string, ShardEntry>;
        for (const [cf, entry] of Object.entries(grouped)) {
          for (const aid of entry.aids) {
            const month = prefixes.get(aid.date.slice(0, 7));
            if (!month) continue;
            writerFor(shard).write(JSON.stringify({ ...aid, cf, name: entry.name, region: entry.region }) + '\n');
            const c = keptCounts.get(month)!;
            c.aids++;
            c.cfs.add(cf);
          }
        }
      }
    }

    const manifestMonths: RnaManifestMonth[] = [];
    for (const month of months) {
      const parts = heads.get(month)!;
      const kept = keptMonths.get(month);
      if (kept) {
        const c = keptCounts.get(month)!;
        manifestMonths.push({ ...kept, aids: c.aids, beneficiaries: c.cfs.size, keptSince: kept.keptSince || new Date().toISOString() });
        log(`${month.replace('_', '/')}: non più pubblicato, ${c.aids} aiuti de minimis ripresi dall'indice precedente`);
        continue;
      }
      if (parts.length === 0) {
        manifestMonths.push({ month, published: false, parts: [], aids: 0, beneficiaries: 0 });
        continue;
      }
      const cfs = new Set<string>();
      let total = 0;
      let deMinimis = 0;
      for (const part of parts) {
        const zipFile = path.join(tmp, `${part.name}.zip`);
        await downloadToFile(`${RNA_OPEN_DATA_BASE}/${part.name}.zip`, zipFile);
        // Un'attesa sola per file temporaneo pieno (non una per riga), fino al suo "drain".
        const waiting = new Map<zlib.Gzip, Promise<void>>();
        const counts = await streamDeMinimisAids(await openZipEntryStream(zipFile), aid => {
          cfs.add(aid.cf);
          const w = writerFor(rnaShardOf(aid.cf));
          if (!w.write(JSON.stringify(aid) + '\n') && !waiting.has(w)) {
            waiting.set(w, new Promise<void>(r => w.once('drain', () => r())));
          }
        });
        await Promise.all(waiting.values());
        await fs.promises.unlink(zipFile).catch(() => {});
        total += counts.total;
        deMinimis += counts.deMinimis;
      }
      manifestMonths.push({ month, published: true, parts, aids: deMinimis, beneficiaries: cfs.size });
      log(`${month.replace('_', '/')}: ${total} aiuti${parts.length > 1 ? ` in ${parts.length} file` : ''}, ${deMinimis} de minimis, ${cfs.size} beneficiari`);
    }
    await Promise.all([...writers.values()].map(({ gz, out }) => new Promise<void>((resolve, reject) => {
      out.once('close', () => resolve());
      out.once('error', reject);
      gz.end();
    })));

    const build = Date.now().toString(36);
    let uploaded = 0;
    // Ricerca per denominazione: un file temporaneo per gruppo di nomi, poi raggruppato e caricato.
    const nameWriters = new Map<string, { gz: zlib.Gzip; out: fs.WriteStream }>();
    const nameFile = (shard: string) => path.join(tmp, `names_${shard}.ndjson.gz`);
    const nameWriterFor = (shard: string) => {
      let w = nameWriters.get(shard);
      if (!w) {
        const gz = zlib.createGzip();
        const out = fs.createWriteStream(nameFile(shard));
        gz.pipe(out);
        w = { gz, out };
        nameWriters.set(shard, w);
      }
      return w.gz;
    };
    for (let i = 0; i < 256; i++) {
      const shard = i.toString(16).padStart(2, '0');
      const grouped: Record<string, ShardEntry> = {};
      if (fs.existsSync(shardFile(shard))) {
        const rl = readline.createInterface({ input: fs.createReadStream(shardFile(shard)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
        for await (const line of rl) {
          if (!line) continue;
          const { cf, name, region, ...aid } = JSON.parse(line) as ParsedRnaAid;
          const entry = grouped[cf] || (grouped[cf] = { name, region, aids: [] });
          entry.aids.push(aid);
        }
      }
      const waiting: Promise<void>[] = [];
      for (const [cf, entry] of Object.entries(grouped)) {
        const norm = normalizeRnaName(entry.name);
        if (norm.length < 3) continue;
        const w = nameWriterFor(rnaShardOf(norm));
        if (!w.write(JSON.stringify({ n: norm, cf, name: entry.name, region: entry.region }) + '\n')) {
          waiting.push(new Promise<void>(r => w.once('drain', () => r())));
        }
      }
      await Promise.all(waiting);
      await bucket.file(shardPath(build, shard)).save(zlib.gzipSync(JSON.stringify(grouped)), { contentType: 'application/gzip', resumable: false });
      uploaded++;
    }
    await Promise.all([...nameWriters.values()].map(({ gz, out }) => new Promise<void>((resolve, reject) => {
      out.once('close', () => resolve());
      out.once('error', reject);
      gz.end();
    })));
    for (let i = 0; i < 256; i++) {
      const shard = i.toString(16).padStart(2, '0');
      const grouped: Record<string, NameEntry[]> = {};
      if (fs.existsSync(nameFile(shard))) {
        const rl = readline.createInterface({ input: fs.createReadStream(nameFile(shard)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
        for await (const line of rl) {
          if (!line) continue;
          const { n, cf, name, region } = JSON.parse(line) as NameEntry & { n: string };
          (grouped[n] || (grouped[n] = [])).push({ cf, name, region });
        }
      }
      await bucket.file(namesShardPath(build, shard)).save(zlib.gzipSync(JSON.stringify(grouped)), { contentType: 'application/gzip', resumable: false });
    }
    log('Ricerca per denominazione pubblicata.');
    const manifest: RnaManifest = { build, builtAt: new Date().toISOString(), months: manifestMonths, hasNames: true };
    await bucket.file(manifestPath).save(JSON.stringify(manifest), { contentType: 'application/json', resumable: false });
    manifestCache = { at: Date.now(), value: manifest };
    shardCache.clear();
    namesCache.clear();
    log(`Indice pubblicato: ${uploaded} file.`);
    if (previous?.build && previous.build !== build) {
      await bucket.deleteFiles({ prefix: `${RNA_INDEX_PREFIX}/${previous.build}/` }).catch(() => {});
    }
    return { rebuilt: true, manifest };
  } finally {
    for (const { gz, out } of writers.values()) { gz.destroy(); out.destroy(); }
    await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
