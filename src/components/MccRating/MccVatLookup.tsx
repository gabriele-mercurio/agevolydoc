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
  Gauge,
  ChevronDown,
  Briefcase,
  Send
} from 'lucide-react';
import {
  EnterpriseEntity,
  ManagedCompany,
  SavedMccRatingAnalysis,
  MccRatingInput,
  MccRatingResult,
  AppUser,
  CreditOperationType
} from '../../types';
import { lookupCompanyOnly } from '../../utils/rnaFetcher';
import { getMccSectorFromAteco, createEmptyMccRatingInput } from '../../utils/mccRatingCalculations';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { buildOperationLock, isLockHeldByOther } from '../../utils/operationLocks';
import { setCompanyOperationLock } from '../../firebase';
import { useCreditCosts } from '../../utils/creditsManager';
import { RequestMccRatingClientModal, MccRatingRequestRecipient } from './RequestMccRatingClientModal';

interface MccVatLookupProps {
  currentEntity?: EnterpriseEntity;
  activeInput: MccRatingInput;
  activeResult?: MccRatingResult;
  companies: ManagedCompany[];
  users: AppUser[];
  currentUser: AppUser;
  isEditing?: boolean;
  onUnlockEditing?: () => void;
  onApplyCompany: (entity: EnterpriseEntity, mccInput?: MccRatingInput) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onResetSimulation?: () => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  onRequestClientCompilation?: (company: ManagedCompany, recipient: MccRatingRequestRecipient, requestType: 'nuovo' | 'aggiornamento') => Promise<boolean>;
}

