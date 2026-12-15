import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Building2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Plus,
  X,
  TrendingUp,
  History,
  Eye,
  Calendar,
  Pencil,
  ChevronDown,
  Briefcase,
  Trash2,
  Leaf,
  Send,
  Clock,
  RefreshCw,
  XOctagon,
} from 'lucide-react';
import { EnterpriseEntity, ManagedCompany, SavedDnshAssessment, AppUser, DnshClientRequest, CreditOperationType } from '../../types';
import { lookupCompanyOnly } from '../../utils/rnaFetcher';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { getDnshAssessmentsList } from '../../utils/dnshAssessments';
import { isLockHeldByOther } from '../../utils/operationLocks';
import { useCreditCosts } from '../../utils/creditsManager';
import { getProjectStatusDisplay } from './dnshReportShared';
import { RequestDnshClientModal, DnshRequestRecipient } from './RequestDnshClientModal';

interface DnshVatLookupProps {
  currentEntity?: EnterpriseEntity;
  companies: ManagedCompany[];
  currentUser: AppUser;
  users: AppUser[];
  evaluationMode: 'none' | 'new' | 'view' | 'edit' | 'review';
  selectedAssessmentId?: string | null;
  onApplyCompany: (entity: EnterpriseEntity) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onStartNewEvaluation: () => void;
  onViewAssessment: (assessment: SavedDnshAssessment) => void;
  onEditAssessment: (assessment: SavedDnshAssessment) => void;
  onDeleteAssessment: (assessment: SavedDnshAssessment) => void;
  canCreateAssessment: boolean;
  canEditAssessment: boolean;
  canDeleteAssessment: boolean;
  canRequestClientCompilation: boolean;
  onRequestClientCompilation: (company: ManagedCompany, recipient: DnshRequestRecipient, projectName: string) => Promise<boolean>;
  onCancelClientRequest: (company: ManagedCompany, requestId: string) => void;
  onReviewClientDraft: (request: DnshClientRequest) => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
}

