import React from 'react';
import { Lock, Package, LifeBuoy } from 'lucide-react';
import type { AddonId, AppUser } from '../../types';
import { ADDON_CATALOG } from '../../utils/addons';

interface AddonLockedPanelProps {
  addonId: AddonId;
  currentUser: AppUser;
  expiresAt?: string;
  ownerName?: string;
  onOpenPlan?: () => void;
  onRequestActivation?: () => void;
}

/** Schermata mostrata al posto di un modulo il cui add-on non è attivo (o è scaduto). */
export const AddonLockedPanel: React.FC<AddonLockedPanelProps> = ({ addonId, currentUser, expiresAt, ownerName, onOpenPlan, onRequestActivation }) => {
  const def = ADDON_CATALOG[addonId];
  const manages = currentUser.role === 'consulente';
  const expired = Boolean(expiresAt) && !isNaN(new Date(expiresAt as string).getTime());
  const expiredLabel = expired ? new Date(expiresAt as string).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

  return (
    <div className="max-w-2xl mx-auto mt-6 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden" data-testid="addon-locked-panel">
      <div className="px-6 py-5 bg-[#12202F] text-white flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#B8862E]/20 border border-[#B8862E]/40 flex items-center justify-center shrink-0">
          <Lock className="w-5 h-5 text-[#E7C581]" />
        </div>
        <div>
          <h2 className="text-base font-serif font-bold">{def.label}</h2>
          <p className="text-xs text-slate-300">
            {expired ? `Add-on scaduto il ${expiredLabel}` : 'Add-on non attivo'}
          </p>
        </div>
      </div>
      <div className="p-6 space-y-4">
        <p className="text-sm text-slate-700">{def.description}</p>
        <ul className="text-xs text-slate-600 list-disc pl-5 space-y-1">
          {def.features.map(f => <li key={f}>{f}</li>)}
        </ul>

        {manages ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {onOpenPlan && (
              <button type="button" onClick={onOpenPlan} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1F3A5F] hover:bg-[#12202F] text-white text-xs font-bold transition cursor-pointer">
                <Package className="w-4 h-4" />
                Il mio piano e add-on
              </button>
            )}
            {onRequestActivation && (
              <button type="button" onClick={onRequestActivation} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#B8862E] hover:bg-[#9A6F22] text-white text-xs font-bold transition cursor-pointer">
                <LifeBuoy className="w-4 h-4" />
                {expired ? 'Richiedi il rinnovo' : "Richiedi l'attivazione"}
              </button>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            Questo servizio non è attivo per lo studio{ownerName ? ` di ${ownerName}` : ''}. Chiedi al tuo consulente di attivarlo.
          </p>
        )}
      </div>
    </div>
  );
};
