import React, { useState, useEffect } from 'react';
import {
  X,
  Coins,
  Check,
  Info,
  Sparkles,
  Plus,
  Minus,
  FileText,
  Calculator,
  Building2,
  Users,
  ShieldAlert,
  Save
} from 'lucide-react';
import {
  CreditOperationType,
  CONFIGURABLE_CREDIT_OPERATIONS,
  DEFAULT_CREDIT_COSTS,
  CREDIT_OPERATION_CONFIG
} from '../../types';
import {
  loadCreditCostsConfig,
  saveCreditCostsConfig
} from '../../utils/creditsManager';

interface AdminCreditPricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  adminEmail?: string;
  onSaved?: () => void;
}

export const AdminCreditPricingModal: React.FC<AdminCreditPricingModalProps> = ({
  isOpen,
  onClose,
  adminEmail,
  onSaved,
}) => {
  const [costs, setCosts] = useState<Record<CreditOperationType, number>>(() => loadCreditCostsConfig());
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const current = loadCreditCostsConfig();
      setCosts(current);
      setHasChanges(false);
      setSaveSuccess(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCostChange = (operation: CreditOperationType, value: number) => {
    const validValue = Math.max(0, Math.round(isNaN(value) ? 0 : value));
    setCosts(prev => {
      const next = { ...prev, [operation]: validValue };
      setHasChanges(true);
      return next;
    });
  };

  const handleSave = () => {
    saveCreditCostsConfig(costs, adminEmail);
    setHasChanges(false);
    setSaveSuccess(true);
    if (onSaved) onSaved();
    setTimeout(() => {
      setSaveSuccess(false);
      onClose();
    }, 1200);
  };

  const getOperationIcon = (operation: CreditOperationType) => {
    switch (operation) {
      case 'nuovo_calcolo_deminimis':
      case 'aggiorna_calcolo_deminimis':
        return <Calculator className="w-4 h-4 text-emerald-600" />;
      case 'nuovo_calcolo_mcc':
      case 'aggiorna_calcolo_mcc':
        return <Building2 className="w-4 h-4 text-blue-600" />;
      case 'nuova_simulazione_simest':
      case 'modifica_simulazione_simest':
        return <Sparkles className="w-4 h-4 text-purple-600" />;
      case 'nomina_collaboratore':
        return <Users className="w-4 h-4 text-teal-600" />;
      case 'nuova_checklist':
        return <FileText className="w-4 h-4 text-indigo-600" />;
      default:
        return <Coins className="w-4 h-4 text-amber-600" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-100 flex flex-col max-h-[90vh] overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              <Coins className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <span>Configurazione Tariffario Crediti Operazioni</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                  Amministratore
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                Imposta i crediti richiesti per ogni operazione del sistema (valori a partire da 0)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="bg-amber-50/70 border-b border-amber-200/80 px-6 py-3 shrink-0 flex items-start gap-2.5 text-xs text-amber-900">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>Flessibilità totale:</strong> Puoi impostare qualsiasi numero intero maggiore o uguale a 0. 
            Fissando il valore a <strong>0 crediti</strong>, l&apos;operazione diventa completamente <strong>gratuita</strong> e potrà essere eseguita dai consulenti anche se il loro saldo crediti è pari a 0.
          </div>
        </div>

        {/* Success Alert */}
        {saveSuccess && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 shrink-0 flex items-center gap-2 text-xs font-semibold text-emerald-800 animate-in fade-in duration-150">
            <Check className="w-4 h-4 text-emerald-600" />
            <span>Tariffario aggiornato e salvato con successo su tutto il sistema!</span>
          </div>
        )}

        {/* Operations List */}
        <div className="p-6 overflow-y-auto space-y-3 divide-y divide-slate-100">
          {CONFIGURABLE_CREDIT_OPERATIONS.map((opKey) => {
            const config = CREDIT_OPERATION_CONFIG[opKey];
            // Fallback solo per un'operazione non ancora presente nella configurazione caricata
            // (es. appena aggiunta al sistema): un normale valore di partenza, non un "default"
            // verso cui è possibile tornare in seguito — una volta salvato, il nuovo valore
            // sovrascrive questo e resta l'unico valore registrato.
            const currentCost = typeof costs[opKey] === 'number' ? costs[opKey] : DEFAULT_CREDIT_COSTS[opKey];
            const isFree = currentCost === 0;

            return (
              <div key={opKey} className="pt-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                    {getOperationIcon(opKey)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-semibold text-slate-900">{config.label}</h4>
                      {isFree ? (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                          Gratuito (0 crediti)
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                          {currentCost} crediti
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{config.description}</p>
                  </div>
                </div>

                {/* Stepper / Value Input */}
                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCostChange(opKey, currentCost - 1)}
                    disabled={currentCost <= 0}
                    className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-slate-600 transition cursor-pointer"
                    title="Diminuisci di 1 credito"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>

                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={999}
                      step={1}
                      value={currentCost}
                      onChange={(e) => handleCostChange(opKey, parseInt(e.target.value, 10))}
                      className={`w-18 py-1.5 px-2 text-center text-sm font-bold rounded-lg border outline-none transition font-mono ${
                        isFree 
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800' 
                          : 'border-slate-300 bg-white text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-200'
                      }`}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCostChange(opKey, currentCost + 1)}
                    className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-600 transition cursor-pointer"
                    title="Aumenta di 1 credito"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white shadow-md shadow-amber-600/20 transition active:scale-98 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Salva Modifiche</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
