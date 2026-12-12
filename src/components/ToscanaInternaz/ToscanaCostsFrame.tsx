import React, { useState } from 'react';
import { AlertTriangle, Building2, ChevronDown, Info, Wallet } from 'lucide-react';
import type { CompanySizeCategory, ToscanaInternazCosts, ToscanaInternazFinancials, ToscanaInternazScoring } from '../../types';
import { FormattedNumberInput, formatIntegerItalian } from '../common/FormattedNumberInput';
import {
  EMPTY_TOSCANA_COSTS, TOSCANA_COST_RULES, TOSCANA_COST_SECTIONS, TOSCANA_FLAT_INTENSITY, TOSCANA_PERSONALE_RATE,
  TOSCANA_MIN_CAPITAL_RATIO, TOSCANA_MIN_EBIT_COVERAGE, TOSCANA_MIN_EBITDA_COVERAGE, TOSCANA_MIN_ECONOMIC_RELIABILITY, TOSCANA_SPESE_GENERALI_RATE, formatRatio, TOSCANA_MIN_SCORE, toscanaCostCalculation, toscanaScore, toscanaEconomicReliability, toscanaIntensity, type ToscanaRegimeLine, type ToscanaRegimeResult,
} from '../../utils/toscanaInternaz';

interface ToscanaCostsFrameProps {
  costs?: ToscanaInternazCosts;
  size: CompanySizeCategory | '';
  deMinimisAvailable?: number;
  financials?: ToscanaInternazFinancials; // dati di bilancio: servono per PN / (CP - C)
  readOnly: boolean;
  onChange: (costs: ToscanaInternazCosts) => void;
}

const euro = (v: number) => `${formatIntegerItalian(Math.round(v))} €`;
const pct = (v: number | null) => (v === null ? '' : `${Math.round(v * 100)}%`);
const amountCls = 'w-full pl-6 pr-2 py-1.5 text-xs text-right font-mono border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E] bg-white';

/** Importo in euro con il simbolo a sinistra. */
const AmountInput: React.FC<{ value?: number; onChange: (v: number | undefined) => void; label: string; error?: string }> = ({ value, onChange, label, error }) => (
  <div className="w-36 shrink-0">
    <div className="relative">
      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-mono z-10">€</span>
      <FormattedNumberInput value={value} onChange={onChange} placeholder="" className={error ? amountCls.replace('border-slate-300', 'border-red-500 bg-red-50').replace('focus:ring-[#B8862E]', 'focus:ring-red-500') : amountCls} />
      <span className="sr-only">{label}</span>
    </div>
    {error && <p className="mt-0.5 text-[10px] font-semibold text-red-700 text-right">{error}</p>}
  </div>
);

const REGIMES: { key: 'deMinimis' | 'gber'; title: string }[] = [
  { key: 'deMinimis', title: 'De minimis' },
  { key: 'gber', title: 'GBER' },
];

/**
 * "Costi del progetto" della simulazione Toscana: voci da spuntare (Servizi all'internazionalizzazione e
 * servizi qualificati), ciascuna con il suo importo; personale e spese generali forfettari. Spese ammesse e
 * contributo sono nel riquadro ToscanaContributionFrame.
 */
