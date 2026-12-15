import { useState, useEffect } from 'react';
import { 
  AppUser, 
  CreditOperationType, 
  CreditTransaction, 
  CreditOperationInfo,
  CREDIT_OPERATION_CONFIG, 
  DEFAULT_CREDIT_COSTS,
  CONFIGURABLE_CREDIT_OPERATIONS,
  DEFAULT_REGISTRATION_CREDITS,
  CreditLot,
  CreditSourceType,
  ExpiringCreditsSummary,
  CreditPackage
} from '../types';

export type { ExpiringCreditsSummary, CreditLot, CreditSourceType };
import { INITIAL_CREDIT_TRANSACTIONS, INITIAL_CREDIT_LOTS } from '../data/initialCredits';
import { 
  saveCreditTransactionToFirestore, 
  saveUserToFirestore, 
  saveCreditPricingToFirestore, 
  getCreditPricingFromFirestore 
} from '../firebase';

const STORAGE_KEY_CREDIT_TRANSACTIONS = 'agevoly_credit_transactions_v1';
export const STORAGE_KEY_CREDIT_COSTS = 'agevoly_credit_costs_v1';
export const STORAGE_KEY_CREDIT_LOTS = 'agevoly_credit_lots_v1';
export const STORAGE_KEY_DISMISSED_WARNING_PREFIX = 'agevoly_dismissed_credit_warning_';

export const CREDIT_EXPIRATION_MONTHS = 36;
export const EXPIRING_SOON_THRESHOLD_DAYS = 30;

/**
 * Dati di fatturazione richiesti per emettere fattura elettronica: obbligatori tutti tranne
 * Codice Destinatario SDI e PEC, per cui basta la compilazione di uno dei due. Non richiesti
 * alla registrazione: l'utente può usare la piattaforma senza compilarli, ma la loro presenza
 * diventa condizione bloccante solo al primo acquisto di crediti.
 */
export function isBillingDataComplete(user: AppUser): boolean {
  return Boolean(
    user.billingRagioneSociale?.trim() &&
    user.billingPartitaIva?.trim() &&
    user.billingCodiceFiscale?.trim() &&
    user.billingIndirizzo?.trim() &&
    (user.billingCodiceDestinatarioSdi?.trim() || user.billingPec?.trim())
  );
}

/**
 * Calculates ISO date exactly 36 months after given ISO date
 */
export function calculate36MonthExpiration(creditedAtIso: string): string {
  const d = new Date(creditedAtIso);
  if (isNaN(d.getTime())) {
    const fallback = new Date();
    fallback.setMonth(fallback.getMonth() + CREDIT_EXPIRATION_MONTHS);
    return fallback.toISOString();
  }
  d.setMonth(d.getMonth() + CREDIT_EXPIRATION_MONTHS);
  return d.toISOString();
}

/**
 * Calculates remaining calendar days until expiration.
 * > 0: days in future; 0: expires today; < 0: expired
 */
export function calculateDaysRemaining(expiresAtIso: string): number {
  const target = new Date(expiresAtIso).getTime();
  const now = Date.now();
  if (isNaN(target)) return 999;
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

/**
 * Load credit lots from local storage (merged with initial seed lots)
 */
export function loadStoredCreditLots(): CreditLot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CREDIT_LOTS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_CREDIT_LOTS, JSON.stringify(INITIAL_CREDIT_LOTS));
      return INITIAL_CREDIT_LOTS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return INITIAL_CREDIT_LOTS;
  } catch (err) {
    console.error('Error loading stored credit lots:', err);
    return INITIAL_CREDIT_LOTS;
  }
}

/**
 * Save credit lots to local storage and broadcast change
 */
export function saveStoredCreditLots(lots: CreditLot[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_CREDIT_LOTS, JSON.stringify(lots));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agevoly_credit_lots_updated', { detail: lots }));
    }
  } catch (err) {
    console.error('Error saving credit lots to storage:', err);
  }
}

/**
 * Get all credit lots belonging to a specific consultant
 */
export function getConsultantCreditLots(consultantId: string): CreditLot[] {
  const lots = loadStoredCreditLots();
  return lots.filter(l => l.consultantId === consultantId);
}

export interface AddCreditLotParams {
  consultantId: string;
  credits: number;
  sourceType: CreditSourceType;
  description: string;
  notes?: string;
  creditedAt?: string;
}

/**
 * Adds a new credit lot with guaranteed 36-month validity
 */
