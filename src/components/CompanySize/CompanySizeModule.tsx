import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Ruler, Scale, Plus, Trash2, Building2, Users, TrendingUp, Landmark, CheckCircle2, XCircle, Save, Lock, AlertTriangle, GitBranch, RefreshCw, HelpCircle, ChevronDown, ChevronUp, Download, Clock, Send, XOctagon } from 'lucide-react';
import {
  EnterpriseEntity,
  ManagedCompany,
  CompanySizeInput,
  CompanySizeCategory,
  CompanySizeResult,
  RelatedEnterpriseInput,
  CompanySizePeerLink,
  SavedCompanySizeAnalysis,
  AppUser,
  CreditOperationType,
  COMPANY_SIZE_ROOT_ID,
  DeclaredRelationType,
} from '../../types';
import type { CompanySizeRequestRecipient } from './RequestCompanySizeClientModal';
import {
  calculateCompanySize,
  createEmptyCompanySizeInput,
  createCompanySizeInputWithMccPrefill,
  getMccFinancialsPrefill,
  createEmptyRelatedEnterprise,
  createEmptyPeerLink,
  getDescendantIds,
  COMPANY_SIZE_THRESHOLDS,
} from '../../utils/companySizeCalculations';
import { FormattedNumberInput } from '../common/FormattedNumberInput';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { CompanySizeVatLookup } from './CompanySizeVatLookup';
import { CompanySizeDiagram } from './CompanySizeDiagram';
import { generateCompanySizePdfReport } from '../../utils/companySizePdfGenerator';
import { resolvePdfBranding } from '../../utils/pdfBranding';
import { auth } from '../../firebase';

