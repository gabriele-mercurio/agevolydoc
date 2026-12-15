import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Download, Save, ArrowLeft, CheckCircle2, AlertTriangle, Lock, ChevronDown, ChevronUp, Plus, Trash2, FileText, Leaf, Send } from 'lucide-react';
import {
  AppUser,
  ManagedCompany,
  EnterpriseEntity,
  DnshAssessmentInput,
  DnshCespiteId,
  DnshCespiteStatus,
  DnshDocumentChecklistRow,
  DnshInvestmentItem,
  SavedDnshAssessment,
  DnshClientRequest,
  CreditOperationType,
  PdfBrandingData,
} from '../../types';
import { DNSH_MODULES, DNSH_CESPITE_LABELS } from '../../data/dnshSchema';
import { DNSH_DISCLAIMER_TEXT } from '../../data/dnshDisclaimer';
import { evaluateDnshAssessment, countDnshOutcomes, computeObjectiveSummary, DnshOutcomeCounts } from '../../utils/dnshCalculations';
import { getDnshAssessmentsList } from '../../utils/dnshAssessments';
import { setDnshAssessmentLock } from '../../firebase';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { buildOperationLock, isLockHeldByOther } from '../../utils/operationLocks';
import { useCreditCosts } from '../../utils/creditsManager';
import { generateDnshPdfReport, generateDnshInvestmentReportPdf } from '../../utils/dnshPdfGenerator';
import { DnshVatLookup } from './DnshVatLookup';
import type { DnshRequestRecipient } from './RequestDnshClientModal';
import { DnshQuestionTree } from './DnshQuestionTree';
import { DnshDocumentsModal } from './DnshDocumentsModal';
import { VerticalOutcomeList, ObjectiveSummaryList, getInvestmentStatusDisplay } from './dnshReportShared';

interface DnshModuleProps {
  currentUser: AppUser;
  users: AppUser[];
  companies: ManagedCompany[];
  currentEntity?: EnterpriseEntity;
  onSwitchCompany?: (entity: EnterpriseEntity) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onSaveDnshAssessmentToPortfolio: (company: ManagedCompany, assessment: SavedDnshAssessment) => void;
  onDeleteDnshAssessmentFromPortfolio: (company: ManagedCompany, assessment: SavedDnshAssessment) => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  onRequestDnshCompilation: (company: ManagedCompany, recipient: DnshRequestRecipient, projectName: string) => Promise<boolean>;
  onCancelDnshClientRequest: (company: ManagedCompany, assessmentId: string) => void;
  onClientSubmitDnshAssessment: (company: ManagedCompany, assessmentId: string, draftInput: DnshAssessmentInput) => void;
  pdfBranding?: PdfBrandingData;
}

const EMPTY_INPUT: DnshAssessmentInput = { investments: [], moduleAnswers: {} };
const ALL_CESPITI: DnshCespiteId[] = ['A', 'B', 'C', 'D', 'E'];

