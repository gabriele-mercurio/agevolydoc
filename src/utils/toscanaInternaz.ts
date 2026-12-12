// Simulazione "Internazionalizzazione - Regione Toscana 2026": criteri di ammissibilità.
// Funzioni pure (collaudo: npm run check:toscana).
//
// - ATECO: deve essere una sottocategoria ATECO 2025 ammissibile secondo l'Allegato A della DGR
//   704/2025 (src/data/toscanaInternazAteco.ts). Di default quello dei Dati anagrafici dell'azienda.
// - Dimensione: micro, piccola o media impresa (la grande non è ammissibile). Di default quella
//   dell'ultimo Calcolo Dimensione d'Impresa dell'azienda, se c'è.
// - Requisiti dichiarati (spunte): tutti necessari. Mai spuntati d'ufficio.
import type { ToscanaInternazCosts, CompanySizeCategory, ManagedCompany, MccBalanceSheetExercise, ToscanaInternazBalance, ToscanaInternazFinancials, ToscanaInternazRequirement, ToscanaInternazScoring, ToscanaInternazSimulation } from '../types';
import { TOSCANA_ATECO_NOT_ELIGIBLE } from '../data/toscanaInternazAteco';
import { TOSCANA_SPECIAL_AREA_COMUNI } from '../data/toscanaSpecialAreas';

export const TOSCANA_INTERNAZ_TITLE = 'Internazionalizzazione - Regione Toscana 2026';

export const TOSCANA_REQUIREMENTS: Array<{ key: ToscanaInternazRequirement; label: string }> = [
  { key: 'attiva', label: "L'azienda è attiva" },
  { key: 'iscritta', label: "L'azienda è regolarmente iscritta al Registro delle imprese" },
  { key: 'operante_toscana', label: "L'azienda è operante in Toscana" },
  { key: 'nessuna_procedura', label: "Nessuna procedura o provvedimento a carico dell'azienda o dei suoi amministratori" },
  { key: 'durc', label: "L'azienda ha il DURC regolare" },
  { key: 'no_intestazioni_fiduciarie', label: "Il capitale dell'azienda non ha intestazioni fiduciarie" },
  { key: 'polizza_catastrofale', label: "L'azienda ha una polizza catastrofale attiva" },
  { key: 'progetto_toscana', label: 'Il progetto è localizzato in Toscana' },
];

export const SIZE_LABELS: Record<CompanySizeCategory, string> = {
  micro: 'Micro impresa',
  piccola: 'Piccola impresa',
  media: 'Media impresa',
  grande: 'Grande impresa',
};

export const ELIGIBLE_SIZES: CompanySizeCategory[] = ['micro', 'piccola', 'media'];

