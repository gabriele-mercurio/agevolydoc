import React, { useState, useEffect, useRef } from 'react';
import { 
  Building2, 
  Loader2, 
  CheckCircle2, 
  AlertTriangle, 
  Sparkles, 
  RefreshCw,
  X,
  Building,
  ShieldCheck,
  Layers,
  Plus,
  Calendar,
  Trash2,
  Info,
  Shield,
  Check,
  ChevronDown,
  Briefcase
} from 'lucide-react';
import { EnterpriseEntity, DeMinimisAid, DeMinimisRegulation, DeMinimisCalculationResult, ManagedCompany, AppUser, CreditOperationType } from '../../types';
import { DE_MINIMIS_REGULATIONS } from '../../data/deMinimisRegulations';
import { fetchAidsForSingleCompany, lookupCompanyOnly, fetchAllGroupAids, findRnaFiscalCodesByName, RnaNameCandidate } from '../../utils/rnaFetcher';
import { KNOWN_RNA_COMPANIES } from '../../data/knownRnaRecords';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { buildOperationLock, isLockHeldByOther } from '../../utils/operationLocks';
import { setCompanyOperationLock } from '../../firebase';

interface VatQuickLookupProps {
  currentEntity?: EnterpriseEntity;
  entities?: EnterpriseEntity[];
  currentRegulation: DeMinimisRegulation;
  onChangeRegulation: (reg: DeMinimisRegulation) => void;
  referenceDate: string;
  onApplyCompany: (entity: EnterpriseEntity, aids: DeMinimisAid[], regulationId?: string) => void;
  onUpdateEntities?: (entities: EnterpriseEntity[], regulationId?: string) => void;
  onUpdateAids?: (aids: DeMinimisAid[], regulationId?: string) => void;
  activeCalculation?: DeMinimisCalculationResult;
  aids?: DeMinimisAid[];
  companies?: ManagedCompany[];
  onAddCompanyToPortfolio?: () => void;
  lastCalculationDate?: string;
  isEditing?: boolean;
  hasStartedEvaluation?: boolean;
  onResetEvaluation?: () => void;
  onUnlockEditing?: () => void;
  currentUser?: AppUser | null;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
}

// Se il Registro Nazionale Aiuti non risponde (rete assente, servizio giù), la chiamata resterebbe
// altrimenti appesa a tempo indeterminato: pulsante bloccato su "Analisi in corso" e blocco
// operazione mai rilasciato per gli altri utenti. Un timeout di sicurezza la trasforma in un
// normale errore, gestito dal catch/finally già esistente in handleStartAnalysis.
const RNA_FETCH_TIMEOUT_MS = 60000;
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('RNA_FETCH_TIMEOUT')), ms))
  ]);
}

