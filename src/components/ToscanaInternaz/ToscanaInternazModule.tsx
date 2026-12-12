import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Calculator, CheckCircle2, ChevronDown, Coins, FileSpreadsheet, RefreshCw, Shield, Globe2, Loader2, Pencil, Search, Trash2, XCircle } from 'lucide-react';
import { AppUser, CompanySizeCategory, ManagedCompany, ToscanaInternazFinancials, ToscanaInternazSimulation } from '../../types';
import { ToscanaFinancialsModal } from './ToscanaFinancialsModal';
import { ToscanaContributionFrame, ToscanaCostsFrame } from './ToscanaCostsFrame';
import { ToscanaScoringFrame } from './ToscanaScoringFrame';
import { FormattedNumberInput, formatIntegerItalian } from '../common/FormattedNumberInput';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { deMinimisCapacityOf } from '../../utils/toscanaDeMinimis';
import { AtecoPicker } from '../Companies/AtecoPicker';
import { deleteToscanaInternazSimulation, saveToscanaInternazSimulation } from '../../firebase';
import { hasFullAccess } from '../../utils/accessControl';
import {
  defaultsFromCompany, evaluateToscanaEligibility, financialsDefaults, normalizeAteco, TOSCANA_INTERNAZ_TITLE,
  TOSCANA_REQUIREMENTS, toscanaSimulationsOf,
} from '../../utils/toscanaInternaz';

export interface ToscanaPendingAction {
  companyId: string;
  simulationId: string;
  mode: 'view' | 'edit';
}

interface ToscanaInternazModuleProps {
  currentUser: AppUser;
  companies: ManagedCompany[];
  /** Simulazione da aprire (dall'elenco delle simulazioni). */
  pendingAction?: ToscanaPendingAction;
  onPendingActionHandled: () => void;
  /** Torna all'elenco delle simulazioni. */
  onBackToList: () => void;
  /** Apre il calcolo De Minimis dell'azienda (come da SIMEST). */
  onCalculateDeMinimis?: (company: ManagedCompany) => void;
}

const normVat = (v?: string) => String(v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
/** Voci del menu Dimensione d'impresa. */
const SIZE_OPTIONS: { value: CompanySizeCategory; label: string }[] = [
  { value: 'micro', label: 'Micro' },
  { value: 'piccola', label: 'Piccola' },
  { value: 'media', label: 'Media' },
  { value: 'grande', label: 'Grande' },
];

const itDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '—');
const inputCls = 'w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E] bg-white';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';

type Draft = Omit<ToscanaInternazSimulation, 'eligible'>;

/**
 * Simulazione "Internazionalizzazione - Regione Toscana 2026". Per ora i criteri di ammissibilità:
 * ATECO (Allegato A, DGR 704/2025), dimensione (micro, piccola o media) e requisiti dichiarati.
 */
