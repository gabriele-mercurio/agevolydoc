import { ManagedCompany, AppUser, EnterpriseEntity, CollaboratorPermissions, CompanyDocumentChecklist } from '../types';

// ============================================================================
// MODELLO DEGLI ACCESSI (una sola società di consulenza)
// ============================================================================
//
// - admin        : vede e gestisce tutto, compresi utenti e impostazioni; è l'unico che assegna le
//                  aziende ai consulenti (assignedConsultantIds) e che elimina le aziende.
// - consulente   : vede le aziende che ha creato e quelle che l'admin gli ha assegnato, con i loro
//                  progetti; aggiunge aziende, cambia la fase del funnel, assegna le fasi ai tecnici.
// - collaboratore: il "tecnico" (back office). Vede SOLO le aziende in cui è assegnato ad almeno
//                  una fase di progetto e solo quelle fasi; non aggiunge aziende.
// - client       : l'impresa cliente. Vede solo le proprie check-list e le richieste di
//                  compilazione (Dimensione d'Impresa / Rating MCC) rivolte a lui.
//
// Solo l'admin legge tutto per ruolo (vedi firestore.rules); per tutti gli altri ogni documento
// azienda/check-list/progetto porta l'elenco visibleToUserIds calcolato qui sotto, che le regole
// Firestore e le query usano per l'isolamento dei dati.

export type StaffRole = 'admin' | 'consulente' | 'collaboratore';

/**
 * Admin e consulenti: gestiscono clienti, progetti e utenti (tecnici e clienti). NON significa
 * vedere tutto: il consulente vede solo le proprie aziende (vedi readsEverything).
 */
export function hasFullAccess(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return user?.role === 'admin' || user?.role === 'consulente';
}

export function isAdminUser(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return user?.role === 'admin';
}

/** Solo l'admin legge tutte le aziende, le check-list e i progetti; gli altri per visibleToUserIds. */
export function readsEverything(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return isAdminUser(user);
}

/** Consulenti di un'azienda: chi l'ha creata e quelli assegnati dall'admin. */
export function companyConsultantIds(company: Partial<ManagedCompany> | null | undefined): string[] {
  if (!company) return [];
  const ids = new Set<string>();
  [company.ownerId, company.addedByUserId, ...(company.assignedConsultantIds || [])].forEach(id => id && ids.add(id));
  return Array.from(ids);
}

/** Personale interno della società (tutti tranne i clienti). */
export function isStaff(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return hasFullAccess(user) || user?.role === 'collaboratore';
}

/**
 * Aziende di un utente cliente: una stessa email può essere cliente di più aziende e all'accesso
 * sceglie quale. Unisce assignedCompanies e il campo storico assignedCompanyVat/Name (P.IVA senza IT).
 */
export function clientCompanies(user: Pick<AppUser, 'assignedCompanies' | 'assignedCompanyVat' | 'assignedCompanyName'> | null | undefined): Array<{ vat: string; name: string }> {
  const norm = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  const out: Array<{ vat: string; name: string }> = [];
  const add = (vat?: string, name?: string) => {
    const v = norm(vat);
    if (v && !out.some(c => c.vat === v)) out.push({ vat: v, name: (name || '').trim() || v });
  };
  (user?.assignedCompanies || []).forEach(c => add(c.vat, c.name));
  add(user?.assignedCompanyVat, user?.assignedCompanyName);
  return out;
}

/** Chi assegna i tecnici alle fasi dei progetti. */
export function canAssignCompanies(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return hasFullAccess(user);
}

/** Chi assegna le aziende ai consulenti: solo l'admin. */
export function canAssignConsultants(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return isAdminUser(user);
}

/**
 * Ruoli che `creator` può creare: l'admin crea chiunque, il consulente crea tecnici e clienti,
 * il tecnico invita solo clienti (dalle check-list e dalle richieste di compilazione).
 * Il server applica la stessa regola in POST /api/users/create.
 */
