import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import {
  EnterpriseEntity,
  ManagedCompany,
  CompanyDocumentChecklist,
  ProjectRecord,
  AppUser,
} from './types';
import {
  EMPTY_ENTITY,
  clientCompanies,
  hasFullAccess,
  isStaff,
  isCompanyAccessibleToUser,
  isVatBelongingToUnauthorizedCompany,
  resolveOwnerForCompanyCreation,
  canUserDeleteCompany,
} from './utils/accessControl';
import { Header, MainNavTab } from './components/Header';
import { LoginPage } from './components/Auth/LoginPage';
import { PersonalDataModal } from './components/Auth/PersonalDataModal';
import { UsersPanel } from './components/Admin/UsersPanel';
import { TechWorkloadPage } from './components/Admin/TechWorkloadPage';
import { StorageSettingsModal } from './components/Admin/StorageSettingsModal';
import { DocumentChecklistModule } from './components/Checklist/DocumentChecklistModule';
import { CompaniesModule } from './components/Companies/CompaniesModule';
import { BandiPage } from './components/Bandi/BandiPage';
import { ClientDashboardPage } from './components/Dashboard/ClientDashboardPage';
import { AccessLinkModal, AccessLinkNotice } from './components/common/AccessLinkModal';
import { openPhase as projectOpenPhase, statusLabel as projectStatusLabel } from './utils/projectLifecycle';
import { CalculationsRegistry, RegistryRow, RegistryCell, formatRegistryDate } from './components/common/CalculationsRegistry';
import { onAuthStateChanged, updatePassword } from 'firebase/auth';
import {
  auth,
  saveUserToFirestore,
  getUserFromFirestore,
  subscribeToUsers,
  syncStorageAccess,
  subscribeToCompanies,
  saveCompanyToFirestore,
  deleteCompanyFromFirestore,
  logoutUser,
  createManagedUser,
  deleteManagedUser,
  deleteProjectWithPhases,
  companyVatExists,
  subscribeToChecklists,
  subscribeToProjects,
} from './firebase';

const COMPANIES_STORAGE_KEY = 'agevolydoc_companies_v1';

const normalizeVatNumber = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

// Le date dei progetti sono ISO oppure "GG/MM/AAAA" (i salvataggi più vecchi).
const parseCalcDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  const d = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

