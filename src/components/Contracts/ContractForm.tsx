import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import {
  AppUser, BandoRecord, CompanyContact, ContractFeeBase, ContractFeeRule, ContractRecord, ManagedCompany,
} from '../../types';
import { CONTRACT_TYPES, FEE_BASES, describeFeeRules, validateFeeRule } from '../../utils/contracts';

export interface ContractFormResult {
  contract: Omit<ContractRecord, 'id' | 'number' | 'status' | 'events' | 'visibleToUserIds' | 'createdAt' | 'createdById' | 'createdByName' | 'updatedAt'>;
  newContact?: CompanyContact;   // referente nuovo da aggiungere ai contatti dell'azienda
  salesPhone: string;
}

interface ContractFormProps {
  currentUser: AppUser;
  users: AppUser[];
  companies: ManagedCompany[];
  bandi: BandoRecord[];
  initial?: ContractRecord;      // modifica di un contratto "Creato"
  initialCompanyId?: string;     // nuovo contratto dalla card dell'azienda
  onSubmit: (result: ContractFormResult) => Promise<void>;
  onCancel: () => void;
}

const inputCls = 'w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E] bg-white';
const labelCls = 'block space-y-1 text-xs';
const labelText = 'font-semibold text-slate-700';
const today = () => new Date().toISOString().slice(0, 10);
const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
const legalSite = (c?: ManagedCompany) => c?.sites?.find(s => s.type === 'sede_legale') || c?.sites?.[0];

type TierDraft = { upTo: string; percent: string };
type RuleDraft = { base: ContractFeeBase; tiered: boolean; tiers: TierDraft[] };

const ruleToDraft = (r: ContractFeeRule): RuleDraft => {
  const sorted = [...r.tiers].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  return { base: r.base, tiered: sorted.length > 1, tiers: sorted.map(t => ({ upTo: t.upTo === undefined ? '' : String(t.upTo), percent: String(t.percent) })) };
};
const draftToRule = (d: RuleDraft): ContractFeeRule => ({
  base: d.base,
  tiers: (d.tiered ? d.tiers : d.tiers.slice(-1)).map((t, i, arr) => ({
    ...(i < arr.length - 1 && t.upTo.trim() !== '' ? { upTo: Number(t.upTo.replace(',', '.')) } : {}),
    percent: Number(t.percent.replace(',', '.')),
  })),
});

