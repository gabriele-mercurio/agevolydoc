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
import { 
  AppUser, 
  ManagedCompany, 
  EnterpriseEntity, 
  CompanyDocumentChecklist, 
  ChecklistDocumentItem, 
  DocumentAttachedFile, 
  CompanyMasterDocument,
  CreditOperationType,
  ChecklistCustomTemplate,
  ChecklistCustomTemplateItem
} from '../../types';
import { 
  saveChecklistTemplateToFirestore, 
  deleteChecklistTemplateFromFirestore, 
  subscribeToChecklistTemplates,
  backfillChecklistTemplateStudioOwner,
  saveChecklistToFirestore,
  applyClientChecklistItemOperation,
  deleteChecklistFromFirestore,
  subscribeToChecklists,
  syncClientChecklistAccess,
  uploadChecklistFile,
  openExternalChecklistFile,
  trashChecklistDriveFiles,
  initChecklistDriveFolder
} from '../../firebase';
import { lookupCompanyOnly } from '../../utils/rnaFetcher';
import { resolveOwnerForCompanyCreation, getCollaboratorPermissions, resolveActingConsultantId, resolveScopingConsultantId, resolveTemplateStudioOwnerId } from '../../utils/accessControl';
import { generateSecurePassword } from '../../data/initialUsers';
import { DEFAULT_CHECKLIST_TEMPLATE, CATEGORY_INFO, normalizeCategory, isDocumentExpired, isLostFile } from './checklistTemplate';
import { buildChecklistLogEntry, appendChecklistLogEntry } from '../../utils/checklistLog';
import { ChecklistCredentialsModal } from './ChecklistCredentialsModal';
import { UploadDocumentModal, FileUploadTarget } from './UploadDocumentModal';
import { ClientChecklistView } from './ClientChecklistView';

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
  currentEntity?: EnterpriseEntity;
  onSwitchCompany?: (entity: EnterpriseEntity) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onUpdateCompany?: (company: ManagedCompany) => void;
  users?: AppUser[];
  onAddUser?: (user: AppUser) => void;
  onUpdateUser?: (user: AppUser) => void;
  onOpenChangePassword?: () => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
}

