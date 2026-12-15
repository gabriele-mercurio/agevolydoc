import { AppUser, PdfBrandingData } from '../types';
import { resolveScopingConsultantId } from './accessControl';

// Vincoli sul file sorgente caricato dall'utente (prima della compressione)
export const PDF_LOGO_ALLOWED_TYPES = ['image/png', 'image/jpeg'];
export const PDF_LOGO_MAX_SOURCE_BYTES = 3 * 1024 * 1024; // 3 MB

// Vincolo sul risultato finale salvato su Firestore (dentro il documento users/{id}, limite 1 MiB
// per documento): un logo entro questa soglia lascia ampio margine e mantiene la generazione PDF
// rapida senza introdurre Firebase Storage solo per una singola immagine per consulente.
const PDF_LOGO_MAX_OUTPUT_BYTES = 250 * 1024; // 250 KB
// Altezze di ridimensionamento tentate in ordine, finché il risultato compresso non rientra nel
// limite: la maggior parte dei loghi già rientra al primo tentativo.
const PDF_LOGO_RESIZE_HEIGHTS = [220, 160, 110, 80];

export interface ProcessedPdfLogo {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  aspectRatio: number;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossibile leggere il file immagine.'));
    img.src = dataUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Impossibile leggere il file selezionato.'));
    reader.readAsDataURL(file);
  });
}

function canvasToDataUrl(canvas: HTMLCanvasElement, format: 'PNG' | 'JPEG'): string {
  return format === 'PNG' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIndex = dataUrl.indexOf(',');
  const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
  return Math.ceil((base64.length * 3) / 4);
}

/**
 * Valida, ridimensiona e comprime lato client il logo caricato dal consulente, senza mai inviare
 * il file originale al server: ridisegna l'immagine su un canvas ad altezza decrescente finché il
 * risultato non rientra nel limite salvabile su Firestore. PNG è preferito (mantiene la
 * trasparenza, tipica dei loghi); se anche alla risoluzione minima il PNG resta troppo pesante
 * (logo fotografico/complesso), ripiega su JPEG che comprime meglio le immagini non vettoriali.
 */
export async function processPdfLogoFile(file: File): Promise<ProcessedPdfLogo> {
  if (!PDF_LOGO_ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Formato non supportato: carica un file PNG o JPEG.');
  }
  if (file.size > PDF_LOGO_MAX_SOURCE_BYTES) {
    throw new Error('File troppo grande: la dimensione massima è 3 MB.');
  }

  const sourceDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(sourceDataUrl);
  if (!img.width || !img.height) {
    throw new Error('Immagine non valida.');
  }
  const aspectRatio = img.width / img.height;

  const preferredFormat: 'PNG' | 'JPEG' = file.type === 'image/png' ? 'PNG' : 'JPEG';
  const attempts: Array<'PNG' | 'JPEG'> = preferredFormat === 'PNG' ? ['PNG', 'JPEG'] : ['JPEG'];

  for (const format of attempts) {
    for (const targetHeight of PDF_LOGO_RESIZE_HEIGHTS) {
      const height = Math.min(targetHeight, img.height);
      const width = Math.round(height * aspectRatio);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Impossibile elaborare l\'immagine in questo browser.');
      if (format === 'JPEG') {
        // Il JPEG non supporta la trasparenza: sfondo bianco per evitare aree nere.
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvasToDataUrl(canvas, format);
      if (estimateBase64Bytes(dataUrl) <= PDF_LOGO_MAX_OUTPUT_BYTES) {
        return { dataUrl, format, aspectRatio };
      }
    }
  }

  throw new Error('Non è stato possibile comprimere l\'immagine a sufficienza: prova un file più semplice o più piccolo.');
}

/**
 * Risolve la personalizzazione PDF da applicare: per un consulente (o admin) è la propria, per un
 * collaboratore o un cliente è quella del consulente titolare a cui sono agganciati (nessuno dei
 * due può impostarla autonomamente, la ereditano soltanto).
 */
export function resolvePdfBranding(
  currentUser: AppUser | null | undefined,
  users: AppUser[]
): PdfBrandingData | undefined {
  if (!currentUser) return undefined;
  if (currentUser.role === 'consulente' || currentUser.role === 'admin') {
    return currentUser.pdfBranding;
  }
  const consultantId = resolveScopingConsultantId(currentUser);
  if (!consultantId) return undefined;
  const consultant = users.find(u => u.id === consultantId);
  return consultant?.pdfBranding;
}
