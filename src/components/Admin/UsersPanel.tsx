import React, { useMemo, useState } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Pencil,
  Trash2,
  Share2,
  Send,
  Link2,
  X,
  Loader2,
  Building2,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { AppUser, ManagedCompany, UserRole } from '../../types';
import { createManagedUser, resendAccessLink, setCompanyTechnicians, syncCompanyConsultantsAccess } from '../../firebase';
import { creatableRoles, assertUserUniqueness, companyConsultantIds, clientCompanies } from '../../utils/accessControl';
import { ClientAccessMark } from '../common/ClientAccessMark';
import { AccessLinkModal, AccessLinkNotice } from '../common/AccessLinkModal';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Amministratore',
  consulente: 'Consulente',
  collaboratore: 'Tecnico',
  client: 'Cliente',
};

const ROLE_BADGE: Record<UserRole, string> = {
  admin: 'bg-rose-50 text-rose-700 border-rose-200',
  consulente: 'bg-blue-50 text-blue-700 border-blue-200',
  collaboratore: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  client: 'bg-amber-50 text-amber-800 border-amber-200',
};

const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

interface UsersPanelProps {
  currentUser: AppUser;
  users: AppUser[];
  companies: ManagedCompany[];
  onAddUser: (user: AppUser) => void;
  onUpdateUser: (user: AppUser) => void;
  /** Restituisce il messaggio d'errore, oppure null se l'utente è stato eliminato. */
  onDeleteUser: (userId: string) => Promise<string | null>;
  onUpdateCompany: (company: ManagedCompany) => void;
}

/**
 * Gestione utenti. L'amministratore vede e gestisce tutti gli utenti e i loro ruoli e assegna le
 * aziende ai consulenti; un consulente gestisce tecnici e clienti (creazione, sospensione, nuovo
 * link di accesso). Solo l'amministratore elimina gli utenti o ne cambia il ruolo. I tecnici vedono
 * le aziende dei progetti a cui sono assegnati (si assegnano dalle fasi dei progetti).
 */
