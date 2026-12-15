import React from 'react';
import { AlertTriangle, Coins, X, ArrowRight, ShieldAlert, CreditCard } from 'lucide-react';
import { CreditOperationType, CREDIT_OPERATION_CONFIG } from '../../types';

interface InsufficientCreditsModalProps {
  isOpen: boolean;
  onClose: () => void;
  operation: CreditOperationType | null;
  requiredCredits: number;
  availableCredits: number;
  consultantName: string;
  isCollaborator?: boolean;
  onOpenCreditsHistory?: () => void;
  onOpenCreditTopup?: () => void;
}

export const InsufficientCreditsModal: React.FC<InsufficientCreditsModalProps> = ({
  isOpen,
  onClose,
  operation,
  requiredCredits,
  availableCredits,
  consultantName,
  isCollaborator = false,
  onOpenCreditsHistory,
  onOpenCreditTopup
}) => {
  if (!isOpen) return null;

  const config = operation ? CREDIT_OPERATION_CONFIG[operation] : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        id="modal-insufficient-credits"
        className="bg-white rounded-2xl shadow-2xl border border-rose-200 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Header with warning styling */}
        <div className="bg-rose-50 border-b border-rose-100 p-4 sm:p-5 flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-rose-100 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs">
            <AlertTriangle className="w-6 h-6 text-rose-600 animate-pulse" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-bold text-rose-950 flex items-center gap-1.5">
                <span>Crediti Insufficienti</span>
              </h3>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-rose-400 hover:text-rose-700 hover:bg-rose-100/60 transition cursor-pointer"
                title="Chiudi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-rose-700 mt-0.5 font-medium">
              Operazione bloccata per indisponibilità di crediti a portafoglio
            </p>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Operation info box */}
          <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Operazione richiesta:</span>
              <span className="font-bold text-slate-800 text-right">
                {config?.label || 'Operazione di calcolo'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/60">
              <span className="text-slate-500 font-medium">Costo operazione:</span>
              <span className="font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                {requiredCredits} crediti
              </span>
            </div>
            {!isCollaborator && (
              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/60">
                <span className="text-slate-500 font-medium">Crediti attualmente disponibili:</span>
                <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-300">
                  {availableCredits} crediti
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/60">
              <span className="text-slate-500 font-medium">Portafoglio di riferimento:</span>
              <span className="font-bold text-slate-700 text-right">
                {consultantName}
              </span>
            </div>
          </div>

          {/* Explanation Text */}
          <div className="text-xs text-slate-600 leading-relaxed bg-amber-50/70 p-3 rounded-xl border border-amber-200 text-amber-950 flex items-start gap-2.5">
            <Coins className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-900">
                {isCollaborator 
                  ? `Il portafoglio dello Studio "${consultantName}" non dispone di crediti sufficienti per questa operazione.`
                  : 'Il tuo portafoglio non dispone di crediti sufficienti per completare questa operazione.'}
              </p>
              <p className="text-[11px] text-amber-800">
                {isCollaborator 
                  ? 'Contatta il titolare dello studio per effettuare una ricarica del monte crediti.'
                  : 'Puoi ricaricare istantaneamente i crediti con carta o bonifico online tramite Stripe Checkout, oppure consultare il registro consumi.'}
              </p>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {!isCollaborator && onOpenCreditsHistory && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCreditsHistory();
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-200/70 border border-slate-300 transition cursor-pointer flex items-center gap-1.5"
              >
                <Coins className="w-3.5 h-3.5 text-amber-600" />
                <span>Registro Consumi</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isCollaborator && onOpenCreditTopup && (
              <button
                type="button"
                id="modal-insufficient-credits-topup-btn"
                onClick={() => {
                  onClose();
                  onOpenCreditTopup();
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 transition shadow-sm hover:shadow-amber-500/20 active:scale-95 cursor-pointer flex items-center gap-1.5"
              >
                <CreditCard className="w-4 h-4" />
                <span>Ricarica con Stripe</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-200 hover:bg-slate-300 text-slate-800 transition cursor-pointer"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
