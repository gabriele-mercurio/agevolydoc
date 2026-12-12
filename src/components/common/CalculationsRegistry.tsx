import React, { useMemo, useState } from 'react';
import { Plus, Search, ChevronRight, UserRound, RefreshCw, Eye, Pencil, Trash2 } from 'lucide-react';

/** Pulsante di riga (es. "Aggiorna calcolo", "Visualizza", "Modifica"). */
export interface RegistryAction {
  label: string;
  icon: 'refresh' | 'view' | 'edit' | 'delete';
  onClick: () => void;
  danger?: boolean; // azione distruttiva (es. Elimina): in rosso
}

const ACTION_ICONS = { refresh: RefreshCw, view: Eye, edit: Pencil, delete: Trash2 };

/** Contenuto di una cella: testo, con uno stile a seconda del tipo di dato. */
export interface RegistryCell {
  text: string;
  kind?: 'strong' | 'negative' | 'date' | 'person' | 'plain' | 'warning';
  progress?: number; // 0-100: mostra una barra di avanzamento sotto il testo
}

/** Colonna dell'elenco (dopo la colonna fissa "Azienda"). */
export interface RegistryColumn {
  label: string;
  width: string; // valore CSS grid, es. 'minmax(0,1fr)' o '8.5rem'
}

/** Una riga dell'elenco: un calcolo, una simulazione o un progetto. */
export interface RegistryRow {
  key: string;
  at: Date | null; // per l'ordinamento, dal più recente
  companyName: string;
  vatNumber?: string;
  cells: RegistryCell[]; // una per colonna, nello stesso ordine
  // Con `actions` la riga mostra i pulsanti; senza, si apre cliccandola (`onOpen`).
  actions?: RegistryAction[];
  onOpen?: () => void;
}

interface CalculationsRegistryProps {
  title: string;
  description: string;
  columns: RegistryColumn[];
  // Larghezza della colonna dei pulsanti di riga (assente = righe cliccabili, senza pulsanti).
  actionsWidth?: string;
  newLabel: string;
  emptyText: string;
  rows: RegistryRow[];
  onNew?: () => void; // assente: niente pulsante "Nuovo"
}

export const formatRegistryDate = (d: Date | null) => {
  if (!d) return '—';
  const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  return d.toLocaleString('it-IT', hasTime
    ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const CellView: React.FC<{ cell: RegistryCell; label: string }> = ({ cell, label }) => {
  const mobileLabel = <span className="md:hidden text-[10px] font-normal text-slate-500 font-sans">{label}: </span>;
  if (cell.kind === 'person') {
    return (
      <span className="flex items-center gap-1 text-slate-600 min-w-0">
        {mobileLabel}
        <UserRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span className="truncate">{cell.text}</span>
      </span>
    );
  }
  const style =
    cell.kind === 'strong' ? 'text-slate-900 font-semibold' :
    cell.kind === 'negative' ? 'text-rose-700 font-semibold' :
    cell.kind === 'warning' ? 'text-amber-700 font-semibold' :
    cell.kind === 'date' ? 'font-mono text-[11px] text-slate-500' :
    'text-slate-600';
  return (
    <span className={`min-w-0 break-words ${style}`}>
      {mobileLabel}
      {cell.text}
      {cell.progress !== undefined && (
        <span className="block mt-1 h-1.5 w-full max-w-[8rem] bg-slate-200 rounded-full overflow-hidden">
          <span
            className={`block h-full rounded-full ${cell.progress === 100 ? 'bg-emerald-500' : 'bg-[#B8862E]'}`}
            style={{ width: `${cell.progress}%` }}
          />
        </span>
      )}
    </span>
  );
};

/**
 * Elenco dei calcoli / simulazioni / progetti di una sezione, dal più recente, mostrato quando si
 * entra nella sezione dal menu. Si apre un elemento con un clic (o con i pulsanti di riga);
 * "Nuovo" porta alla ricerca per P.IVA.
 */
export const CalculationsRegistry: React.FC<CalculationsRegistryProps> = ({
  title, description, columns, actionsWidth, newLabel, emptyText, rows, onNew,
}) => {
  const [search, setSearch] = useState('');

  const sorted = useMemo(
    () => [...rows].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0)),
    [rows]
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(r =>
      [r.companyName, r.vatNumber || '', ...r.cells.map(c => c.text)].some(t => t.toLowerCase().includes(q))
    );
  }, [sorted, search]);

  const gridCols = ['minmax(0,1.4fr)', ...columns.map(c => c.width), actionsWidth || '1rem'].join(' ');

  const rowContent = (row: RegistryRow) => (
    <>
      <span className="min-w-0">
        <span className="block font-bold text-slate-900 truncate">{row.companyName}</span>
        {row.vatNumber && <span className="block font-mono text-[10px] text-slate-500">{row.vatNumber}</span>}
      </span>
      {columns.map((col, i) => (
        <CellView key={col.label} cell={row.cells[i] || { text: '—' }} label={col.label} />
      ))}
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-serif font-bold text-[#12202F]">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{description}</p>
        </div>
        {onNew && <button
          type="button"
          onClick={onNew}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white shadow-xs transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{newLabel}</span>
        </button>}
      </div>

      <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs overflow-hidden">
        <div className="p-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cerca azienda, P.IVA o qualunque dato in elenco..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E]"
            />
          </div>
          <span className="text-[11px] text-slate-500">
            {filtered.length === rows.length ? `${rows.length} in elenco` : `${filtered.length} di ${rows.length}`}
          </span>
        </div>

        {filtered.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            {rows.length === 0 ? emptyText : 'Nessun elemento corrisponde alla ricerca.'}
          </p>
        ) : (
          <>
            {/* Intestazione colonne (da tablet in su) */}
            <div
              className="hidden md:grid gap-3 px-4 py-2 bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500"
              style={{ gridTemplateColumns: gridCols }}
            >
              <span>Azienda</span>
              {columns.map(col => <span key={col.label}>{col.label}</span>)}
              <span />
            </div>
            <ul className="divide-y divide-slate-100">
              {filtered.map(row => (
                <li key={row.key}>
                  {row.actions ? (
                    <div
                      className="px-4 py-2.5 grid grid-cols-1 md:[grid-template-columns:var(--cols)] gap-1 md:gap-3 md:items-center text-xs"
                      style={{ ['--cols' as any]: gridCols }}
                    >
                      {rowContent(row)}
                      <div className="mt-1 md:mt-0 flex gap-1.5 md:justify-end">
                        {row.actions.map(action => {
                          const Icon = ACTION_ICONS[action.icon];
                          return (
                            <button
                              key={action.label}
                              type="button"
                              onClick={action.onClick}
                              className={`flex-1 md:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border transition cursor-pointer ${action.danger ? 'hover:bg-rose-50 text-rose-700 border-rose-200' : 'hover:bg-[#F8F3EA] text-[#1F3A5F] border-[#A6BFDC]'}`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              <span>{action.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={row.onOpen}
                      className="w-full text-left px-4 py-2.5 grid grid-cols-1 md:[grid-template-columns:var(--cols)] gap-1 md:gap-3 md:items-center text-xs hover:bg-[#F8F3EA] transition cursor-pointer group"
                      style={{ ['--cols' as any]: gridCols }}
                    >
                      {rowContent(row)}
                      <ChevronRight className="hidden md:block w-4 h-4 text-slate-300 group-hover:text-[#B8862E]" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
