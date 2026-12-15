import React, { useCallback, useEffect, useState } from 'react';
import { X, Cloud, CheckCircle2, AlertTriangle, Loader2, Link2, Unlink, Server } from 'lucide-react';
import {
  CloudProviderName,
  StorageConnectionStatus,
  getStorageConnection,
  startStorageConnection,
  setStorageMode,
  disconnectStorage,
} from '../../firebase';

interface StorageSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PROVIDERS: { id: CloudProviderName; label: string }[] = [
  { id: 'google_drive', label: 'Google Drive' },
  { id: 'dropbox', label: 'Dropbox' },
];

export const StorageSettingsModal: React.FC<StorageSettingsModalProps> = ({ isOpen, onClose }) => {
  const [status, setStatus] = useState<StorageConnectionStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setStatus(await getStorageConnection());
    } catch (e: any) {
      setError(e?.message || 'Impossibile leggere lo stato del collegamento.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) refresh();
  }, [isOpen, refresh]);

  if (!isOpen) return null;

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusyKey(key);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e: any) {
      setError(e?.message || 'Operazione non riuscita.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConnect = async (provider: CloudProviderName) => {
    setBusyKey(`connect:${provider}`);
    setError(null);
    try {
      window.location.href = await startStorageConnection(provider);
    } catch (e: any) {
      setError(e?.message || 'Impossibile avviare il collegamento.');
      setBusyKey(null);
    }
  };

  const activeLabel = PROVIDERS.find(p => p.id === status?.activeProvider)?.label;
  const usingCloud = Boolean(status && status.mode === 'cloud' && status.activeProvider && status.providers[status.activeProvider]?.connected);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 flex items-center justify-center p-3">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg"><Cloud className="w-4 h-4" /></div>
            <h3 className="text-sm font-bold text-slate-900">Archiviazione documenti</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200 cursor-pointer" title="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          <p className="text-slate-600">
            Scegli dove vengono salvati i documenti caricati dai tuoi clienti nelle check-list documentali. Per
            impostazione predefinita restano su Agevoly; puoi invece farli salvare direttamente nel tuo cloud.
          </p>

          {isLoading && !status ? (
            <div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Caricamento...</div>
          ) : status && (
            <>
              <div className={`p-3 rounded-lg border ${usingCloud ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center gap-2 font-bold text-slate-800">
                  {usingCloud ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Server className="w-4 h-4 text-slate-500" />}
                  {usingCloud ? `I nuovi documenti vengono salvati su ${activeLabel}` : 'I nuovi documenti vengono salvati su Agevoly'}
                </div>
                {usingCloud && (
                  <button type="button" disabled={busyKey !== null} onClick={() => run('agevoly', () => setStorageMode('agevoly'))}
                    className="mt-2 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 text-slate-700 font-bold rounded-lg cursor-pointer">
                    Torna a salvare su Agevoly
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {PROVIDERS.map(({ id, label }) => {
                  const p = status.providers[id];
                  const isActive = usingCloud && status.activeProvider === id;
                  return (
                    <div key={id} className="p-3 rounded-lg border border-slate-200 bg-white">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 flex items-center gap-1.5">
                          <Cloud className="w-3.5 h-3.5 text-slate-400" /> {label}
                          {isActive && <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">In uso</span>}
                        </span>
                        {!p.configured && <span className="text-[11px] text-amber-700">Non ancora attivo su questo ambiente</span>}
                      </div>
                      {p.connected && (
                        <p className="mt-1 text-slate-600">Account collegato: <strong>{p.accountEmail || label}</strong></p>
                      )}
                      {p.revoked && (
                        <p className="mt-1 text-amber-700">L'accesso è stato revocato: ricollega l'account per tornare a salvarvi i documenti.</p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {!p.connected && (
                          <button type="button" disabled={!p.configured || busyKey !== null} onClick={() => handleConnect(id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1F3A5F] hover:bg-[#12202F] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg cursor-pointer">
                            {busyKey === `connect:${id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                            {p.revoked ? `Ricollega ${label}` : `Collega ${label}`}
                          </button>
                        )}
                        {p.connected && !isActive && (
                          <button type="button" disabled={busyKey !== null} onClick={() => run(`use:${id}`, () => setStorageMode('cloud', id))}
                            className="px-3 py-1.5 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer">
                            Salva i nuovi documenti su {label}
                          </button>
                        )}
                        {(p.connected || p.revoked) && (
                          <button type="button" disabled={busyKey !== null} onClick={() => run(`off:${id}`, () => disconnectStorage(id))}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-50 border border-rose-200 disabled:opacity-50 text-rose-700 font-bold rounded-lg cursor-pointer">
                            <Unlink className="w-3.5 h-3.5" /> Scollega
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <ul className="list-disc pl-4 text-[11px] text-slate-500 space-y-1">
                <li>Agevoly vede e gestisce solo i file e le cartelle che crea lei stessa (su Dropbox, solo la sua cartella dedicata), mai il resto del tuo cloud.</li>
                <li>La modifica vale per i documenti caricati da ora in poi; quelli già salvati restano dove sono e restano apribili finché il servizio su cui sono salvati resta collegato.</li>
                <li>Se elimini o sostituisci un documento in Agevoly, il file viene spostato anche nel cestino del tuo cloud (recuperabile da lì).</li>
                <li>Se sposti o elimini un file direttamente nel tuo cloud, Agevoly non potrà più aprirlo.</li>
                <li>Se scolleghi il servizio in uso o revochi l'accesso, i clienti non potranno caricare nuovi documenti finché non lo ricolleghi o non torni a salvare su Agevoly.</li>
              </ul>
            </>
          )}

          {error && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /><span className="font-medium">{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