/** ATECO nella forma 00.00.00 (accetta 620100, 62.01.0, spazi); vuoto se non è un codice. */
export function normalizeAteco(raw?: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length < 2) return '';
  const d = digits.padEnd(6, '0').slice(0, 6);
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4, 6)}`;
}

export type AtecoEligibility = 'ammissibile' | 'non_ammissibile' | 'non_trovato' | 'mancante';

/**
 * Esito dell'ATECO: `known` è l'elenco delle sottocategorie ATECO 2025 (ISTAT). Un codice che non
 * c'è (es. un ATECO 2007 o incompleto) è "non trovato": va verificato e corretto a mano.
 */
export function atecoEligibility(raw: string | undefined, known: ReadonlySet<string>): AtecoEligibility {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return 'mancante';
  if (digits.length !== 6) return 'non_trovato';
  const code = normalizeAteco(raw);
  if (!known.has(code)) return 'non_trovato';
  return TOSCANA_ATECO_NOT_ELIGIBLE.has(code) ? 'non_ammissibile' : 'ammissibile';
}

export interface ToscanaEligibilityResult {
  eligible: boolean;
  ateco: AtecoEligibility;
  sizeOk: boolean | null;          // null = dimensione non indicata
  missingRequirements: ToscanaInternazRequirement[];
  reasons: string[];               // perché non (ancora) ammissibile
}

export function evaluateToscanaEligibility(
  sim: Pick<ToscanaInternazSimulation, 'atecoCode' | 'size' | 'requirements'>,
  known: ReadonlySet<string>
): ToscanaEligibilityResult {
  const reasons: string[] = [];
  const ateco = atecoEligibility(sim.atecoCode, known);
  if (ateco === 'mancante') reasons.push('Indica il codice ATECO 2025.');
  else if (ateco === 'non_trovato') reasons.push('Il codice ATECO non è una sottocategoria ATECO 2025: verificalo.');
  else if (ateco === 'non_ammissibile') reasons.push('Il codice ATECO non è ammissibile (Allegato A, DGR 704/2025).');

  const sizeOk = sim.size ? ELIGIBLE_SIZES.includes(sim.size) : null;
  if (sizeOk === null) reasons.push("Indica la dimensione d'impresa.");
  else if (!sizeOk) reasons.push(`${SIZE_LABELS[sim.size as CompanySizeCategory]}: sono ammesse solo micro, piccole e medie imprese.`);

  const missingRequirements = TOSCANA_REQUIREMENTS.filter(r => !sim.requirements?.[r.key]).map(r => r.key);
  if (missingRequirements.length > 0) {
    reasons.push(missingRequirements.length === 1 ? 'Manca un requisito da confermare.' : `Mancano ${missingRequirements.length} requisiti da confermare.`);
  }
  return { eligible: reasons.length === 0, ateco, sizeOk, missingRequirements, reasons };
}

/** Voci dei dati di bilancio, nell'ordine della finestra (per l'ultimo e il penultimo bilancio). */
export const TOSCANA_BALANCE_FIELDS: { key: Exclude<keyof ToscanaInternazBalance, 'year'>; section: 'Attivo' | 'Passivo' | 'Conto economico'; label: string }[] = [
  { key: 'creditiSoci', section: 'Attivo', label: 'A) Crediti verso soci per versamenti dovuti' },
  { key: 'patrimonioNetto', section: 'Passivo', label: 'A) Patrimonio netto' },
  { key: 'valoreProduzione', section: 'Conto economico', label: 'A) Totale valore della produzione' },
  { key: 'ricavi', section: 'Conto economico', label: 'A.1) Ricavi delle vendite e delle prestazioni' },
  { key: 'costiProduzione', section: 'Conto economico', label: 'B) Totale costi della produzione' },
  { key: 'ammortamenti', section: 'Conto economico', label: 'B.10) Totale ammortamenti e svalutazioni' },
];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function balanceFromMcc(ex: MccBalanceSheetExercise | undefined): ToscanaInternazBalance {
  if (!ex) return {};
  const out: ToscanaInternazBalance = {
    year: num(ex.year) || undefined,
    creditiSoci: num(ex.sp01_crediti_soci),
    patrimonioNetto: num(ex.sp15_patrimonio_netto),
    valoreProduzione: num(ex.ce06_totale_valore_produzione),
    ricavi: num(ex.ce01_ricavi_vendite),
    costiProduzione: num(ex.ce18_totale_costi_produzione),
    ammortamenti: num(ex.ce13_totale_ammortamenti_svalutazioni),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ToscanaInternazBalance;
}

/**
 * Dati di bilancio di partenza: quelli già salvati nella simulazione, altrimenti dall'ultimo calcolo
 * Rating MCC dell'azienda (esercizio t = ultimo, t-1 = penultimo). Ciò che manca resta vuoto.
 */
export function financialsDefaults(company: ManagedCompany | null | undefined, saved?: ToscanaInternazFinancials): ToscanaInternazFinancials {
  if (saved) return { last: { ...(saved.last || {}) }, previous: { ...(saved.previous || {}) } };
  const input = (company?.mccRatingHistory?.[0] || company?.mccRatingAnalysis)?.input;
  return { last: balanceFromMcc(input?.exerciseT), previous: balanceFromMcc(input?.exerciseTMinus1) };
}

/** L'affidabilità economica deve essere maggiore di 0,02. */
export const TOSCANA_MIN_ECONOMIC_RELIABILITY = 0.02;

/**
 * Affidabilità economica: ((EBITn × 0,65) + (EBITn-1 × 0,35)) / ((Sn × 0,65) + (Sn-1 × 0,35)), con
 * EBIT = A) valore della produzione − B) costi della produzione e S = A.1) ricavi. null finché manca una delle
 * sei voci (ultimo e penultimo bilancio) o se il denominatore non è positivo.
 */
export function toscanaEconomicReliability(financials: ToscanaInternazFinancials | undefined): { value: number; ok: boolean } | null {
  const l = financials?.last, p = financials?.previous;
  const vals = [l?.valoreProduzione, l?.costiProduzione, l?.ricavi, p?.valoreProduzione, p?.costiProduzione, p?.ricavi];
  if (!vals.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
  const [vpN, cpN, sN, vpN1, cpN1, sN1] = vals as number[];
  const denominator = sN * 0.65 + sN1 * 0.35;
  if (!(denominator > 0)) return null;
  const value = ((vpN - cpN) * 0.65 + (vpN1 - cpN1) * 0.35) / denominator;
  return { value, ok: value > TOSCANA_MIN_ECONOMIC_RELIABILITY };
}

export const TOSCANA_MIN_EBIT_COVERAGE = 0.2;    // EBIT pesato / (CP - C)
export const TOSCANA_MIN_EBITDA_COVERAGE = 0.25; // EBITDA pesato / (CP - C)

const weighted = (n: number, n1: number) => n * 0.65 + n1 * 0.35;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export interface ToscanaFinancialReliability {
  /** ebit: verificata con l'EBIT; ebitda: verificata con l'EBITDA; finanziamento: serve un finanziamento; dati_mancanti: manca B.10) per l'EBITDA. */
  status: 'ebit' | 'ebitda' | 'finanziamento' | 'dati_mancanti';
  ebitRatio: number | null;    // calcolato solo se l'affidabilità economica del bilancio è verificata
  ebitdaRatio: number | null;
  financing: number | null;    // importo del finanziamento da deliberare (euro, arrotondato per eccesso)
}

/**
 * Affidabilità economico-finanziaria del progetto (D = CP − C, spese ammesse meno contributo):
 * 1. se l'affidabilità economica del bilancio è verificata, EBIT pesato / D > 0,2 → verificata;
 * 2. altrimenti EBITDA pesato / D > 0,25 (EBITDA = EBIT + B.10) → verificata;
 * 3. altrimenti il finanziamento da deliberare è l'importo che, aggiunto al numeratore, porta il rapporto
 *    sopra 0,25. Pesi 0,65 ultimo bilancio e 0,35 penultimo. null senza EBIT di entrambi i bilanci o con D ≤ 0.
 */
export function toscanaFinancialReliability(financials: ToscanaInternazFinancials | undefined, totalAdmitted: number, contribution: number | null): ToscanaFinancialReliability | null {
  const l = financials?.last, p = financials?.previous;
  if (contribution === null || !isNum(l?.valoreProduzione) || !isNum(l?.costiProduzione) || !isNum(p?.valoreProduzione) || !isNum(p?.costiProduzione)) return null;
  const d = totalAdmitted - contribution;
  if (!(d > 0)) return null;
  const ebitN = l!.valoreProduzione! - l!.costiProduzione!, ebitN1 = p!.valoreProduzione! - p!.costiProduzione!;

  let ebitRatio: number | null = null;
  if (toscanaEconomicReliability(financials)?.ok) {
    ebitRatio = weighted(ebitN, ebitN1) / d;
    if (ebitRatio > TOSCANA_MIN_EBIT_COVERAGE) return { status: 'ebit', ebitRatio, ebitdaRatio: null, financing: null };
  }
  if (!isNum(l?.ammortamenti) || !isNum(p?.ammortamenti)) return { status: 'dati_mancanti', ebitRatio, ebitdaRatio: null, financing: null };
  const ebitdaNum = weighted(ebitN + l!.ammortamenti!, ebitN1 + p!.ammortamenti!);
  const ebitdaRatio = ebitdaNum / d;
  if (ebitdaRatio > TOSCANA_MIN_EBITDA_COVERAGE) return { status: 'ebitda', ebitRatio, ebitdaRatio, financing: null };
  // Il più piccolo importo intero in euro che porta (numeratore + F) / D sopra 0,25.
  const financing = Math.floor(TOSCANA_MIN_EBITDA_COVERAGE * d - ebitdaNum + 1e-9) + 1;
  return { status: 'finanziamento', ebitRatio, ebitdaRatio, financing };
}

/** Valori di partenza dall'azienda: ATECO dei Dati anagrafici, dimensione dall'ultimo calcolo. */
export function defaultsFromCompany(company: ManagedCompany | null | undefined): Pick<ToscanaInternazSimulation, 'atecoCode' | 'size' | 'sizeFromCalculation'> {
  const atecoCode = normalizeAteco(company?.atecoCode) || '';
  const calculated = company?.companySizeAnalysis?.category;
  return {
    atecoCode,
    size: calculated || '',
    sizeFromCalculation: Boolean(calculated),
  };
}

/** Simulazioni dell'azienda, dalla più recente. */
export function toscanaSimulationsOf(company: ManagedCompany | null | undefined): ToscanaInternazSimulation[] {
  return Object.values(company?.toscanaInternazSimulations || {})
    .filter(Boolean)
    .sort((a, b) => (b.savedAt || b.createdAt || '').localeCompare(a.savedAt || a.createdAt || ''));
}

// ---------------------------------------------------------------- costi del progetto

export interface ToscanaCostItem { id: string; code: string; label: string }

/** Voci di costo selezionabili, per sezione (id senza punti: diventano chiavi su Firestore). */
export const TOSCANA_COST_SECTIONS: { id: 'internazionalizzazione' | 'qualificati'; title: string; items: ToscanaCostItem[] }[] = [
  {
    id: 'internazionalizzazione',
    title: "Servizi all'internazionalizzazione",
    items: [
      { id: 'c1', code: 'C.1', label: "Supporto specialistico all'internazionalizzazione (compreso Temporary Export Manager)" },
      { id: 'c2', code: 'C.2', label: 'Partecipazione a fiere e saloni di rilevanza internazionale' },
      { id: 'c3', code: 'C.3', label: 'Promozione mediante utilizzo di uffici o sale espositive' },
      { id: 'c4', code: 'C.4', label: 'Servizi promozionali' },
      { id: 'c5', code: 'C.5', label: "Supporto all'innovazione commerciale per la fattibilità di presidio su nuovi mercati" },
    ],
  },
  {
    id: 'qualificati',
    title: 'Servizi qualificati',
    items: [
      { id: 'b3_1', code: 'B3.1', label: 'Servizi di supporto alla introduzione di innovazioni nella gestione delle relazioni con i clienti' },
      { id: 'b3_2', code: 'B3.2', label: 'Servizi di supporto allo sviluppo di reti distributive specializzate e alla promozione di prodotti' },
      { id: 'b3_3', code: 'B3.3', label: 'Servizi di gestione e valorizzazione della proprietà intellettuale' },
      { id: 'b5_1', code: 'B5.1', label: 'Integrazione verticale/orizzontale' },
      { id: 'b5_2', code: 'B5.2', label: 'Cloud computing' },
      { id: 'b5_3', code: 'B5.3', label: 'Big data analytics' },
      { id: 'b5_4', code: 'B5.4', label: 'Cybersecurity' },
      { id: 'b5_5', code: 'B5.5', label: 'Manifattura avanzata' },
      { id: 'b5_6', code: 'B5.6', label: 'Manifattura additiva' },
      { id: 'b5_7', code: 'B5.7', label: 'Realtà aumentata' },
      { id: 'b5_8', code: 'B5.8', label: 'Simulazione' },
      { id: 'b5_9', code: 'B5.9', label: 'Industrial Internet of Things' },
      { id: 'b5_10', code: 'B5.10', label: 'Intelligenza artificiale' },
      { id: 'b5_11', code: 'B5.11', label: 'Blockchain' },
      { id: 'b5_12', code: 'B5.12', label: 'Web3' },
      { id: 'b6_1', code: 'B6.1', label: 'Servizi di supporto alla certificazione per la sostenibilità' },
      { id: 'b6_2', code: 'B6.2', label: "Servizi per l'efficienza e la responsabilità ambientale" },
      { id: 'b6_3', code: 'B6.3', label: "Servizi per l'efficienza energetica" },
      { id: 'b6_4', code: 'B6.4', label: "Servizi a supporto dell'economia circolare" },
      { id: 'b6_5', code: 'B6.5', label: 'Servizi a supporto del benessere e dei sistemi di governo aziendale' },
    ],
  },
];

export const EMPTY_TOSCANA_COSTS: ToscanaInternazCosts = { selected: [], amounts: {} };

type EligibleSize = 'micro' | 'piccola' | 'media';
/** Intensità di aiuto [micro, piccola, media]. */
type Intensities = [number, number, number];

/** Regole economiche delle voci: importo massimo ammesso e intensità di aiuto per dimensione. */
export const TOSCANA_COST_RULES: Record<string, { max: number; intensity: Intensities; noDeMinimis?: boolean }> = {
  c1: { max: 40000, intensity: [0.40, 0.30, 0.30] },
  c2: { max: 50000, intensity: [0.40, 0.35, 0.35] },
  c3: { max: 120000, intensity: [0.45, 0.35, 0.35], noDeMinimis: true },
  c4: { max: 40000, intensity: [0.40, 0.30, 0.30] },
  c5: { max: 40000, intensity: [0.40, 0.30, 0.30] },
  ...Object.fromEntries(['b3_1', 'b3_2', 'b3_3'].map(id => [id, { max: 50000, intensity: [0.40, 0.30, 0.25] as Intensities }])),
  ...Object.fromEntries(['b5_1', 'b5_2', 'b5_3'].map(id => [id, { max: 60000, intensity: [0.45, 0.35, 0.30] as Intensities }])),
  ...Object.fromEntries(['b5_4', 'b5_5', 'b5_6', 'b5_7', 'b5_8', 'b5_9', 'b5_10', 'b5_11', 'b5_12'].map(id => [id, { max: 60000, intensity: [0.50, 0.40, 0.35] as Intensities }])),
  ...Object.fromEntries(['b6_1', 'b6_2', 'b6_3', 'b6_4', 'b6_5'].map(id => [id, { max: 35000, intensity: [0.45, 0.35, 0.30] as Intensities }])),
};

/** Personale (forfait 10% dei servizi C) e spese generali (forfait 7% dei servizi C+B): solo de minimis. */
export const TOSCANA_PERSONALE_RATE = 0.10;
export const TOSCANA_SPESE_GENERALI_RATE = 0.07;
export const TOSCANA_FLAT_INTENSITY: Intensities = [0.35, 0.30, 0.30];

export const TOSCANA_MIN_C_SHARE = 0.60;   // servizi all'internazionalizzazione: almeno il 60% del progetto
export const TOSCANA_MAX_B_SHARE = 0.25;   // servizi qualificati: al massimo il 25% del progetto
export const TOSCANA_PROJECT_MIN: Record<EligibleSize, number> = { micro: 10000, piccola: 12500, media: 20000 };
export const TOSCANA_PROJECT_MAX = 150000;
/** PN / (CP - C) deve essere maggiore di 0,2 (PN = patrimonio netto - crediti verso soci; CP spese ammesse; C contributo). */
export const TOSCANA_MIN_CAPITAL_RATIO = 0.2;

const SIZE_INDEX: Record<EligibleSize, number> = { micro: 0, piccola: 1, media: 2 };
const isEligibleSize = (s: unknown): s is EligibleSize => s === 'micro' || s === 'piccola' || s === 'media';
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Intensità di aiuto di una voce per la dimensione indicata (null se micro/piccola/media non indicata). */
export function toscanaIntensity(intensity: Intensities, size: CompanySizeCategory | '' | undefined): number | null {
  return isEligibleSize(size) ? intensity[SIZE_INDEX[size]] : null;
}

export type ToscanaRegime = 'deMinimis' | 'gber';

export interface ToscanaRegimeLine { admitted: number; intensity: number | null; contribution: number }

export interface ToscanaRegimeResult {
  regime: ToscanaRegime;
  items: Record<string, ToscanaRegimeLine>;   // voci spuntate ammesse nel regime
  internazionalizzazione: number;             // servizi C ammessi
  qualificati: number;                        // servizi B ammessi
  personale: ToscanaRegimeLine | null;        // null = non ammesso nel regime
  speseGenerali: ToscanaRegimeLine | null;
  totalAdmitted: number;
  contribution: number | null;                // null se manca la dimensione (micro, piccola o media)
  cappedByDeMinimis: boolean;                 // contributo fermato al De Minimis disponibile
  capitalRatio: number | null;                // PN / (CP - C); null senza patrimonio netto e crediti verso soci
  financialReliability: ToscanaFinancialReliability | null; // affidabilità economico-finanziaria (EBIT/EBITDA su CP - C)
  errors: string[];                           // regole del bando non rispettate
  notes: string[];                            // voci escluse o ridotte al massimo
}

export interface ToscanaCostCalculation {
  requested: { internazionalizzazione: number; qualificati: number; total: number }; // importi indicati
  deMinimis: ToscanaRegimeResult;
  gber: ToscanaRegimeResult;
}

const SECTION_OF: Record<string, 'internazionalizzazione' | 'qualificati'> = Object.fromEntries(
  TOSCANA_COST_SECTIONS.flatMap(s => s.items.map(i => [i.id, s.id]))
);
const CODE_OF: Record<string, string> = Object.fromEntries(TOSCANA_COST_SECTIONS.flatMap(s => s.items.map(i => [i.id, i.code])));
const euroText = (v: number) => `${Math.round(v).toLocaleString('it-IT')} €`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

function regimeResult(regime: ToscanaRegime, c: ToscanaInternazCosts, size: CompanySizeCategory | '' | undefined, financials: ToscanaInternazFinancials | undefined, deMinimisAvailable?: number): ToscanaRegimeResult {
  const items: Record<string, ToscanaRegimeLine> = {};
  const notes: string[] = [];
  const errors: string[] = [];
  const sizeKnown = isEligibleSize(size);
  let internazionalizzazione = 0, qualificati = 0, contribution = 0;

  for (const section of TOSCANA_COST_SECTIONS) {
    for (const item of section.items) {
      if (!c.selected.includes(item.id)) continue;
      const rule = TOSCANA_COST_RULES[item.id];
      const requested = c.amounts[item.id] || 0;
      if (regime === 'deMinimis' && rule.noDeMinimis) {
        if (requested > 0) notes.push(`${item.code} non è ammissibile in regime de minimis.`);
        continue;
      }
      const admitted = Math.min(requested, rule.max);
      const intensity = toscanaIntensity(rule.intensity, size);
      const lineContribution = round2(admitted * (intensity || 0));
      items[item.id] = { admitted, intensity, contribution: lineContribution };
      if (SECTION_OF[item.id] === 'internazionalizzazione') internazionalizzazione += admitted; else qualificati += admitted;
      contribution += lineContribution;
    }
  }

  let personale: ToscanaRegimeLine | null = null;
  let speseGenerali: ToscanaRegimeLine | null = null;
  if (regime === 'deMinimis') {
    const flat = toscanaIntensity(TOSCANA_FLAT_INTENSITY, size);
    const pAdmitted = round2(internazionalizzazione * TOSCANA_PERSONALE_RATE);
    const sAdmitted = round2((internazionalizzazione + qualificati) * TOSCANA_SPESE_GENERALI_RATE);
    personale = { admitted: pAdmitted, intensity: flat, contribution: round2(pAdmitted * (flat || 0)) };
    speseGenerali = { admitted: sAdmitted, intensity: flat, contribution: round2(sAdmitted * (flat || 0)) };
    contribution += personale.contribution + speseGenerali.contribution;
  }

  const totalAdmitted = round2(internazionalizzazione + qualificati + (personale?.admitted || 0) + (speseGenerali?.admitted || 0));
  if (totalAdmitted > 0) {
    if (internazionalizzazione < totalAdmitted * TOSCANA_MIN_C_SHARE) {
      errors.push(`I servizi all'internazionalizzazione sono il ${pct(internazionalizzazione / totalAdmitted)} del progetto: devono essere almeno il ${pct(TOSCANA_MIN_C_SHARE)}.`);
    }
    if (qualificati > totalAdmitted * TOSCANA_MAX_B_SHARE) {
      errors.push(`I servizi qualificati sono il ${pct(qualificati / totalAdmitted)} del progetto: non possono superare il ${pct(TOSCANA_MAX_B_SHARE)}.`);
    }
    if (sizeKnown && totalAdmitted < TOSCANA_PROJECT_MIN[size]) {
      errors.push(`Il progetto è sotto l'importo minimo per la ${SIZE_LABELS[size].toLowerCase()} (${euroText(TOSCANA_PROJECT_MIN[size])}).`);
    }
    if (totalAdmitted > TOSCANA_PROJECT_MAX) errors.push(`Il progetto supera l'importo massimo (${euroText(TOSCANA_PROJECT_MAX)}).`);
    if (regime === 'deMinimis' && internazionalizzazione === 0) {
      errors.push("In de minimis le spese del personale sono obbligatorie: servono servizi all'internazionalizzazione su cui calcolarle.");
    }
  }
  let finalContribution = sizeKnown ? round2(contribution) : null;
  let cappedByDeMinimis = false;
  // In de minimis il contributo si ferma al De Minimis disponibile.
  if (regime === 'deMinimis' && finalContribution !== null && typeof deMinimisAvailable === 'number' && finalContribution > deMinimisAvailable) {
    notes.push(`Contributo limitato al De Minimis disponibile: ${euroText(deMinimisAvailable)} su ${euroText(finalContribution)} calcolati.`);
    finalContribution = Math.max(0, deMinimisAvailable);
    cappedByDeMinimis = true;
  }
  // Copertura patrimoniale PN / (CP - C): solo con Patrimonio netto e Crediti verso soci dell'ultimo bilancio.
  const last = financials?.last;
  let capitalRatio: number | null = null;
  const pn = last?.patrimonioNetto, crediti = last?.creditiSoci;
  if (typeof pn === 'number' && typeof crediti === 'number' && finalContribution !== null && totalAdmitted > 0) {
    const denominator = totalAdmitted - finalContribution;
    if (denominator > 0) {
      capitalRatio = (pn - crediti) / denominator;
      if (!(capitalRatio > TOSCANA_MIN_CAPITAL_RATIO)) {
        errors.push(`PN / (CP − C) è ${formatRatio(capitalRatio)}: deve essere maggiore di ${formatRatio(TOSCANA_MIN_CAPITAL_RATIO)}.`);
      }
    }
  }
  return { regime, items, internazionalizzazione, qualificati, personale, speseGenerali, totalAdmitted, contribution: finalContribution, cappedByDeMinimis, capitalRatio,
    financialReliability: totalAdmitted > 0 ? toscanaFinancialReliability(financials, totalAdmitted, finalContribution) : null, errors, notes };
}

