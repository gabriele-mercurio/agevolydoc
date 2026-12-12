import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Ruler, Loader2 } from 'lucide-react';
import {
  DeMinimisAid, 
  EnterpriseEntity, 
  DeMinimisRegulation, 
  SimestVerificationInput,
  DeMinimisCalculationResult,
  SimestVerificationResult,
  ManagedCompany,
  CompanyDocumentChecklist,
  ProjectRecord,
  SavedSimestAnalysis,
  CalculationAuthorStamp,
  SavedMccRatingAnalysis,
  MccRatingInput,
  SavedCompanySizeAnalysis,
  CompanySizeInput,
  CompanySizeClientRequest,
  MccRatingClientRequest,
  AppUser,
  PdfBrandingData,
  SalesStage,
} from './types';
import { DE_MINIMIS_REGULATIONS } from './data/deMinimisRegulations';
import { SIMEST_MEASURES } from './data/simestMeasures';
import { calculateDeMinimis, formatEuro } from './utils/deMinimisCalculations';
import { calculateSimestEligibility, createEmptySimestInput } from './utils/simestCalculations';
import { getMccSectorFromAteco, createEmptyMccRatingInput } from './utils/mccRatingCalculations';
import { createEmptyCompanySizeInput } from './utils/companySizeCalculations';
import { EMPTY_ENTITY, clientCompanies, hasFullAccess, isStaff, isCompanyAccessibleToUser, isVatBelongingToUnauthorizedCompany, resolveOwnerForCompanyCreation, canUserDeleteCompany } from './utils/accessControl';
import { buildOperationLock } from './utils/operationLocks';
import { fetchAllGroupAids } from './utils/rnaFetcher';
import type { CompanySizeRequestRecipient } from './components/CompanySize/RequestCompanySizeClientModal';
import type { MccRatingRequestRecipient } from './components/MccRating/RequestMccRatingClientModal';
import { Header, MainNavTab } from './components/Header';
import { LoginPage } from './components/Auth/LoginPage';
import { PersonalDataModal } from './components/Auth/PersonalDataModal';
import { PdfBrandingModal } from './components/Consultant/PdfBrandingModal';
import { SimestCircularAlertModal } from './components/Simest/SimestCircularAlertModal';
import { UsersPanel } from './components/Admin/UsersPanel';
import { DeMinimisModule } from './components/DeMinimis/DeMinimisModule';
import { SimestModule } from './components/Simest/SimestModule';
import { ToscanaInternazModule, ToscanaPendingAction } from './components/ToscanaInternaz/ToscanaInternazModule';
import { toscanaSimulationsOf } from './utils/toscanaInternaz';
import { MccRatingModule } from './components/MccRating/MccRatingModule';
import { CompanySizeModule } from './components/CompanySize/CompanySizeModule';
import { DocumentChecklistModule } from './components/Checklist/DocumentChecklistModule';
import { CompaniesModule } from './components/Companies/CompaniesModule';
import { SalesFunnelPage } from './components/Companies/SalesFunnelPage';
import { TechWorkloadPage } from './components/Admin/TechWorkloadPage';
import { CompensationPage } from './components/Compensation/CompensationPage';
import { DriveSettingsModal } from './components/Admin/DriveSettingsModal';
import { RnaDataModal } from './components/Admin/RnaDataModal';
import { MyStatementsPage } from './components/Compensation/MyStatementsPage';
import { BandiPage } from './components/Bandi/BandiPage';
import { ContractsPage } from './components/Contracts/ContractsPage';
import { ClientDashboardPage } from './components/Dashboard/ClientDashboardPage';
import { canEditSalesStage, withSalesStage } from './utils/salesFunnel';
import { DossierModal } from './components/DossierModal';
import { AccessLinkModal, AccessLinkNotice } from './components/common/AccessLinkModal';
import { openPhase as projectOpenPhase, statusLabel as projectStatusLabel } from './utils/projectLifecycle';
import { CalculationsRegistry, RegistryRow, RegistryColumn, RegistryCell, formatRegistryDate } from './components/common/CalculationsRegistry';
import { onAuthStateChanged, updatePassword } from 'firebase/auth';
import {
  auth,
  saveUserToFirestore,
  getUserFromFirestore,
  subscribeToUsers,
  syncDriveAccess,
  subscribeToCompanies,
  saveCompanyToFirestore,
  clearCompanySizeFieldsInFirestore,
  deleteCompanyFromFirestore,
  logoutUser,
  createManagedUser,
  deleteManagedUser,
  subscribeToOrganizationSettings,
  saveOrganizationPdfBranding,
  OrganizationSettings,
  getUnacknowledgedSimestCircularChanges,
  acknowledgeSimestCircularChanges,
  triggerSimestCircularCheck,
  SimestCircularChange,
  setCompanyOperationLock,
  saveSimestAnalysisToFirestore,
  saveCompanySalesStage,
  deleteProjectWithPhases,
  companyVatExists,
  deleteSimestAnalysisFromFirestore,
  subscribeToChecklists,
  subscribeToProjects
} from './firebase';
import { getSimestAnalysesList } from './utils/simestAnalyses';

const DEMINIMIS_STORAGE_KEY = 'deminimis_simest_suite_v1';
const SIMEST_STORAGE_KEY = 'fa_suite_simest_state_v1';
const MCC_STORAGE_KEY = 'fa_suite_mcc_state_v1';
const COMPANIES_STORAGE_KEY = 'fa_suite_managed_companies_v1';

const INITIAL_COMPANIES: ManagedCompany[] = [];

const normalizeVatNumber = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

// Sezioni che, aperte dal menu, mostrano prima l'elenco dei calcoli (vedi CalculationsRegistry).
const REGISTRY_TABS: MainNavTab[] = ['deminimis', 'company-size', 'mcc-rating', 'simest', 'document-checklist', 'toscana-internaz'];

