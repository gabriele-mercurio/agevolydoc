/**
 * Collaudo della lettura delle schede di Incentivi Italia (src/utils/incentiviScheda.ts).
 * Esegue: npm run check:bandi
 * Usa una scheda di esempio con la stessa struttura del portale (incentivitalia.gov.it/incentivo/<n>).
 * Se il portale cambia le etichette o l'ordine, questo collaudo va aggiornato insieme al lettore.
 */
import { canonicalIncentiviUrl, isIncentiviSchedaUrl, italianDateToIso, parseIncentiviScheda } from '../src/utils/incentiviScheda';

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log('OK  ' + name); } else { failed++; console.log('KO  ' + name, detail ?? ''); }
}

// ---- indirizzi
check('scheda del nuovo portale accettata', isIncentiviSchedaUrl('https://www.incentivitalia.gov.it/incentivo/115844'));
check('senza www e con barra finale accettata', isIncentiviSchedaUrl('https://incentivitalia.gov.it/incentivo/115844/'));
check('vecchio sito rifiutato', !isIncentiviSchedaUrl('https://www.incentivi.gov.it/it/catalogo/bando-x'));
check('altro dominio rifiutato', !isIncentiviSchedaUrl('https://evil.example/incentivo/115844'));
check('http rifiutato', !isIncentiviSchedaUrl('http://www.incentivitalia.gov.it/incentivo/115844'));
check('pagina non numerica rifiutata', !isIncentiviSchedaUrl('https://www.incentivitalia.gov.it/incentivo/abc'));
check('indirizzo canonico senza parametri', canonicalIncentiviUrl('https://incentivitalia.gov.it/incentivo/115844/?a=1') === 'https://www.incentivitalia.gov.it/incentivo/115844');

// ---- scheda di esempio (struttura del portale)
const li = (t: string) => `<div>${t}</div>`;
const html = `<html><head><title>Bando turismo - Edizione 2026 | Incentivi Italia</title></head><body>
<h1>Bando turismo - Edizione 2026</h1>
${li('Data ultimo aggiornamento: 27/11/2026')}
${li('In evidenza')}${li('Apertura')}${li('27/01/2027')}${li('Chiusura')}${li('16/02/2027')}
${li('Forma agevolazione:')}${li('Contributo/Fondo perduto')}
${li('Scheda incentivo')}${li("Cos'è")}${li('A chi si rivolge')}${li('Cosa prevede')}${li('Termini di scadenza')}${li('Beneficiari')}${li('Dettagli')}
${li("Cos'è")}${li('Descrizione del bando.')}
${li('A chi si rivolge')}${li('Strutture alberghiere')}${li('Case vacanze')}
${li('Cosa prevede')}${li('Contributo a fondo perduto del 40%.')}
${li('Termini di scadenza')}${li('Apertura')}${li('27/01/2027')}${li('Chiusura')}${li('16/02/2027')}
${li('Beneficiari')}${li('Tipologia soggetto')}${li('Impresa, Impresa - SU/PMI innovativa')}${li('Dimensione')}${li('Microimpresa, Piccola Impresa')}
${li('Dettagli')}${li('Dati progetto')}<div>Dati progetto<span>Obiettivo - Finalità</span></div>${li('Sostegno investimenti')}
${li('Forma agevolazione')}${li('Contributo/Fondo perduto')}${li('Agevolazione concedibile')}${li('Fino a 250.000,00 €')}
${li('Costi ammessi')}${li('Fabbricati e terreni;')}${li('Impianti/Macchinari')}
${li('Spesa ammessa')}${li('Fino a 27.000.000,00 €')}${li('Incentivo cumulabile')}${li('NO')}${li('Stanziamento incentivo')}${li('27.000.000,00 €')}
${li('Dati territoriali')}<div>Dati territoriali<span>Settori attività</span></div>${li('Turismo')}${li('ATECO')}${li('Tutti i settori')}${li('Regioni')}${li('Emilia-Romagna')}
${li('Dati amministrativi')}<div>Dati amministrativi<span>Amministrazione responsabile</span></div>${li('Regione X')}${li('Soggetto gestore')}${li('Regione X - Direzione')}
${li('Base normativa primaria')}${li('DGR 1993/2026')}${li('Base normativa secondaria')}${li('Provvedimento attuativo')}${li('DGR 1993/2026')}
${li('Link sito di riferimento')}<a href="https://fesr.example.it/bando-turismo">https://fesr.example.it/bando…</a>
${li('Incentivi suggeriti')}${li('Altro bando')}
</body></html>`;
const s = parseIncentiviScheda(html);

check('titolo', s.title === 'Bando turismo - Edizione 2026', s.title);
check('ultimo aggiornamento', s.lastUpdate === '27/11/2026', s.lastUpdate);
check('apertura', s.openingDate === '27/01/2027', s.openingDate);
check('chiusura', s.closingDate === '16/02/2027', s.closingDate);
check("cos'è", s.whatIs === 'Descrizione del bando.', s.whatIs);
check('a chi si rivolge (righe a capo)', s.whoFor === 'Strutture alberghiere\nCase vacanze', s.whoFor);
check('cosa prevede', s.whatProvides === 'Contributo a fondo perduto del 40%.', s.whatProvides);
check('tipologia soggetto', s.subjectType === 'Impresa, Impresa - SU/PMI innovativa', s.subjectType);
check('dimensione', s.companySize === 'Microimpresa, Piccola Impresa', s.companySize);
check('obiettivo (titolo del gruppo incollato)', s.objective === 'Sostegno investimenti', s.objective);
check('forma agevolazione', s.supportForm === 'Contributo/Fondo perduto', s.supportForm);
check('importi con decimali intatti', s.grantableAid === 'Fino a 250.000,00 €' && s.eligibleSpend === 'Fino a 27.000.000,00 €' && s.allocation === '27.000.000,00 €', [s.grantableAid, s.eligibleSpend, s.allocation]);
check('costi ammessi (elenco unito)', s.eligibleCosts === 'Fabbricati e terreni; Impianti/Macchinari', s.eligibleCosts);
check('settori, ATECO, regioni', s.sectors === 'Turismo' && s.ateco === 'Tutti i settori' && s.regions === 'Emilia-Romagna', [s.sectors, s.ateco, s.regions]);
check('soggetto gestore', s.manager === 'Regione X - Direzione', s.manager);
check('base normativa primaria e provvedimento', s.primaryLegalBasis === 'DGR 1993/2026' && s.implementingAct === 'DGR 1993/2026', [s.primaryLegalBasis, s.implementingAct]);
check('base normativa secondaria vuota resta assente', s.secondaryLegalBasis === undefined, s.secondaryLegalBasis);
check('sito di riferimento: indirizzo completo dal link', s.referenceSite === 'https://fesr.example.it/bando-turismo', s.referenceSite);
check('"Incentivo cumulabile" non finisce in altri campi', !Object.values(s).includes('NO'));
check('data in formato ISO', italianDateToIso(s.closingDate) === '2027-02-16');
check('pagina senza scheda: nessun dato oltre al titolo', Object.keys(parseIncentiviScheda('<html><body><h1>Errore</h1></body></html>')).join() === 'title');

console.log(`\n${passed} controlli superati, ${failed} falliti.`);
process.exit(failed ? 1 : 0);