const makeInvestmentId = () => 'inv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Barra con i 4 conteggi colorati (conforme / con prescrizione / verifica tecnica / non conforme),
// usata sia a livello di intero progetto sia a livello di singolo investimento (size="sm").
const OutcomeIndicatorBar: React.FC<{ counts: DnshOutcomeCounts; size?: 'sm' | 'md' }> = ({ counts, size = 'md' }) => {
  const total = counts.conforme + counts.conforme_con_prescrizione + counts.verifica_tecnica_necessaria + counts.potenzialmente_non_conforme;
  const items: { key: keyof DnshOutcomeCounts; label: string; dot: string; text: string }[] = [
    { key: 'conforme', label: 'Conforme', dot: 'bg-emerald-500', text: 'text-emerald-800' },
    { key: 'conforme_con_prescrizione', label: 'Con prescrizione', dot: 'bg-amber-500', text: 'text-amber-800' },
    { key: 'verifica_tecnica_necessaria', label: 'Verifica tecnica', dot: 'bg-orange-500', text: 'text-orange-800' },
    { key: 'potenzialmente_non_conforme', label: 'Non conforme', dot: 'bg-rose-500', text: 'text-rose-800' },
  ];
  const textSize = size === 'sm' ? 'text-[10px]' : 'text-xs';
  if (total === 0) {
    return <p className={`${textSize} text-slate-400 italic`}>Nessun documento ancora generato — rispondi alle domande qui sotto.</p>;
  }
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${textSize}`}>
      {items.map(item => (
        <span key={item.key} className={`inline-flex items-center gap-1 font-bold ${item.text}`}>
          <span className={`w-2 h-2 rounded-full ${item.dot}`} />
          {counts[item.key]} {item.label}
        </span>
      ))}
    </div>
  );
};

export const DnshModule: React.FC<DnshModuleProps> = ({
  currentUser,
  users,
  companies,
  currentEntity,
  onSwitchCompany,
  onAddCompanyToPortfolio,
  onSaveDnshAssessmentToPortfolio,
  onDeleteDnshAssessmentFromPortfolio,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
  onRequestDnshCompilation,
  onCancelDnshClientRequest,
  onClientSubmitDnshAssessment,
  pdfBranding,
}) => {
  const { getBadge } = useCreditCosts();
  const isClientMode = currentUser.role === 'client';

  // Permessi granulari del collaboratore (admin/consulente: sempre tutto concesso; cliente:
  // sempre negato, il flusso di compilazione delegata è gestito a parte in base allo stato della
  // richiesta). Stessa forma di canCreateSimestSimulation/canEditSimestSimulation: creare e
  // modificare sono due permessi distinti, mentre l'eliminazione resta sempre riservata a
  // consulente/admin (mai configurabile), per coerenza con SIMEST.
  const permissions = getCollaboratorPermissions(currentUser);
  const canCreateDnshAssessment = permissions.canCreateDnshChecklist;
  const canEditDnshAssessment = permissions.canEditDnshChecklist;
  const canDeleteDnshAssessment = currentUser.role === 'consulente' || currentUser.role === 'admin';
  const canRequestDnshFromClient = permissions.canRequestDnshFromClient;

  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(currentEntity || null);
  const [evaluationMode, setEvaluationMode] = useState<'none' | 'new' | 'view' | 'edit' | 'review'>('none');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);
  const [input, setInput] = useState<DnshAssessmentInput>(EMPTY_INPUT);
  const [assessmentName, setAssessmentName] = useState('');
  const [activeCreditOp, setActiveCreditOp] = useState<{ op: CreditOperationType; vat: string; companyName?: string } | null>(null);
  const [lockConflictMessage, setLockConflictMessage] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedDnshAssessment | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  // Chiave = investmentId (non più cespiteId: più investimenti della stessa categoria hanno ciascuno
  // la propria card collassabile, dato che il modulo viene rivalutato una volta per investimento).
  const [collapsedModules, setCollapsedModules] = useState<Set<string>>(new Set());
  // Investimento per cui è aperta la finestra "Documenti" (elenco piatto raccolti/mancanti), null = chiusa.
  const [documentsModalInvestmentId, setDocumentsModalInvestmentId] = useState<string | null>(null);

  const toggleModuleCollapsed = (investmentId: string) => {
    setCollapsedModules(prev => {
      const next = new Set(prev);
      if (next.has(investmentId)) next.delete(investmentId); else next.add(investmentId);
      return next;
    });
  };

  const matchedPortfolioCompany = useMemo(() => {
    const vat = (detectedCompany?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!vat) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === vat || aVat === vat;
    }) || null;
  }, [companies, detectedCompany?.vatNumber]);

  // Modalità cliente: l'azienda non si ricava da una ricerca P.IVA (DnshVatLookup non è
  // renderizzato per il cliente), ma dalla richiesta di compilazione a lui indirizzata — cercata
  // su TUTTE le aziende visibili (ne basta una, resa visibile dall'ACL quando la richiesta è
  // stata creata). A differenza di MCC/Calcolo Dimensione, qui la richiesta è per singolo
  // progetto: se il cliente ne ha più di una nel tempo, si privilegia quella ancora attiva
  // (pending, poi submitted), altrimenti la più recente già confermata (accesso permanente in
  // sola lettura al proprio ultimo progetto consegnato).
  const clientActiveRequestEntry = useMemo(() => {
    if (!isClientMode) return null;
    for (const c of companies) {
      const entries = Object.entries(c.dnshAssessmentRequests || {}) as [string, DnshClientRequest][];
      const own = entries.filter(([, r]) => r?.clientUserId === currentUser.id);
      if (own.length === 0) continue;
      const pending = own.find(([, r]) => r.status === 'pending');
      const submitted = own.find(([, r]) => r.status === 'submitted');
      const chosen = pending || submitted || [...own].sort((a, b) => new Date(b[1].createdAt).getTime() - new Date(a[1].createdAt).getTime())[0];
      return { company: c, assessmentId: chosen[0], request: chosen[1] };
    }
    return null;
  }, [isClientMode, companies, currentUser.id]);

  const clientCompanyId = clientActiveRequestEntry?.company.id;
  const clientAssessmentId = clientActiveRequestEntry?.assessmentId;

  // Risolve l'azienda rilevata per il cliente: una volta impostata, la normale matchedPortfolioCompany
  // (basata su P.IVA, già calcolata sopra) la ritrova da sé dentro `companies`.
  useEffect(() => {
    if (!isClientMode || !clientActiveRequestEntry) return;
    const company = clientActiveRequestEntry.company;
    const entity: EnterpriseEntity = company.applicant || {
      id: company.id,
      companyName: company.companyName,
      vatNumber: company.vatNumber,
      atecoCode: company.atecoCode || '',
      city: company.city || '',
      relationship: 'richiedente',
      isMainApplicant: true,
    };
    setDetectedCompany(entity);
    if (onSwitchCompany) onSwitchCompany(entity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, clientCompanyId]);

  // Finché la richiesta è pendente, il cliente sta ancora attivamente compilando: i dati di
  // partenza vengono da una propria bozza sospesa (se già salvata) oppure da un foglio vuoto.
  useEffect(() => {
    if (!isClientMode || !clientActiveRequestEntry) return;
    const { company, assessmentId, request } = clientActiveRequestEntry;
    if (request.status !== 'pending') return;
    setInput(company.dnshAssessmentDrafts?.[assessmentId]?.input || EMPTY_INPUT);
    setAssessmentName(request.projectName);
    setSelectedAssessmentId(assessmentId);
    setEvaluationMode('edit');
    setCollapsedModules(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, clientCompanyId, clientAssessmentId, clientActiveRequestEntry?.request.status]);

  // Una volta inviata (bozza in attesa di verifica) o già confermata, il cliente deve sempre
  // vedere l'ULTIMA versione in sola lettura, comprese eventuali revisioni successive del
  // consulente — senza bisogno di ricaricare la pagina.
  useEffect(() => {
    if (!isClientMode || !clientActiveRequestEntry) return;
    const { company, assessmentId, request } = clientActiveRequestEntry;
    if (request.status === 'pending') return;
    if (request.status === 'submitted') {
      const draft = company.dnshAssessmentDrafts?.[assessmentId];
      if (draft) setInput(draft.input);
      setAssessmentName(request.projectName);
      setSelectedAssessmentId(assessmentId);
      setEvaluationMode('view');
      return;
    }
    const saved = company.dnshAssessments?.[assessmentId];
    if (saved) {
      setInput(saved.input);
      setAssessmentName(saved.name || request.projectName);
      setSelectedAssessmentId(assessmentId);
      setEvaluationMode('view');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClientMode, clientCompanyId, clientAssessmentId, clientActiveRequestEntry?.request.status, clientActiveRequestEntry?.company.dnshAssessmentDrafts, clientActiveRequestEntry?.company.dnshAssessments]);

  const result = useMemo(() => evaluateDnshAssessment(input), [input]);
  const projectOutcomeCounts = useMemo(() => countDnshOutcomes(result.documentChecklist), [result.documentChecklist]);
  const projectObjectiveSummary = useMemo(() => computeObjectiveSummary(result.documentChecklist), [result.documentChecklist]);
  // Solo gli investimenti con una categoria A-E selezionata generano un modulo (categoria non ancora
  // scelta o 'altro' non hanno domande né checklist).
  const evaluableInvestments = useMemo(
    () => input.investments.filter((inv): inv is DnshInvestmentItem & { cespiteId: DnshCespiteId } => inv.cespiteId !== '' && inv.cespiteId !== 'altro'),
    [input.investments]
  );
  const otherInvestmentsCount = input.investments.filter(inv => inv.cespiteId === 'altro').length;

  // Rilascia il blocco per l'assessment attivo (se ce n'è uno) e rimborsa un'operazione a credito
  // pagata e non ancora salvata. Usata in ogni via d'uscita: cambio azienda, annulla, unmount.
  const releaseActiveLockAndRefund = (reason: string) => {
    if (!isClientMode && matchedPortfolioCompany && selectedAssessmentId && (evaluationMode === 'edit' || evaluationMode === 'review')) {
      setDnshAssessmentLock(matchedPortfolioCompany.id, selectedAssessmentId, null).catch(() => {});
    }
    if (activeCreditOp && onRefundCreditOperation) {
      onRefundCreditOperation(activeCreditOp.op, reason, {
        companyVat: activeCreditOp.vat,
        companyName: activeCreditOp.companyName,
        operation: activeCreditOp.op,
      });
      setActiveCreditOp(null);
    }
  };

  // Safety net: se la pagina viene abbandonata prima del salvataggio, rilascia blocco e rimborsa.
  const releaseRef = useRef(releaseActiveLockAndRefund);
  releaseRef.current = releaseActiveLockAndRefund;
  useEffect(() => {
    return () => releaseRef.current('Ripristino crediti: pagina abbandonata prima del completamento della valutazione DNSH');
  }, []);

  const handleApplyCompany = (entity: EnterpriseEntity) => {
    if (detectedCompany?.vatNumber !== entity.vatNumber) {
      releaseActiveLockAndRefund('Ripristino crediti: cambio azienda prima del completamento della valutazione DNSH');
      setEvaluationMode('none');
      setSelectedAssessmentId(null);
      setInput(EMPTY_INPUT);
      setAssessmentName('');
    }
    setDetectedCompany(entity);
    if (onSwitchCompany) onSwitchCompany(entity);
  };

  const handleStartNewEvaluation = () => {
    if (!matchedPortfolioCompany || !detectedCompany || !canCreateDnshAssessment) return;
    releaseActiveLockAndRefund('Ripristino crediti: nuova valutazione avviata prima del completamento della precedente');

    if (onCheckCreditAvailability && !onCheckCreditAvailability('nuovo_calcolo_dnsh')) return;
    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('nuovo_calcolo_dnsh', {
        companyName: detectedCompany.companyName,
        companyVat: detectedCompany.vatNumber,
        notes: 'Nuova valutazione DNSH',
      });
      if (!allowed) return;
      setActiveCreditOp({ op: 'nuovo_calcolo_dnsh', vat: detectedCompany.vatNumber, companyName: detectedCompany.companyName });
    }

    setInput(EMPTY_INPUT);
    setAssessmentName('');
    setSelectedAssessmentId(null);
    setEvaluationMode('new');
    setLockConflictMessage(null);
    setCollapsedModules(new Set());
  };

  const handleViewAssessment = (assessment: SavedDnshAssessment) => {
    releaseActiveLockAndRefund('Ripristino crediti: cambio valutazione visualizzata prima del salvataggio');
    setInput(assessment.input);
    setAssessmentName(assessment.name || '');
    setSelectedAssessmentId(assessment.id);
    setEvaluationMode('view');
    setLockConflictMessage(null);
    setCollapsedModules(new Set());
  };

  const handleEditAssessment = (assessment: SavedDnshAssessment) => {
    if (!matchedPortfolioCompany || !canEditDnshAssessment) return;
    const lock = matchedPortfolioCompany.dnshAssessmentLocks?.[assessment.id];
    const isStale = Boolean(lock && Date.now() - new Date(lock.startedAt).getTime() > 20 * 60 * 1000);
    if (isLockHeldByOther(lock, currentUser) && !isStale) {
      setLockConflictMessage(`Questa valutazione è in modifica da ${lock!.byUserEmail}. Riprova più tardi.`);
      setTimeout(() => setLockConflictMessage(null), 5500);
      return;
    }

    if (onCheckCreditAvailability && !onCheckCreditAvailability('aggiorna_calcolo_dnsh')) return;
    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('aggiorna_calcolo_dnsh', {
        companyName: matchedPortfolioCompany.companyName,
        companyVat: matchedPortfolioCompany.vatNumber,
        notes: 'Modifica valutazione DNSH',
      });
      if (!allowed) return;
      setActiveCreditOp({ op: 'aggiorna_calcolo_dnsh', vat: matchedPortfolioCompany.vatNumber, companyName: matchedPortfolioCompany.companyName });
    }
    setDnshAssessmentLock(matchedPortfolioCompany.id, assessment.id, buildOperationLock(currentUser)).catch(() => {});

    setInput(assessment.input);
    setAssessmentName(assessment.name || '');
    setSelectedAssessmentId(assessment.id);
    setEvaluationMode('edit');
    setLockConflictMessage(null);
    setCollapsedModules(new Set());
  };

  // Il consulente riprende una bozza inviata dal cliente per un progetto DNSH delegato: nessun
  // addebito di crediti (già pagato alla creazione della richiesta). La conferma finale (bottone
  // "Conferma e Consolida" sotto) la rende definitiva tramite handleSaveAssessment, che rileva da
  // sé la richiesta 'submitted' lato App.tsx e la porta a 'confirmed'.
  const handleReviewClientDraft = (request: DnshClientRequest) => {
    if (!matchedPortfolioCompany || !canEditDnshAssessment) return;
    releaseActiveLockAndRefund('Ripristino crediti: cambio valutazione visualizzata prima del salvataggio');
    const draft = matchedPortfolioCompany.dnshAssessmentDrafts?.[request.id];
    setInput(draft?.input || EMPTY_INPUT);
    setAssessmentName(request.projectName);
    setSelectedAssessmentId(request.id);
    setEvaluationMode('review');
    setLockConflictMessage(null);
    setCollapsedModules(new Set());
    setDnshAssessmentLock(matchedPortfolioCompany.id, request.id, buildOperationLock(currentUser)).catch(() => {});
  };

  const confirmDeleteAssessment = () => {
    if (!matchedPortfolioCompany || !deleteTarget || !canDeleteDnshAssessment) return;
    onDeleteDnshAssessmentFromPortfolio(matchedPortfolioCompany, deleteTarget);
    if (deleteTarget.id === selectedAssessmentId) {
      setDnshAssessmentLock(matchedPortfolioCompany.id, deleteTarget.id, null).catch(() => {});
      setEvaluationMode('none');
      setSelectedAssessmentId(null);
      setInput(EMPTY_INPUT);
    }
    setDeleteTarget(null);
  };

  const handleAddInvestment = () => {
    const newItem: DnshInvestmentItem = { id: makeInvestmentId(), name: '', cespiteId: '' };
    setInput(prev => ({ ...prev, investments: [...prev.investments, newItem] }));
  };

  const handleRemoveInvestment = (investmentId: string) => {
    setInput(prev => {
      const { [investmentId]: _removed, ...restAnswers } = prev.moduleAnswers;
      return {
        ...prev,
        investments: prev.investments.filter(inv => inv.id !== investmentId),
        moduleAnswers: restAnswers,
      };
    });
    setCollapsedModules(prev => {
      if (!prev.has(investmentId)) return prev;
      const next = new Set(prev);
      next.delete(investmentId);
      return next;
    });
  };

  const handleUpdateInvestmentName = (investmentId: string, name: string) => {
    setInput(prev => ({
      ...prev,
      investments: prev.investments.map(inv => (inv.id === investmentId ? { ...inv, name } : inv)),
    }));
  };

  const handleUpdateInvestmentCespite = (investmentId: string, cespiteId: DnshCespiteId | 'altro' | '') => {
    setInput(prev => ({
      ...prev,
      investments: prev.investments.map(inv => (inv.id === investmentId ? { ...inv, cespiteId } : inv)),
    }));
  };

  const handleAnswer = (investmentId: string, questionId: string, value: string) => {
    setInput(prev => ({
      ...prev,
      moduleAnswers: {
        ...prev.moduleAnswers,
        [investmentId]: { ...(prev.moduleAnswers[investmentId] || {}), [questionId]: value },
      },
    }));
  };

  const handleSaveAssessment = () => {
    if (!matchedPortfolioCompany) return;

    if (isClientMode) {
      if (!selectedAssessmentId) return;
      onClientSubmitDnshAssessment(matchedPortfolioCompany, selectedAssessmentId, input);
      setEvaluationMode('view');
      setSuccessMessage('Check list DNSH inviata al consulente per la verifica finale.');
      setTimeout(() => setSuccessMessage(null), 3500);
      return;
    }

    const now = new Date().toISOString();
    const saved: SavedDnshAssessment = {
      id: selectedAssessmentId || 'dnsh_' + Date.now(),
      name: assessmentName.trim() || undefined,
      savedAt: now,
      savedByUserId: currentUser.id,
      savedByUserName: currentUser.name,
      input,
      result,
    };
    onSaveDnshAssessmentToPortfolio(matchedPortfolioCompany, saved);
    if (evaluationMode === 'edit' || evaluationMode === 'review') {
      setDnshAssessmentLock(matchedPortfolioCompany.id, saved.id, null).catch(() => {});
    }
    setActiveCreditOp(null); // operazione consumata con successo: nessun rimborso all'uscita
    setSelectedAssessmentId(saved.id);
    setEvaluationMode('view');
    setSuccessMessage('Valutazione DNSH salvata in portfolio.');
    setTimeout(() => setSuccessMessage(null), 3500);
  };

  const handleCancel = () => {
    if (isClientMode) return; // nessun elenco a cui tornare: il cliente ha un solo progetto attivo
    releaseActiveLockAndRefund('Ripristino crediti: valutazione DNSH annullata prima del salvataggio');
    setEvaluationMode('none');
    setSelectedAssessmentId(null);
    setInput(EMPTY_INPUT);
    setAssessmentName('');
  };

  const handleDownloadPdf = () => {
    if (!detectedCompany) return;
    generateDnshPdfReport({ company: detectedCompany, input, result, assessmentName, branding: pdfBranding });
  };

  const handleDownloadInvestmentReportPdf = (investmentName: string, moduleLabel: string, status: DnshCespiteStatus, questionnaireComplete: boolean, rows: DnshDocumentChecklistRow[]) => {
    if (!detectedCompany) return;
    generateDnshInvestmentReportPdf({ company: detectedCompany, assessmentName, investmentName, moduleLabel, status, questionnaireComplete, rows, branding: pdfBranding });
  };

  const isReadOnly = evaluationMode === 'view';
  const showWizard = evaluationMode === 'new' || evaluationMode === 'edit' || evaluationMode === 'view' || evaluationMode === 'review';

  // Wrapper di difesa in profondità per le due azioni verso il cliente: il pulsante è già
  // disabilitato/nascosto in DnshVatLookup quando il permesso è negato, ma qui si blocca anche
  // l'azione stessa nel caso arrivasse comunque una chiamata (es. da uno stato React non ancora
  // aggiornato dopo una revoca del permesso).
  const handleRequestClientCompilation = (company: ManagedCompany, recipient: DnshRequestRecipient, projectName: string): Promise<boolean> => {
    if (!canRequestDnshFromClient) return Promise.resolve(false);
    return onRequestDnshCompilation(company, recipient, projectName);
  };
  const handleCancelClientRequest = (company: ManagedCompany, assessmentId: string) => {
    if (!canRequestDnshFromClient) return;
    onCancelDnshClientRequest(company, assessmentId);
  };

  return (
    <div className="space-y-4">
      {!isClientMode && (
        <DnshVatLookup
          currentEntity={currentEntity}
          companies={companies}
          currentUser={currentUser}
          users={users}
          evaluationMode={evaluationMode}
          selectedAssessmentId={selectedAssessmentId}
          onApplyCompany={handleApplyCompany}
          onAddCompanyToPortfolio={onAddCompanyToPortfolio}
          onStartNewEvaluation={handleStartNewEvaluation}
          onViewAssessment={handleViewAssessment}
          onEditAssessment={handleEditAssessment}
          onDeleteAssessment={setDeleteTarget}
          canCreateAssessment={canCreateDnshAssessment}
          canEditAssessment={canEditDnshAssessment}
          canDeleteAssessment={canDeleteDnshAssessment}
          canRequestClientCompilation={canRequestDnshFromClient}
          onRequestClientCompilation={handleRequestClientCompilation}
          onCancelClientRequest={handleCancelClientRequest}
          onReviewClientDraft={handleReviewClientDraft}
          onPerformCreditOperation={onPerformCreditOperation}
          onRefundCreditOperation={onRefundCreditOperation}
          onCheckCreditAvailability={onCheckCreditAvailability}
        />
      )}

      {isClientMode && matchedPortfolioCompany && (
        <div className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
              <Leaf className="w-5 h-5" />
            </span>
            <h3 className="text-base font-serif font-bold text-[#12202F]">
              Check List DNSH — {matchedPortfolioCompany.companyName}
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {clientActiveRequestEntry?.request.status === 'pending'
              ? `${currentUser.parentConsultantName || 'Il tuo consulente'} ti ha chiesto di compilare la check list DNSH per il progetto "${assessmentName}". Compila le domande e conferma per inviarla.`
              : clientActiveRequestEntry?.request.status === 'submitted'
                ? 'Bozza inviata: in attesa di verifica da parte del consulente. Consultabile in sola lettura.'
                : 'Check list già confermata dal consulente: consultabile in sola lettura.'}
          </p>
        </div>
      )}

      {isClientMode && !matchedPortfolioCompany && (
        <div className="p-5 text-xs text-slate-500 italic bg-white border border-[#D6DCD4] rounded-xl">
          Nessuna richiesta di compilazione DNSH al momento.
        </div>
      )}

      {lockConflictMessage && (
        <div className="p-3 bg-amber-50 border border-amber-300 text-amber-900 text-xs rounded-lg flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-amber-600" />
          <span className="font-medium">{lockConflictMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span className="font-medium">{successMessage}</span>
        </div>
      )}

      {showWizard && (
        <div className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Nome valutazione (bando/progetto)
              </label>
              <input
                type="text"
                value={assessmentName}
                disabled={isReadOnly || isClientMode}
                onChange={(e) => setAssessmentName(e.target.value)}
                placeholder="Es. Bando SI4.0 2026"
                className="w-full text-sm font-semibold px-3 py-1.5 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-[#1F3A5F]/15 focus:border-[#1F3A5F] disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>
            {!isClientMode && (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Torna all'elenco
              </button>
            )}
          </div>

          {evaluationMode === 'review' && matchedPortfolioCompany?.dnshAssessmentRequests?.[selectedAssessmentId || '']?.status === 'submitted' && (
            <div className="rounded-xl border border-[#B7C6E6] bg-[#EEF2FB] px-4 py-2.5 flex items-center gap-2 text-xs text-[#1F3A5F]">
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>
                <strong>{matchedPortfolioCompany.dnshAssessmentRequests[selectedAssessmentId || '']!.clientEmail}</strong> ha inviato una bozza di compilazione per questo progetto:
                verifica e correggi i dati sotto, poi conferma per renderla definitiva.
              </span>
            </div>
          )}

          {/* Fase 1: elenco investimenti del progetto */}
          <div>
            <h4 className="text-sm font-serif font-bold text-[#12202F] mb-2">Fase 1 — Investimenti che compongono il progetto</h4>
            <div className="space-y-2">
              {input.investments.map(investment => (
                <div key={investment.id} className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 bg-slate-50/60 border border-slate-200 rounded-lg">
                  <input
                    type="text"
                    value={investment.name}
                    disabled={isReadOnly}
                    onChange={(e) => handleUpdateInvestmentName(investment.id, e.target.value)}
                    placeholder="Nome investimento (es. Macchinario CNC linea 2)"
                    className="flex-1 text-xs font-semibold px-2.5 py-1.5 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-[#1F3A5F]/15 focus:border-[#1F3A5F] disabled:bg-white disabled:text-slate-500"
                  />
                  <select
                    value={investment.cespiteId}
                    disabled={isReadOnly}
                    onChange={(e) => handleUpdateInvestmentCespite(investment.id, e.target.value as DnshCespiteId | 'altro' | '')}
                    className="text-xs font-semibold px-2.5 py-1.5 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-[#1F3A5F]/15 focus:border-[#1F3A5F] disabled:bg-white disabled:text-slate-500 sm:w-64 shrink-0"
                  >
                    <option value="">Seleziona categoria...</option>
                    {ALL_CESPITI.map(cespiteId => (
                      <option key={cespiteId} value={cespiteId}>{cespiteId}. {DNSH_CESPITE_LABELS[cespiteId]}</option>
                    ))}
                    <option value="altro">Altro (fuori categorie A-E)</option>
                  </select>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveInvestment(investment.id)}
                      className="inline-flex items-center justify-center w-8 h-8 shrink-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                      aria-label="Rimuovi investimento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {input.investments.length === 0 && (
                <p className="text-xs text-slate-500 italic px-1">Nessun investimento inserito. Aggiungi almeno un investimento per iniziare la valutazione.</p>
              )}
            </div>
            {otherInvestmentsCount > 0 && (
              <p className="mt-2 text-[11px] text-slate-500 px-1">
                {otherInvestmentsCount} investiment{otherInvestmentsCount === 1 ? 'o' : 'i'} in categoria "Altro" — esclus{otherInvestmentsCount === 1 ? 'o' : 'i'} dal check DNSH (nessuna domanda o documento richiesto).
              </p>
            )}
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleAddInvestment}
                className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1F3A5F] hover:bg-[#1F3A5F]/5 border border-[#1F3A5F]/20 rounded-lg transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Aggiungi investimento
              </button>
            )}
          </div>

          {/* Fase 2: checklist documentale (priorità visiva) con, per ciascun investimento, il
              questionario come strumento per generarla/aggiornarla — sempre visibile e aggiornata
              dal vivo, nessuna conferma intermedia necessaria. */}
          {evaluableInvestments.length > 0 && (
            <div>
              <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
                <h4 className="text-sm font-serif font-bold text-[#12202F]">Fase 2 — Checklist di conformità DNSH</h4>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1F3A5F] hover:bg-[#12202F] text-white text-xs font-bold rounded-lg shadow-xs transition cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Crea PDF
                </button>
              </div>

              <div className="p-3.5 rounded-xl border bg-slate-50/60 border-slate-200">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Investimenti</p>
                    <div className="space-y-1">
                      {evaluableInvestments.map(investment => {
                        const cespiteResult = result.cespiti.find(c => c.investmentId === investment.id);
                        if (!cespiteResult) return null;
                        const display = getInvestmentStatusDisplay(cespiteResult.status, cespiteResult.questionnaireComplete);
                        return (
                          <div key={investment.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-100">
                            <span className="text-xs font-semibold text-slate-700 truncate">{investment.name || 'Investimento senza nome'}</span>
                            <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${display.badge}`}>{display.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Indicatori</p>
                    <VerticalOutcomeList counts={projectOutcomeCounts} />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Obiettivi DNSH</p>
                    <ObjectiveSummaryList summary={projectObjectiveSummary} />
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-3">
                {evaluableInvestments.map(investment => {
                  const module = DNSH_MODULES[investment.cespiteId];
                  const cespiteResult = result.cespiti.find(c => c.investmentId === investment.id);
                  const investmentRows = result.documentChecklist.filter(r => r.investmentId === investment.id);
                  const investmentCounts = countDnshOutcomes(investmentRows);
                  const isCollapsed = collapsedModules.has(investment.id);
                  return (
                    <div key={investment.id} className="p-3.5 bg-white border border-slate-200 rounded-xl">
                      <button
                        type="button"
                        onClick={() => toggleModuleCollapsed(investment.id)}
                        className="w-full flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="text-left min-w-0">
                          <h5 className="text-xs font-bold text-[#12202F] truncate">
                            {investment.name || 'Investimento senza nome'} <span className="text-slate-400 font-normal">— Modulo {investment.cespiteId}: {module.label} ({module.schedaRef})</span>
                          </h5>
                          <div className="mt-1">
                            <OutcomeIndicatorBar counts={investmentCounts} size="sm" />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {cespiteResult && (() => {
                            const display = getInvestmentStatusDisplay(cespiteResult.status, cespiteResult.questionnaireComplete);
                            const StatusIcon = display.Icon;
                            return (
                              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap ${display.badge}`}>
                                <StatusIcon className="w-3 h-3" />
                                {display.label}
                              </span>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDocumentsModalInvestmentId(investment.id); }}
                            className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full border border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 transition cursor-pointer whitespace-nowrap"
                          >
                            <FileText className="w-3 h-3" />
                            Report Investimento
                          </button>
                          {isCollapsed ? (
                            <ChevronDown className="w-4 h-4 text-slate-500" />
                          ) : (
                            <ChevronUp className="w-4 h-4 text-slate-500" />
                          )}
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="mt-2.5">
                          <DnshQuestionTree
                            module={module}
                            answers={input.moduleAnswers[investment.id] || {}}
                            onAnswer={(qId, val) => handleAnswer(investment.id, qId, val)}
                            checklistRows={investmentRows}
                            readOnly={isReadOnly}
                          />
                        </div>
                      )}

                      {documentsModalInvestmentId === investment.id && cespiteResult && (
                        <DnshDocumentsModal
                          investmentName={investment.name}
                          moduleLabel={`Modulo ${investment.cespiteId}: ${module.label} (${module.schedaRef})`}
                          status={cespiteResult.status}
                          questionnaireComplete={cespiteResult.questionnaireComplete}
                          rows={investmentRows}
                          onClose={() => setDocumentsModalInvestmentId(null)}
                          onDownloadPdf={() => handleDownloadInvestmentReportPdf(
                            investment.name,
                            `Modulo ${investment.cespiteId}: ${module.label} (${module.schedaRef})`,
                            cespiteResult.status,
                            cespiteResult.questionnaireComplete,
                            investmentRows
                          )}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!isReadOnly && (
            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={handleSaveAssessment}
                disabled={input.investments.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition cursor-pointer"
              >
                {isClientMode ? <Send className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                {isClientMode ? 'Conferma e Invia al Consulente' : evaluationMode === 'review' ? 'Conferma e Consolida' : 'Conferma e Salva in Portfolio'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-3 text-slate-500 text-[10px] leading-relaxed shadow-2xs">
        <p className="italic">{DNSH_DISCLAIMER_TEXT}</p>
      </div>

      {deleteTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setDeleteTarget(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
              <h3 className="text-sm font-bold text-slate-900">Eliminare questa valutazione?</h3>
            </div>
            <p className="text-xs text-slate-600">
              "{deleteTarget.name || 'Valutazione DNSH'}" verrà eliminata definitivamente. L'operazione non è reversibile.
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer">
                Annulla
              </button>
              <button type="button" onClick={confirmDeleteAssessment} className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition cursor-pointer">
                Elimina
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
