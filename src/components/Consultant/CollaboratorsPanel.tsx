import React, { useState, useMemo } from 'react';
import { 
  Users, 
  UserPlus, 
  Trash2, 
  Edit3, 
  Key,
  Lock,
  Copy,
  Check,
  RotateCw,
  AlertTriangle, 
  Sparkles, 
  Search, 
  Building2, 
  Mail, 
  User, 
  X,
  UserCheck,
  UserMinus,
  ShieldAlert,
  ShieldCheck,
  Share2,
  CheckCircle2,
  Plus,
  FolderKanban,
  FileCheck,
  Layers,
  FileText,
  Coins,
  Send,
  Loader2
} from 'lucide-react';
import { AppUser, ManagedCompany, CompanyDocumentChecklist, CollaboratorPermissions, CreditOperationType } from '../../types';
import { generateSecurePassword } from '../../data/initialUsers';
import { provisionManagedAccount } from '../../firebase';
import {
  getCollaboratorPermissions,
  DEFAULT_COLLABORATOR_PERMISSIONS,
  COLLABORATOR_PERMISSION_ITEMS,
  isCompanyAccessibleToUser,
  assertUserUniqueness
} from '../../utils/accessControl';
import { checkCreditAvailability, useCreditCosts } from '../../utils/creditsManager';
import { sendCredentialsEmail } from '../../utils/emailService';

interface CollaboratorsPanelProps {
  currentUser: AppUser;
  users: AppUser[];
  companies: ManagedCompany[];
  onAddCollaborator: (user: AppUser) => void;
  onUpdateCollaborator: (user: AppUser) => void;
  onDeleteCollaborator: (userId: string) => void;
  onUpdateCompany?: (company: ManagedCompany) => void;
  onOpenCreditsHistory?: () => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
}