export const DnshVatLookup: React.FC<DnshVatLookupProps> = ({
  currentEntity,
  companies,
  currentUser,
  users,
  evaluationMode,
  selectedAssessmentId,
  onApplyCompany,
  onAddCompanyToPortfolio,
  onStartNewEvaluation,
  onViewAssessment,
  onEditAssessment,
  onDeleteAssessment,
  canCreateAssessment,
  canEditAssessment,
  canDeleteAssessment,
  canRequestClientCompilation,
  onRequestClientCompilation,
  onCancelClientRequest,
  onReviewClientDraft,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
}) => {
  const { getBadge } = useCreditCosts();
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;

  const [vatInput, setVatInput] = useState(() => currentEntity?.vatNumber || '');
  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(() => currentEntity || null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isActionFeedback, setIsActionFeedback] = useState<string | null>(null);
  const lastLookedUpVatRef = useRef<string>(currentEntity?.vatNumber || '');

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
      return cVat === cleanVat || appVat === cleanVat;
    }) || null;
  }, [companies, cleanVat]);

  const isCompanyInPortfolio = Boolean(matchedPortfolioCompany);
  const dnshAssessments = useMemo(
    () => (matchedPortfolioCompany ? getDnshAssessmentsList(matchedPortfolioCompany) : []),
    [matchedPortfolioCompany]
  );
  // Richieste al cliente non ancora confermate (pending/submitted): una volta confermate, il
  // progetto compare come una normale valutazione nell'elenco sopra, quindi va escluso da qui per
  // non mostrarlo due volte.
  const clientRequests = useMemo(() => {
    if (!matchedPortfolioCompany) return [];
    return (Object.values(matchedPortfolioCompany.dnshAssessmentRequests || {}) as DnshClientRequest[])
      .filter(r => Boolean(r) && r.status !== 'confirmed')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [matchedPortfolioCompany]);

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
        relationship: 'richiedente' as const,
        isMainApplicant: true,
      };
      setDetectedCompany(baseEntity);
      setError(null);
      onApplyCompany(baseEntity);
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
            onApplyCompany(newEntity);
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
    onAddCompanyToPortfolio(companyToSave);
    setIsActionFeedback('added');
    setTimeout(() => setIsActionFeedback(null), 3000);
  };

  const sortedPortfolioCompanies = useMemo(() => {
    return [...companies].sort((a, b) => (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' }));
  }, [companies]);

  const handleSelectCompanyFromDropdown = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const chosenVat = e.target.value;
    if (!chosenVat) {
      setVatInput('');
      setDetectedCompany(null);
      lastLookedUpVatRef.current = '';
      return;
    }
    const clean = chosenVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const matched = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === clean || aVat === clean;
    });
    if (matched) {
      setVatInput(matched.vatNumber || matched.applicant?.vatNumber || chosenVat);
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
      onApplyCompany(entity);
    }
  };

  return (
    <div id="dnsh-vat-lookup-card" className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs transition-all">
      <div className="pb-4 border-b border-[#F0F2EF]">
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
            <Leaf className="w-5 h-5" />
          </span>
          <h3 className="text-base font-serif font-bold text-[#12202F]">Check List DNSH</h3>
        </div>
        <p className="text-xs text-slate-500 mt-1">
          Valutazione di ammissibilità dei cespiti di spesa (principio Do No Significant Harm) e checklist documentale personalizzata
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
              value={vatInput}
              disabled={!canAddCompanies}
              onChange={(e) => setVatInput(e.target.value)}
              placeholder={!canAddCompanies ? "Seleziona un'azienda dal portfolio" : 'Es. 06804260484 o IT...'}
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
                  onClick={() => { setVatInput(''); setDetectedCompany(null); lastLookedUpVatRef.current = ''; }}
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
          <label className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1 flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
            Aziende nel tuo portfolio ({companies.length})
          </label>
          <div className="relative">
            <select
              value={detectedCompany?.vatNumber || ''}
              onChange={handleSelectCompanyFromDropdown}
              className="w-full pl-9 pr-9 py-2 rounded-lg bg-[#F0F2EF]/40 border border-[#D6DCD4] focus:border-[#1F3A5F] focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 text-xs font-semibold text-[#12202F] outline-none transition appearance-none cursor-pointer truncate"
            >
              <option value="">
                {companies.length > 0 ? `-- Seleziona dal portfolio (${companies.length}) --` : 'Nessuna azienda in portfolio'}
              </option>
              {sortedPortfolioCompanies.map(c => {
                const vat = c.vatNumber || c.applicant?.vatNumber || '';
                return <option key={c.id} value={vat}>{c.companyName} {vat ? `(${vat})` : ''}</option>;
              })}
            </select>
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {detectedCompany && (
        <div className="mt-4 p-4 bg-[#F0F2EF]/40 border border-[#D6DCD4] rounded-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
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
                  {detectedCompany.city && <span>Sede: <strong className="text-[#12202F]">{detectedCompany.city}</strong></span>}
                </div>
              </div>
            </div>

            {!isCompanyInPortfolio && canAddCompanies && (
              <button
                type="button"
                onClick={handleAddToPortfolio}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white text-xs font-bold rounded-lg shadow-2xs transition-colors cursor-pointer shrink-0"
              >
                {isActionFeedback === 'added' ? (<><CheckCircle2 className="w-3.5 h-3.5" /> Aggiunto!</>) : (<><Plus className="w-3.5 h-3.5" /> Aggiungi azienda a portfolio</>)}
              </button>
            )}
          </div>

          {isCompanyInPortfolio && dnshAssessments.length === 0 && (
            <div className="mt-3 pt-3 border-t border-[#D6DCD4] flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 bg-white rounded-lg border border-[#D6DCD4] shadow-2xs">
              <div className="space-y-0.5 text-center sm:text-left">
                <h5 className="font-serif font-bold text-xs text-[#12202F] flex items-center justify-center sm:justify-start gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[#B8862E]" />
                  <span>{evaluationMode === 'new' ? 'Nuova Valutazione DNSH avviata' : 'Nessuna valutazione DNSH effettuata'}</span>
                </h5>
              </div>
              <button
                type="button"
                disabled={!canCreateAssessment}
                onClick={onStartNewEvaluation}
                title={!canCreateAssessment ? 'Non hai i permessi per avviare una nuova Check List DNSH' : undefined}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition shrink-0 shadow-xs ${
                  !canCreateAssessment ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500' : 'bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#26462C] text-white cursor-pointer'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{evaluationMode === 'new' ? 'Valutazione in corso' : `Nuova Valutazione DNSH ${getBadge('nuovo_calcolo_dnsh')}`}</span>
              </button>
            </div>
          )}

          {isCompanyInPortfolio && dnshAssessments.length > 0 && (
            <div className="mt-3 pt-3 border-t border-[#D6DCD4] space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#1F3A5F]" />
                  Valutazioni DNSH registrate ({dnshAssessments.length})
                </span>
                <button
                  type="button"
                  disabled={!canCreateAssessment}
                  onClick={onStartNewEvaluation}
                  title={!canCreateAssessment ? 'Non hai i permessi per avviare una nuova Check List DNSH' : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition self-start sm:self-auto shadow-2xs ${
                    !canCreateAssessment ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500' : 'bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#26462C] text-white cursor-pointer'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Nuova Valutazione DNSH {getBadge('nuovo_calcolo_dnsh')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {dnshAssessments.map(assessment => {
                  const isCurrentlyActive = selectedAssessmentId === assessment.id;
                  const lock = matchedPortfolioCompany?.dnshAssessmentLocks?.[assessment.id];
                  // Un blocco più vecchio di 20 minuti si considera abbandonato (tab chiusa senza
                  // rilascio pulito, browser crashato): si autoguarisce lato client, stesso limite
                  // già usato per gli altri blocchi di calcolo dell'app.
                  const isLockStale = Boolean(lock && Date.now() - new Date(lock.startedAt).getTime() > 20 * 60 * 1000);
                  const isLockedByOther = isLockHeldByOther(lock, currentUser) && !isLockStale;
                  const statusDisplay = getProjectStatusDisplay(assessment.result?.cespiti || []);
                  const StatusIcon = statusDisplay.Icon;

                  return (
                    <div
                      key={assessment.id}
                      className={`relative p-3 rounded-lg border text-xs transition flex flex-col justify-between gap-2.5 ${
                        isCurrentlyActive ? 'bg-[#ECF4EE] border-[#88B792] ring-1 ring-[#88B792]/50 shadow-xs' : 'bg-white border-[#D6DCD4] hover:border-[#1F3A5F]/40 shadow-2xs'
                      }`}
                    >
                      {canDeleteAssessment && (
                        <button
                          type="button"
                          onClick={() => onDeleteAssessment(assessment)}
                          className="absolute top-2 right-2 p-1 rounded text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Elimina definitivamente questa valutazione DNSH"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1 pr-6">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#12202F] bg-[#F0F2EF] px-1.5 py-0.5 rounded font-mono">
                            <Calendar className="w-3 h-3 text-[#1F3A5F]" />
                            {new Date(assessment.savedAt).toLocaleDateString('it-IT')}
                          </span>
                          {isCurrentlyActive && (
                            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#3C6E47] text-white">
                              {evaluationMode === 'edit' ? 'In Modifica' : 'Attiva'}
                            </span>
                          )}
                        </div>
                        <h5 className="font-bold text-[#12202F] text-xs leading-snug line-clamp-1" title={assessment.name || 'Valutazione DNSH'}>
                          {assessment.name || 'Valutazione DNSH'}
                        </h5>
                        {assessment.result && (
                          <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${statusDisplay.badge}`}>
                            <StatusIcon className="w-3 h-3" />
                            {statusDisplay.label}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => onViewAssessment(assessment)}
                          className="py-1 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1 bg-white hover:bg-[#F0F2EF] text-[#12202F] transition cursor-pointer border border-[#D6DCD4]"
                          title="Visualizza in sola lettura ed esporta PDF"
                        >
                          <Eye className="w-3 h-3 text-[#1F3A5F]" />
                          <span>Visualizza</span>
                        </button>
                        <button
                          type="button"
                          disabled={isLockedByOther || !canEditAssessment}
                          onClick={() => onEditAssessment(assessment)}
                          className={`py-1 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1 transition ${
                            isLockedByOther || !canEditAssessment ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400 border border-slate-200' : 'bg-[#3C6E47] hover:bg-[#2F5637] text-white cursor-pointer shadow-2xs'
                          }`}
                          title={isLockedByOther ? `In modifica da ${lock!.byUserEmail}` : !canEditAssessment ? 'Non hai i permessi per modificare questa valutazione' : 'Modifica con salvataggio automatico'}
                        >
                          <Pencil className="w-3 h-3" />
                          <span>{isLockedByOther ? `In uso da ${lock!.byUserEmail}` : `Modifica ${getBadge('aggiorna_calcolo_dnsh')}`}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {isCompanyInPortfolio && (
            <div className="mt-3 pt-3 border-t border-[#D6DCD4] flex items-center justify-end">
              <button
                type="button"
                disabled={!canRequestClientCompilation}
                onClick={() => setIsRequestModalOpen(true)}
                title={!canRequestClientCompilation ? 'Non hai i permessi per invitare un cliente a compilare la Check List DNSH' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-2xs ${
                  !canRequestClientCompilation ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500' : 'bg-[#1F3A5F] hover:bg-[#12202F] text-white cursor-pointer'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Richiedi Valutazione al Cliente</span>
              </button>
            </div>
          )}

          {isCompanyInPortfolio && clientRequests.length > 0 && (
            <div className="mt-3 pt-3 border-t border-[#D6DCD4] space-y-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                Richieste al cliente in corso ({clientRequests.length})
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {clientRequests.map(request => (
                  <div
                    key={request.id}
                    className="p-3 rounded-lg border border-amber-200 bg-amber-50/60 text-xs flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1.5">
                      <h5 className="font-bold text-[#12202F] text-xs leading-snug line-clamp-1" title={request.projectName}>
                        {request.projectName}
                      </h5>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-600">
                        <Clock className="w-3 h-3" />
                        {request.status === 'submitted' ? 'Bozza inviata dal cliente' : 'In compilazione dal cliente'}
                      </span>
                      <p className="text-[11px] text-slate-500 truncate">{request.clientEmail}</p>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 pt-1 border-t border-amber-100">
                      {request.status === 'submitted' && (
                        <button
                          type="button"
                          disabled={!canEditAssessment}
                          onClick={() => onReviewClientDraft(request)}
                          title={!canEditAssessment ? 'Non hai i permessi per modificare questa valutazione' : undefined}
                          className={`py-1 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1 transition ${
                            !canEditAssessment ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400 border border-slate-200' : 'bg-[#1F3A5F] hover:bg-[#12202F] text-white cursor-pointer'
                          }`}
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Riprendi compilazione</span>
                        </button>
                      )}
                      {canRequestClientCompilation && (
                        <button
                          type="button"
                          onClick={() => matchedPortfolioCompany && onCancelClientRequest(matchedPortfolioCompany, request.id)}
                          className="py-1 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 transition cursor-pointer"
                        >
                          <XOctagon className="w-3 h-3" />
                          <span>Annulla richiesta</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {matchedPortfolioCompany && isRequestModalOpen && (
        <RequestDnshClientModal
          isOpen={isRequestModalOpen}
          onClose={() => setIsRequestModalOpen(false)}
          company={matchedPortfolioCompany}
          users={users}
          currentUser={currentUser}
          onCheckCreditAvailability={onCheckCreditAvailability}
          onPerformCreditOperation={onPerformCreditOperation}
          onRefundCreditOperation={onRefundCreditOperation}
          onSubmit={(recipient, projectName) => onRequestClientCompilation(matchedPortfolioCompany, recipient, projectName)}
        />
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