export const ToscanaInternazModule: React.FC<ToscanaInternazModuleProps> = ({ currentUser, companies, pendingAction, onPendingActionHandled, onBackToList, onCalculateDeMinimis }) => {
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [mode, setMode] = useState<'view' | 'edit'>('edit');
  const [search, setSearch] = useState('');
  const [known, setKnown] = useState<ReadonlySet<string> | null>(null);
  const [descriptions, setDescriptions] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // Finestra dei dati di bilancio: dal pulsante "Dati di bilancio" del riquadro dei criteri.
  const [financialsModal, setFinancialsModal] = useState<'edit' | 'view' | null>(null);
  // Riquadro dei criteri aperto o chiuso (restano titolo ed esito) e riquadri successivi mostrati: solo
  // con l'azienda ammissibile, dopo "Salva e continua" (o riaprendo una simulazione ammissibile).
  const [criteriaOpen, setCriteriaOpen] = useState(true);
  const [continued, setContinued] = useState(false);
  const prevEligible = useRef<boolean | null>(null);

  // Elenco ISTAT delle sottocategorie ATECO 2025 (caricato solo qui, come nei Dati anagrafici).
  useEffect(() => {
    let alive = true;
    import('../../data/ateco2025').then(m => {
      if (!alive) return;
      setKnown(new Set(m.ATECO_2025.map(([c]) => c)));
      setDescriptions(new Map(m.ATECO_2025.map(([c, d]) => [c, d])));
    });
    return () => { alive = false; };
  }, []);

  const company = companies.find(c => c.id === companyId) || null;
  const simulations = useMemo(() => toscanaSimulationsOf(company), [company]);

  const openNew = (c: ManagedCompany) => {
    const defaults = defaultsFromCompany(c);
    setCompanyId(c.id);
    setDraft({
      id: 'tosc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      createdAt: new Date().toISOString(),
      ...defaults,
      deMinimisAvailable: deMinimisCapacityOf(c),
      requirements: {},
    });
    setMode('edit');
    setMessage(null);
    setFinancialsModal(null);
    setCriteriaOpen(true);
    setContinued(false);
    prevEligible.current = null;
  };

  const openExisting = (c: ManagedCompany, sim: ToscanaInternazSimulation, m: 'view' | 'edit') => {
    const { eligible, ...rest } = sim;
    setCompanyId(c.id);
    setDraft({ ...rest, requirements: { ...(sim.requirements || {}) } });
    setMode(m);
    setMessage(null);
    setFinancialsModal(null);
    setCriteriaOpen(!eligible);
    setContinued(Boolean(eligible));
    prevEligible.current = Boolean(eligible);
  };

  // Simulazione chiesta dall'elenco.
  useEffect(() => {
    if (!pendingAction) return;
    const c = companies.find(x => x.id === pendingAction.companyId);
    const sim = c?.toscanaInternazSimulations?.[pendingAction.simulationId];
    if (c && sim) openExisting(c, sim, pendingAction.mode);
    onPendingActionHandled();
  }, [pendingAction]);

  const result = draft && known ? evaluateToscanaEligibility(draft, known) : null;
  const readOnly = mode === 'view';

  // Diventando ammissibile il riquadro dei criteri si chiude; non più ammissibile, i riquadri successivi spariscono.
  useEffect(() => {
    const eligible = result?.eligible;
    if (eligible === undefined) return;
    if (eligible && prevEligible.current === false) setCriteriaOpen(false);
    if (!eligible) { setContinued(false); setCriteriaOpen(true); }
    prevEligible.current = eligible;
  }, [result?.eligible]);

  const persist = async (base: Draft) => {
    if (!company || !result) return;
    const code = normalizeAteco(base.atecoCode) || base.atecoCode.trim();
    await saveToscanaInternazSimulation(company.id, {
      ...base,
      atecoCode: code,
      ...(descriptions.get(code) ? { atecoDescription: descriptions.get(code) } : {}),
      eligible: result.eligible,
      savedAt: new Date().toISOString(),
      savedById: currentUser.id,
      savedByName: currentUser.name || currentUser.email,
    });
  };

  /** Salva; con "Salva e continua" (azienda ammissibile) mostra i riquadri successivi e resta in modifica. */
  const save = async (andContinue = false) => {
    if (!company || !draft || !result) return;
    setSaving(true);
    setMessage(null);
    try {
      await persist(draft);
      if (andContinue) setContinued(true);
      else setMode('view');
      setMessage({ ok: true, text: 'Simulazione salvata.' });
    } catch (e: any) {
      setMessage({ ok: false, text: e?.message && !/permission/i.test(e.message) ? e.message : 'Salvataggio non riuscito.' });
    } finally {
      setSaving(false);
    }
  };

  const saveFinancials = async (financials: ToscanaInternazFinancials) => {
    if (!draft) return;
    const next = { ...draft, financials };
    await persist(next);
    setDraft(next);
    setFinancialsModal(null);
    setMessage({ ok: true, text: 'Simulazione e dati di bilancio salvati.' });
  };

  const remove = async () => {
    if (!company || !draft || !window.confirm('Eliminare questa simulazione?')) return;
    try {
      await deleteToscanaInternazSimulation(company.id, draft.id);
      setDraft(null);
      setMessage({ ok: true, text: 'Simulazione eliminata.' });
    } catch {
      setMessage({ ok: false, text: 'Eliminazione non riuscita.' });
    }
  };

  // ------------------------------------------------------------------ scelta dell'azienda
  if (!company || !draft) {
    const q = search.trim().toLowerCase();
    const qVat = normVat(search);
    const list = [...companies]
      .filter(c => !q || c.companyName.toLowerCase().includes(q) || (qVat && normVat(c.vatNumber).includes(qVat)))
      .sort((a, b) => a.companyName.localeCompare(b.companyName, 'it'));
    const looksLikeVat = /^\d{11}$/.test(qVat) || /^[A-Z0-9]{16}$/.test(qVat);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-serif font-bold text-[#12202F] flex items-center gap-2"><Globe2 className="w-5 h-5 text-[#1F3A5F]" /> {TOSCANA_INTERNAZ_TITLE}</h2>
          <button type="button" onClick={onBackToList} className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F3A5F] hover:underline cursor-pointer"><ArrowLeft className="w-3.5 h-3.5" /> Elenco delle simulazioni</button>
        </div>
        {message && <div className={`px-3 py-2 rounded-lg border text-xs ${message.ok ? 'bg-[#ECF4EE] border-[#88B792] text-[#2F5637]' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>{message.text}</div>}
        <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
          <label className="block">
            <span className={labelCls}>Partita IVA / codice fiscale o nome dell'azienda</span>
            <span className="relative block">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca nel portfolio" className={`${inputCls} pl-8`} />
            </span>
          </label>
          {looksLikeVat && list.length === 0 && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Questa partita IVA non è nel portfolio: aggiungi prima l'azienda da "Portfolio aziende", poi torna qui.
            </p>
          )}
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Aziende in portfolio ({list.length})</p>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-[28rem] overflow-y-auto">
            {list.length === 0 && <p className="p-4 text-center text-xs text-slate-400">Nessuna azienda.</p>}
            {list.map(c => {
              const count = Object.keys(c.toscanaInternazSimulations || {}).length;
              return (
                <button key={c.id} type="button" onClick={() => openNew(c)} className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-[#F0F2EF] cursor-pointer">
                  <span className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-4 h-4 text-[#1F3A5F] shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 truncate">{c.companyName}</span>
                      <span className="block text-[11px] text-slate-500 font-mono">{c.vatNumber}</span>
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-500 shrink-0">{count > 0 ? `${count} simulazion${count === 1 ? 'e' : 'i'}` : 'Nuova simulazione'}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ simulazione
  const set = (patch: Partial<Draft>) => setDraft(d => (d ? { ...d, ...patch } : d));
  const atecoBadge = !result ? null : {
    ammissibile: { cls: 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]', text: 'ATECO ammissibile' },
    non_ammissibile: { cls: 'bg-rose-50 text-rose-700 border-rose-200', text: 'ATECO non ammissibile' },
    non_trovato: { cls: 'bg-amber-50 text-amber-800 border-amber-200', text: 'Non è un codice ATECO 2025: verificalo' },
    mancante: { cls: 'bg-amber-50 text-amber-800 border-amber-200', text: 'Codice ATECO da indicare' },
  }[result.ateco];
  const calculatedSize = company.companySizeAnalysis;
  const deMinimisCapacity = deMinimisCapacityOf(company);
  const latestMcc = company.mccRatingHistory?.[0] || company.mccRatingAnalysis;
  const canCalculateDeMinimis = Boolean(onCalculateDeMinimis) && getCollaboratorPermissions(currentUser).canManageDeMinimis;
  const euro = (v?: number) => (typeof v === 'number' ? `${formatIntegerItalian(v)} €` : '—');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-serif font-bold text-[#12202F] flex items-center gap-2"><Globe2 className="w-5 h-5 text-[#1F3A5F]" /> {TOSCANA_INTERNAZ_TITLE}</h2>
          <p className="text-xs text-slate-600">{company.companyName} · <span className="font-mono">{company.vatNumber}</span></p>
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={() => { setDraft(null); setCompanyId(null); setMessage(null); }} className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F3A5F] hover:underline cursor-pointer"><ArrowLeft className="w-3.5 h-3.5" /> Altra azienda</button>
          <button type="button" onClick={onBackToList} className="text-xs font-semibold text-[#1F3A5F] hover:underline cursor-pointer">Elenco delle simulazioni</button>
        </div>
      </div>

      {message && <div className={`px-3 py-2 rounded-lg border text-xs ${message.ok ? 'bg-[#ECF4EE] border-[#88B792] text-[#2F5637]' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>{message.text}</div>}

      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Criteri di ammissibilità</p>
          <button
            type="button"
            onClick={() => setCriteriaOpen(o => !o)}
            aria-expanded={criteriaOpen}
            title={criteriaOpen ? 'Chiudi i criteri' : 'Apri i criteri'}
            className="p-1 rounded-lg text-[#1F3A5F] hover:bg-[#EBF1F8] cursor-pointer"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${criteriaOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {criteriaOpen && (<>
        {/* ATECO */}
        <div className="space-y-1.5">
          {readOnly ? (
            <p className="text-xs"><span className="font-semibold text-slate-700">Codice ATECO:</span> <span className="font-mono">{draft.atecoCode || '—'}</span> {descriptions.get(normalizeAteco(draft.atecoCode)) || draft.atecoDescription || ''}</p>
          ) : (
            <AtecoPicker
              code={draft.atecoCode}
              description={descriptions.get(normalizeAteco(draft.atecoCode)) || ''}
              onChange={code => set({ atecoCode: code })}
              inputClass={inputCls}
              labelClass={labelCls}
            />
          )}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {atecoBadge && <span className={`inline-block px-2 py-0.5 rounded-full border font-semibold ${atecoBadge.cls}`}>{atecoBadge.text}</span>}
            <span className="text-slate-500">
              Allegato A, DGR Toscana 704/2025.{' '}
              {normalizeAteco(company.atecoCode) && normalizeAteco(company.atecoCode) === normalizeAteco(draft.atecoCode) ? 'Codice dai Dati anagrafici.' : !company.atecoCode ? 'Nei Dati anagrafici non c\'è un ATECO.' : ''}
            </span>
          </div>
        </div>

        {/* Dimensione */}
        <div className="space-y-1.5 max-w-sm">
          <label className={labelCls}>Dimensione d'impresa</label>
          {readOnly ? (
            <p className="text-xs">{SIZE_OPTIONS.find(o => o.value === draft.size)?.label || '—'}</p>
          ) : (
            <select value={draft.size} onChange={e => set({ size: e.target.value as CompanySizeCategory | '', sizeFromCalculation: Boolean(calculatedSize && e.target.value === calculatedSize.category) })} className={`${inputCls} cursor-pointer`}>
              <option value="">Da indicare</option>
              {SIZE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
        </div>

        {/* Requisiti */}
        <div className="space-y-1.5">
          <p className={labelCls}>Requisiti</p>
          {TOSCANA_REQUIREMENTS.map(r => (
            <label key={r.key} className={`flex items-start gap-2 text-xs ${readOnly ? '' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                checked={Boolean(draft.requirements[r.key])}
                disabled={readOnly}
                onChange={e => set({ requirements: { ...draft.requirements, [r.key]: e.target.checked } })}
                className="mt-0.5 w-4 h-4 accent-[#1F3A5F]"
              />
              <span className="text-slate-800">{r.label}</span>
            </label>
          ))}
        </div>

        {/* Note */}
        <label className="block">
          <span className={labelCls}>Note</span>
          {readOnly
            ? <p className="text-xs text-slate-700 whitespace-pre-wrap">{draft.notes || '—'}</p>
            : <textarea value={draft.notes || ''} onChange={e => set({ notes: e.target.value })} rows={2} className={inputCls} />}
        </label>
        </>)}

        {/* Esito */}
        {!result ? (
          <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Caricamento dell'elenco ATECO…</p>
        ) : result.eligible ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#ECF4EE] border border-[#88B792]">
            <span className="flex items-center gap-2 text-[#2F5637] text-sm font-semibold"><CheckCircle2 className="w-4 h-4" /> L'azienda risulta ammissibile.</span>
            <span className="flex flex-wrap gap-2">
              {(!readOnly || draft.financials) && (
                <button type="button" onClick={() => setFinancialsModal(readOnly ? 'view' : 'edit')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#1F3A5F] bg-white border border-[#D6DCD4] hover:bg-[#EBF1F8] cursor-pointer">
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Dati di bilancio
                </button>
              )}
              {!readOnly && !continued && (
                <button type="button" disabled={saving} onClick={() => save(true)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-60 cursor-pointer">
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />} Salva e continua
                </button>
              )}
            </span>
          </div>
        ) : (
          <div className="px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1">
            <p className="flex items-center gap-2 text-sm font-semibold"><XCircle className="w-4 h-4" /> Non ammissibile, per ora</p>
            <ul className="list-disc pl-5 space-y-0.5">{result.reasons.map(r => <li key={r}>{r}</li>)}</ul>
          </div>
        )}

      </div>

      {result?.eligible && continued && (<>
      <ToscanaContributionFrame companyName={company.companyName} vatNumber={company.vatNumber} costs={draft.costs} size={draft.size} deMinimisAvailable={draft.deMinimisAvailable} financials={draft.financials} scoring={draft.scoring} />
      {/* De Minimis disponibile */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[#D6DCD4]">
          <div className="w-8 h-8 rounded-lg bg-[#1F3A5F] text-white flex items-center justify-center shrink-0"><Shield className="w-4 h-4" /></div>
          <h3 className="text-sm font-bold text-[#12202F] flex flex-wrap items-center gap-2">
            Importo De Minimis disponibile
            <span className="text-[11px] font-semibold text-[#1F3A5F] bg-[#EBF1F8] border border-[#D6DCD4] px-2 py-0.5 rounded-full">Reg. UE 2023/2831</span>
          </h3>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 flex-wrap">
          <label htmlFor="toscana-deminimis" className="text-xs font-bold uppercase tracking-wider text-[#12202F] flex items-center gap-1.5">
            <Coins className="w-4 h-4 text-[#B8862E]" /> Importo De Minimis disponibile (€)
          </label>
          {!readOnly && (
            <div className="flex items-center gap-2.5 flex-wrap">
              {deMinimisCapacity !== undefined && (
                <button type="button" onClick={() => set({ deMinimisAvailable: deMinimisCapacity })} title={`Capienza residua dell'ultimo calcolo De Minimis (${euro(deMinimisCapacity)})`} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer">
                  <RefreshCw className="w-3.5 h-3.5" /> Aggiorna all'ultimo calcolo De Minimis
                </button>
              )}
              {onCalculateDeMinimis && (
                <button type="button" disabled={!canCalculateDeMinimis} onClick={() => canCalculateDeMinimis && onCalculateDeMinimis(company)} title={canCalculateDeMinimis ? 'Calcola il De Minimis con il Registro Nazionale Aiuti (RNA)' : undefined} className={`inline-flex items-center gap-1 text-[11px] font-bold ${canCalculateDeMinimis ? 'text-[#3C6E47] hover:text-[#2F5637] hover:underline cursor-pointer' : 'opacity-50 cursor-not-allowed text-slate-400'}`}>
                  <Calculator className="w-3.5 h-3.5" /> Calcola De Minimis
                </button>
              )}
            </div>
          )}
        </div>
        {readOnly ? (
          <p className="text-sm font-mono font-bold text-[#12202F]">{euro(draft.deMinimisAvailable)}</p>
        ) : (
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono font-bold text-sm z-10">€</span>
            <FormattedNumberInput
              id="toscana-deminimis"
              value={draft.deMinimisAvailable}
              onChange={val => set({ deMinimisAvailable: val })}
              placeholder=""
              className="w-full pl-8 pr-4 py-2.5 rounded-lg bg-white border border-[#D6DCD4] focus:border-[#1F3A5F] focus:ring-2 focus:ring-[#1F3A5F]/20 text-sm font-mono font-bold text-[#12202F] outline-none"
            />
          </div>
        )}
        {deMinimisCapacity === undefined
          ? <p className="text-[11px] text-slate-500">Il De Minimis di questa azienda non è ancora stato calcolato.</p>
          : !readOnly && draft.deMinimisAvailable !== deMinimisCapacity && (
            <p className="text-[11px] text-slate-500">Ultimo calcolo De Minimis: {euro(deMinimisCapacity)} disponibili.</p>
          )}
      </div>

      <ToscanaCostsFrame costs={draft.costs} size={draft.size} deMinimisAvailable={draft.deMinimisAvailable} financials={draft.financials} readOnly={readOnly} onChange={costs => set({ costs })} />
      <ToscanaScoringFrame scoring={draft.scoring} costs={draft.costs} size={draft.size} deMinimisAvailable={draft.deMinimisAvailable} financials={draft.financials} readOnly={readOnly} onChange={scoring => set({ scoring })} />
      </>)}

      <div className="flex flex-wrap justify-end gap-2">
          {readOnly ? (
            <>
              {hasFullAccess(currentUser) && company.toscanaInternazSimulations?.[draft.id] && (
                <button type="button" onClick={remove} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> Elimina</button>
              )}
              <button type="button" onClick={() => setMode('edit')} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white cursor-pointer"><Pencil className="w-3.5 h-3.5" /> Modifica</button>
            </>
          ) : (
            <button type="button" disabled={saving || !result} onClick={() => save()} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-60 cursor-pointer">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salva simulazione
            </button>
          )}
      </div>

      {financialsModal && (
        <ToscanaFinancialsModal
          companyName={company.companyName}
          initial={financialsDefaults(company, draft.financials)}
          sourceNote={!draft.financials && latestMcc ? `Rating MCC del ${latestMcc.date || itDate(latestMcc.savedAt)}` : undefined}
          readOnly={financialsModal === 'view'}
          onSave={saveFinancials}
          onClose={() => setFinancialsModal(null)}
        />
      )}

      {/* Altre simulazioni dell'azienda */}
      {simulations.length > 0 && (
        <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Simulazioni di {company.companyName}</p>
          {simulations.map(s => (
            <button key={s.id} type="button" onClick={() => openExisting(company, s, 'view')} className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs cursor-pointer ${s.id === draft.id ? 'border-[#1F3A5F] bg-[#EBF1F8]' : 'border-slate-200 hover:bg-[#F0F2EF]'}`}>
              <span>{itDate(s.savedAt || s.createdAt)} · {s.savedByName || '—'}</span>
              <span className={`font-semibold ${s.eligible ? 'text-[#2F5637]' : 'text-rose-700'}`}>{s.eligible ? 'Ammissibile' : 'Non ammissibile'}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
