import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { EnterpriseEntity, PdfBrandingData, DnshAssessmentResult, DnshAssessmentInput, DnshDocRowOutcome, DnshDocumentChecklistRow, DnshCespiteStatus } from '../types';
import { drawPdfBrandingHeader } from './pdfBrandingHeader';
import { drawPdfStandardFooter } from './pdfStandardFooter';
import { countDnshOutcomes, computeObjectiveSummary, getDnshCespiteLabel, DnshObjectiveStatus } from './dnshCalculations';
import { DNSH_OBJECTIVES } from '../data/dnshSchema';
import { drawDnshPdfDisclaimer } from '../data/dnshDisclaimer';

const OUTCOME_LABELS: Record<DnshDocRowOutcome, string> = {
  conforme: 'Conforme',
  conforme_con_prescrizione: 'Conforme con prescrizione',
  verifica_tecnica_necessaria: 'Verifica tecnica necessaria',
  potenzialmente_non_conforme: 'Potenzialmente non conforme',
};

const CESPITE_STATUS_LABELS: Record<DnshCespiteStatus, string> = {
  ammissibile: 'Conforme',
  condizionato: 'Con prescrizioni',
  non_ammissibile: 'Potenzialmente non conforme',
};

const OBJECTIVE_STATUS_LABELS: Record<DnshObjectiveStatus, string> = {
  conforme: 'Conforme',
  con_prescrizioni: 'Con prescrizioni',
  potenzialmente_non_conforme: 'Potenzialmente non conforme',
  non_applicabile: 'Non applicabile',
};

export interface DnshPdfReportOptions {
  company: EnterpriseEntity;
  input: DnshAssessmentInput;
  result: DnshAssessmentResult;
  assessmentName?: string;
  notes?: string;
  branding?: PdfBrandingData;
}

