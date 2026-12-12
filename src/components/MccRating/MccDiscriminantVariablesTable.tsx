import React, { useState } from 'react';
import { MccDiscriminantVariable } from '../../types';
import { Layers, ChevronDown, ChevronUp, Info, HelpCircle } from 'lucide-react';

interface MccDiscriminantVariablesTableProps {
  variables: MccDiscriminantVariable[];
  economicScoreXb: number;
  economicClass: string;
  sector: string;
}

export const MccDiscriminantVariablesTable: React.FC<MccDiscriminantVariablesTableProps> = ({
  variables,
  economicScoreXb,
  economicClass,
  sector,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="bg-white border border-[#D6DCD4] rounded-xl shadow-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full p-4 flex items-center justify-between bg-[#F0F2EF]/40 hover:bg-[#F0F2EF]/70 transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <span className="p-2 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
            <Layers className="w-4 h-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-serif font-bold text-[#12202F]">
                Dettaglio Variabili Discriminanti & Pesi ({sector})
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#1F3A5F]/10 text-[#1F3A5F] border border-[#1F3A5F]/20">
                {variables.length} Indicatori Calcolati
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Visualizza tutti i rapporti di bilancio, trattamenti con Cap/Floor, coefficienti di regressione e contributi allo score finale.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs font-mono font-bold text-[#12202F]">
            Score xb: {economicScoreXb.toFixed(4)} ({economicClass})
          </div>
          {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </div>
      </button>

      {isOpen && (
        <div className="p-5 border-t border-[#D6DCD4]">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border border-[#D6DCD4] rounded-lg overflow-hidden">
              <thead className="bg-[#F0F2EF] text-[#12202F] uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="p-2.5">Codice</th>
                  <th className="p-2.5">Descrizione Variabile</th>
                  <th className="p-2.5 text-right">Valore Grezzo</th>
                  <th className="p-2.5 text-right">Valore Trattato (Cap/Floor)</th>
                  <th className="p-2.5 text-right">Coefficiente</th>
                  <th className="p-2.5 text-right">Contributo Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D6DCD4] bg-white">
                {variables.map((v, i) => (
                  <tr key={i} className="hover:bg-[#F0F2EF]/40 transition-colors">
                    <td className="p-2.5 font-bold font-mono text-[#1F3A5F]">{v.code}</td>
                    <td className="p-2.5 font-medium text-[#12202F]">
                      {v.name}
                      {v.preTreatment && (
                        <span className="ml-1 text-[10px] text-slate-500 font-mono">({v.preTreatment})</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-600">
                      {v.rawValue.toFixed(4)}
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold text-[#12202F]">
                      {v.treatedValue.toFixed(4)}
                      {v.cap !== undefined && v.floor !== undefined && (
                        <span className="block text-[9px] text-slate-400 font-mono">
                          [{v.floor}..{v.cap}]
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-600">
                      {v.weight.toFixed(4)}
                    </td>
                    <td className={`p-2.5 text-right font-mono font-bold ${
                      v.contribution > 0 ? 'text-amber-700' : 'text-[#3C6E47]'
                    }`}>
                      {v.contribution > 0 ? `+${v.contribution.toFixed(4)}` : v.contribution.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