export const ToscanaCostsFrame: React.FC<ToscanaCostsFrameProps> = ({ costs, size, deMinimisAvailable, financials, readOnly, onChange }) => {
  const c = costs || EMPTY_TOSCANA_COSTS;
  const calc = toscanaCostCalculation(c, size, deMinimisAvailable, financials);

  const toggle = (id: string, checked: boolean) => {
    const amounts = { ...c.amounts };
    if (!checked) delete amounts[id];
    onChange({ selected: checked ? [...c.selected.filter(x => x !== id), id] : c.selected.filter(x => x !== id), amounts });
  };
  const setAmount = (id: string, v: number | undefined) => {
    const amounts = { ...c.amounts };
    if (v === undefined) delete amounts[id]; else amounts[id] = v;
    onChange({ ...c, amounts });
  };

  // Elenchi delle voci aperti o chiusi con la freccia (il totale della sezione resta visibile).
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const sectionHeader = (id: string, title: string, total: number, count: number) => (
    <div className="flex items-center justify-between gap-2 pt-1">
      <button
        type="button"
        onClick={() => setClosed(c => ({ ...c, [id]: !c[id] }))}
        aria-expanded={!closed[id]}
        title={closed[id] ? "Apri l'elenco" : "Chiudi l'elenco"}
        className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#1F3A5F] hover:text-[#12202F] cursor-pointer"
      >
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${closed[id] ? '-rotate-90' : ''}`} />
        {title}
        {closed[id] && count > 0 && <span className="normal-case tracking-normal font-semibold text-slate-500">({count} {count === 1 ? 'voce' : 'voci'})</span>}
      </button>
      <span className="text-xs font-mono font-semibold text-[#12202F]">{euro(total)}</span>
    </div>
  );

  const flatIntensity = toscanaIntensity(TOSCANA_FLAT_INTENSITY, size);
  const flatRows = [
    { key: 'personale' as const, title: 'Personale', hint: `Forfettario: ${pct(TOSCANA_PERSONALE_RATE)} dei servizi all'internazionalizzazione` },
    { key: 'speseGenerali' as const, title: 'Spese generali', hint: `Forfettarie: ${pct(TOSCANA_SPESE_GENERALI_RATE)} dei servizi (all'internazionalizzazione e qualificati)` },
  ];

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#D6DCD4]">
        <div className="w-8 h-8 rounded-lg bg-[#1F3A5F] text-white flex items-center justify-center shrink-0"><Wallet className="w-4 h-4" /></div>
        <h3 className="text-sm font-bold text-[#12202F]">Costi del progetto</h3>
      </div>

      {TOSCANA_COST_SECTIONS.map(section => {
        const items = readOnly ? section.items.filter(i => c.selected.includes(i.id)) : section.items;
        return (
          <div key={section.id} className="space-y-1.5">
            {sectionHeader(section.id, section.title, calc.requested[section.id], section.items.filter(i => c.selected.includes(i.id)).length)}
            {!closed[section.id] && items.length === 0 && <p className="text-xs text-slate-400">Nessuna voce.</p>}
            {!closed[section.id] && <div className="divide-y divide-slate-100">
              {items.map(item => {
                const checked = c.selected.includes(item.id);
                const rule = TOSCANA_COST_RULES[item.id];
                const intensity = toscanaIntensity(rule.intensity, size);
                return (
                  <div key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 py-1.5">
                    <label className={`flex items-start gap-2 text-xs flex-1 min-w-0 ${readOnly ? '' : 'cursor-pointer'}`}>
                      {!readOnly && (
                        <input type="checkbox" checked={checked} onChange={e => toggle(item.id, e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#1F3A5F] shrink-0" />
                      )}
                      <span className="min-w-0">
                        <span className="text-slate-800"><span className="font-semibold text-[#12202F]">{item.code}</span> {item.label}</span>
                        <span className="block text-[10px] text-slate-500">
                          Max {euro(rule.max)}{intensity !== null && ` · aiuto ${pct(intensity)}`}{rule.noDeMinimis && ' · non ammessa in de minimis'}
                        </span>
                      </span>
                    </label>
                    {readOnly ? (
                      <span className="text-xs font-mono text-right sm:w-36">{typeof c.amounts[item.id] === 'number' ? euro(c.amounts[item.id]) : '—'}</span>
                    ) : checked ? (
                      <div className="pl-6 sm:pl-0"><AmountInput value={c.amounts[item.id]} onChange={v => setAmount(item.id, v)} label={`Importo ${item.code}`} error={(c.amounts[item.id] || 0) > rule.max ? `Supera il massimo di ${euro(rule.max)}` : undefined} /></div>
                    ) : null}
                  </div>
                );
              })}
            </div>}
          </div>
        );
      })}

      {flatRows.map(({ key, title, hint }) => (
        <div key={key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 pt-1">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#1F3A5F]">{title}</p>
            <p className="text-[10px] text-slate-500">{hint}{flatIntensity !== null && ` · aiuto ${pct(flatIntensity)}`} · solo in de minimis</p>
          </div>
          <span className="text-xs font-mono font-semibold text-[#12202F]">{euro(calc.deMinimis[key]?.admitted || 0)}</span>
        </div>
      ))}

    </div>
  );
};

interface ToscanaContributionFrameProps {
  companyName: string;
  vatNumber?: string;
  costs?: ToscanaInternazCosts;
  size: CompanySizeCategory | '';
  deMinimisAvailable?: number;
  financials?: ToscanaInternazFinancials;
  scoring?: ToscanaInternazScoring;
}

/**
 * Riquadro intitolato con il nome dell'azienda, in tempo reale per de minimis e GBER: spese ammesse e contributi,
 * affidabilità economico-finanziaria (rapporti e finanziamento da deliberare) e simulazione del punteggio in
 * graduatoria (toscanaCostCalculation, toscanaScore).
 */
export const ToscanaContributionFrame: React.FC<ToscanaContributionFrameProps> = ({ companyName, vatNumber, costs, size, deMinimisAvailable, financials, scoring }) => {
  const calc = toscanaCostCalculation(costs || EMPTY_TOSCANA_COSTS, size, deMinimisAvailable, financials);
  const sizeKnown = size === 'micro' || size === 'piccola' || size === 'media';

  const cell = (line: ToscanaRegimeLine | null) => (line ? euro(line.admitted) : <span className="text-slate-400">Non ammesse</span>);

  const resultRows: { label: string; value: (r: ToscanaRegimeResult) => React.ReactNode; strong?: boolean }[] = [
    { label: "Servizi all'internazionalizzazione", value: r => euro(r.internazionalizzazione) },
    { label: 'Servizi qualificati', value: r => euro(r.qualificati) },
    { label: 'Personale', value: r => cell(r.personale) },
    { label: 'Spese generali', value: r => cell(r.speseGenerali) },
    { label: 'Totale spese ammesse', value: r => euro(r.totalAdmitted), strong: true },
    {
      label: 'Contributo',
      strong: true,
      value: r => (r.contribution === null ? '—' : (
        <span>
          {euro(r.contribution)}
          {r.cappedByDeMinimis && <span className="block text-[10px] font-normal text-[#1F3A5F]">fermato al De Minimis disponibile</span>}
          {r.totalAdmitted > 0 && <span className="block text-[10px] font-normal text-slate-500">{pct(r.contribution / r.totalAdmitted)} delle spese ammesse</span>}
        </span>
      )),
    },
  ];
  // Copertura patrimoniale: solo se nei dati di bilancio ci sono patrimonio netto e crediti verso soci.
  const hasCapitalData = typeof financials?.last?.patrimonioNetto === 'number' && typeof financials?.last?.creditiSoci === 'number';
  if (hasCapitalData) {
    resultRows.push({
      label: `PN / (CP − C) (deve essere > ${formatRatio(TOSCANA_MIN_CAPITAL_RATIO)})`,
      strong: true,
      value: r => (r.capitalRatio === null ? '—' : (
        <span className={r.capitalRatio > TOSCANA_MIN_CAPITAL_RATIO ? 'text-[#3C6E47]' : 'text-red-700'}>{formatRatio(r.capitalRatio)}</span>
      )),
    });
  }
  // Affidabilità economico-finanziaria: con l'EBIT di entrambi i bilanci.
  if (calc.deMinimis.financialReliability || calc.gber.financialReliability) {
    const ratio = (v: number | null, min: number) => (v === null ? <span className="text-slate-400">—</span> : (
      <span className={v > min ? 'text-[#3C6E47]' : 'text-red-700'}>{formatRatio(v)}</span>
    ));
    // Affidabilità economica del bilancio (stessa per i due regimi): EBIT pesato / ricavi pesati.
    const economic = toscanaEconomicReliability(financials);
    resultRows.push(
      {
        label: `EBIT pesato / ricavi pesati (deve essere > ${formatRatio(TOSCANA_MIN_ECONOMIC_RELIABILITY)})`,
        value: () => (economic === null ? <span className="text-slate-400">—</span> : (
          <span className={economic.ok ? 'text-[#3C6E47]' : 'text-red-700'}>{economic.value.toLocaleString('it-IT', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</span>
        )),
      },
      { label: `EBIT pesato / (CP − C) (deve essere > ${formatRatio(TOSCANA_MIN_EBIT_COVERAGE)})`, value: r => ratio(r.financialReliability?.ebitRatio ?? null, TOSCANA_MIN_EBIT_COVERAGE) },
      { label: `EBITDA pesato / (CP − C) (deve essere > ${formatRatio(TOSCANA_MIN_EBITDA_COVERAGE)})`, value: r => ratio(r.financialReliability?.ebitdaRatio ?? null, TOSCANA_MIN_EBITDA_COVERAGE) },
      {
        label: 'Affidabilità economico-finanziaria',
        strong: true,
        value: r => {
          const f = r.financialReliability;
          if (!f) return '—';
          if (f.status === 'ebit' || f.status === 'ebitda') return <span className="text-[#3C6E47]">Verificata</span>;
          if (f.status === 'dati_mancanti') return <span className="text-amber-700 font-normal">Manca B.10) nei dati di bilancio</span>;
          return <span className="text-red-700">Non verificata</span>;
        },
      },
    );
    if (calc.deMinimis.financialReliability?.status === 'finanziamento' || calc.gber.financialReliability?.status === 'finanziamento') {
      resultRows.push({
        label: 'Finanziamento da deliberare a copertura del progetto',
        strong: true,
        value: r => (r.financialReliability?.status === 'finanziamento' ? <span className="text-[#1F3A5F]">{euro(r.financialReliability.financing!)}</span> : '—'),
      });
    }
  }

  const speseRows = resultRows.slice(0, 6);
  const reliabilityRows = resultRows.slice(6);
  const scores = {
    deMinimis: toscanaScore({ costs, scoring, financials }, calc.deMinimis),
    gber: toscanaScore({ costs, scoring, financials }, calc.gber),
  };

  const sectionTitle = (text: string) => <p className="text-xs font-bold uppercase tracking-wider text-[#12202F] pt-1">{text}</p>;
  const table = (rows: typeof resultRows) => (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wider text-slate-500">
            <th className="text-left font-semibold py-1.5"></th>
            {REGIMES.map(r => <th key={r.key} className="text-right font-semibold py-1.5 pl-3 w-32">{r.title}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(row => (
            <tr key={row.label} className={row.strong ? 'font-bold text-[#12202F]' : 'text-slate-700'}>
              <td className="py-1.5">{row.label}</td>
              {REGIMES.map(r => <td key={r.key} className="py-1.5 pl-3 text-right font-mono align-top">{row.value(calc[r.key])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
      {/* Intestazione con il nome dell'azienda, come i riquadri della simulazione SIMEST */}
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#D6DCD4]">
        <div className="w-8 h-8 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
          <Building2 className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-serif font-bold text-[#12202F] truncate">{companyName}</h3>
          {vatNumber && <p className="text-[11px] text-slate-500 font-mono">{vatNumber}</p>}
        </div>
      </div>
      {sectionTitle('Spese ammesse e contributi')}
      {calc.requested.total === 0 ? (
        <p className="text-xs text-slate-400">Spunta le voci di costo e indica gli importi.</p>
      ) : (
        <>
          {table(speseRows)}
          {sectionTitle('Affidabilità economico finanziaria')}
          {reliabilityRows.length > 0
            ? table(reliabilityRows)
            : <p className="text-xs text-slate-400">Servono i dati di bilancio.</p>}
        </>
      )}

      {sectionTitle('Simulazione punteggio graduatoria')}
      <div className="grid sm:grid-cols-2 gap-2">
        {REGIMES.map(r => {
          const sc = scores[r.key];
          const low = sc.total < TOSCANA_MIN_SCORE;
          return (
            <div key={r.key} className={`px-3 py-2.5 rounded-lg border ${low ? 'bg-rose-50 border-rose-200' : 'bg-[#ECF4EE] border-[#88B792]'}`}>
              <p className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{r.title}</span>
                <span className={`text-sm font-mono font-bold ${low ? 'text-rose-800' : 'text-[#2F5637]'}`}>{sc.total} / {sc.max}</span>
              </p>
              {low && <p className="text-[11px] text-rose-800 mt-0.5">Il punteggio è inferiore al minimo ammissibile ({TOSCANA_MIN_SCORE}).</p>}
            </div>
          );
        })}
      </div>

      {/* Avvisi ed errori, in fondo al riquadro */}
      {calc.requested.total > 0 && (<>
          {!sizeKnown && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700"><Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />Indica la dimensione d'impresa (micro, piccola o media) per calcolare il contributo.</p>
          )}
          <div className="grid sm:grid-cols-2 gap-2">
            {REGIMES.map(r => {
              const res = calc[r.key];
              if (res.errors.length === 0 && res.notes.length === 0) return <div key={r.key} className="hidden sm:block" />;
              return (
                <div key={r.key} className="space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{r.title}</p>
                  {res.errors.map(e => (
                    <p key={e} className="flex items-start gap-1.5 text-xs text-red-700"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{e}</p>
                  ))}
                  {res.notes.map(n => (
                    <p key={n} className="flex items-start gap-1.5 text-xs text-slate-600"><Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />{n}</p>
                  ))}
                </div>
              );
            })}
          </div>
      </>)}
    </div>
  );
};
