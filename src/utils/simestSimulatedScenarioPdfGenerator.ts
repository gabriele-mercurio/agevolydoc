import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  SimestMeasure,
  SimestVerificationInput,
  SimestVerificationResult,
  EnterpriseEntity,
  PdfBrandingData
} from '../types';
import { formatEuro, formatPercent } from './deMinimisCalculations';
import { calculateMaxFinanziabile, getSimestLoanDuration, getSimestTransitionPercentageRule, getSimestSubsidiariesLimitRule, usesLatamStyleRules, getLatamStyleRegion } from './simestCalculations';
import { calculateUnitLoanEsl } from './simestOptimalScenarios';
import { drawPdfBrandingHeader } from './pdfBrandingHeader';

export interface SimestSimulatedScenarioPdfOptions {
  measure: SimestMeasure;
  input: SimestVerificationInput;
  result: SimestVerificationResult;
  currentEntity?: EnterpriseEntity;
  officialReferenceRate?: number;
  branding?: PdfBrandingData;
}

export function generateSimestSimulatedScenarioPdf({
  measure,
  input,
  result,
  currentEntity,
  officialReferenceRate = 3.71,
  branding,
}: SimestSimulatedScenarioPdfOptions): void {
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

  const reportId = `SIMEST-SIM-${Date.now().toString().slice(-8)}`;

  // Dati di calcolo
  const isInserimentoMercatiMeasure = measure?.id === 'inserimento_mercati';
  const isTemporaryManagerMeasure = measure?.id === 'temporary_manager';
  const isLatamStyleMeasure = usesLatamStyleRules(measure?.id);
  const latamRegion = getLatamStyleRegion(measure?.id);
  const maxFinInfo = calculateMaxFinanziabile(input.annualRevenueAvg, input.companyType, input.isInnovativeStartup);
  const { durationYears, preAmortizationYears } = getSimestLoanDuration(input, measure);
  const transitionRule = getSimestTransitionPercentageRule(input, measure);
  const subsidiariesLimitRule = getSimestSubsidiariesLimitRule(input, measure);
  const deMinimisAvailable = typeof input.deMinimisAvailable === 'number' && input.deMinimisAvailable >= 0
    ? input.deMinimisAvailable
    : 300000;

  // Valori simulati correnti
  const activeRateTier = input.simulatedRateTier || 10;
  const currentSubsidizedRate = Math.round(((officialReferenceRate * activeRateTier) / 100) * 1000) / 1000;
  const currentGrantPercent = typeof input.simulatedGrantPercentage === 'number' ? input.simulatedGrantPercentage : (result.grantPercentage || 0);

  const digitalEco = input.digitalEcoInvestments || 0;
  const other = input.otherInvestments || 0;
  const subsidiary = input.subsidiaryFinancingAmount || 0;

  // Voci di spesa specifiche di Competitività America Latina: "Piano di investimenti America
  // Latina" resta un "di cui" di "other", mentre le due Consulenze sono voci indipendenti che
  // concorrono anch'esse al totale investimento simulato.
  const latamInvestmentPlan = input.latamInvestmentPlanAmount || 0;
  const latamEnvironmentalConsulting = input.latamEnvironmentalConsultingAmount || 0;
  const latamApplicationConsulting = input.latamApplicationConsultingAmount || 0;

  const totalSimulated = isLatamStyleMeasure
    ? digitalEco + other + latamEnvironmentalConsulting + latamApplicationConsulting
    : digitalEco + other;

  const actualTransitionPercent = totalSimulated > 0 ? (digitalEco / totalSimulated) * 100 : 0;
  const actualOtherPercent = totalSimulated > 0 ? (other / totalSimulated) * 100 : 0;
  const subsidiaryPercent = totalSimulated > 0 ? (subsidiary / totalSimulated) * 100 : 0;

  const digitalEcoLabel = isTemporaryManagerMeasure
    ? 'Spese Contratto Temporary Manager:'
    : isLatamStyleMeasure
    ? 'Investimenti Sostenibilità/Innovazione:'
    : 'Transizione Digitale / Ecologica:';
  const otherLabel = isTemporaryManagerMeasure
    ? 'Altre Spese Progetto:'
    : isLatamStyleMeasure
    ? `Investimenti Sviluppo Mercato ${latamRegion.name}:`
    : 'Altri Investimenti Ammissibili:';

  const subsidizedLoanAmount = result.subsidizedLoanAmount || 0;
  const grantAmount = result.grantAmount || 0;

  // Calcolo per le 3 fasce MCC
  const marketRate1_2 = officialReferenceRate + 0.00;
  const unitEsl1_2 = calculateUnitLoanEsl(durationYears, preAmortizationYears, currentSubsidizedRate, marketRate1_2, isInserimentoMercatiMeasure);
  const loanEsl1_2 = Math.round(subsidizedLoanAmount * unitEsl1_2 * 100) / 100;
  const totalDeMinimis1_2 = Math.round((grantAmount + loanEsl1_2) * 100) / 100;
  const isExceeded1_2 = totalDeMinimis1_2 > deMinimisAvailable;

  const marketRate3_4_5 = officialReferenceRate + 1.20;
  const unitEsl3_4_5 = calculateUnitLoanEsl(durationYears, preAmortizationYears, currentSubsidizedRate, marketRate3_4_5, isInserimentoMercatiMeasure);
  const loanEsl3_4_5 = Math.round(subsidizedLoanAmount * unitEsl3_4_5 * 100) / 100;
  const totalDeMinimis3_4_5 = Math.round((grantAmount + loanEsl3_4_5) * 100) / 100;
  const isExceeded3_4_5 = totalDeMinimis3_4_5 > deMinimisAvailable;

  const marketRateSup = officialReferenceRate + 3.00;
  const unitEslSup = calculateUnitLoanEsl(durationYears, preAmortizationYears, currentSubsidizedRate, marketRateSup, isInserimentoMercatiMeasure);
  const loanEslSup = Math.round(subsidizedLoanAmount * unitEslSup * 100) / 100;
  const totalDeMinimisSup = Math.round((grantAmount + loanEslSup) * 100) / 100;
  const isExceededSup = totalDeMinimisSup > deMinimisAvailable;

  const selectedRating = input.mccRatingClass;
  let selectedCategory: 'class_1_2' | 'class_3_4_5' | 'class_superior' | null = null;
  if (selectedRating && selectedRating >= 1 && selectedRating <= 9) {
    if (selectedRating === 1 || selectedRating === 2) selectedCategory = 'class_1_2';
    else if (selectedRating >= 3 && selectedRating <= 5) selectedCategory = 'class_3_4_5';
    else selectedCategory = 'class_superior';
  }

  // -------------------------------------------------------------
  // HEADER BANNER
  // -------------------------------------------------------------
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(14, currentY, pageWidth - 28, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('REPORT SIMULAZIONE PERSONALIZZATA SIMEST', 18, currentY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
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
  doc.setTextColor(30, 58, 138);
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
    ['Scoring Rating MCC:', ratingLabel, 'Plafond De Minimis Residuo:', formatEuro(deMinimisAvailable)],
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
  // 2. DETTAGLIO INVESTIMENTO & PARAMETRI SIMULATI
  // -------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138);
  doc.text('2. DETTAGLIO SPESE & PARAMETRI DELLO SCENARIO SIMULATO', 14, currentY);

  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.3);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 4.5;

  const maxGrantApplicable = result.maxGrantPercentage !== undefined 
    ? result.maxGrantPercentage 
    : (measure.baseGrantPercentage * 100);

  const investmentRows = [
    [
      digitalEcoLabel,
      `${formatEuro(digitalEco)} (${actualTransitionPercent.toFixed(2).replace('.', ',')}%)`,
      'Vincolo Minimo Transizione:',
      `${transitionRule.percent}% (${actualTransitionPercent >= transitionRule.percent ? 'RISPETTATO' : 'INSUFFICIENTE'})`
    ],
    [
      otherLabel,
      `${formatEuro(other)} (${actualOtherPercent.toFixed(2).replace('.', ',')}%)`,
      'Quota per Imprese Controllate:',
      subsidiary > 0 ? `${formatEuro(subsidiary)} (${subsidiaryPercent.toFixed(2).replace('.', ',')}%)` : 'Non presente'
    ],
    ...(isLatamStyleMeasure ? [[
      `di cui Piano Investimenti ${latamRegion.name}:`,
      latamInvestmentPlan > 0 ? formatEuro(latamInvestmentPlan) : 'Non presente',
      'Consulenze Conformità Ambientale:',
      latamEnvironmentalConsulting > 0 ? formatEuro(latamEnvironmentalConsulting) : 'Non presente'
    ], [
      'Consulenze e Asseverazioni Pratica:',
      latamApplicationConsulting > 0 ? formatEuro(latamApplicationConsulting) : 'Non presente',
      '',
      ''
    ]] : []),
    [
      'Totale Investimento Simulato:',
      formatEuro(totalSimulated),
      'Massimo Finanziabile Norma:',
      `${maxFinInfo.percent}% del fatturato (Max ${formatEuro(maxFinInfo.maxAmount)})`
    ],
    [
      'Percentuale Fondo Perduto Impostata:',
      `${currentGrantPercent.toFixed(2).replace('.', ',')}% (Max ${maxGrantApplicable.toFixed(2).replace('.', ',')}%)`,
      'Tasso Agevolato SIMEST:',
      `${activeRateTier}% del rif. UE (${currentSubsidizedRate.toFixed(3).replace('.', ',')}%)`
    ],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [],
    body: investmentRows,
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
  // 3. PROSPETTO ECONOMICO-FINANZIARIO DELL'OPERAZIONE SIMULATA
  // -------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138);
  doc.text('3. COMPOSIZIONE AGEVOLAZIONE & ASSORBIMENTO PLAFOND DE MINIMIS', 14, currentY);

  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.3);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 4.5;

  // Tabella di sintesi / confronto fasce MCC
  let mccTableRows: any[] = [];

  const addMccRow = (label: string, esl: number, totalDeMin: number, isExceeded: boolean) => {
    const usageP = deMinimisAvailable > 0 ? (totalDeMin / deMinimisAvailable) * 100 : 0;
    const delta = Math.abs(deMinimisAvailable - totalDeMin);
    return [
      label,
      formatEuro(totalSimulated),
      `${formatEuro(grantAmount)}\n(${currentGrantPercent.toFixed(2).replace('.', ',')}%)`,
      formatEuro(subsidizedLoanAmount),
      formatEuro(esl),
      `${formatEuro(totalDeMin)}\n(${usageP.toFixed(1).replace('.', ',')}%)`,
      isExceeded ? `ECCEDE IL PLAFOND\n(+${formatEuro(delta)})` : `RISPETTATO\n(Residuo: ${formatEuro(delta)})`
    ];
  };

  if (selectedCategory === 'class_1_2') {
    mccTableRows.push(addMccRow(`Classe ${selectedRating} (Fascia 1-2 • Rating Ottimo)`, loanEsl1_2, totalDeMinimis1_2, isExceeded1_2));
  } else if (selectedCategory === 'class_3_4_5') {
    mccTableRows.push(addMccRow(`Classe ${selectedRating} (Fascia 3-5 • Rating Buono)`, loanEsl3_4_5, totalDeMinimis3_4_5, isExceeded3_4_5));
  } else if (selectedCategory === 'class_superior') {
    mccTableRows.push(addMccRow(`Classe ${selectedRating} (Fascia 6-9 • Rating Sufficiente)`, loanEslSup, totalDeMinimisSup, isExceededSup));
  } else {
    // Tutte e 3 le fasce
    mccTableRows.push(addMccRow('Fascia 1-2 (Rating Ottimo)', loanEsl1_2, totalDeMinimis1_2, isExceeded1_2));
    mccTableRows.push(addMccRow('Fascia 3-5 (Rating Buono)', loanEsl3_4_5, totalDeMinimis3_4_5, isExceeded3_4_5));
    mccTableRows.push(addMccRow('Fascia 6-9 (Rating Sufficiente)', loanEslSup, totalDeMinimisSup, isExceededSup));
  }

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [[
      'Livello Rating MCC',
      'Tot. Investimento',
      'Fondo Perduto',
      'Finanziamento',
      'ESL Finanziamento',
      'De Minimis Tot.',
      'Stato Plafond'
    ]],
    body: mccTableRows,
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 7.2,
      fontStyle: 'bold',
      halign: 'center',
      cellPadding: 2.2,
    },
    styles: {
      fontSize: 7,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 32, fontStyle: 'bold' },
      1: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      2: { cellWidth: 26, halign: 'right' },
      3: { cellWidth: 26, halign: 'right' },
      4: { cellWidth: 24, halign: 'right' },
      5: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 6) {
        if (typeof data.cell.raw === 'string' && data.cell.raw.includes('RISPETTATO')) {
          data.cell.styles.textColor = [16, 185, 129];
        } else {
          data.cell.styles.textColor = [220, 38, 38];
        }
      }
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 8;

  // -------------------------------------------------------------
  // DISCLAIMER & NOTE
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
  doc.setFontSize(6.8);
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
  const filename = `SIMEST_Scenario_Simulato_${cleanVat}_${cleanMeasure}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}
