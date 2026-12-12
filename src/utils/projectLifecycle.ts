// Ciclo di vita di un progetto: fasi (Domanda, rendicontazioni, Altro), eventi (Domanda approvata,
// erogazioni) e stati. Funzioni pure: ricevono il progetto e restituiscono il progetto aggiornato,
// oppure un errore se l'azione non è consentita nello stato attuale. Tutte le schermate e i salvataggi
// passano da qui, così le regole stanno in un solo posto.
//
// Flusso:
//   creazione → [Domanda aperta] "Elaborazione domanda"
//   chiusura Domanda (investimento + contributo e/o finanziamento) → "Attesa esito domanda"
//   evento Domanda approvata (importi ammessi, poi bloccati) → "Domanda approvata"
//   apertura N-esima rendicontazione intermedia → "Elaborazione N-esima rendicontazione"
//   chiusura (contributo e/o finanziamento richiesti) → "In attesa N-esima erogazione"
//   evento N-esima erogazione (importi erogati, poi bloccati) → "Parzialmente erogato"
//   apertura rendicontazione finale → "Elaborazione rendicontazione finale"
//   chiusura → "In attesa erogazione finale"; evento Erogazione finale → "Chiuso con esito positivo"
//   fase Altro (nome libero): apribile quando non c'è altra fase aperta, non cambia lo stato.
//   chiusura anticipata (con motivazione), sempre possibile → "Chiuso con esito negativo".
//   passo indietro (solo amministratore): annulla l'apertura dell'ultima fase (non della Domanda),
//   riapre l'ultima fase chiusa o annulla l'ultimo evento o la chiusura, e lo stato torna quello
//   precedente (undoableStep, undoLastStepAction).

import {
  ProjectAmountRecord, ProjectAmounts, ProjectPhase, ProjectPhaseType, ProjectRecord, ProjectStatus,
} from '../types';

export interface Actor {
  id: string;
  name: string;
  isAdmin?: boolean;
}

export type LifecycleResult = { ok: true; project: ProjectRecord } | { ok: false; error: string };

const ORDINALS = ['prima', 'seconda', 'terza', 'quarta', 'quinta', 'sesta', 'settima', 'ottava', 'nona', 'decima'];
const ORDINALS_M = ['primo', 'secondo', 'terzo', 'quarto', 'quinto', 'sesto', 'settimo', 'ottavo', 'nono', 'decimo'];

/** "prima", "seconda"... (oltre la decima: "11ª"). */
export const ordinalF = (n: number) => ORDINALS[n - 1] || `${n}ª`;
const ordinalM = (n: number) => ORDINALS_M[n - 1] || `${n}º`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Etichetta dello stato, es. "Elaborazione seconda rendicontazione". */
export function statusLabel(status: ProjectStatus, n?: number): string {
  switch (status) {
    case 'elaborazione_domanda': return 'Elaborazione domanda';
    case 'attesa_esito_domanda': return 'Attesa esito domanda';
    case 'domanda_approvata': return 'Domanda approvata';
    case 'elaborazione_rendicontazione': return `Elaborazione ${ordinalF(n || 1)} rendicontazione`;
    case 'attesa_erogazione': return `In attesa ${ordinalF(n || 1)} erogazione`;
    case 'parzialmente_erogato': return 'Parzialmente erogato';
    case 'elaborazione_rendicontazione_finale': return 'Elaborazione rendicontazione finale';
    case 'attesa_erogazione_finale': return 'In attesa erogazione finale';
    case 'chiuso_positivo': return 'Chiuso con esito positivo';
    case 'chiuso_negativo': return 'Chiuso con esito negativo';
  }
}

export const isClosed = (p: ProjectRecord) => p.status === 'chiuso_positivo' || p.status === 'chiuso_negativo';
export const openPhase = (p: ProjectRecord) => p.phases.find(ph => !ph.closedAt);
const openMainPhase = (p: ProjectRecord) => p.phases.find(ph => !ph.closedAt && ph.type !== 'altro');
const intermediateCount = (p: ProjectRecord) => p.phases.filter(ph => ph.type === 'rendicontazione_intermedia').length;

/** Chiave degli importi di una rendicontazione: "1", "2"... o "finale". */
export const reportKey = (phase: Pick<ProjectPhase, 'type' | 'number'>) =>
  phase.type === 'rendicontazione_finale' ? 'finale' : String(phase.number || 1);

