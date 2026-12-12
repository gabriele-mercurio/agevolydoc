import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cloud, Database, Link2, Loader2, RefreshCw, Unlink, X } from 'lucide-react';
import {
  ActiveStorage,
  STORAGE_PROVIDER_LABELS,
  StorageProviderName,
  StorageStatus,
  disconnectStorage,
  getStorageStatus,
  setActiveStorage,
  startStorageConnection,
  syncStorageAccess,
} from '../../firebase';

const PROVIDERS: StorageProviderName[] = ['google_drive', 'dropbox'];

const ENV_HINT: Record<StorageProviderName, string> = {
  google_drive: 'GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, STORAGE_TOKEN_KEY',
  dropbox: 'DROPBOX_APP_KEY, DROPBOX_APP_SECRET, STORAGE_TOKEN_KEY',
};

/**
 * Archiviazione dei documenti (solo admin): sceglie dove vanno i NUOVI file caricati nei progetti.
 * Firebase Storage è sempre disponibile; Google Drive e Dropbox si collegano una volta con un
 * account della società. Una sola destinazione è attiva alla volta: i file già caricati restano
 * dove sono e si aprono finché il servizio resta collegato.
 */
export const StorageSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getStorageStatus(true));
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message || 'Stato non disponibile.' });
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusyKey(key);
    setMessage(null);
    try {
      const done = await fn();
      await refresh();
      if (done) setMessage({ ok: true, text: done });
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message || 'Operazione non riuscita.' });
    } finally {
      setBusyKey(null);
    }
  };

  const connect = async (provider: StorageProviderName) => {
    setBusyKey(`connect:${provider}`);
    setMessage(null);
    try {
      window.location.href = await startStorageConnection(provider);
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message || 'Impossibile avviare il collegamento.' });
      setBusyKey(null);
    }
  };

  const disconnect = (provider: StorageProviderName) => {
    const label = STORAGE_PROVIDER_LABELS[provider];
    if (!window.confirm(`Scollegare ${label}? I nuovi file andranno su Firebase Storage; quelli già salvati su ${label} restano lì ma non si potranno aprire dall'app finché non lo ricolleghi.`)) return;
    run(`off:${provider}`, async () => { await disconnectStorage(provider); return `${label} scollegato.`; });
  };

  const resync = () => run('resync', async () => {
    const r = await syncStorageAccess({ all: true });
    return `Condivisioni riallineate: ${r.folders ?? 0} cartelle, ${r.added ?? 0} accessi aggiunti, ${r.removed ?? 0} tolti.`;
  });

  const active: ActiveStorage = status?.activeProvider ?? 'firebase';
  const activeLabel = active === 'firebase' ? 'Firebase Storage' : STORAGE_PROVIDER_LABELS[active];
  const activeBroken = active !== 'firebase' && Boolean(status?.providers[active]?.revoked);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#1F3A5F]" /> Archiviazione file
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs text-slate-700">
          <p>
            Scegli dove vengono salvati i documenti caricati nei progetti. Nei cloud le cartelle sono
            <strong> AgevolyDoc / Azienda / Progetto / Fase</strong>; l'app vede solo le cartelle e i file che crea lei stessa
            (su Dropbox, solo la sua cartella dedicata).
          </p>

          {!status ? (
            <p className="flex items-center gap-2 text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Verifica in corso…</p>
          ) : (
            <>
              <div className={`px-3 py-2.5 rounded-lg border flex items-center gap-2 font-bold ${
                activeBroken ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-[#ECF4EE] border-[#88B792] text-[#2F5637]'
              }`}>
                {activeBroken ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                {activeBroken
                  ? `L'accesso a ${activeLabel} è stato revocato: i caricamenti sono sospesi finché non lo ricolleghi.`
                  : `I nuovi documenti vengono salvati su ${activeLabel}.`}
              </div>

              {/* Firebase Storage */}
              <div className="p-3 rounded-lg border border-slate-200 bg-white flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-slate-400" /> Firebase Storage
                  {active === 'firebase' && <span className="ml-1 px-1.5 py-0.5 rounded bg-[#ECF4EE] text-[#2F5637] text-[10px] font-bold">In uso</span>}
                </span>
                {active !== 'firebase' && (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => run('use:firebase', async () => { await setActiveStorage('firebase'); return 'Da ora i nuovi file vanno su Firebase Storage.'; })}
                    className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 text-slate-700 font-bold rounded-lg cursor-pointer"
                  >
                    Salva qui i nuovi file
                  </button>
                )}
              </div>

              {/* Cloud collegabili */}
              {PROVIDERS.map(id => {
                const p = status.providers[id];
                const label = STORAGE_PROVIDER_LABELS[id];
                const isActive = active === id;
                return (
                  <div key={id} className="p-3 rounded-lg border border-slate-200 bg-white space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Cloud className="w-3.5 h-3.5 text-slate-400" /> {label}
                        {isActive && <span className="ml-1 px-1.5 py-0.5 rounded bg-[#ECF4EE] text-[#2F5637] text-[10px] font-bold">In uso</span>}
                      </span>
                      {!p.configured && <span className="text-[11px] text-amber-700">Non configurato sul server</span>}
                    </div>
                    {!p.configured && (
                      <p className="text-[11px] text-slate-500">Mancano sul server: {ENV_HINT[id]}.</p>
                    )}
                    {p.connected && (
                      <p className="text-slate-600">
                        Collegato a <strong>{p.accountEmail || label}</strong>
                        {p.connectedAt && <> dal {new Date(p.connectedAt).toLocaleDateString('it-IT')}{p.connectedByName ? ` (${p.connectedByName})` : ''}</>}.
                      </p>
                    )}
                    {p.revoked && (
                      <p className="text-rose-700">L'accesso è stato revocato: ricollega l'account per tornare a salvarvi i documenti.</p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {!p.connected && (
                        <button
                          type="button"
                          disabled={!p.configured || busyKey !== null}
                          onClick={() => connect(id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1F3A5F] hover:bg-[#12202F] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg cursor-pointer"
                        >
                          {busyKey === `connect:${id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                          {p.revoked ? `Ricollega ${label}` : `Collega ${label}`}
                        </button>
                      )}
                      {p.connected && !isActive && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => run(`use:${id}`, async () => { await setActiveStorage(id); return `Da ora i nuovi file vanno su ${label}.`; })}
                          className="px-3 py-1.5 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
                        >
                          Salva qui i nuovi file
                        </button>
                      )}
                      {id === 'google_drive' && p.connected && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={resync}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 text-slate-700 font-bold rounded-lg cursor-pointer"
                        >
                          {busyKey === 'resync' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Riallinea condivisioni
                        </button>
                      )}
                      {(p.connected || p.revoked) && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => disconnect(id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-50 border border-rose-200 disabled:opacity-50 text-rose-700 font-bold rounded-lg cursor-pointer"
                        >
                          <Unlink className="w-3.5 h-3.5" /> Scollega
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <ul className="list-disc pl-4 text-[11px] text-slate-500 space-y-1">
                <li>La scelta vale per i file caricati da ora in poi; quelli già salvati restano dove sono e si aprono finché il servizio resta collegato.</li>
                <li>Su Google Drive ogni cartella di fase è condivisa in sola lettura con amministratori, consulenti dell'azienda e assegnatario. Su Dropbox i file si aprono solo dall'app.</li>
                <li>Eliminando o sostituendo un documento nell'app, il file nel cloud non viene cancellato.</li>
                <li>Se sposti o elimini un file direttamente nel cloud, l'app non potrà più aprirlo.</li>
              </ul>
            </>
          )}

          {message && (
            <div className={`px-3 py-2 rounded-lg border ${message.ok ? 'bg-[#ECF4EE] border-[#88B792] text-[#2F5637]' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
              {message.text}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Chiudi</button>
        </div>
      </div>
    </div>
  );
};
