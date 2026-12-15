import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  DeMinimisAid, 
  EnterpriseEntity, 
  DeMinimisRegulation, 
  SimestVerificationInput,
  DeMinimisCalculationResult,
  SimestVerificationResult,
  ManagedCompany,
  SavedSimestAnalysis,
  SavedMccRatingAnalysis,
  MccRatingInput,
  SavedCompanySizeAnalysis,
  CompanySizeInput,
  CompanySizeClientRequest,
  MccRatingClientRequest,
  AppUser,
  CreditOperationType,
  PdfBrandingData,
  SavedDnshAssessment,
  DnshClientRequest,
} from './types';
import { DE_MINIMIS_REGULATIONS } from './data/deMinimisRegulations';
import { SIMEST_MEASURES } from './data/simestMeasures';
import { INITIAL_USERS, generateSecurePassword } from './data/initialUsers';
import { calculateDeMinimis } from './utils/deMinimisCalculations';
import { calculateSimestEligibility, createEmptySimestInput } from './utils/simestCalculations';
import { getMccSectorFromAteco, createEmptyMccRatingInput } from './utils/mccRatingCalculations';
import { createEmptyCompanySizeInput } from './utils/companySizeCalculations';
import { EMPTY_ENTITY, sortCompaniesForUser, isCompanyAccessibleToUser, isVatBelongingToUnauthorizedCompany, resolveOwnerForCompanyCreation, canUserDeleteCompany, resolveActingConsultantId, resolveScopingConsultantId, computeCompanyVisibleUserIds } from './utils/accessControl';
import { resolvePdfBranding } from './utils/pdfBranding';
import { buildOperationLock } from './utils/operationLocks';
import { fetchAllGroupAids } from './utils/rnaFetcher';
import { sendCredentialsEmail } from './utils/emailService';
import type { CompanySizeRequestRecipient } from './components/CompanySize/RequestCompanySizeClientModal';
import type { MccRatingRequestRecipient } from './components/MccRating/RequestMccRatingClientModal';
import type { DnshRequestRecipient } from './components/Dnsh/RequestDnshClientModal';
import { Header, MainNavTab } from './components/Header';
import { LoginPage } from './components/Auth/LoginPage';
import { ChangePasswordModal } from './components/Auth/ChangePasswordModal';
import { PersonalDataModal } from './components/Auth/PersonalDataModal';
import { PdfBrandingModal } from './components/Consultant/PdfBrandingModal';
import { StorageSettingsModal } from './components/Consultant/StorageSettingsModal';
import { SimestCircularAlertModal } from './components/Simest/SimestCircularAlertModal';
import { B2BOnboardingModal } from './components/Auth/B2BOnboardingModal';
import { AdminUsersPanel } from './components/Admin/AdminUsersPanel';
import { CollaboratorsPanel } from './components/Consultant/CollaboratorsPanel';
import { DeMinimisModule } from './components/DeMinimis/DeMinimisModule';
import { SimestModule } from './components/Simest/SimestModule';
import { MccRatingModule } from './components/MccRating/MccRatingModule';
import { CompanySizeModule } from './components/CompanySize/CompanySizeModule';
import { DocumentChecklistModule } from './components/Checklist/DocumentChecklistModule';
import { DnshModule } from './components/Dnsh/DnshModule';
import { CompaniesModule } from './components/Companies/CompaniesModule';
import { DossierModal } from './components/DossierModal';
import { CreditsHistoryModal } from './components/Credits/CreditsHistoryModal';
import { InsufficientCreditsModal } from './components/Credits/InsufficientCreditsModal';
import { AdminCreditPricingModal } from './components/Credits/AdminCreditPricingModal';
import { ExpiringCreditsWarningModal } from './components/Credits/ExpiringCreditsWarningModal';
import { StripeCreditTopupModal } from './components/Credits/StripeCreditTopupModal';
import { SupportRequestModal } from './components/Support/SupportRequestModal';
import { 
  checkCreditAvailability, 
  consumeCreditsForAction, 
  recordWelcomeCredits, 
  refundCreditsForAction,
  checkExpiringCreditsForConsultant,
  isCreditWarningDismissed,
  setCreditWarningDismissed,
  rechargeCreditsForConsultant,
  ExpiringCreditsSummary
} from './utils/creditsManager';
import { onAuthStateChanged, updatePassword } from 'firebase/auth';
import {
  auth,
  saveUserToFirestore,
  deleteUserFromFirestore,
  deleteRegisteredVatFromFirestore,
  saveRegisteredVatToFirestore,
  getUserFromFirestore,
  subscribeToUsers,
  subscribeToCompanies,
  saveCompanyToFirestore,
  clearCompanySizeFieldsInFirestore,
  deleteCompanyFromFirestore,
  logoutUser,
  loginWithEmail,
  resolveAppUserFromFirebaseUser,
  getRegisteredVatByEmailOrUid,
  provisionManagedAccount,
  getUnacknowledgedSimestCircularChanges,
  acknowledgeSimestCircularChanges,
  triggerSimestCircularCheck,
  SimestCircularChange,
  setCompanyOperationLock,
  saveSimestAnalysisToFirestore,
  deleteSimestAnalysisFromFirestore,
  saveDnshAssessmentToFirestore,
  deleteDnshAssessmentFromFirestore,
  setDnshAssessmentLock,
  saveDnshClientRequestToFirestore,
  saveDnshClientDraftToFirestore,
  confirmDnshClientRequestInFirestore,
  cancelDnshClientRequestInFirestore,
  rememberLastPersona
} from './firebase';
import { getSimestAnalysesList } from './utils/simestAnalyses';

const DEMINIMIS_STORAGE_KEY = 'deminimis_simest_suite_v1';
const SIMEST_STORAGE_KEY = 'fa_suite_simest_state_v1';
const MCC_STORAGE_KEY = 'fa_suite_mcc_state_v1';
const COMPANIES_STORAGE_KEY = 'fa_suite_managed_companies_v1';
const USERS_STORAGE_KEY = 'fa_suite_users_v1';
const CURRENT_USER_STORAGE_KEY = 'fa_suite_current_user_v1';
const DELETED_USERS_STORAGE_KEY = 'fa_suite_deleted_users_v1';

export function getDeletedUserIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_USERS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch (e) {
    console.error('Error parsing deleted users', e);
  }
  return new Set<string>();
}

