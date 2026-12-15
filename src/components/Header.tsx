import React, { useState, useRef, useEffect } from 'react';
import { 
  Building2, 
  TrendingUp, 
  Layers, 
  ShieldCheck, 
  Users, 
  UserCheck, 
  User, 
  KeyRound, 
  LogOut, 
  ChevronDown, 
  Sparkles, 
  Shield, 
  UserCog, 
  Check,
  Gauge,
  ClipboardCheck,
  Coins,
  CreditCard,
  Bug,
  Ruler,
  Leaf,
  FileImage,
  Cloud,
  RefreshCw,
  Loader2,
  Lock,
  Package
} from 'lucide-react';
import { AppUser } from '../types';
import { fetchMyPersonas, switchToPersona, rememberLastPersona, reloadAsPersona, PersonaSummary } from '../firebase';
import { AgevolyIcon } from './common/AgevolyIcon';
import { ADDON_CATALOG, ADDON_IDS, type AddonAccessMap } from '../utils/addons';

export type MainNavTab = 'companies' | 'deminimis' | 'mcc-rating' | 'simest' | 'company-size' | 'dnsh-checklist' | 'document-checklist' | 'admin-users' | 'collaborators';

interface NavGroupItem {
  id: MainNavTab;
  label: string;
  icon: React.ReactNode;
}

