import jsPDF from 'jspdf';

// Unica fonte del disclaimer DNSH: stesso testo in calce alla pagina e in tutti i PDF DNSH.
export const DNSH_DISCLAIMER_TEXT =
  'Le risultanze delle analisi derivano dai dati inseriti dall\'utente e delle informazioni acquisite dalla documentazione ufficiale DNSH ed in particolare dalle Linee Guida MEF, l\'analisi è basata sulle linee guida generali e potrebbero differire anche sostanzialmente dalle specifiche prescrizioni in ambito DNSH dei singoli bandi o provvedimenti legislativi o prescrizioni specifiche fornite dagli enti gestori. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; NON costituisce un documento ufficiale né una certificazione avente valore legale, e NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell\'Ente Istruttore o dell\'Amministrazione Concedente. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore, nonché per eventuali mancate registrazioni, ritardi di aggiornamento o difformità presenti nelle banche dati pubbliche.';

// Box disclaimer in fondo al contenuto del PDF, stesso stile degli altri PDF dell'app.
export function drawDnshPdfDisclaimer(doc: jsPDF, startY: number): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  const lines = doc.splitTextToSize(DNSH_DISCLAIMER_TEXT, pageWidth - 36);
  const boxHeight = lines.length * 3.8 + 6;

  let y = startY;
  if (y + boxHeight > pageHeight - 16) {
    doc.addPage();
    y = 20;
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, y, pageWidth - 28, boxHeight, 1.5, 1.5, 'FD');
  doc.setTextColor(71, 85, 105);
  doc.text(lines, 18, y + 4.5);
}
