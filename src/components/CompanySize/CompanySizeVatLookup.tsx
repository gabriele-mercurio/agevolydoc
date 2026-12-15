import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Building2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Plus,
  X,
  Check,
  RefreshCw,
  Ruler,
  ChevronDown,
  Briefcase,
  Send
} from 'lucide-react';
import {
  EnterpriseEntity,
  ManagedCompany,
  SavedCompanySizeAnalysis,
  CompanySizeInput,
  CompanySizeResult,
  AppUser,
  CreditOperationType
} from '../../types';
import { lookupCompanyOnly } from '../../utils/rnaFetcher';
import { createEmptyCompanySizeInput, createCompanySizeInputWithMccPrefill } from '../../utils/companySizeCalculations';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { useCreditCosts } from '../../utils/creditsManager';
import { buildOperationLock, isLockHeldByOther } from '../../utils/operationLocks';
import { setCompanyOperationLock } from '../../firebase';
import { RequestCompanySizeClientModal, CompanySizeRequestRecipient } from './RequestCompanySizeClientModal';

interface CompanySizeVatLookupProps {
  currentEntity?: EnterpriseEntity;
  activeInput: CompanySizeInput;
  activeResult?: CompanySizeResult;
  companies: ManagedCompany[];
  users: AppUser[];
  currentUser: AppUser;
  isEditing?: boolean;
  onUnlockEditing?: () => void;
  onApplyCompany: (entity: EnterpriseEntity, input?: CompanySizeInput) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onResetSimulation?: () => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  onRequestClientCompilation?: (company: ManagedCompany, recipient: CompanySizeRequestRecipient, requestType: 'nuovo' | 'aggiornamento') => Promise<boolean>;
}