export function addCreditLot(params: AddCreditLotParams): CreditLot {
  const creditedAt = params.creditedAt || new Date().toISOString();
  const expiresAt = calculate36MonthExpiration(creditedAt);

  const newLot: CreditLot = {
    id: `lot_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    consultantId: params.consultantId,
    initialCredits: params.credits,
    remainingCredits: params.credits,
    creditedAt,
    expiresAt,
    sourceType: params.sourceType,
    description: params.description,
    notes: params.notes,
    isExpired: false,
  };

  const allLots = loadStoredCreditLots();
  const updatedLots = [newLot, ...allLots];
  saveStoredCreditLots(updatedLots);

  return newLot;
}

/**
 * Deducts credits from consultant's lots using FIFO (earliest expiring lots consumed first)
 */
export function consumeCreditsFromLots(consultantId: string, cost: number): {
  consumed: number;
  remainingCredits: number;
  updatedLots: CreditLot[];
} {
  const allLots = loadStoredCreditLots();
  let needed = cost;

  const consultantLots = allLots.filter(l => l.consultantId === consultantId);
  const otherLots = allLots.filter(l => l.consultantId !== consultantId);

  // FIFO sort: earliest expiring first
  consultantLots.sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

  const modifiedLots: CreditLot[] = [];

  for (const lot of consultantLots) {
    if (needed <= 0 || lot.remainingCredits <= 0) {
      modifiedLots.push(lot);
      continue;
    }

    const canDeduct = Math.min(needed, lot.remainingCredits);
    lot.remainingCredits -= canDeduct;
    needed -= canDeduct;
    modifiedLots.push(lot);
  }

  const totalRemaining = modifiedLots.reduce((acc, l) => acc + Math.max(0, l.remainingCredits), 0);
  const newAllLots = [...otherLots, ...modifiedLots];
  saveStoredCreditLots(newAllLots);

  return {
    consumed: cost - needed,
    remainingCredits: totalRemaining,
    updatedLots: modifiedLots
  };
}

/**
 * Restores credits back to the consultant's lots
 */
export function refundCreditsToLots(consultantId: string, amount: number): void {
  const allLots = loadStoredCreditLots();
  const consultantLots = allLots.filter(l => l.consultantId === consultantId);

  if (consultantLots.length > 0) {
    // Add to the lot expiring furthest in the future or active lot
    consultantLots.sort((a, b) => new Date(b.expiresAt).getTime() - new Date(a.expiresAt).getTime());
    consultantLots[0].remainingCredits += amount;
    saveStoredCreditLots(allLots);
  } else {
    addCreditLot({
      consultantId,
      credits: amount,
      sourceType: 'storno_ripristino',
      description: `Ripristino di ${amount} crediti (Validità 36 mesi)`,
      notes: 'Ripristino a seguito di operazione non andata a buon fine'
    });
  }
}

/**
 * Checks for credits expiring in less than 30 days (< 30 giorni) for a consultant
 */
export function checkExpiringCreditsForConsultant(
  consultantId: string, 
  thresholdDays: number = EXPIRING_SOON_THRESHOLD_DAYS
): ExpiringCreditsSummary {
  const lots = getConsultantCreditLots(consultantId);
  const activeLots = lots.filter(l => l.remainingCredits > 0);

  const expiringLots: CreditLot[] = [];
  let totalExpiringCredits = 0;
  let minDaysRemaining: number | null = null;
  let soonestExpiryDate: string | null = null;

  for (const lot of activeLots) {
    const days = calculateDaysRemaining(lot.expiresAt);
    // Expiring in less than 30 days (0 to thresholdDays - 1)
    if (days >= 0 && days < thresholdDays) {
      expiringLots.push(lot);
      totalExpiringCredits += lot.remainingCredits;

      if (minDaysRemaining === null || days < minDaysRemaining) {
        minDaysRemaining = days;
        soonestExpiryDate = lot.expiresAt;
      }
    }
  }

  // Sort expiring lots by days remaining ascending
  expiringLots.sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

  return {
    hasExpiringCredits: expiringLots.length > 0 && totalExpiringCredits > 0,
    totalExpiringCredits,
    expiringLots,
    soonestExpiryDate,
    minDaysRemaining,
    allLots: lots
  };
}

/**
 * Computes a unique signature of the currently expiring lots to know if new lots have entered the window
 */
export function computeExpiringLotsSignature(expiringLots: CreditLot[]): string {
  return expiringLots
    .map(l => `${l.id}_${l.remainingCredits}_${l.expiresAt}`)
    .sort()
    .join('|');
}

/**
 * Checks if the consultant has selected "Non mostrare più questo messaggio" for the current batch of expiring credits
 */
export function isCreditWarningDismissed(consultant: AppUser, expiringLots: CreditLot[]): boolean {
  if (!consultant || consultant.role !== 'consulente') return true;
  if (!expiringLots || expiringLots.length === 0) return true;

  try {
    const sig = computeExpiringLotsSignature(expiringLots);
    const key = `${STORAGE_KEY_DISMISSED_WARNING_PREFIX}${consultant.id}`;
    const stored = localStorage.getItem(key);

    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed.dismissed === true && parsed.signature === sig) {
        return true;
      }
    }

    if (consultant.dismissedCreditWarningLotsHash === sig) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Saves or resets the "Non mostrare più questo messaggio" preference for the consultant
 */
export function setCreditWarningDismissed(
  consultant: AppUser,
  dismissed: boolean,
  expiringLots: CreditLot[],
  onUpdateUser?: (updated: AppUser) => void
): void {
  try {
    const key = `${STORAGE_KEY_DISMISSED_WARNING_PREFIX}${consultant.id}`;
    const sig = computeExpiringLotsSignature(expiringLots);

    if (dismissed) {
      const payload = {
        dismissed: true,
        signature: sig,
        dismissedAt: new Date().toISOString()
      };
      localStorage.setItem(key, JSON.stringify(payload));

      if (onUpdateUser) {
        onUpdateUser({
          ...consultant,
          dismissedCreditWarningAt: payload.dismissedAt,
          dismissedCreditWarningLotsHash: sig
        });
      }
    } else {
      localStorage.removeItem(key);
      if (onUpdateUser) {
        onUpdateUser({
          ...consultant,
          dismissedCreditWarningAt: undefined,
          dismissedCreditWarningLotsHash: undefined
        });
      }
    }
  } catch (e) {
    console.error('Error saving credit warning dismissal preference:', e);
  }
}


/**
 * Load current operation credit costs (defaults overridden by stored / Firestore config)
 */
export function loadCreditCostsConfig(): Record<CreditOperationType, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CREDIT_COSTS);
    if (!raw) {
      return { ...DEFAULT_CREDIT_COSTS };
    }
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CREDIT_COSTS, ...parsed };
  } catch {
    return { ...DEFAULT_CREDIT_COSTS };
  }
}

/**
 * Save credit costs configuration to localStorage, dispatch update event, and sync to Firestore
 */
export function saveCreditCostsConfig(
  newCosts: Partial<Record<CreditOperationType, number>>,
  adminEmail?: string
): void {
  try {
    const current = loadCreditCostsConfig();
    const updated = { ...current, ...newCosts };
    localStorage.setItem(STORAGE_KEY_CREDIT_COSTS, JSON.stringify(updated));

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agevoly_credit_costs_updated', { detail: updated }));
    }

    saveCreditPricingToFirestore(updated, adminEmail).catch(err => {
      console.warn('Could not sync credit pricing to Firestore:', err);
    });
  } catch (err) {
    console.error('Error saving credit costs config:', err);
  }
}

/**
 * Get dynamic credit cost for a specific operation (minimum 0)
 */
export function getCreditOperationCost(operation: CreditOperationType): number {
  const costs = loadCreditCostsConfig();
  if (typeof costs[operation] === 'number') {
    return Math.max(0, Math.round(costs[operation]));
  }
  return DEFAULT_CREDIT_COSTS[operation] ?? 0;
}

/**
 * Format badge label dynamically (e.g. "(0 crediti)" or "(50 crediti)")
 */
export function formatCreditBadge(cost: number): string {
  if (cost === 0) {
    return '(0 crediti)';
  }
  return `(${cost} crediti)`;
}

/**
 * Get dynamic badge for an operation
 */
export function getCreditOperationBadge(operation: CreditOperationType): string {
  const cost = getCreditOperationCost(operation);
  return formatCreditBadge(cost);
}

/**
 * Get dynamic configuration info for an operation
 */
export function getCreditOperationConfig(operation: CreditOperationType): CreditOperationInfo {
  const base = CREDIT_OPERATION_CONFIG[operation] || {
    cost: 0,
    label: operation,
    badge: '(0 crediti)',
    description: ''
  };
  const cost = getCreditOperationCost(operation);
  return {
    ...base,
    cost,
    badge: formatCreditBadge(cost),
  };
}

/**
 * React hook to reactively listen to credit costs changes across components
 */
export function useCreditCosts() {
  const [costs, setCosts] = useState<Record<CreditOperationType, number>>(() => loadCreditCostsConfig());

  useEffect(() => {
    const handleUpdate = () => {
      setCosts(loadCreditCostsConfig());
    };
    window.addEventListener('agevoly_credit_costs_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);

    // Also sync from Firestore if available
    getCreditPricingFromFirestore().then(remoteCosts => {
      if (remoteCosts && typeof remoteCosts === 'object') {
        const local = loadCreditCostsConfig();
        const merged = { ...local, ...remoteCosts };
        localStorage.setItem(STORAGE_KEY_CREDIT_COSTS, JSON.stringify(merged));
        setCosts(merged);
      }
    }).catch(err => {
      console.warn('Could not fetch credit pricing from Firestore on mount:', err);
    });

    return () => {
      window.removeEventListener('agevoly_credit_costs_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  return {
    costs,
    getCost: (op: CreditOperationType) => (typeof costs[op] === 'number' ? Math.max(0, Math.round(costs[op])) : (DEFAULT_CREDIT_COSTS[op] ?? 0)),
    getBadge: (op: CreditOperationType) => formatCreditBadge(typeof costs[op] === 'number' ? Math.max(0, Math.round(costs[op])) : (DEFAULT_CREDIT_COSTS[op] ?? 0)),
    getConfig: (op: CreditOperationType) => {
      const cost = typeof costs[op] === 'number' ? Math.max(0, Math.round(costs[op])) : (DEFAULT_CREDIT_COSTS[op] ?? 0);
      const base = CREDIT_OPERATION_CONFIG[op] || { cost: 0, label: op, badge: '(0 crediti)', description: '' };
      return {
        ...base,
        cost,
        badge: formatCreditBadge(cost),
      };
    }
  };
}

/**
 * Load credit transactions from local storage (merged with initial seed transactions)
 */
export function loadStoredCreditTransactions(): CreditTransaction[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CREDIT_TRANSACTIONS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_CREDIT_TRANSACTIONS, JSON.stringify(INITIAL_CREDIT_TRANSACTIONS));
      return INITIAL_CREDIT_TRANSACTIONS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return INITIAL_CREDIT_TRANSACTIONS;
  } catch (err) {
    console.error('Error loading stored credit transactions:', err);
    return INITIAL_CREDIT_TRANSACTIONS;
  }
}

/**
 * Save credit transactions to local storage
 */
export function saveStoredCreditTransactions(transactions: CreditTransaction[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_CREDIT_TRANSACTIONS, JSON.stringify(transactions));
  } catch (err) {
    console.error('Error saving credit transactions to storage:', err);
  }
}

/**
 * Add a new credit transaction to storage and Firestore
 */
export function recordCreditTransaction(transaction: CreditTransaction): void {
  const current = loadStoredCreditTransactions();
  const updated = [transaction, ...current.filter(t => t.id !== transaction.id)];
  saveStoredCreditTransactions(updated);
  
  // Asynchronously push to Firestore
  saveCreditTransactionToFirestore(transaction).catch(err => {
    console.warn('Could not sync credit transaction to Firestore:', err);
  });
}

/**
 * Alias for recordCreditTransaction for backward compatibility
 */
export const saveStoredCreditTransaction = recordCreditTransaction;

/**
 * Create and record the default welcome credits transaction (50 credits) for a newly registered consultant
 * Each lot is strictly bound to a 36-month validity period from the credit date.
 */
export function recordWelcomeCredits(user: AppUser, amount: number = DEFAULT_REGISTRATION_CREDITS): CreditTransaction {
  const date = new Date().toISOString();
  const expiresAt = calculate36MonthExpiration(date);

  // Create credit lot with 36-month expiration
  const lot = addCreditLot({
    consultantId: user.id,
    credits: amount,
    sourceType: 'iscrizione',
    description: `Bonus Benvenuto Nuova Registrazione (+${amount} Crediti)`,
    notes: 'Accredito automatico all\'iscrizione (Validità 36 mesi)',
    creditedAt: date
  });

  const tx: CreditTransaction = {
    id: `tx_welcome_${user.id}_${Date.now()}`,
    consultantId: user.id,
    consultantName: user.name,
    performedByUserId: user.id,
    performedByUserName: user.name,
    performedByUserRole: user.role,
    isCollaborator: false,
    operation: 'bonus_benvenuto_registrazione',
    operationLabel: `Bonus Benvenuto Nuova Registrazione (+${amount} Crediti)`,
    creditsCost: 0,
    remainingCredits: amount,
    date,
    expiresAt,
    lotId: lot.id,
    notes: `Accredito di default di ${amount} crediti operativi alla registrazione dello Studio (Validità 36 mesi: scadenza ${new Date(expiresAt).toLocaleDateString('it-IT')})`,
  };

  recordCreditTransaction(tx);
  return tx;
}

export interface ConsultantWalletInfo {
  consultant: AppUser | null;
  isExempt: boolean; // true if admin (no credits consumed)
  availableCredits: number;
  isCollaborator: boolean;
  consultantName: string;
}

/**
 * Resolves the credit wallet that an operating user draws from.
 * Collaborators draw from their parent consultant's wallet.
 * Admins are completely exempt (unlimited credits).
 */
export function getConsultantWallet(currentUser: AppUser, allUsers: AppUser[]): ConsultantWalletInfo {
  if (currentUser.role === 'admin') {
    return {
      consultant: null,
      isExempt: true,
      availableCredits: 999999,
      isCollaborator: false,
      consultantName: 'Amministratore (Illimitato)'
    };
  }

  if (currentUser.role === 'consulente') {
    const freshUser = allUsers.find(u => u.id === currentUser.id) || currentUser;
    const credits = typeof freshUser.credits === 'number' ? freshUser.credits : 1000;
    return {
      consultant: freshUser,
      isExempt: false,
      availableCredits: credits,
      isCollaborator: false,
      consultantName: freshUser.name
    };
  }

  if (currentUser.role === 'collaboratore') {
    // Look up parent consultant
    const parentId = currentUser.parentConsultantId || currentUser.createdByUserId;
    const parentConsultant = allUsers.find(u => u.id === parentId);

    if (parentConsultant) {
      if (parentConsultant.role === 'admin') {
        return {
          consultant: parentConsultant,
          isExempt: true,
          availableCredits: 999999,
          isCollaborator: true,
          consultantName: `${parentConsultant.name} (Admin)`
        };
      }
      const credits = typeof parentConsultant.credits === 'number' ? parentConsultant.credits : 1000;
      return {
        consultant: parentConsultant,
        isExempt: false,
        availableCredits: credits,
        isCollaborator: true,
        consultantName: parentConsultant.name
      };
    }

    // Fallback: search any consultant in allUsers
    const anyConsultant = allUsers.find(u => u.role === 'consulente');
    if (anyConsultant) {
      const credits = typeof anyConsultant.credits === 'number' ? anyConsultant.credits : 1000;
      return {
        consultant: anyConsultant,
        isExempt: false,
        availableCredits: credits,
        isCollaborator: true,
        consultantName: anyConsultant.name
      };
    }

    return {
      consultant: null,
      isExempt: false,
      availableCredits: 0,
      isCollaborator: true,
      consultantName: currentUser.parentConsultantName || 'Consulente'
    };
  }

  // Client or unknown
  return {
    consultant: null,
    isExempt: false,
    availableCredits: 0,
    isCollaborator: false,
    consultantName: 'Utente Portale'
  };
}

export interface CreditCheckResult {
  canProceed: boolean;
  isExempt: boolean;
  cost: number;
  availableCredits: number;
  remainingIfConsumed: number;
  consultant: AppUser | null;
  consultantName: string;
  operationLabel: string;
  badge: string;
  reason?: string;
}

/**
 * Checks if the current user (or their parent consultant) has sufficient credits for an operation.
 */
export function checkCreditAvailability(
  operation: CreditOperationType,
  currentUser: AppUser,
  allUsers: AppUser[]
): CreditCheckResult {
  const config = getCreditOperationConfig(operation);
  const cost = config.cost;
  const wallet = getConsultantWallet(currentUser, allUsers);

  if (wallet.isExempt) {
    return {
      canProceed: true,
      isExempt: true,
      cost: 0,
      availableCredits: 999999,
      remainingIfConsumed: 999999,
      consultant: null,
      consultantName: wallet.consultantName,
      operationLabel: config.label,
      badge: config.badge,
    };
  }

  const available = wallet.availableCredits;
  const remaining = available - cost;

  // If cost is 0, the operation is free of charge and always allowed
  if (cost === 0) {
    return {
      canProceed: true,
      isExempt: false,
      cost: 0,
      availableCredits: available,
      remainingIfConsumed: available,
      consultant: wallet.consultant,
      consultantName: wallet.consultantName,
      operationLabel: config.label,
      badge: config.badge,
    };
  }

  if (available < cost) {
    return {
      canProceed: false,
      isExempt: false,
      cost,
      availableCredits: available,
      remainingIfConsumed: remaining,
      consultant: wallet.consultant,
      consultantName: wallet.consultantName,
      operationLabel: config.label,
      badge: config.badge,
      reason: `Crediti insufficienti: l'operazione richiede ${cost} crediti, ma il portafoglio di ${wallet.consultantName} dispone di soli ${available} crediti.`
    };
  }

  return {
    canProceed: true,
    isExempt: false,
    cost,
    availableCredits: available,
    remainingIfConsumed: remaining,
    consultant: wallet.consultant,
    consultantName: wallet.consultantName,
    operationLabel: config.label,
    badge: config.badge,
  };
}