/** Rapporto con due decimali alla maniera italiana (0,25). */
export const formatRatio = (v: number) => v.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Spese ammesse e contributo della simulazione, in regime de minimis e in GBER:
 * - ogni voce è ammessa fino al suo massimo, con l'intensità di aiuto della dimensione d'impresa;
 * - C.3 non è ammessa in de minimis; personale (10% di C) e spese generali (7% di C+B) solo in de minimis;
 * - servizi C almeno il 60% e servizi B al massimo il 25% del progetto; importo minimo per dimensione
 *   e massimo 150.000 €; in de minimis il contributo si ferma al De Minimis disponibile. Una regola non rispettata è un errore, non si corregge d'ufficio.
 */
export function toscanaCostCalculation(costs: ToscanaInternazCosts | undefined, size: CompanySizeCategory | '' | undefined, deMinimisAvailable?: number, financials?: ToscanaInternazFinancials): ToscanaCostCalculation {
  const c = costs || EMPTY_TOSCANA_COSTS;
  const amount = (id: string) => (c.selected.includes(id) ? c.amounts[id] || 0 : 0);
  const sum = (section: 'internazionalizzazione' | 'qualificati') => TOSCANA_COST_SECTIONS.find(s => s.id === section)!.items.reduce((t, i) => t + amount(i.id), 0);
  const internazionalizzazione = sum('internazionalizzazione');
  const qualificati = sum('qualificati');
  return {
    requested: { internazionalizzazione, qualificati, total: internazionalizzazione + qualificati },
    deMinimis: regimeResult('deMinimis', c, size, financials, deMinimisAvailable),
    gber: regimeResult('gber', c, size, financials),
  };
}

