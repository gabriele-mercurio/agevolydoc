import React, { useEffect, useMemo, useState } from 'react';
import { Coins, FileText, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { AppUser, CompanyDocumentChecklist, CompensationPlan, CompensationShares, CompensationStatement, ContractRecord, ProjectRecord, StatementItem } from '../../types';
import {
  createStatementDraft, deleteCompensationPlan, deleteStatementDraft, issueStatement, markStatementPaid, saveCompensationPlan, saveStatementDraftCredits,
  subscribeToChecklists, subscribeToCompensationPlans, subscribeToContracts, subscribeToProjects, subscribeToStatements,
} from '../../firebase';
import {
  CompensationCredit, computeCompensation, CREDIT_ROLE_LABELS, DEFAULT_PLAN, ORGANIZATION_ID, ORGANIZATION_NAME, pctLabel, planFor, round2, validateShares,
} from '../../utils/compensation';

const SHARE_FIELDS: Array<{ key: keyof CompensationShares; label: string }> = [
  { key: 'organization', label: 'Organizzazione' },
  { key: 'sales', label: 'Commerciale' },
  { key: 'technician', label: 'Tecnico' },
  { key: 'applicationTechnician', label: 'Tecnico della domanda' },
];
type SharesDraft = Record<keyof CompensationShares, string>;
// Arrotondate a due decimali; la differenza da 100 (es. i terzi: 33,33 × 3) va all'organizzazione.
const toDraft = (s: CompensationShares): SharesDraft => {
  const [sales, technician, applicationTechnician] = [s.sales, s.technician, s.applicationTechnician].map(round2);
  const organization = round2(100 - sales - technician - applicationTechnician);
  const txt = (v: number) => String(v).replace('.', ',');
  return { organization: txt(organization), sales: txt(sales), technician: txt(technician), applicationTechnician: txt(applicationTechnician) };
};
const fromDraft = (d: SharesDraft): CompensationShares => {
  const n = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(',', '.')));
  return { organization: n(d.organization), sales: n(d.sales), technician: n(d.technician), applicationTechnician: n(d.applicationTechnician) };
};
const todayIso = () => new Date().toISOString().slice(0, 10);

interface CompensationPageProps {
  currentUser: AppUser;
  users: AppUser[];
}

const eur = (v?: number) => (typeof v === 'number' ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '—');
const itDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '—');
const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));

export const STATEMENT_STATUS_LABELS: Record<CompensationStatement['status'], string> = { bozza: 'Bozza', emesso: 'Emesso', pagato: 'Pagato' };
export const STATEMENT_STATUS_STYLE: Record<CompensationStatement['status'], string> = {
  bozza: 'bg-amber-50 text-amber-800 border-amber-300',
  emesso: 'bg-[#EBF1F8] text-[#1F3A5F] border-[#A6BFDC]',
  pagato: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]',
};

const toItem = (c: CompensationCredit): StatementItem => ({
  creditId: c.id, at: c.at, description: c.description, contractNumber: c.contractNumber, companyName: c.companyName,
  ...(c.projectTitle ? { projectTitle: c.projectTitle } : {}), amount: c.amount,
});

/**
 * Compensi (solo admin): tutti i compensi maturati su contratti e progetti, a chi vanno, riepilogo
 * per contratto ed estratti conto per utente (bozza → emesso, visibile all'utente → pagato).
 */
