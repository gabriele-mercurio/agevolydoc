import React, { useState } from 'react';
import { X, Save, AlertTriangle, Loader2 } from 'lucide-react';
import { ProjectAmounts } from '../../types';
import { percentOf } from '../../utils/projectLifecycle';

export interface AmountsModalConfig {
  title: string;
  description?: string;
  confirmLabel: string;
  withInvestment: boolean;          // Domanda presentata / approvata / rendicontazione: primo importo obbligatorio
  investmentLabel?: string;         // etichetta del primo importo (default "Importo investimento")
  initial?: ProjectAmounts;         // valori proposti (es. i presentati all'approvazione)
  reference?: ProjectAmounts;       // importi ammessi, per mostrare le percentuali
  referenceLabel?: string;
  history?: Array<{ label: string; amounts: ProjectAmounts }>; // richieste/erogazioni precedenti
  lockNotice?: string;              // es. "Dopo la conferma gli importi non sono più modificabili"
}

interface ProjectAmountsModalProps {
  config: AmountsModalConfig;
  onConfirm: (amounts: ProjectAmounts) => Promise<string | null>; // messaggio d'errore o null
  onClose: () => void;
}

const eur = (v?: number) => (typeof v === 'number' ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '—');

// "12.500,50" -> 12500.5 ; vuoto -> undefined
function parseEuro(s: string): number | undefined {
  const clean = s.replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.');
  if (!clean) return undefined;
  const n = Number(clean);
  return Number.isFinite(n) ? n : NaN;
}
const toInput = (v?: number) => (typeof v === 'number' ? v.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '');

/** Finestra degli importi: chiusura di fase, approvazione, erogazione, correzione dopo sblocco. */
export const ProjectAmountsModal: React.FC<ProjectAmountsModalProps> = ({ config, onConfirm, onClose }) => {
  const [investment, setInvestment] = useState(toInput(config.initial?.investment));
  const [contribution, setContribution] = useState(toInput(config.initial?.contribution));
  const [financing, setFinancing] = useState(toInput(config.initial?.financing));
  const [esl, setEsl] = useState(toInput(config.initial?.esl));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const values = { investment: parseEuro(investment), contribution: parseEuro(contribution), financing: parseEuro(financing), esl: parseEuro(esl) };

  const submit = async () => {
    setError(null);
    if ([values.investment, values.contribution, values.financing, values.esl].some(v => Number.isNaN(v))) {
      return setError('Scrivi gli importi in cifre, es. 12.500,00.');
    }
    setBusy(true);
    const err = await onConfirm({
      ...(config.withInvestment ? { investment: values.investment } : {}),
      contribution: values.contribution,
      financing: values.financing,
      esl: values.esl,
    });
    setBusy(false);
    if (err) setError(err);
  };

  const field = (label: string, value: string, set: (v: string) => void, refValue?: number, required = false) => (
    <div>
      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
        {label}{required && <span className="text-rose-600"> *</span>}
      </label>
      <div className="flex items-center gap-2">
        <input
          value={value}
          onChange={e => set(e.target.value)}
          inputMode="decimal"
          placeholder="0,00"
          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white outline-hidden focus:ring-2 focus:ring-[#B8862E] font-mono text-right"
        />
        <span className="text-xs text-slate-500">€</span>
      </div>
      {config.reference && refValue !== undefined && (
        <p className="text-[10px] text-slate-500 mt-0.5">
          {config.referenceLabel || 'Ammesso'}: {eur(refValue)}
          {percentOf(parseEuro(value) || undefined, refValue) && <> · <strong>{percentOf(parseEuro(value) || undefined, refValue)}</strong></>}
        </p>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <h3 className="text-sm font-bold text-slate-900">{config.title}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer" title="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-xs">
          {config.description && <p className="text-slate-600">{config.description}</p>}
          {config.history && config.history.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-0.5">
              {config.history.map(h => (
                <div key={h.label} className="flex justify-between gap-2 text-[11px]">
                  <span className="text-slate-600">{h.label}</span>
                  <span className="font-mono text-slate-800">
                    {[h.amounts.contribution !== undefined ? `contr. ${eur(h.amounts.contribution)}` : '',
                      h.amounts.financing !== undefined ? `fin. ${eur(h.amounts.financing)}` : '',
                      h.amounts.esl !== undefined ? `ESL ${eur(h.amounts.esl)}` : ''].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
          {config.withInvestment && field(config.investmentLabel || 'Importo investimento', investment, setInvestment, config.reference?.investment, true)}
          {field('Importo contributo', contribution, setContribution, config.reference?.contribution)}
          {field('Importo finanziamento', financing, setFinancing, config.reference?.financing)}
          {field('Importo ESL (facoltativo)', esl, setEsl, config.reference?.esl)}
          <p className="text-[11px] text-slate-500">Indica almeno uno tra contributo e finanziamento. L'ESL (equivalente sovvenzione lordo) è facoltativo.</p>
          {config.lockNotice && (
            <p className="text-[11px] text-amber-800 flex items-start gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px text-amber-600" /> {config.lockNotice}
            </p>
          )}
          {error && <p className="text-[11px] text-rose-700 font-semibold">{error}</p>}
        </div>
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Annulla</button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B8862E] hover:bg-[#9E7124] text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} {config.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