export function creatableRoles(creator: Pick<AppUser, 'role'> | null | undefined): AppUser['role'][] {
  if (creator?.role === 'admin') return ['admin', 'consulente', 'collaboratore', 'client'];
  if (creator?.role === 'consulente') return ['client'];
  if (creator?.role === 'collaboratore') return ['client'];
  return [];
}

export function isCompanyAccessibleToUser(
  company: ManagedCompany,
  currentUser: AppUser | null,
  _allUsers: AppUser[] = []
): boolean {
  if (!currentUser?.id) return false;
  if (readsEverything(currentUser)) return true;

  const userId = currentUser.id;

  // Consulente: le aziende che segue, più quelle in cui l'admin gli ha assegnato una fase.
  if (currentUser.role === 'consulente') {
    return companyConsultantIds(company).includes(userId) ||
      (company.documentChecklists || []).some(chk => (chk.assignedCollaboratorIds || []).includes(userId));
  }

  // Tecnico: le aziende assegnategli direttamente e quelle in cui è assegnato a una fase di progetto.
  if (currentUser.role === 'collaboratore') {
    if ((company.assignedTechnicianIds || []).includes(userId)) return true;
    const assignedChecklists = currentUser.assignedChecklistIds || [];
    return (company.documentChecklists || []).some(chk =>
      (chk.assignedCollaboratorIds || []).includes(userId) || assignedChecklists.includes(chk.id)
    );
  }

  // Client: il documento azienda è accessibile SOLO se gli è stata rivolta una richiesta di
  // compilazione (Dimensione d'Impresa / Rating MCC) su questa azienda. Le check-list del cliente
  // non passano dal documento azienda: le riceve dalla collezione `checklists`, una per una.
  if (currentUser.role === 'client') {
    return (
      company.companySizeRequest?.clientUserId === userId ||
      company.mccRatingRequest?.clientUserId === userId
    );
  }

  return false;
}

/** Solo l'admin elimina aziende. */
export function canUserDeleteCompany(
  company: ManagedCompany | null | undefined,
  currentUser: AppUser | null | undefined,
  _allUsers: AppUser[] = []
): boolean {
  return Boolean(company) && isAdminUser(currentUser);
}

/**
 * True se la P.IVA appartiene a un'azienda presente nel sistema ma non accessibile all'utente
 * (cioè non assegnata a questo tecnico).
 */
export function isVatBelongingToUnauthorizedCompany(
  vatNumber: string | undefined | null,
  allCompanies: ManagedCompany[],
  accessibleCompanies: ManagedCompany[]
): boolean {
  const cleanVat = normalizeVat(vatNumber);
  if (!cleanVat || cleanVat.length < 8) return false;
  const matches = (c: ManagedCompany) =>
    normalizeVat(c.vatNumber || c.applicant?.vatNumber) === cleanVat;
  return !accessibleCompanies.some(matches) && allCompanies.some(matches);
}

/**
 * Utenti autorizzati a leggere un documento azienda: i suoi consulenti (creatore e assegnati),
 * i tecnici assegnati ad almeno una fase dei suoi progetti e i clienti con una richiesta di
 * compilazione. L'admin non serve elencarlo: le regole Firestore lo autorizzano per ruolo.
 */
export function computeCompanyVisibleUserIds(
  company: Partial<ManagedCompany>,
  _allUsers: AppUser[] = []
): string[] {
  const ids = new Set<string>();
  companyConsultantIds(company).forEach(id => ids.add(id));
  (company.assignedTechnicianIds || []).forEach(id => id && ids.add(id));
  (company.documentChecklists || []).forEach(chk => {
    (chk.assignedCollaboratorIds || []).forEach(id => id && ids.add(id));
  });

  // SEPARAZIONE DEI DATI DEL CLIENTE: il documento azienda contiene TUTTO (tutte le check-list
  // anche di altri referenti, analisi, note, file). Un cliente vi entra SOLO se gli è stata
  // rivolta una richiesta di compilazione (Dimensione d'Impresa / Rating MCC) su questa azienda,
  // perché quei moduli lavorano proprio sul documento azienda. L'invito a una check-list NON dà
  // accesso all'azienda: il cliente riceve solo le proprie check-list (vedi sotto).
  if (company.companySizeRequest?.clientUserId) ids.add(company.companySizeRequest.clientUserId);
  if (company.mccRatingRequest?.clientUserId) ids.add(company.mccRatingRequest.clientUserId);

  return Array.from(ids);
}

