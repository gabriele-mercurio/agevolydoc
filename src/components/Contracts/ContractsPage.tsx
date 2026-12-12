import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Download, FileSignature, FileText, Loader2, Pencil, Plus, Search, Upload } from 'lucide-react';
import { AppUser, BandoRecord, ContractRecord, ContractStatus, ManagedCompany } from '../../types';
import {
  advanceContract, createContract, saveContractDraft, subscribeToBandi, subscribeToContracts, updateOwnPhone, uploadContractPdf,
} from '../../firebase';
import {
  canDoContractStep, canManageContract, CONTRACT_STATUSES, contractStatusLabel, contractTypeLabel, describeFeeRules, isContractEditable,
  nextContractStep, STEP_TARGET,
} from '../../utils/contracts';
import { downloadContractPdf } from '../../utils/contractPdf';
import { ContractForm, ContractFormResult } from './ContractForm';
import { ContractCounterBox } from './ContractCounterBox';
import { companyConsultantIds } from '../../utils/accessControl';

interface ContractsPageProps {
  currentUser: AppUser;
  users: AppUser[];
  companies: ManagedCompany[];
  /** Nuovo contratto per questa azienda (dal pulsante "Contratto" della card). */
  initialCompanyId?: string;
  onInitialConsumed: () => void;
  /** Aggiunge un nuovo referente ai contatti dell'azienda. */
  onUpdateCompany: (company: ManagedCompany) => void;
}

const itDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT') : '—');
const euro = (v?: number) => (typeof v === 'number' ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '—');

const STATUS_STYLE: Record<ContractStatus, string> = {
  creato: 'bg-slate-100 text-slate-700 border-slate-300',
  proposta: 'bg-[#EBF1F8] text-[#1F3A5F] border-[#A6BFDC]',
  accettato: 'bg-violet-50 text-violet-800 border-violet-300',
  firmato: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]',
  pagato: 'bg-emerald-600 text-white border-emerald-600',
};

/**
 * Contratti con i clienti (per ora "Bando singolo"). L'admin vede tutti i contratti, il consulente
 * quelli in cui è il commerciale. Stati: Creato → Proposta → Accettato → Firmato → Pagato.
 */