export const DocumentChecklistModule: React.FC<DocumentChecklistModuleProps> = ({
  currentUser,
  companies,
  currentEntity,
  onSwitchCompany,
  onAddCompanyToPortfolio,
  onUpdateCompany,
  users = [],
  onAddUser,
  onUpdateUser,
  onOpenChangePassword,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
}) => {
  // Check if current user is client
  const isClientUser = currentUser.role === 'client';
  const isConsultant = currentUser.role === 'admin' || currentUser.role === 'consulente' || currentUser.role === 'consultant';

  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;
  const canCreateChecklists = permissions.canCreateChecklists;
  const canEditChecklistSettings = permissions.canEditChecklistSettings;
  const canManageChecklistDocuments = permissions.canManageChecklistDocuments;
  const canVerifyChecklistDocuments = permissions.canVerifyChecklistDocuments;

  // Toggle preview mode for consultant
  const [isClientPreviewMode, setIsClientPreviewMode] = useState(false);
  const [isActivityLogModalOpen, setIsActivityLogModalOpen] = useState(false);
  const canViewChecklistActivityLog = currentUser.role === 'consulente' || currentUser.role === 'admin';

  // Active Company Input state
  const [vatInput, setVatInput] = useState(() => currentEntity?.vatNumber || '');
  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(() => (currentEntity?.vatNumber ? currentEntity : null));
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  // Check-list il cui ultimo salvataggio sul cloud è fallito (id -> nome): finché non viene salvata, il
  // cliente non può vederla anche se il consulente la vede dalla propria copia locale.
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  // Incrementato dal pulsante "Riprova" del cliente per riaprire la sottoscrizione ai fascicoli.
  const [clientReloadNonce, setClientReloadNonce] = useState(0);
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
  const [pendingChecklistCreditDeduction, setPendingChecklistCreditDeduction] = useState<{ vat: string; companyName?: string } | null>(null);

  const handleCancelChecklistModal = (reason?: string) => {
    if (pendingChecklistCreditDeduction && !editingChecklistId && onRefundCreditOperation) {
      onRefundCreditOperation(
        'nuova_checklist',
        reason || 'Ripristino crediti: creazione check-list annullata prima del salvataggio',
        {
          companyVat: pendingChecklistCreditDeduction.vat,
          companyName: pendingChecklistCreditDeduction.companyName,
          operation: 'nuova_checklist'
        }
      );
      setPendingChecklistCreditDeduction(null);
    }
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

  // Reusable Checklist Custom Templates state
  // La cache locale dei modelli è per utente: la vecchia chiave unica condivisa tra tutti gli
  // account dello stesso browser mescolava modelli di studi diversi, quindi viene eliminata.
  const templatesCacheKey = `fa_suite_checklist_custom_templates_${currentUser.id}`;
  const [customTemplates, setCustomTemplates] = useState<ChecklistCustomTemplate[]>(() => {
    try {
      localStorage.removeItem('fa_suite_checklist_custom_templates');
      if (currentUser.role === 'client') return [];
      const saved = localStorage.getItem(templatesCacheKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Error reading local custom templates:', e);
    }
    return [];
  });
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('default');
  const [replaceTemplateModalState, setReplaceTemplateModalState] = useState<{
    isOpen: boolean;
    existingTemplate: ChecklistCustomTemplate;
    newTemplateData: Omit<ChecklistCustomTemplate, 'createdAt' | 'updatedAt'>;
  } | null>(null);

  // Quick Collaborator Assignment Modal state
  const [assigningChecklistForCollaborators, setAssigningChecklistForCollaborators] = useState<CompanyDocumentChecklist | null>(null);
  const [selectedCollabIdsForAssignment, setSelectedCollabIdsForAssignment] = useState<string[]>([]);
  const [assignCollabSearch, setAssignCollabSearch] = useState('');

  // Collaborators available for assignment by the current consultant or admin
  const availableCollaborators = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') {
      return (users || []).filter(u => u.role === 'collaboratore');
    }
    if (currentUser.role === 'consulente') {
      return (users || []).filter(u => 
        u.role === 'collaboratore' && 
        (u.parentConsultantId === currentUser.id || u.createdByUserId === currentUser.id)
      );
    }
    return [];
  }, [users, currentUser]);

  // Credentials notification modal
  const [createdUsersForModal, setCreatedUsersForModal] = useState<AppUser[]>([]);
  const [isCredentialsModalOpen, setIsCredentialsModalOpen] = useState(false);
  // Nome check-list/progetto/azienda catturati al momento del salvataggio: non deve dipendere da
  // activeChecklist/selectedChecklistId, che possono puntare a un'altra check-list se si sta
  // modificando una scheda diversa da quella attualmente selezionata nella vista principale.
  const [credentialsModalContext, setCredentialsModalContext] = useState<{
    checklistName: string;
    projectName: string;
    companyName: string;
  } | null>(null);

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
  const [newDocDraftFileSize, setNewDocDraftFileSize] = useState<number | undefined>(undefined);
  const [newDocDraftFileType, setNewDocDraftFileType] = useState<string | undefined>(undefined);
  const [isDraftDragOver, setIsDraftDragOver] = useState<boolean>(false);
  const [isSavingNewDocument, setIsSavingNewDocument] = useState(false);
  const [newDocError, setNewDocError] = useState<string | null>(null);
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

    // 1. Seed from company.masterDocuments if present. Un file mai salvato per davvero (vedi
    // isLostFile) non va precaricato in una nuova check-list: il documento resta da caricare.
    if (company?.masterDocuments && Array.isArray(company.masterDocuments)) {
      company.masterDocuments.forEach(md => {
        if (md && md.file && !isLostFile(md.file)) {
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

    // 2. Scan all previous checklists of the company (both current checklists state and company.documentChecklists)
    const allCompanyChecklists = [
      ...companyChecklists,
      ...(company?.documentChecklists || []),
    ];

    allCompanyChecklists.forEach(chk => {
      if (!chk || !Array.isArray(chk.items)) return;
      chk.items.forEach(item => {
        // Document must be in category SOCIETARI or marked as isMasterCompanyDoc
        const isCorporate = item.category === 'SOCIETARI' || item.isMasterCompanyDoc;
        if (isCorporate && item.uploadedFile && !isLostFile(item.uploadedFile)) {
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

      if (matchedMaster && matchedMaster.file) {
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

      if (matchedMaster && matchedMaster.file) {
        return {
          id: newDocId,
          key: item.key,
          category: item.category,
          title: item.title,
          description: item.description,
          required: item.required,
          requiresSignature: item.requiresSignature,
          isMasterCompanyDoc: true,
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

  // Synchronize Custom Templates from Firestore in real-time
  const backfilledTemplateIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const unsubscribe = subscribeToChecklistTemplates((firestoreTemplates) => {
      if (firestoreTemplates) {
        // Modelli creati prima di studioOwnerId: li assegno allo studio dell'autore (una sola volta
        // per sessione) così restano visibili anche ai collaboratori, ora che i modelli sono
        // riservati allo studio proprietario.
        const ownStudioId = resolveTemplateStudioOwnerId(currentUser);
        if (ownStudioId) {
          firestoreTemplates.forEach(t => {
            if (!t.studioOwnerId && t.createdByUserId === currentUser.id && !backfilledTemplateIdsRef.current.has(t.id)) {
              backfilledTemplateIdsRef.current.add(t.id);
              backfillChecklistTemplateStudioOwner(t.id, ownStudioId).catch(() => {});
            }
          });
        }
        setCustomTemplates(prev => {
          const map = new Map<string, ChecklistCustomTemplate>();
          firestoreTemplates.forEach(t => map.set(t.id, t));
          prev.forEach(t => {
            if (!map.has(t.id)) map.set(t.id, t);
          });
          const merged = Array.from(map.values()).sort(
            (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
          );
          localStorage.setItem(templatesCacheKey, JSON.stringify(merged));
          return merged;
        });
      }
    }, currentUser);

    return () => unsubscribe();
  }, [currentUser.id, currentUser.role]);

  // Save custom template to local state and Firestore
  const handleSaveCustomTemplate = (rawTemplateToSave: ChecklistCustomTemplate) => {
    const templateToSave: ChecklistCustomTemplate = {
      ...rawTemplateToSave,
      studioOwnerId: rawTemplateToSave.studioOwnerId || resolveTemplateStudioOwnerId(currentUser),
    };
    setCustomTemplates(prev => {
      const exists = prev.some(t => t.id === templateToSave.id);
      let updated: ChecklistCustomTemplate[];
      if (exists) {
        updated = prev.map(t => t.id === templateToSave.id ? templateToSave : t);
      } else {
        updated = [templateToSave, ...prev];
      }
      localStorage.setItem(templatesCacheKey, JSON.stringify(updated));
      return updated;
    });
    saveChecklistTemplateToFirestore(templateToSave).catch(err => {
      console.warn('Firestore checklist template sync error:', err);
    });
  };

  // Delete custom template
  const handleDeleteCustomTemplate = (templateId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setCustomTemplates(prev => {
      const updated = prev.filter(t => t.id !== templateId);
      localStorage.setItem(templatesCacheKey, JSON.stringify(updated));
      return updated;
    });
    if (selectedTemplateId === templateId) {
      setSelectedTemplateId('default');
    }
    deleteChecklistTemplateFromFirestore(templateId).catch(err => {
      console.warn('Firestore checklist template delete error:', err);
    });
    setSuccessMessage('Modello di check-list eliminato.');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Save current checklist as a reusable template
  const handleSaveCurrentChecklistAsTemplate = (checklistToSave?: CompanyDocumentChecklist) => {
    const chk = checklistToSave || (editingChecklistId ? checklists.find(c => c.id === editingChecklistId) : null) || activeChecklist;
    if (!chk) return;

    const rawProj = (chk.projectName || modalProjectName || '').trim();
    const rawPhase = (chk.projectPhase || (modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption) || 'Domanda').trim();
    const projName = rawProj || 'Progetto';
    const effPhase = rawPhase || 'Domanda';
    const templateName = `${projName} - ${effPhase}`;

    // Controlla se esiste già un modello con lo stesso nome o stessa combinazione progetto / fase
    const existing = customTemplates.find(t => 
      t.name.trim().toLowerCase() === templateName.toLowerCase() ||
      (t.projectName.trim().toLowerCase() === projName.toLowerCase() && t.projectPhase.trim().toLowerCase() === effPhase.toLowerCase())
    );

    const preparedItems = cleanItemsForTemplate(chk.items);

    if (existing) {
      // Chiedi all'utente se desidera sostituire il modello esistente
      setReplaceTemplateModalState({
        isOpen: true,
        existingTemplate: existing,
        newTemplateData: {
          id: existing.id,
          name: templateName,
          projectName: projName,
          projectPhase: effPhase,
          items: preparedItems,
        }
      });
      return;
    }

    // Salva direttamente il nuovo modello
    const newTemplate: ChecklistCustomTemplate = {
      id: 'tpl_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      name: templateName,
      projectName: projName,
      projectPhase: effPhase,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdByUserId: currentUser?.id,
      createdByUserName: currentUser?.name,
      items: preparedItems,
    };

    handleSaveCustomTemplate(newTemplate);
    setSuccessMessage(`Modello "${templateName}" salvato con successo! Potrà essere selezionato per ogni nuova check-list.`);
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  // Confirm replacement of existing template
  const handleConfirmReplaceTemplate = () => {
    if (!replaceTemplateModalState || !replaceTemplateModalState.newTemplateData) return;
    const { newTemplateData, existingTemplate } = replaceTemplateModalState;

    const updatedTemplate: ChecklistCustomTemplate = {
      ...existingTemplate,
      ...newTemplateData,
      updatedAt: new Date().toISOString(),
      createdByUserId: currentUser?.id || existingTemplate.createdByUserId,
      createdByUserName: currentUser?.name || existingTemplate.createdByUserName,
    };

    handleSaveCustomTemplate(updatedTemplate);
    setReplaceTemplateModalState(null);
    setSuccessMessage(`Modello "${updatedTemplate.name}" sostituito e aggiornato con successo!`);
    setTimeout(() => setSuccessMessage(null), 4000);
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
    if (user.role === 'admin') return true;
    if (isTestOrLegacyChecklist(chk)) return false;

    const userEmail = (user.email || '').toLowerCase().trim();
    const chkEmail = (chk.createdByEmail || '').toLowerCase().trim();

    // Check by user ID or consultant ID
    if (chk.createdByUserId && chk.createdByUserId === user.id) return true;
    if (chk.consultantId && chk.consultantId === user.id) return true;

    // Check by user Email
    if (chkEmail && userEmail && chkEmail === userEmail) return true;

    // Collaboratore: can view checklists assigned to them directly or in user.assignedChecklistIds
    if (user.role === 'collaboratore') {
      if (Array.isArray(chk.assignedCollaboratorIds) && chk.assignedCollaboratorIds.includes(user.id)) {
        return true;
      }
      if (Array.isArray(user.assignedChecklistIds) && user.assignedChecklistIds.includes(chk.id)) {
        return true;
      }
    }

    // Consulente: can also view checklists created by their own collaborators
    if (user.role === 'consulente') {
      const myCollabIds = users
        .filter(u => u.role === 'collaboratore' && (u.parentConsultantId === user.id || u.createdByUserId === user.id))
        .map(u => u.id);
      if (chk.createdByUserId && myCollabIds.includes(chk.createdByUserId)) {
        return true;
      }
    }

    // If no creator info is set, allow only if this company is in user's accessible portfolio
    if (!chk.createdByUserId && !chk.createdByEmail && !chk.consultantId) {
      const compVat = (chk.companyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      if (compVat && companies.some(c => (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '') === compVat)) {
        return true;
      }
      return false;
    }

    return false;
  };

  // Helper to deduplicate checklists by ID to guarantee unique React keys and state integrity
  const deduplicateChecklists = (list: CompanyDocumentChecklist[]): CompanyDocumentChecklist[] => {
    if (!Array.isArray(list)) return [];
    const map = new Map<string, CompanyDocumentChecklist>();
    list.forEach(chk => {
      if (chk && chk.id && !isTestOrLegacyChecklist(chk)) {
        map.set(chk.id, chk);
      }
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
        if (!chk || !chk.id || isTestOrLegacyChecklist(chk)) return;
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
      portfolioList = portfolioCompany.documentChecklists;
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

  // Selected Checklist ID
  const [selectedChecklistId, setSelectedChecklistId] = useState<string>(() => {
    return checklists[0]?.id || '';
  });

  // Check-list del cliente = quelle ricevute dal cloud (fonte autorevole: se il consulente ne revoca
  // una, sparisce) più, finché il cloud non ha risposto la prima volta, la cache locale e il
  // documento azienda (solo per i clienti con una richiesta di compilazione su quell'azienda).
  const clientCloudChecklistsRef = useRef<CompanyDocumentChecklist[]>([]);
  const clientCloudReadyRef = useRef(false);
  const lastConsultantVatRef = useRef('');
  const clientLastDeliveredCountRef = useRef(0);
  const clientLastAclSyncRef = useRef(0);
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
    // La copia locale (portfolio + localStorage) non contiene i documenti caricati dal cliente: quelli
    // vivono solo nella check-list sul cloud, che la sottoscrizione qui sotto mette nello stato. Se questo
    // effetto si riesegue sulla stessa azienda (cambia `companies`, ad es. a ogni aggiornamento dell'azienda)
    // non deve quindi rimpiazzare lo stato con la copia vecchia: per ogni check-list vince la versione più
    // recente. Solo cambiando azienda si riparte dalla copia locale.
    const sameCompany = lastConsultantVatRef.current === cleanVat;
    lastConsultantVatRef.current = cleanVat;
    setChecklists(prev => (sameCompany ? deduplicateChecklists(mergeChecklistsPreferLatest(prev, loaded)) : loaded));
    setSelectedChecklistId(prev => (loaded.some(c => c.id === prev) ? prev : (loaded[0]?.id || '')));

    // If portfolio company had stale checklists compared to merged, sync it back
    if (matchedPortfolioCompany && onUpdateCompany && loaded.length > 0) {
      const existingInPortfolio = matchedPortfolioCompany.documentChecklists || [];
      const isDifferent = JSON.stringify(existingInPortfolio) !== JSON.stringify(loaded);
      if (isDifferent) {
        const otherChecklists = existingInPortfolio.filter(
          c => c && c.id && !isChecklistCreatedByCurrentUser(c, currentUser) && !loaded.some(u => u.id === c.id)
        );
        onUpdateCompany({
          ...matchedPortfolioCompany,
          documentChecklists: deduplicateChecklists([...otherChecklists, ...loaded]),
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }, [cleanVat, matchedPortfolioCompany, isClientUser, currentUser, companies]);

  // Un cliente con l'email abilitata ma l'id assente dall'ACL non riceverebbe nessuna check-list dal
  // cloud: il server riallinea l'ACL e la sottoscrizione sotto riceve poi i documenti da sola.
  useEffect(() => {
    if (isClientUser && !isClientPreviewMode) syncClientChecklistAccess();
  }, [isClientUser, isClientPreviewMode, currentUser.id]);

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
        // Se il cloud smette di consegnare check-list (o ne consegna meno di prima) può essere l'ACL
        // a non contenere più l'id del cliente: si riallinea subito, senza aspettare un ricaricamento
        // della pagina. Al massimo una richiesta ogni 20 secondi.
        const deliveredCount = clientCloudChecklistsRef.current.length;
        const shrank = deliveredCount === 0 || deliveredCount < clientLastDeliveredCountRef.current;
        clientLastDeliveredCountRef.current = deliveredCount;
        if (shrank && !isClientPreviewMode && Date.now() - clientLastAclSyncRef.current > 20_000) {
          clientLastAclSyncRef.current = Date.now();
          syncClientChecklistAccess();
        }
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
          prev.forEach(c => {
            if (!map.has(c.id)) {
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
  }, [cleanVat, isClientUser, currentUser, clientReloadNonce]);

  // Save checklists to localStorage and sync with Firestore, portfolio & masterDocuments
  const handleSaveChecklists = (rawUpdatedList: CompanyDocumentChecklist[], usersOverride?: AppUser[]) => {
    const updatedList = deduplicateChecklists(rawUpdatedList);
    setChecklists(updatedList);

    // Save directly to Firestore. usersOverride lets a caller that just created a new client
    // user pass the augmented list, so visibleToUserIds is computed correctly on the very first
    // write instead of omitting a user that doesn't exist yet in the `users` prop closure.
    const usersForVisibility = usersOverride || users;
    updatedList.forEach(chk => {
      saveChecklistToFirestore(chk, usersForVisibility)
        .then(() => setSaveErrors(prev => {
          if (!(chk.id in prev)) return prev;
          const { [chk.id]: _ok, ...rest } = prev;
          return rest;
        }))
        .catch(err => {
          console.error('Error saving checklist to Firestore', err);
          setSaveErrors(prev => ({ ...prev, [chk.id]: chk.name || chk.projectName || chk.id }));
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
          chk.items.forEach(item => {
            if (item.isMasterCompanyDoc || item.category === 'SOCIETARI') {
              const docKey = item.key || item.id;
              const existingIdx = aggregatedMasterDocs.findIndex(m =>
                (m.documentKey && (m.documentKey === docKey || m.documentKey === item.key)) ||
                m.title.toLowerCase().trim() === item.title.toLowerCase().trim()
              );
              if (item.uploadedFile) {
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
              } else if (existingIdx >= 0 && item.isMasterCompanyDoc) {
                // File was deleted on master document item: remove it from portfolio master docs
                aggregatedMasterDocs.splice(existingIdx, 1);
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

  // Document items of the active checklist
  const items: ChecklistDocumentItem[] = useMemo(() => {
    return activeChecklist?.items || [];
  }, [activeChecklist]);

  // Update items of the active checklist. logAction, se passato, registra la modifica nel log
  // attività del fascicolo (consulente/collaboratore: chi la esegue è sempre currentUser, dato che
  // un cliente non passa mai da qui - le sue modifiche vanno tramite il server, che logga a parte).
  const handleUpdateActiveItems = (
    newItems: ChecklistDocumentItem[],
    logAction?: { action: string; itemTitle?: string }
  ) => {
    if (!activeChecklist) return;
    const updatedChecklists = checklists.map(chk => {
      if (chk.id === activeChecklist.id) {
        const next = {
          ...chk,
          items: newItems,
          updatedAt: new Date().toISOString(),
        };
        return logAction
          ? appendChecklistLogEntry(next, buildChecklistLogEntry(currentUser, logAction.action, logAction.itemTitle))
          : next;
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
        : `Aggiunta da Check-list documentale il ${new Date().toLocaleDateString('it-IT')}`,
      tags: ['Check-list'],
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
    if (e) e.stopPropagation();
    const chk = checklists.find(c => c.id === chkId);
    if (!chk) return;

    if (chk.status === 'aperta') {
      // Check if one or more mandatory documents are not in "verificato" state
      const unverifiedMandatory = chk.items.filter(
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
    if (!canEditChecklistSettings) return;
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
    if (!deleteChecklistModalState) return;
    const { chkId, chkName } = deleteChecklistModalState;
    const remaining = checklists.filter(c => c.id !== chkId);

    // 1. Prima i file sul Drive del consulente (il server verifica la check-list, che subito dopo
    //    non esisterà più), poi eliminazione definitiva da Firestore
    const doomed = checklists.find(c => c.id === chkId);
    const driveCleanup = trashChecklistDriveFiles(
      chkId,
      (doomed?.items || []).flatMap(it => [it.draftFile, it.uploadedFile, it.signedFile])
    );
    driveCleanup.finally(() => {
      deleteChecklistFromFirestore(chkId).catch(err => {
        console.error('Error deleting checklist from Firestore', err);
      });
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
    setSuccessMessage(`Check-list "${chkName}" eliminata definitivamente.`);
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  // Helper to find client emails already registered in anagrafica for the same company and consultant
  const getExistingClientEmailsForCompany = (compVat?: string): string[] => {
    if (!compVat) return [];
    const cleanTargetVat = compVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanTargetVat) return [];

    const foundEmails = new Set<string>();

    // 1. Search in users registry
    let allUsers = users;
    if (!allUsers || allUsers.length === 0) {
      try {
        const savedUsers = localStorage.getItem('fa_suite_users_v1');
        if (savedUsers) allUsers = JSON.parse(savedUsers);
      } catch {
        // fallback
      }
    }

    (allUsers || []).forEach(u => {
      if (u.role === 'client' && u.email) {
        const userCompVat = (u.assignedCompanyVat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const isSameCompany = userCompVat === cleanTargetVat;
        
        const isSameConsultant = 
          currentUser.role === 'admin' ||
          u.parentConsultantId === currentUser.id ||
          u.createdByUserId === currentUser.id ||
          (u.parentConsultantName && currentUser.name && u.parentConsultantName.toLowerCase() === currentUser.name.toLowerCase());

        if (isSameCompany && isSameConsultant) {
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
    setSelectedTemplateId('default');
    setEditingChecklistId(null);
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

    // Check credits before proceeding with checklist creation
    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nuova_checklist');
      if (!hasCredits) return;
    }

    if (onPerformCreditOperation) {
      const company = matchedPortfolioCompany || detectedCompany;
      const vat = (cleanVat || detectedCompany?.vatNumber || '');
      const compName = company?.companyName || detectedCompany?.companyName;
      const allowed = onPerformCreditOperation('nuova_checklist', {
        companyName: compName,
        companyVat: vat,
        notes: 'Creazione nuova check-list documentale (250 crediti)'
      });
      if (!allowed) {
        return;
      }
      setPendingChecklistCreditDeduction({ vat, companyName: compName });
    }

    handleOpenCreateModalInternal();
  };

  // Confirm Add Company to Portfolio and Open New Checklist
  const handleConfirmAddPortfolioAndOpenChecklist = () => {
    if (!canAddCompanies || !canCreateChecklists) return;

    // Check credits before proceeding with checklist creation and portfolio addition
    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nuova_checklist');
      if (!hasCredits) {
        setIsPortfolioAlertModalOpen(false);
        return;
      }
    }

    if (onPerformCreditOperation) {
      const company = matchedPortfolioCompany || detectedCompany;
      const vat = (cleanVat || detectedCompany?.vatNumber || '');
      const compName = company?.companyName || detectedCompany?.companyName;
      const allowed = onPerformCreditOperation('nuova_checklist', {
        companyName: compName,
        companyVat: vat,
        notes: 'Creazione nuova check-list documentale (250 crediti)'
      });
      if (!allowed) {
        setIsPortfolioAlertModalOpen(false);
        return;
      }
      setPendingChecklistCreditDeduction({ vat, companyName: compName });
    }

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
    setModalAssignedCollaboratorIds(chk.assignedCollaboratorIds || []);
    setModalStatus(chk.status);
    setModalCreatedAt(createdIt);
    setModalClosedAt(chk.closedAt ? formatDateIt(chk.closedAt) : '');
    setIsChecklistModalOpen(true);
  };

  // Process and Create client accounts for invited emails
  const processClientEmails = (rawEmails: string, checklistId: string): AppUser[] => {
    const rawEmailList: string[] = rawEmails
      .split(/[\s,;]+/)
      .map(e => e.trim().toLowerCase())
      .filter(e => e.length > 3 && e.includes('@'));
    const emailList: string[] = Array.from(new Set<string>(rawEmailList));

    const newlyCreatedList: AppUser[] = [];
    const companyName = detectedCompany?.companyName || matchedPortfolioCompany?.companyName || 'Impresa Cliente';
    // Stessa normalizzazione P.IVA usata ovunque nel resto del modulo (trim/uppercase/niente spazi
    // o trattini/niente prefisso IT): un confronto diretto senza normalizzare qui creava account
    // cliente duplicati ogni volta che la P.IVA era salvata con formattazione diversa altrove.
    const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const compVat = normalizeVat(cleanVat || detectedCompany?.vatNumber || '');

    // Se la check-list viene creata da un COLLABORATORE, il cliente deve risultare agganciato al
    // consulente titolare del team, non al collaboratore stesso: altrimenti un cliente invitato
    // dal consulente e lo stesso cliente invitato in seguito da un suo collaboratore per la
    // STESSA azienda risultavano due profili distinti invece di uno solo riutilizzato.
    const actingConsultantId = resolveActingConsultantId(currentUser, users);
    const actingConsultant = users.find(u => u.id === actingConsultantId);
    const actingConsultantName = actingConsultant?.name || currentUser.name;

    emailList.forEach(email => {
      // Check if a client account already exists for this email FOR THIS SPECIFIC COMPANY under THIS CONSULTANT.
      // Senza una P.IVA su entrambi i lati non riutilizziamo per nome azienda: rischierebbe di
      // accorpare due aziende realmente diverse sotto lo stesso "Impresa Cliente" generico.
      const existingUser = compVat
        ? users.find(u =>
            (u.email || '').toLowerCase() === email &&
            u.role === 'client' &&
            resolveScopingConsultantId(u) === actingConsultantId &&
            normalizeVat(u.assignedCompanyVat) === compVat
          )
        : undefined;

      if (existingUser) {
        // User already exists for this company -> attach checklistId if not attached
        const currentChecklistIds = existingUser.assignedChecklistIds || [];
        if (!currentChecklistIds.includes(checklistId)) {
          const updatedUser: AppUser = {
            ...existingUser,
            assignedChecklistIds: [...currentChecklistIds, checklistId],
            assignedCompanyVat: existingUser.assignedCompanyVat || compVat,
            assignedCompanyName: existingUser.assignedCompanyName || companyName,
          };
          if (onUpdateUser) onUpdateUser(updatedUser);
        }
      } else {
        // Create brand new isolated Client persona user for this company & consultant.
        // Same secure generator used by every other user-creation flow in the app (Admin panel,
        // Collaboratori): guarantees upper+lower+digit+special, unlike a hand-rolled generator.
        const tempPassword = generateSecurePassword(10);
        const newUser: AppUser = {
          id: 'usr_cli_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          username: email,
          name: email.split('@')[0].replace(/[^a-zA-Z0-9]/g, ' ').toUpperCase(),
          email: email,
          role: 'client',
          password: tempPassword,
          initialPassword: tempPassword,
          mustChangePassword: true,
          parentConsultantId: actingConsultantId,
          parentConsultantName: actingConsultantName,
          createdByUserId: currentUser.id,
          assignedCompanyVat: compVat,
          assignedCompanyName: companyName,
          assignedChecklistIds: [checklistId],
          status: 'attivo',
          createdAt: new Date().toISOString(),
        };

        if (onAddUser) {
          onAddUser(newUser);
        }
        newlyCreatedList.push(newUser);
      }
    });

    return newlyCreatedList;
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
    // aggiornata, creando due account cliente duplicati e una doppia detrazione crediti.
    if (isSavingChecklistRef.current) return;
    isSavingChecklistRef.current = true;
    setIsSavingChecklist(true);
    try {
      // Generato subito, prima di qualunque scrittura: serve sia al ramo di creazione (come id
      // della nuova check-list) sia per taggare gli eventuali nuovi utenti cliente PRIMA che la
      // check-list venga salvata (vedi sotto — è la parte che corregge il bug di visibilità).
      const targetChecklistId = editingChecklistId || ('chk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6));

      // Process user invitations BEFORE persisting the checklist: computeChecklistVisibleUserIds
      // (in accessControl.ts, used by saveChecklistToFirestore) resolves client access by looking
      // up each clientEmails entry in the current users list. If we created the client user AFTER
      // saving the checklist, that lookup would run against a users list that doesn't contain the
      // brand-new client yet, silently omitting them from visibleToUserIds — the client would then
      // log in with valid credentials and see an empty checklist list. Creating the user first and
      // passing the augmented list into handleSaveChecklists (usersOverride) fixes this on the very
      // first write instead of relying on a later edit to self-heal it.
      let generatedClientUsers: AppUser[] = [];
      if (parsedEmails.length > 0 && targetChecklistId) {
        generatedClientUsers = processClientEmails(modalClientEmails, targetChecklistId);
      }
      const usersForVisibility = generatedClientUsers.length > 0 ? [...users, ...generatedClientUsers] : users;

      if (editingChecklistId) {
        // Edit existing: Nome del progetto e Fase del progetto non possono essere modificati
        const updated = checklists.map(chk => {
          if (chk.id === editingChecklistId) {
            const next = {
              ...chk,
              name: chk.name || cleanName,
              projectName: chk.projectName || cleanProj,
              projectPhase: chk.projectPhase || effectivePhase,
              status: statusToSave,
              clientEmails: parsedEmails,
              assignedCollaboratorIds: modalAssignedCollaboratorIds,
              createdAt: chk.createdAt || modalCreatedAt.trim() || getTodayFormattedIt(),
              closedAt: cleanClosed,
              updatedAt: new Date().toISOString(),
            };
            // La chiusura/riapertura è l'esito più rilevante da tracciare; le altre modifiche alle
            // impostazioni (email, collaboratori...) sono registrate in modo più generico.
            const settingsLogAction = statusToSave !== chk.status
              ? (statusToSave === 'chiusa' ? 'Check-list chiusa' : 'Check-list riaperta')
              : 'Impostazioni check-list aggiornate';
            return appendChecklistLogEntry(next, buildChecklistLogEntry(currentUser, settingsLogAction));
          }
          return chk;
        });
        handleSaveChecklists(updated, usersForVisibility);
        setSuccessMessage('Check-list aggiornata con successo.');
      } else {
        // Create new with automatic inheritance of corporate documents (preloaded in 'Da Verificare' status)
        const companyForDocs = matchedPortfolioCompany || companies.find(c => {
          const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          return Boolean(cleanVat && cVat === cleanVat);
        });
        const existingMasterDocs = getCompanyCorporateDocuments(companyForDocs, checklists);
        let initializedItems: ChecklistDocumentItem[];

        if (selectedTemplateId !== 'default') {
          const chosenTpl = customTemplates.find(t => t.id === selectedTemplateId);
          if (chosenTpl && chosenTpl.items && chosenTpl.items.length > 0) {
            initializedItems = inheritMasterDocumentsFromCustomTemplate(chosenTpl.items, existingMasterDocs);
          } else {
            initializedItems = inheritMasterDocumentsForTemplate(DEFAULT_CHECKLIST_TEMPLATE, existingMasterDocs);
          }
        } else {
          initializedItems = inheritMasterDocumentsForTemplate(DEFAULT_CHECKLIST_TEMPLATE, existingMasterDocs);
        }

        // Se il consulente salva i documenti sul proprio Google Drive: la cartella della nuova
        // check-list nasce adesso (anche vuota) e i documenti societari/anagrafici già disponibili
        // per l'azienda vengono copiati al suo interno, così la check-list ha file propri.
        const inheritedDriveFiles = initializedItems
          .filter(it => it.isMasterCompanyDoc && it.uploadedFile && (
            (it.uploadedFile.provider && it.uploadedFile.externalId && it.uploadedFile.externalChecklistId) ||
            it.uploadedFile.storagePath
          ))
          .map(it => ({
            itemId: it.id,
            provider: it.uploadedFile!.provider,
            externalId: it.uploadedFile!.externalId,
            storagePath: it.uploadedFile!.storagePath,
            sourceChecklistId: it.uploadedFile!.externalChecklistId,
            name: it.uploadedFile!.name,
          }));
        const driveInit = await initChecklistDriveFolder({
          checklistId: targetChecklistId,
          checklistName: cleanName,
          companyName: detectedCompany?.companyName || matchedPortfolioCompany?.companyName,
          companyVat: cleanVat || detectedCompany?.vatNumber,
          inherited: inheritedDriveFiles,
        });
        if (driveInit?.active && driveInit.provider) {
          const newProvider = driveInit.provider;
          initializedItems = initializedItems.map(it => {
            const newFileId = driveInit.copies[it.id];
            if (!newFileId || !it.uploadedFile) return it;
            // Il file ora vive nella cartella Drive della nuova check-list: via i riferimenti Firebase.
            const { storagePath: _sp, url: _url, ...rest } = it.uploadedFile;
            return { ...it, uploadedFile: { ...rest, provider: newProvider, externalId: newFileId, externalChecklistId: targetChecklistId } };
          });
        }

        const newChkBase: CompanyDocumentChecklist = {
          id: targetChecklistId,
          name: cleanName,
          projectName: cleanProj,
          projectPhase: effectivePhase,
          status: statusToSave,
          createdAt: modalCreatedAt.trim() || getTodayFormattedIt(),
          closedAt: cleanClosed,
          companyVat: cleanVat || detectedCompany?.vatNumber,
          companyName: detectedCompany?.companyName || matchedPortfolioCompany?.companyName,
          clientEmails: parsedEmails,
          assignedCollaboratorIds: modalAssignedCollaboratorIds,
          items: initializedItems,
          createdByUserId: currentUser?.id,
          createdByEmail: currentUser?.email,
          consultantId: currentUser?.id,
          consultantName: currentUser?.name,
          updatedAt: new Date().toISOString(),
        };
        const newChk = appendChecklistLogEntry(newChkBase, buildChecklistLogEntry(currentUser, 'Check-list creata'));

        const updated = [...checklists, newChk];
        handleSaveChecklists(updated, usersForVisibility);
        setSelectedChecklistId(newChk.id);
        // Operazione completata con successo: azzeriamo il flag pendente
        setPendingChecklistCreditDeduction(null);
        setSuccessMessage(`Nuova check-list "${cleanName}" creata con successo.`);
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

      // Show the credentials modal for any newly created client accounts (users were already
      // created above, before the checklist write — see comment near targetChecklistId).
      if (generatedClientUsers.length > 0) {
        setCreatedUsersForModal(generatedClientUsers);
        setCredentialsModalContext({
          checklistName: cleanName,
          projectName: cleanProj,
          companyName: detectedCompany?.companyName || matchedPortfolioCompany?.companyName || 'Impresa',
        });
        setIsCredentialsModalOpen(true);
      }

      setIsChecklistModalOpen(false);
      setTimeout(() => setSuccessMessage(null), 3500);
    } catch (saveChkErr) {
      console.error('Error saving checklist:', saveChkErr);
      if (pendingChecklistCreditDeduction && !editingChecklistId && onRefundCreditOperation) {
        onRefundCreditOperation(
          'nuova_checklist',
          'Ripristino crediti: errore durante la creazione della nuova check-list',
          {
            companyVat: pendingChecklistCreditDeduction.vat,
            companyName: pendingChecklistCreditDeduction.companyName,
            operation: 'nuova_checklist'
          }
        );
        setPendingChecklistCreditDeduction(null);
      }
      setError('Si è verificato un errore durante la creazione della check-list. I crediti sono stati ripristinati.');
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
    setSelectedCollabIdsForAssignment(chk.assignedCollaboratorIds || []);
    setAssignCollabSearch('');
  };

  const handleSaveCollaboratorAssignment = () => {
    if (!assigningChecklistForCollaborators) return;
    const chkId = assigningChecklistForCollaborators.id;
    const newAssignedCollabIds = selectedCollabIdsForAssignment;

    // 1. Update checklist in state & persistence
    const updatedChecklists = checklists.map(c => {
      if (c.id === chkId) {
        const next = {
          ...c,
          assignedCollaboratorIds: newAssignedCollabIds,
          updatedAt: new Date().toISOString(),
        };
        return appendChecklistLogEntry(next, buildChecklistLogEntry(currentUser, 'Collaboratori assegnati aggiornati'));
      }
      return c;
    });

    handleSaveChecklists(updatedChecklists);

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
    setSuccessMessage(`Assegnazione collaboratori per "${assigningChecklistForCollaborators.name}" salvata con successo.`);
    setTimeout(() => setSuccessMessage(null), 3500);
  };

  // Save Modal (Create or Edit)
  const handleSaveModalChecklist = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanProj = modalProjectName.trim() || 'Progetto Generale';
    const cleanCreated = modalCreatedAt.trim() || getTodayFormattedIt();
    const effectivePhase = modalPhaseOption === 'Altro' ? (modalCustomPhase.trim() || 'Altro') : modalPhaseOption;
    // Auto-generate checklist name as aammgg_nomeProgetto_Fase
    const cleanName = generateChecklistName(cleanProj, cleanCreated, effectivePhase);
    const cleanClosed = modalStatus === 'chiusa' ? (modalClosedAt.trim() || getTodayFormattedIt()) : null;

    const rawParsedEmails: string[] = modalClientEmails
      .split(/[\s,;]+/)
      .map(em => em.trim().toLowerCase())
      .filter(em => em.length > 3 && em.includes('@'));
    const parsedEmails: string[] = Array.from(new Set<string>(rawParsedEmails));

    // If attempting to close an existing checklist via modal, verify mandatory items
    if (editingChecklistId && modalStatus === 'chiusa') {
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

    handleUpdateActiveItems(updated, {
      action: nextVerifiedFlag ? 'Documento verificato' : 'Verifica rimossa',
      itemTitle: item.title,
    });
  };

  // Open Upload Modal with explicit target (draft, uploaded, signed)
  const handleOpenUploadModal = (item: ChecklistDocumentItem, target: FileUploadTarget = 'uploaded') => {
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

    const uploadItemTitle = items.find(i => i.id === docId)?.title;
    const uploadLogAction = fileTarget === 'draft'
      ? 'Bozza/format caricata'
      : fileTarget === 'signed'
      ? 'File firmato (.p7m) caricato'
      : 'Documento caricato';
    handleUpdateActiveItems(updated, { action: uploadLogAction, itemTitle: uploadItemTitle });

    let msg = `Documento "${file.name}" caricato con successo.`;
    if (fileTarget === 'draft') msg = 'Bozza / Modello format allegato con successo per il cliente.';
    if (fileTarget === 'signed') msg = 'File firmato digitalmente (.p7m) caricato con successo.';
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Toggle "Obbligatorio" flag (Consultant only)
  const handleToggleRequired = (docId: string) => {
    if (!canManageChecklistDocuments) return;
    let nextRequired = false;
    let toggledTitle: string | undefined;
    const updated = items.map(i => {
      if (i.id === docId) {
        nextRequired = !i.required;
        toggledTitle = i.title;
        return {
          ...i,
          required: nextRequired,
          updatedAt: new Date().toISOString(),
        };
      }
      return i;
    });
    handleUpdateActiveItems(updated, {
      action: nextRequired ? 'Impostato come obbligatorio' : 'Rimosso obbligo',
      itemTitle: toggledTitle,
    });
  };

  // Toggle "Requires Signature" flag
  const handleToggleSignatureRequired = (docId: string) => {
    if (!canManageChecklistDocuments) return;
    let nextReqFlag = false;
    let toggledTitle: string | undefined;
    const updated = items.map(i => {
      if (i.id === docId) {
        const nextReq = !i.requiresSignature;
        nextReqFlag = nextReq;
        toggledTitle = i.title;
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
    handleUpdateActiveItems(updated, {
      action: nextReqFlag ? 'Richiesta firma digitale attivata' : 'Richiesta firma digitale disattivata',
      itemTitle: toggledTitle,
    });
  };

  // Delete a specific uploaded/signed file (or draft) - Initiates in-app confirmation modal
  const handleInitiateDeleteFile = (
    item: ChecklistDocumentItem,
    fileType: 'uploaded' | 'signed' | 'draft',
    e?: React.MouseEvent
  ) => {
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

    // I file salvati sul Drive del consulente vanno tolti anche da lì (cestino).
    if (activeChecklist) {
      const target = items.find(i => i.id === item.id);
      trashChecklistDriveFiles(
        activeChecklist.id,
        isDraft ? [target?.draftFile] : isSigned ? [target?.signedFile] : [target?.uploadedFile, target?.signedFile]
      );
    }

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

    handleUpdateActiveItems(updated, {
      action: isDraft ? 'Bozza/format rimossa' : isSigned ? 'File firmato (.p7m) eliminato' : 'File caricato eliminato',
      itemTitle: item.title,
    });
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
    if (activeChecklist) {
      const removed = items.find(i => i.id === docId);
      trashChecklistDriveFiles(activeChecklist.id, [removed?.draftFile, removed?.uploadedFile, removed?.signedFile]);
    }
    const updated = items.filter(i => i.id !== docId);
    handleUpdateActiveItems(updated, { action: 'Documento rimosso dalla check-list', itemTitle: docTitle });
    setDeleteItemModalState(null);
    setSuccessMessage(`Documento "${docTitle}" rimosso dalla check-list.`);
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
    setNewDocDraftFileSize(undefined);
    setNewDocDraftFileType(undefined);
    setIsDraftDragOver(false);
    setNewDocError(null);
    if (draftFileInputRef.current) {
      draftFileInputRef.current.value = '';
    }
    setIsAddDocModalOpen(true);
  };

  // Handle Draft file selection from input. Il file viene caricato su Storage solo al submit (in
  // handleSaveNewDocument): qui si tiene solo il riferimento al File scelto.
  const handleDraftFileSelected = (file: File) => {
    setNewDocDraftFile(file);
    setNewDocDraftFileName(file.name);
    setNewDocDraftFileSize(file.size);
    setNewDocDraftFileType(file.type || 'application/octet-stream');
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
    setNewDocDraftFileSize(undefined);
    setNewDocDraftFileType(undefined);
    if (draftFileInputRef.current) {
      draftFileInputRef.current.value = '';
    }
  };

  // Save new custom document
  const handleSaveNewDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocTitle.trim() || isSavingNewDocument) return;
    if (!activeChecklist) return;

    const newId = `doc_${addDocCategory.toLowerCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    let attachedDraft: DocumentAttachedFile | undefined = undefined;
    if (addDocCategory === 'PROGETTO' && (newDocDraftFileName.trim() || newDocDraftFile)) {
      const finalDraftName = newDocDraftFileName.trim() || newDocDraftFile?.name || 'Bozza_Format.docx';
      if (newDocDraftFile) {
        // Un file scelto per davvero va salvato su Storage (mai un blob: locale, perso dopo un
        // ricaricamento). Senza un file scelto, resta un'etichetta senza contenuto: comportamento
        // preesistente, invariato, per segnalare "la bozza esiste ma non è ancora allegata".
        setIsSavingNewDocument(true);
        setNewDocError(null);
        try {
          const stored = await uploadChecklistFile(activeChecklist.id, newId, newDocDraftFile, 'Consulente');
          attachedDraft = { ...stored, name: finalDraftName };
        } catch (err: any) {
          setNewDocError(`Caricamento della bozza non riuscito: ${err?.message || 'riprova.'}${err?.code ? ` (${err.code})` : ''}`);
          setIsSavingNewDocument(false);
          return;
        }
        setIsSavingNewDocument(false);
      } else {
        attachedDraft = {
          name: finalDraftName,
          size: newDocDraftFileSize || 1024 * 120,
          type: newDocDraftFileType || (finalDraftName.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf'),
          uploadedAt: new Date().toISOString(),
          uploadedBy: 'Consulente',
        };
      }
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
    handleUpdateActiveItems(updated, { action: 'Nuovo documento aggiunto', itemTitle: newItem.title });
    setIsAddDocModalOpen(false);
    setSuccessMessage(`Nuovo documento "${newItem.title}" aggiunto alla check-list.`);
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

  // Apre il file: da Storage (url) o incorporato (dataUrl). Senza contenuto non si scarica nulla:
  // mai un file sostitutivo.
  const handleDownloadFile = (file: DocumentAttachedFile, title: string) => {
    if (isLostFile(file)) {
      alert(`Il file "${file.name}" di "${title}" non è mai stato salvato (caricato prima che Agevoly salvasse i file su Storage): va caricato di nuovo.`);
      return;
    }
    if (file.externalId) {
      if (!activeChecklist) return;
      openExternalChecklistFile(file, activeChecklist.id).catch(err => alert(err?.message || 'Impossibile aprire il file.'));
    } else if (file.url) {
      window.open(file.url, '_blank', 'noopener,noreferrer');
    } else if (file.dataUrl) {
      const a = document.createElement('a');
      a.href = file.dataUrl;
      a.download = file.name;
      a.click();
    }
  };

  // If user is client, or consultant toggled preview mode, render dedicated client view
  if (isClientUser || isClientPreviewMode) {
    return (
      <ClientChecklistView
        currentUser={currentUser}
        checklists={checklists}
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
        onRetryLoad={isClientUser ? async () => {
          await syncClientChecklistAccess();
          setClientReloadNonce(n => n + 1);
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
                Check-list documentale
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
              title="Visualizza e seleziona le check-list del consulente/collaboratore"
            >
              <FolderKanban className={`w-4 h-4 ${isOverviewDropdownOpen ? 'text-white' : 'text-[#3C6E47]'}`} />
              <span>Elenco Check-list</span>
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
                      <h4 className="text-xs font-serif font-bold text-white">Elenco Check-list</h4>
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
                        placeholder="Cerca cliente, check-list o P.IVA..."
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
                          <p className="font-semibold text-slate-600">Nessuna check-list registrata</p>
                          <p className="text-[11px] text-slate-400 mt-1">Crea una nuova check-list inserendo la P.IVA/CF del cliente.</p>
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
                                  <span>Aperta</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-2.5 h-2.5 text-slate-600" />
                                  <span>Chiusa</span>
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

        {Object.keys(saveErrors).length > 0 && (
          <div className="mt-3 p-3 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              <strong>Salvataggio sul cloud non riuscito</strong> per: {Object.values(saveErrors).join(', ')}.
              Finché non va a buon fine il cliente non potrà vedere il fascicolo né i suoi aggiornamenti: controlla la
              connessione e salva di nuovo (ad esempio da «Impostazioni» del fascicolo).
            </span>
          </div>
        )}

        {/* Box Impresa Trovata con Elenco Check-list Documentali */}
        {detectedCompany && (
          <div className="mt-4 p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-4">
            {/* Anagrafica Impresa e Pulsante Aggiungi a Portfolio */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-slate-200/80">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-100 text-amber-700 rounded-lg mt-0.5 shrink-0">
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
                  <Layers className="w-4 h-4 text-amber-700" />
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Elenco Check-list Documentali
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.2 rounded-full bg-slate-200 text-slate-700">
                    {checklists.length} {checklists.length === 1 ? 'fascicolo' : 'fascicoli'}
                  </span>
                </div>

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
                      : 'bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white cursor-pointer'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuova Check-list (250 crediti)</span>
                </button>
              </div>

              {/* Tabella / Lista delle Check-list con Nome, Stato, Progetto, Data Creazione, Data Chiusura, Clienti */}
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100/80 text-slate-600 font-semibold border-b border-slate-200">
                      <th className="py-2.5 px-3">Nome Check-list</th>
                      <th className="py-2.5 px-3">Nome del Progetto</th>
                      <th className="py-2.5 px-3">E-mail abilitate</th>
                      <th className="py-2.5 px-3">Collaboratori</th>
                      <th className="py-2.5 px-3 text-center">Stato</th>
                      <th className="py-2.5 px-3">Data Creazione</th>
                      <th className="py-2.5 px-3">Data Chiusura</th>
                      <th className="py-2.5 px-3 text-center">Avanzamento</th>
                      <th className="py-2.5 px-3 text-right">Azioni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {checklists.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-400">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <Layers className="w-8 h-8 text-slate-300 stroke-[1.5]" />
                            <p className="text-xs font-semibold text-slate-600">Nessuna check-list documentale presente per questa azienda</p>
                            <p className="text-[11px] text-slate-400">Clicca sul pulsante &quot;+ Nuova Check-list (250 crediti)&quot; per creare il primo fascicolo</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      checklists.map((chk) => {
                      const isSelected = chk.id === selectedChecklistId;
                      const chkVerified = chk.items.filter(i => i.status === 'verificato').length;
                      const chkApplicable = chk.items.filter(i => i.status !== 'non_applicabile').length;
                      const chkPct = chkApplicable > 0 ? Math.round((chkVerified / chkApplicable) * 100) : 100;
                      const clientCount = (chk.clientEmails || []).length;

                      return (
                        <tr
                          key={chk.id}
                          onClick={() => setSelectedChecklistId(chk.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-amber-50/70 hover:bg-amber-50'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          {/* Nome Check-list */}
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              {isSelected ? (
                                <FolderOpen className="w-4 h-4 text-amber-600 shrink-0" />
                              ) : (
                                <FolderCheck className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                  <span className="truncate">{chk.name}</span>
                                  {isSelected && (
                                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded shrink-0">
                                      Selezionata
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
                              </div>
                            ) : (
                              <span className="text-slate-400 text-[11px] italic">Nessun invito</span>
                            )}
                          </td>

                          {/* Collaboratori Assegnati */}
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            {(() => {
                              const assignedIds = chk.assignedCollaboratorIds || [];
                              const assignedCollabs = users.filter(u => assignedIds.includes(u.id));
                              const isCollabUser = currentUser.role === 'collaboratore';
                              const isAssignedToMe = isCollabUser && (assignedIds.includes(currentUser.id) || (currentUser.assignedChecklistIds || []).includes(chk.id));
                              const canManage = currentUser.role === 'consulente' || currentUser.role === 'admin';

                              if (isCollabUser && isAssignedToMe) {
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
                                        title="Gestisci collaboratori assegnati"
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
                                    title="Assegna fascicolo a uno o più collaboratori"
                                  >
                                    <Users className="w-3 h-3" />
                                    <span>Assegna</span>
                                  </button>
                                );
                              }

                              return <span className="text-slate-400 text-[11px] italic">—</span>;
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
                              title={chk.status === 'aperta' ? 'Clicca per segnare come Chiusa' : 'Clicca per Riaprire'}
                            >
                              {chk.status === 'aperta' ? (
                                <>
                                  <Unlock className="w-3 h-3 text-emerald-600" />
                                  <span>Aperta</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3 h-3 text-slate-500" />
                                  <span>Chiusa</span>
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
                                title={!canEditChecklistSettings ? undefined : "Modifica check-list & Gestione Email Clienti"}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canEditChecklistSettings}
                                onClick={(e) => {
                                  if (!canEditChecklistSettings) return;
                                  handleDeleteChecklist(chk.id, chk.name, e);
                                }}
                                className={`p-1 rounded transition ${
                                  !canEditChecklistSettings
                                    ? 'text-slate-300 cursor-not-allowed opacity-50'
                                    : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer'
                                }`}
                                title={!canEditChecklistSettings ? undefined : "Elimina check-list"}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Checklist Items Section */}
      {!activeChecklist ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">
            {!detectedCompany && !matchedPortfolioCompany
              ? 'Nessuna Impresa Selezionata'
              : 'Nessuna Check-list Presente'}
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {!detectedCompany && !matchedPortfolioCompany
              ? 'Inserisci il Codice Fiscale o la Partita IVA dell\'impresa nel campo sopra per visualizzare o gestire i fascicoli, oppure consulta l\'"Elenco Check-list".'
              : 'Non è presente alcuna check-list documentale per questa azienda. Crea un nuovo fascicolo per iniziare a richiedere, raccogliere e verificare i documenti.'}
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
                    : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Crea Nuova Check-list</span>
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
                <FileCheck className="w-4 h-4 text-amber-600" />
                <span>Fascicolo Documentale: {activeChecklist?.name || 'Check-list Documenti'}</span>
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
              {activeChecklist?.clientEmails && activeChecklist.clientEmails.length > 0 && (
                <span>E-mail abilitate: <strong className="text-blue-700">{activeChecklist.clientEmails.join(', ')}</strong></span>
              )}
            </p>

            {/* Collaboratori assegnati al fascicolo attivo */}
            <div className="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-slate-100">
              <span className="text-xs text-slate-600 font-medium flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>Collaboratori assegnati:</span>
              </span>
              {(() => {
                const assignedIds = activeChecklist?.assignedCollaboratorIds || [];
                const assignedCollabs = users.filter(u => assignedIds.includes(u.id));
                const canManage = currentUser.role === 'consulente' || currentUser.role === 'admin';

                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {assignedCollabs.length === 0 ? (
                      <span className="text-xs text-slate-400 italic">Nessun collaboratore assegnato</span>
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
            {canEditChecklistSettings && activeChecklist && (
              <button
                type="button"
                onClick={() => handleSaveCurrentChecklistAsTemplate(activeChecklist)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs"
                title="Salva questo set documentale con relative bozze e impostazioni come modello riutilizzabile"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-indigo-600" />
                <span>Salva come modello</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsClientPreviewMode(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs"
              title="Visualizza l'interfaccia esattamente come la vede il cliente"
            >
              <Eye className="w-3.5 h-3.5 text-amber-700" />
              <span>Anteprima portale cliente</span>
            </button>

            {canViewChecklistActivityLog && activeChecklist && (
              <button
                type="button"
                onClick={() => setIsActivityLogModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer shadow-2xs"
                title="Chi ha fatto cosa e quando su questo fascicolo"
              >
                <History className="w-3.5 h-3.5 text-slate-600" />
                <span>Log Attività</span>
              </button>
            )}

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
                      ? 'bg-amber-600 text-white'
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
                className="w-full pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-lg outline-hidden focus:ring-1.5 focus:ring-amber-500"
              />
            </div>

            <select
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value)}
              className="text-xs px-2.5 py-1 border border-slate-300 rounded-lg bg-white outline-hidden focus:ring-1.5 focus:ring-amber-500"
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
        <div className="p-3 bg-amber-50/70 border border-amber-200/70 rounded-xl text-xs text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-amber-700 shrink-0" />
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
                      <Plus className={`w-3.5 h-3.5 ${!canManageChecklistDocuments ? 'text-slate-400' : 'text-amber-600'}`} />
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
                          : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer'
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
                                {/* 1. LINK BOZZA / FORMAT (Solo per documenti di progetto) */}
                                {!isSocietario && (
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
                                    </div>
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
                                      </div>
                                    ) : (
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
                                placeholder="Note / Riferimenti consulente (es. scadenza, protocollo...)"
                                className="w-full sm:max-w-md text-[11px] px-2.5 py-1 border border-slate-200 rounded-md bg-white focus:ring-1 focus:ring-amber-500 outline-hidden"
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
                              title={!canManageChecklistDocuments ? undefined : "Rimuovi questo documento dalla check-list corrente"}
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
                className="mt-2 text-xs text-amber-600 font-bold hover:underline cursor-pointer"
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
                <span className="p-1.5 bg-amber-100 text-amber-800 rounded-lg">
                  <ClipboardCheck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {editingChecklistId ? 'Modifica Check-list Documentale' : 'Nuova Check-list Documentale'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCancelChecklistModal('Ripristino crediti: chiusura modal nuova check-list')}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form scrollabile compatto */}
            <form onSubmit={handleSaveModalChecklist} className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {/* Selezione Modello di Check-list (solo in fase di creazione nuova check-list) */}
              {!editingChecklistId && (
                <div className="p-3 bg-gradient-to-r from-amber-50 to-amber-100/50 border border-amber-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-amber-950 flex items-center gap-1.5 text-xs">
                      <Bookmark className="w-3.5 h-3.5 text-amber-600" />
                      <span>Modello di Check-list di partenza</span>
                    </label>
                    {customTemplates.length > 0 && (
                      <span className="text-[10px] font-semibold text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded-full">
                        {customTemplates.length} {customTemplates.length === 1 ? 'modello salvato' : 'modelli salvati'}
                      </span>
                    )}
                  </div>

                  <select
                    value={selectedTemplateId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedTemplateId(val);
                      if (val !== 'default') {
                        const tpl = customTemplates.find(t => t.id === val);
                        if (tpl) {
                          setModalProjectName(tpl.projectName);
                          if (['Domanda', 'Erogazione Intermedia', 'Erogazione Finale'].includes(tpl.projectPhase)) {
                            setModalPhaseOption(tpl.projectPhase as any);
                            setModalCustomPhase('');
                          } else {
                            setModalPhaseOption('Altro');
                            setModalCustomPhase(tpl.projectPhase);
                          }
                          const effPhase = tpl.projectPhase;
                          setModalChecklistName(generateChecklistName(tpl.projectName, modalCreatedAt || getTodayFormattedIt(), effPhase));
                        }
                      }
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-slate-800 outline-hidden focus:ring-2 focus:ring-amber-500 shadow-2xs cursor-pointer"
                  >
                    <option value="default">
                      📋 Modello Base Predefinito (5 documenti societari standard)
                    </option>
                    {customTemplates.map(tpl => {
                      const draftCount = tpl.items.filter(i => i.draftFile).length;
                      return (
                        <option key={tpl.id} value={tpl.id}>
                          ⭐ {tpl.name} — {tpl.items.length} documenti{draftCount > 0 ? ` (${draftCount} bozze fac-simile)` : ''}
                        </option>
                      );
                    })}
                  </select>

                  {selectedTemplateId !== 'default' && (() => {
                    const activeTpl = customTemplates.find(t => t.id === selectedTemplateId);
                    if (!activeTpl) return null;
                    const draftCount = activeTpl.items.filter(i => i.draftFile).length;
                    const projectDocsCount = activeTpl.items.filter(i => i.category === 'PROGETTO').length;
                    const corporateDocsCount = activeTpl.items.filter(i => i.category === 'SOCIETARI').length;
                    return (
                      <div className="bg-white/95 p-2.5 rounded-lg border border-amber-200 text-[11px] text-slate-700 space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-amber-950">
                          <span>Modello selezionato: <strong>{activeTpl.name}</strong></span>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteCustomTemplate(activeTpl.id, e)}
                            className="text-[10px] text-rose-500 hover:text-rose-700 hover:underline cursor-pointer flex items-center gap-0.5"
                            title="Elimina questo modello"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Elimina modello</span>
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="bg-blue-50 text-blue-800 px-1.5 py-0.5 rounded border border-blue-200 font-medium">
                            {corporateDocsCount} societari
                          </span>
                          <span className="bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded border border-emerald-200 font-medium">
                            {projectDocsCount} specifici progetto
                          </span>
                          {draftCount > 0 && (
                            <span className="bg-purple-50 text-purple-800 px-1.5 py-0.5 rounded border border-purple-200 font-medium flex items-center gap-1">
                              <Sparkles className="w-2.5 h-2.5 text-purple-600" />
                              {draftCount} bozze fac-simile incluse
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 italic">
                          La nuova check-list manterrà lo stesso set documentale e le bozze. Nessun file caricato verrà copiato, eccetto i documenti societari già archiviati per l'azienda corrente.
                        </p>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Box Informativo Precaricamento Documenti Societari Aziendali */}
              {!editingChecklistId && (
                <div className="p-2.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[11px] text-blue-950">
                      Documenti societari & anagrafici connessi all'azienda
                    </p>
                    <p className="text-[10px] text-blue-800/90 leading-relaxed">
                      I documenti societari già caricati per questa impresa nelle check-list precedenti vengono automaticamente precaricati nel nuovo fascicolo in stato <strong className="font-bold underline">"Da Verificare"</strong>.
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
                  {editingChecklistId && (
                    <span className="text-[10px] font-medium text-slate-500 flex items-center gap-1 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                      <Lock className="w-3 h-3 text-slate-400" /> Non modificabile
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingChecklistId)}
                  readOnly={Boolean(editingChecklistId)}
                  value={modalProjectName}
                  onChange={(e) => {
                    if (editingChecklistId) return;
                    const val = e.target.value;
                    setModalProjectName(val);
                    const effPhase = modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption;
                    setModalChecklistName(generateChecklistName(val, modalCreatedAt, effPhase));
                  }}
                  placeholder="Es. Bando SIMEST 2026, Transizione 5.0, MCC..."
                  className={`w-full px-3 py-1.5 border rounded-lg text-xs outline-hidden ${
                    editingChecklistId
                      ? 'bg-slate-100 text-slate-600 border-slate-200 cursor-not-allowed select-none'
                      : 'border-slate-300 focus:ring-2 focus:ring-amber-500'
                  }`}
                />
              </div>

              {/* Fase del progetto - Pill compatti */}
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
                              : 'bg-amber-50 border-amber-500 text-amber-950 font-bold ring-1 ring-amber-400/50 cursor-pointer'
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
                          : 'bg-white border-amber-300 focus:ring-2 focus:ring-amber-500'
                      }`}
                      autoFocus={!editingChecklistId}
                    />
                  </div>
                )}
              </div>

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
                  value={generateChecklistName(modalProjectName, modalCreatedAt, modalPhaseOption === 'Altro' ? modalCustomPhase : modalPhaseOption)}
                  className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-mono font-semibold text-slate-800 select-all cursor-default"
                />
              </div>

              {/* Indirizzi Email Clienti (Creazione automatica account & password temporanea) */}
              <div className="p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-amber-900 text-xs">
                    <UserPlus className="w-3.5 h-3.5 text-amber-700" />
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
                  className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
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
                              ? 'bg-amber-100/80 border-amber-300 text-amber-900 font-semibold'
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
              </div>

              {/* Riga a 3 colonne compatta: Stato Fascicolo + Data Creazione + Data Chiusura */}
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
                      <span>Aperta</span>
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
                      <span>Chiusa</span>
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
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-amber-500"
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
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
              </div>

              {/* Assegnazione Collaboratori (per Consulente & Admin) */}
              {(currentUser.role === 'consulente' || currentUser.role === 'admin') && availableCollaborators.length > 0 && (
                <div className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-950 text-xs">
                      <Users className="w-3.5 h-3.5 text-indigo-700" />
                      <span>Assegna Fascicolo ai Collaboratori</span>
                    </div>
                    <span className="text-[10px] font-semibold text-indigo-700 bg-white border border-indigo-200 px-1.5 py-0.2 rounded-full">
                      {modalAssignedCollaboratorIds.length} selezionati
                    </span>
                  </div>
                  <p className="text-[11px] text-indigo-900/80">
                    I collaboratori selezionati avranno accesso diretto a questo fascicolo documentale e potranno gestirne i documenti.
                  </p>
                  <div className="max-h-32 overflow-y-auto space-y-1 bg-white p-2 rounded-lg border border-indigo-100">
                    {availableCollaborators.map(collab => {
                      const isChecked = modalAssignedCollaboratorIds.includes(collab.id);
                      return (
                        <label
                          key={collab.id}
                          className="flex items-center justify-between p-1.5 hover:bg-slate-50 rounded cursor-pointer text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setModalAssignedCollaboratorIds(prev =>
                                  isChecked ? prev.filter(id => id !== collab.id) : [...prev, collab.id]
                                );
                              }}
                              className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                            />
                            <div>
                              <span className="font-semibold text-slate-800">{collab.name}</span>
                              <span className="text-[11px] text-slate-500 block">{collab.email}</span>
                            </div>
                          </div>
                          {isChecked && (
                            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded">
                              Assegnato
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer compatto */}
              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
                {editingChecklistId && canEditChecklistSettings ? (
                  <button
                    type="button"
                    id="btn-save-checklist-as-template"
                    onClick={() => handleSaveCurrentChecklistAsTemplate()}
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 text-indigo-900 border border-indigo-200 hover:border-indigo-300 font-semibold rounded-lg shadow-2xs transition cursor-pointer text-xs flex items-center gap-1.5"
                    title="Salva questo set documentale con relative bozze e impostazioni come modello riutilizzabile"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Salva check-list come modello</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCancelChecklistModal('Ripristino crediti: creazione nuova check-list annullata')}
                    className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 font-semibold rounded-lg cursor-pointer text-xs"
                  >
                    Annulla
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingChecklist}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-semibold rounded-lg shadow-xs transition cursor-pointer text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSavingChecklist ? 'Salvataggio...' : (editingChecklistId ? 'Salva Modifiche' : 'Crea Check-list')}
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
                  <h3 className="font-bold text-sm">Assegna Fascicolo a Collaboratori</h3>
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

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-slate-700">
                    Seleziona Collaboratori ({selectedCollabIdsForAssignment.length} selezionati)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const filteredIds = availableCollaborators
                          .filter(c => c.name.toLowerCase().includes(assignCollabSearch.toLowerCase()) || c.email.toLowerCase().includes(assignCollabSearch.toLowerCase()))
                          .map(c => c.id);
                        setSelectedCollabIdsForAssignment(Array.from(new Set([...selectedCollabIdsForAssignment, ...filteredIds])));
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                    >
                      Seleziona visibili
                    </button>
                    <span className="text-slate-300">•</span>
                    <button
                      type="button"
                      onClick={() => setSelectedCollabIdsForAssignment([])}
                      className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Deseleziona tutti
                    </button>
                  </div>
                </div>

                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={assignCollabSearch}
                    onChange={(e) => setAssignCollabSearch(e.target.value)}
                    placeholder="Cerca per nome o email collaboratore..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                  {availableCollaborators.length === 0 ? (
                    <div className="p-6 text-center text-slate-400 text-xs">
                      Nessun collaboratore trovato nel tuo team.
                    </div>
                  ) : (
                    availableCollaborators
                      .filter(c => 
                        c.name.toLowerCase().includes(assignCollabSearch.toLowerCase()) || 
                        c.email.toLowerCase().includes(assignCollabSearch.toLowerCase())
                      )
                      .map(collab => {
                        const isAssigned = selectedCollabIdsForAssignment.includes(collab.id);
                        return (
                          <label
                            key={collab.id}
                            className={`flex items-center justify-between p-3 transition cursor-pointer hover:bg-slate-50 ${
                              isAssigned ? 'bg-indigo-50/40' : ''
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                checked={isAssigned}
                                onChange={() => {
                                  setSelectedCollabIdsForAssignment(prev =>
                                    isAssigned ? prev.filter(id => id !== collab.id) : [...prev, collab.id]
                                  );
                                }}
                                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                              />
                              <div>
                                <span className="font-semibold text-slate-900 text-xs block">{collab.name}</span>
                                <span className="text-[11px] text-slate-500 block">{collab.email}</span>
                              </div>
                            </div>
                            {isAssigned && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                <UserCheck className="w-3 h-3 text-emerald-600" />
                                Assegnato
                              </span>
                            )}
                          </label>
                        );
                      })
                  )}
                </div>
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
                <span className="p-2 bg-amber-100 text-amber-800 rounded-xl">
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
                  <Briefcase className="w-3.5 h-3.5 text-amber-600" />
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
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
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
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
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
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Options: Obbligatorio & Da Firmare */}
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newDocRequired}
                    onChange={(e) => setNewDocRequired(e.target.checked)}
                    className="w-4 h-4 text-amber-600 rounded focus:ring-amber-500 cursor-pointer"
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
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-amber-500"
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
                            {newDocDraftFileSize ? formatFileSize(newDocDraftFileSize) : 'File allegato'} {newDocDraftFile ? '• Verrà caricato al salvataggio' : ''}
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

              {newDocError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>{newDocError}</span>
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
                  disabled={!newDocTitle.trim() || isSavingNewDocument}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-50 text-white font-semibold rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1"
                >
                  {isSavingNewDocument ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>{isSavingNewDocument ? 'Caricamento…' : 'Aggiungi Documento'}</span>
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
          checklistName={activeChecklist?.name || 'Check-list'}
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
      {isCredentialsModalOpen && (
        <ChecklistCredentialsModal
          isOpen={isCredentialsModalOpen}
          onClose={() => setIsCredentialsModalOpen(false)}
          newUsers={createdUsersForModal}
          checklistName={credentialsModalContext?.checklistName || activeChecklist?.name || 'Check-list'}
          projectName={credentialsModalContext?.projectName || activeChecklist?.projectName || 'Bando'}
          companyName={credentialsModalContext?.companyName || detectedCompany?.companyName || matchedPortfolioCompany?.companyName || 'Impresa'}
          consultantName={currentUser?.name || 'Studio Agevoly'}
          onUpdateUser={onUpdateUser}
        />
      )}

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
              Impossibile aprire una nuova check-list per un'azienda non presente in portfolio.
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
              Sei sicuro di voler rimuovere il documento <strong className="text-slate-900">"{deleteItemModalState.docTitle}"</strong> da questa check-list?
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
              Elimina Fascicolo Check-list
            </h3>
            
            <p className="text-xs text-slate-600 text-center mb-4">
              Sei sicuro di voler eliminare la check-list <strong className="text-slate-900">"{deleteChecklistModalState.chkName}"</strong>? L'operazione non può essere annullata.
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
                <span>Elimina Check-list</span>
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
                La check list non ancora completa, chiudere comunque il fascicolo?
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

      {/* MODALE CONFERMA SOSTITUZIONE MODELLO CHECK-LIST */}
      {replaceTemplateModalState && replaceTemplateModalState.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-amber-100 text-amber-800 rounded-xl shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  Modello già esistente: Sostituire il modello?
                </h3>
                <p className="text-xs text-slate-600">
                  Esiste già un modello salvato con il nome{' '}
                  <strong className="text-slate-900">"{replaceTemplateModalState.existingTemplate.name}"</strong>{' '}
                  (Bando / Progetto: <em>{replaceTemplateModalState.existingTemplate.projectName}</em>, Fase: <em>{replaceTemplateModalState.existingTemplate.projectPhase}</em>).
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Versione salvata attuale:</span>
                <span className="font-semibold text-slate-800">
                  {replaceTemplateModalState.existingTemplate.items.length} documenti
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Nuova versione da salvare:</span>
                <span className="font-semibold text-amber-800">
                  {replaceTemplateModalState.newTemplateData.items.length} documenti
                  {replaceTemplateModalState.newTemplateData.items.filter(i => i.draftFile).length > 0
                    ? ` (${replaceTemplateModalState.newTemplateData.items.filter(i => i.draftFile).length} bozze fac-simile)`
                    : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200 italic">
                Sostituendo il modello, le future check-list create a partire da questo modello utilizzeranno il nuovo set di documenti, bozze e impostazioni.
              </p>
            </div>

            <p className="text-xs text-slate-600 font-medium">
              Vuoi sostituire il modello esistente con la configurazione corrente?
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                id="btn-cancel-replace-template"
                onClick={() => setReplaceTemplateModalState(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                id="btn-confirm-replace-template"
                onClick={handleConfirmReplaceTemplate}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-xs font-semibold rounded-lg shadow-xs transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Sostituisci Modello</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log Attività del fascicolo (solo consulente/admin) */}
      {isActivityLogModalOpen && activeChecklist && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setIsActivityLogModalOpen(false)}>
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <History className="w-4.5 h-4.5 text-slate-600" />
                <h3 className="text-sm font-bold text-slate-900">Log Attività — {activeChecklist.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsActivityLogModalOpen(false)}
                className="p-1.5 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-2">
              {(activeChecklist.activityLog || []).length === 0 ? (
                <p className="text-xs text-slate-400 italic text-center py-8">Nessuna azione registrata finora su questo fascicolo.</p>
              ) : (
                (activeChecklist.activityLog || []).map(entry => {
                  const roleLabel = entry.userRole === 'admin' ? 'Admin'
                    : entry.userRole === 'consulente' ? 'Consulente'
                    : entry.userRole === 'collaboratore' ? 'Collaboratore'
                    : 'Cliente';
                  const d = new Date(entry.timestamp);
                  const dateLabel = isNaN(d.getTime()) ? entry.timestamp : d.toLocaleString('it-IT', {
                    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                  });
                  return (
                    <div key={entry.id} className="flex items-start gap-3 p-2.5 rounded-lg border border-slate-100 bg-slate-50/60">
                      <Clock className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono text-slate-500">{dateLabel}</span>
                          <span className="text-slate-300">•</span>
                          <span className="font-semibold text-slate-800">{entry.userName}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 bg-slate-200 text-slate-600 rounded-full">{roleLabel}</span>
                        </div>
                        <p className="text-xs text-slate-700 mt-0.5">
                          {entry.action}
                          {entry.itemTitle && <span className="text-slate-500"> — {entry.itemTitle}</span>}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
