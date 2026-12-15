import React, { useState, useMemo, useEffect } from 'react';
import { 
  Coins, 
  X, 
  Search, 
  Calendar, 
  User, 
  Users, 
  Building2, 
  ArrowUpRight, 
  ArrowDownLeft, 
  FileText, 
  Sparkles, 
  RefreshCw, 
  TrendingUp, 
  FileCheck, 
  CheckCircle2,
  Info,
  Clock,
  Settings2,
  AlertTriangle,
  Layers,
  ShieldAlert,
  CreditCard,
  Upload,
  Download,
  Loader2
} from 'lucide-react';
import { AppUser, CreditTransaction, CreditLot, ExpiringCreditsSummary, CREDIT_OPERATION_CONFIG } from '../../types';
import {
  getConsultantWallet,
  loadStoredCreditTransactions,
  useCreditCosts,
  getConsultantCreditLots,
  checkExpiringCreditsForConsultant,
  calculateDaysRemaining
} from '../../utils/creditsManager';
import { uploadInvoicePdf, downloadInvoicePdf, removeInvoicePdf } from '../../utils/invoiceClient';
import { getCreditTransactionsForConsultant, getAllCreditTransactionsFromFirestore } from '../../firebase';

interface CreditsHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AppUser;
  allUsers: AppUser[];
  transactions?: CreditTransaction[];
  targetConsultantId?: string; // Optional: when Admin views a specific consultant's history
  onOpenPricingConfig?: () => void;
  onOpenCreditTopup?: () => void;
}