export const CompanySizeVatLookup: React.FC<CompanySizeVatLookupProps> = ({
  currentEntity,
  activeInput,
  activeResult,
  companies,
  users,
  currentUser,
  isEditing = true,
  onUnlockEditing,
  onApplyCompany,
  onAddCompanyToPortfolio,
  onResetSimulation,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
  onRequestClientCompilation,
}) => {
  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;
  const canManageCompanySize = permissions.canManageCompanySize;
  const canRequestCompanySizeFromClient = permissions.canRequestCompanySizeFromClient;
  const { getBadge } = useCreditCosts();
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);

  const [vatInput, setVatInput] = useState(() => currentEntity?.vatNumber || '');
  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(() => currentEntity || null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isActionFeedback, setIsActionFeedback] = useState<string | null>(null);
  const lastLookedUpVatRef = useRef<string>(currentEntity?.vatNumber || '');
  const [activeDeductedOp, setActiveDeductedOp] = useState<{ op: CreditOperationType; vat: string; companyName?: string } | null>(null);

  const handleCancelOrRefundPending = (reason?: string) => {
    if (activeDeductedOp && onRefundCreditOperation) {
      onRefundCreditOperation(
        activeDeductedOp.op,
        reason || 'Ripristino crediti: il calcolo Dimensione d\'Impresa non è stato completato',
        {
          companyVat: activeDeductedOp.vat,
          companyName: activeDeductedOp.companyName,
          operation: activeDeductedOp.op,
        }
      );
      setActiveDeductedOp(null);
    }
  };

  const activeDeductedOpRef = useRef(activeDeductedOp);
  useEffect(() => { activeDeductedOpRef.current = activeDeductedOp; }, [activeDeductedOp]);
  const onRefundCreditOperationRef = useRef(onRefundCreditOperation);
  useEffect(() => { onRefundCreditOperationRef.current = onRefundCreditOperation; }, [onRefundCreditOperation]);

  // Safety net: se la pagina viene abbandonata prima della conferma/salvataggio, rimborsa i crediti
  useEffect(() => {
    return () => {
      const pending = activeDeductedOpRef.current;
      const refund = onRefundCreditOperationRef.current;
      if (pending && refund) {
        refund(
          pending.op,
          'Ripristino crediti: pagina abbandonata prima del completamento del calcolo Dimensione d\'Impresa',
          {
            companyVat: pending.vat,
            companyName: pending.companyName,
            operation: pending.op,
          }
        );
      }
    };
  }, []);

  useEffect(() => {
    if (currentEntity?.vatNumber) {
      const clean = currentEntity.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      setVatInput(clean);
      setDetectedCompany(currentEntity);
      lastLookedUpVatRef.current = clean;
    } else {
      setVatInput('');
      setDetectedCompany(null);
      lastLookedUpVatRef.current = '';
    }
  }, [currentEntity?.vatNumber, currentEntity?.companyName]);

  const cleanVat = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

  const matchedPortfolioCompany = useMemo(() => {
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat]);

  const isCompanyInPortfolio = Boolean(matchedPortfolioCompany);
  const hasExistingAnalysis = Boolean(matchedPortfolioCompany?.companySizeAnalysis);
  const existingAnalysis = matchedPortfolioCompany?.companySizeAnalysis || null;
  const hasPendingClientRequest = matchedPortfolioCompany?.companySizeRequest?.status === 'pending';
  // Un altro utente dello stesso portfolio ha già avviato (e pagato) questo calcolo per
  // quest'azienda: finché non lo salva o non viene liberato, il pulsante resta disabilitato per
  // chiunque altro, per evitare doppie detrazioni di credito o lavoro sovrascritto.
  const companySizeLockedByOther = isLockHeldByOther(matchedPortfolioCompany?.companySizeLock, currentUser);
  // Una bozza non confermata esiste quando: il cliente ha inviato la propria compilazione
  // (status 'submitted', in attesa che il consulente prema "Riprendi compilazione" per
  // verificarla) oppure quando una sessione di modifica diretta del consulente è stata sospesa
  // e non ancora ripresa. In entrambi i casi il calcolo è bloccato in sola lettura in
  // CompanySizeModule finché non si riprende da lì: Avvia/Aggiorna/Richiedi vanno quindi
  // disabilitati qui per non avviare un flusso a pagamento in parallelo.
  const hasUnconfirmedDraft = Boolean(matchedPortfolioCompany?.companySizeDraft);
  const hasActiveClientRequest = hasPendingClientRequest || matchedPortfolioCompany?.companySizeRequest?.status === 'submitted' || hasUnconfirmedDraft;

  // Lookup in tempo reale su Codice Fiscale / P.IVA
  useEffect(() => {
    const clean = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

    if (clean.length < 8) {
      if (lastLookedUpVatRef.current && clean.length === 0) {
        lastLookedUpVatRef.current = '';
        setDetectedCompany(null);
      }
      return;
    }

    if (clean === lastLookedUpVatRef.current) return;

    if (matchedPortfolioCompany) {
      lastLookedUpVatRef.current = clean;
      const baseEntity = matchedPortfolioCompany.applicant || {
        id: matchedPortfolioCompany.id,
        companyName: matchedPortfolioCompany.companyName,
        vatNumber: matchedPortfolioCompany.vatNumber,
        atecoCode: matchedPortfolioCompany.atecoCode,
        city: matchedPortfolioCompany.city,
        relationship: 'richiedente',
        isMainApplicant: true,
      };
      setDetectedCompany(baseEntity);
      setError(null);

      // Una bozza non ancora confermata (propria o inviata dal cliente in attesa di revisione)
      // ha sempre priorità sull'ultimo calcolo confermato: è il lavoro più recente da riprendere.
      const updatedInput: CompanySizeInput = matchedPortfolioCompany.companySizeDraft?.input
        || matchedPortfolioCompany.companySizeAnalysis?.input
        || createCompanySizeInputWithMccPrefill(baseEntity.companyName, matchedPortfolioCompany);
      onApplyCompany(baseEntity, updatedInput);
      return;
    }

    if (clean.length === 11 || clean.length === 16) {
      let isCancelled = false;
      setIsLookingUp(true);
      setError(null);

      const timer = setTimeout(async () => {
        try {
          const found = await lookupCompanyOnly(clean);
          if (isCancelled) return;

          if (found && found.companyName && !found.companyName.startsWith('Impresa Partita IVA') && !found.companyName.startsWith('Impresa P.IVA')) {
            lastLookedUpVatRef.current = clean;
            const newEntity: EnterpriseEntity = {
              id: 'ent_' + Date.now(),
              companyName: found.companyName,
              vatNumber: clean,
              atecoCode: found.atecoCode || '',
              city: found.city || '',
              relationship: 'richiedente',
              isMainApplicant: true,
            };
            setDetectedCompany(newEntity);
            setError(null);
            onApplyCompany(newEntity, createEmptyCompanySizeInput(newEntity.companyName));
          } else {
            setDetectedCompany(null);
            setError('Nessuna azienda trovata');
          }
        } catch {
          if (!isCancelled) {
            setDetectedCompany(null);
            setError('Nessuna azienda trovata');
          }
        } finally {
          if (!isCancelled) setIsLookingUp(false);
        }
      }, 500);

      return () => {
        isCancelled = true;
        clearTimeout(timer);
      };
    }
  }, [vatInput, matchedPortfolioCompany]);

  const handleAddToPortfolio = () => {
    if (!detectedCompany || !canAddCompanies) return;

    const companyToSave: ManagedCompany = {
      id: 'comp_' + (detectedCompany.vatNumber || 'new') + '_' + Date.now(),
      companyName: detectedCompany.companyName,
      vatNumber: detectedCompany.vatNumber,
      atecoCode: detectedCompany.atecoCode || '',
      city: detectedCompany.city || '',
      status: 'attiva',
      applicant: detectedCompany,
      relatedEntities: [],
      aids: [],
      ownerId: currentUser.id,
      ownerEmail: currentUser.email,
      ownerName: currentUser.name,
      consultantId: currentUser.role === 'consulente' ? currentUser.id : currentUser.parentConsultantId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (activeResult) {
      const savedAnalysis: SavedCompanySizeAnalysis = {
        id: 'dim_' + Date.now(),
        date: new Date().toLocaleDateString('it-IT'),
        companyName: detectedCompany.companyName,
        vatNumber: detectedCompany.vatNumber,
        category: activeResult.category,
        categoryLabel: activeResult.categoryLabel,
        aggregatedEmployees: activeResult.aggregatedEmployees,
        aggregatedTurnover: activeResult.aggregatedTurnover,
        aggregatedBalanceSheetTotal: activeResult.aggregatedBalanceSheetTotal,
        input: activeInput,
        result: activeResult,
      };
      companyToSave.companySizeAnalysis = savedAnalysis;
    }

    onAddCompanyToPortfolio(companyToSave);
    setIsActionFeedback('added');
    setSuccessMessage(`Azienda "${detectedCompany.companyName}" aggiunta al Portfolio!`);
    setTimeout(() => {
      setIsActionFeedback(null);
      setSuccessMessage(null);
    }, 3500);
  };

  const handleAggiornaButtonClick = () => {
    if (!canManageCompanySize || companySizeLockedByOther) return;
    const activeCompany = detectedCompany || currentEntity || matchedPortfolioCompany?.applicant;
    const vat = activeCompany?.vatNumber || matchedPortfolioCompany?.vatNumber || cleanVat;
    const compName = activeCompany?.companyName || matchedPortfolioCompany?.companyName;

    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('aggiorna_calcolo_dimensione');
      if (!hasCredits) return;
    }

    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('aggiorna_calcolo_dimensione', {
        companyName: compName,
        companyVat: vat,
        notes: 'Aggiornamento calcolo dimensione d\'impresa'
      });
      if (!allowed) return;
      setActiveDeductedOp({ op: 'aggiorna_calcolo_dimensione', vat: vat || '', companyName: compName });
    }
    if (matchedPortfolioCompany) {
      setCompanyOperationLock(matchedPortfolioCompany.id, 'companySizeLock', buildOperationLock(currentUser));
    }
    if (onUnlockEditing) {
      onUnlockEditing();
    }
  };

  const handleAvviaCalcoloButtonClick = () => {
    if (!canManageCompanySize || companySizeLockedByOther) return;
    const activeCompany = detectedCompany || currentEntity || matchedPortfolioCompany?.applicant;
    const vat = activeCompany?.vatNumber || matchedPortfolioCompany?.vatNumber || cleanVat;
    const compName = activeCompany?.companyName || matchedPortfolioCompany?.companyName;

    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nuovo_calcolo_dimensione');
      if (!hasCredits) return;
    }

    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('nuovo_calcolo_dimensione', {
        companyName: compName,
        companyVat: vat,
        notes: 'Nuovo calcolo dimensione d\'impresa'
      });
      if (!allowed) return;
      setActiveDeductedOp({ op: 'nuovo_calcolo_dimensione', vat: vat || '', companyName: compName });
    }
    if (matchedPortfolioCompany) {
      setCompanyOperationLock(matchedPortfolioCompany.id, 'companySizeLock', buildOperationLock(currentUser));
    }

    const emptyInput = createCompanySizeInputWithMccPrefill(compName || '', matchedPortfolioCompany);
    if (activeCompany) {
      onApplyCompany(activeCompany, emptyInput);
    } else if (onResetSimulation) {
      onResetSimulation();
    }

    if (onUnlockEditing) {
      onUnlockEditing();
    }
  };

  const sortedPortfolioCompanies = useMemo(() => {
    return [...companies].sort((a, b) =>
      (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' })
    );
  }, [companies]);

  const selectedDropdownVat = useMemo(() => {
    const cleanCurrent = (vatInput || currentEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanCurrent) return '';
    const match = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === cleanCurrent || aVat === cleanCurrent;
    });
    return match ? (match.vatNumber || match.applicant?.vatNumber || '') : '';
  }, [vatInput, currentEntity?.vatNumber, companies]);

  const handleSelectCompanyFromDropdown = (e: React.ChangeEvent<HTMLSelectElement>) => {
    handleCancelOrRefundPending('Ripristino crediti: cambio azienda prima del completamento del calcolo Dimensione d\'Impresa');

    const chosenVat = e.target.value;
    if (!chosenVat) {
      setVatInput('');
      setDetectedCompany(null);
      lastLookedUpVatRef.current = '';
      onApplyCompany({
        id: 'ent_' + Date.now(),
        companyName: '',
        vatNumber: '',
        atecoCode: '',
        city: '',
        relationship: 'richiedente',
        isMainApplicant: true,
      }, createEmptyCompanySizeInput());
      return;
    }

    const clean = chosenVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const matched = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === clean || aVat === clean;
    });

    if (matched) {
      const vatToSet = matched.vatNumber || matched.applicant?.vatNumber || chosenVat;
      setVatInput(vatToSet);
      lastLookedUpVatRef.current = clean;
      const entity: EnterpriseEntity = {
        id: matched.id,
        companyName: matched.companyName,
        vatNumber: matched.vatNumber,
        atecoCode: matched.atecoCode || '',
        city: matched.city || '',
        relationship: 'richiedente',
        isMainApplicant: true,
      };
      setDetectedCompany(entity);
      setError(null);

      const updatedInput: CompanySizeInput = matched.companySizeDraft?.input
        || matched.companySizeAnalysis?.input
        || createCompanySizeInputWithMccPrefill(entity.companyName, matched);
      onApplyCompany(entity, updatedInput);
    }
  };

  return (
    <div id="company-size-vat-lookup-card" className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs transition-all">
      <div className="pb-4 border-b border-[#F0F2EF]">
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
            <Ruler className="w-5 h-5" />
          </span>
          <h3 className="text-base font-serif font-bold text-[#12202F]">
            Calcolo Dimensione d'Impresa
          </h3>
        </div>
        <p className="text-xs text-slate-500 mt-1">
          Classificazione Dimensione d'Impresa secondo la Racc. 2003/361/CE
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
        <div className="space-y-1">
          <label className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1">
            Codice Fiscale / Partita IVA Impresa
          </label>
          <div className="relative">
            <input
              type="text"
              id="company-size-vat-input"
              value={vatInput}
              disabled={!canAddCompanies}
              onChange={(e) => setVatInput(e.target.value)}
              placeholder={!canAddCompanies ? "Seleziona un'azienda dal portfolio" : "Es. 06804260484 o IT..."}
              className={`w-full text-xs font-mono font-bold uppercase pl-3 pr-10 py-2 border rounded-lg outline-hidden transition-all ${
                !canAddCompanies
                  ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed placeholder:font-sans placeholder:font-normal'
                  : 'border-[#D6DCD4] bg-[#F0F2EF]/40 focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 focus:border-[#1F3A5F] text-[#12202F]'
              }`}
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
              {isLookingUp ? (
                <Loader2 className="w-4 h-4 text-[#1F3A5F] animate-spin" />
              ) : (vatInput.length > 0 && canAddCompanies) ? (
                <button
                  type="button"
                  onClick={() => {
                    handleCancelOrRefundPending('Ripristino crediti: cancellazione operazione prima del completamento del calcolo Dimensione d\'Impresa');
                    setVatInput('');
                    setDetectedCompany(null);
                    lastLookedUpVatRef.current = '';
                    onApplyCompany({
                      id: 'ent_' + Date.now(),
                      companyName: '',
                      vatNumber: '',
                      atecoCode: '',
                      city: '',
                      relationship: 'richiedente',
                      isMainApplicant: true,
                    }, createEmptyCompanySizeInput());
                  }}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Cancella ricerca"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="company-size-portfolio-select"
            className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1 flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
              Aziende nel tuo portfolio ({companies.length})
            </span>
          </label>
          <div className="relative">
            <select
              id="company-size-portfolio-select"
              value={selectedDropdownVat}
              onChange={handleSelectCompanyFromDropdown}
              className="w-full pl-9 pr-9 py-2 rounded-lg bg-[#F0F2EF]/40 border border-[#D6DCD4] focus:border-[#1F3A5F] focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 text-xs font-semibold text-[#12202F] outline-none transition appearance-none cursor-pointer truncate"
            >
              <option value="">
                {companies.length > 0 ? `-- Seleziona dal portfolio (${companies.length}) --` : 'Nessuna azienda in portfolio'}
              </option>
              {sortedPortfolioCompanies.map(c => {
                const vat = c.vatNumber || c.applicant?.vatNumber || '';
                return (
                  <option key={c.id} value={vat}>
                    {c.companyName} {vat ? `(${vat})` : ''}
                  </option>
                );
              })}
            </select>
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {detectedCompany && (
        <div className="mt-4 p-4 bg-[#F0F2EF]/40 border border-[#D6DCD4] rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-[#12202F] text-[#B8862E] rounded-lg mt-0.5 shrink-0 shadow-2xs">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-serif font-bold text-[#12202F]">{detectedCompany.companyName}</span>
                {isCompanyInPortfolio && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792] flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    In Portafoglio
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-1">
                <span>P.IVA/CF: <strong className="text-[#12202F] font-mono">{detectedCompany.vatNumber}</strong></span>
                {detectedCompany.city && (
                  <span>Sede: <strong className="text-[#12202F]">{detectedCompany.city}</strong></span>
                )}
              </div>

              {hasExistingAnalysis && existingAnalysis && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700">Ultima classificazione calcolata:</span>
                  <span className="font-bold font-mono text-[#12202F] bg-white px-2 py-0.5 rounded border border-[#D6DCD4] shadow-2xs">
                    {existingAnalysis.date}
                  </span>
                  <span className="text-[11px] font-bold font-mono text-[#1F3A5F] bg-[#1F3A5F]/10 px-2 py-0.5 rounded-full border border-[#1F3A5F]/20">
                    {existingAnalysis.categoryLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-center shrink-0">
            {!isCompanyInPortfolio && canAddCompanies && (
              <button
                type="button"
                onClick={handleAddToPortfolio}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white text-xs font-bold rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                {isActionFeedback === 'added' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Aggiunto!
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    Aggiungi azienda a portfolio
                  </>
                )}
              </button>
            )}

            {hasExistingAnalysis ? (
              <button
                type="button"
                id="btn-aggiorna-dimensione-impresa"
                onClick={handleAggiornaButtonClick}
                disabled={!detectedCompany || !!error || isLookingUp || !canManageCompanySize || hasActiveClientRequest || companySizeLockedByOther}
                title={
                  companySizeLockedByOther
                    ? `Calcolo in corso da ${matchedPortfolioCompany?.companySizeLock?.byUserEmail}`
                    : hasActiveClientRequest
                    ? 'Richiesta al cliente in corso o compilazione sospesa: apri la scheda sottostante'
                    : undefined
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#1F3A5F] hover:bg-[#12202F] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Aggiorna Calcolo Dimensione {getBadge('aggiorna_calcolo_dimensione')}
              </button>
            ) : (
              <button
                type="button"
                id="btn-avvia-calcolo-dimensione-impresa"
                onClick={handleAvviaCalcoloButtonClick}
                disabled={!detectedCompany || !!error || isLookingUp || !canManageCompanySize || !isCompanyInPortfolio || hasActiveClientRequest || companySizeLockedByOther}
                title={
                  companySizeLockedByOther
                    ? `Calcolo in corso da ${matchedPortfolioCompany?.companySizeLock?.byUserEmail}`
                    : hasActiveClientRequest
                    ? 'Richiesta al cliente in corso o compilazione sospesa: apri la scheda sottostante'
                    : (!isCompanyInPortfolio ? "Aggiungi prima l'azienda al portfolio per avviare il calcolo" : undefined)
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Avvia Calcolo Dimensione {getBadge('nuovo_calcolo_dimensione')}
              </button>
            )}

            {isCompanyInPortfolio && onRequestClientCompilation && (
              <button
                type="button"
                id="btn-richiedi-calcolo-dimensione-cliente"
                onClick={() => setIsRequestModalOpen(true)}
                disabled={hasActiveClientRequest || !canRequestCompanySizeFromClient}
                title={
                  !canRequestCompanySizeFromClient
                    ? 'Non hai il permesso di invitare i clienti a compilare il calcolo Dimensione d\'Impresa'
                    : (hasActiveClientRequest ? 'Richiesta già in corso o bozza non ancora confermata' : undefined)
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white hover:bg-[#F0F2EF] border border-[#D6DCD4] disabled:opacity-50 disabled:cursor-not-allowed text-[#12202F] text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 text-[#1F3A5F]" />
                Richiedi Calcolo al Cliente {getBadge(hasExistingAnalysis ? 'richiesta_aggiornamento_calcolo_dimensione' : 'richiesta_nuovo_calcolo_dimensione')}
              </button>
            )}
          </div>
        </div>
      )}

      {matchedPortfolioCompany && isRequestModalOpen && (
        <RequestCompanySizeClientModal
          isOpen={isRequestModalOpen}
          onClose={() => setIsRequestModalOpen(false)}
          company={matchedPortfolioCompany}
          users={users}
          currentUser={currentUser}
          hasExistingAnalysis={hasExistingAnalysis}
          onCheckCreditAvailability={onCheckCreditAvailability}
          onPerformCreditOperation={onPerformCreditOperation}
          onRefundCreditOperation={onRefundCreditOperation}
          onSubmit={(recipient, requestType) =>
            onRequestClientCompilation
              ? onRequestClientCompilation(matchedPortfolioCompany, recipient, requestType)
              : Promise.resolve(false)
          }
        />
      )}

      {successMessage && (
        <div className="mt-3 p-2.5 bg-[#ECF4EE] border border-[#88B792] text-[#3C6E47] text-xs rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#3C6E47]" />
          <span className="font-bold">{successMessage}</span>
        </div>
      )}

      {error && (
        <div className="mt-3 p-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span className="font-medium">{error}</span>
        </div>
      )}
    </div>
  );
};
