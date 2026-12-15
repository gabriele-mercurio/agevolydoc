import jsPDF from 'jspdf';

/**
 * Disegna, su tutte le pagine del documento, il footer standard comune a tutti i PDF generati
 * dall'app: numero di pagina in alto a destra, linea separatrice, credito Agevoly a sinistra e
 * copyright a destra in fondo pagina. Stesso identico footer usato da mccRatingPdfGenerator,
 * companySizePdfGenerator, simestScenariosPdfGenerator, simestSimulatedScenarioPdfGenerator,
 * pdfReportGenerator e dnshPdfGenerator — un solo punto da aggiornare per tutti.
 */
export function drawPdfStandardFooter(doc: jsPDF): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = (doc as any).internal.getNumberOfPages();
  const year = new Date().getFullYear();

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`Pag. ${i}/${totalPages}`, pageWidth - 14, 10, { align: 'right' } as any);

    doc.setFontSize(6.8);
    doc.setTextColor(148, 163, 184);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
    doc.text('Documento elaborato da Agevoly - Piattaforma per i professionisti della Finanza Agevolata', 14, pageHeight - 6);
    doc.text(`© ${year} - www.agevoly.it`, pageWidth - 14, pageHeight - 6, { align: 'right' } as any);
  }

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
}
