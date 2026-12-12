import React, { useState } from 'react';
import { MccRatingInput } from '../../types';
import { AlertTriangle, ChevronDown, ChevronUp, ShieldAlert } from 'lucide-react';

interface MccPrejudicialEditorProps {
  input: MccRatingInput;
  onChangeInput: (newInput: MccRatingInput) => void;
  notchingDown: number;
  isReadOnly?: boolean;
}

export const MccPrejudicialEditor: React.FC<MccPrejudicialEditorProps> = ({
  input,
  onChangeInput,
  notchingDown,
  isReadOnly = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full p-4 flex items-center justify-between bg-slate-50/70 hover:bg-slate-100/70 transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <span className="p-2 bg-amber-50 text-amber-700 rounded-lg">
            <ShieldAlert className="w-4 h-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-800">
                Eventi Pregiudizievoli & Ipoteche Giudiziali
              </span>
              {input.hasBankruptcyEvents && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800">
                  Non Ammissibile
                </span>
              )}
              {input.hasMortgageOrJudicialEvents && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  Declassamento +2 Classi
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Verifica la presenza di procedure concorsuali o formalità negative sul soggetto (Paragrafo 6.3 - Pagg. 53-55).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs font-semibold text-slate-600">
            {input.hasBankruptcyEvents || input.hasMortgageOrJudicialEvents ? (
              <span className="text-amber-700 font-bold">Eventi Rilevati</span>
            ) : (
              <span className="text-emerald-700 font-medium">Nessun Pregiudizievole</span>
            )}
          </div>
          {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </div>
      </button>

      {isOpen && (
        <div className="p-5 border-t border-slate-200 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Fallimento o procedure concorsuali */}
            <div className="p-3.5 bg-red-50/50 border border-red-200 rounded-lg">
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  id="bankruptcy-check"
                  disabled={isReadOnly}
                  checked={Boolean(input.hasBankruptcyEvents)}
                  onChange={(e) => {
                    if (isReadOnly) return;
                    onChangeInput({
                      ...input,
                      hasBankruptcyEvents: e.target.checked,
                    });
                  }}
                  className={`w-4 h-4 text-red-600 rounded-sm focus:ring-red-500 mt-0.5 ${
                    isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                />
                <div>
                  <label htmlFor="bankruptcy-check" className={`text-xs font-bold text-red-950 block ${isReadOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                    Famiglia "Fallimento e similari"
                  </label>
                  <p className="text-[11px] text-red-800 mt-1">
                    Fallimento, concordato preventivo, liquidazione coatta amministrativa o amministrazione straordinaria.
                  </p>
                  <span className="inline-block text-[10px] font-bold text-red-700 uppercase tracking-wider mt-2 bg-red-100 px-2 py-0.5 rounded-sm">
                    Esito: Non Ammissibile (UN)
                  </span>
                </div>
              </div>
            </div>

            {/* Ipoteche giudiziali / legali / pignoramenti */}
            <div className="p-3.5 bg-amber-50/50 border border-amber-200 rounded-lg">
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  id="mortgage-check"
                  disabled={isReadOnly}
                  checked={Boolean(input.hasMortgageOrJudicialEvents)}
                  onChange={(e) => {
                    if (isReadOnly) return;
                    onChangeInput({
                      ...input,
                      hasMortgageOrJudicialEvents: e.target.checked,
                    });
                  }}
                  className={`w-4 h-4 text-amber-600 rounded-sm focus:ring-amber-500 mt-0.5 ${
                    isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                />
                <div>
                  <label htmlFor="mortgage-check" className={`text-xs font-bold text-amber-950 block ${isReadOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                    Famiglia "Ipoteche ed Atti Pregiudizievoli"
                  </label>
                  <p className="text-[11px] text-amber-800 mt-1">
                    Ipoteche giudiziali o legali, pignoramenti immobiliari, domande giudiziali o sequestri conservativi.
                  </p>
                  <span className="inline-block text-[10px] font-bold text-amber-700 uppercase tracking-wider mt-2 bg-amber-100 px-2 py-0.5 rounded-sm">
                    Esito: Declassamento di 2 classi (Notching down)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
