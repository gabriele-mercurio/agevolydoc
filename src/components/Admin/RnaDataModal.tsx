import React, { useEffect, useRef, useState } from 'react';
import { Database, Loader2, RefreshCw, X } from 'lucide-react';
import { auth } from '../../firebase';

interface RnaStatus {
  coverage: {
    complete: boolean;
    missing: string[];
    months: Array<{ month: string; published: boolean; aids: number; beneficiaries: number; keptSince?: string }>;
    lastImportAt?: string;
  };
  job: { running: boolean; startedAt?: string; finishedAt?: string; log: string[]; error?: string };
}

const monthLabel = (m: string) => m.replace('_', '/');

async function rnaApi<T>(path: string, body?: unknown): Promise<T> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Sessione scaduta: accedi di nuovo per continuare.');
  const res = await fetch(path, body === undefined
    ? { headers: { Authorization: `Bearer ${idToken}` } }
    : { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(data?.error || `Operazione non riuscita (HTTP ${res.status}).`);
  return data as T;
}

/**
 * Dati RNA per il calcolo De Minimis (solo admin): copertura dell'indice costruito dagli Open Data
 * del Registro Nazionale Aiuti e aggiornamento manuale (quello automatico è settimanale).
 */
export const RnaDataModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [status, setStatus] = useState<RnaStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);

  const load = async () => {
    try {
      const s = await rnaApi<RnaStatus>('/api/rna/status');
      setStatus(s);
      setError(null);
      if (timer.current) window.clearTimeout(timer.current);
      if (s.job.running) timer.current = window.setTimeout(load, 5000);
    } catch (e: any) {
      setError(e?.message || 'Stato non disponibile.');
    }
  };
  useEffect(() => { load(); return () => { if (timer.current) window.clearTimeout(timer.current); }; }, []);

  const start = async (force: boolean) => {
    setBusy(true);
    try {
      await rnaApi('/api/rna/update', { force });
      await load();
    } catch (e: any) {
      setError(e?.message || 'Aggiornamento non avviato.');
    } finally {
      setBusy(false);
    }
  };

  const c = status?.coverage;
  const job = status?.job;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2"><Database className="w-4 h-4 text-[#1F3A5F]" /> Dati RNA (De Minimis)</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4 text-xs text-slate-700 overflow-y-auto">
          <p>
            Gli aiuti de minimis vengono dagli <strong>Open Data del Registro Nazionale Aiuti</strong> (Incentivi Italia, un file per mese,
            aggiornati ogni settimana). EdiGest ne ricava un indice su Firebase Storage e lo aggiorna da solo ogni settimana, solo se
            i file sono cambiati. Finché mancano mesi degli ultimi tre anni, il calcolo De Minimis si ferma con un errore invece di
            mostrare dati incompleti.
          </p>
          {error && <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{error}</div>}
          {!status ? (
            !error && <p className="flex items-center gap-2 text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Verifica in corso…</p>
          ) : (
            <>
              {c?.complete ? (
                <div className="px-3 py-2 rounded-lg bg-[#ECF4EE] border border-[#88B792] text-[#2F5637]">
                  Copertura completa: {c.months.filter(m => m.published).length} mesi (dal {monthLabel(c.months.filter(m => m.published).slice(-1)[0]?.month || '')} al {monthLabel(c.months.filter(m => m.published)[0]?.month || '')}), {c.months.reduce((s, m) => s + m.aids, 0).toLocaleString('it-IT')} aiuti de minimis
                  {c.lastImportAt && <>, ultimo aggiornamento il {new Date(c.lastImportAt).toLocaleString('it-IT')}</>}.
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                  Mancano {c?.missing.length} mesi: {c?.missing.map(monthLabel).join(', ')}. Il calcolo De Minimis non è disponibile finché non vengono importati.
                </div>
              )}
              {(c?.months || []).some(m => m.keptSince) && (
                <p className="text-slate-600">
                  Non più pubblicati dal registro: {c!.months.filter(m => m.keptSince).map(m => monthLabel(m.month)).join(', ')}. Restano gli aiuti già importati in precedenza.
                </p>
              )}
              {job?.running ? (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-2 font-semibold text-[#1F3A5F]"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Aggiornamento in corso (avviato alle {job.startedAt ? new Date(job.startedAt).toLocaleTimeString('it-IT') : ''})…</p>
                </div>
              ) : job?.finishedAt ? (
                <p className="text-slate-500">Ultimo aggiornamento manuale o automatico terminato alle {new Date(job.finishedAt).toLocaleString('it-IT')}{job.error ? ` con errore: ${job.error}` : '.'}</p>
              ) : null}
              {job && job.log.length > 0 && (
                <pre className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-[10px] leading-relaxed max-h-40 overflow-y-auto whitespace-pre-wrap">{job.log.slice(-30).join('\n')}</pre>
              )}
            </>
          )}
        </div>
        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy || !status || status.job.running} onClick={() => start(false)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-60" title="Ricostruisce l'indice solo se qualche file Open Data è cambiato">
            <RefreshCw className="w-3.5 h-3.5" /> Aggiorna ora
          </button>
          <button type="button" disabled={busy || !status || status.job.running} onClick={() => { if (window.confirm('Ricostruire l\'indice anche se i file Open Data non sono cambiati? Richiede qualche minuto.')) start(true); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-60">
            Ricostruisci
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Chiudi</button>
        </div>
      </div>
    </div>
  );
};