/**
 * Riferimento minimo a un progetto salvato nel documento azienda (`documentChecklists`): serve
 * solo a sapere quali tecnici hanno progetti dell'azienda (accesso all'azienda). Il progetto
 * completo sta nella collezione `checklists`, con il proprio elenco di accesso: nel documento
 * azienda, leggibile da tutti i tecnici dell'azienda, non devono finire titoli, documenti o file.
 */
export function toChecklistRefs(list: Partial<CompanyDocumentChecklist>[] | undefined): Array<Pick<CompanyDocumentChecklist, 'id' | 'companyVat' | 'assignedCollaboratorIds'>> {
  return (list || [])
    .filter(chk => chk && chk.id)
    .map(chk => ({
      id: chk.id!,
      companyVat: chk.companyVat,
      assignedCollaboratorIds: (chk.assignedCollaboratorIds || []).filter(Boolean),
    }));
}

/**
 * Utenti autorizzati a leggere un documento check-list: i consulenti dell'azienda
 * (companyConsultantIds), i tecnici assegnati alla fase e i clienti invitati (risolti per email).
 * Un tecnico non vede le fasi a cui non è assegnato (chi crea un progetto da tecnico ne diventa
 * assegnatario). L'admin legge per ruolo.
 */
export function computeChecklistVisibleUserIds(
  checklist: Partial<CompanyDocumentChecklist>,
  allUsers: AppUser[] = []
): string[] {
  const ids = new Set<string>();
  (checklist.companyConsultantIds || []).forEach(id => id && ids.add(id));
  (checklist.assignedCollaboratorIds || []).forEach(id => id && ids.add(id));
  (checklist.clientEmails || []).forEach(email => {
    const cleanEmail = normalizeEmail(email);
    allUsers
      .filter(u => u.role === 'client' && normalizeEmail(u.email) === cleanEmail)
      .forEach(u => ids.add(u.id));
  });
  return Array.from(ids).filter(Boolean);
}

/**
 * I modelli di check-list sono condivisi da tutto il personale della società: restituisce
 * l'identificativo comune per il personale, undefined per i clienti (che non li vedono mai).
 */
export const ORGANIZATION_TEMPLATE_OWNER_ID = 'organization';

export function resolveTemplateStudioOwnerId(user: AppUser | null | undefined): string | undefined {
  return isStaff(user) ? ORGANIZATION_TEMPLATE_OWNER_ID : undefined;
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
  /** Tecnici a cui l'azienda è assegnata alla creazione: il tecnico che la inserisce. */
  assignedTechnicianIds: string[];
  managingOwnerLabel: string;
}

/**
 * Campi di proprietà di una nuova azienda. Le aziende appartengono alla società, non al singolo
 * utente: si registra solo chi l'ha inserita. Se la inserisce un tecnico, gli viene assegnata
 * (assignedTechnicianIds) e non ne diventa né creatore né consulente: ownerId e addedByUserId restano
 * vuoti, perché chi li ha è consulente dell'azienda (companyConsultantIds). Il consulente lo assegna l'admin.
 */