export const CreditsHistoryModal: React.FC<CreditsHistoryModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  allUsers,
  transactions,
  targetConsultantId,
  onOpenPricingConfig,
  onOpenCreditTopup
}) => {
  const { getCost, getBadge } = useCreditCosts();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCollaboratorFilter, setSelectedCollaboratorFilter] = useState<string>('all');
  const [showPricingTable, setShowPricingTable] = useState(false);
  const [activeTab, setActiveTab] = useState<'transactions' | 'lots'>('transactions');

  // Sovrascrive localmente hasInvoice/invoiceFileName appena l'upload/rimozione riesce, cosi'
  // il link compare/scompare subito nel registro senza dipendere dal refresh del listener
  // Firestore del componente padre.
  const [invoiceOverrides, setInvoiceOverrides] = useState<Record<string, { hasInvoice: boolean; invoiceFileName?: string }>>({});
  const [invoiceBusyId, setInvoiceBusyId] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);

  const rawTransactions = transactions || loadStoredCreditTransactions();
  const effectiveTransactions = useMemo(() => {
    if (Object.keys(invoiceOverrides).length === 0) return rawTransactions;
    return rawTransactions.map(t => invoiceOverrides[t.id] ? { ...t, ...invoiceOverrides[t.id] } : t);
  }, [rawTransactions, invoiceOverrides]);

  const handleUploadInvoice = async (tx: CreditTransaction, file: File) => {
    setInvoiceError(null);
    setInvoiceBusyId(tx.id);
    try {
      const data = await uploadInvoicePdf(tx.id, tx.consultantId, file);
      if (!data.success) {
        setInvoiceError(data.error || 'Errore durante il caricamento della fattura.');
        return;
      }
      setInvoiceOverrides(prev => ({ ...prev, [tx.id]: { hasInvoice: true, invoiceFileName: file.name } }));
    } finally {
      setInvoiceBusyId(null);
    }
  };

  const handleDownloadInvoice = async (tx: CreditTransaction) => {
    setInvoiceError(null);
    setInvoiceBusyId(tx.id);
    try {
      const data = await downloadInvoicePdf(tx.id);
      if (!data.success) {
        setInvoiceError(data.error || 'Impossibile recuperare la fattura.');
      }
    } finally {
      setInvoiceBusyId(null);
    }
  };

  const handleRemoveInvoice = async (tx: CreditTransaction) => {
    setInvoiceError(null);
    setInvoiceBusyId(tx.id);
    try {
      const data = await removeInvoicePdf(tx.id);
      if (!data.success) {
        setInvoiceError(data.error || 'Impossibile rimuovere la fattura.');
        return;
      }
      setInvoiceOverrides(prev => ({ ...prev, [tx.id]: { hasInvoice: false, invoiceFileName: undefined } }));
    } finally {
      setInvoiceBusyId(null);
    }
  };

  // Determine which consultant wallet we are inspecting
  const effectiveConsultantId = useMemo(() => {
    if (targetConsultantId) return targetConsultantId;
    if (currentUser.role === 'consulente') return currentUser.id;
    if (currentUser.role === 'collaboratore') {
      return currentUser.parentConsultantId || currentUser.createdByUserId || '';
    }
    return '';
  }, [targetConsultantId, currentUser]);

  // La cache locale (localStorage) di credit_transactions non si aggiorna mai da sola quando un
  // campo viene scritto lato server in un'altra sessione o in un altro modale (es. l'admin che
  // carica una fattura da AdminCreditEditModal, poi apre questo registro): all'apertura,
  // recuperiamo da Firestore solo i campi fattura, cosi' il link di download/il pulsante di
  // caricamento riflettono subito lo stato vero, senza bisogno di un refresh globale.
  // L'admin in vista globale (nessun targetConsultantId, quindi nessun consulente specifico a cui
  // scopare la query) legge tutte le transazioni; un consulente/collaboratore usa la query
  // scoperta al proprio consultantId, l'unica permessa dalle regole di sicurezza per un non-admin.
  useEffect(() => {
    if (!isOpen) return;
    const isAdminGlobalView = currentUser.role === 'admin' && !targetConsultantId;
    if (!isAdminGlobalView && !effectiveConsultantId) return;
    let isCancelled = false;
    const fetchPromise = isAdminGlobalView
      ? getAllCreditTransactionsFromFirestore()
      : getCreditTransactionsForConsultant(effectiveConsultantId);
    fetchPromise.then(remoteTxs => {
      if (isCancelled || !remoteTxs || remoteTxs.length === 0) return;
      setInvoiceOverrides(prev => {
        const next = { ...prev };
        remoteTxs.forEach(rtx => {
          if (rtx.hasInvoice && !next[rtx.id]) {
            next[rtx.id] = { hasInvoice: true, invoiceFileName: rtx.invoiceFileName };
          }
        });
        return next;
      });
    });
    return () => { isCancelled = true; };
  }, [isOpen, effectiveConsultantId, currentUser.role, targetConsultantId]);

  const targetConsultant = useMemo(() => {
    return allUsers.find(u => u.id === effectiveConsultantId) || null;
  }, [allUsers, effectiveConsultantId]);

  const wallet = useMemo(() => {
    if (targetConsultant) {
      return {
        consultant: targetConsultant,
        isExempt: false,
        availableCredits: typeof targetConsultant.credits === 'number' ? targetConsultant.credits : 1000,
        isCollaborator: currentUser.role === 'collaboratore',
        consultantName: targetConsultant.name
      };
    }
    return getConsultantWallet(currentUser, allUsers);
  }, [currentUser, allUsers, targetConsultant]);

  // Filter transactions
  const consultantTransactions = useMemo(() => {
    if (currentUser.role === 'admin' && !targetConsultantId) {
      // Admin global view: all transactions
      return effectiveTransactions;
    }
    // Filter by consultant wallet
    return effectiveTransactions.filter(t => t.consultantId === effectiveConsultantId);
  }, [effectiveTransactions, currentUser, targetConsultantId, effectiveConsultantId]);

  // Consultant credit lots (tracked with 36-month expiration)
  const consultantLots = useMemo(() => {
    if (!effectiveConsultantId) return [];
    return getConsultantCreditLots(effectiveConsultantId);
  }, [effectiveConsultantId]);

  // Expiring summary (within 30 days)
  const expiringSummary: ExpiringCreditsSummary = useMemo(() => {
    if (!effectiveConsultantId) {
      return {
        hasExpiringCredits: false,
        totalExpiringCredits: 0,
        expiringLots: [],
        soonestExpiryDate: null,
        minDaysRemaining: null
      };
    }
    return checkExpiringCreditsForConsultant(effectiveConsultantId, 30);
  }, [effectiveConsultantId]);

  // Distinct collaborators who executed actions in this wallet
  const collaboratorsList = useMemo(() => {
    const names = new Set<string>();
    consultantTransactions.forEach(t => {
      if (t.isCollaborator && t.performedByUserName) {
        names.add(t.performedByUserName);
      }
    });
    return Array.from(names);
  }, [consultantTransactions]);

  const filteredTransactions = useMemo(() => {
    return consultantTransactions.filter(t => {
      if (selectedCollaboratorFilter !== 'all') {
        if (selectedCollaboratorFilter === '__consultant__') {
          if (t.isCollaborator) return false;
        } else {
          if (!t.isCollaborator || t.performedByUserName !== selectedCollaboratorFilter) return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchOp = t.operationLabel?.toLowerCase().includes(q);
        const matchUser = t.performedByUserName?.toLowerCase().includes(q);
        const matchCollab = t.collaboratorName?.toLowerCase().includes(q);
        const matchComp = t.companyName?.toLowerCase().includes(q);
        const matchVat = t.companyVat?.toLowerCase().includes(q);
        const matchNotes = t.notes?.toLowerCase().includes(q);
        if (!matchOp && !matchUser && !matchCollab && !matchComp && !matchVat && !matchNotes) {
          return false;
        }
      }

      return true;
    });
  }, [consultantTransactions, selectedCollaboratorFilter, searchQuery]);

  // Filter credit lots by search query
  const filteredLots = useMemo(() => {
    return consultantLots.filter(lot => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDesc = lot.description.toLowerCase().includes(q);
        const matchType = lot.sourceType.toLowerCase().includes(q);
        const matchNotes = lot.notes?.toLowerCase().includes(q);
        if (!matchDesc && !matchType && !matchNotes) return false;
      }
      return true;
    });
  }, [consultantLots, searchQuery]);

  if (!isOpen) return null;

  const formatDate = (isoString: string) => {
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      return d.toLocaleDateString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/75 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        id="modal-credits-history"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Modal Header */}
        <div className="bg-[#12202F] text-white p-4 sm:p-5 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
              <Coins className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Portafoglio Crediti & Registro Consumi
                </h3>
                {currentUser.role === 'admin' && !targetConsultantId && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                    Registro Globale Admin
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {currentUser.role === 'consulente' && 'Visualizza il saldo crediti attuale e lo storico delle operazioni svolte da te e dai tuoi collaboratori.'}
                {currentUser.role === 'collaboratore' && `Stai attingendo al portafoglio crediti dello Studio "${wallet.consultantName}".`}
                {currentUser.role === 'admin' && (targetConsultant ? `Portafoglio di: ${targetConsultant.name}` : 'Riepilogo generale consumi crediti piattaforma')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title="Chiudi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Highlight: Wallet Balance & Pricing Toggle */}
        <div className="bg-slate-50 border-b border-slate-200 p-4 sm:p-5 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-4">
            <div className="bg-white px-4 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                <Coins className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  {currentUser.role === 'admin' && !targetConsultantId ? 'Crediti Amministratore' : 'Saldo Crediti Disponibili'}
                </span>
                <span className="text-xl sm:text-2xl font-black font-mono text-slate-900 leading-tight">
                  {wallet.isExempt && currentUser.role === 'admin' && !targetConsultantId ? 'Illimitati' : `${wallet.availableCredits} Crediti`}
                </span>
              </div>
            </div>

            {wallet.consultant && (
              <div className="text-xs text-slate-600 hidden md:block">
                <span className="text-slate-400 text-[11px] block">Titolare portafoglio:</span>
                <strong className="text-slate-800 font-semibold">{wallet.consultantName}</strong>
                {currentUser.role === 'collaboratore' && (
                  <span className="text-[11px] text-emerald-700 block mt-0.5">
                    (I collaboratori attingono a questo saldo)
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {currentUser.role === 'consulente' && onOpenCreditTopup && (
              <button
                type="button"
                id="modal-credits-history-topup-btn"
                onClick={() => {
                  onClose();
                  onOpenCreditTopup();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-xs hover:shadow-amber-500/20 transition cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Ricarica con Stripe</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowPricingTable(prev => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition cursor-pointer shadow-2xs"
            >
              <Info className="w-3.5 h-3.5 text-blue-600" />
              <span>{showPricingTable ? 'Nascondi Listino Costi' : 'Listino Consumo Crediti'}</span>
            </button>
          </div>
        </div>

        {/* Pricing Accordion */}
        {showPricingTable && (
          <div className="bg-amber-50/70 border-b border-amber-200/80 p-4 shrink-0 animate-in fade-in duration-200">
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-amber-600" />
                  <span>Costi in Crediti per Singola Operazione</span>
                </h4>
                <span className="text-[10px] text-amber-800 font-medium">
                  (Non applicabile all&apos;amministratore)
                </span>
              </div>
              {currentUser.role === 'admin' && onOpenPricingConfig && (
                <button
                  type="button"
                  onClick={onOpenPricingConfig}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white shadow-2xs transition cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Modifica Tariffario (Admin)</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Nuovo calcolo De Minimis</span>
                {getCost('nuovo_calcolo_deminimis') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('nuovo_calcolo_deminimis')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Aggiorna calcolo De Minimis</span>
                {getCost('aggiorna_calcolo_deminimis') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('aggiorna_calcolo_deminimis')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Nuovo calcolo Rating MCC</span>
                {getCost('nuovo_calcolo_mcc') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('nuovo_calcolo_mcc')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Aggiorna calcolo MCC</span>
                {getCost('aggiorna_calcolo_mcc') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('aggiorna_calcolo_mcc')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Nuova simulazione SIMEST</span>
                {getCost('nuova_simulazione_simest') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('nuova_simulazione_simest')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Modifica simulazione SIMEST</span>
                {getCost('modifica_simulazione_simest') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('modifica_simulazione_simest')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs">
                <span className="font-semibold text-slate-700 block text-[11px]">Nomina collaboratore</span>
                {getCost('nomina_collaboratore') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('nomina_collaboratore')} crediti</span>
                )}
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-amber-200/70 shadow-2xs col-span-2 sm:col-span-1">
                <span className="font-semibold text-slate-700 block text-[11px]">Crea Check-list Documentale</span>
                {getCost('nuova_checklist') === 0 ? (
                  <span className="font-semibold text-emerald-700 text-xs">Gratuito (0 crediti)</span>
                ) : (
                  <span className="font-mono font-bold text-amber-700 text-sm">{getCost('nuova_checklist')} crediti</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Expiring Credits Alert Banner (< 30 days) */}
        {expiringSummary.hasExpiringCredits && (
          <div className="bg-amber-500/10 border-b border-amber-300/80 px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 animate-in fade-in duration-200 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold block">
                  Attenzione: {expiringSummary.totalExpiringCredits} crediti in scadenza a 36 mesi entro 30 giorni
                </span>
                <span className="text-[11px] text-amber-900/80">
                  Prima data di scadenza: {expiringSummary.soonestExpiryDate ? formatDate(expiringSummary.soonestExpiryDate) : '-'} (tra {expiringSummary.minDaysRemaining} {expiringSummary.minDaysRemaining === 1 ? 'giorno' : 'giorni'}).
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('lots')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs transition cursor-pointer shrink-0 self-start sm:self-auto"
            >
              Visualizza Scadenze Lotti
            </button>
          </div>
        )}

        {/* Tab Selector */}
        <div className="bg-slate-100/80 border-b border-slate-200 px-4 sm:px-5 pt-2 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('transactions')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'transactions'
                ? 'border-amber-600 text-amber-950 bg-white rounded-t-lg shadow-2xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>Registro Movimenti ({filteredTransactions.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('lots')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'lots'
                ? 'border-amber-600 text-amber-950 bg-white rounded-t-lg shadow-2xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-amber-600" />
            <span>Lotti & Scadenze a 36 Mesi</span>
            {expiringSummary.hasExpiringCredits ? (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                {expiringSummary.totalExpiringCredits} in scadenza
              </span>
            ) : (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                {consultantLots.length}
              </span>
            )}
          </button>
        </div>

        {/* Filter Toolbar */}
        <div className="p-3 sm:px-5 border-b border-slate-100 bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={activeTab === 'transactions' ? "Cerca operazione, collaboratore o azienda cliente..." : "Cerca lotto, causale o tipologia accredito..."}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 focus:ring-1 focus:ring-amber-200 outline-none transition"
            />
          </div>

          {activeTab === 'transactions' && collaboratorsList.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] text-slate-500 font-medium">Autore:</span>
              <select
                value={selectedCollaboratorFilter}
                onChange={e => setSelectedCollaboratorFilter(e.target.value)}
                className="text-xs py-1.5 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 focus:bg-white outline-none cursor-pointer"
              >
                <option value="all">Tutti gli utenti ({consultantTransactions.length})</option>
                <option value="__consultant__">Solo Consulente Titolare</option>
                {collaboratorsList.map(name => (
                  <option key={name} value={name}>
                    Collab: {name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Modal Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {invoiceError && (
            <div className="mb-3 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1">{invoiceError}</div>
              <button type="button" onClick={() => setInvoiceError(null)} className="text-rose-400 hover:text-rose-600 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {activeTab === 'lots' ? (
            /* Lots & 36-Month Expirations View */
            <div className="space-y-4">
              {filteredLots.length === 0 ? (
                <div className="py-12 text-center text-slate-400">
                  <Coins className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  <p className="text-xs font-semibold text-slate-600">Nessun lotto crediti trovato.</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {searchQuery ? 'Modifica la chiave di ricerca inserita.' : 'I nuovi crediti accreditati verranno tracciati automaticamente in questa sezione.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <th className="py-2.5 px-3">Descrizione & Origine</th>
                        <th className="py-2.5 px-3">Data Accredito</th>
                        <th className="py-2.5 px-3">Scadenza (36 Mesi)</th>
                        <th className="py-2.5 px-3 text-right">Iniziali</th>
                        <th className="py-2.5 px-3 text-right">Residui</th>
                        <th className="py-2.5 px-3 text-center">Stato Lotto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredLots.map(lot => {
                        const days = calculateDaysRemaining(lot.expiresAt);
                        const isExpired = days <= 0 && lot.remainingCredits > 0;
                        const isExpiringSoon = days > 0 && days <= 30 && lot.remainingCredits > 0;
                        const isDepleted = lot.remainingCredits === 0;

                        return (
                          <tr key={lot.id} className="hover:bg-slate-50/60 transition">
                            <td className="py-3 px-3">
                              <div className="space-y-0.5">
                                <span className="font-bold text-slate-900 block">
                                  {lot.description}
                                </span>
                                <span className="inline-block text-[10px] px-2 py-0.5 rounded-md font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                  {lot.sourceType === 'iscrizione' && 'Iscrizione'}
                                  {lot.sourceType === 'acquisto' && 'Acquisto'}
                                  {lot.sourceType === 'omaggio' && 'Omaggio'}
                                  {lot.sourceType === 'ricarica_admin' && 'Ricarica Admin'}
                                  {lot.sourceType === 'storno_ripristino' && 'Ripristino'}
                                </span>
                              </div>
                            </td>

                            <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                              {formatDate(lot.creditedAt)}
                            </td>

                            <td className="py-3 px-3 font-mono text-[11px] whitespace-nowrap">
                              <span className={isExpiringSoon ? 'font-bold text-rose-600' : 'text-slate-800'}>
                                {formatDate(lot.expiresAt)}
                              </span>
                            </td>

                            <td className="py-3 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                              {lot.originalCredits}
                            </td>

                            <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                              {lot.remainingCredits} crediti
                            </td>

                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              {isDepleted ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                                  Esaurito
                                </span>
                              ) : isExpired ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-300">
                                  Scaduto
                                </span>
                              ) : isExpiringSoon ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 animate-pulse">
                                  Scade tra {days} {days === 1 ? 'giorno' : 'giorni'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Valido ({days} gg rimasti)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            /* Modal Body: Transactions Log Table */
            filteredTransactions.length === 0 ? (
            <div className="text-center py-12 px-4 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <Clock className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-800">
                  Nessun consumo crediti registrato
                </h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {searchQuery.trim() 
                    ? 'Nessuna operazione corrisponde ai filtri impostati.'
                    : 'Le operazioni svolte dal consulente o dai collaboratori appariranno in questo registro con data, ora, autore e saldo residuo.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <th className="py-2.5 px-3">Data e Ora</th>
                      <th className="py-2.5 px-3">Autore / Collaboratore</th>
                      <th className="py-2.5 px-3">Operazione Svolta</th>
                      <th className="py-2.5 px-3 text-right">Consumo</th>
                      <th className="py-2.5 px-3 text-right">Saldo Residuo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredTransactions.map(tx => {
                      const isRecharge = tx.creditsCost < 0;

                      return (
                        <tr key={tx.id} className="hover:bg-slate-50/60 transition">
                          {/* Data e Ora */}
                          <td className="py-3 px-3 whitespace-nowrap text-slate-600 font-mono text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-slate-400" />
                              <span>{formatDate(tx.date)}</span>
                            </div>
                          </td>

                          {/* Collaboratore (eventuale) */}
                          <td className="py-3 px-3">
                            {tx.isCollaborator ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <Users className="w-3 h-3" />
                                  <span>{tx.collaboratorName || tx.performedByUserName}</span>
                                </span>
                                <div className="text-[10px] text-slate-400">Collaboratore</div>
                              </div>
                            ) : tx.performedByUserRole === 'admin' && isRecharge ? (
                              // Le ricariche fatte dall'amministratore non devono rivelare la sua
                              // identita' in questo registro: nessuna indicazione di provenienza.
                              <span className="text-slate-400 italic text-[11px]">-</span>
                            ) : tx.performedByUserRole === 'admin' ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                  <User className="w-3 h-3" />
                                  <span>{tx.performedByUserName}</span>
                                </span>
                                <div className="text-[10px] text-rose-500 font-medium">Amministratore</div>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                  <User className="w-3 h-3" />
                                  <span>{tx.performedByUserName}</span>
                                </span>
                                <div className="text-[10px] text-slate-400">Consulente (Titolare)</div>
                              </div>
                            )}
                          </td>

                          {/* Operazione */}
                          <td className="py-3 px-3 max-w-[320px]">
                            <div className="space-y-0.5">
                              <span className="font-bold text-slate-900 block truncate" title={tx.operationLabel}>
                                {tx.operationLabel}
                              </span>
                              {tx.companyName && (
                                <span className="text-[11px] text-slate-500 flex items-center gap-1 truncate">
                                  <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{tx.companyName}</span>
                                  {tx.companyVat && <span className="font-mono text-slate-400 shrink-0">({tx.companyVat})</span>}
                                </span>
                              )}
                              {tx.notes && (
                                <span className="text-[11px] text-slate-500 line-clamp-1 break-all" title={tx.notes}>
                                  {tx.notes}
                                </span>
                              )}
                              {isRecharge && (
                                <div className="pt-1 flex items-center gap-3 flex-wrap">
                                  {tx.hasInvoice && (
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadInvoice(tx)}
                                      disabled={invoiceBusyId === tx.id}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 underline disabled:opacity-50 cursor-pointer"
                                    >
                                      {invoiceBusyId === tx.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                                      <span>Fattura{tx.invoiceFileName ? ` (${tx.invoiceFileName})` : ''}</span>
                                    </button>
                                  )}
                                  {currentUser.role === 'admin' && (
                                    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer">
                                      {invoiceBusyId === tx.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                                      <span>{tx.hasInvoice ? 'Sostituisci fattura' : 'Carica fattura (PDF)'}</span>
                                      <input
                                        type="file"
                                        accept="application/pdf"
                                        className="hidden"
                                        disabled={invoiceBusyId === tx.id}
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          if (file) handleUploadInvoice(tx, file);
                                          e.target.value = '';
                                        }}
                                      />
                                    </label>
                                  )}
                                  {currentUser.role === 'admin' && tx.hasInvoice && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveInvoice(tx)}
                                      disabled={invoiceBusyId === tx.id}
                                      className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 disabled:opacity-50 cursor-pointer"
                                    >
                                      Rimuovi
                                    </button>
                                  )}
                                  {currentUser.role !== 'admin' && !tx.hasInvoice && tx.performedByUserRole !== 'admin' && (
                                    <span className="text-[11px] text-slate-400 italic">
                                      La fattura sarà disponibile a breve
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Consumo */}
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {isRecharge ? (
                              <span className="inline-flex items-center gap-0.5 font-mono font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                <ArrowDownLeft className="w-3 h-3" />
                                +{Math.abs(tx.creditsCost)} crediti
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                                <ArrowUpRight className="w-3 h-3" />
                                -{tx.creditsCost} crediti
                              </span>
                            )}
                          </td>

                          {/* Saldo Residuo */}
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                            {tx.remainingCredits} crediti
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>

        {/* Modal Footer */}
        <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-slate-500">
            {activeTab === 'transactions' ? (
              <span>Mostrati <strong>{filteredTransactions.length}</strong> movimenti nel registro</span>
            ) : (
              <span>Mostrati <strong>{filteredLots.length}</strong> lotti crediti tracciati (Validità 36 mesi)</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-200/70 border border-slate-300 transition cursor-pointer"
          >
            Chiudi
          </button>
        </div>
      </div>
    </div>
  );
};
