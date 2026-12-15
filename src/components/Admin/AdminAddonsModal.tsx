import React, { useEffect, useState } from 'react';
import { X, Package, CalendarPlus } from 'lucide-react';
import type { AddonGrant, AddonId, AppUser } from '../../types';
import { ADDON_CATALOG, ADDON_IDS, buildGrant, isGrantActive } from '../../utils/addons';

interface AdminAddonsModalProps {
  isOpen: boolean;
  onClose: () => void;
  consultant: AppUser;
  adminId: string;
  onSave: (userId: string, addons: NonNullable<AppUser['addons']>) => void;
}

interface Row { enabled: boolean; until: string; original?: AddonGrant }

const toDateInput = (iso?: string) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');
// fine giornata locale, così "fino al 31/12" include tutto il 31
const endOfDayIso = (date: string) => new Date(`${date}T23:59:59`).toISOString();

export const AdminAddonsModal: React.FC<AdminAddonsModalProps> = ({ isOpen, onClose, consultant, adminId, onSave }) => {
  const [rows, setRows] = useState<Record<AddonId, Row>>({} as Record<AddonId, Row>);

  useEffect(() => {
    if (!isOpen) return;
    const next = {} as Record<AddonId, Row>;
    for (const id of ADDON_IDS) {
      const g = consultant.addons?.[id];
      next[id] = { enabled: Boolean(g), until: toDateInput(g?.activeUntil), original: g };
    }
    setRows(next);
  }, [isOpen, consultant]);

  if (!isOpen) return null;

  const setRow = (id: AddonId, patch: Partial<Row>) => setRows(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const activateFor12Months = (id: AddonId) => {
    const g = buildGrant({ current: rows[id]?.original, grantedBy: adminId });
    setRow(id, { enabled: true, until: toDateInput(g.activeUntil) });
  };

  const handleSave = () => {
    const out: NonNullable<AppUser['addons']> = {};
    for (const id of ADDON_IDS) {
      const r = rows[id];
      if (!r?.enabled || !r.until) continue;
      const activeUntil = endOfDayIso(r.until);
      // se la data non è cambiata si conserva la concessione originale (data di attivazione compresa)
      const unchanged = r.original && toDateInput(r.original.activeUntil) === r.until;
      out[id] = unchanged
        ? (r.original as AddonGrant)
        : { activeUntil, grantedAt: new Date().toISOString(), grantedBy: adminId, source: 'admin' };
    }
    onSave(consultant.id, out);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-4 bg-[#12202F] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Package className="w-5 h-5 text-[#B8862E]" />
            <div>
              <h3 className="text-sm font-bold">Add-on di {consultant.name}</h3>
              <p className="text-[11px] text-slate-300">Attivazione manuale con scadenza annuale. Collaboratori e clienti usano gli add-on di questo consulente.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer" aria-label="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto">
          {ADDON_IDS.map(id => {
            const r = rows[id];
            if (!r) return null;
            const def = ADDON_CATALOG[id];
            const activeNow = r.enabled && r.until ? isGrantActive({ activeUntil: endOfDayIso(r.until), grantedAt: '' }) : false;
            return (
              <div key={id} className={`p-3.5 rounded-xl border ${r.enabled ? 'border-[#3C6E47]/40 bg-emerald-50/40' : 'border-slate-200 bg-slate-50'}`}>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={r.enabled}
                    onChange={e => {
                      if (e.target.checked) activateFor12Months(id);
                      else setRow(id, { enabled: false });
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-[#12202F]">{def.label}</span>
                    <span className="block text-[11px] text-slate-500">{def.features.join(' • ')}</span>
                  </span>
                </label>
                {r.enabled && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-6">
                    <span className="text-[11px] font-semibold text-slate-600">Attivo fino al</span>
                    <input
                      type="date"
                      value={r.until}
                      onChange={e => setRow(id, { until: e.target.value })}
                      className="px-2 py-1 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => activateFor12Months(id)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1F3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      title="Imposta (o prolunga) di 12 mesi"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      +12 mesi
                    </button>
                    {!activeNow && r.until && <span className="text-[10px] font-bold text-rose-700">già scaduto</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => ADDON_IDS.forEach(activateFor12Months)}
              className="px-3 py-1.5 text-[11px] font-semibold text-[#1F3A5F] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Attiva tutti (12 mesi)
            </button>
            <button
              type="button"
              onClick={() => ADDON_IDS.forEach(id => setRow(id, { enabled: false }))}
              className="px-3 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
            >
              Disattiva tutti
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer">Annulla</button>
            <button type="button" onClick={handleSave} className="px-4 py-2 text-xs font-bold text-white bg-[#1F3A5F] hover:bg-[#12202F] rounded-xl cursor-pointer">Salva add-on</button>
          </div>
        </div>
      </div>
    </div>
  );
};
