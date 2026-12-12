// Contratti con i clienti: numero, condizioni economiche e stati. Funzioni pure
// (collaudo: npm run check:contracts).
//
// Stati: Creato (modificabile) → Proposta (spunta "Verifica": da qui non si modifica più) →
// Accettato (PDF firmato dal cliente) → Firmato (PDF firmato anche da EDI) → Pagato (spunta).
// Verifica e PDF del cliente: l'admin e il consulente commerciale; PDF firmato da EDI e Pagato:
// solo l'admin (vedi canDoContractStep, e le regole Firestore e Storage).
import type {
  AppUser, ContractFeeBase, ContractFeeRule, ContractRecord, ContractStatus, ContractType,
} from '../types';

export const CONTRACT_TYPES: Array<{ id: ContractType; label: string }> = [
  { id: 'bando_singolo', label: 'Bando singolo' },
];
export const contractTypeLabel = (t: ContractType) => CONTRACT_TYPES.find(c => c.id === t)?.label || t;

export const CONTRACT_STATUSES: Array<{ id: ContractStatus; label: string }> = [
  { id: 'creato', label: 'Creato' },
  { id: 'proposta', label: 'Proposta' },
  { id: 'accettato', label: 'Accettato' },
  { id: 'firmato', label: 'Firmato' },
  { id: 'pagato', label: 'Pagato' },
];
export const contractStatusLabel = (s: ContractStatus) => CONTRACT_STATUSES.find(c => c.id === s)?.label || s;

export const FEE_BASES: Array<{ id: ContractFeeBase; label: string; phrase: string }> = [
  { id: 'importo_progetto', label: 'Importo del progetto', phrase: "dell'importo del progetto" },
  { id: 'esl', label: 'ESL', phrase: "dell'ESL (equivalente sovvenzione lordo)" },
  { id: 'fondo_perduto', label: 'Contributo a fondo perduto', phrase: "dell'importo del contributo a fondo perduto" },
  { id: 'finanziamento', label: 'Finanziamento agevolato', phrase: "dell'importo del finanziamento agevolato" },
];
const basePhrase = (b: ContractFeeBase) => FEE_BASES.find(f => f.id === b)?.phrase || b;

// ------------------------------------------------------------------ numero

/** Numero del contratto: "A" + progressivo a tre cifre + anno a due cifre (es. A07226). */
export function formatContractNumber(progressive: number, year: number): string {
  return `A${String(progressive).padStart(3, '0')}${String(year % 100).padStart(2, '0')}`;
}

/** Progressivo successivo: riparte da 1 quando cambia l'anno. */
export function nextContractProgressive(counter: { year?: number; last?: number } | undefined, year: number): number {
  return counter?.year === year ? (counter.last || 0) + 1 : 1;
}

// ------------------------------------------------------------------ condizioni economiche

const eur = (v: number) => v.toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: 2, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
const pct = (v: number) => `${v.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`;

/** Scaglioni in ordine, con i limiti crescenti e l'ultimo senza limite. */
export function normalizeTiers(tiers: ContractFeeRule['tiers']) {
  const withLimit = tiers.filter(t => typeof t.upTo === 'number').sort((a, b) => (a.upTo as number) - (b.upTo as number));
  const open = tiers.find(t => typeof t.upTo !== 'number');
  return open ? [...withLimit, open] : withLimit;
}

/** Controlla una condizione economica: restituisce il messaggio d'errore o null. */
export function validateFeeRule(rule: ContractFeeRule): string | null {
  if (rule.tiers.length === 0) return 'Indica almeno una percentuale.';
  if (rule.tiers.some(t => !Number.isFinite(t.percent) || t.percent <= 0 || t.percent > 100)) return 'Le percentuali devono essere tra 0 e 100.';
  const open = rule.tiers.filter(t => typeof t.upTo !== 'number');
  if (open.length !== 1) return "L'ultimo scaglione non deve avere un limite (vale per l'importo oltre).";
  const limits = rule.tiers.filter(t => typeof t.upTo === 'number').map(t => t.upTo as number);
  if (limits.some(l => !Number.isFinite(l) || l <= 0)) return 'I limiti degli scaglioni devono essere importi positivi.';
  if (new Set(limits).size !== limits.length) return 'Due scaglioni hanno lo stesso limite.';
  return null;
}

/**
 * Testo di una condizione, come nel contratto: "7% dell'importo del contributo a fondo perduto",
 * oppure a scaglioni progressivi: "5% fino a 100.000 €, 4% da 100.000 € a 300.000 €, 3% oltre
 * 300.000 € dell'importo del ...".
 */
export function describeFeeRule(rule: ContractFeeRule): string {
  const tiers = normalizeTiers(rule.tiers);
  if (tiers.length === 1) return `${pct(tiers[0].percent)} ${basePhrase(rule.base)}`;
  let from = 0;
  const parts = tiers.map(t => {
    const text = typeof t.upTo === 'number'
      ? (from === 0 ? `${pct(t.percent)} fino a ${eur(t.upTo)} €` : `${pct(t.percent)} da ${eur(from)} € a ${eur(t.upTo)} €`)
      : `${pct(t.percent)} oltre ${eur(from)} €`;
    if (typeof t.upTo === 'number') from = t.upTo;
    return text;
  });
  return `${parts.join(', ')} ${basePhrase(rule.base)} (scaglioni progressivi)`;
}

/** Le condizioni dei moduli 2 e 3 in un'unica frase (più basi unite da "più"). */
export function describeFeeRules(rules: ContractFeeRule[]): string {
  return rules.map(describeFeeRule).join(' più ');
}

/** Compenso con scaglioni progressivi: ogni scaglione applica la sua percentuale alla sua parte. */
export function computeProgressiveFee(rule: ContractFeeRule, baseAmount: number): number {
  let from = 0;
  let total = 0;
  for (const t of normalizeTiers(rule.tiers)) {
    const to = typeof t.upTo === 'number' ? t.upTo : Infinity;
    if (baseAmount > from) total += (Math.min(baseAmount, to) - from) * t.percent / 100;
    from = to;
  }
  return Math.round(total * 100) / 100;
}

// ------------------------------------------------------------------ stati

/** Chi fa avanzare un contratto: l'admin e il consulente commerciale del contratto. */
export function canManageContract(contract: Pick<ContractRecord, 'salesUserId'>, user: AppUser | null | undefined): boolean {
  if (!user) return false;
  return user.role === 'admin' || (user.role === 'consulente' && contract.salesUserId === user.id);
}

/** Modificabile solo finché è "Creato". */
export const isContractEditable = (c: Pick<ContractRecord, 'status'>) => c.status === 'creato';

export type ContractStep = 'verify' | 'client_signed' | 'fully_signed' | 'paid';

/** Il prossimo passo possibile nello stato attuale. */
export function nextContractStep(status: ContractStatus): ContractStep | null {
  switch (status) {
    case 'creato': return 'verify';
    case 'proposta': return 'client_signed';
    case 'accettato': return 'fully_signed';
    case 'firmato': return 'paid';
    default: return null;
  }
}

/** Chi può fare un passo: gli ultimi due (firma di EDI e pagamento) solo l'admin. */
export function canDoContractStep(step: ContractStep, contract: Pick<ContractRecord, 'salesUserId'>, user: AppUser | null | undefined): boolean {
  if (step === 'fully_signed' || step === 'paid') return user?.role === 'admin';
  return canManageContract(contract, user);
}

export const STEP_TARGET: Record<ContractStep, ContractStatus> = {
  verify: 'proposta', client_signed: 'accettato', fully_signed: 'firmato', paid: 'pagato',
};
