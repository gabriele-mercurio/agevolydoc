// Collaudo della simulazione Internazionalizzazione Toscana (src/utils/toscanaInternaz.ts).   npm run check:toscana
import { ATECO_2025 } from '../src/data/ateco2025';
import { TOSCANA_PROVINCES } from '../src/data/toscanaComuni';
import { TOSCANA_SPECIAL_AREA_COMUNI } from '../src/data/toscanaSpecialAreas';
import { TOSCANA_ATECO_NOT_ELIGIBLE } from '../src/data/toscanaInternazAteco';
import { atecoEligibility, defaultsFromCompany, financialsDefaults, TOSCANA_COST_RULES, TOSCANA_COST_SECTIONS, toscanaCostCalculation, toscanaEconomicReliability, toscanaFinancialReliability, normalizeToscanaScoring, TOSCANA_EMERGING_MARKETS, toggleToscanaHiring, isToscanaSpecialArea, toscanaScore, evaluateToscanaEligibility, normalizeAteco, TOSCANA_REQUIREMENTS } from '../src/utils/toscanaInternaz';
import type { ManagedCompany, ToscanaInternazRequirement, ToscanaInternazScoring } from '../src/types';

let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };
const known = new Set(ATECO_2025.map(([c]) => c));

// tabella (Allegato A, DGR 704/2025)
expect('250 codici non ammissibili', TOSCANA_ATECO_NOT_ELIGIBLE.size === 250, String(TOSCANA_ATECO_NOT_ELIGIBLE.size));
expect('tutti i non ammissibili sono codici ATECO 2025', [...TOSCANA_ATECO_NOT_ELIGIBLE].every(c => known.has(c)));
expect('62.10.00 (software) ammissibile', atecoEligibility('62.10.00', known) === 'ammissibile');
expect('25.62.00 (serrature) ammissibile', atecoEligibility('25.62.00', known) === 'ammissibile');
expect('01.11.00 (cereali) non ammissibile', atecoEligibility('01.11.00', known) === 'non_ammissibile');
expect('64.19.10 non ammissibile', atecoEligibility('64.19.10', known) === 'non_ammissibile');
expect('ATECO 2007 inesistente nel 2025: non trovato', atecoEligibility('70.22.09', known) === 'non_trovato');
expect('codice incompleto: non trovato', atecoEligibility('62.10', known) === 'non_trovato');
expect('codice mancante', atecoEligibility('', known) === 'mancante');
expect('formato senza punti', normalizeAteco('621000') === '62.10.00' && atecoEligibility('621000', known) === 'ammissibile');

// esito complessivo
const all = Object.fromEntries(TOSCANA_REQUIREMENTS.map(r => [r.key, true])) as Record<ToscanaInternazRequirement, boolean>;
let r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: 'piccola', requirements: all }, known);
expect('tutto in regola: ammissibile', r.eligible && r.reasons.length === 0);
r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: 'micro', requirements: all }, known);
expect('micro impresa ammessa', r.eligible);
r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: 'media', requirements: all }, known);
expect('media impresa ammessa', r.eligible && r.sizeOk === true);
r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: 'grande', requirements: all }, known);
expect('grande impresa non ammessa', !r.eligible && r.sizeOk === false);
r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: '', requirements: all }, known);
expect('dimensione non indicata: non ammissibile', !r.eligible && r.sizeOk === null);
r = evaluateToscanaEligibility({ atecoCode: '01.11.00', size: 'piccola', requirements: all }, known);
expect('ATECO non ammissibile: non ammissibile', !r.eligible && r.ateco === 'non_ammissibile');
r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: 'piccola', requirements: { ...all, durc: false } }, known);
expect('un requisito non spuntato: non ammissibile', !r.eligible && r.missingRequirements.join() === 'durc');
r = evaluateToscanaEligibility({ atecoCode: '62.10.00', size: 'piccola', requirements: {} }, known);
expect('nessun requisito spuntato: mancano tutti', r.missingRequirements.length === TOSCANA_REQUIREMENTS.length);