export const CollaboratorsPanel: React.FC<CollaboratorsPanelProps> = ({
  currentUser,
  users,
  companies,
  onAddCollaborator,
  onUpdateCollaborator,
  onDeleteCollaborator,
  onUpdateCompany,
  onOpenCreditsHistory,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const { getCost } = useCreditCosts();
  const nominaCost = getCost('nomina_collaboratore');
  
  // Modal Add
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState(() => generateSecurePassword(10));
  const [formPermissions, setFormPermissions] = useState<CollaboratorPermissions>(DEFAULT_COLLABORATOR_PERMISSIONS);
  const [formSendEmail, setFormSendEmail] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Email dispatch status
  const [sendingEmailCollabId, setSendingEmailCollabId] = useState<string | null>(null);
  const [emailFeedback, setEmailFeedback] = useState<{ collabId: string; success: boolean; message: string } | null>(null);

  // Edit Modal
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPermissions, setEditPermissions] = useState<CollaboratorPermissions>(DEFAULT_COLLABORATOR_PERMISSIONS);

  // Dedicated Permissions Modal
  const [managingPermissionsCollab, setManagingPermissionsCollab] = useState<AppUser | null>(null);
  const [directPermissions, setDirectPermissions] = useState<CollaboratorPermissions>(DEFAULT_COLLABORATOR_PERMISSIONS);

  // Delete User Confirmation
  const [userToDelete, setUserToDelete] = useState<AppUser | null>(null);

  // Assign Companies Modal State
  const [assigningCollab, setAssigningCollab] = useState<AppUser | null>(null);
  const [assignSearch, setAssignSearch] = useState('');

  // Assign Document Checklists Modal State
  const [assigningChecklistsCollab, setAssigningChecklistsCollab] = useState<AppUser | null>(null);
  const [checklistSearch, setChecklistSearch] = useState('');

  const [copiedEmailId, setCopiedEmailId] = useState<string | null>(null);

  // List of collaborators belonging to this consultant or admin
  const myCollaborators = users.filter(u => 
    u.role === 'collaboratore' && (
      currentUser.role === 'admin' ||
      u.parentConsultantId === currentUser.id || 
      u.createdByUserId === currentUser.id
    )
  );

  // Companies belonging to consultant portfolio (direct, sample, or team) that can be managed and assigned
  const consultantCompanies = useMemo(() => {
    return currentUser.role === 'admin'
      ? companies
      : companies.filter(c => isCompanyAccessibleToUser(c, currentUser, users));
  }, [companies, currentUser, users]);

  // Toggle company access for the selected collaborator
  const handleToggleCompanyForCollab = (company: ManagedCompany, collabId: string) => {
    if (!onUpdateCompany) return;
    const currentShared = company.sharedWithCollaboratorIds || [];
    const isShared = currentShared.includes(collabId);

    const updatedSharedIds = isShared
      ? currentShared.filter(id => id !== collabId)
      : [...currentShared, collabId];

    let updatedChecklists = company.documentChecklists || [];
    if (isShared) {
      // Revoking access from collaborator: unassign from all checklists of this company
      updatedChecklists = updatedChecklists.map(chk => ({
        ...chk,
        assignedCollaboratorIds: (chk.assignedCollaboratorIds || []).filter(id => id !== collabId),
      }));
    }

    const updatedCompany: ManagedCompany = {
      ...company,
      sharedWithCollaboratorIds: updatedSharedIds,
      documentChecklists: updatedChecklists,
      updatedAt: new Date().toISOString(),
    };

    onUpdateCompany(updatedCompany);
  };

  // Grant all consultant companies to selected collaborator
  const handleGrantAllCompaniesToCollab = (collabId: string) => {
    if (!onUpdateCompany) return;
    consultantCompanies.forEach(c => {
      const currentShared = c.sharedWithCollaboratorIds || [];
      if (!currentShared.includes(collabId)) {
        onUpdateCompany({
          ...c,
          sharedWithCollaboratorIds: [...currentShared, collabId],
          updatedAt: new Date().toISOString(),
        });
      }
    });
  };

  // Revoke all consultant companies from selected collaborator
  const handleRevokeAllCompaniesFromCollab = (collabId: string) => {
    if (!onUpdateCompany) return;
    consultantCompanies.forEach(c => {
      const currentShared = c.sharedWithCollaboratorIds || [];
      if (currentShared.includes(collabId)) {
        onUpdateCompany({
          ...c,
          sharedWithCollaboratorIds: currentShared.filter(id => id !== collabId),
          documentChecklists: (c.documentChecklists || []).map(chk => ({
            ...chk,
            assignedCollaboratorIds: (chk.assignedCollaboratorIds || []).filter(id => id !== collabId),
          })),
          updatedAt: new Date().toISOString(),
        });
      }
    });
  };

  // All checklists belonging to consultantCompanies
  const allConsultantChecklists = useMemo(() => {
    const list: { checklist: CompanyDocumentChecklist; company: ManagedCompany }[] = [];
    consultantCompanies.forEach(comp => {
      (comp.documentChecklists || []).forEach(chk => {
        list.push({ checklist: chk, company: comp });
      });
    });
    return list;
  }, [consultantCompanies]);

  // Toggle checklist assignment for collaborator
  const handleToggleChecklistForCollab = (targetCompany: ManagedCompany, checklistId: string, collab: AppUser) => {
    const currentAssigned = collab.assignedChecklistIds || [];
    const isAssigned = currentAssigned.includes(checklistId);

    // 1. Update user
    const updatedUser: AppUser = {
      ...collab,
      assignedChecklistIds: isAssigned
        ? currentAssigned.filter(id => id !== checklistId)
        : [...currentAssigned, checklistId],
    };
    onUpdateCollaborator(updatedUser);
    setAssigningChecklistsCollab(updatedUser);

    // 2. Update company document checklists and shared access
    if (onUpdateCompany) {
      const updatedChecklists = (targetCompany.documentChecklists || []).map(chk => {
        if (chk.id === checklistId) {
          const collabIds = chk.assignedCollaboratorIds || [];
          const isCollabInChk = collabIds.includes(collab.id);
          const updatedCollabIds = isCollabInChk
            ? collabIds.filter(id => id !== collab.id)
            : [...collabIds, collab.id];
          return {
            ...chk,
            assignedCollaboratorIds: updatedCollabIds,
            updatedAt: new Date().toISOString(),
          };
        }
        return chk;
      });

      let updatedShared = targetCompany.sharedWithCollaboratorIds || [];
      if (!isAssigned && !updatedShared.includes(collab.id)) {
        updatedShared = [...updatedShared, collab.id];
      }

      onUpdateCompany({
        ...targetCompany,
        documentChecklists: updatedChecklists,
        sharedWithCollaboratorIds: updatedShared,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  // Grant all consultant checklists to selected collaborator
  const handleGrantAllChecklistsToCollab = (collab: AppUser) => {
    const allChkIds = allConsultantChecklists.map(item => item.checklist.id);
    const updatedUser: AppUser = {
      ...collab,
      assignedChecklistIds: Array.from(new Set([...(collab.assignedChecklistIds || []), ...allChkIds])),
    };
    onUpdateCollaborator(updatedUser);
    setAssigningChecklistsCollab(updatedUser);

    if (onUpdateCompany) {
      consultantCompanies.forEach(comp => {
        let hasChanges = false;
        const updatedChecklists = (comp.documentChecklists || []).map(chk => {
          const collabIds = chk.assignedCollaboratorIds || [];
          if (!collabIds.includes(collab.id)) {
            hasChanges = true;
            return {
              ...chk,
              assignedCollaboratorIds: [...collabIds, collab.id],
              updatedAt: new Date().toISOString(),
            };
          }
          return chk;
        });

        const currentShared = comp.sharedWithCollaboratorIds || [];
        const updatedShared = currentShared.includes(collab.id) ? currentShared : [...currentShared, collab.id];

        if (hasChanges || updatedShared.length !== currentShared.length) {
          onUpdateCompany({
            ...comp,
            documentChecklists: updatedChecklists,
            sharedWithCollaboratorIds: updatedShared,
            updatedAt: new Date().toISOString(),
          });
        }
      });
    }
  };

  // Revoke all consultant checklists from selected collaborator
  const handleRevokeAllChecklistsFromCollab = (collab: AppUser) => {
    const consultantChkIds = new Set(allConsultantChecklists.map(item => item.checklist.id));
    const updatedUser: AppUser = {
      ...collab,
      assignedChecklistIds: (collab.assignedChecklistIds || []).filter(id => !consultantChkIds.has(id)),
    };
    onUpdateCollaborator(updatedUser);
    setAssigningChecklistsCollab(updatedUser);

    if (onUpdateCompany) {
      consultantCompanies.forEach(comp => {
        let hasChanges = false;
        const updatedChecklists = (comp.documentChecklists || []).map(chk => {
          const collabIds = chk.assignedCollaboratorIds || [];
          if (collabIds.includes(collab.id)) {
            hasChanges = true;
            return {
              ...chk,
              assignedCollaboratorIds: collabIds.filter(id => id !== collab.id),
              updatedAt: new Date().toISOString(),
            };
          }
          return chk;
        });

        if (hasChanges) {
          onUpdateCompany({
            ...comp,
            documentChecklists: updatedChecklists,
            updatedAt: new Date().toISOString(),
          });
        }
      });
    }
  };

  const copyEmailToClipboard = (userId: string, emailText: string) => {
    navigator.clipboard.writeText(emailText.trim());
    setCopiedEmailId(userId);
    setTimeout(() => setCopiedEmailId(null), 2000);
  };

  const handleOpenAddModal = () => {
    // Check if consultant has enough credits (8 credits) for nominating a collaborator
    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nomina_collaboratore');
      if (!hasCredits) return;
    } else if (onPerformCreditOperation) {
      const check = checkCreditAvailability('nomina_collaboratore', currentUser, users);
      if (!check.canProceed) {
        // Trigger InsufficientCreditsModal
        onPerformCreditOperation('nomina_collaboratore');
        return;
      }
    }

    setFormName('');
    setFormEmail('');
    setFormPassword(generateSecurePassword(10));
    setFormPermissions({ ...DEFAULT_COLLABORATOR_PERMISSIONS });
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanEmail = formEmail.trim().toLowerCase();
    const cleanName = formName.trim();

    if (!cleanEmail || !cleanName) {
      setFormError('Compila tutti i campi obbligatori.');
      return;
    }

    const uniqueness = assertUserUniqueness({
      email: cleanEmail,
      role: 'collaboratore',
      parentConsultantId: currentUser.id,
      createdByUserId: currentUser.id,
    }, users);

    if (!uniqueness.ok) {
      setFormError(uniqueness.rule === 'B'
        ? 'Hai già inserito un collaboratore con questo indirizzo e-mail nel tuo team.'
        : (uniqueness.message || 'Esiste già un profilo per questo indirizzo e-mail.'));
      return;
    }

    // Check credits availability before proceeding
    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nomina_collaboratore');
      if (!hasCredits) return;
    }

    // Deduct credits for nominating a collaborator (8 credits)
    let creditsDeducted = false;
    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('nomina_collaboratore', {
        notes: `Nomina nuovo collaboratore: ${cleanName} (${cleanEmail})`
      });
      if (!allowed) {
        return;
      }
      creditsDeducted = true;
    }

    const newCollaborator: AppUser = {
      id: `user_collab_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      email: cleanEmail,
      name: cleanName,
      role: 'collaboratore',
      password: formPassword,
      initialPassword: formPassword,
      mustChangePassword: true,
      credentialsSentAt: formSendEmail ? new Date().toISOString() : undefined,
      lastCredentialsEmailStatus: formSendEmail ? 'simulated' : undefined,
      parentConsultantId: currentUser.id,
      parentConsultantName: currentUser.name,
      createdByUserId: currentUser.id,
      createdAt: new Date().toISOString(),
      permissions: formPermissions,
    };

    try {
      // Provisiona un vero account Firebase Auth (stesso id come uid) PRIMA di creare il
      // collaboratore: senza questo, solo il browser di chi lo ha appena creato riesce ad
      // "accedere" (tramite il fallback di corrispondenza locale in LoginPage.tsx) — da qualsiasi
      // altro dispositivo, incluso quello del collaboratore stesso, il login fallisce sempre con
      // "Nessun account trovato" perché non esiste alcun account Firebase Auth reale con cui
      // autenticarsi. Se il provisioning fallisce, non si crea affatto il collaboratore (evita un
      // account "fantasma" che nessuno potrà mai usare).
      const provisioning = await provisionManagedAccount({
        uid: newCollaborator.id,
        email: cleanEmail,
        password: formPassword,
        name: cleanName,
        role: 'collaboratore',
      });
      if (!provisioning.success) {
        if (creditsDeducted && onRefundCreditOperation) {
          onRefundCreditOperation(
            'nomina_collaboratore',
            'Ripristino crediti: creazione account di accesso non riuscita',
            { operation: 'nomina_collaboratore' }
          );
        }
        setFormError(provisioning.error || 'Impossibile creare l\'account di accesso per il collaboratore. I crediti sono stati ripristinati.');
        return;
      }

      onAddCollaborator(newCollaborator);
      setIsAddModalOpen(false);

      // Trigger automatic credentials dispatch from noreply@agevoly.it
      if (formSendEmail) {
        sendCredentialsEmail({
          recipientEmail: cleanEmail,
          recipientName: cleanName,
          recipientRole: 'collaboratore',
          temporaryPassword: formPassword,
          consultantName: currentUser.name,
        }).then((mailRes) => {
          if (mailRes.success) {
            onUpdateCollaborator({
              ...newCollaborator,
              credentialsSentAt: mailRes.sentAt || new Date().toISOString(),
              lastCredentialsEmailStatus: mailRes.isSimulated ? 'simulated' : 'sent',
            });
          }
        }).catch((mailErr) => {
          console.error('[CollaboratorsPanel] Errore invio mail credenziali:', mailErr);
        });
      }
    } catch (saveCollabErr) {
      console.error('Error saving collaborator:', saveCollabErr);
      if (creditsDeducted && onRefundCreditOperation) {
        onRefundCreditOperation(
          'nomina_collaboratore',
          'Ripristino crediti: errore durante il salvataggio del nuovo collaboratore',
          { operation: 'nomina_collaboratore' }
        );
      }
      setFormError('Si è verificato un errore durante il salvataggio del collaboratore. I crediti sono stati ripristinati.');
    }
  };

  // Re-send credentials email from noreply@agevoly.it
  const handleSendCredentialsEmail = async (collab: AppUser) => {
    setSendingEmailCollabId(collab.id);
    setEmailFeedback(null);
    try {
      const res = await sendCredentialsEmail({
        recipientEmail: collab.email,
        recipientName: collab.name,
        recipientRole: 'collaboratore',
        temporaryPassword: collab.initialPassword || collab.password,
        consultantName: currentUser.name,
      });

      if (res.success) {
        const updated: AppUser = {
          ...collab,
          credentialsSentAt: res.sentAt || new Date().toISOString(),
          lastCredentialsEmailStatus: res.isSimulated ? 'simulated' : 'sent',
        };
        onUpdateCollaborator(updated);
        setEmailFeedback({
          collabId: collab.id,
          success: true,
          message: res.isSimulated
            ? `Credenziali inviate (test / noreply@agevoly.it) a ${collab.email}`
            : `Credenziali inviate con successo da noreply@agevoly.it a ${collab.email}`
        });
      } else {
        setEmailFeedback({
          collabId: collab.id,
          success: false,
          message: res.error || 'Errore durante l\'invio delle credenziali'
        });
      }
    } catch (err: any) {
      setEmailFeedback({
        collabId: collab.id,
        success: false,
        message: err.message || 'Errore di connessione con il servizio di posta'
      });
    } finally {
      setSendingEmailCollabId(null);
      setTimeout(() => {
        setEmailFeedback(null);
      }, 4500);
    }
  };

  const handleOpenEdit = (collab: AppUser) => {
    setEditingUser(collab);
    setEditName(collab.name);
    setEditEmail(collab.email);
    setEditPermissions(getCollaboratorPermissions(collab));
  };

  const handleSubmitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    const cleanEmail = editEmail.trim().toLowerCase();
    const cleanName = editName.trim();

    if (!cleanEmail || !cleanName) {
      return;
    }

    const updated: AppUser = {
      ...editingUser,
      name: cleanName,
      email: cleanEmail,
      permissions: editPermissions,
    };

    onUpdateCollaborator(updated);
    setEditingUser(null);
  };

  const handleOpenPermissionsModal = (collab: AppUser) => {
    setManagingPermissionsCollab(collab);
    setDirectPermissions(getCollaboratorPermissions(collab));
  };

  const handleSaveDirectPermissions = () => {
    if (!managingPermissionsCollab) return;
    const updated: AppUser = {
      ...managingPermissionsCollab,
      permissions: directPermissions,
    };
    onUpdateCollaborator(updated);
    setManagingPermissionsCollab(null);
  };

  // Oltre a rigenerare la password nel documento Firestore, riallinea (o crea, se mai
  // provisionato) l'account Firebase Auth reale con la nuova password: è anche il modo per
  // "riparare" un collaboratore rimasto bloccato su "Nessun account trovato" perché creato prima
  // che questo provisioning esistesse — rigenerare la password qui gli dà finalmente un account
  // Firebase Auth funzionante, senza bisogno di ricrearlo da zero.
  const handleResetPassword = async (collab: AppUser) => {
    const newPwd = generateSecurePassword(10);
    setEmailFeedback(null);
    const provisioning = await provisionManagedAccount({
      uid: collab.id,
      email: collab.email,
      password: newPwd,
      name: collab.name,
      role: collab.role
    });
    if (!provisioning.success) {
      setEmailFeedback({
        collabId: collab.id,
        success: false,
        message: provisioning.error || 'Errore durante la rigenerazione dell\'account di accesso.'
      });
      return;
    }
    const updated: AppUser = {
      ...collab,
      password: newPwd,
      initialPassword: newPwd,
      mustChangePassword: true,
    };
    onUpdateCollaborator(updated);
  };

  // Filtered Collaborators
  const filteredCollaborators = myCollaborators.filter(collab => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      return collab.name.toLowerCase().includes(q) || collab.email.toLowerCase().includes(q);
    }
    return true;
  });

  // Calculate companies of the team
  const myDirectCompanies = companies.filter(c => c.ownerId === currentUser.id || c.ownerEmail === currentUser.email);
  const collabCompanies = companies.filter(c => 
    myCollaborators.some(collab => collab.id === c.ownerId || collab.email === c.ownerEmail)
  );

  const renderPermissionsEditor = (
    currentPerms: CollaboratorPermissions,
    onPermsChange: (updated: CollaboratorPermissions) => void
  ) => {
    const handleToggle = (key: keyof CollaboratorPermissions) => {
      onPermsChange({
        ...currentPerms,
        [key]: !currentPerms[key],
      });
    };

    const handleGrantAll = () => {
      const allTrue = Object.keys(DEFAULT_COLLABORATOR_PERMISSIONS).reduce((acc, key) => {
        acc[key as keyof CollaboratorPermissions] = true;
        return acc;
      }, {} as CollaboratorPermissions);
      onPermsChange(allTrue);
    };

    const handleRevokeAll = () => {
      const allFalse = Object.keys(DEFAULT_COLLABORATOR_PERMISSIONS).reduce((acc, key) => {
        acc[key as keyof CollaboratorPermissions] = false;
        return acc;
      }, {} as CollaboratorPermissions);
      onPermsChange(allFalse);
    };

    const activeCount = Object.values(currentPerms).filter(Boolean).length;

    return (
      <div className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <div>
              <div className="text-xs font-bold text-slate-900">
                Autorizzazioni Operative ({activeCount}/{COLLABORATOR_PERMISSION_ITEMS.length} attive)
              </div>
              <div className="text-[11px] text-slate-500">
                Concedi o nega singole autorizzazioni a questo collaboratore
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={handleGrantAll}
              className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer"
            >
              Concedi Tutti
            </button>
            <button
              type="button"
              onClick={handleRevokeAll}
              className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition cursor-pointer"
            >
              Nega Tutti
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {COLLABORATOR_PERMISSION_ITEMS.map((item) => {
            const isEnabled = !!currentPerms[item.key];
            return (
              <div
                key={item.key}
                onClick={() => handleToggle(item.key)}
                className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                  isEnabled
                    ? 'bg-emerald-50/30 border-emerald-200/80 hover:bg-emerald-50/60'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex-1 pr-2 flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-800">
                    {item.title}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-600">
                    {item.category}
                  </span>
                </div>

                <div className="shrink-0">
                  <div
                    id={`perm-toggle-${item.key}`}
                    className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out ${
                      isEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                        isEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-2xl border border-slate-800 p-5 sm:p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                I Tuoi Collaboratori • Gestione Team
              </h2>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                currentUser.role === 'admin'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              }`}>
                {currentUser.role === 'admin' ? `Team Amministratore (${currentUser.name})` : `Team di ${currentUser.name}`}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              {currentUser.role === 'admin'
                ? 'Nomina e gestisci i tuoi collaboratori diretti. Potrai assegnare loro l\'accesso alle aziende del sistema, condividere pratiche e monitorare in tempo reale il lavoro svolto.'
                : 'Crea account per i tuoi collaboratori di studio. Ciascun collaboratore gestirà il proprio elenco di aziende, e come consulente potrai visualizzare e gestire in qualsiasi momento anche tutte le pratiche caricate dal tuo team.'}
            </p>
          </div>
        </div>

        <button
          onClick={handleOpenAddModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30 transition active:scale-98 cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>
            Nomina Collaboratore {currentUser.role === 'admin' ? '' : (nominaCost === 0 ? '(Gratuito)' : `(${nominaCost} credit${nominaCost === 1 ? 'o' : 'i'})`)}
          </span>
        </button>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 font-bold">
            <Users className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Collaboratori Attivi</div>
            <div className="text-lg font-bold text-emerald-700">{myCollaborators.length}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 font-bold">
            <Building2 className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Tue Aziende Dirette</div>
            <div className="text-lg font-bold text-blue-700">{myDirectCompanies.length}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0 font-bold">
            <Building2 className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Aziende del Tuo Team</div>
            <div className="text-lg font-bold text-indigo-700">{myDirectCompanies.length + collabCompanies.length}</div>
          </div>
        </div>

        {/* Studio Credits Wallet & Consumption Log Trigger */}
        <div className="bg-gradient-to-br from-amber-500/10 to-amber-600/5 rounded-xl border border-amber-300 shadow-xs p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 font-bold border border-amber-300">
                <Coins className="w-5 h-5 text-amber-700" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-amber-900 uppercase tracking-wide">
                  {currentUser.role === 'admin' ? 'Crediti Admin' : 'Portafoglio Studio'}
                </div>
                <div className="text-base font-extrabold text-amber-950 font-mono flex items-center gap-1">
                  <span>{currentUser.role === 'admin' ? 'Illimitati' : `${currentUser.credits ?? 1000}`}</span>
                  {currentUser.role !== 'admin' && <span className="text-[11px] font-sans font-normal text-amber-800">crediti</span>}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenCreditsHistory}
            className="w-full text-center py-1 px-2 text-[11px] font-bold text-amber-900 hover:text-amber-950 bg-amber-200/60 hover:bg-amber-200 rounded-lg border border-amber-300/80 transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            <span>Registro Consumi Team</span>
            <span className="text-xs">→</span>
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3 flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cerca collaboratore per nome o e-mail..."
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
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {emailFeedback && (
          <div className={`p-3 text-xs flex items-center justify-between border-b ${
            emailFeedback.success 
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-medium' 
              : 'bg-rose-50 border-rose-200 text-rose-900 font-medium'
          }`}>
            <div className="flex items-center gap-2">
              {emailFeedback.success ? (
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{emailFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setEmailFeedback(null)}
              className="text-slate-400 hover:text-slate-700 p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Collaboratore</th>
                <th className="py-3 px-3">E-mail (Username)</th>
                <th className="py-3 px-3">
                  <div className="flex items-center gap-1">
                    <Key className="w-3.5 h-3.5 text-slate-400" />
                    <span>Password di Accesso</span>
                  </div>
                </th>
                <th className="py-3 px-3 text-center">Aziende in Carico</th>
                <th className="py-3 px-3 text-center">Fascicoli Documentali</th>
                <th className="py-3 px-3 text-center">Autorizzazioni</th>
                <th className="py-3 px-4 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredCollaborators.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    {myCollaborators.length === 0 
                      ? 'Nessun collaboratore aggiunto. Clicca su "Aggiungi Collaboratore" per ampliare il tuo team.'
                      : 'Nessun collaboratore corrisponde ai criteri di ricerca.'}
                  </td>
                </tr>
              ) : (
                filteredCollaborators.map(collab => {
                  const sharedCount = consultantCompanies.filter(c => Array.isArray(c.sharedWithCollaboratorIds) && c.sharedWithCollaboratorIds.includes(collab.id)).length;
                  const createdOnlyCount = consultantCompanies.filter(c => 
                    (c.ownerId === collab.id || c.ownerEmail === collab.email) && 
                    !(Array.isArray(c.sharedWithCollaboratorIds) && c.sharedWithCollaboratorIds.includes(collab.id))
                  ).length;
                  const totalAccessible = sharedCount + createdOnlyCount;

                  return (
                    <tr key={collab.id} className="hover:bg-slate-50/60 transition">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center justify-center font-bold text-xs shrink-0">
                            {collab.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900">{collab.name}</div>
                            <div className="text-[10px] text-slate-400">
                              Aggiunto il {new Date(collab.createdAt).toLocaleDateString('it-IT')}
                            </div>
                            {collab.credentialsSentAt ? (
                              <div className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1 mt-0.5" title={`Credenziali spedite da noreply@agevoly.it il ${new Date(collab.credentialsSentAt).toLocaleString('it-IT')}`}>
                                <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>Mail inviata (noreply@agevoly.it)</span>
                              </div>
                            ) : collab.mustChangePassword ? (
                              <div className="text-[10px] text-amber-600 font-semibold flex items-center gap-1 mt-0.5">
                                <span>Password provvisoria</span>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <span className="flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                            <Mail className="w-3.5 h-3.5 text-slate-400" />
                            <span className="font-semibold text-slate-800">{collab.email}</span>
                            <button
                              type="button"
                              onClick={() => copyEmailToClipboard(collab.id, collab.email)}
                              className="text-slate-400 hover:text-emerald-600 p-0.5 cursor-pointer ml-0.5"
                              title="Copia e-mail / username"
                            >
                              {copiedEmailId === collab.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600">
                          <Lock className="w-3.5 h-3.5" />
                          <span className="text-xs font-semibold">Protetta (hash)</span>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setAssigningCollab(collab);
                            setAssignSearch('');
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 transition cursor-pointer font-bold text-xs"
                          title="Gestisci aziende assegnate e create da questo collaboratore"
                        >
                          <Building2 className="w-3.5 h-3.5 text-slate-500" />
                          <span>{totalAccessible} aziende</span>
                          {sharedCount > 0 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-indigo-100 text-indigo-700 font-bold">
                              {sharedCount} condivise
                            </span>
                          )}
                        </button>
                      </td>

                      <td className="py-3 px-3 text-center">
                        {(() => {
                          const assignedChecklists = allConsultantChecklists.filter(
                            item => (item.checklist.assignedCollaboratorIds || []).includes(collab.id) ||
                                    (collab.assignedChecklistIds || []).includes(item.checklist.id)
                          );
                          const count = assignedChecklists.length;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                setAssigningChecklistsCollab(collab);
                                setChecklistSearch('');
                              }}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition cursor-pointer font-bold text-xs ${
                                count > 0
                                  ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                  : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200'
                              }`}
                              title="Gestisci fascicoli documentali assegnati a questo collaboratore"
                            >
                              <FolderKanban className="w-3.5 h-3.5 text-amber-600" />
                              <span>{count} {count === 1 ? 'fascicolo' : 'fascicoli'}</span>
                            </button>
                          );
                        })()}
                      </td>

                      <td className="py-3 px-3 text-center">
                        {(() => {
                          const perms = getCollaboratorPermissions(collab);
                          const activeCount = Object.values(perms).filter(Boolean).length;
                          return (
                            <button
                              type="button"
                              onClick={() => handleOpenPermissionsModal(collab)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition cursor-pointer font-bold text-xs ${
                                activeCount === COLLABORATOR_PERMISSION_ITEMS.length
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                  : activeCount > 0
                                  ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                                  : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                              }`}
                              title="Gestisci le autorizzazioni operative di questo collaboratore"
                            >
                              <ShieldCheck className={`w-3.5 h-3.5 ${activeCount === COLLABORATOR_PERMISSION_ITEMS.length ? 'text-emerald-600' : 'text-blue-600'}`} />
                              <span>{activeCount}/{COLLABORATOR_PERMISSION_ITEMS.length} attive</span>
                            </button>
                          );
                        })()}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenPermissionsModal(collab)}
                            className="p-1 rounded text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition cursor-pointer"
                            title="Gestisci autorizzazioni operative"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAssigningChecklistsCollab(collab);
                              setChecklistSearch('');
                            }}
                            className="p-1 rounded text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition cursor-pointer"
                            title="Gestisci assegnazione fascicoli documentali"
                          >
                            <FolderKanban className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setAssigningCollab(collab);
                              setAssignSearch('');
                            }}
                            className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition cursor-pointer"
                            title="Gestisci concessione o revoca accesso alle aziende del tuo portfolio"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleResetPassword(collab)}
                            className="p-1 rounded text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition cursor-pointer"
                            title="Genera nuova password casuale"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSendCredentialsEmail(collab)}
                            disabled={sendingEmailCollabId === collab.id}
                            className="p-1 rounded text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition cursor-pointer"
                            title="Invia o re-invia credenziali con password provvisoria via e-mail da noreply@agevoly.it"
                          >
                            {sendingEmailCollabId === collab.id ? (
                              <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                          </button>
                          <button
                            onClick={() => handleOpenEdit(collab)}
                            className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                            title="Modifica dati collaboratore"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setUserToDelete(collab)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            title="Elimina collaboratore"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Modal Add Collaborator */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                  <span>Nuovo Collaboratore di Studio</span>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                    <Coins className="w-3.5 h-3.5 text-amber-700" />
                    80 crediti
                  </span>
                </h3>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdd} className="p-5 overflow-y-auto space-y-4 flex-1">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nome e Cognome Collaboratore <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      placeholder="Es. Laura Bianchi"
                      value={formName}
                      onChange={e => setFormName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-emerald-500 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Indirizzo E-mail (Username) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      placeholder="laura.bianchi@studio.it"
                      value={formEmail}
                      onChange={e => setFormEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-emerald-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Password Iniziale (Provvisoria)
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormPassword(generateSecurePassword(10))}
                    className="text-[11px] text-emerald-600 hover:text-emerald-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Rigenera</span>
                  </button>
                </div>
                <div className="relative">
                  <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={formPassword}
                    onChange={e => setFormPassword(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono font-bold rounded-xl border border-slate-300 bg-slate-50 focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>

              {/* Automated credentials email notification option */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formSendEmail}
                    onChange={e => setFormSendEmail(e.target.checked)}
                    className="mt-0.5 rounded border-amber-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  <div className="text-xs text-amber-950">
                    <span className="font-bold flex items-center gap-1">
                      <Send className="w-3.5 h-3.5 text-amber-700" />
                      Invia credenziali con password provvisoria via e-mail
                    </span>
                    <span className="block text-[11px] text-amber-800 mt-0.5">
                      All'atto del salvataggio, verrà inviata automaticamente un'e-mail dall'indirizzo <strong>noreply@agevoly.it</strong> a <strong>{formEmail || 'indirizzo del collaboratore'}</strong> contenente username, password provvisoria e link di accesso.
                    </span>
                  </div>
                </label>
              </div>

              {renderPermissionsEditor(formPermissions, setFormPermissions)}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md cursor-pointer flex items-center gap-1.5"
                >
                  <Coins className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    Salva e Nomina {currentUser.role === 'admin' ? '' : (nominaCost === 0 ? '(Gratuito)' : `(${nominaCost} credit${nominaCost === 1 ? 'o' : 'i'})`)}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Collaborator Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-slate-900 text-sm">Modifica Collaboratore</h3>
              </div>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEdit} className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">Nome e Cognome</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-emerald-500 outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">E-mail (Username)</label>
                  <input
                    type="email"
                    required
                    value={editEmail}
                    onChange={e => setEditEmail(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center gap-2 text-xs text-slate-600">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>La password è protetta e non modificabile da qui. Usa "Rigenera password provvisoria" nella tabella per forzarne il reset.</span>
              </div>

              {renderPermissionsEditor(editPermissions, setEditPermissions)}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md cursor-pointer"
                >
                  Salva Modifiche
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dedicated Collaborator Permissions Modal */}
      {managingPermissionsCollab && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Autorizzazioni Operative &bull; {managingPermissionsCollab.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {managingPermissionsCollab.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManagingPermissionsCollab(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-blue-900 text-xs leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">
                    Gestisci le autorizzazioni di <strong>{managingPermissionsCollab.name}</strong>.
                  </p>
                  <p className="text-[11px] text-blue-800/80 mt-0.5">
                    Le modifiche avranno effetto immediato e disabiliteranno i controlli e i pulsanti operativi secondo le regole stabilite dallo studio.
                  </p>
                </div>
              </div>

              {renderPermissionsEditor(directPermissions, setDirectPermissions)}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setManagingPermissionsCollab(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleSaveDirectPermissions}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Salva Autorizzazioni</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden p-5 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Rimuovi Collaboratore</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Sei sicuro di voler rimuovere l'account di <strong>{userToDelete.name}</strong> ({userToDelete.email}) dal tuo team?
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
                  onDeleteCollaborator(userToDelete.id);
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

      {/* Assign Companies Modal */}
      {assigningCollab && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <Share2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Aziende Assegnate &bull; {assigningCollab.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {assigningCollab.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssigningCollab(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 text-indigo-900 text-xs leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">
                    Concedi o revoca l'accesso alle aziende del tuo portfolio per <strong>{assigningCollab.name}</strong>.
                  </p>
                  <p className="text-[11px] text-indigo-700/80 mt-0.5">
                    L'utente potrà visualizzare le aziende assegnate all'interno del proprio account e lavorare sulle relative pratiche De Minimis e SIMEST.
                  </p>
                </div>
              </div>

              {/* Search & Batch Controls */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filtra per ragione sociale o P.IVA..."
                    value={assignSearch}
                    onChange={e => setAssignSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none"
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0 justify-end">
                  <button
                    type="button"
                    onClick={() => handleGrantAllCompaniesToCollab(assigningCollab.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer"
                    title="Concedi accesso a tutte le aziende del tuo portfolio"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>Assegna Tutte</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRevokeAllCompaniesFromCollab(assigningCollab.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition cursor-pointer"
                    title="Revoca accesso a tutte le aziende del tuo portfolio"
                  >
                    <UserMinus className="w-3 h-3" />
                    <span>Revoca Tutte</span>
                  </button>
                </div>
              </div>

              {/* Company list */}
              {consultantCompanies.length === 0 ? (
                <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                  Nessuna azienda presente nel tuo portfolio diretto da assegnare.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                  {consultantCompanies
                    .filter(c => {
                      if (!assignSearch.trim()) return true;
                      const q = assignSearch.toLowerCase().trim();
                      return c.companyName.toLowerCase().includes(q) || c.vatNumber.toLowerCase().includes(q);
                    })
                    .map(company => {
                      const isShared = Array.isArray(company.sharedWithCollaboratorIds) && 
                        company.sharedWithCollaboratorIds.includes(assigningCollab.id);

                      return (
                        <div
                          key={company.id}
                          className={`p-3 flex items-center justify-between gap-3 transition ${
                            isShared ? 'bg-indigo-50/30' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                              isShared 
                                ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' 
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}>
                              <Building2 className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {company.companyName}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono truncate flex items-center gap-2">
                                <span>P.IVA: {company.vatNumber}</span>
                                {company.city && <span>&bull; {company.city}</span>}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleToggleCompanyForCollab(company, assigningCollab.id)}
                            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              isShared
                                ? 'bg-emerald-600 text-white hover:bg-rose-600 shadow-2xs group'
                                : 'bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200'
                            }`}
                            title={isShared ? 'Clicca per revocare l\'accesso' : 'Clicca per concedere l\'accesso'}
                          >
                            {isShared ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 group-hover:hidden" />
                                <UserMinus className="w-3.5 h-3.5 hidden group-hover:inline" />
                                <span className="group-hover:hidden">Accesso Concesso</span>
                                <span className="hidden group-hover:inline">Revoca Accesso</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5 text-slate-500" />
                                <span>Concedi Accesso</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-600">
                Aziende assegnate:{' '}
                <span className="text-indigo-600 font-bold">
                  {consultantCompanies.filter(c => Array.isArray(c.sharedWithCollaboratorIds) && c.sharedWithCollaboratorIds.includes(assigningCollab.id)).length}
                </span>{' '}
                su {consultantCompanies.length}
              </div>
              <button
                type="button"
                onClick={() => setAssigningCollab(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-md transition cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Assegna Fascicoli Documentali al Collaboratore */}
      {assigningChecklistsCollab && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  <FolderKanban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Assegna Fascicoli Documentali</h3>
                  <p className="text-xs text-slate-400">
                    Collaboratore: <strong className="text-white">{assigningChecklistsCollab.name}</strong> ({assigningChecklistsCollab.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssigningChecklistsCollab(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Sub-header info */}
            <div className="px-5 py-3 bg-amber-50/70 border-b border-amber-200/60 text-xs text-amber-900 flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Gestione rapida dei fascicoli documentali del tuo portfolio
                </p>
                <p className="text-amber-800/90 text-[11px] mt-0.5">
                  Assegnando un fascicolo, il collaboratore potrà visualizzarlo, caricare documenti e gestire la documentazione richiesta per l&apos;azienda cliente.
                </p>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 space-y-3">
              {/* Search & Bulk Actions */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cerca per nome fascicolo, bando o azienda..."
                    value={checklistSearch}
                    onChange={e => setChecklistSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 focus:ring-1 focus:ring-amber-200 outline-none transition"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleGrantAllChecklistsToCollab(assigningChecklistsCollab)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-600" />
                    <span>Assegna Tutti ({allConsultantChecklists.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRevokeAllChecklistsFromCollab(assigningChecklistsCollab)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>Revoca Tutti</span>
                  </button>
                </div>
              </div>

              {/* Checklists List */}
              {allConsultantChecklists.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
                  <FolderKanban className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  <p className="font-semibold text-slate-600">Nessun fascicolo documentale trovato nel tuo portfolio.</p>
                  <p className="text-[11px] text-slate-400 mt-1">Crea fascicoli documentali nelle schede delle tue aziende per poterli assegnare.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
                  {allConsultantChecklists
                    .filter(item => {
                      if (!checklistSearch.trim()) return true;
                      const q = checklistSearch.toLowerCase().trim();
                      return (
                        item.checklist.name.toLowerCase().includes(q) ||
                        (item.checklist.projectName && item.checklist.projectName.toLowerCase().includes(q)) ||
                        item.company.companyName.toLowerCase().includes(q) ||
                        item.company.vatNumber.toLowerCase().includes(q)
                      );
                    })
                    .map(({ checklist, company }) => {
                      const isAssigned =
                        (checklist.assignedCollaboratorIds || []).includes(assigningChecklistsCollab.id) ||
                        (assigningChecklistsCollab.assignedChecklistIds || []).includes(checklist.id);

                      return (
                        <div
                          key={checklist.id}
                          className={`p-3 flex items-center justify-between gap-3 transition ${
                            isAssigned ? 'bg-amber-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                              isAssigned 
                                ? 'bg-amber-100 text-amber-800 border border-amber-200' 
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}>
                              <FileCheck className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {checklist.name}
                                </span>
                                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full border ${
                                  checklist.status === 'aperta'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-300'
                                }`}>
                                  {checklist.status === 'aperta' ? 'Aperta' : 'Chiusa'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 truncate flex items-center gap-2 mt-0.5">
                                <span className="font-semibold text-slate-700">{company.companyName}</span>
                                <span>&bull;</span>
                                <span className="font-mono">P.IVA: {company.vatNumber}</span>
                                {checklist.projectName && (
                                  <>
                                    <span>&bull;</span>
                                    <span className="text-indigo-600 font-medium">Bando: {checklist.projectName}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleToggleChecklistForCollab(company, checklist.id, assigningChecklistsCollab)}
                            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              isAssigned
                                ? 'bg-emerald-600 text-white hover:bg-rose-600 shadow-2xs group'
                                : 'bg-slate-100 text-slate-700 hover:bg-amber-50 hover:text-amber-800 border border-slate-200'
                            }`}
                            title={isAssigned ? 'Clicca per revocare l\'assegnazione del fascicolo' : 'Clicca per assegnare il fascicolo'}
                          >
                            {isAssigned ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 group-hover:hidden" />
                                <UserMinus className="w-3.5 h-3.5 hidden group-hover:inline" />
                                <span className="group-hover:hidden">Assegnato</span>
                                <span className="hidden group-hover:inline">Revoca</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5 text-slate-500" />
                                <span>Assegna</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-600">
                Fascicoli assegnati:{' '}
                <span className="text-amber-700 font-bold">
                  {allConsultantChecklists.filter(
                    item =>
                      (item.checklist.assignedCollaboratorIds || []).includes(assigningChecklistsCollab.id) ||
                      (assigningChecklistsCollab.assignedChecklistIds || []).includes(item.checklist.id)
                  ).length}
                </span>{' '}
                su {allConsultantChecklists.length}
              </div>
              <button
                type="button"
                onClick={() => setAssigningChecklistsCollab(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-md transition cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
