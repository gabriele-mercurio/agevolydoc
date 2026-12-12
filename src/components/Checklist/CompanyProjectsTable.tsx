import React from 'react';
import { AppUser, CompanyDocumentChecklist, ProjectRecord } from '../../types';
import { openPhase, statusLabel } from '../../utils/projectLifecycle';

interface CompanyProjectsTableProps {
  projects: ProjectRecord[];
  checklists: CompanyDocumentChecklist[]; // fasi caricate per l'azienda
  users: AppUser[];
  selectedPhaseId: string;
  onSelectPhase: (phaseId: string) => void;
}

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '—');

/** Progetti di un'azienda: una riga per progetto; il clic apre la fase in corso (o l'ultima). */
export const CompanyProjectsTable: React.FC<CompanyProjectsTableProps> = ({ projects, checklists, users, selectedPhaseId, onSelectPhase }) => {
  const sorted = [...projects].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="bg-slate-100/80 text-slate-600 font-semibold border-b border-slate-200">
            <th className="py-2.5 px-3">Progetto</th>
            <th className="py-2.5 px-3">Stato</th>
            <th className="py-2.5 px-3">Fase in corso</th>
            <th className="py-2.5 px-3">Tecnico</th>
            <th className="py-2.5 px-3">Aperto il</th>
            <th className="py-2.5 px-3">Chiuso il</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {sorted.map(p => {
            const current = openPhase(p);
            const target = current || p.phases[p.phases.length - 1];
            const isSelected = p.phases.some(ph => ph.id === selectedPhaseId);
            const techIds = current ? checklists.find(c => c.id === current.id)?.assignedCollaboratorIds || [] : [];
            const techs = techIds.map(id => users.find(u => u.id === id)?.name).filter(Boolean).join(', ');
            return (
              <tr
                key={p.id}
                onClick={() => target && onSelectPhase(target.id)}
                className={`cursor-pointer transition-colors ${isSelected ? 'bg-[#F8F3EA]/70 hover:bg-[#F8F3EA]' : 'hover:bg-slate-50'}`}
              >
                <td className="py-2.5 px-3 font-bold text-slate-900">{p.title}</td>
                <td className="py-2.5 px-3">{statusLabel(p.status, p.statusNumber)}</td>
                <td className="py-2.5 px-3 text-slate-700">{current?.label || '—'}</td>
                <td className="py-2.5 px-3 text-slate-700">{techs || '—'}</td>
                <td className="py-2.5 px-3 font-mono text-slate-500">{fmtDate(p.createdAt)}</td>
                <td className="py-2.5 px-3 font-mono text-slate-500">{p.closure ? fmtDate(p.closure.at) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
