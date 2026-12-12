import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { ToscanaInternazBalance, ToscanaInternazFinancials } from '../../types';
import { FormattedNumberInput, formatIntegerItalian } from '../common/FormattedNumberInput';
import { TOSCANA_BALANCE_FIELDS, toscanaEconomicReliability } from '../../utils/toscanaInternaz';

interface ToscanaFinancialsModalProps {
  companyName: string;
  initial: ToscanaInternazFinancials;
  /** Da dove vengono i valori proposti (es. "Rating MCC del 12/03/2026"), se non sono già salvati. */
  sourceNote?: string;
  readOnly?: boolean;
  onSave: (financials: ToscanaInternazFinancials) => Promise<void>;
  onClose: () => void;
}

const SECTIONS = ['Attivo', 'Passivo', 'Conto economico'] as const;
const inputCls = 'w-full px-2 py-1.5 text-xs text-right border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E] bg-white';

/** Toglie le voci vuote (nessun dato inventato o azzerato). */
const clean = (b: ToscanaInternazBalance): ToscanaInternazBalance =>
  Object.fromEntries(Object.entries(b).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as ToscanaInternazBalance;

/**
 * Dati di bilancio della simulazione Toscana (ultimo e penultimo bilancio approvato). Tutti facoltativi;
 * proposti dall'ultimo Rating MCC dell'azienda se c'è.
 */
export const ToscanaFinancialsModal: React.FC<ToscanaFinancialsModalProps> = ({ companyName, initial, sourceNote, readOnly, onSave, onClose }) => {
  const [data, setData] = useState<ToscanaInternazFinancials>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setValue = (which: 'last' | 'previous', patch: Partial<ToscanaInternazBalance>) =>
    setData(d => ({ ...d, [which]: { ...d[which], ...patch } }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({ last: clean(data.last), previous: clean(data.previous) });
    } catch (e: any) {
      setError(e?.message && !/permission/i.test(e.message) ? e.message : 'Salvataggio non riuscito.');
      setSaving(false);
    }
  };

  const cell = (which: 'last' | 'previous', key: keyof ToscanaInternazBalance) => {
    const v = data[which][key];
    return readOnly
      ? <span className="block text-xs text-right font-mono">{typeof v === 'number' ? `${formatIntegerItalian(v)} €` : '—'}</span>
      : <FormattedNumberInput value={v} onChange={val => setValue(which, { [key]: val })} placeholder="" className={inputCls} />;
  };

  const yearCell = (which: 'last' | 'previous') => {
    const v = data[which].year;
    if (readOnly) return <span className="block text-right">{v || '—'}</span>;
    return (
      <input
        type="text"
        inputMode="numeric"
        value={v ? String(v) : ''}
        onChange={e => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
          setValue(which, { year: digits ? Number(digits) : undefined });
        }}
        placeholder="Anno"
        className={`${inputCls} font-semibold`}
      />
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#D6DCD4]">
          <div className="min-w-0">
            <h3 className="text-base font-serif font-bold text-[#12202F]">Dati di bilancio</h3>
            <p className="text-xs text-slate-600 truncate">{companyName}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Chiudi" className="p-1 rounded hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4 text-slate-500" /></button>
        </div>

        <div className="px-5 py-4 overflow-y-auto space-y-3">
          {!readOnly && (
            <p className="text-[11px] text-slate-600">
              Importi in euro dell'ultimo e del penultimo bilancio approvato. La compilazione è facoltativa.
              {sourceNote ? ` Valori proposti dal ${sourceNote}.` : ''}
            </p>
          )}
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                <th className="text-left font-bold pb-1.5">Voce</th>
                <th className="text-right font-bold pb-1.5 w-32 sm:w-40">Ultimo bilancio</th>
                <th className="text-right font-bold pb-1.5 w-32 sm:w-40 pl-2">Penultimo bilancio</th>
              </tr>
              <tr>
                <td className="py-1 text-slate-600">Esercizio</td>
                <td className="py-1">{yearCell('last')}</td>
                <td className="py-1 pl-2">{yearCell('previous')}</td>
              </tr>
            </thead>
            <tbody>
              {SECTIONS.map(section => (
                <React.Fragment key={section}>
                  <tr><td colSpan={3} className="pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#1F3A5F]">{section}</td></tr>
                  {TOSCANA_BALANCE_FIELDS.filter(f => f.section === section).map(f => (
                    <tr key={f.key} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2 text-slate-800">{f.label}</td>
                      <td className="py-1.5">{cell('last', f.key)}</td>
                      <td className="py-1.5 pl-2">{cell('previous', f.key)}</td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
          {(() => {
            const r = toscanaEconomicReliability(data);
            const formula = '((EBITn × 0,65) + (EBITn-1 × 0,35)) / ((Sn × 0,65) + (Sn-1 × 0,35)), con EBIT = A) − B) e S = A.1)';
            if (!r) {
              return <p className="text-[11px] text-slate-500">Affidabilità economica: compila A), A.1) e B) di entrambi i bilanci per calcolarla.</p>;
            }
            return (
              <div className={`px-3 py-2 rounded-lg border text-xs ${r.ok ? 'bg-emerald-50 border-emerald-200 text-[#3C6E47]' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
                <p className="flex items-center justify-between gap-2 font-bold">
                  <span>{r.ok ? 'Affidabilità economica verificata' : 'Affidabilità economica non verificata'}</span>
                  <span className="font-mono">{r.value.toLocaleString('it-IT', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</span>
                </p>
                <p className="text-[10px] font-normal opacity-80">{formula}: deve essere maggiore di 0,02.</p>
              </div>
            );
          })()}
          {error && <p className="px-3 py-2 rounded-lg border bg-rose-50 border-rose-200 text-rose-800 text-xs">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-[#D6DCD4]">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">
            {readOnly ? 'Chiudi' : 'Annulla'}
          </button>
          {!readOnly && (
            <button type="button" disabled={saving} onClick={save} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-60 cursor-pointer">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salva dati di bilancio
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
