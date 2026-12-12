// PDF del contratto "Bando singolo": stessa struttura e stesso testo dell'offerta economica di EDI
// Consulting (copertina, scopo del documento, finalità e moduli, parte economica, clausole,
// accettazione e dati di fatturazione), con i dati del contratto. Un dato mancante resta vuoto.
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ContractRecord } from '../types';
import { EDI_LOGO } from './brandLogo';
import { describeFeeRules } from './contracts';

const M = 18;            // margine
const NAVY: [number, number, number] = [16, 39, 90];
const BLUE: [number, number, number] = [30, 74, 154];
const GRAY: [number, number, number] = [71, 85, 105];
const COMPANY = {
  name: 'EDI Consulting S.r.l.',
  address: 'Via F. Berni, 11 – 50053 Empoli (FI) Italy',
  vat: 'P. Iva 06804260484',
  // Firma dell'offerta: il legale rappresentante di EDI Consulting, qualunque sia il commerciale.
  signatory: 'Luca Liuni',
};

// Separatore delle migliaia sempre (in italiano 1250 non verrebbe raggruppato).
const fmt = (v: number, decimals: number) => v.toLocaleString('it-IT', { minimumFractionDigits: decimals, maximumFractionDigits: 2, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
const euro = (v?: number) => (typeof v === 'number' ? `Euro ${fmt(v, 2)}` : '');
const euroShort = (v?: number) => (typeof v === 'number' ? `${fmt(v, 0)}€` : '');
const itDate = (iso: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT') : '');
const join = (...parts: Array<string | undefined>) => parts.map(p => (p || '').trim()).filter(Boolean).join(' ');

/** Intestazione di ogni pagina: logo e dati di EDI Consulting. */
function header(doc: jsPDF): number {
  const pageW = doc.internal.pageSize.getWidth();
  try {
    const h = 11;
    doc.addImage(EDI_LOGO.dataUrl, EDI_LOGO.format, M, 10, h * EDI_LOGO.aspectRatio, h);
  } catch { /* logo non disegnabile: si prosegue */ }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...NAVY);
  doc.text(COMPANY.name, pageW - M, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...GRAY);
  doc.text(COMPANY.address, pageW - M, 17.5, { align: 'right' });
  doc.text(COMPANY.vat, pageW - M, 21.5, { align: 'right' });
  doc.setDrawColor(213, 221, 234); doc.line(M, 26, pageW - M, 26);
  return 34;
}

/** Piè di pagina con numero di pagina e riferimento dell'offerta. */
function footers(doc: jsPDF, c: ContractRecord) {
  const pages = doc.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(148, 163, 184);
    doc.text(`Offerta Rif. ${c.number} – ${c.companyName}`, M, pageH - 10);
    doc.text(`${i}/${pages}`, pageW - M, pageH - 10, { align: 'right' });
  }
}

/** Paragrafo che va a capo e cambia pagina quando serve. */
function paragraph(doc: jsPDF, text: string, y: number, opts: { bold?: boolean; size?: number; indent?: number; gap?: number } = {}): number {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const size = opts.size ?? 10;
  doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(30, 41, 59);
  const lines = doc.splitTextToSize(text, pageW - 2 * M - (opts.indent || 0));
  const lh = size * 0.45;
  for (const line of lines) {
    if (y > pageH - 22) { doc.addPage(); y = header(doc); doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(30, 41, 59); }
    doc.text(line, M + (opts.indent || 0), y);
    y += lh;
  }
  return y + (opts.gap ?? 2);
}

/** Data e ora complete (gg/mm/aaaa hh:mm:ss). */
const fullTimestamp = (iso: string) => new Date(iso).toLocaleString('it-IT', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
}).replace(',', '');

/** Prima della firma: chi ha creato il documento e quando (la creazione del contratto). */
function createdBy(doc: jsPDF, c: ContractRecord, y: number): number {
  y = paragraph(doc, 'Documento creato da:', y, { size: 9, gap: 0.5 });
  y = paragraph(doc, c.createdByName, y, { size: 9, gap: 0.5 });
  y = paragraph(doc, fullTimestamp(c.createdAt), y, { size: 9, gap: 0 });
  return y + 5; // una riga vuota prima della firma
}