// valori di partenza dall'azienda
const company = { atecoCode: '62.10.00', companySizeAnalysis: { category: 'micro' } } as unknown as ManagedCompany;
let d = defaultsFromCompany(company);
expect('default: ATECO dai Dati anagrafici e dimensione dal calcolo', d.atecoCode === '62.10.00' && d.size === 'micro' && d.sizeFromCalculation);
d = defaultsFromCompany({ atecoCode: '' } as unknown as ManagedCompany);
expect('senza dati: tutto vuoto, niente valori inventati', d.atecoCode === '' && d.size === '' && !d.sizeFromCalculation);

// dati di bilancio di partenza dal Rating MCC
const mcc = { mccRatingAnalysis: { input: {
  exerciseT: { year: 2025, sp01_crediti_soci: 0, sp15_patrimonio_netto: 500000, ce06_totale_valore_produzione: 2000000, ce01_ricavi_vendite: 1900000, ce18_totale_costi_produzione: 1800000, ce13_totale_ammortamenti_svalutazioni: 90000 },
  exerciseTMinus1: { year: 2024, sp15_patrimonio_netto: 450000, ce06_totale_valore_produzione: 1700000, ce01_ricavi_vendite: 1650000 },
} } } as unknown as ManagedCompany;
let fin = financialsDefaults(mcc);
expect('ultimo bilancio dal Rating MCC', fin.last.year === 2025 && fin.last.creditiSoci === 0 && fin.last.patrimonioNetto === 500000 && fin.last.valoreProduzione === 2000000 && fin.last.ricavi === 1900000 && fin.last.costiProduzione === 1800000 && fin.last.ammortamenti === 90000);
expect('penultimo: anche il patrimonio netto, solo le voci presenti', fin.previous.year === 2024 && fin.previous.patrimonioNetto === 450000 && fin.previous.valoreProduzione === 1700000 && fin.previous.ricavi === 1650000 && !('costiProduzione' in fin.previous) && !('creditiSoci' in fin.previous));
fin = financialsDefaults({} as ManagedCompany);
expect('senza Rating MCC: tutto vuoto', Object.keys(fin.last).length === 0 && Object.keys(fin.previous).length === 0);
fin = financialsDefaults(mcc, { last: { ricavi: 5 }, previous: {} });
expect('dati già salvati prevalgono sul Rating MCC', fin.last.ricavi === 5 && fin.last.patrimonioNetto === undefined);

// costi del progetto
expect('5 servizi all\'internazionalizzazione e 20 servizi qualificati', TOSCANA_COST_SECTIONS[0].items.length === 5 && TOSCANA_COST_SECTIONS[1].items.length === 20);
const ids = TOSCANA_COST_SECTIONS.flatMap(s => s.items.map(i => i.id));
expect('id delle voci unici e senza punti', new Set(ids).size === ids.length && ids.every(id => !id.includes('.')));
expect('ogni voce ha massimo e intensità', ids.every(id => TOSCANA_COST_RULES[id]?.max > 0 && TOSCANA_COST_RULES[id].intensity.length === 3));

// C1 30.000 + C2 20.000 + B5.10 10.000, piccola impresa
let calc = toscanaCostCalculation({ selected: ['c1', 'c2', 'b5_10'], amounts: { c1: 30000, c2: 20000, b5_10: 10000, c3: 999 } }, 'piccola');
expect('importi indicati: solo le voci spuntate', calc.requested.internazionalizzazione === 50000 && calc.requested.qualificati === 10000 && calc.requested.total === 60000);
expect('GBER: niente personale né spese generali', calc.gber.personale === null && calc.gber.speseGenerali === null && calc.gber.totalAdmitted === 60000);
expect('GBER: contributo con le intensità della piccola', calc.gber.contribution === 30000 * 0.30 + 20000 * 0.35 + 10000 * 0.40, String(calc.gber.contribution));
expect('de minimis: personale 10% di C e spese generali 7% di C+B', calc.deMinimis.personale?.admitted === 5000 && calc.deMinimis.speseGenerali?.admitted === 4200 && calc.deMinimis.totalAdmitted === 69200);
expect('de minimis: contributo', calc.deMinimis.contribution === 9000 + 7000 + 4000 + 5000 * 0.30 + 4200 * 0.30, String(calc.deMinimis.contribution));
expect('regole rispettate: nessun errore', calc.gber.errors.length === 0 && calc.deMinimis.errors.length === 0, [...calc.gber.errors, ...calc.deMinimis.errors].join(' | '));

