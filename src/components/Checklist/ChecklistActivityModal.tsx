import React, { useEffect, useMemo, useState } from 'react';
import { X, History, Search, Loader2, AlertCircle } from 'lucide-react';
import { ChecklistActivityEntry, subscribeToChecklistActivity } from '../../firebase';

interface ChecklistActivityModalProps {
  checklistId: string;
  checklistName: string;
  onClose: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Amministratore',
  consulente: 'Consulente',
  collaboratore: 'Tecnico',
  client: 'Cliente',
};

const ROLE_STYLES: Record<string, string> = {
  admin: 'bg-[#EAF0FA] text-[#1E4A9A] border-[#A9BEE3]',
  consulente: 'bg-[#EAF0FA] text-[#1E4A9A] border-[#A9BEE3]',
  collaboratore: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  client: 'bg-slate-100 text-slate-700 border-slate-300',
};

const formatWhen = (d: Date | null) =>
  d
    ? d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'in corso…';

// Registro attività di una check-list: chi ha fatto cosa e quando. Solo admin e consulenti.
export const ChecklistActivityModal: React.FC<ChecklistActivityModalProps> = ({ checklistId, checklistName, onClose }) => {
  const [entries, setEntries] = useState<ChecklistActivityEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    setEntries(null);
    setError(null);
    return subscribeToChecklistActivity(checklistId, setEntries, setError);
  }, [checklistId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!entries || !q) return entries || [];
    return entries.filter(e =>
      [e.userName, e.itemTitle || 'progetto', ROLE_LABELS[e.userRole || ''] || '', ...e.changes]
        .some(t => t.toLowerCase().includes(q))
    );
  }, [entries, search]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 bg-[#EAF0FA] text-[#1E4A9A] rounded-lg shrink-0">
              <History className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">Registro attività</h3>
              <p className="text-[11px] text-slate-500 truncate">{checklistName}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-100 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cerca per utente, documento o azione..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#2F6FD8]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error ? (
            <div className="m-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : entries === null ? (
            <div className="p-8 flex items-center justify-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              {entries.length === 0 ? 'Nessuna attività registrata finora.' : 'Nessuna voce corrisponde alla ricerca.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filtered.map(entry => (
                <li key={entry.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-start gap-1.5 sm:gap-4 text-xs">
                  <div className="sm:w-44 shrink-0 space-y-1">
                    <div className="font-mono text-[11px] text-slate-500">{formatWhen(entry.at)}</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-800">{entry.userName}</span>
                      {entry.userRole && (
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${ROLE_STYLES[entry.userRole] || ROLE_STYLES.client}`}>
                          {ROLE_LABELS[entry.userRole] || entry.userRole}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-slate-900">{entry.itemTitle || 'Progetto'}</div>
                    <ul className="mt-0.5 space-y-0.5 text-slate-600">
                      {entry.changes.map((c, i) => (
                        <li key={i} className="break-words">{c.charAt(0).toUpperCase() + c.slice(1)}</li>
                      ))}
                    </ul>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {entries && entries.length > 0 && (
          <div className="px-4 py-2 border-t border-slate-100 text-[11px] text-slate-500 shrink-0">
            {filtered.length === entries.length ? `${entries.length} voci` : `${filtered.length} di ${entries.length} voci`}
            {entries.length >= 1000 && ' (mostrate le più recenti)'}
          </div>
        )}
      </div>
    </div>
  );
};
