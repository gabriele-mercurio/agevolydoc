import React, { useEffect, useState } from 'react';
import { Hash, Loader2, Pencil } from 'lucide-react';
import { setContractCounter, subscribeToContractCounter } from '../../firebase';
import { formatContractNumber, nextContractProgressive } from '../../utils/contracts';

/**
 * Numerazione dei contratti (solo admin): si cambia solo il progressivo del prossimo contratto
 * (es. 072); l'anno è quello in corso e a gennaio la numerazione riparte da 001.
 */
export const ContractCounterBox: React.FC = () => {
  const [counter, setCounter] = useState<{ year: number; last: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [nextValue, setNextValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeToContractCounter(setCounter), []);

  const year = new Date().getFullYear();
  const nextProgressive = nextContractProgressive(counter || undefined, year);
  const typed = Number(nextValue);
  const typedValid = /^\d{1,3}$/.test(nextValue.trim()) && typed >= 1 && typed <= 999;

  const startEdit = () => {
    setNextValue(String(nextProgressive).padStart(3, '0'));
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    if (!typedValid) { setError('Il numero deve essere tra 001 e 999.'); return; }
    setBusy(true);
    setError(null);
    try {
      // Il contatore conserva l'ultimo numero usato: il prossimo contratto prenderà quello indicato.
      await setContractCounter(year, typed - 1);
      setEditing(false);
    } catch (e: any) {
      setError(e?.message || 'Salvataggio non riuscito.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-[#D5DDEA] p-3 flex flex-wrap items-center gap-3 text-xs">
      <span className="inline-flex items-center gap-1.5 font-bold text-[#10275A]"><Hash className="w-3.5 h-3.5 text-[#1E4A9A]" /> Numerazione</span>
      {editing ? (
        <>
          <label className="inline-flex items-center gap-1.5">
            Prossimo numero
            <input value={nextValue} onChange={e => setNextValue(e.target.value.replace(/\D/g, '').slice(0, 3))} className="w-16 px-2 py-1 border border-slate-300 rounded-md font-mono text-center" autoFocus />
          </label>
          <span className="text-slate-500">
            Il prossimo contratto sarà <strong className="font-mono text-slate-800">{typedValid ? formatContractNumber(typed, year) : '—'}</strong>
          </span>
          <button type="button" disabled={busy || !typedValid} onClick={save} className="inline-flex items-center gap-1 px-3 py-1 rounded-md font-bold bg-[#2F6FD8] hover:bg-[#265DBA] text-white cursor-pointer disabled:opacity-60">
            {busy && <Loader2 className="w-3 h-3 animate-spin" />} Salva
          </button>
          <button type="button" onClick={() => setEditing(false)} className="px-2 py-1 font-semibold text-slate-600 cursor-pointer">Annulla</button>
        </>
      ) : (
        <>
          <span className="text-slate-600">
            Prossimo contratto: <strong className="font-mono text-[#10275A]">{formatContractNumber(nextProgressive, year)}</strong>
          </span>
          <button type="button" onClick={startEdit} className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold border border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
            <Pencil className="w-3 h-3" /> Modifica numero
          </button>
        </>
      )}
      {error && <span className="w-full font-semibold text-rose-700">{error}</span>}
    </div>
  );
};