function title(doc: jsPDF, text: string, y: number, size = 12): number {
  doc.setFont('helvetica', 'bold'); doc.setFontSize(size); doc.setTextColor(...BLUE);
  doc.text(text, M, y);
  return y + size * 0.5 + 2;
}

/** Tabella a due colonne (etichetta / valore) con un titolo di sezione, come nella copertina. */
function infoTable(doc: jsPDF, heading: string, rows: Array<[string, string]>, y: number): number {
  autoTable(doc, {
    startY: y,
    head: [[{ content: heading, colSpan: 2 }]],
    body: rows,
    theme: 'grid',
    margin: { left: M, right: M },
    styles: { fontSize: 9, cellPadding: 1.8, textColor: [30, 41, 59], lineColor: [213, 221, 234] },
    headStyles: { fillColor: [234, 240, 250], textColor: NAVY, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 55, fontStyle: 'bold', textColor: GRAY } },
  });
  return (doc as any).lastAutoTable.finalY + 5;
}

export function buildContractPdf(c: ContractRecord): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const bando = c.bandoTitle.trim();

  // ------------------------------------------------------------ 1. copertina
  let y = header(doc);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...NAVY);
  const subject = doc.splitTextToSize(`OGGETTO: Contratto presentazione richiesta di finanziamento a valere sul ${bando}`, pageW - 2 * M);
  doc.text(subject, M, y);
  y += subject.length * 5 + 4;

  y = infoTable(doc, 'DESTINATARIO OFFERTA', [
    ['Spettabile', c.recipient.name],
    ['Indirizzo', join(c.recipient.address, c.recipient.postalCode)],
    ['Comune', join(c.recipient.city, c.recipient.province ? `(${c.recipient.province})` : '')],
    ['Tel. e Fax', c.recipient.phone || ''],
    ['Persona di riferimento', c.contact.name],
  ], y);
  y = infoTable(doc, 'RIFERIMENTO OFFERTA', [
    ['Rif.', c.number],
    ['Tipo di documento', 'Offerta economica'],
    ['Data', itDate(c.date)],
    ['Spedizione a mezzo', 'Email'],
    ['Rif. Tecnico/Commerciale', c.salesName],
    ['Contatti', join(c.salesEmail, c.salesPhone ? `  ${c.salesPhone}` : '')],
  ], y);
  y = infoTable(doc, 'CONDIZIONI', [
    ['Validità offerta', c.conditions.validity],
    ['Prezzo', 'Vedi Parte economica, IVA esclusa'],
    ['Ritardi', c.conditions.delays || ''],
    ['Pagamento', c.conditions.payment],
    ['Esclusioni', c.conditions.exclusions],
  ], y);
  paragraph(doc, "Ringraziandovi per la fiducia riposta in noi ed in attesa di Vs. comunicazioni in merito, cogliamo l'occasione per porgere distinti saluti.", y + 2);

  // ------------------------------------------------------------ 2-3. scopo, finalità e moduli
  doc.addPage();
  y = header(doc);
  y = title(doc, 'OFFERTA ECONOMICA', y, 13) + 2;
  y = title(doc, '1  Scopo del documento', y);
  for (const p of [
    'EDI Consulting Srl con sede legale in Via F. Berni, 11 50053 Empoli (FI), P.IVA: 06804260484, nasce ad inizio 2018, grazie all’esperienza pluriennale dei suoi soci fondatori.',
    'Nel proprio “ciclo di vita” ogni azienda affronta diverse fasi che impongono problematiche differenti e richiedono soluzioni specifiche.',
    'Attraverso l’esperienza, la EDI Consulting ha sviluppato metodologie d’intervento specifiche per ogni fase e, soprattutto, molto pratiche che consentono di supportare imprenditori e manager, sia per individuare le aree critiche della gestione, sia per pianificare e realizzare lo sviluppo “sostenibile” dell’impresa.',
    'In particolare si identificano 3 ambiti di intervento:',
  ]) y = paragraph(doc, p, y);
  const ambiti: Array<[string, string]> = [
    ['1. Creazione e “start-up” d’impresa:', 'qualcuno disse che avere una grande idea non basta, perché l’idea è valida soltanto quando è realizzata, con esito positivo. La grande idea, proprio perché tale, dà origine ad una montagna di problemi che richiedono soluzioni. E molti di questi problemi non sono evidenti quando si parte per la realizzazione. Peraltro, quanto più duro e difficile è il percorso di ideazione e di realizzazione, tanto più solido sarà il risultato; più forti sono le barriere che s’oppongono alla realizzazione, più lungo sarà il periodo di godimento del vantaggio competitivo acquisito. Questo, per merito dell’originalità dell’idea realizzata.'],
    ['2. Consolidamento e sviluppo aziendale:', 'i costi della struttura organizzativa, gli investimenti necessari per competere, le tensioni sui margini di profitto... tutto ciò comporta che l’azienda è “condannata” a continuare a crescere, cercando costantemente i migliori equilibri economici, finanziari e patrimoniali. Tuttavia, la crescita “costa”. A fronte di tale consapevolezza, è indispensabile interrogarsi su come orientare la crescita indispensabile, per continuare ad assicurare adeguata redditività nonché difendere la posizione competitiva dell’azienda. Oggi guardando anche ai mercati internazionali (processi di internazionalizzazione).'],
    ['3. Riorganizzazione e riposizionamento:', 'l’analisi per il riposizionamento strategico persegue l’obiettivo di contribuire a trovare il “fulcro o focus strategico” dell’azienda, al fine di indirizzarne le energie per la crescita. Il consulente è portatore di “metodo” per consentire l’esecuzione corretta dell’analisi di business e per verificare il posizionamento strategico dell’impresa: operazioni che le esigenze di competitività e di cambiamenti in atto stanno imponendo.'],
  ];
  for (const [head, body] of ambiti) {
    y = paragraph(doc, head, y, { bold: true, indent: 4, gap: 0.5 });
    y = paragraph(doc, body, y, { indent: 4 });
  }
  y = paragraph(doc, 'La società è anche specializzata nella pianificazione strategica e redazione di proposte progettuali a livello nazionale ed europeo. Il suo team è composto da laureati con esperienza almeno decennale nella progettazione e gestione di progetti, nonché di valutazione di proposte progettuali per conto della Commissione Europea. Più in generale, la EDI Consulting è specializzata nell’ambito della finanza agevolata: con questo termine, ci si riferisce abitualmente all’insieme degli strumenti finanziari utilizzati dal legislatore a livello comunitario, nazionale, regionale o locale per favorire la competitività e lo sviluppo delle imprese.', y);
  y = paragraph(doc, 'La finanza agevolata serve, dunque, a migliorare il business delle aziende già esistenti e a creare nuove imprese. In questo senso è parte integrante dell’economia aziendale, perché aiuta le imprese a reperire risorse finanziarie a condizioni più vantaggiose. Un’azienda, infatti, può accedere a più bandi e, pianificando per tempo, può ottenere più agevolazioni per ogni tipo d’investimento.', y);
  y = paragraph(doc, `La presente OFFERTA COMMERCIALE si riferisce al servizio di supporto nella presentazione e gestione di un progetto a valere sul ${bando} per la società ${c.companyName}.`, y, { gap: 4 });

  y = title(doc, '2  Finalità e specifiche del servizio', y);
  y = paragraph(doc, `Il principale obiettivo della presente offerta è fornire supporto al cliente per la presentazione e gestione di un progetto a valere sul ${bando}${typeof c.projectAmount === 'number' ? ` dell’importo di ${euroShort(c.projectAmount)}` : ''}.`, y);
  y = paragraph(doc, 'Le attività individuate e comprese nell’offerta sono:', y);
  const modules: Array<[string, string[]]> = [
    ['MODULO 1: Supporto alla presentazione del progetto', [
      '1A) Raccolta della documentazione e delle informazioni sia tecniche che amministrative per l’implementazione del dossier di progetto;',
      '1B) Verifica dell’aderenza di quanto prodotto;',
      '1C) Supporto alla definizione dei costi progetto e del piano finanziario;',
      '1D) Presentazione della domanda sul portale di riferimento.',
    ]],
    ['MODULO 2: Supporto alla gestione di progetto/finanziamento', [
      '2A) Coordinamento delle attività preliminari all’avvio del progetto;',
      '2B) Monitoraggio del piano finanziario e dello stato d’avanzamento della spesa, verifica ammissibilità dei costi;',
    ]],
    ['MODULO 3: Supporto alla gestione della rendicontazione del progetto/finanziamento', [
      '3A) Coordinamento dell’attività di rendicontazione dei costi: verifica documentale, predisposizione dossier di rendiconto, caricamento sul portale di riferimento.',
    ]],
  ];
  for (const [head, items] of modules) {
    y = paragraph(doc, head, y, { bold: true, gap: 0.5 });
    for (const it of items) y = paragraph(doc, it, y, { indent: 4, gap: 0.5 });
    y += 2;
  }

  // ------------------------------------------------------------ 4. parte economica
  doc.addPage();
  y = header(doc);
  y = title(doc, '3  Parte economica', y);
  y = paragraph(doc, 'Di seguito potete trovare le condizioni a Voi riservate:', y, { gap: 3 });
  const module23 = describeFeeRules(c.module23Rules);
  autoTable(doc, {
    startY: y,
    head: [['Servizio', 'Descrizione', 'Importo']],
    body: [
      ['Modulo 1', 'Supporto alla presentazione del progetto/richiesta di finanziamento', euro(c.module1Fee)],
      [{ content: 'Modulo 2\n\nModulo 3', styles: { valign: 'middle' } }, 'Supporto alla gestione del progetto*\n\nSupporto alla gestione della rendicontazione del progetto*', { content: module23, styles: { valign: 'middle' } }],
    ],
    theme: 'grid',
    margin: { left: M, right: M },
    styles: { fontSize: 9.5, cellPadding: 2.5, textColor: [30, 41, 59], lineColor: [213, 221, 234] },
    headStyles: { fillColor: [30, 74, 154], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 28, fontStyle: 'bold' }, 2: { cellWidth: 62 } },
  });
  y = (doc as any).lastAutoTable.finalY + 6;
  y = paragraph(doc, 'Gli importi sopra indicati sono da considerarsi IVA esclusa.', y, { gap: 4 });
  y = paragraph(doc, 'Pagamenti:', y, { bold: true, gap: 0.5 });
  y = paragraph(doc, `Modulo 1: ${c.conditions.payment} (alla presentazione della domanda)`, y, { gap: 0.5 });
  y = paragraph(doc, `Modulo 2 e Modulo 3: ${c.conditions.payment} (alla presentazione della rendicontazione)`, y, { gap: 4 });
  y = paragraph(doc, '* Il Modulo 2 ed il Modulo 3 si intendono attivati solo in caso di ammissione al finanziamento', y, { size: 9, gap: 8 });
  y = createdBy(doc, c, y);
  y = paragraph(doc, 'EDI Consulting S.r.l.', y, { bold: true, gap: 0.5 });
  paragraph(doc, COMPANY.signatory, y);

  // ------------------------------------------------------------ 5. clausole
  doc.addPage();
  y = header(doc);
  const clauses: Array<[string, string[]]> = [
    ['DIRITTO DI CONTESTAZIONE', ['Qualora il CLIENTE intenda contestare la congruità di uno degli elementi dei servizi previsti dalla presente offerta, è fatto obbligo di darne avviso scritto alla controparte entro 30 gg. dalla data di consegna dell’elemento oggetto della contestazione; in caso contrario tale elemento è da considerarsi accettato per intero.']],
    ['DIRITTO DI RECESSO', ['Qualora una delle due parti intenda recedere anticipatamente dal contratto, è fatto obbligo di darne avviso scritto alla controparte con almeno 60 gg. di preavviso.']],
    ['AUTORIZZAZIONE AL TRATTAMENTO DEI DATI', ['Il CLIENTE si impegna a fornire al FORNITORE tutti i dati necessari per lo svolgimento dell’attività in oggetto e autorizza il FORNITORE al trattamento dei dati ai sensi del Decreto Legislativo n.196/2003 e s.m.i.']],
    ['SEGRETO PROFESSIONALE', [
      'Tutto il personale del FORNITORE è tenuto al segreto professionale più assoluto su tutte le informazioni cui avrà accesso per effetto della presente offerta.',
      'Il FORNITORE si impegna a far rispettare tali disposizioni a tutti i suoi collaboratori.',
      'Il FORNITORE si impegna parimenti a non rendere pubblico, in alcun modo, il lavoro eseguito senza la preventiva autorizzazione scritta del CLIENTE.',
    ]],
    ['FORO COMPETENTE', [
      'Per ogni controversia tra CLIENTE e FORNITORE relativa all’interpretazione, esecuzione e cessazione della presente offerta è esclusivamente competente il tribunale di Pisa.',
      'Fra le parti si conviene espressamente che qualora una o più clausole della presente offerta fossero ritenute nulle dal Tribunale di cui sopra, ciò non toglierà validità alle altre che quindi resteranno in vigore.',
    ]],
    ['CONDIZIONI PARTICOLARI', ['Qualsiasi modifica alla presente offerta dovrà risultare da atto scritto e firmato dalle parti.']],
    ['ULTERIORI SERVIZI', ['Il CLIENTE potrà richiedere ulteriori servizi; le tariffe concordate per tali servizi verranno comunicate a mezzo lettera costituente appendice della presente offerta.']],
  ];
  for (const [head, ps] of clauses) {
    y = paragraph(doc, head, y, { bold: true, size: 9.5, gap: 0.5 });
    for (const p of ps) y = paragraph(doc, p, y, { size: 9, gap: 1 });
    y += 2;
  }
  y = paragraph(doc, 'A Vostra disposizione per ogni chiarimento:', y + 2, { gap: 3 });
  y = createdBy(doc, c, y);
  y = paragraph(doc, 'EDI Consulting S.r.l.', y, { bold: true, gap: 0.5 });
  paragraph(doc, COMPANY.signatory, y);

  // ------------------------------------------------------------ 6. accettazione e fatturazione
  doc.addPage();
  y = header(doc);
  y = title(doc, 'ACCETTAZIONE', y, 13) + 2;
  const boxW = pageW - 2 * M;
  doc.setDrawColor(169, 190, 227);
  if (c.signature === 'digitale') {
    doc.rect(M, y, boxW, 26);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(30, 41, 59);
    const text = doc.splitTextToSize(`Firmato digitalmente da ${c.signerName || c.contact.name} per ${c.companyName}`, boxW - 10);
    doc.text(text, M + 5, y + 10);
    y += 34;
  } else {
    doc.rect(M, y, boxW, 44);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...GRAY);
    doc.text('Firma del Cliente per Accettazione', M + 5, y + 8);
    doc.text('Data', M + 5, y + 30);
    doc.text('Timbro', M + boxW / 2 + 5, y + 30);
    doc.setDrawColor(203, 213, 225);
    doc.line(M + 5, y + 22, M + boxW - 5, y + 22);
    doc.line(M + 14, y + 38, M + boxW / 2 - 5, y + 38);
    y += 52;
  }
  const billingRows: Array<[string, string]> = [
    ['Nome e Cognome / Ragione Sociale', c.billing.name],
    ['Via n° CAP', join(c.billing.address, c.billing.postalCode)],
    ['Località/Comune e Provincia', join(c.billing.city, c.billing.province ? `(${c.billing.province})` : '')],
    ['Codice Fiscale / Partita IVA', c.billing.taxCode || ''],
  ];
  if (c.billing.pec) billingRows.push(['PEC', c.billing.pec]);
  if (c.billing.recipientCode) billingRows.push(['Codice destinatario', c.billing.recipientCode]);
  infoTable(doc, 'Dati fiscali necessari alla fatturazione', billingRows, y);

  footers(doc, c);
  return doc;
}

export function downloadContractPdf(c: ContractRecord) {
  const safe = c.companyName.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').toUpperCase();
  buildContractPdf(c).save(`Offerta_${c.number}_${safe}.pdf`);
}
