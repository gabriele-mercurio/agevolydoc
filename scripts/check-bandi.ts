// Collaudo dei bandi: lettura della scheda di incentivi.gov.it e modifiche proposte ai modelli.
//   npm run check:bandi
import { applyChangeToTemplate, bandoPhaseFor, diffChecklistAgainstTemplate, templateItemFromChecklistItem, withoutIgnoredChanges } from '../src/utils/bandi';
import { isIncentiviSchedaUrl, italianDateToIso, parseIncentiviScheda } from '../src/utils/incentiviScheda';
import type { BandoChange, ChecklistCustomTemplateItem, ChecklistDocumentItem } from '../src/types';

let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };

// ------------------------------------------------------------------ link
expect('link del catalogo accettato', isIncentiviSchedaUrl('https://www.incentivi.gov.it/it/catalogo/bando-si-40-2024-unioncamere-lombardia'));
expect('link senza www accettato', isIncentiviSchedaUrl('https://incentivi.gov.it/it/catalogo/avviso-step-molise/'));
expect('altro sito rifiutato', !isIncentiviSchedaUrl('https://www.incentivi.gov.it.example.com/it/catalogo/x'));
expect('http rifiutato', !isIncentiviSchedaUrl('http://www.incentivi.gov.it/it/catalogo/x'));
expect('pagina fuori dal catalogo rifiutata', !isIncentiviSchedaUrl('https://www.incentivi.gov.it/it/open-data'));
expect('testo non valido rifiutato', !isIncentiviSchedaUrl('bando si 4.0'));

// ------------------------------------------------------------------ lettura della scheda
// Stessa struttura delle schede reali (righe di testo in blocchi HTML), contenuto di prova.
const html = `<html><head><title>Bando Prova 2026 | Incentivi</title></head><body><main>
<h1>Bando Prova 2026</h1>
<div>COD Incentivo RNA</div><div>1234</div><div>ID Bando</div><div>99</div>
<div>Stato INCENTIVO</div><div>Attivo</div>
<div>Data apertura</div><div>01/03/2026</div><div>Data chiusura</div><div>30/06/2026</div>
<div>Note</div><p>Domande dalle ore 10.00.</p><p>Fino a esaurimento risorse.</p><div>Vai al sito</div>
<div>Ultimo aggiornamento: 15/02/2026</div>
<h2>Cos'è</h2><p>Contributi per l&#039;innovazione.</p><h2>A chi si rivolge</h2><p>PMI</p><h2>Cosa prevede</h2><p>50% delle spese</p>
<div>Scopri i dettagli</div><div>Ulteriori Dettagli</div>
<div>Obiettivo - Finalità</div><div>Innovazione e ricerca -</div><div>Digitalizzazione</div>
<div>Forma agevolazione</div><div>Contributo/Fondo perduto</div>
<div>Spesa ammessa (min-max)</div><div>Da 10.000 €</div><div>a 50.000 €</div>
<div>Dimensione</div><div>Microimpresa ,</div><div>Piccola Impresa</div>
<div>Comuni</div><div>--</div>
<div>Soggetto gestore</div><div>Camera di Commercio</div>
<div>Sito di riferimento</div><a href="https://www.esempio.it/bandi/prova-2026-dettaglio">https://www.esempio.it/bandi/prova-2026-det…</a>
<div>Approfondisci</div><div>Potrebbero interessarti anche</div>
</main></body></html>`;
const s = parseIncentiviScheda(html);
expect('titolo', s.title === 'Bando Prova 2026', s.title);
expect('codice RNA e ID bando', s.rnaCode === '1234' && s.bandoId === '99');
expect('date', s.openingDate === '01/03/2026' && s.closingDate === '30/06/2026');
expect('note su più paragrafi', s.notes === 'Domande dalle ore 10.00.\nFino a esaurimento risorse.', JSON.stringify(s.notes));
expect('ultimo aggiornamento', s.lastUpdate === '15/02/2026');
expect("cos'è con apostrofo", s.whatIs === "Contributi per l'innovazione.", s.whatIs);
expect('finalità su più righe', s.objective === 'Innovazione e ricerca - Digitalizzazione', s.objective);
expect('spesa ammessa', s.eligibleSpend === 'Da 10.000 € a 50.000 €', s.eligibleSpend);
expect('elenco dimensioni', s.companySize === 'Microimpresa, Piccola Impresa', s.companySize);
expect('"--" resta vuoto', s.municipalities === undefined);
expect('campo assente resta vuoto', s.ateco === undefined && s.allocation === undefined && s.car === undefined);
expect('sito di riferimento completo dal link', s.referenceSite === 'https://www.esempio.it/bandi/prova-2026-dettaglio', s.referenceSite);
expect('data per la scadenza', italianDateToIso(s.closingDate) === '2026-06-30' && italianDateToIso('entro giugno') === undefined);
const empty = parseIncentiviScheda('<html><body><p>Pagina qualsiasi</p></body></html>');
expect('pagina qualsiasi: nessun dato', Object.keys(empty).length === 0, JSON.stringify(empty));

// ------------------------------------------------------------------ fasi
expect('modello per Domanda e rendicontazioni', bandoPhaseFor('domanda') === 'domanda' && bandoPhaseFor('rendicontazione_intermedia') === 'rendicontazione_intermedia' && bandoPhaseFor('rendicontazione_finale') === 'rendicontazione_finale');
expect('nessun modello per Altro', bandoPhaseFor('altro') === null && bandoPhaseFor(undefined) === null);

