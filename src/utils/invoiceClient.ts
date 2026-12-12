import { auth } from '../firebase';

const MAX_INVOICE_PDF_BYTES = 700 * 1024;

export async function invoiceAuthHeaders(): Promise<Record<string, string>> {
  const idToken = await auth.currentUser?.getIdToken();
  return idToken ? { Authorization: `Bearer ${idToken}` } : {};
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Errore di lettura del file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadInvoicePdf(
  transactionId: string,
  consultantId: string,
  file: File
): Promise<{ success: boolean; error?: string; fileName?: string }> {
  if (file.type !== 'application/pdf') {
    return { success: false, error: 'Puoi caricare solo file PDF.' };
  }
  if (file.size > MAX_INVOICE_PDF_BYTES) {
    return { success: false, error: `Il PDF non può superare ${Math.round(MAX_INVOICE_PDF_BYTES / 1024)} KB.` };
  }
  try {
    const fileBase64 = await readFileAsBase64(file);
    const headers = await invoiceAuthHeaders();
    const res = await fetch('/api/invoices/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ transactionId, consultantId, fileName: file.name, fileBase64 })
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Errore di connessione durante il caricamento.' };
  }
}

export async function downloadInvoicePdf(transactionId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await invoiceAuthHeaders();
    const res = await fetch(`/api/invoices/${encodeURIComponent(transactionId)}`, { headers });
    const data = await res.json();
    if (!data.success) return data;
    const link = document.createElement('a');
    link.href = data.fileBase64;
    link.download = data.fileName || `fattura_${transactionId}.pdf`;
    link.click();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Errore di connessione durante il download.' };
  }
}

export async function removeInvoicePdf(transactionId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await invoiceAuthHeaders();
    const res = await fetch(`/api/invoices/${encodeURIComponent(transactionId)}`, { method: 'DELETE', headers });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Errore di connessione durante la rimozione.' };
  }
}
