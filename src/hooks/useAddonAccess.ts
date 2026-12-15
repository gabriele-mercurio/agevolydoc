import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AddonId, AppUser } from '../types';
import { ADDON_IDS, NO_ADDONS, computeAddonAccess, resolveAddonOwner, type AddonAccessMap } from '../utils/addons';
import { fetchMyAddons } from '../firebase';

export interface AddonAccessState {
  access: AddonAccessMap;
  // scadenza (ISO) degli add-on che hanno una concessione, attiva o scaduta
  expiries: Partial<Record<AddonId, string>>;
  // false finché non si conosce il piano (collaboratori e clienti lo chiedono al server)
  loaded: boolean;
  ownerName?: string;
  refresh: () => void;
}

const expiriesOf = (owner?: Pick<AppUser, 'addons'> | null): Partial<Record<AddonId, string>> => {
  const out: Partial<Record<AddonId, string>> = {};
  for (const id of ADDON_IDS) {
    const until = owner?.addons?.[id]?.activeUntil;
    if (until) out[id] = until;
  }
  return out;
};

/**
 * Add-on a disposizione dell'utente corrente. Admin: tutti. Consulente: i propri (già nel suo profilo, che
 * l'app tiene aggiornato in tempo reale). Collaboratore e cliente: quelli del consulente titolare, che il
 * server comunica (non possono leggere il documento del consulente). I blocchi veri li applica il server.
 */
export function useAddonAccess(currentUser: AppUser | null, users: AppUser[]): AddonAccessState {
  const [remote, setRemote] = useState<{ userId: string; access: AddonAccessMap; expiries: Partial<Record<AddonId, string>> } | null>(null);
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce(n => n + 1), []);

  const role = currentUser?.role;
  const userId = currentUser?.id;
  const needsServer = role === 'collaboratore' || role === 'client';

  useEffect(() => {
    if (!userId || !needsServer) { setRemote(null); return; }
    let cancelled = false;
    const load = () => fetchMyAddons().then(res => {
      if (!cancelled && res) setRemote({ userId, access: res.access, expiries: res.expiries });
    });
    load();
    // il piano può cambiare (rinnovo, scadenza) mentre l'app è aperta
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [userId, needsServer, nonce]);

  return useMemo<AddonAccessState>(() => {
    if (!currentUser) return { access: { ...NO_ADDONS }, expiries: {}, loaded: false, refresh };
    if (currentUser.role === 'admin') {
      return { access: computeAddonAccess(currentUser), expiries: {}, loaded: true, refresh };
    }
    if (currentUser.role === 'consulente') {
      return { access: computeAddonAccess(currentUser), expiries: expiriesOf(currentUser), loaded: true, ownerName: currentUser.name, refresh };
    }
    // collaboratore / cliente
    const owner = resolveAddonOwner(currentUser, users);
    if (remote && remote.userId === currentUser.id) {
      return { access: remote.access, expiries: remote.expiries, loaded: true, ownerName: owner?.name || currentUser.parentConsultantName, refresh };
    }
    if (owner) {
      return { access: computeAddonAccess(owner), expiries: expiriesOf(owner), loaded: true, ownerName: owner.name, refresh };
    }
    return { access: { ...NO_ADDONS }, expiries: {}, loaded: false, ownerName: currentUser.parentConsultantName, refresh };
  }, [currentUser, users, remote, refresh]);
}
