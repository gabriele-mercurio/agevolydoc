import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Clock, FileSignature, FolderKanban, Hourglass, LayoutDashboard, Loader2 } from 'lucide-react';
import { AppUser, ContractRecord, ManagedCompany, ProjectRecord } from '../../types';
import { fetchClientDashboard, subscribeToContracts, subscribeToProjects } from '../../firebase';
import { DashboardProjectRow, dashboardRows, dashboardTotals } from '../../utils/clientDashboard';
import { statusLabel } from '../../utils/projectLifecycle';
import { contractStatusLabel } from '../../utils/contracts';
import { percentOf } from '../../utils/projectLifecycle';

interface ClientDashboardPageProps {
  currentUser: AppUser;
  /** Personale: aziende tra cui scegliere e azienda iniziale (dalla card). Il cliente vede la sua. */
  companies?: ManagedCompany[];
  initialCompanyId?: string;
  /** Cliente: l'azienda scelta all'accesso (clienti di più aziende). */
  clientCompanyVat?: string;
}

const normVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
const eur = (v?: number) => (typeof v === 'number' && v !== 0
  ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions)
  : '—');
const itDate = (iso?: string) => (iso ? new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('it-IT') : '—');

const CONTRACT_STYLE: Record<ContractRecord['status'], string> = {
  creato: 'bg-slate-100 text-slate-700 border-slate-300',
  proposta: 'bg-[#EAF0FA] text-[#1E4A9A] border-[#A9BEE3]',
  accettato: 'bg-violet-50 text-violet-800 border-violet-300',
  firmato: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]',
  pagato: 'bg-emerald-600 text-white border-emerald-600',
};

/**
 * Dashboard Cliente: situazione complessiva di un'azienda. Totali (erogato, in attesa di erogazione,
 * in attesa di approvazione), contratti (solo admin e consulenti) e storico dei progetti con stati e
 * importi. Il personale la apre dalla card dell'azienda; il cliente dal menu "Dashboard" (i suoi
 * progetti li prepara il server).
 */