// ------------------------------------------------------------------ modifiche proposte
const tpl: ChecklistCustomTemplateItem[] = [
  { id: 't1', key: 'visura_camerale', category: 'SOCIETARI', title: 'Visura camerale', description: '', required: true, isMasterCompanyDoc: true },
  { id: 't2', category: 'PROGETTO', title: 'Preventivi', description: 'Almeno due', required: true },
  { id: 't3', category: 'PROGETTO', title: 'Relazione tecnica', description: '', required: false },
];
const doc = (d: Partial<ChecklistDocumentItem>): ChecklistDocumentItem => ({
  id: 'doc_' + Math.random().toString(36).slice(2), category: 'PROGETTO', title: '', description: '', required: false, status: 'verificato', ...d,
});
const phase: ChecklistDocumentItem[] = [
  // visura: stessa struttura, ma con file, stato, scadenza e note dell'azienda → nessuna modifica
  doc({ key: 'visura_camerale', category: 'SOCIETARI', title: 'Visura camerale', required: true, isMasterCompanyDoc: true, sourceItemId: 't1',
        uploadedFile: { name: 'visura.pdf', uploadedAt: '2026-01-01' }, expiryDate: '2026-07-01', notes: 'precaricato dall\'archivio aziendale' }),
  // preventivi: diventano "da firmare" e cambia la descrizione
  doc({ title: 'Preventivi', description: 'Almeno tre', required: true, requiresSignature: true, sourceItemId: 't2' }),
  // relazione tecnica tolta; aggiunto il DURC
  doc({ title: 'DURC', description: 'In corso di validità', required: true }),
];
const changes = diffChecklistAgainstTemplate(phase, tpl);
const kinds = changes.map(c => c.kind).sort().join(',');
expect('una aggiunta, una modifica, una rimozione', kinds === 'added,modified,removed', kinds);
const mod = changes.find(c => c.kind === 'modified');
expect('campi modificati: descrizione e da firmare', JSON.stringify(mod?.fields) === '["description","requiresSignature"]', JSON.stringify(mod?.fields));
expect('file, stato, scadenza e note non contano', !changes.some(c => c.templateItemId === 't1'));
const added = changes.find(c => c.kind === 'added');
expect("l'aggiunta non porta file né stato", Boolean(added?.item) && !('uploadedFile' in added!.item!) && !('status' in added!.item!));
expect('senza modello tutto è aggiunta', diffChecklistAgainstTemplate(phase, []).every(c => c.kind === 'added'));
const byKey = diffChecklistAgainstTemplate([doc({ key: 'visura_camerale', category: 'SOCIETARI', title: 'Visura camerale', required: true, isMasterCompanyDoc: true })], [tpl[0]]);
expect('documento senza sourceItemId riconosciuto dalla chiave', byKey.length === 0, JSON.stringify(byKey.map(c => c.kind)));

let next = tpl;
for (const c of changes) next = applyChangeToTemplate(next, c);
expect('modello aggiornato: 3 documenti', next.length === 3, String(next.length));
expect('relazione tecnica tolta', !next.some(t => t.id === 't3'));
expect('preventivi aggiornati, stesso id', next.find(t => t.id === 't2')?.requiresSignature === true && next.find(t => t.id === 't2')?.description === 'Almeno tre');
expect('DURC aggiunto', next.some(t => t.title === 'DURC'));
expect('aggiunta ripetuta non duplica', applyChangeToTemplate(next, added!).length === next.length);
expect('modifica di un documento non più presente: nulla cambia', applyChangeToTemplate([tpl[0]], mod!).length === 1 && applyChangeToTemplate([tpl[0]], mod!)[0].id === 't1');
expect('dalla fase al modello: niente file dell\'azienda', !('uploadedFile' in templateItemFromChecklistItem(phase[0])));

const saved = phase.map(i => templateItemFromChecklistItem(i));
const selfDiff = diffChecklistAgainstTemplate(phase, saved);
expect('fase salvata come modello: nessuna differenza con sé stessa', selfDiff.length === 0, JSON.stringify(selfDiff.map(c => c.kind)));

// modifiche già ignorate: non si ripropongono inviando di nuovo
const tItem = (title: string) => ({ id: 'x_' + title, category: 'SPECIFICI', title, description: '', required: true } as unknown as ChecklistCustomTemplateItem);
const chAdd = (title: string, status: BandoChange['status'] = 'pending'): BandoChange => ({ id: 'c_' + title, kind: 'added', item: tItem(title), status });
const fresh = [chAdd('Preventivo'), chAdd('Bilancio')];
const kept = withoutIgnoredChanges(fresh, [{ changes: [chAdd('preventivo ', 'ignored'), chAdd('Bilancio', 'accepted')] }]);
expect('modifica ignorata prima: non si ripropone', kept.length === 1 && kept[0].item?.title === 'Bilancio', kept.map(c => c.item?.title).join());
expect('senza proposte precedenti: tutte', withoutIgnoredChanges(fresh, []).length === 2);

console.log(`\n${ok} controlli superati, ${ko} falliti.`);
if (ko > 0) process.exit(1);
