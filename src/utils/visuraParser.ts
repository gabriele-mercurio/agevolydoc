// Lettura dei dati anagrafici da una visura camerale (formato InfoCamere, Registro Imprese).
// Funzione pura sul testo già estratto dal PDF (una riga per riga di testo del documento), così si
// può collaudare sulle visure di esempio. Regola inderogabile: si restituisce solo ciò che è scritto
// nella visura; ciò che non si trova resta vuoto, nessun dato viene dedotto o completato.

import { regionFromProvince } from '../data/italianProvinces';

export type VisuraAtecoSource = 'ateco2025' | 'iva' | 'ateco2007';

export interface VisuraAddress {
  address: string;   // via e numero civico
  postalCode: string;
  city: string;      // comune
  province: string;  // sigla
  region: string;    // dalla sigla della provincia (corrispondenza fissa)
}

export interface VisuraLocalUnit extends VisuraAddress {
  id: string;        // es. "MI/1"
  kind: string;      // tipo dichiarato, es. "Sede Operativa", "Stabilimento"
}

export interface VisuraData {
  companyName: string;
  taxCode: string;           // codice fiscale dell'impresa
  vatNumber: string;
  issueDate: string;         // data di estrazione, ISO AAAA-MM-GG
  expiryDate: string;        // emissione + 6 mesi, ISO AAAA-MM-GG
  pec: string;
  legalSeat: VisuraAddress | null;
  ateco: { code: string; description: string; source: VisuraAtecoSource } | null;
  localUnits: VisuraLocalUnit[];
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

// "22/09/2026" -> "2026-09-22"
function itToIso(d: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// Scadenza della visura: 6 mesi dalla data di emissione (stesso giorno del mese, o l'ultimo
// giorno del mese se quel giorno non esiste, es. 31/08 -> 28 o 29/02).
export function addSixMonths(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  const target = new Date(Date.UTC(y, m - 1 + 6, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

// Righe di una sezione numerata: dal titolo (es. "1 Sede") al titolo della sezione successiva.
// I titoli dell'indice iniziale ("1 Sede ....... 2") vengono ignorati.
function section(lines: string[], title: RegExp): string[] {
  const isHeading = (l: string) => /^\d{1,2} [A-ZÀ-Ù]/.test(l) && !/\.{4,}/.test(l);
  const start = lines.findIndex(l => isHeading(l) && title.test(l.replace(/^\d{1,2} /, '')));
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && isHeading(l));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

// "Indirizzo MILANO (MI)" + "VIA COLUCCIO SALUTATI 7 CAP 20144" (anche sulla stessa riga).
function parseAddress(lines: string[], from: number): VisuraAddress | null {
  // "Indirizzo Sede legale" (società), "Indirizzo Sede" (imprese individuali), "Indirizzo" (unità locali).
  const head = /^Indirizzo(?: Sede(?: legale)?)?\s+(.+?)\s*\(([A-Z]{2})\)\s*(.*)$/.exec(lines[from] || '');
  if (!head) return null;
  let rest = head[3];
  // La via può continuare sulle righe successive fino al CAP.
  for (let i = from + 1; !/\bCAP\s*\d{5}\b/.test(rest) && i < from + 4 && i < lines.length; i++) {
    if (/^(Domicilio digitale|Indirizzo PEC|Partita IVA|Numero|Data |frazione|estremi)/i.test(lines[i])) break;
    rest = `${rest} ${lines[i]}`;
  }
  const capMatch = /^(.*?)\s*\bCAP\s*(\d{5})\b/.exec(clean(rest));
  const province = head[2];
  return {
    address: capMatch ? clean(capMatch[1]) : '',
    postalCode: capMatch ? capMatch[2] : '',
    city: clean(head[1]),
    province,
    region: regionFromProvince(province),
  };
}

function parsePec(lines: string[]): string {
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:Domicilio digitale\/PEC|Indirizzo PEC)\s+(\S+)/.exec(lines[i]);
    if (!m) continue;
    let value = m[1];
    // Indirizzo spezzato a fine riga (es. "hoteldelleterme-srl-" + "pec@legalmail.it").
    if (!value.includes('@') && lines[i + 1]) value += lines[i + 1].split(/\s+/)[0];
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value.toLowerCase() : '';
  }
  return '';
}

// ATECO dell'attività prevalente della SEDE (mai quello di un'unità locale).
function parseAteco(activity: string[]): VisuraData['ateco'] {
  type Candidate = { code: string; description: string; source: VisuraAtecoSource; rank: number };
  const candidates: Candidate[] = [];
  for (let i = 0; i < activity.length; i++) {
    // "ATECORI 2007-2022", ma anche "ATECORI 2007-" o "ATECORI 2007" nelle visure più vecchie.
    const m = /^Classificazione (ATECO 2025|dichiarata ai fini IVA|ATECORI 2007(?:-2022|-)?)\s+Codice:\s*([\d.]+)\s*-\s*(.+)$/.exec(activity[i]);
    if (!m) continue;
    const source: VisuraAtecoSource = m[1] === 'ATECO 2025' ? 'ateco2025' : m[1].startsWith('dichiarata') ? 'iva' : 'ateco2007';
    let description = m[3];
    // Descrizione che va a capo: la riga dopo continua in minuscolo (ma non è l'etichetta
    // "dell'attività prevalente" né la nota sulla fonte del codice).
    const next = activity[i + 1] || '';
    if (/^[a-zà-ù(]/.test(next) && !/^(\(codic|dell'attivit|Importanza)/.test(next)) description += ` ${next}`;
    // La riga successiva dice a cosa si riferisce il codice.
    const scope = activity.slice(i + 1, i + 4).join(' ');
    const isPrevalent = /dell'attività prevalente|Importanza: prevalente/.test(scope);
    const isPrimary = /Importanza: primaria/.test(scope);
    if (!isPrevalent && !isPrimary) continue;
    const rank = (source === 'ateco2025' ? 0 : source === 'iva' ? 2 : 4) + (isPrevalent ? 0 : 1);
    candidates.push({ code: m[2], description: clean(description), source, rank });
  }
  const best = candidates.sort((a, b) => a.rank - b.rank)[0];
  return best ? { code: best.code, description: best.description, source: best.source } : null;
}

function parseLocalUnits(unitsSection: string[]): VisuraLocalUnit[] {
  const units: VisuraLocalUnit[] = [];
  for (let i = 0; i < unitsSection.length; i++) {
    // Blocco di dettaglio: "Unita' Locale n. MI/1" da sola sulla riga (la riga precedente ne dice
    // il tipo); le righe di riepilogo con l'indirizzo sulla stessa riga si ignorano.
    const m = /^(Unita' [Ll]ocale|Unità [Ll]ocale|Sede [Ss]econdaria) n\. (\S+)$/.exec(unitsSection[i]);
    if (!m || units.some(u => u.id === m[2])) continue;
    const isSecondarySeat = /^Sede/.test(m[1]);
    const addrIdx = unitsSection.findIndex((l, j) => j > i && j < i + 8 && /^Indirizzo\s/.test(l));
    const address = addrIdx >= 0 ? parseAddress(unitsSection, addrIdx) : null;
    // Il tipo (Sede Operativa, Stabilimento, Succursale, Centro Servizio...) è la riga breve subito
    // prima; le righe di riepilogo con indirizzo e CAP non lo sono.
    const prev = unitsSection[i - 1] || '';
    const kind = isSecondarySeat
      ? 'Sede secondaria'
      : prev && prev.length <= 40 && !/(Unita'|Unità) [Ll]ocale|Sede [Ss]econdaria|\bCAP\b|\d/.test(prev) ? clean(prev) : '';
    units.push({
      id: m[2],
      kind,
      ...(address || { address: '', postalCode: '', city: '', province: '', region: '' }),
    });
  }
  return units;
}

/** Legge la visura dal testo estratto (righe separate da "\n"). */
export function parseVisura(text: string): VisuraData {
  const lines = text.split('\n').map(clean).filter(Boolean);

  const issueIt = /estratto dal Registro Imprese in data (\d{2}\/\d{2}\/\d{4})/.exec(text)?.[1] || '';
  const issueDate = itToIso(issueIt);

  // Intestazione delle pagine interne: "Registro Imprese DATOOINE S.R.L." (non "Registro Imprese -
  // Archivio ufficiale della CCIAA" della prima pagina).
  // Nome dall'intestazione delle pagine interne, sempre seguita da "Archivio ufficiale della CCIAA":
  // "Registro Imprese DATOOINE S.R.L." oppure "Registro Imprese" + nome sulla riga dopo.
  let headerName = '';
  for (let i = 0; i < lines.length && !headerName; i++) {
    if (lines[i] === 'Registro Imprese' && /^Archivio ufficiale/.test(lines[i + 2] || '')) headerName = lines[i + 1];
    else if (/^Registro Imprese\s+\S/.test(lines[i]) && /^Archivio ufficiale/.test(lines[i + 1] || '')) {
      headerName = lines[i].replace(/^Registro Imprese\s+/, '');
    }
  }
  const taxCode = /Codice Fiscale\s+([A-Z0-9]{11,16})\b/.exec(text)?.[1] || '';
  const vatNumber = /Partita IVA\s+(\d{11})\b/.exec(text)?.[1] || '';

  // "1 Sede" nelle visure recenti, "7 Sede ed unità locali" in quelle più vecchie.
  const seat = section(lines, /^Sede( ed unit.* locali)?$/);
  const seatIdx = seat.findIndex(l => /^Indirizzo Sede(?: legale)?\s/.test(l));
  const activity = section(lines, /^Attivit/);
  const units = section(lines, /^(Sedi secondarie|Sede ed unit)/i);

  return {
    companyName: clean(headerName),
    taxCode,
    vatNumber,
    issueDate,
    expiryDate: issueDate ? addSixMonths(issueDate) : '',
    pec: parsePec(seat),
    legalSeat: seatIdx >= 0 ? parseAddress(seat, seatIdx) : null,
    ateco: parseAteco(activity),
    localUnits: parseLocalUnits(units),
  };
}