// Hash deterministico: lo stesso contenuto produce sempre lo stesso id, così un salvataggio
// ripetuto della stessa valutazione sovrascrive la propria voce in cronologia invece di duplicarla.
function hashFingerprint(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (Math.imul(31, hash) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

// Formattazione numerica italiana senza simbolo di valuta (punto delle migliaia, due decimali).
function formatAmount(value: number): string {
  return new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

const CATEGORY_STYLE: Record<CompanySizeCategory, { bg: string; text: string; border: string }> = {
  micro: { bg: 'bg-slate-100', text: 'text-[#1F3A5F]', border: 'border-slate-300' },
  piccola: { bg: 'bg-[#ECF4EE]', text: 'text-[#3C6E47]', border: 'border-[#88B792]' },
  media: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200' },
  grande: { bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-200' },
};

interface CompanySizeModuleProps {
  currentUser: AppUser;
  companies: ManagedCompany[];
  users?: AppUser[];
  currentEntity?: EnterpriseEntity;
  input?: CompanySizeInput;
  onChangeInput?: (input: CompanySizeInput) => void;
  onSwitchCompany?: (entity: EnterpriseEntity, companySizeInput?: CompanySizeInput) => void;
  onAddCompanyToPortfolio?: (company: ManagedCompany) => void;
  onSaveCompanySizeToPortfolio?: (company: ManagedCompany, analysis: SavedCompanySizeAnalysis) => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  onRequestClientCompilation?: (company: ManagedCompany, recipient: CompanySizeRequestRecipient, requestType: 'nuovo' | 'aggiornamento') => Promise<boolean>;
  onCancelCompanySizeRequest?: (company: ManagedCompany) => void;
  // Il cliente invia la propria compilazione: NON diventa subito il dato ufficiale, viene
  // salvata come bozza (companySizeDraft) in attesa della verifica/conferma del consulente.
  onClientSubmitCompanySize?: (company: ManagedCompany, draftInput: CompanySizeInput) => void;
  // "Sospendi compilazione": congela lo stato corrente del form (nessun credito), bloccando
  // tutto in sola lettura finché non si preme "Riprendi compilazione" — cliente o
  // consulente/collaboratore.
  onSaveCompanySizeDraft?: (company: ManagedCompany, draftInput: CompanySizeInput) => void;
  // "Riprendi compilazione": rimuove la bozza sospesa e sblocca di nuovo la modifica, senza
  // alcun addebito di crediti.
  onResumeCompanySizeDraft?: (company: ManagedCompany) => void;
}

export const CompanySizeModule: React.FC<CompanySizeModuleProps> = ({
  currentUser,
  companies,
  users = [],
  currentEntity,
  input,
  onChangeInput,
  onSwitchCompany,
  onAddCompanyToPortfolio,
  onSaveCompanySizeToPortfolio,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
  onRequestClientCompilation,
  onCancelCompanySizeRequest,
  onClientSubmitCompanySize,
  onSaveCompanySizeDraft,
  onResumeCompanySizeDraft,
}) => {
  const isClientMode = currentUser.role === 'client';

  const cleanVat = useMemo(() => {
    const raw = currentEntity?.vatNumber || '';
    return raw.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  }, [currentEntity?.vatNumber]);

  // In modalità cliente l'azienda non si ricava da una ricerca P.IVA (il cliente non ha accesso
  // a CompanySizeVatLookup), ma dalla richiesta di compilazione a lui indirizzata — a qualunque
  // stadio (pendente, inviata, confermata): una volta consegnato il calcolo il record resta
  // sull'azienda (non viene rimosso), così il cliente mantiene un accesso permanente in sola
  // lettura + PDF, comprese eventuali revisioni successive del consulente.
  const matchedPortfolioCompany = useMemo(() => {
    if (isClientMode) {
      return companies.find(c => c.companySizeRequest?.clientUserId === currentUser.id) || null;
    }
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat, isClientMode, currentUser.id]);

  const hasExistingAnalysis = Boolean(matchedPortfolioCompany?.companySizeAnalysis);
  const permissions = getCollaboratorPermissions(currentUser);
  const canManageCompanySize = permissions.canManageCompanySize;
  const requestStatus = matchedPortfolioCompany?.companySizeRequest?.status;
  const hasPendingClientRequest = requestStatus === 'pending';
  // Il cliente ha inviato la propria bozza: resta comunque congelata (vedi hasUnconfirmedDraft)
  // finché il consulente/collaboratore non preme esplicitamente "Riprendi compilazione" — nessun
  // addebito di crediti né qui né alla ripresa.
  const hasSubmittedClientRequest = requestStatus === 'submitted';
  const hasUnconfirmedDraft = Boolean(matchedPortfolioCompany?.companySizeDraft);
  // Consulente/collaboratore: finché il cliente possiede ancora attivamente la sessione (status
  // 'pending'), il calcolo resta bloccato in "attesa" — anche se il cliente ha una PROPRIA bozza
  // sospesa per sé, non è "prendibile in carico" da qui. Una volta inviata (status 'submitted') o
  // in assenza di qualunque richiesta al cliente, la presenza di una bozza segnala "compilazione
  // sospesa, pronta per Riprendi" per chi apre ora il calcolo.
  const isFrozenForConsultant = !hasPendingClientRequest && hasUnconfirmedDraft;
  // Cliente: la propria bozza è "sospesa da me stesso" solo mentre sta ancora attivamente
  // lavorando (status 'pending'); una volta inviata resta comunque in sola lettura a prescindere.
  const isFrozenForClient = hasPendingClientRequest && hasUnconfirmedDraft;

  const [internalInput, setInternalInput] = useState<CompanySizeInput>(() =>
    createEmptyCompanySizeInput(currentEntity?.companyName || '')
  );

  const sizeInput = input !== undefined ? input : internalInput;
  const setSizeInput = (valOrFn: React.SetStateAction<CompanySizeInput>) => {
    if (typeof valOrFn === 'function') {
      const newVal = (valOrFn as (prev: CompanySizeInput) => CompanySizeInput)(sizeInput);
      if (onChangeInput) onChangeInput(newVal);
      setInternalInput(newVal);
    } else {
      if (onChangeInput) onChangeInput(valOrFn);
      setInternalInput(valOrFn);
    }
  };

  // Modalità cliente: nessuna ricerca P.IVA (CompanySizeVatLookup non è renderizzato), quindi i
  // dati di partenza vanno caricati non appena si risolve l'azienda della richiesta pendente —
  // da una bozza già salvata in precedenza (compilazione ripresa), altrimenti dall'ultimo calcolo
  // confermato se è una richiesta di aggiornamento, altrimenti un foglio vuoto. Effetto separato
  // dal successivo (sola lettura) perché non deve rieseguirsi mentre il cliente sta ancora
  // scrivendo, altrimenti ogni salvataggio intermedio dell'ACL (visibleToUserIds) riscriverebbe
  // sopra le modifiche non ancora salvate/inviate.
  const clientMatchedCompanyId = matchedPortfolioCompany?.id;
  useEffect(() => {
    if (!isClientMode || !matchedPortfolioCompany || !clientMatchedCompanyId) return;
    if (matchedPortfolioCompany.companySizeRequest?.status !== 'pending') return;
    const seedInput = matchedPortfolioCompany.companySizeDraft?.input
      || matchedPortfolioCompany.companySizeAnalysis?.input
      || createCompanySizeInputWithMccPrefill(matchedPortfolioCompany.companyName, matchedPortfolioCompany);
    setSizeInput(seedInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, clientMatchedCompanyId]);

  // Una volta che la richiesta non è (più) pendente per il cliente — bozza già inviata (in attesa
  // di verifica del consulente) o calcolo già confermato — il cliente deve sempre vedere l'ULTIMA
  // versione: la propria bozza inviata finché il consulente non conferma, poi il calcolo
  // ufficiale, comprese eventuali revisioni successive fatte dal consulente al di fuori di una
  // nuova richiesta esplicita — senza bisogno di ricaricare la pagina.
  useEffect(() => {
    if (!isClientMode || !matchedPortfolioCompany) return;
    if (matchedPortfolioCompany.companySizeRequest?.status === 'pending') return;
    if (matchedPortfolioCompany.companySizeRequest?.status === 'submitted') {
      if (matchedPortfolioCompany.companySizeDraft?.input) {
        setSizeInput(matchedPortfolioCompany.companySizeDraft.input);
      }
      return;
    }
    if (matchedPortfolioCompany.companySizeAnalysis?.input) {
      setSizeInput(matchedPortfolioCompany.companySizeAnalysis.input);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, matchedPortfolioCompany?.companySizeRequest?.status, matchedPortfolioCompany?.companySizeDraft, matchedPortfolioCompany?.companySizeAnalysis]);

  // Se l'azienda ha già un calcolo pregresso (o una bozza sospesa da riprendere), i dati partono
  // visibili (sola lettura finché non si preme "Aggiorna"/"Riprendi compilazione").
  const [hasStartedEvaluation, setHasStartedEvaluation] = useState<boolean>(() => {
    return Boolean(matchedPortfolioCompany?.companySizeAnalysis) || Boolean(matchedPortfolioCompany?.companySizeDraft);
  });
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const lastSavedHashRef = useRef<string>('');

  useEffect(() => {
    if (matchedPortfolioCompany?.companySizeAnalysis) {
      setHasStartedEvaluation(true);
      setIsEditing(false);
      const existing = matchedPortfolioCompany.companySizeAnalysis;
      lastSavedHashRef.current = JSON.stringify({ vat: cleanVat, input: existing.input, category: existing.category });
    } else {
      setHasStartedEvaluation(Boolean(matchedPortfolioCompany?.companySizeDraft));
      setIsEditing(false);
      lastSavedHashRef.current = '';
    }
  }, [matchedPortfolioCompany?.id, cleanVat]);

  const result: CompanySizeResult = useMemo(() => calculateCompanySize(sizeInput), [sizeInput]);
  const style = CATEGORY_STYLE[result.category];

  const currentFingerprint = useMemo(() => JSON.stringify({ vat: cleanVat, input: sizeInput, category: result.category }), [cleanVat, sizeInput, result.category]);
  const hasUnsavedChanges = isEditing && currentFingerprint !== lastSavedHashRef.current;

  // Sospende la compilazione corrente: congela lo stato del form in una bozza e lo blocca in
  // sola lettura (niente PDF, niente Conferma/Invio) finché la STESSA persona (o, se è stato il
  // cliente a inviarla, il consulente/collaboratore) non preme "Riprendi compilazione" — nessun
  // addebito di crediti, né qui né alla ripresa.
  const handleSuspend = () => {
    if (!matchedPortfolioCompany || !onSaveCompanySizeDraft) return;
    onSaveCompanySizeDraft(matchedPortfolioCompany, sizeInput);
  };

  // Riprende una compilazione sospesa (propria, o inviata dal cliente in attesa di revisione):
  // sblocca la modifica, senza alcun addebito di crediti (era già stato pagato una volta, ad
  // Avvia/Aggiorna diretto o alla richiesta al cliente).
  const handleResume = () => {
    if (!matchedPortfolioCompany) return;
    if (onResumeCompanySizeDraft) onResumeCompanySizeDraft(matchedPortfolioCompany);
    setHasStartedEvaluation(true);
    setIsEditing(true);
  };

  const handleConfirmAndConsolidate = () => {
    if (isClientMode) {
      if (!matchedPortfolioCompany || !hasPendingClientRequest) return;
      if (onClientSubmitCompanySize) onClientSubmitCompanySize(matchedPortfolioCompany, sizeInput);
      lastSavedHashRef.current = currentFingerprint;
      return;
    }

    if (!canManageCompanySize) return;

    try {
      const entityToUse: EnterpriseEntity = currentEntity || (matchedPortfolioCompany?.applicant) || {
        id: 'ent_' + Date.now(),
        companyName: matchedPortfolioCompany?.companyName || sizeInput.companyName || 'Impresa Valutata',
        vatNumber: matchedPortfolioCompany?.vatNumber || cleanVat,
        atecoCode: matchedPortfolioCompany?.atecoCode || '',
        city: matchedPortfolioCompany?.city || '',
        relationship: 'richiedente',
        isMainApplicant: true,
      };

      const savedAnalysis: SavedCompanySizeAnalysis = {
        id: 'dim_' + hashFingerprint(currentFingerprint),
        date: new Date().toLocaleDateString('it-IT'),
        companyName: entityToUse.companyName || matchedPortfolioCompany?.companyName || 'Impresa Valutata',
        vatNumber: entityToUse.vatNumber || cleanVat,
        category: result.category,
        categoryLabel: result.categoryLabel,
        aggregatedEmployees: result.aggregatedEmployees,
        aggregatedTurnover: result.aggregatedTurnover,
        aggregatedBalanceSheetTotal: result.aggregatedBalanceSheetTotal,
        input: sizeInput,
        result,
      };

      if (matchedPortfolioCompany) {
        if (onSaveCompanySizeToPortfolio) {
          onSaveCompanySizeToPortfolio(matchedPortfolioCompany, savedAnalysis);
        }
      } else if (cleanVat && cleanVat.length >= 8) {
        const newCompany: ManagedCompany = {
          id: 'comp_' + (entityToUse.vatNumber || 'new') + '_' + Date.now(),
          companyName: entityToUse.companyName || 'Nuova Impresa',
          vatNumber: entityToUse.vatNumber || cleanVat,
          atecoCode: entityToUse.atecoCode || '',
          city: entityToUse.city || '',
          status: 'attiva',
          applicant: entityToUse,
          relatedEntities: [],
          aids: [],
          ownerId: currentUser.id,
          ownerEmail: currentUser.email,
          ownerName: currentUser.name,
          consultantId: currentUser.role === 'consulente' ? currentUser.id : currentUser.parentConsultantId,
          companySizeAnalysis: savedAnalysis,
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
      console.error('Error saving Company Size analysis to portfolio:', saveErr);
      if (onRefundCreditOperation) {
        onRefundCreditOperation(
          hasExistingAnalysis ? 'aggiorna_calcolo_dimensione' : 'nuovo_calcolo_dimensione',
          'Ripristino crediti: errore durante il salvataggio del calcolo Dimensione d\'Impresa',
          { companyVat: cleanVat }
        );
      }
    }
  };

  const handleDownloadPdf = () => {
    const entity: EnterpriseEntity = currentEntity || matchedPortfolioCompany?.applicant || {
      id: 'ent_' + Date.now(),
      companyName: sizeInput.companyName || matchedPortfolioCompany?.companyName || 'Impresa Valutata',
      vatNumber: matchedPortfolioCompany?.vatNumber || cleanVat,
      atecoCode: matchedPortfolioCompany?.atecoCode || '',
      city: matchedPortfolioCompany?.city || '',
      relationship: 'richiedente',
      isMainApplicant: true,
    };
    generateCompanySizePdfReport({ company: entity, input: sizeInput, result, branding: resolvePdfBranding(currentUser, users) });
  };

  const handleApplyCompany = (entity: EnterpriseEntity, updatedInput?: CompanySizeInput) => {
    if (updatedInput) {
      setSizeInput(updatedInput);
    }
    if (onSwitchCompany) {
      onSwitchCompany(entity, updatedInput);
    }
  };

  const handleResetSimulation = () => {
    setSizeInput(createCompanySizeInputWithMccPrefill(currentEntity?.companyName || '', matchedPortfolioCompany));
    setIsEditing(true);
  };

  const mccPrefill = useMemo(() => getMccFinancialsPrefill(matchedPortfolioCompany), [matchedPortfolioCompany]);

  const handleSyncFromMcc = () => {
    if (!mccPrefill || isReadOnly) return;
    setSizeInput(prev => ({
      ...prev,
      ownTurnover: mccPrefill.turnover,
      ownBalanceSheetTotal: mccPrefill.balanceSheetTotal,
    }));
  };

  // Cliente: editabile SOLO finché la richiesta è pendente E non ha una propria bozza sospesa;
  // una volta inviato il calcolo, o sospeso da sé stesso, o se la richiesta è stata annullata,
  // torna in sola lettura.
  // Consulente/collaboratore: bloccato mentre il cliente possiede ancora attivamente la sessione
  // (status 'pending'), o mentre esiste una bozza sospesa non ancora ripresa (propria o inviata
  // dal cliente), oltre alle condizioni già esistenti (permessi, sola-lettura finché non si preme
  // "Aggiorna").
  const isReadOnly = isClientMode
    ? (!hasPendingClientRequest || isFrozenForClient)
    : (!canManageCompanySize || (!isEditing && hasExistingAnalysis) || hasPendingClientRequest || isFrozenForConsultant);

  // Sospensione automatica per inattività (20 minuti senza modifiche al form): stesso identico
  // effetto di "Sospendi compilazione" premuto a mano, ma senza che nessuno debba ricordarsene —
  // libera il blocco "in corso" per il resto del team da solo. Riparte da zero ad ogni modifica di
  // sizeInput. Attivo solo mentre si sta davvero compilando (mai in sola lettura, mai lato
  // cliente: la delega ha il proprio meccanismo, invariato).
  useEffect(() => {
    if (isClientMode || isReadOnly || !isEditing || !matchedPortfolioCompany || !onSaveCompanySizeDraft) return;
    const company = matchedPortfolioCompany;
    const timer = setTimeout(() => {
      onSaveCompanySizeDraft(company, sizeInput);
    }, 20 * 60 * 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, isReadOnly, isEditing, matchedPortfolioCompany?.id, sizeInput, onSaveCompanySizeDraft]);

  // Rete di sicurezza per chi chiude la scheda o il browser senza sospendere manualmente: un
  // fetch/XHR normale non ha alcuna garanzia di completarsi mentre la pagina si sta scaricando,
  // quindi usiamo navigator.sendBeacon (pensato apposta per questo) verso un endpoint dedicato che
  // verifica il token a mano, dato che sendBeacon non permette header personalizzati. Il token
  // viene tenuto pronto in un ref, aggiornato periodicamente, perché al momento di 'pagehide' non
  // c'è tempo di attendere una nuova richiesta di rete per ottenerlo.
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

  const sizeInputRef = useRef(sizeInput);
  useEffect(() => { sizeInputRef.current = sizeInput; }, [sizeInput]);

  useEffect(() => {
    if (isClientMode || isReadOnly || !isEditing || !matchedPortfolioCompany) return;
    const companyId = matchedPortfolioCompany.id;
    const handlePageHide = () => {
      const idToken = idTokenForBeaconRef.current;
      if (!idToken) return;
      const payload = JSON.stringify({ idToken, companyId, input: sizeInputRef.current });
      navigator.sendBeacon('/api/beacon/save-company-size-draft', new Blob([payload], { type: 'application/json' }));
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [isClientMode, isReadOnly, isEditing, matchedPortfolioCompany?.id]);

  // Una richiesta al cliente attiva (pendente o appena inviata, in attesa di ripresa) rende
  // visibile il contenuto della pagina anche quando non esiste ancora un calcolo confermato —
  // caso di una richiesta "nuovo calcolo" mai stata avviata direttamente dal consulente.
  const isPageContentVisible = isClientMode
    ? Boolean(matchedPortfolioCompany)
    : (hasExistingAnalysis || hasStartedEvaluation || hasPendingClientRequest || isFrozenForConsultant);

  const updateRelated = (id: string, patch: Partial<RelatedEnterpriseInput>) => {
    setSizeInput(prev => ({
      ...prev,
      relatedEnterprises: prev.relatedEnterprises.map(r => r.id === id ? { ...r, ...patch } : r),
    }));
  };

  const [collapsedRelatedIds, setCollapsedRelatedIds] = useState<Set<string>>(new Set());

  const addRelated = (parentId: string = COMPANY_SIZE_ROOT_ID) => {
    const newRow = createEmptyRelatedEnterprise(parentId);
    setSizeInput(prev => ({ ...prev, relatedEnterprises: [...prev.relatedEnterprises, newRow] }));
    // Comprimi le schede già esistenti, lasciando visibile solo quella appena aggiunta.
    setCollapsedRelatedIds(prev => {
      const next = new Set(prev);
      for (const r of sizeInput.relatedEnterprises) next.add(r.id);
      return next;
    });
  };

  const toggleRelatedCollapsed = (id: string) => {
    setCollapsedRelatedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const removeRelated = (id: string) => {
    setSizeInput(prev => {
      const toRemove = new Set([id, ...getDescendantIds(prev.relatedEnterprises, id)]);
      return {
        ...prev,
        relatedEnterprises: prev.relatedEnterprises.filter(r => !toRemove.has(r.id)),
        peerLinks: (prev.peerLinks || []).filter(l => !toRemove.has(l.fromId) && !toRemove.has(l.toId)),
      };
    });
  };

  const addPeerLink = () => {
    setSizeInput(prev => {
      const available = prev.relatedEnterprises;
      if (available.length < 2) return prev;
      const first = available[0];
      const second = available.find(o => o.parentId === first.parentId && o.id !== first.id) || available[1];
      return { ...prev, peerLinks: [...(prev.peerLinks || []), createEmptyPeerLink(first.id, second.id)] };
    });
  };

  const updatePeerLink = (id: string, patch: Partial<CompanySizePeerLink>) => {
    setSizeInput(prev => ({
      ...prev,
      peerLinks: (prev.peerLinks || []).map(l => l.id === id ? { ...l, ...patch } : l),
    }));
  };

  const removePeerLink = (id: string) => {
    setSizeInput(prev => ({ ...prev, peerLinks: (prev.peerLinks || []).filter(l => l.id !== id) }));
  };

  const thresholdRows: { key: 'micro' | 'piccola' | 'media'; label: string }[] = [
    { key: 'micro', label: 'Microimpresa' },
    { key: 'piccola', label: 'Piccola Impresa' },
    { key: 'media', label: 'Media Impresa' },
  ];

  const numberInputClass = 'w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition font-mono text-right disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed';

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* 1. Ricerca CF / P.IVA & Portfolio Integration — non mostrata al cliente: la sua azienda è
          già determinata dalla richiesta di compilazione pendente, senza possibilità di cercarne
          altre o avviare calcoli indipendenti. */}
      {!isClientMode && (
        <CompanySizeVatLookup
          currentEntity={currentEntity}
          activeInput={sizeInput}
          activeResult={result}
          companies={companies}
          users={users}
          currentUser={currentUser}
          isEditing={isEditing}
          onUnlockEditing={() => {
            if (!canManageCompanySize) return;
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
              <Ruler className="w-5 h-5" />
            </span>
            <h3 className="text-base font-serif font-bold text-[#12202F]">
              Calcolo Dimensione d'Impresa — {matchedPortfolioCompany.companyName}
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

      {isPageContentVisible && (
        <>
          {hasSubmittedClientRequest && !isClientMode && (
            <div className="rounded-xl border border-[#B7C6E6] bg-[#EEF2FB] px-4 py-2.5 flex items-center gap-2 text-xs text-[#1F3A5F]">
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>
                <strong>{matchedPortfolioCompany?.companySizeRequest?.clientEmail}</strong> ha inviato una bozza di compilazione
                {matchedPortfolioCompany?.companySizeRequest?.submittedAt ? ` il ${new Date(matchedPortfolioCompany.companySizeRequest.submittedAt).toLocaleDateString('it-IT')}` : ''}:
                {isFrozenForConsultant ? ' premi "Riprendi compilazione" per verificarla e confermarla.' : ' verifica e correggi i dati sotto, poi conferma per renderla ufficiale.'}
              </span>
            </div>
          )}

          {/* Banner sticky: classificazione compatta + azioni. Fratello diretto delle altre
              sezioni (non annidato in "Risultato") così resta agganciato in alto per l'intera
              lunghezza della pagina durante lo scorrimento, come nel modulo Rating MCC. */}
          <div
            id="company-size-sticky-banner"
            className={`sticky top-[106px] z-30 rounded-xl border ${style.border} ${style.bg} shadow-lg px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}
          >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Classificazione</span>
                <div className={`text-base font-serif font-bold ${style.text} leading-tight`}>{result.categoryLabel}</div>
              </div>
              <div className="flex items-center gap-4 text-right">
                <div>
                  <div className="text-[9px] text-slate-500 uppercase font-semibold">Dipendenti</div>
                  <div className="text-xs font-mono font-bold text-[#12202F]">{result.aggregatedEmployees.toLocaleString('it-IT')}</div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 uppercase font-semibold">Fatturato</div>
                  <div className="text-xs font-mono font-bold text-[#12202F]">{formatAmount(result.aggregatedTurnover)}</div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 uppercase font-semibold">Tot. Bilancio</div>
                  <div className="text-xs font-mono font-bold text-[#12202F]">{formatAmount(result.aggregatedBalanceSheetTotal)}</div>
                </div>
              </div>
            </div>
            {hasPendingClientRequest && !isClientMode && !isFrozenForConsultant ? (
              // Il cliente possiede ancora attivamente la sessione: nulla da riprendere da qui.
              <div className="flex items-center gap-2 shrink-0">
                <span className="flex items-center gap-1.5 text-xs text-amber-800 font-semibold shrink-0">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  In attesa di compilazione da parte di {matchedPortfolioCompany?.companySizeRequest?.clientEmail}
                </span>
                <button
                  type="button"
                  onClick={() => matchedPortfolioCompany && onCancelCompanySizeRequest && onCancelCompanySizeRequest(matchedPortfolioCompany)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <XOctagon className="w-3.5 h-3.5" />
                  Annulla richiesta
                </button>
              </div>
            ) : (isClientMode ? isFrozenForClient : isFrozenForConsultant) ? (
              // Compilazione sospesa (da sé stessi, o inviata dal cliente in attesa di ripresa):
              // tutto bloccato — niente PDF, niente Conferma/Invio — finché non si riprende.
              <div className="flex items-center gap-2 shrink-0">
                <span className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold shrink-0">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  Compilazione sospesa
                  {matchedPortfolioCompany?.companySizeDraft?.savedByUserName ? ` da ${matchedPortfolioCompany.companySizeDraft.savedByUserName}` : ''}
                </span>
                {!isClientMode && hasSubmittedClientRequest && (
                  <button
                    type="button"
                    onClick={() => matchedPortfolioCompany && onCancelCompanySizeRequest && onCancelCompanySizeRequest(matchedPortfolioCompany)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                    title="Scarta la bozza inviata dal cliente e annulla la richiesta"
                  >
                    <XOctagon className="w-3.5 h-3.5" />
                    Annulla richiesta
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResume}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#1F3A5F] hover:bg-[#12202F] text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Riprendi compilazione
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#F0F2EF] border border-slate-300 text-[#12202F] text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                  title="Scarica il report PDF del calcolo Dimensione d'Impresa"
                >
                  <Download className="w-3.5 h-3.5 text-[#1F3A5F]" />
                  Crea PDF
                </button>
                {isReadOnly ? (
                  <span className="flex items-center gap-1.5 text-xs text-slate-600 shrink-0">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    {isClientMode
                      ? 'Sola lettura — il calcolo è stato inviato al consulente'
                      : 'Sola lettura — usa "Aggiorna Calcolo Dimensione" per modificarlo'}
                  </span>
                ) : (
                  <>
                    {onSaveCompanySizeDraft && matchedPortfolioCompany && (
                      <button
                        type="button"
                        onClick={handleSuspend}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#F0F2EF] border border-slate-300 text-[#12202F] text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                        title="Congela lo stato corrente e blocca il calcolo in sola lettura, per riprendere più tardi"
                      >
                        <Lock className="w-3.5 h-3.5 text-[#1F3A5F]" />
                        Sospendi compilazione
                      </button>
                    )}
                    {hasSubmittedClientRequest && !isClientMode && (
                      <button
                        type="button"
                        onClick={() => matchedPortfolioCompany && onCancelCompanySizeRequest && onCancelCompanySizeRequest(matchedPortfolioCompany)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                        title="Scarta la bozza inviata dal cliente e annulla la richiesta"
                      >
                        <XOctagon className="w-3.5 h-3.5" />
                        Annulla richiesta
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleConfirmAndConsolidate}
                      disabled={!isClientMode && !hasUnsavedChanges && Boolean(lastSavedHashRef.current)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                    >
                      {isClientMode ? <Send className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                      {isClientMode ? 'Conferma e Invia al Consulente' : (hasSubmittedClientRequest ? 'Conferma e Consolida' : 'Conferma e Salva in Portfolio')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Dati impresa richiedente */}
          <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D6DCD4] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#1F3A5F]" />
              <h3 className="text-sm font-bold text-[#12202F]">Impresa Richiedente</h3>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-slate-600">Ragione Sociale</label>
                <input
                  type="text"
                  value={sizeInput.companyName}
                  disabled={isReadOnly}
                  onChange={e => setSizeInput(prev => ({ ...prev, companyName: e.target.value }))}
                  placeholder="es. Rossi S.r.l."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-slate-400" /> Dipendenti (ULA)
                  <span title="Unità Lavorative Annue -  il numero medio di lavoratori equivalenti a tempo pieno occupati in un'azienda durante un anno." className="inline-flex cursor-help">
                    <HelpCircle className="w-3 h-3 text-slate-400" />
                  </span>
                </label>
                <FormattedNumberInput
                  value={sizeInput.ownEmployees}
                  disabled={isReadOnly}
                  onChange={val => setSizeInput(prev => ({ ...prev, ownEmployees: val ?? 0 }))}
                  className={numberInputClass}
                />
              </div>
              {mccPrefill && (
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleSyncFromMcc}
                    disabled={isReadOnly}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1F3A5F] hover:text-[#12202F] disabled:text-slate-400 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Aggiorna Fatturato e Totale Bilancio dal Calcolo Rating MCC (esercizio {mccPrefill.year})
                  </button>
                </div>
              )}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-slate-400" /> Fatturato Annuo
                </label>
                <FormattedNumberInput
                  value={sizeInput.ownTurnover}
                  disabled={isReadOnly}
                  onChange={val => setSizeInput(prev => ({ ...prev, ownTurnover: val ?? 0 }))}
                  className={numberInputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                  <Landmark className="w-3.5 h-3.5 text-slate-400" /> Totale di Bilancio Annuo
                </label>
                <FormattedNumberInput
                  value={sizeInput.ownBalanceSheetTotal}
                  disabled={isReadOnly}
                  onChange={val => setSizeInput(prev => ({ ...prev, ownBalanceSheetTotal: val ?? 0 }))}
                  className={numberInputClass}
                />
              </div>
            </div>
          </div>

          {/* Imprese associate/collegate */}
          <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D6DCD4] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#B8862E]" />
                <h3 className="text-sm font-bold text-[#12202F]">Imprese Associate / Collegate</h3>
              </div>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => addRelated(COMPANY_SIZE_ROOT_ID)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1F3A5F] hover:bg-[#12202F] text-white text-[11px] font-bold transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Aggiungi impresa
                </button>
              )}
            </div>

            {sizeInput.relatedEnterprises.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Nessuna impresa associata o collegata.
              </div>
            ) : (
              <div className="divide-y divide-[#D6DCD4]">
                {sizeInput.relatedEnterprises.map((rel) => {
                  const descendantIds = getDescendantIds(sizeInput.relatedEnterprises, rel.id);
                  const parentOptions = sizeInput.relatedEnterprises.filter(o => o.id !== rel.id && !descendantIds.has(o.id));
                  const isCollapsed = collapsedRelatedIds.has(rel.id);
                  const displayName = rel.name?.trim() || 'Nuova Impresa';
                  return (
                    <div key={rel.id} className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#12202F]">{displayName}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => toggleRelatedCollapsed(rel.id)}
                            className="p-1 rounded text-slate-400 hover:text-[#1F3A5F] hover:bg-[#1F3A5F]/10 transition cursor-pointer"
                            title={isCollapsed ? 'Espandi' : 'Riduci'}
                          >
                            {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                          </button>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => removeRelated(rel.id)}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Rimuovi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {!isCollapsed && (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div className="lg:col-span-1 space-y-1">
                              <label className="text-[11px] font-semibold text-slate-600">Ragione Sociale</label>
                              <input
                                type="text"
                                value={rel.name}
                                disabled={isReadOnly}
                                onChange={e => updateRelated(rel.id, { name: e.target.value })}
                                placeholder="es. Bianchi S.r.l."
                                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-slate-600">Tipo di Relazione</label>
                              <select
                                value={rel.relationType}
                                disabled={isReadOnly}
                                onChange={e => {
                                  const newType = e.target.value as DeclaredRelationType;
                                  const patch: Partial<RelatedEnterpriseInput> = { relationType: newType };
                                  if (newType === 'associata') {
                                    patch.participationPercent = Math.min(50, Math.max(25, rel.participationPercent || 25));
                                  } else if (newType === 'nonAssociata') {
                                    patch.participationPercent = Math.min(24.99, Math.max(0, rel.participationPercent || 20));
                                  }
                                  updateRelated(rel.id, patch);
                                }}
                                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition cursor-pointer bg-white disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                              >
                                <option value="collegata">Collegata (controllo, es. &gt;50%)</option>
                                <option value="associata">Associata (25%-50%)</option>
                                <option value="nonAssociata">Non associata (&lt;25%, minoranza)</option>
                              </select>
                            </div>
                            {rel.relationType === 'associata' && (
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-600">Quota di Partecipazione (%) — tra 25% e 50%</label>
                                <input
                                  type="number"
                                  min={25}
                                  max={50}
                                  value={rel.participationPercent}
                                  disabled={isReadOnly}
                                  onChange={e => updateRelated(rel.id, { participationPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
                                  onBlur={() => updateRelated(rel.id, { participationPercent: Math.min(50, Math.max(25, rel.participationPercent || 0)) })}
                                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition font-mono text-right disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                                />
                              </div>
                            )}
                            {rel.relationType === 'nonAssociata' && (
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-600">Quota di Partecipazione (%) — inferiore al 25%</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={24.99}
                                  value={rel.participationPercent}
                                  disabled={isReadOnly}
                                  onChange={e => updateRelated(rel.id, { participationPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
                                  onBlur={() => updateRelated(rel.id, { participationPercent: Math.min(24.99, Math.max(0, rel.participationPercent || 0)) })}
                                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition font-mono text-right disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                                />
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-slate-600">Collegata/Associata di</label>
                              <select
                                value={rel.parentId}
                                disabled={isReadOnly}
                                onChange={e => updateRelated(rel.id, { parentId: e.target.value })}
                                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition cursor-pointer bg-white disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                              >
                                <option value={COMPANY_SIZE_ROOT_ID}>Impresa richiedente</option>
                                {parentOptions.map(o => (
                                  <option key={o.id} value={o.id}>{o.name?.trim() || 'Impresa senza nome'}</option>
                                ))}
                              </select>
                            </div>
                            <div className="flex items-end pb-2">
                              <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(rel.isExemptEntity)}
                                  disabled={isReadOnly}
                                  onChange={e => updateRelated(rel.id, { isExemptEntity: e.target.checked })}
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-[#1F3A5F] focus:ring-[#1F3A5F]/30 disabled:cursor-not-allowed"
                                />
                                Azienda pubblica o istituzionale (esente Art. 3 §2)
                              </label>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                                <Users className="w-3 h-3 text-slate-400" /> Dipendenti (ULA)
                                <span title="Unità Lavorative Annue -  il numero medio di lavoratori equivalenti a tempo pieno occupati in un'azienda durante un anno." className="inline-flex cursor-help">
                                  <HelpCircle className="w-3 h-3 text-slate-400" />
                                </span>
                              </label>
                              <FormattedNumberInput
                                value={rel.employees}
                                disabled={isReadOnly}
                                onChange={val => updateRelated(rel.id, { employees: val ?? 0 })}
                                className={numberInputClass}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                                <TrendingUp className="w-3 h-3 text-slate-400" /> Fatturato Annuo
                              </label>
                              <FormattedNumberInput
                                value={rel.turnover}
                                disabled={isReadOnly}
                                onChange={val => updateRelated(rel.id, { turnover: val ?? 0 })}
                                className={numberInputClass}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                                <Landmark className="w-3 h-3 text-slate-400" /> Totale Bilancio
                              </label>
                              <FormattedNumberInput
                                value={rel.balanceSheetTotal}
                                disabled={isReadOnly}
                                onChange={val => updateRelated(rel.id, { balanceSheetTotal: val ?? 0 })}
                                className={numberInputClass}
                              />
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Legami tra le imprese collegate/associate (soci di minoranza collegati fra loro) */}
          {sizeInput.relatedEnterprises.length > 1 && (
            <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-[#D6DCD4] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#B8862E]" />
                  <h3 className="text-sm font-bold text-[#12202F]">Legami tra le Imprese Collegate/Associate</h3>
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={addPeerLink}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1F3A5F] hover:bg-[#12202F] text-white text-[11px] font-bold transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Aggiungi legame
                  </button>
                )}
              </div>
              {(sizeInput.peerLinks || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Nessun legame definito. Se le imprese associate/collegate sono indipendenti fra loro, lascia vuoto.
                </div>
              ) : (
                <div className="p-4 space-y-2">
                  {(sizeInput.peerLinks || []).map(link => (
                    <div key={link.id} className="flex flex-wrap items-center gap-2">
                      <select
                        value={link.fromId}
                        disabled={isReadOnly}
                        onChange={e => updatePeerLink(link.id, { fromId: e.target.value })}
                        className="flex-1 min-w-[10rem] px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition cursor-pointer bg-white disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                      >
                        {sizeInput.relatedEnterprises.map(o => (
                          <option key={o.id} value={o.id}>{o.name?.trim() || 'Impresa senza nome'}</option>
                        ))}
                      </select>
                      <span className="text-[11px] font-bold text-slate-400 uppercase shrink-0">collegata con</span>
                      <select
                        value={link.toId}
                        disabled={isReadOnly}
                        onChange={e => updatePeerLink(link.id, { toId: e.target.value })}
                        className="flex-1 min-w-[10rem] px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition cursor-pointer bg-white disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                      >
                        {sizeInput.relatedEnterprises.filter(o => o.id !== link.fromId).map(o => (
                          <option key={o.id} value={o.id}>{o.name?.trim() || 'Impresa senza nome'}</option>
                        ))}
                      </select>
                      <div className="relative w-24 shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={link.percent}
                          disabled={isReadOnly}
                          onChange={e => updatePeerLink(link.id, { percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
                          className="w-full pl-3 pr-6 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition font-mono text-right disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none">%</span>
                      </div>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => removePeerLink(link.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                          title="Rimuovi legame"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Diagramma della rete di partecipazioni */}
          {sizeInput.relatedEnterprises.length > 0 && (
            <CompanySizeDiagram result={result} peerLinks={sizeInput.peerLinks || []} />
          )}

          {/* Risultato */}
          <div className={`rounded-xl border ${style.border} shadow-2xs overflow-hidden`}>
            <div className={`p-4 sm:p-5 ${style.bg} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Classificazione Risultante</span>
                <div className={`text-2xl font-serif font-bold ${style.text} mt-0.5`}>{result.categoryLabel}</div>
              </div>
              <div className="grid grid-cols-3 gap-4 text-right">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Dipendenti</div>
                  <div className="text-sm font-mono font-bold text-[#12202F]">{result.aggregatedEmployees.toLocaleString('it-IT')}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Fatturato</div>
                  <div className="text-sm font-mono font-bold text-[#12202F]">{formatAmount(result.aggregatedTurnover)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Tot. Bilancio</div>
                  <div className="text-sm font-mono font-bold text-[#12202F]">{formatAmount(result.aggregatedBalanceSheetTotal)}</div>
                </div>
              </div>
            </div>

            {/* Verifica soglie */}
            <div className="p-4 sm:p-5 bg-white border-t border-[#D6DCD4]">
              <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">Verifica Soglie</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F0F2EF] text-slate-600 text-[11px] uppercase tracking-wider">
                      <th className="py-2 px-3 text-left font-bold border-b border-[#D6DCD4]">Categoria</th>
                      <th className="py-2 px-3 text-center font-bold border-b border-[#D6DCD4]">Dipendenti &lt;</th>
                      <th className="py-2 px-3 text-center font-bold border-b border-[#D6DCD4]">Fatturato ≤</th>
                      <th className="py-2 px-3 text-center font-bold border-b border-[#D6DCD4]">o Bilancio ≤</th>
                      <th className="py-2 px-3 text-center font-bold border-b border-[#D6DCD4]">Esito</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D6DCD4]">
                    {thresholdRows.map(row => {
                      const t = COMPANY_SIZE_THRESHOLDS[row.key];
                      const ok = result.employeesThresholdOk[row.key] && result.financialThresholdOk[row.key];
                      return (
                        <tr key={row.key} className={result.category === row.key ? 'bg-[#F0F2EF]/70 font-semibold' : ''}>
                          <td className="py-2 px-3">{row.label}</td>
                          <td className="py-2 px-3 text-center font-mono">{t.employees}</td>
                          <td className="py-2 px-3 text-center font-mono">{formatAmount(t.turnover)}</td>
                          <td className="py-2 px-3 text-center font-mono">{formatAmount(t.balanceSheetTotal)}</td>
                          <td className="py-2 px-3 text-center">
                            {ok ? (
                              <CheckCircle2 className="w-4 h-4 text-[#3C6E47] inline" />
                            ) : (
                              <XCircle className="w-4 h-4 text-slate-300 inline" />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Dettaglio aggregazione */}
            {result.breakdown.length > 1 && (
              <div className="p-4 sm:p-5 bg-white border-t border-[#D6DCD4]">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">Dettaglio Aggregazione</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#F0F2EF] text-slate-600 text-[11px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left font-bold border-b border-[#D6DCD4]">Impresa</th>
                        <th className="py-2 px-3 text-left font-bold border-b border-[#D6DCD4]">Percorso</th>
                        <th className="py-2 px-3 text-center font-bold border-b border-[#D6DCD4]">Relazione</th>
                        <th className="py-2 px-3 text-center font-bold border-b border-[#D6DCD4]">Quota</th>
                        <th className="py-2 px-3 text-right font-bold border-b border-[#D6DCD4]">Dipendenti Contribuiti</th>
                        <th className="py-2 px-3 text-right font-bold border-b border-[#D6DCD4]">Fatturato Contribuito</th>
                        <th className="py-2 px-3 text-right font-bold border-b border-[#D6DCD4]">Bilancio Contribuito</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D6DCD4]">
                      {result.breakdown.map((row) => (
                        <tr key={row.id}>
                          <td className="py-2 px-3 font-semibold">{row.source}</td>
                          <td className="py-2 px-3 text-slate-500 text-[11px]">{row.includedVia}</td>
                          <td className="py-2 px-3 text-center capitalize">{row.relationType}</td>
                          <td className="py-2 px-3 text-center font-mono">{Math.round(row.weight * 10000) / 100}%</td>
                          <td className="py-2 px-3 text-right font-mono">{row.weightedEmployees.toLocaleString('it-IT', { maximumFractionDigits: 2 })}</td>
                          <td className="py-2 px-3 text-right font-mono">{formatAmount(row.weightedTurnover)}</td>
                          <td className="py-2 px-3 text-right font-mono">{formatAmount(row.weightedBalanceSheetTotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Imprese escluse dal calcolo (trasparenza sulle esclusioni normative) */}
            {result.excluded.length > 0 && (
              <div className="p-4 sm:p-5 bg-amber-50/60 border-t border-[#D6DCD4]">
                <h4 className="text-xs font-bold text-amber-800 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Escluse dal Calcolo
                </h4>
                <ul className="space-y-1.5">
                  {result.excluded.map((row, idx) => (
                    <li key={idx} className="text-xs text-amber-900">
                      <strong>{row.source}:</strong> <span className="text-amber-800">{row.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Disclaimer */}
          <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-3 text-slate-500 text-[10px] leading-relaxed shadow-2xs">
            <p className="italic">
              Il presente calcolo applica i criteri della Raccomandazione 2003/361/CE della Commissione Europea relativa alla definizione di micro, piccole e medie imprese, sulla base dei dati inseriti dall&apos;utente. Ha finalità esclusivamente informative e di supporto decisionale; <strong>NON costituisce un documento ufficiale né una certificazione avente valore legale</strong>, e <strong>NON sostituisce le verifiche e le istruttorie formali di competenza dell&apos;Ente Istruttore o dell&apos;Amministrazione Concedente</strong>. La corretta individuazione delle imprese associate/collegate (incluse le relazioni indirette e tramite persone fisiche) richiede un&apos;analisi puntuale della compagine societaria e dei patti parasociali, che resta responsabilità del compilatore.
            </p>
          </div>
        </>
      )}
    </div>
  );
};
