import jsPDF from 'jspdf';
import { PdfBrandingData } from '../types';

const ROW_HEIGHT_MM = 9;
const LOGO_HEIGHT_MM = 7;
const LOGO_MAX_WIDTH_MM = 28; // evita che un logo molto orizzontale invada tutta la riga
const MARGIN_MM = 14;
const GAP_MM = 3;
const SEPARATOR = '   |   ';

/**
 * Disegna, se presente, la riga di personalizzazione del consulente (Marchio - Nome - Telefono -
 * Email) come primo elemento in alto nella prima pagina del PDF, prima di qualunque altro
 * contenuto del report. Gli elementi assenti (marchio, telefono, email sono tutti opzionali: solo
 * il nome è obbligatorio) vengono semplicemente saltati, senza lasciare spazi vuoti o separatori
 * doppi. Ritorna la nuova posizione Y da cui il resto del documento deve proseguire: se non c'è
 * alcuna personalizzazione da mostrare, ritorna `startY` invariato.
 */
export function drawPdfBrandingHeader(doc: jsPDF, branding: PdfBrandingData | undefined, startY: number): number {
  if (!branding || !branding.name?.trim()) return startY;

  const pageWidth = doc.internal.pageSize.getWidth();
  let x = MARGIN_MM;
  const textBaselineY = startY + ROW_HEIGHT_MM / 2 + 1.5;

  if (branding.logoDataUrl && branding.logoFormat) {
    const ratio = branding.logoAspectRatio && branding.logoAspectRatio > 0 ? branding.logoAspectRatio : 1;
    const logoWidth = Math.min(LOGO_HEIGHT_MM * ratio, LOGO_MAX_WIDTH_MM);
    const logoY = startY + (ROW_HEIGHT_MM - LOGO_HEIGHT_MM) / 2;
    try {
      doc.addImage(branding.logoDataUrl, branding.logoFormat, x, logoY, logoWidth, LOGO_HEIGHT_MM);
      x += logoWidth + GAP_MM;
    } catch {
      // Un logo corrotto o incompatibile non deve mai bloccare la generazione del PDF: si prosegue
      // semplicemente senza disegnarlo.
    }
  }

  const segments: Array<{ text: string; bold: boolean }> = [{ text: branding.name.trim(), bold: true }];
  if (branding.phone?.trim()) segments.push({ text: branding.phone.trim(), bold: false });
  if (branding.email?.trim()) segments.push({ text: branding.email.trim(), bold: false });

  doc.setFontSize(8.5);
  segments.forEach((segment, i) => {
    if (i > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(148, 163, 184); // slate-400
      doc.text(SEPARATOR, x, textBaselineY);
      x += doc.getTextWidth(SEPARATOR);
    }
    doc.setFont('helvetica', segment.bold ? 'bold' : 'normal');
    doc.setTextColor(segment.bold ? 15 : 71, segment.bold ? 23 : 85, segment.bold ? 42 : 105); // slate-900 / slate-600
    doc.text(segment.text, x, textBaselineY);
    x += doc.getTextWidth(segment.text);
  });

  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.2);
  doc.line(MARGIN_MM, startY + ROW_HEIGHT_MM + 1.5, pageWidth - MARGIN_MM, startY + ROW_HEIGHT_MM + 1.5);

  // Reset dei default usati dal resto dei generatori, per non lasciare lo stato del documento
  // alterato dopo il ritorno.
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');

  return startY + ROW_HEIGHT_MM + 5;
}