export const ClientDashboardPage: React.FC<ClientDashboardPageProps> = ({ currentUser, companies = [], initialCompanyId, clientCompanyVat }) => {
  const isClient = currentUser.role === 'client';
  const seesContracts = currentUser.role === 'admin' || currentUser.role === 'consulente';
  const sortedCompanies = useMemo(() => [...companies].sort((a, b) => a.companyName.localeCompare(b.companyName, 'it')), [companies]);
  const [companyId, setCompanyId] = useState(initialCompanyId || '');
  useEffect(() => { if (initialCompanyId) setCompanyId(initialCompanyId); }, [initialCompanyId]);
  const company = companies.find(c => c.id === companyId);

  // Personale: progetti e contratti da Firestore (secondo i propri permessi).
  const [allProjects, setAllProjects] = useState<ProjectRecord[]>([]);
  const [allContracts, setAllContracts] = useState<ContractRecord[]>([]);
  useEffect(() => (isClient ? undefined : subscribeToProjects(setAllProjects, currentUser)), [currentUser, isClient]);
  useEffect(() => (seesContracts ? subscribeToContracts(setAllContracts, currentUser) : undefined), [currentUser, seesContracts]);

  // Cliente: la sua azienda dal server.
  const [clientData, setClientData] = useState<{ companyName: string; companyVat?: string; projects: DashboardProjectRow[] } | null>(null);
  const [loading, setLoading] = useState(isClient);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!isClient) return;
    setLoading(true);
    setError(null);
    fetchClientDashboard(clientCompanyVat)
      .then(setClientData)
      .catch(e => setError(e?.message || 'Lettura della dashboard non riuscita.'))
      .finally(() => setLoading(false));
  }, [isClient, clientCompanyVat]);

  const rows: DashboardProjectRow[] = useMemo(() => {
    if (isClient) return clientData?.projects || [];
    if (!company) return [];
    const vat = normVat(company.vatNumber || company.applicant?.vatNumber);
    return dashboardRows(allProjects.filter(p => normVat(p.companyVat) === vat));
  }, [isClient, clientData, company, allProjects]);
  const totals = useMemo(() => dashboardTotals(rows), [rows]);
  const contracts = useMemo(
    () => (company ? allContracts.filter(c => c.companyId === company.id).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)) : []),
    [allContracts, company]
  );

  const title = isClient ? (clientData?.companyName || currentUser.assignedCompanyName || 'La tua azienda') : company?.companyName;
  const vat = isClient ? (clientData?.companyVat || currentUser.assignedCompanyVat) : company?.vatNumber;

  const totalCard = (label: string, hint: string, icon: React.ReactNode, v: { contribution: number; financing: number }, tone: string) => (
    <div className={`rounded-xl border p-3 space-y-1.5 ${tone}`}>
      <p className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5">{icon} {label}</p>
      <div className="grid grid-cols-2 gap-2">
        <div><p className="text-[10px] opacity-75">Contributo</p><p className="text-sm font-bold font-mono">{eur(v.contribution) === '—' ? '0,00 €' : eur(v.contribution)}</p></div>
        <div><p className="text-[10px] opacity-75">Finanziamento</p><p className="text-sm font-bold font-mono">{eur(v.financing) === '—' ? '0,00 €' : eur(v.financing)}</p></div>
      </div>
      <p className="text-[10px] opacity-75">{hint}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-serif font-bold text-[#10275A] flex items-center gap-2">
            <LayoutDashboard className="w-5 h-5 text-[#1E4A9A]" /> Dashboard Cliente{title ? ` – ${title}` : ''}
          </h2>
          {vat && <p className="text-xs text-slate-500 font-mono mt-0.5">P.IVA {vat}</p>}
        </div>
        {!isClient && (
          <select value={companyId} onChange={e => setCompanyId(e.target.value)} className="px-2.5 py-1.5 text-xs border border-[#D5DDEA] rounded-lg bg-white md:w-80">
            <option value="">Scegli l'azienda…</option>
            {sortedCompanies.map(c => <option key={c.id} value={c.id}>{c.companyName}</option>)}
          </select>
        )}
      </div>

      {!isClient && !company ? (
        <div className="bg-white rounded-xl border border-[#D5DDEA] p-8 text-center text-sm text-slate-500">Scegli un'azienda (o apri la dashboard dalla sua card nel portfolio).</div>
      ) : loading ? (
        <div className="bg-white rounded-xl border border-[#D5DDEA] p-8 text-center text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin inline mr-1.5" /> Caricamento…</div>
      ) : error ? (
        <div className="bg-white rounded-xl border border-rose-200 p-6 text-center text-sm text-rose-700">{error}</div>
      ) : (
        <>
          {/* Totali */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {totalCard('Importi erogati', 'Erogazioni confermate.', <Banknote className="w-3.5 h-3.5" />, totals.disbursed, 'bg-[#ECF4EE] border-[#88B792] text-[#2F5637]')}
            {totalCard('In attesa di erogazione', 'Approvato non ancora erogato (progetti aperti).', <Hourglass className="w-3.5 h-3.5" />, totals.awaitingDisbursement, 'bg-[#EAF0FA] border-[#A9BEE3] text-[#1E4A9A]')}
            {totalCard('In attesa di approvazione', 'Presentato, domanda in attesa di esito.', <Clock className="w-3.5 h-3.5" />, totals.awaitingApproval, 'bg-slate-50 border-slate-300 text-slate-700')}
          </div>

          {/* Contratti: solo admin e consulenti */}
          {seesContracts && (
            <div className="bg-white rounded-xl border border-[#D5DDEA] overflow-x-auto">
              <p className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"><FileSignature className="w-3.5 h-3.5" /> Contratti</p>
              <table className="w-full text-xs min-w-[36rem] mt-2">
                <thead>
                  <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-[#D5DDEA]">
                    <th className="text-left py-2 px-4">Numero</th><th className="text-left py-2 px-3">Data</th><th className="text-left py-2 px-3">Bando</th>
                    <th className="text-left py-2 px-3">Commerciale</th><th className="text-left py-2 px-3">Stato</th>
                  </tr>
                </thead>
                <tbody>
                  {contracts.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-slate-400">Nessun contratto.</td></tr>}
                  {contracts.map(c => (
                    <tr key={c.id} className="border-t border-slate-100">
                      <td className="py-2 px-4 font-mono font-bold text-[#10275A]">{c.number}</td>
                      <td className="py-2 px-3 font-mono">{itDate(c.date)}</td>
                      <td className="py-2 px-3 text-slate-700">{c.bandoTitle}</td>
                      <td className="py-2 px-3 text-slate-600">{c.salesName}</td>
                      <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${CONTRACT_STYLE[c.status]}`}>{contractStatusLabel(c.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Progetti: una card per progetto, dal più recente */}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"><FolderKanban className="w-3.5 h-3.5" /> Progetti</p>
            {rows.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#D5DDEA] p-8 text-center text-sm text-slate-400">Nessun progetto.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {rows.map(r => <ProjectCard key={r.id} row={r} />)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};


// ---------------------------------------------------------------------------------------------

const STATUS_BADGE: Partial<Record<DashboardProjectRow['status'], string>> = {
  elaborazione_domanda: 'bg-[#EAF0FA] text-[#1E4A9A] border-[#A9BEE3]',
  attesa_esito_domanda: 'bg-amber-50 text-amber-800 border-amber-300',
  domanda_approvata: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]',
  elaborazione_rendicontazione: 'bg-[#EAF0FA] text-[#1E4A9A] border-[#A9BEE3]',
  attesa_erogazione: 'bg-amber-50 text-amber-800 border-amber-300',
  parzialmente_erogato: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]',
  elaborazione_rendicontazione_finale: 'bg-[#EAF0FA] text-[#1E4A9A] border-[#A9BEE3]',
  attesa_erogazione_finale: 'bg-amber-50 text-amber-800 border-amber-300',
  chiuso_positivo: 'bg-emerald-600 text-white border-emerald-600',
  chiuso_negativo: 'bg-rose-50 text-rose-700 border-rose-300',
};

type AmountGroup = { title: string; tone: string; items: Array<[string, number | undefined]> };

/**
 * Card di un progetto per il cliente. Importi secondo lo stato: proposti finché la domanda non è
 * approvata; approvati (ed erogati, se ci sono erogazioni) dopo; solo erogati se chiuso con esito
 * positivo; nessuno se chiuso con esito negativo. Gli importi non maggiori di zero non compaiono.
 */
export const ProjectCard: React.FC<{ row: DashboardProjectRow }> = ({ row: r }) => {
  const groups: AmountGroup[] = [];
  const disbursed: AmountGroup = {
    title: 'Erogato', tone: 'text-[#2F5637]',
    items: [['Contributo erogato', r.disbursed.contribution], ['Finanziamento erogato', r.disbursed.financing], ['ESL erogato', r.disbursed.esl]],
  };
  if (r.status === 'chiuso_negativo') {
    // nessun importo
  } else if (r.status === 'chiuso_positivo') {
    groups.push(disbursed);
  } else if (r.approved) {
    groups.push({
      title: 'Approvato', tone: 'text-[#10275A]',
      items: [['Investimento approvato', r.approved.investment], ['Contributo approvato', r.approved.contribution],
        ['Finanziamento approvato', r.approved.financing], ['ESL approvato', r.approved.esl]],
    });
    groups.push(disbursed);
  } else if (r.submitted) {
    groups.push({
      title: 'Proposto', tone: 'text-[#10275A]',
      items: [['Investimento proposto', r.submitted.investment], ['Contributo proposto', r.submitted.contribution],
        ['Finanziamento proposto', r.submitted.financing], ['ESL proposto', r.submitted.esl]],
    });
  }
  const visible = groups
    .map(g => ({ ...g, items: g.items.filter(([, v]) => typeof v === 'number' && v > 0) }))
    .filter(g => g.items.length > 0);
  const closed = r.status === 'chiuso_positivo' || r.status === 'chiuso_negativo';

  return (
    <div className="bg-white rounded-xl border border-[#D5DDEA] hover:border-[#1E4A9A]/40 transition shadow-2xs hover:shadow-md flex flex-col overflow-hidden">
      <div className="p-3.5 border-b border-[#F1F4F9] space-y-2">
        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE[r.status] || 'bg-slate-100 text-slate-700 border-slate-300'}`}>
          {statusLabel(r.status, r.statusNumber)}
        </span>
        <h3 className="text-sm font-serif font-bold text-[#10275A] leading-snug">{r.title}</h3>
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500">
          <span>Avviato il <strong className="text-slate-700 font-mono">{itDate(r.createdAt)}</strong></span>
          {closed && r.closedAt && <span>Chiuso il <strong className="text-slate-700 font-mono">{itDate(r.closedAt)}</strong></span>}
        </div>
      </div>
      {visible.length > 0 && (
        <div className="p-3.5 space-y-3 flex-1">
          {visible.map(g => (
            <div key={g.title} className="space-y-1">
              <p className={`text-[10px] font-bold uppercase tracking-wider ${g.tone}`}>{g.title}</p>
              <dl className="space-y-0.5">
                {g.items.map(([label, v]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3 text-xs">
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="font-mono font-semibold text-slate-900">{eur(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
