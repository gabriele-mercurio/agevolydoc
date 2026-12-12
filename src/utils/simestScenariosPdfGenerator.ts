import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  SimestMeasure,
  SimestVerificationInput,
  SimestVerificationResult,
  EnterpriseEntity,
  SimestOptimalMccGroup,
  PdfBrandingData
} from '../types';
import { calculateOptimalScenariosForMccGroups } from './simestOptimalScenarios';
import { formatEuro, formatPercent } from './deMinimisCalculations';
import { calculateMaxFinanziabile, getSimestLoanDuration, getSimestTransitionPercentageRule } from './simestCalculations';
import { drawPdfBrandingHeader } from './pdfBrandingHeader';

export interface SimestScenariosPdfOptions {
  measure: SimestMeasure;
  input: SimestVerificationInput;
  result: SimestVerificationResult;
  currentEntity?: EnterpriseEntity;
  officialReferenceRate?: number;
  branding?: PdfBrandingData;
}

export function generateSimestOptimalScenariosPdf({
  measure,
  input,
  result,
  currentEntity,
  officialReferenceRate = 3.71,
  branding,
}: SimestScenariosPdfOptions): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let currentY = 14;
  currentY = drawPdfBrandingHeader(doc, branding, currentY);

  const companyName = currentEntity?.companyName || (input.annualRevenueAvg ? `Impresa (${formatEuro(input.annualRevenueAvg)} fatt.)` : 'Impresa Richiedente');
  const vatNumber = currentEntity?.vatNumber || 'Non specificata';
  const city = currentEntity?.city || '—';
  const ateco = (currentEntity?.atecoCode && currentEntity.atecoCode.trim() !== '' && currentEntity.atecoCode !== 'Non trovato') 
    ? currentEntity.atecoCode 
    : 'Non specificato';

  const currentDateFormatted = new Date().toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const reportId = `SIMEST-SCEN-${Date.now().toString().slice(-8)}`;

  // Calcolo dati normativi
  const maxFinInfo = calculateMaxFinanziabile(input.annualRevenueAvg, input.companyType, input.isInnovativeStartup);
  const durationInfo = getSimestLoanDuration(input, measure);
  const transitionRule = getSimestTransitionPercentageRule(input, measure);
  const deMinimisAvail = typeof input.deMinimisAvailable === 'number' && input.deMinimisAvailable >= 0
    ? input.deMinimisAvailable
    : 300000;

  // Calcolo gruppi MCC
  const mccGroups: SimestOptimalMccGroup[] = calculateOptimalScenariosForMccGroups(
    measure,
    input,
    result,
    officialReferenceRate
  );

  // Determina categoria specifica se rating selezionato (1..9)
  const selectedRating = input.mccRatingClass;
  let selectedCategory: SimestOptimalMccGroup['mccCategory'] | null = null;
  if (selectedRating && selectedRating >= 1 && selectedRating <= 9) {
    if (selectedRating === 1 || selectedRating === 2) selectedCategory = 'class_1_2';
    else if (selectedRating >= 3 && selectedRating <= 5) selectedCategory = 'class_3_4_5';
    else selectedCategory = 'class_superior';
  }

  const visibleGroups = selectedCategory 
    ? mccGroups.filter(g => g.mccCategory === selectedCategory) 
    : mccGroups;

  // -------------------------------------------------------------
  // HEADER BANNER
  // -------------------------------------------------------------
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(14, currentY, pageWidth - 28, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('REPORT SIMULAZIONE SIMEST & SCENARI OTTIMALI', 18, currentY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text(`Misura: Fondo 394/81 — ${measure.title} | Regolamento De Minimis (Reg. UE 2023/2831)`, 18, currentY + 15);

  currentY += 26;

  // -------------------------------------------------------------
  // METADATA BAR
  // -------------------------------------------------------------
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, currentY, pageWidth - 28, 9, 1.5, 1.5, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Identificativo Dossier:', 18, currentY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(reportId, 48, currentY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Data Elaborazione:', 85, currentY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(currentDateFormatted, 110, currentY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Tasso Rif. UE:', 150, currentY + 6);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(`${officialReferenceRate.toFixed(3).replace('.', ',')}%`, 169, currentY + 6);

  currentY += 13;

  // -------------------------------------------------------------
  // 1. DATI AZIENDA & INDICATORI ECONOMICI
  // -------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138); // blue-900
  doc.text('1. ANAGRAFICA IMPRESA & INDICATORI ECONOMICI', 14, currentY);

  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.3);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 4.5;

  const ratingLabel = (selectedRating && selectedRating >= 1 && selectedRating <= 9)
    ? `Classe ${selectedRating} (${selectedCategory === 'class_1_2' ? 'Fascia 1-2 • Garanzia 0%' : selectedCategory === 'class_3_4_5' ? 'Fascia 3-5 • Garanzia 10%' : 'Fascia 6-9 • Garanzia 20-40%'})`
    : 'Non specificato (Valutazione estesa su tutte le fasce di merito)';

  const companyRows = [
    ['Ragione Sociale / Denominazione:', companyName, 'Tipologia Impresa:', input.companyType + (input.isInnovativeStartup ? ' (Innovativa)' : '')],
    ['Codice Fiscale / Partita IVA:', vatNumber, 'Sede Territoriale:', city],
    ['Codice Attività ATECO:', ateco, 'Fatturato Medio Ultimo Biennio:', formatEuro(input.annualRevenueAvg || 0)],
    ['Quota Fatturato Export:', `${(input.exportRevenuePercent || 0).toFixed(2).replace('.', ',')}%`, 'Bilanci Completi Depositati:', `${input.financialStatementsCount || 2} esercizi`],
    ['Scoring Rating MCC:', ratingLabel, 'Plafond De Minimis Residuo:', formatEuro(deMinimisAvail)],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [],
    body: companyRows,
    styles: {
      fontSize: 7.5,
      cellPadding: 1.8,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 46 },
      1: { fontStyle: 'normal', cellWidth: 46 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 46 },
      3: { fontStyle: 'normal', cellWidth: 44 },
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // -------------------------------------------------------------
  // 2. MISURA SIMEST, PARAMETRI E LIMITI NORMATIVI
  // -------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138);
  doc.text('2. MISURA SIMEST, PARAMETRI E LIMITI NORMATIVI', 14, currentY);

  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.3);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 4.5;

  // Premialità attive
  const activeBonuses: string[] = [];
  if (input.isMezzogiornoRegion) activeBonuses.push('Sede Mezzogiorno (+10-20% fondo perduto)');
  if (input.isYouthOrFemaleEnterprise) activeBonuses.push('Impresa Femminile/Giovanile (+10%)');
  if (input.hasEsgOrCyberCertifications) activeBonuses.push('Certificazioni ESG / Cybersecurity (+10%)');
  if (input.hasIncreasedExportQuota) activeBonuses.push('Incremento Quota Export > 20% (+10%)');
  if (input.ca_energy_intensive_or_efficiency) activeBonuses.push('Energivora / Efficientamento');
  if (input.ca_energy_international_competitiveness) activeBonuses.push('Misura Energia Internazionale');
  // EXPO 2027 Belgrado (ex "Balcani Occidentali"): solo per Fiere ed Eventi Internazionali, unica
  // misura in cui il check è sopravvissuto all'aggiornamento della circolare SIMEST.
  if (measure.id === 'fiere_eventi_internazionali' && input.ca_fiere_expo_belgrado_2027) {
    activeBonuses.push('EXPO 2027 Belgrado');
  }

  const maxGrantApplicable = result.maxGrantPercentage !== undefined 
    ? result.maxGrantPercentage 
    : (measure.baseGrantPercentage * 100);

  const measureRows = [
    [
      'Misura Selezionata:',
      measure.title,
      'Durata Finanziamento:',
      `${durationInfo.durationYears} anni (${durationInfo.preAmortizationYears} anni preammortamento)`
    ],
    [
      'Massimo Finanziabile:',
      `${maxFinInfo.percent}% del fatturato (Max ${formatEuro(maxFinInfo.maxAmount)})`,
      'Tetto Assoluto Misura:',
      formatEuro(maxFinInfo.cap)
    ],
    [
      'Fondo Perduto Max Concedibile:',
      `${maxGrantApplicable.toFixed(2).replace('.', ',')}% (con premialità)`,
      'Vincolo Spesa Transizione:',
      `${transitionRule.percent}% (minimo obbligatorio)`
    ],
    [
      'Premialità Attive:',
      activeBonuses.length > 0 ? activeBonuses.join(', ') : 'Nessuna premialità aggiuntiva attiva',
      '',
      ''
    ],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [],
    body: measureRows,
    styles: {
      fontSize: 7.5,
      cellPadding: 1.8,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 46 },
      1: { fontStyle: 'normal', cellWidth: 46 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 46 },
      3: { fontStyle: 'normal', cellWidth: 44 },
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // -------------------------------------------------------------
  // 3. MATRICE DEGLI SCENARI OTTIMALI
  // -------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138);
  const sectionTitle = selectedCategory 
    ? `3. SCENARI OTTIMALI — ${visibleGroups[0]?.mccGroupName || 'RATING SELEZIONATO'}`
    : '3. SCENARI OTTIMALI — CONFRONTO SULLE 3 FASCE DI MERITO MCC';
  doc.text(sectionTitle, 14, currentY);

  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.3);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Gli scenari mostrano le combinazioni ottimali per ciascun livello di tasso agevolato SIMEST (10%, 50%, 80% del tasso di rif. UE), massimizzando il Fondo Perduto o l\'Investimento Complessivo nel limite del Plafond De Minimis disponibile.',
    14,
    currentY,
    { maxWidth: pageWidth - 28 }
  );
  currentY += 5.5;

  // Generazione tabelle per ogni gruppo MCC visibile
  visibleGroups.forEach((group, gIdx) => {
    // Controllo spazio rimanente per evitare tabelle spezzate
    if (currentY > pageHeight - 65) {
      doc.addPage();
      currentY = 16;
    }

    // Intestazione Gruppo
    doc.setFillColor(241, 245, 249); // slate-100
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, currentY, pageWidth - 28, 6.5, 1, 1, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(`${group.mccGroupName}`, 18, currentY + 4.5);

    currentY += 8;

    // Righe tabella per i 3 rate tiers (10%, 50%, 80%)
    const tableBody: any[] = [];

    group.rateTiers.forEach((tier) => {
      // Scenario A: Max Fondo Perduto
      const scenA = tier.maxGrantScenario;
      tableBody.push([
        `${tier.tierPercentage}% del rif.\n(Tasso ${tier.subsidizedRate.toFixed(3).replace('.', ',')}%)`,
        'Massimizzazione\nFondo Perduto',
        ...(scenA.isBelowMinInvestment
          ? ["Scenario non applicabile: De Minimis insufficiente per l'importo minimo di spesa della misura", '', '', '', '']
          : [
              formatEuro(scenA.investmentAmount),
              `${formatEuro(scenA.grantAmount)}\n(${formatPercent(scenA.grantPercentage)})`,
              formatEuro(scenA.loanAmount),
              formatEuro(scenA.loanEsl),
              `${formatEuro(scenA.deMinimisAbsorbed)}\n(${scenA.deMinimisUsagePercent.toFixed(1).replace('.', ',')}%)`,
            ]),
      ]);

      // Scenario B: Max Investimento Totale
      const scenB = tier.maxInvestmentScenario;
      tableBody.push([
        `${tier.tierPercentage}% del rif.\n(Tasso ${tier.subsidizedRate.toFixed(3).replace('.', ',')}%)`,
        'Massimizzazione\nInvestimento Totale',
        ...(scenB.isBelowMinInvestment
          ? ["Scenario non applicabile: De Minimis insufficiente per l'importo minimo di spesa della misura", '', '', '', '']
          : [
              formatEuro(scenB.investmentAmount),
              `${formatEuro(scenB.grantAmount)}\n(${formatPercent(scenB.grantPercentage)})`,
              formatEuro(scenB.loanAmount),
              formatEuro(scenB.loanEsl),
              `${formatEuro(scenB.deMinimisAbsorbed)}\n(${scenB.deMinimisUsagePercent.toFixed(1).replace('.', ',')}%)`,
            ]),
      ]);
    });

    autoTable(doc, {
      startY: currentY,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      head: [[
        'Tasso SIMEST',
        'Obiettivo Scenario',
        'Tot. Investimento',
        'Fondo Perduto',
        'Finanziamento',
        'ESL Finanziamento',
        'De Minimis Tot.'
      ]],
      body: tableBody,
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontSize: 7,
        fontStyle: 'bold',
        halign: 'center',
        cellPadding: 2,
      },
      styles: {
        fontSize: 6.8,
        cellPadding: 2,
        textColor: [30, 41, 59],
        valign: 'middle',
      },
      columnStyles: {
        0: { cellWidth: 25, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 31, fontStyle: 'bold' },
        2: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
        3: { cellWidth: 26, halign: 'right' },
        4: { cellWidth: 26, halign: 'right' },
        5: { cellWidth: 24, halign: 'right' },
        6: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      },
    });

    currentY = (doc as any).lastAutoTable.finalY + 6;
  });

  // -------------------------------------------------------------
  // NOTE METODOLOGICHE & DISCLAIMER
  // -------------------------------------------------------------
  if (currentY > pageHeight - 38) {
    doc.addPage();
    currentY = 16;
  }

  const disclaimerText = 
    'Le risultanze del presente report hanno finalità esclusivamente simulatorie, estimative e di supporto decisionale, e non costituiscono impegno contrattuale o delibera formale di finanziamento.';

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  
  const textLines = doc.splitTextToSize(disclaimerText, pageWidth - 36);
  const boxHeight = (textLines.length * 3.4) + 6;

  doc.roundedRect(14, currentY, pageWidth - 28, boxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text(textLines, 18, currentY + 4);

  // -------------------------------------------------------------
  // NUMERO DI PAGINA IN HEADER E FOOTER STANDARD SU TUTTE LE PAGINE
  // -------------------------------------------------------------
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

  // Download PDF
  const cleanVat = vatNumber.replace(/[^a-zA-Z0-9_-]/g, '') || 'simulazione';
  const cleanMeasure = measure.id.slice(0, 15);
  const filename = `SIMEST_Scenari_Ottimali_${cleanVat}_${cleanMeasure}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}
