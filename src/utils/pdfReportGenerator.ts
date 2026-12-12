import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DeMinimisCalculationResult,
  EnterpriseEntity,
  DeMinimisRegulation,
  DeMinimisAid,
  PdfBrandingData
} from '../types';
import { formatEuro, formatPercent } from './deMinimisCalculations';
import { formatToItalianDate, parseRnaDate } from './rnaFetcher';
import { drawPdfBrandingHeader } from './pdfBrandingHeader';

export interface PdfReportOptions {
  deMinimisCalculation: DeMinimisCalculationResult;
  entities: EnterpriseEntity[];
  currentRegulation: DeMinimisRegulation;
  allAids?: DeMinimisAid[];
  branding?: PdfBrandingData;
}

export function generateDeMinimisPdfReport({
  deMinimisCalculation,
  entities,
  currentRegulation,
  allAids = [],
  branding,
}: PdfReportOptions): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const mainApplicant = entities.find(e => e.isMainApplicant) || entities[0] || {
    id: 'unknown',
    companyName: 'Impresa Richiedente',
    vatNumber: '-',
    atecoCode: '-',
    city: '-',
    relationship: 'richiedente',
    isMainApplicant: true,
  };

  const currentDateFormatted = new Date().toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const reportId = `DM-RNA-${Date.now().toString().slice(-8)}`;
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 14;
  currentY = drawPdfBrandingHeader(doc, branding, currentY);

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(14, currentY, pageWidth - 28, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('REPORT ANALISI DE MINIMIS & REGISTRO NAZIONALE AIUTI (RNA)', 18, currentY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text('Verifica cumulo e capienza aiuti de minimis su base Impresa Unica (Reg. UE 2023/2831)', 18, currentY + 15);

  currentY += 27;

  // Metadata Bar
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, currentY, pageWidth - 28, 10, 1.5, 1.5, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Identificativo Dossier: `, 18, currentY + 6.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(reportId, 48, currentY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Data e Ora Generazione: `, 110, currentY + 6.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(currentDateFormatted, 146, currentY + 6.5);

  currentY += 15;

  // 1. ANAGRAFICA IMPRESA & PERIMETRO
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138); // blue-900
  doc.text('1. ANAGRAFICA AZIENDALE E PERIMETRO "IMPRESA UNICA"', 14, currentY);
  
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.4);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const companyRows = [
    ['Ragione Sociale / Denominazione:', mainApplicant.companyName || '-'],
    ['Codice Fiscale / Partita IVA:', mainApplicant.vatNumber || '-'],
    ['Sede Legale / Territorio:', mainApplicant.city || '—'],
    ['Codice Attività ATECO:', (mainApplicant.atecoCode && mainApplicant.atecoCode.trim() !== '' && mainApplicant.atecoCode !== 'Non trovato') ? mainApplicant.atecoCode : 'Non trovato'],
    ['Numero Imprese nel Perimetro:', `${entities.length} azienda/e collegate`],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [],
    body: companyRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 60 },
      1: { fontStyle: 'normal' },
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 4;

  // Se ci sono altre imprese nel perimetro, elenchiamole
  const otherEntities = entities.filter(e => !e.isMainApplicant);
  if (otherEntities.length > 0) {
    const groupRows = otherEntities.map(e => [
      e.companyName,
      e.vatNumber,
      e.relationship === 'controllante' ? 'Controllante' :
      e.relationship === 'controllata' ? 'Controllata' :
      e.relationship === 'collegata' ? 'Collegata / Influenza Dominante' : 'Membro del Gruppo',
      e.city || '-',
    ]);

    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      head: [['Altre Imprese del Gruppo', 'P.IVA / C.F.', 'Tipo Relazione (Art. 2)', 'Sede']],
      body: groupRows,
      headStyles: {
        fillColor: [71, 85, 105],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.5,
        cellPadding: 2,
      },
      styles: {
        fontSize: 7.5,
        cellPadding: 2,
        textColor: [30, 41, 59],
      },
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;
  } else {
    currentY += 2;
  }

  // 2. QUADRO NORMATIVO E PERIODO DI CALCOLO
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('2. QUADRO NORMATIVO & TRIENNIO DI RIFERIMENTO', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const normativeRows = [
    ['Regolamento De Minimis Applicato:', `${currentRegulation.name} (${currentRegulation.shortName})`],
    ['Base Temporale di Calcolo:', currentRegulation.periodType === 'rolling_3_years' ? '3 Anni Mobili Continui (Reg. UE 2023/2831)' : '3 Esercizi Finanziari'],
    ['Data di Riferimento / Verifica:', formatToItalianDate(deMinimisCalculation.referenceDate)],
    ['Finestra Temporale del Triennio:', `Dal ${formatToItalianDate(deMinimisCalculation.trienniumStartDate)} al ${formatToItalianDate(deMinimisCalculation.trienniumEndDate)}`],
    ['Massimale Plafond Triennale:', formatEuro(deMinimisCalculation.totalCeiling)],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [],
    body: normativeRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 60 },
      1: { fontStyle: 'normal' },
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 3. SINTESI CAPIENZA & VALUTAZIONE
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('3. SINTESI CAPIENZA & VERIFICA CUMULO DE MINIMIS', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const isOver = deMinimisCalculation.isOverLimit;
  const statusColor = isOver ? [225, 29, 72] : [16, 185, 129]; // rose-600 or emerald-600

  // 3 Summary Cards
  const cardWidth = (pageWidth - 28 - 8) / 3;

  // Card 1: Plafond
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, currentY, cardWidth, 16, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PLAFOND MASSIMO', 17, currentY + 5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(formatEuro(deMinimisCalculation.totalCeiling), 17, currentY + 12);

  // Card 2: ESL Utilizzato
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(14 + cardWidth + 4, currentY, cardWidth, 16, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 64, 175);
  doc.text('ESL STORICO UTILIZZATO', 14 + cardWidth + 7, currentY + 5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(30, 58, 138);
  doc.text(formatEuro(deMinimisCalculation.totalEslUsed), 14 + cardWidth + 7, currentY + 12);

  // Card 3: Capienza Residua
  if (isOver) {
    doc.setFillColor(255, 241, 242);
    doc.setDrawColor(254, 205, 211);
  } else {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
  }
  doc.roundedRect(14 + (cardWidth * 2) + 8, currentY, cardWidth, 16, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(isOver ? 190 : 6, isOver ? 18 : 95, isOver ? 60 : 70);
  doc.text(isOver ? 'ESUBERO MASSIMALE' : 'CAPIENZA RESIDUA', 14 + (cardWidth * 2) + 11, currentY + 5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(isOver ? 225 : 5, isOver ? 29 : 150, isOver ? 72 : 105);
  doc.text(isOver ? `-${formatEuro(deMinimisCalculation.overLimitAmount)}` : formatEuro(deMinimisCalculation.remainingCapacity), 14 + (cardWidth * 2) + 11, currentY + 12);

  currentY += 21;

  // Compliance statement banner
  doc.setFillColor(isOver ? 255 : 240, isOver ? 241 : 253, isOver ? 242 : 244);
  doc.setDrawColor(statusColor[0], statusColor[1], statusColor[2]);
  doc.roundedRect(14, currentY, pageWidth - 28, 12, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(statusColor[0], statusColor[1], statusColor[2]);
  const outcomeTitle = isOver 
    ? 'ESITO: SUPERAMENTO PLAFOND DE MINIMIS' 
    : 'ESITO: POSIZIONE REGOLARE - CAPIENZA DE MINIMIS DISPONIBILE';
  doc.text(outcomeTitle, 18, currentY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  const outcomeDetail = isOver
    ? `Il cumulo degli aiuti fruiti nel triennio (€ ${deMinimisCalculation.totalEslUsed.toLocaleString('it-IT')}) eccede il massimale di € ${deMinimisCalculation.totalCeiling.toLocaleString('it-IT')}. Nuove concessioni non ammissibili a regime De Minimis.`
    : `L'Impresa dispone di una capienza residua pari a ${formatEuro(deMinimisCalculation.remainingCapacity)} (utilizzo plafond al ${formatPercent(deMinimisCalculation.usagePercentage)}). Nuove istanze ammissibili entro tale limite.`;
  doc.text(outcomeDetail, 18, currentY + 9.5);

  currentY += 17;

  // 4. DETTAGLIO AIUTI E CONCESSIONI RNA
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 58, 138);
  doc.text('4. DETTAGLIO REGISTRO NAZIONALE AIUTI (RNA) & CONCESSIONI RILEVATE', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const relevantAids = deMinimisCalculation.aidsInTriennium
    .filter(a => a.isSelected !== false && a.isDeMinimis !== false)
    .sort((a, b) => parseRnaDate(b.concessionDate).getTime() - parseRnaDate(a.concessionDate).getTime());

  if (relevantAids.length === 0) {
    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      head: [['Data', 'Cod. Misura', 'Titolo Bando / Misura', 'Ente Concedente', 'Importo Nominale', 'Importo ESL (€)']],
      body: [[
        { 
          content: 'Nessun aiuto di Stato De Minimis registrato nel triennio di riferimento (Capienza 100% disponibile).', 
          colSpan: 6, 
          styles: { halign: 'center', textColor: [100, 116, 139], fontStyle: 'italic', cellPadding: 4 } 
        }
      ]],
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontSize: 7.5,
        fontStyle: 'bold',
        cellPadding: 2,
      },
    });
    currentY = (doc as any).lastAutoTable.finalY + 6;
  } else {
    const aidsTableData = relevantAids.map(a => {
      const ent = entities.find(e => e.id === a.beneficiaryEntityId);
      return [
        formatToItalianDate(a.concessionDate),
        a.corCode || a.rnaCode || (a.regimeCode ? `Regime ${a.regimeCode}` : 'De Minimis'),
        a.measureTitle || '-',
        a.grantor || '-',
        ent?.companyName || 'Richiedente',
        formatEuro(a.nominalAmount || a.eslAmount),
        formatEuro(a.eslAmount),
      ];
    });

    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      head: [['Data Conc.', 'Codice Misura', 'Titolo Progetto / Misura Agevolativa', 'Ente Concedente', 'Beneficiario', 'Nominale (€)', 'ESL (€)']],
      body: aidsTableData,
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontSize: 7,
        fontStyle: 'bold',
        cellPadding: 2,
      },
      styles: {
        fontSize: 7,
        cellPadding: 2,
        textColor: [30, 41, 59],
      },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        1: { cellWidth: 20 },
        2: { cellWidth: 50 },
        3: { cellWidth: 32 },
        4: { cellWidth: 28 },
        5: { cellWidth: 20, halign: 'right' },
        6: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
      },
    });

    currentY = (doc as any).lastAutoTable.finalY + 8;
  }

  // Ensure enough space for signatures on the current or new page
  if (currentY > doc.internal.pageSize.getHeight() - 40) {
    doc.addPage();
    currentY = 20;
  }

  // Disclaimer Box (senza titolo numerato)
  const disclaimerText = 
    'I dati contenuti nel presente report riassumono le risultanze estratte dal Registro Nazionale degli Aiuti di Stato (RNA) e le informazioni inserite dall\'utente. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; NON costituisce un documento ufficiale né una certificazione avente valore legale, e NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell\'Ente Istruttore o dell\'Amministrazione Concedente. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore, nonché per eventuali mancate registrazioni, ritardi di aggiornamento o difformità presenti nelle banche dati pubbliche.';

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  
  const textLines = doc.splitTextToSize(disclaimerText, pageWidth - 36);
  const boxHeight = (textLines.length * 3.8) + 6;

  doc.roundedRect(14, currentY, pageWidth - 28, boxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(textLines, 18, currentY + 4.5);

  currentY += boxHeight + 4;

  // Numero di pagina in header e footer standard su tutte le pagine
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
    doc.setFontSize(7);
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

  // Trigger download
  const cleanFilenameVat = (mainApplicant.vatNumber || 'report').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `Report_DeMinimis_${cleanFilenameVat}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}
