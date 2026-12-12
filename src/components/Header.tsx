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
  Ruler,
  FileImage,
  RefreshCw,
  Loader2,
  Filter,
  HardHat,
  Landmark,
  FileSignature,
  LayoutDashboard,
  Coins,
  FileText,
  HardDrive,
  Database,
  Globe2
} from 'lucide-react';
import { AppUser } from '../types';
import { EDI_LOGO } from '../utils/brandLogo';

export type MainNavTab = 'companies' | 'deminimis' | 'mcc-rating' | 'simest' | 'company-size' | 'document-checklist' | 'admin-users' | 'sales-funnel' | 'tech-workload' | 'bandi' | 'contracts' | 'client-dashboard' | 'compensations' | 'my-statements' | 'toscana-internaz';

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
}> = ({ label, icon, items, activeTab, setActiveTab }) => {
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
  onOpenPdfBranding?: () => void;
  onOpenDriveSettings?: () => void;
  onOpenRnaData?: () => void;
  onCheckSimestCirculars?: () => void;
  isCheckingSimestCirculars?: boolean;
  companiesCount?: number;
  hasCompanySizeClientAccess?: boolean;
  hasMccRatingClientAccess?: boolean;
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
  onOpenPdfBranding,
  onOpenDriveSettings,
  onOpenRnaData,
  onCheckSimestCirculars,
  isCheckingSimestCirculars,
  companiesCount,
  hasCompanySizeClientAccess,
  hasMccRatingClientAccess,
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isSwitchMenuOpen, setIsSwitchMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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
          <div className="bg-white rounded-lg px-2 py-1 shadow-md shrink-0">
            <img src={EDI_LOGO.dataUrl} alt="EDI Consulting" className="h-6 sm:h-7 w-auto block" />
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-serif font-bold tracking-tight text-white flex items-center gap-2">
              <span>EdiGest</span>
              <span className="hidden sm:inline-block">
                {getRoleBadge(currentUser.role)}
              </span>
            </h1>
          </div>
        </div>

        {/* User Profile & Actions */}
        <div className="flex items-center gap-2">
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
                <div className="text-xs font-semibold text-slate-100 group-hover:text-[#F3CD85] transition truncate max-w-[140px]">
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
                </div>

                {/* Role Specific Shortcuts */}
                {(currentUser.role === 'admin' || currentUser.role === 'consulente') && (
                  <button
                    onClick={() => {
                      setActiveTab('admin-users');
                      setIsUserMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-blue-300"
                  >
                    <Users className="w-4 h-4 text-[#3C6E47]" />
                    <span>{currentUser.role === 'admin' ? 'Gestione utenti' : 'Tecnici e clienti'}</span>
                  </button>
                )}

                {currentUser.role === 'admin' && onCheckSimestCirculars && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onCheckSimestCirculars();
                    }}
                    disabled={isCheckingSimestCirculars}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#E2B968] disabled:opacity-60"
                  >
                    {isCheckingSimestCirculars ? (
                      <Loader2 className="w-4 h-4 text-[#E2B968] animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4 text-[#E2B968]" />
                    )}
                    <span>Verifica Circolari SIMEST Ora</span>
                  </button>
                )}


                {currentUser.role === 'admin' && onOpenRnaData && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onOpenRnaData();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#E2B968]"
                  >
                    <Database className="w-4 h-4 text-[#E2B968]" />
                    <span>Dati RNA (De Minimis)</span>
                  </button>
                )}

                {currentUser.role === 'admin' && onOpenDriveSettings && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onOpenDriveSettings();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#E2B968]"
                  >
                    <HardDrive className="w-4 h-4 text-[#E2B968]" />
                    <span>Archivio Google Drive</span>
                  </button>
                )}

                {currentUser.role === 'admin' && onOpenPdfBranding && (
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

                {/* Estratti conto dei compensi emessi all'utente (personale) */}
                {currentUser.role !== 'client' && (
                  <button
                    onClick={() => {
                      setActiveTab('my-statements');
                      setIsUserMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-slate-300"
                  >
                    <FileText className="w-4 h-4 text-[#B8862E]" />
                    <span>I miei estratti conto</span>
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

        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-6 flex items-center justify-between border-t border-[#1E3147]">
        <nav className="flex flex-wrap space-x-1.5 py-1.5" aria-label="Tabs">
          {/* Companies Tab (Consultant, Collaborator, Admin only - hidden for clients) */}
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

          {/* Analisi dati aziendali: De Minimis, Rating MCC, Dimensione d'Impresa */}
          {currentUser.role !== 'client' && (
            <NavGroupDropdown
              label="Analisi dati aziendali"
              icon={<Layers className="w-3.5 h-3.5 text-slate-400" />}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              items={[
                { id: 'deminimis', label: 'Calcolo De Minimis', icon: <Layers className="w-3.5 h-3.5 text-[#B8862E]" /> },
                { id: 'mcc-rating', label: 'Calcolo Rating MCC', icon: <Gauge className="w-3.5 h-3.5 text-[#B8862E]" /> },
                { id: 'company-size', label: "Calcolo Dimensione d'Impresa", icon: <Ruler className="w-3.5 h-3.5 text-[#B8862E]" /> },
              ]}
            />
          )}

          {/* Misure agevolative: SIMEST e Bandi */}
          {currentUser.role !== 'client' && (
            <NavGroupDropdown
              label="Misure agevolative"
              icon={<TrendingUp className="w-3.5 h-3.5 text-slate-400" />}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              items={[
                { id: 'simest', label: 'Simulazioni SIMEST', icon: <TrendingUp className="w-3.5 h-3.5 text-[#B8862E]" /> },
                // Bandi: li ingegnerizzano admin e consulenti, i tecnici li consultano
                { id: 'bandi', label: 'Bandi', icon: <Landmark className="w-3.5 h-3.5 text-[#B8862E]" /> },
                { id: 'toscana-internaz', label: 'Internazionalizzazione Toscana', icon: <Globe2 className="w-3.5 h-3.5 text-[#B8862E]" /> },
              ]}
            />
          )}

          {/* Gestione clienti: Check-list documentale (per un cliente resta una singola voce diretta) */}
          {currentUser.role === 'client' ? (
            <>
              {/* Dashboard del cliente: situazione dei progetti della sua azienda */}
              <button
                id="nav-tab-client-dashboard"
                onClick={() => setActiveTab('client-dashboard')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'client-dashboard'
                    ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
                    : 'text-[#C5DDBE] hover:text-white hover:bg-[#1E3147] border border-[#B8862E]/40'
                }`}
              >
                <LayoutDashboard className={`w-3.5 h-3.5 ${activeTab === 'client-dashboard' ? 'text-[#E2B968]' : 'text-slate-400'}`} />
                <span>Dashboard</span>
              </button>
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
                <span>I miei progetti</span>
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
            </>
          ) : (
            <NavGroupDropdown
              label="Gestione clienti"
              icon={<ClipboardCheck className="w-3.5 h-3.5 text-slate-400" />}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              items={[
                { id: 'document-checklist', label: 'Progetti', icon: <ClipboardCheck className="w-3.5 h-3.5 text-[#3C6E47]" /> },
                { id: 'client-dashboard', label: 'Dashboard Cliente', icon: <LayoutDashboard className="w-3.5 h-3.5 text-[#B8862E]" /> },
                // Contratti: l'admin li vede tutti, il consulente quelli in cui è commerciale
                ...(currentUser.role === 'admin' || currentUser.role === 'consulente'
                  ? [{ id: 'contracts' as MainNavTab, label: 'Contratti', icon: <FileSignature className="w-3.5 h-3.5 text-[#B8862E]" /> }]
                  : []),
                // Funnel di vendita: solo admin e consulenti
                ...(currentUser.role === 'admin' || currentUser.role === 'consulente'
                  ? [{ id: 'sales-funnel' as MainNavTab, label: 'Funnel di vendita', icon: <Filter className="w-3.5 h-3.5 text-[#B8862E]" /> }]
                  : []),
              ]}
            />
          )}

          {/* Gestione Team: utenti (per il consulente "Tecnici e clienti"), carico di lavoro e compensi (solo admin) */}
          {(currentUser.role === 'admin' || currentUser.role === 'consulente') && (
            <NavGroupDropdown
              label="Gestione Team"
              icon={<Users className="w-3.5 h-3.5 text-slate-400" />}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              items={[
                { id: 'admin-users', label: currentUser.role === 'admin' ? 'Utenti' : 'Tecnici e clienti', icon: <Users className="w-3.5 h-3.5 text-[#3C6E47]" /> },
                ...(currentUser.role === 'admin'
                  ? [
                      { id: 'tech-workload' as MainNavTab, label: 'Carico di lavoro team', icon: <HardHat className="w-3.5 h-3.5 text-[#B8862E]" /> },
                      { id: 'compensations' as MainNavTab, label: 'Compensi', icon: <Coins className="w-3.5 h-3.5 text-[#B8862E]" /> },
                    ]
                  : []),
              ]}
            />
          )}
        </nav>
      </div>
    </header>
  );
};
