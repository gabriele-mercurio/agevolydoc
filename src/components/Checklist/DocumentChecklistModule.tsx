import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Building2,
  Search,
  Plus,
  Check,
  Calendar,
  Trash2,
  FileText,
  Download,
  Upload,
  RotateCcw,
  Printer,
  CheckCircle,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  X,
  Loader2,
  ChevronRight,
  FileSpreadsheet,
  Layers,
  FolderOpen,
  FolderCheck,
  Edit3,
  Lock,
  Unlock,
  Briefcase,
  ClipboardCheck,
  ShieldCheck,
  UserPlus,
  Mail,
  FileCode,
  Eye,
  Send,
  FileCheck,
  Sparkles,
  Archive,
  ArrowRight,
  Info,
  ExternalLink,
  MessageSquare,
  Paperclip,
  ChevronDown,
  FolderKanban,
  Users,
  UserCheck,
  UserMinus,
  BookmarkPlus,
  BookmarkCheck,
  Bookmark,
  FileStack,
  HelpCircle,
  History
} from 'lucide-react';
import { ClientEmailWithAccess, findClientByEmail, hasClientAccessed } from '../common/ClientAccessMark';
import {
  AppUser,
  ManagedCompany,
  EnterpriseEntity,
  CompanyDocumentChecklist,
  ChecklistDocumentItem,
  DocumentAttachedFile,
  CompanyMasterDocument,
  ChecklistCustomTemplateItem,
  ProjectPhaseType,
  ProjectRecord,
  BandoRecord,
  BandoPhaseKey,
  ContractRecord,
} from '../../types';
import {
  subscribeToContracts,
  setProjectContract,
  setProjectUploadNotify,
  subscribeToBandi,
  getBandoTemplate,
  addBandoProposal,
  getBandoProposalsForChecklist,
  clearPendingBandoProposals,
  saveChecklistToFirestore,
  applyClientChecklistItemOperation,
  subscribeToProjects,
  createProjectInFirestore,
  runProjectAction,
  syncProjectAccess,
  deleteChecklistFromFirestore,
  isLostFile,
  openAttachedFile,
  initChecklistDriveFolder,
  syncDriveAccessLater,
  isRemovedMasterFile,
  subscribeToChecklists,
  createManagedUser,
} from '../../firebase';
import { lookupCompanyOnly } from '../../utils/rnaFetcher';
import { resolveOwnerForCompanyCreation, getCollaboratorPermissions, canAssignCompanies, hasFullAccess, toChecklistRefs, companyConsultantIds, clientCompanies } from '../../utils/accessControl';
import { bandoPhaseFor, bandoPhaseLabel, diffChecklistAgainstTemplate, withoutIgnoredChanges } from '../../utils/bandi';
import { DEFAULT_CHECKLIST_TEMPLATE, CATEGORY_INFO, normalizeCategory, isDocumentExpired } from './checklistTemplate';
import { AccessLinkModal, AccessLinkNotice } from '../common/AccessLinkModal';
import { UploadDocumentModal, FileUploadTarget } from './UploadDocumentModal';
import { ClientChecklistView } from './ClientChecklistView';
import { ChecklistActivityModal } from './ChecklistActivityModal';
import { ProjectPanel } from './ProjectPanel';
import { CompanyProjectsTable } from './CompanyProjectsTable';
import {
  createProject, openPhaseAction, closePhaseAction, approveAction, disburseAction, closeProjectAction, completeSubmittedAction,
  unlockAction, correctAmountsAction, undoLastStepAction, undoableStep, phaseLabel, LifecycleResult,
} from '../../utils/projectLifecycle';

// Helper date formatting
const formatDateIt = (dateString?: string | null): string => {
  if (!dateString) return '—';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateString)) return dateString;
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return dateString;
  }
};

const getTodayFormattedIt = (): string => {
  const d = new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

// Helper per convertire date di apertura (GG/MM/AAAA o ISO) in timestamp per ordinamento
const parseDateToTimestamp = (dateStr?: string | null): number => {
  if (!dateStr) return 0;
  const str = dateStr.trim();
  if (str.includes('/')) {
    const parts = str.split('/');
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y = parseInt(parts[2], 10);
      const dt = new Date(y, m, d);
      return isNaN(dt.getTime()) ? 0 : dt.getTime();
    }
  }
  const t = new Date(str).getTime();
  return isNaN(t) ? 0 : t;
};

// Helper per estrarre il prefisso aammgg (YYMMDD) dalla data di creazione/odierna
export const getAaMmGgPrefix = (dateInput?: string | Date | null): string => {
  let d: Date;
  if (!dateInput) {
    d = new Date();
  } else if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) {
      const [day, month, year] = trimmed.split('/').map(Number);
      d = new Date(year, month - 1, day);
    } else if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      d = new Date(trimmed);
    } else {
      d = new Date(trimmed);
    }
  } else {
    d = dateInput;
  }

  if (isNaN(d.getTime())) {
    d = new Date();
  }

  const aa = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const gg = String(d.getDate()).padStart(2, '0');
  return `${aa}${mm}${gg}`;
};

// Helper per generare automaticamente il nome della check-list nel formato aammgg_nomeProgetto_Fase
export const generateChecklistName = (
  projectName: string,
  dateInput?: string | Date | null,
  phase?: string
): string => {
  const prefix = getAaMmGgPrefix(dateInput);
  const cleanProj = projectName.trim();
  const cleanPhase = (phase || '').trim();
  if (!cleanProj && !cleanPhase) return `${prefix}_`;
  if (!cleanPhase) return `${prefix}_${cleanProj}`;
  if (!cleanProj) return `${prefix}__${cleanPhase}`;
  return `${prefix}_${cleanProj}_${cleanPhase}`;
};

interface DocumentChecklistModuleProps {
  currentUser: AppUser;
  companies: ManagedCompany[];
  /** Cliente di più aziende: si vedono solo i progetti dell'azienda scelta all'accesso. */
  clientCompanyVat?: string;
  currentEntity?: EnterpriseEntity;
  onSwitchCompany?: (entity: EnterpriseEntity) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onUpdateCompany?: (company: ManagedCompany) => void;
  users?: AppUser[];
  onAddUser?: (user: AppUser) => void;
  onUpdateUser?: (user: AppUser) => void;
  onOpenChangePassword?: () => void;
  // Progetto da selezionare appena disponibile (scelto dall'elenco dei progetti).
  preferredChecklistId?: string;
  onPreferredChecklistApplied?: () => void;
}