export const VatQuickLookup: React.FC<VatQuickLookupProps> = ({
  currentEntity,
  entities = [],
  currentRegulation,
  onChangeRegulation,
  onApplyCompany,
  onUpdateEntities,
  onUpdateAids,
  activeCalculation,
  aids = [],
  companies = [],
  onAddCompanyToPortfolio,
  lastCalculationDate,
  isEditing,
  hasStartedEvaluation,
  onResetEvaluation,
  onUnlockEditing,
  currentUser,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
}) => {
  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;
  const canManageDeMinimis = permissions.canManageDeMinimis;

  const [vatInput, setVatInput] = useState(() => {
    return currentEntity?.vatNumber || '';
  });
  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(() => {
    return currentEntity || null;
  });
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [rnaDataWarning, setRnaDataWarning] = useState<string | null>(null);
  const [rnaDataUpdatedAt, setRnaDataUpdatedAt] = useState<string | null>(null);
  const [showNoAidsModal, setShowNoAidsModal] = useState(false);
  const lastLookedUpVatRef = useRef<string>(currentEntity?.vatNumber || '');

  // Checkbox "Impresa Singola": default value true
  const [isSingleEnterprise, setIsSingleEnterprise] = useState<boolean>(() => {
    const related = entities.filter(e => !e.isMainApplicant);
    return related.length === 0;
  });

  // Group Management inline state (when isSingleEnterprise is false)
  const [showAddGroupForm, setShowAddGroupForm] = useState(false);
  const [isSearchingGroupVat, setIsSearchingGroupVat] = useState(false);
  const [groupVatError, setGroupVatError] = useState<string | null>(null);
  const [newGroupEntity, setNewGroupEntity] = useState<Partial<EnterpriseEntity>>({
    companyName: '',
    vatNumber: '',
    relationship: 'collegata',
    ownershipPercentage: 100,
    votingRightsPercentage: 100,
    city: '',
    atecoCode: '',
  });

  // Tick periodico usato solo per far scadere a schermo un blocco "in corso" troppo vecchio (vedi
  // deMinimisLockedByOther sotto), nel raro caso in cui la scrittura di rilascio del blocco sia
  // fallita in silenzio senza che nessuna altra interazione forzi un nuovo render.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Synchronize with currentEntity when loaded / selected from Companies list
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

  // Synchronize isSingleEnterprise when entities change externally
  useEffect(() => {
    const related = entities.filter(e => !e.isMainApplicant);
    if (related.length > 0) {
      setIsSingleEnterprise(false);
    }
  }, [entities]);

  const cleanVat = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

  // Check if current VAT is already a company in Portfolio
  const existingCompanyInPortfolio = companies.find(c => {
    const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const cCf = (c.fiscalCode || c.applicant?.fiscalCode || '').trim().toUpperCase().replace(/[\s-]/g, '');
    return (cVat === cleanVat || appVat === cleanVat || (cCf && cCf === cleanVat)) && cleanVat.length >= 8;
  });
  // Codice fiscale dell'azienda, se noto: gli aiuti RNA si cercano anche con quello.
  const portfolioFiscalCode = existingCompanyInPortfolio?.fiscalCode || existingCompanyInPortfolio?.applicant?.fiscalCode || detectedCompany?.fiscalCode || '';
  // Codici fiscali RNA con la stessa denominazione, da confermare quando con la P.IVA non si trovano aiuti.
  const [cfCandidates, setCfCandidates] = useState<RnaNameCandidate[] | null>(null);

  const isCompanyInPortfolio = Boolean(existingCompanyInPortfolio);
  // Un blocco più vecchio di 2 minuti è quasi certamente orfano (la scrittura di rilascio a fine
  // calcolo è fallita in silenzio, o la sessione di chi lo teneva è stata abbandonata): un calcolo
  // De Minimis dura tipicamente pochi secondi, quindi lo si ignora invece di bloccare il pulsante
  // a tempo indefinito.
  const deMinimisLock = existingCompanyInPortfolio?.deMinimisLock;
  const isDeMinimisLockStale = Boolean(deMinimisLock && (nowTick - new Date(deMinimisLock.startedAt).getTime() > 2 * 60 * 1000));
  const deMinimisLockedByOther = Boolean(currentUser && !isDeMinimisLockStale && isLockHeldByOther(deMinimisLock, currentUser));

  const effectiveLastCalculationDate = lastCalculationDate || existingCompanyInPortfolio?.lastAnalysisDate;

  // A company has a previous calculation if it has a lastAnalysisDate recorded, aids in portfolio, or aids in active state
  const hasPreviousCalculation = Boolean(
    effectiveLastCalculationDate ||
    (existingCompanyInPortfolio?.aids && existingCompanyInPortfolio.aids.length > 0) ||
    (aids && aids.length > 0)
  );

  // A company is in update mode if it already exists in portfolio AND has an analysis date recorded
  const isUpdateMode = hasPreviousCalculation;

  const currentGroupEntities = entities.length > 0 ? entities : (detectedCompany ? [detectedCompany] : []);
  const mainApplicant = currentGroupEntities.find(e => e.isMainApplicant) || currentGroupEntities[0];
  const relatedGroupEntities = currentGroupEntities.filter(e => !e.isMainApplicant);

  // Automatically lookup company name when a new valid fiscal code / VAT is typed, and reset previous analysis data
  useEffect(() => {
    const clean = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    
    if (clean.length < 8) {
      if (lastLookedUpVatRef.current && clean.length === 0) {
        lastLookedUpVatRef.current = '';
        setDetectedCompany(null);
      }
      return;
    }

    if (clean === lastLookedUpVatRef.current) {
      return;
    }

    const timer = setTimeout(async () => {
      lastLookedUpVatRef.current = clean;
      if (onResetEvaluation) {
        onResetEvaluation();
      }

      // First check if it matches a company already stored in portfolio
      const matchedCompany = companies.find(c => {
        const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const cCf = (c.fiscalCode || c.applicant?.fiscalCode || '').trim().toUpperCase().replace(/[\s-]/g, '');
        return (cVat === clean || appVat === clean || (cCf && cCf === clean));
      });

      if (matchedCompany) {
        setDetectedCompany(matchedCompany.applicant);
        onApplyCompany(matchedCompany.applicant, matchedCompany.aids || []);
        if (onUnlockEditing && (matchedCompany.lastAnalysisDate || (matchedCompany.aids && matchedCompany.aids.length > 0))) {
          onUnlockEditing();
        }
        setError(null);
        return;
      }

      setIsLookingUp(true);
      setError(null);

      try {
        const comp = await lookupCompanyOnly(clean);
        // A newer keystroke may have started (and possibly already resolved) another lookup
        // while this one was in flight — clearTimeout only cancels a timer, not an already-fired
        // async call, so a slower stale result must not clobber what the user is now seeing.
        if (lastLookedUpVatRef.current !== clean) return;
        if (comp && comp.companyName && !comp.companyName.startsWith('Impresa Partita IVA') && !comp.companyName.startsWith('Impresa P.IVA')) {
          setDetectedCompany(comp);
          // Azzeramento immediato di tutti i dati eventualmente presenti di ricerche precedenti per nuova azienda
          onApplyCompany(comp, []);
          setError(null);
        } else {
          setDetectedCompany(null);
          if (clean.length >= 8) {
            setError('Nessuna azienda trovata');
          }
        }
      } catch (err) {
        if (lastLookedUpVatRef.current !== clean) return;
        console.error('Error looking up company info:', err);
        setDetectedCompany(null);
        setError('Nessuna azienda trovata');
      } finally {
        if (lastLookedUpVatRef.current === clean) {
          setIsLookingUp(false);
        }
      }
    }, clean.length === 11 || clean.length === 16 ? 200 : 500);

    return () => clearTimeout(timer);
  }, [vatInput, onApplyCompany, companies, onResetEvaluation]);

  // Run full RNA de minimis analysis when triggered by button click
  // chosenFiscalCode: codice fiscale confermato dall'utente tra i candidati per denominazione. È la
  // ripetizione dell'analisi appena fatta (e già pagata) con quel codice: non scala altri crediti.
  const handleStartAnalysis = async (chosenFiscalCode?: string) => {
    setCfCandidates(null);
    const isCfRerun = chosenFiscalCode !== undefined;
    const raw = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!raw || raw.length < 8) {
      setError('Inserisci una Partita IVA (11 cifre) o Codice Fiscale valido (minimo 8 caratteri).');
      return;
    }

    if (!detectedCompany || !detectedCompany.companyName) {
      setError('Nessuna azienda trovata');
      return;
    }

    if (deMinimisLockedByOther) {
      setError(`Calcolo già in corso da ${existingCompanyInPortfolio?.deMinimisLock?.byUserEmail}.`);
      return;
    }

    const isUpdateMode = hasPreviousCalculation || hasStartedEvaluation;
    const opType: CreditOperationType = isUpdateMode ? 'aggiorna_calcolo_deminimis' : 'nuovo_calcolo_deminimis';

    const singleAnalysis = isSingleEnterprise || currentGroupEntities.length <= 1;
    const analysisVat = (existingCompanyInPortfolio?.vatNumber || raw).trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const fiscalCodeForRna = isCfRerun ? chosenFiscalCode : portfolioFiscalCode;

    // 1. Preventively verify credit availability without deducting yet
    if (onCheckCreditAvailability && !isCfRerun) {
      const hasCredits = onCheckCreditAvailability(opType);
      if (!hasCredits) {
        return;
      }
    }

    // Blocca l'operazione per l'intera durata dell'analisi (fetch RNA incluso), non solo dopo:
    // rilasciato incondizionatamente nel finally qui sotto, sia in caso di successo sia di errore.
    if (existingCompanyInPortfolio && currentUser) {
      setCompanyOperationLock(existingCompanyInPortfolio.id, 'deMinimisLock', buildOperationLock(currentUser))
        .catch(e => console.warn('Firestore set De Minimis lock error', e));
    }

    setError(null);
    setRnaDataWarning(null);
    setRnaDataUpdatedAt(null);
    setIsSearching(true);
    setSuccessMessage(null);

    let creditsDeducted = false;

    try {
      const entityId = detectedCompany.id || 'ent_' + raw;
      
      if (singleAnalysis) {
        // Single Enterprise analysis
        const result = await withTimeout(fetchAidsForSingleCompany(analysisVat, entityId, currentRegulation.id, fiscalCodeForRna), RNA_FETCH_TIMEOUT_MS);
        setRnaDataWarning(result.dataWarning || null);
        setRnaDataUpdatedAt(result.dataUpdatedAt || null);

        const comp = result.companyInfo || {};
        const finalName = comp.companyName || detectedCompany.companyName;
        if (!finalName || finalName.startsWith('Impresa Partita IVA') || finalName.startsWith('Impresa P.IVA')) {
          setError('Nessuna azienda trovata');
          setDetectedCompany(null);
          return;
        }

        // Deduct credits only after successfully retrieving valid RNA data
        if (onPerformCreditOperation && !isCfRerun) {
          const allowed = onPerformCreditOperation(opType, {
            companyName: finalName,
            companyVat: raw,
            notes: isUpdateMode 
              ? 'Aggiornamento calcolo plafond De Minimis da registro RNA' 
              : 'Nuovo calcolo De Minimis da registro RNA'
          });
          if (!allowed) {
            return;
          }
          creditsDeducted = true;
        }

        // If the company already sits in the portfolio with a manually-corrected ATECO code,
        // that correction must win over whatever a fresh RNA lookup proposes: RNA doesn't track
        // manual corrections and would otherwise silently bring back the old/wrong code.
        const protectedCompany = companies.find(c => {
          if (!c.atecoManuallySet) return false;
          const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          return cVat === raw || appVat === raw;
        });

        const finalEntity: EnterpriseEntity = {
          id: entityId,
          companyName: finalName,
          vatNumber: comp.vatNumber || detectedCompany.vatNumber || raw,
          atecoCode: protectedCompany?.atecoCode || comp.atecoCode || detectedCompany.atecoCode || '',
          city: comp.city ? `${comp.city} (${comp.province || 'IT'})` : (detectedCompany.city || 'Italia'),
          // Codice fiscale confermato, oppure la P.IVA stessa se con questa si trovano aiuti: resta
          // sull'azienda per i calcoli successivi.
          ...(fiscalCodeForRna
            ? { fiscalCode: fiscalCodeForRna }
            : (result.aids && result.aids.length > 0 && /^\d{11}$/.test(analysisVat) ? { fiscalCode: analysisVat } : {})),
          relationship: 'richiedente',
          isMainApplicant: true,
        };

        setDetectedCompany(finalEntity);
        // Apply new company and loaded RNA aids to application state. Il regime è quello
        // effettivamente scelto per QUESTO calcolo (currentRegulation qui riceve il valore
        // "pendente" selezionato nel menu, non ancora applicato/salvato finché non arriviamo qui).
        onApplyCompany(finalEntity, result.aids, currentRegulation.id);
        if (onUnlockEditing) {
          onUnlockEditing();
        }
        
        // Nessun aiuto con la P.IVA e codice fiscale non noto: di solito coincidono, ma alcune società
        // hanno un codice fiscale diverso e l'RNA registra gli aiuti solo su quello. Solo in questo caso
        // si cercano beneficiari con la stessa denominazione, da far confermare (mai scelti d'ufficio).
        let candidates: RnaNameCandidate[] = [];
        if ((!result.aids || result.aids.length === 0) && !isCfRerun && !portfolioFiscalCode && /^\d{11}$/.test(analysisVat)) {
          candidates = await findRnaFiscalCodesByName(finalName, analysisVat);
        }
        if (candidates.length > 0) {
          setCfCandidates(candidates);
        } else if (!result.aids || result.aids.length === 0) {
          // If no aids were found that consume De Minimis, trigger the modal notification
          setShowNoAidsModal(true);
        }

        if (isUpdateMode) {
          setSuccessMessage(`Analisi RNA aggiornata per: ${finalEntity.companyName} (${finalEntity.vatNumber}) — ${result.aids.length} aiuti De Minimis rilevati`);
        } else {
          setSuccessMessage(`Analisi completata per: ${finalEntity.companyName} (${finalEntity.vatNumber}) — ${result.aids.length} aiuti De Minimis rilevati`);
        }
      } else {
        // Impresa Unica / Group analysis
        const targetEntities = currentGroupEntities.map(e => ({
          ...e,
          vatNumber: (e.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, ''),
          ...(e.isMainApplicant && fiscalCodeForRna ? { fiscalCode: fiscalCodeForRna } : {}),
        }));

        const { updatedEntities, allAids, dataWarning: groupDataWarning, dataUpdatedAt: groupDataUpdatedAt } = await withTimeout(fetchAllGroupAids(targetEntities, currentRegulation.id), RNA_FETCH_TIMEOUT_MS);
        setRnaDataWarning(groupDataWarning || null);
        setRnaDataUpdatedAt(groupDataUpdatedAt || null);

        // Deduct credits only after successfully completing group RNA analysis
        if (onPerformCreditOperation) {
          const allowed = onPerformCreditOperation(opType, {
            companyName: detectedCompany.companyName,
            companyVat: raw,
            notes: isUpdateMode 
              ? `Aggiornamento calcolo plafond De Minimis per gruppo (${updatedEntities.length} imprese)` 
              : `Nuovo calcolo De Minimis per gruppo (${updatedEntities.length} imprese)`
          });
          if (!allowed) {
            return;
          }
          creditsDeducted = true;
        }
        
        if (onUpdateEntities) {
          onUpdateEntities(updatedEntities, currentRegulation.id);
        }
        if (onUpdateAids) {
          onUpdateAids(allAids, currentRegulation.id);
        }
        if (onUnlockEditing) {
          onUnlockEditing();
        }

        if (!allAids || allAids.length === 0) {
          setShowNoAidsModal(true);
        }

        setSuccessMessage(`Analisi RNA completata per ${updatedEntities.length} imprese del gruppo — ${allAids.length} aiuti De Minimis complessivi rilevati`);
      }

      setTimeout(() => setSuccessMessage(null), 6000);

    } catch (err) {
      console.error('Error querying VAT for De Minimis:', err);
      // If credits were deducted before an error occurred, restore them immediately
      if (creditsDeducted && onRefundCreditOperation) {
        onRefundCreditOperation(opType, 'Ripristino crediti: errore durante l\'analisi del calcolo De Minimis RNA', {
          companyName: detectedCompany.companyName,
          companyVat: raw,
          operation: opType
        });
      }
      const isTimeout = err instanceof Error && err.message === 'RNA_FETCH_TIMEOUT';
      const message = err instanceof Error ? err.message : '';
      setError(
        isTimeout
          ? 'Il Registro Nazionale Aiuti non ha risposto entro 60 secondi: verifica la connessione e riprova.'
          : /Registro Nazionale Aiuti|RNA/.test(message)
            ? message
            : 'Impossibile completare l\'analisi RNA per la Partita IVA / Codice Fiscale inserito.'
      );
    } finally {
      setIsSearching(false);
      if (existingCompanyInPortfolio && currentUser) {
        setCompanyOperationLock(existingCompanyInPortfolio.id, 'deMinimisLock', null)
          .catch(e => console.warn('Firestore release De Minimis lock error', e));
      }
    }
  };

  const handleClear = () => {
    setVatInput('');
    setDetectedCompany(null);
    lastLookedUpVatRef.current = '';
    setError(null);
    setSuccessMessage(null);
    if (onResetEvaluation) {
      onResetEvaluation();
    }
  };

  // Lista ordinata delle aziende accessibili nel portafoglio dell'utente
  const sortedPortfolioCompanies = React.useMemo(() => {
    return [...companies].sort((a, b) =>
      (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' })
    );
  }, [companies]);

  // Calcola il valore selezionato nel menu a tendina
  const selectedDropdownVat = React.useMemo(() => {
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
    const chosenVat = e.target.value;
    if (!chosenVat) {
      handleClear();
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
      setDetectedCompany(matched.applicant);
      onApplyCompany(matched.applicant, matched.aids || []);
      if (onUnlockEditing && (matched.lastAnalysisDate || (matched.aids && matched.aids.length > 0))) {
        onUnlockEditing();
      }
      setError(null);
    }
  };

  // Toggle "Impresa Singola" checkbox
  const handleToggleSingleEnterprise = (checked: boolean) => {
    setIsSingleEnterprise(checked);
    if (onResetEvaluation) {
      onResetEvaluation();
    }
    if (checked && onUpdateEntities && detectedCompany) {
      // If user checks "Impresa Singola", keep only the main applicant in the active group
      const mainOnly = currentGroupEntities.filter(e => e.isMainApplicant);
      const target = mainOnly.length > 0 ? mainOnly : [detectedCompany];
      onUpdateEntities(target);
      if (onUpdateAids) {
        // Filter aids for main applicant only
        const mainId = target[0].id;
        onUpdateAids(aids.filter(a => a.beneficiaryEntityId === mainId));
      }
    }
  };

  // Helper to handle VAT input when adding a new entity to the group
  const handleGroupVatChange = async (vat: string) => {
    const clean = vat.toUpperCase().replace(/^IT/i, '').replace(/[\s-]/g, '');
    setGroupVatError(null);
    const known = KNOWN_RNA_COMPANIES[clean];
    if (known) {
      setNewGroupEntity(prev => ({
        ...prev,
        vatNumber: clean,
        companyName: known.companyName,
        city: `${known.city} (${known.province})`,
        atecoCode: known.atecoCode,
      }));
    } else {
      setNewGroupEntity(prev => ({
        ...prev,
        vatNumber: clean,
        companyName: '',
      }));

      if (clean.length === 11 || clean.length === 16) {
        setIsSearchingGroupVat(true);
        try {
          const comp = await lookupCompanyOnly(clean);
          if (comp && comp.companyName && !comp.companyName.startsWith('Impresa Partita IVA') && !comp.companyName.startsWith('Impresa P.IVA')) {
            setNewGroupEntity(prev => ({
              ...prev,
              companyName: comp.companyName,
              city: comp.city || undefined,
              atecoCode: comp.atecoCode,
            }));
            setGroupVatError(null);
          } else {
            setGroupVatError('Nessuna azienda trovata');
          }
        } catch {
          setGroupVatError('Nessuna azienda trovata');
        } finally {
          setIsSearchingGroupVat(false);
        }
      }
    }
  };

  // Add new entity to group
  const handleAddEntityToGroup = () => {
    const vat = (newGroupEntity.vatNumber || '').toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!vat || vat.length < 8) {
      alert('Inserisci un Codice Fiscale o una Partita IVA valida (minimo 8 caratteri).');
      return;
    }

    const name = newGroupEntity.companyName || KNOWN_RNA_COMPANIES[vat]?.companyName;
    if (!name || name.startsWith('Impresa Partita IVA') || name.startsWith('Impresa P.IVA')) {
      alert('Nessuna azienda trovata. Impossibile aggiungere l\'impresa senza denominazione valida.');
      return;
    }

    const entityToAdd: EnterpriseEntity = {
      id: 'ent_' + Date.now(),
      companyName: name,
      vatNumber: vat,
      relationship: 'collegata',
      ownershipPercentage: 100,
      votingRightsPercentage: 100,
      city: newGroupEntity.city || 'Italia',
      atecoCode: newGroupEntity.atecoCode || '',
      isMainApplicant: false,
    };

    const updatedEntitiesList = [...currentGroupEntities, entityToAdd];
    
    // Explicitly reset evaluation so calculation does NOT start automatically
    if (onResetEvaluation) {
      onResetEvaluation();
    }

    if (onUpdateEntities) {
      onUpdateEntities(updatedEntitiesList);
    }
    
    setSuccessMessage(`Aggiunta impresa "${name}" al perimetro del gruppo. Clicca su "Nuova valutazione" per avviare il calcolo.`);
    setTimeout(() => setSuccessMessage(null), 5000);

    setNewGroupEntity({
      companyName: '',
      vatNumber: '',
      relationship: 'collegata',
      ownershipPercentage: 100,
      votingRightsPercentage: 100,
      city: '',
      atecoCode: '',
    });
    setGroupVatError(null);
    setShowAddGroupForm(false);
  };

  // Remove entity from group
  const handleDeleteGroupEntity = (id: string) => {
    const target = currentGroupEntities.find(e => e.id === id);
    if (target?.isMainApplicant) {
      alert('Non puoi eliminare il Richiedente Principale dal gruppo.');
      return;
    }
    const updated = currentGroupEntities.filter(e => e.id !== id);
    if (onResetEvaluation) {
      onResetEvaluation();
    }
    if (onUpdateEntities) {
      onUpdateEntities(updated);
    }
    if (onUpdateAids) {
      onUpdateAids(aids.filter(a => a.beneficiaryEntityId !== id));
    }
  };

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-4 space-y-3">
      {/* Header */}
      <div className="pb-3 border-b border-[#F0F2EF]">
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
            <Layers className="w-5 h-5" />
          </span>
          <h3 className="text-base font-serif font-bold text-[#12202F]">
            Calcolo De Minimis
          </h3>
        </div>
      </div>

      {/* Input Search Line: Box CF/Partita IVA & Controllo a tendina Portfolio */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
        {/* Col 1: Box CF / Partita IVA */}
        <div className="space-y-1">
          <label
            htmlFor="quick-vat-input"
            className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F]"
          >
            CODICE FISCALE / PARTITA IVA
          </label>
          <div className="relative">
            <input
              type="text"
              id="quick-vat-input"
              disabled={!canAddCompanies}
              placeholder={!canAddCompanies ? "Seleziona un'azienda già presente nel portfolio" : "Inserisci Codice Fiscale o Partita IVA (es. 06804260484)"}
              value={vatInput}
              onChange={e => {
                const val = e.target.value.toUpperCase().replace(/\s+/g, '');
                setVatInput(val);
                if (error) setError(null);
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleStartAnalysis();
                }
              }}
              className={`w-full pl-9 pr-8 py-2 rounded-lg border text-xs font-mono font-bold tracking-wider outline-none transition ${
                !canAddCompanies 
                  ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed placeholder:font-sans placeholder:font-normal placeholder:text-slate-400' 
                  : 'bg-[#F0F2EF]/40 border-[#D6DCD4] focus:border-[#1F3A5F] focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 text-[#12202F] placeholder:font-sans placeholder:font-normal placeholder:text-slate-400'
              }`}
            />
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            {vatInput && canAddCompanies && (
              <button
                type="button"
                onClick={handleClear}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                title="Cancella"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Col 2: Controllo a tendina portfolio */}
        <div className="space-y-1">
          <label
            htmlFor="deminimis-portfolio-select"
            className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
              AZIENDE NEL TUO PORTFOLIO ({companies.length})
            </span>
          </label>
          <div className="relative">
            <select
              id="deminimis-portfolio-select"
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

      {/* Loading company state */}
      {isLookingUp && (
        <div className="flex items-center gap-2 text-xs text-[#1F3A5F] bg-[#1F3A5F]/10 px-3 py-1.5 rounded-lg border border-[#1F3A5F]/20 animate-in fade-in duration-150">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1F3A5F] shrink-0" />
          <span>Ricerca denominazione anagrafica aziendale...</span>
        </div>
      )}

      {/* Integrated Frame "Perimetro Aziendale" */}
      {detectedCompany && !isLookingUp && (
        <div id="frame-perimetro-aziendale" className="p-3.5 sm:p-4 rounded-xl bg-[#FDFEFC] border border-[#D6DCD4] text-xs space-y-3.5 animate-in fade-in duration-200 shadow-2xs">
          {/* Top Row: Company Info & Action Controls */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#D6DCD4]/70">
            {/* Company identity */}
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs mt-0.5">
                <Building className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Perimetro Aziendale:
                  </span>
                  <strong className="text-[#12202F] font-serif font-bold text-sm sm:text-base truncate">
                    {detectedCompany.companyName}
                  </strong>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                    isSingleEnterprise 
                      ? 'bg-[#1F3A5F]/10 text-[#1F3A5F] border-[#1F3A5F]/25' 
                      : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                  }`}>
                    {isSingleEnterprise ? 'Impresa Singola' : `Impresa Unica: ${currentGroupEntities.length} aziende`}
                  </span>
                  {isCompanyInPortfolio && (
                    <span className="inline-flex items-center gap-1 text-[10px] bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792] px-2 py-0.5 rounded-full font-bold">
                      <CheckCircle2 className="w-3 h-3 text-[#3C6E47]" />
                      <span>In Portfolio</span>
                    </span>
                  )}
                  {effectiveLastCalculationDate && (
                    <span className="inline-flex items-center gap-1 text-[10px] bg-white text-slate-700 border border-[#D6DCD4] px-2 py-0.5 rounded-full font-medium">
                      <Calendar className="w-3 h-3 text-[#1F3A5F]" />
                      <span>Ultimo calcolo: <strong className="text-[#12202F] font-semibold">{new Date(effectiveLastCalculationDate).toLocaleDateString('it-IT')}</strong></span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 flex-wrap mt-1 text-slate-600">
                  <span className="font-mono text-[11px] bg-[#F0F2EF] px-1.5 py-0.5 rounded font-bold text-[#12202F] border border-[#D6DCD4]">
                    CF/P.IVA: {detectedCompany.vatNumber}
                  </span>
                  {detectedCompany.atecoCode && detectedCompany.atecoCode.trim() !== '' && detectedCompany.atecoCode !== 'Non trovato' ? (
                    <span className="font-mono text-[11px] bg-[#1F3A5F]/10 text-[#1F3A5F] border border-[#1F3A5F]/25 px-1.5 py-0.5 rounded font-bold">
                      ATECO {detectedCompany.atecoCode}
                    </span>
                  ) : (
                    <span className="text-amber-800 font-semibold text-[10px] bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                      <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                      ATECO: Non trovato
                    </span>
                  )}
                  {detectedCompany.city && (
                    <span className="text-slate-500">• {detectedCompany.city}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Regolamento De Minimis + Action Controls, impilati: il regime scelto qui si
                applica solo al PROSSIMO calcolo (Nuovo Calcolo/Aggiorna sotto), non modifica gli
                importi già mostrati finché non lo si preme. */}
            <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <label htmlFor="regulation-select" className="text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                  Regolamento De Minimis
                </label>
                <select
                  id="regulation-select"
                  value={currentRegulation.id}
                  onChange={e => {
                    const reg = DE_MINIMIS_REGULATIONS[e.target.value];
                    if (reg) onChangeRegulation(reg);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:ring-1.5 focus:ring-blue-600 focus:border-blue-600 outline-none"
                >
                  {Object.values(DE_MINIMIS_REGULATIONS).map(reg => (
                    <option key={reg.id} value={reg.id}>
                      {reg.shortName}
                    </option>
                  ))}
                </select>
              </div>

            {/* Action Controls: Checkbox Impresa Singola + Nuova Valutazione/Aggiorna + Portfolio */}
            <div className="flex items-center gap-2.5 flex-wrap shrink-0 self-start lg:self-center">
              {/* Checkbox "Impresa Singola" (Default: true) */}
              <label
                id="checkbox-single-enterprise-container"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-[#D6DCD4] text-xs font-semibold text-[#12202F] shadow-2xs transition cursor-pointer select-none"
                title="Attiva se l'analisi riguarda una singola impresa autonoma, disattiva per gestire il gruppo (Impresa Unica)"
              >
                <input
                  type="checkbox"
                  id="checkbox-single-enterprise"
                  checked={isSingleEnterprise}
                  onChange={e => handleToggleSingleEnterprise(e.target.checked)}
                  className="w-4 h-4 text-[#1F3A5F] rounded border-[#D6DCD4] focus:ring-[#1F3A5F] cursor-pointer accent-[#1F3A5F]"
                />
                <span className="text-xs font-bold text-[#12202F]">Impresa Singola</span>
              </label>

              {/* Add Company to Portfolio button */}
              {!isCompanyInPortfolio && cleanVat.length >= 8 && onAddCompanyToPortfolio && canAddCompanies && (
                <button
                  id="add-company-to-portfolio-btn"
                  type="button"
                  onClick={onAddCompanyToPortfolio}
                  title="Aggiungi questa azienda al portfolio delle aziende gestite con tutti i dati dell'analisi De Minimis"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#12202F] hover:bg-[#1C3249] active:bg-black text-white shadow-2xs transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Aggiungi a Portfolio</span>
                </button>
              )}

              {/* Spostato qui: Pulsante "Nuova Valutazione" / "Aggiorna calcolo De Minimis" */}
              <button
                type="button"
                id="btn-calculate-deminimis-vat"
                onClick={() => handleStartAnalysis()}
                disabled={isSearching || isLookingUp || !vatInput.trim() || !detectedCompany || !!error || !canManageDeMinimis || deMinimisLockedByOther}
                title={deMinimisLockedByOther ? `Calcolo in corso da ${existingCompanyInPortfolio?.deMinimisLock?.byUserEmail}` : undefined}
                className="px-4 py-1.5 rounded-lg bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Analisi RNA in corso...</span>
                  </>
                ) : (hasPreviousCalculation || hasStartedEvaluation) ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-amber-200" />
                    <span>Aggiorna calcolo De Minimis (20 crediti)</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-200" />
                    <span>Nuovo calcolo De Minimis (50 crediti)</span>
                  </>
                )}
              </button>
            </div>
            </div>
          </div>

          {/* Codice fiscale diverso dalla P.IVA: beneficiari RNA con la stessa denominazione, da confermare */}
          {cfCandidates && cfCandidates.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs">
              <p className="font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" /> Con la P.IVA {cleanVat} l'RNA non ha aiuti, ma ce ne sono con lo stesso nome e un codice fiscale diverso
              </p>
              <p className="text-amber-900">
                Il Registro Nazionale Aiuti registra gli aiuti sul codice fiscale, che per alcune società è diverso dalla P.IVA. Se è la stessa azienda, confermala: il calcolo si rifà con il suo codice fiscale (senza altri crediti), che resta salvato nell'azienda.
              </p>
              <div className="space-y-1.5">
                {cfCandidates.map(c => (
                  <div key={c.cf} className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <span className="text-slate-800">
                      <strong>{c.name}</strong> · CF <span className="font-mono">{c.cf}</span>
                      {c.region ? ` · ${c.region}` : ''} · {c.aids} {c.aids === 1 ? 'aiuto de minimis' : 'aiuti de minimis'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStartAnalysis(c.cf)}
                      className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                    >
                      È questa azienda
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => { setCfCandidates(null); setShowNoAidsModal(true); }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  Nessuna di queste
                </button>
              </div>
            </div>
          )}

          {/* Sistema di Gestione delle Aziende del Gruppo (Visibile direttamente quando Impresa Singola = false) */}
          {!isSingleEnterprise && (
            <div id="group-perimeter-management-section" className="space-y-3 pt-1 animate-in fade-in duration-200">
              {/* Header Perimetro Impresa Unica */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-indigo-50/70 border border-indigo-100 rounded-lg p-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Shield className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-indigo-950">
                      Perimetro Impresa Unica
                    </h4>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                  {!showAddGroupForm && canAddCompanies && (
                    <button
                      type="button"
                      onClick={() => setShowAddGroupForm(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs transition cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Aggiungi Impresa al Gruppo</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Elenco Imprese del Gruppo */}
              <div className="space-y-2">
                {/* 1. Richiedente Principale */}
                <div className="p-2.5 rounded-lg border border-slate-200 bg-white shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0"></span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 truncate">{mainApplicant?.companyName || detectedCompany.companyName}</span>
                        <span className="text-[10px] bg-blue-100 text-blue-800 font-semibold px-1.5 py-0.2 rounded shrink-0">
                          Richiedente Principale
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        P.IVA/CF: {mainApplicant?.vatNumber || detectedCompany.vatNumber} {mainApplicant?.city ? `• ${mainApplicant.city}` : ''}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Altre Imprese Collegate */}
                {relatedGroupEntities.map((entity, idx) => {
                  return (
                    <div
                      key={`${entity.id || 'ent'}_${idx}`}
                      className="p-2.5 rounded-lg border border-slate-200 bg-white shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0"></span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 truncate">{entity.companyName}</span>
                            <span className="text-[10px] bg-slate-100 text-slate-700 font-semibold px-1.5 py-0.2 rounded shrink-0">
                              Società Collegata / Controllata
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            P.IVA/CF: {entity.vatNumber} {entity.city ? `• ${entity.city}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteGroupEntity(entity.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition cursor-pointer"
                          title="Rimuovi dal perimetro del gruppo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Form Aggiungi Impresa al Gruppo */}
              {showAddGroupForm && (
                <div className="border border-indigo-200 bg-indigo-50/40 rounded-lg p-3 space-y-2.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5 text-indigo-600" />
                      Nuova Impresa del Gruppo (Verifica RNA automatica)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddGroupForm(false);
                        setGroupVatError(null);
                      }}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                        Codice Fiscale / Partita IVA Impresa Collegata *
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          placeholder="es. 01862830492 o 05835690487"
                          value={newGroupEntity.vatNumber || ''}
                          onChange={e => handleGroupVatChange(e.target.value)}
                          className="w-full pl-2.5 pr-8 py-1.5 rounded-md border border-slate-300 text-xs focus:ring-1.5 focus:ring-indigo-600 outline-none font-mono uppercase bg-white"
                        />
                        {isSearchingGroupVat && (
                          <Loader2 className="w-3.5 h-3.5 text-indigo-600 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                        )}
                      </div>
                    </div>

                    {newGroupEntity.companyName && (
                      <div className="text-left text-xs font-bold text-slate-900 pt-0.5 bg-white p-2 rounded border border-slate-200">
                        <span className="text-[10px] text-slate-500 block">Ragione Sociale Rilevata:</span>
                        {newGroupEntity.companyName}
                      </div>
                    )}

                    {groupVatError && (
                      <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 p-2 rounded flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{groupVatError}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddGroupForm(false);
                        setGroupVatError(null);
                      }}
                      className="px-2.5 py-1.5 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition cursor-pointer"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={handleAddEntityToGroup}
                      disabled={!newGroupEntity.companyName || isSearchingGroupVat || !!groupVatError}
                      className="px-3 py-1.5 rounded-md text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white shadow-2xs transition flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Conferma e Aggiungi al Gruppo</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-2 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-1.5 animate-in fade-in duration-150">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {rnaDataWarning && (
        <div className="p-3 rounded-md bg-amber-50 border-2 border-amber-400 text-amber-900 text-xs flex items-start gap-2 animate-in fade-in duration-150">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span className="font-semibold">{rnaDataWarning}</span>
        </div>
      )}

      {rnaDataUpdatedAt && !isSearching && (
        <div className="p-2.5 rounded-md bg-sky-50 border border-sky-200 text-sky-900 text-xs flex items-start gap-2 animate-in fade-in duration-150">
          <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
          <span>
            <strong>Dati RNA aggiornati al {new Date(rnaDataUpdatedAt).toLocaleDateString('it-IT')}.</strong>{' '}
            Gli aiuti concessi o registrati dopo questa data possono non essere ancora presenti: se ne conosci, aggiungili a mano nell'analisi.
          </span>
        </div>
      )}

      {successMessage && (
        <div className="p-2 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between animate-in fade-in duration-150">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Modal / Finestra quando non risulta alcuna misura che assorbe disponibilità De Minimis */}
      {showNoAidsModal && (
        <div 
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold shrink-0 shadow-2xs">
                <ShieldCheck className="w-6 h-6 text-emerald-600" />
              </div>
              <div className="space-y-0.5">
                <h3 className="text-base font-bold text-slate-900 leading-tight">
                  Esito Verifica Registro RNA
                </h3>
                <p className="text-xs text-slate-500 font-medium truncate max-w-[280px]">
                  {detectedCompany?.companyName || 'Impresa analizzata'} {cleanVat ? `• ${cleanVat}` : ''}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 text-emerald-950 text-xs sm:text-sm leading-relaxed">
              <p className="font-medium">
                Analisi eseguita correttamente. Dal collegamento con il registro RNA non risulta alcuna misura che assorbe disponibilità De Minimis, Il plafond risulta integro al suo importo massimo di € 300.000
              </p>
            </div>
            {!portfolioFiscalCode && (
              <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                L'RNA registra gli aiuti sul codice fiscale. Se il codice fiscale dell'azienda è diverso dalla P.IVA, gli aiuti registrati con quello non sono compresi.
              </p>
            )}

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Plafond De Minimis Disponibile:</span>
              <span className="text-sm font-black font-mono text-emerald-700 bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg">
                € 300.000,00
              </span>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                id="btn-close-no-aids-modal"
                onClick={() => setShowNoAidsModal(false)}
                className="w-full sm:w-auto px-5 py-2.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                Ho capito
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