export const ContractsPage: React.FC<ContractsPageProps> = ({ currentUser, users, companies, initialCompanyId, onInitialConsumed, onUpdateCompany }) => {
  const [contracts, setContracts] = useState<ContractRecord[]>([]);
  const [bandi, setBandi] = useState<BandoRecord[]>([]);
  const [view, setView] = useState<{ mode: 'list' } | { mode: 'new'; companyId?: string } | { mode: 'detail'; id: string } | { mode: 'edit'; id: string }>({ mode: 'list' });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ContractStatus | ''>('');

  useEffect(() => subscribeToContracts(setContracts, currentUser), [currentUser]);
  useEffect(() => subscribeToBandi(setBandi, currentUser), [currentUser]);
  useEffect(() => {
    if (initialCompanyId) {
      setView({ mode: 'new', companyId: initialCompanyId });
      onInitialConsumed();
    }
  }, [initialCompanyId, onInitialConsumed]);

  const actorName = currentUser.name || currentUser.email;
  const event = (text: string) => ({ at: new Date().toISOString(), byId: currentUser.id, byName: actorName, text });

  // Salvataggio comune a nuovo contratto e modifica: referente nuovo nei contatti, telefono nel profilo.
  const afterSave = (result: ContractFormResult) => {
    if (result.newContact) {
      const company = companies.find(c => c.id === result.contract.companyId);
      if (company) onUpdateCompany({ ...company, contacts: [...(company.contacts || []), result.newContact], updatedAt: new Date().toISOString() });
    }
    if (result.contract.salesUserId === currentUser.id && result.salesPhone !== (currentUser.phone || '')) {
      updateOwnPhone(currentUser.id, result.salesPhone).catch(err => console.warn('Telefono del profilo non salvato', err));
    }
  };

  const handleCreate = async (result: ContractFormResult) => {
    const now = new Date().toISOString();
    const created = await createContract({
      ...result.contract,
      id: 'ctr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      status: 'creato',
      events: [event('Contratto creato')],
      // Lo vedono il commerciale e i consulenti dell'azienda (Dashboard Cliente); l'admin tutti.
      visibleToUserIds: Array.from(new Set([result.contract.salesUserId, ...companyConsultantIds(companies.find(c => c.id === result.contract.companyId))])),
      createdAt: now,
      createdById: currentUser.id,
      createdByName: actorName,
      updatedAt: now,
    });
    afterSave(result);
    downloadContractPdf(created);
    setView({ mode: 'detail', id: created.id });
  };

  const handleEdit = (original: ContractRecord) => async (result: ContractFormResult) => {
    const updated: ContractRecord = {
      ...original,
      ...result.contract,
      events: [...original.events, event('Contratto modificato')],
      updatedAt: new Date().toISOString(),
    };
    // I campi tolti nel modulo (es. firmatario passando a firma autografa) non devono restare.
    if (updated.signature !== 'digitale') delete updated.signerName;
    if (result.contract.bandoId === undefined) delete updated.bandoId;
    if (result.contract.projectAmount === undefined) delete updated.projectAmount;
    await saveContractDraft(updated);
    afterSave(result);
    downloadContractPdf(updated);
    setView({ mode: 'detail', id: original.id });
  };

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    // Il consulente qui vede i contratti di cui è commerciale (quelli delle sue aziende li vede nella Dashboard Cliente).
    return contracts
      .filter(c => currentUser.role === 'admin' || c.salesUserId === currentUser.id)
      .filter(c => !statusFilter || c.status === statusFilter)
      .filter(c => !q || [c.number, c.companyName, c.bandoTitle, c.salesName].some(t => (t || '').toLowerCase().includes(q)))
      .sort((a, b) => b.number.slice(-2).localeCompare(a.number.slice(-2)) || b.number.localeCompare(a.number));
  }, [contracts, search, statusFilter]);

  // ------------------------------------------------------------------ viste
  if (view.mode === 'new' || view.mode === 'edit') {
    const original = view.mode === 'edit' ? contracts.find(c => c.id === view.id) : undefined;
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => setView(original ? { mode: 'detail', id: original.id } : { mode: 'list' })} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#1F3A5F] cursor-pointer">
          <ArrowLeft className="w-3.5 h-3.5" /> {original ? `Contratto ${original.number}` : 'Tutti i contratti'}
        </button>
        <h2 className="text-lg font-serif font-bold text-[#12202F]">{original ? `Modifica del contratto ${original.number}` : 'Nuovo contratto – Bando singolo'}</h2>
        <ContractForm
          currentUser={currentUser}
          users={users}
          companies={companies}
          bandi={bandi}
          initial={original}
          initialCompanyId={view.mode === 'new' ? view.companyId : undefined}
          onSubmit={original ? handleEdit(original) : handleCreate}
          onCancel={() => setView(original ? { mode: 'detail', id: original.id } : { mode: 'list' })}
        />
      </div>
    );
  }

  if (view.mode === 'detail') {
    const contract = contracts.find(c => c.id === view.id);
    if (!contract) return <p className="text-xs text-slate-500">Contratto non trovato.</p>;
    return (
      <ContractDetail
        contract={contract}
        currentUser={currentUser}
        onBack={() => setView({ mode: 'list' })}
        onEdit={() => setView({ mode: 'edit', id: contract.id })}
        makeEvent={event}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-serif font-bold text-[#12202F] flex items-center gap-2">
            <FileSignature className="w-5 h-5 text-[#1F3A5F]" /> Contratti
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {currentUser.role === 'admin' ? 'Tutti i contratti con i clienti.' : 'I contratti di cui sei il commerciale.'} Per ora: contratto per bando singolo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Numero, cliente, bando…" className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#D6DCD4] rounded-lg bg-white outline-hidden focus:ring-2 focus:ring-[#B8862E]" />
          </label>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as ContractStatus | '')} className="px-2.5 py-1.5 text-xs border border-[#D6DCD4] rounded-lg bg-white">
            <option value="">Tutti gli stati</option>
            {CONTRACT_STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <button type="button" onClick={() => setView({ mode: 'new' })} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Nuovo contratto
          </button>
        </div>
      </div>

      {currentUser.role === 'admin' && <ContractCounterBox />}

      <div className="bg-white rounded-xl border border-[#D6DCD4] overflow-x-auto">
        <table className="w-full text-xs min-w-[44rem]">
          <thead>
            <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-[#D6DCD4]">
              <th className="text-left py-2 px-3">Numero</th>
              <th className="text-left py-2 px-3">Data</th>
              <th className="text-left py-2 px-3">Cliente</th>
              <th className="text-left py-2 px-3">Bando</th>
              <th className="text-left py-2 px-3">Commerciale</th>
              <th className="text-left py-2 px-3">Stato</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-slate-400">{contracts.length === 0 ? 'Nessun contratto.' : 'Nessun contratto corrisponde ai filtri.'}</td></tr>
            )}
            {list.map(c => (
              <tr key={c.id} onClick={() => setView({ mode: 'detail', id: c.id })} className="border-t border-slate-100 hover:bg-[#F0F2EF] cursor-pointer">
                <td className="py-2 px-3 font-mono font-bold text-[#12202F]">{c.number}</td>
                <td className="py-2 px-3 font-mono">{itDate(c.date)}</td>
                <td className="py-2 px-3 font-semibold text-slate-800">{c.companyName}</td>
                <td className="py-2 px-3 text-slate-600">{c.bandoTitle}</td>
                <td className="py-2 px-3 text-slate-600">{c.salesName}</td>
                <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_STYLE[c.status]}`}>{contractStatusLabel(c.status)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------

const ContractDetail: React.FC<{
  contract: ContractRecord;
  currentUser: AppUser;
  onBack: () => void;
  onEdit: () => void;
  makeEvent: (text: string) => ContractRecord['events'][number];
}> = ({ contract: c, currentUser, onBack, onEdit, makeEvent }) => {
  const canManage = canManageContract(c, currentUser);
  const step = nextContractStep(c.status);
  const canDoStep = step ? canDoContractStep(step, c, currentUser) : false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState<'verify' | 'paid' | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const actorName = currentUser.name || currentUser.email;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setConfirmStep(null);
    } catch (e: any) {
      setError(e?.message || 'Operazione non riuscita.');
    } finally {
      setBusy(false);
    }
  };

  const doVerify = () => run(() => advanceContract(c.id, 'creato', STEP_TARGET.verify, {}, makeEvent('Verificato: il contratto è una proposta e non si modifica più')));
  const doPaid = () => run(() => advanceContract(c.id, 'firmato', STEP_TARGET.paid, {}, makeEvent('Pagato')));
  const uploadSigned = (file: File) => run(async () => {
    if (file.type !== 'application/pdf' || file.size > 20 * 1024 * 1024) throw new Error('Serve un PDF di al massimo 20 MB.');
    if (step === 'client_signed') {
      const pdf = await uploadContractPdf(c.id, 'firmato_cliente', file, actorName);
      await advanceContract(c.id, 'proposta', STEP_TARGET.client_signed, { clientSignedPdf: pdf }, makeEvent('Caricato il PDF firmato dal cliente'));
    } else if (step === 'fully_signed') {
      const pdf = await uploadContractPdf(c.id, 'firmato', file, actorName);
      await advanceContract(c.id, 'accettato', STEP_TARGET.fully_signed, { fullySignedPdf: pdf }, makeEvent('Caricato il PDF firmato anche da EDI Consulting'));
    }
  });

  const statusIndex = CONTRACT_STATUSES.findIndex(s => s.id === c.status);
  const row = (label: string, value?: React.ReactNode) => (
    <div className="min-w-0">
      <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="text-slate-800 break-words">{value || '—'}</dd>
    </div>
  );

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#1F3A5F] cursor-pointer">
        <ArrowLeft className="w-3.5 h-3.5" /> Tutti i contratti
      </button>

      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-serif font-bold text-[#12202F]">Contratto {c.number} – {c.companyName}</h2>
            <p className="text-[11px] text-slate-500">{contractTypeLabel(c.type)} · {c.bandoTitle} · del {itDate(c.date)} · commerciale {c.salesName}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => downloadContractPdf(c)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer">
              <Download className="w-3.5 h-3.5" /> PDF del contratto
            </button>
            {c.clientSignedPdf?.url && (
              <a href={c.clientSignedPdf.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"><FileText className="w-3.5 h-3.5" /> Firmato dal cliente</a>
            )}
            {c.fullySignedPdf?.url && (
              <a href={c.fullySignedPdf.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"><FileText className="w-3.5 h-3.5" /> Firmato da entrambi</a>
            )}
            {canManage && isContractEditable(c) && (
              <button type="button" onClick={onEdit} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer">
                <Pencil className="w-3.5 h-3.5" /> Modifica
              </button>
            )}
          </div>
        </div>

        {/* Stati */}
        <ol className="flex flex-wrap items-center gap-1.5">
          {CONTRACT_STATUSES.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${i < statusIndex ? 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]' : i === statusIndex ? STATUS_STYLE[s.id] : 'bg-white text-slate-400 border-slate-200'}`}>
                {i < statusIndex && <Check className="inline w-3 h-3 mr-0.5" />}{s.label}
              </span>
              {i < CONTRACT_STATUSES.length - 1 && <span className="text-slate-300">›</span>}
            </li>
          ))}
        </ol>

        {/* Prossimo passo: la firma di EDI e il pagamento li registra solo l'amministratore */}
        {canManage && step && !canDoStep && (
          <p className="text-xs text-slate-500 bg-[#F0F2EF] border border-[#D6DCD4] rounded-lg p-3">
            {step === 'fully_signed' ? "Il PDF firmato anche da EDI Consulting lo carica l'amministratore." : "Il pagamento lo registra l'amministratore."}
          </p>
        )}
        {canDoStep && step && (
          <div className="bg-[#F0F2EF] border border-[#D6DCD4] rounded-lg p-3 space-y-2 text-xs">
            <input ref={fileInput} type="file" accept="application/pdf" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadSigned(f); }} />
            {step === 'verify' && (
              confirmStep === 'verify' ? (
                <div className="space-y-2">
                  <p className="text-slate-700">Confermi la verifica? Il contratto diventa una <strong>Proposta</strong> e da quel momento <strong>non si può più modificare</strong>.</p>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={doVerify} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer disabled:opacity-60">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Conferma verifica</button>
                    <button type="button" onClick={() => setConfirmStep(null)} className="px-3 py-1.5 font-semibold text-slate-600 cursor-pointer">Annulla</button>
                  </div>
                </div>
              ) : (
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-[#1F3A5F]" checked={false} onChange={() => setConfirmStep('verify')} /> Verifica
                  <span className="font-normal text-slate-500">— controllato il contratto, diventa una Proposta da inviare al cliente</span>
                </label>
              )
            )}
            {(step === 'client_signed' || step === 'fully_signed') && (
              <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer disabled:opacity-60">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {step === 'client_signed' ? 'Carica il PDF firmato dal cliente' : 'Carica il PDF firmato anche da EDI Consulting'}
              </button>
            )}
            {step === 'paid' && (
              confirmStep === 'paid' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-700">Confermi che il contratto è stato pagato?</span>
                  <button type="button" disabled={busy} onClick={doPaid} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold bg-[#3C6E47] hover:bg-[#2F5637] text-white cursor-pointer disabled:opacity-60">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Conferma pagato</button>
                  <button type="button" onClick={() => setConfirmStep(null)} className="px-3 py-1.5 font-semibold text-slate-600 cursor-pointer">Annulla</button>
                </div>
              ) : (
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-[#3C6E47]" checked={false} onChange={() => setConfirmStep('paid')} /> Pagato
                </label>
              )
            )}
            {error && <p className="font-semibold text-rose-700">{error}</p>}
          </div>
        )}

        {/* Dati */}
        <dl className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-2 text-xs">
          {row('Referente', [c.contact.name, c.contact.email, c.contact.phone].filter(Boolean).join(' · '))}
          {row('Destinatario', [c.recipient.name, c.recipient.address, c.recipient.postalCode, c.recipient.city, c.recipient.province && `(${c.recipient.province})`].filter(Boolean).join(' '))}
          {row('Commerciale', [c.salesName, c.salesEmail, c.salesPhone].filter(Boolean).join(' · '))}
          {row('Importo atteso del progetto', euro(c.projectAmount))}
          {row('Modulo 1', `${euro(c.module1Fee)} (IVA esclusa)`)}
          {row('Moduli 2 e 3', describeFeeRules(c.module23Rules))}
          {row('Condizioni', `Validità ${c.conditions.validity} · ${c.conditions.payment}${c.conditions.delays ? ` · Ritardi: ${c.conditions.delays}` : ''} · Esclusioni: ${c.conditions.exclusions}`)}
          {row('Fatturazione', [c.billing.name, c.billing.address, c.billing.postalCode, c.billing.city, c.billing.province && `(${c.billing.province})`, c.billing.taxCode && `– ${c.billing.taxCode}`].filter(Boolean).join(' '))}
          {row('Firma', c.signature === 'digitale' ? `Digitale: ${c.signerName || c.contact.name} per ${c.companyName}` : 'Autografa')}
        </dl>
      </div>

      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Cronologia</p>
        <ul className="space-y-0.5 text-[11px]">
          {[...c.events].reverse().map((e, i) => (
            <li key={i}><span className="font-mono text-slate-500">{new Date(e.at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span> <strong>{e.byName}</strong>: {e.text}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};
