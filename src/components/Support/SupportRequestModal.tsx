import React, { useState } from 'react';
import { Bug, X, Send, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { AppUser } from '../../types';

interface SupportRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AppUser;
}

const SUPPORT_SUBJECTS = [
  'Richiedi Assistenza',
  'Segnala un Malfunzionamento',
  'Suggerisci una modifica o una nuova funzionalità'
] as const;

const ROLE_LABELS: Record<string, string> = {
  admin: 'Amministratore',
  consulente: 'Consulente',
  collaboratore: 'Collaboratore',
  client: 'Cliente'
};

export const SupportRequestModal: React.FC<SupportRequestModalProps> = ({ isOpen, onClose, currentUser }) => {
  const [subject, setSubject] = useState<string>(SUPPORT_SUBJECTS[0]);
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setSubject(SUPPORT_SUBJECTS[0]);
    setMessage('');
    setErrorMessage(null);
    setSuccessMessage(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanMessage = message.trim();
    if (cleanMessage.length < 5) {
      setErrorMessage('Descrivi la richiesta con almeno qualche parola in più.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/support/send-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          message: cleanMessage,
          name: currentUser.name,
          email: currentUser.email,
          role: ROLE_LABELS[currentUser.role] || currentUser.role
        })
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMessage('Richiesta inviata con successo. Il nostro team ti risponderà via email al più presto.');
        setMessage('');
      } else {
        setErrorMessage(data.error || 'Impossibile inviare la richiesta. Riprova più tardi.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Errore di connessione durante l\'invio della richiesta.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/75 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        id="modal-support-request"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Modal Header */}
        <div className="bg-[#12202F] text-white p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
              <Bug className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base font-bold tracking-tight text-white">Assistenza</h3>
              <p className="text-[11px] text-slate-300 mt-0.5">Scrivi al team Agevoly</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title="Chiudi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5">
          {successMessage ? (
            <div className="py-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="text-sm text-slate-700 max-w-xs mx-auto">{successMessage}</p>
              <button
                type="button"
                onClick={handleClose}
                className="mt-2 px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Oggetto</label>
                <select
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                >
                  {SUPPORT_SUBJECTS.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Messaggio</label>
                <textarea
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  rows={5}
                  maxLength={5000}
                  placeholder="Descrivi la tua richiesta, il malfunzionamento riscontrato o il suggerimento..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 resize-none"
                />
                <div className="text-[10px] text-slate-400 text-right">{message.length} / 5000</div>
              </div>

              <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                Verrà inviato da <span className="font-semibold text-slate-700">{currentUser.name}</span> ({ROLE_LABELS[currentUser.role] || currentUser.role}) — {currentUser.email}
              </div>

              {errorMessage && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="flex-1">{errorMessage}</div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition shadow-xs active:scale-[0.98] cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Invio in corso...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Invia Richiesta</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