export function phaseLabel(type: ProjectPhaseType, number?: number, customName?: string): string {
  switch (type) {
    case 'domanda': return 'Domanda';
    case 'rendicontazione_intermedia': return `${cap(ordinalF(number || 1))} rendicontazione`;
    case 'rendicontazione_finale': return 'Rendicontazione finale';
    case 'altro': return (customName || '').trim() || 'Altro';
  }
}

/** Etichetta di un'erogazione: "Prima erogazione", "Erogazione finale". */
export const disbursementLabel = (key: string) =>
  key === 'finale' ? 'Erogazione finale' : `${cap(ordinalF(Number(key)))} erogazione`;

const eur = (v?: number) =>
  typeof v === 'number' ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '—';
const describeAmounts = (a: ProjectAmounts) =>
  [a.investment !== undefined ? `investimento ${eur(a.investment)}` : '',
   a.contribution !== undefined ? `contributo ${eur(a.contribution)}` : '',
   a.financing !== undefined ? `finanziamento ${eur(a.financing)}` : '',
   a.esl !== undefined ? `ESL ${eur(a.esl)}` : ''].filter(Boolean).join(', ');

// Importi: numeri non negativi; 0 o vuoto = non indicato. L'ESL è sempre facoltativo.
function cleanAmounts(a: ProjectAmounts, withInvestment: boolean, investmentLabel = "l'importo dell'investimento"): ProjectAmounts | string {
  const out: ProjectAmounts = {};
  for (const key of ['investment', 'contribution', 'financing', 'esl'] as const) {
    const v = a[key];
    if (v === undefined || v === null || (v as unknown) === '') continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 'Gli importi devono essere numeri non negativi.';
    if (v > 0) out[key] = Math.round(v * 100) / 100;
  }
  if (withInvestment && !out.investment) return `${investmentLabel.charAt(0).toUpperCase()}${investmentLabel.slice(1)} è obbligatorio.`;
  if (!withInvestment) delete out.investment;
  if (!out.contribution && !out.financing) return "Indica almeno uno tra l'importo del contributo e quello del finanziamento.";
  return out;
}

const record = (a: ProjectAmounts, actor: Actor, now: string): ProjectAmountRecord => ({ ...a, at: now, byId: actor.id, byName: actor.name });
const withEvent = (p: ProjectRecord, actor: Actor, now: string, text: string): ProjectRecord => ({
  ...p,
  events: [...p.events, { at: now, byId: actor.id, byName: actor.name, text }],
  updatedAt: now,
});
const fail = (error: string): LifecycleResult => ({ ok: false, error });

// ---------------------------------------------------------------------------------------------

/** Nuovo progetto: si apre sempre con la fase Domanda. */
export function createProject(
  base: { id: string; title: string; companyVat: string; companyName: string; domandaPhaseId: string },
  actor: Actor,
  now: string
): ProjectRecord {
  const phase: ProjectPhase = {
    id: base.domandaPhaseId, type: 'domanda', label: 'Domanda', openedAt: now, openedById: actor.id, openedByName: actor.name,
  };
  return {
    id: base.id,
    title: base.title.trim(),
    companyVat: base.companyVat,
    companyName: base.companyName,
    createdAt: now,
    createdById: actor.id,
    createdByName: actor.name,
    status: 'elaborazione_domanda',
    phases: [phase],
    events: [{ at: now, byId: actor.id, byName: actor.name, text: 'Progetto creato, aperta la fase Domanda' }],
    visibleToUserIds: [],
    updatedAt: now,
  };
}

/** Fasi che si possono aprire ora (la Domanda solo alla creazione). */
export function openablePhases(p: ProjectRecord): ProjectPhaseType[] {
  if (isClosed(p) || openPhase(p)) return [];
  const types: ProjectPhaseType[] = [];
  if (p.status === 'domanda_approvata' || p.status === 'parzialmente_erogato') {
    types.push('rendicontazione_intermedia', 'rendicontazione_finale');
  }
  types.push('altro');
  return types;
}

