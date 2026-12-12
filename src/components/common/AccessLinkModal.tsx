import React, { useState } from 'react';
import { X, Copy, Check, KeyRound } from 'lucide-react';

export interface AccessLinkNotice {
  email: string;
  link: string;
}

interface AccessLinkModalProps {
  notices: AccessLinkNotice[];
  onClose: () => void;
  /** Testo introduttivo; di default quello per l'email di invito non partita. */
  intro?: string;
}

// Mostrata quando il server non ha potuto inviare l'email di invito (SMTP non configurato) o quando si
// chiede "Copia link di accesso": chi lo vede copia il link e lo inoltra a mano all'utente.
export const AccessLinkModal: React.FC<AccessLinkModalProps> = ({ notices, onClose, intro }) => {
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  if (notices.length === 0) return null;

  const handleCopy = async (notice: AccessLinkNotice) => {
    try {
      await navigator.clipboard.writeText(notice.link);
      setCopiedEmail(notice.email);
      setTimeout(() => setCopiedEmail(null), 2000);
    } catch {
      // Copia non disponibile: il link resta selezionabile nel campo.
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#2F6FD8]" />
            <h3 className="font-bold text-slate-900 text-sm">Link di accesso da inoltrare</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-sm text-slate-700 max-h-[70vh] overflow-y-auto">
          <p>
            {intro || "L'email di invito non è partita (invio email non configurato sul server). Inoltra tu il link a ciascun utente: serve a impostare la password del suo account."}
          </p>
          {notices.map(notice => (
            <div key={notice.email} className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">{notice.email}</div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={notice.link}
                  onFocus={e => e.target.select()}
                  aria-label={`Link di accesso per ${notice.email}`}
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(notice)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-[#1E4A9A] hover:bg-[#10275A] text-white cursor-pointer shrink-0"
                >
                  {copiedEmail === notice.email ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedEmail === notice.email ? 'Copiato' : 'Copia'}</span>
                </button>
              </div>
            </div>
          ))}
          <p className="text-xs text-slate-500">Ogni link è personale: non condividerlo con altre persone. Scade dopo un po' di tempo: se non funziona più, creane uno nuovo.</p>
        </div>
      </div>
    </div>
  );
};