/** Codice della voce (C.1, B5.10…) dal suo id. */
export const toscanaCostCode = (id: string) => CODE_OF[id] || id;

// ---------------------------------------------------------------- punteggio per graduatoria

export const TOSCANA_EMERGING_MARKETS = [
  'Turchia', 'Cina', 'Emirati Arabi Uniti', 'Messico', 'Arabia Saudita', 'Brasile', 'India', 'Sudafrica', 'Algeria',
  'Sud Est asiatico', 'Balcani occidentali', 'Africa', 'America Latina', 'Asia centrale',
];

export const TOSCANA_EXTRA_UE_OPTIONS: { value: 'nessuno' | 'uno' | 'due_o_piu'; label: string }[] = [
  { value: 'nessuno', label: 'Nessuno' },
  { value: 'uno', label: '1' },
  { value: 'due_o_piu', label: '2 o più' },
];

export const TOSCANA_EXPORT_SHARE_OPTIONS: { value: 'fino_20' | 'da_20_a_40' | 'oltre_40'; label: string }[] = [
  { value: 'fino_20', label: '≤ 20%' },
  { value: 'da_20_a_40', label: '> 20% e ≤ 40%' },
  { value: 'oltre_40', label: '> 40%' },
];

/** Incrementi dei dipendenti a tempo indeterminato entro il termine del progetto (id senza punti). */
export const TOSCANA_HIRING_OPTIONS: { id: string; label: string }[] = [
  { id: 'almeno_2', label: 'Almeno 2 dipendenti' },
  { id: 'giovane', label: 'Almeno 1 giovane' },
  { id: 'donna', label: 'Almeno 1 donna' },
  { id: 'almeno_1', label: 'Almeno 1 dipendente' },
  { id: 'nessuno', label: 'Nessun incremento occupazionale' },
];

