import React, { useState, useMemo, useEffect } from 'react';
import { 
  Building2, 
  Plus, 
  Search, 
  Trash2, 
  Download, 
  Play, 
  CheckCircle2,
  AlertCircle,
  FileText, 
  ArrowRight, 
  RefreshCw, 
  RotateCcw,
  Layers, 
  Tag, 
  MapPin, 
  Calendar, 
  Briefcase, 
  Copy, 
  Check, 
  Sparkles, 
  X, 
  Loader2, 
  Building, 
  Upload, 
  Calculator, 
  Eye,
  User,
  Users,
  UserCheck,
  UserPlus,
  UserMinus,
  Share2,
  ShieldCheck,
  TrendingUp,
  Gauge,
  ClipboardCheck,
  ChevronDown,
  Lock,
  ShieldAlert,
  Ruler,
  Leaf
} from 'lucide-react';
import { 
  ManagedCompany,
  EnterpriseEntity,
  DeMinimisAid,
  SimestVerificationInput,
  SavedSimestAnalysis,
  SavedMccRatingAnalysis,
  AppUser
} from '../../types';
import { calculateDeMinimis, formatEuro } from '../../utils/deMinimisCalculations';
import { DE_MINIMIS_REGULATIONS } from '../../data/deMinimisRegulations';
import { lookupCompanyOnly, getLastLookupFailureReason, fetchAidsForSingleCompany } from '../../utils/rnaFetcher';
import { isCompanyAccessibleToUser, resolveOwnerForCompanyCreation, canUserDeleteCompany, getCollaboratorPermissions } from '../../utils/accessControl';
import { getSimestAnalysesList } from '../../utils/simestAnalyses';
import { SimestSimulationsModal } from './SimestSimulationsModal';

interface CompaniesModuleProps {
  currentUser: AppUser;
  allUsers?: AppUser[];
  companies: ManagedCompany[];
  referenceDate: string;
  onSelectCompany: (company: ManagedCompany) => void;
  onSelectCompanyForSimest?: (company: ManagedCompany) => void;
  onViewSimestSimulation?: (company: ManagedCompany, simulation?: SavedSimestAnalysis) => void;
  onNewSimestSimulation?: (company: ManagedCompany) => void;
  onViewMccRating?: (company: ManagedCompany) => void;
  onResumeMccRatingCalculation?: (company: ManagedCompany) => void;
  onViewCompanySize?: (company: ManagedCompany) => void;
  onResumeCompanySizeCalculation?: (company: ManagedCompany) => void;
  onViewChecklist?: (company: ManagedCompany) => void;
  onViewDnsh?: (company: ManagedCompany) => void;
  onSaveCurrentSessionAsCompany?: () => void;
  onAddCompany: (company: ManagedCompany) => void;
  onUpdateCompany?: (company: ManagedCompany) => void;
  onDeleteCompany: (id: string) => void;
  onImportCompanies?: (companies: ManagedCompany[]) => void;
}