export function openPhaseAction(
  p: ProjectRecord,
  type: ProjectPhaseType,
  phaseId: string,
  actor: Actor,
  now: string,
  customName?: string
): LifecycleResult {
  if (!openablePhases(p).includes(type)) return fail('Questa fase non si può aprire nello stato attuale del progetto.');
  if (type === 'altro' && !(customName || '').trim()) return fail('Dai un nome alla fase (es. Integrazioni).');
  const number = type === 'rendicontazione_intermedia' ? intermediateCount(p) + 1 : undefined;
  const phase: ProjectPhase = {
    id: phaseId, type, number, label: phaseLabel(type, number, customName),
    openedAt: now, openedById: actor.id, openedByName: actor.name,
  };
  let next: ProjectRecord = { ...p, phases: [...p.phases, phase] };
  if (type === 'rendicontazione_intermedia') next = { ...next, status: 'elaborazione_rendicontazione', statusNumber: number };
  if (type === 'rendicontazione_finale') next = { ...next, status: 'elaborazione_rendicontazione_finale', statusNumber: undefined };
  return { ok: true, project: withEvent(next, actor, now, `Aperta la fase ${phase.label}`) };
}

/**
 * Importi richiesti alla chiusura di una fase: Domanda = presentati (con l'investimento);
 * rendicontazione = importo rendicontato più contributo e/o finanziamento richiesti; Altro = nessuno.
 */
export function closingRequirement(phase: ProjectPhase): 'submitted' | 'report' | 'none' {
  if (phase.type === 'domanda') return 'submitted';
  if (phase.type === 'altro') return 'none';
  return 'report';
}

