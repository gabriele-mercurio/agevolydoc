import React, { useState } from 'react';
import {
  Coins,
  X,
  Plus,
  Check,
  RotateCw,
  Sparkles,
  TrendingUp,
  History,
  Calendar,
  User,
  Building2,
  ArrowDownLeft,
  ArrowUpRight,
  Upload,
  Download,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { AppUser, CreditTransaction } from '../../types';
import {
  recordCreditTransaction,
  loadStoredCreditTransactions,
  addCreditLot,
  calculate36MonthExpiration
} from '../../utils/creditsManager';
import { uploadInvoicePdf, downloadInvoicePdf, removeInvoicePdf } from '../../utils/invoiceClient';
import { getCreditTransactionsForConsultant } from '../../firebase';

interface AdminCreditEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  consultant: AppUser | null;
  onUpdateConsultant?: (updatedUser: AppUser) => void;
  onSaveCredits?: (consultantId: string, newBalance: number, reason: string) => void;
  transactions?: CreditTransaction[];
  currentUser?: AppUser;
}

export const AdminCreditEditModal: React.FC<AdminCreditEditModalProps> = ({
  isOpen,
  onClose,
  consultant,
  onUpdateConsultant,
  onSaveCredits,
  transactions,
  currentUser
}) => {
  const [activeTab, setActiveTab] = useState<'edit' | 'history'>('edit');
  const [creditsInput, setCreditsInput] = useState<string>(() => {
    return consultant ? String(consultant.credits ?? 1000) : '1000';
  });
  const [note, setNote] = useState('Ricarica pacchetto crediti omaggio');
  const [isSuccess, setIsSuccess] = useState(false);

  // Sovrascrive localmente hasInvoice/invoiceFileName appena l'upload/rimozione riesce, cosi'
  // il link compare/scompare subito senza dipendere dal refresh del listener Firestore del
  // componente padre (stessa logica usata in CreditsHistoryModal).
  const [invoiceOverrides, setInvoiceOverrides] = useState<Record<string, { hasInvoice: boolean; invoiceFileName?: string }>>({});
  const [invoiceBusyId, setInvoiceBusyId] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);

  const isAdminViewer = currentUser?.role === 'admin';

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

  // Keep creditsInput synced when consultant changes
  React.useEffect(() => {
    if (consultant) {
      setCreditsInput(String(consultant.credits ?? 1000));
      setIsSuccess(false);
    }
  }, [consultant]);

  // La cache locale non riflette un campo fattura scritto in un'altra sessione/modale: all'apertura,
  // recuperiamo da Firestore solo i campi fattura per le transazioni di questo consulente.
  React.useEffect(() => {
    if (!isOpen || !consultant?.id) return;
    let isCancelled = false;
    getCreditTransactionsForConsultant(consultant.id).then(remoteTxs => {
      if (isCancelled || remoteTxs.length === 0) return;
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
  }, [isOpen, consultant?.id]);

  if (!isOpen || !consultant) return null;

  const effectiveTransactions = transactions || loadStoredCreditTransactions();
  const currentCredits = typeof consultant.credits === 'number' ? consultant.credits : 1000;
  const parsedNewCredits = parseInt(creditsInput, 10);
  const isValidNumber = !isNaN(parsedNewCredits) && parsedNewCredits >= 0;

  const consultantTransactions = effectiveTransactions
    .filter(t => t.consultantId === consultant.id)
    .map(t => invoiceOverrides[t.id] ? { ...t, ...invoiceOverrides[t.id] } : t);

  const handleQuickAdd = (amount: number) => {
    const current = parseInt(creditsInput, 10) || 0;
    const nextVal = Math.max(0, current + amount);
    setCreditsInput(String(nextVal));
  };

  const handleSave = () => {
    if (!isValidNumber) return;

    const newCredits = parsedNewCredits;
    const diff = newCredits - currentCredits;

    if (onSaveCredits) {
      onSaveCredits(consultant.id, newCredits, note.trim() || 'Ricarica pacchetto crediti omaggio');
    } else {
      // If balance changed, record an administrative transaction
      if (diff !== 0) {
        const isRecharge = diff > 0;
        const nowIso = new Date().toISOString();
        let expiryDate: string | undefined;

        if (isRecharge) {
          expiryDate = calculate36MonthExpiration(nowIso);
          addCreditLot({
            consultantId: consultant.id,
            credits: diff,
            sourceType: note.toLowerCase().includes('omaggio') ? 'omaggio' : 'ricarica_admin',
            description: note.trim() || `Ricarica di +${diff} crediti da Amministratore (Validità 36 mesi)`,
            notes: `Ricarica amministrativa (Scadenza 36 mesi: ${new Date(expiryDate).toLocaleDateString('it-IT')})`,
            creditedAt: nowIso
          });
        }

        const tx: CreditTransaction = {
          id: `tx_admin_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          consultantId: consultant.id,
          consultantName: consultant.name,
          performedByUserId: currentUser?.id || 'admin_manual',
          performedByUserName: currentUser?.name || 'Amministratore',
          performedByUserRole: 'admin',
          isCollaborator: false,
          operation: isRecharge ? 'ricarica_crediti_admin' : 'aggiornamento_manuale_admin',
          operationLabel: isRecharge 
            ? `Ricarica Crediti Amministratore (+${diff})`
            : `Rettifica Crediti Amministratore (${diff})`,
          creditsCost: -diff, // negative cost represents credit addition
          remainingCredits: newCredits,
          date: nowIso,
          expiresAt: expiryDate,
          notes: note.trim() || (isRecharge 
            ? `Ricarica crediti (Validità 36 mesi fino al ${new Date(expiryDate!).toLocaleDateString('it-IT')})` 
            : 'Modifica saldo da pannello Amministratore')
        };
        recordCreditTransaction(tx);
      }

      const updatedUser: AppUser = {
        ...consultant,
        credits: newCredits
      };

      if (onUpdateConsultant) {
        onUpdateConsultant(updatedUser);
      }
    }

    setIsSuccess(true);
    setTimeout(() => {
      setIsSuccess(false);
      onClose();
    }, 900);
  };

  const formatDate = (isoString: string) => {
    try {
      const d = new Date(isoString);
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
        id="modal-admin-credit-edit"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="bg-[#12202F] text-white p-4 sm:p-5 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
              <Coins className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span>Gestione Portafoglio Crediti</span>
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Consulente: <strong className="text-amber-300">{consultant.name}</strong> ({consultant.email})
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

        {/* Tab Toggle */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-4 pt-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('edit')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'edit'
                ? 'border-amber-600 text-amber-900 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Modifica & Ricarica Crediti</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'history'
                ? 'border-amber-600 text-amber-900 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Registro Consumi ({consultantTransactions.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {activeTab === 'edit' ? (
            <div className="space-y-4">
              {/* Current balance card */}
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Saldo Attuale
                  </span>
                  <span className="text-2xl font-black font-mono text-slate-900">
                    {currentCredits} <span className="text-sm font-normal text-slate-500">crediti</span>
                  </span>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <span>I collaboratori di questo consulente</span>
                  <span className="block font-semibold text-emerald-700">attingono a questo saldo</span>
                </div>
              </div>

              {/* Quick Recharge Buttons */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">
                  Ricarica Rapida:
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {[20, 50, 100, 250, 500].map(amount => (
                    <button
                      key={amount}
                      type="button"
                      onClick={() => handleQuickAdd(amount)}
                      className="px-2.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition shadow-2xs cursor-pointer text-center"
                    >
                      +{amount}
                    </button>
                  ))}
                </div>
              </div>

              {/* Numerical Direct Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">
                  Imposta Saldo Totale Esatto:
                </label>
                <div className="relative">
                  <Coins className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={creditsInput}
                    onChange={e => setCreditsInput(e.target.value)}
                    className="w-full pl-9 pr-20 py-2.5 text-base font-bold font-mono rounded-xl border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 outline-none transition"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-semibold">
                    crediti
                  </span>
                </div>
                {isValidNumber && parsedNewCredits !== currentCredits && (
                  <div className="text-xs font-medium pt-1">
                    {parsedNewCredits > currentCredits ? (
                      <span className="text-emerald-700">
                        Verranno aggiunti <strong>+{parsedNewCredits - currentCredits} crediti</strong> al portafoglio.
                      </span>
                    ) : (
                      <span className="text-rose-700">
                        Verranno decurtati <strong>{parsedNewCredits - currentCredits} crediti</strong> dal portafoglio.
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Note / Causale */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">
                  Causale / Note Ricarica (registrata nel log):
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Es. Ricarica pacchetto 1000 crediti, bonus promozionale..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-amber-500 focus:ring-1 focus:ring-amber-200 outline-none transition"
                />
              </div>

              {/* 36-Month Expiry Regulatory Notice */}
              <div className="p-3 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs flex items-start gap-2.5 text-amber-900">
                <Calendar className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <span className="font-bold text-amber-950 block">
                    Regola Scadenza Crediti: 36 Mesi
                  </span>
                  <p className="text-[11px] text-amber-800 leading-relaxed">
                    Tutti i crediti accreditati (acquistati, omaggiati o attribuiti all'iscrizione) hanno validità legale di <strong>36 mesi</strong>. Il consulente riceve un avviso automatico ad ogni accesso se ha crediti in scadenza entro <strong>30 giorni</strong>.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            /* Transactions history tab */
            <div>
              {invoiceError && (
                <div className="mb-3 p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="flex-1">{invoiceError}</div>
                  <button type="button" onClick={() => setInvoiceError(null)} className="text-rose-400 hover:text-rose-600 cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {consultantTransactions.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs">
                  Nessun movimento registrato per questo consulente.
                </div>
              ) : (
                <div className="space-y-2">
                  {consultantTransactions.map(tx => {
                    const isRecharge = tx.creditsCost < 0;
                    return (
                      <div 
                        key={tx.id} 
                        className="p-3 bg-slate-50 hover:bg-slate-100/80 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 transition"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">
                              {tx.operationLabel}
                            </span>
                            {tx.isCollaborator && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                                Collab: {tx.collaboratorName || tx.performedByUserName}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2">
                            <span>{formatDate(tx.date)}</span>
                            {tx.companyName && (
                              <span>• {tx.companyName}</span>
                            )}
                          </div>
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
                              {isAdminViewer && (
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
                              {isAdminViewer && tx.hasInvoice && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveInvoice(tx)}
                                  disabled={invoiceBusyId === tx.id}
                                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 disabled:opacity-50 cursor-pointer"
                                >
                                  Rimuovi
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          {isRecharge ? (
                            <span className="font-mono font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 block">
                              +{Math.abs(tx.creditsCost)} crediti
                            </span>
                          ) : (
                            <span className="font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 block">
                              -{tx.creditsCost} crediti
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400 font-mono block mt-0.5">
                            Saldo: {tx.remainingCredits}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition cursor-pointer"
          >
            Annulla
          </button>

          {activeTab === 'edit' && (
            <button
              type="button"
              disabled={!isValidNumber || isSuccess}
              onClick={handleSave}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm cursor-pointer ${
                isSuccess
                  ? 'bg-emerald-600 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              {isSuccess ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Crediti Aggiornati!</span>
                </>
              ) : (
                <>
                  <Coins className="w-4 h-4" />
                  <span>Salva Nuovo Saldo</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
