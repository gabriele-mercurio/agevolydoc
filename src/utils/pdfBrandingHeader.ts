import jsPDF from 'jspdf';
import { PdfBrandingData } from '../types';
import { EDI_LOGO } from './brandLogo';

const ROW_HEIGHT_MM = 9;
const LOGO_HEIGHT_MM = 7;
const LOGO_MAX_WIDTH_MM = 28; // evita che un logo molto orizzontale invada tutta la riga
const MARGIN_MM = 14;
const GAP_MM = 3;
const SEPARATOR = '   |   ';

/**
 * Disegna la riga di intestazione (Marchio - Nome - Telefono - Email) come primo elemento in alto
 * nella prima pagina del PDF, prima di qualunque altro contenuto del report. Il marchio è quello
 * caricato nell'intestazione PDF o, se manca, il logo EDI Consulting: così ogni PDF porta almeno il
 * logo, anche quando l'intestazione non è stata configurata. Gli elementi di testo assenti vengono
 * saltati, senza lasciare spazi vuoti o separatori doppi. Ritorna la nuova posizione Y da cui il
 * resto del documento deve proseguire.
 */
export function drawPdfBrandingHeader(doc: jsPDF, branding: PdfBrandingData | undefined, startY: number): number {
  const logo = branding?.logoDataUrl && branding.logoFormat
    ? { dataUrl: branding.logoDataUrl, format: branding.logoFormat, aspectRatio: branding.logoAspectRatio }
    : EDI_LOGO;

  const pageWidth = doc.internal.pageSize.getWidth();
  let x = MARGIN_MM;
  const textBaselineY = startY + ROW_HEIGHT_MM / 2 + 1.5;

  const ratio = logo.aspectRatio && logo.aspectRatio > 0 ? logo.aspectRatio : 1;
  const logoWidth = Math.min(LOGO_HEIGHT_MM * ratio, LOGO_MAX_WIDTH_MM);
  const logoHeight = logoWidth / ratio; // un logo molto orizzontale si riduce invece di deformarsi
  const logoY = startY + (ROW_HEIGHT_MM - logoHeight) / 2;
  try {
    doc.addImage(logo.dataUrl, logo.format, x, logoY, logoWidth, logoHeight);
    x += logoWidth + GAP_MM;
  } catch {
    // Un logo corrotto o incompatibile non deve mai bloccare la generazione del PDF: si prosegue
    // semplicemente senza disegnarlo.
  }

  const segments: Array<{ text: string; bold: boolean }> = [];
  if (branding?.name?.trim()) segments.push({ text: branding.name.trim(), bold: true });
  if (branding?.phone?.trim()) segments.push({ text: branding.phone.trim(), bold: false });
  if (branding?.email?.trim()) segments.push({ text: branding.email.trim(), bold: false });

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
