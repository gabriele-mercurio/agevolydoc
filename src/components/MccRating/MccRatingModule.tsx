import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Gauge, Send } from 'lucide-react';
import {
  EnterpriseEntity,
  ManagedCompany,
  MccRatingInput,
  MccRatingResult,
  SavedMccRatingAnalysis,
  AppUser,
  CreditOperationType,
  PdfBrandingData
} from '../../types';
import type { MccRatingRequestRecipient } from './RequestMccRatingClientModal';
import { calculateMccRating } from '../../utils/mccRatingCalculations';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { MccVatLookup } from './MccVatLookup';
import { MccBalanceSheetEditor } from './MccBalanceSheetEditor';
import { MccAndamentaleEditor } from './MccAndamentaleEditor';
import { MccPrejudicialEditor } from './MccPrejudicialEditor';
import { MccRatingResultsCard, MccRatingStickyBanner } from './MccRatingResultsCard';
import { MccDiscriminantVariablesTable } from './MccDiscriminantVariablesTable';
import { auth } from '../../firebase';

// Deterministic short hash: the same content always produces the same id, so a repeated
// auto-save of the identical evaluation overwrites its own history entry instead of piling
// up duplicates (unlike Date.now()-based ids, which are different on every call).
function hashFingerprint(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (Math.imul(31, hash) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

interface MccRatingModuleProps {
  currentUser: AppUser;
  companies: ManagedCompany[];
  users?: AppUser[];
  currentEntity?: EnterpriseEntity;
  input?: MccRatingInput;
  onChangeInput?: (input: MccRatingInput) => void;
  onSwitchCompany?: (entity: EnterpriseEntity, mccInput?: MccRatingInput) => void;
  onAddCompanyToPortfolio?: (company: ManagedCompany) => void;
  onSaveMccRatingToPortfolio?: (company: ManagedCompany, analysis: SavedMccRatingAnalysis) => void;
  onNavigateToSimestWithRating?: (ratingClass: number) => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  pdfBranding?: PdfBrandingData;
  onRequestClientCompilation?: (company: ManagedCompany, recipient: MccRatingRequestRecipient, requestType: 'nuovo' | 'aggiornamento') => Promise<boolean>;
  onCancelMccRatingRequest?: (company: ManagedCompany) => void;
  // Il cliente invia la propria compilazione: NON diventa subito il dato ufficiale, viene
  // salvata come bozza (mccRatingDraft) in attesa della verifica/conferma del consulente.
  onClientSubmitMccRating?: (company: ManagedCompany, draftInput: MccRatingInput) => void;
  // "Sospendi compilazione": congela lo stato corrente del form (nessun credito).
  onSaveMccRatingDraft?: (company: ManagedCompany, draftInput: MccRatingInput) => void;
  // "Riprendi compilazione": rimuove la bozza sospesa e sblocca di nuovo la modifica.
  onResumeMccRatingDraft?: (company: ManagedCompany) => void;
}

export const MccRatingModule: React.FC<MccRatingModuleProps> = ({
  currentUser,
  companies,
  users = [],
  currentEntity,
  input,
  onChangeInput,
  onSwitchCompany,
  onAddCompanyToPortfolio,
  onSaveMccRatingToPortfolio,
  onNavigateToSimestWithRating,
  pdfBranding,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
  onRequestClientCompilation,
  onCancelMccRatingRequest,
  onClientSubmitMccRating,
  onSaveMccRatingDraft,
  onResumeMccRatingDraft,
}) => {
  const isClientMode = currentUser.role === 'client';

  // Identifica se l'azienda selezionata è già presente in portfolio
  const cleanVat = useMemo(() => {
    const raw = currentEntity?.vatNumber || '';
    return raw.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  }, [currentEntity?.vatNumber]);

  // Modalità cliente: l'azienda si ricava dalla richiesta di compilazione a lui indirizzata (a
  // qualunque stadio), non da una ricerca P.IVA — stessa logica del Calcolo Dimensione d'Impresa.
  const matchedPortfolioCompany = useMemo(() => {
    if (isClientMode) {
      return companies.find(c => c.mccRatingRequest?.clientUserId === currentUser.id) || null;
    }
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat, isClientMode, currentUser.id]);

  const hasExistingRating = Boolean(matchedPortfolioCompany?.mccRatingAnalysis);
  const permissions = getCollaboratorPermissions(currentUser);
  const canManageMccRating = permissions.canManageMccRating;
  const requestStatus = matchedPortfolioCompany?.mccRatingRequest?.status;
  const hasPendingClientRequest = requestStatus === 'pending';
  const hasSubmittedClientRequest = requestStatus === 'submitted';
  const hasUnconfirmedDraft = Boolean(matchedPortfolioCompany?.mccRatingDraft);
  const isFrozenForConsultant = !hasPendingClientRequest && hasUnconfirmedDraft;
  const isFrozenForClient = hasPendingClientRequest && hasUnconfirmedDraft;

  // Initial default state if uncontrolled - starts clean with active company ateco
  const [internalInput, setInternalInput] = useState<MccRatingInput>(() => {
    const currentYear = new Date().getFullYear();
    const activeAteco = currentEntity?.atecoCode || matchedPortfolioCompany?.atecoCode || matchedPortfolioCompany?.applicant?.atecoCode || '';
    // Il Settore non viene più indovinato dall'ATECO: resta vuoto finché il consulente non lo
    // seleziona esplicitamente (campo ora obbligatorio, vedi MccBalanceSheetEditor).
    return {
      companyType: 'SDC',
      sector: '',
      atecoCode: activeAteco,
      exerciseT: { year: currentYear - 1 },
      exerciseTMinus1: { year: currentYear - 2 },
    };
  });

  const ratingInput = input !== undefined ? input : internalInput;
  const setRatingInput = (valOrFn: React.SetStateAction<MccRatingInput>) => {
    if (typeof valOrFn === 'function') {
      const newVal = valOrFn(ratingInput);
      if (onChangeInput) onChangeInput(newVal);
      setInternalInput(newVal);
    } else {
      if (onChangeInput) onChangeInput(valOrFn);
      setInternalInput(valOrFn);
    }
  };

  // Modalità cliente: nessuna ricerca P.IVA (MccVatLookup non è renderizzato), i dati di partenza
  // vanno caricati non appena si risolve l'azienda della richiesta pendente — da una bozza già
  // salvata (compilazione ripresa), altrimenti dall'ultimo rating confermato se è un
  // aggiornamento, altrimenti un foglio vuoto.
  const clientMatchedCompanyId = matchedPortfolioCompany?.id;
  useEffect(() => {
    if (!isClientMode || !matchedPortfolioCompany || !clientMatchedCompanyId) return;
    if (matchedPortfolioCompany.mccRatingRequest?.status !== 'pending') return;
    const currentYear = new Date().getFullYear();
    const activeAteco = matchedPortfolioCompany.atecoCode || matchedPortfolioCompany.applicant?.atecoCode || '';
    const seedInput = matchedPortfolioCompany.mccRatingDraft?.input
      || matchedPortfolioCompany.mccRatingAnalysis?.input
      || { companyType: 'SDC' as const, sector: '' as const, atecoCode: activeAteco, exerciseT: { year: currentYear - 1 }, exerciseTMinus1: { year: currentYear - 2 } };
    setRatingInput(seedInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, clientMatchedCompanyId]);

  // Una volta che la richiesta non è (più) pendente per il cliente, deve sempre vedere l'ULTIMA
  // versione: la propria bozza inviata finché il consulente non conferma, poi il rating ufficiale.
  useEffect(() => {
    if (!isClientMode || !matchedPortfolioCompany) return;
    if (matchedPortfolioCompany.mccRatingRequest?.status === 'pending') return;
    if (matchedPortfolioCompany.mccRatingRequest?.status === 'submitted') {
      if (matchedPortfolioCompany.mccRatingDraft?.input) {
        setRatingInput(matchedPortfolioCompany.mccRatingDraft.input);
      }
      return;
    }
    if (matchedPortfolioCompany.mccRatingAnalysis?.input) {
      setRatingInput(matchedPortfolioCompany.mccRatingAnalysis.input);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, matchedPortfolioCompany?.mccRatingRequest?.status, matchedPortfolioCompany?.mccRatingDraft, matchedPortfolioCompany?.mccRatingAnalysis]);

  // Stato di avvio valutazione: se l'azienda ha già un rating pregresso o una bozza sospesa da
  // riprendere, i dati partono visibili (in sola lettura). Se il pulsante è "Nuova valutazione",
  // parte visibile SOLO il frame del titolo finché non si clicca sul pulsante.
  const [hasStartedEvaluation, setHasStartedEvaluation] = useState<boolean>(() => {
    return Boolean(matchedPortfolioCompany?.mccRatingAnalysis) || Boolean(matchedPortfolioCompany?.mccRatingDraft);
  });

  // Stato di modifica (quando è presente un rating o azienda, parte bloccato in sola lettura finché non si preme "Nuova valutazione" o "Aggiorna")
  const [isEditing, setIsEditing] = useState<boolean>(false);

  // Traccia l'ultimo salvataggio per evitare salvataggi ridondanti
  const lastSavedHashRef = useRef<string>('');

  // Sincronizza hash iniziale quando cambia l'azienda o l'analisi esistente
  useEffect(() => {
    if (matchedPortfolioCompany?.mccRatingAnalysis) {
      setHasStartedEvaluation(true);
      setIsEditing(false);
      const existing = matchedPortfolioCompany.mccRatingAnalysis;
      lastSavedHashRef.current = JSON.stringify({
        vat: cleanVat,
        input: existing.input,
        finalClass: existing.finalClass,
      });
    } else {
      setHasStartedEvaluation(Boolean(matchedPortfolioCompany?.mccRatingDraft));
      setIsEditing(false);
      lastSavedHashRef.current = '';
    }
  }, [matchedPortfolioCompany?.id, cleanVat]);

  // Calculate result whenever input changes
  const ratingResult: MccRatingResult = useMemo(() => {
    return calculateMccRating(ratingInput);
  }, [ratingInput]);

  // Consolidamento esplicito: l'utente conferma quando ha finito di modificare (bilancio,
  // andamentale e pregiudizievoli inclusi) tramite il pulsante "Conferma e Consolida Valutazione"
  // nella scheda risultati. Non c'è più un salvataggio automatico silenzioso ad ogni modifica:
  // questo evita sia salvataggi duplicati sia il blocco prematuro del modulo mentre l'utente
  // sta ancora lavorando su una sezione diversa dal bilancio.
  const handleConfirmAndConsolidate = () => {
    if (isClientMode) {
      if (!matchedPortfolioCompany || !hasPendingClientRequest) return;
      if (onClientSubmitMccRating) onClientSubmitMccRating(matchedPortfolioCompany, ratingInput);
      lastSavedHashRef.current = JSON.stringify({ vat: cleanVat, input: ratingInput, finalClass: ratingResult.finalClass });
      return;
    }

    if (!canManageMccRating) return;
    if (!ratingResult.isComplete || !ratingResult.economicClass || ratingResult.economicClass === 'UN') return;

    const currentFingerprint = JSON.stringify({
      vat: cleanVat,
      input: ratingInput,
      finalClass: ratingResult.finalClass,
    });

    try {
      const entityToUse: EnterpriseEntity = currentEntity || (matchedPortfolioCompany?.applicant) || {
        id: 'ent_' + Date.now(),
        companyName: matchedPortfolioCompany?.companyName || 'Impresa Valutata',
        vatNumber: matchedPortfolioCompany?.vatNumber || cleanVat,
        atecoCode: ratingInput.atecoCode || '',
        city: matchedPortfolioCompany?.city || '',
        relationship: 'richiedente',
        isMainApplicant: true,
      };

      const savedAnalysis: SavedMccRatingAnalysis = {
        id: 'mcc_' + hashFingerprint(currentFingerprint),
        date: new Date().toLocaleDateString('it-IT'),
        companyName: entityToUse.companyName || matchedPortfolioCompany?.companyName || 'Impresa Valutata',
        vatNumber: entityToUse.vatNumber || cleanVat,
        atecoCode: ratingInput.atecoCode || entityToUse.atecoCode || '',
        sector: ratingResult.sector,
        economicClass: ratingResult.economicClass,
        finalClass: ratingResult.finalClass,
        finalFascia: ratingResult.finalFascia,
        defaultProbability: ratingResult.defaultProbability,
        simestRatingValue: ratingResult.simestRatingValue,
        input: ratingInput,
        result: ratingResult,
      };

      if (matchedPortfolioCompany) {
        if (onSaveMccRatingToPortfolio) {
          onSaveMccRatingToPortfolio(matchedPortfolioCompany, savedAnalysis);
        }
      } else if (cleanVat && cleanVat.length >= 8) {
        const newCompany: ManagedCompany = {
          id: 'comp_' + (entityToUse.vatNumber || 'new') + '_' + Date.now(),
          companyName: entityToUse.companyName || 'Nuova Impresa',
          vatNumber: entityToUse.vatNumber || cleanVat,
          atecoCode: entityToUse.atecoCode || ratingInput.atecoCode || '',
          city: entityToUse.city || '',
          status: 'attiva',
          applicant: entityToUse,
          relatedEntities: [],
          aids: [],
          ownerId: currentUser.id,
          ownerEmail: currentUser.email,
          ownerName: currentUser.name,
          consultantId: currentUser.role === 'consulente' ? currentUser.id : currentUser.parentConsultantId,
          mccRatingAnalysis: savedAnalysis,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        if (onAddCompanyToPortfolio) {
          onAddCompanyToPortfolio(newCompany);
        }
      }

      lastSavedHashRef.current = currentFingerprint;
      setIsEditing(false);
    } catch (saveErr) {
      console.error('Error saving MCC rating analysis to portfolio:', saveErr);
      if (onRefundCreditOperation) {
        onRefundCreditOperation(
          hasExistingRating ? 'aggiorna_calcolo_mcc' : 'nuovo_calcolo_mcc',
          'Ripristino crediti: errore durante il salvataggio del calcolo MCC',
          { companyVat: cleanVat }
        );
      }
    }
  };

  const handleApplyCompany = (entity: EnterpriseEntity, updatedInput?: MccRatingInput) => {
    if (updatedInput) {
      setRatingInput(updatedInput);
    }
    if (onSwitchCompany) {
      onSwitchCompany(entity, updatedInput);
    }
  };

  const handleResetSimulation = () => {
    const currentYear = new Date().getFullYear();
    const activeAteco = currentEntity?.atecoCode || matchedPortfolioCompany?.atecoCode || matchedPortfolioCompany?.applicant?.atecoCode || '';
    setRatingInput({
      companyType: 'SDC',
      sector: '',
      atecoCode: activeAteco,
      exerciseT: { year: currentYear - 1 },
      exerciseTMinus1: { year: currentYear - 2 },
    });
    setIsEditing(true);
  };

  // Sospende la compilazione corrente: congela lo stato del form in una bozza e lo blocca in
  // sola lettura finché la STESSA persona (o, se è stato il cliente a inviarla, il
  // consulente/collaboratore) non preme "Riprendi compilazione" — nessun addebito di crediti.
  const handleSuspend = () => {
    if (!matchedPortfolioCompany || !onSaveMccRatingDraft) return;
    onSaveMccRatingDraft(matchedPortfolioCompany, ratingInput);
  };

  // Riprende una compilazione sospesa (propria, o inviata dal cliente in attesa di revisione):
  // sblocca la modifica, senza alcun addebito di crediti.
  const handleResume = () => {
    if (!matchedPortfolioCompany) return;
    if (onResumeMccRatingDraft) onResumeMccRatingDraft(matchedPortfolioCompany);
    setHasStartedEvaluation(true);
    setIsEditing(true);
  };

  // Cliente: editabile SOLO finché la richiesta è pendente E non ha una propria bozza sospesa.
  // Consulente/collaboratore: bloccato mentre il cliente possiede ancora attivamente la sessione,
  // o mentre esiste una bozza sospesa non ancora ripresa, oltre alle condizioni già esistenti.
  const isReadOnly = isClientMode
    ? (!hasPendingClientRequest || isFrozenForClient)
    : (!canManageMccRating || (!isEditing && hasExistingRating) || hasPendingClientRequest || isFrozenForConsultant);

  // Sospensione automatica per inattività (20 minuti senza modifiche al form): stesso effetto di
  // "Sospendi compilazione" premuto a mano — libera il blocco "in corso" per il resto del team da
  // solo. Attivo solo mentre si sta davvero compilando (mai in sola lettura, mai lato cliente).
  useEffect(() => {
    if (isClientMode || isReadOnly || !isEditing || !matchedPortfolioCompany || !onSaveMccRatingDraft) return;
    const company = matchedPortfolioCompany;
    const timer = setTimeout(() => {
      onSaveMccRatingDraft(company, ratingInput);
    }, 20 * 60 * 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, isReadOnly, isEditing, matchedPortfolioCompany?.id, ratingInput, onSaveMccRatingDraft]);

  // Rete di sicurezza per chi chiude la scheda o il browser senza sospendere manualmente: stesso
  // meccanismo (navigator.sendBeacon) già usato per il Calcolo Dimensione d'Impresa, verso lo
  // stesso endpoint condiviso (con field: 'mccRatingDraft' per indirizzarlo al campo giusto).
  const idTokenForBeaconRef = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const refreshToken = () => {
      auth.currentUser?.getIdToken().then(t => { if (!cancelled) idTokenForBeaconRef.current = t; }).catch(() => {});
    };
    refreshToken();
    const interval = setInterval(refreshToken, 4 * 60 * 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  const ratingInputRef = useRef(ratingInput);
  useEffect(() => { ratingInputRef.current = ratingInput; }, [ratingInput]);

  useEffect(() => {
    if (isClientMode || isReadOnly || !isEditing || !matchedPortfolioCompany) return;
    const companyId = matchedPortfolioCompany.id;
    const handlePageHide = () => {
      const idToken = idTokenForBeaconRef.current;
      if (!idToken) return;
      const payload = JSON.stringify({ idToken, companyId, input: ratingInputRef.current, field: 'mccRatingDraft' });
      navigator.sendBeacon('/api/beacon/save-company-size-draft', new Blob([payload], { type: 'application/json' }));
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [isClientMode, isReadOnly, isEditing, matchedPortfolioCompany?.id]);

  const isPageContentVisible = isClientMode
    ? Boolean(matchedPortfolioCompany)
    : (hasExistingRating || hasStartedEvaluation || hasPendingClientRequest || isFrozenForConsultant);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* 1. Ricerca CF / P.IVA & Portfolio Integration (Frame del Titolo) — non mostrata al
          cliente: la sua azienda è già determinata dalla richiesta di compilazione pendente. */}
      {!isClientMode && (
        <MccVatLookup
          currentEntity={currentEntity}
          activeInput={ratingInput}
          activeResult={ratingResult}
          companies={companies}
          users={users}
          currentUser={currentUser}
          isEditing={isEditing}
          onUnlockEditing={() => {
            if (!canManageMccRating) return;
            setHasStartedEvaluation(true);
            setIsEditing(true);
          }}
          onApplyCompany={handleApplyCompany}
          onAddCompanyToPortfolio={(comp) => {
            if (onAddCompanyToPortfolio) onAddCompanyToPortfolio(comp);
          }}
          onResetSimulation={handleResetSimulation}
          onPerformCreditOperation={onPerformCreditOperation}
          onRefundCreditOperation={onRefundCreditOperation}
          onCheckCreditAvailability={onCheckCreditAvailability}
          onRequestClientCompilation={onRequestClientCompilation}
        />
      )}

      {isClientMode && matchedPortfolioCompany && (
        <div className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
              <Gauge className="w-5 h-5" />
            </span>
            <h3 className="text-base font-serif font-bold text-[#12202F]">
              Calcolo Rating MCC — {matchedPortfolioCompany.companyName}
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isFrozenForClient
              ? 'Hai sospeso la compilazione: premi "Riprendi compilazione" per continuare da dove avevi lasciato.'
              : hasPendingClientRequest
                ? `${(currentUser.parentConsultantName) || 'Il tuo consulente'} ti ha chiesto di compilare questo calcolo. Compila i dati e conferma per inviarlo, oppure sospendi se non hai ancora finito.`
                : hasSubmittedClientRequest
                  ? 'Bozza inviata: in attesa di verifica da parte del consulente. Consultabile in sola lettura.'
                  : 'Calcolo già confermato dal consulente: consultabile in sola lettura.'}
          </p>
        </div>
      )}

      {/* Il resto della pagina si rende visibile solo se è presente un rating pregresso (in sola lettura fino al click su Aggiorna) oppure se è stato cliccato "Nuova valutazione" */}
      {isPageContentVisible && (
        <>
          {hasSubmittedClientRequest && !isClientMode && (
            <div className="rounded-xl border border-[#B7C6E6] bg-[#EEF2FB] px-4 py-2.5 flex items-center gap-2 text-xs text-[#1F3A5F]">
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>
                <strong>{matchedPortfolioCompany?.mccRatingRequest?.clientEmail}</strong> ha inviato una bozza di compilazione
                {matchedPortfolioCompany?.mccRatingRequest?.submittedAt ? ` il ${new Date(matchedPortfolioCompany.mccRatingRequest.submittedAt).toLocaleDateString('it-IT')}` : ''}:
                {isFrozenForConsultant ? ' premi "Riprendi compilazione" per verificarla e confermarla.' : ' verifica e correggi i dati sotto, poi conferma per renderla ufficiale.'}
              </span>
            </div>
          )}

          {/* 2a. Banner sticky (Classe/Fascia + azioni): fratello diretto di tutte le sezioni
               sottostanti, così resta agganciato in alto per l'intera lunghezza della pagina */}
          <MccRatingStickyBanner
            currentEntity={currentEntity}
            input={ratingInput}
            result={ratingResult}
            isEditing={!isReadOnly}
            onConfirmAndConsolidate={handleConfirmAndConsolidate}
            pdfBranding={pdfBranding}
            hasPendingClientRequest={hasPendingClientRequest && !isClientMode && !isFrozenForConsultant}
            clientRequestEmail={matchedPortfolioCompany?.mccRatingRequest?.clientEmail}
            onCancelRequest={() => matchedPortfolioCompany && onCancelMccRatingRequest && onCancelMccRatingRequest(matchedPortfolioCompany)}
            isFrozen={isClientMode ? isFrozenForClient : isFrozenForConsultant}
            frozenBySavedByUserName={matchedPortfolioCompany?.mccRatingDraft?.savedByUserName}
            onResume={handleResume}
            hasSubmittedClientRequest={hasSubmittedClientRequest && !isClientMode}
            onSuspend={onSaveMccRatingDraft && matchedPortfolioCompany ? handleSuspend : undefined}
          />

          {/* 2b. Scheda Risultati Rating MCC (dettaglio non fisso) */}
          <MccRatingResultsCard
            input={ratingInput}
            result={ratingResult}
          />

          {/* 3. Modulo Economico-Finanziario (Bilancio t e t-1) */}
          <MccBalanceSheetEditor
            input={ratingInput}
            onChangeInput={setRatingInput}
            qualityChecks={ratingResult.qualityChecks}
            allQualityChecksPassed={ratingResult.allQualityChecksPassed}
            mol={ratingResult.mol}
            mon={ratingResult.mon}
            isReadOnly={isReadOnly}
            hasExistingRating={hasExistingRating}
            onUnlock={() => {
              if (!canManageMccRating) return;
              setIsEditing(true);
            }}
          />

          {/* 4. Tabella Dettaglio Variabili Discriminanti Calcolate */}
          {ratingResult.isComplete && ratingResult.variables.length > 0 && (
            <MccDiscriminantVariablesTable
              variables={ratingResult.variables}
              economicScoreXb={ratingResult.economicScoreXb}
              economicClass={ratingResult.economicClass}
              sector={ratingResult.sector}
            />
          )}

          {/* 5. Modulo Andamentale (Centrale Rischi) */}
          <MccAndamentaleEditor
            input={ratingInput}
            onChangeInput={setRatingInput}
            andamentaleClass={ratingResult.andamentaleClass}
            isReadOnly={isReadOnly}
          />

          {/* 6. Eventi Pregiudizievoli */}
          <MccPrejudicialEditor
            input={ratingInput}
            onChangeInput={setRatingInput}
            notchingDown={ratingResult.prejudicialNotchingDown}
            isReadOnly={isReadOnly}
          />

          {/* Disclaimer in calce alla pagina */}
          <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-3 text-slate-500 text-[10px] leading-relaxed shadow-2xs">
            <p className="italic">
              I dati contenuti nel presente report riassumono le risultanze estratte dalla simulazione di un calcolo del rating MCC secondo le regole ufficiali pubblicate e le informazioni inserite dall&apos;utente. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; <strong>NON costituisce un documento ufficiale né una certificazione avente valore legale</strong>, e <strong>NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell&apos;Ente Istruttore o dell&apos;Amministrazione Concedente</strong>. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore, nonché per eventuali differenze nei risultati dovute a ritardi di aggiornamento o difformità rispetto ai calcoli ufficiali.
            </p>
          </div>
        </>
      )}
    </div>
  );
};