// Le date dei calcoli sono ISO oppure "GG/MM/AAAA" (i salvataggi più vecchi).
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

  // On-demand personal data & security modal (replaces old password modal)
  const [isPersonalDataModalOpen, setIsPersonalDataModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [personalDataModalInitialTab, setPersonalDataModalInitialTab] = useState<'dati' | 'password'>('dati');
  const [isPdfBrandingModalOpen, setIsPdfBrandingModalOpen] = useState(false);
  const [isDriveSettingsOpen, setIsDriveSettingsOpen] = useState(false);
  const [isRnaDataOpen, setIsRnaDataOpen] = useState(false);
  // Circolari SIMEST modificate non ancora "viste" dall'admin: valorizzato al massimo una volta
  // per sessione (vedi effetto sotto), svuotato dopo la conferma.
  const [pendingCircularChanges, setPendingCircularChanges] = useState<SimestCircularChange[]>([]);
  const hasCheckedCircularChangesRef = useRef(false);

  // Al primo accesso admin della sessione, verifica se qualche circolare SIMEST è stata
  // modificata dall'ultima volta che è stata "vista": la mail parte subito quando la modifica
  // viene rilevata dal controllo periodico lato server, questo avviso in app è un secondo
  // promemoria per chi non controlla la casella SIMEST_ALERT_EMAIL di frequente.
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
    if (currentUser?.role === 'client') return 'client-dashboard';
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
    // La copia locale è solo una cache (i dati veri sono su Firestore): se lo spazio del browser
    // (circa 5 MB) è finito si liberano le copie locali e si riprova, altrimenti si rinuncia. Un
    // errore qui non intercettato bloccava la pagina (schermo bianco) dopo ogni modifica.
    const serialized = JSON.stringify(companies);
    try {
      localStorage.setItem(COMPANIES_STORAGE_KEY, serialized);
    } catch {
      try {
        Object.keys(localStorage)
          .filter(k => k === COMPANIES_STORAGE_KEY || k.startsWith('fa_suite_company_checklists_'))
          .forEach(k => localStorage.removeItem(k));
        localStorage.setItem(COMPANIES_STORAGE_KEY, serialized);
      } catch {
        console.warn('Copia locale delle aziende non salvata: spazio del browser esaurito.');
      }
    }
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
            const realFirestoreCompanies = firestoreCompanies;
            setCompanies(prev => {
              const map = new Map<string, ManagedCompany>();
              // Firestore companies take precedence
              realFirestoreCompanies.forEach(c => map.set(c.id, c));
              // Tiene solo le aziende appena create e non ancora arrivate da Firestore: una copia
              // più vecchia che Firestore non restituisce è stata eliminata o non è più visibile a
              // questo utente, e non deve ricomparire (né essere risalvata).
              const recent = Date.now() - 2 * 60 * 1000;
              prev.forEach(c => {
                if (map.has(c.id)) return;
                const stamp = Date.parse((c as any).updatedAt || (c as any).createdAt || '');
                if (Number.isFinite(stamp) && stamp >= recent) map.set(c.id, c);
              });
              // Sempre la versione di Firestore: confrontare solo updatedAt teneva copie locali
              // superate quando un documento cambiava senza aggiornare quel campo.
              return Array.from(map.values());
            });
          }
        }, currentUser);
      }
    });
    return () => {
      if (unsubscribeFirestore) unsubscribeFirestore();
      unsubscribeAuth();
    };
  }, [currentUser?.id, currentUser?.role]);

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
  // Progetto da aprire subito quando lo si sceglie dall'elenco (vedi DocumentChecklistModule).
  const [preferredChecklistId, setPreferredChecklistId] = useState<string | undefined>(undefined);

  // Elenco dei calcoli: entrando in una sezione dal menu il personale vede prima l'elenco dei
  // calcoli/simulazioni/progetti, non la ricerca per P.IVA. Si chiude aprendo un elemento o con "Nuovo".
  const [registryOpen, setRegistryOpen] = useState(false);
  // Simulazione SIMEST da aprire in visualizza/modifica, scelta dall'elenco (vedi SimestModule).
  const [simestPendingAction, setSimestPendingAction] = useState<{ companyId: string; analysisId: string; mode: 'view' | 'edit' } | undefined>(undefined);
  const [toscanaPendingAction, setToscanaPendingAction] = useState<ToscanaPendingAction | undefined>(undefined);
  const [registryChecklists, setRegistryChecklists] = useState<CompanyDocumentChecklist[]>([]);
  const [registryProjects, setRegistryProjects] = useState<ProjectRecord[]>([]);
  // Eliminazione di un progetto dall'elenco (solo admin): progetto da confermare e operazione in corso.
  const [projectToDelete, setProjectToDelete] = useState<ProjectRecord | null>(null);
  // Nuovo contratto aperto dalla card di un'azienda.
  const [contractCompanyId, setContractCompanyId] = useState<string | undefined>(undefined);
  const clearContractCompany = useCallback(() => setContractCompanyId(undefined), []);
  // Dashboard Cliente aperta dalla card di un'azienda.
  const [dashboardCompanyId, setDashboardCompanyId] = useState<string | undefined>(undefined);

  // Cliente di più aziende (stessa email): all'accesso sceglie l'azienda, ricordata per la sessione.
  const myClientCompanies = useMemo(
    () => (currentUser?.role === 'client' ? clientCompanies(currentUser) : []),
    [currentUser]
  );
  const [clientCompanyVat, setClientCompanyVat] = useState<string | undefined>(undefined);
  const clientCompanyKey = currentUser ? `edigest_client_company_${currentUser.id}` : '';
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
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const showRegistry = registryOpen && isStaff(currentUser) && REGISTRY_TABS.includes(activeTab);
  useEffect(() => {
    if (!showRegistry || activeTab !== 'document-checklist' || !currentUser) return;
    const stopChecklists = subscribeToChecklists(setRegistryChecklists, currentUser);
    const stopProjects = subscribeToProjects(setRegistryProjects, currentUser);
    return () => { stopChecklists(); stopProjects(); };
  }, [showRegistry, activeTab, currentUser]);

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

  // Companies accessible to the currently logged in user (centralized RBAC policy)
  const accessibleCompanies = useMemo(() => {
    if (!currentUser) return [];
    return companies.filter(c => isCompanyAccessibleToUser(c, currentUser, users));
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

  // Impostazioni comuni della società (intestazione dei PDF), lette da tutti gli utenti.
  const [organizationSettings, setOrganizationSettings] = useState<OrganizationSettings>({});
  useEffect(() => {
    if (!currentUser?.id) {
      setOrganizationSettings({});
      return;
    }
    return subscribeToOrganizationSettings(setOrganizationSettings);
  }, [currentUser?.id]);

  // Intestazione PDF della società, passata a tutti i moduli che generano un PDF.
  const activePdfBranding = organizationSettings.pdfBranding;

  // Il funnel di vendita è solo per admin e consulenti, il carico di lavoro dei tecnici solo per l'admin.
  useEffect(() => {
    if (activeTab === 'sales-funnel' && !hasFullAccess(currentUser)) setActiveTab('companies');
    if (activeTab === 'tech-workload' && currentUser?.role !== 'admin') setActiveTab('companies');
    if (activeTab === 'compensations' && currentUser?.role !== 'admin') setActiveTab('companies');
    if (activeTab === 'my-statements' && !isStaff(currentUser)) setActiveTab('client-dashboard');
    if (activeTab === 'bandi' && !isStaff(currentUser)) setActiveTab('document-checklist');
    if (activeTab === 'contracts' && !hasFullAccess(currentUser)) setActiveTab('companies');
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
    if (hasCompanySizeClientAccess) allowedClientTabs.push('company-size');
    if (hasMccRatingClientAccess) allowedClientTabs.push('mcc-rating');
    if (!allowedClientTabs.includes(activeTab)) {
      setActiveTab('client-dashboard');
    }
  }, [currentUser, activeTab, hasCompanySizeClientAccess, hasMccRatingClientAccess]);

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
  }, [currentUser, accessibleCompanies, companies, entities, simestEntity, mccEntity, companySizeEntity, checklistEntity]);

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
  // ripristinata o accesso dalla pagina di login dopo un'uscita). Prima partiva solo al ripristino
  // della sessione, e dopo logout + login l'elenco restava vuoto fino al ricaricamento della pagina.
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
    // Le aziende in cache locale appartengono alla sessione appena chiusa: su un PC condiviso non
    // devono restare disponibili al prossimo utente.
    localStorage.removeItem(COMPANIES_STORAGE_KEY);
    // Anche le copie locali delle check-list (per azienda) e dei modelli.
    try {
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
      setIsChangePasswordModalOpen(false);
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
    // Un nuovo amministratore vede tutte le cartelle Drive.
    if (newUser.role === 'admin' && currentUser?.role === 'admin') {
      setTimeout(() => syncDriveAccess({ all: true }).catch(err => console.warn('Condivisioni Drive non riallineate', err)), 2500);
    }
  };

  const handleUpdateUser = (updatedUser: AppUser, silent = false) => {
    const previous = users.find(u => u.id === updatedUser.id);
    setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
    // Ruolo o stato cambiati (es. sospeso, nuovo amministratore): le cartelle Drive si riallineano.
    if (currentUser?.role === 'admin' && previous && (previous.role !== updatedUser.role || (previous.status || 'attivo') !== (updatedUser.status || 'attivo'))) {
      setTimeout(() => syncDriveAccess({ all: true }).catch(err => console.warn('Condivisioni Drive non riallineate', err)), 2500);
    }
    if (currentUser && currentUser.id === updatedUser.id) {
      setCurrentUser(updatedUser);
    }
    saveUserToFirestore(updatedUser).catch(e => console.warn('Firestore user update sync error', e));
    if (!silent) {
      showToast(`Utente "${updatedUser.name}" aggiornato con successo.`, 'success');
    }
  };

  const handleSavePdfBranding = (branding: PdfBrandingData) => {
    saveOrganizationPdfBranding(branding)
      .then(() => showToast('Intestazione PDF aggiornata.', 'success'))
      .catch(() => showToast('Salvataggio dell\'intestazione PDF non riuscito.', 'error'));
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
    // Chi è stato eliminato perde l'accesso alle cartelle Drive.
    syncDriveAccess({ all: true }).catch(err => console.warn('Condivisioni Drive non riallineate', err));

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

  // Chi salva un calcolo e quando (vedi CalculationAuthorStamp): alimenta gli elenchi dei calcoli.
  const authorStamp = (): CalculationAuthorStamp => ({
    savedAt: new Date().toISOString(),
    savedById: currentUser?.id,
    savedByName: currentUser?.name,
  });
  const stampIfMissing = <T extends CalculationAuthorStamp>(analysis: T | undefined): T | undefined =>
    analysis && !analysis.savedById ? { ...analysis, ...authorStamp() } : analysis;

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
    regulationIdOverride?: string,
    // true quando l'utente ha appena fatto un calcolo De Minimis (ricerca RNA o modifica degli
    // aiuti): lo registra come autore. Un semplice cambio di azienda non conta.
    isDeMinimisCalculation = false
  ) => {
    if (!applicant || !applicant.vatNumber || !currentUser) return;
    const cleanVat = applicant.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanVat) return;

    const now = new Date().toISOString();

    const existing = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const isVatMatch = cVat === cleanVat || appVat === cleanVat;
      if (!isVatMatch) return false;

      return isCompanyAccessibleToUser(c, currentUser, users);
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
      // non sostituisce quello già indicato nei Dati anagrafici.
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
      ...(isDeMinimisCalculation ? {
        deMinimisCalculatedAt: now,
        deMinimisCalculatedById: currentUser?.id,
        deMinimisCalculatedByName: currentUser?.name,
      } : {}),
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
      const matchedPortfolioCompanyForSwitch = companies.find(c => {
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

    syncCompanyToPortfolioIfExisting(newApplicant, [], newAids, simestInput, newAids.length > 0, resolvedRegulationId, Boolean(freshCalcRegulationId));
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
      syncCompanyToPortfolioIfExisting(mainApplicant, related, newAids, simestInput, true, freshCalcRegulationId, true);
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
        deMinimisAvailable: compDeMinimis !== undefined ? compDeMinimis : 300000,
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
      deMinimisAvailable: compDeMinimis !== undefined ? compDeMinimis : 300000,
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
        ? `Aggiunta dal tecnico ${currentUser?.name} il ${new Date().toLocaleDateString('it-IT')}`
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

    // Il tecnico passa da handleAddCompany: controllo dei doppioni e azienda assegnata a lui.
    if (currentUser?.role === 'collaboratore') {
      handleAddCompany(newCompany);
      return;
    }

    setCompanies(prev => [newCompany, ...prev.filter(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const isSameUser = c.ownerId === resolved.ownerId || c.ownerEmail === resolved.ownerEmail;
      return !(cVat === cleanVat && isSameUser);
    })]);

    saveCompanyToFirestore(newCompany, users).catch(e => console.warn('Firestore add current company sync error', e));

    showToast(`Azienda "${mainApplicant.companyName}" salvata nel portfolio`, 'success');
  };

  const handleAddCompany = async (newCompany: ManagedCompany) => {
    // Le aziende le aggiungono admin, consulenti e tecnici (anche nelle regole Firestore); i clienti no.
    if (!isStaff(currentUser)) {
      showToast("Solo il personale può aggiungere aziende al portfolio.", 'error');
      return;
    }
    const byTechnician = currentUser?.role === 'collaboratore';
    // Consulenti e tecnici non vedono le aziende degli altri: niente doppioni di un'azienda già in EdiGest.
    const vatToCheck = normalizeVatNumber(newCompany.vatNumber || newCompany.applicant?.vatNumber);
    if (currentUser?.role !== 'admin' && vatToCheck.length >= 8) {
      try {
        if (await companyVatExists(vatToCheck)) {
          showToast("Questa azienda è già in EdiGest ma non è assegnata a te: chiedi all'amministratore di assegnartela.", 'error');
          return;
        }
      } catch (e: any) {
        showToast(e?.message || 'Verifica della partita IVA non riuscita: riprova.', 'error');
        return;
      }
    }
    const resolved = resolveOwnerForCompanyCreation(currentUser, users);
    const hasUnstampedDeMinimis = (newCompany.aids || []).length > 0 && !newCompany.deMinimisCalculatedAt;
    const companyToSave: ManagedCompany = {
      ...newCompany,
      // Calcoli fatti prima di aggiungere l'azienda al portfolio: l'autore è chi la aggiunge.
      mccRatingAnalysis: stampIfMissing(newCompany.mccRatingAnalysis),
      companySizeAnalysis: stampIfMissing(newCompany.companySizeAnalysis),
      simestAnalyses: newCompany.simestAnalyses
        ? Object.fromEntries(Object.entries(newCompany.simestAnalyses).map(([id, a]) => [id, stampIfMissing(a)!]))
        : undefined,
      ...(hasUnstampedDeMinimis ? {
        deMinimisCalculatedAt: new Date().toISOString(),
        deMinimisCalculatedById: currentUser?.id,
        deMinimisCalculatedByName: currentUser?.name,
      } : {}),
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

  // Fase del funnel di vendita (solo admin e consulenti): subito sulla card, poi su Firestore.
  const handleChangeSalesStage = (company: ManagedCompany, stage: SalesStage) => {
    if (!currentUser || !canEditSalesStage(currentUser)) return;
    const updated = withSalesStage(company, stage, currentUser);
    setCompanies(prev => prev.map(c => (c.id === company.id ? updated : c)));
    saveCompanySalesStage(company.id, {
      salesStage: updated.salesStage,
      salesStageChangedAt: updated.salesStageChangedAt,
      salesStageChangedById: updated.salesStageChangedById,
      salesStageChangedByName: updated.salesStageChangedByName,
      updatedAt: updated.updatedAt,
    }).catch(err => {
      console.error('Salvataggio della fase del funnel non riuscito', err);
      setCompanies(prev => prev.map(c => (c.id === company.id ? company : c)));
      showToast('Fase del funnel non salvata: riprova.', 'error');
    });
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
      syncCompanyToPortfolioIfExisting(newEntities[0], related, aids, simestInput, false, freshCalcRegulationId, Boolean(freshCalcRegulationId));
    }
  };

  // Save or add a SIMEST analysis to a company's historical record in portfolio.
  // Scrive SOLO la chiave del singolo progetto (simestAnalyses.<id>) invece di ricostruire e
  // riscrivere l'intero storico: così due progetti diversi della stessa azienda salvati in
  // concorrenza da utenti diversi non si cancellano più a vicenda (vedi getSimestAnalysesList).
  const handleSaveSimestAnalysisToPortfolio = (company: ManagedCompany, analysis: SavedSimestAnalysis) => {
    const now = new Date().toISOString();
    const stampedAnalysis: SavedSimestAnalysis = { ...analysis, ...authorStamp(), savedAt: now };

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

  // Consolidate an MCC Rating analysis as the current evaluation for a company in portfolio. Se
  // esiste una richiesta al cliente in stato 'submitted', questa è ANCHE l'azione che la rende
  // definitiva (passa a 'confirmed', svuota la bozza) — stessa logica del Calcolo Dimensione.
  const handleSaveMccRatingToPortfolio = (company: ManagedCompany, analysis: SavedMccRatingAnalysis) => {
    const isReviewConfirmation = company.mccRatingRequest?.status === 'submitted';
    const updatedCompany: ManagedCompany = {
      ...company,
      mccRatingAnalysis: { ...analysis, ...authorStamp() },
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

  // "Riprendi compilazione" per il Rating MCC.
  const handleResumeMccRatingDraft = (company: ManagedCompany) => {
    const updatedCompany: ManagedCompany = { ...company, updatedAt: new Date().toISOString() };
    delete updatedCompany.mccRatingDraft;
    setCompanies(prev => prev.map(c => c.id === company.id ? updatedCompany : c));
    saveCompanyToFirestore(updatedCompany, users).catch(e => console.warn('Firestore resume MCC rating draft sync error', e));
    clearCompanySizeFieldsInFirestore(company.id, ['mccRatingDraft']).catch(e => console.warn('Firestore clear MCC rating draft field error', e));
  };

  // Il consulente (o il suo collaboratore) chiede al cliente di compilare/aggiornare autonomamente
  // il Rating MCC: stessa identica logica di handleRequestCompanySizeCompilation.
  // Cliente destinatario di una richiesta di compilazione: il server lo crea se è nuovo (e gli
  // invia il link per impostare la password) o, se ha già un account, gli invia un avviso.
  const resolveRequestRecipient = async (
    recipient: CompanySizeRequestRecipient | MccRatingRequestRecipient,
    company: ManagedCompany,
    inviteContext: string
  ): Promise<AppUser | null> => {
    const existing = recipient.mode === 'existing' ? users.find(u => u.id === recipient.userId) : undefined;
    if (recipient.mode === 'existing' && !existing) {
      showToast('Cliente non trovato.', 'error');
      return null;
    }
    const email = existing?.email || (recipient.mode === 'new' ? recipient.email : '');
    const result = await createManagedUser({
      email,
      name: existing?.name || (recipient.mode === 'new' && recipient.name) || email.split('@')[0],
      role: 'client',
      assignedCompanyVat: normalizeVatNumber(company.vatNumber || company.applicant?.vatNumber),
      assignedCompanyName: company.companyName,
      inviteContext,
    });
    handleAddUser(result.user);
    if (result.accessLink) {
      setAccessLinkNotices([{ email: result.user.email, link: result.accessLink }]);
    } else {
      showToast(
        result.emailSent
          ? `Richiesta di compilazione inviata a ${result.user.email}`
          : `Richiesta creata per ${result.user.email} (email non inviata)`,
        result.emailSent ? 'success' : 'info'
      );
    }
    return result.user;
  };

  const handleRequestMccRatingCompilation = async (
    company: ManagedCompany,
    recipient: MccRatingRequestRecipient,
    requestType: 'nuovo' | 'aggiornamento'
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const clientUser = await resolveRequestRecipient(recipient, company, `Rating MCC - ${company.companyName}`);
      if (!clientUser) return false;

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
      await saveCompanyToFirestore(updatedCompany, users);
      return true;
    } catch (err) {
      console.error('Error requesting MCC Rating compilation from client:', err);
      showToast('Invio della richiesta non riuscito.', 'error');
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
  // la bozza di lavoro, che non serve più (sia nel normale flusso diretto del consulente sia
  // nella revisione di un invio del cliente).
  const handleSaveCompanySizeToPortfolio = (company: ManagedCompany, analysis: SavedCompanySizeAnalysis) => {
    const isReviewConfirmation = company.companySizeRequest?.status === 'submitted';
    const updatedCompany: ManagedCompany = {
      ...company,
      companySizeAnalysis: { ...analysis, ...authorStamp() },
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

  // "Riprendi compilazione": rimuove la bozza sospesa e sblocca di nuovo la modifica.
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
      const clientUser = await resolveRequestRecipient(recipient, company, `Calcolo Dimensione d'Impresa - ${company.companyName}`);
      if (!clientUser) return false;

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
      await saveCompanyToFirestore(updatedCompany, users);
      return true;
    } catch (err) {
      console.error('Error requesting Company Size compilation from client:', err);
      showToast('Invio della richiesta non riuscito.', 'error');
      return false;
    }
  };

  // Il consulente/collaboratore ritira la richiesta (mentre è ancora 'pending' o 'submitted'):
  // il cliente perde l'accesso al calcolo, l'eventuale bozza inviata viene scartata e il
  // controllo torna interamente al consulente/collaboratore.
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
  // consulente/collaboratore la trova sbloccata in modifica per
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
    showToast(`Progetti di "${company.companyName}"`, 'info');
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
        city: entity.city || '',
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
        consultantId: currentUser?.role === 'consulente' ? currentUser.id : undefined,
        createdAt: now,
        updatedAt: now,
      };

      if (currentUser?.role === 'collaboratore') {
        // Il tecnico passa da handleAddCompany: controllo dei doppioni e azienda assegnata a lui.
        handleAddCompany(newCompany);
      } else {
        setCompanies(prev => [newCompany, ...prev.filter(c => {
          const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
          return !(cVat === cleanVat && (c.ownerId === currentUser?.id || c.ownerEmail === currentUser?.email));
        })]);
      }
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

  if (!isAuthResolved) {
    return <div className="min-h-screen bg-[#0B1522]" />;
  }

  if (!currentUser) {
    return <LoginPage onLogin={handleLogin} />;
  }

  if (currentUser.role === 'client' && myClientCompanies.length > 1 && !currentClientCompany) {
    return (
      <div className="min-h-screen bg-[#0B1522] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
          <div>
            <h1 className="text-lg font-serif font-bold text-[#12202F]">Scegli l'azienda</h1>
            <p className="text-xs text-slate-500 mt-1">Il tuo account è collegato a più aziende: a quale vuoi accedere?</p>
          </div>
          <div className="space-y-2">
            {myClientCompanies.map(c => (
              <button
                key={c.vat}
                type="button"
                onClick={() => chooseClientCompany(c.vat)}
                className="w-full text-left px-4 py-3 rounded-xl border border-[#D6DCD4] hover:border-[#B8862E] hover:bg-[#F8F3EA] cursor-pointer"
              >
                <span className="block text-sm font-bold text-[#12202F]">{c.name}</span>
                <span className="block text-[11px] text-slate-500 font-mono">P.IVA {c.vat}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={handleLogout} className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">Esci</button>
        </div>
      </div>
    );
  }

  // Elenco della sezione aperta (vedi CalculationsRegistry).
  // - De Minimis, Dimensione, Rating MCC: l'ultimo calcolo di ogni azienda in portfolio, per tutti.
  // - SIMEST: tutte le simulazioni delle aziende in portfolio, per tutti.
  // - Progetti: admin e consulenti vedono tutti i progetti delle aziende in portfolio; i tecnici
  //   solo quelli a cui sono assegnati.
  const buildRegistry = (): { columns: RegistryColumn[]; actionsWidth?: string; rows: RegistryRow[] } | null => {
    const open = (action: () => void) => () => {
      setRegistryOpen(false);
      action();
    };
    const dateCell = (d: Date | null): RegistryCell => ({ text: formatRegistryDate(d), kind: 'date' });
    const personCell = (name?: string): RegistryCell => ({ text: name || 'Non registrato', kind: 'person' });
    const rows: RegistryRow[] = [];

    if (activeTab === 'deminimis') {
      const today = new Date().toISOString().split('T')[0];
      for (const c of accessibleCompanies) {
        const at = parseCalcDate(c.deMinimisCalculatedAt || ((c.aids || []).length > 0 ? c.lastAnalysisDate : undefined));
        if (!at) continue;
        const related = (c.relatedEntities || []).length;
        const regulation = (c.regulationId && DE_MINIMIS_REGULATIONS[c.regulationId]) || DE_MINIMIS_REGULATIONS.reg_2023_2831_generale;
        const calc = calculateDeMinimis(c.aids || [], [c.applicant, ...(c.relatedEntities || [])], regulation, today);
        rows.push({
          key: c.id, at, companyName: c.companyName, vatNumber: c.vatNumber,
          cells: [
            calc.isOverLimit
              ? { text: `Superato di ${formatEuro(calc.overLimitAmount)}`, kind: 'negative' }
              : { text: formatEuro(Math.max(0, calc.remainingCapacity)), kind: 'strong' },
            { text: related === 0 ? 'Azienda singola' : `Impresa unica: ${related + 1} aziende` },
            dateCell(at),
            personCell(c.deMinimisCalculatedByName),
          ],
          actions: [{ label: 'Aggiorna calcolo', icon: 'refresh', onClick: open(() => handleSelectCompanyFromPortfolio(c)) }],
        });
      }
      return {
        columns: [
          { label: 'De minimis disponibile', width: 'minmax(0,1.1fr)' },
          { label: 'Perimetro', width: 'minmax(0,1fr)' },
          { label: 'Data calcolo', width: '8.5rem' },
          { label: 'Fatto da', width: 'minmax(0,1fr)' },
        ],
        actionsWidth: '9.5rem', rows,
      };
    }

    if (activeTab === 'company-size' || activeTab === 'mcc-rating') {
      const isSize = activeTab === 'company-size';
      for (const c of accessibleCompanies) {
        const a = isSize ? c.companySizeAnalysis : c.mccRatingAnalysis;
        if (!a) continue;
        const at = parseCalcDate(a.savedAt || a.date);
        const result = isSize
          ? c.companySizeAnalysis!.categoryLabel
          : `Classe ${c.mccRatingAnalysis!.finalClass} · Fascia ${c.mccRatingAnalysis!.finalFascia}`;
        rows.push({
          key: c.id, at, companyName: c.companyName, vatNumber: c.vatNumber,
          cells: [{ text: result, kind: 'strong' }, dateCell(at), personCell(a.savedByName)],
          actions: [{
            label: 'Aggiorna calcolo', icon: 'refresh',
            onClick: open(() => (isSize ? handleViewCompanySize(c) : handleViewMccRating(c))),
          }],
        });
      }
      return {
        columns: [
          { label: isSize ? 'Dimensione' : 'Rating', width: 'minmax(0,1.2fr)' },
          { label: 'Data calcolo', width: '8.5rem' },
          { label: 'Fatto da', width: 'minmax(0,1fr)' },
        ],
        actionsWidth: '9.5rem', rows,
      };
    }

    if (activeTab === 'simest') {
      for (const c of accessibleCompanies) {
        for (const a of getSimestAnalysesList(c)) {
          const at = parseCalcDate(a.savedAt || a.date);
          const openAs = (mode: 'view' | 'edit') => open(() => {
            handleViewSimestSimulation(c, a);
            setSimestPendingAction({ companyId: c.id, analysisId: a.id, mode });
          });
          rows.push({
            key: `${c.id}_${a.id}`, at, companyName: c.companyName, vatNumber: c.vatNumber,
            cells: [{ text: a.measureTitle, kind: 'strong' }, dateCell(at), personCell(a.savedByName)],
            actions: [
              { label: 'Visualizza', icon: 'view', onClick: openAs('view') },
              { label: 'Modifica', icon: 'edit', onClick: openAs('edit') },
            ],
          });
        }
      }
      return {
        columns: [
          { label: 'Misura SIMEST', width: 'minmax(0,1.3fr)' },
          { label: 'Data', width: '8.5rem' },
          { label: 'Fatto da', width: 'minmax(0,1fr)' },
        ],
        actionsWidth: '13rem', rows,
      };
    }

    if (activeTab === 'toscana-internaz') {
      for (const c of accessibleCompanies) {
        for (const s of toscanaSimulationsOf(c)) {
          const at = parseCalcDate(s.savedAt || s.createdAt);
          const openAs = (mode: 'view' | 'edit') => open(() => setToscanaPendingAction({ companyId: c.id, simulationId: s.id, mode }));
          rows.push({
            key: `${c.id}_${s.id}`, at, companyName: c.companyName, vatNumber: c.vatNumber,
            cells: [
              { text: s.eligible ? 'Ammissibile' : 'Non ammissibile', kind: s.eligible ? 'strong' : 'negative' },
              { text: s.atecoCode || '—' },
              dateCell(at),
              personCell(s.savedByName),
            ],
            actions: [
              { label: 'Visualizza', icon: 'view', onClick: openAs('view') },
              { label: 'Modifica', icon: 'edit', onClick: openAs('edit') },
            ],
          });
        }
      }
      return {
        columns: [
          { label: 'Ammissibilità', width: 'minmax(0,1fr)' },
          { label: 'ATECO', width: '6.5rem' },
          { label: 'Data', width: '8.5rem' },
          { label: 'Fatto da', width: 'minmax(0,1fr)' },
        ],
        actionsWidth: '13rem', rows,
      };
    }

    if (activeTab === 'document-checklist') {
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
      const openPhaseChecklist = (companyId: string, chkId: string, applicant: EnterpriseEntity) => open(() => {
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
                  ...(target ? [{ label: 'Apri', icon: 'view' as const, onClick: openPhaseChecklist(company.id, target.id, company.applicant) }] : []),
                  { label: 'Elimina', icon: 'delete' as const, danger: true, onClick: () => setProjectToDelete(p) },
                ],
              }
            : { onOpen: target ? openPhaseChecklist(company.id, target.id, company.applicant) : undefined }),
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
          onOpen: openPhaseChecklist(company.id, chk.id, company.applicant),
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
    }

    return null;
  };

  const PER_COMPANY = 'Ultimo calcolo di ogni azienda del portfolio, dal più recente.';
  const REGISTRY_TEXTS: Partial<Record<MainNavTab, { title: string; description: string; newLabel: string; emptyText: string }>> = {
    'deminimis': { title: 'Calcoli De Minimis', description: PER_COMPANY, newLabel: 'Nuovo calcolo', emptyText: 'Nessun calcolo De Minimis per le aziende del portfolio.' },
    'company-size': { title: "Calcoli Dimensione d'Impresa", description: PER_COMPANY, newLabel: 'Nuovo calcolo', emptyText: "Nessun calcolo di Dimensione d'Impresa per le aziende del portfolio." },
    'mcc-rating': { title: 'Calcoli Rating MCC', description: PER_COMPANY, newLabel: 'Nuovo calcolo', emptyText: 'Nessun calcolo di Rating MCC per le aziende del portfolio.' },
    'simest': { title: 'Simulazioni SIMEST', description: 'Tutte le simulazioni delle aziende del portfolio, dalla più recente.', newLabel: 'Nuova simulazione', emptyText: 'Nessuna simulazione SIMEST per le aziende del portfolio.' },
    'toscana-internaz': { title: 'Internazionalizzazione - Regione Toscana 2026', description: 'Le simulazioni delle aziende del portfolio, dalla più recente.', newLabel: 'Nuova simulazione', emptyText: 'Nessuna simulazione per le aziende del portfolio.' },
    'document-checklist': {
      title: 'Progetti',
      description: hasFullAccess(currentUser)
        ? 'Progetti delle aziende del portfolio, dal più recente per data di apertura.'
        : 'Progetti a cui sei assegnato, dal più recente per data di apertura.',
      newLabel: 'Nuovo progetto',
      emptyText: hasFullAccess(currentUser) ? 'Nessun progetto per le aziende del portfolio.' : 'Nessun progetto assegnato a te.',
    },
  };
  const registryTexts = REGISTRY_TEXTS[activeTab];

  return (
    <div className="min-h-screen bg-[#F0F2EF] text-[#12202F] flex flex-col font-sans selection:bg-[#1F3A5F]/20 selection:text-[#12202F]">
      {/* Toast Notification */}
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

      {/* Top Header */}
      <Header
        currentUser={currentUser}
        allUsers={users}
        activeTab={activeTab}
        setActiveTab={(tab: MainNavTab) => {
          clearActiveEntities();
          setRegistryOpen(REGISTRY_TABS.includes(tab));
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
        onOpenPdfBranding={() => setIsPdfBrandingModalOpen(true)}
        onOpenDriveSettings={() => setIsDriveSettingsOpen(true)}
        onOpenRnaData={() => setIsRnaDataOpen(true)}
        onCheckSimestCirculars={currentUser.role === 'admin' ? handleCheckSimestCirculars : undefined}
        isCheckingSimestCirculars={isCheckingSimestCirculars}
        companiesCount={accessibleCompanies.length}
        hasCompanySizeClientAccess={hasCompanySizeClientAccess}
        hasMccRatingClientAccess={hasMccRatingClientAccess}
      />

      {/* Main Container View */}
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
            onSaveCurrentSessionAsCompany={handleAddCurrentCompanyToPortfolio}
            onAddCompany={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            onChangeSalesStage={handleChangeSalesStage}
            onNewContract={company => { setContractCompanyId(company.id); setActiveTab('contracts'); }}
            onOpenDashboard={company => { setDashboardCompanyId(company.id); setActiveTab('client-dashboard'); }}
            onDeleteCompany={handleDeleteCompany}
            onImportCompanies={handleImportCompanies}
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

        {activeTab === 'contracts' && hasFullAccess(currentUser) && (
          <ContractsPage
            currentUser={currentUser}
            users={users}
            companies={accessibleCompanies}
            initialCompanyId={contractCompanyId}
            onInitialConsumed={clearContractCompany}
            onUpdateCompany={handleUpdateCompany}
          />
        )}

        {activeTab === 'bandi' && isStaff(currentUser) && (
          <BandiPage currentUser={currentUser} />
        )}

        {activeTab === 'tech-workload' && currentUser.role === 'admin' && (
          <TechWorkloadPage currentUser={currentUser} users={users} onOpenPhase={handleOpenProjectPhase} />
        )}

        {activeTab === 'compensations' && currentUser.role === 'admin' && (
          <CompensationPage currentUser={currentUser} users={users} />
        )}

        {activeTab === 'my-statements' && isStaff(currentUser) && (
          <MyStatementsPage currentUser={currentUser} />
        )}

        {activeTab === 'sales-funnel' && hasFullAccess(currentUser) && (
          <SalesFunnelPage companies={accessibleCompanies} onChangeStage={handleChangeSalesStage} />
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

        {showRegistry && registryTexts && (() => {
          const registry = buildRegistry();
          return registry && (
            <CalculationsRegistry
              key={activeTab}
              {...registryTexts}
              {...registry}
              onNew={activeTab === 'document-checklist' && currentUser.role === 'collaboratore' ? undefined : () => setRegistryOpen(false)}
            />
          );
        })()}

        {activeTab === 'deminimis' && !showRegistry && currentUser.role !== 'client' && (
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
            pdfBranding={activePdfBranding}
          />
        )}

        {activeTab === 'mcc-rating' && !showRegistry && (currentUser.role !== 'client' || hasMccRatingClientAccess) && (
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
            pdfBranding={activePdfBranding}
            onRequestClientCompilation={handleRequestMccRatingCompilation}
            onCancelMccRatingRequest={handleCancelMccRatingRequest}
            onClientSubmitMccRating={handleClientSubmitMccRating}
            onSaveMccRatingDraft={handleSaveMccRatingDraft}
            onResumeMccRatingDraft={handleResumeMccRatingDraft}
          />
        )}

        {activeTab === 'toscana-internaz' && !showRegistry && currentUser.role !== 'client' && (
          <ToscanaInternazModule
            currentUser={currentUser}
            companies={accessibleCompanies}
            pendingAction={toscanaPendingAction}
            onPendingActionHandled={() => setToscanaPendingAction(undefined)}
            onBackToList={() => setRegistryOpen(true)}
            onCalculateDeMinimis={company => handleNavigateToDeMinimis(company, 'calculate')}
          />
        )}

        {activeTab === 'simest' && !showRegistry && currentUser.role !== 'client' && (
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
            pendingAnalysisAction={simestPendingAction}
            onPendingAnalysisActionHandled={() => setSimestPendingAction(undefined)}
            pdfBranding={activePdfBranding}
          />
        )}

        {activeTab === 'company-size' && !showRegistry && (currentUser.role !== 'client' || hasCompanySizeClientAccess) && (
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
            pdfBranding={activePdfBranding}
            onRequestClientCompilation={handleRequestCompanySizeCompilation}
            onCancelCompanySizeRequest={handleCancelCompanySizeRequest}
            onClientSubmitCompanySize={handleClientSubmitCompanySize}
            onSaveCompanySizeDraft={handleSaveCompanySizeDraft}
            onResumeCompanySizeDraft={handleResumeCompanySizeDraft}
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
            onOpenChangePassword={() => setIsChangePasswordModalOpen(true)}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-[#12202F] text-slate-300 text-[11px] border-t border-[#253D57] py-3.5 mt-6 print:hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-white tracking-wide">EdiGest</span>
            <span className="text-slate-300">Gestionale per la finanza agevolata.</span>
          </div>
        </div>
      </footer>

      {/* On-Demand Personal Data & Security Modal (replaces old password modal) */}
      {currentUser && (
        <PersonalDataModal
          user={currentUser}
          isOpen={isPersonalDataModalOpen || isChangePasswordModalOpen}
          initialTab={personalDataModalInitialTab}
          onClose={() => {
            setIsPersonalDataModalOpen(false);
            setIsChangePasswordModalOpen(false);
          }}
          onUpdateUser={handleUpdateUser}
          onSavePassword={handleSavePassword}
        />
      )}

      {/* Intestazione PDF della società (solo amministratore) */}
      {currentUser && currentUser.role === 'admin' && (
        <PdfBrandingModal
          user={currentUser}
          branding={organizationSettings.pdfBranding}
          isOpen={isPdfBrandingModalOpen}
          onClose={() => setIsPdfBrandingModalOpen(false)}
          onSave={handleSavePdfBranding}
        />
      )}

      {isRnaDataOpen && currentUser?.role === 'admin' && (
        <RnaDataModal onClose={() => setIsRnaDataOpen(false)} />
      )}

      {isDriveSettingsOpen && currentUser?.role === 'admin' && (
        <DriveSettingsModal onClose={() => setIsDriveSettingsOpen(false)} />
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

      <AccessLinkModal notices={accessLinkNotices} onClose={() => setAccessLinkNotices([])} />


    </div>
  );
}