/** Nuovo contratto "Bando singolo" o modifica di uno ancora "Creato". */
export const ContractForm: React.FC<ContractFormProps> = ({ currentUser, users, companies, bandi, initial, initialCompanyId, onSubmit, onCancel }) => {
  const sortedCompanies = useMemo(() => [...companies].sort((a, b) => a.companyName.localeCompare(b.companyName, 'it')), [companies]);
  const [companyId, setCompanyId] = useState(initial?.companyId || initialCompanyId || '');
  const company = companies.find(c => c.id === companyId);

  const [type] = useState(initial?.type || 'bando_singolo');
  const [date, setDate] = useState(initial?.date || today());
  // referente: uno dei contatti dell'azienda oppure nuovo
  const [contactId, setContactId] = useState<string>(initial ? 'custom' : '');
  const [contact, setContact] = useState(initial?.contact || { name: '', email: '', phone: '' });
  const [recipient, setRecipient] = useState(initial?.recipient || { name: '', address: '', postalCode: '', city: '', province: '', phone: '' });
  const [billing, setBilling] = useState(initial?.billing || { name: '', address: '', postalCode: '', city: '', province: '', taxCode: '', pec: '', recipientCode: '' });
  const [bandoId, setBandoId] = useState(initial?.bandoId || (initial ? 'manual' : ''));
  const [bandoTitle, setBandoTitle] = useState(initial?.bandoTitle || '');
  const [projectAmount, setProjectAmount] = useState(initial?.projectAmount !== undefined ? String(initial.projectAmount) : '');
  const [module1Fee, setModule1Fee] = useState(initial ? String(initial.module1Fee) : '');
  const [rules, setRules] = useState<RuleDraft[]>(initial?.module23Rules.map(ruleToDraft) || [{ base: 'fondo_perduto', tiered: false, tiers: [{ upTo: '', percent: '' }] }]);
  const [conditions, setConditions] = useState(initial?.conditions || { validity: '30gg', payment: 'Rimessa diretta', delays: '', exclusions: 'Quanto non specificato in offerta' });
  const [signature, setSignature] = useState<ContractRecord['signature']>(initial?.signature || 'autografa');
  const [signerName, setSignerName] = useState(initial?.signerName || '');
  // Commerciale: di norma chi crea il contratto; l'admin, in un contratto nuovo, può indicare un altro
  // amministratore o consulente attivo. Dopo la creazione non cambia (anche nelle regole Firestore).
  const canPickSales = !initial && currentUser.role === 'admin';
  const salesCandidates = useMemo(() => {
    const list = users.filter(u => (u.role === 'admin' || u.role === 'consulente') && u.status !== 'sospeso');
    if (!list.some(u => u.id === currentUser.id)) list.push(currentUser);
    return list.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'it'));
  }, [users, currentUser]);
  const [salesUserId, setSalesUserId] = useState(initial?.salesUserId || currentUser.id);
  const salesUser = salesCandidates.find(u => u.id === salesUserId) || currentUser;
  const [salesPhone, setSalesPhone] = useState(initial?.salesPhone || currentUser.phone || '');
  const changeSales = (id: string) => {
    setSalesUserId(id);
    setSalesPhone(salesCandidates.find(u => u.id === id)?.phone || '');
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Scelta dell'azienda: destinatario e fatturazione dall'anagrafica (solo ciò che c'è).
  useEffect(() => {
    if (!company || initial) return;
    const site = legalSite(company);
    const fromRegistry = {
      name: company.companyName,
      address: site?.address || '',
      postalCode: site?.postalCode || '',
      city: site?.city || '',
      province: site?.province || '',
    };
    setRecipient({ ...fromRegistry, phone: '' });
    setBilling({ ...fromRegistry, taxCode: company.vatNumber || '', pec: company.pec || '', recipientCode: company.recipientCode || '' });
    const first = (company.contacts || [])[0];
    setContactId(first ? first.id : 'custom');
    setContact(first ? { name: first.name, email: first.email || '', phone: first.phone || '' } : { name: '', email: '', phone: '' });
  }, [companyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickContact = (id: string) => {
    setContactId(id);
    const c = company?.contacts?.find(x => x.id === id);
    setContact(c ? { name: c.name, email: c.email || '', phone: c.phone || '' } : { name: '', email: '', phone: '' });
  };

  const pickBando = (id: string) => {
    setBandoId(id);
    const b = bandi.find(x => x.id === id);
    if (b) setBandoTitle(b.title);
    else if (id === '') setBandoTitle('');
  };

  const updateRule = (i: number, patch: Partial<RuleDraft>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const updateTier = (i: number, t: number, patch: Partial<TierDraft>) =>
    updateRule(i, { tiers: rules[i].tiers.map((x, k) => (k === t ? { ...x, ...patch } : x)) });

  const submit = async () => {
    setError(null);
    if (!company) return setError('Scegli il cliente.');
    if (!contact.name.trim()) return setError('Indica il referente dell\'azienda.');
    if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) return setError('L\'email del referente non è valida.');
    if (!recipient.name.trim()) return setError('Indica il destinatario dell\'offerta.');
    if (!bandoTitle.trim()) return setError('Scegli il bando o scrivine il nome.');
    const fee1 = num(module1Fee);
    if (fee1 === undefined || !Number.isFinite(fee1) || fee1 < 0) return setError('Indica il compenso fisso del Modulo 1.');
    const amount = num(projectAmount);
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) return setError('L\'importo atteso del progetto non è valido.');
    if (rules.length === 0) return setError('Indica almeno una percentuale per i Moduli 2 e 3.');
    const feeRules = rules.map(draftToRule);
    for (const r of feeRules) {
      const msg = validateFeeRule(r);
      if (msg) return setError(`Moduli 2 e 3 – ${FEE_BASES.find(b => b.id === r.base)?.label}: ${msg}`);
    }
    if (signature === 'digitale' && !(signerName.trim() || contact.name.trim())) return setError('Indica chi firma digitalmente per l\'azienda.');

    const isNewContact = contactId === 'custom' && !(company.contacts || []).some(c =>
      (contact.email && (c.email || '').toLowerCase() === contact.email.trim().toLowerCase()) || c.name.trim().toLowerCase() === contact.name.trim().toLowerCase());
    const trim = <T extends Record<string, any>>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]).filter(([, v]) => v !== '' && v !== undefined)) as T;

    setSaving(true);
    try {
      await onSubmit({
        contract: {
          type,
          date,
          companyId: company.id,
          companyVat: company.vatNumber,
          companyName: company.companyName,
          recipient: trim(recipient),
          contact: trim(contact),
          salesUserId: initial?.salesUserId || salesUser.id,
          salesName: initial?.salesName || salesUser.name || salesUser.email,
          salesEmail: initial?.salesEmail || salesUser.email,
          ...(salesPhone.trim() ? { salesPhone: salesPhone.trim() } : {}),
          ...(bandoId && bandoId !== 'manual' ? { bandoId } : {}),
          bandoTitle: bandoTitle.trim(),
          ...(amount !== undefined ? { projectAmount: amount } : {}),
          module1Fee: fee1,
          module23Rules: feeRules,
          conditions: trim(conditions),
          billing: trim(billing),
          signature,
          ...(signature === 'digitale' ? { signerName: (signerName.trim() || contact.name.trim()) } : {}),
        },
        ...(isNewContact ? { newContact: { id: 'ct_' + Date.now().toString(36), name: contact.name.trim(), ...(contact.email?.trim() ? { email: contact.email.trim() } : {}), ...(contact.phone?.trim() ? { phone: contact.phone.trim() } : {}) } } : {}),
        salesPhone: salesPhone.trim(),
      });
    } catch (e: any) {
      setError(e?.message || 'Salvataggio non riuscito.');
    } finally {
      setSaving(false);
    }
  };

  const addrFields = (value: any, set: (v: any) => void) => (
    <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
      <label className={`${labelCls} col-span-2 md:col-span-3`}><span className={labelText}>Indirizzo</span><input className={inputCls} value={value.address || ''} onChange={e => set({ ...value, address: e.target.value })} /></label>
      <label className={labelCls}><span className={labelText}>CAP</span><input className={inputCls} value={value.postalCode || ''} onChange={e => set({ ...value, postalCode: e.target.value })} /></label>
      <label className={labelCls}><span className={labelText}>Comune</span><input className={inputCls} value={value.city || ''} onChange={e => set({ ...value, city: e.target.value })} /></label>
      <label className={labelCls}><span className={labelText}>Prov.</span><input className={inputCls} maxLength={2} value={value.province || ''} onChange={e => set({ ...value, province: e.target.value.toUpperCase() })} /></label>
    </div>
  );

  const section = (title: string, children: React.ReactNode) => (
    <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
      {children}
    </div>
  );

  return (
    <div className="space-y-3">
      {section('Contratto', (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className={`${labelCls} md:col-span-2`}>
            <span className={labelText}>Cliente *</span>
            <select className={inputCls} value={companyId} disabled={Boolean(initial)} onChange={e => setCompanyId(e.target.value)}>
              <option value="">Scegli l'azienda del portfolio…</option>
              {sortedCompanies.map(c => <option key={c.id} value={c.id}>{c.companyName} — {c.vatNumber}</option>)}
            </select>
          </label>
          <label className={labelCls}>
            <span className={labelText}>Tipo di contratto</span>
            <select className={inputCls} value={type} disabled>
              {CONTRACT_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label className={labelCls}>
            <span className={labelText}>Data</span>
            <input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} disabled={Boolean(initial)} />
          </label>
          <label className={labelCls}>
            <span className={labelText}>Commerciale</span>
            {canPickSales ? (
              <select className={inputCls} value={salesUserId} onChange={e => changeSales(e.target.value)}>
                {salesCandidates.map(u => (
                  <option key={u.id} value={u.id}>{u.name || u.email}{u.role === 'admin' ? ' (amministratore)' : ''}</option>
                ))}
              </select>
            ) : (
              <input className={`${inputCls} bg-slate-50`} value={initial?.salesName || currentUser.name || currentUser.email} disabled />
            )}
          </label>
          <label className={labelCls}>
            <span className={labelText}>Telefono del commerciale</span>
            <input className={inputCls} value={salesPhone} onChange={e => setSalesPhone(e.target.value)} placeholder={salesUserId === currentUser.id ? 'Salvato anche nel tuo profilo' : 'Solo per questo contratto'} />
          </label>
        </div>
      ))}

      {company && section('Referente dell\'azienda', (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className={labelCls}>
            <span className={labelText}>Referente *</span>
            <select className={inputCls} value={contactId} onChange={e => pickContact(e.target.value)}>
              {(company.contacts || []).map(c => <option key={c.id} value={c.id}>{c.name}{c.role ? ` (${c.role})` : ''}</option>)}
              <option value="custom">+ Nuovo referente</option>
            </select>
          </label>
          <label className={labelCls}><span className={labelText}>Nome e cognome *</span><input className={inputCls} value={contact.name} disabled={contactId !== 'custom'} onChange={e => setContact({ ...contact, name: e.target.value })} /></label>
          <label className={labelCls}><span className={labelText}>Email</span><input className={inputCls} value={contact.email || ''} disabled={contactId !== 'custom'} onChange={e => setContact({ ...contact, email: e.target.value })} /></label>
          <label className={labelCls}><span className={labelText}>Telefono</span><input className={inputCls} value={contact.phone || ''} disabled={contactId !== 'custom'} onChange={e => setContact({ ...contact, phone: e.target.value })} /></label>
          {contactId === 'custom' && <p className="md:col-span-4 text-[11px] text-slate-500">Il nuovo referente viene aggiunto ai contatti dell'azienda (Dati anagrafici).</p>}
        </div>
      ))}

      {company && section('Destinatario dell\'offerta', (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className={`${labelCls} md:col-span-2`}><span className={labelText}>Spettabile *</span><input className={inputCls} value={recipient.name} onChange={e => setRecipient({ ...recipient, name: e.target.value })} /></label>
            <label className={labelCls}><span className={labelText}>Tel. e Fax</span><input className={inputCls} value={recipient.phone || ''} onChange={e => setRecipient({ ...recipient, phone: e.target.value })} /></label>
          </div>
          {addrFields(recipient, setRecipient)}
          <p className="text-[11px] text-slate-500">Presi dai Dati anagrafici dell'azienda (sede legale): i dati mancanti si scrivono qui.</p>
        </>
      ))}

      {section('Bando e importi', (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className={labelCls}>
            <span className={labelText}>Bando *</span>
            <select className={inputCls} value={bandoId} onChange={e => pickBando(e.target.value)}>
              <option value="">Scegli…</option>
              {[...bandi].sort((a, b) => a.title.localeCompare(b.title, 'it')).map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
              <option value="manual">Altro (scrivi il nome)</option>
            </select>
          </label>
          <label className={`${labelCls} md:col-span-2`}>
            <span className={labelText}>Nome del bando nel contratto *</span>
            <input className={inputCls} value={bandoTitle} onChange={e => setBandoTitle(e.target.value)} placeholder="Es. Bando SI4.0 2026" />
          </label>
          <label className={labelCls}><span className={labelText}>Importo atteso del progetto (€)</span><input type="number" min="0" step="0.01" className={inputCls} value={projectAmount} onChange={e => setProjectAmount(e.target.value)} /></label>
          <label className={labelCls}><span className={labelText}>Modulo 1 – compenso fisso (€, IVA esclusa) *</span><input type="number" min="0" step="0.01" className={inputCls} value={module1Fee} onChange={e => setModule1Fee(e.target.value)} /></label>
        </div>
      ))}

      {section('Moduli 2 e 3 – percentuali', (
        <div className="space-y-3">
          {rules.map((r, i) => (
            <div key={i} className="border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <label className={labelCls}>
                  <span className={labelText}>Percentuale su</span>
                  <select className={inputCls} value={r.base} onChange={e => updateRule(i, { base: e.target.value as ContractFeeBase })}>
                    {FEE_BASES.map(b => <option key={b.id} value={b.id} disabled={b.id !== r.base && rules.some(x => x.base === b.id)}>{b.label}</option>)}
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer pb-1.5">
                  <input type="checkbox" className="accent-[#1F3A5F]" checked={r.tiered} onChange={e => updateRule(i, {
                    tiered: e.target.checked,
                    tiers: e.target.checked ? [{ upTo: '', percent: '' }, { upTo: '', percent: r.tiers[r.tiers.length - 1]?.percent || '' }] : [{ upTo: '', percent: r.tiers[0]?.percent || '' }],
                  })} />
                  A scaglioni (progressivi)
                </label>
                {rules.length > 1 && (
                  <button type="button" onClick={() => setRules(rules.filter((_, j) => j !== i))} className="ml-auto p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Togli questa base"><Trash2 className="w-3.5 h-3.5" /></button>
                )}
              </div>
              {r.tiers.map((t, k) => {
                const last = k === r.tiers.length - 1;
                const prev = k > 0 ? r.tiers[k - 1].upTo : '';
                return (
                  <div key={k} className="flex flex-wrap items-center gap-2 text-xs">
                    {r.tiered && (
                      last
                        ? <span className="w-44 text-slate-600">{prev ? `oltre ${Number(prev).toLocaleString('it-IT')} €` : 'oltre'}</span>
                        : <label className="inline-flex items-center gap-1.5 w-44"><span className="text-slate-600">{k === 0 ? 'fino a' : `da ${prev ? Number(prev).toLocaleString('it-IT') : '…'} a`}</span><input type="number" min="0" step="0.01" className={`${inputCls} w-28`} value={t.upTo} onChange={e => updateTier(i, k, { upTo: e.target.value })} /><span>€</span></label>
                    )}
                    <input type="number" min="0" max="100" step="0.01" className={`${inputCls} w-24`} value={t.percent} onChange={e => updateTier(i, k, { percent: e.target.value })} placeholder="%" />
                    <span>%</span>
                    {r.tiered && !last && r.tiers.length > 2 && (
                      <button type="button" onClick={() => updateRule(i, { tiers: r.tiers.filter((_, x) => x !== k) })} className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer" title="Togli lo scaglione"><Trash2 className="w-3 h-3" /></button>
                    )}
                  </div>
                );
              })}
              {r.tiered && (
                <button type="button" onClick={() => updateRule(i, { tiers: [...r.tiers.slice(0, -1), { upTo: '', percent: '' }, r.tiers[r.tiers.length - 1]] })} className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F3A5F] hover:underline cursor-pointer">
                  <Plus className="w-3 h-3" /> Aggiungi scaglione
                </button>
              )}
            </div>
          ))}
          {rules.length < FEE_BASES.length && (
            <button type="button" onClick={() => setRules([...rules, { base: FEE_BASES.find(b => !rules.some(r => r.base === b.id))!.id, tiered: false, tiers: [{ upTo: '', percent: '' }] }])} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Aggiungi un'altra base (es. finanziamento agevolato)
            </button>
          )}
          {(() => {
            try {
              const feeRules = rules.map(draftToRule);
              if (feeRules.every(r => validateFeeRule(r) === null)) {
                return <p className="text-[11px] text-slate-600">Nel contratto: <em>{describeFeeRules(feeRules)}</em></p>;
              }
            } catch { /* anteprima non disponibile finché i dati sono incompleti */ }
            return null;
          })()}
        </div>
      ))}

      {section('Condizioni', (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className={labelCls}><span className={labelText}>Validità offerta</span><input className={inputCls} value={conditions.validity} onChange={e => setConditions({ ...conditions, validity: e.target.value })} /></label>
          <label className={labelCls}><span className={labelText}>Pagamento</span><input className={inputCls} value={conditions.payment} onChange={e => setConditions({ ...conditions, payment: e.target.value })} /></label>
          <label className={labelCls}><span className={labelText}>Ritardi</span><input className={inputCls} value={conditions.delays || ''} onChange={e => setConditions({ ...conditions, delays: e.target.value })} /></label>
          <label className={labelCls}><span className={labelText}>Esclusioni</span><input className={inputCls} value={conditions.exclusions} onChange={e => setConditions({ ...conditions, exclusions: e.target.value })} /></label>
        </div>
      ))}

      {company && section('Dati di fatturazione', (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label className={`${labelCls} md:col-span-2`}><span className={labelText}>Ragione sociale / Nome e cognome</span><input className={inputCls} value={billing.name} onChange={e => setBilling({ ...billing, name: e.target.value })} /></label>
            <label className={labelCls}><span className={labelText}>Codice fiscale / Partita IVA</span><input className={inputCls} value={billing.taxCode || ''} onChange={e => setBilling({ ...billing, taxCode: e.target.value })} /></label>
            <label className={labelCls}><span className={labelText}>Codice destinatario</span><input className={inputCls} value={billing.recipientCode || ''} onChange={e => setBilling({ ...billing, recipientCode: e.target.value.toUpperCase() })} /></label>
            <label className={`${labelCls} md:col-span-2`}><span className={labelText}>PEC</span><input className={inputCls} value={billing.pec || ''} onChange={e => setBilling({ ...billing, pec: e.target.value })} /></label>
          </div>
          {addrFields(billing, setBilling)}
          <p className="text-[11px] text-slate-500">Presi dai Dati anagrafici: i dati mancanti si scrivono qui.</p>
        </>
      ))}

      {section('Firma', (
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" className="accent-[#1F3A5F]" checked={signature === 'autografa'} onChange={() => setSignature('autografa')} /> Firma autografa</label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" className="accent-[#1F3A5F]" checked={signature === 'digitale'} onChange={() => setSignature('digitale')} /> Firma digitale</label>
          </div>
          {signature === 'digitale' ? (
            <label className={`${labelCls} md:w-1/2`}>
              <span className={labelText}>Firmato digitalmente da (nome e cognome)</span>
              <input className={inputCls} value={signerName} onChange={e => setSignerName(e.target.value)} placeholder={contact.name || 'Nome e cognome'} />
              <span className="text-[11px] text-slate-500">Nel contratto: "Firmato digitalmente da {signerName || contact.name || '…'} per {company?.companyName || '…'}".</span>
            </label>
          ) : (
            <p className="text-[11px] text-slate-500">Nel riquadro di accettazione restano: Firma del Cliente per Accettazione, Data e Timbro.</p>
          )}
        </div>
      ))}

      {error && <p className="text-xs font-semibold text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Annulla</button>
        <button type="button" disabled={saving} onClick={submit} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs bg-[#B8862E] hover:bg-[#9E7124] text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {initial ? 'Salva e rigenera il PDF' : 'Crea contratto e PDF'}
        </button>
      </div>
    </div>
  );
};
