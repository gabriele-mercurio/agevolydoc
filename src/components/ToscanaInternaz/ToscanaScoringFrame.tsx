import React from 'react';
import { Trophy } from 'lucide-react';
import type { CompanySizeCategory, ToscanaInternazCosts, ToscanaInternazFinancials, ToscanaInternazScoring } from '../../types';
import { TOSCANA_PROVINCES } from '../../data/toscanaComuni';
import {
  isToscanaSpecialArea, normalizeToscanaScoring, toscanaCostCalculation, toscanaScore, TOSCANA_EMERGING_MARKETS, TOSCANA_EXPORT_SHARE_OPTIONS, TOSCANA_EXTRA_UE_OPTIONS, TOSCANA_HIRING_OPTIONS, toggleToscanaHiring,
} from '../../utils/toscanaInternaz';

interface ToscanaScoringFrameProps {
  scoring?: ToscanaInternazScoring;
  costs?: ToscanaInternazCosts;
  size: CompanySizeCategory | '';
  deMinimisAvailable?: number;
  financials?: ToscanaInternazFinancials;
  readOnly: boolean;
  onChange: (scoring: ToscanaInternazScoring) => void;
}

const comuniOf = (sigla: string) => TOSCANA_PROVINCES.find(p => p.sigla === sigla)?.comuni || [];
const selectCls = 'w-full px-3 py-2 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#2F6FD8] bg-white cursor-pointer';
const YES_NO = [{ value: 'si', label: 'Sì' }, { value: 'no', label: 'No' }] as const;

