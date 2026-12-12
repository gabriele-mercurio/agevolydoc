// Collaudo del parser degli Open Data RNA (src/utils/rnaOpenData.ts).   npm run check:rna
import { Readable } from 'stream';
import { normalizeRnaName, openDataPartName, parseAiutoBlock, recentMonths, streamDeMinimisAids, unescapeXml } from '../src/utils/rnaOpenData';

let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };

const component = (code: string, des: string, esl: string, nominal = esl) => `
            <COMPONENTE_AIUTO>
                <COD_REGOLAMENTO>${code}</COD_REGOLAMENTO>
                <DES_REGOLAMENTO>${des}</DES_REGOLAMENTO>
                <STRUMENTI_AIUTO>
                    <STRUMENTO_AIUTO>
                        <ELEMENTO_DI_AIUTO>${esl}</ELEMENTO_DI_AIUTO>
                        <IMPORTO_NOMINALE>${nominal}</IMPORTO_NOMINALE>
                    </STRUMENTO_AIUTO>
                </STRUMENTI_AIUTO>
            </COMPONENTE_AIUTO>`;
const aiuto = (cf: string, components: string, extra = '') => `    <AIUTO>
        <CAR>36169</CAR>
        <TITOLO_MISURA>Misura &amp; prova</TITOLO_MISURA>
        <SOGGETTO_CONCEDENTE>CAMERA DI COMMERCIO</SOGGETTO_CONCEDENTE>
        <COR>26049796</COR>
        <TITOLO_PROGETTO>Progetto</TITOLO_PROGETTO>
        <DATA_CONCESSIONE>2026-06-12</DATA_CONCESSIONE>
        <DENOMINAZIONE_BENEFICIARIO>ALFA S.R.L.                   .</DENOMINAZIONE_BENEFICIARIO>
        <CODICE_FISCALE_BENEFICIARIO>${cf}</CODICE_FISCALE_BENEFICIARIO>
        <REGIONE_BENEFICIARIO>Liguria</REGIONE_BENEFICIARIO>${extra}
        <COMPONENTI_AIUTO>${components}
        </COMPONENTI_AIUTO>
    </AIUTO>`;

const general = parseAiutoBlock(aiuto('00918510090', component('CE2831/23', 'Reg. UE 2831/2023  de minimis generale', '12371.97', '15000.00')));
expect('de minimis generale riconosciuto', general?.general === true && general.regulations.join() === 'CE2831/23');
expect('elemento di aiuto e nominale', general?.esl === 12371.97 && general?.nominal === 15000);
expect('campi dell\'aiuto', general?.cor === '26049796' && general?.car === '36169' && general?.date === '2026-06-12' && general?.grantor === 'CAMERA DI COMMERCIO');
expect('entità XML decodificate', general?.measure === 'Misura & prova', general?.measure);
expect('denominazione ripulita', general?.name === 'ALFA S.R.L.', general?.name);

const gber = parseAiutoBlock(aiuto('00438050494', component('CE651/2014', 'Reg. CE 651/2014 esenzione generale per categoria (GBER)', '8492.40')));
expect('aiuto in esenzione (non de minimis): escluso', gber === null);

const mixed = parseAiutoBlock(aiuto('01234567890',
  component('CE651/2014', 'Reg. CE 651/2014 esenzione generale', '1000') + component('CE1407/13', 'Reg. UE 1407/2013 de minimis generale', '500')));
expect('componenti miste: conta solo la parte de minimis', mixed?.esl === 500 && mixed.regulations.join() === 'CE1407/13');

const sieg = parseAiutoBlock(aiuto('04772380400', component('CE2832/23', 'Reg. UE 2832/2023 aiuti de minimis servizi di interesse economico generale', '650')));
expect('de minimis SIEG: incluso ma non generale', sieg?.general === false && sieg.esl === 650);

expect('senza codice fiscale: escluso', parseAiutoBlock(aiuto('', component('CE2831/23', 'de minimis generale', '10'))) === null);
expect('unescape', unescapeXml('A &amp; B &lt;C&gt; &#39;') === "A & B <C> '");

const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<LISTA_AIUTI>\n${aiuto('00918510090', component('CE2831/23', 'de minimis generale', '10'))}\n${aiuto('00438050494', component('CE651/2014', 'GBER', '5'))}\n</LISTA_AIUTI>\n`;
(async () => {
  const found: string[] = [];
  const counts = await streamDeMinimisAids(Readable.from([xml]), a => found.push(a.cf));
  expect('lettura in streaming', counts.total === 2 && counts.deMinimis === 1 && found.join() === '00918510090', JSON.stringify(counts));

  const months = recentMonths(new Date(2026, 10, 5), 3);
  expect('mesi recenti', months.join() === '2026_11,2026_10,2026_09', months.join());
  expect('cambio d\'anno', recentMonths(new Date(2026, 0, 15), 2).join() === '2026_01,2025_12');
  expect('nomi delle parti di un mese', openDataPartName('2024_02', 1) === 'OpenData_Aiuti_2024_02' && openDataPartName('2024_02', 3) === 'OpenData_Aiuti_2024_02_003');

  // Denominazioni: la forma giuridica e la punteggiatura non contano.
  const n = normalizeRnaName;
  expect('nome: S.R.L. e SRL', n('ROSSI COSTRUZIONI S.R.L.') === 'ROSSI COSTRUZIONI' && n('Rossi Costruzioni srl') === 'ROSSI COSTRUZIONI', n('ROSSI COSTRUZIONI S.R.L.'));
  expect('nome: società a responsabilità limitata', n('Rossi Costruzioni Società a Responsabilità Limitata') === 'ROSSI COSTRUZIONI');
  expect('nome: S.A.S. e &', n("BIANCHI & C. S.A.S.") === n('Bianchi e C sas'), n('BIANCHI & C. S.A.S.'));
  expect('nome: aziende diverse restano diverse', n('ROSSI COSTRUZIONI SRL') !== n('ROSSI IMPIANTI SRL'));

  console.log(`\n${ok} controlli superati, ${ko} falliti.`);
  if (ko) process.exit(1);
})();