/** 'Nessun incremento occupazionale' esclude gli incrementi (e viceversa): vale l'ultima scelta fatta. */
export function toggleToscanaHiring(current: string[], next: string[]): string[] {
  const added = next.find(id => !current.includes(id));
  if (added === 'nessuno') return ['nessuno'];
  return added ? next.filter(id => id !== 'nessuno') : next;
}

/**
 * Toglie le risposte che non valgono più dopo un cambio: mercati emergenti solo con "Sì", quota di export solo
 * con 1 o più Paesi extra-UE, comune solo se appartiene alla provincia scelta.
 */
export function normalizeToscanaScoring(s: ToscanaInternazScoring, comuniOf: (province: string) => string[]): ToscanaInternazScoring {
  const out: ToscanaInternazScoring = { ...s };
  if (out.emergingMarkets !== 'si') delete out.emergingMarketsList;
  if (out.extraUeCountries !== 'uno' && out.extraUeCountries !== 'due_o_piu') delete out.extraUeExportShare;
  if (!out.province) delete out.province;
  if (out.comune && (!out.province || !comuniOf(out.province).includes(out.comune))) delete out.comune;
  return out;
}

// ---------------------------------------------------------------- griglia dei punteggi

/** Comune nelle aree interne o colpite da calamità naturale (elenchi in src/data/toscanaSpecialAreas.ts). */
export function isToscanaSpecialArea(province?: string, comune?: string): boolean {
  return Boolean(province && comune && TOSCANA_SPECIAL_AREA_COMUNI[`${province}|${comune}`]);
}

