import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { MccRatingInput, MccRatingResult, EnterpriseEntity, PdfBrandingData } from '../types';
import { formatEuro } from './deMinimisCalculations';
import { getAndamentaleVariationMargin } from './mccRatingCalculations';
import { drawPdfBrandingHeader } from './pdfBrandingHeader';

export interface MccPdfReportOptions {
  company: EnterpriseEntity;
  input: MccRatingInput;
  result: MccRatingResult;
  notes?: string;
  branding?: PdfBrandingData;
}

export function generateMccRatingPdfReport({
  company,
  input,
  result,
  notes,
  branding,
}: MccPdfReportOptions): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const currentDateFormatted = new Date().toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const reportId = `MCC-RAT-${Date.now().toString().slice(-8)}`;
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 14;
  currentY = drawPdfBrandingHeader(doc, branding, currentY);

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(14, currentY, pageWidth - 28, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('REPORT VALUTAZIONE RATING MEDIOCREDITO CENTRALE (MCC)', 18, currentY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Modello Ufficiale Fondo di Garanzia L. 662/96 (Società di Capitali) | ID: ${reportId} | Emesso: ${currentDateFormatted}`,
    18,
    currentY + 16
  );

  currentY += 28;

  // Box Dati Aziendali & Settore
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, currentY, pageWidth - 28, 26, 2, 2, 'FD');

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('IMPRESA VALUTATA', 18, currentY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(company.companyName || 'Impresa Valutata', 18, currentY + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Codice Fiscale / P.IVA: ${company.vatNumber || '-'}`, 18, currentY + 18);
  doc.text(`Sede: ${company.city || '-'}`, 18, currentY + 22);

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('SETTORE & TIPOLOGIA MCC', 115, currentY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Macrosettore: ${result.sector}`, 115, currentY + 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Codice ATECO: ${input.atecoCode || company.atecoCode || '-'}`, 115, currentY + 18);

  currentY += 32;

  // Banner Esito Finale Rating
  const finalClassNum = typeof result.finalClass === 'number' ? result.finalClass : 12;
  const isEligible = result.isEligible && !result.isUnrated;

  let bannerFill: [number, number, number] = [16, 185, 129]; // green
  if (result.finalFascia === 3) bannerFill = [245, 158, 11]; // amber
  if (result.finalFascia === 4 || result.finalFascia === 5 || result.finalFascia === 'UN' || !isEligible) {
    bannerFill = [239, 68, 68]; // red
  }

  doc.setFillColor(bannerFill[0], bannerFill[1], bannerFill[2]);
  doc.roundedRect(14, currentY, pageWidth - 28, 26, 2, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('ESITO RATING MEDIOCREDITO CENTRALE', 18, currentY + 7);

  doc.setFontSize(16);
  doc.text(`CLASSE ${result.finalClass}  •  FASCIA ${result.finalFascia}`, 18, currentY + 17);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  const isAndamentaleRated = Boolean(result.andamentaleClass && result.andamentaleClass !== 'UN');
  const moduliText = `Modulo Finanziario (F1-F11): ${result.economicClass}` +
    (isAndamentaleRated ? `  |  Modulo Andamentale (A1-A11): ${result.andamentaleClass}` : '');
  doc.text(moduliText, 18, currentY + 23);

  currentY += 32;

  // Dati Principali di Bilancio Ultimo Esercizio
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Sintesi Indicatori Economico-Finanziari (Esercizio t)', 14, currentY);
  currentY += 4;

  const t = input.exerciseT;
  const ce01 = t.ce01_ricavi_vendite || 0;
  const ce06 = t.ce06_totale_valore_produzione || 0;
  const sp14 = t.sp14_totale_attivo || 0;
  const sp15 = t.sp15_patrimonio_netto || 0;
  const sp21 = t.sp21_totale_debiti || 0;
  const sp11 = t.sp11_disponibilita_liquide || 0;
  const ce25 = t.ce25_utile_perdita_ce || 0;

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Indicatore di Bilancio', 'Valore Esercizio t', 'Indicatore di Bilancio', 'Valore Esercizio t']],
    body: [
      [
        'Fatturato (CE01)',
        formatEuro(ce01),
        'Patrimonio Netto (SP15)',
        formatEuro(sp15),
      ],
      [
        'Valore Produzione (CE06)',
        formatEuro(ce06),
        'Totale Debiti (SP21)',
        formatEuro(sp21),
      ],
      [
        'MOL / EBITDA',
        formatEuro(result.mol),
        'Disponibilità Liquide (SP11)',
        formatEuro(sp11),
      ],
      [
        'MON / EBIT',
        formatEuro(result.mon),
        'Totale Attivo (SP14)',
        formatEuro(sp14),
      ],
      [
        'Utile / Perdita d\'Esercizio (CE25)',
        formatEuro(ce25),
        'Autonomia Finanziaria (PN/Attivo)',
        sp14 > 0 ? ((sp15 / sp14) * 100).toFixed(2) + '%' : '0.00%',
      ],
    ],
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: 'bold',
    },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [51, 65, 85],
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 8;

  // Potenziale Margine di Variazione con Modulo Andamentale: mostrato solo quando il Modulo
  // Finanziario è valorizzato ma l'Andamentale non è ancora stato valutato (UN), perché a quel
  // punto la Classe finale può ancora variare a seconda dell'esito andamentale.
  const showVariationMargin = result.isComplete &&
    result.economicClass !== 'UN' &&
    (!result.andamentaleClass || result.andamentaleClass === 'UN');

  if (showVariationMargin) {
    const margin = getAndamentaleVariationMargin(result.economicClass, result.prejudicialNotchingDown);
    if (margin) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Potenziale Margine di Variazione con Modulo Andamentale', 14, currentY);
      currentY += 5;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      const marginText = `In assenza di valorizzazione del Modulo Andamentale (Centrale Rischi), la Classe finale potrebbe variare rispetto all'attuale Classe ${result.finalClass}: miglioramento fino a Classe ${margin.bestClass} in caso di andamentale favorevole (${margin.bestAndamentaleClasses.join(', ')}), oppure peggioramento fino a Classe ${margin.worstClass} in caso di andamentale critico o sofferenze (${margin.worstAndamentaleClasses.join(', ')}).`;
      const marginLines = doc.splitTextToSize(marginText, pageWidth - 28);
      doc.text(marginLines, 14, currentY);
      currentY += marginLines.length * 3.8 + 8;
    }
  }

  // Ensure enough space for the disclaimer on the current or new page
  if (currentY > doc.internal.pageSize.getHeight() - 40) {
    doc.addPage();
    currentY = 20;
  }

  // Disclaimer Box (stesso testo presente in fondo alla pagina Calcolo Rating MCC)
  const disclaimerText =
    'I dati contenuti nel presente report riassumono le risultanze estratte dalla simulazione di un calcolo del rating MCC secondo le regole ufficiali pubblicate e le informazioni inserite dall\'utente. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; NON costituisce un documento ufficiale né una certificazione avente valore legale, e NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell\'Ente Istruttore o dell\'Amministrazione Concedente. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore, nonché per eventuali differenze nei risultati dovute a ritardi di aggiornamento o difformità rispetto ai calcoli ufficiali.';

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);

  const disclaimerLines = doc.splitTextToSize(disclaimerText, pageWidth - 36);
  const disclaimerBoxHeight = (disclaimerLines.length * 3.8) + 6;

  doc.roundedRect(14, currentY, pageWidth - 28, disclaimerBoxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(disclaimerLines, 18, currentY + 4.5);

  // -------------------------------------------------------------
  // NUMERO DI PAGINA IN HEADER E FOOTER STANDARD SU TUTTE LE PAGINE
  // -------------------------------------------------------------
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    // Numero di pagina in alto a destra
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`Pag. ${i}/${totalPages}`, pageWidth - 14, 10, { align: 'right' } as any);

    // Footer standard
    doc.setFontSize(6.8);
    doc.setTextColor(148, 163, 184);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
    doc.text(
      'Documento elaborato con EdiGest',
      14,
      pageHeight - 6
    );
    doc.text(
      `© ${new Date().getFullYear()}`,
      pageWidth - 14,
      pageHeight - 6,
      { align: 'right' } as any
    );
  }

  // Salva il file PDF
  const filename = `Valutazione_Rating_MCC_${(company.companyName || 'Impresa').replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;
  doc.save(filename);
}
