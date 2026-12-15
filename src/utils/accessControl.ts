import { ManagedCompany, AppUser, EnterpriseEntity, CollaboratorPermissions, CompanyDocumentChecklist } from '../types';

export const SAMPLE_COMPANY_IDS: string[] = [];

/**
 * Ordina le aziende mettendo per prime quelle dell'utente (che le ha aggiunte o ne è titolare), poi
 * quelle condivise con lui, poi le altre. Ogni utente ha il proprio documento per una stessa P.IVA
 * (id diversi), ma l'amministratore li vede tutti: i moduli cercano l'azienda per P.IVA prendendo la
 * prima trovata, quindi senza questo ordine l'admin lavorerebbe sul documento di un consulente
 * (blocchi e simulazioni compresi) invece che sul proprio. L'ordinamento è stabile.
 */
export function sortCompaniesForUser(list: ManagedCompany[], user: AppUser | null | undefined): ManagedCompany[] {
  if (!user || list.length < 2) return list;
  const userId = (user.id || '').trim();
  const userEmail = (user.email || '').toLowerCase().trim();
  const rank = (c: ManagedCompany): number => {
    if (userId && ((c.ownerId || '').trim() === userId || (c.addedByUserId || '').trim() === userId || (c.consultantId || '').trim() === userId)) return 0;
    if (userEmail && (c.ownerEmail || '').toLowerCase().trim() === userEmail) return 0;
    if (userId && Array.isArray(c.sharedWithCollaboratorIds) && c.sharedWithCollaboratorIds.includes(userId)) return 1;
    return 2;
  };
  return [...list].sort((a, b) => rank(a) - rank(b));
}

/**
 * Centrally determines if a company is accessible to the given user based on roles,
 * direct ownership, consultant hierarchy, collaborator sharing, or client assignments.
 */
export function isCompanyAccessibleToUser(
  company: ManagedCompany,
  currentUser: AppUser | null,
  allUsers: AppUser[] = []
): boolean {
  if (!currentUser) return false;
  if (currentUser.role === 'admin') return true;

  const userEmail = (currentUser.email || '').toLowerCase().trim();
  const userId = (currentUser.id || '').trim();

  // If both userId and userEmail are missing, strictly deny access
  if (!userId && !userEmail) return false;

  // Consulente: can access own portfolio companies,
  // and companies created/owned by their direct collaborators
  if (currentUser.role === 'consulente') {
    const compOwnerEmail = (company.ownerEmail || '').toLowerCase().trim();
    const compOwnerId = (company.ownerId || '').trim();
    const compAddedByRole = (company.addedByUserRole || '').toLowerCase().trim();
    const compAddedById = (company.addedByUserId || '').trim();
    const compConsultantId = (company.consultantId || '').trim();

    // CRITICAL SECURITY BARRIER: Admin-owned companies can NEVER leak into a consultant's portfolio
    const isAdminCompany = 
      compAddedByRole === 'admin' ||
      compOwnerId === 'user_admin_gabriele' ||
      compOwnerId === 'dYKjSkFMIccnXaIxdynF2eR67Wi2' ||
      compAddedById === 'user_admin_gabriele' ||
      compAddedById === 'dYKjSkFMIccnXaIxdynF2eR67Wi2' ||
      (compOwnerEmail === 'c.gabriele@gmail.com' && (!compConsultantId || compConsultantId !== userId));

    if (isAdminCompany) {
      return false;
    }

    // 1. Direct ownership by userId or consultantId (both sides MUST be non-empty and matching)
    if (userId && compConsultantId && compConsultantId === userId) return true;
    if (userId && compOwnerId && compOwnerId === userId) return true;
    if (userId && compAddedById && compAddedById === userId) return true;
    if (userEmail && compOwnerEmail && compOwnerEmail === userEmail && compConsultantId === userId) return true;

    // 2. Direct collaborators of this consultant
    const myCollaboratorIds = allUsers
      .filter(u => u.role === 'collaboratore' && (
        (Boolean(u.parentConsultantId) && u.parentConsultantId === userId) || 
        (Boolean(u.createdByUserId) && u.createdByUserId === userId)
      ))
      .map(u => u.id)
      .filter(Boolean);

    if (myCollaboratorIds.length > 0) {
      if (company.ownerId && myCollaboratorIds.includes(company.ownerId)) return true;
      if (company.addedByUserId && myCollaboratorIds.includes(company.addedByUserId)) return true;
    }

    return false;
  }

  // Collaboratore: can ONLY access companies explicitly shared/assigned by their consultant,
  // or with assigned checklists. Collaborators do NOT automatically see unassigned sample companies.
  // NOTE: When a collaborator adds a company, it belongs to their parent consultant (or admin) and is
  // shared with the collaborator. If the consultant revokes sharing (and no checklists remain assigned),
  // the collaborator loses access, while the company remains in the consultant's portfolio.
  if (currentUser.role === 'collaboratore') {
    if (userId && Array.isArray(company.sharedWithCollaboratorIds) && company.sharedWithCollaboratorIds.includes(userId)) {
      return true;
    }
    const userAssignedChecklists = currentUser.assignedChecklistIds || [];
    const hasAssignedChecklist = (company.documentChecklists || []).some(chk => 
      (userId && Array.isArray(chk.assignedCollaboratorIds) && chk.assignedCollaboratorIds.includes(userId)) ||
      userAssignedChecklists.includes(chk.id)
    );
    if (hasAssignedChecklist) return true;

    // Direct creation by this collaborator (only if not revoked from sharing)
    if (userId && company.addedByUserId === userId && Array.isArray(company.sharedWithCollaboratorIds) && company.sharedWithCollaboratorIds.includes(userId)) {
      return true;
    }

    return false;
  }

  // Client: il documento azienda è accessibile SOLO se gli è stata rivolta una richiesta di
  // compilazione (Dimensione d'Impresa / Rating MCC / Check List DNSH) su questa azienda. Le
  // check-list del cliente non passano dal documento azienda: le riceve dalla collezione
  // `checklists`, una per una.
  if (currentUser.role === 'client') {
    return Boolean(userId) && (
      company.companySizeRequest?.clientUserId === userId ||
      company.mccRatingRequest?.clientUserId === userId ||
      Object.values(company.dnshAssessmentRequests || {}).some(req => req?.clientUserId === userId)
    );
  }

  return false;
}

