import React, { useState } from 'react';
import { 
  Users, 
  UserPlus, 
  ShieldCheck, 
  Key,
  Copy,
  Check, 
  Trash2, 
  Edit3, 
  RotateCw, 
  AlertTriangle, 
  Sparkles, 
  Search, 
  Building2, 
  CheckCircle2, 
  Clock, 
  Lock, 
  Mail, 
  User, 
  X,
  UserCheck,
  UserCog,
  Briefcase,
  Share2,
  Shield,
  Filter,
  CheckSquare,
  Square,
  Coins,
  Pencil
} from 'lucide-react';
import { AppUser, ManagedCompany, UserRole, CreditTransaction } from '../../types';
import { generateSecurePassword } from '../../data/initialUsers';
import { AdminCreditEditModal } from '../Credits/AdminCreditEditModal';
import { AdminCreditPricingModal } from '../Credits/AdminCreditPricingModal';
import { 
  saveStoredCreditTransaction,
  addCreditLot,
  calculate36MonthExpiration
} from '../../utils/creditsManager';
import { saveCreditTransactionToFirestore } from '../../firebase';
import { isCompanyAccessibleToUser, assertUserUniqueness } from '../../utils/accessControl';

interface AdminUsersPanelProps {
  currentUser: AppUser;
  users: AppUser[];
  companies: ManagedCompany[];
  onAddUser: (user: AppUser) => void;
  onUpdateUser: (user: AppUser) => void;
  onDeleteUser: (userId: string) => void;
  onUpdateCompany?: (company: ManagedCompany) => void;
}

