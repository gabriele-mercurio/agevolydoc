/**
 * Agevoly Email Dispatch Service
 * Gestione invio credenziali con password provvisoria per collaboratori e clienti
 * Mittente istituzionale designato: noreply@agevoly.it
 */
import { auth } from '../firebase';

async function authHeaders(): Promise<Record<string, string>> {
  const idToken = await auth.currentUser?.getIdToken();
  return idToken ? { Authorization: `Bearer ${idToken}` } : {};
}

// Alcuni percorsi di accesso (es. login amministratore di test, o un utente creato da un altro
// consulente/admin senza una vera sessione Firebase) non hanno un token Firebase attivo: l'invio
// automatico delle credenziali fallisce con un 401 tecnico dal server. Il messaggio grezzo non è
// comprensibile per un consulente: lo riscriviamo in modo chiaro e actionable, ricordando che le
// credenziali restano comunque disponibili per la copia manuale.
function humanizeEmailError(rawError?: string): string {
  if (rawError && /autorizzazione richiesta|bearer token mancante|401/i.test(rawError)) {
    return 'Invio automatico non disponibile per la sessione corrente (serve un accesso autenticato con email e password). Usa il pulsante "Copia" per comunicare le credenziali manualmente al cliente.';
  }
  return rawError || 'Errore durante l\'invio delle credenziali';
}

export interface CredentialsEmailPayload {
  recipientEmail: string;
  recipientName: string;
  recipientRole: 'collaboratore' | 'client';
  // Facoltativa quando isExistingUser è true (nessuna password provvisoria da comunicare).
  temporaryPassword?: string;
  companyName?: string;
  projectName?: string;
  checklistName?: string;
  consultantName?: string;
  appUrl?: string;
  // 'company-size'/'mcc-rating': testo dell'email generalizzato per l'invito a compilare il
  // Calcolo Dimensione d'Impresa o il Rating MCC invece della Check-list Documentale (default).
  purpose?: 'checklist' | 'company-size' | 'mcc-rating' | 'dnsh-checklist';
  // Il destinatario ha già un account (riusato, non appena creato): l'email invita ad accedere
  // con le credenziali esistenti invece di mostrare una password provvisoria.
  isExistingUser?: boolean;
}

export interface EmailDispatchResult {
  success: boolean;
  sender: string;
  isSimulated?: boolean;
  recipientEmail?: string;
  sentAt?: string;
  message?: string;
  error?: string;
}

export interface EmailServiceStatus {
  success: boolean;
  sender: string;
  host: string;
  port: number | string;
  isConfigured: boolean;
  mode: 'live_smtp' | 'simulated_ready';
  message: string;
}

/**
 * Verifica lo stato del servizio di invio mail
 */
export async function getEmailServiceStatus(): Promise<EmailServiceStatus> {
  try {
    const res = await fetch('/api/mail/status');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      sender: 'noreply@agevoly.it',
      host: 'smtps.aruba.it',
      port: 465,
      isConfigured: false,
      mode: 'simulated_ready',
      message: 'Impossibile verificare lo stato del server SMTP: ' + (err.message || 'Errore di rete')
    };
  }
}

/**
 * Invia credenziali e password provvisoria al collaboratore o al cliente
 * dall'indirizzo noreply@agevoly.it
 */
export async function sendCredentialsEmail(payload: CredentialsEmailPayload): Promise<EmailDispatchResult> {
  try {
    const defaultAppUrl = window.location.origin;
    const body = {
      ...payload,
      appUrl: payload.appUrl || defaultAppUrl,
    };

    const res = await fetch('/api/mail/send-credentials', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders()),
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Errore durante l\'invio delle credenziali');
    }

    return {
      success: true,
      sender: data.sender || 'noreply@agevoly.it',
      isSimulated: data.isSimulated,
      recipientEmail: data.recipientEmail || payload.recipientEmail,
      sentAt: data.sentAt || new Date().toISOString(),
      message: data.message || `Credenziali inviate con successo a ${payload.recipientEmail}`,
    };
  } catch (error: any) {
    console.error('[EmailService] Errore invio credenziali:', error);
    return {
      success: false,
      sender: 'noreply@agevoly.it',
      recipientEmail: payload.recipientEmail,
      error: humanizeEmailError(error.message),
    };
  }
}

/**
 * Invia credenziali in blocco per una lista di clienti di una check-list
 */
export async function sendBatchClientCredentials(options: {
  clients: Array<{ email: string; name?: string; temporaryPassword: string }>;
  companyName: string;
  projectName?: string;
  checklistName?: string;
  consultantName?: string;
}): Promise<{
  success: boolean;
  sender: string;
  sentCount: number;
  results: Array<{ email: string; success: boolean; isSimulated?: boolean; error?: string }>;
}> {
  try {
    const defaultAppUrl = window.location.origin;
    const res = await fetch('/api/mail/send-batch-credentials', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders()),
      },
      body: JSON.stringify({
        ...options,
        appUrl: defaultAppUrl,
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Errore invio batch');
    }

    return data;
  } catch (error: any) {
    console.error('[EmailService] Errore invio batch credenziali clienti:', error);
    // Fallback: tenta invio sequenziale
    const results = [];
    let count = 0;
    for (const cli of options.clients) {
      const singleRes = await sendCredentialsEmail({
        recipientEmail: cli.email,
        recipientName: cli.name || cli.email,
        recipientRole: 'client',
        temporaryPassword: cli.temporaryPassword,
        companyName: options.companyName,
        projectName: options.projectName,
        checklistName: options.checklistName,
        consultantName: options.consultantName,
      });
      if (singleRes.success) count++;
      results.push({
        email: cli.email,
        success: singleRes.success,
        isSimulated: singleRes.isSimulated,
        error: singleRes.error,
      });
    }

    return {
      success: count > 0,
      sender: 'noreply@agevoly.it',
      sentCount: count,
      results,
    };
  }
}