/** Punteggio minimo per essere ammessi in graduatoria. */
export const TOSCANA_MIN_SCORE = 14;

export interface ToscanaScoreLine {
  key: 'efficacia' | 'efficienza' | 'utilita' | 'sostenibilita' | 'giovanile' | 'legalita' | 'localizzazione' | 'occupazione';
  label: string;
  points: number;
  max: number;
  detail: string;   // perché quel punteggio
}

/**
 * Sostenibilità: ((PNn × 0,65) + (PNn-1 × 0,35)) / (CP − C), con PN = patrimonio netto − crediti verso soci
 * di ciascun bilancio. null se manca uno dei quattro valori o se CP − C non è positivo.
 */
export function toscanaSustainabilityRatio(financials: ToscanaInternazFinancials | undefined, totalAdmitted: number, contribution: number | null): number | null {
  const l = financials?.last, p = financials?.previous;
  if (contribution === null || !isNum(l?.patrimonioNetto) || !isNum(l?.creditiSoci) || !isNum(p?.patrimonioNetto) || !isNum(p?.creditiSoci)) return null;
  const d = totalAdmitted - contribution;
  if (!(d > 0)) return null;
  return weighted(l!.patrimonioNetto! - l!.creditiSoci!, p!.patrimonioNetto! - p!.creditiSoci!) / d;
}

