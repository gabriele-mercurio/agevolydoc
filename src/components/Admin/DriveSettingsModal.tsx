import React, { useEffect, useState } from 'react';
import { HardDrive, Loader2, RefreshCw, Unplug, X } from 'lucide-react';
import { DriveStatus, disconnectDrive, getDriveConnectUrl, getDriveStatus, syncDriveAccess } from '../../firebase';

/**
 * Archivio Google Drive della società (solo admin): collega un account Google di EDI Consulting,
 * da cui EdiGest crea le cartelle delle fasi (EdiGest/<Azienda>/<Progetto>/<Fase>) condivise in
 * sola lettura con le persone coinvolte. Senza collegamento i file restano su Firebase Storage.
 */
export const DriveSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = () => getDriveStatus(true).then(setStatus).catch(err => setMessage({ ok: false, text: err?.message || 'Stato non disponibile.' }));
  useEffect(() => { load(); }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try { await fn(); } catch (err: any) { setMessage({ ok: false, text: err?.message || 'Operazione non riuscita.' }); } finally { setBusy(false); }
  };

  const connect = () => run(async () => { window.location.href = await getDriveConnectUrl(); });
  const disconnect = () => {
    if (!window.confirm('Scollegare il Google Drive? I nuovi file andranno su Firebase Storage; quelli già sul Drive restano lì ma non si potranno aprire dall\'app finché non lo ricolleghi.')) return;
    run(async () => { await disconnectDrive(); await load(); setMessage({ ok: true, text: 'Google Drive scollegato.' }); });
  };
  const resync = () => run(async () => {
    const r = await syncDriveAccess({ all: true });
    setMessage({ ok: true, text: `Condivisioni riallineate: ${r.folders ?? 0} cartelle, ${r.added ?? 0} accessi aggiunti, ${r.removed ?? 0} tolti.` });
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2"><HardDrive className="w-4 h-4 text-[#1E4A9A]" /> Archivio Google Drive</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4 text-xs text-slate-700">
          <p>
            Con il Drive collegato, i file delle fasi dei progetti si salvano in <strong>EdiGest / Azienda / Progetto / Fase</strong>.
            Ogni cartella di fase è condivisa in sola lettura con gli amministratori, i consulenti dell'azienda e l'assegnatario;
            caricamenti e sostituzioni passano sempre dall'app. I file caricati prima restano su Firebase Storage.
          </p>
          {!status ? (
            <p className="flex items-center gap-2 text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Verifica in corso…</p>
          ) : !status.configured ? (
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
              Mancano le credenziali Google sul server (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, STORAGE_TOKEN_KEY): finché non ci sono, i file restano su Firebase Storage.
            </div>
          ) : status.connected ? (
            <div className="px-3 py-2 rounded-lg bg-[#ECF4EE] border border-[#88B792] text-[#2F5637]">
              Collegato a <strong>{status.accountEmail || 'account Google'}</strong>
              {status.connectedAt && <> dal {new Date(status.connectedAt).toLocaleDateString('it-IT')}{status.connectedByName ? ` (${status.connectedByName})` : ''}</>}.
            </div>
          ) : status.revoked ? (
            <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
              L'accesso al Drive{status.accountEmail ? ` ${status.accountEmail}` : ''} è stato revocato: i caricamenti sono sospesi finché non lo ricolleghi.
            </div>
          ) : (
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">Nessun Drive collegato: i file vanno su Firebase Storage.</div>
          )}
          {message && (
            <div className={`px-3 py-2 rounded-lg border ${message.ok ? 'bg-[#ECF4EE] border-[#88B792] text-[#2F5637]' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>{message.text}</div>
          )}
        </div>
        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex flex-wrap justify-end gap-2">
          {status?.connected && (
            <>
              <button type="button" disabled={busy} onClick={resync} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-60">
                <RefreshCw className="w-3.5 h-3.5" /> Riallinea condivisioni
              </button>
              <button type="button" disabled={busy} onClick={disconnect} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-60">
                <Unplug className="w-3.5 h-3.5" /> Scollega
              </button>
            </>
          )}
          {status?.configured && !status.connected && (
            <button type="button" disabled={busy} onClick={connect} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#1E4A9A] hover:bg-[#173B7C] text-white cursor-pointer disabled:opacity-60">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {status.revoked ? 'Ricollega Google Drive' : 'Collega Google Drive'}
            </button>
          )}
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Chiudi</button>
        </div>
      </div>
    </div>
  );
};