export interface ConsumeCreditsOptions {
  companyName?: string;
  companyVat?: string;
  notes?: string;
}

export interface ConsumeCreditsResult {
  success: boolean;
  cost: number;
  remainingCredits: number;
  transaction?: CreditTransaction;
  error?: string;
}

/**
 * Deducts credits from the consultant's wallet and records the transaction.
 * If user is admin (exempt), no credits are deducted and no error is raised.
 */
export function consumeCreditsForAction(
  operation: CreditOperationType,
  currentUser: AppUser,
  allUsers: AppUser[],
  onUpdateUser: (updatedUser: AppUser) => void,
  options?: ConsumeCreditsOptions
): ConsumeCreditsResult {
  const check = checkCreditAvailability(operation, currentUser, allUsers);

  if (check.isExempt) {
    return {
      success: true,
      cost: 0,
      remainingCredits: 999999
    };
  }

  if (!check.canProceed || !check.consultant) {
    return {
      success: false,
      cost: check.cost,
      remainingCredits: check.availableCredits,
      error: check.reason || 'Crediti insufficienti per eseguire questa operazione.'
    };
  }

  const consultant = check.consultant;
  const remainingCredits = Math.max(0, check.remainingIfConsumed);

  // Create credit transaction
  const tx: CreditTransaction = {
    id: `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    consultantId: consultant.id,
    consultantName: consultant.name,
    performedByUserId: currentUser.id,
    performedByUserName: currentUser.name,
    performedByUserRole: currentUser.role,
    isCollaborator: currentUser.role === 'collaboratore',
    collaboratorName: currentUser.role === 'collaboratore' ? currentUser.name : undefined,
    operation,
    operationLabel: check.operationLabel,
    creditsCost: check.cost,
    remainingCredits,
    companyName: options?.companyName,
    companyVat: options?.companyVat,
    date: new Date().toISOString(),
    notes: options?.notes || check.operationLabel
  };

  // Record transaction in storage and Firestore
  recordCreditTransaction(tx);

  // Consume from credit lots using FIFO (earliest expiring lots consumed first)
  consumeCreditsFromLots(consultant.id, check.cost);

  // Update consultant user in parent state and Firestore
  const updatedConsultant: AppUser = {
    ...consultant,
    credits: remainingCredits
  };
  onUpdateUser(updatedConsultant);
  saveUserToFirestore(updatedConsultant).catch(err => {
    console.warn('Could not sync updated credits to Firestore:', err);
  });

  return {
    success: true,
    cost: check.cost,
    remainingCredits,
    transaction: tx
  };
}

export interface RefundCreditsOptions {
  companyName?: string;
  companyVat?: string;
  notes?: string;
  operation?: CreditOperationType;
}

export interface RefundCreditsResult {
  success: boolean;
  refundedAmount: number;
  newBalance: number;
  transaction?: CreditTransaction;
}

/**
 * Refunds previously deducted credits back to the consultant's wallet and records the refund transaction.
 * If user is admin (exempt), no credits need to be refunded.
 */
export function refundCreditsForAction(
  amountOrOperation: number | CreditOperationType,
  currentUser: AppUser,
  allUsers: AppUser[],
  onUpdateUser: (updatedUser: AppUser) => void,
  reason: string,
  options?: RefundCreditsOptions
): RefundCreditsResult {
  const wallet = getConsultantWallet(currentUser, allUsers);
  if (wallet.isExempt || !wallet.consultant) {
    return {
      success: true,
      refundedAmount: 0,
      newBalance: 999999
    };
  }

  const refundAmount = typeof amountOrOperation === 'number' 
    ? Math.max(0, amountOrOperation)
    : getCreditOperationCost(amountOrOperation);

  if (refundAmount <= 0) {
    return {
      success: true,
      refundedAmount: 0,
      newBalance: wallet.availableCredits
    };
  }

  const consultant = wallet.consultant;
  const newBalance = (consultant.credits ?? 0) + refundAmount;

  const originalOp = options?.operation || (typeof amountOrOperation === 'string' ? amountOrOperation : undefined);
  const originalLabel = originalOp ? (CREDIT_OPERATION_CONFIG[originalOp]?.label || originalOp) : '';

  const tx: CreditTransaction = {
    id: `tx_refund_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    consultantId: consultant.id,
    consultantName: consultant.name,
    performedByUserId: currentUser.id,
    performedByUserName: currentUser.name,
    performedByUserRole: currentUser.role,
    isCollaborator: currentUser.role === 'collaboratore',
    collaboratorName: currentUser.role === 'collaboratore' ? currentUser.name : undefined,
    operation: 'storno_crediti_errore',
    operationLabel: `Storno/Ripristino: +${refundAmount} crediti (${originalLabel || 'Operazione non riuscita'})`,
    creditsCost: -refundAmount, // negative cost indicates credit refund
    remainingCredits: newBalance,
    companyName: options?.companyName,
    companyVat: options?.companyVat,
    date: new Date().toISOString(),
    notes: reason || `Ripristino di ${refundAmount} crediti: operazione non andata a buon fine`
  };

  recordCreditTransaction(tx);
  refundCreditsToLots(consultant.id, refundAmount);

  const updatedConsultant: AppUser = {
    ...consultant,
    credits: newBalance
  };
  onUpdateUser(updatedConsultant);
  saveUserToFirestore(updatedConsultant).catch(err => {
    console.warn('Could not sync refunded credits to Firestore:', err);
  });

  return {
    success: true,
    refundedAmount: refundAmount,
    newBalance,
    transaction: tx
  };
}