export const MccVatLookup: React.FC<MccVatLookupProps> = ({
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
  const canManageMccRating = permissions.canManageMccRating;
  const canRequestMccRatingFromClient = permissions.canRequestMccRatingFromClient;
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

  // Monitor MCC rating result: when complete and successful, finalize operation
  useEffect(() => {
    if (activeDeductedOp && activeResult?.isComplete && activeResult.economicClass && activeResult.economicClass !== 'UN') {
      setActiveDeductedOp(null);
    }
  }, [activeDeductedOp, activeResult?.isComplete, activeResult?.economicClass]);

  // If component unmounts or resets with an unfinished deducted operation, refund credits
  const handleCancelOrRefundPending = (reason?: string) => {
    if (activeDeductedOp && onRefundCreditOperation) {
      onRefundCreditOperation(
        activeDeductedOp.op,
        reason || 'Ripristino crediti: il calcolo Rating MCC non ha prodotto un risultato valido',
        {
          companyVat: activeDeductedOp.vat,
          companyName: activeDeductedOp.companyName,
          operation: activeDeductedOp.op,
        }
      );
      setActiveDeductedOp(null);
    }
  };

  // Keep refs in sync so the unmount cleanup below always sees the latest values
  // (an effect cleanup created at mount would otherwise close over the initial, stale state).
  const activeDeductedOpRef = useRef(activeDeductedOp);
  useEffect(() => { activeDeductedOpRef.current = activeDeductedOp; }, [activeDeductedOp]);
  const onRefundCreditOperationRef = useRef(onRefundCreditOperation);
  useEffect(() => { onRefundCreditOperationRef.current = onRefundCreditOperation; }, [onRefundCreditOperation]);

  // Safety net: if the user navigates away (or the component is otherwise unmounted) while
  // a credit deduction is still pending - i.e. no valid result was ever produced - refund it.
  // Without this, only an explicit "Annulla" click or switching company triggered a refund,
  // leaving credits silently lost whenever someone simply left the page mid-evaluation.
  useEffect(() => {
    return () => {
      const pending = activeDeductedOpRef.current;
      const refund = onRefundCreditOperationRef.current;
      if (pending && refund) {
        refund(
          pending.op,
          'Ripristino crediti: pagina abbandonata prima del completamento del calcolo Rating MCC',
          {
            companyVat: pending.vat,
            companyName: pending.companyName,
            operation: pending.op,
          }
        );
      }
    };
  }, []);

  // Sincronizza quando currentEntity cambia dall'esterno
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

  // Trova azienda nel portafoglio
  const matchedPortfolioCompany = useMemo(() => {
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat]);

  // The portfolio company is kept live by React (companies prop updates in real time), while
  // detectedCompany/currentEntity can be a stale snapshot taken before a later manual ATECO
  // correction on the company card. Whenever the company is in the portfolio, its current
  // ATECO must win over any stale snapshot.
  const liveAtecoCode = matchedPortfolioCompany?.atecoCode
    || matchedPortfolioCompany?.applicant?.atecoCode
    || detectedCompany?.atecoCode
    || '';

  const isCompanyInPortfolio = Boolean(matchedPortfolioCompany);
  const mccRatingLockedByOther = isLockHeldByOther(matchedPortfolioCompany?.mccRatingLock, currentUser);
  const hasExistingRating = Boolean(matchedPortfolioCompany?.mccRatingAnalysis);
  const existingRatingDate = matchedPortfolioCompany?.mccRatingAnalysis?.date || null;
  const existingRatingClass = matchedPortfolioCompany?.mccRatingAnalysis?.finalClass ?? null;
  const existingRatingFascia = matchedPortfolioCompany?.mccRatingAnalysis?.finalFascia ?? null;
  const hasPendingClientRequest = matchedPortfolioCompany?.mccRatingRequest?.status === 'pending';
  // Una bozza non confermata (propria sospesa, o inviata dal cliente in attesa di revisione):
  // Avvia/Aggiorna/Richiedi vanno disabilitati qui per non avviare un flusso a pagamento in
  // parallelo — stessa logica del Calcolo Dimensione d'Impresa.
  const hasUnconfirmedDraft = Boolean(matchedPortfolioCompany?.mccRatingDraft);
  const hasActiveClientRequest = hasPendingClientRequest || matchedPortfolioCompany?.mccRatingRequest?.status === 'submitted' || hasUnconfirmedDraft;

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

    // 1. Controlla prima se è presente in Portafoglio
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
      // The top-level company.atecoCode is the one protected against being overwritten by a
      // later automatic lookup once manually corrected; always prefer it over the nested
      // applicant snapshot, which may still lag behind on older synced records.
      const entity = { ...baseEntity, atecoCode: liveAtecoCode || baseEntity.atecoCode };
      setDetectedCompany(entity);
      setError(null);

      // Applica automaticamente all'input se ha un'analisi salvata, altrimenti svuota tutti i campi
      // di bilancio. Il Settore NON viene più indovinato dall'ATECO: resta vuoto finché il
      // consulente non lo seleziona esplicitamente (campo ora obbligatorio).
      const updatedInput: MccRatingInput = matchedPortfolioCompany.mccRatingAnalysis?.input
        ? matchedPortfolioCompany.mccRatingAnalysis.input
        : createEmptyMccRatingInput(entity.atecoCode);
      onApplyCompany(entity, updatedInput);
      return;
    }

    // 2. Se ha 11 cifre (P.IVA) o 16 caratteri (CF), esegui lookup RNA / Registro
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

            // Nuova impresa: elimina tutti i valori dai campi per la valutazione. Il Settore resta
            // vuoto (non più indovinato dall'ATECO): il consulente deve selezionarlo esplicitamente.
            const updatedInput: MccRatingInput = createEmptyMccRatingInput(newEntity.atecoCode);
            onApplyCompany(newEntity, updatedInput);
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

  // Aggiungi a Portfolio (quando CF non è in portfolio)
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
      const savedAnalysis: SavedMccRatingAnalysis = {
        id: 'mcc_' + Date.now(),
        date: new Date().toLocaleDateString('it-IT'),
        companyName: detectedCompany.companyName,
        vatNumber: detectedCompany.vatNumber,
        atecoCode: activeInput.atecoCode || detectedCompany.atecoCode || '',
        sector: activeResult.sector,
        economicClass: activeResult.economicClass,
        finalClass: activeResult.finalClass,
        finalFascia: activeResult.finalFascia,
        defaultProbability: activeResult.defaultProbability,
        simestRatingValue: activeResult.simestRatingValue,
        input: activeInput,
        result: activeResult,
      };
      companyToSave.mccRatingAnalysis = savedAnalysis;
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
    if (!canManageMccRating || mccRatingLockedByOther) return;
    const activeCompany = detectedCompany || currentEntity || matchedPortfolioCompany?.applicant;
    const vat = activeCompany?.vatNumber || matchedPortfolioCompany?.vatNumber || cleanVat;
    const compName = activeCompany?.companyName || matchedPortfolioCompany?.companyName;

    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('aggiorna_calcolo_mcc');
      if (!hasCredits) return;
    }

    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('aggiorna_calcolo_mcc', {
        companyName: compName,
        companyVat: vat,
        notes: 'Aggiornamento calcolo rating MCC Mediocredito Centrale'
      });
      if (!allowed) return;
      setActiveDeductedOp({ op: 'aggiorna_calcolo_mcc', vat: vat || '', companyName: compName });
    }
    if (matchedPortfolioCompany) {
      setCompanyOperationLock(matchedPortfolioCompany.id, 'mccRatingLock', buildOperationLock(currentUser));
    }
    if (onUnlockEditing) {
      onUnlockEditing();
    }
  };

  const handleNuovaValutazioneButtonClick = () => {
    if (!canManageMccRating || mccRatingLockedByOther) return;
    const activeCompany = detectedCompany || currentEntity || matchedPortfolioCompany?.applicant;
    const vat = activeCompany?.vatNumber || matchedPortfolioCompany?.vatNumber || cleanVat;
    const compName = activeCompany?.companyName || matchedPortfolioCompany?.companyName;

    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nuovo_calcolo_mcc');
      if (!hasCredits) return;
    }

    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('nuovo_calcolo_mcc', {
        companyName: compName,
        companyVat: vat,
        notes: 'Nuovo calcolo rating MCC Mediocredito Centrale'
      });
      if (!allowed) return;
      setActiveDeductedOp({ op: 'nuovo_calcolo_mcc', vat: vat || '', companyName: compName });
    }
    if (matchedPortfolioCompany) {
      setCompanyOperationLock(matchedPortfolioCompany.id, 'mccRatingLock', buildOperationLock(currentUser));
    }
    // liveAtecoCode (sourced from the reactive matchedPortfolioCompany) always wins over the
    // potentially stale activeCompany/currentEntity snapshot - see its definition above.
    const activeAteco = liveAtecoCode || activeCompany?.atecoCode || currentEntity?.atecoCode || '';
    // Il Settore non viene più indovinato dall'ATECO: resta vuoto finché il consulente non lo
    // seleziona esplicitamente (campo ora obbligatorio, vedi MccBalanceSheetEditor).
    const emptyInput = createEmptyMccRatingInput(activeAteco);

    if (activeCompany) {
      onApplyCompany({ ...activeCompany, atecoCode: activeAteco }, emptyInput);
    } else if (onResetSimulation) {
      onResetSimulation();
    }

    if (onUnlockEditing) {
      onUnlockEditing();
    }
  };

  // Lista ordinata delle aziende accessibili nel portafoglio dell'utente
  const sortedPortfolioCompanies = useMemo(() => {
    return [...companies].sort((a, b) =>
      (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' })
    );
  }, [companies]);

  // Calcola il valore selezionato nel menu a tendina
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

  // Selezione diretta da menu a tendina
  const handleSelectCompanyFromDropdown = (e: React.ChangeEvent<HTMLSelectElement>) => {
    handleCancelOrRefundPending('Ripristino crediti: cambio azienda prima del completamento del calcolo Rating MCC');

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
      }, createEmptyMccRatingInput());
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

      const updatedInput: MccRatingInput = matched.mccRatingAnalysis?.input
        ? matched.mccRatingAnalysis.input
        : createEmptyMccRatingInput(entity.atecoCode);
      onApplyCompany(entity, updatedInput);
    }
  };

  return (
    <div id="mcc-vat-lookup-card" className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs transition-all">
      {/* Header */}
      <div className="pb-4 border-b border-[#F0F2EF]">
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
            <Gauge className="w-5 h-5" />
          </span>
          <h3 className="text-base font-serif font-bold text-[#12202F]">
            Calcolo Rating MCC
          </h3>
        </div>
        <p className="text-xs text-slate-500 mt-1">
          Limitatamente a società di capitali con almeno due bilanci
        </p>
      </div>

      {/* Input di Ricerca: Box CF/Partita IVA & Controllo a tendina Portfolio */}
      <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
        {/* Col 1: Box CF / Partita IVA */}
        <div className="space-y-1">
          <label className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1">
            Codice Fiscale / Partita IVA Impresa
          </label>
          <div className="relative">
            <input
              type="text"
              id="mcc-vat-input"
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
                    handleCancelOrRefundPending('Ripristino crediti: cancellazione operazione prima del completamento del rating MCC');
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
                    }, createEmptyMccRatingInput());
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

        {/* Col 2: Controllo a tendina portfolio */}
        <div className="space-y-1">
          <label
            htmlFor="mcc-portfolio-select"
            className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1 flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
              Aziende nel tuo portfolio ({companies.length})
            </span>
          </label>
          <div className="relative">
            <select
              id="mcc-portfolio-select"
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

      {/* Box Impresa Trovata */}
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
                {liveAtecoCode && (
                  <span>ATECO: <strong className="text-[#12202F] font-mono">{liveAtecoCode}</strong> ({getMccSectorFromAteco(liveAtecoCode)})</span>
                )}
                {detectedCompany.city && (
                  <span>Sede: <strong className="text-[#12202F]">{detectedCompany.city}</strong></span>
                )}
              </div>

              {/* Etichetta Ultimo Rating MCC Calcolato */}
              {hasExistingRating && existingRatingDate && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700">Ultimo rating MCC calcolato:</span>
                  <span className="font-bold font-mono text-[#12202F] bg-white px-2 py-0.5 rounded border border-[#D6DCD4] shadow-2xs">
                    {existingRatingDate}
                  </span>
                  {existingRatingClass !== null && (
                    <span className="text-[11px] font-bold font-mono text-[#1F3A5F] bg-[#1F3A5F]/10 px-2 py-0.5 rounded-full border border-[#1F3A5F]/20">
                      Classe {existingRatingClass} {existingRatingFascia ? `(Fascia ${existingRatingFascia})` : ''}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pulsanti Azione (Aggiungi a portfolio e Nuova valutazione / Aggiorna Calcolo Rating MCC) */}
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

            {/* Pulsante "Nuova Valutazione" (se non ha rating) oppure "Aggiorna Calcolo Rating MCC" (se ha già rating) */}
            {hasExistingRating ? (
              <button
                type="button"
                id="btn-aggiorna-mcc-rating"
                onClick={handleAggiornaButtonClick}
                disabled={!detectedCompany || !!error || isLookingUp || !canManageMccRating || mccRatingLockedByOther || hasActiveClientRequest}
                title={
                  mccRatingLockedByOther
                    ? `Calcolo in corso da ${matchedPortfolioCompany?.mccRatingLock?.byUserEmail}`
                    : hasActiveClientRequest
                    ? 'Richiesta al cliente in corso o compilazione sospesa: apri la scheda sottostante'
                    : undefined
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#1F3A5F] hover:bg-[#12202F] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                {isActionFeedback === 'updated' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Aggiornato!
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    Aggiorna Calcolo Rating MCC (30 crediti)
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                id="btn-nuova-valutazione-mcc-rating"
                onClick={handleNuovaValutazioneButtonClick}
                disabled={!detectedCompany || !!error || isLookingUp || !canManageMccRating || mccRatingLockedByOther || hasActiveClientRequest}
                title={
                  mccRatingLockedByOther
                    ? `Calcolo in corso da ${matchedPortfolioCompany?.mccRatingLock?.byUserEmail}`
                    : hasActiveClientRequest
                    ? 'Richiesta al cliente in corso o compilazione sospesa: apri la scheda sottostante'
                    : undefined
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Nuova Valutazione Rating MCC (80 crediti)
              </button>
            )}

            {isCompanyInPortfolio && onRequestClientCompilation && (
              <button
                type="button"
                id="btn-richiedi-calcolo-mcc-cliente"
                onClick={() => setIsRequestModalOpen(true)}
                disabled={hasActiveClientRequest || !canRequestMccRatingFromClient}
                title={
                  !canRequestMccRatingFromClient
                    ? 'Non hai il permesso di invitare i clienti a compilare il Rating MCC'
                    : (hasActiveClientRequest ? 'Richiesta già in corso o bozza non ancora confermata' : undefined)
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white hover:bg-[#F0F2EF] border border-[#D6DCD4] disabled:opacity-50 disabled:cursor-not-allowed text-[#12202F] text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 text-[#1F3A5F]" />
                Richiedi Calcolo al Cliente {getBadge(hasExistingRating ? 'richiesta_aggiornamento_calcolo_mcc' : 'richiesta_nuovo_calcolo_mcc')}
              </button>
            )}
          </div>
        </div>
      )}

      {matchedPortfolioCompany && isRequestModalOpen && (
        <RequestMccRatingClientModal
          isOpen={isRequestModalOpen}
          onClose={() => setIsRequestModalOpen(false)}
          company={matchedPortfolioCompany}
          users={users}
          currentUser={currentUser}
          hasExistingRating={hasExistingRating}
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