export const DocumentChecklistModule: React.FC<DocumentChecklistModuleProps> = ({
  currentUser,
  companies,
  clientCompanyVat,
  currentEntity,
  onSwitchCompany,
  onAddCompanyToPortfolio,
  onUpdateCompany,
  users = [],
  onAddUser,
  onUpdateUser,
  onOpenChangePassword,
  preferredChecklistId,
  onPreferredChecklistApplied,
}) => {
  // Check if current user is client
  const isClientUser = currentUser.role === 'client';
  const isConsultant = currentUser.role === 'admin' || currentUser.role === 'consulente';

  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;
  const canCreateChecklists = permissions.canCreateChecklists;
  const canEditChecklistSettings = permissions.canEditChecklistSettings;
  // Eliminare un progetto è riservato ad admin e consulenti (come nelle regole Firestore): i tecnici
  // possono modificarlo ma non eliminarlo.
  const canDeleteChecklists = hasFullAccess(currentUser);
  // Per ruolo; su una check-list chiusa valgono comunque false (vedi isChecklistFrozen).
  const canManageDocsByRole = permissions.canManageChecklistDocuments;
  const canVerifyDocsByRole = permissions.canVerifyChecklistDocuments;

  // Toggle preview mode for consultant
  const [isClientPreviewMode, setIsClientPreviewMode] = useState(false);
  // Registro attività della check-list aperta: solo admin e consulenti.
  const [isActivityLogOpen, setIsActivityLogOpen] = useState(false);

  // Active Company Input state
  const [vatInput, setVatInput] = useState(() => currentEntity?.vatNumber || '');
  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(() => (currentEntity?.vatNumber ? currentEntity : null));
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isActionFeedback, setIsActionFeedback] = useState<string | null>(null);
  const lastLookedUpVatRef = useRef<string>(currentEntity?.vatNumber || '');

  // Filter & Search states for the checklist
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('ALL');
  const [searchDocTerm, setSearchDocTerm] = useState<string>('');

  // Modal states
  const [isPortfolioAlertModalOpen, setIsPortfolioAlertModalOpen] = useState(false);
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null);

  const handleCancelChecklistModal = () => {
    setIsChecklistModalOpen(false);
  };
  const [modalChecklistName, setModalChecklistName] = useState('');
  const [modalProjectName, setModalProjectName] = useState('');
  const [modalPhaseOption, setModalPhaseOption] = useState<'Domanda' | 'Erogazione Intermedia' | 'Erogazione Finale' | 'Altro'>('Domanda');
  const [modalCustomPhase, setModalCustomPhase] = useState('');
  const [modalClientEmails, setModalClientEmails] = useState('');
  const [modalStatus, setModalStatus] = useState<'aperta' | 'chiusa'>('aperta');
  const [modalCreatedAt, setModalCreatedAt] = useState('');
  const [modalClosedAt, setModalClosedAt] = useState('');
  const [modalAssignedCollaboratorIds, setModalAssignedCollaboratorIds] = useState<string[]>([]);
  // Nuova fase: assegnatario ereditato dalla fase precedente del progetto (null se non c'è).
  const [modalInheritedAssignee, setModalInheritedAssignee] = useState<{ phaseId: string; userId: string } | null>(null);
  // Apertura di una nuova fase di un progetto esistente (null = nuovo progetto o modifica).
  const [modalPhase, setModalPhase] = useState<{ projectId: string; type: ProjectPhaseType; number?: number } | null>(null);
  // Progetti (fasi, stati, importi): una check-list per fase, collegata con projectId.
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  useEffect(() => {
    if (currentUser.role === 'client') return;
    return subscribeToProjects(setProjects, currentUser);
  }, [currentUser]);

  // Bandi ingegnerizzati (pagina Bandi): creando un progetto si sceglie il bando e ogni fase parte
  // dalla sua check-list modello per quella fase, se c'è, altrimenti dalla check-list di default.
  const [bandi, setBandi] = useState<BandoRecord[]>([]);
  useEffect(() => subscribeToBandi(setBandi, currentUser), [currentUser.id, currentUser.role]);
  const [selectedBandoId, setSelectedBandoId] = useState<string>('');

  // Contratti (solo admin e consulenti): un progetto si può associare a un contratto della sua
  // azienda, non già usato da un altro progetto.
  const [contracts, setContracts] = useState<ContractRecord[]>([]);
  useEffect(() => subscribeToContracts(setContracts, currentUser), [currentUser.id, currentUser.role]);
  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const contractOptionsFor = (companyVat: string | undefined, projectId?: string): ContractRecord[] => {
    if (!hasFullAccess(currentUser)) return [];
    const norm = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const vat = norm(companyVat);
    if (!vat) return [];
    const usedElsewhere = new Set(projects.filter(p => p.id !== projectId && p.contractId).map(p => p.contractId));
    return contracts
      .filter(c => norm(c.companyVat) === vat && !usedElsewhere.has(c.id))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  };

  // Quick Collaborator Assignment Modal state
  const [assigningChecklistForCollaborators, setAssigningChecklistForCollaborators] = useState<CompanyDocumentChecklist | null>(null);
  const [selectedCollabIdsForAssignment, setSelectedCollabIdsForAssignment] = useState<string[]>([]);
  const [assignCollabSearch, setAssignCollabSearch] = useState('');

  // Utenti a cui assegnare un fascicolo (fase): tutto il personale attivo (amministratori,
  // consulenti, tecnici). Assegna solo l'amministratore, a una sola persona.
  const availableCollaborators = useMemo(() => {
    if (currentUser.role !== 'admin') return [];
    return (users || [])
      .filter(u => u.role !== 'client' && u.status !== 'sospeso')
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'it'));
  }, [users, currentUser]);
  const ASSIGNEE_ROLE_LABELS: Record<string, string> = { admin: 'Amministratore', consulente: 'Consulente', collaboratore: 'Tecnico', client: 'Cliente' };

  // Link di accesso dei nuovi clienti da inoltrare a mano (se l'email di invito non è partita)
  const [accessLinkNotices, setAccessLinkNotices] = useState<AccessLinkNotice[]>([]);

  // Guardia sincrona anti-doppio-submit sul salvataggio della check-list (un ref, non uno state,
  // perché deve bloccare un secondo click nello stesso tick prima che React possa ri-renderizzare)
  const isSavingChecklistRef = useRef(false);
  const [isSavingChecklist, setIsSavingChecklist] = useState(false);

  // Upload modal state
  const [uploadModalDoc, setUploadModalDoc] = useState<ChecklistDocumentItem | null>(null);
  const [uploadModalTarget, setUploadModalTarget] = useState<FileUploadTarget>('uploaded');

  // Add Custom Document Modal state
  const [isAddDocModalOpen, setIsAddDocModalOpen] = useState(false);
  const [addDocCategory, setAddDocCategory] = useState<'SOCIETARI' | 'PROGETTO'>('PROGETTO');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocDescription, setNewDocDescription] = useState('');
  const [newDocNotes, setNewDocNotes] = useState('');
  const [newDocRequired, setNewDocRequired] = useState(true);
  const [newDocRequiresSignature, setNewDocRequiresSignature] = useState(false);
  const [newDocExpiryDate, setNewDocExpiryDate] = useState('');
  const [newDocDraftFileName, setNewDocDraftFileName] = useState('');
  const [newDocDraftFile, setNewDocDraftFile] = useState<File | null>(null);
  const [newDocDraftFileDataUrl, setNewDocDraftFileDataUrl] = useState<string | undefined>(undefined);
  const [newDocDraftFileSize, setNewDocDraftFileSize] = useState<number | undefined>(undefined);
  const [newDocDraftFileType, setNewDocDraftFileType] = useState<string | undefined>(undefined);
  const [isDraftDragOver, setIsDraftDragOver] = useState<boolean>(false);
  const draftFileInputRef = useRef<HTMLInputElement>(null);

  // Synchronize when currentEntity changes from external source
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

  // Find company in Portfolio
  const matchedPortfolioCompany = useMemo(() => {
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat]);

  const isCompanyInPortfolio = Boolean(matchedPortfolioCompany);

  // Lista ordinata delle aziende accessibili nel portafoglio dell'utente
  const sortedPortfolioCompanies = useMemo(() => {
    return [...companies].sort((a, b) =>
      (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' })
    );
  }, [companies]);

  // Calcola il valore selezionato nel menu a tendina
  const selectedDropdownVat = useMemo(() => {
    const currentClean = (cleanVat || currentEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!currentClean) return '';
    const match = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === currentClean || aVat === currentClean;
    });
    return match ? (match.vatNumber || match.applicant?.vatNumber || '') : '';
  }, [cleanVat, currentEntity?.vatNumber, companies]);

  // Selezione diretta da menu a tendina
  const handleSelectCompanyFromDropdown = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const chosenVat = e.target.value;
    if (!chosenVat) {
      setVatInput('');
      setDetectedCompany(null);
      lastLookedUpVatRef.current = '';
      if (onSwitchCompany) {
        onSwitchCompany({
          id: 'ent_' + Date.now(),
          companyName: '',
          vatNumber: '',
          atecoCode: '',
          city: '',
          relationship: 'richiedente',
          isMainApplicant: true,
        });
      }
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
      const entity = matched.applicant || {
        id: matched.id,
        companyName: matched.companyName,
        vatNumber: matched.vatNumber,
        atecoCode: matched.atecoCode || '',
        city: matched.city || '',
        relationship: 'richiedente',
        isMainApplicant: true,
      };
      setDetectedCompany(entity);
      if (onSwitchCompany) {
        onSwitchCompany(entity);
      }
      setError(null);
    }
  };

  // Storage key for multi-checklists of the active company
  const checklistsStorageKey = useMemo(() => {
    const keyId = cleanVat || detectedCompany?.vatNumber || 'global_default';
    return `fa_suite_company_checklists_${keyId}`;
  }, [cleanVat, detectedCompany?.vatNumber]);

  // Helper to extract all company-connected corporate documents (from company masterDocuments AND from all previous checklists of the company)
  const getCompanyCorporateDocuments = (
    company?: ManagedCompany | null,
    companyChecklists: CompanyDocumentChecklist[] = []
  ): CompanyMasterDocument[] => {
    const map = new Map<string, CompanyMasterDocument>();

    // 1. Seed from company.masterDocuments if present
    if (company?.masterDocuments && Array.isArray(company.masterDocuments)) {
      company.masterDocuments.forEach(md => {
        if (md && md.file) {
          const docKey = (md.documentKey || md.title || '').trim().toLowerCase();
          if (docKey) {
            map.set(docKey, { ...md, isVerified: false });
          }
          if (md.title) {
            map.set(md.title.trim().toLowerCase(), { ...md, isVerified: false });
          }
        }
      });
    }

    // 2. Le check-list precedenti della STESSA azienda (per P.IVA): quelle di altre aziende rimaste in
    // memoria non devono mai passare documenti, file o scadenze a questa.
    const vatOf = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const companyVat = vatOf(company?.vatNumber || company?.applicant?.vatNumber);
    const allCompanyChecklists = companyVat
      ? [...companyChecklists, ...(company?.documentChecklists || [])].filter(chk => chk && vatOf(chk.companyVat) === companyVat)
      : [];

    allCompanyChecklists.forEach(chk => {
      if (!chk || !Array.isArray(chk.items)) return;
      (chk.items || []).forEach(item => {
        // Document must be in category SOCIETARI or marked as isMasterCompanyDoc
        const isCorporate = item.category === 'SOCIETARI' || item.isMasterCompanyDoc;
        if (isCorporate && item.uploadedFile && !isRemovedMasterFile(company, item.uploadedFile)) {
          const keyIdentifier = (item.key || '').trim().toLowerCase();
          const titleIdentifier = (item.title || '').trim().toLowerCase();

          const existing = (keyIdentifier && map.get(keyIdentifier)) || (titleIdentifier && map.get(titleIdentifier));
          const currentFileDate = new Date(item.uploadedFile.uploadedAt || item.updatedAt || 0).getTime();
          const existingFileDate = existing ? new Date(existing.file?.uploadedAt || existing.updatedAt || 0).getTime() : 0;

          // If not existing yet or if item in this checklist is newer
          if (!existing || currentFileDate >= existingFileDate) {
            const masterDoc: CompanyMasterDocument = {
              id: 'mdoc_' + (item.key || Math.random().toString(36).substring(2, 8)),
              documentKey: item.key || item.id,
              title: item.title,
              category: 'SOCIETARI',
              file: item.uploadedFile,
              updatedAt: item.uploadedFile.uploadedAt || item.updatedAt || new Date().toISOString(),
              expiryDate: item.expiryDate || existing?.expiryDate,
              isVerified: false, // Per la nuova checklist deve essere in stato "Da Verificare"
              notes: item.notes || existing?.notes || 'Documento societario precaricato dall\'archivio aziendale (da verificare)',
            };
            if (keyIdentifier) map.set(keyIdentifier, masterDoc);
            if (titleIdentifier) map.set(titleIdentifier, masterDoc);
          }
        }
      });
    });

    return Array.from(new Set(map.values()));
  };

  // Master documents inherited helper (used for default template)
  const inheritMasterDocumentsForTemplate = (
    templateList: typeof DEFAULT_CHECKLIST_TEMPLATE,
    companyMasterDocs: CompanyMasterDocument[] = []
  ): ChecklistDocumentItem[] => {
    return templateList.map(t => {
      // Find matching master document for company if exists
      const matchedMaster = companyMasterDocs.find(
        m => (m.documentKey && t.key && m.documentKey.toLowerCase() === t.key.toLowerCase()) ||
             (m.title && t.title && m.title.toLowerCase().trim() === t.title.toLowerCase().trim())
      );

      // Un file mai salvato (vedi isLostFile) non si riporta: il documento resta da caricare.
      if (matchedMaster && matchedMaster.file && !isLostFile(matchedMaster.file)) {
        return {
          ...t,
          status: 'da_verificare' as const, // Automatically inherited in 'da_verificare' as per specification!
          uploadedFile: matchedMaster.file,
          expiryDate: matchedMaster.expiryDate,
          isMasterCompanyDoc: true,
          isVerifiedByConsultant: false, // Mandatory: 'da_verificare' on new checklist
          notes: matchedMaster.notes || 'Documento societario precaricato dall\'archivio aziendale (da verificare)',
        };
      }

      return {
        ...t,
        status: 'da_compilare' as const, // Initial default state: 'da_compilare'
        notes: '',
      };
    });
  };

  // Helper to extract sanitized items for a reusable template (preserves properties, notes, and draftFiles; excludes company-specific uploaded/signed files)
  const cleanItemsForTemplate = (items: ChecklistDocumentItem[]): ChecklistCustomTemplateItem[] => {
    return (items || []).map(item => ({
      id: 'tpl_item_' + (item.key || Math.random().toString(36).substring(2, 8)),
      key: item.key,
      category: item.category,
      title: item.title,
      description: item.description || '',
      required: Boolean(item.required),
      requiresSignature: Boolean(item.requiresSignature),
      isMasterCompanyDoc: Boolean(item.isMasterCompanyDoc),
      notes: item.notes || '',
      draftFile: item.draftFile ? { ...item.draftFile } : undefined, // Preserva la bozza/format fac-simile!
      // NB: la scadenza NON fa parte del template: appartiene al singolo documento caricato di una
      // specifica azienda e, se salvata qui, verrebbe copiata nelle checklist di altri clienti.
    }));
  };

  // Helper to initialize documents from a custom template:
  // Same document set, same properties, same drafts, NO uploaded files EXCEPT corporate documents directly linked to the company
  const inheritMasterDocumentsFromCustomTemplate = (
    templateItems: ChecklistCustomTemplateItem[],
    companyMasterDocs: CompanyMasterDocument[] = []
  ): ChecklistDocumentItem[] => {
    return templateItems.map(item => {
      const newDocId = 'doc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);

      // Check if this document is a corporate/master doc already available for this specific company
      const isCorporate = item.isMasterCompanyDoc || item.category === 'SOCIETARI';
      const matchedMaster = isCorporate
        ? companyMasterDocs.find(
            m => (m.documentKey && item.key && m.documentKey.toLowerCase() === item.key.toLowerCase()) ||
                 (m.title && item.title && m.title.toLowerCase().trim() === item.title.toLowerCase().trim())
          )
        : null;

      // Un file mai salvato (vedi isLostFile) non si riporta: il documento resta da caricare.
      if (matchedMaster && matchedMaster.file && !isLostFile(matchedMaster.file)) {
        return {
          id: newDocId,
          key: item.key,
          category: item.category,
          title: item.title,
          description: item.description,
          required: item.required,
          requiresSignature: item.requiresSignature,
          isMasterCompanyDoc: true,
          sourceItemId: item.id,
          status: 'da_verificare' as const, // Automatically inherited as 'da_verificare' from company master!
          isVerifiedByConsultant: false, // Mandatory: 'da_verificare' on new checklist
          uploadedFile: matchedMaster.file, // Directly linked company file
          expiryDate: matchedMaster.expiryDate,
          notes: matchedMaster.notes || item.notes || 'Documento societario precaricato dall\'archivio aziendale (da verificare)',
          draftFile: item.draftFile ? { ...item.draftFile } : undefined,
          updatedAt: new Date().toISOString(),
        };
      }

      // For all other documents (project-specific docs and unlinked corporate docs):
      // Same properties, same drafts, but WITHOUT any uploaded file
      return {
        id: newDocId,
        key: item.key,
        category: item.category,
        title: item.title,
        description: item.description,
        required: item.required,
        requiresSignature: item.requiresSignature,
        isMasterCompanyDoc: item.isMasterCompanyDoc,
        sourceItemId: item.id,
        status: 'da_compilare' as const, // Blank state ready for collection
        notes: item.notes || '',
        draftFile: item.draftFile ? { ...item.draftFile } : undefined, // Preserva la bozza/format fac-simile!
        expiryDate: undefined, // La scadenza appartiene al documento caricato, mai al template
        uploadedFile: undefined, // NO uploaded file from previous company!
        signedFile: undefined, // NO signed file from previous company!
        isVerifiedByConsultant: false,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  // Chiusa una fase di un progetto con bando: le differenze tra la sua check-list e il modello del
  // bando diventano modifiche proposte nella pagina del bando (le decidono admin e consulenti).
  /**
   * Manda al bando le differenze tra la check-list della fase e il modello, come modifiche proposte:
   * alla chiusura della fase oppure prima, con "Proponi al modello del bando" (beforeClosing).
   * Admin e consulenti (che leggono le proposte) sostituiscono quelle ancora da decidere della stessa
   * fase e non ripropongono quelle già ignorate. Restituisce quante modifiche ha inviato.
   */
  const proposeBandoChanges = async (project: ProjectRecord, phaseId: string, beforeClosing = false): Promise<number> => {
    const chk = checklists.find(c => c.id === phaseId);
    const phase = bandoPhaseFor(chk?.phaseType);
    if (!project.bandoId || !chk || !phase || !bandi.some(b => b.id === project.bandoId)) return 0;
    try {
      const template = await getBandoTemplate(project.bandoId, phase);
      let changes = diffChecklistAgainstTemplate(chk.items, template?.items || []);
      if (hasFullAccess(currentUser)) {
        const previous = await getBandoProposalsForChecklist(project.bandoId, chk.id);
        changes = withoutIgnoredChanges(changes, previous);
        await clearPendingBandoProposals(project.bandoId, previous);
      }
      if (changes.length === 0) return 0;
      const now = new Date().toISOString();
      const techNames = (chk.assignedCollaboratorIds || []).map(id => users.find(u => u.id === id)?.name).filter(Boolean).join(', ');
      await addBandoProposal({
        id: `prop_${phaseId}_${Date.now()}`,
        bandoId: project.bandoId,
        phase,
        projectId: project.id,
        projectTitle: project.title,
        companyName: project.companyName,
        checklistId: chk.id,
        checklistName: chk.name,
        closedAt: now,
        closedByName: currentUser.name || currentUser.email,
        ...(techNames ? { technicianNames: techNames } : {}),
        ...(beforeClosing ? { beforeClosing: true } : {}),
        changes,
        createdAt: now,
      });
      return changes.length;
    } catch (err) {
      console.warn('Proposta di modifiche al modello del bando non registrata', err);
      if (beforeClosing) throw err;
      return 0;
    }
  };

  const [isProposingToBando, setIsProposingToBando] = useState(false);
  const handleProposeToBando = async () => {
    if (!activeProject || !activeChecklist || isProposingToBando) return;
    setIsProposingToBando(true);
    try {
      const sent = await proposeBandoChanges(activeProject, activeChecklist.id, true);
      setSuccessMessage(sent > 0
        ? `${sent} ${sent === 1 ? 'modifica inviata' : 'modifiche inviate'} al modello del bando: si accettano dalla pagina del bando (Misure agevolative > Bandi).`
        : 'La check-list coincide già con il modello del bando (o le differenze sono già state ignorate): niente da inviare.');
      setTimeout(() => setSuccessMessage(null), 6000);
    } catch {
      setError('Invio al modello del bando non riuscito. Riprova.');
      setTimeout(() => setError(null), 5000);
    } finally {
      setIsProposingToBando(false);
    }
  };

  // Helper to detect test or legacy dummy default checklist placeholder
  const isTestOrLegacyChecklist = (chk: CompanyDocumentChecklist): boolean => {
    if (!chk || !chk.id) return true;
    if (chk.id === 'chk_sample_default' || chk.id === 'default_sample' || chk.id === 'test_legacy_placeholder') {
      return true;
    }
    return false;
  };

  // Helper to determine if a checklist is accessible/managed by the current user (consultant, collaborator, admin)
  const isChecklistCreatedByCurrentUser = (chk: CompanyDocumentChecklist, user: AppUser): boolean => {
    if (!user) return false;
    if (user.role === 'client') return false;
    if (isTestOrLegacyChecklist(chk)) return false;
    if (hasFullAccess(user)) return true;

    // Tecnico: SOLO i progetti a cui è assegnato. Né quelli che ha creato né quelli delle aziende
    // del suo portfolio (chi crea un progetto da tecnico ne diventa assegnatario).
    return (Array.isArray(chk.assignedCollaboratorIds) && chk.assignedCollaboratorIds.includes(user.id)) ||
      (Array.isArray(user.assignedChecklistIds) && user.assignedChecklistIds.includes(chk.id));
  };

  // Helper to deduplicate checklists by ID to guarantee unique React keys and state integrity
  const deduplicateChecklists = (list: CompanyDocumentChecklist[]): CompanyDocumentChecklist[] => {
    if (!Array.isArray(list)) return [];
    const map = new Map<string, CompanyDocumentChecklist>();
    list.forEach(chk => {
      if (!chk || !chk.id || isTestOrLegacyChecklist(chk)) return;
      if (!Array.isArray(chk.items)) {
        // Un semplice riferimento (toChecklistRefs: id, P.IVA, tecnici), arrivato per esempio dalla copia
        // locale del browser, non è un progetto da mostrare e non deve sostituire la copia completa.
        if (!chk.name) return;
        // Progetto senza elenco dei documenti: si mostra con l'elenco vuoto invece di rompere la pagina.
        chk = { ...chk, items: [] };
      }
      map.set(chk.id, chk);
    });
    return Array.from(map.values());
  };

  // Helper to merge checklists by ID preferring the latest updatedAt
  const mergeChecklistsPreferLatest = (
    listA: CompanyDocumentChecklist[],
    listB: CompanyDocumentChecklist[]
  ): CompanyDocumentChecklist[] => {
    const map = new Map<string, CompanyDocumentChecklist>();

    const processList = (list: CompanyDocumentChecklist[]) => {
      if (!Array.isArray(list)) return;
      list.forEach(chk => {
        if (!chk || !chk.id || isTestOrLegacyChecklist(chk)) return;
        const existing = map.get(chk.id);
        if (!existing) {
          map.set(chk.id, chk);
        } else {
          const dateA = new Date(existing.updatedAt || 0).getTime();
          const dateB = new Date(chk.updatedAt || 0).getTime();

          // If chk is strictly newer than existing, chk is the latest source of truth!
          if (dateB > dateA) {
            map.set(chk.id, chk);
            return;
          } else if (dateA > dateB) {
            // existing is strictly newer, retain existing
            return;
          }

          // Same date or no dates: merge items by matching id/key/title
          const allItemKeysOrIds = new Set<string>();
          (existing.items || []).forEach(it => allItemKeysOrIds.add(it.id || it.key || it.title));
          (chk.items || []).forEach(it => allItemKeysOrIds.add(it.id || it.key || it.title));

          const mergedItems: ChecklistDocumentItem[] = [];
          allItemKeysOrIds.forEach(keyOrId => {
            const itemA = (existing.items || []).find(it => (it.id && it.id === keyOrId) || (it.key && it.key === keyOrId) || it.title === keyOrId);
            const itemB = (chk.items || []).find(it => (it.id && it.id === keyOrId) || (it.key && it.key === keyOrId) || it.title === keyOrId);

            if (itemA && !itemB) {
              mergedItems.push(itemA);
            } else if (!itemA && itemB) {
              mergedItems.push(itemB);
            } else if (itemA && itemB) {
              const itemDateA = new Date(itemA.updatedAt || itemA.uploadedFile?.uploadedAt || 0).getTime();
              const itemDateB = new Date(itemB.updatedAt || itemB.uploadedFile?.uploadedAt || 0).getTime();

              if (itemDateB > itemDateA) {
                mergedItems.push(itemB);
              } else if (itemDateA > itemDateB) {
                mergedItems.push(itemA);
              } else {
                // If timestamps are identical, pick the item with uploaded/signed file if one has it
                const hasFileA = Boolean(itemA.uploadedFile || itemA.signedFile);
                const hasFileB = Boolean(itemB.uploadedFile || itemB.signedFile);
                if (hasFileB && !hasFileA) {
                  mergedItems.push(itemB);
                } else if (hasFileA && !hasFileB) {
                  mergedItems.push(itemA);
                } else {
                  mergedItems.push({ ...itemA, ...itemB });
                }
              }
            }
          });

          map.set(chk.id, {
            ...chk,
            companyVat: chk.companyVat || existing.companyVat,
            companyName: chk.companyName || existing.companyName,
            clientEmails: Array.from(new Set([...(existing.clientEmails || []), ...(chk.clientEmails || [])])),
            assignedCollaboratorIds: Array.from(new Set([...(existing.assignedCollaboratorIds || []), ...(chk.assignedCollaboratorIds || [])])),
            items: mergedItems,
            updatedAt: dateB >= dateA ? chk.updatedAt : existing.updatedAt,
          });
        }
      });
    };

    processList(listA);
    processList(listB);
    return Array.from(map.values());
  };

  // Helper to find all checklists specifically authorized for this client user
  const loadAllAuthorizedClientChecklists = (
    user: AppUser,
    allCompanies: ManagedCompany[],
    includeLocalStorage: boolean = true
  ): CompanyDocumentChecklist[] => {
    const userEmail = (user.email || '').toLowerCase().trim();
    const assignedIds = user.assignedChecklistIds || [];
    const foundChecklists: CompanyDocumentChecklist[] = [];
    const seenIds = new Set<string>();

    // 1. From all companies
    allCompanies.forEach(comp => {
      (comp.documentChecklists || []).forEach(chk => {
        if (!chk || !chk.id || !Array.isArray(chk.items) || isTestOrLegacyChecklist(chk)) return;
        const chkEmails = (chk.clientEmails || []).map(e => (e || '').toLowerCase().trim());
        const isEmailAuthorized = chkEmails.includes(userEmail);
        const isIdAssigned = assignedIds.includes(chk.id);
        if ((isEmailAuthorized || isIdAssigned) && !seenIds.has(chk.id)) {
          seenIds.add(chk.id);
          foundChecklists.push({
            ...chk,
            companyVat: chk.companyVat || comp.vatNumber,
            companyName: chk.companyName || comp.companyName,
          });
        }
      });
    });

    // 2. From all localStorage keys (solo prima del primo caricamento dal cloud: dopo, la cache locale
    // non è più una fonte, altrimenti una check-list revocata al cliente riapparirebbe da lì)
    try {
      for (let i = 0; includeLocalStorage && i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('fa_suite_company_checklists_')) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach((chk: CompanyDocumentChecklist) => {
                if (chk && chk.id && !isTestOrLegacyChecklist(chk)) {
                  const chkEmails = (chk.clientEmails || []).map(e => (e || '').toLowerCase().trim());
                  const isEmailAuthorized = chkEmails.includes(userEmail);
                  const isIdAssigned = assignedIds.includes(chk.id);
                  if ((isEmailAuthorized || isIdAssigned) && !seenIds.has(chk.id)) {
                    seenIds.add(chk.id);
                    const keyVat = key.replace('fa_suite_company_checklists_', '');
                    foundChecklists.push({
                      ...chk,
                      companyVat: chk.companyVat || (keyVat !== 'global_default' ? keyVat : undefined),
                    });
                  }
                }
              });
            }
          }
        }
      }
    } catch (e) {
      console.error('Error reading localStorage for client checklists', e);
    }

    return deduplicateChecklists(foundChecklists);
  };

  // Helper to load and merge company checklists for consultant from both Portfolio and LocalStorage
  const loadCompanyChecklistsForConsultant = (
    cleanVatKey: string,
    portfolioCompany: ManagedCompany | null,
    user: AppUser
  ): CompanyDocumentChecklist[] => {
    if (!cleanVatKey) return [];

    let portfolioList: CompanyDocumentChecklist[] = [];
    if (portfolioCompany?.documentChecklists && Array.isArray(portfolioCompany.documentChecklists)) {
      // Il documento azienda contiene ormai solo riferimenti (vedi toChecklistRefs): si usano solo
      // le eventuali copie complete rimaste da prima; i progetti arrivano dalla collezione `checklists`.
      portfolioList = portfolioCompany.documentChecklists.filter(chk => Array.isArray(chk?.items));
    }

    let storageList: CompanyDocumentChecklist[] = [];
    try {
      const saved = localStorage.getItem(`fa_suite_company_checklists_${cleanVatKey}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) storageList = parsed;
      }
    } catch {
      // fallback
    }

    // Merge portfolio and storage preferring the latest files/status
    const merged = mergeChecklistsPreferLatest(portfolioList, storageList);
    const userOwn = merged.filter(chk => isChecklistCreatedByCurrentUser(chk, user));
    return deduplicateChecklists(userOwn);
  };

  // State: List of Checklists for the active company or client (defaults to empty)
  const [checklists, setChecklists] = useState<CompanyDocumentChecklist[]>(() => {
    if (isClientUser) {
      return deduplicateChecklists(loadAllAuthorizedClientChecklists(currentUser, companies));
    }
    const keyId = cleanVat || currentEntity?.vatNumber;
    if (keyId) {
      return loadCompanyChecklistsForConsultant(keyId, matchedPortfolioCompany, currentUser);
    }
    return [];
  });

  // L'assegnatario di una fase lo sceglie solo l'admin: gli altri salvano quello che c'è già.
  const keepSelfAssigned = (ids: string[]): string[] => ids;

  // Selected Checklist ID
  const [selectedChecklistId, setSelectedChecklistId] = useState<string>(() => {
    return checklists[0]?.id || '';
  });

  // Progetto scelto dall'elenco: lo si seleziona quando compare tra quelli caricati per l'azienda.
  useEffect(() => {
    if (!preferredChecklistId || !checklists.some(c => c.id === preferredChecklistId)) return;
    setSelectedChecklistId(preferredChecklistId);
    onPreferredChecklistApplied?.();
  }, [preferredChecklistId, checklists]);

  // Check-list del cliente = quelle ricevute dal cloud (fonte autorevole: se il consulente ne revoca
  // una, sparisce) più, finché il cloud non ha risposto la prima volta, la cache locale e il
  // documento azienda (solo per i clienti con una richiesta di compilazione su quell'azienda).
  const clientCloudChecklistsRef = useRef<CompanyDocumentChecklist[]>([]);
  const clientCloudReadyRef = useRef(false);
  const companiesRef = useRef(companies);
  companiesRef.current = companies;
  const recomputeClientChecklists = () => {
    const fromCompanies = loadAllAuthorizedClientChecklists(currentUser, companiesRef.current, !clientCloudReadyRef.current);
    const list = deduplicateChecklists([...fromCompanies, ...clientCloudChecklistsRef.current]);
    setChecklists(list);
    setSelectedChecklistId(prev => (list.some(c => c.id === prev) ? prev : (list[0]?.id || '')));
  };

  // Reload Checklists when company changes or for client user
  useEffect(() => {
    if (isClientUser) {
      // Le check-list del cliente arrivano dalla collezione `checklists` (una per una, ciascuna con
      // la propria ACL), non più dal documento azienda, a cui un cliente non ha accesso.
      recomputeClientChecklists();
      return;
    }

    if (!cleanVat) {
      setChecklists([]);
      setSelectedChecklistId('');
      return;
    }

    const loaded = loadCompanyChecklistsForConsultant(cleanVat, matchedPortfolioCompany, currentUser);
    setChecklists(loaded);
    setSelectedChecklistId(prev => (loaded.some(c => c.id === prev) ? prev : (loaded[0]?.id || '')));

    // If portfolio company had stale checklists compared to merged, sync it back
    if (matchedPortfolioCompany && onUpdateCompany && loaded.length > 0) {
      const existingInPortfolio = matchedPortfolioCompany.documentChecklists || [];
      const otherChecklists = existingInPortfolio.filter(
        c => c && c.id && !isChecklistCreatedByCurrentUser(c, currentUser) && !loaded.some(u => u.id === c.id)
      );
      const next = deduplicateChecklists([...otherChecklists, ...loaded]);
      // Nel documento azienda si salvano solo i riferimenti (toChecklistRefs): il confronto va fatto
      // su quelli, altrimenti le copie complete risulterebbero sempre "diverse" e si riscriverebbe
      // l'azienda a ogni aggiornamento.
      if (JSON.stringify(toChecklistRefs(existingInPortfolio)) !== JSON.stringify(toChecklistRefs(next))) {
        onUpdateCompany({
          ...matchedPortfolioCompany,
          documentChecklists: next,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }, [cleanVat, matchedPortfolioCompany, isClientUser, currentUser, companies]);

  // Real-time Firestore sync for checklists
  useEffect(() => {
    clientCloudChecklistsRef.current = [];
    clientCloudReadyRef.current = false;
    const unsubscribe = subscribeToChecklists((cloudChecklists) => {
      if (!cloudChecklists) return;
      if (isClientUser) {
        const userEmailClean = (currentUser.email || '').trim().toLowerCase();
        const assignedIds = currentUser.assignedChecklistIds || [];
        clientCloudChecklistsRef.current = cloudChecklists.filter(chk =>
          (chk.clientEmails && chk.clientEmails.some(em => em.trim().toLowerCase() === userEmailClean)) ||
          assignedIds.includes(chk.id)
        );
        clientCloudReadyRef.current = true;
        recomputeClientChecklists();
        return;
      }

      if (!cleanVat) return;
      const matchingCloud = cloudChecklists.filter(chk => {
        const cVat = (chk.companyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        return cVat === cleanVat && isChecklistCreatedByCurrentUser(chk, currentUser);
      });

      if (matchingCloud.length > 0) {
        setChecklists(prev => {
          const map = new Map<string, CompanyDocumentChecklist>();
          matchingCloud.forEach(c => map.set(c.id, c));
          // Delle check-list già in memoria si tengono solo quelle dell'azienda aperta: quelle
          // dell'azienda vista prima non devono restare (né finire nei suoi documenti).
          prev.forEach(c => {
            const vat = (c.companyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
            if (!map.has(c.id) && vat === cleanVat) {
              map.set(c.id, c);
            }
          });
          const merged = Array.from(map.values());
          return deduplicateChecklists(merged);
        });
      }
    }, currentUser);
    return () => {
      unsubscribe();
    };
  }, [cleanVat, isClientUser, currentUser]);

  // Save checklists to localStorage and sync with Firestore, portfolio & masterDocuments
  const handleSaveChecklists = (rawUpdatedList: CompanyDocumentChecklist[], usersOverride?: AppUser[]) => {
    // I consulenti di ogni fase seguono quelli attuali dell'azienda (creatore + assegnati dall'admin).
    const updatedList = deduplicateChecklists(rawUpdatedList).map(chk => {
      const vat = (chk.companyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const company = vat ? companies.find(c => (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '') === vat) : undefined;
      return company ? { ...chk, companyConsultantIds: companyConsultantIds(company) } : chk;
    });
    setChecklists(updatedList);

    // Save directly to Firestore. usersOverride lets a caller that just created a new client
    // user pass the augmented list, so visibleToUserIds is computed correctly on the very first
    // write instead of omitting a user that doesn't exist yet in the `users` prop closure.
    const usersForVisibility = usersOverride || users;
    updatedList.forEach(chk => {
      saveChecklistToFirestore(chk, usersForVisibility, currentUser).catch(err => {
        console.error('Error saving checklist to Firestore', err);
      });
    });

    // 1. Update localStorage for checklistsStorageKey
    if (checklistsStorageKey && checklistsStorageKey !== 'fa_suite_company_checklists_global_default') {
      let allChecklistsForStorage: CompanyDocumentChecklist[] = [];
      try {
        const existingRaw = localStorage.getItem(checklistsStorageKey);
        if (existingRaw) {
          const parsed = JSON.parse(existingRaw);
          if (Array.isArray(parsed)) {
            allChecklistsForStorage = parsed.filter(c => c && c.id && !isChecklistCreatedByCurrentUser(c, currentUser) && !updatedList.some(u => u.id === c.id));
          }
        }
      } catch (e) {
        console.error('Error reading storage before merge', e);
      }
      const mergedAllChecklists = deduplicateChecklists([...allChecklistsForStorage, ...updatedList]);
      try {
        localStorage.setItem(checklistsStorageKey, JSON.stringify(mergedAllChecklists));
      } catch (e) {
        console.error('Error saving checklists to storage', e);
      }
    }

    // 2. Sync each checklist to its company's specific localStorage key and company record in portfolio
    updatedList.forEach(chk => {
      const compVat = chk.companyVat || cleanVat || matchedPortfolioCompany?.vatNumber || currentEntity?.vatNumber;
      const compVatClean = compVat ? compVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '') : '';

      if (compVatClean) {
        try {
          const compKey = `fa_suite_company_checklists_${compVatClean}`;
          const existingRaw = localStorage.getItem(compKey);
          let existingList: CompanyDocumentChecklist[] = existingRaw ? JSON.parse(existingRaw) : [];
          if (!Array.isArray(existingList)) existingList = [];

          const filtered = existingList.filter(c => c && c.id !== chk.id);
          const mergedCompList = [...filtered, chk];
          localStorage.setItem(compKey, JSON.stringify(mergedCompList));
        } catch (err) {
          console.error('Error syncing checklist to specific company key', err);
        }
      }

      // Also scan any other existing localStorage keys containing this checklist id
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('fa_suite_company_checklists_') && (!compVatClean || k !== `fa_suite_company_checklists_${compVatClean}`)) {
            const raw = localStorage.getItem(k);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed) && parsed.some((c: CompanyDocumentChecklist) => c.id === chk.id)) {
                const filtered = parsed.filter(c => c && c.id !== chk.id);
                localStorage.setItem(k, JSON.stringify([...filtered, chk]));
              }
            }
          }
        }
      } catch (err) {
        console.error('Error updating matching checklist in all storage keys', err);
      }

      // Find company in companies prop and update portfolio record
      if (onUpdateCompany) {
        const targetCompany = companies.find(c => {
          const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          const isVatMatch = compVatClean && (cVat === compVatClean || aVat === compVatClean);
          const hasChk = (c.documentChecklists || []).some(x => x.id === chk.id);
          return Boolean(isVatMatch || hasChk);
        }) || matchedPortfolioCompany;

        if (targetCompany) {
          const existingCompChecklists = targetCompany.documentChecklists || [];
          const filteredCompChecklists = existingCompChecklists.filter(c => c && c.id !== chk.id);
          const mergedCompChecklists = [...filteredCompChecklists, chk];

          // Extract and sync corporate master documents
          const aggregatedMasterDocs: CompanyMasterDocument[] = targetCompany.masterDocuments ? [...targetCompany.masterDocuments] : [];
          const previousChk = checklists.find(c => c.id === chk.id);
          const fileTime = (f?: DocumentAttachedFile) => new Date(f?.uploadedAt || 0).getTime();
          const sameFile = (a?: DocumentAttachedFile, b?: DocumentAttachedFile) =>
            !!a && !!b && a.name === b.name && a.uploadedAt === b.uploadedAt;
          (chk.items || []).forEach(item => {
            if (item.isMasterCompanyDoc || item.category === 'SOCIETARI') {
              const docKey = item.key || item.id;
              const existingIdx = aggregatedMasterDocs.findIndex(m =>
                (m.documentKey && (m.documentKey === docKey || m.documentKey === item.key)) ||
                m.title.toLowerCase().trim() === item.title.toLowerCase().trim()
              );
              const existingFile = existingIdx >= 0 ? aggregatedMasterDocs[existingIdx].file : undefined;
              // Il documento dell'azienda si aggiorna solo con un file più recente: salvare un progetto
              // vecchio non deve rimettere la visura precedente al posto di quella caricata dopo.
              if (item.uploadedFile && !isRemovedMasterFile(targetCompany, item.uploadedFile) &&
                  (!existingFile || fileTime(item.uploadedFile) >= fileTime(existingFile))) {
                const masterRecord: CompanyMasterDocument = {
                  id: 'mdoc_' + (item.key || docKey),
                  documentKey: item.key || docKey,
                  title: item.title,
                  category: 'SOCIETARI',
                  file: item.uploadedFile,
                  updatedAt: item.uploadedFile.uploadedAt || new Date().toISOString(),
                  expiryDate: item.expiryDate,
                  isVerified: false,
                  notes: item.notes,
                };
                if (existingIdx >= 0) {
                  aggregatedMasterDocs[existingIdx] = masterRecord;
                } else {
                  aggregatedMasterDocs.push(masterRecord);
                }
              } else if (!item.uploadedFile && existingIdx >= 0 && item.isMasterCompanyDoc) {
                // Si toglie dall'azienda solo se in questo progetto c'era proprio quel file ed è stato
                // eliminato: un documento mai caricato nel progetto non cancella quello dell'azienda.
                const previousFile = previousChk?.items.find(i => i.id === item.id)?.uploadedFile;
                if (sameFile(previousFile, existingFile)) aggregatedMasterDocs.splice(existingIdx, 1);
              }
            }
          });

          const updatedCompany: ManagedCompany = {
            ...targetCompany,
            documentChecklists: mergedCompChecklists,
            masterDocuments: aggregatedMasterDocs,
            updatedAt: new Date().toISOString(),
          };
          onUpdateCompany(updatedCompany);
        }
      }
    });
  };

  // Active Checklist
  const activeChecklist = useMemo(() => {
    return checklists.find(c => c.id === selectedChecklistId) || checklists[0] || null;
  }, [checklists, selectedChecklistId]);

  // Check-list chiusa (fase chiusa) = congelata: si possono solo scaricare i file caricati, normali e
  // firmati. Niente modifiche alle caratteristiche dei documenti, caricamenti, sostituzioni,
  // eliminazioni, verifiche, note né bozze.
  const isChecklistFrozen = activeChecklist?.status === 'chiusa';
  const canManageChecklistDocuments = canManageDocsByRole && !isChecklistFrozen;
  const canVerifyChecklistDocuments = canVerifyDocsByRole && !isChecklistFrozen;

  // Document items of the active checklist
  const items: ChecklistDocumentItem[] = useMemo(() => {
    return activeChecklist?.items || [];
  }, [activeChecklist]);

  // Update items of the active checklist
  const handleUpdateActiveItems = (newItems: ChecklistDocumentItem[]) => {
    if (!activeChecklist || isChecklistFrozen) return;
    const updatedChecklists = checklists.map(chk => {
      if (chk.id === activeChecklist.id) {
        return {
          ...chk,
          items: newItems,
          updatedAt: new Date().toISOString(),
        };
      }
      return chk;
    });
    handleSaveChecklists(updatedChecklists);
  };

  // Real-time lookup for Codice Fiscale / Partita IVA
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

    // 1. Check if present in portfolio first
    if (matchedPortfolioCompany) {
      lastLookedUpVatRef.current = clean;
      const entity = matchedPortfolioCompany.applicant || {
        id: matchedPortfolioCompany.id,
        companyName: matchedPortfolioCompany.companyName,
        vatNumber: matchedPortfolioCompany.vatNumber,
        atecoCode: matchedPortfolioCompany.atecoCode,
        city: matchedPortfolioCompany.city,
        relationship: 'richiedente',
        isMainApplicant: true,
      };
      setDetectedCompany(entity);
      setError(null);
      if (onSwitchCompany) {
        onSwitchCompany(entity);
      }
      return;
    }

    // 2. If 11 digits (P.IVA) or 16 chars (CF), perform Registry/RNA lookup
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
            if (onSwitchCompany) {
              onSwitchCompany(newEntity);
            }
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
  }, [vatInput, matchedPortfolioCompany, onSwitchCompany]);

  // Handle Add to Portfolio
  const handleAddToPortfolio = (afterAddCallback?: () => void) => {
    if (!canAddCompanies) return;
    if (!detectedCompany) return;
    const clean = detectedCompany.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const now = new Date().toISOString();
    const resolved = resolveOwnerForCompanyCreation(currentUser, users);

    const newCompany: ManagedCompany = {
      id: 'comp_' + clean + '_' + Date.now(),
      companyName: detectedCompany.companyName,
      vatNumber: clean,
      city: detectedCompany.city || '',
      atecoCode: (detectedCompany.atecoCode && detectedCompany.atecoCode !== 'Non trovato') ? detectedCompany.atecoCode : '',
      status: 'attiva',
      notes: resolved.isAddedByCollaborator
        ? `Aggiunta dal collaboratore ${currentUser?.name} per ${resolved.ownerName} il ${new Date().toLocaleDateString('it-IT')}`
        : `Aggiunta da Progetti il ${new Date().toLocaleDateString('it-IT')}`,
      tags: ['Progetto'],
      applicant: detectedCompany,
      relatedEntities: [],
      aids: [],
      documentChecklists: checklists,
      masterDocuments: [],
      ownerId: resolved.ownerId,
      ownerEmail: resolved.ownerEmail,
      ownerName: resolved.ownerName,
      consultantId: resolved.consultantId,
      sharedWithCollaboratorIds: resolved.sharedWithCollaboratorIds,
      addedByUserId: resolved.addedByUserId,
      addedByUserName: resolved.addedByUserName,
      addedByUserRole: resolved.addedByUserRole,
      createdAt: now,
      updatedAt: now,
    };

    onAddCompanyToPortfolio(newCompany);
    setIsActionFeedback('added');
    if (resolved.isAddedByCollaborator) {
      setSuccessMessage(`Azienda "${detectedCompany.companyName}" aggiunta al portfolio di ${resolved.ownerName} e condivisa con te.`);
    } else {
      setSuccessMessage(`Azienda "${detectedCompany.companyName}" aggiunta con successo al portfolio.`);
    }
    setTimeout(() => {
      setIsActionFeedback(null);
      setSuccessMessage(null);
    }, 4000);

    if (afterAddCallback) {
      afterAddCallback();
    }
  };

  // State for "Elenco Check-list" dropdown control
  const [isOverviewDropdownOpen, setIsOverviewDropdownOpen] = useState(false);
  const [overviewSearchQuery, setOverviewSearchQuery] = useState('');
  const overviewDropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (overviewDropdownRef.current && !overviewDropdownRef.current.contains(event.target as Node)) {
        setIsOverviewDropdownOpen(false);
      }
    };
    if (isOverviewDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOverviewDropdownOpen]);

  // Aggregate and sort all checklists of the active consultant/collaborator
  // Rule: Ordered by status (first 'aperta', then 'chiusa') and by opening date (createdAt)
  // STRICT RULE: Only include checklists belonging to companies in the active user's portfolio (companies)
  const consultantChecklistsOverview = useMemo(() => {
    const map = new Map<string, {
      id: string;
      checklist: CompanyDocumentChecklist;
      companyName: string;
      companyVat: string;
      projectName: string;
      phase: string;
      status: 'aperta' | 'chiusa';
      createdAtStr: string;
      createdAtTimestamp: number;
    }>();

    // Set of valid, normalized VATs present in the active user's accessible portfolio
    const accessibleVatsSet = new Set<string>();
    companies.forEach(comp => {
      const cVat = (comp.vatNumber || comp.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      if (cVat) accessibleVatsSet.add(cVat);
    });

    // 1. From all portfolio companies
    companies.forEach(comp => {
      const compCleanVat = (comp.vatNumber || comp.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const compName = comp.companyName || comp.applicant?.companyName || 'Impresa';

      (comp.documentChecklists || []).forEach(chk => {
        if (!chk || !chk.id || isTestOrLegacyChecklist(chk)) return;
        if (!isChecklistCreatedByCurrentUser(chk, currentUser)) return;

        const effectiveVat = chk.companyVat || compCleanVat || comp.vatNumber || '';
        const effectiveName = chk.companyName || compName;
        const createdTs = parseDateToTimestamp(chk.createdAt);

        map.set(chk.id, {
          id: chk.id,
          checklist: { ...chk, companyVat: effectiveVat, companyName: effectiveName },
          companyName: effectiveName,
          companyVat: effectiveVat,
          projectName: chk.projectName || 'Progetto',
          phase: chk.projectPhase || 'Generale',
          status: chk.status || 'aperta',
          createdAtStr: chk.createdAt || '—',
          createdAtTimestamp: createdTs,
        });
      });
    });

    // 2. From localStorage keys - ONLY for companies in the active user's portfolio
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('fa_suite_company_checklists_')) {
          const keyVat = key.replace('fa_suite_company_checklists_', '');
          const cleanKeyVat = keyVat !== 'global_default' ? keyVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '') : '';
          if (!cleanKeyVat || !accessibleVatsSet.has(cleanKeyVat)) {
            // STRICT ISOLATION: Skip any checklist key that does NOT belong to the active user's portfolio
            continue;
          }

          const matchedComp = companies.find(c => {
            const cVat = (c.vatNumber || c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
            return cVat === cleanKeyVat;
          });
          if (!matchedComp) continue;

          const raw = localStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach((chk: CompanyDocumentChecklist) => {
                if (!chk || !chk.id || isTestOrLegacyChecklist(chk)) return;
                if (!isChecklistCreatedByCurrentUser(chk, currentUser)) return;

                const effectiveVat = chk.companyVat || cleanKeyVat || matchedComp.vatNumber || '';
                const effectiveName = chk.companyName || matchedComp.companyName || matchedComp.applicant?.companyName || 'Impresa';
                const createdTs = parseDateToTimestamp(chk.createdAt);

                const existing = map.get(chk.id);
                if (!existing) {
                  map.set(chk.id, {
                    id: chk.id,
                    checklist: { ...chk, companyVat: effectiveVat, companyName: effectiveName },
                    companyName: effectiveName,
                    companyVat: effectiveVat,
                    projectName: chk.projectName || 'Progetto',
                    phase: chk.projectPhase || 'Generale',
                    status: chk.status || 'aperta',
                    createdAtStr: chk.createdAt || '—',
                    createdAtTimestamp: createdTs,
                  });
                } else {
                  const dateExisting = new Date(existing.checklist.updatedAt || 0).getTime();
                  const dateNew = new Date(chk.updatedAt || 0).getTime();
                  if (dateNew >= dateExisting) {
                    map.set(chk.id, {
                      ...existing,
                      checklist: { ...chk, companyVat: effectiveVat || existing.companyVat, companyName: effectiveName || existing.companyName },
                      status: chk.status || existing.status,
                      createdAtStr: chk.createdAt || existing.createdAtStr,
                      createdAtTimestamp: createdTs || existing.createdAtTimestamp,
                    });
                  }
                }
              });
            }
          }
        }
      }
    } catch (err) {
      console.error('Error scanning storage for consultant checklists overview', err);
    }

    // 3. From current active checklists state (ONLY if active company belongs to portfolio)
    if (matchedPortfolioCompany) {
      const compCleanVat = (matchedPortfolioCompany.vatNumber || matchedPortfolioCompany.applicant?.vatNumber || cleanVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const compName = matchedPortfolioCompany.companyName || matchedPortfolioCompany.applicant?.companyName || 'Impresa';

      checklists.forEach(chk => {
        if (!chk || !chk.id || isTestOrLegacyChecklist(chk)) return;
        if (!isChecklistCreatedByCurrentUser(chk, currentUser)) return;

        const effectiveVat = chk.companyVat || compCleanVat;
        const effectiveName = chk.companyName || compName;
        const createdTs = parseDateToTimestamp(chk.createdAt);

        map.set(chk.id, {
          id: chk.id,
          checklist: { ...chk, companyVat: effectiveVat, companyName: effectiveName },
          companyName: effectiveName,
          companyVat: effectiveVat,
          projectName: chk.projectName || 'Progetto',
          phase: chk.projectPhase || 'Generale',
          status: chk.status || 'aperta',
          createdAtStr: chk.createdAt || '—',
          createdAtTimestamp: createdTs,
        });
      });
    }

    const itemsList = Array.from(map.values());

    // Strict Ordering:
    // 1. Status: first 'aperta', then 'chiusa'
    // 2. Data di apertura: most recent opening date first
    itemsList.sort((a, b) => {
      if (a.status === 'aperta' && b.status === 'chiusa') return -1;
      if (a.status === 'chiusa' && b.status === 'aperta') return 1;

      if (b.createdAtTimestamp !== a.createdAtTimestamp) {
        return b.createdAtTimestamp - a.createdAtTimestamp;
      }

      return a.companyName.localeCompare(b.companyName);
    });

    return itemsList;
  }, [companies, checklists, currentUser, cleanVat, matchedPortfolioCompany]);

  // Filtered list when searching in dropdown
  const filteredConsultantChecklists = useMemo(() => {
    if (!overviewSearchQuery.trim()) return consultantChecklistsOverview;
    const q = overviewSearchQuery.toLowerCase().trim();
    return consultantChecklistsOverview.filter(item =>
      item.companyName.toLowerCase().includes(q) ||
      item.checklist.name.toLowerCase().includes(q) ||
      item.projectName.toLowerCase().includes(q) ||
      item.companyVat.toLowerCase().includes(q) ||
      item.phase.toLowerCase().includes(q)
    );
  }, [consultantChecklistsOverview, overviewSearchQuery]);

  // Select a checklist directly from the overview dropdown
  const handleSelectChecklistFromOverview = (item: {
    id: string;
    checklist: CompanyDocumentChecklist;
    companyName: string;
    companyVat: string;
    projectName: string;
    phase: string;
    status: 'aperta' | 'chiusa';
    createdAtStr: string;
    createdAtTimestamp: number;
  }) => {
    const targetVat = (item.companyVat || item.checklist.companyVat || '').trim();
    const cleanTargetVat = targetVat.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

    // Set VAT input
    setVatInput(targetVat);
    lastLookedUpVatRef.current = cleanTargetVat;

    // Find company in portfolio companies
    const matchedComp = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cleanTargetVat && (cVat === cleanTargetVat || aVat === cleanTargetVat)) ||
        (c.companyName && item.companyName && c.companyName.toLowerCase() === item.companyName.toLowerCase());
    });

    const entity: EnterpriseEntity = matchedComp?.applicant || {
      id: matchedComp?.id || 'ent_' + (cleanTargetVat || Date.now()),
      companyName: matchedComp?.companyName || item.companyName || 'Impresa',
      vatNumber: matchedComp?.vatNumber || targetVat,
      atecoCode: matchedComp?.atecoCode || '',
      city: matchedComp?.city || '',
      relationship: 'richiedente',
      isMainApplicant: true,
    };

    setDetectedCompany(entity);
    setError(null);
    if (onSwitchCompany) {
      onSwitchCompany(entity);
    }

    // Load company checklists and set selection
    if (cleanTargetVat) {
      const loaded = loadCompanyChecklistsForConsultant(cleanTargetVat, matchedComp || null, currentUser);
      const combined = deduplicateChecklists([...loaded, item.checklist]);
      setChecklists(combined);
      setSelectedChecklistId(item.checklist.id);
    } else {
      setChecklists([item.checklist]);
      setSelectedChecklistId(item.checklist.id);
    }

    setIsOverviewDropdownOpen(false);
  };

  // State for alert modal when attempting to close incomplete checklist
  const [closeIncompleteAlertModal, setCloseIncompleteAlertModal] = useState<{
    isOpen: boolean;
    chkId: string;
    chkName: string;
    unverifiedItems: ChecklistDocumentItem[];
    onConfirmClose: () => void;
  } | null>(null);

  // Helper to execute closing of a checklist
  const executeCloseChecklist = (chkId: string) => {
    const today = getTodayFormattedIt();
    const updated = checklists.map(chk => {
      if (chk.id === chkId) {
        return {
          ...chk,
          status: 'chiusa' as const,
          closedAt: chk.closedAt || today,
          updatedAt: new Date().toISOString(),
        };
      }
      return chk;
    });
    handleSaveChecklists(updated);
    setSuccessMessage('Fascicolo chiuso con successo.');
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  // Helper to execute reopening of a checklist
  const executeReopenChecklist = (chkId: string) => {
    const updated = checklists.map(chk => {
      if (chk.id === chkId) {
        return {
          ...chk,
          status: 'aperta' as const,
          closedAt: null,
          updatedAt: new Date().toISOString(),
        };
      }
      return chk;
    });
    handleSaveChecklists(updated);
    setSuccessMessage('Fascicolo riaperto.');
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  // Toggle Checklist Status (Aperta / Chiusa)
  const handleToggleChecklistStatus = (chkId: string, e?: React.MouseEvent) => {
    if (checklists.find(c => c.id === chkId)?.projectId) return; // fasi: solo con le azioni del progetto
    if (e) e.stopPropagation();
    const chk = checklists.find(c => c.id === chkId);
    if (!chk) return;

    if (chk.status === 'aperta') {
      // Check if one or more mandatory documents are not in "verificato" state
      const unverifiedMandatory = (chk.items || []).filter(
        i => i.required && i.status !== 'non_applicabile' && i.status !== 'verificato'
      );
      if (unverifiedMandatory.length > 0) {
        setCloseIncompleteAlertModal({
          isOpen: true,
          chkId,
          chkName: chk.name,
          unverifiedItems: unverifiedMandatory,
          onConfirmClose: () => {
            executeCloseChecklist(chkId);
            setCloseIncompleteAlertModal(null);
          },
        });
        return;
      }
      executeCloseChecklist(chkId);
    } else {
      executeReopenChecklist(chkId);
    }
  };

  // Delete Modals States
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    item: ChecklistDocumentItem;
    fileType: 'uploaded' | 'signed' | 'draft';
    fileName: string;
    fileLabel: string;
    stateDisplay: string;
    targetRestoredState: ChecklistDocumentItem['status'];
    targetVerified: boolean;
  } | null>(null);

  const [deleteItemModalState, setDeleteItemModalState] = useState<{
    isOpen: boolean;
    docId: string;
    docTitle: string;
  } | null>(null);

  const [deleteChecklistModalState, setDeleteChecklistModalState] = useState<{
    isOpen: boolean;
    chkId: string;
    chkName: string;
  } | null>(null);

  // Delete Checklist Handler
  const handleDeleteChecklist = (chkId: string, chkName: string, e?: React.MouseEvent) => {
    if (!canDeleteChecklists) return;
    if (checklists.find(c => c.id === chkId)?.projectId) {
      setError('Le fasi di un progetto non si eliminano: se il progetto non va avanti, chiudilo con esito negativo.');
      setTimeout(() => setError(null), 5000);
      return;
    }
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setDeleteChecklistModalState({
      isOpen: true,
      chkId,
      chkName,
    });
  };

  const handleConfirmDeleteChecklist = () => {
    if (!deleteChecklistModalState || !canDeleteChecklists) return;
    const { chkId, chkName } = deleteChecklistModalState;
    const remaining = checklists.filter(c => c.id !== chkId);

    // 1. Delete permanently from Firestore
    deleteChecklistFromFirestore(chkId).catch(err => {
      console.error('Error deleting checklist from Firestore', err);
    });

    // 2. Remove from all possible local storage keys so it never resurrects
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('fa_suite_company_checklists_')) {
          const raw = localStorage.getItem(k);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.some((c: any) => c?.id === chkId)) {
              const cleaned = parsed.filter((c: any) => c?.id !== chkId);
              localStorage.setItem(k, JSON.stringify(cleaned));
            }
          }
        }
      }
    } catch (e) {
      console.error('Error removing deleted checklist from storage keys', e);
    }

    // 3. Save remaining state
    handleSaveChecklists(remaining);

    // 4. Also update matched portfolio company if present
    if (matchedPortfolioCompany && onUpdateCompany) {
      const existingInPortfolio = matchedPortfolioCompany.documentChecklists || [];
      const updatedPortfolio = existingInPortfolio.filter(c => c && c.id !== chkId);
      onUpdateCompany({
        ...matchedPortfolioCompany,
        documentChecklists: updatedPortfolio,
        updatedAt: new Date().toISOString()
      });
    }

    if (selectedChecklistId === chkId) {
      setSelectedChecklistId(remaining[0]?.id || '');
    }
    setDeleteChecklistModalState(null);
    setSuccessMessage(`Progetto "${chkName}" eliminato definitivamente.`);
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  // Helper to find client emails already registered in anagrafica for the same company and consultant
  const getExistingClientEmailsForCompany = (compVat?: string): string[] => {
    if (!compVat) return [];
    const cleanTargetVat = compVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanTargetVat) return [];

    const foundEmails = new Set<string>();

    // 1. Search in users registry
    (users || []).forEach(u => {
      if (u.role === 'client' && u.email) {
        const userCompVat = (u.assignedCompanyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const isSameCompany = userCompVat === cleanTargetVat;

        if (isSameCompany) {
          const cleanEmail = u.email.trim().toLowerCase();
          if (cleanEmail.includes('@')) {
            foundEmails.add(cleanEmail);
          }
        }
      }
    });

    // 2. Search in existing checklists of this company created by the current user
    const companyChecklists = [
      ...(checklists || []),
      ...(matchedPortfolioCompany?.documentChecklists || [])
    ];

    companyChecklists.forEach(chk => {
      if (isChecklistCreatedByCurrentUser(chk, currentUser)) {
        (chk.clientEmails || []).forEach(e => {
          const cleanEmail = (e || '').trim().toLowerCase();
          if (cleanEmail.includes('@')) {
            foundEmails.add(cleanEmail);
          }
        });
      }
    });

    return Array.from(foundEmails);
  };

  // Internal opener for Create New Checklist Modal
  const handleOpenCreateModalInternal = () => {
    const today = getTodayFormattedIt();
    const existingEmails = getExistingClientEmailsForCompany(cleanVat || detectedCompany?.vatNumber);
    setSelectedBandoId('');
    setSelectedContractId('');
    setModalInheritedAssignee(null);
    setEditingChecklistId(null);
    setModalPhase(null);
    setModalProjectName('');
    setModalPhaseOption('Domanda');
    setModalCustomPhase('');
    setModalChecklistName(generateChecklistName('', today, 'Domanda'));
    setModalClientEmails(existingEmails.join(', '));
    setModalAssignedCollaboratorIds([]);
    setModalStatus('aperta');
    setModalCreatedAt(today);
    setModalClosedAt('');
    setIsChecklistModalOpen(true);
  };

  // Open modal for Create New Checklist with Portfolio Check
  const handleOpenCreateModal = () => {
    if (!canCreateChecklists) return;
    if (!detectedCompany && !matchedPortfolioCompany) {
      setError('Inserisci o seleziona prima una Partita IVA / Codice Fiscale valida.');
      setTimeout(() => setError(null), 3500);
      return;
    }

    if (!isCompanyInPortfolio) {
      setIsPortfolioAlertModalOpen(true);
      return;
    }

    handleOpenCreateModalInternal();
  };

  // Confirm Add Company to Portfolio and Open New Checklist
  const handleConfirmAddPortfolioAndOpenChecklist = () => {
    if (!canAddCompanies || !canCreateChecklists) return;

    setIsPortfolioAlertModalOpen(false);
    handleAddToPortfolio(() => {
      handleOpenCreateModalInternal();
    });
  };

  // Open modal for Editing Checklist
  const handleOpenEditModal = (chk: CompanyDocumentChecklist, e?: React.MouseEvent) => {
    if (!canEditChecklistSettings) return;
    if (e) e.stopPropagation();
    const createdIt = formatDateIt(chk.createdAt);
    setModalPhase(null);
    setEditingChecklistId(chk.id);
    setModalProjectName(chk.projectName || '');

    // Determine phase from chk.projectPhase or fallback
    let phaseOption: 'Domanda' | 'Erogazione Intermedia' | 'Erogazione Finale' | 'Altro' = 'Domanda';
    let customPhase = '';

    if (chk.projectPhase === 'Domanda' || chk.projectPhase === 'Erogazione Intermedia' || chk.projectPhase === 'Erogazione Finale') {
      phaseOption = chk.projectPhase;
    } else if (chk.projectPhase) {
      phaseOption = 'Altro';
      customPhase = chk.projectPhase;
    } else if (chk.name) {
      if (chk.name.endsWith('_Domanda')) phaseOption = 'Domanda';
      else if (chk.name.endsWith('_Erogazione Intermedia')) phaseOption = 'Erogazione Intermedia';
      else if (chk.name.endsWith('_Erogazione Finale')) phaseOption = 'Erogazione Finale';
      else phaseOption = 'Domanda';
    }

    setModalPhaseOption(phaseOption);
    setModalCustomPhase(customPhase);
    const effPhase = phaseOption === 'Altro' ? customPhase : phaseOption;
    setModalChecklistName(chk.name || generateChecklistName(chk.projectName || '', createdIt, effPhase));
    setModalClientEmails((chk.clientEmails || []).join(', '));
    setModalAssignedCollaboratorIds((chk.assignedCollaboratorIds || []).slice(0, 1));
    setModalStatus(chk.status);
    setModalCreatedAt(createdIt);
    setModalClosedAt(chk.closedAt ? formatDateIt(chk.closedAt) : '');
    setIsChecklistModalOpen(true);
  };

  // Collega alla check-list i clienti invitati: chi è già registrato viene solo collegato, per gli
  // altri il server crea l'account e invia il link per impostare la password.
  const processClientEmails = async (
    rawEmails: string,
    checklistId: string,
    checklistName: string
  ): Promise<{ newUsers: AppUser[]; accessLinks: AccessLinkNotice[]; failedEmails: string[] }> => {
    const emailList: string[] = Array.from(new Set<string>(
      rawEmails
        .split(/[\s,;]+/)
        .map(e => e.trim().toLowerCase())
        .filter(e => e.length > 3 && e.includes('@'))
    ));

    const companyName = detectedCompany?.companyName || matchedPortfolioCompany?.companyName || 'Impresa Cliente';
    const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const compVat = normalizeVat(cleanVat || detectedCompany?.vatNumber || '');

    const newUsers: AppUser[] = [];
    const accessLinks: AccessLinkNotice[] = [];
    const failedEmails: string[] = [];

    for (const email of emailList) {
      const existingUser = users.find(u => (u.email || '').toLowerCase() === email);
      if (existingUser) {
        if (existingUser.role !== 'client') {
          // Un indirizzo del personale non può essere invitato come cliente.
          failedEmails.push(email);
          continue;
        }
        let clientUser = existingUser;
        // Cliente già registrato per un'altra azienda: questa si aggiunge alle sue (sceglie
        // all'accesso). Passa dal server, che verifica che chi invita abbia accesso all'azienda.
        if (compVat && !clientCompanies(existingUser).some(c => c.vat === compVat)) {
          try {
            const result = await createManagedUser({
              email,
              name: existingUser.name || email.split('@')[0],
              role: 'client',
              assignedCompanyVat: compVat,
              assignedCompanyName: companyName,
              sendEmail: false,
            });
            clientUser = { ...existingUser, ...result.user };
          } catch (linkErr) {
            console.error('Collegamento del cliente all\'azienda non riuscito per', email, linkErr);
            failedEmails.push(email);
            continue;
          }
        }
        const currentChecklistIds = clientUser.assignedChecklistIds || [];
        if (!currentChecklistIds.includes(checklistId) && onUpdateUser) {
          onUpdateUser({ ...clientUser, assignedChecklistIds: [...currentChecklistIds, checklistId] });
        }
        continue;
      }

      try {
        const contact = (matchedPortfolioCompany?.contacts || []).find(c => (c.email || '').toLowerCase() === email);
        const result = await createManagedUser({
          email,
          name: contact?.name || email.split('@')[0],
          role: 'client',
          assignedCompanyVat: compVat,
          assignedCompanyName: companyName,
          assignedChecklistIds: [checklistId],
          inviteContext: `Progetto ${checklistName} - ${companyName}`,
        });
        if (onAddUser) onAddUser(result.user);
        newUsers.push(result.user);
        if (result.accessLink) accessLinks.push({ email, link: result.accessLink });
      } catch (inviteErr) {
        console.error('Invito cliente non riuscito per', email, inviteErr);
        failedEmails.push(email);
      }
    }

    return { newUsers, accessLinks, failedEmails };
  };

  // Helper to commit saving modal data
  const commitSaveChecklistModal = async (
    cleanName: string,
    cleanProj: string,
    effectivePhase: string,
    statusToSave: 'aperta' | 'chiusa',
    cleanClosed: string | null,
    parsedEmails: string[]
  ) => {
    // Guardia sincrona: un doppio click (o un doppio submit del form) prima del re-render
    // altrimenti eseguirebbe questa funzione due volte sulla stessa lista `users` non ancora
    // aggiornata, creando due account cliente duplicati.
    if (isSavingChecklistRef.current) return;
    isSavingChecklistRef.current = true;
    setIsSavingChecklist(true);
    try {
      // Generato subito, prima di qualunque scrittura: serve sia al ramo di creazione (come id
      // della nuova check-list) sia per taggare gli eventuali nuovi utenti cliente PRIMA che la
      // check-list venga salvata (vedi sotto — è la parte che corregge il bug di visibilità).
      const targetChecklistId = editingChecklistId || ('chk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6));

      // Gli inviti vanno risolti PRIMA di salvare la check-list: computeChecklistVisibleUserIds
      // cerca ogni email di clientEmails nell'elenco utenti, quindi i nuovi clienti devono già
      // esserci, altrimenti non comparirebbero in visibleToUserIds al primo salvataggio.
      let invitedClients: AppUser[] = [];
      let pendingAccessLinks: AccessLinkNotice[] = [];
      let failedInvites: string[] = [];
      if (parsedEmails.length > 0 && targetChecklistId) {
        const outcome = await processClientEmails(modalClientEmails, targetChecklistId, cleanName);
        invitedClients = outcome.newUsers;
        pendingAccessLinks = outcome.accessLinks;
        failedInvites = outcome.failedEmails;
      }
      const usersForVisibility = invitedClients.length > 0 ? [...users, ...invitedClients] : users;

      if (editingChecklistId) {
        // Edit existing: Nome del progetto e Fase del progetto non possono essere modificati
        const updated = checklists.map(chk => {
          if (chk.id === editingChecklistId) {
            return {
              ...chk,
              name: chk.name || cleanName,
              projectName: chk.projectName || cleanProj,
              projectPhase: chk.projectPhase || effectivePhase,
              // Le fasi dei progetti si aprono e chiudono solo con le azioni del progetto.
              status: chk.projectId ? chk.status : statusToSave,
              clientEmails: parsedEmails,
              assignedCollaboratorIds: keepSelfAssigned(modalAssignedCollaboratorIds),
              createdAt: chk.createdAt || modalCreatedAt.trim() || getTodayFormattedIt(),
              closedAt: chk.projectId ? chk.closedAt : cleanClosed,
              updatedAt: new Date().toISOString(),
            };
          }
          return chk;
        });
        handleSaveChecklists(updated, usersForVisibility);
        const edited = updated.find(c => c.id === editingChecklistId);
        if (edited?.projectId) syncProjectAccessFor(edited.projectId, updated);
        const before = checklists.find(c => c.id === editingChecklistId);
        if (edited && JSON.stringify(before?.assignedCollaboratorIds || []) !== JSON.stringify(edited.assignedCollaboratorIds || [])) {
          syncDriveAccessLater([edited.id]);
        }
        setSuccessMessage('Progetto aggiornato con successo.');
      } else {
        // Create new with automatic inheritance of corporate documents (preloaded in 'Da Verificare' status)
        const companyForDocs = matchedPortfolioCompany || companies.find(c => {
          const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          return Boolean(cleanVat && cVat === cleanVat);
        });
        const existingMasterDocs = getCompanyCorporateDocuments(companyForDocs, checklists);
        let initializedItems: ChecklistDocumentItem[];

        // Check-list di partenza: il modello del bando per questa fase, altrimenti quella di default.
        const requestedBandoId = modalPhase
          ? projects.find(p => p.id === modalPhase.projectId)?.bandoId
          : selectedBandoId;
        // Solo bandi ancora in elenco: di uno eliminato non si usa più il modello.
        const bandoIdForPhase = requestedBandoId && bandi.some(b => b.id === requestedBandoId) ? requestedBandoId : undefined;
        const bandoPhase = bandoPhaseFor(modalPhase ? modalPhase.type : 'domanda');
        const bandoTemplate = bandoIdForPhase && bandoPhase ? await getBandoTemplate(bandoIdForPhase, bandoPhase).catch(() => null) : null;
        if (bandoTemplate && bandoTemplate.items.length > 0) {
          initializedItems = inheritMasterDocumentsFromCustomTemplate(bandoTemplate.items, existingMasterDocs);
        } else {
          initializedItems = inheritMasterDocumentsForTemplate(DEFAULT_CHECKLIST_TEMPLATE, existingMasterDocs);
        }

        // Progetto: nuova fase di un progetto esistente, oppure nuovo progetto con la fase Domanda.
        const now = new Date().toISOString();
        const assignedIds = keepSelfAssigned(modalAssignedCollaboratorIds);
        let projectId: string;
        let phaseType: ProjectPhaseType;
        if (modalPhase) {
          projectId = modalPhase.projectId;
          phaseType = modalPhase.type;
          await runProjectAction(projectId, p => openPhaseAction(p, modalPhase.type, targetChecklistId, projectActor, now, modalCustomPhase));
        } else {
          projectId = 'prj_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
          phaseType = 'domanda';
          const project = createProject({
            id: projectId,
            title: cleanProj,
            companyVat: cleanVat || detectedCompany?.vatNumber || '',
            companyName: detectedCompany?.companyName || matchedPortfolioCompany?.companyName || '',
            domandaPhaseId: targetChecklistId,
          }, projectActor, now);
          // Il progetto lo vedono i tecnici delle sue fasi e i consulenti dell'azienda.
          const consultants = companyConsultantIds(matchedPortfolioCompany);
          const chosenContract = contractOptionsFor(cleanVat || detectedCompany?.vatNumber).find(c => c.id === selectedContractId);
          await createProjectInFirestore({
            ...project,
            ...(bandoIdForPhase ? { bandoId: bandoIdForPhase } : {}),
            ...(chosenContract ? { contractId: chosenContract.id, contractNumber: chosenContract.number } : {}),
            visibleToUserIds: Array.from(new Set([...assignedIds, ...consultants])),
          });
        }

        const newChk: CompanyDocumentChecklist = {
          id: targetChecklistId,
          name: cleanName,
          projectName: cleanProj,
          projectPhase: effectivePhase,
          projectId,
          phaseType,
          status: 'aperta',
          createdAt: modalCreatedAt.trim() || getTodayFormattedIt(),
          closedAt: null,
          companyVat: cleanVat || detectedCompany?.vatNumber,
          companyName: detectedCompany?.companyName || matchedPortfolioCompany?.companyName,
          clientEmails: parsedEmails,
          assignedCollaboratorIds: keepSelfAssigned(modalAssignedCollaboratorIds),
          ...(modalPhase && modalInheritedAssignee && modalAssignedCollaboratorIds.length === 1 && modalAssignedCollaboratorIds[0] === modalInheritedAssignee.userId
            ? { assigneeInheritedFromPhaseId: modalInheritedAssignee.phaseId }
            : {}),
          companyConsultantIds: companyConsultantIds(matchedPortfolioCompany),
          ...(bandoIdForPhase ? { bandoId: bandoIdForPhase } : {}),
          items: initializedItems,
          createdByUserId: currentUser?.id,
          createdByEmail: currentUser?.email,
          consultantId: currentUser?.id,
          consultantName: currentUser?.name,
          updatedAt: new Date().toISOString(),
        };

        const updated = [...checklists, newChk];
        handleSaveChecklists(updated, usersForVisibility);
        if (modalPhase) syncProjectAccessFor(projectId, updated);
        setSelectedChecklistId(newChk.id);
        // Cartella della fase sul Google Drive della società (se collegato), già condivisa.
        initChecklistDriveFolder(newChk.id);
        // Operazione completata con successo: azzeriamo il flag pendente
        setSuccessMessage(`Nuovo progetto "${cleanName}" creato con successo.`);
      }

      // Synchronize collaborator assignment with AppUsers and company
      if (targetChecklistId) {
        const activeChecklistId = targetChecklistId;
        if (onUpdateUser) {
          availableCollaborators.forEach(collab => {
            const wasAssigned = (collab.assignedChecklistIds || []).includes(activeChecklistId);
            const isNowAssigned = modalAssignedCollaboratorIds.includes(collab.id);

            if (isNowAssigned && !wasAssigned) {
              onUpdateUser({
                ...collab,
                assignedChecklistIds: [...(collab.assignedChecklistIds || []), activeChecklistId],
              });
            } else if (!isNowAssigned && wasAssigned) {
              onUpdateUser({
                ...collab,
                assignedChecklistIds: (collab.assignedChecklistIds || []).filter(id => id !== activeChecklistId),
              });
            }
          });
        }

        const currentMatched = matchedPortfolioCompany || companies.find(c => {
          const cVat = (c.vatNumber || c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          const chkVat = (cleanVat || detectedCompany?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          return cVat === chkVat;
        });

        if (currentMatched && onUpdateCompany && modalAssignedCollaboratorIds.length > 0) {
          const currentShared = currentMatched.sharedWithCollaboratorIds || [];
          const updatedShared = Array.from(new Set([...currentShared, ...modalAssignedCollaboratorIds]));
          if (updatedShared.length !== currentShared.length) {
            onUpdateCompany({
              ...currentMatched,
              sharedWithCollaboratorIds: updatedShared,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }

      if (pendingAccessLinks.length > 0) {
        setAccessLinkNotices(pendingAccessLinks);
      }
      if (failedInvites.length > 0) {
        setError(`Invito non riuscito per: ${failedInvites.join(', ')}. Verifica gli indirizzi (non possono appartenere al personale) e riprova.`);
        setTimeout(() => setError(null), 8000);
      }

      setIsChecklistModalOpen(false);
      setTimeout(() => setSuccessMessage(null), 3500);
    } catch (saveChkErr: any) {
      console.error('Error saving checklist:', saveChkErr);
      setError(saveChkErr?.message && !/firebase|permission/i.test(saveChkErr.message)
        ? saveChkErr.message
        : 'Si è verificato un errore durante la creazione del progetto.');
      setTimeout(() => setError(null), 5000);
    } finally {
      isSavingChecklistRef.current = false;
      setIsSavingChecklist(false);
    }
  };

  // Quick Collaborator Assignment Handlers
  const handleOpenAssignModal = (chk: CompanyDocumentChecklist, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setAssigningChecklistForCollaborators(chk);
    setSelectedCollabIdsForAssignment((chk.assignedCollaboratorIds || []).slice(0, 1));
    setAssignCollabSearch('');
  };

  const handleSaveCollaboratorAssignment = () => {
    if (!assigningChecklistForCollaborators) return;
    const chkId = assigningChecklistForCollaborators.id;
    const newAssignedCollabIds = keepSelfAssigned(selectedCollabIdsForAssignment);

    // 1. Update checklist in state & persistence
    const updatedChecklists = checklists.map(c => {
      if (c.id === chkId) {
        return {
          ...c,
          assignedCollaboratorIds: newAssignedCollabIds,
          updatedAt: new Date().toISOString(),
        };
      }
      return c;
    });

    handleSaveChecklists(updatedChecklists);
    if (assigningChecklistForCollaborators.projectId) syncProjectAccessFor(assigningChecklistForCollaborators.projectId, updatedChecklists);

    // 2. Synchronize AppUsers assignedChecklistIds
    if (onUpdateUser) {
      availableCollaborators.forEach(collab => {
        const wasAssigned = (collab.assignedChecklistIds || []).includes(chkId);
        const isNowAssigned = newAssignedCollabIds.includes(collab.id);

        if (isNowAssigned && !wasAssigned) {
          onUpdateUser({
            ...collab,
            assignedChecklistIds: [...(collab.assignedChecklistIds || []), chkId],
          });
        } else if (!isNowAssigned && wasAssigned) {
          onUpdateUser({
            ...collab,
            assignedChecklistIds: (collab.assignedChecklistIds || []).filter(id => id !== chkId),
          });
        }
      });
    }

    // 3. Ensure the company is accessible to newly assigned collaborators
    const targetComp = companies.find(c => {
      const cVat = (c.vatNumber || c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const chkVat = (assigningChecklistForCollaborators.companyVat || cleanVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === chkVat;
    }) || matchedPortfolioCompany;

    if (targetComp && onUpdateCompany && newAssignedCollabIds.length > 0) {
      const currentShared = targetComp.sharedWithCollaboratorIds || [];
      const updatedShared = Array.from(new Set([...currentShared, ...newAssignedCollabIds]));
      if (updatedShared.length !== currentShared.length) {
        onUpdateCompany({
          ...targetComp,
          sharedWithCollaboratorIds: updatedShared,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    setAssigningChecklistForCollaborators(null);
    syncDriveAccessLater([chkId]);
    setSuccessMessage(`Assegnazione di "${assigningChecklistForCollaborators.name}" salvata.`);
    setTimeout(() => setSuccessMessage(null), 3500);
  };

  // ------------------------------------------------------------------ Progetti (fasi ed eventi)
  const projectActor = { id: currentUser.id, name: currentUser.name || currentUser.email, isAdmin: currentUser.role === 'admin' };
  const normalizedVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  const companyProjects = projects.filter(p => normalizedVat(p.companyVat) === cleanVat);
  const legacyChecklists = checklists.filter(c => !c.projectId);
  const activeProject = activeChecklist?.projectId ? projects.find(p => p.id === activeChecklist.projectId) || null : null;

  const editingChk = editingChecklistId ? checklists.find(c => c.id === editingChecklistId) : undefined;
  const isLegacyEditing = Boolean(editingChk && !editingChk.projectId);
  const modalEffectivePhase = editingChk
    ? (editingChk.projectPhase || '')
    : modalPhase ? phaseLabel(modalPhase.type, modalPhase.number, modalCustomPhase) : 'Domanda';

  // Tecnici che vedono il progetto = assegnati ad almeno una fase (lo aggiornano admin e consulenti).
  const syncProjectAccessFor = (projectId: string, list: CompanyDocumentChecklist[]) => {
    if (!hasFullAccess(currentUser)) return;
    syncProjectAccess(projectId, list.filter(c => c.projectId === projectId))
      .catch(err => console.warn('Aggiornamento accessi del progetto non riuscito', err));
  };

  // Esegue un'azione sul progetto; restituisce l'errore da mostrare o null.
  const runOnActiveProject = async (action: (p: ProjectRecord) => LifecycleResult): Promise<ProjectRecord | string> => {
    if (!activeProject) return 'Progetto non trovato.';
    try {
      return await runProjectAction(activeProject.id, action);
    } catch (err: any) {
      console.error('Azione sul progetto non riuscita', err);
      return err?.message && !/firebase|permission/i.test(err.message) ? err.message : "Operazione non riuscita: verifica di averne i permessi e riprova.";
    }
  };

  // Le check-list delle fasi seguono il progetto: chiuse le fasi chiuse, di nuovo aperte (e
  // modificabili, col contenuto invariato) quelle riaperte dal passo indietro dell'amministratore.
  const markPhasesClosed = (project: ProjectRecord) => {
    const closedIds = project.phases.filter(ph => ph.closedAt).map(ph => ph.id);
    const openIds = project.phases.filter(ph => !ph.closedAt).map(ph => ph.id);
    const today = getTodayFormattedIt();
    const nowIso = new Date().toISOString();
    const changed = checklists.filter(c =>
      (closedIds.includes(c.id) && c.status !== 'chiusa') || (openIds.includes(c.id) && c.status === 'chiusa'));
    if (changed.length === 0) return;
    handleSaveChecklists(checklists.map(c => {
      if (!changed.some(t => t.id === c.id)) return c;
      return closedIds.includes(c.id)
        ? { ...c, status: 'chiusa' as const, closedAt: today, updatedAt: nowIso }
        : { ...c, status: 'aperta' as const, closedAt: null, updatedAt: nowIso };
    }));
  };

  const handleProjectResult = (result: ProjectRecord | string, message: string): string | null => {
    if (typeof result === 'string') return result;
    markPhasesClosed(result);
    setSuccessMessage(message);
    setTimeout(() => setSuccessMessage(null), 3500);
    return null;
  };

  const handleOpenPhaseModal = (type: ProjectPhaseType) => {
    if (!activeProject) return;
    const lastPhaseChk = [...checklists].reverse().find(c => c.projectId === activeProject.id);
    const number = type === 'rendicontazione_intermedia'
      ? activeProject.phases.filter(ph => ph.type === 'rendicontazione_intermedia').length + 1
      : undefined;
    const today = getTodayFormattedIt();
    setSelectedBandoId('');
    setEditingChecklistId(null);
    setModalPhase({ projectId: activeProject.id, type, number });
    setModalProjectName(activeProject.title);
    setModalCustomPhase('');
    setModalClientEmails((lastPhaseChk?.clientEmails || []).join(', '));
    // Le fasi successive ereditano l'assegnatario della fase precedente (l'admin può cambiarlo qui).
    const lastPhase = activeProject.phases[activeProject.phases.length - 1];
    const prevChk = (lastPhase && checklists.find(c => c.id === lastPhase.id)) || lastPhaseChk;
    const inheritedId = prevChk?.assignedCollaboratorIds?.[0];
    setModalAssignedCollaboratorIds(inheritedId ? [inheritedId] : []);
    setModalInheritedAssignee(prevChk && inheritedId ? { phaseId: prevChk.id, userId: inheritedId } : null);
    setModalStatus('aperta');
    setModalCreatedAt(today);
    setModalClosedAt('');
    setIsChecklistModalOpen(true);
  };

  // Save Modal (Create or Edit)
  const handleSaveModalChecklist = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanProj = modalProjectName.trim() || 'Progetto Generale';
    const cleanCreated = modalCreatedAt.trim() || getTodayFormattedIt();
    if (modalPhase?.type === 'altro' && !modalCustomPhase.trim()) {
      setError('Dai un nome alla fase (es. Integrazioni).');
      setTimeout(() => setError(null), 4000);
      return;
    }
    const effectivePhase = isLegacyEditing
      ? (modalPhaseOption === 'Altro' ? (modalCustomPhase.trim() || 'Altro') : modalPhaseOption)
      : modalEffectivePhase;
    // Auto-generate checklist name as aammgg_nomeProgetto_Fase
    const cleanName = generateChecklistName(cleanProj, cleanCreated, effectivePhase);
    const cleanClosed = modalStatus === 'chiusa' ? (modalClosedAt.trim() || getTodayFormattedIt()) : null;

    const rawParsedEmails: string[] = modalClientEmails
      .split(/[\s,;]+/)
      .map(em => em.trim().toLowerCase())
      .filter(em => em.length > 3 && em.includes('@'));
    const parsedEmails: string[] = Array.from(new Set<string>(rawParsedEmails));

    // Un indirizzo del personale non può essere un cliente: non si salva tra i clienti invitati.
    const staffEmails = parsedEmails
      .map(em => users.find(u => (u.email || '').toLowerCase() === em && u.role !== 'client'))
      .filter((u): u is AppUser => Boolean(u));
    if (staffEmails.length > 0) {
      const roleName = (r: AppUser['role']) => (r === 'collaboratore' ? 'tecnico' : r === 'consulente' ? 'consulente' : 'amministratore');
      setError(`Non puoi invitare come cliente ${staffEmails.map(u => `${u.email} (${u.name || 'utente'}, ${roleName(u.role)})`).join(', ')}: è un account del personale. Toglilo dall'elenco dei clienti.`);
      setTimeout(() => setError(null), 7000);
      return;
    }

    // If attempting to close an existing checklist via modal, verify mandatory items
    if (isLegacyEditing && modalStatus === 'chiusa') {
      const existingChk = checklists.find(c => c.id === editingChecklistId);
      if (existingChk && existingChk.status === 'aperta') {
        const unverifiedMandatory = existingChk.items.filter(
          i => i.required && i.status !== 'non_applicabile' && i.status !== 'verificato'
        );
        if (unverifiedMandatory.length > 0) {
          setCloseIncompleteAlertModal({
            isOpen: true,
            chkId: editingChecklistId,
            chkName: cleanName,
            unverifiedItems: unverifiedMandatory,
            onConfirmClose: () => {
              commitSaveChecklistModal(cleanName, cleanProj, effectivePhase, 'chiusa', cleanClosed, parsedEmails);
              setCloseIncompleteAlertModal(null);
            },
          });
          return;
        }
      }
    }

    commitSaveChecklistModal(cleanName, cleanProj, effectivePhase, modalStatus, cleanClosed, parsedEmails);
  };

  // State Machine: Toggle Consultant Verification Checkbox
  const handleToggleConsultantVerification = (item: ChecklistDocumentItem) => {
    if (!canVerifyChecklistDocuments) return;
    const isCurrentlyVerified = item.isVerifiedByConsultant || item.status === 'verificato';
    const nextVerifiedFlag = !isCurrentlyVerified;

    let nextStatus: ChecklistDocumentItem['status'];

    if (nextVerifiedFlag) {
      // Consultant checks "Verificato"
      // If document requires signature and does NOT have a signed file (.p7m) yet, state becomes 'da_firmare'
      // If document HAS a signed file (.p7m via item.signedFile or item.uploadedFile.isP7m), or does not require signature, state becomes 'verificato'
      const hasSignedFile = !!item.signedFile || (!!item.uploadedFile && (item.uploadedFile.isP7m || item.uploadedFile.name.toLowerCase().endsWith('.p7m')));
      if (item.requiresSignature && !hasSignedFile) {
        nextStatus = 'da_firmare';
      } else {
        nextStatus = 'verificato';
      }
    } else {
      // Consultant unchecks "Verificato"
      nextStatus = item.uploadedFile || item.signedFile ? 'da_verificare' : 'da_compilare';
    }

    const updated = items.map(i => {
      if (i.id === item.id) {
        return {
          ...i,
          isVerifiedByConsultant: nextVerifiedFlag,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        };
      }
      return i;
    });

    handleUpdateActiveItems(updated);
  };

  // Open Upload Modal with explicit target (draft, uploaded, signed)
  const handleOpenUploadModal = (item: ChecklistDocumentItem, target: FileUploadTarget = 'uploaded') => {
    if (isChecklistFrozen) return;
    setUploadModalDoc(item);
    setUploadModalTarget(target);
  };

  // Handle Save Upload from UploadDocumentModal (Consultant uploading draft, document or signed .p7m)
  const handleSaveUploadModal = (
    docId: string,
    file: DocumentAttachedFile,
    fileTarget: FileUploadTarget,
    expiryDate?: string,
    notes?: string,
    clientNotes?: string,
    feedback?: string
  ) => {
    const updated = items.map(i => {
      if (i.id === docId) {
        if (fileTarget === 'draft') {
          // Attached as Draft / Format for client
          return {
            ...i,
            draftFile: file,
            notes: notes !== undefined ? notes : i.notes,
            feedback: feedback !== undefined ? feedback : i.feedback,
            updatedAt: new Date().toISOString(),
          };
        } else if (fileTarget === 'signed') {
          // Attached as Signed File (.p7m). Il consulente può caricare lui stesso il file firmato
          // (es. ricevuto per email dal cliente) invece che riceverlo dal portale cliente: in
          // entrambi i casi serve una NUOVA verifica, quindi isVerifiedByConsultant torna false —
          // altrimenti il flag "verificato" restava vero da un check precedente (fatto quando il
          // documento era ancora 'da_firmare', in attesa di firma) nonostante il file firmato
          // effettivamente allegato non fosse mai stato controllato.
          return {
            ...i,
            signedFile: file,
            status: 'da_verificare' as const, // Put into 'da_verificare' for review
            isVerifiedByConsultant: false,
            notes: notes !== undefined ? notes : i.notes,
            clientNotes: clientNotes !== undefined ? clientNotes : i.clientNotes,
            feedback: feedback !== undefined ? feedback : i.feedback,
            updatedAt: new Date().toISOString(),
          };
        } else {
          // Attached as actual uploaded document
          return {
            ...i,
            uploadedFile: file,
            expiryDate: expiryDate !== undefined ? expiryDate : i.expiryDate,
            status: 'da_verificare' as const, // Automatically 'da_verificare' on upload!
            isVerifiedByConsultant: false,
            notes: notes !== undefined ? notes : i.notes,
            clientNotes: clientNotes !== undefined ? clientNotes : i.clientNotes,
            feedback: feedback !== undefined ? feedback : i.feedback,
            updatedAt: new Date().toISOString(),
          };
        }
      }
      return i;
    });

    handleUpdateActiveItems(updated);

    let msg = `Documento "${file.name}" caricato con successo.`;
    if (fileTarget === 'draft') msg = 'Bozza / Modello format allegato con successo per il cliente.';
    if (fileTarget === 'signed') msg = 'File firmato digitalmente (.p7m) caricato con successo.';
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Toggle "Obbligatorio" flag (Consultant only)
  const handleToggleRequired = (docId: string) => {
    if (!canManageChecklistDocuments) return;
    const updated = items.map(i => {
      if (i.id === docId) {
        return {
          ...i,
          required: !i.required,
          updatedAt: new Date().toISOString(),
        };
      }
      return i;
    });
    handleUpdateActiveItems(updated);
  };

  // Toggle "Requires Signature" flag
  const handleToggleSignatureRequired = (docId: string) => {
    if (!canManageChecklistDocuments) return;
    const updated = items.map(i => {
      if (i.id === docId) {
        const nextReq = !i.requiresSignature;
        let nextStatus = i.status;
        if (nextReq && i.isVerifiedByConsultant && (!i.signedFile && (!i.uploadedFile || !i.uploadedFile.isP7m))) {
          nextStatus = 'da_firmare' as const;
        } else if (!nextReq && i.isVerifiedByConsultant) {
          nextStatus = 'verificato' as const;
        }
        return {
          ...i,
          requiresSignature: nextReq,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        };
      }
      return i;
    });
    handleUpdateActiveItems(updated);
  };

  // Delete a specific uploaded/signed file (or draft) - Initiates in-app confirmation modal
  const handleInitiateDeleteFile = (
    item: ChecklistDocumentItem,
    fileType: 'uploaded' | 'signed' | 'draft',
    e?: React.MouseEvent
  ) => {
    if (isChecklistFrozen) return;
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const isSigned = fileType === 'signed';
    const isUploaded = fileType === 'uploaded';
    const isDraft = fileType === 'draft';
    const fileName = isDraft
      ? item.draftFile?.name
      : isSigned
      ? item.signedFile?.name
      : item.uploadedFile?.name;

    const fileLabel = isDraft
      ? 'la bozza/format'
      : isSigned
      ? 'il file firmato (.p7m)'
      : 'il file caricato';

    // Calculate the restored state
    let targetRestoredState: ChecklistDocumentItem['status'] = 'da_compilare';
    let targetVerified = false;

    if (isSigned) {
      // Deleting the signed file (.p7m)
      if (item.requiresSignature && (item.uploadedFile || item.isVerifiedByConsultant)) {
        targetRestoredState = 'da_firmare';
        targetVerified = true;
      } else {
        targetRestoredState = item.uploadedFile ? 'da_verificare' : 'da_compilare';
        targetVerified = false;
      }
    } else if (isUploaded) {
      // Deleting the main uploaded file
      targetRestoredState = 'da_compilare';
      targetVerified = false;
    }

    const stateDisplay = targetRestoredState === 'da_firmare'
      ? 'Da firmare (.p7m)'
      : targetRestoredState === 'da_verificare'
      ? 'Da verificare'
      : 'Da compilare';

    setDeleteModalState({
      isOpen: true,
      item,
      fileType,
      fileName: fileName || 'Allegato',
      fileLabel,
      stateDisplay,
      targetRestoredState,
      targetVerified,
    });
  };

  // Alias so any existing call routes directly to the in-app confirmation modal
  const handleDeleteUploadedFile = handleInitiateDeleteFile;

  // Confirm and Execute File Deletion
  const handleConfirmDeleteFile = () => {
    if (!deleteModalState) return;
    const { item, fileType, stateDisplay, targetRestoredState, targetVerified } = deleteModalState;
    const isDraft = fileType === 'draft';
    const isSigned = fileType === 'signed';

    const updated = items.map(i => {
      if (i.id === item.id) {
        if (isDraft) {
          return {
            ...i,
            draftFile: undefined,
            updatedAt: new Date().toISOString(),
          };
        } else if (isSigned) {
          return {
            ...i,
            signedFile: undefined,
            status: targetRestoredState,
            isVerifiedByConsultant: targetVerified,
            updatedAt: new Date().toISOString(),
          };
        } else {
          return {
            ...i,
            uploadedFile: undefined,
            signedFile: undefined,
            status: targetRestoredState,
            isVerifiedByConsultant: targetVerified,
            updatedAt: new Date().toISOString(),
          };
        }
      }
      return i;
    });

    handleUpdateActiveItems(updated);
    setDeleteModalState(null);
    setSuccessMessage(`${isDraft ? 'Bozza format rimossa' : isSigned ? 'File firmato (.p7m) eliminato' : 'File caricato eliminato'}. Stato ripristinato a "${stateDisplay}".`);
    setTimeout(() => setSuccessMessage(null), 3500);
  };

  // Delete single document item from current checklist - Initiates modal
  const handleDeleteDocumentItem = (docId: string, docTitle: string, e?: React.MouseEvent) => {
    if (!canManageChecklistDocuments) return;
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setDeleteItemModalState({
      isOpen: true,
      docId,
      docTitle,
    });
  };

  // Confirm and Execute Item Deletion
  const handleConfirmDeleteItem = () => {
    if (!deleteItemModalState) return;
    const { docId, docTitle } = deleteItemModalState;
    const updated = items.filter(i => i.id !== docId);
    handleUpdateActiveItems(updated);
    setDeleteItemModalState(null);
    setSuccessMessage(`Documento "${docTitle}" rimosso dal progetto.`);
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  // Helper for formatting file size
  const formatFileSize = (bytes?: number): string => {
    if (!bytes || bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  // Open modal to add new document
  const handleOpenAddDocModal = (category: 'SOCIETARI' | 'PROGETTO' = 'PROGETTO') => {
    if (!canManageChecklistDocuments) return;
    setAddDocCategory(category);
    setNewDocTitle('');
    setNewDocDescription('');
    setNewDocNotes('');
    setNewDocRequired(true);
    setNewDocRequiresSignature(false);
    setNewDocExpiryDate('');
    setNewDocDraftFileName('');
    setNewDocDraftFile(null);
    setNewDocDraftFileDataUrl(undefined);
    setNewDocDraftFileSize(undefined);
    setNewDocDraftFileType(undefined);
    setIsDraftDragOver(false);
    if (draftFileInputRef.current) {
      draftFileInputRef.current.value = '';
    }
    setIsAddDocModalOpen(true);
  };

  // Handle Draft file selection from input
  const handleDraftFileSelected = (file: File) => {
    setNewDocDraftFile(file);
    setNewDocDraftFileName(file.name);
    setNewDocDraftFileSize(file.size);
    setNewDocDraftFileType(file.type || 'application/octet-stream');

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewDocDraftFileDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDraftDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraftDragOver(true);
  };

  const handleDraftDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraftDragOver(false);
  };

  const handleDraftDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraftDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleDraftFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleRemoveDraftFile = () => {
    setNewDocDraftFile(null);
    setNewDocDraftFileName('');
    setNewDocDraftFileDataUrl(undefined);
    setNewDocDraftFileSize(undefined);
    setNewDocDraftFileType(undefined);
    if (draftFileInputRef.current) {
      draftFileInputRef.current.value = '';
    }
  };

  // Save new custom document
  const handleSaveNewDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocTitle.trim()) return;

    const newId = `doc_${addDocCategory.toLowerCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    let attachedDraft: DocumentAttachedFile | undefined = undefined;
    if (addDocCategory === 'PROGETTO' && (newDocDraftFileName.trim() || newDocDraftFile)) {
      const finalDraftName = newDocDraftFileName.trim() || newDocDraftFile?.name || 'Bozza_Format.docx';
      attachedDraft = {
        name: finalDraftName,
        size: newDocDraftFileSize || (newDocDraftFile ? newDocDraftFile.size : 1024 * 120),
        type: newDocDraftFileType || (finalDraftName.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf'),
        uploadedAt: new Date().toISOString(),
        uploadedBy: 'Consulente',
        dataUrl: newDocDraftFileDataUrl || undefined,
      };
    }

    const newItem: ChecklistDocumentItem = {
      id: newId,
      key: newDocTitle.toLowerCase().replace(/[^a-z0-9]/g, '_'),
      title: newDocTitle.trim(),
      description: newDocDescription.trim() || (addDocCategory === 'SOCIETARI' ? 'Documento societario o anagrafico dell\'impresa' : 'Documento specifico richiesto per il progetto/bando'),
      category: addDocCategory,
      required: newDocRequired,
      requiresSignature: newDocRequiresSignature,
      status: 'da_compilare',
      isVerifiedByConsultant: false,
      notes: newDocNotes.trim() || undefined,
      expiryDate: addDocCategory === 'SOCIETARI' ? (newDocExpiryDate.trim() || undefined) : undefined,
      draftFile: attachedDraft,
      isMasterCompanyDoc: addDocCategory === 'SOCIETARI',
      updatedAt: new Date().toISOString(),
    };

    const updated = [...items, newItem];
    handleUpdateActiveItems(updated);
    setIsAddDocModalOpen(false);
    setSuccessMessage(`Nuovo documento "${newItem.title}" aggiunto al progetto.`);
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Item notes change
  const handleItemNotesChange = (id: string, notes: string) => {
    const updated = items.map(i => i.id === id ? { ...i, notes, updatedAt: new Date().toISOString() } : i);
    handleUpdateActiveItems(updated);
  };

  // Filtered documents for active checklist
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      const normalizedCat = normalizeCategory(item.category);
      if (selectedCategoryFilter !== 'ALL' && normalizedCat !== selectedCategoryFilter && item.category !== selectedCategoryFilter) {
        return false;
      }
      if (selectedStatusFilter !== 'ALL' && item.status !== selectedStatusFilter) {
        return false;
      }
      if (searchDocTerm.trim()) {
        const q = searchDocTerm.toLowerCase();
        const matchesTitle = item.title.toLowerCase().includes(q);
        const matchesDesc = item.description.toLowerCase().includes(q);
        const matchesNotes = (item.notes || '').toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesNotes) return false;
      }
      return true;
    });
  }, [items, selectedCategoryFilter, selectedStatusFilter, searchDocTerm]);

  // Statistics
  const stats = useMemo(() => {
    const total = items.length;
    const verified = items.filter(i => i.status === 'verificato').length;
    const toSign = items.filter(i => i.status === 'da_firmare').length;
    const toVerify = items.filter(i => i.status === 'da_verificare').length;
    const toFill = items.filter(i => i.status === 'da_compilare').length;
    const notApplicable = items.filter(i => i.status === 'non_applicabile').length;
    const applicableTotal = total - notApplicable;
    const completionPercentage = applicableTotal > 0 ? Math.round((verified / applicableTotal) * 100) : 100;

    return {
      total,
      verified,
      toSign,
      toVerify,
      toFill,
      notApplicable,
      applicableTotal,
      completionPercentage,
    };
  }, [items]);

  // Apre il file: dal Google Drive (tramite il server), da Storage (url) o incorporato (dataUrl).
  // Senza contenuto non si scarica nulla: mai un file sostitutivo.
  const handleDownloadFile = (file: DocumentAttachedFile, title: string) => {
    if (isLostFile(file)) {
      alert(`Il file "${file.name}" di "${title}" non è mai stato salvato (caricato prima che EdiGest salvasse i file su Storage): va caricato di nuovo.`);
      return;
    }
    openAttachedFile(file, { checklistId: activeChecklist?.id })
      .catch(err => alert(err?.message || `Il file di "${title}" non è disponibile.`));
  };

  // If user is client, or consultant toggled preview mode, render dedicated client view
  if (isClientUser || isClientPreviewMode) {
    return (
      <ClientChecklistView
        currentUser={currentUser}
        checklists={clientCompanyVat
          ? checklists.filter(c => (c.companyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '') === clientCompanyVat)
          : checklists}
        onUpdateChecklist={(updated) => {
          const updatedList = checklists.map(c => c.id === updated.id ? updated : c);
          handleSaveChecklists(updatedList);
        }}
        onClientItemOperation={isClientUser ? async (updated, operation) => {
          // Aggiornamento immediato a schermo; se il server rifiuta o non risponde si torna allo
          // stato reale ricevuto dal cloud, così il cliente non vede un caricamento mai avvenuto.
          setChecklists(prev => prev.map(c => c.id === updated.id ? updated : c));
          const result = await applyClientChecklistItemOperation(operation);
          if (!result.success) recomputeClientChecklists();
          return result;
        } : undefined}
        onOpenChangePassword={onOpenChangePassword}
        onExitPreviewMode={() => setIsClientPreviewMode(false)}
        isSimulatedPreview={isClientPreviewMode}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Top: Codice Fiscale & Portfolio Verification Frame */}
      <div id="document-checklist-vat-lookup-card" className="bg-white border border-[#D6DCD4] rounded-xl p-5 shadow-xs transition-all">
        {/* Header */}
        <div className="pb-4 border-b border-[#F0F2EF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
                <ClipboardCheck className="w-5 h-5" />
              </span>
              <h3 className="text-base font-serif font-bold text-[#12202F]">
                Progetti
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Servizio di raccolta fascicoli per bandi e agevolazioni con invito clienti, bozze, verifica conformità e firma digitale .p7m
            </p>
          </div>

          {/* Controllo "Elenco Check-list" per consulente / collaboratore attivo */}
          <div className="relative shrink-0" ref={overviewDropdownRef}>
            <button
              type="button"
              id="btn-consultant-checklists-overview"
              onClick={() => setIsOverviewDropdownOpen(prev => !prev)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 border rounded-xl text-xs font-bold transition shadow-xs cursor-pointer ${
                isOverviewDropdownOpen
                  ? 'bg-[#3C6E47] text-white border-[#3C6E47] ring-2 ring-[#3C6E47]/20'
                  : 'bg-[#ECF4EE] hover:bg-[#DCEADA] text-[#3C6E47] border-[#88B792]'
              }`}
              title="Visualizza e seleziona i progetti del consulente/tecnico"
            >
              <FolderKanban className={`w-4 h-4 ${isOverviewDropdownOpen ? 'text-white' : 'text-[#3C6E47]'}`} />
              <span>Elenco progetti</span>
              <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                isOverviewDropdownOpen ? 'bg-[#2F5637] text-white' : 'bg-[#DCEADA] text-[#3C6E47]'
              }`}>
                {consultantChecklistsOverview.length}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isOverviewDropdownOpen ? 'rotate-180 text-white' : 'text-[#3C6E47]'
              }`} />
            </button>

            {/* Dropdown Popover */}
            {isOverviewDropdownOpen && (
              <div className="absolute right-0 top-full mt-2 w-80 sm:w-[420px] max-w-[92vw] bg-white border border-[#D6DCD4] rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                {/* Popover Header */}
                <div className="p-3.5 bg-[#12202F] text-white border-b border-[#1F3A5F] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FolderKanban className="w-4 h-4 text-[#B8862E]" />
                    <div>
                      <h4 className="text-xs font-serif font-bold text-white">Elenco progetti</h4>
                      <p className="text-[10px] text-slate-300 font-mono">
                        {consultantChecklistsOverview.filter(c => c.status === 'aperta').length} aperte • {consultantChecklistsOverview.filter(c => c.status === 'chiusa').length} chiuse (totale {consultantChecklistsOverview.length})
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsOverviewDropdownOpen(false)}
                    className="text-slate-400 hover:text-white p-1 rounded-md transition cursor-pointer"
                    title="Chiudi"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Filter Search Input (if > 3 items) */}
                {consultantChecklistsOverview.length > 3 && (
                  <div className="p-2.5 bg-[#F0F2EF]/50 border-b border-[#D6DCD4]">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={overviewSearchQuery}
                        onChange={(e) => setOverviewSearchQuery(e.target.value)}
                        placeholder="Cerca cliente, progetto o P.IVA..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#D6DCD4] rounded-lg outline-hidden focus:ring-2 focus:ring-[#1F3A5F]/20 focus:border-[#1F3A5F]"
                        autoFocus
                      />
                      {overviewSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setOverviewSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* List of Checklists */}
                <div className="max-h-84 overflow-y-auto divide-y divide-slate-100">
                  {filteredConsultantChecklists.length === 0 ? (
                    <div className="p-6 text-center text-slate-400 text-xs">
                      {consultantChecklistsOverview.length === 0 ? (
                        <>
                          <FolderKanban className="w-8 h-8 text-slate-300 mx-auto mb-2 opacity-50" />
                          <p className="font-semibold text-slate-600">Nessun progetto registrato</p>
                          <p className="text-[11px] text-slate-400 mt-1">Crea un nuovo progetto inserendo la P.IVA/CF del cliente.</p>
                        </>
                      ) : (
                        <>
                          <Search className="w-6 h-6 text-slate-300 mx-auto mb-1.5 opacity-50" />
                          <p className="font-semibold text-slate-600">Nessun risultato per &quot;{overviewSearchQuery}&quot;</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">Prova a modificare i termini di ricerca.</p>
                        </>
                      )}
                    </div>
                  ) : (
                    filteredConsultantChecklists.map((item) => {
                      const isCurrent = item.id === selectedChecklistId;
                      const isOpen = item.status === 'aperta';

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectChecklistFromOverview(item)}
                          className={`w-full text-left p-3 transition flex flex-col gap-1.5 cursor-pointer ${
                            isCurrent
                              ? 'bg-[#F0F2EF] border-l-4 border-[#1F3A5F] pl-2.5'
                              : 'hover:bg-[#F0F2EF]/40'
                          }`}
                        >
                          {/* Row 1: Client Name + Status Badge */}
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-[#12202F] truncate flex items-center gap-1.5" title={item.companyName}>
                              <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span className="truncate">{item.companyName}</span>
                            </span>

                            {/* Status: Aperta o Chiusa */}
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              isOpen
                                ? 'bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792]'
                                : 'bg-slate-100 text-slate-700 border border-slate-300'
                            }`}>
                              {isOpen ? (
                                <>
                                  <Unlock className="w-2.5 h-2.5 text-[#3C6E47]" />
                                  <span>Aperto</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-2.5 h-2.5 text-slate-600" />
                                  <span>Chiuso</span>
                                </>
                              )}
                            </span>
                          </div>

                          {/* Row 2: Checklist Name */}
                          <div className="text-[11px] font-medium text-[#1F3A5F] truncate flex items-center gap-1.5" title={item.checklist.name}>
                            <FileSpreadsheet className="w-3 h-3 text-[#B8862E] shrink-0" />
                            <span className="truncate font-mono font-bold">{item.checklist.name}</span>
                          </div>

                          {/* Row 3: Meta (CF/P.IVA, Data di apertura) */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 pt-0.5 border-t border-slate-100/60">
                            <span className="font-mono">
                              CF/P.IVA: <strong className="text-[#12202F]">{item.companyVat || '—'}</strong>
                            </span>
                            <span className="flex items-center gap-1 font-mono">
                              <Calendar className="w-3 h-3 text-[#1F3A5F]" />
                              <span>Apertura: {item.createdAtStr}</span>
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Popover Footer */}
                {consultantChecklistsOverview.length > 0 && (
                  <div className="p-2 bg-[#F0F2EF]/60 border-t border-[#D6DCD4] text-center text-[10px] text-slate-500">
                    Seleziona una voce per accedere direttamente e compilare i dati del cliente
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Input di Ricerca Codice Fiscale / Partita IVA & Selezione Portfolio */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
          {/* Col 1: Box CF / Partita IVA */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1">
              Codice Fiscale / Partita IVA Impresa
            </label>
            <div className="relative">
              <input
                type="text"
                disabled={!canAddCompanies}
                value={vatInput}
                onChange={(e) => {
                  if (!canAddCompanies) return;
                  setVatInput(e.target.value);
                }}
                placeholder={!canAddCompanies ? "Seleziona un'azienda dal portfolio" : "Es. 06804260484 o IT..."}
                className={`w-full text-xs font-mono font-bold uppercase pl-3 pr-10 py-2 border rounded-lg outline-hidden transition-all ${
                  !canAddCompanies
                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed placeholder:font-sans placeholder:font-normal'
                    : 'border-[#D6DCD4] bg-[#F0F2EF]/40 focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 focus:border-[#1F3A5F] text-[#12202F] placeholder:font-sans placeholder:font-normal'
                }`}
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                {isLookingUp ? (
                  <Loader2 className="w-4 h-4 text-[#1F3A5F] animate-spin" />
                ) : vatInput.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setVatInput('');
                      setDetectedCompany(null);
                      lastLookedUpVatRef.current = '';
                      if (onSwitchCompany) {
                        onSwitchCompany({
                          id: 'ent_' + Date.now(),
                          companyName: '',
                          vatNumber: '',
                          atecoCode: '',
                          city: '',
                          relationship: 'richiedente',
                          isMainApplicant: true,
                        });
                      }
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
              htmlFor="checklist-portfolio-select"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] mb-1 flex items-center justify-between"
            >
              <span className="flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
                Aziende nel tuo portfolio ({companies.length})
              </span>
            </label>
            <div className="relative">
              <select
                id="checklist-portfolio-select"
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

        {/* Feedback messages */}
        {error && (
          <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Box Impresa Trovata con Elenco Check-list Documentali */}
        {detectedCompany && (
          <div className="mt-4 p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-4">
            {/* Anagrafica Impresa e Pulsante Aggiungi a Portfolio */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-slate-200/80">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-[#F3E6C8] text-[#1F3A5F] rounded-lg mt-0.5 shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{detectedCompany.companyName}</span>
                    {isCompanyInPortfolio && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        In Portafoglio
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-1">
                    <span>P.IVA/CF: <strong className="text-slate-800 font-mono">{detectedCompany.vatNumber}</strong></span>
                    {detectedCompany.atecoCode && (
                      <span>ATECO: <strong className="text-slate-800 font-mono">{detectedCompany.atecoCode}</strong></span>
                    )}
                    {detectedCompany.city && (
                      <span>Sede: <strong className="text-slate-800">{detectedCompany.city}</strong></span>
                    )}
                  </div>
                </div>
              </div>

              {/* Pulsante: Aggiungi azienda a portfolio (se non presente) */}
              <div className="flex flex-wrap items-center gap-2 self-start md:self-center shrink-0">
                {!isCompanyInPortfolio && canAddCompanies && (
                  <button
                    type="button"
                    id="btn-add-company-to-portfolio-checklist"
                    onClick={() => handleAddToPortfolio()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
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
              </div>
            </div>

            {/* ELENCO DELLE CHECK LIST DOCUMENTALI DELL'AZIENDA */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#1F3A5F]" />
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Elenco progetti
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.2 rounded-full bg-slate-200 text-slate-700">
                    {companyProjects.length + legacyChecklists.length} {companyProjects.length + legacyChecklists.length === 1 ? 'progetto' : 'progetti'}
                  </span>
                </div>

                {canCreateChecklists && (
                <button
                  type="button"
                  id="btn-new-document-checklist"
                  disabled={!canCreateChecklists}
                  onClick={() => {
                    if (!canCreateChecklists) return;
                    handleOpenCreateModal();
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors shadow-2xs ${
                    !canCreateChecklists
                      ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
                      : 'bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white cursor-pointer'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuovo progetto</span>
                </button>
                )}
              </div>

              {/* Progetti (con fasi, stati e importi) */}
              {companyProjects.length > 0 && (
                <CompanyProjectsTable
                  projects={companyProjects}
                  checklists={checklists}
                  users={users}
                  selectedPhaseId={selectedChecklistId}
                  onSelectPhase={setSelectedChecklistId}
                />
              )}

              {/* Check-list create prima dei progetti (da migrare): elenco precedente */}
              {(legacyChecklists.length > 0 || companyProjects.length === 0) && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100/80 text-slate-600 font-semibold border-b border-slate-200">
                      <th className="py-2.5 px-3">Nome progetto</th>
                      <th className="py-2.5 px-3">Nome del Progetto</th>
                      <th className="py-2.5 px-3">E-mail abilitate</th>
                      <th className="py-2.5 px-3">Assegnato a</th>
                      <th className="py-2.5 px-3 text-center">Stato</th>
                      <th className="py-2.5 px-3">Data Creazione</th>
                      <th className="py-2.5 px-3">Data Chiusura</th>
                      <th className="py-2.5 px-3 text-center">Avanzamento</th>
                      <th className="py-2.5 px-3 text-right">Azioni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {legacyChecklists.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-400">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <Layers className="w-8 h-8 text-slate-300 stroke-[1.5]" />
                            <p className="text-xs font-semibold text-slate-600">Nessun progetto presente per questa azienda</p>
                            {canCreateChecklists && <p className="text-[11px] text-slate-400">Clicca sul pulsante &quot;+ Nuovo progetto&quot; per creare il primo progetto</p>}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      legacyChecklists.map((chk) => {
                      const isSelected = chk.id === selectedChecklistId;
                      const chkVerified = (chk.items || []).filter(i => i.status === 'verificato').length;
                      const chkApplicable = (chk.items || []).filter(i => i.status !== 'non_applicabile').length;
                      const chkPct = chkApplicable > 0 ? Math.round((chkVerified / chkApplicable) * 100) : 100;
                      const clientCount = (chk.clientEmails || []).length;

                      return (
                        <tr
                          key={chk.id}
                          onClick={() => setSelectedChecklistId(chk.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#F8F3EA]/70 hover:bg-[#F8F3EA]'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          {/* Nome Check-list */}
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              {isSelected ? (
                                <FolderOpen className="w-4 h-4 text-[#B8862E] shrink-0" />
                              ) : (
                                <FolderCheck className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                  <span className="truncate">{chk.name}</span>
                                  {isSelected && (
                                    <span className="text-[10px] font-bold text-[#1F3A5F] bg-[#F3E6C8] px-1.5 py-0.2 rounded shrink-0">
                                      Selezionato
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Nome del Progetto */}
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="font-medium truncate max-w-[160px]">{chk.projectName || '—'}</span>
                            </div>
                          </td>

                          {/* E-mail abilitate */}
                          <td className="py-2.5 px-3">
                            {clientCount > 0 ? (
                              <div className="flex items-center gap-1 text-[11px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200 w-fit">
                                <Mail className="w-3 h-3 text-blue-600" />
                                <span>{clientCount} {clientCount === 1 ? 'indirizzo' : 'indirizzi'}</span>
                                {(() => {
                                  const accessed = (chk.clientEmails || []).filter(e => hasClientAccessed(findClientByEmail(users, e))).length;
                                  return accessed > 0 ? (
                                    <span className="inline-flex items-center gap-0.5 text-[#2F5637] font-semibold" title={`${accessed} su ${clientCount} hanno effettuato l'accesso`}>
                                      <CheckCircle2 className="w-3 h-3" /> {accessed}
                                    </span>
                                  ) : null;
                                })()}
                              </div>
                            ) : (
                              <span className="text-slate-400 text-[11px] italic">Nessun invito</span>
                            )}
                          </td>

                          {/* Utente assegnato */}
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            {(() => {
                              const assignedIds = chk.assignedCollaboratorIds || [];
                              const assignedCollabs = users.filter(u => assignedIds.includes(u.id));
                              const isCollabUser = currentUser.role === 'collaboratore';
                              const isAssignedToMe = assignedIds.includes(currentUser.id) || (isCollabUser && (currentUser.assignedChecklistIds || []).includes(chk.id));
                              const canManage = currentUser.role === 'admin';

                              if (isAssignedToMe) {
                                return (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                    <UserCheck className="w-3 h-3 text-emerald-600" />
                                    Assegnato a te
                                  </span>
                                );
                              }

                              if (assignedCollabs.length > 0) {
                                return (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {assignedCollabs.slice(0, 2).map(c => (
                                      <span
                                        key={c.id}
                                        className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded-md border border-indigo-200"
                                        title={c.email}
                                      >
                                        <UserCheck className="w-2.5 h-2.5 text-indigo-600" />
                                        <span className="truncate max-w-[80px]">{c.name.split(' ')[0]}</span>
                                      </span>
                                    ))}
                                    {assignedCollabs.length > 2 && (
                                      <span className="text-[10px] text-slate-500 font-bold bg-slate-100 px-1 py-0.5 rounded">
                                        +{assignedCollabs.length - 2}
                                      </span>
                                    )}
                                    {canManage && (
                                      <button
                                        type="button"
                                        onClick={(e) => handleOpenAssignModal(chk, e)}
                                        className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition cursor-pointer"
                                        title="Cambia l'utente assegnato"
                                      >
                                        <Users className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                );
                              }

                              if (canManage) {
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenAssignModal(chk, e)}
                                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-indigo-600 bg-slate-50 hover:bg-indigo-50 border border-dashed border-slate-300 hover:border-indigo-300 px-2 py-0.5 rounded transition cursor-pointer"
                                    title="Assegna il fascicolo a un utente"
                                  >
                                    <Users className="w-3 h-3" />
                                    <span>Assegna</span>
                                  </button>
                                );
                              }

                              return <span className="text-amber-700 text-[11px] font-semibold">Da assegnare</span>;
                            })()}
                          </td>

                          {/* Stato: Aperta / Chiusa */}
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={(e) => handleToggleChecklistStatus(chk.id, e)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                                chk.status === 'aperta'
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300'
                              }`}
                              title={chk.status === 'aperta' ? 'Clicca per segnare come chiuso' : 'Clicca per Riaprire'}
                            >
                              {chk.status === 'aperta' ? (
                                <>
                                  <Unlock className="w-3 h-3 text-emerald-600" />
                                  <span>Aperto</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3 h-3 text-slate-500" />
                                  <span>Chiuso</span>
                                </>
                              )}
                            </button>
                          </td>

                          {/* Data Creazione */}
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 font-mono text-[11px]">
                            <div className="flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              <span>{formatDateIt(chk.createdAt)}</span>
                            </div>
                          </td>

                          {/* Data Chiusura */}
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 font-mono text-[11px]">
                            {chk.status === 'chiusa' && chk.closedAt ? (
                              <div className="flex items-center gap-1 text-slate-700 font-semibold">
                                <CheckCircle className="w-3 h-3 text-slate-500" />
                                <span>{formatDateIt(chk.closedAt)}</span>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">—</span>
                            )}
                          </td>

                          {/* Avanzamento */}
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <div className="flex flex-col items-center gap-0.5">
                              <span className="text-[11px] font-bold text-slate-700">
                                {chkVerified}/{chkApplicable} ({chkPct}%)
                              </span>
                              <div className="w-16 bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    chkPct === 100 ? 'bg-emerald-500' : 'bg-amber-500'
                                  }`}
                                  style={{ width: `${chkPct}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          {/* Azioni */}
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              {(currentUser.role === 'consulente' || currentUser.role === 'admin') && (
                                <button
                                  type="button"
                                  onClick={(e) => handleOpenAssignModal(chk, e)}
                                  className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition cursor-pointer"
                                  title="Assegna a collaboratori"
                                >
                                  <Users className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={!canEditChecklistSettings}
                                onClick={(e) => {
                                  if (!canEditChecklistSettings) return;
                                  handleOpenEditModal(chk, e);
                                }}
                                className={`p-1 rounded transition ${
                                  !canEditChecklistSettings
                                    ? 'text-slate-300 cursor-not-allowed opacity-50'
                                    : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer'
                                }`}
                                title={!canEditChecklistSettings ? undefined : "Modifica progetto & Gestione Email Clienti"}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {canDeleteChecklists && (
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteChecklist(chk.id, chk.name, e)}
                                  className="p-1 rounded transition text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Elimina progetto"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    }))}
                  </tbody>
                </table>
              </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Progetto della fase selezionata: stato, importi, fasi, azioni */}
      {activeProject && activeChecklist && (
        <ProjectPanel
          project={activeProject}
          phaseChecklists={checklists.filter(c => c.projectId === activeProject.id)}
          selectedPhaseId={activeChecklist.id}
          onSelectPhase={setSelectedChecklistId}
          currentUser={currentUser}
          users={users}
          onClosePhase={async (phaseId, amounts) => {
            const result = await runOnActiveProject(p => closePhaseAction(p, phaseId, amounts, projectActor, new Date().toISOString()));
            if (typeof result !== 'string') proposeBandoChanges(result, phaseId);
            return handleProjectResult(result, 'Fase chiusa.');
          }}
          onApprove={async amounts => handleProjectResult(
            await runOnActiveProject(p => approveAction(p, amounts, projectActor, new Date().toISOString())),
            'Domanda approvata: importi ammessi confermati.'
          )}
          onCompleteSubmitted={async amounts => handleProjectResult(
            await runOnActiveProject(p => completeSubmittedAction(p, amounts, projectActor, new Date().toISOString())),
            'Importi della domanda registrati.'
          )}
          onDisburse={async amounts => handleProjectResult(
            await runOnActiveProject(p => disburseAction(p, amounts, projectActor, new Date().toISOString())),
            'Erogazione registrata.'
          )}
          onCloseProject={async reason => handleProjectResult(
            await runOnActiveProject(p => closeProjectAction(p, reason, projectActor, new Date().toISOString())),
            'Progetto chiuso con esito negativo.'
          )}
          onUnlock={async target => {
            const err = handleProjectResult(
              await runOnActiveProject(p => unlockAction(p, target, projectActor, new Date().toISOString())),
              'Importi sbloccati: correggili e salva per bloccarli di nuovo.'
            );
            if (err) { setError(err); setTimeout(() => setError(null), 5000); }
            return err;
          }}
          onCorrect={async (target, amounts) => handleProjectResult(
            await runOnActiveProject(p => correctAmountsAction(p, target, amounts, projectActor, new Date().toISOString())),
            'Importi corretti e bloccati di nuovo.'
          )}
          onOpenPhase={handleOpenPhaseModal}
          contractOptions={contractOptionsFor(activeProject.companyVat, activeProject.id)}
          onSetContract={async contract => {
            try {
              await setProjectContract(activeProject.id, contract);
              return null;
            } catch (err: any) {
              console.error('Associazione del contratto non riuscita', err);
              return 'Associazione del contratto non riuscita.';
            }
          }}
          onSetUploadNotify={async value => {
            try {
              await setProjectUploadNotify(activeProject.id, value);
              return null;
            } catch (err: any) {
              console.error("Impostazione dell'email ai caricamenti non riuscita", err);
              return 'Salvataggio non riuscito.';
            }
          }}
          onUndo={async () => {
            const step = activeProject ? undoableStep(activeProject) : null;
            const result = await runOnActiveProject(p => undoLastStepAction(p, projectActor, new Date().toISOString()));
            // Annullata l'apertura di una fase: la sua check-list si elimina e si torna alla fase precedente.
            if (typeof result !== 'string' && step?.kind === 'cancel_phase') {
              const chkId = step.phase.id;
              deleteChecklistFromFirestore(chkId).catch(err => console.error('Eliminazione della check-list della fase non riuscita', err));
              handleSaveChecklists(checklists.filter(c => c.id !== chkId));
              if (matchedPortfolioCompany && onUpdateCompany) {
                onUpdateCompany({
                  ...matchedPortfolioCompany,
                  documentChecklists: (matchedPortfolioCompany.documentChecklists || []).filter(c => c && c.id !== chkId),
                  updatedAt: new Date().toISOString(),
                });
              }
              const previous = result.phases[result.phases.length - 1];
              if (previous) setSelectedChecklistId(previous.id);
            }
            return handleProjectResult(result, 'Passo annullato: il progetto è tornato allo stato precedente.');
          }}
        />
      )}

      {/* Main Checklist Items Section */}
      {!activeChecklist ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#F8F3EA] text-[#B8862E] flex items-center justify-center mx-auto">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">
            {!detectedCompany && !matchedPortfolioCompany
              ? 'Nessuna Impresa Selezionata'
              : 'Nessun progetto presente'}
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {!detectedCompany && !matchedPortfolioCompany
              ? 'Inserisci il Codice Fiscale o la Partita IVA dell\'impresa nel campo sopra per visualizzare o gestire i fascicoli, oppure consulta l\'"Elenco progetti".'
              : 'Non è presente alcun progetto per questa azienda. Crea un nuovo progetto per iniziare a richiedere, raccogliere e verificare i documenti.'}
          </p>
          {(detectedCompany || matchedPortfolioCompany) && (
            <div className="pt-2">
              <button
                type="button"
                id="btn-create-first-checklist"
                disabled={!canCreateChecklists}
                onClick={() => {
                  if (!canCreateChecklists) return;
                  handleOpenCreateModal();
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg shadow-xs transition ${
                  !canCreateChecklists
                    ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
                    : 'bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Crea nuovo progetto</span>
              </button>
            </div>
          )}
        </div>
      ) : (
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
        {/* Top summary & progress bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileCheck className="w-4 h-4 text-[#B8862E]" />
                <span>Fascicolo Documentale: {activeChecklist?.name || 'Progetto'}</span>
              </h4>
              {activeChecklist && (
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                  activeChecklist.status === 'aperta'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}>
                  {activeChecklist.status === 'aperta' ? 'Aperta' : 'Chiusa'}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              {activeChecklist?.projectName && (
                <span>Bando / Progetto: <strong className="text-slate-700">{activeChecklist.projectName}</strong></span>
              )}
              <span>Creata: <strong className="text-slate-700 font-mono">{formatDateIt(activeChecklist?.createdAt)}</strong></span>
              {activeChecklist?.status === 'chiusa' && activeChecklist.closedAt && (
                <span>Chiusa: <strong className="text-slate-700 font-mono">{formatDateIt(activeChecklist.closedAt)}</strong></span>
              )}
            </p>

            {/* Clienti invitati alla fase: vedono e caricano i documenti dal portale cliente */}
            {activeChecklist && (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className="text-xs text-slate-600 font-medium flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-[#1F3A5F]" />
                  <span>Clienti invitati:</span>
                </span>
                {(activeChecklist.clientEmails || []).length > 0 ? (
                  <strong className="text-xs text-blue-700 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {(activeChecklist.clientEmails || []).map(email => <ClientEmailWithAccess key={email} email={email} users={users} />)}
                  </strong>
                ) : (
                  <span className="text-xs text-slate-400 italic">nessuno</span>
                )}
                {canEditChecklistSettings && (
                  <button
                    type="button"
                    onClick={(e) => handleOpenEditModal(activeChecklist, e)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border border-[#A6BFDC] text-[#1F3A5F] bg-white hover:bg-[#F8F3EA] cursor-pointer"
                    title="Invita clienti a questa fase o togli l'accesso"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>{(activeChecklist.clientEmails || []).length === 0 ? 'Invita clienti' : 'Modifica clienti'}</span>
                  </button>
                )}
              </div>
            )}

            {isChecklistFrozen && (
              <p className="mt-2 text-[11px] text-slate-700 bg-slate-100 border border-slate-300 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                Fase chiusa: i documenti sono congelati. Si possono solo scaricare i file caricati, anche firmati.
              </p>
            )}

            {activeChecklist?.driveFolderId && !isClientUser && (
              <a
                href={`https://drive.google.com/drive/folders/${activeChecklist.driveFolderId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1F3A5F] hover:underline"
                title="Cartella della fase sul Google Drive della società (sola lettura)"
              >
                <ExternalLink className="w-3 h-3" /> Cartella su Google Drive
              </a>
            )}

            {/* Utente assegnato al fascicolo attivo */}
            <div className="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-slate-100">
              <span className="text-xs text-slate-600 font-medium flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>Utente assegnato:</span>
              </span>
              {(() => {
                const assignedIds = activeChecklist?.assignedCollaboratorIds || [];
                const assignedCollabs = users.filter(u => assignedIds.includes(u.id));
                const canManage = currentUser.role === 'admin';

                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {assignedCollabs.length === 0 ? (
                      <span className="text-xs font-semibold text-amber-700">Da assegnare</span>
                    ) : (
                      assignedCollabs.map(c => (
                        <span
                          key={c.id}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full"
                          title={c.email}
                        >
                          <UserCheck className="w-3 h-3 text-indigo-600" />
                          <span>{c.name}</span>
                        </span>
                      ))
                    )}
                    {canManage && activeChecklist && (
                      <button
                        type="button"
                        onClick={(e) => handleOpenAssignModal(activeChecklist, e)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer ml-1"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>{assignedCollabs.length === 0 ? 'Assegna ora' : 'Modifica assegnazione'}</span>
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Fase aperta di un progetto con bando: le differenze dal modello si possono proporre subito */}
            {hasFullAccess(currentUser) && activeChecklist && !isChecklistFrozen && activeProject?.bandoId &&
              bandi.some(b => b.id === activeProject.bandoId) && bandoPhaseFor(activeChecklist.phaseType) && (
              <button
                type="button"
                onClick={handleProposeToBando}
                disabled={isProposingToBando}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs disabled:opacity-60"
                title="Invia al bando le differenze tra questa check-list e il modello della fase, come modifiche proposte da accettare nella pagina del bando"
              >
                {isProposingToBando ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1F3A5F]" /> : <BookmarkPlus className="w-3.5 h-3.5 text-[#1F3A5F]" />}
                <span>Proponi al modello del bando</span>
              </button>
            )}
            {hasFullAccess(currentUser) && activeChecklist && (
              <button
                type="button"
                onClick={() => setIsActivityLogOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs"
                title="Tutte le azioni svolte su questo progetto, con data, ora e utente"
              >
                <History className="w-3.5 h-3.5 text-[#1F3A5F]" />
                <span>Registro attività</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsClientPreviewMode(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F8F3EA] hover:bg-[#F3E6C8] text-[#162B47] border border-[#E7C581] rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs"
              title="Visualizza l'interfaccia esattamente come la vede il cliente"
            >
              <Eye className="w-3.5 h-3.5 text-[#1F3A5F]" />
              <span>Anteprima portale cliente</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Printer className="w-3.5 h-3.5 text-slate-300" />
              <span>Stampa / PDF</span>
            </button>
          </div>
        </div>

        {/* State Machine KPI Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
          <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3 text-center">
            <span className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Totale Documenti</span>
            <span className="text-base font-bold font-mono text-slate-900">{stats.total}</span>
          </div>
          <div className="bg-slate-100/70 border border-slate-200 rounded-lg p-3 text-center">
            <span className="block text-[10px] font-semibold text-slate-600 uppercase tracking-wider">Da Compilare</span>
            <span className="text-base font-bold font-mono text-slate-800">{stats.toFill}</span>
          </div>
          <div className="bg-amber-50 border border-amber-200/80 rounded-lg p-3 text-center">
            <span className="block text-[10px] font-semibold text-amber-700 uppercase tracking-wider">Da Verificare</span>
            <span className="text-base font-bold font-mono text-amber-800">{stats.toVerify}</span>
          </div>
          <div className="bg-indigo-50 border border-indigo-200/80 rounded-lg p-3 text-center">
            <span className="block text-[10px] font-semibold text-indigo-700 uppercase tracking-wider">Da Firmare (.p7m)</span>
            <span className="text-base font-bold font-mono text-indigo-800">{stats.toSign}</span>
          </div>
          <div className="bg-emerald-50 border border-emerald-200/80 rounded-lg p-3 text-center">
            <span className="block text-[10px] font-semibold text-emerald-700 uppercase tracking-wider">Verificati</span>
            <span className="text-base font-bold font-mono text-emerald-800">{stats.verified}</span>
          </div>
        </div>

        {/* Linear Progress Bar */}
        <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
          <div
            className={`h-full transition-all duration-500 rounded-full ${
              stats.completionPercentage === 100
                ? 'bg-emerald-500'
                : stats.completionPercentage >= 50
                ? 'bg-amber-500'
                : 'bg-blue-600'
            }`}
            style={{ width: `${stats.completionPercentage}%` }}
          />
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            <button
              type="button"
              onClick={() => setSelectedCategoryFilter('ALL')}
              className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap transition cursor-pointer ${
                selectedCategoryFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Tutte le Categorie ({items.length})
            </button>
            {Object.entries(CATEGORY_INFO).map(([catKey, cat]) => {
              const count = items.filter(i => (i.category === catKey || normalizeCategory(i.category) === catKey)).length;
              return (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setSelectedCategoryFilter(catKey)}
                  className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                    selectedCategoryFilter === catKey
                      ? 'bg-[#B8862E] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className="text-[10px] opacity-80">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Search box & Status filter */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-48">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchDocTerm}
                onChange={(e) => setSearchDocTerm(e.target.value)}
                placeholder="Cerca documento..."
                className="w-full pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-1.5 focus:ring-[#B8862E]"
              />
            </div>

            <select
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value)}
              className="text-xs px-2.5 py-1 border border-slate-300 rounded-lg bg-white outline-hidden focus:ring-1.5 focus:ring-[#B8862E]"
            >
              <option value="ALL">Tutti gli stati</option>
              <option value="da_compilare">Da compilare</option>
              <option value="da_verificare">Da verificare</option>
              <option value="da_firmare">Da firmare (.p7m)</option>
              <option value="verificato">Verificato</option>
              <option value="non_applicabile">Non applicabile</option>
            </select>
          </div>
        </div>

        {/* Legend / Workflow Guide Banner */}
        <div className="p-3 bg-[#F8F3EA]/70 border border-[#EBD3A0]/70 rounded-xl text-xs text-[#162B47] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[#1F3A5F] shrink-0" />
            <span className="leading-tight">
              <strong>Workflow Documentale:</strong> Inizialmente i documenti sono <em>Da compilare</em>. Al caricamento diventano <em>Da verificare</em>. Spuntando <strong>"Verificato"</strong> il documento diventa <em>Verificato</em> (oppure <em>Da firmare</em> se richiede firma). Se il cliente carica un file <strong>.p7m</strong>, torna in <em>Da verificare</em>.
            </span>
          </div>
        </div>

        {/* Document Items List grouped by category */}
        <div className="space-y-5 pt-2">
          {Object.entries(CATEGORY_INFO).map(([catKey, catMeta]) => {
            const catItems = filteredItems.filter(i => (i.category === catKey || normalizeCategory(i.category) === catKey));
            const totalInThisCat = items.filter(i => (i.category === catKey || normalizeCategory(i.category) === catKey)).length;
            const verifiedInThisCat = items.filter(i => (i.category === catKey || normalizeCategory(i.category) === catKey) && i.status === 'verificato').length;

            return (
              <div key={catKey} className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs bg-white">
                {/* Category Header */}
                <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${catMeta.color}`}>
                  <div className="flex items-center gap-2.5">
                    {catMeta.icon}
                    <div>
                      <h5 className="text-xs font-bold uppercase tracking-wider text-slate-900">{catMeta.label}</h5>
                      <p className="text-[11px] text-slate-600 font-normal">
                        {catKey === 'SOCIETARI'
                          ? 'Documenti anagrafici e societari registrati e riproposti automaticamente per il cliente'
                          : 'Documentazione specifica richiesta per il presente progetto / bando'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold px-2.5 py-1 bg-white/90 rounded-full border border-slate-200 font-mono shadow-2xs">
                      {verifiedInThisCat} / {totalInThisCat} verificati
                    </span>
                    <button
                      type="button"
                      disabled={!canManageChecklistDocuments}
                      onClick={() => {
                        if (!canManageChecklistDocuments) return;
                        handleOpenAddDocModal(catKey as 'SOCIETARI' | 'PROGETTO');
                      }}
                      className={`px-2.5 py-1 font-semibold rounded-lg text-xs transition flex items-center gap-1 shadow-2xs ${
                        !canManageChecklistDocuments
                          ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                          : 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 cursor-pointer'
                      }`}
                    >
                      <Plus className={`w-3.5 h-3.5 ${!canManageChecklistDocuments ? 'text-slate-400' : 'text-[#B8862E]'}`} />
                      <span>Aggiungi documento</span>
                    </button>
                  </div>
                </div>

                {/* Empty State for Project Documents if 0 items */}
                {catItems.length === 0 && (
                  <div className="p-8 text-center bg-slate-50/50">
                    <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-800">
                      {catKey === 'PROGETTO'
                        ? 'Nessun documento specifico inserito per questo progetto/bando'
                        : 'Nessun documento societario presente'}
                    </p>
                    <p className="text-[11px] text-slate-500 max-w-md mx-auto mt-1">
                      {catKey === 'PROGETTO'
                        ? 'Il consulente può aggiungere documenti specifici specificando nome, note, se è obbligatorio, se richiede firma digitale ed eventualmente allegando una bozza/format per il cliente.'
                        : 'Puoi aggiungere documenti societari o recuperarli dall\'anagrafica aziendale.'}
                    </p>
                    <button
                      type="button"
                      disabled={!canManageChecklistDocuments}
                      onClick={() => {
                        if (!canManageChecklistDocuments) return;
                        handleOpenAddDocModal(catKey as 'SOCIETARI' | 'PROGETTO');
                      }}
                      className={`mt-3 px-3.5 py-1.5 font-semibold text-xs rounded-lg transition inline-flex items-center gap-1.5 shadow-xs ${
                        !canManageChecklistDocuments
                          ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
                          : 'bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{catKey === 'PROGETTO' ? 'Aggiungi documento per il bando' : 'Aggiungi documento societario'}</span>
                    </button>
                  </div>
                )}

                {/* Items in this category */}
                {catItems.length > 0 && (
                  <div className="divide-y divide-slate-100 bg-white">
                    {catItems.map((item) => {
                      const isVerified = item.status === 'verificato';
                      const isToSign = item.status === 'da_firmare';
                      const isToVerify = item.status === 'da_verificare';
                      const isToFill = item.status === 'da_compilare';
                      const isCheckedByConsultant = Boolean(item.isVerifiedByConsultant || isVerified);
                      // La scadenza ha senso solo per un documento effettivamente caricato: senza file
                      // non viene mostrata (né usata per l'allerta "scaduto").
                      const shownExpiryDate = item.uploadedFile ? item.expiryDate : undefined;
                      const isExpired = isDocumentExpired(shownExpiryDate);
                      const isSocietario = item.category === 'SOCIETARI' || item.isMasterCompanyDoc;

                      return (
                        <div
                          key={item.id}
                          className={`p-4 transition-colors flex flex-col lg:flex-row lg:items-start justify-between gap-4 ${
                            isExpired
                              ? 'bg-rose-50/30'
                              : isVerified
                              ? 'bg-emerald-50/20'
                              : isToSign
                              ? 'bg-indigo-50/20'
                              : isToVerify
                              ? 'bg-amber-50/20'
                              : ''
                          }`}
                        >
                          {/* Info Column */}
                          <div className="flex-1 min-w-0 space-y-2.5">
                            {/* Title + Badges */}
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">{item.title}</span>

                              {/* Obbligatorio Badge (Cliccabile per il consulente) */}
                              <button
                                type="button"
                                disabled={!canManageChecklistDocuments}
                                onClick={() => {
                                  if (!canManageChecklistDocuments) return;
                                  handleToggleRequired(item.id);
                                }}
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded border transition select-none ${
                                  !canManageChecklistDocuments
                                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                    : item.required
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 cursor-pointer'
                                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 cursor-pointer'
                                }`}
                                title={!canManageChecklistDocuments ? undefined : "Clicca per modificare (Obbligatorio / Facoltativo)"}
                              >
                                {item.required ? 'Obbligatorio' : 'Facoltativo'}
                              </button>

                              {/* Da Firmare Badge (Cliccabile per il consulente) */}
                              <button
                                type="button"
                                disabled={!canManageChecklistDocuments}
                                onClick={() => {
                                  if (!canManageChecklistDocuments) return;
                                  handleToggleSignatureRequired(item.id);
                                }}
                                className={`text-[10px] font-bold px-2 py-0.5 rounded border transition flex items-center gap-1 select-none ${
                                  !canManageChecklistDocuments
                                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                    : item.requiresSignature
                                    ? 'bg-indigo-100 text-indigo-800 border-indigo-300 cursor-pointer'
                                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 cursor-pointer'
                                }`}
                                title={!canManageChecklistDocuments ? undefined : "Clicca per abilitare/disabilitare richiesta di firma digitale CAdES .p7m"}
                              >
                                <ShieldCheck className={`w-3 h-3 ${!canManageChecklistDocuments ? 'text-slate-400' : 'text-indigo-600'}`} />
                                <span>{item.requiresSignature ? 'Firma .p7m Richiesta' : 'Firma .p7m (Disattivata)'}</span>
                              </button>

                              {/* Status Pill */}
                              {isVerified && (
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-full flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Verificato
                                </span>
                              )}

                              {isToSign && (
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-100 text-indigo-800 border border-indigo-300 rounded-full flex items-center gap-1 animate-pulse">
                                  <ShieldCheck className="w-3 h-3" />
                                  In Attesa di Firma (.p7m)
                                </span>
                              )}

                              {isToVerify && (
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-full flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-amber-600" />
                                  Da Verificare
                                </span>
                              )}

                              {isToFill && (
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-300 rounded-full">
                                  Da Compilare
                                </span>
                              )}

                              {/* Badge archivio societario connesso all'azienda */}
                              {isSocietario && item.uploadedFile && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-full flex items-center gap-1" title="Documento connesso all'azienda e precaricato dall'archivio aziendale">
                                  <Building2 className="w-3 h-3 text-blue-600" />
                                  <span>Archivio Aziendale</span>
                                </span>
                              )}
                            </div>

                            {/* Alert Scadenza Documento Societario */}
                            {isExpired && (
                              <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-xl flex items-center gap-2 text-rose-900 text-xs">
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                <div className="space-y-0.5">
                                  <div className="font-bold">
                                    Documento Scaduto il {formatDateIt(shownExpiryDate)}
                                  </div>
                                  <div className="text-[11px] text-rose-800">
                                    Il documento societario è scaduto. È necessario caricare una nuova versione aggiornata.
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Descrizione */}
                            {item.description && (
                              <p className="text-[11px] text-slate-500 leading-relaxed">
                                {item.description}
                              </p>
                            )}

                            {/* Data di Scadenza (se presente e non scaduto) */}
                            {shownExpiryDate && !isExpired && (
                              <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                <Calendar className="w-3 h-3 text-blue-600" />
                                <span>Scadenza documento: {formatDateIt(shownExpiryDate)}</span>
                              </div>
                            )}

                            {/* I 3 LINK / FILE SEPARATI (Bozza, File Documento, File Firmato) */}
                            {/* FILE & ALLEGATI */}
                            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                File & Allegati:
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {/* 1. LINK BOZZA / FORMAT (Solo per documenti di progetto; non su check-list chiusa) */}
                                {!isSocietario && !isChecklistFrozen && (
                                  <div className="inline-flex items-center gap-1.5">
                                    {item.draftFile ? (
                                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 shadow-2xs">
                                        <FileCode className="w-3.5 h-3.5 text-amber-700" />
                                        <span className="font-bold text-[11px]">Bozza format:</span>
                                        <span className="font-mono text-[11px] truncate max-w-xs">{item.draftFile.name}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadFile(item.draftFile!, `Bozza_${item.title}`)}
                                          className="p-1 text-amber-700 hover:text-amber-900 rounded cursor-pointer"
                                          title="Scarica bozza format"
                                        >
                                          <Download className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenUploadModal(item, 'draft')}
                                          className="text-[10px] text-amber-800 hover:underline font-semibold ml-0.5 cursor-pointer"
                                        >
                                          Sostituisci
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteUploadedFile(item, 'draft')}
                                          className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer ml-0.5"
                                          title="Elimina bozza format"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenUploadModal(item, 'draft')}
                                        className="px-2 py-1 bg-white hover:bg-amber-50 border border-dashed border-amber-300 rounded-lg text-xs text-amber-800 font-medium transition cursor-pointer flex items-center gap-1"
                                      >
                                        <FileCode className="w-3 h-3 text-amber-600" />
                                        <span>+ Allega Bozza Format</span>
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* 2. LINK FILE / DOCUMENTO PRINCIPALE */}
                                <div className="inline-flex items-center gap-1.5">
                                  {item.uploadedFile ? (
                                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 shadow-2xs">
                                      <FileText className="w-3.5 h-3.5 text-blue-600" />
                                      <span className="font-bold text-[11px]">File:</span>
                                      <span className="font-mono text-[11px] truncate max-w-xs">{item.uploadedFile.name}</span>
                                      <button
                                        type="button"
                                        onClick={() => handleDownloadFile(item.uploadedFile!, item.title)}
                                        className="p-1 text-slate-500 hover:text-blue-600 rounded cursor-pointer"
                                        title="Scarica documento"
                                      >
                                        <Download className="w-3 h-3" />
                                      </button>
                                      {!isChecklistFrozen && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => handleOpenUploadModal(item, 'uploaded')}
                                            className="text-[10px] text-blue-700 hover:underline font-semibold ml-0.5 cursor-pointer"
                                          >
                                            Sostituisci
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteUploadedFile(item, 'uploaded')}
                                            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer ml-0.5"
                                            title="Elimina file e ripristina lo stato precedente (Da compilare)"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  ) : isChecklistFrozen ? (
                                    <span className="text-[11px] text-slate-400 italic">Nessun file caricato</span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenUploadModal(item, 'uploaded')}
                                      className="px-2 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-xs text-blue-800 font-semibold transition cursor-pointer flex items-center gap-1"
                                    >
                                      <Upload className="w-3 h-3 text-blue-600" />
                                      <span>+ Carica File / Documento</span>
                                    </button>
                                  )}
                                </div>

                                {/* 3. LINK FILE FIRMATO (.p7m) */}
                                {(item.requiresSignature || item.signedFile) && (
                                  <div className="inline-flex items-center gap-1.5">
                                    {item.signedFile ? (
                                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-950 shadow-2xs">
                                        <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                                        <span className="font-bold text-[11px]">File Firmato (.p7m):</span>
                                        <span className="font-mono text-[11px] truncate max-w-xs">{item.signedFile.name}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadFile(item.signedFile!, `Firmato_${item.title}`)}
                                          className="p-1 text-indigo-700 hover:text-indigo-900 rounded cursor-pointer"
                                          title="Scarica file firmato"
                                        >
                                          <Download className="w-3 h-3" />
                                        </button>
                                        {!isChecklistFrozen && (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => handleOpenUploadModal(item, 'signed')}
                                              className="text-[10px] text-indigo-800 hover:underline font-semibold ml-0.5 cursor-pointer"
                                            >
                                              Sostituisci
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteUploadedFile(item, 'signed')}
                                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer ml-0.5"
                                              title="Elimina file firmato e ripristina lo stato precedente"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    ) : isChecklistFrozen ? null : (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenUploadModal(item, 'signed')}
                                        className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-xs text-indigo-800 font-semibold transition cursor-pointer flex items-center gap-1"
                                      >
                                        <ShieldCheck className="w-3 h-3 text-indigo-600" />
                                        <span>+ Carica File Firmato (.p7m)</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>



                            {/* Note del Cliente (se presenti) */}
                            {item.clientNotes && (
                              <div className="p-2 bg-amber-50/50 border border-amber-200 rounded-lg text-[11px] text-amber-900 flex items-start gap-1.5">
                                <MessageSquare className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-bold">Nota del cliente:</span> {item.clientNotes}
                                </div>
                              </div>
                            )}

                            {/* Note / Istruzioni del Consulente */}
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={item.notes || ''}
                                onChange={(e) => handleItemNotesChange(item.id, e.target.value)}
                                readOnly={isChecklistFrozen}
                                placeholder={isChecklistFrozen ? '' : 'Note / Riferimenti consulente (es. scadenza, protocollo...)'}
                                className={`w-full sm:max-w-md text-[11px] px-2.5 py-1 border border-slate-200 rounded-md outline-hidden ${isChecklistFrozen ? 'bg-slate-50 text-slate-500' : 'bg-white focus:ring-1 focus:ring-[#B8862E]'}`}
                              />
                            </div>
                          </div>

                          {/* Controls Column (Checkbox Verificato + Elimina) */}
                          <div className="flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-between gap-2.5 shrink-0 self-start lg:self-center border-t lg:border-t-0 pt-2 lg:pt-0 border-slate-100">
                            {/* CHECKBOX VERIFICATO per il consulente - Abilitato solo quando il documento è 'da_verificare' oppure per revocare la verifica */}
                            {(() => {
                              const canToggle = (item.status === 'da_verificare' || isCheckedByConsultant) && canVerifyChecklistDocuments;
                              return (
                                <label
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold transition select-none ${
                                    !canToggle
                                      ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed opacity-60'
                                      : isCheckedByConsultant
                                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs cursor-pointer'
                                      : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/50 cursor-pointer'
                                  }`}
                                  title={
                                    !canVerifyChecklistDocuments
                                      ? undefined
                                      : !canToggle
                                      ? 'La verifica è abilitata solo quando il documento è in stato "Da verificare" (dopo il caricamento del file)'
                                      : isCheckedByConsultant
                                      ? 'Clicca per revocare la verifica'
                                      : 'Clicca per approvare e verificare il documento caricato'
                                  }
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!canToggle}
                                    checked={isCheckedByConsultant}
                                    onChange={() => {
                                      if (!canVerifyChecklistDocuments) return;
                                      handleToggleConsultantVerification(item);
                                    }}
                                    className={`w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 ${canToggle ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                                  />
                                  <span>Verificato</span>
                                </label>
                              );
                            })()}

                            {/* Pulsante Elimina Documento (non cancella dal master aziendale se societario) */}
                            <button
                              type="button"
                              disabled={!canManageChecklistDocuments}
                              onClick={(e) => {
                                if (!canManageChecklistDocuments) return;
                                handleDeleteDocumentItem(item.id, item.title, e);
                              }}
                              className={`px-2.5 py-1 border rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                                !canManageChecklistDocuments
                                  ? 'text-slate-300 border-transparent cursor-not-allowed opacity-50'
                                  : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-200 cursor-pointer'
                              }`}
                              title={!canManageChecklistDocuments ? undefined : "Rimuovi questo documento dal progetto corrente"}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Elimina</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {filteredItems.length === 0 && (
            <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200">
              <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-700">Nessun documento corrispondente ai filtri selezionati</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryFilter('ALL');
                  setSelectedStatusFilter('ALL');
                  setSearchDocTerm('');
                }}
                className="mt-2 text-xs text-[#B8862E] font-bold hover:underline cursor-pointer"
              >
                Reimposta tutti i filtri
              </button>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Modal: Creazione / Modifica Check-list Documentale con Invito Email Clienti - Dimensione verticale ottimizzata */}
      {isChecklistModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header compatto */}
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-[#F3E6C8] text-[#162B47] rounded-lg">
                  <ClipboardCheck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {editingChecklistId ? `Modifica ${editingChk?.projectId ? 'fase ' + (editingChk.projectPhase || '') : 'progetto'}` : modalPhase ? `Apri fase: ${modalEffectivePhase}` : 'Nuovo progetto'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCancelChecklistModal()}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form scrollabile compatto */}
            <form onSubmit={handleSaveModalChecklist} className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {/* Bando del progetto (solo creando un nuovo progetto): le fasi partono dal suo modello */}
              {!editingChecklistId && !modalPhase && (
                <div className="p-3 bg-gradient-to-r from-[#F8F3EA] to-[#F3E6C8]/50 border border-[#EBD3A0] rounded-xl space-y-2">
                  <label className="font-bold text-[#12202F] flex items-center gap-1.5 text-xs">
                    <Bookmark className="w-3.5 h-3.5 text-[#B8862E]" />
                    <span>Bando</span>
                  </label>
                  <select
                    value={selectedBandoId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedBandoId(id);
                      const bando = bandi.find(b => b.id === id);
                      if (bando) {
                        setModalProjectName(bando.title);
                        const effPhase = modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption;
                        setModalChecklistName(generateChecklistName(bando.title, modalCreatedAt || getTodayFormattedIt(), effPhase));
                      }
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-[#E7C581] rounded-lg text-xs font-semibold text-slate-800 outline-hidden focus:ring-2 focus:ring-[#B8862E] shadow-2xs cursor-pointer"
                  >
                    <option value="">Nessun bando (check-list di default)</option>
                    {[...bandi].sort((a, b) => a.title.localeCompare(b.title, 'it')).map(b => (
                      <option key={b.id} value={b.id}>
                        {b.title}{(b.templatePhases || []).includes('domanda') ? '' : ' — senza modello per la Domanda'}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-600">
                    {selectedBandoId
                      ? ((bandi.find(b => b.id === selectedBandoId)?.templatePhases || []).includes('domanda')
                          ? 'La Domanda parte dalla check-list modello del bando; anche le fasi successive useranno i modelli del bando.'
                          : 'Il bando non ha ancora un modello per la Domanda: si parte dalla check-list di default.')
                      : 'Senza bando si parte dalla check-list di default. I bandi si ingegnerizzano dalla pagina Bandi.'}
                  </p>
                </div>
              )}

              {/* Contratto del progetto (facoltativo, solo admin e consulenti) */}
              {!editingChecklistId && !modalPhase && hasFullAccess(currentUser) && (() => {
                const options = contractOptionsFor(cleanVat || detectedCompany?.vatNumber);
                return (
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 text-xs">Contratto <span className="font-normal text-slate-400">(facoltativo)</span></label>
                    <select
                      value={selectedContractId}
                      onChange={(e) => setSelectedContractId(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-[#D6DCD4] rounded-lg text-xs text-slate-800 outline-hidden focus:ring-2 focus:ring-[#B8862E] cursor-pointer"
                    >
                      <option value="">Nessun contratto</option>
                      {options.map(c => <option key={c.id} value={c.id}>{c.number} · {c.bandoTitle}</option>)}
                    </select>
                    {options.length === 0 && <p className="text-[10px] text-slate-500">Nessun contratto disponibile per questa azienda.</p>}
                  </div>
                );
              })()}

              {/* Nuova fase: modello del bando del progetto */}
              {!editingChecklistId && modalPhase && (() => {
                const project = projects.find(p => p.id === modalPhase.projectId);
                const bando = project?.bandoId ? bandi.find(b => b.id === project.bandoId) : undefined;
                const phase = bandoPhaseFor(modalPhase.type);
                if (!bando) return null;
                return (
                  <div className="p-2.5 bg-[#F8F3EA] border border-[#EBD3A0] rounded-xl text-[11px] text-[#12202F]">
                    Bando <strong>{bando.title}</strong>: {phase && (bando.templatePhases || []).includes(phase)
                      ? `la fase parte dal modello "${bandoPhaseLabel(phase)}" del bando.`
                      : 'nessun modello del bando per questa fase, si parte dalla check-list di default.'}
                  </div>
                );
              })()}

              {/* Box Informativo Precaricamento Documenti Societari Aziendali */}
              {!editingChecklistId && (
                <div className="p-2.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[11px] text-blue-950">
                      Documenti societari & anagrafici connessi all'azienda
                    </p>
                    <p className="text-[10px] text-blue-800/90 leading-relaxed">
                      I documenti societari già caricati per questa impresa nei progetti precedenti vengono automaticamente precaricati nel nuovo fascicolo in stato <strong className="font-bold underline">"Da Verificare"</strong>.
                    </p>
                  </div>
                </div>
              )}

              {/* Nome del Progetto / Bando */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-700">
                    Nome del Progetto / Bando *
                  </label>
                  {(editingChecklistId || modalPhase) && (
                    <span className="text-[10px] font-medium text-slate-500 flex items-center gap-1 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                      <Lock className="w-3 h-3 text-slate-400" /> Non modificabile
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingChecklistId || modalPhase)}
                  readOnly={Boolean(editingChecklistId || modalPhase)}
                  value={modalProjectName}
                  onChange={(e) => {
                    if (editingChecklistId || modalPhase) return;
                    const val = e.target.value;
                    setModalProjectName(val);
                    const effPhase = modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption;
                    setModalChecklistName(generateChecklistName(val, modalCreatedAt, effPhase));
                  }}
                  placeholder="Es. Bando SIMEST 2026, Transizione 5.0, MCC..."
                  className={`w-full px-3 py-1.5 border rounded-lg text-xs outline-hidden ${
                    editingChecklistId || modalPhase
                      ? 'bg-slate-100 text-slate-600 border-slate-200 cursor-not-allowed select-none'
                      : 'border-slate-300 focus:ring-2 focus:ring-[#B8862E]'
                  }`}
                />
              </div>

              {/* Fase: nei progetti la decide il ciclo di vita (nuovo progetto = Domanda) */}
              {!isLegacyEditing && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fase</label>
                  {modalPhase?.type === 'altro' && !editingChecklistId ? (
                    <input
                      type="text"
                      required
                      value={modalCustomPhase}
                      onChange={e => setModalCustomPhase(e.target.value)}
                      placeholder="Nome della fase (es. Integrazioni)"
                      className="w-full px-3 py-1.5 border rounded-lg text-xs outline-hidden bg-white border-[#E7C581] focus:ring-2 focus:ring-[#B8862E]"
                      autoFocus
                    />
                  ) : (
                    <p className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                      {modalEffectivePhase}
                      {!editingChecklistId && !modalPhase && (
                        <span className="block text-[10px] font-normal text-slate-500">Ogni progetto si apre con la Domanda; le fasi successive si aprono dal progetto.</span>
                      )}
                    </p>
                  )}
                </div>
              )}

              {/* Fase del progetto - Pill compatti (solo check-list create prima dei progetti) */}
              {isLegacyEditing && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-700">
                    Fase del progetto *
                  </label>
                  {editingChecklistId && (
                    <span className="text-[10px] font-medium text-slate-500 flex items-center gap-1 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                      <Lock className="w-3 h-3 text-slate-400" /> Non modificabile
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(['Domanda', 'Erogazione Intermedia', 'Erogazione Finale', 'Altro'] as const).map((phase) => {
                    const isSelected = modalPhaseOption === phase;
                    const labelText = phase === 'Altro' ? 'Altro' : phase;
                    return (
                      <button
                        key={phase}
                        type="button"
                        disabled={Boolean(editingChecklistId)}
                        onClick={() => {
                          if (editingChecklistId) return;
                          setModalPhaseOption(phase);
                          const effPhase = phase === 'Altro' ? modalCustomPhase : phase;
                          setModalChecklistName(generateChecklistName(modalProjectName, modalCreatedAt, effPhase));
                        }}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition text-center truncate ${
                          isSelected
                            ? editingChecklistId
                              ? 'bg-slate-200 border-slate-300 text-slate-800 font-bold cursor-not-allowed'
                              : 'bg-[#F8F3EA] border-[#B8862E] text-[#12202F] font-bold ring-1 ring-[#D8AA57]/50 cursor-pointer'
                            : editingChecklistId
                              ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                        }`}
                        title={phase}
                      >
                        {labelText}
                      </button>
                    );
                  })}
                </div>

                {/* Textbox se 'Altro, specificare' è selezionato */}
                {modalPhaseOption === 'Altro' && (
                  <div className="mt-1.5">
                    <input
                      type="text"
                      required
                      disabled={Boolean(editingChecklistId)}
                      readOnly={Boolean(editingChecklistId)}
                      value={modalCustomPhase}
                      onChange={(e) => {
                        if (editingChecklistId) return;
                        const val = e.target.value;
                        setModalCustomPhase(val);
                        setModalChecklistName(generateChecklistName(modalProjectName, modalCreatedAt, val));
                      }}
                      placeholder="Specificare la fase (es. Rendicontazione, Variante...)"
                      className={`w-full px-3 py-1.5 border rounded-lg text-xs outline-hidden ${
                        editingChecklistId
                          ? 'bg-slate-100 text-slate-600 border-slate-200 cursor-not-allowed select-none'
                          : 'bg-white border-[#E7C581] focus:ring-2 focus:ring-[#B8862E]'
                      }`}
                      autoFocus={!editingChecklistId}
                    />
                  </div>
                )}
              </div>
              )}

              {/* Nome Check-list generato in automatico */}
              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <label className="font-semibold text-slate-600 text-[11px]">
                    Identificativo Generato (aammgg_progetto_fase)
                  </label>
                </div>
                <input
                  type="text"
                  readOnly
                  value={editingChk?.name || generateChecklistName(modalProjectName, modalCreatedAt, isLegacyEditing ? (modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption) : modalEffectivePhase)}
                  className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-mono font-semibold text-slate-800 select-all cursor-default"
                />
              </div>

              {/* Indirizzi Email Clienti (Creazione automatica account & password temporanea) */}
              <div className="p-2.5 bg-[#F8F3EA]/60 border border-[#EBD3A0] rounded-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-[#162B47] text-xs">
                    <UserPlus className="w-3.5 h-3.5 text-[#1F3A5F]" />
                    <span>Invito & Accesso Clienti (Email)</span>
                  </div>
                  {getExistingClientEmailsForCompany(cleanVat || detectedCompany?.vatNumber).length > 0 && (
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded-full">
                      In anagrafica
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={modalClientEmails}
                  onChange={(e) => setModalClientEmails(e.target.value)}
                  placeholder="Es. amministrazione@azienda.it, legale@azienda.it"
                  className="w-full px-2.5 py-1.5 bg-white border border-[#E7C581] rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                />

                {getExistingClientEmailsForCompany(cleanVat || detectedCompany?.vatNumber).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="text-[10px] text-slate-500">Email note:</span>
                    {getExistingClientEmailsForCompany(cleanVat || detectedCompany?.vatNumber).map(email => {
                      const isIncluded = modalClientEmails.toLowerCase().includes(email.toLowerCase());
                      return (
                        <button
                          key={email}
                          type="button"
                          onClick={() => {
                            if (!isIncluded) {
                              setModalClientEmails(prev => prev ? `${prev.trim()}, ${email}` : email);
                            }
                          }}
                          className={`text-[10px] px-1.5 py-0.5 rounded border font-medium transition cursor-pointer flex items-center gap-1 ${
                            isIncluded
                              ? 'bg-[#F3E6C8]/80 border-[#E7C581] text-[#162B47] font-semibold'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                          title={isIncluded ? 'Già inserito' : 'Clicca per aggiungere'}
                        >
                          <span>{email}</span>
                          {isIncluded && <span className="text-emerald-600 text-[9px]">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Contatti dei dati anagrafici dell'azienda (con email) non già proposti sopra */}
                {(() => {
                  const known = new Set(getExistingClientEmailsForCompany(cleanVat || detectedCompany?.vatNumber));
                  const contacts = (matchedPortfolioCompany?.contacts || [])
                    .filter(c => c.email && !known.has(c.email.toLowerCase()));
                  if (contacts.length === 0) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[10px] text-slate-500">Contatti dell'azienda:</span>
                      {contacts.map(c => {
                        const email = c.email!.toLowerCase();
                        const isIncluded = modalClientEmails.toLowerCase().includes(email);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              if (!isIncluded) {
                                setModalClientEmails(prev => prev ? `${prev.trim()}, ${email}` : email);
                              }
                            }}
                            className={`text-[10px] px-1.5 py-0.5 rounded border font-medium transition cursor-pointer flex items-center gap-1 ${
                              isIncluded
                                ? 'bg-[#F3E6C8]/80 border-[#E7C581] text-[#162B47] font-semibold'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                            title={isIncluded ? `${email} — già inserito` : `${email} — clicca per aggiungere`}
                          >
                            <span>{c.name}{c.role ? ` (${c.role})` : ''}</span>
                            {isIncluded && <span className="text-emerald-600 text-[9px]">✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Riga a 3 colonne compatta: Stato Fascicolo + Data Creazione + Data Chiusura (solo vecchie
                  check-list: nei progetti apertura e chiusura delle fasi passano dalle azioni del progetto) */}
              {isLegacyEditing && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                {/* Stato: Aperta o Chiusa */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Stato Fascicolo *
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setModalStatus('aperta')}
                      className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                        modalStatus === 'aperta'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-800 ring-1 ring-emerald-500/30'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Unlock className="w-3 h-3 text-emerald-600" />
                      <span>Aperto</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setModalStatus('chiusa');
                        if (!modalClosedAt) setModalClosedAt(getTodayFormattedIt());
                      }}
                      className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                        modalStatus === 'chiusa'
                          ? 'bg-slate-100 border-slate-600 text-slate-900 ring-1 ring-slate-500/30'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Lock className="w-3 h-3 text-slate-600" />
                      <span>Chiuso</span>
                    </button>
                  </div>
                </div>

                {/* Data Creazione */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Data Creazione
                  </label>
                  <input
                    type="text"
                    value={modalCreatedAt}
                    onChange={(e) => {
                      const newDate = e.target.value;
                      setModalCreatedAt(newDate);
                      const effPhase = modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption;
                      setModalChecklistName(generateChecklistName(modalProjectName, newDate, effPhase));
                    }}
                    placeholder="GG/MM/AAAA"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                  />
                </div>

                {/* Data Chiusura */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Data Chiusura {modalStatus === 'chiusa' ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    value={modalClosedAt}
                    onChange={(e) => setModalClosedAt(e.target.value)}
                    placeholder={modalStatus === 'chiusa' ? 'GG/MM/AAAA' : 'Non valorizzata'}
                    disabled={modalStatus === 'aperta'}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-[#B8862E] disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
              </div>
              )}

              {/* Assegnazione del fascicolo: solo l'amministratore, a una sola persona */}
              {currentUser.role === 'admin' && availableCollaborators.length > 0 && (
                <div className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-1.5">
                  <label htmlFor="modal-assignee" className="flex items-center gap-1.5 font-bold text-indigo-950 text-xs">
                    <Users className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Assegna Fascicolo</span>
                  </label>
                  <select
                    id="modal-assignee"
                    value={modalAssignedCollaboratorIds[0] || ''}
                    onChange={(e) => setModalAssignedCollaboratorIds(e.target.value ? [e.target.value] : [])}
                    className="w-full px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs text-slate-800 outline-hidden focus:ring-2 focus:ring-[#B8862E] cursor-pointer"
                  >
                    <option value="">Da assegnare</option>
                    {availableCollaborators.map(u => (
                      <option key={u.id} value={u.id}>{u.name || u.email} ({ASSIGNEE_ROLE_LABELS[u.role]})</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Errori della finestra (quelli della pagina restano coperti dalla finestra) */}
              {error && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-px" />
                  <span>{error}</span>
                </div>
              )}

              {/* Footer compatto */}
              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
                <div />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCancelChecklistModal()}
                    className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 font-semibold rounded-lg cursor-pointer text-xs"
                  >
                    Annulla
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingChecklist}
                    className="px-3.5 py-1.5 bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white font-semibold rounded-lg shadow-xs transition cursor-pointer text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSavingChecklist ? 'Salvataggio...' : (editingChecklistId ? 'Salva Modifiche' : 'Crea progetto')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Dedicato: Gestione Assegnazione Collaboratori al Fascicolo */}
      {assigningChecklistForCollaborators && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-500/20 text-indigo-400 rounded-lg">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">Assegna Fascicolo</h3>
                  <p className="text-xs text-slate-400 truncate max-w-[320px]">
                    {assigningChecklistForCollaborators.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssigningChecklistForCollaborators(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-xs text-slate-600 space-y-1">
                <p><strong>Azienda:</strong> {assigningChecklistForCollaborators.companyName || detectedCompany?.companyName || 'Impresa'}</p>
                <p><strong>P.IVA / CF:</strong> <span className="font-mono">{assigningChecklistForCollaborators.companyVat || cleanVat}</span></p>
                {assigningChecklistForCollaborators.projectName && (
                  <p><strong>Progetto:</strong> {assigningChecklistForCollaborators.projectName}</p>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="assign-modal-user" className="text-xs font-bold text-slate-700">Seleziona utente</label>
                <select
                  id="assign-modal-user"
                  value={selectedCollabIdsForAssignment[0] || ''}
                  onChange={(e) => setSelectedCollabIdsForAssignment(e.target.value ? [e.target.value] : [])}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="">Da assegnare</option>
                  {availableCollaborators.map(u => (
                    <option key={u.id} value={u.id}>{u.name || u.email} ({ASSIGNEE_ROLE_LABELS[u.role]})</option>
                  ))}
                </select>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAssigningChecklistForCollaborators(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleSaveCollaboratorAssignment}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-semibold rounded-lg shadow-sm transition cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Salva Assegnazione</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Aggiungi Nuovo Documento (Societario o Specifico Progetto) */}
      {isAddDocModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <span className="p-2 bg-[#F3E6C8] text-[#162B47] rounded-xl">
                  <Plus className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {addDocCategory === 'SOCIETARI' ? 'Aggiungi Documento Societario' : 'Aggiungi Documento per il Progetto'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {addDocCategory === 'SOCIETARI' ? 'Documento anagrafico/societario permanente' : 'Documento specifico richiesto per il bando'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddDocModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewDocument} className="p-5 space-y-4 text-xs">
              {/* Category selector */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setAddDocCategory('SOCIETARI')}
                  className={`py-1.5 px-3 rounded-lg font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    addDocCategory === 'SOCIETARI'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>Societario & Anagrafico</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddDocCategory('PROGETTO')}
                  className={`py-1.5 px-3 rounded-lg font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    addDocCategory === 'PROGETTO'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5 text-[#B8862E]" />
                  <span>Specifico Progetto</span>
                </button>
              </div>

              {/* Titolo Documento */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nome del Documento *
                </label>
                <input
                  type="text"
                  required
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  placeholder={addDocCategory === 'SOCIETARI' ? 'Es. Certificato Iscrizione Albo, Polizza RC...' : 'Es. Relazione Tecnica Descrittiva, Piano Finanziario, DSAN 5.0...'}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                  autoFocus
                />
              </div>

              {/* Descrizione (facoltativa) */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Descrizione (Facoltativa)
                </label>
                <textarea
                  rows={2}
                  value={newDocDescription}
                  onChange={(e) => setNewDocDescription(e.target.value)}
                  placeholder="Istruzioni per la redazione o dettagli sui contenuti attesi..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                />
              </div>

              {/* Note / Riferimenti (facoltative) */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Note / Riferimenti interni (Facoltative)
                </label>
                <input
                  type="text"
                  value={newDocNotes}
                  onChange={(e) => setNewDocNotes(e.target.value)}
                  placeholder="Es. Rif. Art. 4 dell'Avviso, Allegato 2..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                />
              </div>

              {/* Options: Obbligatorio & Da Firmare */}
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newDocRequired}
                    onChange={(e) => setNewDocRequired(e.target.checked)}
                    className="w-4 h-4 text-[#B8862E] rounded focus:ring-[#B8862E] cursor-pointer"
                  />
                  <div>
                    <span className="font-semibold text-slate-800">Obbligatorio</span>
                    <span className="block text-[10px] text-slate-500">Default: attivo</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newDocRequiresSignature}
                    onChange={(e) => setNewDocRequiresSignature(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
                  />
                  <div>
                    <span className="font-semibold text-slate-800">Firma .p7m</span>
                    <span className="block text-[10px] text-slate-500">Richiede CAdES</span>
                  </div>
                </label>
              </div>

              {/* Se Societario: Data di Scadenza opzionale */}
              {addDocCategory === 'SOCIETARI' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Data di Scadenza (Opzionale)
                  </label>
                  <input
                    type="date"
                    value={newDocExpiryDate}
                    onChange={(e) => setNewDocExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-[#B8862E]"
                  />
                </div>
              )}

              {/* Se Progetto: Possibilità di caricare / allegare file bozza format */}
              {addDocCategory === 'PROGETTO' && (
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block font-bold text-amber-950 flex items-center gap-1.5 text-xs">
                      <FileCode className="w-4 h-4 text-amber-700" />
                      <span>Allega File Bozza / Modello Format per il Cliente</span>
                    </label>
                    <span className="text-[10px] text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full font-medium">
                      Facoltativo
                    </span>
                  </div>

                  {/* Hidden File Input */}
                  <input
                    type="file"
                    ref={draftFileInputRef}
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleDraftFileSelected(e.target.files[0]);
                      }
                    }}
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.zip,.p7m,.odt,.rtf,.txt"
                    className="hidden"
                  />

                  {/* If file is attached/selected */}
                  {newDocDraftFileName ? (
                    <div className="flex items-center justify-between p-2.5 bg-white border border-amber-300 rounded-lg shadow-2xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 bg-amber-100 text-amber-800 rounded-lg shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 truncate" title={newDocDraftFileName}>
                            {newDocDraftFileName}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            {newDocDraftFileSize ? formatFileSize(newDocDraftFileSize) : 'File allegato'} {newDocDraftFileDataUrl ? '• Pronto per il download' : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 ml-2">
                        <button
                          type="button"
                          onClick={() => draftFileInputRef.current?.click()}
                          className="px-2 py-1 text-[11px] text-amber-700 hover:bg-amber-50 rounded-md font-medium transition cursor-pointer"
                        >
                          Sostituisci
                        </button>
                        <button
                          type="button"
                          onClick={handleRemoveDraftFile}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition cursor-pointer"
                          title="Rimuovi file"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Dropzone when no file selected yet */
                    <div
                      onDragOver={handleDraftDragOver}
                      onDragLeave={handleDraftDragLeave}
                      onDrop={handleDraftDrop}
                      onClick={() => draftFileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition flex flex-col items-center justify-center gap-1.5 ${
                        isDraftDragOver
                          ? 'border-amber-500 bg-amber-100/50'
                          : 'border-amber-300 bg-white/80 hover:bg-amber-50/50 hover:border-amber-400'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                        <Upload className="w-4 h-4" />
                      </div>
                      <p className="text-xs font-semibold text-slate-800">
                        <span className="text-amber-700 font-bold underline">Carica il file della bozza</span> o trascinalo qui
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Formati supportati: Word (.docx, .doc), PDF (.pdf), Excel (.xlsx), ZIP
                      </p>
                    </div>
                  )}

                  {/* Possibilità di personalizzare il nome etichetta / file */}
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Nome etichetta / file bozza:
                    </label>
                    <input
                      type="text"
                      value={newDocDraftFileName}
                      onChange={(e) => setNewDocDraftFileName(e.target.value)}
                      placeholder="Es. Format_Relazione_Tecnica_2026.docx"
                      className="w-full px-3 py-1.5 bg-white border border-amber-300/80 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <p className="text-[10px] text-amber-800/90 leading-relaxed">
                    Il cliente troverà questa bozza disponibile per il download nella sua vista documentale per redigere e compilare il file richiesto.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddDocModalOpen(false)}
                  className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 font-semibold rounded-lg cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={!newDocTitle.trim()}
                  className="px-4 py-2 bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] disabled:opacity-50 text-white font-semibold rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1"
                >
                  <Check className="w-4 h-4" />
                  <span>Aggiungi Documento</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upload Document Modal */}
      {uploadModalDoc && (
        <UploadDocumentModal
          isOpen={Boolean(uploadModalDoc)}
          checklistId={activeChecklist?.id || ''}
          onClose={() => setUploadModalDoc(null)}
          documentItem={uploadModalDoc}
          checklistName={activeChecklist?.name || 'Progetto'}
          isConsultant={true}
          initialTarget={uploadModalTarget}
          onDeleteCurrentFile={() => {
            const target = uploadModalTarget || (uploadModalDoc.signedFile ? 'signed' : 'uploaded');
            handleInitiateDeleteFile(uploadModalDoc, target);
          }}
          onSaveUpload={handleSaveUploadModal}
        />
      )}

      {/* Credentials Summary Modal for newly created client accounts */}
      {/* Montata solo quando aperta: lo smontaggio alla chiusura resetta lo stato interno del
          componente (incluso il flag di invio automatico), altrimenti la seconda check-list con
          un nuovo cliente creata nella stessa sessione non riceverebbe mai l'email automatica. */}
      <AccessLinkModal notices={accessLinkNotices} onClose={() => setAccessLinkNotices([])} />

      {/* MODALE CONFERMA ELIMINAZIONE FILE / ALLEGATO */}
      {deleteModalState && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 border border-slate-200 animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-slate-900 text-center mb-2">
              Elimina {deleteModalState.fileLabel}
            </h3>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 mb-4 text-xs text-slate-700 space-y-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="font-mono font-semibold text-slate-900 truncate">
                  {deleteModalState.fileName}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 text-slate-600">
                <span>Documento: </span>
                <strong className="text-slate-900">{deleteModalState.item.title}</strong>
              </div>
              <div className="text-amber-800 bg-amber-50/80 p-2 rounded-lg border border-amber-200">
                <span className="font-semibold">Stato ripristinato: </span>
                <span className="font-bold underline">{deleteModalState.stateDisplay}</span>
              </div>
            </div>

            <p className="text-xs text-slate-500 text-center mb-6">
              Sei sicuro di voler rimuovere questo file? Il documento tornerà nello stato precedente e richiederà un nuovo caricamento se necessario.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteModalState(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteFile}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:bg-rose-800 rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Elimina ed Aggiorna Stato</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALE ALERT: AZIENDA NON IN PORTFOLIO */}
      {isPortfolioAlertModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 border border-slate-200 animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-slate-900 text-center mb-2">
              Azienda non presente in portfolio
            </h3>

            <p className="text-xs text-slate-700 text-center leading-relaxed mb-4">
              Impossibile aprire un nuovo progetto per un'azienda non presente in portfolio.
              <br />
              <strong className="text-slate-900 font-bold block mt-1">Aggiungere adesso?</strong>
            </p>

            {detectedCompany && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 mb-5">
                <div className="font-bold text-slate-900 truncate">{detectedCompany.companyName}</div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  P.IVA / C.F.: {detectedCompany.vatNumber} {detectedCompany.city ? `• ${detectedCompany.city}` : ''}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                id="btn-alert-portfolio-no"
                onClick={() => setIsPortfolioAlertModalOpen(false)}
                className="w-full py-2.5 px-4 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-xl transition cursor-pointer"
              >
                NO
              </button>
              <button
                type="button"
                id="btn-alert-portfolio-si"
                onClick={handleConfirmAddPortfolioAndOpenChecklist}
                className="w-full py-2.5 px-4 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 active:bg-amber-800 rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <span>SI</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALE CONFERMA RIMOZIONE DOCUMENTO SINGOLO DALLA CHECK-LIST */}
      {deleteItemModalState && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 border border-slate-200 animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-slate-900 text-center mb-2">
              Rimuovi Documento
            </h3>

            <p className="text-xs text-slate-600 text-center mb-3">
              Sei sicuro di voler rimuovere il documento <strong className="text-slate-900">"{deleteItemModalState.docTitle}"</strong> da questo progetto?
            </p>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 mb-5">
              I documenti salvati nel profilo anagrafico master dell'azienda non verranno eliminati.
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteItemModalState(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteItem}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:bg-rose-800 rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Rimuovi Documento</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALE CONFERMA ELIMINAZIONE CHECK-LIST */}
      {deleteChecklistModalState && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 border border-slate-200 animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-slate-900 text-center mb-2">
              Elimina progetto
            </h3>

            <p className="text-xs text-slate-600 text-center mb-4">
              Sei sicuro di voler eliminare il progetto <strong className="text-slate-900">"{deleteChecklistModalState.chkName}"</strong>? L'operazione non può essere annullata.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteChecklistModalState(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteChecklist}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:bg-rose-800 rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Elimina progetto</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALE ALERT: CHIUSURA CHECK-LIST NON ANCORA COMPLETA */}
      {closeIncompleteAlertModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200 animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-base font-bold text-slate-900 text-center mb-2">
              Chiusura Fascicolo
            </h3>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl mb-4 text-center">
              <p className="text-sm font-bold text-amber-950">
                Il progetto non è ancora completo: chiuderlo comunque?
              </p>
            </div>

            {closeIncompleteAlertModal.unverifiedItems && closeIncompleteAlertModal.unverifiedItems.length > 0 && (
              <div className="mb-5">
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5 uppercase tracking-wider">
                  Documenti obbligatori non verificati ({closeIncompleteAlertModal.unverifiedItems.length}):
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {closeIncompleteAlertModal.unverifiedItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-slate-800 truncate" title={item.title}>
                        {item.title}
                      </span>
                      <span className="shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-100 text-amber-800">
                        {item.status.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                id="btn-alert-close-checklist-no"
                onClick={() => setCloseIncompleteAlertModal(null)}
                className="w-full py-2.5 px-4 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-xl transition cursor-pointer"
              >
                NO
              </button>
              <button
                type="button"
                id="btn-alert-close-checklist-si"
                onClick={closeIncompleteAlertModal.onConfirmClose}
                className="w-full py-2.5 px-4 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 active:bg-amber-800 rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <span>SI</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {isActivityLogOpen && activeChecklist && hasFullAccess(currentUser) && (
        <ChecklistActivityModal
          checklistId={activeChecklist.id}
          checklistName={activeChecklist.name}
          onClose={() => setIsActivityLogOpen(false)}
        />
      )}

      {/* MODALE CONFERMA SOSTITUZIONE MODELLO CHECK-LIST */}

    </div>
  );
};
