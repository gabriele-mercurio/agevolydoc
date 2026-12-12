import React, { useState } from 'react';
import { MccRatingInput, MccCrInput } from '../../types';
import { Activity, ChevronDown, ChevronUp, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { FormattedNumberInput } from '../common/FormattedNumberInput';

interface MccAndamentaleEditorProps {
  input: MccRatingInput;
  onChangeInput: (newInput: MccRatingInput) => void;
  andamentaleClass?: string;
  isReadOnly?: boolean;
}

export const MccAndamentaleEditor: React.FC<MccAndamentaleEditorProps> = ({
  input,
  onChangeInput,
  andamentaleClass,
  isReadOnly = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const cr: MccCrInput = input.crInput || {
    isActivated: false,
    totaleCassaAccordato: [],
    totaleCassaUtilizzato: [],
    rischiScadenzaAccordato: [],
    rischiScadenzaUtilizzato: [],
    sofferenze: [],
  };

  const isValueEntered = (v: number | undefined | null) => typeof v === 'number' && !isNaN(v);

  const seriesRows: {
    key: 'totaleCassaAccordato' | 'totaleCassaUtilizzato' | 'rischiScadenzaAccordato' | 'rischiScadenzaUtilizzato';
    label: string;
  }[] = [
    { key: 'totaleCassaAccordato', label: 'Cassa Accordato Operativo' },
    { key: 'totaleCassaUtilizzato', label: 'Cassa Utilizzato' },
    { key: 'rischiScadenzaAccordato', label: 'Rischi a Scadenza Accordato' },
    { key: 'rischiScadenzaUtilizzato', label: 'Rischi a Scadenza Utilizzato' },
  ];

  let filledCount = 0;
  seriesRows.forEach((row) => {
    for (let i = 0; i < 6; i++) {
      if (isValueEntered(cr[row.key]?.[i])) {
        filledCount++;
      }
    }
  });

  const totalRequired = 24;
  const isCrComplete = filledCount === totalRequired;

  const handleToggleCr = (checked: boolean) => {
    if (isReadOnly) return;
    onChangeInput({
      ...input,
      crInput: {
        ...cr,
        isActivated: checked,
      },
    });
  };

  const handleToggleSofferenze = (checked: boolean) => {
    if (isReadOnly) return;
    onChangeInput({
      ...input,
      crInput: {
        ...cr,
        hasSofferenze: checked,
      },
    });
  };

  const handleUpdateCrArray = (
    field: 'totaleCassaAccordato' | 'totaleCassaUtilizzato' | 'rischiScadenzaAccordato' | 'rischiScadenzaUtilizzato',
    index: number,
    val: number | undefined
  ) => {
    if (isReadOnly) return;
    const arr = [...(cr[field] || [])];
    if (val === undefined) {
      delete arr[index];
    } else {
      arr[index] = val;
    }
    onChangeInput({
      ...input,
      crInput: {
        ...cr,
        [field]: arr,
      },
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full p-4 flex items-center justify-between bg-slate-50/70 hover:bg-slate-100/70 transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <span className="p-2 bg-indigo-50 text-indigo-700 rounded-lg">
            <Activity className="w-4 h-4" />
          </span>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-sm font-bold text-slate-800">
                Modulo Andamentale (Centrale Rischi)
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                Facoltativo
              </span>
              {cr.isActivated && (
                isCrComplete ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Completo
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                    <AlertCircle className="w-3 h-3 text-rose-600" />
                    Dati mancanti ({filledCount}/{totalRequired})
                  </span>
                )
              )}
              {cr.isActivated && andamentaleClass && isCrComplete && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  Classe Andamentale: {andamentaleClass}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Se non attivato, il modello MCC assegna la classe economica e applica la colonna neutrale della matrice di integrazione.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs font-semibold text-slate-600">
            {cr.isActivated ? (
              <span className="text-emerald-700 font-bold">Attivato</span>
            ) : (
              <span className="text-slate-400">Disattivato</span>
            )}
          </div>
          {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </div>
      </button>

      {isOpen && (
        <div className="p-5 border-t border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-indigo-50/50 border border-indigo-100 rounded-lg gap-3">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="toggle-cr"
                disabled={isReadOnly}
                checked={cr.isActivated}
                onChange={(e) => handleToggleCr(e.target.checked)}
                className={`w-4 h-4 text-indigo-600 rounded-sm focus:ring-indigo-500 ${
                  isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                }`}
              />
              <label htmlFor="toggle-cr" className={`text-xs font-bold text-slate-800 ${isReadOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                Includi i dati della Centrale Rischi Bankit (ultimi 6 mesi)
              </label>
            </div>

            {cr.isActivated && (
              <div className="flex items-center gap-2 flex-wrap">
                {isCrComplete ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Dati Centrale Rischi completi
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                    Dati mancanti ({filledCount}/{totalRequired})
                  </span>
                )}
                <div className="flex items-center gap-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
                  <Info className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="font-medium">Valorizzare con 0 se il valore è nullo</span>
                </div>
              </div>
            )}
          </div>

          {cr.isActivated && (
            <div className="space-y-4">
              {/* Checkbox Presenza di sofferenze in Centrale Rischi */}
              <div className={`p-3.5 rounded-lg border transition-colors flex items-start gap-3 ${
                cr.hasSofferenze 
                  ? 'bg-rose-50/70 border-rose-300 text-rose-950' 
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}>
                <input
                  type="checkbox"
                  id="toggle-sofferenze"
                  disabled={isReadOnly}
                  checked={!!cr.hasSofferenze}
                  onChange={(e) => handleToggleSofferenze(e.target.checked)}
                  className={`mt-0.5 w-4 h-4 text-rose-600 rounded-sm focus:ring-rose-500 ${
                    isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                />
                <div className="text-xs">
                  <label htmlFor="toggle-sofferenze" className={`font-bold block text-slate-900 ${isReadOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                    Presenza di sofferenze in Centrale Rischi nei mesi analizzati
                  </label>
                  <p className={`mt-0.5 text-[11px] ${cr.hasSofferenze ? 'text-rose-700 font-medium' : 'text-slate-500'}`}>
                    {cr.hasSofferenze 
                      ? 'Attenzione: la presenza di sofferenze segnalate in Centrale Rischi Bankitalia comporta l\'attribuzione automatica della peggiore classe andamentale (A11) e incide direttamente sul posizionamento nella fascia di non ammissibilità.' 
                      : 'Spuntare se nei 6 mesi considerati o alla data di rilevazione risultano passaggi a sofferenza o crediti a sofferenza segnalati a sistema.'}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 uppercase font-semibold text-[10px]">
                    <tr>
                      <th className="p-2.5">Indicatore CR Bankit</th>
                      <th className="p-2.5 text-center">Mese t-1</th>
                      <th className="p-2.5 text-center">Mese t-2</th>
                      <th className="p-2.5 text-center">Mese t-3</th>
                      <th className="p-2.5 text-center">Mese t-4</th>
                      <th className="p-2.5 text-center">Mese t-5</th>
                      <th className="p-2.5 text-center">Mese t-6</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {seriesRows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/50">
                        <td className="p-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {row.label}
                        </td>
                        {[0, 1, 2, 3, 4, 5].map((i) => {
                          const val = cr[row.key]?.[i];
                          const isFilled = isValueEntered(val);
                          return (
                            <td key={i} className="p-2 text-center">
                              <FormattedNumberInput
                                value={val}
                                disabled={isReadOnly}
                                onChange={(numVal) => handleUpdateCrArray(row.key, i, numVal)}
                                placeholder="0"
                                className={`w-24 text-xs font-mono p-1.5 border rounded-md text-right focus:ring-2 focus:outline-hidden ${
                                  isReadOnly
                                    ? 'border-slate-300 bg-slate-100 text-slate-700 cursor-not-allowed'
                                    : isFilled
                                    ? 'border-emerald-500 bg-emerald-50/30 text-slate-900 font-medium focus:border-emerald-600 focus:ring-emerald-500/30'
                                    : 'border-rose-400 bg-rose-50/40 text-slate-800 focus:border-rose-500 focus:ring-rose-500/30'
                                }`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