export const AdminUsersPanel: React.FC<AdminUsersPanelProps> = ({
  currentUser,
  users,
  companies,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onUpdateCompany,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'consulente' | 'collaboratore' | 'client' | 'admin'>('all');
  const [consultantFilter, setConsultantFilter] = useState<string>('all');
  
  // Modal State for New User
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState(() => generateSecurePassword(10));
  const [formRole, setFormRole] = useState<UserRole>('consulente');
  const [formParentConsultantId, setFormParentConsultantId] = useState('');
  const [formAssignedCompanyVat, setFormAssignedCompanyVat] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit Modal State
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('consulente');
  const [editParentConsultantId, setEditParentConsultantId] = useState('');
  const [editAssignedCompanyVat, setEditAssignedCompanyVat] = useState('');
  const [editMustChangePassword, setEditMustChangePassword] = useState(false);
  const [editStatus, setEditStatus] = useState<'attivo' | 'sospeso'>('attivo');
  const [editError, setEditError] = useState<string | null>(null);

  // Assign Companies Modal State (for Collaborators, Consultants, and Clients)
  const [assigningUser, setAssigningUser] = useState<AppUser | null>(null);
  const [assignSearch, setAssignSearch] = useState('');

  // Credits Management Modal State
  const [managingCreditsUser, setManagingCreditsUser] = useState<AppUser | null>(null);
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);

  const handleSaveConsultantCredits = async (consultantId: string, newBalance: number, reason: string) => {
    const target = users.find(u => u.id === consultantId);
    if (!target) return;
    const oldBalance = typeof target.credits === 'number' ? target.credits : 1000;
    const delta = newBalance - oldBalance;

    const updatedUser: AppUser = {
      ...target,
      credits: newBalance,
      updatedAt: new Date().toISOString(),
    };

    onUpdateUser(updatedUser);

    const nowIso = new Date().toISOString();
    let expiryDate: string | undefined;

    if (delta > 0) {
      expiryDate = calculate36MonthExpiration(nowIso);
      addCreditLot({
        consultantId: target.id,
        credits: delta,
        sourceType: (reason && reason.toLowerCase().includes('omaggio')) ? 'omaggio' : 'ricarica_admin',
        description: reason || `Ricarica di +${delta} crediti da Amministratore (Validità 36 mesi)`,
        notes: `Ricarica crediti amministratore (Scadenza 36 mesi: ${new Date(expiryDate).toLocaleDateString('it-IT')})`,
        creditedAt: nowIso
      });
    }

    const tx: CreditTransaction = {
      id: `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      date: nowIso,
      operation: delta > 0 ? 'ricarica_crediti_admin' : 'aggiornamento_manuale_admin',
      operationLabel: delta > 0 ? `Ricarica Crediti (+${delta})` : 'Rettifica Amministratore',
      creditsCost: -delta, // negative represents addition to wallet
      remainingCredits: newBalance,
      performedByUserId: currentUser.id,
      performedByUserName: currentUser.name,
      performedByUserRole: 'admin',
      isCollaborator: false,
      consultantId: target.id,
      consultantName: target.name,
      expiresAt: expiryDate,
      notes: reason || (delta > 0 
        ? `Ricarica crediti (Validità 36 mesi fino al ${new Date(expiryDate!).toLocaleDateString('it-IT')})`
        : `Rettifica manuale crediti da ${oldBalance} a ${newBalance}`),
    };

    saveStoredCreditTransaction(tx);
    try {
      await saveCreditTransactionToFirestore(tx);
    } catch (err) {
      console.warn('Firestore sync note for credits transaction:', err);
    }
  };

  // Delete User Confirmation
  const [userToDelete, setUserToDelete] = useState<AppUser | null>(null);

  const [copiedPasswordId, setCopiedPasswordId] = useState<string | null>(null);
  const [copiedEmailId, setCopiedEmailId] = useState<string | null>(null);

  // List of managers (Admin + Consultants) who can have collaborators/clients
  const consultantsList = users.filter(u => u.role === 'consulente' || u.role === 'admin');

  const copyEmailToClipboard = (userId: string, emailText: string) => {
    navigator.clipboard.writeText(emailText.trim());
    setCopiedEmailId(userId);
    setTimeout(() => setCopiedEmailId(null), 2000);
  };

  const handleOpenAddModal = (defaultRole: UserRole = 'consulente') => {
    setFormName('');
    setFormEmail('');
    setFormPassword(generateSecurePassword(10));
    setFormRole(defaultRole);
    // Default to currentUser (Admin) when adding a collaborator, or the first manager
    setFormParentConsultantId(currentUser.id || consultantsList[0]?.id || '');
    setFormAssignedCompanyVat(companies[0]?.vatNumber || '');
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handleRegeneratePassword = () => {
    setFormPassword(generateSecurePassword(10));
  };

  const handleSubmitAddUser = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanEmail = formEmail.trim().toLowerCase();
    const cleanName = formName.trim();

    if (!cleanEmail || !cleanName) {
      setFormError('Compila tutti i campi obbligatori.');
      return;
    }

    const parentCons = (formRole === 'collaboratore' || formRole === 'client') && formParentConsultantId
      ? users.find(u => u.id === formParentConsultantId)
      : undefined;

    const assignedComp = formRole === 'client' && formAssignedCompanyVat
      ? companies.find(c => c.vatNumber === formAssignedCompanyVat)
      : undefined;

    // Il ruolo 'admin' non rientra nelle regole A/B/C (nessun aggancio a un consulente/azienda):
    // resta un controllo dedicato, semplice unicità globale.
    if (formRole === 'admin') {
      const adminDuplicate = users.some(u => (u.email || '').toLowerCase() === cleanEmail && u.role === 'admin');
      if (adminDuplicate) {
        setFormError('Esiste già un profilo Amministratore per questo indirizzo e-mail.');
        return;
      }
    } else {
      const uniqueness = assertUserUniqueness({
        email: cleanEmail,
        role: formRole,
        parentConsultantId: parentCons?.id,
        createdByUserId: currentUser.id,
        assignedCompanyVat: assignedComp?.vatNumber,
      }, users);
      if (!uniqueness.ok) {
        setFormError(uniqueness.message || 'Esiste già un profilo per questo indirizzo e-mail con il medesimo ruolo e referente/azienda.');
        return;
      }
    }

    const newUser: AppUser = {
      id: `user_${formRole}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      email: cleanEmail,
      name: cleanName,
      role: formRole,
      password: formPassword,
      initialPassword: formPassword,
      mustChangePassword: true, // Forced password change on first login
      createdByUserId: currentUser.id,
      parentConsultantId: parentCons?.id,
      parentConsultantName: parentCons?.name,
      assignedCompanyVat: assignedComp?.vatNumber,
      assignedCompanyName: assignedComp?.companyName,
      status: 'attivo',
      credits: formRole === 'consulente' ? 50 : undefined,
      createdAt: new Date().toISOString(),
    };

    onAddUser(newUser);
    setIsAddModalOpen(false);
  };

  const handleOpenEditModal = (user: AppUser) => {
    setEditingUser(user);
    setEditName(user.name);
    setEditEmail(user.email);
    setEditRole(user.role);
    setEditParentConsultantId(user.parentConsultantId || '');
    setEditAssignedCompanyVat(user.assignedCompanyVat || '');
    setEditMustChangePassword(!!user.mustChangePassword);
    setEditStatus(user.status || 'attivo');
    setEditError(null);
  };

  const handleSubmitEditUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);

    const cleanEmail = editEmail.trim().toLowerCase();
    const cleanName = editName.trim();

    if (!cleanEmail || !cleanName) {
      return;
    }

    const parentCons = (editRole === 'collaboratore' || editRole === 'client') && editParentConsultantId
      ? users.find(u => u.id === editParentConsultantId)
      : undefined;

    const assignedComp = editRole === 'client' && editAssignedCompanyVat
      ? companies.find(c => c.vatNumber === editAssignedCompanyVat)
      : undefined;

    // Stesso controllo di unicità usato in creazione: senza, un semplice cambio di ruolo dal menu
    // a tendina (es. da Collaboratore a Consulente) poteva creare un secondo profilo Consulente
    // per la stessa email senza alcun blocco.
    if (editRole === 'admin') {
      const adminDuplicate = users.some(u => u.id !== editingUser.id && (u.email || '').toLowerCase() === cleanEmail && u.role === 'admin');
      if (adminDuplicate) {
        setEditError('Esiste già un profilo Amministratore per questo indirizzo e-mail.');
        return;
      }
    } else {
      const uniqueness = assertUserUniqueness({
        id: editingUser.id,
        email: cleanEmail,
        role: editRole,
        parentConsultantId: parentCons?.id,
        createdByUserId: editingUser.createdByUserId,
        assignedCompanyVat: editRole === 'client' ? (assignedComp?.vatNumber || editingUser.assignedCompanyVat) : undefined,
      }, users);
      if (!uniqueness.ok) {
        setEditError(uniqueness.message || 'Esiste già un profilo per questo indirizzo e-mail con il medesimo ruolo e referente/azienda.');
        return;
      }
    }

    const updated: AppUser = {
      ...editingUser,
      name: cleanName,
      email: cleanEmail,
      role: editRole,
      parentConsultantId: parentCons?.id,
      parentConsultantName: parentCons?.name,
      assignedCompanyVat: editRole === 'client' ? (assignedComp?.vatNumber || editingUser.assignedCompanyVat) : undefined,
      assignedCompanyName: editRole === 'client' ? (assignedComp?.companyName || editingUser.assignedCompanyName) : undefined,
      mustChangePassword: editMustChangePassword,
      status: editStatus,
    };

    onUpdateUser(updated);
    setEditingUser(null);
  };

  // Quick reset password for a user
  const handleQuickResetPassword = (user: AppUser) => {
    const newTempPwd = generateSecurePassword(10);
    const updated: AppUser = {
      ...user,
      password: newTempPwd,
      initialPassword: newTempPwd,
      mustChangePassword: true,
    };
    onUpdateUser(updated);
  };

  // Toggle company access for the selected user (Collaborator or Consultant)
  const handleToggleCompanyForUser = (company: ManagedCompany, targetUser: AppUser) => {
    if (!onUpdateCompany) return;

    if (targetUser.role === 'collaboratore') {
      const currentShared = company.sharedWithCollaboratorIds || [];
      const isShared = currentShared.includes(targetUser.id);

      const updatedSharedIds = isShared
        ? currentShared.filter(id => id !== targetUser.id)
        : [...currentShared, targetUser.id];

      const updatedCompany: ManagedCompany = {
        ...company,
        sharedWithCollaboratorIds: updatedSharedIds,
        updatedAt: new Date().toISOString(),
      };

      onUpdateCompany(updatedCompany);
    } else if (targetUser.role === 'consulente') {
      // If consultant, assign as owner/consultant; if toggling off, safely revert back to Admin
      const isCurrentOwner = company.ownerId === targetUser.id || company.consultantId === targetUser.id;
      const updatedCompany: ManagedCompany = {
        ...company,
        ownerId: isCurrentOwner ? currentUser.id : targetUser.id,
        ownerEmail: isCurrentOwner ? currentUser.email : targetUser.email,
        ownerName: isCurrentOwner ? currentUser.name : targetUser.name,
        consultantId: isCurrentOwner ? '' : targetUser.id,
        updatedAt: new Date().toISOString(),
      };
      onUpdateCompany(updatedCompany);
    } else if (targetUser.role === 'client') {
      // If client, assign company VAT
      const isCurrentAssigned = targetUser.assignedCompanyVat === company.vatNumber;
      const updatedUser: AppUser = {
        ...targetUser,
        assignedCompanyVat: isCurrentAssigned ? undefined : company.vatNumber,
        assignedCompanyName: isCurrentAssigned ? undefined : company.companyName,
      };
      onUpdateUser(updatedUser);
      setAssigningUser(updatedUser);
    }
  };

  // Grant all companies to collaborator
  const handleGrantAllCompaniesToUser = (targetUser: AppUser) => {
    if (!onUpdateCompany) return;
    if (targetUser.role === 'collaboratore') {
      companies.forEach(c => {
        const currentShared = c.sharedWithCollaboratorIds || [];
        if (!currentShared.includes(targetUser.id)) {
          onUpdateCompany({
            ...c,
            sharedWithCollaboratorIds: [...currentShared, targetUser.id],
            updatedAt: new Date().toISOString(),
          });
        }
      });
    }
  };

  // Revoke all companies from collaborator
  const handleRevokeAllCompaniesFromUser = (targetUser: AppUser) => {
    if (!onUpdateCompany) return;
    if (targetUser.role === 'collaboratore') {
      companies.forEach(c => {
        const currentShared = c.sharedWithCollaboratorIds || [];
        if (currentShared.includes(targetUser.id)) {
          onUpdateCompany({
            ...c,
            sharedWithCollaboratorIds: currentShared.filter(id => id !== targetUser.id),
            updatedAt: new Date().toISOString(),
          });
        }
      });
    }
  };

  // Filtered Users
  const filteredUsers = users.filter(user => {
    if (roleFilter !== 'all' && user.role !== roleFilter) return false;
    if (consultantFilter !== 'all' && user.parentConsultantId !== consultantFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = user.name.toLowerCase().includes(q);
      const matchEmail = user.email.toLowerCase().includes(q);
      const matchCompany = user.assignedCompanyName?.toLowerCase().includes(q) || user.assignedCompanyVat?.includes(q);
      const matchConsultant = user.parentConsultantName?.toLowerCase().includes(q);
      if (!matchName && !matchEmail && !matchCompany && !matchConsultant) return false;
    }
    return true;
  });

  // Calculate stats
  const totalUsers = users.length;
  const totalConsultants = users.filter(u => u.role === 'consulente').length;
  const totalCollaborators = users.filter(u => u.role === 'collaboratore').length;
  const totalClients = users.filter(u => u.role === 'client').length;
  const pendingFirstLogin = users.filter(u => u.mustChangePassword).length;

  // Helper to get company count for a user
  const getUserCompaniesCount = (user: AppUser) => {
    if (user.role === 'client') {
      return user.assignedCompanyVat ? 1 : 0;
    }
    return companies.filter(c => isCompanyAccessibleToUser(c, user, users)).length;
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Panel Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-2xl border border-slate-800 p-5 sm:p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                Pannello Amministratore • Gestione Utenti
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                Accesso Riservato ({currentUser.email})
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Controllo completo di tutti gli account: crea e gestisci <strong>Consulenti</strong>, <strong>Collaboratori</strong> e <strong>Clienti</strong>, assegna le aziende ai team e visualizza le credenziali salvate.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setIsPricingModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white shadow-md shadow-amber-600/20 transition active:scale-98 cursor-pointer"
            title="Modifica il costo in crediti per ciascuna operazione"
          >
            <Coins className="w-4 h-4" />
            <span>Tariffario Crediti</span>
          </button>
          <button
            onClick={() => handleOpenAddModal('collaboratore')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition active:scale-98 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Nuovo Collaboratore</span>
          </button>
          <button
            onClick={() => handleOpenAddModal('consulente')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition active:scale-98 cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            <span>Nuovo Consulente</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 font-bold">
            <Users className="w-5 h-5 text-slate-700" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Totale Utenti</div>
            <div className="text-lg font-bold text-slate-900">{totalUsers}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 font-bold">
            <UserCheck className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Consulenti</div>
            <div className="text-lg font-bold text-blue-700">{totalConsultants}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 font-bold">
            <Users className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Collaboratori</div>
            <div className="text-lg font-bold text-emerald-700">{totalCollaborators}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0 font-bold">
            <Briefcase className="w-5 h-5 text-purple-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Clienti Portale</div>
            <div className="text-lg font-bold text-purple-700">{totalClients}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3 col-span-2 sm:col-span-1">
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 font-bold">
            <Clock className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">In Attesa 1° Login</div>
            <div className="text-lg font-bold text-amber-700">{pendingFirstLogin}</div>
          </div>
        </div>
      </div>

      {/* Tariffario Consumo Crediti Banner */}
      <div className="bg-gradient-to-r from-amber-50 via-amber-100/40 to-orange-50 rounded-xl border border-amber-200/80 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Coins className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-amber-950">
                Tariffario Crediti Operazioni Piattaforma
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900">
                Configurabile dall&apos;Admin
              </span>
            </div>
            <p className="text-xs text-amber-800/90 mt-0.5">
              Personalizza la quantità di crediti scalati per ogni tipologia di operazione (anche impostandoli a 0 crediti per renderle gratuite a tutti i consulenti).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsPricingModalOpen(true)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white shadow-md shadow-amber-600/20 transition active:scale-98 cursor-pointer shrink-0"
        >
          <Pencil className="w-3.5 h-3.5" />
          <span>Modifica Tariffario Crediti</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cerca per Nome, E-mail, Azienda o Consulente..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-100 outline-none transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>Ruolo:</span>
          </div>
          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value as any)}
            className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">Tutti i ruoli</option>
            <option value="consulente">Solo Consulenti</option>
            <option value="collaboratore">Solo Collaboratori</option>
            <option value="client">Solo Clienti</option>
            <option value="admin">Amministratori</option>
          </select>

          {consultantsList.length > 0 && (
            <select
              value={consultantFilter}
              onChange={e => setConsultantFilter(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-slate-700 outline-none focus:border-blue-500 cursor-pointer max-w-xs truncate"
            >
              <option value="all">Tutti i Team (Admin & Consulenti)</option>
              {consultantsList.map(c => (
                <option key={c.id} value={c.id}>
                  Team {c.role === 'admin' ? 'Admin' : 'Consulente'}: {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Utente / Username</th>
                <th className="py-3 px-3">Ruolo & Assegnazione</th>
                <th className="py-3 px-3">
                  <div className="flex items-center gap-1">
                    <Key className="w-3.5 h-3.5 text-slate-400" />
                    <span>Stato Password</span>
                  </div>
                </th>
                <th className="py-3 px-3 text-center">Aziende Assegnate</th>
                <th className="py-3 px-3 text-center">Crediti</th>
                <th className="py-3 px-4 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Nessun utente trovato con i filtri correnti.
                  </td>
                </tr>
              ) : (
                filteredUsers.map(user => {
                  const companiesCount = getUserCompaniesCount(user);

                  // Role badge visual styles
                  let roleBadgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';
                  let roleLabel = 'Utente';
                  let avatarStyle = 'bg-slate-100 text-slate-700 border-slate-200';

                  if (user.role === 'admin') {
                    roleBadgeStyle = 'bg-rose-50 text-rose-700 border-rose-200';
                    roleLabel = 'Amministratore';
                    avatarStyle = 'bg-rose-100 text-rose-700 border-rose-200';
                  } else if (user.role === 'consulente') {
                    roleBadgeStyle = 'bg-blue-50 text-blue-700 border-blue-200';
                    roleLabel = 'Consulente';
                    avatarStyle = 'bg-blue-100 text-blue-700 border-blue-200';
                  } else if (user.role === 'collaboratore') {
                    roleBadgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                    roleLabel = 'Collaboratore';
                    avatarStyle = 'bg-emerald-100 text-emerald-700 border-emerald-200';
                  } else if (user.role === 'client') {
                    roleBadgeStyle = 'bg-purple-50 text-purple-700 border-purple-200';
                    roleLabel = 'Cliente';
                    avatarStyle = 'bg-purple-100 text-purple-700 border-purple-200';
                  }

                  return (
                    <tr key={user.id} className="hover:bg-slate-50/60 transition">
                      {/* Name & Email */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 border ${avatarStyle}`}>
                            {user.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span className="break-words">{user.name}</span>
                              {user.id === currentUser.id && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 font-semibold">
                                  Tu
                                </span>
                              )}
                              {user.status === 'sospeso' && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 font-semibold">
                                  Sospeso
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1.5 flex-wrap">
                              <span className="flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200 max-w-full">
                                <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="font-semibold text-slate-700 break-all">{user.email}</span>
                                <button
                                  type="button"
                                  onClick={() => copyEmailToClipboard(user.id, user.email)}
                                  className="text-slate-400 hover:text-blue-600 p-0.5 cursor-pointer ml-0.5"
                                  title="Copia e-mail / username"
                                >
                                  {copiedEmailId === user.id ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </span>
                              {(() => {
                                const multiCount = users.filter(u => (u.email || '').toLowerCase() === (user.email || '').toLowerCase()).length;
                                if (multiCount > 1) {
                                  return (
                                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-sans font-bold border border-indigo-200">
                                      {multiCount} profili
                                    </span>
                                  );
                                }
                                return null;
                              })()}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Role & Team / Assignment */}
                      <td className="py-3 px-3">
                        <div className="space-y-0.5">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${roleBadgeStyle}`}>
                            {user.role === 'admin' && <Shield className="w-3 h-3 text-rose-600" />}
                            {user.role === 'consulente' && <UserCheck className="w-3 h-3 text-blue-600" />}
                            {user.role === 'collaboratore' && <Users className="w-3 h-3 text-emerald-600" />}
                            {user.role === 'client' && <Briefcase className="w-3 h-3 text-purple-600" />}
                            <span>{roleLabel}</span>
                          </span>

                          {/* Info for Collaborator: Consultant / Admin */}
                          {user.role === 'collaboratore' && user.parentConsultantName && (
                            <div className="text-[10px] text-slate-500">
                              Referente: <strong className="text-slate-700">{user.parentConsultantName}</strong>
                            </div>
                          )}

                          {/* Info for Consultant / Admin: Collaborator count */}
                          {(user.role === 'consulente' || user.role === 'admin') && (
                            <div className="text-[10px] text-slate-500">
                              Collaboratori diretti: <strong className="text-slate-700">{users.filter(u => u.role === 'collaboratore' && (u.parentConsultantId === user.id || u.createdByUserId === user.id)).length}</strong>
                            </div>
                          )}

                          {/* Info for Client: Assigned Company & Consultant */}
                          {user.role === 'client' && (
                            <div className="text-[10px] space-y-0.5">
                              {user.assignedCompanyName ? (
                                <div className="text-purple-900 font-semibold truncate max-w-xs">
                                  🏢 {user.assignedCompanyName}
                                </div>
                              ) : (
                                <span className="text-slate-400 italic">Nessuna azienda associata</span>
                              )}
                              {user.parentConsultantName && (
                                <div className="text-slate-500">
                                  Consulente: <strong>{user.parentConsultantName}</strong>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Password Status. La password è salvata come hash sul server: non è leggibile né recuperabile, per cambiarla si usa "Rigenera password provvisoria". */}
                      <td className="py-3 px-3" title="Password protetta (hash): non visibile né recuperabile. Usa «Rigenera password provvisoria» per reimpostarla.">
                        {user.mustChangePassword ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3 h-3" />
                            <span>1° Login (In attesa)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Personalizzata Attiva</span>
                          </span>
                        )}
                      </td>

                      {/* Companies Count and Quick Manage Button */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => setAssigningUser(user)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 hover:border-blue-300 font-bold text-xs transition cursor-pointer"
                          title="Gestisci e visualizza le aziende assegnate"
                        >
                          <Building2 className="w-3.5 h-3.5 text-slate-500" />
                          <span>{companiesCount} {companiesCount === 1 ? 'Azienda' : 'Aziende'}</span>
                          <Share2 className="w-3 h-3 text-slate-400 ml-0.5" />
                        </button>
                      </td>

                      {/* Crediti Disposizione */}
                      <td className="py-3 px-3 text-center">
                        {user.role === 'consulente' ? (
                          <button
                            type="button"
                            onClick={() => setManagingCreditsUser(user)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs transition cursor-pointer shadow-2xs group"
                            title="Visualizza o modifica i crediti del consulente"
                          >
                            <Coins className="w-3.5 h-3.5 text-amber-600 group-hover:scale-110 transition-transform" />
                            <span className="font-mono">{user.credits ?? 1000}</span>
                            <span className="text-[10px] text-amber-700 font-normal">crediti</span>
                            <Pencil className="w-2.5 h-2.5 text-amber-600 opacity-60 ml-0.5" />
                          </button>
                        ) : user.role === 'collaboratore' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 font-medium">
                            <Coins className="w-3 h-3 text-slate-400" />
                            <span>Portafoglio Referente</span>
                          </span>
                        ) : user.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 font-bold">
                            <Coins className="w-3 h-3 text-rose-600" />
                            <span>Illimitati</span>
                          </span>
                        ) : (
                          <span className="text-slate-300 font-mono text-xs">-</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {user.role === 'consulente' && (
                            <button
                              type="button"
                              onClick={() => setManagingCreditsUser(user)}
                              className="p-1.5 rounded-lg text-amber-600 hover:text-amber-800 hover:bg-amber-50 transition cursor-pointer"
                              title="Modifica saldo crediti consulente"
                            >
                              <Coins className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAssigningUser(user)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                            title="Gestisci aziende assegnate a questo utente"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickResetPassword(user)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition cursor-pointer"
                            title="Rigenera password provvisoria e forza cambio al login"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(user)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                            title="Modifica anagrafica e ruolo utente"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {user.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => setUserToDelete(user)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Elimina account utente"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add User Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Crea Nuovo Utente
                </h3>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAddUser} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Role Selection */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">Seleziona Ruolo Account</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormRole('consulente')}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition flex items-center gap-2 cursor-pointer ${
                      formRole === 'consulente'
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900 ring-1 ring-blue-500'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <UserCheck className="w-4 h-4 text-blue-600" />
                    <div>
                      <div>Consulente</div>
                      <div className="text-[10px] font-normal text-slate-500">Gestisce portfolio & team</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormRole('collaboratore')}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition flex items-center gap-2 cursor-pointer ${
                      formRole === 'collaboratore'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Users className="w-4 h-4 text-emerald-600" />
                    <div>
                      <div>Collaboratore</div>
                      <div className="text-[10px] font-normal text-slate-500">Gestisce aziende assegnate</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormRole('client')}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition flex items-center gap-2 cursor-pointer ${
                      formRole === 'client'
                        ? 'border-purple-600 bg-purple-50/70 text-purple-900 ring-1 ring-purple-500'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Briefcase className="w-4 h-4 text-purple-600" />
                    <div>
                      <div>Cliente</div>
                      <div className="text-[10px] font-normal text-slate-500">Accesso portale check-list</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* If collaborator or client, select parent consultant or admin */}
              {(formRole === 'collaboratore' || formRole === 'client') && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Responsabile / Referente Team (Admin o Consulente) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={formParentConsultantId}
                    onChange={e => setFormParentConsultantId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none bg-white"
                  >
                    <option value="">-- Seleziona il responsabile (Admin o Consulente) --</option>
                    {consultantsList.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.role === 'admin' ? 'Admin / Direzione' : 'Consulente'}) - {c.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* If client, select assigned company */}
              {formRole === 'client' && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Azienda Associata al Cliente <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={formAssignedCompanyVat}
                    onChange={e => setFormAssignedCompanyVat(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none bg-white"
                  >
                    <option value="">-- Seleziona l'azienda dal portfolio --</option>
                    {companies.map((c, idx) => (
                      <option key={c.id || `comp_${c.vatNumber}_${idx}`} value={c.vatNumber}>
                        {c.companyName} (P.IVA: {c.vatNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Name */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Nome e Cognome / Denominazione <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    placeholder={formRole === 'client' ? 'Es. Dott. Mario Rossi (Rossi Srl)' : 'Es. Dott. Mario Rossi'}
                    value={formName}
                    onChange={e => setFormName(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* Email / Username */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Indirizzo E-mail (Username di accesso) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    placeholder="utente@azienda.it"
                    value={formEmail}
                    onChange={e => setFormEmail(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* Auto Generated Password */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Password Generata Automaticamente
                  </label>
                  <button
                    type="button"
                    onClick={handleRegeneratePassword}
                    className="text-[11px] text-blue-600 hover:text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Rigenera</span>
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={formPassword}
                    onChange={e => setFormPassword(e.target.value)}
                    className="w-full pl-9 pr-10 py-2 text-xs font-mono font-bold rounded-xl border border-slate-300 bg-slate-50 focus:border-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(formPassword);
                      setCopiedPasswordId('form');
                      setTimeout(() => setCopiedPasswordId(null), 2000);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                    title="Copia password generata"
                  >
                    {copiedPasswordId === 'form' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Workflow Notice */}
              <div className="p-3 rounded-xl bg-blue-50/80 border border-blue-200 text-blue-900 text-xs flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  <strong>Workflow di Attivazione:</strong> Al primo accesso, l'utente dovrà impostare una password personalizzata. La password attiva scelta sarà sempre visibile in questo pannello per l'Admin.
                </p>
              </div>

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md cursor-pointer flex items-center gap-1.5"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Crea e Salva Utente</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">Modifica Profilo & Ruolo Utente</h3>
              </div>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEditUser} className="p-5 space-y-3.5">
              {editError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Role change */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Ruolo Utente</label>
                <select
                  value={editRole}
                  onChange={e => setEditRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none bg-white font-medium"
                >
                  <option value="admin">Amministratore</option>
                  <option value="consulente">Consulente</option>
                  <option value="collaboratore">Collaboratore</option>
                  <option value="client">Cliente</option>
                </select>
              </div>

              {/* If collaborator or client, select parent consultant / admin */}
              {(editRole === 'collaboratore' || editRole === 'client') && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Responsabile / Referente Team (Admin o Consulente)
                  </label>
                  <select
                    value={editParentConsultantId}
                    onChange={e => setEditParentConsultantId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none bg-white"
                  >
                    <option value="">-- Nessun responsabile associato --</option>
                    {consultantsList.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.role === 'admin' ? 'Admin / Direzione' : 'Consulente'}) - {c.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* If client, select assigned company */}
              {editRole === 'client' && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Azienda Associata al Cliente
                  </label>
                  <select
                    value={editAssignedCompanyVat}
                    onChange={e => setEditAssignedCompanyVat(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none bg-white"
                  >
                    <option value="">-- Nessuna azienda associata --</option>
                    {companies.map((c, idx) => (
                      <option key={c.id || `edit_comp_${c.vatNumber}_${idx}`} value={c.vatNumber}>
                        {c.companyName} (P.IVA: {c.vatNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Nome e Cognome / Denominazione</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">E-mail (Username di accesso)</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={e => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 outline-none"
                />
              </div>

              <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center gap-2 text-xs text-slate-600">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>La password è protetta e non modificabile da qui. Usa "Rigenera password provvisoria" nella tabella per forzarne il reset.</span>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editMustChangePassword}
                    onChange={e => setEditMustChangePassword(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 cursor-pointer"
                  />
                  <span>Richiedi cambio password al prossimo login</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editStatus === 'sospeso'}
                    onChange={e => setEditStatus(e.target.checked ? 'sospeso' : 'attivo')}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-slate-300 cursor-pointer"
                  />
                  <span className="text-rose-700 font-medium">Account Sospeso</span>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md cursor-pointer"
                >
                  Salva Modifiche
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Companies Modal (For Collaborators, Consultants, and Clients) */}
      {assigningUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                    Gestione Aziende • {assigningUser.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ruolo: <strong className="capitalize">{assigningUser.role}</strong> ({assigningUser.email})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAssigningUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Actions & Search */}
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filtra aziende per ragione sociale, P.IVA o città..."
                  value={assignSearch}
                  onChange={e => setAssignSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:border-blue-500 outline-none"
                />
              </div>

              {assigningUser.role === 'collaboratore' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleGrantAllCompaniesToUser(assigningUser)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer"
                  >
                    Assegna Tutte
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRevokeAllCompaniesFromUser(assigningUser)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition cursor-pointer"
                  >
                    Revoca Tutte
                  </button>
                </div>
              )}
            </div>

            {/* Companies List */}
            <div className="p-4 overflow-y-auto space-y-2 flex-1">
              {companies
                .filter(c => {
                  if (!assignSearch.trim()) return true;
                  const q = assignSearch.toLowerCase().trim();
                  return (
                    c.companyName.toLowerCase().includes(q) ||
                    c.vatNumber.includes(q) ||
                    c.city?.toLowerCase().includes(q)
                  );
                })
                .map(company => {
                  let isAssigned = false;
                  if (assigningUser.role === 'collaboratore') {
                    isAssigned = Array.isArray(company.sharedWithCollaboratorIds) && company.sharedWithCollaboratorIds.includes(assigningUser.id);
                  } else if (assigningUser.role === 'consulente') {
                    isAssigned = company.ownerId === assigningUser.id || company.consultantId === assigningUser.id;
                  } else if (assigningUser.role === 'client') {
                    isAssigned = assigningUser.assignedCompanyVat === company.vatNumber;
                  }

                  return (
                    <div
                      key={company.id || `assign_comp_${company.vatNumber}`}
                      onClick={() => handleToggleCompanyForUser(company, assigningUser)}
                      className={`p-3 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
                        isAssigned
                          ? 'bg-blue-50/70 border-blue-300 ring-1 ring-blue-300'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-6 h-6 rounded flex items-center justify-center shrink-0 ${
                          isAssigned ? 'text-blue-600' : 'text-slate-300'
                        }`}>
                          {isAssigned ? (
                            <CheckSquare className="w-5 h-5" />
                          ) : (
                            <Square className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-xs truncate">
                            {company.companyName}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2">
                            <span>P.IVA: {company.vatNumber}</span>
                            {company.city && <span>• {company.city}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {isAssigned ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                            Assegnata
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-medium text-slate-400">
                            Non associata
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="text-xs text-slate-500">
                {getUserCompaniesCount(assigningUser)} aziende assegnate
              </div>
              <button
                type="button"
                onClick={() => setAssigningUser(null)}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer"
              >
                Chiudi e Conferma
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden p-5 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Elimina Utente</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Sei sicuro di voler eliminare l'account di <strong>{userToDelete.name}</strong> ({userToDelete.email})? L'azione è irreversibile.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteUser(userToDelete.id);
                  setUserToDelete(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-md cursor-pointer"
              >
                Elimina Definitivamente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Credit Edit Modal */}
      {managingCreditsUser && (
        <AdminCreditEditModal
          isOpen={Boolean(managingCreditsUser)}
          onClose={() => setManagingCreditsUser(null)}
          consultant={managingCreditsUser}
          currentUser={currentUser}
          onSaveCredits={(userId, newBalance, reason) => {
            handleSaveConsultantCredits(userId, newBalance, reason);
          }}
        />
      )}

      {/* Admin Credit Pricing Configuration Modal */}
      <AdminCreditPricingModal
        isOpen={isPricingModalOpen}
        onClose={() => setIsPricingModalOpen(false)}
        adminEmail={currentUser.email}
      />
    </div>
  );
};
