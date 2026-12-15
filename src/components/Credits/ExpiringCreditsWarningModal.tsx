import React, { useState } from 'react';
import { 
  AlertTriangle, 
  Clock, 
  Coins, 
  X, 
  Calendar, 
  CheckCircle2, 
  ArrowRight, 
  ShieldAlert
} from 'lucide-react';
import { CreditLot, ExpiringCreditsSummary } from '../../types';
import { calculateDaysRemaining } from '../../utils/creditsManager';

interface ExpiringCreditsWarningModalProps {
  isOpen: boolean;
  onClose: (dontShowAgain: boolean) => void;
  consultantName?: string;
  totalCredits?: number;
  expiringSummary?: ExpiringCreditsSummary;
  summary?: ExpiringCreditsSummary;
  onOpenCreditsHistory?: () => void;
  onViewCreditsHistory?: () => void;
}

export const ExpiringCreditsWarningModal: React.FC<ExpiringCreditsWarningModalProps> = ({
  isOpen,
  onClose,
  consultantName,
  totalCredits,
  expiringSummary,
  summary,
  onOpenCreditsHistory,
  onViewCreditsHistory
}) => {
  const [dontShowAgain, setDontShowAgain] = useState(false);

  const activeSummary = expiringSummary || summary;

  if (!isOpen || !activeSummary) return null;

  const { 
    totalExpiringCredits = 0, 
    expiringLots = [], 
    soonestExpiryDate = null, 
    minDaysRemaining = 0 
  } = activeSummary;

  const formatDate = (isoString: string) => {
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      return d.toLocaleDateString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
    } catch {
      return isoString;
    }
  };

  const getSourceTypeLabel = (type: string) => {
    switch (type) {
      case 'iscrizione':
        return 'Accredito all\'iscrizione';
      case 'acquisto':
        return 'Pacchetto acquistato';
      case 'omaggio':
        return 'Crediti omaggiati';
      case 'ricarica_admin':
        return 'Ricarica da Amministratore';
      case 'storno_ripristino':
        return 'Storno / Ripristino';
      default:
        return 'Accredito crediti';
    }
  };

  const handleClose = () => {
    onClose(dontShowAgain);
  };

  const handleOpenHistory = () => {
    onClose(dontShowAgain);
    if (onOpenCreditsHistory) {
      onOpenCreditsHistory();
    } else if (onViewCreditsHistory) {
      onViewCreditsHistory();
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expiring-credits-title"
    >
      <div 
        id="modal-expiring-credits-warning"
        className="bg-white rounded-2xl shadow-2xl border border-amber-200/80 max-w-xl w-full overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
      >
        {/* Modal Top Banner with Amber Accent */}
        <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-yellow-600 text-white p-5 sm:p-6 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur-xs border border-white/30 text-white flex items-center justify-center shrink-0 shadow-md">
              <Clock className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/25 text-[11px] font-bold text-white mb-1.5 uppercase tracking-wider">
                <AlertTriangle className="w-3 h-3 text-yellow-200" />
                Avviso Scadenza Imminente
              </div>
              <h2 id="expiring-credits-title" className="text-lg sm:text-xl font-black tracking-tight text-white">
                Attenzione: Crediti in Scadenza
              </h2>
              <p className="text-xs text-amber-100 mt-0.5">
                Gentile <strong>{consultantName}</strong>, sono presenti crediti con scadenza a 36 mesi tra meno di 30 giorni.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="text-white/80 hover:text-white hover:bg-white/20 p-1.5 rounded-lg transition cursor-pointer shrink-0"
            title="Chiudi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 space-y-5 max-h-[70vh] overflow-y-auto">
          {/* Highlight Card */}
          <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">
                Crediti in scadenza entro 30 giorni
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-3xl font-black font-mono text-amber-950">
                  {totalExpiringCredits}
                </span>
                <span className="text-xs font-semibold text-amber-800">
                  su un saldo attuale di {totalCredits} crediti
                </span>
              </div>
            </div>

            {minDaysRemaining !== null && (
              <div className="bg-white px-3.5 py-2 rounded-xl border border-amber-300 shadow-2xs text-right sm:text-left shrink-0">
                <span className="text-[10px] text-slate-500 font-medium block">
                  Prima data di scadenza:
                </span>
                <span className="text-xs font-black text-rose-700 block">
                  {soonestExpiryDate ? formatDate(soonestExpiryDate) : '-'}
                </span>
                <span className="text-[10px] font-bold text-amber-700">
                  (tra {minDaysRemaining} {minDaysRemaining === 1 ? 'giorno' : 'giorni'})
                </span>
              </div>
            )}
          </div>

          {/* Expiring Lots Detail */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              Dettaglio Lotti con Scadenza a 36 Mesi:
            </h3>

            <div className="space-y-2">
              {expiringLots.map((lot: CreditLot) => {
                const days = calculateDaysRemaining(lot.expiresAt);
                return (
                  <div 
                    key={lot.id}
                    className="p-3 bg-slate-50 hover:bg-slate-100/80 rounded-xl border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">
                          {lot.description}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-slate-200 text-slate-700">
                          {getSourceTypeLabel(lot.sourceType)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                        <span>Accreditato il: <strong>{formatDate(lot.creditedAt)}</strong></span>
                        <span>•</span>
                        <span>Scade il: <strong className="text-rose-700">{formatDate(lot.expiresAt)}</strong></span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="text-right">
                        <span className="text-[11px] text-slate-500 block">Residuo lotto:</span>
                        <span className="font-mono font-black text-slate-900 text-sm">
                          {lot.remainingCredits} <span className="text-[10px] font-normal text-slate-500">crediti</span>
                        </span>
                      </div>
                      <div className="px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 font-bold text-[11px] text-center">
                        {days <= 0 ? 'Scade oggi' : `Tra ${days} gg`}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Checkbox "Non mostrare più questo messaggio" */}
          <div className="pt-2 border-t border-slate-200">
            <label className="flex items-start gap-3 cursor-pointer group select-none">
              <input 
                id="checkbox-dont-show-credit-warning"
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-amber-600 border-slate-300 focus:ring-amber-500 cursor-pointer accent-amber-600"
              />
              <span className="text-xs text-slate-700 group-hover:text-slate-900 font-medium">
                <strong>Non mostrare più questo messaggio</strong> per i crediti attualmente in scadenza.
                <span className="block text-[11px] text-slate-500 font-normal">
                  Se selezioni questa opzione, la finestra non comparirà ai prossimi accessi. Potrai comunque verificare le scadenze nella cronologia crediti.
                </span>
              </span>
            </label>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="bg-slate-50 border-t border-slate-200 p-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            id="btn-warning-view-credit-history"
            onClick={handleOpenHistory}
            className="text-xs font-semibold text-slate-600 hover:text-amber-800 underline underline-offset-2 transition cursor-pointer flex items-center gap-1 order-2 sm:order-1"
          >
            Visualizza registro e storico crediti
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            id="btn-warning-dismiss-credit-expiry"
            onClick={handleClose}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-bold text-xs shadow-md shadow-amber-600/20 transition cursor-pointer order-1 sm:order-2 active:scale-98"
          >
            Ho capito, chiudi
          </button>
        </div>
      </div>
    </div>
  );
};