export const CompensationPage: React.FC<CompensationPageProps> = ({ currentUser, users }) => {
  const [contracts, setContracts] = useState<ContractRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [phases, setPhases] = useState<CompanyDocumentChecklist[]>([]);
  const [statements, setStatements] = useState<CompensationStatement[]>([]);
  const [plans, setPlans] = useState<CompensationPlan[]>([]);
  const [planForm, setPlanForm] = useState<{ validFrom: string; fixed: SharesDraft; variable: SharesDraft } | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [beneficiary, setBeneficiary] = useState('');
  const [search, setSearch] = useState('');
  const [openStatementId, setOpenStatementId] = useState<string | null>(null);
  const [newFor, setNewFor] = useState<string | null>(null); // utente del nuovo estratto
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stops = [
      subscribeToContracts(setContracts, currentUser),
      subscribeToProjects(setProjects, currentUser),
      subscribeToChecklists(setPhases, currentUser),
      subscribeToStatements(setStatements, currentUser),
      subscribeToCompensationPlans(setPlans, currentUser),
    ];
    return () => stops.forEach(s => s());
  }, [currentUser]);

  const { credits, summaries } = useMemo(() => {
    const byId = new Map(phases.map(c => [c.id, c]));
    return computeCompensation({
      contracts, projects: projects.filter(p => !(p as any)._deleted), users, plans,
      phaseAssignee: id => byId.get(id)?.assignedCollaboratorIds?.[0],
    });
  }, [contracts, projects, phases, users, plans]);

  const openPlanForm = () => {
    const current = planFor(plans, new Date().toISOString());
    setPlanForm({ validFrom: todayIso(), fixed: toDraft(current.fixed), variable: toDraft(current.variable) });
    setPlanError(null);
  };
  const savePlan = async () => {
    if (!planForm) return;
    const fixed = fromDraft(planForm.fixed);
    const variable = fromDraft(planForm.variable);
    const err = !/^\d{4}-\d{2}-\d{2}$/.test(planForm.validFrom) ? 'Indica la data da cui vale il piano.'
      : plans.some(p => p.validFrom === planForm.validFrom) ? 'Esiste già un piano che parte da questa data: eliminalo prima.'
      : validateShares(fixed, 'Compenso fisso') || validateShares(variable, 'Compenso variabile');
    if (err) { setPlanError(err); return; }
    setBusy(true);
    try {
      await saveCompensationPlan({
        id: 'piano_' + planForm.validFrom, validFrom: planForm.validFrom, fixed, variable,
        createdAt: new Date().toISOString(), createdById: currentUser.id, createdByName: currentUser.name || currentUser.email,
      });
      setPlanForm(null);
    } catch (e: any) {
      setPlanError(e?.message || 'Salvataggio non riuscito.');
    } finally {
      setBusy(false);
    }
  };
  const sharesCells = (s: CompensationShares) => SHARE_FIELDS.map(f => <td key={f.key} className="py-1.5 px-2 text-right font-mono">{pctLabel(s[f.key])}</td>);
  const creditById = useMemo(() => new Map(credits.map(c => [c.id, c])), [credits]);

  // In quale estratto è ogni compenso.
  const statementOf = useMemo(() => {
    const map = new Map<string, CompensationStatement>();
    statements.forEach(s => s.creditIds.forEach(id => map.set(id, s)));
    return map;
  }, [statements]);

  const nameOf = (id?: string) => (id === ORGANIZATION_ID ? ORGANIZATION_NAME : users.find(u => u.id === id)?.name || users.find(u => u.id === id)?.email || 'Utente eliminato');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e: any) { setError(e?.message || 'Operazione non riuscita.'); } finally { setBusy(false); }
  };

  // Riepilogo per beneficiario
  const beneficiaries = useMemo(() => {
    const ids = Array.from(new Set(credits.map(c => c.beneficiaryId)));
    return ids.map(id => {
      const mine = credits.filter(c => c.beneficiaryId === id);
      const inStatus = (st: CompensationStatement['status']) => sum(mine.filter(c => statementOf.get(c.id)?.status === st).map(c => c.amount));
      return {
        id, name: nameOf(id), total: sum(mine.map(c => c.amount)),
        draft: inStatus('bozza'), issued: inStatus('emesso'), paid: inStatus('pagato'),
        free: sum(mine.filter(c => !statementOf.get(c.id)).map(c => c.amount)),
      };
    }).sort((a, b) => (a.id === ORGANIZATION_ID ? -1 : b.id === ORGANIZATION_ID ? 1 : a.name.localeCompare(b.name, 'it')));
  }, [credits, statementOf, users]);

  const q = search.trim().toLowerCase();
  const visibleCredits = credits.filter(c =>
    (!beneficiary || c.beneficiaryId === beneficiary) &&
    (!q || [c.contractNumber, c.companyName, c.projectTitle || '', c.description, nameOf(c.beneficiaryId)].some(t => t.toLowerCase().includes(q))));

  const freeCreditsOf = (userId: string) => credits.filter(c => c.beneficiaryId === userId && !statementOf.get(c.id));
  const usersWithFree = Array.from(new Set(credits.filter(c => c.beneficiaryId !== ORGANIZATION_ID && !statementOf.get(c.id)).map(c => c.beneficiaryId)));

  const th = 'text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 py-1.5 px-2';
  const td = 'py-1.5 px-2 align-top';
  const card = 'bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3';

  // ------------------------------------------------------------------ estratto aperto
  const openStatement = statements.find(s => s.id === openStatementId);
  const statementDetail = (s: CompensationStatement) => {
    const isDraft = s.status === 'bozza';
    const rows: Array<StatementItem & { missing?: boolean; changed?: boolean }> = isDraft
      ? s.creditIds.map(id => {
          const c = creditById.get(id);
          return c ? toItem(c) : { creditId: id, at: '', description: 'Compenso non più maturato (passo indietro sul progetto?)', contractNumber: '—', companyName: '', amount: 0, missing: true };
        })
      : (s.items || []).map(i => ({ ...i, changed: creditById.get(i.creditId)?.amount !== i.amount }));
    const total = isDraft ? sum(rows.map(r => r.amount)) : s.total;
    const addable = isDraft ? freeCreditsOf(s.userId) : [];
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-sm">Estratto conto {s.number || '(bozza)'} · {s.userName}</h3>
              <p className="text-[11px] text-slate-500">
                <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATEMENT_STATUS_STYLE[s.status]}`}>{STATEMENT_STATUS_LABELS[s.status]}</span>
                {s.issuedAt && <> · emesso il {itDate(s.issuedAt)}</>}{s.paidAt && <> · pagato il {itDate(s.paidAt)}</>}
              </p>
            </div>
            <button type="button" onClick={() => setOpenStatementId(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi"><X className="w-4 h-4" /></button>
          </div>
          <div className="p-5 space-y-4 overflow-y-auto text-xs">
            <table className="w-full">
              <thead><tr className="border-b border-slate-200"><th className={th}>Data</th><th className={th}>Contratto</th><th className={th}>Voce</th><th className={`${th} text-right`}>Importo</th>{isDraft && <th className={th} />}</tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-slate-400">Nessun compenso.</td></tr>}
                {rows.map(r => (
                  <tr key={r.creditId} className="border-b border-slate-100">
                    <td className={`${td} font-mono whitespace-nowrap`}>{itDate(r.at)}</td>
                    <td className={td}>{r.contractNumber}<div className="text-[10px] text-slate-500">{r.companyName}{r.projectTitle ? ` · ${r.projectTitle}` : ''}</div></td>
                    <td className={`${td} ${r.missing ? 'text-amber-700 font-semibold' : ''}`}>
                      {r.description}
                      {r.changed && <div className="text-[10px] text-amber-700">Oggi il compenso vale {eur(creditById.get(r.creditId)?.amount)} (l'estratto resta com'è stato emesso)</div>}
                    </td>
                    <td className={`${td} text-right font-mono`}>{eur(r.amount)}</td>
                    {isDraft && (
                      <td className={`${td} text-right`}>
                        <button type="button" disabled={busy} onClick={() => run(() => saveStatementDraftCredits(s.id, s.creditIds.filter(id => id !== r.creditId)))} className="text-slate-400 hover:text-rose-600 cursor-pointer" title="Togli dall'estratto"><X className="w-3.5 h-3.5" /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3} className={`${td} text-right font-bold`}>Totale</td><td className={`${td} text-right font-mono font-bold`}>{eur(total)}</td>{isDraft && <td />}</tr></tfoot>
            </table>

            {isDraft && addable.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Altri compensi di {s.userName} non ancora in un estratto</p>
                {addable.map(c => (
                  <div key={c.id} className="flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-2.5 py-1.5">
                    <span className="min-w-0"><span className="font-mono text-slate-500">{itDate(c.at)}</span> · {c.contractNumber} · {c.description}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="font-mono">{eur(c.amount)}</span>
                      <button type="button" disabled={busy} onClick={() => run(() => saveStatementDraftCredits(s.id, [...s.creditIds, c.id]))} className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#1F3A5F] hover:underline cursor-pointer"><Plus className="w-3 h-3" /> Aggiungi</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {error && <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{error}</div>}
          </div>
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex flex-wrap justify-end gap-2">
            {isDraft && (
              <>
                <button type="button" disabled={busy} onClick={() => { if (window.confirm('Eliminare la bozza? I compensi tornano disponibili.')) run(async () => { await deleteStatementDraft(s.id); setOpenStatementId(null); }); }} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> Elimina bozza</button>
                <button
                  type="button"
                  disabled={busy || rows.some(r => r.missing) || rows.length === 0}
                  title={rows.some(r => r.missing) ? 'Togli prima i compensi non più maturati' : undefined}
                  onClick={() => { if (window.confirm(`Emettere l'estratto conto di ${s.userName} per ${eur(total)}? Diventa visibile all'utente e non si modifica più.`)) run(() => issueStatement(s.id, rows.map(({ missing, changed, ...i }) => i))); }}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-50 cursor-pointer"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Emetti
                </button>
              </>
            )}
            {s.status === 'emesso' && (
              <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Segnare pagato l'estratto ${s.number}?`)) run(() => markStatementPaid(s.id)); }} className="px-4 py-2 rounded-lg text-xs font-bold bg-[#3C6E47] hover:bg-[#2F5637] text-white cursor-pointer">Segna pagato</button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-serif font-bold text-[#12202F] flex items-center gap-2">
        <Coins className="w-5 h-5 text-[#1F3A5F]" /> Compensi
      </h2>

      {/* Piani dei compensi */}
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Piani dei compensi</p>
          <button type="button" onClick={openPlanForm} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Nuovo piano
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr><th className={th} /><th colSpan={4} className={`${th} text-center border-b border-slate-200`}>Compenso fisso (Modulo 1)</th><th colSpan={4} className={`${th} text-center border-b border-slate-200`}>Compenso variabile (Moduli 2-3)</th><th className={th} /></tr>
              <tr className="border-b border-slate-200">
                <th className={th}>Valido dal</th>
                {[...SHARE_FIELDS, ...SHARE_FIELDS].map((f, i) => <th key={i} className={`${th} text-right`}>{f.label}</th>)}
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-100">
                <td className={`${td} text-slate-500`}>Piano iniziale</td>
                {sharesCells(DEFAULT_PLAN.fixed)}{sharesCells(DEFAULT_PLAN.variable)}<td />
              </tr>
              {plans.map(p => (
                <tr key={p.id} className="border-b border-slate-100">
                  <td className={`${td} font-mono`} title={`Creato da ${p.createdByName} il ${itDate(p.createdAt)}`}>{itDate(`${p.validFrom}T12:00:00`)}</td>
                  {sharesCells(p.fixed)}{sharesCells(p.variable)}
                  <td className={`${td} text-right`}>
                    <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Eliminare il piano valido dal ${itDate(`${p.validFrom}T12:00:00`)}? I compensi maturati da quella data si ricalcolano con il piano precedente (tranne quelli già negli estratti conto emessi).`)) run(() => deleteCompensationPlan(p.id)); }} className="text-slate-400 hover:text-rose-600 cursor-pointer" title="Elimina il piano"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500">Ogni quota usa il piano valido nel giorno in cui matura.</p>
      </div>

      {/* Riepilogo per beneficiario */}
      <div className={card}>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Per beneficiario</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-slate-200"><th className={th}>Beneficiario</th><th className={`${th} text-right`}>Maturato</th><th className={`${th} text-right`}>Da assegnare</th><th className={`${th} text-right`}>In bozza</th><th className={`${th} text-right`}>Emesso</th><th className={`${th} text-right`}>Pagato</th></tr></thead>
            <tbody>
              {beneficiaries.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-slate-400">Nessun compenso maturato.</td></tr>}
              {beneficiaries.map(b => (
                <tr key={b.id} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => setBeneficiary(b.id === beneficiary ? '' : b.id)}>
                  <td className={`${td} font-semibold ${b.id === beneficiary ? 'text-[#1F3A5F]' : 'text-slate-800'}`}>{b.name}</td>
                  <td className={`${td} text-right font-mono`}>{eur(b.total)}</td>
                  <td className={`${td} text-right font-mono`}>{b.id === ORGANIZATION_ID ? '—' : eur(b.free)}</td>
                  <td className={`${td} text-right font-mono`}>{b.id === ORGANIZATION_ID ? '—' : eur(b.draft)}</td>
                  <td className={`${td} text-right font-mono`}>{b.id === ORGANIZATION_ID ? '—' : eur(b.issued)}</td>
                  <td className={`${td} text-right font-mono`}>{b.id === ORGANIZATION_ID ? '—' : eur(b.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Estratti conto */}
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" /> Estratti conto</p>
          <button type="button" disabled={usersWithFree.length === 0} onClick={() => { setNewFor(usersWithFree[0] || null); setPicked(freeCreditsOf(usersWithFree[0] || '').map(c => c.id)); setError(null); }} title={usersWithFree.length === 0 ? 'Nessun compenso da assegnare' : undefined} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white disabled:opacity-50 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Nuovo estratto conto
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-slate-200"><th className={th}>Numero</th><th className={th}>Utente</th><th className={th}>Stato</th><th className={th}>Data</th><th className={`${th} text-right`}>Totale</th></tr></thead>
            <tbody>
              {statements.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-slate-400">Nessun estratto conto.</td></tr>}
              {statements.map(s => (
                <tr key={s.id} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => { setOpenStatementId(s.id); setError(null); }}>
                  <td className={`${td} font-mono`}>{s.number || '—'}</td>
                  <td className={td}>{s.userName}</td>
                  <td className={td}><span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATEMENT_STATUS_STYLE[s.status]}`}>{STATEMENT_STATUS_LABELS[s.status]}</span></td>
                  <td className={`${td} font-mono`}>{itDate(s.paidAt || s.issuedAt || s.createdAt)}</td>
                  <td className={`${td} text-right font-mono`}>{eur(s.status === 'bozza' ? sum(s.creditIds.map(id => creditById.get(id)?.amount || 0)) : s.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compensi */}
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Compensi maturati</p>
          <div className="flex flex-wrap gap-2">
            <select value={beneficiary} onChange={e => setBeneficiary(e.target.value)} className="px-2 py-1.5 text-xs border border-[#D6DCD4] rounded-lg bg-white cursor-pointer">
              <option value="">Tutti i beneficiari</option>
              {beneficiaries.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <label className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca" className="pl-8 pr-2.5 py-1.5 text-xs border border-[#D6DCD4] rounded-lg bg-white w-44" />
            </label>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-slate-200"><th className={th}>Data</th><th className={th}>Beneficiario</th><th className={th}>Contratto</th><th className={th}>Voce</th><th className={`${th} text-right`}>Importo</th><th className={th}>Estratto</th></tr></thead>
            <tbody>
              {visibleCredits.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-slate-400">Nessun compenso.</td></tr>}
              {visibleCredits.map(c => {
                const st = statementOf.get(c.id);
                return (
                  <tr key={c.id} className="border-b border-slate-100">
                    <td className={`${td} font-mono whitespace-nowrap`}>{itDate(c.at)}</td>
                    <td className={td}>
                      <span className="font-semibold text-slate-800">{nameOf(c.beneficiaryId)}</span>
                      {c.redirect && (
                        <div className="text-[10px] text-slate-500">
                          quota {CREDIT_ROLE_LABELS[c.role]}{c.intendedUserId ? ` di ${nameOf(c.intendedUserId)}` : ''}: {c.redirect === 'dipendente' ? 'dipendente (o "Dipendente" non indicato)' : 'nessun utente'}
                        </div>
                      )}
                    </td>
                    <td className={td}>{c.contractNumber}<div className="text-[10px] text-slate-500">{c.companyName}{c.projectTitle ? ` · ${c.projectTitle}` : ''}</div></td>
                    <td className={td}>{c.description}</td>
                    <td className={`${td} text-right font-mono`}>{eur(c.amount)}</td>
                    <td className={td}>
                      {st ? (
                        <button type="button" onClick={() => setOpenStatementId(st.id)} className="text-[#1F3A5F] hover:underline cursor-pointer">{st.number || 'Bozza'}</button>
                      ) : c.beneficiaryId === ORGANIZATION_ID ? '—' : <span className="text-slate-400">Da assegnare</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per contratto */}
      <div className={card}>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Per contratto</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-slate-200"><th className={th}>Contratto</th><th className={th}>Progetto</th><th className={`${th} text-right`}>Fisso</th><th className={`${th} text-right`}>Variabile</th><th className={`${th} text-right`}>Maturato</th><th className={`${th} text-right`}>Da maturare</th></tr></thead>
            <tbody>
              {summaries.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-slate-400">Nessun contratto.</td></tr>}
              {[...summaries].sort((a, b) => b.contract.number.localeCompare(a.contract.number)).map(s => (
                <tr key={s.contract.id} className="border-b border-slate-100">
                  <td className={td}><span className="font-mono">{s.contract.number}</span><div className="text-[10px] text-slate-500">{s.contract.companyName}</div></td>
                  <td className={td}>{s.project?.title || <span className="text-slate-400">Nessun progetto collegato</span>}</td>
                  <td className={`${td} text-right font-mono`}>{eur(s.fixed)}</td>
                  <td className={`${td} text-right font-mono`}>{s.variable !== undefined ? eur(s.variable) : <span className="text-slate-400">alla domanda approvata</span>}</td>
                  <td className={`${td} text-right font-mono`}>{eur(s.credited)}</td>
                  <td className={`${td} text-right font-mono`}>{s.variable !== undefined ? eur(Math.max(0, round2(s.fixed + s.variable - s.credited))) : eur(Math.max(0, round2(s.fixed - s.credited)))}{s.variable === undefined && ' + variabile'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Nuovo piano dei compensi */}
      {planForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm">Nuovo piano dei compensi</h3>
              <button type="button" onClick={() => setPlanForm(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <label className="block space-y-1 max-w-[12rem]">
                <span className="font-semibold text-slate-700">Valido dal</span>
                <input type="date" value={planForm.validFrom} onChange={e => setPlanForm({ ...planForm, validFrom: e.target.value })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white" />
              </label>
              {(['fixed', 'variable'] as const).map(group => {
                const shares = fromDraft(planForm[group]);
                const total = round2(shares.organization + shares.sales + shares.technician + shares.applicationTechnician);
                return (
                  <div key={group} className="space-y-1.5">
                    <p className="font-semibold text-slate-700">{group === 'fixed' ? 'Compenso fisso (Modulo 1)' : 'Compenso variabile (Moduli 2-3)'}</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {SHARE_FIELDS.map(f => (
                        <label key={f.key} className="block space-y-1">
                          <span className="text-[11px] text-slate-600">{f.label} %</span>
                          <input inputMode="decimal" value={planForm[group][f.key]} onChange={e => setPlanForm({ ...planForm, [group]: { ...planForm[group], [f.key]: e.target.value } })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-right font-mono" />
                        </label>
                      ))}
                    </div>
                    <p className={`text-[11px] ${Math.abs(total - 100) > 0.01 ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>Totale {pctLabel(total)}</p>
                  </div>
                );
              })}
              <p className="text-[11px] text-slate-500">
                Il fisso matura per organizzazione e commerciale al pagamento del contratto, per tecnico e tecnico della domanda
                (per il fisso sono la stessa persona) alla presentazione della domanda. Se la data è passata, i compensi già
                maturati da quel giorno si ricalcolano, tranne quelli negli estratti conto emessi.
              </p>
              {planError && <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{planError}</div>}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setPlanForm(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Annulla</button>
              <button type="button" disabled={busy} onClick={savePlan} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-50 cursor-pointer">
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salva piano
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nuovo estratto conto */}
      {newFor !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm">Nuovo estratto conto</h3>
              <button type="button" onClick={() => setNewFor(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Utente</span>
                <select value={newFor} onChange={e => { setNewFor(e.target.value); setPicked(freeCreditsOf(e.target.value).map(c => c.id)); }} className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white cursor-pointer">
                  {usersWithFree.map(id => <option key={id} value={id}>{nameOf(id)}</option>)}
                </select>
              </label>
              <p className="font-semibold text-slate-700">Compensi da includere</p>
              {freeCreditsOf(newFor).map(c => (
                <label key={c.id} className="flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
                  <span className="flex items-center gap-2 min-w-0">
                    <input type="checkbox" checked={picked.includes(c.id)} onChange={() => setPicked(p => p.includes(c.id) ? p.filter(x => x !== c.id) : [...p, c.id])} className="accent-[#1F3A5F]" />
                    <span className="min-w-0"><span className="font-mono text-slate-500">{itDate(c.at)}</span> · {c.contractNumber} · {c.description}</span>
                  </span>
                  <span className="font-mono shrink-0">{eur(c.amount)}</span>
                </label>
              ))}
              <p className="text-right font-bold">Totale {eur(sum(freeCreditsOf(newFor).filter(c => picked.includes(c.id)).map(c => c.amount)))}</p>
              {error && <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{error}</div>}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setNewFor(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Annulla</button>
              <button
                type="button"
                disabled={busy || picked.length === 0}
                onClick={() => run(async () => {
                  const u = users.find(x => x.id === newFor);
                  const id = await createStatementDraft({ id: newFor, name: u?.name || nameOf(newFor), email: u?.email || '' }, picked, currentUser);
                  setNewFor(null);
                  setOpenStatementId(id);
                })}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-50 cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Crea bozza
              </button>
            </div>
          </div>
        </div>
      )}

      {openStatement && statementDetail(openStatement)}
    </div>
  );
};
