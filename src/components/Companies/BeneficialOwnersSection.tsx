import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { BeneficialOwner, BeneficialOwnerControl, BeneficialOwnerIdDocType } from '../../types';
import {
  CONTROL_LABELS,
  ID_DOC_LABELS,
  OWNERSHIP_THRESHOLD,
  idDocumentState,
  newBeneficialOwner,
  parsePercent,
  totalShare,
} from '../../utils/beneficialOwners';

interface Props {
  owners: BeneficialOwner[];
  onChange: (owners: BeneficialOwner[]) => void;
  inputClass: string;
  labelClass: string;
}

/** Percentuale con il testo digitato conservato (così "12," non perde la virgola); si riallinea al valore salvato. */
const PercentInput: React.FC<{ value?: number; onChange: (v: number | undefined) => void; className: string }> = ({ value, onChange, className }) => {
  const format = (v?: number) => (v === undefined ? '' : String(v).replace('.', ','));
  const [text, setText] = useState(format(value));
  useEffect(() => { if (parsePercent(text) !== value) setText(format(value)); }, [value]);
  return (
    <input
      inputMode="decimal"
      value={text}
      onChange={e => { const t = e.target.value.replace(/[^0-9.,]/g, ''); setText(t); onChange(parsePercent(t)); }}
      onBlur={() => setText(format(value))}
      placeholder="Es. 40"
      className={className}
    />
  );
};

const newId = () => `bo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * Elenco dei titolari effettivi dell'impresa (Dati anagrafici). Una scheda per persona, con dati
 * anagrafici, quota e controllo, documento d'identità. Visibile al solo personale che apre l'anagrafica.
 */
export const BeneficialOwnersSection: React.FC<Props> = ({ owners, onChange, inputClass, labelClass }) => {
  const update = (id: string, patch: Partial<BeneficialOwner>) => onChange(owners.map(o => (o.id === id ? { ...o, ...patch } : o)));
  const total = totalShare(owners);

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#1F3A5F]" /> Titolari effettivi
          {owners.length > 0 && <span className="font-normal text-slate-500">({owners.length})</span>}
        </h4>
        <button
          type="button"
          onClick={() => onChange([...owners, newBeneficialOwner(newId())])}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F8F3EA] text-[#1F3A5F] border border-[#A6BFDC] transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Aggiungi titolare effettivo
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        Persone fisiche che possiedono o controllano l'impresa, di norma con oltre il {OWNERSHIP_THRESHOLD}% del capitale o dei voti.
        Sono dati personali: li vede solo il personale che gestisce l'azienda.
      </p>

      {owners.length === 0 ? (
        <p className="text-[11px] text-slate-500 italic">Nessun titolare effettivo inserito.</p>
      ) : (
        <div className="space-y-2">
          {owners.map(o => {
            const docState = idDocumentState(o.idDocExpiry);
            return (
              <div key={o.id} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1fr)_2rem] gap-2 items-end">
                  <div>
                    <label className={labelClass}>Nome e cognome</label>
                    <input value={o.name} onChange={e => update(o.id, { name: e.target.value })} placeholder="Nome e cognome" className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Codice fiscale</label>
                    <input
                      value={o.fiscalCode || ''}
                      onChange={e => update(o.id, { fiscalCode: e.target.value.toUpperCase().replace(/[^A-Za-z0-9]/g, '').slice(0, 16) })}
                      maxLength={16}
                      placeholder="16 caratteri"
                      className={`${inputClass} font-mono uppercase`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Ruolo</label>
                    <input value={o.role || ''} onChange={e => update(o.id, { role: e.target.value })} placeholder="Es. Socio" className={inputClass} />
                  </div>
                  <button
                    type="button"
                    onClick={() => onChange(owners.filter(x => x.id !== o.id))}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer justify-self-end"
                    title="Elimina titolare effettivo"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[7rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] gap-2 items-end">
                  <div>
                    <label className={labelClass}>Nato il</label>
                    <input type="date" value={o.birthDate || ''} onChange={e => update(o.id, { birthDate: e.target.value })} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Luogo di nascita</label>
                    <input value={o.birthPlace || ''} onChange={e => update(o.id, { birthPlace: e.target.value })} placeholder="Comune o Stato" className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Cittadinanza</label>
                    <input value={o.citizenship || ''} onChange={e => update(o.id, { citizenship: e.target.value })} placeholder="Es. Italiana" className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Quota (%)</label>
                    <PercentInput value={o.sharePercent} onChange={v => update(o.id, { sharePercent: v })} className={`${inputClass} font-mono`} />
                  </div>
                  <div>
                    <label className={labelClass}>Titolarità</label>
                    <select value={o.controlType || 'diretto'} onChange={e => update(o.id, { controlType: e.target.value as BeneficialOwnerControl })} className={`${inputClass} cursor-pointer`}>
                      {Object.entries(CONTROL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_7rem] gap-2 items-end">
                  <div>
                    <label className={labelClass}>Residenza</label>
                    <input value={o.residence || ''} onChange={e => update(o.id, { residence: e.target.value })} placeholder="Via, numero, CAP, comune (provincia)" className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Documento d'identità</label>
                    <select value={o.idDocType || ''} onChange={e => update(o.id, { idDocType: (e.target.value || undefined) as BeneficialOwnerIdDocType | undefined })} className={`${inputClass} cursor-pointer`}>
                      <option value="">—</option>
                      {Object.entries(ID_DOC_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Numero</label>
                    <input value={o.idDocNumber || ''} onChange={e => update(o.id, { idDocNumber: e.target.value.toUpperCase() })} className={`${inputClass} font-mono uppercase`} />
                  </div>
                  <div>
                    <label className={labelClass}>Scadenza</label>
                    <input type="date" value={o.idDocExpiry || ''} onChange={e => update(o.id, { idDocExpiry: e.target.value })} className={inputClass} />
                  </div>
                </div>

                {(docState === 'scaduto' || docState === 'in_scadenza') && (
                  <p className={`text-[11px] font-semibold flex items-center gap-1 ${docState === 'scaduto' ? 'text-rose-700' : 'text-amber-700'}`}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {docState === 'scaduto' ? "Documento d'identità scaduto." : "Documento d'identità in scadenza entro 60 giorni."}
                  </p>
                )}
                {typeof o.sharePercent === 'number' && o.sharePercent <= OWNERSHIP_THRESHOLD && o.controlType === 'diretto' && (
                  <p className="text-[11px] text-slate-500">Quota pari o inferiore al {OWNERSHIP_THRESHOLD}%: indica il controllo o il ruolo che ne fa un titolare effettivo.</p>
                )}
              </div>
            );
          })}
          {owners.some(o => typeof o.sharePercent === 'number') && (
            <p className={`text-[11px] ${total > 100 ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>
              Quote indicate: <span className="font-mono">{String(total).replace('.', ',')}%</span> del capitale{total > 100 ? ' (superano il 100%: controlla)' : ''}.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
