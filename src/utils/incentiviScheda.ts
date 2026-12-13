// Lettura di una scheda del catalogo di Incentivi Italia (incentivitalia.gov.it, pagina HTML) nei
// campi di BandoScheda. Funzione pura, senza DOM: la usa il server (POST /api/bandi/scheda) e il
// collaudo (npm run check:bandi). Si prende solo ciò che la scheda riporta: un'etichetta assente o
// con valore "--" lascia il campo vuoto, nessun dato viene dedotto.
//
// Il portale ha sostituito incentivi.gov.it (schede /it/catalogo/<nome>) con incentivitalia.gov.it
// (schede /incentivo/<numero>). Le etichette sono in parte cambiate: sono riconosciute anche
// quelle del vecchio sito, che nelle schede salvate restano valide.
import type { BandoScheda } from '../types';

export const INCENTIVI_HOST = 'www.incentivitalia.gov.it';

/** Solo schede del catalogo di Incentivi Italia: https://www.incentivitalia.gov.it/incentivo/<numero>. */
export function isIncentiviSchedaUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' &&
      (url.hostname === INCENTIVI_HOST || url.hostname === 'incentivitalia.gov.it') &&
      /^\/incentivo\/\d+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

/** Indirizzo canonico della scheda (host con www, senza parametri né barra finale). */
export function canonicalIncentiviUrl(raw: string): string {
  const parsed = new URL(raw.trim());
  return `https://${INCENTIVI_HOST}${parsed.pathname.replace(/\/$/, '')}`;
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', euro: '€', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì' };
const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);

// Titoli dei gruppi della sezione "Dettagli": il portale li incolla all'etichetta seguente
// ("Dati progettoObiettivo - Finalità"), quindi si tolgono dall'inizio della riga.
const GROUP_HEADINGS = ['Dati progetto', 'Dati territoriali', 'Dati amministrativi'];

/** Testo della pagina, una riga per blocco. */
function toLines(html: string): string[] {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h\d|li|dt|dd|span|section|article|tr|td|th|a|label|button)>/gi, '$&\n')
    .replace(/<[^>]+>/g, '');
  const lines: string[] = [];
  for (const raw of decode(body).split('\n')) {
    let line = raw.replace(/\s+/g, ' ').trim();
    for (const heading of GROUP_HEADINGS) {
      if (line === heading) { line = ''; break; }
      if (line.startsWith(heading) && /^[A-ZÀ-Ý]/.test(line.slice(heading.length))) { line = line.slice(heading.length); break; }
    }
    if (line) lines.push(line);
  }
  return lines;
}

// Etichette della sezione "Dettagli" e di "Beneficiari": [etichetta, campo]. Le etichette senza campo
// (key null) servono solo a chiudere il valore della precedente. Le varianti del vecchio sito sono
// riportate di seguito alle nuove.
const DETAIL_LABELS: Array<[string, keyof BandoScheda | null]> = [
  ['Tipologia soggetto', 'subjectType'],
  ['Dimensione', 'companySize'],
  ['Obiettivo - Finalità', 'objective'],
  ['Forma agevolazione', 'supportForm'],
  ['Agevolazione concedibile', 'grantableAid'],
  ['Agevolazione concedibile (min-max)', 'grantableAid'],
  ['Costi ammessi', 'eligibleCosts'],
  ['Spesa ammessa', 'eligibleSpend'],
  ['Spesa ammessa (min-max)', 'eligibleSpend'],
  ['Incentivo cumulabile', null],
  ['Stanziamento incentivo', 'allocation'],
  ['Settori attività', 'sectors'],
  ['Settore attività', 'sectors'],
  ['ATECO', 'ateco'],
  ['Regioni', 'regions'],
  ['Comuni', 'municipalities'],
  ['Ambito territoriale speciale', 'specialArea'],
  ['Altre caratteristiche', 'otherFeatures'],
  ['Amministrazione responsabile', null],
  ['Soggetto gestore', 'manager'],
  ['Base normativa primaria', 'primaryLegalBasis'],
  ['Base normativa secondaria', 'secondaryLegalBasis'],
  ['Provvedimento attuativo', 'implementingAct'],
  ['Riferimenti Gazzetta Ufficiale', 'officialJournal'],
  ['Link sito di riferimento', 'referenceSite'],
  ['Sito di riferimento', 'referenceSite'],
];
const LABEL_SET = new Set(DETAIL_LABELS.map(([label]) => label));
// Titoli che chiudono un valore senza essere campi.
const BLOCK_ENDS = new Set(["Cos'è", 'A chi si rivolge', 'Cosa prevede', 'Termini di scadenza', 'Beneficiari', 'Dettagli', 'Apertura', 'Chiusura']);
const PAGE_END = ['Incentivi suggeriti', 'Approfondisci', 'Potrebbero interessarti anche', 'La pagina ti è stata utile?', 'Contatti'];