export function resolveOwnerForCompanyCreation(
  currentUser: AppUser | null,
  _allUsers: AppUser[] = []
): CompanyOwnershipAssignment {
  const isTechnician = currentUser?.role === 'collaboratore';
  if (isTechnician && currentUser) {
    return {
      ownerId: '',
      ownerEmail: '',
      ownerName: '',
      consultantId: '',
      sharedWithCollaboratorIds: [],
      addedByUserId: '',
      addedByUserName: currentUser.name || currentUser.email || '',
      addedByUserRole: 'collaboratore',
      isAddedByCollaborator: true,
      managingOwnerLabel: currentUser.name || '',
      assignedTechnicianIds: [currentUser.id],
    };
  }
  return {
    ownerId: currentUser?.id || '',
    ownerEmail: currentUser?.email || '',
    ownerName: currentUser?.name || '',
    consultantId: currentUser?.role === 'consulente' ? currentUser.id : '',
    // Le aziende non si condividono più con i tecnici: li rende visibili l'assegnazione ai progetti.
    sharedWithCollaboratorIds: [],
    addedByUserId: currentUser?.id || '',
    addedByUserName: currentUser?.name || '',
    addedByUserRole: currentUser?.role || 'consulente',
    isAddedByCollaborator: isTechnician,
    managingOwnerLabel: currentUser?.name || '',
    assignedTechnicianIds: [],
  };
}

// ============================================================================
// UNICITÀ DEGLI UTENTI
// ============================================================================
// Una sola società: ogni indirizzo email corrisponde a un solo account (come in Firebase Auth).

const normalizeEmail = (email?: string | null): string => (email || '').trim().toLowerCase();

const normalizeVat = (vat?: string | null): string =>
  (vat || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

export interface UserUniquenessCandidate {
  id?: string;
  email: string;
}

export interface UserUniquenessResult {
  ok: boolean;
  message?: string;
  conflictingUser?: AppUser;
}

export function assertUserUniqueness(
  candidate: UserUniquenessCandidate,
  allUsers: AppUser[]
): UserUniquenessResult {
  const email = normalizeEmail(candidate.email);
  if (!email) {
    return { ok: false, message: 'Indirizzo email mancante.' };
  }
  const conflict = allUsers.find(u => u.id !== candidate.id && normalizeEmail(u.email) === email);
  if (conflict) {
    return {
      ok: false,
      conflictingUser: conflict,
      message: `Questo indirizzo email è già usato da ${conflict.name || conflict.email}.`,
    };
  }
  return { ok: true };
}

// ============================================================================
// PERMESSI PER RUOLO
// ============================================================================
// Nessun permesso per singolo utente: admin, consulenti e tecnici possono usare tutte le funzioni
// sulle aziende che vedono (vedi isCompanyAccessibleToUser), tranne l'inserimento di aziende, che ai
// tecnici non è consentito; i clienti nessuna.

const ALL_PERMISSIONS: CollaboratorPermissions = {
  canAddCompanies: true,
  canManageDeMinimis: true,
  canManageMccRating: true,
  canRequestMccRatingFromClient: true,
  canManageCompanySize: true,
  canRequestCompanySizeFromClient: true,
  canCreateSimestSimulation: true,
  canEditSimestSimulation: true,
  canCreateChecklists: true,
  canEditChecklistSettings: true,
  canManageChecklistDocuments: true,
  canVerifyChecklistDocuments: true,
};

const NO_PERMISSIONS: CollaboratorPermissions = {
  canAddCompanies: false,
  canManageDeMinimis: false,
  canManageMccRating: false,
  canRequestMccRatingFromClient: false,
  canManageCompanySize: false,
  canRequestCompanySizeFromClient: false,
  canCreateSimestSimulation: false,
  canEditSimestSimulation: false,
  canCreateChecklists: false,
  canEditChecklistSettings: false,
  canManageChecklistDocuments: false,
  canVerifyChecklistDocuments: false,
};

export function getCollaboratorPermissions(user?: AppUser | null): CollaboratorPermissions {
  if (!isStaff(user)) return NO_PERMISSIONS;
  // Il tecnico aggiunge aziende (cercandole per P.IVA): nascono assegnate a lui (assignedTechnicianIds),
  // senza consulente. Non crea progetti.
  return user?.role === 'collaboratore' ? { ...ALL_PERMISSIONS, canCreateChecklists: false } : ALL_PERMISSIONS;
}