calc = toscanaCostCalculation({ selected: ['c1', 'c3'], amounts: { c1: 50000, c3: 30000 } }, 'micro');
expect('importo oltre il massimo della voce: conta fino al massimo (errore solo accanto al campo)', calc.gber.items.c1.admitted === 40000 && !calc.gber.errors.some(e => e.startsWith('C.1')) && !calc.deMinimis.errors.some(e => e.startsWith('C.1')));
expect('C.3 esclusa in de minimis, ammessa in GBER', !calc.deMinimis.items.c3 && calc.gber.items.c3.admitted === 30000 && calc.deMinimis.notes.some(n => n.startsWith('C.3')));

calc = toscanaCostCalculation({ selected: ['c1', 'b3_1'], amounts: { c1: 20000, b3_1: 20000 } }, 'media');
expect('servizi C sotto il 60% e B sopra il 25%: errori', calc.gber.errors.length === 2, calc.gber.errors.join(' | '));
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 15000 } }, 'media');
expect('sotto il minimo della media impresa (20.000)', calc.gber.errors.some(e => e.includes('minimo')));
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 15000 } }, 'piccola');
expect('sopra il minimo della piccola impresa (12.500)', !calc.gber.errors.some(e => e.includes('minimo')));
calc = toscanaCostCalculation({ selected: ['c1', 'c2', 'c3', 'c4', 'c5'], amounts: { c1: 40000, c2: 50000, c3: 120000, c4: 40000, c5: 40000 } }, 'micro');
expect("sopra l'importo massimo (150.000)", calc.gber.errors.some(e => e.includes('massimo')));
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 40000 } }, 'micro', 5000);
expect('de minimis: contributo fermato al disponibile', calc.deMinimis.contribution === 5000 && calc.deMinimis.cappedByDeMinimis && calc.deMinimis.errors.length === 0 && calc.gber.contribution === 16000);
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 40000 } }, 'micro', 50000);
expect('de minimis: contributo entro il disponibile invariato', !calc.deMinimis.cappedByDeMinimis && calc.deMinimis.contribution === 16000 + 4000 * 0.35 + 2800 * 0.35);
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 40000 } }, '');
expect('dimensione non indicata: niente contributo', calc.gber.contribution === null && calc.deMinimis.contribution === null && calc.gber.totalAdmitted === 40000);
// PN / (CP - C): C1 40.000 micro → GBER CP 40.000, C 16.000, CP-C 24.000
const fin2 = (patrimonioNetto: number, creditiSoci: number) => ({ last: { patrimonioNetto, creditiSoci }, previous: {} });
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 40000 } }, 'micro', undefined, fin2(10000, 1000));
expect('PN/(CP-C) = 9.000 / 24.000 = 0,375: nessun errore', Math.abs((calc.gber.capitalRatio ?? 0) - 0.375) < 1e-9 && calc.gber.errors.length === 0);
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 40000 } }, 'micro', undefined, fin2(5000, 1000));
expect('PN/(CP-C) = 4.000 / 24.000 sotto 0,2: errore', (calc.gber.capitalRatio ?? 1) < 0.2 && calc.gber.errors.some(e => e.startsWith('PN')));
calc = toscanaCostCalculation({ selected: ['c1'], amounts: { c1: 40000 } }, 'micro', undefined, { last: { patrimonioNetto: 5000 }, previous: {} });
expect('senza crediti verso soci: nessun calcolo', calc.gber.capitalRatio === null && calc.deMinimis.capitalRatio === null);
// affidabilità economica: EBITn 100.000, EBITn-1 50.000, Sn 1.000.000, Sn-1 800.000 → 82.500 / 930.000
const rel = (vpN: number, cpN: number, sN: number) => toscanaEconomicReliability({ last: { valoreProduzione: vpN, costiProduzione: cpN, ricavi: sN }, previous: { valoreProduzione: 850000, costiProduzione: 800000, ricavi: 800000 } });
let er = rel(1100000, 1000000, 1000000);
expect('affidabilità economica 0,0887: verificata', !!er && Math.abs(er.value - 82500 / 930000) < 1e-12 && er.ok);
er = rel(1000000, 1000000, 1000000);
expect('affidabilità economica 17.500 / 930.000 = 0,0188: non verificata', !!er && er.value < 0.02 && !er.ok);
expect('affidabilità economica: manca una voce, nessun calcolo', toscanaEconomicReliability({ last: { valoreProduzione: 1, costiProduzione: 1, ricavi: 1 }, previous: { valoreProduzione: 1, ricavi: 1 } }) === null);
// affidabilità economico-finanziaria, D = CP - C = 100.000
const ff = (vpN: number, cpN: number, sN: number, amN?: number, amN1?: number) => ({
  last: { valoreProduzione: vpN, costiProduzione: cpN, ricavi: sN, ammortamenti: amN },
  previous: { valoreProduzione: 850000, costiProduzione: 800000, ricavi: 800000, ammortamenti: amN1 },
});
let fr = toscanaFinancialReliability(ff(1100000, 1000000, 1000000), 160000, 60000);
expect('EBIT pesato 82.500 / 100.000 = 0,825 > 0,2: verificata con EBIT', fr?.status === 'ebit' && Math.abs((fr.ebitRatio ?? 0) - 0.825) < 1e-12);
fr = toscanaFinancialReliability(ff(1100000, 1000000, 1000000), 1060000, 60000);
expect('EBIT pesato / 1.000.000 = 0,0825: si passa all\'EBITDA, senza B.10) dati mancanti', fr?.status === 'dati_mancanti' && Math.abs((fr.ebitRatio ?? 0) - 0.0825) < 1e-12);
fr = toscanaFinancialReliability(ff(1100000, 1000000, 1000000, 300000, 200000), 1060000, 60000);
expect('EBITDA pesato (82.500 + 265.000) / 1.000.000 = 0,3475 > 0,25: verificata con EBITDA', fr?.status === 'ebitda' && Math.abs((fr.ebitdaRatio ?? 0) - 0.3475) < 1e-12);
fr = toscanaFinancialReliability(ff(1000000, 1000000, 1000000, 10000, 10000), 160000, 60000);
expect('bilancio non verificato: niente EBIT, EBITDA pesato 27.500 / 100.000 = 0,275: verificata', fr?.ebitRatio === null && fr?.status === 'ebitda' && Math.abs((fr.ebitdaRatio ?? 0) - 0.275) < 1e-12);
fr = toscanaFinancialReliability(ff(1000000, 1000000, 1000000, 0, 0), 160000, 60000);
expect('EBITDA pesato 17.500 / 100.000 = 0,175: finanziamento 7.501 €', fr?.status === 'finanziamento' && fr.financing === 7501 && (17500 + fr.financing!) / 100000 > 0.25 && (17500 + fr.financing! - 1) / 100000 <= 0.25);
expect('senza EBIT dei due bilanci: nessun calcolo', toscanaFinancialReliability({ last: { valoreProduzione: 1 }, previous: {} }, 100, 10) === null);
// punteggio per graduatoria
expect('273 comuni in 10 province toscane', TOSCANA_PROVINCES.length === 10 && TOSCANA_PROVINCES.reduce((n, p) => n + p.comuni.length, 0) === 273);
expect('14 mercati emergenti', TOSCANA_EMERGING_MARKETS.length === 14);
const comuniOf = (sigla: string) => TOSCANA_PROVINCES.find(p => p.sigla === sigla)?.comuni || [];
let sc = normalizeToscanaScoring({ emergingMarkets: 'no', emergingMarketsList: ['Cina'], extraUeCountries: 'uno', extraUeExportShare: 'oltre_40' }, comuniOf);
expect('mercati emergenti No: niente elenco, restano Paesi extra-UE e quota', !sc.emergingMarketsList && sc.extraUeCountries === 'uno' && sc.extraUeExportShare === 'oltre_40');
sc = normalizeToscanaScoring({ ...sc, extraUeCountries: 'nessuno' }, comuniOf);
expect('nessun Paese extra-UE: niente quota di export', !sc.extraUeExportShare);
sc = normalizeToscanaScoring({ ...sc, emergingMarkets: 'si', emergingMarketsList: ['India'] }, comuniOf);
expect('mercati emergenti Sì: restano anche i Paesi extra-UE', sc.extraUeCountries === 'nessuno' && sc.emergingMarketsList?.join() === 'India');
sc = normalizeToscanaScoring({ province: 'PO', comune: 'Firenze' }, comuniOf);
expect("comune di un'altra provincia: tolto", sc.province === 'PO' && !sc.comune);
expect('comune della provincia: resta', normalizeToscanaScoring({ province: 'FI', comune: 'Firenze' }, comuniOf).comune === 'Firenze');
expect('Nessun incremento toglie gli incrementi', toggleToscanaHiring(['donna', 'giovane'], ['donna', 'giovane', 'nessuno']).join() === 'nessuno');
expect('un incremento toglie Nessun incremento', toggleToscanaHiring(['nessuno'], ['nessuno', 'donna']).join() === 'donna');
expect('togliere una spunta non cambia le altre', toggleToscanaHiring(['donna', 'giovane'], ['giovane']).join() === 'giovane');
// griglia dei punteggi
expect('aree interne o calamità: 229 comuni, tutti tra i comuni toscani', Object.keys(TOSCANA_SPECIAL_AREA_COMUNI).length === 229 && Object.keys(TOSCANA_SPECIAL_AREA_COMUNI).every(k => { const [sig, nome] = k.split('|'); return comuniOf(sig).includes(nome); }));
expect('Bagnone (area interna) e Prato (alluvione) negli elenchi, Siena no', isToscanaSpecialArea('MS', 'Bagnone') && isToscanaSpecialArea('PO', 'Prato') && !isToscanaSpecialArea('SI', 'Siena'));
expect('Tresana: solo DGR 690/2022', TOSCANA_SPECIAL_AREA_COMUNI['MS|Tresana'].includes('ai690') && !TOSCANA_SPECIAL_AREA_COMUNI['MS|Tresana'].includes('ai199'));
const pts = (sim: Parameters<typeof toscanaScore>[0], key: string) => {
  const c = toscanaCostCalculation(sim.costs, 'micro', undefined, sim.financials);
  return toscanaScore(sim, c.gber).lines.find(l => l.key === key)!.points;
};
const withServices = (selected: string[]) => ({ costs: { selected, amounts: Object.fromEntries(selected.map(id => [id, 1000])) } });
const dmPts = (sim: Parameters<typeof toscanaScore>[0], key: string) => toscanaScore(sim, toscanaCostCalculation(sim.costs, 'micro').deMinimis).lines.find(l => l.key === key)!.points;
expect('servizio spuntato senza importo: non conta', pts({ costs: { selected: ['c1', 'c2', 'b5_1'], amounts: { c1: 1000 } } }, 'efficacia') === 2 && pts({ costs: { selected: ['c1', 'b5_1'], amounts: { c1: 1000 } } }, 'efficienza') === 0);
expect('C.3: conta in GBER, non in de minimis', pts(withServices(['c1', 'c3']), 'efficacia') === 8 && dmPts(withServices(['c1', 'c3']), 'efficacia') === 2);
expect('efficacia 0/2/8/12', pts(withServices([]), 'efficacia') === 0 && pts(withServices(['c1']), 'efficacia') === 2 && pts(withServices(['c1', 'c2']), 'efficacia') === 8 && pts(withServices(['c1', 'c2', 'b3_1']), 'efficacia') === 12);
expect('efficienza: B3 2, B5/B6 3, nessuno 0', pts(withServices(['b3_1']), 'efficienza') === 2 && pts(withServices(['b3_1', 'b6_2']), 'efficienza') === 3 && pts(withServices(['c1']), 'efficienza') === 0);
const util = (scoring: ToscanaInternazScoring) => pts({ scoring }, 'utilita');
expect('utilità: mercato emergente 6, senza mercato scelto 0', util({ emergingMarkets: 'si', emergingMarketsList: ['Cina'] }) === 6 && util({ emergingMarkets: 'si', emergingMarketsList: [] }) === 0);
expect('utilità: mercati emergenti e Paesi extra-UE si sommano (6 + 6 = 12)', util({ emergingMarkets: 'si', emergingMarketsList: ['Cina'], extraUeCountries: 'due_o_piu', extraUeExportShare: 'fino_20' }) === 12 && util({ emergingMarkets: 'si', emergingMarketsList: ['India'], extraUeCountries: 'uno', extraUeExportShare: 'oltre_40' }) === 7);
expect('utilità: 2 o più Paesi 6/4/2', util({ emergingMarkets: 'no', extraUeCountries: 'due_o_piu', extraUeExportShare: 'fino_20' }) === 6 && util({ emergingMarkets: 'no', extraUeCountries: 'due_o_piu', extraUeExportShare: 'da_20_a_40' }) === 4 && util({ emergingMarkets: 'no', extraUeCountries: 'due_o_piu', extraUeExportShare: 'oltre_40' }) === 2);
expect('utilità: 1 Paese 5/3/1, nessuno 0', util({ emergingMarkets: 'no', extraUeCountries: 'uno', extraUeExportShare: 'fino_20' }) === 5 && util({ emergingMarkets: 'no', extraUeCountries: 'uno', extraUeExportShare: 'da_20_a_40' }) === 3 && util({ emergingMarkets: 'no', extraUeCountries: 'uno', extraUeExportShare: 'oltre_40' }) === 1 && util({ emergingMarkets: 'no', extraUeCountries: 'nessuno' }) === 0);
// sostenibilità: C1 40.000 micro in GBER → CP − C = 24.000
const sost = (pnN: number, pnN1: number) => pts({ costs: { selected: ['c1'], amounts: { c1: 40000 } }, financials: { last: { patrimonioNetto: pnN, creditiSoci: 0 }, previous: { patrimonioNetto: pnN1, creditiSoci: 0 } } }, 'sostenibilita');
expect('sostenibilità: ≥0,5 → 6, ≥0,35 → 4, ≥0,2 → 2, sotto → 0', sost(12000, 12000) === 6 && sost(8400, 8400) === 4 && sost(4800, 4800) === 2 && sost(4000, 4000) === 0);
expect('sostenibilità: senza crediti verso soci del penultimo, 0', pts({ costs: { selected: ['c1'], amounts: { c1: 40000 } }, financials: { last: { patrimonioNetto: 99999, creditiSoci: 0 }, previous: { patrimonioNetto: 99999 } } }, 'sostenibilita') === 0);
expect('giovanile, legalità, localizzazione: 2 punti', pts({ scoring: { youthOrFemale: 'si' } }, 'giovanile') === 2 && pts({ scoring: { legalityAndGender: 'si' } }, 'legalita') === 2 && pts({ scoring: { province: 'MS', comune: 'Bagnone' } }, 'localizzazione') === 2 && pts({ scoring: { province: 'SI', comune: 'Siena' } }, 'localizzazione') === 0);
expect('occupazione: 6 / 4 / 0', pts({ scoring: { hiring: ['donna'] } }, 'occupazione') === 6 && pts({ scoring: { hiring: ['almeno_1'] } }, 'occupazione') === 4 && pts({ scoring: { hiring: ['nessuno'] } }, 'occupazione') === 0);
expect('punteggio massimo 45', toscanaScore({}, toscanaCostCalculation(undefined, 'micro').gber).max === 45);
expect('nessun costo: tutto a zero, nessun errore', toscanaCostCalculation(undefined, 'micro').deMinimis.totalAdmitted === 0 && toscanaCostCalculation(undefined, 'micro').deMinimis.errors.length === 0);

console.log(`\n${ok} controlli superati, ${ko} falliti.`);
if (ko) process.exit(1);
