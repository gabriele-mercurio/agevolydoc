import React, { useMemo, useState } from 'react';
import {
  FolderKanban, Lock, Unlock, Pencil, PlayCircle, CheckCircle2, Flag, XCircle, History, ChevronDown, ChevronUp, UserRound, Loader2, Undo2, FileSignature, Mail,
} from 'lucide-react';
import { AppUser, CompanyDocumentChecklist, ContractRecord, ProjectAmounts, ProjectPhase, ProjectPhaseType, ProjectRecord, ProjectUploadNotify } from '../../types';
import {
  availableEvent, closingRequirement, disbursementLabel, isApprovedEditable, isClosed, isDisbursementEditable, needsSubmittedAmounts, openablePhases,
  openPhase, ordinalF, percentOf, reportKey, statusLabel, undoableStep, undoLabel, undoLastStepAction,
} from '../../utils/projectLifecycle';
import { hasFullAccess } from '../../utils/accessControl';
import { AmountsModalConfig, ProjectAmountsModal } from './ProjectAmountsModal';

interface ProjectPanelProps {
  project: ProjectRecord;
  phaseChecklists: CompanyDocumentChecklist[];
  selectedPhaseId: string;
  onSelectPhase: (phaseId: string) => void;
  currentUser: AppUser;
  users: AppUser[];
  // Ogni callback restituisce un messaggio d'errore oppure null se l'azione è andata a buon fine.
  onClosePhase: (phaseId: string, amounts?: ProjectAmounts) => Promise<string | null>;
  onApprove: (amounts: ProjectAmounts) => Promise<string | null>;
  onCompleteSubmitted: (amounts: ProjectAmounts) => Promise<string | null>;
  onDisburse: (amounts: ProjectAmounts) => Promise<string | null>;
  onCloseProject: (reason: string) => Promise<string | null>;
  onUnlock: (target: string) => Promise<string | null>;
  onCorrect: (target: string, amounts: ProjectAmounts) => Promise<string | null>;
  onOpenPhase: (type: ProjectPhaseType) => void; // apre la finestra di apertura fase del modulo
  onUndo: () => Promise<string | null>; // passo indietro, solo amministratore
  // Contratti dell'azienda che si possono associare (solo admin e consulenti; vuoto per gli altri).
  contractOptions: ContractRecord[];
  onSetContract: (contract: ContractRecord | null) => Promise<string | null>;
  // Email ai caricamenti dei clienti (solo admin e consulenti).
  onSetUploadNotify: (value: ProjectUploadNotify) => Promise<string | null>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const eur = (v?: number) => (typeof v === 'number' ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '—');
const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function statusStyle(p: ProjectRecord): string {
  switch (p.status) {
    case 'chiuso_positivo': return 'bg-emerald-50 text-emerald-800 border-emerald-300';
    case 'chiuso_negativo': return 'bg-rose-50 text-rose-800 border-rose-300';
    case 'attesa_esito_domanda':
    case 'attesa_erogazione':
    case 'attesa_erogazione_finale': return 'bg-amber-50 text-amber-800 border-amber-300';
    case 'domanda_approvata':
    case 'parzialmente_erogato': return 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]';
    default: return 'bg-[#EBF1F8] text-[#1F3A5F] border-[#A6BFDC]';
  }
}

const PHASE_BUTTON_LABELS: Record<ProjectPhaseType, string> = {
  domanda: 'Domanda',
  rendicontazione_intermedia: 'Apri rendicontazione intermedia',
  rendicontazione_finale: 'Apri rendicontazione finale',
  altro: 'Apri fase Altro',
};

