import React, { useState, useEffect } from 'react';
import { 
  Copy, 
  Check, 
  X, 
  ShieldCheck, 
  Mail, 
  KeyRound, 
  UserCheck, 
  Send,
  AlertCircle,
  RotateCw,
  Loader2
} from 'lucide-react';
import { AppUser } from '../../types';
import { sendCredentialsEmail, sendBatchClientCredentials } from '../../utils/emailService';

interface ChecklistCredentialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  newUsers: AppUser[];
  checklistName: string;
  projectName: string;
  companyName: string;
  consultantName?: string;
  // Persiste l'esito dell'invio (credentialsSentAt / lastCredentialsEmailStatus) sull'utente:
  // senza questo, il sistema non ha mai traccia di se/quando le credenziali siano state inviate.
  onUpdateUser?: (user: AppUser) => void;
}

export const ChecklistCredentialsModal: React.FC<ChecklistCredentialsModalProps> = ({
  isOpen,
  onClose,
  newUsers,
  checklistName,
  projectName,
  companyName,
  consultantName,
  onUpdateUser,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [emailStatuses, setEmailStatuses] = useState<Record<string, { status: 'idle' | 'sending' | 'sent' | 'error'; message?: string }>>({});
  const [isSendingAll, setIsSendingAll] = useState(false);
  const [hasAutoSent, setHasAutoSent] = useState(false);

  // Trigger automatic email dispatch from noreply@agevoly.it upon modal opening for new users
  useEffect(() => {
    if (isOpen && newUsers.length > 0 && !hasAutoSent) {
      setHasAutoSent(true);
      handleSendAllEmails();
    }
  }, [isOpen, newUsers]);

  if (!isOpen || newUsers.length === 0) return null;

  const handleSendSingleEmail = async (user: AppUser) => {
    setEmailStatuses(prev => ({
      ...prev,
      [user.id]: { status: 'sending' }
    }));

    try {
      const result = await sendCredentialsEmail({
        recipientEmail: user.email,
        recipientName: user.name || user.email,
        recipientRole: 'client',
        temporaryPassword: user.initialPassword || user.password,
        companyName,
        projectName,
        checklistName,
        consultantName: consultantName || user.parentConsultantName || 'Studio Agevoly',
      });

      if (result.success) {
        setEmailStatuses(prev => ({
          ...prev,
          [user.id]: {
            status: 'sent',
            message: result.isSimulated
              ? 'Inviata (noreply@agevoly.it - test)'
              : 'Inviata con successo da noreply@agevoly.it'
          }
        }));
        if (onUpdateUser) {
          onUpdateUser({
            ...user,
            credentialsSentAt: new Date().toISOString(),
            lastCredentialsEmailStatus: result.isSimulated ? 'simulated' : 'sent',
          });
        }
      } else {
        setEmailStatuses(prev => ({
          ...prev,
          [user.id]: { status: 'error', message: result.error || 'Errore invio' }
        }));
        if (onUpdateUser) {
          onUpdateUser({ ...user, lastCredentialsEmailStatus: 'failed' });
        }
      }
    } catch (err: any) {
      setEmailStatuses(prev => ({
        ...prev,
        [user.id]: { status: 'error', message: err.message || 'Errore invio' }
      }));
      if (onUpdateUser) {
        onUpdateUser({ ...user, lastCredentialsEmailStatus: 'failed' });
      }
    }
  };

  const handleSendAllEmails = async () => {
    setIsSendingAll(true);
    // Mark all as sending
    const initialStatuses: Record<string, { status: 'sending' }> = {};
    newUsers.forEach(u => {
      initialStatuses[u.id] = { status: 'sending' };
    });
    setEmailStatuses(prev => ({ ...prev, ...initialStatuses }));

    try {
      const batchResult = await sendBatchClientCredentials({
        clients: newUsers.map(u => ({
          email: u.email,
          name: u.name,
          temporaryPassword: u.initialPassword || u.password,
        })),
        companyName,
        projectName,
        checklistName,
        consultantName,
      });

      const updatedStatuses: Record<string, { status: 'sent' | 'error'; message?: string }> = {};
      const sentAtIso = new Date().toISOString();
      if (batchResult.results && batchResult.results.length > 0) {
        batchResult.results.forEach(res => {
          const matchedUser = newUsers.find(u => u.email.toLowerCase() === res.email.toLowerCase());
          if (matchedUser) {
            updatedStatuses[matchedUser.id] = {
              status: res.success ? 'sent' : 'error',
              message: res.success
                ? 'Inviata da noreply@agevoly.it'
                : (res.error || 'Errore durante la spedizione')
            };
            if (onUpdateUser) {
              onUpdateUser(res.success
                ? { ...matchedUser, credentialsSentAt: sentAtIso, lastCredentialsEmailStatus: res.isSimulated ? 'simulated' : 'sent' }
                : { ...matchedUser, lastCredentialsEmailStatus: 'failed' }
              );
            }
          }
        });
      } else {
        newUsers.forEach(u => {
          updatedStatuses[u.id] = {
            status: 'sent',
            message: 'Inviata con successo da noreply@agevoly.it'
          };
          if (onUpdateUser) {
            onUpdateUser({ ...u, credentialsSentAt: sentAtIso, lastCredentialsEmailStatus: 'sent' });
          }
        });
      }

      setEmailStatuses(prev => ({ ...prev, ...updatedStatuses }));
    } catch (err) {
      // Fallback
      for (const u of newUsers) {
        await handleSendSingleEmail(u);
      }
    } finally {
      setIsSendingAll(false);
    }
  };

  const handleCopySingle = (user: AppUser) => {
    const text = `Credenziali di Accesso Agevoly - Portale Documentale Clienti
Azienda: ${companyName}
Bando/Progetto: ${projectName}
Check-list: ${checklistName}

E-mail (Username): ${user.email}
Password Temporanea: ${user.initialPassword || user.password}
(Al primo accesso ti verrà richiesto di impostare una nuova password personale).
Mittente notifica automatica: noreply@agevoly.it`;

    navigator.clipboard.writeText(text);
    setCopiedId(user.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleCopyAll = () => {
    const lines = newUsers.map((u, idx) => {
      return `[Cliente ${idx + 1}]
E-mail: ${u.email}
Password Temporanea: ${u.initialPassword || u.password}
(Al primo accesso ti verrà richiesto di impostare una nuova password personale).`;
    }).join('\n\n');

    const fullText = `Gentile Cliente,
Di seguito le credenziali generate per l'accesso al Portale Check-list Documentale Agevoly per la pratica:
Azienda: ${companyName}
Bando / Progetto: ${projectName}
Fascicolo: ${checklistName}

${lines}

Al primo accesso il sistema richiederà l'impostazione di una nuova password riservata.
Comunicazione automatica inviata dall'indirizzo noreply@agevoly.it`;

    navigator.clipboard.writeText(fullText);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2500);
  };

  const totalSent = Object.values(emailStatuses).filter((s: any) => s?.status === 'sent').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-amber-600 via-amber-700 to-amber-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white/20 rounded-xl">
              <UserCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold">
                Account Clienti Creati & Invio Credenziali
              </h3>
              <p className="text-[11px] text-amber-100 flex items-center gap-1.5">
                <Mail className="w-3 h-3 text-amber-200" />
                <span>Mittente ufficiale: <strong>noreply@agevoly.it</strong></span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs">
          {/* Dispatch Banner */}
          <div className={`p-3 rounded-xl border flex items-start gap-2.5 transition ${
            isSendingAll 
              ? 'bg-blue-50 border-blue-200 text-blue-900' 
              : totalSent === newUsers.length
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200/80 text-amber-900'
          }`}>
            {isSendingAll ? (
              <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0 mt-0.5" />
            ) : totalSent === newUsers.length ? (
              <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            )}
            <div className="leading-relaxed">
              {isSendingAll ? (
                <span>Invio delle credenziali e della password provvisoria in corso dall'indirizzo <strong>noreply@agevoly.it</strong>...</span>
              ) : totalSent === newUsers.length ? (
                <span>Credenziali con password provvisoria inviate con successo a tutti i clienti da <strong>noreply@agevoly.it</strong>. Al primo accesso verrà richiesto il cambio password obbligatorio.</span>
              ) : (
                <span>Il sistema ha predisposto gli account cliente e l'invio delle credenziali con password provvisoria da <strong>noreply@agevoly.it</strong>.</span>
              )}
            </div>
          </div>

          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
            {newUsers.map((u) => {
              const emailStatus = emailStatuses[u.id];
              return (
                <div
                  key={u.id}
                  className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900">
                      <Mail className="w-3.5 h-3.5 text-blue-600" />
                      <span>{u.email}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-600 font-mono text-[11px]">
                      <span className="text-slate-500">Password provvisoria:</span>
                      <strong className="px-1.5 py-0.5 bg-amber-50 border border-amber-200 rounded text-amber-900 select-all">
                        {u.initialPassword || u.password}
                      </strong>
                    </div>
                    {/* Status e-mail */}
                    <div className="text-[10px] flex items-center gap-1">
                      {emailStatus?.status === 'sending' && (
                        <span className="text-blue-600 flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Invio da noreply@agevoly.it...</span>
                        </span>
                      )}
                      {emailStatus?.status === 'sent' && (
                        <span className="text-emerald-600 font-semibold flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          <span>Email inviata (noreply@agevoly.it)</span>
                        </span>
                      )}
                      {emailStatus?.status === 'error' && (
                        <span className="text-rose-600 font-semibold flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" />
                          <span>{emailStatus.message || 'Errore invio'}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSendSingleEmail(u)}
                      disabled={emailStatus?.status === 'sending'}
                      className="px-2 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1 shadow-2xs transition cursor-pointer"
                      title="Re-invia email da noreply@agevoly.it"
                    >
                      <Send className="w-3 h-3 text-amber-600" />
                      <span className="hidden sm:inline">Invia mail</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopySingle(u)}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                    >
                      {copiedId === u.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700 font-bold">Copiato!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                          <span>Copia</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleSendAllEmails}
                disabled={isSendingAll}
                className="w-full sm:w-auto px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
                title="Spedisci credenziali a tutti i clienti da noreply@agevoly.it"
              >
                {isSendingAll ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" />
                    <span>Invio in corso...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 text-amber-700" />
                    <span>Re-invia a tutti</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCopyAll}
                className="w-full sm:w-auto px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-xl flex items-center justify-center gap-2 shadow-xs transition cursor-pointer"
              >
                {copiedAll ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>Copiato!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-300" />
                    <span>Copia testo</span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl transition shadow-xs cursor-pointer"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