export const UsersPanel: React.FC<UsersPanelProps> = ({
  currentUser,
  users,
  companies,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onUpdateCompany,
}) => {
  const isAdmin = currentUser.role === 'admin';
  // I clienti non si creano da qui: nascono dagli inviti di un'azienda (calcoli, progetti, Dati anagrafici).
  const allowedRoles = creatableRoles(currentUser).filter(r => r !== 'client');

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [accessLinkNotices, setAccessLinkNotices] = useState<AccessLinkNotice[]>([]);
  const [accessLinkIntro, setAccessLinkIntro] = useState<string | undefined>(undefined);

  // Nuovo utente
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formRole, setFormRole] = useState<UserRole>(allowedRoles[0] || 'collaboratore');
  const [formPhone, setFormPhone] = useState('');
  const [formEmployee, setFormEmployee] = useState<'' | 'si' | 'no'>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Modifica
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmployee, setEditEmployee] = useState<'' | 'si' | 'no'>('');
  const [editRole, setEditRole] = useState<UserRole>('client');
  const [editStatus, setEditStatus] = useState<'attivo' | 'sospeso'>('attivo');
  const [editCompanyId, setEditCompanyId] = useState('');

  // Assegnazione aziende a un tecnico
  const [assigningUser, setAssigningUser] = useState<AppUser | null>(null);
  const [assignSearch, setAssignSearch] = useState('');

  const [userToDelete, setUserToDelete] = useState<AppUser | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // La finestra resta aperta finché il server risponde: l'errore si vede lì, non in un avviso che sparisce.
  const confirmDelete = async () => {
    if (!userToDelete || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    const err = await onDeleteUser(userToDelete.id);
    setIsDeleting(false);
    if (err) setDeleteError(err);
    else setUserToDelete(null);
  };
  const [sendingLinkUserId, setSendingLinkUserId] = useState<string | null>(null);
  const [copyingLinkUserId, setCopyingLinkUserId] = useState<string | null>(null);

  const showFeedback = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4500);
  };

  // Il consulente non vede (né gestisce) amministratori e altri consulenti.
  const manageableUsers = useMemo(
    () => users.filter(u => isAdmin || u.role === 'collaboratore' || u.role === 'client'),
    [users, isAdmin]
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return manageableUsers
      .filter(u => roleFilter === 'all' || u.role === roleFilter)
      .filter(u => !q ||
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.assignedCompanyName || '').toLowerCase().includes(q))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'it', { sensitivity: 'base' }));
  }, [manageableUsers, roleFilter, searchQuery]);

  const sortedCompanies = useMemo(
    () => [...companies].sort((a, b) => (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' })),
    [companies]
  );

  // Consulente: aziende create da lui o assegnate dall'admin. Tecnico: aziende assegnate direttamente
  // e quelle dei progetti a cui è assegnato.
  const viaProjects = (c: ManagedCompany, userId: string) =>
    (c.documentChecklists || []).some(chk => (chk.assignedCollaboratorIds || []).includes(userId));
  const assignedCompaniesOf = (user: AppUser) =>
    user.role === 'consulente'
      ? companies.filter(c => companyConsultantIds(c).includes(user.id))
      : companies.filter(c => (c.assignedTechnicianIds || []).includes(user.id) || viaProjects(c, user.id));

  const countByRole = (role: UserRole) => manageableUsers.filter(u => u.role === role).length;

  // ---------------- Nuovo utente
  const handleOpenAdd = () => {
    setFormName('');
    setFormEmail('');
    setFormRole(allowedRoles.includes('collaboratore') ? 'collaboratore' : allowedRoles[0] || 'collaboratore');
    setFormPhone('');
    setFormEmployee('');
    setFormError(null);
    setIsAddOpen(true);
  };

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const email = formEmail.trim().toLowerCase();
    const name = formName.trim();
    if (!email || !name) {
      setFormError('Inserisci nome ed email.');
      return;
    }
    const uniqueness = assertUserUniqueness({ email }, users);
    if (!uniqueness.ok) {
      setFormError(uniqueness.message || 'Indirizzo email già in uso.');
      return;
    }
    if (!formEmployee) {
      setFormError('Indica se è un dipendente.');
      return;
    }

    setIsCreating(true);
    try {
      const result = await createManagedUser({
        email,
        name,
        role: formRole,
        phone: formPhone.trim() || undefined,
        isEmployee: formEmployee === 'si',
      });
      onAddUser(result.user);
      setIsAddOpen(false);
      if (result.accessLink) {
        setAccessLinkNotices([{ email, link: result.accessLink }]);
      } else {
        showFeedback('success', result.emailSent
          ? `Utente creato: ${email} ha ricevuto l'email per impostare la password.`
          : `Utente creato: ${email}.`);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Creazione dell\'utente non riuscita.');
    } finally {
      setIsCreating(false);
    }
  };

  // ---------------- Modifica
  const handleOpenEdit = (user: AppUser) => {
    setEditingUser(user);
    setEditName(user.name || '');
    setEditPhone(user.phone || '');
    setEditEmployee(user.isEmployee === true ? 'si' : user.isEmployee === false ? 'no' : '');
    setEditRole(user.role);
    setEditStatus(user.status || 'attivo');
    const company = companies.find(c => normalizeVat(c.vatNumber || c.applicant?.vatNumber) === normalizeVat(user.assignedCompanyVat));
    setEditCompanyId(company?.id || '');
  };

  const handleSubmitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const isSelf = editingUser.id === currentUser.id;
    const role = isAdmin && !isSelf ? editRole : editingUser.role;
    // L'azienda di un cliente la cambia solo l'admin (anche nelle regole Firestore).
    const company = isAdmin && role === 'client' ? companies.find(c => c.id === editCompanyId) : undefined;
    onUpdateUser({
      ...editingUser,
      name: editName.trim() || editingUser.name,
      phone: editPhone.trim() || undefined,
      role,
      isEmployee: role === 'client' ? undefined : editEmployee === '' ? editingUser.isEmployee : editEmployee === 'si',
      status: isSelf ? editingUser.status || 'attivo' : editStatus,
      ...(isAdmin ? {
        assignedCompanyVat: role === 'client'
          ? (company ? normalizeVat(company.vatNumber || company.applicant?.vatNumber) : editingUser.assignedCompanyVat)
          : undefined,
        assignedCompanyName: role === 'client' ? (company?.companyName || editingUser.assignedCompanyName) : undefined,
      } : {}),
    });
    setEditingUser(null);
  };

  // ---------------- Link di accesso
  const handleResendLink = async (user: AppUser) => {
    setSendingLinkUserId(user.id);
    try {
      const result = await resendAccessLink(user.id);
      if (result.accessLink) {
        setAccessLinkIntro(undefined);
        setAccessLinkNotices([{ email: user.email, link: result.accessLink }]);
      } else {
        showFeedback('success', `Link per impostare la password inviato a ${user.email}.`);
      }
    } catch (err: any) {
      showFeedback('error', err?.message || 'Invio del link non riuscito.');
    } finally {
      setSendingLinkUserId(null);
    }
  };

  // "Copia link di accesso": il link si crea senza inviare l'email, da inoltrare a mano (es. se l'email non arriva).
  const handleCopyLink = async (user: AppUser) => {
    setCopyingLinkUserId(user.id);
    try {
      const result = await resendAccessLink(user.id, false);
      if (!result.accessLink) throw new Error('Link di accesso non disponibile.');
      setAccessLinkIntro(`Link per impostare la password di ${user.name || user.email}. Nessuna email è stata inviata: inoltralo tu all'utente, solo a lui.`);
      setAccessLinkNotices([{ email: user.email, link: result.accessLink }]);
    } catch (err: any) {
      showFeedback('error', err?.message || 'Creazione del link non riuscita.');
    } finally {
      setCopyingLinkUserId(null);
    }
  };

  // ---------------- Assegnazione aziende ai consulenti (solo admin)
  const isCreatorOf = (company: ManagedCompany, userId: string) => company.ownerId === userId || company.addedByUserId === userId;
  // Tecnico: assegnazione diretta dell'azienda (admin e consulenti), indipendente dai progetti.
  const setTechnicianAssignment = (company: ManagedCompany, technicianId: string, assigned: boolean) => {
    const current = company.assignedTechnicianIds || [];
    if (assigned === current.includes(technicianId)) return;
    const next = assigned ? [...current, technicianId] : current.filter(id => id !== technicianId);
    setCompanyTechnicians(company, next, users)
      .catch(err => showFeedback('error', err?.message && !/permission/i.test(err.message) ? err.message : 'Assegnazione dell\'azienda non riuscita.'));
  };

  const setCompanyAssignment = (company: ManagedCompany, consultantId: string, assigned: boolean) => {
    if (assigningUser?.role === 'collaboratore') {
      setTechnicianAssignment(company, consultantId, assigned);
      return;
    }
    if (!isAdmin || isCreatorOf(company, consultantId)) return; // chi l'ha creata la vede sempre
    const current = company.assignedConsultantIds || [];
    if (assigned === current.includes(consultantId)) return;
    const updated: ManagedCompany = {
      ...company,
      assignedConsultantIds: assigned ? [...current, consultantId] : current.filter(id => id !== consultantId),
      updatedAt: new Date().toISOString(),
    };
    onUpdateCompany(updated);
    // Fasi e progetti dell'azienda seguono i suoi consulenti.
    syncCompanyConsultantsAccess(updated, users)
      .catch(err => console.error('Aggiornamento dei progetti per i consulenti non riuscito', err));
  };

  const assignableCompanies = useMemo(() => {
    const q = assignSearch.toLowerCase().trim();
    return sortedCompanies.filter(c => !q ||
      (c.companyName || '').toLowerCase().includes(q) ||
      (c.vatNumber || '').toLowerCase().includes(q));
  }, [sortedCompanies, assignSearch]);

  const inputClass = 'w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#1E4A9A] focus:ring-1 focus:ring-[#1E4A9A] outline-none';

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Intestazione */}
      <div className="bg-gradient-to-r from-slate-900 via-[#10275A] to-slate-900 rounded-2xl border border-slate-800 p-5 sm:p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[#2F6FD8]/15 text-[#8FB4F0] border border-[#2F6FD8]/30 flex items-center justify-center shrink-0">
            {isAdmin ? <ShieldCheck className="w-6 h-6" /> : <Users className="w-6 h-6" />}
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight">
              {isAdmin ? 'Gestione utenti' : 'Tecnici e clienti'}
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              {isAdmin
                ? 'Crea gli account, assegna i ruoli e le aziende ai tecnici. I nuovi utenti ricevono un link per impostare la propria password.'
                : 'Tecnici e clienti che segui. I nuovi tecnici li crea l\'amministratore; i clienti si invitano dalle aziende (calcoli, progetti, Dati anagrafici).'}
            </p>
          </div>
        </div>
        {allowedRoles.length > 0 && (
          <button
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#2F6FD8] hover:bg-[#265DBA] text-white shadow-md transition cursor-pointer shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Nuovo utente</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className={`px-4 py-2.5 rounded-xl text-xs font-semibold border ${
          feedback.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
          {feedback.message}
        </div>
      )}

      {/* Conteggi per ruolo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(isAdmin ? (['admin', 'consulente', 'collaboratore', 'client'] as UserRole[]) : (['collaboratore', 'client'] as UserRole[])).map(role => (
          <button
            key={role}
            type="button"
            onClick={() => setRoleFilter(roleFilter === role ? 'all' : role)}
            className={`text-left bg-white rounded-xl border shadow-xs p-3.5 transition cursor-pointer ${
              roleFilter === role ? 'border-[#1E4A9A] ring-1 ring-[#1E4A9A]' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-[11px] font-semibold text-slate-500">{ROLE_LABELS[role]}</div>
            <div className="text-lg font-bold text-slate-900">{countByRole(role)}</div>
          </button>
        ))}
      </div>

      {/* Ricerca */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cerca per nome, email o azienda"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#1E4A9A] outline-none"
          />
        </div>
        <select
          value={roleFilter}
          onChange={e => setRoleFilter(e.target.value as 'all' | UserRole)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
          aria-label="Filtra per ruolo"
        >
          <option value="all">Tutti i ruoli</option>
          {(isAdmin ? (['admin', 'consulente', 'collaboratore', 'client'] as UserRole[]) : (['collaboratore', 'client'] as UserRole[])).map(role => (
            <option key={role} value={role}>{ROLE_LABELS[role]}</option>
          ))}
        </select>
      </div>

      {/* Elenco */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-3 px-4">Utente</th>
                <th className="py-3 px-3">Ruolo</th>
                <th className="py-3 px-3">Aziende</th>
                <th className="py-3 px-3">Stato</th>
                <th className="py-3 px-4 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-400">Nessun utente trovato.</td>
                </tr>
              )}
              {filteredUsers.map(user => {
                const isSelf = user.id === currentUser.id;
                const canManage = isAdmin || user.role === 'collaboratore' || user.role === 'client';
                const assigned = user.role === 'collaboratore' ? assignedCompaniesOf(user) : [];
                return (
                  <tr key={user.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">{user.name || user.email}{user.role === 'client' && <ClientAccessMark user={user} />}{isSelf && <span className="text-[10px] text-slate-400">(tu)</span>}</div>
                      <div className="text-xs text-slate-500 font-mono">{user.email}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border ${ROLE_BADGE[user.role]}`}>
                        {ROLE_LABELS[user.role]}
                      </span>
                      {user.role !== 'client' && typeof user.isEmployee === 'boolean' && (
                        <div className="text-[10px] text-slate-500 mt-0.5">{user.isEmployee ? 'Dipendente' : 'Non dipendente'}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      {user.role === 'collaboratore' ? (
                        <button
                          type="button"
                          onClick={() => { setAssigningUser(user); setAssignSearch(''); }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 hover:border-blue-300 font-semibold transition cursor-pointer"
                          title="Assegna le aziende a questo tecnico (le vede anche senza progetti)"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          <span>{assigned.length} {assigned.length === 1 ? 'azienda' : 'aziende'}</span>
                          <Share2 className="w-3 h-3 opacity-60" />
                        </button>
                      ) : user.role === 'consulente' && isAdmin ? (
                        <button
                          type="button"
                          onClick={() => { setAssigningUser(user); setAssignSearch(''); }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 hover:border-blue-300 font-semibold transition cursor-pointer"
                          title="Assegna le aziende a questo consulente"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          <span>{assigned.length} {assigned.length === 1 ? 'azienda' : 'aziende'}</span>
                          <Share2 className="w-3 h-3 opacity-60" />
                        </button>
                      ) : user.role === 'client' ? (
                        <span>{clientCompanies(user).map(c => c.name).join(', ') || '—'}</span>
                      ) : user.role === 'consulente' ? (
                        <span>{assigned.length} {assigned.length === 1 ? 'azienda' : 'aziende'}</span>
                      ) : (
                        <span className="text-slate-400">Tutte</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {user.status === 'sospeso' ? (
                        <span className="text-[11px] font-semibold text-rose-700">Sospeso</span>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-700">Attivo</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        {canManage && !isSelf && (
                          <button
                            type="button"
                            onClick={() => handleResendLink(user)}
                            disabled={sendingLinkUserId === user.id}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#1E4A9A] hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
                            title="Invia di nuovo il link per impostare la password"
                          >
                            {sendingLinkUserId === user.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        {canManage && !isSelf && (
                          <button
                            type="button"
                            onClick={() => handleCopyLink(user)}
                            disabled={copyingLinkUserId === user.id}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#1E4A9A] hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
                            title="Copia link di accesso (senza inviare l'email)"
                            aria-label="Copia link di accesso"
                          >
                            {copyingLinkUserId === user.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(user)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#1E4A9A] hover:bg-slate-100 transition cursor-pointer"
                            title="Modifica"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isAdmin && !isSelf && (
                          <button
                            type="button"
                            onClick={() => { setDeleteError(null); setUserToDelete(user); }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                            title="Elimina"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Nuovo utente */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <form onSubmit={handleSubmitAdd} className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#2F6FD8]" />
                Nuovo utente
              </h3>
              <button type="button" onClick={() => setIsAddOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="space-y-1">
                <label htmlFor="new-user-name" className="text-xs font-semibold text-slate-700">Nome e cognome</label>
                <input id="new-user-name" className={inputClass} value={formName} onChange={e => setFormName(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-email" className="text-xs font-semibold text-slate-700">Email</label>
                <input id="new-user-email" type="email" className={inputClass} value={formEmail} onChange={e => setFormEmail(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-role" className="text-xs font-semibold text-slate-700">Ruolo</label>
                <select id="new-user-role" className={inputClass} value={formRole} onChange={e => setFormRole(e.target.value as UserRole)}>
                  {allowedRoles.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-phone" className="text-xs font-semibold text-slate-700">Telefono <span className="font-normal text-slate-400">(facoltativo)</span></label>
                <input id="new-user-phone" type="tel" className={inputClass} value={formPhone} onChange={e => setFormPhone(e.target.value)} />
              </div>
              <EmployeeChoice name="new-user-employee" value={formEmployee} onChange={setFormEmployee} />
              <p className="text-xs text-slate-500">
                L'utente riceverà un'email con il link per impostare la propria password. I clienti si invitano
                dall'azienda: calcoli di Dimensione e Rating MCC, progetti o Dati anagrafici.
              </p>
              {formError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">{formError}</div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setIsAddOpen(false)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Annulla</button>
              <button type="submit" disabled={isCreating} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#1E4A9A] hover:bg-[#10275A] text-white disabled:opacity-60 cursor-pointer">
                {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Crea utente</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modifica */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <form onSubmit={handleSubmitEdit} className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#2F6FD8]" />
                Modifica utente
              </h3>
              <button type="button" onClick={() => setEditingUser(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="text-xs text-slate-500 font-mono">{editingUser.email}</div>
              <div className="space-y-1">
                <label htmlFor="edit-user-name" className="text-xs font-semibold text-slate-700">Nome e cognome</label>
                <input id="edit-user-name" className={inputClass} value={editName} onChange={e => setEditName(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label htmlFor="edit-user-phone" className="text-xs font-semibold text-slate-700">Telefono</label>
                <input id="edit-user-phone" className={inputClass} value={editPhone} onChange={e => setEditPhone(e.target.value)} placeholder="Riportato nei contratti di cui è commerciale" />
              </div>
              {(isAdmin ? editRole : editingUser.role) !== 'client' && (isAdmin || editingUser.id !== currentUser.id) && (
                <EmployeeChoice name="edit-user-employee" value={editEmployee} onChange={setEditEmployee} />
              )}
              {isAdmin && editingUser.id !== currentUser.id && (
                <div className="space-y-1">
                  <label htmlFor="edit-user-role" className="text-xs font-semibold text-slate-700">Ruolo</label>
                  <select id="edit-user-role" className={inputClass} value={editRole} onChange={e => setEditRole(e.target.value as UserRole)}>
                    {(['admin', 'consulente', 'collaboratore', 'client'] as UserRole[]).map(role => (
                      <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                    ))}
                  </select>
                </div>
              )}
              {isAdmin && editRole === 'client' && (
                <div className="space-y-1">
                  <label htmlFor="edit-user-company" className="text-xs font-semibold text-slate-700">Azienda del cliente</label>
                  <select id="edit-user-company" className={inputClass} value={editCompanyId} onChange={e => setEditCompanyId(e.target.value)}>
                    <option value="">Nessuna</option>
                    {sortedCompanies.map(c => <option key={c.id} value={c.id}>{c.companyName}</option>)}
                  </select>
                </div>
              )}
              {editingUser.id !== currentUser.id && (
                <div className="space-y-1">
                  <label htmlFor="edit-user-status" className="text-xs font-semibold text-slate-700">Stato</label>
                  <select id="edit-user-status" className={inputClass} value={editStatus} onChange={e => setEditStatus(e.target.value as 'attivo' | 'sospeso')}>
                    <option value="attivo">Attivo</option>
                    <option value="sospeso">Sospeso (non può accedere)</option>
                  </select>
                </div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Annulla</button>
              <button type="submit" className="px-4 py-2 rounded-lg text-xs font-bold bg-[#1E4A9A] hover:bg-[#10275A] text-white cursor-pointer">Salva</button>
            </div>
          </form>
        </div>
      )}

      {/* Assegnazione aziende */}
      {assigningUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Aziende assegnate</h3>
                <p className="text-xs text-slate-500">{assigningUser.role === 'collaboratore'
                  ? `${assigningUser.name} vede le aziende selezionate anche senza progetti; dei progetti vede solo le fasi a cui è assegnato.`
                  : `${assigningUser.name} vede le aziende selezionate e i loro progetti, oltre a quelle che ha creato.`}</p>
              </div>
              <button type="button" onClick={() => setAssigningUser(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Chiudi">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row gap-2 shrink-0">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cerca azienda o P.IVA"
                  value={assignSearch}
                  onChange={e => setAssignSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 outline-none focus:border-[#1E4A9A]"
                />
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => assignableCompanies.forEach(c => setCompanyAssignment(c, assigningUser.id, true))} className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 cursor-pointer">Tutte</button>
                <button type="button" onClick={() => assignableCompanies.forEach(c => setCompanyAssignment(c, assigningUser.id, false))} className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 cursor-pointer">Nessuna</button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {assignableCompanies.length === 0 && (
                <div className="py-10 text-center text-sm text-slate-400">Nessuna azienda.</div>
              )}
              {assignableCompanies.map(company => {
                const forTechnician = assigningUser.role === 'collaboratore';
                const isCreator = !forTechnician && isCreatorOf(company, assigningUser.id);
                const isAssigned = forTechnician
                  ? (company.assignedTechnicianIds || []).includes(assigningUser.id)
                  : isCreator || (company.assignedConsultantIds || []).includes(assigningUser.id);
                const fromProjects = forTechnician && viaProjects(company, assigningUser.id);
                return (
                  <label key={company.id} className={`flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50 ${isCreator ? 'cursor-default' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      checked={isAssigned}
                      disabled={isCreator}
                      onChange={e => setCompanyAssignment(company, assigningUser.id, e.target.checked)}
                      className="w-4 h-4 accent-[#1E4A9A]"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{company.companyName}</div>
                      <div className="text-xs text-slate-500 font-mono">{company.vatNumber}{isCreator ? ' · creata da lui' : ''}{fromProjects ? ' · la vede già da un progetto' : ''}</div>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end shrink-0">
              <button type="button" onClick={() => setAssigningUser(null)} className="px-4 py-2 rounded-lg text-xs font-bold bg-[#1E4A9A] hover:bg-[#10275A] text-white cursor-pointer">Fatto</button>
            </div>
          </div>
        </div>
      )}

      {/* Eliminazione */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden">
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-sm">Eliminare l'utente?</h3>
              </div>
              <p className="text-sm text-slate-600">
                L'account di <strong>{userToDelete.name || userToDelete.email}</strong> verrà eliminato definitivamente
                e non potrà più accedere. Per bloccare l'accesso in modo reversibile, usa invece lo stato "Sospeso".
              </p>
              {deleteError && (
                <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{deleteError}</p>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
              <button type="button" disabled={isDeleting} onClick={() => setUserToDelete(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50">Annulla</button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-60"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Elimina
              </button>
            </div>
          </div>
        </div>
      )}

      <AccessLinkModal notices={accessLinkNotices} intro={accessLinkIntro} onClose={() => setAccessLinkNotices([])} />
    </div>
  );
};

// Dipendente sì/no (solo personale): va sempre scelto esplicitamente, nessun valore predefinito.
const EmployeeChoice: React.FC<{ name: string; value: '' | 'si' | 'no'; onChange: (v: 'si' | 'no') => void }> = ({ name, value, onChange }) => (
  <fieldset className="space-y-1">
    <legend className="text-xs font-semibold text-slate-700">Dipendente</legend>
    <div className="flex gap-4 text-xs text-slate-700">
      {(['si', 'no'] as const).map(v => (
        <label key={v} className="inline-flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="accent-[#1E4A9A]" />
          {v === 'si' ? 'Sì' : 'No'}
        </label>
      ))}
    </div>
  </fieldset>
);