/**
 * Algoritmo dinamico per il calcolo del prezzo dei crediti
 * Formula logaritmica vincolata con floor a 0,60€ e arrotondamento all'euro inferiore.
 * Operazione non soggetta a IVA ex Legge 190/2014 (commi 54-89).
 */
export function calcolaPrezzoCrediti(crediti: number): {
  crediti: number;
  costoTotaleEsatto: number;
  prezzoFinaleEuro: number;
  costoUnitarioEffettivo: number;
} {
  const q = Math.max(1, Math.round(crediti));
  if (q < 200) {
    const costoTot = Math.floor(q * 0.10);
    return {
      crediti: q,
      costoTotaleEsatto: Number((q * 0.10).toFixed(2)),
      prezzoFinaleEuro: costoTot,
      costoUnitarioEffettivo: 0.10
    };
  }

  // Scala crediti moltiplicata x10 rispetto al listino originale (stesso prezzo in € per lo
  // stesso valore reale, ma 10 crediti operativi al posto di 1): soglie e floor riscalati di
  // conseguenza, BASE_COSTO/TARGET_COSTO (in €) invariati.
  const BASE_CREDITI = 200;
  const BASE_COSTO = 20;
  const TARGET_CREDITI = 15000;
  const TARGET_COSTO = 1000;
  const PREZZO_MINIMO = 0.06;

  const p1 = BASE_COSTO / BASE_CREDITI;
  const p2 = TARGET_COSTO / TARGET_CREDITI;
  const beta = -Math.log(p2 / p1) / Math.log(TARGET_CREDITI / BASE_CREDITI);

  // Prezzo unitario teorico vincolato al floor di 0,60 €
  const prezzoTeorico = p1 * Math.pow(q / BASE_CREDITI, -beta);
  const costoUnitarioTeorico = Math.max(PREZZO_MINIMO, prezzoTeorico);

  const costoTotaleEsatto = q * costoUnitarioTeorico;
  
  // Arrotondamento all'euro inferiore
  const costoTotaleFinale = Math.floor(costoTotaleEsatto);
  const costoUnitarioEffettivo = Number((costoTotaleFinale / q).toFixed(4));

  return {
    crediti: q,
    costoTotaleEsatto: Number(costoTotaleEsatto.toFixed(2)),
    prezzoFinaleEuro: costoTotaleFinale,
    costoUnitarioEffettivo: costoUnitarioEffettivo
  };
}