/** Domanda con risposta singola a pulsanti radio. */
function RadioQuestion<T extends string>({ name, label, options, value, readOnly, onChange }: {
  name: string; label: string; options: readonly { value: T; label: string }[]; value?: T; readOnly: boolean; onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-slate-800">{label}</p>
      {readOnly ? (
        <p className="text-xs text-[#10275A]">{options.find(o => o.value === value)?.label || '—'}</p>
      ) : (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {options.map(o => (
            <label key={o.value} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} className="w-4 h-4 accent-[#1E4A9A]" />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Domanda con più risposte possibili (caselle). */
const CheckList: React.FC<{ label: string; options: { id: string; label: string }[]; value?: string[]; readOnly: boolean; onChange: (v: string[]) => void; columns?: boolean }> = ({ label, options, value = [], readOnly, onChange, columns }) => (
  <div className="space-y-1.5">
    <p className="text-xs font-semibold text-slate-800">{label}</p>
    {readOnly ? (
      <p className="text-xs text-[#10275A]">{options.filter(o => value.includes(o.id)).map(o => o.label).join(', ') || '—'}</p>
    ) : (
      <div className={columns ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5' : 'flex flex-wrap gap-x-4 gap-y-1.5'}>
        {options.map(o => (
          <label key={o.id} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={value.includes(o.id)}
              onChange={e => onChange(e.target.checked ? [...value.filter(x => x !== o.id), o.id] : value.filter(x => x !== o.id))}
              className="w-4 h-4 accent-[#1E4A9A] shrink-0"
            />
            {o.label}
          </label>
        ))}
      </div>
    )}
  </div>
);

/**
 * "Punteggio per graduatoria" della simulazione Toscana: le risposte che servono a stimare il punteggio.
 * Le domande dipendenti compaiono solo quando servono; cambiando una risposta, quelle che non valgono più
 * si tolgono (normalizeToscanaScoring). Nessuna risposta è data d'ufficio.
 */
export const ToscanaScoringFrame: React.FC<ToscanaScoringFrameProps> = ({ scoring, costs, size, deMinimisAvailable, financials, readOnly, onChange }) => {
  const s = scoring || {};
  const set = (patch: Partial<ToscanaInternazScoring>) => onChange(normalizeToscanaScoring({ ...s, ...patch }, comuniOf));
  const province = TOSCANA_PROVINCES.find(p => p.sigla === s.province);
  const calc = toscanaCostCalculation(costs, size, deMinimisAvailable, financials);
  const scores = { deMinimis: toscanaScore({ costs, scoring: s, financials }, calc.deMinimis), gber: toscanaScore({ costs, scoring: s, financials }, calc.gber) };

  return (
    <div className="bg-white rounded-xl border border-[#D5DDEA] p-4 space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#D5DDEA]">
        <div className="w-8 h-8 rounded-lg bg-[#1E4A9A] text-white flex items-center justify-center shrink-0"><Trophy className="w-4 h-4" /></div>
        <h3 className="text-sm font-bold text-[#10275A]">Punteggio per graduatoria</h3>
      </div>

      <RadioQuestion name="tos-emerging" label="Il progetto prevede inserimento o consolidamento in mercati emergenti" options={YES_NO} value={s.emergingMarkets} readOnly={readOnly} onChange={v => set({ emergingMarkets: v })} />

      {s.emergingMarkets === 'si' && (
        <div className="pl-4 border-l-2 border-[#EAF0FA]">
          <CheckList label="Mercati emergenti" options={TOSCANA_EMERGING_MARKETS.map(m => ({ id: m, label: m }))} value={s.emergingMarketsList} readOnly={readOnly} onChange={v => set({ emergingMarketsList: v })} columns />
        </div>
      )}

      <RadioQuestion name="tos-extraue" label="Paesi extra-UE coinvolti" options={TOSCANA_EXTRA_UE_OPTIONS} value={s.extraUeCountries} readOnly={readOnly} onChange={v => set({ extraUeCountries: v })} />
      {(s.extraUeCountries === 'uno' || s.extraUeCountries === 'due_o_piu') && (
        <div className="pl-4 border-l-2 border-[#EAF0FA]">
          <RadioQuestion name="tos-export" label="Quota di fatturato export extra-UE" options={TOSCANA_EXPORT_SHARE_OPTIONS} value={s.extraUeExportShare} readOnly={readOnly} onChange={v => set({ extraUeExportShare: v })} />
        </div>
      )}

      <RadioQuestion name="tos-youth" label="L'impresa è giovanile o femminile" options={YES_NO} value={s.youthOrFemale} readOnly={readOnly} onChange={v => set({ youthOrFemale: v })} />
      <RadioQuestion name="tos-legality" label="L'impresa ha il rating di legalità ed è certificata per la parità di genere" options={YES_NO} value={s.legalityAndGender} readOnly={readOnly} onChange={v => set({ legalityAndGender: v })} />

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-slate-800">Comune di svolgimento del progetto</p>
        {readOnly ? (
          <p className="text-xs text-[#10275A]">{s.comune ? `${s.comune} (${s.province})` : province ? `Provincia di ${province.name}` : '—'}</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={s.province || ''} onChange={e => set({ province: e.target.value || undefined, comune: undefined })} className={selectCls} aria-label="Provincia">
              <option value="">Provincia…</option>
              {TOSCANA_PROVINCES.map(p => <option key={p.sigla} value={p.sigla}>{p.name}</option>)}
            </select>
            {province && (
              <select value={s.comune || ''} onChange={e => set({ comune: e.target.value || undefined })} className={selectCls} aria-label="Comune">
                <option value="">Comune…</option>
                {province.comuni.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
          </div>
        )}
        {s.comune && (
          <p className={`text-[10px] ${isToscanaSpecialArea(s.province, s.comune) ? 'text-[#3C6E47] font-semibold' : 'text-slate-500'}`}>
            {isToscanaSpecialArea(s.province, s.comune) ? 'Comune in area interna o colpita da calamità naturale.' : 'Comune non compreso negli elenchi delle aree interne o colpite da calamità naturale.'}
          </p>
        )}
      </div>

      <CheckList label="L'azienda intende incrementare, entro il termine del progetto, il numero dei dipendenti a tempo indeterminato" options={TOSCANA_HIRING_OPTIONS} value={s.hiring} readOnly={readOnly} onChange={v => set({ hiring: toggleToscanaHiring(s.hiring || [], v) })} />

      <div className="pt-3 border-t border-[#D5DDEA] space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#10275A]">Punteggio</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                <th className="text-left font-semibold py-1.5">Criterio</th>
                <th className="text-right font-semibold py-1.5 pl-3 w-24">De minimis</th>
                <th className="text-right font-semibold py-1.5 pl-3 w-24">GBER</th>
                <th className="text-right font-semibold py-1.5 pl-3 w-14">Max</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scores.deMinimis.lines.map((line, i) => {
                const g = scores.gber.lines[i];
                return (
                  <tr key={line.key} className="text-slate-700 align-top">
                    <td className="py-1.5">
                      <span className="font-semibold text-[#10275A]">{line.label}</span>
                      <span className="block text-[10px] text-slate-500">{line.detail === g.detail ? line.detail : `De minimis: ${line.detail} · GBER: ${g.detail}`}</span>
                    </td>
                    <td className="py-1.5 pl-3 text-right font-mono">{line.points}</td>
                    <td className="py-1.5 pl-3 text-right font-mono">{g.points}</td>
                    <td className="py-1.5 pl-3 text-right font-mono text-slate-400">{line.max}</td>
                  </tr>
                );
              })}
              <tr className="font-bold text-[#10275A]">
                <td className="py-1.5">Totale</td>
                <td className="py-1.5 pl-3 text-right font-mono">{scores.deMinimis.total}</td>
                <td className="py-1.5 pl-3 text-right font-mono">{scores.gber.total}</td>
                <td className="py-1.5 pl-3 text-right font-mono text-slate-400">{scores.deMinimis.max}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
