import React, { useEffect, useMemo, useState } from 'react';
import { Search, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface AtecoPickerProps {
  code: string;
  description: string;
  onChange: (code: string, description: string) => void;
  inputClass: string;
  labelClass: string;
}

type AtecoEntry = readonly [code: string, description: string];

// Minuscole e senza accenti, per cercare "attivita" e trovare "attività".
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Codice ATECO con descrizione, sulla classificazione ATECO 2025 (ISTAT): scrivendo il codice
 * compare la descrizione; cercando nella descrizione si sceglie la voce e compare il codice.
 * L'elenco (circa 100 KB) si carica solo quando il campo viene mostrato.
 */
export const AtecoPicker: React.FC<AtecoPickerProps> = ({ code, description, onChange, inputClass, labelClass }) => {
  const [catalog, setCatalog] = useState<ReadonlyArray<AtecoEntry> | null>(null);
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    let alive = true;
    import('../../data/ateco2025').then(m => alive && setCatalog(m.ATECO_2025));
    return () => { alive = false; };
  }, []);

  const byCode = useMemo(() => new Map((catalog || []).map(([c, d]) => [c, d])), [catalog]);
  const cleanCode = code.trim();
  const knownDescription = byCode.get(cleanCode);

  const results = useMemo(() => {
    const terms = normalize(query).split(/\s+/).filter(t => t.length > 1);
    if (!catalog || terms.length === 0) return [];
    return catalog
      .filter(([c, d]) => {
        const text = normalize(`${c} ${d}`);
        return terms.every(t => text.includes(t));
      })
      .slice(0, 30);
  }, [catalog, query]);

  // Codice scritto a mano: se è nell'elenco, la descrizione si compila da sola.
  const handleCodeChange = (value: string) => {
    const clean = value.replace(/[^\d.]/g, '').slice(0, 8);
    const found = byCode.get(clean);
    onChange(clean, found ?? (byCode.get(cleanCode) === description ? '' : description));
  };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-[8rem_minmax(0,1fr)] gap-2">
        <div>
          <label className={labelClass}>Codice ATECO</label>
          <input
            value={code}
            onChange={e => handleCodeChange(e.target.value)}
            placeholder="00.00.00"
            inputMode="decimal"
            className={`${inputClass} font-mono`}
          />
        </div>
        <div className="relative">
          <label className={labelClass}>Descrizione</label>
          {isSearching ? (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={query}
                onChange={e => setQuery(e.target.value)}
                onBlur={() => setTimeout(() => setIsSearching(false), 150)}
                onKeyDown={e => { if (e.key === 'Escape') setIsSearching(false); }}
                placeholder="Cerca per attività, es. tornitura metalli"
                className={`${inputClass} pl-8`}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => { setQuery(''); setIsSearching(true); }}
              className={`${inputClass} text-left cursor-pointer truncate ${description ? 'text-slate-800' : 'text-slate-400'}`}
              title={description || 'Cerca la descrizione per scegliere il codice'}
            >
              {description || 'Cerca la descrizione per scegliere il codice…'}
            </button>
          )}

          {isSearching && (
            <div className="absolute z-10 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg">
              {!catalog ? (
                <div className="p-3 flex items-center gap-2 text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Caricamento elenco ATECO…</div>
              ) : query.trim().length < 2 ? (
                <p className="p-3 text-slate-500">Scrivi almeno due lettere dell'attività.</p>
              ) : results.length === 0 ? (
                <p className="p-3 text-slate-500">Nessuna attività trovata.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {results.map(([c, d]) => (
                    <li key={c}>
                      <button
                        type="button"
                        // onMouseDown: scatta prima del blur del campo di ricerca, che chiude l'elenco.
                        onMouseDown={e => { e.preventDefault(); onChange(c, d); setIsSearching(false); }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#EEF4FD] cursor-pointer flex gap-2"
                      >
                        <span className="font-mono text-[#1E4A9A] shrink-0">{c}</span>
                        <span className="text-slate-700">{d}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {catalog && cleanCode && (
        knownDescription && description !== knownDescription ? (
          // Codice già salvato senza descrizione (spesso un ATECO 2007 arrivato da RNA): nel 2025 lo
          // stesso codice può indicare un'attività diversa, quindi la descrizione va confermata.
          <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <span className="flex items-start gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px text-amber-600" />
              <span>
                In ATECO 2025 questo codice è «{knownDescription}». Verifica che sia l'attività dell'azienda:
                i vecchi codici ATECO 2007 possono avere un significato diverso.
              </span>
            </span>
            <button
              type="button"
              onClick={() => onChange(cleanCode, knownDescription)}
              className="shrink-0 px-2.5 py-1 rounded-md bg-white hover:bg-amber-100 border border-amber-300 font-semibold cursor-pointer"
            >
              Conferma descrizione
            </button>
          </div>
        ) : knownDescription ? (
          <p className="text-[11px] text-[#3C6E47] flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Codice ATECO 2025 riconosciuto.
          </p>
        ) : (
          <p className="text-[11px] text-amber-800 flex items-start gap-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px text-amber-600" />
            {/^\d{2}(\.\d{1,2}){0,2}$/.test(cleanCode)
              // Anche i codici ATECO 2007 abbreviati delle visure più vecchie (es. "62.01", "16.23.1").
              ? 'Codice non presente in ATECO 2025 (probabilmente ATECO 2007, come nelle visure meno recenti): viene salvato così com\'è con la sua descrizione. Puoi scegliere il codice aggiornato cercando la descrizione.'
              : 'Il codice ATECO ha il formato 00.00.00.'}
          </p>
        )
      )}
    </div>
  );
};