export const CompaniesModule: React.FC<CompaniesModuleProps> = ({
  currentUser,
  allUsers = [],
  companies,
  referenceDate,
  onSelectCompany,
  onSelectCompanyForSimest,
  onViewSimestSimulation,
  onNewSimestSimulation,
  onViewMccRating,
  onResumeMccRatingCalculation,
  onViewCompanySize,
  onResumeCompanySizeCalculation,
  onViewChecklist,
  onViewDnsh,
  onAddCompany,
  onUpdateCompany,
  onDeleteCompany,
}) => {
  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;
  const canCreateSimestSimulation = permissions.canCreateSimestSimulation;

  // Un blocco "in corso" diventa "sospeso" (nella card) dopo 20 minuti senza che sia stato
  // rilasciato: questo tick periodico è l'unica ragione per cui quel calcolo si aggiorna da solo,
  // senza bisogno di un'azione dell'utente o di un nuovo dato da Firestore.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60 * 1000);
    return () => clearInterval(id);
  }, []);

  // Quick Add via CODICE FISCALE / P.IVA
  const [cfInput, setCfInput] = useState('');
  const [isCfSearching, setIsCfSearching] = useState(false);
  const [cfFoundCompany, setCfFoundCompany] = useState<{
    companyName: string;
    vatNumber: string;
    city?: string;
    atecoCode?: string;
  } | null>(null);
  const [duplicateInPortfolio, setDuplicateInPortfolio] = useState<ManagedCompany | null>(null);
  const [cfError, setCfError] = useState<string | null>(null);
  // Tracks the most recently typed value: overlapping lookups (fired on brief typing pauses before
  // the field settles) can resolve out of order, so a slower call for an earlier/shorter prefix must
  // not clobber a faster result for what the user has since typed.
  const latestCfQueryRef = React.useRef('');
  const [isAddingCompany, setIsAddingCompany] = useState(false);
  const [cfSuccessFeedback, setCfSuccessFeedback] = useState<string | null>(null);
  const [newlyAddedCompany, setNewlyAddedCompany] = useState<ManagedCompany | null>(null);

  // Search & Team/Owner Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [copiedVat, setCopiedVat] = useState<string | null>(null);


  // Delete confirmation modal state
  const [companyToDelete, setCompanyToDelete] = useState<ManagedCompany | null>(null);

  // Collaborator sharing modal state (for consultant to grant/revoke access)
  const [sharingCompany, setSharingCompany] = useState<ManagedCompany | null>(null);

  // SIMEST Simulations modal state
  const [selectedSimestCompany, setSelectedSimestCompany] = useState<ManagedCompany | null>(null);

  // My collaborators list (if consultant or admin)
  const myCollaborators = useMemo(() => {
    if (currentUser.role !== 'consulente' && currentUser.role !== 'admin') return [];
    return allUsers.filter(u => 
      u.role === 'collaboratore' && (u.parentConsultantId === currentUser.id || u.createdByUserId === currentUser.id)
    );
  }, [allUsers, currentUser]);

  // Filter companies accessible by current user's role and hierarchy (centralized RBAC policy)
  const accessibleCompanies = useMemo(() => {
    return companies.filter(c => isCompanyAccessibleToUser(c, currentUser, allUsers));
  }, [companies, currentUser, allUsers]);

  // Selected dropdown VAT from portfolio
  const [selectedDropdownVat, setSelectedDropdownVat] = useState('');

  // Sorted portfolio companies for dropdown
  const sortedPortfolioCompanies = useMemo(() => {
    return [...accessibleCompanies].sort((a, b) => {
      const nameA = (a.companyName || '').toLowerCase();
      const nameB = (b.companyName || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });
  }, [accessibleCompanies]);

  // Check if a company with this VAT is already in current user's direct/accessible portfolio
  const findDuplicateInUserPortfolio = (vatOrCf: string) => {
    const clean = vatOrCf.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!clean || clean.length < 8) return null;

    return accessibleCompanies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const isMatch = cVat === clean || appVat === clean;
      if (!isMatch) return false;

      // If admin, check if admin has their own instance
      if (currentUser.role === 'admin') {
        return c.ownerId === currentUser.id || c.ownerEmail === currentUser.email;
      }
      return true;
    }) || null;
  };

  // Handle granting / revoking access for a specific collaborator
  const handleToggleCollaboratorAccess = (collaboratorId: string) => {
    if (!sharingCompany || !onUpdateCompany) return;

    const currentShared = sharingCompany.sharedWithCollaboratorIds || [];
    const isCurrentlyShared = currentShared.includes(collaboratorId);
    
    let updatedSharedIds: string[];
    let updatedChecklists = sharingCompany.documentChecklists || [];

    if (isCurrentlyShared) {
      // Revoking access from collaborator
      updatedSharedIds = currentShared.filter(id => id !== collaboratorId);
      // Unassign collaborator from any checklists on this company so access is completely revoked
      updatedChecklists = updatedChecklists.map(chk => ({
        ...chk,
        assignedCollaboratorIds: (chk.assignedCollaboratorIds || []).filter(id => id !== collaboratorId),
      }));
    } else {
      updatedSharedIds = [...currentShared, collaboratorId];
    }

    const updatedCompany: ManagedCompany = {
      ...sharingCompany,
      sharedWithCollaboratorIds: updatedSharedIds,
      documentChecklists: updatedChecklists,
      updatedAt: new Date().toISOString(),
    };

    onUpdateCompany(updatedCompany);
    setSharingCompany(updatedCompany);
  };

  // Grant access to all of consultant's collaborators
  const handleGrantAllAccess = () => {
    if (!sharingCompany || !onUpdateCompany) return;
    const allCollabIds = myCollaborators.map(c => c.id);
    const updatedCompany: ManagedCompany = {
      ...sharingCompany,
      sharedWithCollaboratorIds: allCollabIds,
      updatedAt: new Date().toISOString(),
    };
    onUpdateCompany(updatedCompany);
    setSharingCompany(updatedCompany);
  };

  // Revoke access from all collaborators
  const handleRevokeAllAccess = () => {
    if (!sharingCompany || !onUpdateCompany) return;
    const updatedCompany: ManagedCompany = {
      ...sharingCompany,
      sharedWithCollaboratorIds: [],
      documentChecklists: (sharingCompany.documentChecklists || []).map(chk => ({
        ...chk,
        assignedCollaboratorIds: [],
      })),
      updatedAt: new Date().toISOString(),
    };
    onUpdateCompany(updatedCompany);
    setSharingCompany(updatedCompany);
  };

  // Perform lookup on Codice Fiscale / Partita IVA / Ragione Sociale
  const performCfLookup = async (code: string) => {
    const raw = code.trim();
    const clean = raw.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    latestCfQueryRef.current = raw;
    if (!raw || raw.length < 3) {
      setCfFoundCompany(null);
      setDuplicateInPortfolio(null);
      setCfError(null);
      return;
    }

    // Check if already in user's portfolio
    if (clean.length >= 8) {
      const foundDup = findDuplicateInUserPortfolio(clean);
      if (foundDup) {
        setDuplicateInPortfolio(foundDup);
        setCfError(`Azienda già presente nel tuo portfolio`);
        setCfFoundCompany(null);
        return;
      }
    }

    setIsCfSearching(true);
    setCfError(null);
    setDuplicateInPortfolio(null);

    try {
      const comp = await lookupCompanyOnly(raw);
      // Ignore this result if the user has since typed something else: an overlapping lookup
      // for an earlier/shorter input can resolve after a newer one and must not override it.
      if (latestCfQueryRef.current !== raw) return;
      if (comp && comp.companyName && !comp.companyName.toLowerCase().includes('non trovat') && !comp.companyName.startsWith('Impresa Partita IVA') && !comp.companyName.startsWith('Impresa P.IVA')) {
        const compClean = (comp.vatNumber || clean).trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const duplicateFromRna = findDuplicateInUserPortfolio(compClean);

        if (duplicateFromRna) {
          setDuplicateInPortfolio(duplicateFromRna);
          setCfFoundCompany(null);
          setCfError('Azienda già presente nel tuo portfolio');
          return;
        }

        setDuplicateInPortfolio(null);
        setCfFoundCompany({
          companyName: comp.companyName,
          vatNumber: comp.vatNumber || clean,
          city: comp.city,
          atecoCode: comp.atecoCode,
        });
        setCfError(null);
      } else {
        setCfFoundCompany(null);
        setDuplicateInPortfolio(null);
        if (clean.length >= 8 || raw.length >= 4) {
          setCfError(getLastLookupFailureReason() || 'Nessuna azienda trovata');
        }
      }
    } catch (err) {
      if (latestCfQueryRef.current !== raw) return;
      setCfFoundCompany(null);
      setDuplicateInPortfolio(null);
      setCfError(getLastLookupFailureReason() || 'Nessuna azienda trovata');
    } finally {
      if (latestCfQueryRef.current === raw) {
        setIsCfSearching(false);
      }
    }
  };

  // Debounced auto-lookup on typing
  React.useEffect(() => {
    const raw = cfInput.trim();
    if (!raw || raw.length < 3) {
      setCfFoundCompany(null);
      setDuplicateInPortfolio(null);
      setCfError(null);
      return;
    }

    const timer = setTimeout(() => {
      performCfLookup(raw);
    }, 400);

    return () => clearTimeout(timer);
  }, [cfInput]);

  // Handle Add Company via CF (without calculating De Minimis)
  const handleAddCompanyByCf = async () => {
    if (!cfFoundCompany || !canAddCompanies) return;

    const clean = cfFoundCompany.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

    // Duplicate check in user's portfolio
    const isDuplicate = Boolean(findDuplicateInUserPortfolio(clean));

    if (isDuplicate) {
      setCfError('Azienda già presente nel tuo portfolio');
      return;
    }

    setIsAddingCompany(true);

    try {
      const applicantEntity: EnterpriseEntity = {
        id: 'ent_' + clean,
        companyName: cfFoundCompany.companyName,
        vatNumber: clean,
        city: cfFoundCompany.city || 'Italia',
        atecoCode: (cfFoundCompany.atecoCode && cfFoundCompany.atecoCode.trim() !== '' && cfFoundCompany.atecoCode !== 'Non trovato') ? cfFoundCompany.atecoCode : '',
        relationship: 'richiedente',
        isMainApplicant: true,
      };

      const now = new Date().toISOString();
      const resolved = resolveOwnerForCompanyCreation(currentUser, allUsers);

      const newCompany: ManagedCompany = {
        id: 'comp_' + clean + '_' + Date.now(),
        companyName: cfFoundCompany.companyName,
        vatNumber: clean,
        city: cfFoundCompany.city,
        atecoCode: (cfFoundCompany.atecoCode && cfFoundCompany.atecoCode.trim() !== '' && cfFoundCompany.atecoCode !== 'Non trovato') ? cfFoundCompany.atecoCode : '',
        status: 'attiva',
        notes: resolved.isAddedByCollaborator
          ? `Aggiunta dal collaboratore ${currentUser.name} per ${resolved.ownerName} il ${new Date().toLocaleDateString('it-IT')}`
          : `Aggiunta da ${currentUser.name} il ${new Date().toLocaleDateString('it-IT')}`,
        tags: ['PMI'],
        applicant: applicantEntity,
        relatedEntities: [],
        aids: [],
        simestAnalysesHistory: [],
        sharedWithCollaboratorIds: resolved.sharedWithCollaboratorIds,
        ownerId: resolved.ownerId,
        ownerEmail: resolved.ownerEmail,
        ownerName: resolved.ownerName,
        consultantId: resolved.consultantId,
        addedByUserId: resolved.addedByUserId,
        addedByUserName: resolved.addedByUserName,
        addedByUserRole: resolved.addedByUserRole,
        createdAt: now,
        updatedAt: now,
      };

      onAddCompany(newCompany);
      setNewlyAddedCompany(newCompany);
      if (resolved.isAddedByCollaborator) {
        setCfSuccessFeedback(`Azienda "${cfFoundCompany.companyName}" aggiunta al portfolio di ${resolved.ownerName} e condivisa con te.`);
      } else {
        setCfSuccessFeedback(`Azienda "${cfFoundCompany.companyName}" aggiunta al tuo portfolio.`);
      }

      setTimeout(() => {
        setCfSuccessFeedback(null);
      }, 6000);

      // Reset input form
      setCfInput('');
      setCfFoundCompany(null);
      setCfError(null);
    } catch (err) {
      setCfError('Errore durante l\'aggiunta dell\'azienda al portfolio.');
    } finally {
      setIsAddingCompany(false);
    }
  };

  // Copy VAT notification handler
  const handleCopyVat = (vat: string) => {
    navigator.clipboard.writeText(vat);
    setCopiedVat(vat);
    setTimeout(() => setCopiedVat(null), 2000);
  };

  // Calculate calculations for accessible companies for instant statistics
  const companiesWithMetrics = useMemo(() => {
    return accessibleCompanies.map(c => {
      const allEnts = [c.applicant, ...(c.relatedEntities || [])];
      // Il regime applicabile è quello salvato sull'azienda stessa (agricoltura/pesca/SIEG/
      // generale). Il fallback per le aziende che non ne hanno ancora uno salvato deve essere un
      // valore FISSO (il regime generale), non `currentRegulation` — che è lo stato mutabile del
      // regime attualmente in lavorazione nel modulo De Minimis: usarlo come fallback qui aveva
      // di fatto solo spostato il bug, non risolto, perché ogni azienda ancora priva di
      // `regulationId` seguiva comunque il cambio globale, tranne quella appena salvata (che da
      // quel momento aveva il proprio valore fisso e restava quindi l'unica a non muoversi).
      const companyRegulation = (c.regulationId && DE_MINIMIS_REGULATIONS[c.regulationId]) || DE_MINIMIS_REGULATIONS.reg_2023_2831_generale;
      const calc = calculateDeMinimis(
        c.aids || [],
        allEnts,
        companyRegulation,
        referenceDate
      );
      return {
        company: c,
        calc,
      };
    });
  }, [accessibleCompanies, referenceDate]);

  // Filtered companies based on search and owner selection
  const filteredCompanies = useMemo(() => {
    return companiesWithMetrics.filter(({ company }) => {
      // Owner / Team Filter
      if (ownerFilter !== 'all') {
        if (ownerFilter === 'mine') {
          if (company.ownerId !== currentUser.id && company.ownerEmail !== currentUser.email) {
            return false;
          }
        } else if (ownerFilter === 'shared') {
          if (currentUser.role === 'collaboratore') {
            const isShared = Array.isArray(company.sharedWithCollaboratorIds) && company.sharedWithCollaboratorIds.includes(currentUser.id);
            if (!isShared) return false;
          } else {
            // For consultant/admin: companies shared with at least one collaborator
            const hasShared = Array.isArray(company.sharedWithCollaboratorIds) && company.sharedWithCollaboratorIds.length > 0;
            if (!hasShared) return false;
          }
        } else {
          // Specific user ID
          const isOwner = company.ownerId === ownerFilter || company.ownerEmail === ownerFilter;
          const isSharedWithUser = Array.isArray(company.sharedWithCollaboratorIds) && company.sharedWithCollaboratorIds.includes(ownerFilter);
          if (!isOwner && !isSharedWithUser) {
            return false;
          }
        }
      }

      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = company.companyName.toLowerCase().includes(q);
        const matchVat = company.vatNumber.toLowerCase().includes(q);
        const matchCity = (company.city || '').toLowerCase().includes(q);
        const matchAteco = (company.atecoCode || '').toLowerCase().includes(q);
        const matchOwner = (company.ownerName || '').toLowerCase().includes(q);
        if (!matchName && !matchVat && !matchCity && !matchAteco && !matchOwner) return false;
      }

      return true;
    });
  }, [companiesWithMetrics, searchQuery, ownerFilter, currentUser]);

  return (
    <div className="space-y-4">
      {/* Top Header & Quick Add CODICE FISCALE Bar */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold shadow-2xs">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-lg font-serif font-bold text-[#12202F] tracking-tight">
                  Portfolio Aziende Gestite
                </h2>
              </div>
            </div>
          </div>

          {/* CODICE FISCALE / PARTITA IVA Input + Controllo a tendina Portfolio */}
          <div className="flex-1 max-w-3xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-end">
              {/* Col 1: Box CF / Partita IVA */}
              <div className="space-y-1">
                <label
                  htmlFor="input-codice-fiscale-add"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F]"
                >
                  Codice Fiscale / Partita IVA
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400">
                      <Building className="w-4 h-4 text-slate-400" />
                    </div>
                    <input
                      id="input-codice-fiscale-add"
                      type="text"
                      disabled={!canAddCompanies}
                      placeholder={!canAddCompanies ? "Seleziona un'azienda dal portfolio" : "Inserisci CF o Partita IVA (es. 04353990403)"}
                      value={cfInput}
                      onChange={e => {
                        if (!canAddCompanies) return;
                        const val = e.target.value.toUpperCase();
                        setCfInput(val);
                        if (selectedDropdownVat && val !== selectedDropdownVat) {
                          setSelectedDropdownVat('');
                        }
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && cfFoundCompany && canAddCompanies) {
                          e.preventDefault();
                          handleAddCompanyByCf();
                        }
                      }}
                      className={`w-full pl-9 pr-8 py-2 text-xs font-mono font-bold rounded-lg border outline-none transition uppercase tracking-wider ${
                        !canAddCompanies
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed placeholder:font-sans placeholder:font-normal'
                          : 'bg-[#F0F2EF]/40 border-[#D6DCD4] focus:bg-white focus:border-[#1F3A5F] focus:ring-2 focus:ring-[#1F3A5F]/15 text-[#12202F] placeholder:font-sans placeholder:font-normal'
                      }`}
                    />
                    {isCfSearching ? (
                      <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                        <Loader2 className="w-4 h-4 text-[#1F3A5F] animate-spin" />
                      </div>
                    ) : cfInput && canAddCompanies ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCfInput('');
                          setCfFoundCompany(null);
                          setDuplicateInPortfolio(null);
                          setCfError(null);
                          setSelectedDropdownVat('');
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                        title="Cancella"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>

                  {/* Aggiungi Button */}
                  <button
                    id="btn-add-company-by-cf"
                    type="button"
                    onClick={handleAddCompanyByCf}
                    disabled={!cfFoundCompany || isAddingCompany || !canAddCompanies}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition shadow-xs whitespace-nowrap shrink-0 ${
                      !canAddCompanies
                        ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                        : cfFoundCompany && !isAddingCompany
                        ? 'bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white cursor-pointer'
                        : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                    }`}
                    title={
                      !canAddCompanies
                        ? undefined
                        : cfFoundCompany
                        ? 'Aggiungi questa azienda al tuo portfolio'
                        : 'Inserisci un CF/P.IVA per cercare e aggiungere'
                    }
                  >
                    {isAddingCompany ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        <span>Aggiunta...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Aggiungi</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Col 2: Controllo a tendina portfolio aziende attivo */}
              <div className="space-y-1">
                <label
                  htmlFor="companies-portfolio-select"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center justify-between"
                >
                  <span className="flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
                    AZIENDE NEL TUO PORTFOLIO ({accessibleCompanies.length})
                  </span>
                </label>
                <div className="relative">
                  <select
                    id="companies-portfolio-select"
                    value={selectedDropdownVat}
                    onChange={(e) => {
                      const selectedVat = e.target.value;
                      setSelectedDropdownVat(selectedVat);
                      if (selectedVat) {
                        setCfInput(selectedVat);
                        setSearchQuery(selectedVat);
                      } else {
                        setSearchQuery('');
                      }
                    }}
                    className="w-full pl-9 pr-9 py-2 rounded-lg bg-[#F0F2EF]/40 border border-[#D6DCD4] focus:border-[#1F3A5F] focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 text-xs font-semibold text-[#12202F] outline-none transition appearance-none cursor-pointer truncate"
                  >
                    <option value="">
                      {accessibleCompanies.length > 0 ? `-- Seleziona dal portfolio (${accessibleCompanies.length}) --` : 'Nessuna azienda in portfolio'}
                    </option>
                    {sortedPortfolioCompanies.map(c => {
                      const vat = c.vatNumber || c.applicant?.vatNumber || '';
                      return (
                        <option key={c.id} value={vat}>
                          {c.companyName || 'Impresa'} (P.IVA: {vat})
                        </option>
                      );
                    })}
                  </select>
                  <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Found Company Result Preview or Error / Success Feedback */}
            {cfFoundCompany && (
              <div className="mt-2 px-3 py-2 rounded-lg bg-[#ECF4EE] border border-[#88B792] text-[#3C6E47] text-xs space-y-1 animate-in fade-in duration-200">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#3C6E47] shrink-0" />
                    <span className="font-semibold text-[#3C6E47]">Azienda:</span>
                    <span className="font-bold text-[#12202F] truncate">{cfFoundCompany.companyName}</span>
                    {cfFoundCompany.city && (
                      <span className="text-[11px] text-slate-600 shrink-0">({cfFoundCompany.city})</span>
                    )}
                  </div>
                  <span className="text-[10px] text-[#3C6E47] font-bold shrink-0">
                    Pronto per l'aggiunta
                  </span>
                </div>
              </div>
            )}

            {duplicateInPortfolio ? (
              <div className="mt-2 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <div className="truncate">
                  <span className="font-semibold text-amber-800">Azienda già in portfolio: </span>
                  <strong className="font-bold text-slate-900">{duplicateInPortfolio.companyName}</strong>
                  {duplicateInPortfolio.city && (
                    <span className="text-slate-500 ml-1">({duplicateInPortfolio.city})</span>
                  )}
                  {duplicateInPortfolio.vatNumber && (
                    <span className="text-slate-600 ml-1.5 font-mono text-[11px] bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded font-semibold">
                      {duplicateInPortfolio.vatNumber}
                    </span>
                  )}
                </div>
              </div>
            ) : cfError ? (
              <div className="mt-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-1.5 animate-in fade-in duration-200">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>{cfError}</span>
              </div>
            ) : null}

            {cfSuccessFeedback && (
              <div className="mt-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center justify-between gap-2 animate-in fade-in duration-200">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="font-semibold truncate">{cfSuccessFeedback}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCfSuccessFeedback(null)}
                  className="text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer transition shrink-0"
                  title="Chiudi notifica"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Search & Team Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cerca partita iva"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-100 outline-none transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Team/Owner filter for Admin and Consultant */}
        {currentUser.role === 'admin' && (
          <div className="flex items-center gap-1.5 shrink-0">
            <Users className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={ownerFilter}
              onChange={e => setOwnerFilter(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 outline-none focus:border-blue-500 cursor-pointer font-medium"
            >
              <option value="all">Tutti i professionisti ({accessibleCompanies.length})</option>
              <option value="mine">Solo caricate da me ({accessibleCompanies.filter(c => c.ownerId === currentUser.id || c.ownerEmail === currentUser.email).length})</option>
              {allUsers.filter(u => u.id !== currentUser.id).map(user => (
                <option key={user.id} value={user.id}>
                  {user.name} ({user.role})
                </option>
              ))}
            </select>
          </div>
        )}

        {currentUser.role === 'consulente' && myCollaborators.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <Users className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={ownerFilter}
              onChange={e => setOwnerFilter(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 outline-none focus:border-blue-500 cursor-pointer font-medium"
            >
              <option value="all">Tutte le aziende del team ({accessibleCompanies.length})</option>
              <option value="mine">Solo mie aziende dirette ({accessibleCompanies.filter(c => c.ownerId === currentUser.id || c.ownerEmail === currentUser.email).length})</option>
              <option value="shared">Aziende condivise con collaboratori ({accessibleCompanies.filter(c => (c.sharedWithCollaboratorIds || []).length > 0).length})</option>
              {myCollaborators.map(collab => (
                <option key={collab.id} value={collab.id}>
                  Collaboratore: {collab.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {currentUser.role === 'collaboratore' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 shrink-0">
              <Users className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={ownerFilter}
                onChange={e => setOwnerFilter(e.target.value)}
                className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 outline-none focus:border-blue-500 cursor-pointer font-medium"
              >
                <option value="all">Tutte le aziende accessibili ({accessibleCompanies.length})</option>
                <option value="mine">Aggiunte da me ({accessibleCompanies.filter(c => c.addedByUserId === currentUser.id || c.ownerId === currentUser.id).length})</option>
                <option value="shared">Assegnate dal Consulente ({accessibleCompanies.filter(c => Array.isArray(c.sharedWithCollaboratorIds) && c.sharedWithCollaboratorIds.includes(currentUser.id)).length})</option>
              </select>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#F0F2EF] text-slate-700 border border-[#D6DCD4]" title="I collaboratori non possono eliminare le aziende dal portfolio: l'eliminazione definitiva è riservata esclusivamente al consulente referente e all'amministratore.">
              <Lock className="w-3 h-3 text-[#1F3A5F]" />
              <span>Eliminazione aziende non consentita ai collaboratori</span>
            </div>
          </div>
        )}
      </div>

      {/* Companies List / Grid */}
      {filteredCompanies.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Building2 className="w-7 h-7 text-[#1F3A5F]" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-bold text-slate-800">Nessuna azienda visualizzata</h3>
            <p className="text-xs text-slate-500">
              {accessibleCompanies.length === 0
                ? "Il portfolio aziendale è attualmente vuoto. Inserisci una Partita IVA o Codice Fiscale per aggiungere un'azienda."
                : (searchQuery || ownerFilter !== 'all')
                ? "Nessuna azienda corrisponde ai criteri di ricerca o al filtro selezionato."
                : "Inserisci un Codice Fiscale o una Partita IVA nel campo in alto per aggiungere un'azienda all'elenco."}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {(searchQuery || ownerFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setOwnerFilter('all');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Mostra Tutte le Aziende</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('input-codice-fiscale-add');
                if (el) el.focus();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Inserisci Codice Fiscale / P.IVA</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredCompanies.map(({ company, calc }) => {
            const relatedCount = (company.relatedEntities || []).length;
            const usagePercent = Math.min(calc.usagePercentage, 100);
            const isOver = calc.isOverLimit;
            const isCalculated = Boolean(company.lastAnalysisDate || (company.aids && company.aids.length > 0));
            const isMyCompany = company.ownerId === currentUser.id || company.ownerEmail === currentUser.email;

            return (
              <div
                key={company.id}
                className="bg-white rounded-xl border border-[#D6DCD4] hover:border-[#1F3A5F]/40 transition shadow-2xs hover:shadow-md flex flex-col justify-between overflow-hidden"
              >
                {/* Card Header */}
                <div className="p-3.5 border-b border-[#F0F2EF] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Ownership / Assignment Badges */}
                        {currentUser.role === 'collaboratore' ? (
                          company.addedByUserId === currentUser.id ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F0F2EF] text-[#1F3A5F] border border-[#D6DCD4]" title={`Aggiunta da te per il portfolio del consulente ${company.ownerName || ''}`}>
                              <UserCheck className="w-3 h-3 text-[#1F3A5F]" />
                              <span>Aggiunta da me (nel Portfolio di {company.ownerName || 'Consulente'})</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F0F2EF] text-[#1F3A5F] border border-[#D6DCD4]" title={`Azienda condivisa dal consulente ${company.ownerName || ''}`}>
                              <ShieldCheck className="w-3 h-3 text-[#1F3A5F]" />
                              <span>Condivisa da {company.ownerName || 'Consulente'}</span>
                            </span>
                          )
                        ) : (
                          <>
                            {isMyCompany ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#1F3A5F]/10 text-[#1F3A5F] border border-[#1F3A5F]/20">
                                <UserCheck className="w-3 h-3 text-[#1F3A5F]" />
                                <span>Mio Portfolio</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#F0F2EF] text-[#12202F] border border-[#D6DCD4]" title={`Gestita da: ${company.ownerName || company.ownerEmail || 'Collaboratore'}`}>
                                <User className="w-3 h-3 text-slate-500" />
                                <span className="truncate max-w-[120px]">{company.ownerName || company.ownerEmail || 'Collaboratore'}</span>
                              </span>
                            )}

                            {company.addedByUserRole === 'collaboratore' && company.addedByUserName && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200" title={`Inserita dal collaboratore ${company.addedByUserName}`}>
                                <span>Da colab: {company.addedByUserName}</span>
                              </span>
                            )}

                            {/* Share Badge/Button for Consultant & Admin */}
                            {(currentUser.role === 'consulente' || currentUser.role === 'admin') && myCollaborators.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSharingCompany(company);
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border transition cursor-pointer ${
                                  (company.sharedWithCollaboratorIds || []).length > 0
                                    ? 'bg-[#F0F2EF] text-[#1F3A5F] border-[#1F3A5F]/30 hover:bg-[#E5E9E4]'
                                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                                }`}
                                title="Gestisci concessione o revoca accesso per i collaboratori"
                              >
                                <Share2 className="w-3 h-3" />
                                <span>
                                  {(company.sharedWithCollaboratorIds || []).length > 0
                                    ? `Condivisa (${company.sharedWithCollaboratorIds?.length})`
                                    : 'Condividi'}
                                </span>
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      <h3 className="text-sm font-serif font-bold text-[#12202F] mt-1.5 truncate" title={company.companyName}>
                        {company.companyName}
                      </h3>
                    </div>

                    {/* Pulsante Eliminazione: solo per consulente proprietario o admin (MAI per collaboratori o clienti) */}
                    {canUserDeleteCompany(company, currentUser, allUsers) ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => setCompanyToDelete(company)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Elimina dal portfolio"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : currentUser.role === 'collaboratore' ? (
                      <div className="flex items-center gap-1 shrink-0" title="I collaboratori non hanno permessi di eliminazione aziende (operazione riservata al consulente/amministratore)">
                        <span className="p-1 text-slate-300">
                          <Lock className="w-3.5 h-3.5 text-slate-300" />
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {/* Identification Details */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 pt-1">
                    <div className="flex items-center gap-1 font-mono font-bold text-[#12202F] text-[11px] bg-[#F0F2EF] px-1.5 py-0.5 rounded border border-[#D6DCD4]">
                      <span>{company.vatNumber}</span>
                      <button
                        onClick={() => handleCopyVat(company.vatNumber)}
                        className="hover:text-[#1F3A5F] transition ml-0.5 cursor-pointer"
                        title="Copia P.IVA / C.F."
                      >
                        {copiedVat === company.vatNumber ? (
                          <Check className="w-3 h-3 text-[#3C6E47]" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </div>

                    {company.city && (
                      <div className="flex items-center gap-1 text-[11px] text-slate-600 truncate">
                        <MapPin className="w-3 h-3 text-[#B8862E] shrink-0" />
                        <span className="truncate">{company.city}</span>
                      </div>
                    )}
                  </div>

                  {/* Group structure */}
                  <div className="flex items-center justify-end text-[11px] text-slate-500">
                    {relatedCount > 0 ? (
                      <span className="text-[#1F3A5F] font-semibold bg-[#1F3A5F]/10 px-1.5 py-0.5 rounded border border-[#1F3A5F]/20">
                        {relatedCount + 1} Imprese collegate
                      </span>
                    ) : (
                      <span className="text-slate-400">Impresa Singola</span>
                    )}
                  </div>
                </div>

                {/* Card Body: De Minimis State & Gauges */}
                <div className="p-3.5 bg-[#F0F2EF]/40 space-y-2.5">
                  {!isCalculated ? (
                    <div className="py-0.5 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 font-medium">Capienza De Minimis:</span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#1F3A5F] bg-[#1F3A5F]/10 border border-[#1F3A5F]/25 px-2 py-0.5 rounded">
                          Da Calcolare
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Clicca su &quot;De Minimis&quot; per verificare il Registro Nazionale Aiuti (RNA).
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 font-medium">Capienza De Minimis:</span>
                        <span className={`font-mono font-bold text-xs ${
                          isOver 
                            ? 'text-rose-600' 
                            : calc.remainingCapacity > 100000 
                            ? 'text-[#3C6E47]' 
                            : 'text-amber-600'
                        }`}>
                          {isOver ? `-${formatEuro(calc.overLimitAmount)}` : formatEuro(calc.remainingCapacity)}
                        </span>
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="w-full h-1.5 bg-[#D6DCD4] rounded-full overflow-hidden flex">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isOver
                                ? 'bg-rose-600'
                                : usagePercent > 80
                                ? 'bg-amber-500'
                                : 'bg-[#3C6E47]'
                            }`}
                            style={{ width: `${usagePercent}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                          <span>Impegnato: {formatEuro(calc.totalEslUsed)}</span>
                          <span>Max: {formatEuro(calc.totalCeiling)}</span>
                        </div>
                      </div>

                      {/* Calculation Timestamp: subito dopo i dati del calcolo, non dopo il divisore.
                          Se un calcolo è in corso da un altro utente, l'avviso prende il posto
                          della data (per un primo calcolo, invece, è l'unica riga mostrata qui).
                          Un calcolo De Minimis dura tipicamente pochi secondi: se il blocco risulta
                          più vecchio di 2 minuti, la scrittura di rilascio è quasi certamente
                          fallita in silenzio (o la sessione è stata abbandonata) — si ignora e si
                          torna a mostrare la data, invece di restare bloccati a tempo indefinito. */}
                      {company.deMinimisLock && (nowTick - new Date(company.deMinimisLock.startedAt).getTime() <= 2 * 60 * 1000) ? (
                        <div className="flex items-center justify-end text-[10px]">
                          <span className="font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                            Calcolo in corso da {company.deMinimisLock.byUserEmail}
                          </span>
                        </div>
                      ) : company.lastAnalysisDate && (
                        <div className="flex items-center justify-end text-[10px] text-slate-500">
                          <span className="text-slate-400">
                            Calcolato: {new Date(company.lastAnalysisDate).toLocaleDateString('it-IT')}
                          </span>
                        </div>
                      )}
                    </>
                  )}

                  {/* MCC Rating Summary Pill: sempre visibile, "Da Calcolare" se non ancora fatto */}
                  {(() => {
                    const isDelegatedToClient = company.mccRatingRequest && company.mccRatingRequest.status !== 'confirmed';
                    const isSuspended = Boolean(company.mccRatingLock) && (
                      Boolean(company.mccRatingDraft) ||
                      (nowTick - new Date(company.mccRatingLock!.startedAt).getTime() > 20 * 60 * 1000)
                    );
                    return (
                      <div className="pt-1.5 border-t border-[#D6DCD4]/60 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700 font-medium flex items-center gap-1 text-[11px]">
                            <Gauge className="w-3.5 h-3.5 text-[#1F3A5F]" />
                            <span>Rating MCC:</span>
                          </span>
                          {company.mccRatingAnalysis ? (
                            <span className={`font-mono font-bold text-[10px] px-2 py-0.5 rounded border ${
                              company.mccRatingAnalysis.finalFascia <= 2
                                ? 'bg-[#ECF4EE] text-[#3C6E47] border-[#88B792]'
                                : company.mccRatingAnalysis.finalFascia === 3
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}>
                              Classe {company.mccRatingAnalysis.finalClass} (Fascia {company.mccRatingAnalysis.finalFascia})
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#1F3A5F] bg-[#1F3A5F]/10 border border-[#1F3A5F]/25 px-2 py-0.5 rounded">
                              Da Calcolare
                            </span>
                          )}
                        </div>
                        {isDelegatedToClient ? (
                          <div className="flex items-center justify-end text-[10px]">
                            <span className="font-semibold text-[#1F3A5F] bg-[#1F3A5F]/10 border border-[#1F3A5F]/25 px-1.5 py-0.5 rounded">
                              Calcolo richiesto al cliente
                            </span>
                          </div>
                        ) : isSuspended ? (
                          <div className="flex items-center justify-end gap-1.5 text-[10px]">
                            <span className="font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Calcolo sospeso
                            </span>
                            {onResumeMccRatingCalculation && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); onResumeMccRatingCalculation(company); }}
                                className="font-bold text-[#1F3A5F] hover:text-[#12202F] underline cursor-pointer"
                              >
                                Riprendi
                              </button>
                            )}
                          </div>
                        ) : company.mccRatingLock ? (
                          <div className="flex items-center justify-end text-[10px]">
                            <span className="font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Calcolo in corso da {company.mccRatingLock.byUserEmail}
                            </span>
                          </div>
                        ) : company.mccRatingAnalysis?.date && (
                          <div className="flex items-center justify-end text-[10px] text-slate-500">
                            <span className="text-slate-400">
                              Calcolato: {company.mccRatingAnalysis.date}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Company Size (Dimensione d'Impresa) Summary Pill: sempre visibile */}
                  {(() => {
                    const isDelegatedToClient = company.companySizeRequest && company.companySizeRequest.status !== 'confirmed';
                    // "Sospeso" quando il blocco è più vecchio di 20 minuti (con o senza bozza
                    // salvata: se la scheda del browser è stata chiusa prima che scattasse il
                    // salvataggio automatico, non c'è una bozza da recuperare, ma il blocco va
                    // comunque liberato per il resto del team) oppure quando esiste già una bozza
                    // sospesa esplicita, anche se il blocco è più recente di 20 minuti.
                    const isSuspended = Boolean(company.companySizeLock) && (
                      Boolean(company.companySizeDraft) ||
                      (nowTick - new Date(company.companySizeLock!.startedAt).getTime() > 20 * 60 * 1000)
                    );
                    return (
                      <div className="pt-1.5 border-t border-[#D6DCD4]/60 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700 font-medium flex items-center gap-1 text-[11px]">
                            <Ruler className="w-3.5 h-3.5 text-[#1F3A5F]" />
                            <span>Dimensione:</span>
                          </span>
                          {company.companySizeAnalysis ? (
                            <span className="font-mono font-bold text-[10px] px-2 py-0.5 rounded border bg-[#F0F2EF] text-[#1F3A5F] border-[#D6DCD4]">
                              {company.companySizeAnalysis.categoryLabel}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#1F3A5F] bg-[#1F3A5F]/10 border border-[#1F3A5F]/25 px-2 py-0.5 rounded">
                              Da Calcolare
                            </span>
                          )}
                        </div>
                        {isDelegatedToClient ? (
                          <div className="flex items-center justify-end text-[10px]">
                            <span className="font-semibold text-[#1F3A5F] bg-[#1F3A5F]/10 border border-[#1F3A5F]/25 px-1.5 py-0.5 rounded">
                              Calcolo richiesto al cliente
                            </span>
                          </div>
                        ) : isSuspended ? (
                          <div className="flex items-center justify-end gap-1.5 text-[10px]">
                            <span className="font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Calcolo sospeso
                            </span>
                            {onResumeCompanySizeCalculation && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); onResumeCompanySizeCalculation(company); }}
                                className="font-bold text-[#1F3A5F] hover:text-[#12202F] underline cursor-pointer"
                              >
                                Riprendi
                              </button>
                            )}
                          </div>
                        ) : company.companySizeLock ? (
                          <div className="flex items-center justify-end text-[10px]">
                            <span className="font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Calcolo in corso da {company.companySizeLock.byUserEmail}
                            </span>
                          </div>
                        ) : company.companySizeAnalysis?.date && (
                          <div className="flex items-center justify-end text-[10px] text-slate-500">
                            <span className="text-slate-400">
                              Calcolato: {company.companySizeAnalysis.date}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Notes snippet: esclude la nota automatica "Aggiunta da ... il [data]" generata alla
                      creazione dell'azienda, che non e' un appunto scritto dall'utente ma solo la
                      data di inserimento nel portfolio - non deve comparire qui. */}
                  {company.notes && !/^Aggiunta (da|dal collaboratore)/.test(company.notes) && (
                    <p className="text-[11px] text-slate-500 italic line-clamp-2 pt-0.5 border-t border-[#D6DCD4]/60">
                      &quot;{company.notes}&quot;
                    </p>
                  )}
                </div>

                {/* Card Footer: Quick Actions */}
                <div className="p-2.5 bg-white border-t border-[#D6DCD4] grid grid-cols-2 gap-1.5">
                  {isCalculated ? (
                    <button
                      id={`btn-view-deminimis-${company.id}`}
                      type="button"
                      onClick={() => onSelectCompany(company)}
                      className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] active:bg-[#0F1E33] text-white transition shadow-2xs cursor-pointer truncate"
                      title="Visualizza il calcolo De Minimis precedentemente eseguito"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">De Minimis</span>
                    </button>
                  ) : (
                    <button
                      id={`btn-calc-deminimis-${company.id}`}
                      type="button"
                      onClick={() => onSelectCompany(company)}
                      className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] active:bg-[#0F1E33] text-white transition shadow-2xs cursor-pointer truncate"
                      title="Avvia il calcolo De Minimis per questa azienda"
                    >
                      <Calculator className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">De Minimis</span>
                    </button>
                  )}

                  {/* Rating MCC Action Button */}
                  <button
                    id={`btn-mcc-rating-${company.id}`}
                    type="button"
                    onClick={() => onViewMccRating && onViewMccRating(company)}
                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#12202F] hover:bg-[#1C3249] active:bg-black text-white transition shadow-2xs cursor-pointer truncate"
                    title="Visualizza o calcola il Rating Mediocredito Centrale (MCC L. 662/96)"
                  >
                    <Gauge className="w-3.5 h-3.5 text-[#B8862E] shrink-0" />
                    <span className="truncate">Rating MCC</span>
                  </button>

                  <button
                    id={`btn-simest-simulations-${company.id}`}
                    type="button"
                    onClick={() => {
                      if (onSelectCompanyForSimest) {
                        onSelectCompanyForSimest(company);
                      } else if (onViewSimestSimulation) {
                        onViewSimestSimulation(company);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white transition shadow-2xs cursor-pointer truncate"
                    title="Visualizza e gestisci le valutazioni SIMEST Fondo 394 per questa azienda"
                  >
                    <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      SIMEST
                      {(() => {
                        const count = getSimestAnalysesList(company).length;
                        return count > 0 ? ` (${count})` : '';
                      })()}
                    </span>
                  </button>

                  {/* Check-list documentale Button */}
                  <button
                    id={`btn-checklist-${company.id}`}
                    type="button"
                    onClick={() => onViewChecklist && onViewChecklist(company)}
                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#223E28] text-white transition shadow-2xs cursor-pointer truncate"
                    title="Fascicolo e check-list documentale per questa azienda"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Check-list</span>
                  </button>

                  {/* Calcolo Dimensione d'Impresa Button */}
                  <button
                    id={`btn-company-size-${company.id}`}
                    type="button"
                    onClick={() => onViewCompanySize && onViewCompanySize(company)}
                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#1F3A5F] hover:bg-[#162B47] active:bg-[#0F1E33] text-white transition shadow-2xs cursor-pointer truncate"
                    title="Visualizza o calcola la Dimensione d'Impresa (Racc. 2003/361/CE) per questa azienda"
                  >
                    <Ruler className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Calcolo Dimensione</span>
                  </button>

                  {/* Check List DNSH Button */}
                  <button
                    id={`btn-dnsh-${company.id}`}
                    type="button"
                    onClick={() => onViewDnsh && onViewDnsh(company)}
                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-bold bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#223E28] text-white transition shadow-2xs cursor-pointer truncate"
                    title="Check list DNSH (Do No Significant Harm) per questa azienda"
                  >
                    <Leaf className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      DNSH
                      {(() => {
                        const count = Object.keys(company.dnshAssessments || {}).length;
                        return count > 0 ? ` (${count})` : '';
                      })()}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Conferma Eliminazione Azienda */}
      {companyToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">Rimuovere l'azienda dal portfolio?</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Stai per eliminare definitivamente <strong className="text-slate-800">{companyToDelete.companyName}</strong> (P.IVA/CF: <span className="font-mono">{companyToDelete.vatNumber}</span>). Questa azione non può essere annullata.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCompanyToDelete(null)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!canUserDeleteCompany(companyToDelete, currentUser, allUsers)) {
                    setCompanyToDelete(null);
                    return;
                  }
                  onDeleteCompany(companyToDelete.id);
                  if (newlyAddedCompany?.id === companyToDelete.id) {
                    setNewlyAddedCompany(null);
                    setCfSuccessFeedback(null);
                  }
                  setCompanyToDelete(null);
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white shadow-2xs transition cursor-pointer"
              >
                Elimina Definitivamente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Gestione Accesso e Condivisione Collaboratori */}
      {sharingCompany && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <Share2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Accesso Collaboratori
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    {sharingCompany.companyName} &bull; <span className="font-mono">{sharingCompany.vatNumber}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSharingCompany(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 text-indigo-900 text-xs leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">
                    Concedi o revoca l'accesso a questa azienda ai collaboratori del tuo studio.
                  </p>
                  <p className="text-[11px] text-indigo-700/80 mt-0.5">
                    I collaboratori selezionati potranno visualizzare la pratica, eseguire il calcolo De Minimis e predisporre le domande agevolative.
                  </p>
                </div>
              </div>

              {/* Batch Actions & Counter */}
              {myCollaborators.length > 0 && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="text-xs font-semibold text-slate-600">
                    Collaboratori abilitati:{' '}
                    <span className="text-indigo-600 font-bold">
                      {((sharingCompany.sharedWithCollaboratorIds || []).filter(id => myCollaborators.some(c => c.id === id))).length}
                    </span>{' '}
                    su {myCollaborators.length}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleGrantAllAccess}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer"
                      title="Concedi accesso a tutti i collaboratori"
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>Concedi a Tutti</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRevokeAllAccess}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition cursor-pointer"
                      title="Revoca accesso a tutti i collaboratori"
                    >
                      <UserMinus className="w-3 h-3" />
                      <span>Revoca a Tutti</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Collaborators List */}
              {myCollaborators.length === 0 ? (
                <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <Users className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">Nessun collaboratore registrato nello studio</p>
                  <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                    Aggiungi dei collaboratori dal pannello &quot;Collaboratori&quot; per poter condividere le aziende del tuo portfolio.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                  {myCollaborators.map(collab => {
                    const hasAccess = Boolean(
                      sharingCompany.sharedWithCollaboratorIds &&
                      sharingCompany.sharedWithCollaboratorIds.includes(collab.id)
                    );

                    return (
                      <div
                        key={collab.id}
                        className={`p-3 flex items-center justify-between gap-3 transition ${
                          hasAccess ? 'bg-indigo-50/30' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                            hasAccess 
                              ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' 
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}>
                            {collab.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {collab.name}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono truncate">
                              {collab.email}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleToggleCollaboratorAccess(collab.id)}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                            hasAccess
                              ? 'bg-emerald-600 text-white hover:bg-rose-600 shadow-2xs group'
                              : 'bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200'
                          }`}
                          title={hasAccess ? 'Clicca per revocare la concessione' : 'Clicca per concedere l\'accesso'}
                        >
                          {hasAccess ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 group-hover:hidden" />
                              <UserMinus className="w-3.5 h-3.5 hidden group-hover:inline" />
                              <span className="group-hover:hidden">Accesso Concesso</span>
                              <span className="hidden group-hover:inline">Revoca Accesso</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5 text-slate-500" />
                              <span>Concedi Accesso</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setSharingCompany(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-md transition cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Simulazioni SIMEST */}
      <SimestSimulationsModal
        company={selectedSimestCompany}
        isOpen={Boolean(selectedSimestCompany)}
        onClose={() => setSelectedSimestCompany(null)}
        onViewSimulation={(comp, sim) => {
          if (onViewSimestSimulation) {
            onViewSimestSimulation(comp, sim);
          }
        }}
        onNewSimulation={(comp) => {
          if (onNewSimestSimulation) {
            onNewSimestSimulation(comp);
          }
        }}
        canCreateSimestSimulation={canCreateSimestSimulation}
      />
    </div>
  );
};