/**
 * Listino standard dei pacchetti crediti predefiniti acquistabili con Stripe
 * Operazione non soggetta a IVA ex Legge 190/2014 (commi 54-89)
 */
export const DEFAULT_CREDIT_PACKAGES: CreditPackage[] = [
  {
    id: 'pack_20',
    name: '200 Crediti',
    credits: 200,
    priceEuros: 20.00,
    vatRatePercent: 0,
    badge: '0,10 € / credito',
    description: '',
  },
  {
    id: 'pack_50',
    name: '500 Crediti',
    credits: 500,
    priceEuros: 45.00,
    vatRatePercent: 0,
    badge: '0,09 € / credito',
    description: '',
  },
  {
    id: 'pack_100',
    name: '1000 Crediti',
    credits: 1000,
    priceEuros: 85.00,
    vatRatePercent: 0,
    badge: '0,085 € / credito',
    description: '',
  },
  {
    id: 'pack_250',
    name: '2500 Crediti',
    credits: 2500,
    priceEuros: 195.00,
    vatRatePercent: 0,
    badge: '0,078 € / credito',
    description: '',
  },
  {
    id: 'pack_500',
    name: '5000 Crediti',
    credits: 5000,
    priceEuros: 370.00,
    vatRatePercent: 0,
    badge: '0,074 € / credito',
    description: '',
  },
  {
    id: 'pack_1000',
    name: '10000 Crediti',
    credits: 10000,
    priceEuros: 690.00,
    vatRatePercent: 0,
    badge: '0,069 € / credito',
    description: '',
  },
  {
    id: 'pack_1500',
    name: '15000 Crediti',
    credits: 15000,
    priceEuros: 1000.00,
    vatRatePercent: 0,
    badge: '0,067 € / credito',
    description: '',
  }
];