export function generateDnshPdfReport({
  company,
  input,
  result,
  assessmentName,
  notes,
  branding,
}: DnshPdfReportOptions): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 14;
  currentY = drawPdfBrandingHeader(doc, branding, currentY);

  doc.setFillColor(15, 23, 42);
  doc.rect(14, currentY, pageWidth - 28, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('CHECK LIST DNSH (Do No Significant Harm)', 18, currentY + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${company.companyName} — P.IVA/CF ${company.vatNumber}`, 18, currentY + 15);
  if (assessmentName) {
    doc.setFontSize(8);
    doc.text(assessmentName, 18, currentY + 20);
  }
  currentY += 28;

  const isAdmissible = result.projectAdmissible;
  const hasExclusions = result.hasExclusions;
  const hasConditional = result.hasConditional;
  const outcomeColor: [number, number, number] = !isAdmissible ? [190, 30, 45] : (hasExclusions || hasConditional) ? [180, 130, 20] : [30, 110, 70];
  const outcomeTitle = !isAdmissible
    ? 'ESITO: NESSUN INVESTIMENTO AMMISSIBILE'
    : hasExclusions && hasConditional
    ? 'ESITO: PROGETTO AMMISSIBILE CON ESCLUSIONI E PRESCRIZIONI CONDIZIONALI'
    : hasExclusions
    ? 'ESITO: PROGETTO AMMISSIBILE CON ESCLUSIONI'
    : hasConditional
    ? 'ESITO: PROGETTO AMMISSIBILE CON PRESCRIZIONI CONDIZIONALI'
    : 'ESITO: PROGETTO 100% AMMISSIBILE AL VAGLIO DNSH';
  doc.setDrawColor(...outcomeColor);
  doc.setFillColor(outcomeColor[0], outcomeColor[1], outcomeColor[2], );
  doc.setLineWidth(0.4);
  doc.roundedRect(14, currentY, pageWidth - 28, 10, 1.5, 1.5, 'S');
  doc.setTextColor(outcomeColor[0], outcomeColor[1], outcomeColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(outcomeTitle, 18, currentY + 6.5);
  currentY += 15;

  doc.setTextColor(30, 41, 59);

  const projectCounts = countDnshOutcomes(result.documentChecklist);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('1. INDICATORI DI PROGETTO', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;
  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Esito', 'N. quesiti']],
    body: [
      [OUTCOME_LABELS.conforme, String(projectCounts.conforme)],
      [OUTCOME_LABELS.conforme_con_prescrizione, String(projectCounts.conforme_con_prescrizione)],
      [OUTCOME_LABELS.verifica_tecnica_necessaria, String(projectCounts.verifica_tecnica_necessaria)],
      [OUTCOME_LABELS.potenzialmente_non_conforme, String(projectCounts.potenzialmente_non_conforme)],
    ],
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [51, 65, 85] },
    columnStyles: { 0: { cellWidth: 100 } },
  });
  currentY = (doc as any).lastAutoTable.finalY + 8;

  const projectObjectiveSummary = computeObjectiveSummary(result.documentChecklist);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('2. OBIETTIVI DNSH', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;
  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Obiettivo', 'Esito']],
    body: DNSH_OBJECTIVES.map(objective => [objective, OBJECTIVE_STATUS_LABELS[projectObjectiveSummary[objective]]]),
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [51, 65, 85] },
    columnStyles: { 0: { cellWidth: 120 } },
  });
  currentY = (doc as any).lastAutoTable.finalY + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. INVESTIMENTI', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;

  const cespitiBody = result.cespiti.map(c => [
    c.investmentName || 'Investimento senza nome',
    `${c.cespiteId} - ${getDnshCespiteLabel(c.cespiteId)}`,
    !c.questionnaireComplete ? 'Questionario da completare' : c.status === 'non_ammissibile' ? 'Potenzialmente non conforme' : c.status === 'condizionato' ? 'Con prescrizioni' : 'Conforme',
    [...c.blockReasons, ...c.warnings].join(' ') || '—',
  ]);
  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Investimento', 'Modulo', 'Esito', 'Motivazioni / Prescrizioni']],
    body: cespitiBody.length > 0 ? cespitiBody : [['—', '—', '—', 'Nessun investimento valutato']],
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.5, textColor: [51, 65, 85] },
    columnStyles: { 0: { cellWidth: 42 }, 1: { cellWidth: 42 }, 2: { cellWidth: 24 } },
  });
  currentY = (doc as any).lastAutoTable.finalY + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('4. ELENCO DOCUMENTALE PER INVESTIMENTO', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 6;

  if (result.cespiti.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Nessun investimento valutato.', 18, currentY + 5);
    currentY += 12;
  } else {
    for (const cespite of result.cespiti) {
      const investmentRows = result.documentChecklist.filter(row => row.investmentId === cespite.investmentId);
      const raccolti = investmentRows.filter(row => row.outcome === 'conforme');
      const mancanti = investmentRows.filter(row => row.outcome !== 'conforme');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(cespite.investmentName || 'Investimento senza nome', 14, currentY + 3);
      currentY += 6;

      if (investmentRows.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Nessun documento ancora generato.', 18, currentY + 3);
        currentY += 9;
        continue;
      }

      if (raccolti.length > 0) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text(`Documenti raccolti (${raccolti.length})`, 18, currentY + 3);
        currentY += 6;
        autoTable(doc, {
          startY: currentY,
          margin: { left: 18, right: 14 },
          theme: 'grid',
          head: [['Documento Richiesto', 'Soggetto Emittente', 'Obiettivo DNSH']],
          body: raccolti.map(row => [row.documento, row.soggettoEmittente || '—', row.obiettivoDnsh || '—']),
          headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
          bodyStyles: { fontSize: 7, textColor: [51, 65, 85] },
          columnStyles: { 0: { cellWidth: 86 }, 1: { cellWidth: 40 } },
        });
        currentY = (doc as any).lastAutoTable.finalY + 6;
      }

      if (mancanti.length > 0) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text(`Documenti mancanti (${mancanti.length})`, 18, currentY + 3);
        currentY += 6;
        autoTable(doc, {
          startY: currentY,
          margin: { left: 18, right: 14 },
          theme: 'grid',
          head: [['Esito', 'Documento Richiesto', 'Soggetto Emittente', 'Obiettivo DNSH']],
          body: mancanti.map(row => [OUTCOME_LABELS[row.outcome], row.documento, row.soggettoEmittente || '—', row.obiettivoDnsh || '—']),
          headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
          bodyStyles: { fontSize: 7, textColor: [51, 65, 85] },
          columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 62 }, 2: { cellWidth: 34 } },
        });
        currentY = (doc as any).lastAutoTable.finalY + 6;
      }

      currentY += 2;
    }
  }

  if (notes && notes.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Note:', 14, currentY);
    doc.setFont('helvetica', 'normal');
    const noteLines = doc.splitTextToSize(notes.trim(), pageWidth - 28);
    doc.text(noteLines, 14, currentY + 4.5);
    currentY += 4.5 + noteLines.length * 3.8 + 4;
  }

  drawDnshPdfDisclaimer(doc, currentY);
  drawPdfStandardFooter(doc);

  const safeName = (company.companyName || 'azienda').replace(/[^\w\- ]+/g, '_');
  doc.save(`DNSH_${safeName}_${new Date().toISOString().split('T')[0]}.pdf`);
}

export interface DnshInvestmentReportPdfOptions {
  company: EnterpriseEntity;
  assessmentName?: string;
  investmentName: string;
  moduleLabel: string;
  status: DnshCespiteStatus;
  questionnaireComplete: boolean;
  rows: DnshDocumentChecklistRow[];
  branding?: PdfBrandingData;
}

/**
 * Report PDF di un singolo investimento (Report Investimento): nome del progetto/bando e dati
 * azienda in testa, stato generale, indicatori, i 6 obiettivi DNSH e l'elenco documentale diviso
 * per esito (conformi, con prescrizione, verifica tecnica necessaria, potenzialmente non conformi).
 */
export function generateDnshInvestmentReportPdf({
  company,
  assessmentName,
  investmentName,
  moduleLabel,
  status,
  questionnaireComplete,
  rows,
  branding,
}: DnshInvestmentReportPdfOptions): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 14;
  currentY = drawPdfBrandingHeader(doc, branding, currentY);

  doc.setFillColor(15, 23, 42);
  doc.rect(14, currentY, pageWidth - 28, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('REPORT INVESTIMENTO — CHECK LIST DNSH', 18, currentY + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${company.companyName} — P.IVA/CF ${company.vatNumber}`, 18, currentY + 15);
  doc.text(`Progetto: ${assessmentName || '—'}`, 18, currentY + 20.5);
  doc.setFontSize(8);
  doc.text(`${investmentName || 'Investimento senza nome'} — ${moduleLabel}`, 18, currentY + 25.5);
  currentY += 34;

  const statusColor: [number, number, number] = !questionnaireComplete
    ? [100, 116, 139]
    : status === 'non_ammissibile' ? [190, 30, 45] : status === 'condizionato' ? [180, 130, 20] : [30, 110, 70];
  const statusLabel = !questionnaireComplete ? 'Questionario da completare' : CESPITE_STATUS_LABELS[status];
  doc.setDrawColor(...statusColor);
  doc.setFillColor(statusColor[0], statusColor[1], statusColor[2]);
  doc.setLineWidth(0.4);
  doc.roundedRect(14, currentY, pageWidth - 28, 10, 1.5, 1.5, 'S');
  doc.setTextColor(...statusColor);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`ESITO: ${statusLabel.toUpperCase()}`, 18, currentY + 6.5);
  currentY += 16;

  const counts = countDnshOutcomes(rows);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('1. INDICATORI', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;
  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Esito', 'N. quesiti']],
    body: [
      [OUTCOME_LABELS.conforme, String(counts.conforme)],
      [OUTCOME_LABELS.conforme_con_prescrizione, String(counts.conforme_con_prescrizione)],
      [OUTCOME_LABELS.verifica_tecnica_necessaria, String(counts.verifica_tecnica_necessaria)],
      [OUTCOME_LABELS.potenzialmente_non_conforme, String(counts.potenzialmente_non_conforme)],
    ],
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [51, 65, 85] },
    columnStyles: { 0: { cellWidth: 100 } },
  });
  currentY = (doc as any).lastAutoTable.finalY + 8;

  const objectiveSummary = computeObjectiveSummary(rows);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('2. OBIETTIVI DNSH', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 5;
  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Obiettivo', 'Esito']],
    body: DNSH_OBJECTIVES.map(objective => [objective, OBJECTIVE_STATUS_LABELS[objectiveSummary[objective]]]),
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [51, 65, 85] },
    columnStyles: { 0: { cellWidth: 120 } },
  });
  currentY = (doc as any).lastAutoTable.finalY + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. ELENCO DOCUMENTALE', 14, currentY);
  doc.line(14, currentY + 1.5, pageWidth - 14, currentY + 1.5);
  currentY += 6;

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Nessun documento ancora generato.', 18, currentY + 5);
    currentY += 12;
  } else {
    // Due sotto-elenchi, raccolti/mancanti — stessa suddivisione del Report Investimento in app, non
    // i 4 esiti puntuali: più facile isolare "cosa manca ancora" da "cosa è già a posto" quando si
    // prepara la richiesta documentale al cliente. All'interno di "mancanti" l'esito di ciascuna riga
    // resta visibile in colonna, dato che mescola prescrizioni, verifiche tecniche e non conformità.
    const raccolti = rows.filter(row => row.outcome === 'conforme');
    const mancanti = rows.filter(row => row.outcome !== 'conforme');

    if (raccolti.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(`Documenti raccolti (${raccolti.length})`, 14, currentY + 3);
      currentY += 6;
      autoTable(doc, {
        startY: currentY,
        margin: { left: 14, right: 14 },
        theme: 'grid',
        head: [['Documento Richiesto', 'Soggetto Emittente', 'Obiettivo DNSH']],
        body: raccolti.map(row => [row.documento, row.soggettoEmittente || '—', row.obiettivoDnsh || '—']),
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
        bodyStyles: { fontSize: 7, textColor: [51, 65, 85] },
        columnStyles: { 0: { cellWidth: 90 }, 1: { cellWidth: 40 } },
      });
      currentY = (doc as any).lastAutoTable.finalY + 7;
    }

    if (mancanti.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(`Documenti mancanti (${mancanti.length})`, 14, currentY + 3);
      currentY += 6;
      autoTable(doc, {
        startY: currentY,
        margin: { left: 14, right: 14 },
        theme: 'grid',
        head: [['Esito', 'Documento Richiesto', 'Soggetto Emittente', 'Obiettivo DNSH']],
        body: mancanti.map(row => [OUTCOME_LABELS[row.outcome], row.documento, row.soggettoEmittente || '—', row.obiettivoDnsh || '—']),
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
        bodyStyles: { fontSize: 7, textColor: [51, 65, 85] },
        columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 68 }, 2: { cellWidth: 35 } },
      });
      currentY = (doc as any).lastAutoTable.finalY + 7;
    }
  }

  drawDnshPdfDisclaimer(doc, currentY);
  drawPdfStandardFooter(doc);

  const safeCompany = (company.companyName || 'azienda').replace(/[^\w\- ]+/g, '_');
  const safeInvestment = (investmentName || 'investimento').replace(/[^\w\- ]+/g, '_');
  doc.save(`DNSH_Report_${safeCompany}_${safeInvestment}_${new Date().toISOString().split('T')[0]}.pdf`);
}
