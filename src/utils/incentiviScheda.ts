// Lettura di una scheda del catalogo di incentivi.gov.it (pagina HTML) nei campi di BandoScheda.
// Funzione pura, senza DOM: la usa il server (POST /api/bandi/scheda) e il collaudo
// (npm run check:bandi). Si prende solo ciò che la scheda riporta: un'etichetta assente o con
// valore "--" lascia il campo vuoto, nessun dato viene dedotto.
import type { BandoScheda } from '../types';

/** Solo schede del catalogo di incentivi.gov.it. */
export function isIncentiviSchedaUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' &&
      (url.hostname === 'www.incentivi.gov.it' || url.hostname === 'incentivi.gov.it') &&
      /^\/it\/catalogo\/[a-z0-9-]+\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', euro: '€', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì' };
const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);

/** Testo della pagina, una riga per blocco. */
function toLines(html: string): string[] {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h\d|li|dt|dd|span|section|article|tr|td|th|a)>/gi, '$&\n')
    .replace(/<[^>]+>/g, '');
  return decode(body).split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// Etichette della sezione "Ulteriori Dettagli", nell'ordine in cui compaiono.
const DETAIL_LABELS: Array<[string, keyof BandoScheda]> = [
  ['Obiettivo - Finalità', 'objective'],
  ['Forma agevolazione', 'supportForm'],
  ['Costi ammessi', 'eligibleCosts'],
  ['Spesa ammessa (min-max)', 'eligibleSpend'],
  ['Agevolazione concedibile (min-max)', 'grantableAid'],
  ['Tipologia soggetto', 'subjectType'],
  ['Dimensione', 'companySize'],
  ['Settore attività', 'sectors'],
  ['ATECO', 'ateco'],
  ['Regioni', 'regions'],
  ['Comuni', 'municipalities'],
  ['Ambito territoriale speciale', 'specialArea'],
  ['Altre caratteristiche', 'otherFeatures'],
  ['Soggetto gestore', 'manager'],
  ['Base normativa primaria', 'primaryLegalBasis'],
  ['Base normativa secondaria', 'secondaryLegalBasis'],
  ['Provvedimento attuativo', 'implementingAct'],
  ['Riferimenti Gazzetta Ufficiale', 'officialJournal'],
  ['Stanziamento incentivo', 'allocation'],
  ['Sito di riferimento', 'referenceSite'],
];
const DETAIL_END = ['Approfondisci', 'Potrebbero interessarti anche', 'La pagina ti è stata utile?'];

/** Valore di più righe: elenchi "a," "b," uniti, separatori finali tolti, "--" = vuoto. */
function joinValue(lines: string[]): string | undefined {
  const value = lines.join(' ')
    .replace(/\s+,/g, ',')
    .replace(/,(?=\S)/g, ', ')
    .replace(/\s+-\s*$/, '')
    .replace(/[,;]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return value && value !== '--' && value !== '-' ? value : undefined;
}

const DATE = /^\d{2}\/\d{2}\/\d{4}$/;

export function parseIncentiviScheda(html: string): BandoScheda {
  const lines = toLines(html);
  const scheda: BandoScheda = {};
  const set = (key: keyof BandoScheda, value?: string) => { if (value) scheda[key] = value; };
  const after = (label: string, from = 0) => {
    const i = lines.indexOf(label, from);
    return i >= 0 ? i : -1;
  };

  // Titolo: <h1> della pagina, altrimenti il <title> senza il nome del sito.
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = h1 ? decode(h1[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';
  const pageTitle = (html.match(/<title>([^<]*)<\/title>/i)?.[1] || '').replace(/\s*\|\s*Incentivi\s*$/i, '');
  set('title', title || decode(pageTitle).trim() || undefined);

  // Codici RNA in testa alla scheda: etichetta e valore sulla riga seguente.
  const code = (label: string, key: keyof BandoScheda) => {
    const i = after(label);
    if (i >= 0 && /^[\w./-]+$/.test(lines[i + 1] || '')) set(key, lines[i + 1]);
  };
  code('COD Incentivo RNA', 'rnaCode');
  code('Id Allineamento RNA', 'rnaAlignmentId');
  code('ID Bando', 'bandoId');
  code('CAR', 'car');

  // Date e note (primo riquadro della scheda).
  const opening = after('Data apertura');
  if (opening >= 0 && DATE.test(lines[opening + 1] || '')) set('openingDate', lines[opening + 1]);
  const closing = after('Data chiusura');
  if (closing >= 0 && DATE.test(lines[closing + 1] || '')) set('closingDate', lines[closing + 1]);
  const note = after('Note', Math.max(opening, 0));
  if (note >= 0) {
    const end = lines.findIndex((l, i) => i > note && (l === 'Vai al sito' || l === 'Stato INCENTIVO' || l === 'calendar_today' || l.startsWith('Ultimo aggiornamento')));
    set('notes', joinParagraphs(lines.slice(note + 1, end >= 0 ? end : note + 1)));
  }
  const updated = lines.find(l => /^Ultimo aggiornamento:\s*\d{2}\/\d{2}\/\d{4}/.test(l));
  if (updated) set('lastUpdate', updated.replace(/^Ultimo aggiornamento:\s*/, ''));

  // Cos'è / A chi si rivolge / Cosa prevede
  const sections: Array<[string, keyof BandoScheda]> = [["Cos'è", 'whatIs'], ['A chi si rivolge', 'whoFor'], ['Cosa prevede', 'whatProvides']];
  const sectionEnds = new Set(["Cos'è", 'A chi si rivolge', 'Cosa prevede', 'Scopri i dettagli', 'Ulteriori Dettagli']);
  for (const [label, key] of sections) {
    const i = after(label);
    if (i < 0) continue;
    const end = lines.findIndex((l, j) => j > i && sectionEnds.has(l));
    set(key, joinParagraphs(lines.slice(i + 1, end >= 0 ? end : i + 1)));
  }

  // Sezione "Ulteriori Dettagli": ogni valore va dalla sua etichetta alla successiva.
  const details = after('Ulteriori Dettagli');
  if (details >= 0) {
    const endOfDetails = lines.findIndex((l, i) => i > details && DETAIL_END.includes(l));
    const scope = lines.slice(details + 1, endOfDetails >= 0 ? endOfDetails : undefined);
    const positions = DETAIL_LABELS
      .map(([label, key]) => ({ key, index: scope.indexOf(label) }))
      .filter(p => p.index >= 0)
      .sort((a, b) => a.index - b.index);
    positions.forEach((p, n) => {
      const next = positions[n + 1]?.index ?? scope.length;
      set(p.key, joinValue(scope.slice(p.index + 1, next)));
    });
  }

  // Sito di riferimento: il testo è accorciato ("…"), l'indirizzo completo sta nel link.
  const site = html.match(/Sito di riferimento[\s\S]{0,800}?href="(https?:\/\/[^"]+)"/i);
  if (site) set('referenceSite', decode(site[1]));
  else if (scheda.referenceSite?.endsWith('…')) delete scheda.referenceSite;

  return scheda;
}

/** Paragrafi: righe unite da a capo, senza spazi superflui. */
function joinParagraphs(lines: string[]): string | undefined {
  const text = lines.join('\n').trim();
  return text && text !== '--' ? text : undefined;
}

/** "20/09/2024" → "2024-09-20" (per la scadenza), altrimenti undefined. */
export function italianDateToIso(value?: string): string | undefined {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((value || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}