export function addDeletedUserId(userId: string) {
  try {
    const set = getDeletedUserIds();
    set.add(userId);
    localStorage.setItem(DELETED_USERS_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Error saving deleted user ID', e);
  }
}

const INITIAL_COMPANIES: ManagedCompany[] = [];

export default function App() {
  const DEMO_USER_IDS = useMemo(() => new Set([
    'user_cons_rossi',
    'user_collab_rossi_gabriele',
    'user_collab_mario_gabriele',
    'user_collab_mario_rossi',
    'user_client_mario_edi',
    'user_client_mario_man',
    'user_cons_verdi',
    'user_collab_bianchi',
    'user_client_acme',
    'user_client_new'
  ]), []);

  const DEMO_COMPANY_IDS = useMemo(() => new Set([
    'company_baldacci_srl',
    'company_dori_pubblicita_srl',
    'edi_consulting_srl',
    'company_man_consulting_srl',
    'nuova_pratica_vuota',
    'pmi_manifattura_nord',
    'startup_sud_digitale',
    'azienda_limite_de_minimis'
  ]), []);

  // One-time automatic cleanup of all demo/sample companies and demo users from Firestore and LocalStorage
  useEffect(() => {
    const demoCompanyList = [
      'company_baldacci_srl',
      'company_dori_pubblicita_srl',
      'edi_consulting_srl',
      'company_man_consulting_srl',
      'nuova_pratica_vuota',
      'pmi_manifattura_nord',
      'startup_sud_digitale',
      'azienda_limite_de_minimis'
    ];
    demoCompanyList.forEach(id => {
      deleteCompanyFromFirestore(id).catch(() => {});
    });

    const demoUserList = [
      'user_cons_rossi',
      'user_collab_rossi_gabriele',
      'user_collab_mario_gabriele',
      'user_collab_mario_rossi',
      'user_client_mario_edi',
      'user_client_mario_man',
      'user_cons_verdi',
      'user_collab_bianchi',
      'user_client_acme',
      'user_client_new'
    ];
    demoUserList.forEach(uid => {
      addDeletedUserId(uid);
      deleteUserFromFirestore(uid).catch(() => {});
    });

    try {
      const savedComps = localStorage.getItem(COMPANIES_STORAGE_KEY);
      if (savedComps) {
        const parsed = JSON.parse(savedComps);
        if (Array.isArray(parsed)) {
          const clean = parsed.filter(c => !c.isSampleCompany && !demoCompanyList.includes(c.id) && !(c.tags && c.tags.includes('Dimostrativa')));
          localStorage.setItem(COMPANIES_STORAGE_KEY, JSON.stringify(clean));
        }
      }
      const savedUsers = localStorage.getItem(USERS_STORAGE_KEY);
      if (savedUsers) {
        const parsed = JSON.parse(savedUsers);
        if (Array.isArray(parsed)) {
          const cleanUsers = parsed.filter(u => !demoUserList.includes(u.id));
          localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(cleanUsers));
        }
      }
      // Purge demo credit lots and transactions from localStorage
      const savedLots = localStorage.getItem('agevoly_credit_lots_v1');
      if (savedLots) {
        const parsed = JSON.parse(savedLots);
        if (Array.isArray(parsed)) {
          const cleanLots = parsed.filter(l => l && !demoUserList.includes(l.consultantId));
          localStorage.setItem('agevoly_credit_lots_v1', JSON.stringify(cleanLots));
        }
      }
      const savedTxs = localStorage.getItem('agevoly_credit_transactions_v1');
      if (savedTxs) {
        const parsed = JSON.parse(savedTxs);
        if (Array.isArray(parsed)) {
          const cleanTxs = parsed.filter(t => t && !demoUserList.includes(t.consultantId) && !demoUserList.includes(t.performedByUserId));
          localStorage.setItem('agevoly_credit_transactions_v1', JSON.stringify(cleanTxs));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Users Management State
  const [users, setUsers] = useState<AppUser[]>(() => {
    const deletedIds = getDeletedUserIds();
    const demoIds = new Set([
      'user_cons_rossi',
      'user_collab_rossi_gabriele',
      'user_collab_mario_gabriele',
      'user_collab_mario_rossi',
      'user_client_mario_edi',
      'user_client_mario_man',
      'user_cons_verdi',
      'user_collab_bianchi',
      'user_client_acme',
      'user_client_new'
    ]);
    const saved = localStorage.getItem(USERS_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((u: AppUser) => !deletedIds.has(u.id) && !demoIds.has(u.id));
        }
      } catch (e) {
        console.error('Error parsing stored users', e);
      }
    }
    return INITIAL_USERS.filter(u => !deletedIds.has(u.id) && !demoIds.has(u.id));
  });

  // Current Logged-in User State
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => {
    const saved = localStorage.getItem(CURRENT_USER_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id && !parsed.id.startsWith('user_collab_') && !parsed.id.startsWith('user_client_') && parsed.id !== 'user_cons_rossi' && parsed.id !== 'user_cons_verdi') {
          return parsed;
        }
      } catch (e) {
        console.error('Error parsing current user', e);
      }
    }
    return null; // Prompt login if not authenticated; never auto-assume Admin
  });

  const usersRef = useRef(users);
  usersRef.current = users;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  // 'currentUser' e 'users' sono due stati separati: un accredito scritto lato server (es. un
  // pagamento Stripe confermato dal webhook, mentre l'utente sta gia' guardando la pagina) arriva
  // in tempo reale nell'array 'users' tramite il listener Firestore, ma senza questo effetto
  // 'currentUser' - da cui l'header legge il saldo crediti - resterebbe fermo all'ultimo valore
  // impostato da un'azione locale esplicita, mostrando un saldo vecchio anche quando il registro
  // (che legge 'users'/le transazioni direttamente) mostra gia' quello corretto.
  useEffect(() => {
    if (!currentUser) return;
    const freshUser = users.find(u => u.id === currentUser.id);
    if (freshUser && JSON.stringify(freshUser) !== JSON.stringify(currentUser)) {
      setCurrentUser(freshUser);
    }
  }, [users, currentUser]);

  // Save Users and CurrentUser to LocalStorage
  useEffect(() => {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
    }
  }, [currentUser]);

  // Forced password change modal for first-time login
  const [isForcedPasswordChangeOpen, setIsForcedPasswordChangeOpen] = useState(false);
  // On-demand personal data & security modal (replaces old password modal)
  const [isPersonalDataModalOpen, setIsPersonalDataModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  // Which tab the Personal Data modal opens on — switched to 'fatturazione' when the user is
  // redirected here to complete billing data before a credit purchase
  const [personalDataModalInitialTab, setPersonalDataModalInitialTab] = useState<'dati' | 'fatturazione'>('dati');
  const [isPdfBrandingModalOpen, setIsPdfBrandingModalOpen] = useState(false);
  const [isStorageSettingsOpen, setIsStorageSettingsOpen] = useState(false);

  // Ritorno dal consenso Google Drive (/?storage=connected|denied|error): mostra l'esito e riapre
  // le impostazioni, poi ripulisce l'indirizzo.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('storage');
    if (!outcome) return;
    window.history.replaceState({}, '', window.location.pathname);
    if (outcome === 'connected') showToast('Cloud collegato: i nuovi documenti verranno salvati lì.', 'success');
    else if (outcome === 'scope') showToast('Collegamento riuscito ma con permessi insufficienti: nella console Dropbox abilita i permessi files.content.read/write e files.metadata.read/write (scheda Permissions, poi Submit) e ricollega.', 'error');
    else if (outcome === 'denied') showToast('Collegamento al cloud annullato.', 'info');
    else showToast('Collegamento al cloud non riuscito. Riprova.', 'error');
    setIsStorageSettingsOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Circolari SIMEST modificate non ancora "viste" dall'admin: valorizzato al massimo una volta
  // per sessione (vedi effetto sotto), svuotato dopo la conferma.
  const [pendingCircularChanges, setPendingCircularChanges] = useState<SimestCircularChange[]>([]);
  const hasCheckedCircularChangesRef = useRef(false);

  // Check if current user must change password
  useEffect(() => {
    if (currentUser && currentUser.mustChangePassword) {
      setIsForcedPasswordChangeOpen(true);
    } else {
      setIsForcedPasswordChangeOpen(false);
    }
  }, [currentUser]);

  // Al primo accesso admin della sessione, verifica se qualche circolare SIMEST è stata
  // modificata dall'ultima volta che è stata "vista": la mail parte subito quando la modifica
  // viene rilevata dal controllo periodico lato server, questo avviso in app è un secondo
  // promemoria per chi non controlla la casella info@agevoly.it di frequente.
  useEffect(() => {
    if (currentUser?.role === 'admin' && !hasCheckedCircularChangesRef.current) {
      hasCheckedCircularChangesRef.current = true;
      getUnacknowledgedSimestCircularChanges()
        .then(changes => setPendingCircularChanges(changes))
        .catch(e => console.warn('Errore nel controllo circolari SIMEST modificate:', e));
    }
  }, [currentUser]);

  const handleAcknowledgeCircularChanges = async (measureIds: string[]) => {
    await acknowledgeSimestCircularChanges(measureIds);
    setPendingCircularChanges([]);
  };

  const [isCheckingSimestCirculars, setIsCheckingSimestCirculars] = useState(false);
  const handleCheckSimestCirculars = async () => {
    setIsCheckingSimestCirculars(true);
    try {
      const result = await triggerSimestCircularCheck();
      if (!result.success) {
        showToast(result.error || 'Errore durante la verifica delle circolari SIMEST.', 'error');
        return;
      }
      const changes = await getUnacknowledgedSimestCircularChanges();
      setPendingCircularChanges(changes);
      showToast(
        changes.length > 0
          ? `Verifica completata: ${changes.length} circolare/e modificata/e.`
          : 'Verifica completata: nessuna circolare modificata.',
        'success'
      );
    } finally {
      setIsCheckingSimestCirculars(false);
    }
  };

  // Global Navigation State
  const [activeTab, setActiveTab] = useState<MainNavTab>(() => {
    if (currentUser?.role === 'client') return 'document-checklist';
    return 'companies';
  });
  const [isDossierOpen, setIsDossierOpen] = useState(false);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Auto notification helper
  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3500);
  };

  // Managed Companies Portfolio State
  const [companies, setCompanies] = useState<ManagedCompany[]>(() => {
    const demoIds = new Set([
      'company_baldacci_srl',
      'company_dori_pubblicita_srl',
      'edi_consulting_srl',
      'company_man_consulting_srl',
      'nuova_pratica_vuota',
      'pmi_manifattura_nord',
      'startup_sud_digitale',
      'azienda_limite_de_minimis'
    ]);
    const saved = localStorage.getItem(COMPANIES_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const list = parsed.filter((c: ManagedCompany) => !c.isSampleCompany && !demoIds.has(c.id) && !(c.tags && c.tags.includes('Dimostrativa')));
          return list;
        }
      } catch (e) {
        console.error('Error parsing stored managed companies', e);
      }
    }
    return [];
  });

  // Save Companies to LocalStorage and clean obsolete fake data
  useEffect(() => {
    localStorage.setItem(COMPANIES_STORAGE_KEY, JSON.stringify(companies));
    try {
      // Remove any previously injected fake checklist for 08540520965
      const manVatKey = 'fa_suite_company_checklists_08540520965';
      const existingMan = localStorage.getItem(manVatKey);
      if (existingMan && (existingMan.includes('chk_man_simest_transizione') || existingMan.includes('chk_man_fondo_pmi'))) {
        localStorage.removeItem(manVatKey);
      }
    } catch {
      // ignore
    }
  }, [companies]);

  // Real-time Cloud Firestore synchronization for Managed Companies Portfolio (active only when authenticated in Firebase)
  useEffect(() => {
    let unsubscribeFirestore: (() => void) | null = null;
    const unsubscribeAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubscribeFirestore) {
        unsubscribeFirestore();
        unsubscribeFirestore = null;
      }
      if (fbUser) {
        unsubscribeFirestore = subscribeToCompanies((firestoreCompanies) => {
          if (firestoreCompanies) {
            const realFirestoreCompanies = firestoreCompanies.filter(c => !c.isSampleCompany && !DEMO_COMPANY_IDS.has(c.id) && !(c.tags && c.tags.includes('Dimostrativa')));
            setCompanies(prev => {
              const map = new Map<string, ManagedCompany>();
              // Firestore companies take precedence
              realFirestoreCompanies.forEach(c => map.set(c.id, c));
              // Preserve locally created companies not yet synced to Firestore
              prev.forEach(c => {
                if (!c.isSampleCompany && !DEMO_COMPANY_IDS.has(c.id) && !(c.tags && c.tags.includes('Dimostrativa'))) {
                  if (!map.has(c.id)) {
                    map.set(c.id, c);
                  }
                }
              });
              const nextList = Array.from(map.values());
              if (
                prev.length === nextList.length &&
                prev.every((c, idx) => c.id === nextList[idx]?.id && c.updatedAt === nextList[idx]?.updatedAt)
              ) {
                return prev;
              }
              return nextList;
            });
          }
        }, currentUser);
      }
    });
    return () => {
      if (unsubscribeFirestore) unsubscribeFirestore();
      unsubscribeAuth();
    };
  }, [DEMO_COMPANY_IDS, currentUser?.id, currentUser?.role]);

  // 1. De Minimis State (independent)
  const [entities, setEntities] = useState<EnterpriseEntity[]>([]);
  const [aids, setAids] = useState<DeMinimisAid[]>([]);

  const [currentRegulation, setCurrentRegulation] = useState<DeMinimisRegulation>(() => {
    return DE_MINIMIS_REGULATIONS.reg_2023_2831_generale;
  });

  const [referenceDate, setReferenceDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });

  const [simulatedAidEsl, setSimulatedAidEsl] = useState<number | undefined>(undefined);

  // 2. SIMEST State (independent)
  const [simestEntity, setSimestEntity] = useState<EnterpriseEntity>(EMPTY_ENTITY);
  const [simestInput, setSimestInput] = useState<SimestVerificationInput>(() => createEmptySimestInput());

  // 3. MCC Rating State (independent)
  const [mccEntity, setMccEntity] = useState<EnterpriseEntity>(EMPTY_ENTITY);
  const [mccRatingInput, setMccRatingInput] = useState<MccRatingInput>(() => createEmptyMccRatingInput());
  const [companySizeEntity, setCompanySizeEntity] = useState<EnterpriseEntity>(EMPTY_ENTITY);
  const [companySizeInput, setCompanySizeInput] = useState<CompanySizeInput>(() => createEmptyCompanySizeInput());

  // 4. Checklist Entity State
  const [checklistEntity, setChecklistEntity] = useState<EnterpriseEntity>(EMPTY_ENTITY);

  // 5. DNSH Checklist Entity State (input della valutazione gestito localmente in DnshModule)
  const [dnshEntity, setDnshEntity] = useState<EnterpriseEntity>(EMPTY_ENTITY);

  // Clear active entities across all modules when navigating via Header menu
  const clearActiveEntities = () => {
    setEntities([]);
    setAids([]);
    setSimulatedAidEsl(undefined);
    setSimestEntity(EMPTY_ENTITY);
    setSimestInput(createEmptySimestInput());
    setMccEntity(EMPTY_ENTITY);
    setMccRatingInput(createEmptyMccRatingInput());
    setCompanySizeEntity(EMPTY_ENTITY);
    setCompanySizeInput(createEmptyCompanySizeInput());
    setChecklistEntity(EMPTY_ENTITY);
    setDnshEntity(EMPTY_ENTITY);
  };

  // Real-time De Minimis Calculations
  const deMinimisCalculation: DeMinimisCalculationResult = useMemo(() => {
    return calculateDeMinimis(
      aids,
      entities,
      currentRegulation,
      referenceDate,
      simulatedAidEsl
    );
  }, [aids, entities, currentRegulation, referenceDate, simulatedAidEsl]);

  // Real-time SIMEST Calculations
  const simestResult: SimestVerificationResult = useMemo(() => {
    const measure = SIMEST_MEASURES[simestInput.measureId] || SIMEST_MEASURES.transizione_digitale_ecologica;
    return calculateSimestEligibility(measure, simestInput);
  }, [simestInput]);

  const mainApplicant = entities.find(e => e.isMainApplicant) || entities[0];

  // Collaborator IDs for current consultant
  const myCollaboratorIds = useMemo(() => {
    if (!currentUser || currentUser.role !== 'consulente') return [];
    return users
      .filter(u => u.role === 'collaboratore' && (u.parentConsultantId === currentUser.id || u.createdByUserId === currentUser.id))
      .map(u => u.id);
  }, [users, currentUser]);

  // Companies accessible to the currently logged in user (centralized RBAC policy)
  const accessibleCompanies = useMemo(() => {
    if (!currentUser) return [];
    return sortCompaniesForUser(companies.filter(c => isCompanyAccessibleToUser(c, currentUser, users)), currentUser);
  }, [companies, currentUser, users]);

  // Un client a cui è mai stata rivolta una richiesta di compilazione Dimensione d'Impresa
  // (pendente O già completata: una volta consegnato il calcolo l'accesso resta permanente in
  // sola lettura + PDF, seguendo anche eventuali aggiornamenti successivi del consulente) può
  // eccezionalmente raggiungere il tab 'company-size' (unico caso oltre a 'document-checklist'):
  // vedi il guard di navigazione sotto e il render condizionale del tab più in basso.
  const hasCompanySizeClientAccess = useMemo(() => {
    if (!currentUser || currentUser.role !== 'client') return false;
    return companies.some(c => c.companySizeRequest?.clientUserId === currentUser.id);
  }, [companies, currentUser]);

  // Stessa logica di hasCompanySizeClientAccess sopra, applicata al Rating MCC.
  const hasMccRatingClientAccess = useMemo(() => {
    if (!currentUser || currentUser.role !== 'client') return false;
    return companies.some(c => c.mccRatingRequest?.clientUserId === currentUser.id);
  }, [companies, currentUser]);

  // Stessa logica di hasCompanySizeClientAccess sopra, applicata al DNSH: qui la richiesta è per
  // singolo progetto (mappa dnshAssessmentRequests), ma basta che ne esista UNA indirizzata a
  // questo cliente (su una qualunque azienda) per concedere l'accesso al tab.
  const hasDnshClientAccess = useMemo(() => {
    if (!currentUser || currentUser.role !== 'client') return false;
    return companies.some(c => Object.values(c.dnshAssessmentRequests || {}).some(r => (r as DnshClientRequest | undefined)?.clientUserId === currentUser.id));
  }, [companies, currentUser]);

  // Personalizzazione intestazione PDF del consulente attivo (o del consulente titolare, per
  // collaboratori e client): risolta una sola volta qui e passata in giù a tutti i moduli che
  // generano un PDF, così ognuno la applica senza dover ricevere l'intera lista `users`.
  const activePdfBranding = useMemo(
    () => resolvePdfBranding(currentUser, users),
    [currentUser, users]
  );

  // Ensure client users are always redirected away from tabs they're not allowed on.
  useEffect(() => {
    if (currentUser?.role !== 'client') return;
    const allowedClientTabs: MainNavTab[] = ['document-checklist'];
    if (hasCompanySizeClientAccess) allowedClientTabs.push('company-size');
    if (hasMccRatingClientAccess) allowedClientTabs.push('mcc-rating');
    if (hasDnshClientAccess) allowedClientTabs.push('dnsh-checklist');
    if (!allowedClientTabs.includes(activeTab)) {
      setActiveTab('document-checklist');
    }
  }, [currentUser, activeTab, hasCompanySizeClientAccess, hasMccRatingClientAccess, hasDnshClientAccess]);

  // Global Access Control Security Guard: ensure current user cannot hold or view unauthorized company data
  useEffect(() => {
    if (!currentUser || currentUser.role === 'admin') return;

    // Guard De Minimis entities
    const activeDeMinimisVat = (entities[0]?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (activeDeMinimisVat && isVatBelongingToUnauthorizedCompany(activeDeMinimisVat, companies, accessibleCompanies)) {
      setEntities([]);
      setAids([]);
      setSimulatedAidEsl(undefined);
    }

    // Guard SIMEST entity
    const activeSimestVat = (simestEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (activeSimestVat && isVatBelongingToUnauthorizedCompany(activeSimestVat, companies, accessibleCompanies)) {
      setSimestEntity(EMPTY_ENTITY);
      setSimestInput(createEmptySimestInput());
    }

    // Guard MCC entity
    const activeMccVat = (mccEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (activeMccVat && isVatBelongingToUnauthorizedCompany(activeMccVat, companies, accessibleCompanies)) {
      setMccEntity(EMPTY_ENTITY);
      setMccRatingInput(createEmptyMccRatingInput());
    }

    // Guard Company Size entity
    const activeCompanySizeVat = (companySizeEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (activeCompanySizeVat && isVatBelongingToUnauthorizedCompany(activeCompanySizeVat, companies, accessibleCompanies)) {
      setCompanySizeEntity(EMPTY_ENTITY);
      setCompanySizeInput(createEmptyCompanySizeInput());
    }

    // Guard Checklist entity
    const activeChecklistVat = (checklistEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (activeChecklistVat && isVatBelongingToUnauthorizedCompany(activeChecklistVat, companies, accessibleCompanies)) {
      setChecklistEntity(EMPTY_ENTITY);
    }

    // Guard DNSH entity
    const activeDnshVat = (dnshEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (activeDnshVat && isVatBelongingToUnauthorizedCompany(activeDnshVat, companies, accessibleCompanies)) {
      setDnshEntity(EMPTY_ENTITY);
    }
  }, [currentUser, accessibleCompanies, companies, entities, simestEntity, mccEntity, companySizeEntity, checklistEntity, dnshEntity]);

  // User Actions Handlers
  const handleLogin = useCallback((user: AppUser) => {
    sessionStorage.removeItem('fa_manual_logout');
    clearActiveEntities();
    // Update lastLoginAt
    const updatedUser: AppUser = {
      ...user,
      lastLoginAt: new Date().toISOString(),
    };
    setUsers(prev => {
      const exists = prev.some(u => u.id === user.id);
      if (exists) {
        return prev.map(u => u.id === user.id ? updatedUser : u);
      }
      return [updatedUser, ...prev];
    });
    setCurrentUser(updatedUser);
    setActiveTab(user.role === 'client' ? 'document-checklist' : 'companies');
    // Ultimo profilo usato con questa email: al prossimo accesso si riparte da questo.
    rememberLastPersona(user.email, user.id);
    saveUserToFirestore(updatedUser).catch(e => console.warn('Firestore user login sync error', e));
    showToast(`Accesso effettuato con successo: Benvenuto ${user.name}!`, 'success');
  }, []);

  // Real-time Cloud Firestore synchronization for Users & Automatic Login Redirect
  useEffect(() => {
    let unsubscribeFirestore: (() => void) | null = null;
    let isMounted = true;

    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubscribeFirestore) {
        unsubscribeFirestore();
        unsubscribeFirestore = null;
      }
      if (fbUser) {
        let resolvedUser: AppUser | null = currentUserRef.current;
        // Automatic redirect into the app if user is authenticated in Firebase and not manually logged out
        if (!currentUserRef.current && sessionStorage.getItem('fa_manual_logout') !== 'true') {
          let userToLogin: AppUser | null = null;
          try {
            userToLogin = await getUserFromFirestore(fbUser.uid);
          } catch (e) {
            console.warn('Firestore fetch user in onAuthStateChanged:', e);
          }
          if (!userToLogin) {
            userToLogin = resolveAppUserFromFirebaseUser(fbUser, usersRef.current);
          }

          // Recover registered VAT if user is consultant but missing partitaIva
          if (userToLogin && userToLogin.role === 'consulente' && (!userToLogin.partitaIva || userToLogin.partitaIva.trim() === '')) {
            try {
              const regVat = await getRegisteredVatByEmailOrUid(fbUser.email, fbUser.uid);
              if (regVat && regVat.vatNumber) {
                userToLogin = {
                  ...userToLogin,
                  partitaIva: regVat.vatNumber,
                  name: regVat.userName || userToLogin.name,
                  isB2BVerified: true
                };
                saveUserToFirestore(userToLogin).catch(e => console.warn(e));
              }
            } catch (e) {
              console.warn('Auth state registered_vats recovery notice:', e);
            }
          }

          const isQualified =
            userToLogin.role === 'collaboratore' ||
            userToLogin.role === 'client' ||
            userToLogin.role === 'admin' ||
            (userToLogin.role === 'consulente' && Boolean(userToLogin.partitaIva && userToLogin.partitaIva.trim() !== ''));

          if (isQualified) {
            handleLogin(userToLogin);
            resolvedUser = userToLogin;
          }
        } else if (currentUserRef.current && fbUser.uid !== currentUserRef.current.id) {
          // Il profilo mostrato (ripreso dalla memoria locale) non è quello della sessione Firebase: se è
          // lo stesso utente (stessa email, ad esempio dopo il cambio di profilo o da un'altra scheda),
          // si segue la sessione. Un profilo di un'altra email (prova da amministratore) resta com'è.
          try {
            const tokenResult = await fbUser.getIdTokenResult();
            const sessionEmail = String(fbUser.email || (tokenResult.claims as any)?.personaEmail || '').trim().toLowerCase();
            const shownEmail = String(currentUserRef.current.email || '').trim().toLowerCase();
            if (sessionEmail && sessionEmail === shownEmail) {
              const sessionUser = await getUserFromFirestore(fbUser.uid);
              if (sessionUser && sessionUser.status !== 'sospeso') {
                handleLogin(sessionUser);
                resolvedUser = sessionUser;
              }
            }
          } catch (e) {
            console.warn('Allineamento al profilo della sessione non riuscito:', e);
          }
        }

        // resolvedUser è passato esplicitamente: senza, subscribeToUsers cade sempre sul ramo
        // "directory completa" (query non filtrata), che le regole Firestore rifiutano per chi
        // non è admin — per un consulente/collaboratore/cliente il listener falliva silenziosamente
        // e la lista `users` restava quella salvata localmente nel browser, mai risincronizzata.
        unsubscribeFirestore = subscribeToUsers((firestoreUsers) => {
          if (firestoreUsers) {
            const deletedIds = getDeletedUserIds();
            const validFirestore = firestoreUsers.filter(u => !deletedIds.has(u.id) && !DEMO_USER_IDS.has(u.id));
            setUsers(prev => {
              const map = new Map<string, AppUser>();
              validFirestore.forEach(u => {
                const existing = prev.find(p => p.id === u.id);
                if ((!u.password || u.password === '••••••••') && existing?.password && existing.password !== '••••••••') {
                  map.set(u.id, { ...u, password: existing.password });
                } else {
                  map.set(u.id, u);
                }
              });
              // Keep unsynced local users, initial admin, and active users. L'unica eccezione e'
              // il seed 'user_admin_gabriele' precaricato nel codice (data/initialUsers.ts): una
              // volta che esiste un vero documento admin su Firestore per c.gabriele@gmail.com,
              // questo doppione legacy va scartato invece di essere conservato per sempre.
              const hasRealFirestoreAdmin = validFirestore.some(
                u => u.role === 'admin' && u.email.toLowerCase() === 'c.gabriele@gmail.com'
              );
              prev.forEach(u => {
                if (u.id === 'user_admin_gabriele' && hasRealFirestoreAdmin) {
                  return;
                }
                if (!deletedIds.has(u.id) && !map.has(u.id)) {
                  map.set(u.id, u);
                }
              });
              const nextList = Array.from(map.values());
              if (
                prev.length === nextList.length &&
                prev.every((u, idx) => 
                  u.id === nextList[idx]?.id && 
                  u.password === nextList[idx]?.password &&
                  u.status === nextList[idx]?.status &&
                  u.name === nextList[idx]?.name &&
                  u.credits === nextList[idx]?.credits &&
                  u.lastLoginAt === nextList[idx]?.lastLoginAt
                )
              ) {
                return prev;
              }
              return nextList;
            });
          }
        }, resolvedUser);
      }
    });

    return () => {
      isMounted = false;
      if (unsubscribeFirestore) unsubscribeFirestore();
      unsubscribeAuth();
    };
  }, [handleLogin]);

  const handleLogout = () => {
    clearActiveEntities();
    sessionStorage.setItem('fa_manual_logout', 'true');
    setCurrentUser(null);
    logoutUser().catch(e => console.warn('Firebase logout notice:', e));
    showToast('Disconnessione effettuata.', 'info');
  };

  const handleSwitchUser = (targetUser: AppUser) => {
    clearActiveEntities();
    setCurrentUser(targetUser);
    setActiveTab(targetUser.role === 'client' ? 'document-checklist' : 'companies');
    showToast(`Sessione passata a: ${targetUser.name} (${targetUser.role})`, 'info');
  };

  const handleSavePassword = async (newPassword: string) => {
    if (!currentUser) return;
    const now = new Date().toISOString();
    const updatedUser: AppUser = {
      ...currentUser,
      password: newPassword,
      initialPassword: undefined, // Clear temporary password
      mustChangePassword: false,
      lastPasswordChangeDate: now,
    };

    // 1. Update React state immediately
    setUsers(prev => prev.map(u => u.id === currentUser.id ? updatedUser : u));
    setCurrentUser(updatedUser);
    setIsForcedPasswordChangeOpen(false);
    setIsChangePasswordModalOpen(false);

    // 2. Persist in LocalStorage so session and next logins work seamlessly
    try {
      localStorage.setItem('fa_suite_current_user_v1', JSON.stringify(updatedUser));
      const rawUsers = localStorage.getItem('fa_suite_users_v1');
      const list: AppUser[] = rawUsers ? JSON.parse(rawUsers) : [];
      const idMap = new Map<string, AppUser>();
      if (Array.isArray(list)) {
        list.forEach(u => idMap.set(u.id, u));
      }
      idMap.set(updatedUser.id, updatedUser);
      localStorage.setItem('fa_suite_users_v1', JSON.stringify(Array.from(idMap.values())));
      localStorage.removeItem('fa_last_temp_pwd_' + (updatedUser.email || '').toLowerCase().trim());
      localStorage.removeItem('fa_last_temp_pwd');
    } catch (e) {
      console.warn('LocalStorage save error in handleSavePassword:', e);
    }

    // 3. Persist to server auth registry (invalidates temporary password and stores active personal password)
    let serverChangedPassword = false;
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const changeRes = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          userId: updatedUser.id,
          email: updatedUser.email,
          newPassword: newPassword,
        })
      });
      serverChangedPassword = changeRes.ok;
    } catch (e) {
      console.warn('Server change-password sync notice:', e);
    }

    // 4. Persist to Firestore and Firebase Auth
    saveUserToFirestore(updatedUser).catch(e => console.warn('Firestore password change sync error', e));
    if (auth.currentUser) {
      const sessionEmail = auth.currentUser.email;
      if (serverChangedPassword && sessionEmail) {
        // Il server cambia la password con l'SDK Admin, che revoca le sessioni aperte (compresa questa):
        // senza un nuovo accesso la sessione Firebase si chiude da sola e ogni operazione che passa dal
        // server (invio inviti, caricamenti...) fallisce con "Bearer token mancante". Si riapre subito
        // con la nuova password. Le sessioni profilo (nessuna email) non sono toccate dalla revoca.
        loginWithEmail(sessionEmail, newPassword).catch(e => console.warn('Riapertura sessione dopo cambio password non riuscita:', e));
      } else if (!serverChangedPassword) {
        updatePassword(auth.currentUser, newPassword).catch(e => console.warn('Firebase auth updatePassword notice:', e));
      }
    }
    showToast('Password aggiornata con successo.', 'success');
  };

  const handleAddUser = (newUser: AppUser) => {
    const finalUser: AppUser = {
      ...newUser,
      credits: newUser.credits !== undefined ? newUser.credits : (newUser.role === 'consulente' ? 50 : undefined)
    };
    setUsers(prev => [finalUser, ...prev]);
    saveUserToFirestore(finalUser).catch(e => console.warn('Firestore new user sync error', e));
    // Collaboratori e client creati per conto altrui (Check-list Documentale, richiesta Calcolo
    // Dimensione al cliente) non hanno mai avuto un account Firebase Auth reale, solo il
    // documento Firestore users/{id} con una password in chiaro — per questo il login falliva
    // con "Nessun account trovato" da qualunque sessione diversa da quella che li ha creati
    // (vedi provision-managed-account in server.ts). Best-effort e non bloccante qui: alcuni
    // flussi (CollaboratorsPanel) già chiamano provisionManagedAccount in modo sincrono PRIMA di
    // questo punto per poter mostrare un errore bloccante e rimborsare i crediti; questa chiamata
    // aggiuntiva è idempotente e serve da rete di sicurezza per gli altri flussi (inviti
    // Check-list, richiesta Calcolo Dimensione al cliente) che oggi non hanno alcun provisioning.
    if ((finalUser.role === 'client' || finalUser.role === 'collaboratore') && (finalUser.password || finalUser.initialPassword)) {
      provisionManagedAccount({
        uid: finalUser.id,
        email: finalUser.email,
        password: finalUser.password || finalUser.initialPassword || '',
        name: finalUser.name,
        role: finalUser.role
      }).then(result => {
        if (!result.success) {
          console.warn('Provisioning account Firebase Auth non riuscito per', finalUser.email, result.error);
        }
      }).catch(e => console.warn('Errore provisioning account Firebase Auth:', e));
    }
    if (finalUser.role === 'consulente' && (finalUser.credits ?? 0) > 0) {
      try {
        recordWelcomeCredits(finalUser, finalUser.credits || 50);
      } catch (e) {
        console.warn('Error recording welcome credits:', e);
      }
    }
    showToast(`Utente "${finalUser.name}" (${finalUser.role}) creato con successo. Crediti: ${finalUser.credits ?? '-'}`, 'success');
  };

  const handleUpdateUser = (updatedUser: AppUser, silent = false) => {
    setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
    if (currentUser && currentUser.id === updatedUser.id) {
      setCurrentUser(updatedUser);
    }
    saveUserToFirestore(updatedUser).catch(e => console.warn('Firestore user update sync error', e));
    if (!silent) {
      showToast(`Utente "${updatedUser.name}" aggiornato con successo.`, 'success');
    }
  };

  const handleSavePdfBranding = (branding: PdfBrandingData) => {
    if (!currentUser) return;
    handleUpdateUser({ ...currentUser, pdfBranding: branding }, true);
  };

  // Mandatory B2B Qualification Check:
  // Only independent Consultants ('consulente') without a registered Partita IVA must complete Studio onboarding.
  // Collaborators ('collaboratore') belong to an already registered consultant/studio and do not register a new studio.
  // Clients ('client') and Admins ('admin') are also excluded from Studio onboarding.
  const isB2BOnboardingNeeded = Boolean(
    currentUser &&
    currentUser.role === 'consulente' &&
    currentUser.email?.toLowerCase() !== 'c.gabriele@gmail.com' &&
    (!currentUser.partitaIva || currentUser.partitaIva.trim() === '')
  );

  const handleCompleteB2BOnboarding = async (updatedUser: AppUser) => {
    setUsers(prev => {
      const exists = prev.some(u => u.id === updatedUser.id);
      if (exists) {
        return prev.map(u => u.id === updatedUser.id ? updatedUser : u);
      }
      return [updatedUser, ...prev];
    });
    setCurrentUser(updatedUser);
    try {
      await saveUserToFirestore(updatedUser);
      if (updatedUser.partitaIva) {
        await saveRegisteredVatToFirestore(
          updatedUser.partitaIva,
          updatedUser.id,
          updatedUser.email,
          updatedUser.name
        );
      }
    } catch (e) {
      console.warn('Error syncing B2B onboarding user to Firestore:', e);
    }
    showToast(`Qualificazione completata con successo: benvenuto ${updatedUser.name}!`, 'success');
  };

  // Credit operation and modal states
  const [isCreditsHistoryOpen, setIsCreditsHistoryOpen] = useState(false);
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);
  const [isStripeTopupModalOpen, setIsStripeTopupModalOpen] = useState(false);
  const [isSupportRequestModalOpen, setIsSupportRequestModalOpen] = useState(false);
  // Quando la ricarica crediti apre il modulo Dati di Fatturazione perche' incompleto, questo
  // flag ricorda di far tornare l'utente alla finestra di ricarica alla chiusura del modulo,
  // invece di lasciarlo semplicemente sulla schermata principale.
  const [reopenStripeTopupAfterBilling, setReopenStripeTopupAfterBilling] = useState(false);
  const [insufficientCreditsModal, setInsufficientCreditsModal] = useState<{
    isOpen: boolean;
    operation: CreditOperationType;
    requiredCredits: number;
    availableCredits: number;
    consultantName: string;
    isCollaborator: boolean;
  } | null>(null);

  // Expiring credits warning modal (36-month validity rule, 30-day imminent warning)
  const [isExpiringCreditsWarningOpen, setIsExpiringCreditsWarningOpen] = useState(false);
  const [expiringCreditsSummary, setExpiringCreditsSummary] = useState<ExpiringCreditsSummary | null>(null);
  const checkedConsultantLoginRef = useRef<string | null>(null);

  // Handle Stripe Checkout return redirect (?stripe_payment=success / cancel)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stripePayment = params.get('stripe_payment');
    const sessionId = params.get('session_id');

    if (stripePayment === 'cancel') {
      showToast('Pagamento annullato. Nessun addebito è stato effettuato.', 'info');
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState(null, '', cleanUrl);
      return;
    }

    if (stripePayment === 'success' && sessionId) {
      fetch(`/api/stripe/verify-session?session_id=${encodeURIComponent(sessionId)}`)
        .then(res => res.json())
        .then(data => {
          if (data.success && data.creditsToAdd && data.consultantId) {
            const pkgName = data.session?.metadata?.packageName || 'Pacchetto Crediti';
            const amountPaid = data.session?.amount_total ? data.session.amount_total / 100 : 0;

            const rechargeRes = rechargeCreditsForConsultant({
              consultantId: data.consultantId,
              creditsToAdd: data.creditsToAdd,
              amountPaidEuros: amountPaid,
              paymentReference: sessionId,
              packageName: pkgName,
              allUsers: users,
              onUpdateUser: (updated) => handleUpdateUser(updated, true),
              notes: `Ricarica Stripe completata con successo: ${pkgName} (+${data.creditsToAdd} crediti)`
            });

            if (rechargeRes.success) {
              showToast(`Ricarica completata! +${data.creditsToAdd} crediti accreditati con successo al tuo Studio.`, 'success');
            }
          }
        })
        .catch(err => {
          console.warn('Errore verifica sessione Stripe:', err);
        })
        .finally(() => {
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState(null, '', cleanUrl);
        });
    }
  }, [users]);

  // Check expiring credits on consultant access: "quando ci sono crediti in scadenza dopo meno di 30 giorni, il consulente, e solo lui, ad ogni accesso alla piattaforma deve ricevere una finestra di warning della scadenza imminente con la possibilità di cliccare una check box 'Non mostrare più questo messaggio'"
  useEffect(() => {
    if (!currentUser) {
      checkedConsultantLoginRef.current = null;
      setIsExpiringCreditsWarningOpen(false);
      return;
    }

    // Strictly consultant only
    if (currentUser.role === 'consulente') {
      if (checkedConsultantLoginRef.current !== currentUser.id) {
        checkedConsultantLoginRef.current = currentUser.id;

        const summary = checkExpiringCreditsForConsultant(currentUser.id, 30);
        if (summary.hasExpiringCredits) {
          const isDismissed = isCreditWarningDismissed(currentUser, summary.expiringLots);
          if (!isDismissed) {
            setExpiringCreditsSummary(summary);
            setIsExpiringCreditsWarningOpen(true);
          }
        }
      }
    } else {
      checkedConsultantLoginRef.current = null;
      setIsExpiringCreditsWarningOpen(false);
    }
  }, [currentUser]);

  const handleCloseExpiringCreditsWarning = (dontShowAgain: boolean) => {
    if (dontShowAgain && currentUser && expiringCreditsSummary) {
      setCreditWarningDismissed(
        currentUser, 
        true, 
        expiringCreditsSummary.expiringLots, 
        (u) => handleUpdateUser(u, true)
      );
    }
    setIsExpiringCreditsWarningOpen(false);
  };

  const handleCheckCreditAvailability = (operation: CreditOperationType): boolean => {
    if (!currentUser) return false;
    const check = checkCreditAvailability(operation, currentUser, users);
    if (!check.canProceed) {
      setInsufficientCreditsModal({
        isOpen: true,
        operation,
        requiredCredits: check.cost,
        availableCredits: check.availableCredits,
        consultantName: check.consultantName,
        isCollaborator: currentUser.role === 'collaboratore',
      });
      return false;
    }
    return true;
  };

  const handleRefundCreditOperation = (
    amountOrOp: number | CreditOperationType,
    reason: string,
    options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }
  ): void => {
    if (!currentUser) return;
    const res = refundCreditsForAction(
      amountOrOp,
      currentUser,
      users,
      (u) => handleUpdateUser(u, true),
      reason,
      options
    );
    if (res.refundedAmount > 0) {
      showToast(`Crediti ripristinati: +${res.refundedAmount} crediti rimborsati sul portafoglio.`, 'info');
    }
  };

  const handlePerformCreditOperation = (
    operation: CreditOperationType,
    options?: { companyName?: string; companyVat?: string; notes?: string }
  ): boolean => {
    if (!currentUser) return false;

    // 1. Check availability
    const check = checkCreditAvailability(operation, currentUser, users);
    if (!check.canProceed) {
      setInsufficientCreditsModal({
        isOpen: true,
        operation,
        requiredCredits: check.cost,
        availableCredits: check.availableCredits,
        consultantName: check.consultantName,
        isCollaborator: currentUser.role === 'collaboratore',
      });
      return false;
    }

    // 2. If user is admin (exempt), no deduction needed
    if (check.isExempt) {
      return true;
    }

    // 3. Consume credits
    const result = consumeCreditsForAction(
      operation,
      currentUser,
      users,
      (u) => handleUpdateUser(u, true),
      options
    );

    if (!result.success) {
      setInsufficientCreditsModal({
        isOpen: true,
        operation,
        requiredCredits: result.cost,
        availableCredits: result.remainingCredits,
        consultantName: check.consultantName,
        isCollaborator: currentUser.role === 'collaboratore',
      });
      return false;
    }

    return true;
  };

  const handleDeleteUser = (userId: string) => {
    const userToRemove = users.find(u => u.id === userId);
    addDeletedUserId(userId);
    setUsers(prev => prev.filter(u => u.id !== userId));

    // Permanently delete from Firestore
    deleteUserFromFirestore(userId).catch(e => console.warn('Firestore delete user sync error', e));

    // Unassign from any companies that were shared with this user
    setCompanies(prev => prev.map(comp => {
      let changed = false;
      let newShared = comp.sharedWithCollaboratorIds;
      if (newShared && newShared.includes(userId)) {
        newShared = newShared.filter(id => id !== userId);
        changed = true;
      }
      if (changed) {
        const updated = { ...comp, sharedWithCollaboratorIds: newShared, updatedAt: new Date().toISOString() };
        saveCompanyToFirestore(updated, users).catch(e => console.warn('Company unshare on user delete error', e));
        return updated;
      }
      return comp;
    }));

    if (userToRemove?.partitaIva) {
      deleteRegisteredVatFromFirestore(userToRemove.partitaIva).catch(e => console.warn('Registered VAT delete sync error', e));
    }

    showToast(`Utente ${userToRemove?.name || ''} eliminato definitivamente dal sistema.`, 'info');
  };

  // Full wipe of current user account and all associated data (companies, collaborators, clients, operations, credits)
  const handleDeleteCurrentUserAccount = () => {
    if (!currentUser) return;
    const currentUserId = currentUser.id;
    const currentUserEmail = currentUser.email.toLowerCase().trim();

    // 1. Identify all companies belonging to this user / studio (or admin if this user was admin)
    const isGabrieleAccount = currentUserEmail === 'c.gabriele@gmail.com' || currentUserEmail === 'c.gabriele.shop@gmail.com';
    const companiesToDelete = companies.filter(c => 
      c.ownerId === currentUserId ||
      c.consultantId === currentUserId ||
      c.addedByUserId === currentUserId ||
      (c.ownerEmail && c.ownerEmail.toLowerCase().trim() === currentUserEmail) ||
      (isGabrieleAccount && (
        c.addedByUserRole === 'admin' ||
        c.ownerId === 'user_admin_gabriele' ||
        c.ownerId === 'dYKjSkFMIccnXaIxdynF2eR67Wi2' ||
        c.addedByUserId === 'user_admin_gabriele' ||
        c.addedByUserId === 'dYKjSkFMIccnXaIxdynF2eR67Wi2'
      ))
    );
    const deletedCompanyIds = new Set(companiesToDelete.map(c => c.id));
    const deletedCompanyVats = new Set<string>();
    companiesToDelete.forEach(c => {
      const v1 = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const v2 = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      if (v1) deletedCompanyVats.add(v1);
      if (v2) deletedCompanyVats.add(v2);
    });

    // 2. Identify collaborator and client users belonging to this user or to deleted companies
    const usersToDelete = users.filter(u => 
      u.id === currentUserId ||
      u.parentConsultantId === currentUserId ||
      u.createdByUserId === currentUserId ||
      (u.email && u.email.toLowerCase().trim() === currentUserEmail) ||
      (isGabrieleAccount && (u.id === 'user_admin_gabriele' || u.email.toLowerCase().trim() === 'c.gabriele@gmail.com')) ||
      (u.assignedCompanyVat && deletedCompanyVats.has(u.assignedCompanyVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '')))
    );
    const deletedUserIds = new Set(usersToDelete.map(u => u.id));

    // 3. Remove users from state and permanently delete from Firestore & server registry
    usersToDelete.forEach(u => addDeletedUserId(u.id));
    setUsers(prevUsers => prevUsers.filter(u => !deletedUserIds.has(u.id)));
    usersToDelete.forEach(u => {
      deleteUserFromFirestore(u.id).catch(e => console.warn('Firestore user wipe notice:', e));
      if (u.partitaIva) {
        deleteRegisteredVatFromFirestore(u.partitaIva).catch(e => console.warn('Registered VAT wipe error:', e));
      }
    });
    if (currentUser.partitaIva) {
      deleteRegisteredVatFromFirestore(currentUser.partitaIva).catch(e => console.warn('Registered VAT wipe error:', e));
    }
    if (isGabrieleAccount) {
      deleteRegisteredVatFromFirestore('01862830492').catch(e => console.warn('Registered VAT wipe error:', e));
      deleteUserFromFirestore('user_admin_gabriele').catch(e => console.warn('Firestore user wipe notice:', e));
    }

    // Call server API to purge from server password registry
    auth.currentUser?.getIdToken().then(idToken => fetch('/api/auth/delete-registry-user', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
      },
      body: JSON.stringify({ email: currentUserEmail })
    })).catch(e => console.warn('Server delete registry error:', e));

    // 4. Remove companies from state and sync Firestore
    setCompanies(prevCompanies => prevCompanies.filter(c => !deletedCompanyIds.has(c.id)));
    companiesToDelete.forEach(c => {
      deleteCompanyFromFirestore(c.id).catch(e => console.warn('Firestore company wipe notice:', e));
    });

    // 5. Clean up localStorage items (company checklists, custom templates, credit lots, transactions, companies)
    try {
      localStorage.removeItem(COMPANIES_STORAGE_KEY);
      localStorage.removeItem('fa_suite_managed_companies_v1');
      localStorage.removeItem('fa_suite_managed_companies');
      deletedCompanyVats.forEach(vat => {
        if (vat) {
          localStorage.removeItem(`fa_suite_company_checklists_${vat}`);
        }
      });

      // Filter credit lots
      const savedLotsRaw = localStorage.getItem('agevoly_credit_lots_v1');
      if (savedLotsRaw) {
        try {
          const lots = JSON.parse(savedLotsRaw);
          if (Array.isArray(lots)) {
            const filteredLots = lots.filter((l: any) => l.consultantId !== currentUserId);
            localStorage.setItem('agevoly_credit_lots_v1', JSON.stringify(filteredLots));
          }
        } catch (e) {
          console.warn(e);
        }
      }

      // Filter credit transactions
      const savedTxRaw = localStorage.getItem('agevoly_credit_transactions_v1');
      if (savedTxRaw) {
        try {
          const txs = JSON.parse(savedTxRaw);
          if (Array.isArray(txs)) {
            const filteredTxs = txs.filter((t: any) => t.consultantId !== currentUserId && t.userId !== currentUserId);
            localStorage.setItem('agevoly_credit_transactions_v1', JSON.stringify(filteredTxs));
          }
        } catch (e) {
          console.warn(e);
        }
      }
    } catch (storageErr) {
      console.warn('LocalStorage cleanup error upon user deletion:', storageErr);
    }

    // 6. Logout and reset auth session
    sessionStorage.setItem('fa_manual_logout', 'true');
    localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
    localStorage.removeItem('fa_suite_currentUser_v1');
    logoutUser().catch(e => console.warn('Firebase logout notice:', e));
    setCurrentUser(null);
    setIsPersonalDataModalOpen(false);
    setIsChangePasswordModalOpen(false);

    showToast("Utenza e tutti i dati correlati (aziende, collaboratori, clienti e operazioni pregresse) sono stati eliminati definitivamente.", 'success');
  };

  // Helper to synchronize active calculation session into the Managed Companies Portfolio
  const syncCompanyToPortfolioIfExisting = (
    applicant: EnterpriseEntity,
    related: EnterpriseEntity[],
    currentAids: DeMinimisAid[],
    currentSimest?: SimestVerificationInput,
    isAnalysisCompleted = false,
    // Normalmente il regime da salvare è quello attivo nello state React (currentRegulation).
    // Va però passato esplicitamente da chi cambia azienda E regime nella stessa azione (vedi
    // handleSwitchCompany): un setCurrentRegulation appena chiamato non è ancora visibile in
    // questa chiusura nello stesso giro di funzione, quindi leggerlo da currentRegulation qui
    // scriverebbe il regime della azienda PRECEDENTE su quella nuova.
    regulationIdOverride?: string
  ) => {
    if (!applicant || !applicant.vatNumber || !currentUser) return;
    const cleanVat = applicant.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanVat) return;

    const now = new Date().toISOString();

    const existing = sortCompaniesForUser(companies, currentUser).find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const isVatMatch = cVat === cleanVat || appVat === cleanVat;
      if (!isVatMatch) return false;

      // Verify that this company record belongs to the current user / team
      if (currentUser.role === 'admin') {
        return true;
      }
      if (currentUser.role === 'consulente') {
        return c.ownerId === currentUser.id || c.ownerEmail === currentUser.email || c.consultantId === currentUser.id || (c.ownerId && myCollaboratorIds.includes(c.ownerId));
      }
      if (currentUser.role === 'collaboratore') {
        return c.ownerId === currentUser.id || c.ownerEmail === currentUser.email || (Array.isArray(c.sharedWithCollaboratorIds) && c.sharedWithCollaboratorIds.includes(currentUser.id));
      }
      return false;
    });

    if (!existing) return;

    // Once the user has manually corrected the ATECO code, a fresh external lookup (RNA,
    // registro imprese) must never silently overwrite it again — neither the top-level
    // field nor the nested applicant snapshot that some modules read as a fallback.
    const resolvedAtecoCode = existing.atecoManuallySet
      ? existing.atecoCode
      : (applicant.atecoCode && applicant.atecoCode.trim() !== '' && applicant.atecoCode !== 'Non trovato')
        ? applicant.atecoCode
        : existing.atecoCode;

    const updatedCompany: ManagedCompany = {
      ...existing,
      companyName: applicant.companyName || existing.companyName,
      vatNumber: applicant.vatNumber || existing.vatNumber,
      city: applicant.city || existing.city,
      atecoCode: resolvedAtecoCode,
      // Codice fiscale ricavato dall'analisi De Minimis (P.IVA con aiuti RNA, o confermato per nome):
      // non sostituisce quello già salvato.
      ...(!existing.fiscalCode && applicant.fiscalCode ? { fiscalCode: applicant.fiscalCode } : {}),
      applicant: {
        ...existing.applicant,
        ...applicant,
        atecoCode: resolvedAtecoCode,
      },
      relatedEntities: related,
      aids: currentAids,
      simestInput: currentSimest || existing.simestInput,
      // Il regime De Minimis è una caratteristica del SETTORE di questa specifica azienda
      // (agricoltura/pesca/generale/SIEG), non un interruttore globale di sessione: va salvato
      // sull'azienda stessa, altrimenti selezionarlo per un'azienda cambiava (solo a schermo, mai
      // salvato) il calcolo mostrato per TUTTE le aziende del portfolio.
      regulationId: regulationIdOverride || currentRegulation.id,
      lastAnalysisDate: isAnalysisCompleted ? now : existing.lastAnalysisDate,
      updatedAt: now,
    };

    setCompanies(prev => prev.map(c => c.id === updatedCompany.id ? updatedCompany : c));
    // Bug corretto: questa sincronizzazione aggiornava finora SOLO lo stato locale in memoria,
    // senza mai scrivere su Firestore — un aggiornamento del calcolo De Minimis per un'azienda già
    // in portfolio (compreso il regime appena aggiunto) non veniva mai persistito, e sarebbe stato
    // sovrascritto silenziosamente dalla prossima sincronizzazione Firestore di qualunque utente.
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore sync De Minimis company error', e));
  };

  // Switch active company from VAT quick lookup. `freshCalcRegulationId` arrives only from a
  // calculation the user just explicitly ran (Nuovo Calcolo/Aggiorna): the regulation selected in
  // the dropdown at that moment, which must now become the one actually applied/displayed/saved.
  // Without it, this same function also fires for plain "switch to a different company" moves
  // (typing a VAT, picking one from the dropdown, opening from the portfolio card), where instead
  // the TARGET company's own saved regulation must be restored.
  const handleSwitchCompany = (newApplicant: EnterpriseEntity, newAids: DeMinimisAid[], freshCalcRegulationId?: string) => {
    const oldCleanVat = (mainApplicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const switchCleanVat = (newApplicant.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const isActuallyDifferentCompany = Boolean(oldCleanVat) && oldCleanVat !== switchCleanVat;

    setEntities([newApplicant]);
    setAids(newAids);
    setSimulatedAidEsl(undefined);

    let resolvedRegulationId = freshCalcRegulationId;
    if (!resolvedRegulationId && isActuallyDifferentCompany) {
      const matchedPortfolioCompanyForSwitch = sortCompaniesForUser(companies, currentUser).find(c => {
        const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        return cVat === switchCleanVat || appVat === switchCleanVat;
      });
      if (matchedPortfolioCompanyForSwitch) {
        resolvedRegulationId = (matchedPortfolioCompanyForSwitch.regulationId && DE_MINIMIS_REGULATIONS[matchedPortfolioCompanyForSwitch.regulationId])
          ? matchedPortfolioCompanyForSwitch.regulationId
          : DE_MINIMIS_REGULATIONS.reg_2023_2831_generale.id;
      }
    }
    if (resolvedRegulationId) {
      setCurrentRegulation(DE_MINIMIS_REGULATIONS[resolvedRegulationId] || DE_MINIMIS_REGULATIONS.reg_2023_2831_generale);
    }

    syncCompanyToPortfolioIfExisting(newApplicant, [], newAids, simestInput, newAids.length > 0, resolvedRegulationId);
  };

  // Handle updating aids in calculator and sync to company card if already in portfolio.
  // `freshCalcRegulationId`: stessa logica di handleSwitchCompany sopra — arriva solo dal calcolo
  // di gruppo (Impresa Unica) appena eseguito dall'utente con il regime selezionato in quel
  // momento; assente per le modifiche manuali di un singolo aiuto (AidTable/AidModal), che non
  // devono mai toccare il regime applicato.
  const handleUpdateAids = (newAids: DeMinimisAid[], freshCalcRegulationId?: string) => {
    setAids(newAids);
    if (freshCalcRegulationId) {
      setCurrentRegulation(DE_MINIMIS_REGULATIONS[freshCalcRegulationId] || DE_MINIMIS_REGULATIONS.reg_2023_2831_generale);
    }
    if (mainApplicant) {
      const related = entities.filter(e => !e.isMainApplicant);
      syncCompanyToPortfolioIfExisting(mainApplicant, related, newAids, simestInput, true, freshCalcRegulationId);
    }
  };

  // Select and load a company from Managed Companies Portfolio into De Minimis
  const handleSelectCompanyFromPortfolio = (company: ManagedCompany) => {
    const allEnts = [company.applicant, ...(company.relatedEntities || [])];
    setEntities(allEnts);
    setAids(company.aids || []);
    setSimulatedAidEsl(undefined);
    // Ripristina il regime salvato su QUESTA azienda invece di lasciare quello lasciato attivo
    // dall'ultima azienda aperta in precedenza (che potrebbe appartenere a un settore diverso).
    setCurrentRegulation(
      (company.regulationId && DE_MINIMIS_REGULATIONS[company.regulationId]) || DE_MINIMIS_REGULATIONS.reg_2023_2831_generale
    );
    setActiveTab('deminimis');
    if (company.lastAnalysisDate) {
      showToast(`Caricato il calcolo De Minimis per "${company.companyName}"`, 'info');
    } else {
      showToast(`Azienda "${company.companyName}" caricata nel calcolatore De Minimis`, 'info');
    }
  };

  // Select and load a company from Managed Companies Portfolio into SIMEST
  const handleSelectCompanyForSimest = (company: ManagedCompany) => {
    setSimestEntity(company.applicant);
    const simestHistoryList = getSimestAnalysesList(company);
    const hasHistory = simestHistoryList.length > 0;
    let compDeMinimis: number | undefined = undefined;
    if (company.aids && company.aids.length > 0) {
      const calc = calculateDeMinimis(
        company.aids,
        [company.applicant, ...(company.relatedEntities || [])],
        DE_MINIMIS_REGULATIONS.reg_2023_2831_generale,
        new Date().toISOString().split('T')[0]
      );
      if (typeof calc.remainingCapacity === 'number') {
        compDeMinimis = Math.max(0, calc.remainingCapacity);
      }
    }

    if (!hasHistory) {
      const lastMcc = company.mccRatingHistory && company.mccRatingHistory.length > 0
        ? company.mccRatingHistory[0]
        : company.mccRatingAnalysis;
      const mccClass = typeof lastMcc?.finalClass === 'number' && lastMcc.finalClass >= 1 && lastMcc.finalClass <= 9
        ? lastMcc.finalClass
        : (typeof lastMcc?.finalClass === 'string' && parseInt(lastMcc.finalClass, 10) >= 1 && parseInt(lastMcc.finalClass, 10) <= 9 ? parseInt(lastMcc.finalClass, 10) : 0);

      let avgRevenue = 0;
      if (lastMcc?.input) {
        const revT = lastMcc.input.exerciseT?.ce01_ricavi_vendite;
        const revTm1 = lastMcc.input.exerciseTMinus1?.ce01_ricavi_vendite;
        const validT = typeof revT === 'number' && !isNaN(revT) && revT > 0;
        const validTm1 = typeof revTm1 === 'number' && !isNaN(revTm1) && revTm1 > 0;
        if (validT && validTm1) avgRevenue = Math.round((revT + revTm1) / 2);
        else if (validT) avgRevenue = Math.round(revT);
        else if (validTm1) avgRevenue = Math.round(revTm1);
      }

      const freshInput: SimestVerificationInput = {
        measureId: '' as any,
        requestedAmount: 0,
        companyType: 'PMI',
        annualRevenueAvg: avgRevenue,
        exportRevenuePercent: 0,
        financialStatementsCount: 0,
        mccRatingClass: mccClass,
        ca1_legalActiveDurc: false,
        ca2_financialStatements2Years: false,
        ca3_catastrophePolicy: false,
        ca_mcc_scoring_lte_9: false,
        ca4_export10Percent: false,
        ca5_export3PercentEnergyAi: false,
        ca6_supplyChainExport10Percent: false,
        isMezzogiornoRegion: false,
        isYouthOrFemaleEnterprise: false,
        hasEsgOrCyberCertifications: false,
        hasIncreasedExportQuota: false,
        isInnovativeStartup: false,
        subsidizedRate: 0.371,
        marketBenchmarkRate: 3.71,
        durationYears: 6,
        preAmortizationYears: 2,
        deMinimisAvailable: compDeMinimis,
      };
      setSimestInput(freshInput);
    } else if (simestHistoryList.length > 0) {
      // Quando viene mostrata una simulazione pregressa, mantieni esattamente i valori salvati!
      setSimestInput(simestHistoryList[0].input);
    }
    setActiveTab('simest');
    showToast(`Azienda "${company.companyName}" caricata in Valutazione SIMEST`, 'info');
  };

  // View a specific SIMEST simulation for a company (ONLY affects SIMEST tab)
  const handleViewSimestSimulation = (company: ManagedCompany, simulation?: SavedSimestAnalysis) => {
    setSimestEntity(company.applicant);
    if (simulation && simulation.input) {
      // Quando viene mostrata una simulazione pregressa, mantieni esattamente i valori salvati!
      setSimestInput(simulation.input);
      showToast(`Caricata valutazione SIMEST (${simulation.measureTitle}) per "${company.companyName}"`, 'info');
    } else {
      showToast(`Azienda "${company.companyName}" caricata in Valutazione SIMEST`, 'info');
    }
    setActiveTab('simest');
  };

  // Start a fresh new SIMEST simulation for a company (ONLY affects SIMEST tab)
  const handleNewSimestSimulation = (company: ManagedCompany) => {
    setSimestEntity(company.applicant);
    let compDeMinimis: number | undefined = undefined;
    if (company.aids && company.aids.length > 0) {
      const calc = calculateDeMinimis(
        company.aids,
        [company.applicant, ...(company.relatedEntities || [])],
        DE_MINIMIS_REGULATIONS.reg_2023_2831_generale,
        new Date().toISOString().split('T')[0]
      );
      if (typeof calc.remainingCapacity === 'number') {
        compDeMinimis = Math.max(0, calc.remainingCapacity);
      }
    }
    
    const lastMcc = company.mccRatingHistory && company.mccRatingHistory.length > 0
      ? company.mccRatingHistory[0]
      : company.mccRatingAnalysis;
    const mccClass = typeof lastMcc?.finalClass === 'number' && lastMcc.finalClass >= 1 && lastMcc.finalClass <= 9
      ? lastMcc.finalClass
      : (typeof lastMcc?.finalClass === 'string' && parseInt(lastMcc.finalClass, 10) >= 1 && parseInt(lastMcc.finalClass, 10) <= 9 ? parseInt(lastMcc.finalClass, 10) : 0);

    let avgRevenue = 0;
    if (lastMcc?.input) {
      const revT = lastMcc.input.exerciseT?.ce01_ricavi_vendite;
      const revTm1 = lastMcc.input.exerciseTMinus1?.ce01_ricavi_vendite;
      const validT = typeof revT === 'number' && !isNaN(revT) && revT > 0;
      const validTm1 = typeof revTm1 === 'number' && !isNaN(revTm1) && revTm1 > 0;
      if (validT && validTm1) avgRevenue = Math.round((revT + revTm1) / 2);
      else if (validT) avgRevenue = Math.round(revT);
      else if (validTm1) avgRevenue = Math.round(revTm1);
    }

    // Fresh simulation with empty measure and all checkboxes unchecked
    const freshInput: SimestVerificationInput = {
      measureId: '' as any,
      requestedAmount: 0,
      companyType: 'PMI',
      annualRevenueAvg: avgRevenue,
      exportRevenuePercent: 0,
      financialStatementsCount: 0,
      mccRatingClass: mccClass,
      ca1_legalActiveDurc: false,
      ca2_financialStatements2Years: false,
      ca3_catastrophePolicy: false,
      ca_mcc_scoring_lte_9: false,
      ca4_export10Percent: false,
      ca5_export3PercentEnergyAi: false,
      ca6_supplyChainExport10Percent: false,
      ca_energy_international_competitiveness: false,
      ca_energy_cost_increase_10: false,
      ca_energy_revenue_decrease_10: false,
      ca_energy_intensive_or_efficiency: false,
      ca_energy_csea_list: false,
      ca_energy_iso_certified: false,
      ca_energy_certification_valid: false,
      ca_energy_diagnosis_commitment: false,
      ca_usa_interests: false,
      ca_usa_direct_export_import: false,
      ca_usa_stable_presence: false,
      ca_usa_investments_intent_30: false,
      ca_weather_events: false,
      ca_weather_may_2023_er_marche_toscana: false,
      ca_weather_nov_2023_toscana: false,
      ca_weather_jan_2026_calabria_sardegna_sicilia: false,
      ca_ai_100_percent_commitment: false,
      isMezzogiornoRegion: false,
      isYouthOrFemaleEnterprise: false,
      hasEsgOrCyberCertifications: false,
      hasIncreasedExportQuota: false,
      isInnovativeStartup: false,
      subsidizedRate: 0.371,
      marketBenchmarkRate: 3.71,
      durationYears: 6,
      preAmortizationYears: 2,
      deMinimisAvailable: compDeMinimis,
    };
    setSimestInput(freshInput);
    setActiveTab('simest');
    showToast(`Avviata nuova simulazione SIMEST per "${company.companyName}"`, 'success');
  };

  // Save or add the active working session into the Managed Companies Portfolio
  const handleAddCurrentCompanyToPortfolio = (customCompany?: ManagedCompany) => {
    if (customCompany) {
      handleAddCompany(customCompany);
      return;
    }

    if (!mainApplicant || !mainApplicant.vatNumber) return;
    const cleanVat = mainApplicant.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanVat) return;

    const now = new Date().toISOString();
    const related = entities.filter(e => !e.isMainApplicant);
    const resolved = resolveOwnerForCompanyCreation(currentUser, users);

    const newCompany: ManagedCompany = {
      id: 'comp_' + cleanVat + '_' + Date.now(),
      companyName: mainApplicant.companyName,
      vatNumber: cleanVat,
      city: mainApplicant.city,
      atecoCode: (mainApplicant.atecoCode && mainApplicant.atecoCode.trim() !== '' && mainApplicant.atecoCode !== 'Non trovato') 
        ? mainApplicant.atecoCode 
        : '',
      status: 'attiva',
      notes: resolved.isAddedByCollaborator
        ? `Aggiunta dal collaboratore ${currentUser?.name} per ${resolved.ownerName} il ${new Date().toLocaleDateString('it-IT')}`
        : `Aggiunta da ${currentUser?.name || 'Utente'} il ${new Date().toLocaleDateString('it-IT')}`,
      tags: ['PMI', 'De Minimis'],
      applicant: mainApplicant,
      relatedEntities: related,
      aids: aids,
      simestInput: simestInput,
      regulationId: currentRegulation.id,
      ownerId: resolved.ownerId,
      ownerEmail: resolved.ownerEmail,
      ownerName: resolved.ownerName,
      consultantId: resolved.consultantId,
      sharedWithCollaboratorIds: resolved.sharedWithCollaboratorIds,
      addedByUserId: resolved.addedByUserId,
      addedByUserName: resolved.addedByUserName,
      addedByUserRole: resolved.addedByUserRole,
      lastAnalysisDate: now,
      createdAt: now,
      updatedAt: now,
    };

    setCompanies(prev => [newCompany, ...prev.filter(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const isSameUser = c.ownerId === resolved.ownerId || c.ownerEmail === resolved.ownerEmail;
      return !(cVat === cleanVat && isSameUser);
    })]);

    saveCompanyToFirestore(newCompany, users).catch(e => console.warn('Firestore add current company sync error', e));

    if (resolved.isAddedByCollaborator) {
      showToast(`Azienda "${mainApplicant.companyName}" aggiunta al portfolio di ${resolved.ownerName} e condivisa con te`, 'success');
    } else {
      showToast(`Azienda "${mainApplicant.companyName}" salvata nel portfolio`, 'success');
    }
  };

  const handleAddCompany = (newCompany: ManagedCompany) => {
    const resolved = resolveOwnerForCompanyCreation(currentUser, users);
    const companyToSave: ManagedCompany = {
      ...newCompany,
      ownerId: resolved.ownerId || newCompany.ownerId || currentUser?.id,
      ownerEmail: resolved.ownerEmail || newCompany.ownerEmail || currentUser?.email,
      ownerName: resolved.ownerName || newCompany.ownerName || currentUser?.name,
      consultantId: resolved.consultantId, // Strictly empty for admin, so no consultant can ever match it
      sharedWithCollaboratorIds: Array.from(new Set([
        ...(newCompany.sharedWithCollaboratorIds || []),
        ...(resolved.sharedWithCollaboratorIds || [])
      ])),
      addedByUserId: resolved.addedByUserId || currentUser?.id,
      addedByUserName: resolved.addedByUserName || currentUser?.name,
      addedByUserRole: resolved.addedByUserRole || currentUser?.role,
      notes: newCompany.notes || (resolved.isAddedByCollaborator
        ? `Aggiunta dal collaboratore ${currentUser?.name} per ${resolved.ownerName} il ${new Date().toLocaleDateString('it-IT')}`
        : `Aggiunta da ${currentUser?.name || 'Utente'} il ${new Date().toLocaleDateString('it-IT')}`),
    };

    setCompanies(prev => [companyToSave, ...prev]);
    saveCompanyToFirestore(companyToSave, users).catch(e => console.warn('Firestore add company sync error', e));
    
    if (resolved.isAddedByCollaborator) {
      showToast(`Azienda "${companyToSave.companyName}" aggiunta al portfolio di ${resolved.ownerName} e condivisa con te`, 'success');
    } else {
      showToast(`Azienda "${companyToSave.companyName}" aggiunta con successo`, 'success');
    }
  };

  const handleUpdateCompany = (updatedCompany: ManagedCompany) => {
    setCompanies(prev => prev.map(c => c.id === updatedCompany.id ? updatedCompany : c));
    if (mainApplicant && (mainApplicant.vatNumber === updatedCompany.vatNumber || mainApplicant.id === updatedCompany.applicant?.id)) {
      const updatedApplicant: EnterpriseEntity = {
        ...mainApplicant,
        companyName: updatedCompany.companyName,
        vatNumber: updatedCompany.vatNumber,
        city: updatedCompany.city,
        atecoCode: updatedCompany.atecoCode,
      };
      setEntities(prev => [updatedApplicant, ...prev.filter(e => !e.isMainApplicant)]);
    }
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore update company sync error', e));
    showToast(`Anagrafica "${updatedCompany.companyName}" aggiornata`, 'success');
  };

  const handleDeleteCompany = (id: string) => {
    const target = companies.find(c => c.id === id);
    if (!canUserDeleteCompany(target, currentUser, users)) {
      showToast(
        currentUser?.role === 'collaboratore'
          ? 'Operazione non consentita: i collaboratori non possono eliminare aziende dal portfolio.'
          : 'Non hai i permessi per eliminare questa azienda dal portfolio.',
        'error'
      );
      return;
    }
    setCompanies(prev => prev.filter(c => c.id !== id));
    deleteCompanyFromFirestore(id).catch(e => console.warn('Firestore delete company sync error', e));
    showToast('Azienda rimossa dal portfolio', 'info');
  };

  const handleImportCompanies = (imported: ManagedCompany[]) => {
    setCompanies(imported);
    showToast(`Importate ${imported.length} aziende nel portfolio`, 'success');
  };

  // Update entities list (for single undertaking / Impresa Unica modifications)
  const handleUpdateEntities = (newEntities: EnterpriseEntity[], freshCalcRegulationId?: string) => {
    setEntities(newEntities);
    if (freshCalcRegulationId) {
      setCurrentRegulation(DE_MINIMIS_REGULATIONS[freshCalcRegulationId] || DE_MINIMIS_REGULATIONS.reg_2023_2831_generale);
    }
    if (newEntities.length > 0 && mainApplicant) {
      const related = newEntities.filter(e => !e.isMainApplicant);
      syncCompanyToPortfolioIfExisting(newEntities[0], related, aids, simestInput, false, freshCalcRegulationId);
    }
  };

  // Save or add a SIMEST analysis to a company's historical record in portfolio.
  // Scrive SOLO la chiave del singolo progetto (simestAnalyses.<id>) invece di ricostruire e
  // riscrivere l'intero storico: così due progetti diversi della stessa azienda salvati in
  // concorrenza da utenti diversi non si cancellano più a vicenda (vedi getSimestAnalysesList).
  const handleSaveSimestAnalysisToPortfolio = (company: ManagedCompany, analysis: SavedSimestAnalysis) => {
    const now = new Date().toISOString();
    const stampedAnalysis: SavedSimestAnalysis = { ...analysis, savedAt: now };

    const updatedCompany: ManagedCompany = {
      ...company,
      simestInput: analysis.input,
      simestAnalyses: { ...(company.simestAnalyses || {}), [stampedAnalysis.id]: stampedAnalysis },
      lastAnalysisDate: now,
      updatedAt: now,
    };

    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveSimestAnalysisToFirestore(company.id, stampedAnalysis, { simestInput: analysis.input, lastAnalysisDate: now })
      .catch(e => console.warn('Firestore save SIMEST analysis to portfolio sync error', e));
    showToast(`Analisi SIMEST (${analysis.measureTitle}) salvata nello storico di "${company.companyName}"`, 'success');
  };

  // Delete a single SIMEST analysis/project from a company's history. Tocca solo la chiave del
  // progetto eliminato (deleteField sulla mappa + arrayRemove sul vecchio array legacy se ancora
  // lì), mai l'intero storico, per lo stesso motivo del salvataggio.
  const handleDeleteSimestAnalysisFromPortfolio = (company: ManagedCompany, analysis: SavedSimestAnalysis) => {
    const remainingMap = { ...(company.simestAnalyses || {}) };
    delete remainingMap[analysis.id];
    const remainingLegacy = (company.simestAnalysesHistory || []).filter(h => h.id !== analysis.id);
    const remainingList = getSimestAnalysesList({ simestAnalyses: remainingMap, simestAnalysesHistory: remainingLegacy });
    const fallbackSimestInput = remainingList.length > 0 ? remainingList[0].input : company.simestInput;

    const updatedCompany: ManagedCompany = {
      ...company,
      simestAnalyses: remainingMap,
      simestAnalysesHistory: remainingLegacy,
      simestInput: fallbackSimestInput,
      updatedAt: new Date().toISOString(),
    };

    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    deleteSimestAnalysisFromFirestore(company.id, analysis, fallbackSimestInput)
      .catch(e => console.warn('Firestore delete SIMEST analysis from portfolio sync error', e));
  };

  // Salva una singola valutazione DNSH: mirror esatto di handleSaveSimestAnalysisToPortfolio,
  // stessa tecnica di scrittura mirata sulla mappa (mai l'intero campo). Se esiste una richiesta
  // al cliente in stato 'submitted' per questo stesso id, questa è ANCHE l'azione che la rende
  // definitiva (passa a 'confirmed', svuota la bozza, rilascia il blocco) — stessa logica del
  // Rating MCC/Calcolo Dimensione, adattata alla granularità per-progetto del DNSH.
  const handleSaveDnshAssessmentToPortfolio = (company: ManagedCompany, assessment: SavedDnshAssessment) => {
    const existingRequest = company.dnshAssessmentRequests?.[assessment.id];
    const isReviewConfirmation = existingRequest?.status === 'submitted';
    const confirmedRequest: DnshClientRequest | undefined = isReviewConfirmation
      ? { ...existingRequest!, status: 'confirmed', confirmedAt: new Date().toISOString() }
      : existingRequest;

    const updatedDrafts = { ...(company.dnshAssessmentDrafts || {}) };
    if (isReviewConfirmation) delete updatedDrafts[assessment.id];

    const updatedCompany: ManagedCompany = {
      ...company,
      dnshAssessments: { ...(company.dnshAssessments || {}), [assessment.id]: assessment },
      dnshAssessmentRequests: confirmedRequest
        ? { ...(company.dnshAssessmentRequests || {}), [assessment.id]: confirmedRequest }
        : company.dnshAssessmentRequests,
      dnshAssessmentDrafts: updatedDrafts,
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveDnshAssessmentToFirestore(company.id, assessment)
      .catch(e => console.warn('Firestore save DNSH assessment to portfolio sync error', e));
    if (isReviewConfirmation && confirmedRequest) {
      confirmDnshClientRequestInFirestore(company.id, assessment.id, confirmedRequest)
        .catch(e => console.warn('Firestore confirm DNSH client request sync error', e));
      setDnshAssessmentLock(company.id, assessment.id, null).catch(() => {});
    }
    showToast(`Valutazione DNSH salvata nello storico di "${company.companyName}"`, 'success');
  };

  // Il consulente (o il suo collaboratore) chiede al cliente di compilare autonomamente una nuova
  // check list DNSH: stessa identica logica di risoluzione utente di handleRequestMccRatingCompilation,
  // ma con scrittura MIRATA (non saveCompanyToFirestore) perché il DNSH ha più progetti per azienda
  // e un salvataggio dell'intero documento rischierebbe di sovrascrivere modifiche concorrenti ad
  // ALTRI progetti DNSH della stessa azienda.
  const handleRequestDnshCompilation = async (
    company: ManagedCompany,
    recipient: DnshRequestRecipient,
    projectName: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const actingConsultantId = resolveActingConsultantId(currentUser, users);
      const actingConsultant = users.find(u => u.id === actingConsultantId);
      const actingConsultantName = actingConsultant?.name || currentUser.name;
      const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const compVat = normalizeVat(company.vatNumber || company.applicant?.vatNumber);

      let clientUser: AppUser;
      let isNewClient = false;
      let usersForVisibility = users;

      if (recipient.mode === 'existing') {
        const existing = users.find(u => u.id === recipient.userId);
        if (!existing) {
          showToast('Cliente non trovato.', 'error');
          return false;
        }
        clientUser = existing;
      } else {
        const cleanEmail = recipient.email.trim().toLowerCase();
        const existingByEmail = users.find(u =>
          (u.email || '').toLowerCase() === cleanEmail &&
          u.role === 'client' &&
          resolveScopingConsultantId(u) === actingConsultantId &&
          normalizeVat(u.assignedCompanyVat) === compVat
        );
        if (existingByEmail) {
          clientUser = existingByEmail;
        } else {
          const tempPassword = generateSecurePassword(10);
          const newUser: AppUser = {
            id: 'usr_cli_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
            username: cleanEmail,
            name: cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, ' ').toUpperCase(),
            email: cleanEmail,
            role: 'client',
            password: tempPassword,
            initialPassword: tempPassword,
            mustChangePassword: true,
            parentConsultantId: actingConsultantId,
            parentConsultantName: actingConsultantName,
            createdByUserId: currentUser.id,
            assignedCompanyVat: compVat,
            assignedCompanyName: company.companyName,
            status: 'attivo',
            createdAt: new Date().toISOString(),
          };
          handleAddUser(newUser);
          clientUser = newUser;
          isNewClient = true;
          usersForVisibility = [...users, newUser];
        }
      }

      const requestRecord: DnshClientRequest = {
        id: 'dnsh_' + Date.now(),
        status: 'pending',
        clientUserId: clientUser.id,
        clientEmail: clientUser.email,
        requestedByUserId: currentUser.id,
        requestedByUserName: currentUser.name,
        projectName: projectName.trim(),
        createdAt: new Date().toISOString(),
      };

      const updatedCompany: ManagedCompany = {
        ...company,
        dnshAssessmentRequests: { ...(company.dnshAssessmentRequests || {}), [requestRecord.id]: requestRecord },
        updatedAt: new Date().toISOString(),
      };
      setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));

      const visibleToUserIds = computeCompanyVisibleUserIds(updatedCompany, usersForVisibility);
      await saveDnshClientRequestToFirestore(company.id, requestRecord, visibleToUserIds);

      const emailResult = await sendCredentialsEmail({
        recipientEmail: clientUser.email,
        recipientName: clientUser.name || clientUser.email,
        recipientRole: 'client',
        temporaryPassword: isNewClient ? clientUser.initialPassword : undefined,
        companyName: company.companyName,
        projectName: requestRecord.projectName,
        consultantName: actingConsultantName,
        purpose: 'dnsh-checklist',
        isExistingUser: !isNewClient,
      });

      if (!emailResult.success) {
        showToast(`Richiesta creata ma invio email non riuscito: ${emailResult.error || 'errore sconosciuto'}`, 'error');
      } else {
        showToast(`Richiesta di compilazione inviata a ${clientUser.email}`, 'success');
      }

      return true;
    } catch (err) {
      console.error('Error requesting DNSH compilation from client:', err);
      return false;
    }
  };

  // Ritira la richiesta al cliente per un progetto DNSH (mentre è ancora 'pending' o 'submitted'):
  // scarta anche l'eventuale bozza. Scrittura mirata sulla sola chiave del progetto in questione,
  // per non toccare le richieste/bozze di altri progetti DNSH della stessa azienda.
  const handleCancelDnshClientRequest = (company: ManagedCompany, assessmentId: string) => {
    const updatedRequests = { ...(company.dnshAssessmentRequests || {}) };
    delete updatedRequests[assessmentId];
    const updatedDrafts = { ...(company.dnshAssessmentDrafts || {}) };
    delete updatedDrafts[assessmentId];

    const updatedCompany: ManagedCompany = {
      ...company,
      dnshAssessmentRequests: updatedRequests,
      dnshAssessmentDrafts: updatedDrafts,
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    const visibleToUserIds = computeCompanyVisibleUserIds(updatedCompany, users);
    cancelDnshClientRequestInFirestore(company.id, assessmentId, visibleToUserIds)
      .catch(e => console.warn('Firestore cancel DNSH client request sync error', e));
    showToast('Richiesta al cliente annullata', 'info');
  };

  // Il cliente conferma e invia la propria compilazione di un progetto DNSH delegato: salvata
  // come bozza in attesa di verifica del consulente (stessa logica di handleClientSubmitMccRating),
  // scrittura mirata sulla sola chiave del progetto.
  const handleClientSubmitDnshAssessment = (company: ManagedCompany, assessmentId: string, draftInput: SavedDnshAssessment['input']) => {
    if (!currentUser) return;
    const existingRequest = company.dnshAssessmentRequests?.[assessmentId];
    if (!existingRequest) return;
    const updatedRequest: DnshClientRequest = { ...existingRequest, status: 'submitted', submittedAt: new Date().toISOString() };
    const draft = {
      input: draftInput,
      savedAt: new Date().toISOString(),
      savedByUserId: currentUser.id,
      savedByUserName: currentUser.name,
    };

    const updatedCompany: ManagedCompany = {
      ...company,
      dnshAssessmentRequests: { ...(company.dnshAssessmentRequests || {}), [assessmentId]: updatedRequest },
      dnshAssessmentDrafts: { ...(company.dnshAssessmentDrafts || {}), [assessmentId]: draft },
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveDnshClientDraftToFirestore(company.id, assessmentId, draft, updatedRequest)
      .catch(e => console.warn('Firestore client DNSH submit sync error', e));
    showToast('Check list DNSH inviata al consulente per la verifica finale', 'success');
  };

  const handleDeleteDnshAssessmentFromPortfolio = (company: ManagedCompany, assessment: SavedDnshAssessment) => {
    const remainingMap = { ...(company.dnshAssessments || {}) };
    delete remainingMap[assessment.id];

    const updatedCompany: ManagedCompany = {
      ...company,
      dnshAssessments: remainingMap,
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    deleteDnshAssessmentFromFirestore(company.id, assessment.id)
      .catch(e => console.warn('Firestore delete DNSH assessment from portfolio sync error', e));
  };

  // Consolidate an MCC Rating analysis as the current evaluation for a company in portfolio. Se
  // esiste una richiesta al cliente in stato 'submitted', questa è ANCHE l'azione che la rende
  // definitiva (passa a 'confirmed', svuota la bozza) — stessa logica del Calcolo Dimensione.
  const handleSaveMccRatingToPortfolio = (company: ManagedCompany, analysis: SavedMccRatingAnalysis) => {
    const isReviewConfirmation = company.mccRatingRequest?.status === 'submitted';
    const updatedCompany: ManagedCompany = {
      ...company,
      mccRatingAnalysis: analysis,
      mccRatingRequest: isReviewConfirmation
        ? { ...company.mccRatingRequest!, status: 'confirmed', confirmedAt: new Date().toISOString() }
        : company.mccRatingRequest,
      mccRatingDraft: undefined,
      mccRatingLock: undefined,
      updatedAt: new Date().toISOString(),
    };

    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore save MCC rating to portfolio sync error', e));
    if (company.mccRatingDraft) {
      clearCompanySizeFieldsInFirestore(company.id, ['mccRatingDraft']).catch(e => console.warn('Firestore clear MCC rating draft field error', e));
    }
    setCompanyOperationLock(company.id, 'mccRatingLock', null).catch(e => console.warn('Firestore release MCC rating lock error', e));
    showToast(`Valutazione Rating MCC (Classe ${analysis.finalClass}) consolidata nel portfolio di "${company.companyName}"`, 'success');
  };

  // "Sospendi compilazione" per il Rating MCC (nessun credito): stessa logica del Calcolo
  // Dimensione, applicata a mccRatingDraft.
  const handleSaveMccRatingDraft = (company: ManagedCompany, draftInput: MccRatingInput) => {
    if (!currentUser) return;
    const updatedCompany: ManagedCompany = {
      ...company,
      mccRatingDraft: {
        input: draftInput,
        savedAt: new Date().toISOString(),
        savedByUserId: currentUser.id,
        savedByUserName: currentUser.name,
      },
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore save MCC rating draft sync error', e));
    showToast('Compilazione sospesa: potrai riprenderla da qui.', 'info');
  };

  // "Riprendi compilazione" per il Rating MCC: nessun addebito di crediti.
  const handleResumeMccRatingDraft = (company: ManagedCompany) => {
    const updatedCompany: ManagedCompany = { ...company, updatedAt: new Date().toISOString() };
    delete updatedCompany.mccRatingDraft;
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore resume MCC rating draft sync error', e));
    clearCompanySizeFieldsInFirestore(company.id, ['mccRatingDraft']).catch(e => console.warn('Firestore clear MCC rating draft field error', e));
  };

  // Il consulente (o il suo collaboratore) chiede al cliente di compilare/aggiornare autonomamente
  // il Rating MCC: stessa identica logica di handleRequestCompanySizeCompilation.
  const handleRequestMccRatingCompilation = async (
    company: ManagedCompany,
    recipient: MccRatingRequestRecipient,
    requestType: 'nuovo' | 'aggiornamento'
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const actingConsultantId = resolveActingConsultantId(currentUser, users);
      const actingConsultant = users.find(u => u.id === actingConsultantId);
      const actingConsultantName = actingConsultant?.name || currentUser.name;
      const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const compVat = normalizeVat(company.vatNumber || company.applicant?.vatNumber);

      let clientUser: AppUser;
      let isNewClient = false;
      let usersForVisibility = users;

      if (recipient.mode === 'existing') {
        const existing = users.find(u => u.id === recipient.userId);
        if (!existing) {
          showToast('Cliente non trovato.', 'error');
          return false;
        }
        clientUser = existing;
      } else {
        const cleanEmail = recipient.email.trim().toLowerCase();
        const existingByEmail = users.find(u =>
          (u.email || '').toLowerCase() === cleanEmail &&
          u.role === 'client' &&
          resolveScopingConsultantId(u) === actingConsultantId &&
          normalizeVat(u.assignedCompanyVat) === compVat
        );
        if (existingByEmail) {
          clientUser = existingByEmail;
        } else {
          const tempPassword = generateSecurePassword(10);
          const newUser: AppUser = {
            id: 'usr_cli_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
            username: cleanEmail,
            name: cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, ' ').toUpperCase(),
            email: cleanEmail,
            role: 'client',
            password: tempPassword,
            initialPassword: tempPassword,
            mustChangePassword: true,
            parentConsultantId: actingConsultantId,
            parentConsultantName: actingConsultantName,
            createdByUserId: currentUser.id,
            assignedCompanyVat: compVat,
            assignedCompanyName: company.companyName,
            status: 'attivo',
            createdAt: new Date().toISOString(),
          };
          handleAddUser(newUser);
          clientUser = newUser;
          isNewClient = true;
          usersForVisibility = [...users, newUser];
        }
      }

      const requestRecord: MccRatingClientRequest = {
        id: 'mcr_' + Date.now(),
        status: 'pending',
        clientUserId: clientUser.id,
        clientEmail: clientUser.email,
        requestedByUserId: currentUser.id,
        requestedByUserName: currentUser.name,
        requestType,
        createdAt: new Date().toISOString(),
      };

      const updatedCompany: ManagedCompany = {
        ...company,
        mccRatingRequest: requestRecord,
        updatedAt: new Date().toISOString(),
      };

      setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
      await saveCompanyToFirestore(updatedCompany, usersForVisibility);

      const emailResult = await sendCredentialsEmail({
        recipientEmail: clientUser.email,
        recipientName: clientUser.name || clientUser.email,
        recipientRole: 'client',
        temporaryPassword: isNewClient ? clientUser.initialPassword : undefined,
        companyName: company.companyName,
        consultantName: actingConsultantName,
        purpose: 'mcc-rating',
        isExistingUser: !isNewClient,
      });

      if (!emailResult.success) {
        showToast(`Richiesta creata ma invio email non riuscito: ${emailResult.error || 'errore sconosciuto'}`, 'error');
      } else {
        showToast(`Richiesta di compilazione inviata a ${clientUser.email}`, 'success');
      }

      return true;
    } catch (err) {
      console.error('Error requesting MCC Rating compilation from client:', err);
      return false;
    }
  };

  // Ritira la richiesta al cliente per il Rating MCC (mentre è ancora 'pending' o 'submitted').
  const handleCancelMccRatingRequest = (company: ManagedCompany) => {
    const updatedCompany: ManagedCompany = { ...company, updatedAt: new Date().toISOString() };
    delete updatedCompany.mccRatingRequest;
    delete updatedCompany.mccRatingDraft;
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore cancel MCC rating request sync error', e));
    clearCompanySizeFieldsInFirestore(company.id, ['mccRatingRequest', 'mccRatingDraft']).catch(e => console.warn('Firestore clear MCC rating request fields error', e));
    showToast('Richiesta al cliente annullata', 'info');
  };

  // Il cliente conferma e invia la propria compilazione del Rating MCC: salvata come bozza in
  // attesa di verifica del consulente, stessa logica del Calcolo Dimensione.
  const handleClientSubmitMccRating = (company: ManagedCompany, draftInput: MccRatingInput) => {
    if (!currentUser) return;
    const updatedCompany: ManagedCompany = {
      ...company,
      mccRatingDraft: {
        input: draftInput,
        savedAt: new Date().toISOString(),
        savedByUserId: currentUser.id,
        savedByUserName: currentUser.name,
      },
      mccRatingRequest: company.mccRatingRequest
        ? { ...company.mccRatingRequest, status: 'submitted', submittedAt: new Date().toISOString() }
        : undefined,
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore client MCC rating submit sync error', e));
    showToast('Calcolo Rating MCC inviato al consulente per la verifica finale', 'success');
  };

  // Consolidate a Company Size analysis as the current evaluation for a company in portfolio.
  // Se esiste una richiesta al cliente in stato 'submitted' (il cliente ha inviato la propria
  // compilazione e il consulente/collaboratore l'ha appena verificata/corretta e confermata),
  // questa è ANCHE l'azione che la rende definitiva: passa la richiesta a 'confirmed' e svuota
  // la bozza di lavoro, che non serve più. Nessun addebito di crediti qui: la conferma è sempre
  // gratuita, sia nel normale flusso diretto del consulente sia nella revisione di un invio
  // del cliente (il credito per quest'ultimo è già stato addebitato all'avvio della richiesta).
  const handleSaveCompanySizeToPortfolio = (company: ManagedCompany, analysis: SavedCompanySizeAnalysis) => {
    const isReviewConfirmation = company.companySizeRequest?.status === 'submitted';
    const updatedCompany: ManagedCompany = {
      ...company,
      companySizeAnalysis: analysis,
      companySizeRequest: isReviewConfirmation
        ? { ...company.companySizeRequest!, status: 'confirmed', confirmedAt: new Date().toISOString() }
        : company.companySizeRequest,
      companySizeDraft: undefined,
      companySizeLock: undefined,
      updatedAt: new Date().toISOString(),
    };

    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore save company-size to portfolio sync error', e));
    if (company.companySizeDraft) {
      clearCompanySizeFieldsInFirestore(company.id, ['companySizeDraft']).catch(e => console.warn('Firestore clear company-size draft field error', e));
    }
    // Il calcolo è stato salvato: rilascia il blocco così gli altri utenti del portfolio possono
    // di nuovo avviare/aggiornare questo calcolo per la stessa azienda.
    setCompanyOperationLock(company.id, 'companySizeLock', null).catch(e => console.warn('Firestore release company-size lock error', e));
    showToast(`Classificazione Dimensione d'Impresa (${analysis.categoryLabel}) consolidata nel portfolio di "${company.companyName}"`, 'success');
  };

  // "Sospendi compilazione" (nessun credito, nessun cambio di stato della richiesta): congela lo
  // stato di lavorazione corrente del form Dimensione d'Impresa e lo blocca in sola lettura
  // (niente PDF, niente Conferma/Invio) finché non si preme "Riprendi compilazione" — permette
  // di interrompere una compilazione complessa (per reperire documentazione, ecc.) e riprenderla
  // in una sessione successiva, anche cambiando dispositivo — sia lato cliente durante una
  // richiesta pendente, sia lato consulente durante una revisione o una normale modifica diretta.
  const handleSaveCompanySizeDraft = (company: ManagedCompany, draftInput: CompanySizeInput) => {
    if (!currentUser) return;
    const updatedCompany: ManagedCompany = {
      ...company,
      companySizeDraft: {
        input: draftInput,
        savedAt: new Date().toISOString(),
        savedByUserId: currentUser.id,
        savedByUserName: currentUser.name,
      },
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore save company-size draft sync error', e));
    showToast('Compilazione sospesa: potrai riprenderla da qui.', 'info');
  };

  // "Riprendi compilazione": rimuove la bozza sospesa e sblocca di nuovo la modifica, senza
  // alcun addebito di crediti (l'accesso in modifica era già stato pagato una volta, ad
  // Avvia/Aggiorna diretto o alla richiesta al cliente — riprendere non deve costare di nuovo).
  const handleResumeCompanySizeDraft = (company: ManagedCompany) => {
    const updatedCompany: ManagedCompany = { ...company, updatedAt: new Date().toISOString() };
    delete updatedCompany.companySizeDraft;
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore resume company-size draft sync error', e));
    clearCompanySizeFieldsInFirestore(company.id, ['companySizeDraft']).catch(e => console.warn('Firestore clear company-size draft field error', e));
  };

  // Il consulente (o il suo collaboratore) chiede al cliente di compilare/aggiornare autonomamente
  // il Calcolo Dimensione d'Impresa: risolve o crea l'utente cliente (stessa logica di
  // processClientEmails usata per gli inviti da Check-list Documentale, applicata a un solo
  // destinatario), marca l'azienda "in attesa" e invia l'email di invito/notifica.
  const handleRequestCompanySizeCompilation = async (
    company: ManagedCompany,
    recipient: CompanySizeRequestRecipient,
    requestType: 'nuovo' | 'aggiornamento'
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const actingConsultantId = resolveActingConsultantId(currentUser, users);
      const actingConsultant = users.find(u => u.id === actingConsultantId);
      const actingConsultantName = actingConsultant?.name || currentUser.name;
      const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const compVat = normalizeVat(company.vatNumber || company.applicant?.vatNumber);

      let clientUser: AppUser;
      let isNewClient = false;
      let usersForVisibility = users;

      if (recipient.mode === 'existing') {
        const existing = users.find(u => u.id === recipient.userId);
        if (!existing) {
          showToast('Cliente non trovato.', 'error');
          return false;
        }
        clientUser = existing;
      } else {
        const cleanEmail = recipient.email.trim().toLowerCase();
        const existingByEmail = users.find(u =>
          (u.email || '').toLowerCase() === cleanEmail &&
          u.role === 'client' &&
          resolveScopingConsultantId(u) === actingConsultantId &&
          normalizeVat(u.assignedCompanyVat) === compVat
        );
        if (existingByEmail) {
          clientUser = existingByEmail;
        } else {
          const tempPassword = generateSecurePassword(10);
          const newUser: AppUser = {
            id: 'usr_cli_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
            username: cleanEmail,
            name: cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, ' ').toUpperCase(),
            email: cleanEmail,
            role: 'client',
            password: tempPassword,
            initialPassword: tempPassword,
            mustChangePassword: true,
            parentConsultantId: actingConsultantId,
            parentConsultantName: actingConsultantName,
            createdByUserId: currentUser.id,
            assignedCompanyVat: compVat,
            assignedCompanyName: company.companyName,
            status: 'attivo',
            createdAt: new Date().toISOString(),
          };
          handleAddUser(newUser);
          clientUser = newUser;
          isNewClient = true;
          usersForVisibility = [...users, newUser];
        }
      }

      const requestRecord: CompanySizeClientRequest = {
        id: 'csr_' + Date.now(),
        status: 'pending',
        clientUserId: clientUser.id,
        clientEmail: clientUser.email,
        requestedByUserId: currentUser.id,
        requestedByUserName: currentUser.name,
        requestType,
        createdAt: new Date().toISOString(),
      };

      const updatedCompany: ManagedCompany = {
        ...company,
        companySizeRequest: requestRecord,
        updatedAt: new Date().toISOString(),
      };

      setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
      // Il nuovo utente cliente (se creato ora) non è ancora nello stato `users` a questo punto
      // dell'esecuzione sincrona: va passato esplicitamente a computeCompanyVisibleUserIds
      // (dentro saveCompanyToFirestore) perché l'ACL lo includa già dal primo salvataggio.
      await saveCompanyToFirestore(updatedCompany, usersForVisibility);

      const emailResult = await sendCredentialsEmail({
        recipientEmail: clientUser.email,
        recipientName: clientUser.name || clientUser.email,
        recipientRole: 'client',
        temporaryPassword: isNewClient ? clientUser.initialPassword : undefined,
        companyName: company.companyName,
        consultantName: actingConsultantName,
        purpose: 'company-size',
        isExistingUser: !isNewClient,
      });

      if (!emailResult.success) {
        showToast(`Richiesta creata ma invio email non riuscito: ${emailResult.error || 'errore sconosciuto'}`, 'error');
      } else {
        showToast(`Richiesta di compilazione inviata a ${clientUser.email}`, 'success');
      }

      return true;
    } catch (err) {
      console.error('Error requesting Company Size compilation from client:', err);
      return false;
    }
  };

  // Il consulente/collaboratore ritira la richiesta (mentre è ancora 'pending' o 'submitted'):
  // il cliente perde l'accesso al calcolo, l'eventuale bozza inviata viene scartata e il
  // controllo torna interamente al consulente/collaboratore. Nessun rimborso crediti: il
  // credito paga l'invio della richiesta, non il suo esito.
  const handleCancelCompanySizeRequest = (company: ManagedCompany) => {
    const updatedCompany: ManagedCompany = { ...company, updatedAt: new Date().toISOString() };
    delete updatedCompany.companySizeRequest;
    delete updatedCompany.companySizeDraft;
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore cancel company-size request sync error', e));
    clearCompanySizeFieldsInFirestore(company.id, ['companySizeRequest', 'companySizeDraft']).catch(e => console.warn('Firestore clear company-size request fields error', e));
    showToast('Richiesta al cliente annullata', 'info');
  };

  // Il cliente conferma e invia la propria compilazione: NON diventa subito il dato ufficiale
  // (companySizeAnalysis resta quello confermato in precedenza, o assente per un calcolo nuovo).
  // Viene invece salvata come companySizeDraft e la richiesta passa a 'submitted': il
  // consulente/collaboratore la trova sbloccata in modifica, senza alcun addebito di crediti, per
  // poterla verificare/correggere prima di confermarla con "Conferma e Salva in Portfolio"
  // (handleSaveCompanySizeToPortfolio) — protegge da un invio incompleto o scorretto lato
  // cliente. Il cliente stesso, da qui in poi, resta in sola lettura sulla propria bozza inviata.
  const handleClientSubmitCompanySize = (company: ManagedCompany, draftInput: CompanySizeInput) => {
    if (!currentUser) return;
    const updatedCompany: ManagedCompany = {
      ...company,
      companySizeDraft: {
        input: draftInput,
        savedAt: new Date().toISOString(),
        savedByUserId: currentUser.id,
        savedByUserName: currentUser.name,
      },
      companySizeRequest: company.companySizeRequest
        ? { ...company.companySizeRequest, status: 'submitted', submittedAt: new Date().toISOString() }
        : undefined,
      updatedAt: new Date().toISOString(),
    };
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore client company-size submit sync error', e));
    showToast('Calcolo Dimensione d\'Impresa inviato al consulente per la verifica finale', 'success');
  };

  // Navigate to SIMEST with the MCC Rating class applied
  const handleNavigateToSimestWithRating = (ratingClass: number) => {
    setSimestInput(prev => ({
      ...prev,
      mccRatingClass: ratingClass,
    }));
    setActiveTab('simest');
    showToast(`Classe di Rating MCC ${ratingClass} applicata alla simulazione SIMEST`, 'info');
  };

  // View MCC Rating for a company (ONLY affects MCC Rating tab)
  const handleViewMccRating = (company: ManagedCompany) => {
    setMccEntity(company.applicant);
    if (company.mccRatingAnalysis?.input) {
      setMccRatingInput(company.mccRatingAnalysis.input);
    } else {
      const sector = getMccSectorFromAteco(company.atecoCode);
      setMccRatingInput(createEmptyMccRatingInput(company.atecoCode, sector));
    }
    setActiveTab('mcc-rating');
    showToast(`Caricata valutazione Rating MCC per "${company.companyName}"`, 'info');
  };

  const handleViewCompanySize = (company: ManagedCompany) => {
    setCompanySizeEntity(company.applicant);
    if (company.companySizeAnalysis?.input) {
      setCompanySizeInput(company.companySizeAnalysis.input);
    } else {
      setCompanySizeInput(createEmptyCompanySizeInput(company.applicant?.companyName || company.companyName));
    }
    setActiveTab('company-size');
    showToast(`Caricato calcolo Dimensione d'Impresa per "${company.companyName}"`, 'info');
  };

  // "Riprendi" da un calcolo Dimensione d'Impresa sospeso (card portfolio): trasferisce subito il
  // possesso del blocco "in corso" a chi clicca (il conteggio dei 20 minuti riparte per lui) e
  // porta alla pagina del calcolo. Se esiste una bozza sospesa, questa NON viene cancellata qui
  // di proposito: resta il già esistente pulsante "Riprendi compilazione" dentro
  // CompanySizeModule a farlo, al momento giusto — quel meccanismo gestisce già correttamente
  // anche il caso, diverso, di una bozza inviata dal cliente e in attesa di revisione, e
  // duplicarne la logica qui rischierebbe di rompere proprio quella distinzione. Un solo click in
  // più rispetto all'ideale, ma niente di nuovo da poter sbagliare in un flusso già collaudato.
  const handleResumeCompanySizeCalculation = (company: ManagedCompany) => {
    if (!currentUser) return;
    setCompanySizeEntity(company.applicant);
    setCompanySizeInput(
      company.companySizeDraft?.input
      || company.companySizeAnalysis?.input
      || createEmptyCompanySizeInput(company.applicant?.companyName || company.companyName)
    );
    setCompanyOperationLock(company.id, 'companySizeLock', buildOperationLock(currentUser)).catch(e => console.warn('Firestore transfer company-size lock error', e));
    setActiveTab('company-size');
    showToast(`Hai ripreso il Calcolo Dimensione d'Impresa per "${company.companyName}"`, 'info');
  };

  // "Riprendi" da un Rating MCC sospeso (card portfolio): stessa identica logica di
  // handleResumeCompanySizeCalculation sopra.
  const handleResumeMccRatingCalculation = (company: ManagedCompany) => {
    if (!currentUser) return;
    setMccEntity(company.applicant);
    if (company.mccRatingDraft?.input) {
      setMccRatingInput(company.mccRatingDraft.input);
    } else if (company.mccRatingAnalysis?.input) {
      setMccRatingInput(company.mccRatingAnalysis.input);
    } else {
      const sector = getMccSectorFromAteco(company.atecoCode);
      setMccRatingInput(createEmptyMccRatingInput(company.atecoCode, sector));
    }
    setCompanyOperationLock(company.id, 'mccRatingLock', buildOperationLock(currentUser)).catch(e => console.warn('Firestore transfer MCC rating lock error', e));
    setActiveTab('mcc-rating');
    showToast(`Hai ripreso il Calcolo Rating MCC per "${company.companyName}"`, 'info');
  };

  // View Checklist for a company
  const handleViewChecklist = (company: ManagedCompany) => {
    setChecklistEntity(company.applicant);
    setActiveTab('document-checklist');
    showToast(`Caricata check-list documentale per "${company.companyName}"`, 'info');
  };

  // View Check List DNSH for a company
  const handleViewDnsh = (company: ManagedCompany) => {
    setDnshEntity(company.applicant);
    setActiveTab('dnsh-checklist');
    showToast(`Caricata check list DNSH per "${company.companyName}"`, 'info');
  };

  // Navigate from SIMEST to MCC Rating with the active SIMEST entity/CF
  const handleGoToMccRatingFromSimest = (entity?: EnterpriseEntity) => {
    const targetEntity = entity || simestEntity;
    if (targetEntity && targetEntity.vatNumber) {
      setMccEntity(targetEntity);
      const cleanVat = targetEntity.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const matchedCompany = accessibleCompanies.find(c => {
        const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        return cVat === cleanVat || appVat === cleanVat;
      });

      if (matchedCompany?.mccRatingAnalysis?.input) {
        setMccRatingInput(matchedCompany.mccRatingAnalysis.input);
      } else {
        const ateco = targetEntity.atecoCode || matchedCompany?.atecoCode || '';
        const sector = getMccSectorFromAteco(ateco);
        setMccRatingInput(createEmptyMccRatingInput(ateco, sector));
      }
      showToast(`Codice Fiscale "${cleanVat}" inserito nel Calcolo Rating MCC`, 'info');
    }
    setActiveTab('mcc-rating');
  };

  // Navigate from SIMEST to Company Size with the active SIMEST entity/CF
  const handleGoToCompanySizeFromSimest = (entity?: EnterpriseEntity) => {
    const targetEntity = entity || simestEntity;
    if (targetEntity && targetEntity.vatNumber) {
      setCompanySizeEntity(targetEntity);
      const cleanVat = targetEntity.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const matchedCompany = accessibleCompanies.find(c => {
        const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        return cVat === cleanVat || appVat === cleanVat;
      });

      if (matchedCompany?.companySizeAnalysis?.input) {
        setCompanySizeInput(matchedCompany.companySizeAnalysis.input);
      } else {
        setCompanySizeInput(createEmptyCompanySizeInput(targetEntity.companyName || matchedCompany?.companyName || ''));
      }
      showToast(`Codice Fiscale "${cleanVat}" inserito nel Calcolo Dimensione d'Impresa`, 'info');
    }
    setActiveTab('company-size');
  };

  // Switch active company for SIMEST module (ONLY affects SIMEST tab)
  const handleSimestSwitchCompany = (entity: EnterpriseEntity, newSimestInput?: SimestVerificationInput) => {
    setSimestEntity(entity);
    if (newSimestInput) {
      setSimestInput(newSimestInput);
    }
  };

  // Switch active company for MCC Rating module (ONLY affects MCC Rating tab)
  const handleMccSwitchCompany = (entity: EnterpriseEntity, newMccInput?: MccRatingInput) => {
    setMccEntity(entity);
    if (newMccInput) {
      setMccRatingInput(newMccInput);
    } else {
      setMccRatingInput(createEmptyMccRatingInput(entity.atecoCode));
    }
  };

  // Switch active company for Company Size module (ONLY affects Company Size tab)
  const handleCompanySizeSwitchCompany = (entity: EnterpriseEntity, newCompanySizeInput?: CompanySizeInput) => {
    setCompanySizeEntity(entity);
    if (newCompanySizeInput) {
      setCompanySizeInput(newCompanySizeInput);
    } else {
      setCompanySizeInput(createEmptyCompanySizeInput(entity.companyName));
    }
  };

  // Navigate from SIMEST to De Minimis module based on portfolio status
  const handleNavigateToDeMinimis = (
    target: ManagedCompany | EnterpriseEntity,
    action: 'update' | 'calculate' | 'add_and_calculate'
  ) => {
    if (action === 'add_and_calculate') {
      const entity = target as EnterpriseEntity;
      const cleanVat = (entity.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const now = new Date().toISOString();
      const newCompany: ManagedCompany = {
        id: 'comp_' + (cleanVat || 'new') + '_' + Date.now(),
        companyName: entity.companyName || cleanVat,
        vatNumber: cleanVat,
        city: entity.city || 'Italia',
        atecoCode: (entity.atecoCode && entity.atecoCode.trim() !== '' && entity.atecoCode !== 'Non trovato') ? entity.atecoCode : '',
        status: 'attiva',
        notes: `Aggiunta da SIMEST il ${new Date().toLocaleDateString('it-IT')}`,
        tags: ['PMI', 'SIMEST'],
        applicant: entity,
        relatedEntities: [],
        aids: [],
        simestInput: simestInput,
        ownerId: currentUser?.id,
        ownerEmail: currentUser?.email,
        ownerName: currentUser?.name,
        consultantId: currentUser?.role === 'collaboratore' ? currentUser.parentConsultantId : currentUser?.id,
        createdAt: now,
        updatedAt: now,
      };

      setCompanies(prev => [newCompany, ...prev.filter(c => {
        const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        return !(cVat === cleanVat && (c.ownerId === currentUser?.id || c.ownerEmail === currentUser?.email));
      })]);
      setEntities([entity]);
      setAids([]);
      setSimulatedAidEsl(undefined);
      setActiveTab('deminimis');
      showToast(`Azienda "${entity.companyName}" aggiunta al portfolio. Avvia il calcolo De Minimis.`, 'success');
    } else if (action === 'calculate') {
      const company = target as ManagedCompany;
      const allEnts = [company.applicant, ...(company.relatedEntities || [])];
      setEntities(allEnts);
      setAids(company.aids || []);
      setSimulatedAidEsl(undefined);
      setActiveTab('deminimis');
      showToast(`Perimetro aziendale impostato per "${company.companyName}". Avvia l'analisi De Minimis.`, 'info');
    } else if (action === 'update') {
      const company = target as ManagedCompany;
      const allEnts = [company.applicant, ...(company.relatedEntities || [])];
      setEntities(allEnts);
      setAids(company.aids || []);
      setSimulatedAidEsl(undefined);
      setActiveTab('deminimis');
      showToast(`Azienda "${company.companyName}" caricata. Clicca "Aggiorna" per sincronizzare i dati RNA.`, 'info');
    }
  };

  // If user is not logged in, display the Login Page
  if (!currentUser) {
    return <LoginPage users={users} onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-[#F0F2EF] text-[#12202F] flex flex-col font-sans selection:bg-[#1F3A5F]/20 selection:text-[#12202F]">
      {/* Toast Notification */}
      {notification && (
        <div className="fixed top-4 right-4 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="bg-[#12202F] text-white text-xs font-semibold px-4 py-2.5 rounded-lg shadow-xl border border-[#B8862E]/50 flex items-center gap-2.5">
            <div className={`w-2 h-2 rounded-full ${notification.type === 'error' ? 'bg-rose-400' : notification.type === 'info' ? 'bg-sky-400' : 'bg-[#3C6E47]'} animate-pulse`} />
            <span className="font-sans">{notification.message}</span>
          </div>
        </div>
      )}

      {/* Top Header */}
      <Header
        currentUser={currentUser}
        allUsers={users}
        activeTab={activeTab}
        setActiveTab={(tab: MainNavTab) => {
          clearActiveEntities();
          setActiveTab(tab);
        }}
        onOpenDossier={() => setIsDossierOpen(true)}
        onLogout={handleLogout}
        onOpenChangePassword={() => {
          setPersonalDataModalInitialTab('dati');
          setIsPersonalDataModalOpen(true);
        }}
        onOpenPersonalData={() => {
          setPersonalDataModalInitialTab('dati');
          setIsPersonalDataModalOpen(true);
        }}
        onSwitchUser={handleSwitchUser}
        onOpenCreditsHistory={() => setIsCreditsHistoryOpen(true)}
        onOpenAdminCreditPricing={currentUser.role === 'admin' ? () => setIsPricingModalOpen(true) : undefined}
        onOpenCreditTopup={() => setIsStripeTopupModalOpen(true)}
        onOpenSupportRequest={() => setIsSupportRequestModalOpen(true)}
        onOpenPdfBranding={() => setIsPdfBrandingModalOpen(true)}
        onOpenStorageSettings={() => setIsStorageSettingsOpen(true)}
        onCheckSimestCirculars={currentUser.role === 'admin' ? handleCheckSimestCirculars : undefined}
        isCheckingSimestCirculars={isCheckingSimestCirculars}
        companiesCount={accessibleCompanies.length}
        hasCompanySizeClientAccess={hasCompanySizeClientAccess}
        hasMccRatingClientAccess={hasMccRatingClientAccess}
        hasDnshClientAccess={hasDnshClientAccess}
      />

      {/* Main Container View */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-4 lg:px-6 py-4">
        {activeTab === 'companies' && currentUser.role !== 'client' && (
          <CompaniesModule
            currentUser={currentUser}
            allUsers={users}
            companies={accessibleCompanies}
            referenceDate={referenceDate}
            onSelectCompany={handleSelectCompanyFromPortfolio}
            onSelectCompanyForSimest={handleSelectCompanyForSimest}
            onViewSimestSimulation={handleViewSimestSimulation}
            onNewSimestSimulation={handleNewSimestSimulation}
            onViewMccRating={handleViewMccRating}
            onResumeMccRatingCalculation={handleResumeMccRatingCalculation}
            onViewCompanySize={handleViewCompanySize}
            onResumeCompanySizeCalculation={handleResumeCompanySizeCalculation}
            onViewChecklist={handleViewChecklist}
            onViewDnsh={handleViewDnsh}
            onSaveCurrentSessionAsCompany={handleAddCurrentCompanyToPortfolio}
            onAddCompany={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            onDeleteCompany={handleDeleteCompany}
            onImportCompanies={handleImportCompanies}
          />
        )}

        {activeTab === 'admin-users' && currentUser.role === 'admin' && (
          <AdminUsersPanel
            currentUser={currentUser}
            users={users}
            companies={companies}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onUpdateCompany={handleUpdateCompany}
          />
        )}

        {activeTab === 'collaborators' && (currentUser.role === 'consulente' || currentUser.role === 'admin') && (
          <CollaboratorsPanel
            currentUser={currentUser}
            users={users}
            companies={accessibleCompanies}
            onAddCollaborator={handleAddUser}
            onUpdateCollaborator={handleUpdateUser}
            onDeleteCollaborator={handleDeleteUser}
            onUpdateCompany={handleUpdateCompany}
            onOpenCreditsHistory={() => setIsCreditsHistoryOpen(true)}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
          />
        )}

        {activeTab === 'deminimis' && currentUser.role !== 'client' && (
          <DeMinimisModule
            aids={aids}
            entities={entities}
            currentRegulation={currentRegulation}
            referenceDate={referenceDate}
            calculation={deMinimisCalculation}
            onUpdateAids={handleUpdateAids}
            onUpdateEntities={handleUpdateEntities}
            onSwitchCompany={handleSwitchCompany}
            onSimulateAidEslChange={setSimulatedAidEsl}
            simulatedAidEsl={simulatedAidEsl}
            companies={accessibleCompanies}
            onAddCompanyToPortfolio={handleAddCurrentCompanyToPortfolio}
            currentUser={currentUser}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
            pdfBranding={activePdfBranding}
          />
        )}

        {activeTab === 'mcc-rating' && (currentUser.role !== 'client' || hasMccRatingClientAccess) && (
          <MccRatingModule
            currentUser={currentUser}
            companies={accessibleCompanies}
            users={users}
            currentEntity={mccEntity}
            input={mccRatingInput}
            onChangeInput={setMccRatingInput}
            onSwitchCompany={handleMccSwitchCompany}
            onAddCompanyToPortfolio={handleAddCompany}
            onSaveMccRatingToPortfolio={handleSaveMccRatingToPortfolio}
            onNavigateToSimestWithRating={handleNavigateToSimestWithRating}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
            pdfBranding={activePdfBranding}
            onRequestClientCompilation={handleRequestMccRatingCompilation}
            onCancelMccRatingRequest={handleCancelMccRatingRequest}
            onClientSubmitMccRating={handleClientSubmitMccRating}
            onSaveMccRatingDraft={handleSaveMccRatingDraft}
            onResumeMccRatingDraft={handleResumeMccRatingDraft}
          />
        )}

        {activeTab === 'simest' && currentUser.role !== 'client' && (
          <SimestModule
            input={simestInput}
            onChangeInput={setSimestInput}
            result={simestResult}
            deMinimisCalculation={deMinimisCalculation}
            onGoToDeMinimisTab={() => setActiveTab('deminimis')}
            onGoToMccRatingTab={handleGoToMccRatingFromSimest}
            onGoToCompanySizeTab={handleGoToCompanySizeFromSimest}
            onNavigateToDeMinimis={handleNavigateToDeMinimis}
            currentUser={currentUser}
            companies={accessibleCompanies}
            currentEntity={simestEntity}
            onSwitchCompany={handleSimestSwitchCompany}
            onAddCompanyToPortfolio={handleAddCompany}
            onSaveSimestAnalysisToPortfolio={handleSaveSimestAnalysisToPortfolio}
            onDeleteSimestAnalysisFromPortfolio={handleDeleteSimestAnalysisFromPortfolio}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
            pdfBranding={activePdfBranding}
          />
        )}

        {activeTab === 'company-size' && (currentUser.role !== 'client' || hasCompanySizeClientAccess) && (
          <CompanySizeModule
            currentUser={currentUser}
            companies={accessibleCompanies}
            users={users}
            currentEntity={companySizeEntity}
            input={companySizeInput}
            onChangeInput={setCompanySizeInput}
            onSwitchCompany={handleCompanySizeSwitchCompany}
            onAddCompanyToPortfolio={handleAddCompany}
            onSaveCompanySizeToPortfolio={handleSaveCompanySizeToPortfolio}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
            onRequestClientCompilation={handleRequestCompanySizeCompilation}
            onCancelCompanySizeRequest={handleCancelCompanySizeRequest}
            onClientSubmitCompanySize={handleClientSubmitCompanySize}
            onSaveCompanySizeDraft={handleSaveCompanySizeDraft}
            onResumeCompanySizeDraft={handleResumeCompanySizeDraft}
          />
        )}

        {activeTab === 'dnsh-checklist' && (currentUser.role !== 'client' || hasDnshClientAccess) && (
          <DnshModule
            currentUser={currentUser}
            users={users}
            companies={accessibleCompanies}
            currentEntity={dnshEntity}
            onSwitchCompany={setDnshEntity}
            onAddCompanyToPortfolio={handleAddCompany}
            onSaveDnshAssessmentToPortfolio={handleSaveDnshAssessmentToPortfolio}
            onDeleteDnshAssessmentFromPortfolio={handleDeleteDnshAssessmentFromPortfolio}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
            onRequestDnshCompilation={handleRequestDnshCompilation}
            onCancelDnshClientRequest={handleCancelDnshClientRequest}
            onClientSubmitDnshAssessment={handleClientSubmitDnshAssessment}
            pdfBranding={activePdfBranding}
          />
        )}

        {activeTab === 'document-checklist' && (
          <DocumentChecklistModule
            currentUser={currentUser}
            companies={accessibleCompanies}
            currentEntity={checklistEntity}
            onSwitchCompany={setChecklistEntity}
            onAddCompanyToPortfolio={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            users={users}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onOpenChangePassword={() => setIsChangePasswordModalOpen(true)}
            onPerformCreditOperation={handlePerformCreditOperation}
            onRefundCreditOperation={handleRefundCreditOperation}
            onCheckCreditAvailability={handleCheckCreditAvailability}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-[#12202F] text-slate-300 text-[11px] border-t border-[#253D57] py-3.5 mt-6 print:hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="font-serif font-bold text-white tracking-wide">Agevoly</span>
            <span className="text-[#B8862E] font-bold">.</span>
            <span className="text-slate-300">Piattaforma per i professionisti della finanza agevolata.</span>
          </div>
          <div className="text-[10px] text-slate-400 font-mono text-right flex items-center gap-1.5">
            <span>Agevoly © 2026 - 01979510490 - Agevoly</span>
            <span className="text-slate-600">•</span>
            <a
              href="/Cookie_Policy_Agevoly.pdf"
              download
              className="text-slate-500 hover:text-[#B8862E] underline underline-offset-2 transition"
            >
              Cookie Policy
            </a>
          </div>
        </div>
      </footer>

      {/* Forced Password Change Modal for First Login */}
      {currentUser && (
        <ChangePasswordModal
          user={currentUser}
          isOpen={isForcedPasswordChangeOpen}
          isForcedFirstLogin={true}
          onSavePassword={handleSavePassword}
          onLogout={handleLogout}
        />
      )}

      {/* On-Demand Personal Data & Security Modal (replaces old password modal) */}
      {currentUser && (
        <PersonalDataModal
          user={currentUser}
          isOpen={isPersonalDataModalOpen || isChangePasswordModalOpen}
          initialTab={personalDataModalInitialTab}
          onClose={() => {
            setIsPersonalDataModalOpen(false);
            setIsChangePasswordModalOpen(false);
            if (reopenStripeTopupAfterBilling) {
              setReopenStripeTopupAfterBilling(false);
              setIsStripeTopupModalOpen(true);
            }
          }}
          onUpdateUser={handleUpdateUser}
          onSavePassword={handleSavePassword}
          onDeleteAccount={handleDeleteCurrentUserAccount}
          onOpenCreditsHistory={() => setIsCreditsHistoryOpen(true)}
        />
      )}

      {/* Personalizza PDF (solo consulenti) */}
      {currentUser && currentUser.role === 'consulente' && (
        <PdfBrandingModal
          user={currentUser}
          isOpen={isPdfBrandingModalOpen}
          onClose={() => setIsPdfBrandingModalOpen(false)}
          onSave={handleSavePdfBranding}
        />
      )}

      {/* Archiviazione documenti su cloud del consulente (consulenti e admin) */}
      {currentUser && (currentUser.role === 'consulente' || currentUser.role === 'admin') && (
        <StorageSettingsModal
          isOpen={isStorageSettingsOpen}
          onClose={() => setIsStorageSettingsOpen(false)}
        />
      )}

      {/* Avviso circolari SIMEST modificate (solo admin) */}
      <SimestCircularAlertModal
        changes={pendingCircularChanges}
        onAcknowledge={handleAcknowledgeCircularChanges}
      />

      {/* Dossier Modal */}
      <DossierModal
        isOpen={isDossierOpen}
        onClose={() => setIsDossierOpen(false)}
        deMinimisCalculation={deMinimisCalculation}
        simestResult={simestResult}
        simestInput={simestInput}
        entities={entities}
        currentRegulation={currentRegulation}
        pdfBranding={activePdfBranding}
      />

      {/* Credits History Modal */}
      {currentUser && (
        <CreditsHistoryModal
          isOpen={isCreditsHistoryOpen}
          onClose={() => setIsCreditsHistoryOpen(false)}
          currentUser={currentUser}
          allUsers={users}
          onOpenPricingConfig={currentUser.role === 'admin' ? () => setIsPricingModalOpen(true) : undefined}
          onOpenCreditTopup={() => setIsStripeTopupModalOpen(true)}
        />
      )}

      {/* Stripe Credit Topup Modal */}
      {currentUser && (
        <StripeCreditTopupModal
          isOpen={isStripeTopupModalOpen}
          onClose={() => setIsStripeTopupModalOpen(false)}
          currentUser={currentUser}
          allUsers={users}
          onUpdateUser={(updated) => handleUpdateUser(updated, true)}
          onSuccessToast={(msg) => showToast(msg, 'success')}
          onRequireBillingData={() => {
            setIsStripeTopupModalOpen(false);
            setReopenStripeTopupAfterBilling(true);
            setPersonalDataModalInitialTab('fatturazione');
            setIsPersonalDataModalOpen(true);
          }}
        />
      )}

      {/* Support / Assistance Request Modal */}
      {currentUser && (
        <SupportRequestModal
          isOpen={isSupportRequestModalOpen}
          onClose={() => setIsSupportRequestModalOpen(false)}
          currentUser={currentUser}
        />
      )}

      {/* Admin Credit Pricing Modal */}
      {currentUser && currentUser.role === 'admin' && (
        <AdminCreditPricingModal
          isOpen={isPricingModalOpen}
          onClose={() => setIsPricingModalOpen(false)}
          adminEmail={currentUser.email}
        />
      )}

      {/* Insufficient Credits Modal */}
      {insufficientCreditsModal && (
        <InsufficientCreditsModal
          isOpen={insufficientCreditsModal.isOpen}
          onClose={() => setInsufficientCreditsModal(null)}
          operation={insufficientCreditsModal.operation}
          requiredCredits={insufficientCreditsModal.requiredCredits}
          availableCredits={insufficientCreditsModal.availableCredits}
          consultantName={insufficientCreditsModal.consultantName}
          isCollaborator={insufficientCreditsModal.isCollaborator}
          onOpenCreditsHistory={() => {
            setInsufficientCreditsModal(null);
            setIsCreditsHistoryOpen(true);
          }}
          onOpenCreditTopup={() => {
            setInsufficientCreditsModal(null);
            setIsStripeTopupModalOpen(true);
          }}
        />
      )}

      {/* Expiring Credits Warning Modal (< 30 days before 36-month expiration, Consultant Only) */}
      {currentUser && currentUser.role === 'consulente' && expiringCreditsSummary && (
        <ExpiringCreditsWarningModal
          isOpen={isExpiringCreditsWarningOpen}
          expiringSummary={expiringCreditsSummary}
          summary={expiringCreditsSummary}
          consultantName={currentUser.name}
          totalCredits={typeof currentUser.credits === 'number' ? currentUser.credits : 0}
          onClose={handleCloseExpiringCreditsWarning}
          onOpenCreditsHistory={() => {
            setIsExpiringCreditsWarningOpen(false);
            setIsCreditsHistoryOpen(true);
          }}
          onViewCreditsHistory={() => {
            setIsExpiringCreditsWarningOpen(false);
            setIsCreditsHistoryOpen(true);
          }}
        />
      )}

      {/* Mandatory B2B Qualification Modal for Non-Admin Users without VAT */}
      {currentUser && isB2BOnboardingNeeded && (
        <B2BOnboardingModal
          isOpen={isB2BOnboardingNeeded}
          currentUser={currentUser}
          allUsers={users}
          onComplete={handleCompleteB2BOnboarding}
          onLogout={handleLogout}
        />
      )}
    </div>
  );
}