/**
 * Centrally determines if a user has permission to delete a company from the portfolio.
 * Collaborators and Clients can NEVER delete companies (neither their accessible ones nor the consultant's).
 * Admins can delete any company.
 * Consultants can delete companies belonging to their studio/portfolio.
 */
export function canUserDeleteCompany(
  company: ManagedCompany | null | undefined,
  currentUser: AppUser | null | undefined,
  allUsers: AppUser[] = []
): boolean {
  if (!currentUser || !company) return false;

  // Collaborators can NEVER delete companies under any circumstances
  if (currentUser.role === 'collaboratore') return false;

  // Clients can NEVER delete companies
  if (currentUser.role === 'client') return false;

  // Admins can delete any company
  if (currentUser.role === 'admin') return true;

  // Consultants can delete ONLY companies that strictly belong to their studio/portfolio
  if (currentUser.role === 'consulente') {
    const userId = (currentUser.id || '').trim();
    if (!userId) return false;

    // A consultant cannot delete admin companies
    const compAddedByRole = (company.addedByUserRole || '').toLowerCase().trim();
    const compOwnerId = (company.ownerId || '').trim();
    const compAddedById = (company.addedByUserId || '').trim();
    if (
      compAddedByRole === 'admin' ||
      compOwnerId === 'user_admin_gabriele' ||
      compOwnerId === 'dYKjSkFMIccnXaIxdynF2eR67Wi2' ||
      compAddedById === 'user_admin_gabriele' ||
      compAddedById === 'dYKjSkFMIccnXaIxdynF2eR67Wi2'
    ) {
      return false;
    }

    if (company.ownerId && company.ownerId === userId) {
      return true;
    }
    if (company.consultantId && company.consultantId === userId) {
      return true;
    }
    if (company.addedByUserId && company.addedByUserId === userId) {
      return true;
    }
    // Also companies added by their direct collaborators for their studio
    const myCollaboratorIds = allUsers
      .filter(u => u.role === 'collaboratore' && (
        (Boolean(u.parentConsultantId) && u.parentConsultantId === userId) || 
        (Boolean(u.createdByUserId) && u.createdByUserId === userId)
      ))
      .map(u => u.id)
      .filter(Boolean);

    if (myCollaboratorIds.length > 0) {
      if (company.addedByUserId && myCollaboratorIds.includes(company.addedByUserId)) {
        return true;
      }
      if (company.ownerId && myCollaboratorIds.includes(company.ownerId)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks if a given VAT number belongs to an unauthorized company in the global database
 * (i.e. belongs to another consultant/user and has NOT been assigned or shared with currentUser).
 */
export function isVatBelongingToUnauthorizedCompany(
  vatNumber: string | undefined | null,
  allCompanies: ManagedCompany[],
  accessibleCompanies: ManagedCompany[]
): boolean {
  if (!vatNumber) return false;
  const cleanVat = vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  if (!cleanVat || cleanVat.length < 8) return false;

  const isAccessible = accessibleCompanies.some(c => {
    const cVat = (c.vatNumber || c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    return cVat === cleanVat;
  });
  if (isAccessible) return false;

  const existsInSystem = allCompanies.some(c => {
    const cVat = (c.vatNumber || c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    return cVat === cleanVat;
  });

  return existsInSystem;
}

/**
 * Resolves the parent consultant (or admin) managing a given user, if any,
 * by walking parentConsultantId / createdByUserId once.
 */
function resolveManagingConsultantId(userId: string | undefined, allUsers: AppUser[]): string | undefined {
  if (!userId) return undefined;
  const u = allUsers.find(x => x.id === userId);
  if (!u || u.role !== 'collaboratore') return undefined;
  return u.parentConsultantId || u.createdByUserId || undefined;
}

/**
 * Computes the full list of user IDs authorized to read a company document.
 * Mirrors isCompanyAccessibleToUser, but produces the forward ACL list persisted
 * on the document (Firestore rules + queries filter on this field for data isolation).
 */
export function computeCompanyVisibleUserIds(
  company: Partial<ManagedCompany>,
  allUsers: AppUser[] = []
): string[] {
  const ids = new Set<string>();
  if (company.ownerId) ids.add(company.ownerId);
  if (company.consultantId) ids.add(company.consultantId);
  if (company.addedByUserId) ids.add(company.addedByUserId);
  (company.sharedWithCollaboratorIds || []).forEach(id => id && ids.add(id));
  const addedByManager = resolveManagingConsultantId(company.addedByUserId, allUsers);
  if (addedByManager) ids.add(addedByManager);

  (company.documentChecklists || []).forEach(chk => {
    (chk.assignedCollaboratorIds || []).forEach(id => id && ids.add(id));
  });

  // SEPARAZIONE DEI DATI DEL CLIENTE: il documento azienda contiene TUTTO (tutte le check-list
  // anche di altri referenti, analisi del consulente, note, file). Un cliente vi entra SOLO se il
  // consulente gli ha rivolto una richiesta di compilazione (Dimensione d'Impresa / Rating MCC) su
  // questa azienda, perché quei moduli lavorano proprio sul documento azienda. L'invito a una
  // check-list NON dà accesso all'azienda: il cliente riceve solo le proprie check-list, che sono
  // documenti separati con una propria ACL (vedi computeChecklistVisibleUserIds).
  if (company.companySizeRequest?.clientUserId) ids.add(company.companySizeRequest.clientUserId);
  if (company.mccRatingRequest?.clientUserId) ids.add(company.mccRatingRequest.clientUserId);
  // Check List DNSH: più valutazioni per azienda, quindi più richieste possibili in parallelo —
  // ogni cliente con una richiesta attiva (qualunque stato, anche 'confirmed': accesso permanente
  // di sola lettura una volta delegato) su una qualsiasi valutazione entra nella stessa ACL.
  Object.values(company.dnshAssessmentRequests || {}).forEach(req => {
    if (req?.clientUserId) ids.add(req.clientUserId);
  });

  return Array.from(ids).filter(Boolean);
}

/**
 * Computes the full list of user IDs authorized to read a checklist document.
 */
export function computeChecklistVisibleUserIds(
  checklist: Partial<CompanyDocumentChecklist>,
  allUsers: AppUser[] = []
): string[] {
  const ids = new Set<string>();
  if (checklist.consultantId) ids.add(checklist.consultantId);
  if (checklist.createdByUserId) ids.add(checklist.createdByUserId);
  (checklist.assignedCollaboratorIds || []).forEach(id => id && ids.add(id));
  const creatorManager = resolveManagingConsultantId(checklist.createdByUserId, allUsers);
  if (creatorManager) ids.add(creatorManager);
  (checklist.clientEmails || []).forEach(email => {
    const cleanEmail = (email || '').toLowerCase().trim();
    const match = allUsers.find(u => (u.email || '').toLowerCase().trim() === cleanEmail);
    if (match) ids.add(match.id);
  });
  return Array.from(ids).filter(Boolean);
}

/**
 * Resolves the "studio" (consultant/admin account) a user's checklist templates belong to:
 * the user itself for a consultant/admin, the managing consultant for a collaborator.
 * Clients never own or read templates.
 */
export function resolveTemplateStudioOwnerId(user: AppUser | null | undefined): string | undefined {
  if (!user || user.role === 'client') return undefined;
  if (user.role === 'collaboratore') {
    return user.parentConsultantId || user.createdByUserId || undefined;
  }
  return user.id || undefined;
}

/**
 * Standard empty entity template to ensure clean input states
 */
export const EMPTY_ENTITY: EnterpriseEntity = {
  id: '',
  companyName: '',
  vatNumber: '',
  relationship: 'richiedente',
  isMainApplicant: true,
};

export interface CompanyOwnershipAssignment {
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  consultantId: string;
  sharedWithCollaboratorIds: string[];
  addedByUserId: string;
  addedByUserName: string;
  addedByUserRole: 'admin' | 'consulente' | 'collaboratore' | 'client';
  isAddedByCollaborator: boolean;
  managingOwnerLabel: string;
}

/**
 * Resolves the managing owner and sharing configuration when creating or saving a company.
 * When a collaborator adds a company, it is NOT added to their own portfolio, but to the
 * portfolio of their parent consultant (or admin), and automatically shared with the collaborator.
 * The consultant can subsequently revoke sharing while retaining the company in their portfolio.
 */
export function resolveOwnerForCompanyCreation(
  currentUser: AppUser | null,
  allUsers: AppUser[] = []
): CompanyOwnershipAssignment {
  if (!currentUser) {
    return {
      ownerId: '',
      ownerEmail: '',
      ownerName: '',
      consultantId: '',
      sharedWithCollaboratorIds: [],
      addedByUserId: '',
      addedByUserName: '',
      addedByUserRole: 'consulente',
      isAddedByCollaborator: false,
      managingOwnerLabel: '',
    };
  }

  // Collaboratore: company belongs to parent consultant (or admin) and is shared with this collaborator
  if (currentUser.role === 'collaboratore') {
    // 1. Direct parent consultant
    let parent = currentUser.parentConsultantId
      ? allUsers.find(u => u.id === currentUser.parentConsultantId)
      : null;

    // 2. Fallback to user who created this collaborator
    if (!parent && currentUser.createdByUserId) {
      parent = allUsers.find(u => u.id === currentUser.createdByUserId) || null;
    }

    // 3. Fallback strictly to Admin (NEVER a random consultant)
    if (!parent) {
      parent = allUsers.find(u => u.role === 'admin') || null;
    }

    const ownerId = parent?.id || currentUser.id;
    const ownerEmail = parent?.email || currentUser.email;
    const ownerName = parent?.name || currentUser.name;
    const consultantId = (parent && parent.role === 'consulente') ? parent.id : '';

    return {
      ownerId,
      ownerEmail,
      ownerName,
      consultantId,
      sharedWithCollaboratorIds: [currentUser.id],
      addedByUserId: currentUser.id,
      addedByUserName: currentUser.name,
      addedByUserRole: 'collaboratore',
      isAddedByCollaborator: true,
      managingOwnerLabel: ownerName,
    };
  }

  // Admin: company belongs strictly to the Administrator portfolio
  if (currentUser.role === 'admin') {
    return {
      ownerId: currentUser.id,
      ownerEmail: currentUser.email,
      ownerName: currentUser.name,
      consultantId: '', // Admin is not a consultant; consultantId is empty so no consultant can ever match it
      sharedWithCollaboratorIds: [],
      addedByUserId: currentUser.id,
      addedByUserName: currentUser.name,
      addedByUserRole: 'admin',
      isAddedByCollaborator: false,
      managingOwnerLabel: currentUser.name,
    };
  }

  // Consultant or other: company belongs strictly to this consultant
  return {
    ownerId: currentUser.id,
    ownerEmail: currentUser.email,
    ownerName: currentUser.name,
    consultantId: currentUser.id,
    sharedWithCollaboratorIds: [],
    addedByUserId: currentUser.id,
    addedByUserName: currentUser.name,
    addedByUserRole: currentUser.role,
    isAddedByCollaborator: false,
    managingOwnerLabel: currentUser.name,
  };
}

/**
 * Permessi predefiniti attribuiti ai collaboratori se non specificati diversamente
 */
export const DEFAULT_COLLABORATOR_PERMISSIONS: CollaboratorPermissions = {
  canAddCompanies: true,
  canManageDeMinimis: true,
  canManageMccRating: true,
  canRequestMccRatingFromClient: true,
  canManageCompanySize: true,
  canRequestCompanySizeFromClient: true,
  canCreateSimestSimulation: true,
  canEditSimestSimulation: true,
  canCreateDnshChecklist: true,
  canEditDnshChecklist: true,
  canRequestDnshFromClient: true,
  canCreateChecklists: true,
  canEditChecklistSettings: true,
  canManageChecklistDocuments: true,
  canVerifyChecklistDocuments: true,
};

/**
 * Metadati descrittivi per ciascun permesso del collaboratore per la UI di configurazione
 */
export interface CollaboratorPermissionMeta {
  key: keyof CollaboratorPermissions;
  title: string;
  description: string;
  restrictionNote: string;
  category: 'aziende' | 'calcoli' | 'simest' | 'dnsh' | 'checklists';
}

export const COLLABORATOR_PERMISSION_ITEMS: CollaboratorPermissionMeta[] = [
  {
    key: 'canAddCompanies',
    title: 'Aggiungere nuove aziende al portfolio',
    description: 'Consente al collaboratore di digitare nuovi Codici Fiscali o Partite IVA per inserire nuove aziende nel portfolio di studio.',
    restrictionNote: 'Se disabilitato, i campi CF / Partita IVA di ogni pagina sono disabilitati (il collaboratore potrà solo selezionare aziende già assegnate dal portfolio).',
    category: 'aziende',
  },
  {
    key: 'canManageDeMinimis',
    title: 'Avviare o aggiornare calcoli De Minimis',
    description: 'Consente di eseguire nuove verifiche del Registro Nazionale Aiuti (RNA) e aggiornare i calcoli del plafond De Minimis.',
    restrictionNote: 'Se disabilitato, il pulsante "Nuova valutazione" / "Aggiorna" nella pagina De Minimis e il controllo "Calcolo de Minimis" in SIMEST sono disabilitati.',
    category: 'calcoli',
  },
  {
    key: 'canManageMccRating',
    title: 'Avviare o aggiornare calcoli Rating MCC',
    description: 'Consente di inserire o modificare i bilanci CE/SP e calcolare la classe di Rating del Medio Credito Centrale.',
    restrictionNote: 'Se disabilitato, il pulsante "Nuova valutazione" / "Aggiorna" nella pagina Rating MCC e il controllo "Calcolo Rating MCC" in SIMEST sono disabilitati.',
    category: 'calcoli',
  },
  {
    key: 'canRequestMccRatingFromClient',
    title: 'Invitare i clienti a effettuare il calcolo Rating MCC',
    description: 'Consente di richiedere direttamente al cliente finale di compilare autonomamente il Calcolo Rating MCC della propria azienda.',
    restrictionNote: 'Se disabilitato, il pulsante "Richiedi Calcolo al Cliente" nel Rating MCC è disabilitato.',
    category: 'calcoli',
  },
  {
    key: 'canManageCompanySize',
    title: 'Avviare o aggiornare calcolo di Dimensione d\'Impresa',
    description: 'Consente di compilare direttamente i dati e calcolare la classificazione Micro/Piccola/Media/Grande Impresa secondo la Racc. 2003/361/CE.',
    restrictionNote: 'Se disabilitato, i pulsanti "Avvia Calcolo Dimensione" e "Aggiorna Calcolo Dimensione" sono disabilitati.',
    category: 'calcoli',
  },
  {
    key: 'canRequestCompanySizeFromClient',
    title: 'Invitare i clienti a effettuare il calcolo della Dimensione',
    description: 'Consente di richiedere direttamente al cliente finale di compilare autonomamente il Calcolo Dimensione d\'Impresa della propria azienda.',
    restrictionNote: 'Se disabilitato, il pulsante "Richiedi Calcolo al Cliente" è disabilitato.',
    category: 'calcoli',
  },
  {
    key: 'canCreateSimestSimulation',
    title: 'Avviare nuove Simulazioni SIMEST',
    description: 'Consente di avviare una nuova simulazione agevolativa sulle linee di intervento del Fondo SIMEST 394/81.',
    restrictionNote: 'Se disabilitato, il pulsante "Nuova Simulazione SIMEST" è sempre disabilitato.',
    category: 'simest',
  },
  {
    key: 'canEditSimestSimulation',
    title: 'Modificare Simulazioni SIMEST esistenti',
    description: 'Consente di aprire in modalità modifica e salvare variazioni ai parametri delle perizie SIMEST registrate.',
    restrictionNote: 'Se disabilitato, i pulsanti "Modifica" nelle card delle simulazioni SIMEST esistenti sono disabilitati (resta attiva la sola visualizzazione).',
    category: 'simest',
  },
  {
    key: 'canCreateDnshChecklist',
    title: 'Avviare Check List DNSH',
    description: 'Consente di avviare una nuova valutazione di ammissibilità DNSH (Do No Significant Harm) per un progetto dell\'azienda.',
    restrictionNote: 'Se disabilitato, il pulsante "Nuova Valutazione DNSH" è sempre disabilitato.',
    category: 'dnsh',
  },
  {
    key: 'canEditDnshChecklist',
    title: 'Modificare Check List DNSH esistenti',
    description: 'Consente di aprire in modalità modifica e salvare variazioni alle valutazioni DNSH già registrate.',
    restrictionNote: 'Se disabilitato, i pulsanti "Modifica" nelle card delle valutazioni DNSH esistenti sono disabilitati (resta attiva la sola visualizzazione).',
    category: 'dnsh',
  },
  {
    key: 'canRequestDnshFromClient',
    title: 'Invitare i clienti a operare su Check List DNSH',
    description: 'Consente di richiedere direttamente al cliente finale di compilare autonomamente la Check List DNSH di un progetto.',
    restrictionNote: 'Se disabilitato, il pulsante "Richiedi Valutazione al Cliente" nella Check List DNSH è disabilitato.',
    category: 'dnsh',
  },
  {
    key: 'canCreateChecklists',
    title: 'Creare Check-list documentali',
    description: 'Consente di creare nuovi fascicoli documentali per la raccolta e gestione documentale del cliente.',
    restrictionNote: 'Se disabilitato, il pulsante "Nuova Check List" è disabilitato.',
    category: 'checklists',
  },
  {
    key: 'canEditChecklistSettings',
    title: 'Modificare impostazioni delle Check-list documentali',
    description: 'Consente di accedere alla configurazione della checklist (nome, bando, note) e alla gestione delle e-mail autorizzate per i clienti.',
    restrictionNote: 'Se disabilitato, i link "Modifica checklist & Gestione Email clienti" sono disabilitati.',
    category: 'checklists',
  },
  {
    key: 'canManageChecklistDocuments',
    title: 'Aggiungere, modificare ed eliminare documenti dalle Check-list',
    description: 'Consente di inserire nuovi documenti richiesti, rimuoverli, variare il flag Obbligatorio/Facoltativo o abilitare/disabilitare la firma digitale .p7m.',
    restrictionNote: 'Se disabilitato, i pulsanti "Aggiungi documento", i pulsanti elimina, e i controlli obbligatorio/firma sono disabilitati.',
    category: 'checklists',
  },
  {
    key: 'canVerifyChecklistDocuments',
    title: 'Verificare i documenti delle Check-list',
    description: 'Consente di approvare definitivamente i documenti caricati dal cliente impostando lo stato verificato.',
    restrictionNote: 'Se disabilitato, i checkbox "Verifica" nei singoli documenti della check-list sono disabilitati.',
    category: 'checklists',
  },
];

// ============================================================================
// MULTI-PERSONA USER UNIQUENESS (unica fonte di verità per le regole di gestione utenti)
// ============================================================================
//
// La stessa email può avere più "personas" (record AppUser distinti, stesso email, id diverso)
// con ruoli diversi contemporaneamente — es. la stessa email può essere consulente E ANCHE
// collaboratore per un altro consulente E ANCHE cliente per un terzo consulente. Le regole:
//   A. Consulente: al massimo UN profilo 'consulente' per la stessa email, a livello globale.
//   B. Collaboratore: al massimo UN profilo 'collaboratore' per la stessa (email, consulente).
//   C. Cliente: al massimo UN profilo 'client' per la stessa (email, consulente, P.IVA azienda).
// Nessun'altra combinazione è vietata: la stessa email può avere contemporaneamente un profilo
// consulente, uno o più profili collaboratore (uno per ciascun consulente diverso) e uno o più
// profili cliente (uno per ciascuna combinazione consulente+azienda diversa).

const normalizeEmailForComparison = (email?: string | null): string =>
  (email || '').trim().toLowerCase();

const normalizeVatForComparison = (vat?: string | null): string =>
  (vat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

/**
 * Risolve il consulente "titolare" a cui un profilo collaboratore/cliente è agganciato, per i
 * confronti di unicità: parentConsultantId è autoritativo quando presente, createdByUserId è
 * usato solo come fallback per record più vecchi che non lo avevano ancora valorizzato. Non fa
 * MAI un confronto OR indipendente sui due campi di un candidato contro l'altro: quello produceva
 * falsi positivi quando createdByUserId di un record coincideva per caso con l'id del candidato.
 */
export function resolveScopingConsultantId(
  user: Pick<AppUser, 'parentConsultantId' | 'createdByUserId'>
): string | undefined {
  return user.parentConsultantId || user.createdByUserId || undefined;
}

/**
 * Risolve il consulente "per conto di chi" un'azione viene svolta: per un consulente o un admin è
 * se stesso, per un collaboratore è il consulente titolare a cui è agganciato (mai l'id del
 * collaboratore stesso). Da usare ogni volta che si valorizza parentConsultantId su un nuovo
 * profilo collaboratore/cliente creato nel corso di un'azione (es. da una check-list).
 */
export function resolveActingConsultantId(
  currentUser: AppUser | null | undefined,
  allUsers: AppUser[]
): string {
  if (!currentUser) return '';
  if (currentUser.role === 'collaboratore') {
    return resolveScopingConsultantId(currentUser) || currentUser.id;
  }
  return currentUser.id;
}

export interface UserUniquenessCandidate {
  id?: string;
  email: string;
  role: AppUser['role'];
  parentConsultantId?: string;
  createdByUserId?: string;
  assignedCompanyVat?: string;
}

export interface UserUniquenessResult {
  ok: boolean;
  rule?: 'A' | 'B' | 'C';
  message?: string;
  conflictingUser?: AppUser;
}

/**
 * Unica fonte di verità per le regole A/B/C sopra descritte. `candidate.id` va sempre passato
 * quando si valida una MODIFICA (così il record non viene confrontato con se stesso). Va chiamata
 * da ogni punto che crea o modifica il ruolo/aggancio di un utente (pannello Admin, gestione
 * collaboratori del consulente, invito clienti da check-list, registrazione).
 */
export function assertUserUniqueness(
  candidate: UserUniquenessCandidate,
  allUsers: AppUser[]
): UserUniquenessResult {
  const email = normalizeEmailForComparison(candidate.email);
  if (!email) {
    return { ok: false, message: 'Indirizzo email mancante.' };
  }

  const others = allUsers.filter(u =>
    u.id !== candidate.id &&
    normalizeEmailForComparison(u.email) === email
  );

  if (candidate.role === 'consulente') {
    const conflict = others.find(u => u.role === 'consulente');
    if (conflict) {
      return {
        ok: false,
        rule: 'A',
        conflictingUser: conflict,
        message: `Questo indirizzo email è già registrato come Consulente (${conflict.name || conflict.email}). Non è possibile avere due profili Consulente per la stessa email.`,
      };
    }
    // Un secondo profilo Consulente con la stessa Partita IVA ma email diversa NON è bloccato
    // qui: questa funzione lavora solo sull'elenco locale `allUsers` passato dal chiamante, non
    // ha accesso all'indice Firestore `registered_vats` (fonte di verità più completa, include
    // anche account non presenti nello stato locale). Il controllo sulla Partita IVA è quindi
    // demandato a checkVatExists() (firebase.ts), chiamato accanto a questa funzione sia nella
    // registrazione self-service (LoginPage.tsx) sia nel completamento onboarding B2B
    // (B2BOnboardingModal.tsx) — con l'unicità della Partita IVA imposta anche lato server dalle
    // Firestore security rules su registered_vats (solo il proprietario può aggiornare il
    // proprio record).
    return { ok: true };
  }

  if (candidate.role === 'collaboratore') {
    const scopeId = resolveScopingConsultantId(candidate);
    if (scopeId) {
      const conflict = others.find(u =>
        u.role === 'collaboratore' &&
        resolveScopingConsultantId(u) === scopeId
      );
      if (conflict) {
        return {
          ok: false,
          rule: 'B',
          conflictingUser: conflict,
          message: 'Questo indirizzo email è già registrato come Collaboratore per lo stesso consulente.',
        };
      }
    }
    return { ok: true };
  }

  if (candidate.role === 'client') {
    const scopeId = resolveScopingConsultantId(candidate);
    const vat = normalizeVatForComparison(candidate.assignedCompanyVat);
    // Senza una P.IVA su entrambi i lati non possiamo identificare con certezza la stessa azienda:
    // meglio non bloccare/riusare per nome (rischio di accorpare aziende diverse) che inventare
    // un'identità che i dati non garantiscono.
    if (scopeId && vat) {
      const conflict = others.find(u =>
        u.role === 'client' &&
        resolveScopingConsultantId(u) === scopeId &&
        normalizeVatForComparison(u.assignedCompanyVat) === vat
      );
      if (conflict) {
        return {
          ok: false,
          rule: 'C',
          conflictingUser: conflict,
          message: 'Questo indirizzo email è già registrato come Cliente per la stessa azienda e lo stesso consulente.',
        };
      }
    }
    return { ok: true };
  }

  return { ok: true };
}

/**
 * Risolve i permessi effettivi per un utente dato
 */
export function getCollaboratorPermissions(user?: AppUser | null): CollaboratorPermissions {
  if (!user) {
    return DEFAULT_COLLABORATOR_PERMISSIONS;
  }
  // Amministratori e Consulenti hanno accesso completo a tutte le funzioni
  if (user.role === 'admin' || user.role === 'consulente') {
    return {
      canAddCompanies: true,
      canManageDeMinimis: true,
      canManageMccRating: true,
      canRequestMccRatingFromClient: true,
      canManageCompanySize: true,
      canRequestCompanySizeFromClient: true,
      canCreateSimestSimulation: true,
      canEditSimestSimulation: true,
      canCreateDnshChecklist: true,
      canEditDnshChecklist: true,
      canRequestDnshFromClient: true,
      canCreateChecklists: true,
      canEditChecklistSettings: true,
      canManageChecklistDocuments: true,
      canVerifyChecklistDocuments: true,
    };
  }
  // Utenti Clienti: non hanno permessi operativi di studio (il flusso di compilazione del
  // calcolo Dimensione d'Impresa su richiesta è gestito a parte, in base allo stato della
  // richiesta stessa, non da questi permessi).
  if (user.role === 'client') {
    return {
      canAddCompanies: false,
      canManageDeMinimis: false,
      canManageMccRating: false,
      canRequestMccRatingFromClient: false,
      canManageCompanySize: false,
      canRequestCompanySizeFromClient: false,
      canCreateSimestSimulation: false,
      canEditSimestSimulation: false,
      canCreateDnshChecklist: false,
      canEditDnshChecklist: false,
      canRequestDnshFromClient: false,
      canCreateChecklists: false,
      canEditChecklistSettings: false,
      canManageChecklistDocuments: false,
      canVerifyChecklistDocuments: false,
    };
  }
  // Collaboratore: unione con i permessi salvati o default
  return {
    ...DEFAULT_COLLABORATOR_PERMISSIONS,
    ...(user.permissions || {}),
  };
}