export default function App() {
  // Utenti visibili all'utente corrente (vedi subscribeToUsers) e utente autenticato. La sessione
  // si ripristina solo da Firebase Auth + profilo Firestore, mai da copie salvate nel browser.
  const [users, setUsers] = useState<AppUser[]>([]);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  // False finché Firebase non ha detto se esiste una sessione: evita di mostrare il login per un
  // istante a chi è già autenticato.
  const [isAuthResolved, setIsAuthResolved] = useState(false);

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  // 'currentUser' e 'users' sono due stati separati: una modifica al proprio profilo scritta da
  // un altro utente (es. l'amministratore che cambia il ruolo) arriva in tempo reale nell'array
  // 'users' tramite il listener Firestore; senza questo effetto 'currentUser' resterebbe fermo
  // all'ultimo valore impostato da un'azione locale.
  useEffect(() => {
    if (!currentUser) return;
    const freshUser = users.find(u => u.id === currentUser.id);
    if (!freshUser) return;
    // Un amministratore ha sospeso l'account durante la sessione: si esce subito.
    if (freshUser.status === 'sospeso') {
      handleLogout();
      return;
    }
    if (JSON.stringify(freshUser) !== JSON.stringify(currentUser)) {
      setCurrentUser(freshUser);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, currentUser]);

  const [isPersonalDataModalOpen, setIsPersonalDataModalOpen] = useState(false);
  const [isStorageSettingsOpen, setIsStorageSettingsOpen] = useState(false);

  // Global Navigation State
  const [activeTab, setActiveTab] = useState<MainNavTab>('companies');
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3500);
  };

  // Aziende visibili all'utente: la copia locale è solo una cache, i dati veri sono su Firestore.
  const [companies, setCompanies] = useState<ManagedCompany[]>([]);

  useEffect(() => {
    if (companies.length === 0) return;
    // Se lo spazio del browser (circa 5 MB) è finito si rinuncia alla copia locale: un errore qui
    // non intercettato bloccherebbe la pagina dopo ogni modifica.
    try {
      localStorage.setItem(COMPANIES_STORAGE_KEY, JSON.stringify(companies));
    } catch {
      try { localStorage.removeItem(COMPANIES_STORAGE_KEY); } catch { /* storage non disponibile */ }
    }
  }, [companies]);

  // Sincronizzazione in tempo reale delle aziende, solo con una sessione Firebase attiva.
  useEffect(() => {
    let unsubscribeFirestore: (() => void) | null = null;
    const unsubscribeAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubscribeFirestore) {
        unsubscribeFirestore();
        unsubscribeFirestore = null;
      }
      if (fbUser) {
        unsubscribeFirestore = subscribeToCompanies((firestoreCompanies) => {
          if (!firestoreCompanies) return;
          setCompanies(prev => {
            const map = new Map<string, ManagedCompany>();
            firestoreCompanies.forEach(c => map.set(c.id, c));
            // Tiene solo le aziende appena create e non ancora arrivate da Firestore: una copia
            // più vecchia che Firestore non restituisce è stata eliminata o non è più visibile a
            // questo utente, e non deve ricomparire (né essere risalvata).
            const recent = Date.now() - 2 * 60 * 1000;
            prev.forEach(c => {
              if (map.has(c.id)) return;
              const stamp = Date.parse((c as any).updatedAt || (c as any).createdAt || '');
              if (Number.isFinite(stamp) && stamp >= recent) map.set(c.id, c);
            });
            return Array.from(map.values());
          });
        }, currentUser);
      }
    });
    return () => {
      if (unsubscribeFirestore) unsubscribeFirestore();
      unsubscribeAuth();
    };
  }, [currentUser?.id, currentUser?.role]);

  // Azienda attiva nei Progetti e progetto da aprire subito quando lo si sceglie dall'elenco.
  const [checklistEntity, setChecklistEntity] = useState<EnterpriseEntity>(EMPTY_ENTITY);
  const [preferredChecklistId, setPreferredChecklistId] = useState<string | undefined>(undefined);

  // Elenco dei progetti: entrando in "Progetti" dal menu il personale vede prima l'elenco, non la
  // ricerca per P.IVA. Si chiude aprendo un progetto o con "Nuovo progetto".
  const [registryOpen, setRegistryOpen] = useState(false);
  const [registryChecklists, setRegistryChecklists] = useState<CompanyDocumentChecklist[]>([]);
  const [registryProjects, setRegistryProjects] = useState<ProjectRecord[]>([]);
  // Eliminazione di un progetto dall'elenco (solo admin): progetto da confermare e operazione in corso.
  const [projectToDelete, setProjectToDelete] = useState<ProjectRecord | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  // Dashboard Cliente aperta dalla card di un'azienda.
  const [dashboardCompanyId, setDashboardCompanyId] = useState<string | undefined>(undefined);

  // Cliente di più aziende (stessa email): all'accesso sceglie l'azienda, ricordata per la sessione.
  const myClientCompanies = useMemo(
    () => (currentUser?.role === 'client' ? clientCompanies(currentUser) : []),
    [currentUser]
  );
  const [clientCompanyVat, setClientCompanyVat] = useState<string | undefined>(undefined);
  const clientCompanyKey = currentUser ? `agevolydoc_client_company_${currentUser.id}` : '';
  useEffect(() => {
    if (currentUser?.role !== 'client') { setClientCompanyVat(undefined); return; }
    if (myClientCompanies.length <= 1) { setClientCompanyVat(myClientCompanies[0]?.vat); return; }
    let saved: string | null = null;
    try { saved = sessionStorage.getItem(clientCompanyKey); } catch { /* storage non disponibile */ }
    setClientCompanyVat(prev => {
      const wanted = prev || saved || undefined;
      return wanted && myClientCompanies.some(c => c.vat === wanted) ? wanted : undefined;
    });
  }, [currentUser?.id, currentUser?.role, myClientCompanies, clientCompanyKey]);
  const chooseClientCompany = (vat?: string) => {
    setClientCompanyVat(vat);
    try {
      if (vat) sessionStorage.setItem(clientCompanyKey, vat); else sessionStorage.removeItem(clientCompanyKey);
    } catch { /* storage non disponibile */ }
  };
  const currentClientCompany = myClientCompanies.find(c => c.vat === clientCompanyVat);

  const showRegistry = registryOpen && isStaff(currentUser) && activeTab === 'document-checklist';
  useEffect(() => {
    if (!showRegistry || !currentUser) return;
    const stopChecklists = subscribeToChecklists(setRegistryChecklists, currentUser);
    const stopProjects = subscribeToProjects(setRegistryProjects, currentUser);
    return () => { stopChecklists(); stopProjects(); };
  }, [showRegistry, currentUser]);

  const clearActiveEntities = () => setChecklistEntity(EMPTY_ENTITY);

  // Companies accessible to the currently logged in user (centralized RBAC policy)
  const accessibleCompanies = useMemo(() => {
    if (!currentUser) return [];
    return companies.filter(c => isCompanyAccessibleToUser(c, currentUser, users));
  }, [companies, currentUser, users]);

  // Bandi solo per il personale.
  useEffect(() => {
    if (activeTab === 'bandi' && !isStaff(currentUser)) setActiveTab('document-checklist');
    if (activeTab === 'tech-workload' && currentUser?.role !== 'admin') setActiveTab('companies');
    if (activeTab === 'admin-users' && !hasFullAccess(currentUser)) setActiveTab('companies');
    if (activeTab === 'companies' && currentUser?.role === 'client') setActiveTab('client-dashboard');
  }, [currentUser, activeTab]);

  const handleConfirmDeleteProject = async () => {
    if (!projectToDelete || currentUser?.role !== 'admin') return;
    setIsDeletingProject(true);
    try {
      const removedIds = await deleteProjectWithPhases(projectToDelete.id);
      const vat = normalizeVatNumber(projectToDelete.companyVat);
      const company = companies.find(c => normalizeVatNumber(c.vatNumber) === vat || normalizeVatNumber(c.applicant?.vatNumber) === vat);
      if (company && (company.documentChecklists || []).some(chk => removedIds.includes(chk.id))) {
        handleUpdateCompany({
          ...company,
          documentChecklists: (company.documentChecklists || []).filter(chk => !removedIds.includes(chk.id)),
          updatedAt: new Date().toISOString(),
        });
      }
      showToast(`Progetto "${projectToDelete.title}" eliminato.`, 'info');
      setProjectToDelete(null);
    } catch (err: any) {
      console.error('Eliminazione del progetto non riuscita', err);
      showToast('Eliminazione del progetto non riuscita: riprova.', 'error');
    } finally {
      setIsDeletingProject(false);
    }
  };

  // Dal carico di lavoro dei tecnici: apre la fase del progetto nella pagina Progetti.
  const handleOpenProjectPhase = (companyVat: string, phaseId: string) => {
    const vat = normalizeVatNumber(companyVat);
    const company = accessibleCompanies.find(c => normalizeVatNumber(c.vatNumber) === vat || normalizeVatNumber(c.applicant?.vatNumber) === vat);
    if (!company) {
      showToast("Azienda del progetto non trovata nel portfolio.", 'error');
      return;
    }
    setChecklistEntity(company.applicant);
    setPreferredChecklistId(phaseId);
    setActiveTab('document-checklist');
  };

  // Ensure client users are always redirected away from tabs they're not allowed on.
  useEffect(() => {
    if (currentUser?.role !== 'client') return;
    const allowedClientTabs: MainNavTab[] = ['client-dashboard', 'document-checklist'];
    if (!allowedClientTabs.includes(activeTab)) {
      setActiveTab('client-dashboard');
    }
  }, [currentUser, activeTab]);

  // Global Access Control Security Guard: l'azienda attiva nei Progetti non può essere una che
  // l'utente non vede (ad esempio dopo che gli è stata tolta).
  useEffect(() => {
    if (!currentUser || currentUser.role === 'admin') return;
    const activeVat = normalizeVatNumber(checklistEntity?.vatNumber);
    if (activeVat && isVatBelongingToUnauthorizedCompany(activeVat, companies, accessibleCompanies)) {
      setChecklistEntity(EMPTY_ENTITY);
    }
  }, [currentUser, accessibleCompanies, companies, checklistEntity]);

  // User Actions Handlers
  const handleLogin = useCallback((user: AppUser) => {
    sessionStorage.removeItem('fa_manual_logout');
    clearActiveEntities();
    const updatedUser: AppUser = { ...user, lastLoginAt: new Date().toISOString() };
    setUsers(prev => {
      const exists = prev.some(u => u.id === user.id);
      return exists ? prev.map(u => u.id === user.id ? updatedUser : u) : [updatedUser, ...prev];
    });
    setCurrentUser(updatedUser);
    setActiveTab(user.role === 'client' ? 'client-dashboard' : 'companies');
    saveUserToFirestore(updatedUser).catch(e => console.warn('Firestore user login sync error', e));
    showToast(`Accesso effettuato con successo: Benvenuto ${user.name}!`, 'success');
  }, []);

  // Sessione Firebase: al caricamento ripristina l'utente autenticato (se ha un profilo attivo).
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setIsAuthResolved(true);
        return;
      }

      if (!currentUserRef.current && sessionStorage.getItem('fa_manual_logout') !== 'true') {
        const profile = await getUserFromFirestore(fbUser.uid).catch(() => null);
        if (profile && profile.status !== 'sospeso') {
          handleLogin(profile);
        } else {
          // Account Firebase senza profilo attivo: nessun ruolo, nessun accesso.
          await logoutUser().catch(() => {});
        }
      }
      setIsAuthResolved(true);
    });
    return unsubscribeAuth;
  }, [handleLogin]);

  // Elenco utenti visibile al ruolo: segue l'utente collegato, comunque sia entrato (sessione
  // ripristinata o accesso dalla pagina di login dopo un'uscita).
  useEffect(() => {
    if (!currentUser?.id) return;
    let unsubscribeUsers: (() => void) | null = null;
    const unsubscribeAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubscribeUsers) {
        unsubscribeUsers();
        unsubscribeUsers = null;
      }
      if (fbUser && fbUser.uid === currentUser.id) {
        unsubscribeUsers = subscribeToUsers(setUsers, currentUser);
      }
    });
    return () => {
      if (unsubscribeUsers) unsubscribeUsers();
      unsubscribeAuth();
    };
  }, [currentUser?.id, currentUser?.role]);

  function handleLogout() {
    clearActiveEntities();
    sessionStorage.setItem('fa_manual_logout', 'true');
    setCurrentUser(null);
    setUsers([]);
    setCompanies([]);
    // Le copie locali appartengono alla sessione appena chiusa: su un PC condiviso non devono
    // restare disponibili al prossimo utente (aziende, check-list per azienda, modelli).
    try {
      localStorage.removeItem(COMPANIES_STORAGE_KEY);
      Object.keys(localStorage)
        .filter(k => k.startsWith('fa_suite_company_checklists_') || k.startsWith('fa_suite_checklist_templates'))
        .forEach(k => localStorage.removeItem(k));
    } catch { /* storage non disponibile */ }
    logoutUser().catch(e => console.warn('Firebase logout notice:', e));
    showToast('Disconnessione effettuata.', 'info');
  }

  // Cambio password direttamente su Firebase Auth. Firebase lo consente solo con un accesso
  // recente: altrimenti si chiede di rientrare e riprovare.
  const handleSavePassword = async (newPassword: string) => {
    if (!auth.currentUser) return;
    try {
      await updatePassword(auth.currentUser, newPassword);
      setIsPersonalDataModalOpen(false);
      showToast('Password aggiornata con successo.', 'success');
    } catch (e: any) {
      if (e?.code === 'auth/requires-recent-login') {
        showToast('Per sicurezza esci e rientra, poi cambia di nuovo la password.', 'error');
      } else {
        showToast('Aggiornamento della password non riuscito.', 'error');
      }
    }
  };

  // Aggiunge subito all'elenco locale un utente appena creato dal server (createManagedUser):
  // l'elenco si aggiorna comunque dal listener Firestore, qui si evita solo l'attesa.
  const handleAddUser = (newUser: AppUser) => {
    setUsers(prev => prev.some(u => u.id === newUser.id) ? prev : [newUser, ...prev]);
    // Un nuovo amministratore vede tutte le cartelle dell'archivio.
    if (newUser.role === 'admin' && currentUser?.role === 'admin') {
      setTimeout(() => syncStorageAccess({ all: true }).catch(err => console.warn('Condivisioni archivio non riallineate', err)), 2500);
    }
  };

  const handleUpdateUser = (updatedUser: AppUser, silent = false) => {
    const previous = users.find(u => u.id === updatedUser.id);
    setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
    // Ruolo o stato cambiati (es. sospeso, nuovo amministratore): le condivisioni si riallineano.
    if (currentUser?.role === 'admin' && previous && (previous.role !== updatedUser.role || (previous.status || 'attivo') !== (updatedUser.status || 'attivo'))) {
      setTimeout(() => syncStorageAccess({ all: true }).catch(err => console.warn('Condivisioni archivio non riallineate', err)), 2500);
    }
    if (currentUser && currentUser.id === updatedUser.id) {
      setCurrentUser(updatedUser);
    }
    saveUserToFirestore(updatedUser).catch(e => console.warn('Firestore user update sync error', e));
    if (!silent) {
      showToast(`Utente "${updatedUser.name}" aggiornato con successo.`, 'success');
    }
  };

  const [accessLinkNotices, setAccessLinkNotices] = useState<AccessLinkNotice[]>([]);

  const handleDeleteUser = async (userId: string): Promise<string | null> => {
    const userToRemove = users.find(u => u.id === userId);
    try {
      await deleteManagedUser(userId);
    } catch (e: any) {
      console.error('Eliminazione utente non riuscita', e);
      return e?.message || 'Eliminazione dell\'utente non riuscita.';
    }
    setUsers(prev => prev.filter(u => u.id !== userId));
    // Chi è stato eliminato perde l'accesso alle cartelle dell'archivio.
    syncStorageAccess({ all: true }).catch(err => console.warn('Condivisioni archivio non riallineate', err));

    // Toglie l'utente dalle aziende a cui era assegnato (come tecnico o come consulente)
    companies.forEach(comp => {
      if ((comp.sharedWithCollaboratorIds || []).includes(userId) || (comp.assignedConsultantIds || []).includes(userId) ||
          (comp.assignedTechnicianIds || []).includes(userId)) {
        handleUpdateCompany({
          ...comp,
          sharedWithCollaboratorIds: (comp.sharedWithCollaboratorIds || []).filter(id => id !== userId),
          assignedConsultantIds: (comp.assignedConsultantIds || []).filter(id => id !== userId),
          assignedTechnicianIds: (comp.assignedTechnicianIds || []).filter(id => id !== userId),
          updatedAt: new Date().toISOString(),
        });
      }
    });

    showToast(`Utente ${userToRemove?.name || ''} eliminato definitivamente.`, 'info');
    return null;
  };

  const handleAddCompany = async (newCompany: ManagedCompany) => {
    // Le aziende le aggiungono admin, consulenti e tecnici (anche nelle regole Firestore); i clienti no.
    if (!isStaff(currentUser)) {
      showToast("Solo il personale può aggiungere aziende al portfolio.", 'error');
      return;
    }
    const byTechnician = currentUser?.role === 'collaboratore';
    // Consulenti e tecnici non vedono le aziende degli altri: niente doppioni di un'azienda già presente.
    const vatToCheck = normalizeVatNumber(newCompany.vatNumber || newCompany.applicant?.vatNumber);
    if (currentUser?.role !== 'admin' && vatToCheck.length >= 8) {
      try {
        if (await companyVatExists(vatToCheck)) {
          showToast("Questa azienda è già in AgevolyDoc ma non è assegnata a te: chiedi all'amministratore di assegnartela.", 'error');
          return;
        }
      } catch (e: any) {
        showToast(e?.message || 'Verifica della partita IVA non riuscita: riprova.', 'error');
        return;
      }
    }
    const resolved = resolveOwnerForCompanyCreation(currentUser, users);
    const companyToSave: ManagedCompany = {
      ...newCompany,
      // Il tecnico non ne diventa creatore (sarebbe consulente dell'azienda): gli viene assegnata.
      ownerId: byTechnician ? undefined : (resolved.ownerId || newCompany.ownerId || currentUser?.id),
      ownerEmail: byTechnician ? undefined : (resolved.ownerEmail || newCompany.ownerEmail || currentUser?.email),
      ownerName: byTechnician ? undefined : (resolved.ownerName || newCompany.ownerName || currentUser?.name),
      assignedTechnicianIds: byTechnician ? resolved.assignedTechnicianIds : newCompany.assignedTechnicianIds,
      consultantId: resolved.consultantId, // Strictly empty for admin, so no consultant can ever match it
      // Nessuna condivisione con i tecnici (li rendono visibili i progetti); i consulenti li assegna l'admin.
      sharedWithCollaboratorIds: [],
      assignedConsultantIds: currentUser?.role === 'admin' ? (newCompany.assignedConsultantIds || []) : [],
      addedByUserId: byTechnician ? undefined : (resolved.addedByUserId || currentUser?.id),
      addedByUserName: resolved.addedByUserName || currentUser?.name,
      addedByUserRole: resolved.addedByUserRole || currentUser?.role,
      notes: newCompany.notes || (byTechnician
        ? `Aggiunta dal tecnico ${currentUser?.name} il ${new Date().toLocaleDateString('it-IT')}`
        : `Aggiunta da ${currentUser?.name || 'Utente'} il ${new Date().toLocaleDateString('it-IT')}`),
    };

    setCompanies(prev => [companyToSave, ...prev]);
    saveCompanyToFirestore(companyToSave, users).catch(e => console.warn('Firestore add company sync error', e));

    if (byTechnician) {
      showToast(`Azienda "${companyToSave.companyName}" aggiunta e assegnata a te. Il consulente lo assegna l'amministratore.`, 'success');
    } else {
      showToast(`Azienda "${companyToSave.companyName}" aggiunta con successo`, 'success');
    }
  };

  const handleUpdateCompany = (updatedCompany: ManagedCompany) => {
    setCompanies(prev => prev.map(c => c.id === updatedCompany.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore update company sync error', e));
    showToast(`Anagrafica "${updatedCompany.companyName}" aggiornata`, 'success');
  };

  const handleDeleteCompany = (id: string) => {
    const target = companies.find(c => c.id === id);
    if (!canUserDeleteCompany(target, currentUser, users)) {
      showToast(
        currentUser?.role === 'collaboratore'
          ? 'Operazione non consentita: i tecnici non possono eliminare aziende dal portfolio.'
          : 'Non hai i permessi per eliminare questa azienda dal portfolio.',
        'error'
      );
      return;
    }
    setCompanies(prev => prev.filter(c => c.id !== id));
    deleteCompanyFromFirestore(id).catch(e => console.warn('Firestore delete company sync error', e));
    showToast('Azienda rimossa dal portfolio', 'info');
  };

  // Apre i progetti di un'azienda dal portfolio
  const handleViewChecklist = (company: ManagedCompany) => {
    setChecklistEntity(company.applicant);
    setActiveTab('document-checklist');
    showToast(`Progetti di "${company.companyName}"`, 'info');
  };

  if (!isAuthResolved) {
    return <div className="min-h-screen bg-[#0B141E]" />;
  }

  if (!currentUser) {
    return <LoginPage onLogin={handleLogin} />;
  }

  // Elenco dei progetti mostrato entrando in "Progetti" dal menu (personale).
  // - Progetti: admin e consulenti vedono tutti i progetti delle aziende in portfolio; i tecnici
  //   solo quelli a cui sono assegnati.
  const buildRegistry = (): { columns: { label: string; width: string }[]; actionsWidth?: string; rows: RegistryRow[] } => {
    const open = (action: () => void) => () => {
      setRegistryOpen(false);
      action();
    };
    const dateCell = (d: Date | null): RegistryCell => ({ text: formatRegistryDate(d), kind: 'date' });
    const rows: RegistryRow[] = [];
    const seesAll = hasFullAccess(currentUser);
    const companyOf = (vatRaw?: string) => {
      const vat = normalizeVatNumber(vatRaw);
      return vat
        ? accessibleCompanies.find(c => normalizeVatNumber(c.vatNumber) === vat || normalizeVatNumber(c.applicant?.vatNumber) === vat)
        : undefined;
    };
    const progressCell = (chk?: CompanyDocumentChecklist, label?: string): RegistryCell => {
      if (!chk) return { text: label || '—' };
      const items = chk.items || [];
      const applicable = items.filter(i => i.status !== 'non_applicabile').length;
      const verified = items.filter(i => i.status === 'verificato').length;
      const pct = applicable > 0 ? Math.round((verified / applicable) * 100) : 100;
      return { text: `${label || chk.projectPhase || ''} · ${verified}/${applicable}`, progress: pct };
    };
    const techniciansOf = (chk?: CompanyDocumentChecklist) => (chk?.assignedCollaboratorIds || [])
      .map((id, i) => users.find(u => u.id === id)?.name || chk?.assignedCollaboratorNames?.[i])
      .filter(Boolean)
      .join(', ');
    const openPhaseChecklist = (chkId: string, applicant: EnterpriseEntity) => open(() => {
      setChecklistEntity(applicant);
      setPreferredChecklistId(chkId);
      setActiveTab('document-checklist');
    });

    // Progetti (i tecnici ricevono solo quelli in cui hanno una fase assegnata).
    for (const p of registryProjects) {
      const company = companyOf(p.companyVat);
      if (!company) continue;
      const current = projectOpenPhase(p);
      const target = current || p.phases[p.phases.length - 1];
      const currentChk = current ? registryChecklists.find(c => c.id === current.id) : undefined;
      const opened = parseCalcDate(p.createdAt);
      const closedAt = p.closure ? parseCalcDate(p.closure.at) : null;
      const techs = techniciansOf(currentChk);
      rows.push({
        key: p.id, at: opened, companyName: company.companyName, vatNumber: company.vatNumber,
        cells: [
          { text: p.title, kind: 'strong' },
          { text: projectStatusLabel(p.status, p.statusNumber), kind: p.status === 'chiuso_negativo' ? 'negative' : 'plain' },
          current ? progressCell(currentChk, current.label) : { text: '—' },
          dateCell(opened),
          closedAt ? dateCell(closedAt) : { text: '—', kind: 'date' },
          techs ? { text: techs, kind: 'person' } : current ? { text: 'Da assegnare', kind: 'warning' } : { text: '—' },
        ],
        // L'admin ha anche "Elimina"; per gli altri la riga si apre cliccandola.
        ...(currentUser.role === 'admin'
          ? {
              actions: [
                ...(target ? [{ label: 'Apri', icon: 'view' as const, onClick: openPhaseChecklist(target.id, company.applicant) }] : []),
                { label: 'Elimina', icon: 'delete' as const, danger: true, onClick: () => setProjectToDelete(p) },
              ],
            }
          : { onOpen: target ? openPhaseChecklist(target.id, company.applicant) : undefined }),
      });
    }

    // Check-list create prima dei progetti (fino alla migrazione).
    for (const chk of registryChecklists) {
      if (chk.projectId) continue;
      const company = companyOf(chk.companyVat);
      if (!company) continue;
      if (!seesAll && !(chk.assignedCollaboratorIds || []).includes(currentUser.id)) continue;
      const isClosedChk = chk.status === 'chiusa';
      const opened = parseCalcDate(chk.createdAt);
      const techs = techniciansOf(chk);
      rows.push({
        key: chk.id, at: opened, companyName: company.companyName, vatNumber: company.vatNumber,
        cells: [
          { text: chk.name, kind: 'strong' },
          { text: isClosedChk ? 'Chiuso' : 'Aperto' },
          progressCell(chk),
          dateCell(opened),
          isClosedChk ? dateCell(parseCalcDate(chk.closedAt)) : { text: '—', kind: 'date' },
          techs
            ? { text: techs, kind: 'person' }
            : { text: `${users.find(u => u.id === chk.createdByUserId)?.name || chk.createdByEmail || chk.consultantName || 'Non registrato'} (creatore)`, kind: 'person' },
        ],
        onOpen: openPhaseChecklist(chk.id, company.applicant),
      });
    }
    return {
      columns: [
        { label: 'Progetto', width: 'minmax(0,1.3fr)' },
        { label: 'Stato', width: 'minmax(0,1fr)' },
        { label: 'Fase in corso', width: 'minmax(0,1fr)' },
        { label: 'Aperto il', width: '6.5rem' },
        { label: 'Chiuso il', width: '6.5rem' },
        { label: 'Assegnato a', width: 'minmax(0,1fr)' },
      ],
      ...(currentUser.role === 'admin' ? { actionsWidth: '12rem' } : {}),
      rows,
    };
  };

  const registryTexts = {
    title: 'Progetti',
    description: hasFullAccess(currentUser)
      ? 'Progetti delle aziende del portfolio, dal più recente per data di apertura.'
      : 'Progetti a cui sei assegnato, dal più recente per data di apertura.',
    newLabel: 'Nuovo progetto',
    emptyText: hasFullAccess(currentUser) ? 'Nessun progetto per le aziende del portfolio.' : 'Nessun progetto assegnato a te.',
  };

  return (
    <div className="min-h-screen bg-[#F0F2EF] text-[#12202F] flex flex-col font-sans selection:bg-[#1F3A5F]/20 selection:text-[#12202F]">
      {projectToDelete && (
        <div className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-rose-700">Eliminare il progetto?</h3>
            <p className="text-slate-600">
              <strong className="text-slate-900">{projectToDelete.title}</strong> ({projectToDelete.companyName}) verrà eliminato con
              {' '}{projectToDelete.phases.length === 1 ? 'la sua fase' : `tutte le sue ${projectToDelete.phases.length} fasi`}, le check-list e la cronologia.
              L'operazione non si può annullare. I documenti dell'azienda (es. la visura) restano nella sua anagrafica.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={isDeletingProject} onClick={() => setProjectToDelete(null)} className="px-3.5 py-2 font-bold text-slate-600 hover:text-slate-900 cursor-pointer disabled:opacity-50">Annulla</button>
              <button type="button" disabled={isDeletingProject} onClick={handleConfirmDeleteProject} className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
                {isDeletingProject && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Elimina progetto
              </button>
            </div>
          </div>
        </div>
      )}

      {notification && (
        <div className="fixed top-4 right-4 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="bg-[#12202F] text-white text-xs font-semibold px-4 py-2.5 rounded-lg shadow-xl border border-[#B8862E]/50 flex items-center gap-2.5">
            <div className={`w-2 h-2 rounded-full ${notification.type === 'error' ? 'bg-rose-400' : notification.type === 'info' ? 'bg-sky-400' : 'bg-[#3C6E47]'} animate-pulse`} />
            <span className="font-sans">{notification.message}</span>
          </div>
        </div>
      )}

      <Header
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={(tab: MainNavTab) => {
          clearActiveEntities();
          setRegistryOpen(tab === 'document-checklist');
          setActiveTab(tab);
        }}
        onLogout={handleLogout}
        onOpenPersonalData={() => setIsPersonalDataModalOpen(true)}
        onOpenStorageSettings={() => setIsStorageSettingsOpen(true)}
        companiesCount={accessibleCompanies.length}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-4 lg:px-6 py-4">
        {currentUser.role === 'client' && myClientCompanies.length > 1 && currentClientCompany && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs bg-white border border-[#D6DCD4] rounded-lg px-3 py-2">
            <span className="text-slate-500">Azienda:</span>
            <strong className="text-[#12202F]">{currentClientCompany.name}</strong>
            <button type="button" onClick={() => chooseClientCompany(undefined)} className="ml-auto font-semibold text-[#1F3A5F] hover:underline cursor-pointer">Cambia azienda</button>
          </div>
        )}

        {activeTab === 'companies' && currentUser.role !== 'client' && (
          <CompaniesModule
            currentUser={currentUser}
            allUsers={users}
            companies={accessibleCompanies}
            onViewChecklist={handleViewChecklist}
            onAddCompany={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            onOpenDashboard={company => { setDashboardCompanyId(company.id); setActiveTab('client-dashboard'); }}
            onDeleteCompany={handleDeleteCompany}
          />
        )}

        {activeTab === 'client-dashboard' && (
          <ClientDashboardPage
            currentUser={currentUser}
            companies={currentUser.role === 'client' ? [] : accessibleCompanies}
            initialCompanyId={dashboardCompanyId}
            clientCompanyVat={clientCompanyVat}
          />
        )}

        {activeTab === 'bandi' && isStaff(currentUser) && (
          <BandiPage currentUser={currentUser} />
        )}

        {activeTab === 'tech-workload' && currentUser.role === 'admin' && (
          <TechWorkloadPage currentUser={currentUser} users={users} onOpenPhase={handleOpenProjectPhase} />
        )}

        {activeTab === 'admin-users' && hasFullAccess(currentUser) && (
          <UsersPanel
            currentUser={currentUser}
            users={users}
            companies={accessibleCompanies}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onUpdateCompany={handleUpdateCompany}
          />
        )}

        {showRegistry && (
          <CalculationsRegistry
            key="document-checklist"
            {...registryTexts}
            {...buildRegistry()}
            onNew={currentUser.role === 'collaboratore' ? undefined : () => setRegistryOpen(false)}
          />
        )}

        {activeTab === 'document-checklist' && !showRegistry && (
          <DocumentChecklistModule
            currentUser={currentUser}
            companies={accessibleCompanies}
            clientCompanyVat={clientCompanyVat}
            currentEntity={checklistEntity}
            onSwitchCompany={setChecklistEntity}
            preferredChecklistId={preferredChecklistId}
            onPreferredChecklistApplied={() => setPreferredChecklistId(undefined)}
            onAddCompanyToPortfolio={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            users={users}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onOpenChangePassword={() => setIsPersonalDataModalOpen(true)}
          />
        )}
      </main>

      <footer className="bg-[#12202F] text-slate-300 text-[11px] border-t border-[#253D57] py-3.5 mt-6 print:hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="font-serif font-bold text-white tracking-wide">AgevolyDoc</span>
            <span className="text-[#B8862E] font-bold">.</span>
            <span className="text-slate-300">Check-list documentali per la finanza agevolata.</span>
          </div>
        </div>
      </footer>

      <PersonalDataModal
        user={currentUser}
        isOpen={isPersonalDataModalOpen}
        initialTab="dati"
        onClose={() => setIsPersonalDataModalOpen(false)}
        onUpdateUser={handleUpdateUser}
        onSavePassword={handleSavePassword}
      />

      {isStorageSettingsOpen && currentUser.role === 'admin' && (
        <StorageSettingsModal onClose={() => setIsStorageSettingsOpen(false)} />
      )}

      <AccessLinkModal notices={accessLinkNotices} onClose={() => setAccessLinkNotices([])} />
    </div>
  );
}