export function closePhaseAction(
  p: ProjectRecord,
  phaseId: string,
  amounts: ProjectAmounts | undefined,
  actor: Actor,
  now: string
): LifecycleResult {
  if (isClosed(p)) return fail('Il progetto è chiuso.');
  const phase = p.phases.find(ph => ph.id === phaseId);
  if (!phase || phase.closedAt) return fail('La fase non è aperta.');
  const closedPhase: ProjectPhase = { ...phase, closedAt: now, closedById: actor.id, closedByName: actor.name };
  let next: ProjectRecord = { ...p, phases: p.phases.map(ph => (ph.id === phaseId ? closedPhase : ph)) };
  let text = `Chiusa la fase ${phase.label}`;

  const need = closingRequirement(phase);
  if (need !== 'none') {
    // Rendicontazione: l'importo rendicontato (campo investment) è obbligatorio.
    const clean = need === 'submitted'
      ? cleanAmounts(amounts || {}, true)
      : cleanAmounts(amounts || {}, true, "l'importo rendicontato");
    if (typeof clean === 'string') return fail(clean);
    if (need === 'submitted') {
      next = { ...next, submitted: record(clean, actor, now), status: 'attesa_esito_domanda', statusNumber: undefined };
      text = `Domanda presentata: ${describeAmounts(clean)}`;
    } else {
      const key = reportKey(phase);
      next = {
        ...next,
        reportRequests: { ...(p.reportRequests || {}), [key]: record(clean, actor, now) },
        ...(phase.type === 'rendicontazione_finale'
          ? { status: 'attesa_erogazione_finale' as const, statusNumber: undefined }
          : { status: 'attesa_erogazione' as const, statusNumber: phase.number }),
      };
      const share = percentOf(clean.investment, p.approved?.investment);
      const { investment: reported, ...requested } = clean;
      text = `Chiusa la ${phase.label.toLowerCase()}: rendicontati ${eur(reported)}${share ? ` (${share} dell'approvato)` : ''}, richiesti ${describeAmounts(requested)}`;
    }
  }
  return { ok: true, project: withEvent(next, actor, now, text) };
}

/**
 * Importi della domanda mancanti (progetti migrati dalle vecchie check-list, dove non esistevano):
 * si inseriscono dopo, finché la domanda non è approvata. Non cambia lo stato.
 */
export const needsSubmittedAmounts = (p: ProjectRecord) =>
  !isClosed(p) && !p.submitted && !p.approved && p.phases.some(ph => ph.type === 'domanda' && ph.closedAt);

export function completeSubmittedAction(p: ProjectRecord, amounts: ProjectAmounts, actor: Actor, now: string): LifecycleResult {
  if (!needsSubmittedAmounts(p)) return fail('Gli importi della domanda sono già registrati o non si possono più inserire.');
  const clean = cleanAmounts(amounts, true);
  if (typeof clean === 'string') return fail(clean);
  return { ok: true, project: withEvent({ ...p, submitted: record(clean, actor, now) }, actor, now, `Inseriti gli importi della domanda presentata: ${describeAmounts(clean)}`) };
}

/** Eventi registrabili ora: approvazione della domanda o l'erogazione attesa. */
export function availableEvent(p: ProjectRecord): { type: 'approve' } | { type: 'disburse'; key: string } | null {
  if (openMainPhase(p)) return null;
  if (p.status === 'attesa_esito_domanda') return { type: 'approve' };
  if (p.status === 'attesa_erogazione') return { type: 'disburse', key: String(p.statusNumber || 1) };
  if (p.status === 'attesa_erogazione_finale') return { type: 'disburse', key: 'finale' };
  return null;
}

export function approveAction(p: ProjectRecord, amounts: ProjectAmounts, actor: Actor, now: string): LifecycleResult {
  if (availableEvent(p)?.type !== 'approve') return fail('La domanda si può approvare solo mentre è in attesa di esito.');
  const clean = cleanAmounts(amounts, true);
  if (typeof clean === 'string') return fail(clean);
  const next: ProjectRecord = { ...p, approved: record(clean, actor, now), status: 'domanda_approvata', statusNumber: undefined };
  return { ok: true, project: withEvent(next, actor, now, `Domanda approvata: ammessi ${describeAmounts(clean)}`) };
}

export function disburseAction(p: ProjectRecord, amounts: ProjectAmounts, actor: Actor, now: string): LifecycleResult {
  const ev = availableEvent(p);
  if (ev?.type !== 'disburse') return fail("Non c'è un'erogazione in attesa.");
  const clean = cleanAmounts(amounts, false);
  if (typeof clean === 'string') return fail(clean);
  const isFinal = ev.key === 'finale';
  let next: ProjectRecord = {
    ...p,
    disbursements: { ...(p.disbursements || {}), [ev.key]: record(clean, actor, now) },
    status: isFinal ? 'chiuso_positivo' : 'parzialmente_erogato',
    statusNumber: undefined,
  };
  if (isFinal) next = { ...next, closure: { outcome: 'positivo', at: now, byId: actor.id, byName: actor.name } };
  return { ok: true, project: withEvent(next, actor, now, `${disbursementLabel(ev.key)}: erogati ${describeAmounts(clean)}`) };
}

/** Chiusura anticipata: sempre possibile finché il progetto è aperto, con motivazione. */
export function closeProjectAction(p: ProjectRecord, reason: string, actor: Actor, now: string): LifecycleResult {
  if (isClosed(p)) return fail('Il progetto è già chiuso.');
  if (!reason.trim()) return fail('Indica la motivazione della chiusura.');
  const next: ProjectRecord = {
    ...p,
    phases: p.phases.map(ph => (ph.closedAt ? ph : { ...ph, closedAt: now, closedById: actor.id, closedByName: actor.name })),
    status: 'chiuso_negativo',
    statusNumber: undefined,
    closure: { outcome: 'negativo', reason: reason.trim(), at: now, byId: actor.id, byName: actor.name },
  };
  return { ok: true, project: withEvent(next, actor, now, `Progetto chiuso con esito negativo: ${reason.trim()}`) };
}

// ------------------------- Importi bloccati e sblocco dell'amministratore ----------------------

/** Importi confermati (ammessi o erogati) modificabili ora? Solo se sbloccati dall'amministratore. */
export const isApprovedEditable = (p: ProjectRecord) => !p.approved || !!p.approvedUnlocked;
export const isDisbursementEditable = (p: ProjectRecord, key: string) =>
  !p.disbursements?.[key] || (p.unlockedDisbursements || []).includes(key);

export function unlockAction(p: ProjectRecord, target: 'approved' | string, actor: Actor, now: string): LifecycleResult {
  if (!actor.isAdmin) return fail("Solo l'amministratore può sbloccare gli importi confermati.");
  if (target === 'approved') {
    if (!p.approved) return fail('Non ci sono importi ammessi da sbloccare.');
    return { ok: true, project: withEvent({ ...p, approvedUnlocked: true }, actor, now, 'Sbloccati gli importi ammessi') };
  }
  if (!p.disbursements?.[target]) return fail('Erogazione non trovata.');
  const unlocked = Array.from(new Set([...(p.unlockedDisbursements || []), target]));
  return { ok: true, project: withEvent({ ...p, unlockedDisbursements: unlocked }, actor, now, `Sbloccati gli importi della ${disbursementLabel(target).toLowerCase()}`) };
}

// Importi corretti: data e autore della registrazione restano, la correzione si annota a parte.
const corrected = (prev: ProjectAmountRecord, a: ProjectAmounts, actor: Actor, now: string): ProjectAmountRecord => ({
  ...a, at: prev.at, byId: prev.byId, byName: prev.byName, correctedAt: now, correctedById: actor.id, correctedByName: actor.name,
});

/** Correzione di importi sbloccati: salva e blocca di nuovo. */
export function correctAmountsAction(
  p: ProjectRecord,
  target: 'approved' | string,
  amounts: ProjectAmounts,
  actor: Actor,
  now: string
): LifecycleResult {
  if (target === 'approved') {
    if (!p.approved || !p.approvedUnlocked) return fail('Gli importi ammessi non sono sbloccati.');
    const clean = cleanAmounts(amounts, true);
    if (typeof clean === 'string') return fail(clean);
    return { ok: true, project: withEvent({ ...p, approved: corrected(p.approved, clean, actor, now), approvedUnlocked: false }, actor, now, `Corretti gli importi ammessi: ${describeAmounts(clean)}`) };
  }
  if (!p.disbursements?.[target] || !(p.unlockedDisbursements || []).includes(target)) return fail("Gli importi dell'erogazione non sono sbloccati.");
  const clean = cleanAmounts(amounts, false);
  if (typeof clean === 'string') return fail(clean);
  return {
    ok: true,
    project: withEvent({
      ...p,
      disbursements: { ...p.disbursements, [target]: corrected(p.disbursements[target], clean, actor, now) },
      unlockedDisbursements: (p.unlockedDisbursements || []).filter(k => k !== target),
    }, actor, now, `Corretti gli importi della ${disbursementLabel(target).toLowerCase()}: ${describeAmounts(clean)}`),
  };
}

// ------------------------- Passo indietro dell'amministratore ---------------------------------

export type UndoStep =
  | { kind: 'cancel_phase'; phase: ProjectPhase }
  | { kind: 'reopen_phase'; phase: ProjectPhase }
  | { kind: 'approval' }
  | { kind: 'disbursement'; key: string }
  | { kind: 'closure' };

/** Stato che corrisponde a fasi e importi registrati (per un progetto non chiuso). */
function deriveStatus(p: ProjectRecord): Pick<ProjectRecord, 'status' | 'statusNumber'> {
  const main = p.phases.filter(ph => ph.type !== 'altro');
  const open = main.find(ph => !ph.closedAt);
  const last = open || main[main.length - 1];
  if (!last || last.type === 'domanda') {
    if (open) return { status: 'elaborazione_domanda', statusNumber: undefined };
    return { status: p.approved ? 'domanda_approvata' : 'attesa_esito_domanda', statusNumber: undefined };
  }
  if (last.type === 'rendicontazione_finale') {
    return { status: open ? 'elaborazione_rendicontazione_finale' : 'attesa_erogazione_finale', statusNumber: undefined };
  }
  if (open) return { status: 'elaborazione_rendicontazione', statusNumber: last.number };
  return p.disbursements?.[reportKey(last)]
    ? { status: 'parzialmente_erogato', statusNumber: undefined }
    : { status: 'attesa_erogazione', statusNumber: last.number };
}

/**
 * L'ultimo passo del progetto, se si può annullare: la chiusura del progetto, l'ultimo evento
 * (approvazione o erogazione), la chiusura dell'ultima fase oppure, se l'ultima fase è aperta, la
 * sua apertura (la fase si toglie e la sua check-list va eliminata). L'apertura della Domanda non
 * si annulla: senza fasi il progetto non esiste più, si elimina il progetto.
 */
export function undoableStep(p: ProjectRecord): UndoStep | null {
  if (p.status === 'chiuso_negativo') return { kind: 'closure' };
  if (p.status === 'chiuso_positivo') return p.disbursements?.finale ? { kind: 'disbursement', key: 'finale' } : null;
  const open = openPhase(p);
  if (open) {
    const last = p.phases[p.phases.length - 1];
    return last && last.id === open.id && open.type !== 'domanda' ? { kind: 'cancel_phase', phase: open } : null;
  }
  const lastPhase = p.phases[p.phases.length - 1];
  let ev: { step: UndoStep; at: string } | null = null;
  if (p.status === 'domanda_approvata' && p.approved) ev = { step: { kind: 'approval' }, at: p.approved.at };
  if (p.status === 'parzialmente_erogato') {
    const key = Object.keys(p.disbursements || {}).filter(k => k !== 'finale').sort((a, b) => Number(b) - Number(a))[0];
    if (key) ev = { step: { kind: 'disbursement', key }, at: p.disbursements[key].at };
  }
  // A parità (o senza data) vince l'evento: segue sempre la chiusura della fase che lo precede.
  if (ev && (!lastPhase?.closedAt || ev.at >= lastPhase.closedAt)) return ev.step;
  return lastPhase?.closedAt ? { kind: 'reopen_phase', phase: lastPhase } : null;
}

/** Descrizione del passo da annullare, per il pulsante e la conferma. */
export function undoLabel(step: UndoStep): string {
  switch (step.kind) {
    case 'cancel_phase': return `Annulla l'apertura della fase ${step.phase.label}`;
    case 'reopen_phase': return `Riapri la fase ${step.phase.label}`;
    case 'approval': return "Annulla l'approvazione della domanda";
    case 'disbursement': return `Annulla la ${disbursementLabel(step.key).toLowerCase()}`;
    case 'closure': return 'Riapri il progetto chiuso con esito negativo';
  }
}

const without = <T extends object>(obj: T | undefined, key: string): T | undefined => {
  if (!obj) return undefined;
  const { [key]: _removed, ...rest } = obj as Record<string, unknown>;
  return Object.keys(rest).length ? (rest as T) : undefined;
};

/**
 * Torna indietro di un passo (solo amministratore) e ripristina lo stato precedente. Gli importi
 * registrati con quel passo si tolgono: restano nella cronologia e si reinseriscono ripetendolo.
 */
export function undoLastStepAction(p: ProjectRecord, actor: Actor, now: string): LifecycleResult {
  if (!actor.isAdmin) return fail("Solo l'amministratore può tornare indietro di un passo.");
  const step = undoableStep(p);
  if (!step) return fail('Non ci sono passi da annullare.');
  let next: ProjectRecord = p;
  let text: string;
  switch (step.kind) {
    case 'cancel_phase':
      // La check-list della fase la elimina chi chiama (vedi DocumentChecklistModule).
      next = { ...p, phases: p.phases.filter(x => x.id !== step.phase.id) };
      text = `Annullata l'apertura della fase ${step.phase.label}`;
      break;
    case 'reopen_phase': {
      const ph = step.phase;
      const reopened: ProjectPhase = { ...ph, closedAt: undefined, closedById: undefined, closedByName: undefined };
      next = { ...p, phases: p.phases.map(x => (x.id === ph.id ? reopened : x)) };
      if (ph.type === 'domanda') next = { ...next, submitted: undefined };
      else if (ph.type !== 'altro') next = { ...next, reportRequests: without(p.reportRequests, reportKey(ph)) };
      text = `Riaperta la fase ${ph.label}`;
      break;
    }
    case 'approval':
      next = { ...p, approved: undefined, approvedUnlocked: undefined };
      text = "Annullata l'approvazione della domanda";
      break;
    case 'disbursement':
      next = {
        ...p,
        disbursements: without(p.disbursements, step.key),
        unlockedDisbursements: (p.unlockedDisbursements || []).filter(k => k !== step.key),
        closure: step.key === 'finale' ? undefined : p.closure,
      };
      text = `Annullata la ${disbursementLabel(step.key).toLowerCase()}`;
      break;
    case 'closure': {
      // Si riaprono le fasi che la chiusura aveva chiuso d'ufficio.
      const at = p.closure?.at;
      next = {
        ...p,
        closure: undefined,
        phases: p.phases.map(ph => (at && ph.closedAt === at
          ? { ...ph, closedAt: undefined, closedById: undefined, closedByName: undefined }
          : ph)),
      };
      text = 'Riaperto il progetto chiuso con esito negativo';
      break;
    }
  }
  next = { ...next, ...deriveStatus(next) };
  return { ok: true, project: withEvent(next, actor, now, `${text} (passo indietro dell'amministratore): stato ${statusLabel(next.status, next.statusNumber)}`) };
}

/** Percentuale di un importo rispetto all'ammesso (vuoto se non calcolabile). */
export function percentOf(value?: number, base?: number): string {
  if (!value || !base) return '';
  return `${(Math.round((value / base) * 1000) / 10).toLocaleString('it-IT')}%`;
}