export interface RechargeCreditsParams {
  consultantId: string;
  creditsToAdd: number;
  amountPaidEuros?: number;
  paymentReference?: string;
  packageName?: string;
  allUsers: AppUser[];
  onUpdateUser: (updatedUser: AppUser) => void;
  notes?: string;
  // Se presente, il saldo autoritativo confermato dal server (es. gia' scritto su Firestore dal
  // webhook Stripe o dall'endpoint di verifica sandbox) da usare come nuovo saldo invece di
  // calcolarlo localmente come currentBal + creditsToAdd. Evita un doppio accredito quando il
  // server ha gia' effettuato la scrittura autoritativa e questa chiamata serve solo a
  // riflettere il risultato e registrare lo storico/lotto in locale.
  authoritativeNewBalance?: number;
}

/**
 * Accedita un pacchetto di crediti acquistato online con Stripe (o manuale)
 * Genera un nuovo lotto a 36 mesi, aggiorna il saldo del consulente e registra la transazione.
 */
export function rechargeCreditsForConsultant(params: RechargeCreditsParams): {
  success: boolean;
  newBalance: number;
  transaction?: CreditTransaction;
  lot?: CreditLot;
  error?: string;
  alreadyProcessed?: boolean;
} {
  const {
    consultantId,
    creditsToAdd,
    amountPaidEuros,
    paymentReference,
    packageName,
    allUsers,
    onUpdateUser,
    notes,
    authoritativeNewBalance
  } = params;

  if (creditsToAdd <= 0) {
    return { success: false, newBalance: 0, error: 'I crediti da ricaricare devono essere maggiori di zero.' };
  }

  const consultant = allUsers.find(u => u.id === consultantId);
  if (!consultant) {
    return { success: false, newBalance: 0, error: 'Consulente non trovato.' };
  }

  // Difesa in profondita' lato client: se questo riferimento di pagamento e' gia' stato
  // registrato in precedenza (es. polling automatico e verifica manuale che si sovrappongono),
  // non registrare una seconda transazione/lotto per lo stesso pagamento.
  if (paymentReference) {
    const existing = loadStoredCreditTransactions().find(t => t.notes?.includes(paymentReference));
    if (existing) {
      return {
        success: true,
        newBalance: typeof consultant.credits === 'number' ? consultant.credits : 0,
        transaction: existing,
        alreadyProcessed: true
      };
    }
  }

  const date = new Date().toISOString();
  const expiresAt = calculate36MonthExpiration(date);
  const desc = packageName 
    ? `Ricarica Pacchetto ${packageName} (+${creditsToAdd} crediti)` 
    : `Ricarica Online Stripe (+${creditsToAdd} crediti)`;

  // Create new credit lot with 36-month validity
  const lot = addCreditLot({
    consultantId: consultant.id,
    credits: creditsToAdd,
    sourceType: 'acquisto',
    description: desc,
    notes: paymentReference ? `Rif. Transazione: ${paymentReference}` : (notes || 'Pagamento Stripe completato'),
    creditedAt: date
  });

  const currentBal = typeof consultant.credits === 'number' ? consultant.credits : 1000;
  const newBalance = typeof authoritativeNewBalance === 'number' ? authoritativeNewBalance : currentBal + creditsToAdd;

  const baseNotes = notes || `Ricarica Stripe di ${creditsToAdd} crediti (${amountPaidEuros ? `${amountPaidEuros.toFixed(2)} € (Non soggetta a IVA ex L. 190/2014)` : 'Stripe Checkout'}). Scadenza lotto: ${new Date(expiresAt).toLocaleDateString('it-IT')}`;
  // Il riferimento pagamento e' sempre incluso nelle note (anche quando 'notes' e' personalizzato)
  // perche' e' la chiave usata sopra per il controllo di idempotenza lato client.
  const finalNotes = paymentReference && !baseNotes.includes(paymentReference)
    ? `${baseNotes} [Rif: ${paymentReference}]`
    : baseNotes;

  const tx: CreditTransaction = {
    id: `tx_stripe_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    consultantId: consultant.id,
    consultantName: consultant.name,
    performedByUserId: consultant.id,
    performedByUserName: consultant.name,
    performedByUserRole: consultant.role,
    isCollaborator: false,
    operation: 'ricarica_crediti_stripe',
    operationLabel: desc,
    creditsCost: -creditsToAdd, // Negative indicates addition
    remainingCredits: newBalance,
    date,
    expiresAt,
    lotId: lot.id,
    notes: finalNotes
  };

  recordCreditTransaction(tx);

  const updatedConsultant: AppUser = {
    ...consultant,
    credits: newBalance
  };

  onUpdateUser(updatedConsultant);
  saveUserToFirestore(updatedConsultant).catch(err => {
    console.warn('Could not sync recharged credits to Firestore:', err);
  });

  return {
    success: true,
    newBalance,
    transaction: tx,
    lot
  };
}