/** Testata del progetto: stato, importi, fasi, azioni consentite e cronologia. */
export const ProjectPanel: React.FC<ProjectPanelProps> = props => {
  const { project: p, phaseChecklists, selectedPhaseId, onSelectPhase, currentUser, users } = props;
  const [amountsModal, setAmountsModal] = useState<{ config: AmountsModalConfig; run: (a: ProjectAmounts) => Promise<string | null> } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; text: string; withReason?: boolean; run: (reason: string) => Promise<string | null> } | null>(null);
  const [reason, setReason] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [editingContract, setEditingContract] = useState(false);
  const [contractChoice, setContractChoice] = useState('');
  const [contractError, setContractError] = useState<string | null>(null);

  // Email quando un cliente carica un documento
  const [editingNotify, setEditingNotify] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState('');
  const [notifyError, setNotifyError] = useState<string | null>(null);
  const startNotifyEdit = () => {
    setNotifyEnabled(Boolean(p.uploadNotify?.enabled));
    setNotifyEmail(p.uploadNotify?.email || currentUser.email || '');
    setNotifyError(null);
    setEditingNotify(true);
  };
  const saveNotify = async () => {
    const email = notifyEmail.trim().toLowerCase();
    if (notifyEnabled && !EMAIL_RE.test(email)) { setNotifyError("Indica un indirizzo email valido."); return; }
    setBusy(true);
    setNotifyError(null);
    const err = await props.onSetUploadNotify({
      enabled: notifyEnabled,
      email: email || undefined,
      changedAt: new Date().toISOString(),
      changedById: currentUser.id,
      changedByName: currentUser.name || currentUser.email,
    });
    setBusy(false);
    if (err) setNotifyError(err);
    else setEditingNotify(false);
  };

  const saveContract = async () => {
    setBusy(true);
    setContractError(null);
    const err = await props.onSetContract(props.contractOptions.find(c => c.id === contractChoice) || null);
    setBusy(false);
    if (err) setContractError(err);
    else setEditingContract(false);
  };

  const isFull = hasFullAccess(currentUser);
  const isAdmin = currentUser.role === 'admin';
  const current = openPhase(p);
  const event = availableEvent(p);
  const closed = isClosed(p);
  const undo = isAdmin ? undoableStep(p) : null;
  const checklistOf = (id: string) => phaseChecklists.find(c => c.id === id);
  const canClosePhase = (ph: ProjectPhase) =>
    isFull || (checklistOf(ph.id)?.assignedCollaboratorIds || []).includes(currentUser.id);
  const nameOf = (id: string) => users.find(u => u.id === id)?.name;
  const technicians = (ph: ProjectPhase) =>
    (checklistOf(ph.id)?.assignedCollaboratorIds || []).map(id => nameOf(id)).filter(Boolean).join(', ');
  const progress = (ph: ProjectPhase) => {
    const items = checklistOf(ph.id)?.items || [];
    const applicable = items.filter(i => i.status !== 'non_applicabile').length;
    const verified = items.filter(i => i.status === 'verificato').length;
    return applicable ? Math.round((verified / applicable) * 100) : 0;
  };

  // Rendicontazioni in ordine: 1, 2, ..., finale.
  const reportKeys = useMemo(() => {
    const keys = new Set([...Object.keys(p.reportRequests || {}), ...Object.keys(p.disbursements || {})]);
    return Array.from(keys).sort((a, b) => (a === 'finale' ? 1 : b === 'finale' ? -1 : Number(a) - Number(b)));
  }, [p]);
  const reportName = (key: string) => (key === 'finale' ? 'Rendicontazione finale' : `${cap(ordinalF(Number(key)))} rendicontazione`);
  const totalReported = Object.values(p.reportRequests || {}).reduce((sum, r) => sum + (r.investment || 0), 0);
  const totalDisbursed: ProjectAmounts = Object.values(p.disbursements || {}).reduce<ProjectAmounts>((acc, d) => ({
    contribution: (acc.contribution || 0) + (d.contribution || 0),
    financing: (acc.financing || 0) + (d.financing || 0),
    esl: (acc.esl || 0) + (d.esl || 0),
  }), {});

  const history = (upTo?: string) => reportKeys
    .filter(k => k !== upTo)
    .flatMap(k => [
      ...(p.reportRequests?.[k] ? [{ label: `${reportName(k)} — rendicontato / richiesto`, amounts: p.reportRequests[k] }] : []),
      ...(p.disbursements?.[k] ? [{ label: `${disbursementLabel(k)} — erogato`, amounts: p.disbursements[k] }] : []),
    ]);

  // ---------------- azioni ----------------
  const askClosePhase = (ph: ProjectPhase) => {
    const need = closingRequirement(ph);
    if (need === 'none') {
      setConfirm({
        title: `Chiudere la fase ${ph.label}?`,
        text: 'La fase Altro non cambia lo stato del progetto.',
        run: () => props.onClosePhase(ph.id),
      });
      return;
    }
    if (need === 'submitted') {
      setAmountsModal({
        config: {
          title: 'Chiudi la Domanda: domanda presentata',
          description: "Indica gli importi della domanda presentata. Il progetto passa in 'Attesa esito domanda'.",
          confirmLabel: 'Domanda presentata',
          withInvestment: true,
          initial: p.submitted,
        },
        run: a => props.onClosePhase(ph.id, a),
      });
      return;
    }
    const key = reportKey(ph);
    setAmountsModal({
      config: {
        title: `Chiudi la ${ph.label.toLowerCase()}`,
        description: "Indica l'importo rendicontato (in percentuale sull'importo del progetto approvato) e il contributo e/o il finanziamento richiesti.",
        confirmLabel: 'Chiudi rendicontazione',
        withInvestment: true,
        investmentLabel: 'Importo rendicontato',
        initial: p.reportRequests?.[key],
        reference: p.approved,
        referenceLabel: 'Ammesso',
        history: history(key),
      },
      run: a => props.onClosePhase(ph.id, a),
    });
  };

  const askEvent = () => {
    if (!event) return;
    if (event.type === 'approve') {
      setAmountsModal({
        config: {
          title: 'Domanda approvata',
          description: 'Conferma o modifica gli importi ammessi.',
          confirmLabel: 'Conferma approvazione',
          withInvestment: true,
          initial: p.submitted,
          reference: p.submitted,
          referenceLabel: 'Presentato',
          lockNotice: "Dopo la conferma gli importi ammessi non sono più modificabili (solo l'amministratore può sbloccarli).",
        },
        run: props.onApprove,
      });
      return;
    }
    setAmountsModal({
      config: {
        title: disbursementLabel(event.key),
        description: 'Conferma gli importi erogati (proposti quelli richiesti in rendicontazione).',
        confirmLabel: `Conferma ${disbursementLabel(event.key).toLowerCase()}`,
        withInvestment: false,
        initial: p.reportRequests?.[event.key],
        reference: p.approved,
        referenceLabel: 'Ammesso',
        history: history(event.key),
        lockNotice: "Dopo la conferma gli importi erogati non sono più modificabili (solo l'amministratore può sbloccarli).",
      },
      run: props.onDisburse,
    });
  };

  const askCorrect = (target: string) => {
    setAmountsModal({
      config: {
        title: target === 'approved' ? 'Correggi gli importi ammessi' : `Correggi la ${disbursementLabel(target).toLowerCase()}`,
        confirmLabel: 'Salva e blocca',
        withInvestment: target === 'approved',
        initial: target === 'approved' ? p.approved : p.disbursements?.[target],
        reference: target === 'approved' ? undefined : p.approved,
        referenceLabel: 'Ammesso',
        lockNotice: 'Al salvataggio gli importi tornano bloccati.',
      },
      run: a => props.onCorrect(target, a),
    });
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    setConfirmError(null);
    const err = await confirm.run(reason);
    setBusy(false);
    if (err) setConfirmError(err);
    else { setConfirm(null); setReason(''); }
  };

  // Conferma del passo indietro: dice in che stato torna il progetto e che cosa si toglie.
  const askUndo = () => {
    if (!undo) return;
    const preview = undoLastStepAction(p, { id: currentUser.id, name: currentUser.name, isAdmin: true }, new Date().toISOString());
    if ('error' in preview) return;
    const phaseChk = undo.kind === 'cancel_phase' ? checklistOf(undo.phase.id) : undefined;
    const withFiles = (phaseChk?.items || []).filter(i => i.uploadedFile || i.signedFile).length;
    const dropped = undo.kind === 'cancel_phase'
      ? ` La fase viene tolta dal progetto e la sua check-list eliminata (${phaseChk?.items.length || 0} documenti, ${withFiles} con file). I documenti societari (es. la visura) restano nell'anagrafica dell'azienda; gli altri file caricati solo in questa fase vanno persi.`
      : undo.kind === 'reopen_phase'
      ? (undo.phase.type === 'altro' ? '' : ' Gli importi registrati alla chiusura della fase vengono tolti: li reinserisci quando la richiudi.')
      : undo.kind === 'closure'
        ? ' Si riaprono anche le fasi chiuse insieme al progetto.'
        : ' Gli importi confermati con questo evento vengono tolti: li reinserisci registrandolo di nuovo.';
    setConfirm({
      title: `${undoLabel(undo)}?`,
      text: `Il progetto torna in "${statusLabel(preview.project.status, preview.project.statusNumber)}".${dropped} Il passo resta nella cronologia.`,
      run: () => props.onUndo(),
    });
  };

  const lockButtons = (target: string, editable: boolean) => (
    isAdmin && !closed ? (
      editable ? (
        <button type="button" onClick={() => askCorrect(target)} className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1F3A5F] hover:underline cursor-pointer" title="Correggi e blocca di nuovo">
          <Pencil className="w-3 h-3" /> Correggi
        </button>
      ) : (
        <button type="button" onClick={() => props.onUnlock(target)} className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-500 hover:text-[#1F3A5F] cursor-pointer" title="Sblocca (solo amministratore)">
          <Unlock className="w-3 h-3" /> Sblocca
        </button>
      )
    ) : <Lock className="w-3 h-3 text-slate-400" aria-label="Bloccato" />
  );

  const amountRow = (label: string, a: ProjectAmounts | undefined, opts: { withInvestment?: boolean; percentBase?: ProjectAmounts; lock?: React.ReactNode } = {}) => (
    <tr className="border-t border-slate-100">
      <td className="py-1.5 pr-2 text-slate-700">
        <span className="inline-flex items-center gap-1">{label} {opts.lock}</span>
      </td>
      <td className="py-1.5 px-2 text-right font-mono">
        {opts.withInvestment ? eur(a?.investment) : ''}
        {opts.withInvestment && opts.percentBase && percentOf(a?.investment, opts.percentBase.investment) && (
          <span className="block text-[10px] text-slate-500">{percentOf(a?.investment, opts.percentBase.investment)}</span>
        )}
      </td>
      <td className="py-1.5 px-2 text-right font-mono">
        {eur(a?.contribution)}
        {opts.percentBase && percentOf(a?.contribution, opts.percentBase.contribution) && (
          <span className="block text-[10px] text-slate-500">{percentOf(a?.contribution, opts.percentBase.contribution)}</span>
        )}
      </td>
      <td className="py-1.5 px-2 text-right font-mono">
        {eur(a?.financing)}
        {opts.percentBase && percentOf(a?.financing, opts.percentBase.financing) && (
          <span className="block text-[10px] text-slate-500">{percentOf(a?.financing, opts.percentBase.financing)}</span>
        )}
      </td>
      <td className="py-1.5 pl-2 text-right font-mono">
        {eur(a?.esl)}
        {opts.percentBase && percentOf(a?.esl, opts.percentBase.esl) && (
          <span className="block text-[10px] text-slate-500">{percentOf(a?.esl, opts.percentBase.esl)}</span>
        )}
      </td>
    </tr>
  );

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-4 space-y-4">
      {/* Intestazione */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-serif font-bold text-[#12202F] flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-[#1F3A5F] shrink-0" /> <span className="truncate">{p.title}</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {p.companyName} · aperto il {fmtDate(p.createdAt)} da {p.createdByName}
          </p>
          {editingContract ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <FileSignature className="w-3.5 h-3.5 text-[#1F3A5F] shrink-0" />
              <select
                value={contractChoice}
                onChange={e => setContractChoice(e.target.value)}
                className="px-2 py-1 bg-white border border-[#D6DCD4] rounded-lg text-[11px] text-slate-800 outline-hidden focus:ring-2 focus:ring-[#B8862E] cursor-pointer"
              >
                <option value="">Nessun contratto</option>
                {props.contractOptions.map(c => (
                  <option key={c.id} value={c.id}>{c.number} · {c.bandoTitle}</option>
                ))}
              </select>
              <button type="button" disabled={busy} onClick={saveContract} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-60 cursor-pointer">Salva</button>
              <button type="button" disabled={busy} onClick={() => setEditingContract(false)} className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Annulla</button>
              {contractError && <span className="text-[11px] text-rose-700">{contractError}</span>}
            </div>
          ) : (p.contractNumber || isFull) && (
            <p className="mt-1 text-[11px] text-slate-600 flex items-center gap-1.5">
              <FileSignature className="w-3.5 h-3.5 text-[#1F3A5F] shrink-0" />
              {p.contractNumber ? <span>Contratto <strong className="font-mono text-[#12202F]">{p.contractNumber}</strong></span> : <span className="text-slate-400">Nessun contratto associato</span>}
              {isFull && (
                <button
                  type="button"
                  onClick={() => { setContractChoice(p.contractId || ''); setContractError(null); setEditingContract(true); }}
                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1F3A5F] hover:underline cursor-pointer"
                >
                  <Pencil className="w-3 h-3" /> {p.contractNumber ? 'Cambia' : 'Associa'}
                </button>
              )}
            </p>
          )}
          {/* Email ai caricamenti dei clienti: la vedono e la cambiano solo admin e consulenti */}
          {isFull && (editingNotify ? (
            <div className="mt-1.5 space-y-1.5 p-2 rounded-lg border border-[#D6DCD4] bg-[#F0F2EF]/60 max-w-md">
              <label className="flex items-center gap-2 text-[11px] text-slate-800 cursor-pointer">
                <input type="checkbox" checked={notifyEnabled} onChange={e => setNotifyEnabled(e.target.checked)} className="w-4 h-4 accent-[#1F3A5F]" />
                Invia un'email quando un cliente carica un documento
              </label>
              {notifyEnabled && (
                <input
                  type="email"
                  value={notifyEmail}
                  onChange={e => setNotifyEmail(e.target.value)}
                  placeholder="indirizzo@dominio.it"
                  aria-label="Indirizzo a cui inviare l'avviso"
                  className="w-full px-2 py-1 bg-white border border-[#D6DCD4] rounded-lg text-[11px] text-slate-800 outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                />
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" disabled={busy} onClick={saveNotify} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#1F3A5F] hover:bg-[#162B47] text-white disabled:opacity-60 cursor-pointer">Salva</button>
                <button type="button" disabled={busy} onClick={() => setEditingNotify(false)} className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Annulla</button>
                {notifyError && <span className="text-[11px] text-rose-700">{notifyError}</span>}
              </div>
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#1F3A5F] shrink-0" />
              {p.uploadNotify?.enabled && p.uploadNotify.email
                ? <span>Email ai caricamenti dei clienti: <strong className="text-[#12202F]">{p.uploadNotify.email}</strong></span>
                : <span className="text-slate-400">Email ai caricamenti dei clienti disattivata</span>}
              <button type="button" onClick={startNotifyEdit} className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1F3A5F] hover:underline cursor-pointer">
                <Pencil className="w-3 h-3" /> {p.uploadNotify?.enabled ? 'Cambia' : 'Attiva'}
              </button>
            </p>
          ))}
        </div>
        <span className={`self-start text-xs font-bold px-2.5 py-1 rounded-full border ${statusStyle(p)}`}>
          {statusLabel(p.status, p.statusNumber)}
        </span>
      </div>
      {p.closure?.outcome === 'negativo' && p.closure.reason && (
        <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2">
          Chiuso il {fmtDate(p.closure.at)} da {p.closure.byName}: {p.closure.reason}
        </p>
      )}

      {/* Fasi */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Fasi</p>
        <div className="flex flex-wrap gap-1.5">
          {p.phases.map(ph => {
            const selected = ph.id === selectedPhaseId;
            const techs = technicians(ph);
            // Il tecnico vede solo le check-list delle fasi a cui è assegnato.
            const accessible = !!checklistOf(ph.id);
            return (
              <button
                key={ph.id}
                type="button"
                disabled={!accessible}
                onClick={() => onSelectPhase(ph.id)}
                title={accessible ? undefined : 'Fase non assegnata a te'}
                className={`text-left px-2.5 py-1.5 rounded-lg border text-xs transition ${
                  !accessible ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                    : selected ? 'bg-[#1F3A5F] border-[#1F3A5F] text-white cursor-pointer'
                    : 'bg-white border-slate-200 hover:border-[#A6BFDC] text-slate-800 cursor-pointer'
                }`}
              >
                <span className="font-bold block">{ph.label}</span>
                <span className={`block text-[10px] ${selected ? 'text-[#F3E6C8]' : 'text-slate-500'}`}>
                  {ph.closedAt ? `chiusa il ${fmtDate(ph.closedAt)}` : `aperta · ${progress(ph)}%`}
                  {techs && <> · <UserRound className="inline w-2.5 h-2.5" /> {techs}</>}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Azioni consentite */}
      {!closed && (
        <div className="flex flex-wrap gap-1.5">
          {isFull && needsSubmittedAmounts(p) && (
            <button
              type="button"
              onClick={() => setAmountsModal({
                config: {
                  title: 'Importi della domanda presentata',
                  description: 'La Domanda è chiusa ma i suoi importi non sono registrati (progetto creato prima delle fasi). Inseriscili per poterli confrontare con quelli ammessi.',
                  confirmLabel: 'Salva importi',
                  withInvestment: true,
                },
                run: props.onCompleteSubmitted,
              })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" /> Inserisci importi della domanda
            </button>
          )}
          {current && canClosePhase(current) && (
            <button type="button" onClick={() => askClosePhase(current)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer">
              <CheckCircle2 className="w-3.5 h-3.5" /> {current.type === 'domanda' ? 'Chiudi Domanda: domanda presentata' : `Chiudi ${current.label.toLowerCase()}`}
            </button>
          )}
          {isFull && event && (
            <button type="button" onClick={askEvent} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#3C6E47] hover:bg-[#2F5637] text-white cursor-pointer">
              <Flag className="w-3.5 h-3.5" /> {event.type === 'approve' ? 'Domanda approvata' : disbursementLabel(event.key)}
            </button>
          )}
          {isFull && openablePhases(p).map(type => (
            <button key={type} type="button" onClick={() => props.onOpenPhase(type)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-[#F8F3EA] text-[#1F3A5F] border border-[#A6BFDC] cursor-pointer">
              <PlayCircle className="w-3.5 h-3.5" /> {type === 'rendicontazione_intermedia'
                ? `Apri ${ordinalF(p.phases.filter(ph => ph.type === 'rendicontazione_intermedia').length + 1)} rendicontazione`
                : PHASE_BUTTON_LABELS[type]}
            </button>
          ))}
          {isFull && (
            <button
              type="button"
              onClick={() => setConfirm({
                title: 'Chiudere il progetto con esito negativo?',
                text: 'Le fasi aperte vengono chiuse. Indica la motivazione.',
                withReason: true,
                run: r => props.onCloseProject(r),
              })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer md:ml-auto"
            >
              <XCircle className="w-3.5 h-3.5" /> Chiudi progetto
            </button>
          )}
        </div>
      )}

      {/* Passo indietro: solo l'amministratore */}
      {undo && (
        <button type="button" onClick={askUndo} title="Solo amministratore" className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 hover:text-[#1F3A5F] cursor-pointer">
          <Undo2 className="w-3.5 h-3.5" /> Passo indietro: {undoLabel(undo).charAt(0).toLowerCase() + undoLabel(undo).slice(1)}
        </button>
      )}

      {/* Importi */}
      {(p.submitted || p.approved || reportKeys.length > 0) && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[40rem]">
            <thead>
              <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="text-left py-1 pr-2">Importi</th>
                <th className="text-right py-1 px-2">Investimento</th>
                <th className="text-right py-1 px-2">Contributo</th>
                <th className="text-right py-1 px-2">Finanziamento</th>
                <th className="text-right py-1 pl-2" title="Equivalente sovvenzione lordo">ESL</th>
              </tr>
            </thead>
            <tbody>
              {p.submitted && amountRow('Domanda presentata', p.submitted, { withInvestment: true })}
              {p.approved && amountRow('Ammesso (domanda approvata)', p.approved, {
                withInvestment: true, lock: lockButtons('approved', isApprovedEditable(p)),
              })}
              {reportKeys.map(k => (
                <React.Fragment key={k}>
                  {p.reportRequests?.[k] && amountRow(`${reportName(k)} — rendicontato / richiesto`, p.reportRequests[k], { withInvestment: true, percentBase: p.approved })}
                  {p.disbursements?.[k] && amountRow(`${disbursementLabel(k)} — erogato`, p.disbursements[k], {
                    percentBase: p.approved, lock: lockButtons(k, isDisbursementEditable(p, k)),
                  })}
                </React.Fragment>
              ))}
              {Object.values(p.reportRequests || {}).some(r => r.investment) && (
                <tr className="border-t-2 border-slate-200 font-bold">
                  <td className="py-1.5 pr-2 text-slate-800">Totale rendicontato</td>
                  <td className="py-1.5 px-2 text-right font-mono">
                    {eur(totalReported)}
                    {percentOf(totalReported, p.approved?.investment) && <span className="block text-[10px] font-normal text-slate-500">{percentOf(totalReported, p.approved?.investment)} dell'approvato</span>}
                  </td>
                  <td /><td /><td />
                </tr>
              )}
              {Object.keys(p.disbursements || {}).length > 0 && (
                <tr className="border-t-2 border-slate-200 font-bold">
                  <td className="py-1.5 pr-2 text-slate-800">Totale erogato</td>
                  <td />
                  <td className="py-1.5 px-2 text-right font-mono">
                    {eur(totalDisbursed.contribution)}
                    {percentOf(totalDisbursed.contribution, p.approved?.contribution) && <span className="block text-[10px] font-normal text-slate-500">{percentOf(totalDisbursed.contribution, p.approved?.contribution)}</span>}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono">
                    {eur(totalDisbursed.financing)}
                    {percentOf(totalDisbursed.financing, p.approved?.financing) && <span className="block text-[10px] font-normal text-slate-500">{percentOf(totalDisbursed.financing, p.approved?.financing)}</span>}
                  </td>
                  <td className="py-1.5 pl-2 text-right font-mono">
                    {totalDisbursed.esl ? eur(totalDisbursed.esl) : '—'}
                    {percentOf(totalDisbursed.esl, p.approved?.esl) && <span className="block text-[10px] font-normal text-slate-500">{percentOf(totalDisbursed.esl, p.approved?.esl)}</span>}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Cronologia */}
      <div>
        <button type="button" onClick={() => setShowHistory(v => !v)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#1F3A5F] cursor-pointer">
          <History className="w-3.5 h-3.5" /> Cronologia ({p.events.length}) {showHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
        {showHistory && (
          <ul className="mt-1.5 space-y-0.5 text-[11px]">
            {[...p.events].reverse().map((e, i) => (
              <li key={i} className="flex gap-2">
                <span className="font-mono text-slate-500 shrink-0">{new Date(e.at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="text-slate-700"><strong>{e.byName}</strong>: {e.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {amountsModal && (
        <ProjectAmountsModal
          config={amountsModal.config}
          onConfirm={async a => {
            const err = await amountsModal.run(a);
            if (!err) setAmountsModal(null);
            return err;
          }}
          onClose={() => setAmountsModal(null)}
        />
      )}

      {confirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3" onClick={() => setConfirm(null)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-4 space-y-3 text-xs" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-900">{confirm.title}</h3>
            <p className="text-slate-600">{confirm.text}</p>
            {confirm.withReason && (
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                rows={3}
                placeholder="Motivazione (obbligatoria)"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E]"
              />
            )}
            {confirmError && <p className="text-rose-700 font-semibold">{confirmError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setConfirm(null); setReason(''); setConfirmError(null); }} className="px-3.5 py-2 font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Annulla</button>
              <button type="button" onClick={runConfirm} disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B8862E] hover:bg-[#9E7124] text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Conferma
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
