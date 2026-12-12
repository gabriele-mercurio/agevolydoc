import React, { useEffect, useMemo, useState } from 'react';
import { HardHat, Search } from 'lucide-react';
import { AppUser, CompanyDocumentChecklist, ProjectRecord } from '../../types';
import { subscribeToChecklists, subscribeToProjects } from '../../firebase';
import { isClosed, openPhase, statusLabel } from '../../utils/projectLifecycle';

interface TechWorkloadPageProps {
  currentUser: AppUser;
  users: AppUser[];
  /** Apre la fase indicata del progetto nella pagina Progetti. */
  onOpenPhase: (companyVat: string, phaseId: string) => void;
}

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '—');

// Ordine delle card: prima i progetti con una fase aperta, poi quelli aperti senza fasi aperte (in
// attesa di esito o di erogazione), infine i chiusi; in ogni gruppo dal più vecchio al più recente.
const groupOf = (p: ProjectRecord) => (isClosed(p) ? 2 : openPhase(p) ? 0 : 1);

const ROLE_LABELS: Record<string, string> = { admin: 'Amministratore', consulente: 'Consulente', collaboratore: 'Tecnico', client: 'Cliente' };

/**
 * Carico di lavoro del team (solo admin): una colonna per ogni utente del personale (amministratori,
 * consulenti, tecnici) con i progetti in cui è assegnato ad almeno una fase.
 */
export const TechWorkloadPage: React.FC<TechWorkloadPageProps> = ({ currentUser, users, onOpenPhase }) => {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [phases, setPhases] = useState<CompanyDocumentChecklist[]>([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const stopProjects = subscribeToProjects(setProjects, currentUser);
    const stopPhases = subscribeToChecklists(setPhases, currentUser);
    return () => { stopProjects(); stopPhases(); };
  }, [currentUser]);

  const technicians = useMemo(
    () => users.filter(u => u.role !== 'client').sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'it')),
    [users]
  );

  const phaseById = useMemo(() => new Map(phases.map(c => [c.id, c])), [phases]);

  const progress = (chk?: CompanyDocumentChecklist) => {
    const items = chk?.items || [];
    const applicable = items.filter(i => i.status !== 'non_applicabile').length;
    const verified = items.filter(i => i.status === 'verificato').length;
    return applicable ? Math.round((verified / applicable) * 100) : 0;
  };

  const projectsOf = (techId: string) => {
    const q = search.trim().toLowerCase();
    return projects
      .filter(p => p.phases.some(ph => (phaseById.get(ph.id)?.assignedCollaboratorIds || []).includes(techId)))
      .filter(p => !q || p.title.toLowerCase().includes(q) || p.companyName.toLowerCase().includes(q))
      .sort((a, b) => groupOf(a) - groupOf(b) || a.createdAt.localeCompare(b.createdAt));
  };

  const card = (p: ProjectRecord, techId: string) => {
    const current = openPhase(p);
    const currentChk = current ? phaseById.get(current.id) : undefined;
    const pct = progress(currentChk);
    const mine = current ? (currentChk?.assignedCollaboratorIds || []).includes(techId) : false;
    const target = current || p.phases[p.phases.length - 1];
    const statusClass = p.status === 'chiuso_negativo'
      ? 'text-rose-700'
      : p.status === 'chiuso_positivo' ? 'text-[#2F5637]' : 'text-[#1F3A5F]';
    return (
      <div
        key={p.id}
        role="button"
        tabIndex={0}
        onClick={() => target && onOpenPhase(p.companyVat, target.id)}
        onKeyDown={e => { if (e.key === 'Enter' && target) onOpenPhase(p.companyVat, target.id); }}
        title="Apri il progetto"
        className={`rounded-lg border p-2.5 space-y-1 shadow-2xs cursor-pointer transition hover:border-[#B8862E] ${isClosed(p) ? 'bg-slate-50 border-slate-200' : 'bg-white border-[#D6DCD4]'}`}
      >
        <p className="text-[11px] font-semibold text-slate-600 break-words">{p.companyName}</p>
        <p className="text-xs font-serif font-bold text-[#12202F] leading-snug break-words">{p.title}</p>
        <p className={`text-[11px] font-bold ${statusClass}`}>{statusLabel(p.status, p.statusNumber)}</p>
        {current ? (
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-600">
              <span className="truncate">Fase: <strong>{current.label}</strong>{!mine && <span className="text-slate-400"> · di un altro utente</span>}</span>
              <span className="font-mono font-bold">{pct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
              <div className="h-full bg-[#B8862E]" style={{ width: `${pct}%` }} />
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-slate-400">Nessuna fase aperta</p>
        )}
        <p className="text-[10px] text-slate-500 flex justify-between gap-2">
          <span>Aperto {fmtDate(p.createdAt)}</span>
          <span>Chiuso {p.closure ? fmtDate(p.closure.at) : '—'}</span>
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-serif font-bold text-[#12202F] flex items-center gap-2">
            <HardHat className="w-5 h-5 text-[#1F3A5F]" /> Carico di lavoro del team
          </h2>
        </div>
        <label className="relative sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Cerca azienda o progetto"
            className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#D6DCD4] rounded-lg bg-white outline-hidden focus:ring-2 focus:ring-[#B8862E]"
          />
        </label>
      </div>

      {technicians.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#D6DCD4] p-8 text-center text-sm text-slate-500">
          Nessun utente del team. Si creano dal pannello Utenti.
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {technicians.map(t => {
            const list = projectsOf(t.id);
            const withOpenPhase = list.filter(p => groupOf(p) === 0).length;
            const waiting = list.filter(p => groupOf(p) === 1).length;
            return (
              <section key={t.id} className="w-72 shrink-0 bg-[#F0F2EF] rounded-xl border border-[#D6DCD4] flex flex-col">
                <header className="px-3 py-2 border-t-4 border-[#1F3A5F] rounded-t-xl space-y-0.5">
                  <p className="text-sm font-bold text-[#12202F] truncate">
                    {t.name || t.email}{t.status === 'sospeso' && <span className="text-[10px] font-semibold text-slate-500"> · sospeso</span>}
                  </p>
                  <p className="text-[10px] font-semibold text-[#1F3A5F]">{ROLE_LABELS[t.role]}</p>
                  <p className="text-[10px] text-slate-600">
                    <strong>{withOpenPhase}</strong> con fase aperta · <strong>{waiting}</strong> in attesa · <strong>{list.length - withOpenPhase - waiting}</strong> chiusi
                  </p>
                </header>
                <div className="p-2 space-y-2 flex-1">
                  {list.length > 0 ? list.map(p => card(p, t.id)) : <p className="text-[11px] text-slate-400 italic text-center py-4">Nessun progetto</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
