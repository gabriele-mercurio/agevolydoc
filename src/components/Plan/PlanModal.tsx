import React from 'react';
import { X, Package, CheckCircle2, Lock, Clock, LifeBuoy } from 'lucide-react';
import type { AppUser } from '../../types';
import { ADDON_CATALOG, ADDON_IDS, BASE_FEATURES, type AddonAccessMap } from '../../utils/addons';
import type { AddonId } from '../../types';

interface PlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AppUser;
  access: AddonAccessMap;
  expiries: Partial<Record<AddonId, string>>;
  ownerName?: string;
  onRequestActivation?: () => void;
}

const formatDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const daysLeft = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : Math.ceil((d.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
};

export const PlanModal: React.FC<PlanModalProps> = ({ isOpen, onClose, currentUser, access, expiries, ownerName, onRequestActivation }) => {
  if (!isOpen) return null;
  const isAdmin = currentUser.role === 'admin';
  const manages = currentUser.role === 'consulente';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-4 bg-[#12202F] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Package className="w-5 h-5 text-[#B8862E]" />
            <div>
              <h3 className="text-sm font-bold">Il mio piano</h3>
              <p className="text-[11px] text-slate-300">
                {isAdmin
                  ? 'Come amministratore hai accesso a tutti gli add-on.'
                  : manages
                  ? 'Versione base gratuita + add-on a canone annuale.'
                  : `Il piano è gestito dal tuo consulente${ownerName ? ` (${ownerName})` : ''}.`}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer" aria-label="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Versione base — gratuita, sempre inclusa
            </div>
            <p className="text-[11px] text-emerald-800 mt-1">{BASE_FEATURES.join(' • ')}</p>
          </div>

          {ADDON_IDS.map(id => {
            const def = ADDON_CATALOG[id];
            const active = access[id];
            const until = expiries[id];
            const left = daysLeft(until);
            const expired = !active && Boolean(until);
            const soon = active && !isAdmin && left !== null && left <= 30;
            return (
              <div key={id} className={`p-3.5 rounded-xl border ${active ? 'bg-white border-[#3C6E47]/40' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#12202F]">
                      {active ? <CheckCircle2 className="w-4 h-4 text-[#3C6E47] shrink-0" /> : <Lock className="w-4 h-4 text-slate-400 shrink-0" />}
                      {def.label}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">{def.description}</p>
                    <ul className="text-[11px] text-slate-500 mt-1.5 list-disc pl-4 space-y-0.5">
                      {def.features.map(f => <li key={f}>{f}</li>)}
                    </ul>
                  </div>
                  <div className="shrink-0 text-right">
                    {active ? (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        {isAdmin ? 'Sempre attivo' : 'Attivo'}
                      </span>
                    ) : (
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${expired ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                        {expired ? 'Scaduto' : 'Non attivo'}
                      </span>
                    )}
                    {until && !isAdmin && (
                      <div className={`mt-1 text-[10px] flex items-center gap-1 justify-end ${soon ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>
                        <Clock className="w-3 h-3" />
                        {active ? `fino al ${formatDate(until)}` : `scaduto il ${formatDate(until)}`}
                        {soon && left !== null && ` (${left} gg)`}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {manages && onRequestActivation && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => { onClose(); onRequestActivation(); }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1F3A5F] hover:bg-[#12202F] text-white text-xs font-bold transition cursor-pointer"
              >
                <LifeBuoy className="w-4 h-4" />
                Richiedi attivazione o rinnovo di un add-on
              </button>
              <p className="text-[11px] text-slate-500 mt-1.5">Gli add-on si attivano per 12 mesi dalla richiesta. Ti risponderemo con le condizioni.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