// Menu a tendina per raggruppare voci di navigazione simili (es. "Analisi dati aziendali"), cosi'
// la barra resta compatta e leggibile anche aggiungendo nuove funzionalita' in futuro, invece di
// continuare ad allungarsi orizzontalmente ad ogni nuova voce.
const NavGroupDropdown: React.FC<{
  label: string;
  icon: React.ReactNode;
  items: NavGroupItem[];
  activeTab: MainNavTab;
  setActiveTab: (tab: MainNavTab) => void;
  locked?: boolean;
}> = ({ label, icon, items, activeTab, setActiveTab, locked }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isActive = items.some(i => i.id === activeTab);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setIsOpen(o => !o)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
          isActive
            ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
            : 'text-slate-300 hover:text-white hover:bg-[#1E3147]'
        }`}
      >
        {icon}
        <span>{label}</span>
        {locked && <Lock className="w-3 h-3 text-amber-400" aria-label="Add-on non attivo" />}
        <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute left-0 mt-1.5 w-60 bg-[#12202F] border border-[#1E3147] rounded-xl shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
          {items.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => { setActiveTab(item.id); setIsOpen(false); }}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#1F3A5F] text-white'
                  : 'text-slate-300 hover:bg-[#1E3147] hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {locked && <Lock className="w-3 h-3 text-amber-400 ml-auto" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface HeaderProps {
  currentUser: AppUser;
  allUsers: AppUser[];
  activeTab: MainNavTab;
  setActiveTab: (tab: MainNavTab) => void;
  onOpenDossier?: () => void;
  onLogout: () => void;
  onOpenChangePassword: () => void;
  onOpenPersonalData?: () => void;
  onSwitchUser: (user: AppUser) => void;
  // Add-on attivi per l'utente (versione base: Portfolio aziende + Calcolo De Minimis; il resto è a canone annuale)
  addonAccess: AddonAccessMap;
  onOpenPlan?: () => void;
  onOpenSupportRequest?: () => void;
  onOpenPdfBranding?: () => void;
  onOpenStorageSettings?: () => void;
  onCheckSimestCirculars?: () => void;
  isCheckingSimestCirculars?: boolean;
  companiesCount?: number;
  hasCompanySizeClientAccess?: boolean;
  hasMccRatingClientAccess?: boolean;
  hasDnshClientAccess?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  allUsers,
  activeTab,
  setActiveTab,
  onOpenDossier,
  onLogout,
  onOpenChangePassword,
  onOpenPersonalData,
  onSwitchUser,
  addonAccess,
  onOpenPlan,
  onOpenSupportRequest,
  onOpenPdfBranding,
  onOpenStorageSettings,
  onCheckSimestCirculars,
  isCheckingSimestCirculars,
  companiesCount,
  hasCompanySizeClientAccess,
  hasMccRatingClientAccess,
  hasDnshClientAccess,
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isSwitchMenuOpen, setIsSwitchMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Altri profili della stessa persona (stessa email, anche presso altri consulenti): l'elenco arriva
  // dal server; scegliendone uno si apre la sessione di quel profilo e l'app riparte con quello.
  const [otherPersonas, setOtherPersonas] = useState<PersonaSummary[]>([]);
  const [switchingPersonaId, setSwitchingPersonaId] = useState<string | null>(null);
  const [personaSwitchError, setPersonaSwitchError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMyPersonas().then(list => {
      if (!cancelled) setOtherPersonas(list.filter(p => p.id !== currentUser.id));
    });
    return () => { cancelled = true; };
  }, [currentUser.id]);
  const handleSwitchPersona = async (persona: PersonaSummary) => {
    if (switchingPersonaId) return;
    setSwitchingPersonaId(persona.id);
    setPersonaSwitchError(null);
    try {
      await switchToPersona(persona.id);
      rememberLastPersona(persona.email || currentUser.email, persona.id);
      reloadAsPersona();
    } catch (err: any) {
      setSwitchingPersonaId(null);
      setPersonaSwitchError(err?.message || 'Impossibile passare a questo profilo.');
    }
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
        setIsSwitchMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'admin':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-rose-950 text-rose-300 border border-rose-800">
            Admin
          </span>
        );
      case 'consulente':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#1F3A5F] text-[#D8E6F5] border border-[#345D92]">
            Consulente
          </span>
        );
      case 'collaboratore':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#172D1E] text-[#A6DDB4] border border-[#3C6E47]">
            Collaboratore
          </span>
        );
      case 'client':
        return (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#2A1E0B] text-[#E7C581] border border-[#B8862E]">
            Portale Cliente
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <header id="app-header" className="bg-[#12202F] border-b border-[#1E3147] text-white sticky top-0 z-40 shadow-sm">
      {/* Top Banner with Brand and Global Actions */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-6 py-2.5 flex flex-row items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex items-center space-x-2.5">
          <AgevolyIcon className="w-8 h-8 shadow-md" />
          <div>
            <h1 className="text-sm sm:text-base font-serif font-bold tracking-tight text-white flex items-center gap-2">
              <span>Agevoly</span>
              <span className="hidden sm:inline-block">
                {getRoleBadge(currentUser.role)}
              </span>
            </h1>
          </div>
        </div>

        {/* User Profile & Actions */}
        <div className="flex items-center gap-2">
          {/* Piano: add-on attivi (versione base gratuita + add-on a canone annuale) */}
          {currentUser.role !== 'client' && onOpenPlan && (
            <button
              type="button"
              id="header-btn-plan"
              onClick={onOpenPlan}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#B8862E]/15 hover:bg-[#B8862E]/25 text-[#E7C581] border border-[#B8862E]/40 text-xs font-bold transition cursor-pointer shadow-xs"
              title="Il tuo piano: versione base e add-on attivi"
            >
              <Package className="w-3.5 h-3.5 text-[#E7C581]" />
              <span className="font-mono">{ADDON_IDS.filter(id => addonAccess[id]).length}/{ADDON_IDS.length}</span>
              <span className="hidden sm:inline text-[10px] font-medium">Add-on</span>
            </button>
          )}

          {/* User Profile Dropdown */}
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className="flex items-center gap-2 py-1 px-2.5 rounded-xl bg-[#1E3147] hover:bg-[#253D57] border border-[#2B4562] transition text-left cursor-pointer group"
            >
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 ${
                currentUser.role === 'admin'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : currentUser.role === 'consulente'
                  ? 'bg-[#1F3A5F] text-[#D8E6F5] border border-[#345D92]'
                  : currentUser.role === 'collaboratore'
                  ? 'bg-[#172D1E] text-[#A6DDB4] border border-[#3C6E47]'
                  : 'bg-[#2A1E0B] text-[#E7C581] border border-[#B8862E]'
              }`}>
                {currentUser.name.slice(0, 2).toUpperCase()}
              </div>

              <div className="hidden md:block leading-tight text-left">
                <div className="text-xs font-semibold text-slate-100 group-hover:text-amber-200 transition truncate max-w-[140px]">
                  {currentUser.name}
                </div>
                <div className="text-[10px] text-slate-400 font-mono truncate max-w-[140px]">
                  {currentUser.email}
                </div>
              </div>

              <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-200 transition" />
            </button>

            {/* Dropdown Menu */}
            {isUserMenuOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-[#12202F] border border-[#1E3147] rounded-2xl shadow-2xl p-2 z-50 text-slate-200 animate-in fade-in zoom-in-95 duration-100">
                {/* Profile Overview */}
                <div className="p-2.5 bg-[#0B141E] rounded-xl border border-[#1E3147] mb-1.5">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-xs font-bold text-white truncate">
                      {currentUser.name}
                    </span>
                    {getRoleBadge(currentUser.role)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono break-all">
                    {currentUser.email}
                  </div>
                  {currentUser.parentConsultantName && (
                    <div className="text-[10px] text-slate-500 mt-1">
                      Team: {currentUser.parentConsultantName}
                    </div>
                  )}
                </div>

                {/* Role Specific Shortcuts */}
                {currentUser.role === 'admin' && (
                  <button
                    onClick={() => {
                      setActiveTab('admin-users');
                      setIsUserMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-blue-300"
                  >
                    <Shield className="w-4 h-4 text-rose-400" />
                    <span>Pannello Admin (Gestione Utenti)</span>
                  </button>
                )}

                {currentUser.role === 'admin' && onCheckSimestCirculars && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onCheckSimestCirculars();
                    }}
                    disabled={isCheckingSimestCirculars}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-amber-300 disabled:opacity-60"
                  >
                    {isCheckingSimestCirculars ? (
                      <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4 text-amber-400" />
                    )}
                    <span>Verifica Circolari SIMEST Ora</span>
                  </button>
                )}

                {(currentUser.role === 'consulente' || currentUser.role === 'admin') && (
                  <button
                    onClick={() => {
                      setActiveTab('collaborators');
                      setIsUserMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#A6DDB4]"
                  >
                    <Users className="w-4 h-4 text-[#3C6E47]" />
                    <span>I Miei Collaboratori</span>
                  </button>
                )}

                {currentUser.role !== 'client' && onOpenPlan && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onOpenPlan();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#E7C581]"
                  >
                    <Package className="w-4 h-4 text-[#B8862E]" />
                    <span>Il mio piano e add-on</span>
                  </button>
                )}

                {currentUser.role === 'consulente' && onOpenPdfBranding && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onOpenPdfBranding();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#A6DDB4]"
                  >
                    <FileImage className="w-4 h-4 text-[#3C6E47]" />
                    <span>Personalizza PDF</span>
                  </button>
                )}

                {(currentUser.role === 'consulente' || currentUser.role === 'admin') && onOpenStorageSettings && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onOpenStorageSettings();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#A6DDB4]"
                  >
                    <Cloud className="w-4 h-4 text-[#3C6E47]" />
                    <span>Archiviazione documenti</span>
                  </button>
                )}

                {/* Modifica Dati Personali */}
                <button
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    if (onOpenPersonalData) {
                      onOpenPersonalData();
                    } else {
                      onOpenChangePassword();
                    }
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-slate-300"
                >
                  <UserCog className="w-4 h-4 text-[#B8862E]" />
                  <span>Modifica Dati Personali</span>
                </button>

                {/* Sibling Profiles for the Same Email */}
                {(() => {
                  const siblingProfiles = otherPersonas;
                  if (siblingProfiles.length === 0) return null;

                  return (
                    <div className="pt-2 mt-1.5 border-t border-slate-800">
                      <div className="px-3 py-1 text-[10px] font-bold text-indigo-300 flex items-center justify-between bg-indigo-950/40 rounded-md mb-1 border border-indigo-900/50">
                        <span className="flex items-center gap-1">
                          <Layers className="w-3 h-3 text-indigo-400" />
                          <span>I Tuoi Altri Profili ({currentUser.email})</span>
                        </span>
                        <span className="text-[9px] bg-indigo-900 text-indigo-200 px-1.5 py-0.2 rounded font-mono">
                          {siblingProfiles.length}
                        </span>
                      </div>

                      <div className="space-y-1 mt-1">
                        {personaSwitchError && (
                          <div className="px-2 py-1.5 rounded-md bg-rose-950/60 border border-rose-900 text-[10px] text-rose-200">
                            {personaSwitchError}
                          </div>
                        )}
                        {siblingProfiles.map(sibling => (
                          <button
                            key={sibling.id}
                            disabled={Boolean(switchingPersonaId)}
                            onClick={() => { void handleSwitchPersona(sibling); }}
                            className="w-full text-left p-2 rounded-lg bg-slate-950/80 hover:bg-indigo-950/60 border border-slate-800 hover:border-indigo-700/60 text-xs transition cursor-pointer flex items-center justify-between group disabled:opacity-60 disabled:cursor-wait"
                          >
                            <div className="truncate">
                              <div className="font-semibold text-xs text-white group-hover:text-indigo-300 transition truncate">
                                {sibling.name}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {sibling.role === 'collaboratore' && `Collab. • Team ${sibling.parentConsultantName || 'Referente'}`}
                                {sibling.role === 'client' && `Cliente • ${sibling.assignedCompanyName || 'Azienda'}`}
                                {sibling.role === 'consulente' && `Studio Consulente Autonomo`}
                                {sibling.role === 'admin' && `Amministratore Master`}
                              </div>
                            </div>
                            <div className="shrink-0 pl-1.5">
                              {switchingPersonaId === sibling.id
                                ? <Loader2 className="w-3.5 h-3.5 text-indigo-300 animate-spin" />
                                : getRoleBadge(sibling.role)}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Quick Switch User Menu (For Admin or full testing) */}
                {currentUser.role === 'admin' && (
                  <div className="pt-2 mt-2 border-t border-[#1E3147]">
                    <div className="px-3 py-1 text-[10px] font-bold text-slate-400 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-[#B8862E]" />
                        <span>Cambio Utenza (Test Admin)</span>
                      </span>
                    </div>

                    <div className="space-y-0.5 mt-1 max-h-48 overflow-y-auto pr-1">
                      {allUsers.map(user => (
                        <button
                          key={user.id}
                          onClick={() => {
                            onSwitchUser(user);
                            setIsUserMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition cursor-pointer ${
                            user.id === currentUser.id
                              ? 'bg-[#1F3A5F] text-[#D8E6F5] border border-[#345D92] font-bold'
                              : 'hover:bg-[#1E3147] text-slate-300'
                          }`}
                        >
                          <div className="truncate">
                            <div className="font-semibold text-xs truncate">{user.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono truncate">
                              {user.email} • {user.role}
                            </div>
                          </div>
                          {user.id === currentUser.id && (
                            <Check className="w-3.5 h-3.5 text-[#B8862E] shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Logout */}
                <div className="pt-1.5 mt-1.5 border-t border-[#1E3147]">
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-rose-950/60 text-rose-400 text-xs font-semibold flex items-center gap-2 transition cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Disconnetti (Logout)</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Assistance / Support Request (icona senza etichetta, sempre visibile a tutti i ruoli) */}
          {onOpenSupportRequest && (
            <button
              type="button"
              id="header-btn-support-request"
              onClick={onOpenSupportRequest}
              title="Assistenza"
              className="p-2 rounded-xl bg-[#1E3147] hover:bg-[#253D57] border border-[#2B4562] text-slate-300 hover:text-amber-300 transition cursor-pointer shrink-0"
            >
              <Bug className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-6 flex items-center justify-between border-t border-[#1E3147]">
        <nav className="flex flex-wrap space-x-1.5 py-1.5" aria-label="Tabs">
          {/* ===== VERSIONE BASE (gratuita): Portfolio aziende + Calcolo De Minimis ===== */}
          {currentUser.role !== 'client' && (
            <button
              id="nav-tab-companies"
              onClick={() => setActiveTab('companies')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'companies'
                  ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E3147]'
              }`}
            >
              <Building2 className={`w-3.5 h-3.5 ${activeTab === 'companies' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
              <span>Portfolio aziende</span>
              {companiesCount !== undefined && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#12202F] text-slate-300 font-mono border border-[#2B4562]">
                  {companiesCount}
                </span>
              )}
            </button>
          )}

          {currentUser.role !== 'client' && (
            <button
              id="nav-tab-deminimis"
              onClick={() => setActiveTab('deminimis')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'deminimis'
                  ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E3147]'
              }`}
            >
              <Layers className={`w-3.5 h-3.5 ${activeTab === 'deminimis' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
              <span>Calcolo De Minimis</span>
            </button>
          )}

          {/* ===== ADD-ON 1: Analisi dati aziendali (Rating MCC, Dimensione d'Impresa, Check List DNSH) ===== */}
          {currentUser.role !== 'client' && (
            <NavGroupDropdown
              label={ADDON_CATALOG.analisi_aziendale.label}
              icon={<Gauge className="w-3.5 h-3.5 text-slate-400" />}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              locked={!addonAccess.analisi_aziendale}
              items={[
                { id: 'mcc-rating', label: 'Calcolo Rating MCC', icon: <Gauge className="w-3.5 h-3.5 text-[#B8862E]" /> },
                { id: 'company-size', label: "Calcolo Dimensione d'Impresa", icon: <Ruler className="w-3.5 h-3.5 text-[#B8862E]" /> },
                { id: 'dnsh-checklist', label: 'Check List DNSH', icon: <Leaf className="w-3.5 h-3.5 text-[#B8862E]" /> },
              ]}
            />
          )}

          {/* ===== ADD-ON 3: Simulazioni SIMEST ===== */}
          {currentUser.role !== 'client' && (
            <button
              id="nav-tab-simest"
              onClick={() => setActiveTab('simest')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'simest'
                  ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E3147]'
              }`}
            >
              <TrendingUp className={`w-3.5 h-3.5 ${activeTab === 'simest' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
              <span>{ADDON_CATALOG.simulazione_simest.label}</span>
              {!addonAccess.simulazione_simest && <Lock className="w-3 h-3 text-amber-400" aria-label="Add-on non attivo" />}
            </button>
          )}

          {/* ===== ADD-ON 2: Check-list documentale (per il cliente resta la voce diretta) ===== */}
          {currentUser.role === 'client' ? (
            <>
              <button
                id="nav-tab-document-checklist"
                onClick={() => setActiveTab('document-checklist')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'document-checklist'
                    ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#3C6E47]'
                    : 'text-[#C5DDBE] hover:text-white hover:bg-[#1E3147] border border-[#3C6E47]/40'
                }`}
              >
                <ClipboardCheck className={`w-3.5 h-3.5 ${activeTab === 'document-checklist' ? 'text-[#3C6E47]' : 'text-slate-400'}`} />
                <span>Le Mie Check-list Documentali</span>
              </button>
              {hasCompanySizeClientAccess && (
                <button
                  id="nav-tab-company-size"
                  onClick={() => setActiveTab('company-size')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                    activeTab === 'company-size'
                      ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                      : 'text-[#C5DDBE] hover:text-white hover:bg-[#1E3147] border border-[#B8862E]/40'
                  }`}
                >
                  <Ruler className={`w-3.5 h-3.5 ${activeTab === 'company-size' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
                  <span>Calcolo Dimensione d'Impresa</span>
                </button>
              )}
              {hasMccRatingClientAccess && (
                <button
                  id="nav-tab-mcc-rating"
                  onClick={() => setActiveTab('mcc-rating')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                    activeTab === 'mcc-rating'
                      ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                      : 'text-[#C5DDBE] hover:text-white hover:bg-[#1E3147] border border-[#B8862E]/40'
                  }`}
                >
                  <Gauge className={`w-3.5 h-3.5 ${activeTab === 'mcc-rating' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
                  <span>Calcolo Rating MCC</span>
                </button>
              )}
              {hasDnshClientAccess && (
                <button
                  id="nav-tab-dnsh-checklist"
                  onClick={() => setActiveTab('dnsh-checklist')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                    activeTab === 'dnsh-checklist'
                      ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                      : 'text-[#C5DDBE] hover:text-white hover:bg-[#1E3147] border border-[#B8862E]/40'
                  }`}
                >
                  <Leaf className={`w-3.5 h-3.5 ${activeTab === 'dnsh-checklist' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
                  <span>Check List DNSH</span>
                </button>
              )}
            </>
          ) : (
            <button
              id="nav-tab-document-checklist"
              onClick={() => setActiveTab('document-checklist')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'document-checklist'
                  ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#3C6E47]'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E3147]'
              }`}
            >
              <ClipboardCheck className={`w-3.5 h-3.5 ${activeTab === 'document-checklist' ? 'text-[#3C6E47]' : 'text-slate-400'}`} />
              <span>{ADDON_CATALOG.checklist_documentale.label}</span>
              {!addonAccess.checklist_documentale && <Lock className="w-3 h-3 text-amber-400" aria-label="Add-on non attivo" />}
            </button>
          )}

          {/* Admin Tab (Only for Admin) */}
          {currentUser.role === 'admin' && (
            <button
              id="nav-tab-admin"
              onClick={() => setActiveTab('admin-users')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'admin-users'
                  ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-rose-400'
                  : 'text-rose-300 hover:text-white hover:bg-[#1E3147] border border-rose-900/60'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-rose-400" />
              <span>Gestione Utenti (Admin)</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#0B141E] text-rose-200 font-mono border border-rose-800">
                {allUsers.length}
              </span>
            </button>
          )}

          {/* ===== ADD-ON 4: Gestione multiutente (collaboratori) ===== */}
          {(currentUser.role === 'consulente' || currentUser.role === 'admin') && (
            <button
              id="nav-tab-collaborators"
              onClick={() => setActiveTab('collaborators')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'collaborators'
                  ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#3C6E47]'
                  : 'text-[#A6DDB4] hover:text-white hover:bg-[#1E3147] border border-[#3C6E47]/40'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-[#3C6E47]" />
              <span>{currentUser.role === 'admin' ? 'I Miei Collaboratori' : 'Collaboratori'}</span>
              {!addonAccess.multiutente && <Lock className="w-3 h-3 text-amber-400" aria-label="Add-on non attivo" />}
            </button>
          )}
        </nav>
      </div>
    </header>
  );
};