/**
 * Punteggio per la graduatoria in un regime: efficacia ed efficienza contano i servizi ammessi nel regime con importo
 * maggiore di zero, la sostenibilità dipende da CP − C del regime.
 * Risposte mancanti = 0 punti.
 */
export function toscanaScore(
  sim: Pick<ToscanaInternazSimulation, 'costs' | 'scoring' | 'financials'>,
  regime: ToscanaRegimeResult
): { lines: ToscanaScoreLine[]; total: number; max: number } {
  const s = sim.scoring || {};
  // Servizi attivati: spuntati, ammessi nel regime (C.3 no in de minimis) e con importo maggiore di zero.
  const selected = Object.keys(regime.items).filter(id => regime.items[id].admitted > 0);
  const lines: ToscanaScoreLine[] = [];

  const n = selected.length;
  lines.push({ key: 'efficacia', label: 'Efficacia', max: 12, points: n >= 3 ? 12 : n === 2 ? 8 : n === 1 ? 2 : 0, detail: n === 0 ? 'Nessun servizio attivato' : n === 1 ? '1 servizio attivato' : `${n} servizi attivati` });

  const b56 = selected.some(id => id.startsWith('b5_') || id.startsWith('b6_'));
  const b3 = selected.some(id => id.startsWith('b3_'));
  lines.push({ key: 'efficienza', label: 'Efficienza', max: 3, points: b56 ? 3 : b3 ? 2 : 0, detail: b56 ? 'Servizi qualificati B5 o B6' : b3 ? 'Servizi qualificati B3' : 'Nessun servizio qualificato' });

  // Utilità: mercati emergenti (6 punti) + Paesi extra-UE coinvolti (fino a 6 punti), sommati.
  let emerging = { points: 0, detail: 'Mercati emergenti: risposta mancante' };
  if (s.emergingMarkets === 'si' && (s.emergingMarketsList?.length || 0) > 0) emerging = { points: 6, detail: `Mercati emergenti: ${s.emergingMarketsList!.join(', ')}` };
  else if (s.emergingMarkets === 'si') emerging = { points: 0, detail: 'Nessun mercato emergente selezionato' };
  else if (s.emergingMarkets === 'no') emerging = { points: 0, detail: 'Nessun mercato emergente' };
  let extraUe = { points: 0, detail: 'Paesi extra-UE: risposta mancante' };
  if (s.extraUeCountries === 'nessuno') extraUe = { points: 0, detail: 'Nessun Paese extra-UE coinvolto' };
  else if (s.extraUeCountries === 'uno' || s.extraUeCountries === 'due_o_piu') {
    const two = s.extraUeCountries === 'due_o_piu';
    const share = TOSCANA_EXPORT_SHARE_OPTIONS.find(o => o.value === s.extraUeExportShare);
    const pts = !share ? 0 : s.extraUeExportShare === 'fino_20' ? (two ? 6 : 5) : s.extraUeExportShare === 'da_20_a_40' ? (two ? 4 : 3) : (two ? 2 : 1);
    extraUe = { points: pts, detail: `${two ? '2 o più Paesi' : '1 Paese'} extra-UE, ${share ? `export extra-UE ${share.label}` : 'quota di export non indicata'}` };
  }
  lines.push({ key: 'utilita', label: 'Utilità', max: 12, points: emerging.points + extraUe.points, detail: `${emerging.detail} (${emerging.points}) · ${extraUe.detail} (${extraUe.points})` });

  const ratio = toscanaSustainabilityRatio(sim.financials, regime.totalAdmitted, regime.contribution);
  lines.push({
    key: 'sostenibilita', label: 'Sostenibilità', max: 6,
    points: ratio === null ? 0 : ratio >= 0.5 ? 6 : ratio >= 0.35 ? 4 : ratio >= 0.2 ? 2 : 0,
    detail: ratio === null ? 'Servono patrimonio netto e crediti verso soci di entrambi i bilanci, spese e contributo' : `PN pesato / (CP − C) = ${formatRatio(ratio)}`,
  });

  lines.push({ key: 'giovanile', label: 'Impresa giovanile o femminile', max: 2, points: s.youthOrFemale === 'si' ? 2 : 0, detail: s.youthOrFemale === 'si' ? 'Sì' : s.youthOrFemale === 'no' ? 'No' : 'Risposta mancante' });
  lines.push({ key: 'legalita', label: 'Rating di legalità e parità di genere', max: 2, points: s.legalityAndGender === 'si' ? 2 : 0, detail: s.legalityAndGender === 'si' ? 'Sì' : s.legalityAndGender === 'no' ? 'No' : 'Risposta mancante' });

  const special = isToscanaSpecialArea(s.province, s.comune);
  lines.push({ key: 'localizzazione', label: 'Localizzazione in aree interne o colpite da calamità naturale', max: 2, points: special ? 2 : 0, detail: !s.comune ? 'Comune non indicato' : special ? `${s.comune}: negli elenchi` : `${s.comune}: non negli elenchi` });

  const hiring = s.hiring || [];
  const strong = hiring.some(h => h === 'almeno_2' || h === 'giovane' || h === 'donna');
  lines.push({
    key: 'occupazione', label: 'Incremento occupazionale', max: 6,
    points: strong ? 6 : hiring.includes('almeno_1') ? 4 : 0,
    detail: hiring.length === 0 ? 'Risposta mancante' : TOSCANA_HIRING_OPTIONS.filter(o => hiring.includes(o.id)).map(o => o.label).join(', '),
  });

  return { lines, total: lines.reduce((t, l) => t + l.points, 0), max: lines.reduce((t, l) => t + l.max, 0) };
}
