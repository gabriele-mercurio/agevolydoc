import React, { useState, useRef, useEffect } from 'react';
import {
  Building2,
  Users,
  LogOut,
  ChevronDown,
  UserCog,
  ClipboardCheck,
  HardHat,
  Landmark,
  LayoutDashboard,
  HardDrive,
} from 'lucide-react';
import { AppUser } from '../types';
import { AgevolyIcon } from './common/AgevolyIcon';

export type MainNavTab =
  | 'companies'
  | 'document-checklist'
  | 'bandi'
  | 'client-dashboard'
  | 'tech-workload'
  | 'admin-users';

interface NavGroupItem {
  id: MainNavTab;
  label: string;
  icon: React.ReactNode;
}

// Menu a tendina per raggruppare voci di navigazione simili, così la barra resta compatta.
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
  activeTab: MainNavTab;
  setActiveTab: (tab: MainNavTab) => void;
  onLogout: () => void;
  onOpenPersonalData: () => void;
  onOpenStorageSettings?: () => void;
  companiesCount?: number;
}

const ROLE_BADGES: Record<string, { label: string; className: string }> = {
  admin: { label: 'Admin', className: 'bg-rose-950 text-rose-300 border-rose-800' },
  consulente: { label: 'Consulente', className: 'bg-[#1F3A5F] text-[#D8E6F5] border-[#345D92]' },
  collaboratore: { label: 'Tecnico', className: 'bg-[#172D1E] text-[#A6DDB4] border-[#3C6E47]' },
  client: { label: 'Portale Cliente', className: 'bg-[#2A1E0B] text-[#E7C581] border-[#B8862E]' },
};

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  activeTab,
  setActiveTab,
  onLogout,
  onOpenPersonalData,
  onOpenStorageSettings,
  companiesCount,
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const roleBadge = (role: string) => {
    const badge = ROLE_BADGES[role];
    if (!badge) return null;
    return (
      <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${badge.className}`}>
        {badge.label}
      </span>
    );
  };

  const isStaffUser = currentUser.role !== 'client';
  const managesTeam = currentUser.role === 'admin' || currentUser.role === 'consulente';

  const tabClass = (tab: MainNavTab) =>
    `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
      activeTab === tab
        ? 'bg-[#1F3A5F] text-white shadow-xs border-b-2 border-[#B8862E]'
        : 'text-slate-300 hover:text-white hover:bg-[#1E3147]'
    }`;

  return (
    <header id="app-header" className="bg-[#12202F] border-b border-[#1E3147] text-white sticky top-0 z-40 shadow-sm">
      {/* Top Banner with Brand and Global Actions */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-6 py-2.5 flex flex-row items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex items-center space-x-2.5">
          <AgevolyIcon className="w-8 h-8 shadow-md" />
          <h1 className="text-sm sm:text-base font-serif font-bold tracking-tight text-white flex items-center gap-2">
            <span>AgevolyDoc</span>
            <span className="hidden sm:inline-block">{roleBadge(currentUser.role)}</span>
          </h1>
        </div>

        {/* User Profile & Actions */}
        <div className="flex items-center gap-2">
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className="flex items-center gap-2 py-1 px-2.5 rounded-xl bg-[#1E3147] hover:bg-[#253D57] border border-[#2B4562] transition text-left cursor-pointer group"
            >
              <div className="w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 bg-[#1F3A5F] text-[#D8E6F5] border border-[#345D92]">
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

            {isUserMenuOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-[#12202F] border border-[#1E3147] rounded-2xl shadow-2xl p-2 z-50 text-slate-200 animate-in fade-in zoom-in-95 duration-100">
                <div className="p-2.5 bg-[#0B141E] rounded-xl border border-[#1E3147] mb-1.5">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-xs font-bold text-white truncate">{currentUser.name}</span>
                    {roleBadge(currentUser.role)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono break-all">{currentUser.email}</div>
                </div>

                {managesTeam && (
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

                {currentUser.role === 'admin' && onOpenStorageSettings && (
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onOpenStorageSettings();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-[#E2B968]"
                  >
                    <HardDrive className="w-4 h-4 text-[#E2B968]" />
                    <span>Archiviazione file</span>
                  </button>
                )}

                <button
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onOpenPersonalData();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E3147] text-xs font-semibold flex items-center gap-2 transition cursor-pointer text-slate-300"
                >
                  <UserCog className="w-4 h-4 text-[#B8862E]" />
                  <span>Modifica Dati Personali</span>
                </button>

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
          {isStaffUser && (
            <button id="nav-tab-companies" onClick={() => setActiveTab('companies')} className={tabClass('companies')}>
              <Building2 className={`w-3.5 h-3.5 ${activeTab === 'companies' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
              <span>Portfolio aziende</span>
              {companiesCount !== undefined && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#12202F] text-slate-300 font-mono border border-[#2B4562]">
                  {companiesCount}
                </span>
              )}
            </button>
          )}

          {/* Dashboard del cliente / dell'azienda: situazione dei progetti */}
          <button id="nav-tab-client-dashboard" onClick={() => setActiveTab('client-dashboard')} className={tabClass('client-dashboard')}>
            <LayoutDashboard className={`w-3.5 h-3.5 ${activeTab === 'client-dashboard' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
            <span>{isStaffUser ? 'Dashboard Cliente' : 'Dashboard'}</span>
          </button>

          <button id="nav-tab-document-checklist" onClick={() => setActiveTab('document-checklist')} className={tabClass('document-checklist')}>
            <ClipboardCheck className={`w-3.5 h-3.5 ${activeTab === 'document-checklist' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
            <span>{isStaffUser ? 'Progetti' : 'I miei progetti'}</span>
          </button>

          {/* Bandi: li ingegnerizzano admin e consulenti, i tecnici li consultano */}
          {isStaffUser && (
            <button id="nav-tab-bandi" onClick={() => setActiveTab('bandi')} className={tabClass('bandi')}>
              <Landmark className={`w-3.5 h-3.5 ${activeTab === 'bandi' ? 'text-[#B8862E]' : 'text-slate-400'}`} />
              <span>Bandi</span>
            </button>
          )}

          {/* Gestione Team: utenti (per il consulente "Tecnici e clienti") e carico di lavoro (solo admin) */}
          {managesTeam && (
            <NavGroupDropdown
              label="Gestione Team"
              icon={<Users className="w-3.5 h-3.5 text-slate-400" />}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              items={[
                { id: 'admin-users', label: currentUser.role === 'admin' ? 'Utenti' : 'Tecnici e clienti', icon: <Users className="w-3.5 h-3.5 text-[#3C6E47]" /> },
                ...(currentUser.role === 'admin'
                  ? [{ id: 'tech-workload' as MainNavTab, label: 'Carico di lavoro team', icon: <HardHat className="w-3.5 h-3.5 text-[#B8862E]" /> }]
                  : []),
              ]}
            />
          )}
        </nav>
      </div>
    </header>
  );
};