/** Valore di più righe: elenchi "a," "b," uniti, separatori finali tolti, "--" = vuoto. */
function joinValue(lines: string[]): string | undefined {
  const value = lines.join(' ')
    .replace(/\s+,/g, ',')
    // Spazio dopo la virgola degli elenchi ("a,b"), ma non nei decimali degli importi ("250.000,00 €").
    .replace(/(?<!\d),(?=\S)|,(?=[^\s\d])/g, ', ')
    .replace(/\s+-\s*$/, '')
    .replace(/[,;]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return value && value !== '--' && value !== '-' ? value : undefined;
}

/** Paragrafi: righe unite da a capo, senza spazi superflui. */
function joinParagraphs(lines: string[]): string | undefined {
  const text = lines.join('\n').trim();
  return text && text !== '--' ? text : undefined;
}

const DATE = /^\d{2}\/\d{2}\/\d{4}$/;

export function parseIncentiviScheda(html: string): BandoScheda {
  const lines = toLines(html);
  const scheda: BandoScheda = {};
  const set = (key: keyof BandoScheda, value?: string) => { if (value) scheda[key] = value; };
  const indexOf = (label: string, from = 0) => lines.indexOf(label, from);

  // Titolo: <h1> della pagina, altrimenti il <title> senza il nome del sito.
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = h1 ? decode(h1[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';
  const pageTitle = (html.match(/<title>([^<]*)<\/title>/i)?.[1] || '').replace(/\s*\|\s*Incentivi( Italia)?\s*$/i, '');
  set('title', title || decode(pageTitle).trim() || undefined);

  // Codici RNA (presenti solo su alcune schede): etichetta e valore sulla riga seguente.
  const code = (label: string, key: keyof BandoScheda) => {
    const i = indexOf(label);
    if (i >= 0 && /^[\w./-]+$/.test(lines[i + 1] || '')) set(key, lines[i + 1]);
  };
  code('COD Incentivo RNA', 'rnaCode');
  code('Id Allineamento RNA', 'rnaAlignmentId');
  code('ID Bando', 'bandoId');
  code('CAR', 'car');

  // Ultimo aggiornamento: "Data ultimo aggiornamento: gg/mm/aaaa" (vecchio sito: "Ultimo aggiornamento: ...").
  const updated = lines.find(l => /^(Data )?ultimo aggiornamento:\s*\d{2}\/\d{2}\/\d{4}/i.test(l));
  if (updated) set('lastUpdate', updated.replace(/^(Data )?ultimo aggiornamento:\s*/i, ''));

  // Il contenuto della scheda comincia al secondo "Cos'è": il primo è la linguetta del menu.
  const pageEnd = lines.findIndex((l, i) => i > 0 && PAGE_END.includes(l) && i > lines.lastIndexOf("Cos'è"));
  const end = pageEnd >= 0 ? pageEnd : lines.length;
  const start = Math.max(lines.lastIndexOf("Cos'è", end), 0);
  const body = lines.slice(start, end);
  const blockEnd = (from: number) => {
    const i = body.findIndex((l, j) => j > from && (BLOCK_ENDS.has(l) || LABEL_SET.has(l)));
    return i >= 0 ? i : body.length;
  };

  // Cos'è / A chi si rivolge / Cosa prevede: dal titolo al titolo successivo.
  const sections: Array<[string, keyof BandoScheda]> = [["Cos'è", 'whatIs'], ['A chi si rivolge', 'whoFor'], ['Cosa prevede', 'whatProvides']];
  for (const [label, key] of sections) {
    const i = body.indexOf(label);
    if (i < 0) continue;
    const stop = body.findIndex((l, j) => j > i && BLOCK_ENDS.has(l));
    set(key, joinParagraphs(body.slice(i + 1, stop >= 0 ? stop : body.length)));
  }

  // Termini di scadenza: Apertura / Chiusura con la data sulla riga seguente, poi eventuali note.
  const terms = body.indexOf('Termini di scadenza');
  if (terms >= 0) {
    const termsEnd = body.findIndex((l, j) => j > terms && (l === 'Beneficiari' || l === 'Dettagli'));
    const term = body.slice(terms + 1, termsEnd >= 0 ? termsEnd : body.length);
    const open = term.indexOf('Apertura');
    if (open >= 0 && DATE.test(term[open + 1] || '')) set('openingDate', term[open + 1]);
    const close = term.indexOf('Chiusura');
    if (close >= 0 && DATE.test(term[close + 1] || '')) set('closingDate', term[close + 1]);
    const note = term.indexOf('Note');
    if (note >= 0) set('notes', joinParagraphs(term.slice(note + 1)));
  }
  // Riquadro "In evidenza" in testa alla pagina, se la sezione dei termini manca.
  if (!scheda.openingDate || !scheda.closingDate) {
    const head = lines.slice(0, Math.max(start, 0));
    const open = head.indexOf('Apertura');
    const close = head.indexOf('Chiusura');
    if (!scheda.openingDate && open >= 0 && DATE.test(head[open + 1] || '')) set('openingDate', head[open + 1]);
    if (!scheda.closingDate && close >= 0 && DATE.test(head[close + 1] || '')) set('closingDate', head[close + 1]);
  }

  // Beneficiari e Dettagli: ogni valore va dalla sua etichetta alla successiva.
  const fields = body
    .map((l, index) => ({ label: l, index }))
    .filter(p => LABEL_SET.has(p.label));
  const seen = new Set<keyof BandoScheda>();
  fields.forEach((p, n) => {
    const key = DETAIL_LABELS.find(([label]) => label === p.label)?.[1];
    if (!key || seen.has(key)) return;
    const next = fields[n + 1]?.index;
    const heading = body.findIndex((l, j) => j > p.index && BLOCK_ENDS.has(l) && l !== 'Apertura' && l !== 'Chiusura');
    const stop = Math.min(next ?? body.length, heading >= 0 ? heading : body.length);
    const value = joinValue(body.slice(p.index + 1, stop));
    if (value) { set(key, value); seen.add(key); }
  });

  // Sito di riferimento: se il testo è accorciato ("…") l'indirizzo completo sta nel link.
  const site = html.match(/(?:Link )?[Ss]ito di riferimento[\s\S]{0,800}?href="(https?:\/\/[^"]+)"/);
  if (site && (!scheda.referenceSite || scheda.referenceSite.endsWith('…'))) set('referenceSite', decode(site[1]));
  else if (scheda.referenceSite?.endsWith('…')) delete scheda.referenceSite;

  return scheda;
}

/** "20/09/2024" → "2024-09-20" (per la scadenza), altrimenti undefined. */
export function italianDateToIso(value?: string): string | undefined {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((value || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}
