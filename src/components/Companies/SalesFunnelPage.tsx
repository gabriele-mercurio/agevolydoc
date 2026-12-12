import React, { useMemo, useState } from 'react';
import { Filter, MapPin, Search, User } from 'lucide-react';
import { ManagedCompany, SalesStage } from '../../types';
import { NO_STAGE_BADGE, SALES_STAGES } from '../../utils/salesFunnel';

interface SalesFunnelPageProps {
  companies: ManagedCompany[];
  /** Trascinando una card su un'altra colonna se ne cambia la fase. */
  onChangeStage?: (company: ManagedCompany, stage: SalesStage) => void;
}

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '');

/**
 * Funnel di vendita (solo admin e consulenti): le aziende del portfolio in colonne per fase, in
 * card ridotte senza calcoli né pulsanti. La fase si cambia trascinando la card su un'altra colonna
 * oppure dalla label sulla card del portfolio.
 */
export const SalesFunnelPage: React.FC<SalesFunnelPageProps> = ({ companies, onChangeStage }) => {
  const [search, setSearch] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<SalesStage | null>(null);

  const dropOn = (stage: SalesStage) => {
    const company = companies.find(c => c.id === draggingId);
    setDraggingId(null);
    setOverStage(null);
    if (company && onChangeStage && company.salesStage !== stage) onChangeStage(company, stage);
  };

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? companies.filter(c => c.companyName.toLowerCase().includes(q) || (c.vatNumber || '').toLowerCase().includes(q))
      : companies;
    return [...list].sort((a, b) => a.companyName.localeCompare(b.companyName, 'it'));
  }, [companies, search]);

  const byStage = (stage?: SalesStage) => visible.filter(c => (stage ? c.salesStage === stage : !c.salesStage));
  const unstaged = byStage(undefined);

  const card = (c: ManagedCompany) => {
    const place = [c.city, c.province ? `(${c.province})` : ''].filter(Boolean).join(' ');
    return (
      <div
        key={c.id}
        draggable={Boolean(onChangeStage)}
        onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.id); setDraggingId(c.id); }}
        onDragEnd={() => { setDraggingId(null); setOverStage(null); }}
        className={`bg-white rounded-lg border border-[#D5DDEA] p-2.5 space-y-1 shadow-2xs ${onChangeStage ? 'cursor-grab active:cursor-grabbing' : ''} ${draggingId === c.id ? 'opacity-40' : ''}`}
      >
        <p className="text-xs font-serif font-bold text-[#10275A] leading-snug break-words">{c.companyName}</p>
        <p className="text-[10px] font-mono text-slate-600">{c.vatNumber}</p>
        {place && (
          <p className="text-[10px] text-slate-500 flex items-center gap-1"><MapPin className="w-3 h-3 shrink-0" /> {place}</p>
        )}
        {(c.ownerName || c.ownerEmail) && (
          <p className="text-[10px] text-slate-500 flex items-center gap-1 truncate"><User className="w-3 h-3 shrink-0" /> {c.ownerName || c.ownerEmail}</p>
        )}
        {c.salesStageChangedAt && (
          <p className="text-[10px] text-slate-400">dal {fmtDate(c.salesStageChangedAt)}{c.salesStageChangedByName ? ` · ${c.salesStageChangedByName}` : ''}</p>
        )}
      </div>
    );
  };

  // Si lascia una card solo sulle colonne delle fasi (non su "Fase non indicata").
  const column = (key: string, title: string, headClass: string, badgeClass: string, list: ManagedCompany[], stage?: SalesStage) => (
    <section
      key={key}
      onDragOver={stage && draggingId ? e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overStage !== stage) setOverStage(stage); } : undefined}
      onDragLeave={stage ? e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverStage(null); } : undefined}
      onDrop={stage ? e => { e.preventDefault(); dropOn(stage); } : undefined}
      className={`rounded-xl border flex flex-col min-w-0 transition ${stage && overStage === stage ? 'bg-[#EAF0FA] border-[#2F6FD8] ring-2 ring-[#2F6FD8]/40' : 'bg-[#F1F4F9] border-[#D5DDEA]'}`}
    >
      <header className={`px-3 py-2 border-t-4 rounded-t-xl ${headClass} flex items-center justify-between gap-2`}>
        <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${badgeClass}`}>{title}</span>
        <span className="text-xs font-bold text-slate-600 font-mono">{list.length}</span>
      </header>
      <div className="p-2 space-y-2 flex-1">
        {list.length > 0 ? list.map(card) : <p className="text-[11px] text-slate-400 italic text-center py-4">Nessuna azienda</p>}
      </div>
    </section>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-serif font-bold text-[#10275A] flex items-center gap-2">
            <Filter className="w-5 h-5 text-[#1E4A9A]" /> Funnel di vendita
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Le aziende del portfolio per fase. {onChangeStage ? "Trascina una card su un'altra colonna per cambiarne la fase." : ''}
          </p>
        </div>
        <label className="relative sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Cerca azienda o P.IVA"
            className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#D5DDEA] rounded-lg bg-white outline-hidden focus:ring-2 focus:ring-[#2F6FD8]"
          />
        </label>
      </div>

      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${unstaged.length > 0 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
        {unstaged.length > 0 && column('none', 'Fase non indicata', 'border-slate-300', NO_STAGE_BADGE, unstaged)}
        {SALES_STAGES.map(s => column(s.id, s.label, s.column, s.badge, byStage(s.id), s.id))}
      </div>
    </div>
  );
};
