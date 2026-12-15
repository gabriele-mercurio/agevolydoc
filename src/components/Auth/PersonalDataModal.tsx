import React, { useState } from 'react';
import {
  User,
  KeyRound,
  FileText,
  Trash2,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Download,
  Printer,
  ExternalLink,
  Building2,
  Mail,
  Scale,
  Coins,
  ShieldAlert,
  Save,
  X,
  Sparkles,
  Info,
  Receipt,
  MapPin,
  Hash,
  Copy
} from 'lucide-react';
import { AppUser } from '../../types';
import {
  validateSecurePassword,
  validateVatNumber,
  validateItalianVat,
  validateCodiceFiscale,
  validateSdiCode,
  validateEmailFormat
} from '../../firebase';
import { TermsAndConditionsModal } from './TermsAndConditionsModal';
import { 
  CONTRACT_SECTIONS, 
  TERMS_VERSION, 
  FULL_CONTRACT_TEXT,
  TERMS_DECLARATION_INTRO
} from '../../constants/termsAndConditions';

export interface PersonalDataModalProps {
  user: AppUser;
  isOpen: boolean;
  onClose: () => void;
  onUpdateUser: (updatedUser: AppUser) => void;
  onSavePassword: (newPassword: string) => void;
  onDeleteAccount: () => void;
  onOpenCreditsHistory?: () => void;
  // Scheda su cui aprire la modale (es. 'fatturazione' quando l'apertura è richiesta per
  // completare i dati di fatturazione prima di un acquisto di crediti). Default 'dati'.
  initialTab?: TabType;
}

type TabType = 'dati' | 'fatturazione' | 'password' | 'contratto' | 'cancella';

export const PersonalDataModal: React.FC<PersonalDataModalProps> = ({
  user,
  isOpen,
  onClose,
  onUpdateUser,
  onSavePassword,
  onDeleteAccount,
  onOpenCreditsHistory,
  initialTab
}) => {
  // Collaboratori e clienti non gestiscono anagrafica di studio, fatturazione, contratto o
  // cancellazione utenza (riservate ai consulenti/titolari): per questi ruoli la modale espone
  // solo la modifica password.
  const isRestrictedRole = user.role === 'collaboratore' || user.role === 'client';

  const [activeTab, setActiveTab] = useState<TabType>(isRestrictedRole ? 'password' : (initialTab || 'dati'));

  // Riallinea la scheda attiva a initialTab ogni volta che la modale viene riaperta
  // (es. richiamata per completare i Dati di Fatturazione prima di un acquisto crediti).
  React.useEffect(() => {
    if (isOpen) {
      setActiveTab(isRestrictedRole ? 'password' : (initialTab || 'dati'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // --- Dati Personali States ---
  const [name, setName] = useState(user.name || '');
  const [partitaIva, setPartitaIva] = useState(user.partitaIva || '');
  const [datiSuccessMsg, setDatiSuccessMsg] = useState<string | null>(null);
  const [datiErrorMsg, setDatiErrorMsg] = useState<string | null>(null);

  // --- Dati di Fatturazione States ---
  const [billingRagioneSociale, setBillingRagioneSociale] = useState(user.billingRagioneSociale || '');
  const [billingPartitaIva, setBillingPartitaIva] = useState(user.billingPartitaIva || '');
  const [billingCodiceFiscale, setBillingCodiceFiscale] = useState(user.billingCodiceFiscale || '');
  const [billingIndirizzo, setBillingIndirizzo] = useState(user.billingIndirizzo || '');
  const [billingSdi, setBillingSdi] = useState(user.billingCodiceDestinatarioSdi || '');
  const [billingPec, setBillingPec] = useState(user.billingPec || '');
  const [billingSuccessMsg, setBillingSuccessMsg] = useState<string | null>(null);
  const [billingErrorMsg, setBillingErrorMsg] = useState<string | null>(null);

  // --- Modifica Password States ---
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordSuccessMsg, setPasswordSuccessMsg] = useState<string | null>(null);
  const [passwordErrorMsg, setPasswordErrorMsg] = useState<string | null>(null);

  // --- Terms Modal State ---
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  // --- Delete Account States (Strong Confirmation) ---
  const REQUIRED_CONFIRM_TEXT = "CANCELLA DEFINITIVAMENTE IL MIO ACCOUNT";
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [hasConfirmedTermsLoss, setHasConfirmedTermsLoss] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  if (!isOpen) return null;

  // Password Security Validation
  const pwdValidation = validateSecurePassword(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const isPasswordReady = pwdValidation.isValid && passwordsMatch;

  const getStrengthDisplay = (score: number) => {
    switch (score) {
      case 0:
      case 1:
        return { label: 'Molto Debole', color: 'bg-rose-500', text: 'text-rose-400', width: '20%' };
      case 2:
        return { label: 'Debole', color: 'bg-amber-500', text: 'text-amber-400', width: '40%' };
      case 3:
        return { label: 'Discreta', color: 'bg-yellow-500', text: 'text-yellow-400', width: '60%' };
      case 4:
        return { label: 'Buona', color: 'bg-sky-400', text: 'text-sky-400', width: '80%' };
      case 5:
        return { label: 'Sicura e Conforme', color: 'bg-emerald-500', text: 'text-emerald-400', width: '100%' };
      default:
        return { label: '', color: 'bg-slate-700', text: 'text-slate-400', width: '0%' };
    }
  };
  const strength = getStrengthDisplay(pwdValidation.score);

  // Handle Save Personal Data
  const handleSavePersonalData = (e: React.FormEvent) => {
    e.preventDefault();
    setDatiSuccessMsg(null);
    setDatiErrorMsg(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setDatiErrorMsg('Il nome o la denominazione dello studio non può essere vuoto.');
      return;
    }

    let cleanVat = partitaIva.trim().toUpperCase().replace(/[\s-]/g, '');
    if (cleanVat) {
      const vatVal = validateVatNumber(cleanVat);
      if (!vatVal.isValid) {
        setDatiErrorMsg(vatVal.error || 'Partita IVA o Codice Fiscale non valido.');
        return;
      }
      cleanVat = vatVal.cleanedVat;
    }

    const updated: AppUser = {
      ...user,
      name: cleanName,
      partitaIva: cleanVat || undefined,
    };

    onUpdateUser(updated);
    setDatiSuccessMsg('Dati personali aggiornati con successo.');
    setTimeout(() => setDatiSuccessMsg(null), 4000);
  };

  // Copy Ragione Sociale / Partita IVA from "Dati Personali" into the billing form
  const handleCopyFromPersonalData = () => {
    setBillingRagioneSociale(name.trim());
    if (partitaIva.trim()) {
      const vatVal = validateItalianVat(partitaIva);
      setBillingPartitaIva(vatVal.isValid ? vatVal.cleaned : partitaIva.trim().toUpperCase());
    }
  };

  // Handle Save Billing Data (Dati di Fatturazione)
  const handleSaveBillingData = (e: React.FormEvent) => {
    e.preventDefault();
    setBillingSuccessMsg(null);
    setBillingErrorMsg(null);

    const cleanRagioneSociale = billingRagioneSociale.trim();
    if (!cleanRagioneSociale) {
      setBillingErrorMsg('La Ragione Sociale/Nome e Cognome è obbligatoria.');
      return;
    }

    const vatVal = validateItalianVat(billingPartitaIva);
    if (!vatVal.isValid) {
      setBillingErrorMsg(vatVal.error || 'Partita IVA non valida.');
      return;
    }

    const cfVal = validateCodiceFiscale(billingCodiceFiscale);
    if (!cfVal.isValid) {
      setBillingErrorMsg(cfVal.error || 'Codice Fiscale non valido.');
      return;
    }

    const cleanIndirizzo = billingIndirizzo.trim();
    if (!cleanIndirizzo || cleanIndirizzo.length < 8) {
      setBillingErrorMsg('Inserisci un indirizzo di fatturazione completo (via, numero civico, CAP, città).');
      return;
    }

    const cleanSdi = billingSdi.trim();
    const cleanPec = billingPec.trim();
    if (!cleanSdi && !cleanPec) {
      setBillingErrorMsg('Compila almeno uno tra Codice Destinatario SDI e PEC: è richiesto per l\'emissione della fattura elettronica.');
      return;
    }

    let finalSdi: string | undefined;
    if (cleanSdi) {
      const sdiVal = validateSdiCode(cleanSdi);
      if (!sdiVal.isValid) {
        setBillingErrorMsg(sdiVal.error || 'Codice Destinatario SDI non valido.');
        return;
      }
      finalSdi = sdiVal.cleaned;
    }

    let finalPec: string | undefined;
    if (cleanPec) {
      const pecVal = validateEmailFormat(cleanPec);
      if (!pecVal.isValid) {
        setBillingErrorMsg(pecVal.error || 'PEC non valida.');
        return;
      }
      finalPec = pecVal.cleaned;
    }

    const updated: AppUser = {
      ...user,
      billingRagioneSociale: cleanRagioneSociale,
      billingPartitaIva: vatVal.cleaned,
      billingCodiceFiscale: cfVal.cleaned,
      billingIndirizzo: cleanIndirizzo,
      billingCodiceDestinatarioSdi: finalSdi,
      billingPec: finalPec,
    };

    onUpdateUser(updated);
    setBillingSuccessMsg('Dati di fatturazione aggiornati con successo.');
    setTimeout(() => setBillingSuccessMsg(null), 4000);
  };

  // Handle Save Password with Security Criteria
  const handleUpdatePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordSuccessMsg(null);
    setPasswordErrorMsg(null);

    if (!pwdValidation.isValid) {
      setPasswordErrorMsg('La nuova password non rispetta tutti i criteri di sicurezza richiesti.');
      return;
    }

    if (!passwordsMatch) {
      setPasswordErrorMsg('Le due password inserite non coincidono.');
      return;
    }

    if (user.initialPassword && newPassword === user.initialPassword) {
      setPasswordErrorMsg('La nuova password deve essere diversa dalla password provvisoria assegnata.');
      return;
    }

    onSavePassword(newPassword);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordSuccessMsg('Password aggiornata con successo in conformità con i requisiti di sicurezza.');
    setTimeout(() => setPasswordSuccessMsg(null), 4000);
  };

  // Handle Download Contract
  const handleDownloadContract = () => {
    const blob = new Blob([FULL_CONTRACT_TEXT], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Condizioni_Generali_Contratto_Agevoly_v1.0.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Handle Print Contract
  const handlePrintContract = () => {
    setIsTermsModalOpen(true);
    setTimeout(() => {
      window.print();
    }, 500);
  };

  // Strong confirmation check for deletion
  const isDeleteConfirmed = 
    deleteConfirmInput.trim().toUpperCase() === REQUIRED_CONFIRM_TEXT.toUpperCase() &&
    hasConfirmedTermsLoss;

  const handleExecuteDeleteAccount = () => {
    if (!isDeleteConfirmed || isDeleting) return;
    setIsDeleting(true);
    onDeleteAccount();
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'consulente':
        return 'Consulente / Studio Professionale';
      case 'collaboratore':
        return 'Collaboratore di Studio';
      case 'client':
        return 'Impresa Cliente';
      case 'admin':
        return 'Amministratore di Sistema';
      default:
        return role;
    }
  };

  return (
    <>
      <div 
        id="personal-data-modal-backdrop"
        className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
      >
        <div 
          id="personal-data-modal-container"
          className="bg-[#0B1522] border border-[#253D57] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden text-slate-100 flex flex-col max-h-[92vh] my-auto animate-in zoom-in-95 duration-150"
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-4 sm:p-5 bg-gradient-to-r from-[#122437] via-[#0E1A29] to-[#0B1522] border-b border-[#1F3349] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#B8862E]/15 border border-[#B8862E]/30 text-[#B8862E] flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    Modifica Dati Personali
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#1B2F44] text-[#8CB8DE] border border-[#264361]">
                    {getRoleLabel(user.role)}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {user.email} {user.partitaIva ? `• P.IVA: ${user.partitaIva}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
              title="Chiudi"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* User Credits & Status Strip: riservata ai consulenti, non mostrata per i ruoli
              con accesso limitato alla sola modifica password */}
          {!isRestrictedRole && (user.role === 'consulente' || user.credits !== undefined) && (
            <div className="px-4 sm:px-5 py-2.5 bg-[#081018] border-b border-[#18293B] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4 text-amber-400" />
                <span className="text-slate-300">Portafoglio Crediti Attivo:</span>
                <span className="font-bold text-amber-300 font-mono text-sm">
                  {user.credits ?? 0} crediti
                </span>
              </div>
              {onOpenCreditsHistory && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCreditsHistory();
                  }}
                  className="text-[11px] text-[#B8862E] hover:text-[#E7C581] underline cursor-pointer"
                >
                  Visualizza Storico & Consumi
                </button>
              )}
            </div>
          )}

          {/* Navigation Tabs: avvolge su più righe invece di scorrere oltre il bordo della
              finestra, così tutte le schede restano sempre visibili e raggiungibili.
              Per collaboratori e clienti l'unica funzione disponibile è la modifica password,
              quindi la barra delle schede (superflua con una sola voce) non viene mostrata. */}
          {!isRestrictedRole && (
          <div className="flex flex-wrap border-b border-[#1E3347] bg-[#09131E] px-2 sm:px-4 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('dati')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === 'dati'
                  ? 'border-[#B8862E] text-[#E7C581]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Dati Personali</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('fatturazione')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === 'fatturazione'
                  ? 'border-[#B8862E] text-[#E7C581]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Dati di Fatturazione</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('password')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === 'password'
                  ? 'border-[#B8862E] text-[#E7C581]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Modifica Password</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('contratto')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === 'contratto'
                  ? 'border-[#B8862E] text-[#E7C581]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Termini Contrattuali</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cancella')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer sm:ml-auto ${
                activeTab === 'cancella'
                  ? 'border-rose-500 text-rose-400'
                  : 'border-transparent text-rose-400/70 hover:text-rose-300'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>Cancellazione Utenza</span>
            </button>
          </div>
          )}

          {/* Modal Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
            {/* ========================================================================= */}
            {/* TAB 1: DATI PERSONALI & STUDIO */}
            {/* ========================================================================= */}
            {activeTab === 'dati' && !isRestrictedRole && (
              <form onSubmit={handleSavePersonalData} className="space-y-4">
                {datiSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{datiSuccessMsg}</span>
                  </div>
                )}

                {datiErrorMsg && (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-300 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{datiErrorMsg}</span>
                  </div>
                )}

                <div className="space-y-3">
                  {/* Name / Studio */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Ragione Sociale/Nome e Cognome <span className="text-rose-400">*</span>
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={e => setName(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                        placeholder="Es. Studio Dott. Commercialista Mario Rossi"
                      />
                    </div>
                  </div>

                  {/* Partita IVA / CF */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Partita IVA o Codice Fiscale dello Studio
                    </label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        maxLength={16}
                        value={partitaIva}
                        onChange={e => setPartitaIva(e.target.value.toUpperCase())}
                        className="w-full pl-10 pr-4 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                        placeholder="11 cifre (P.IVA) o 16 caratteri (C.F.)"
                      />
                    </div>
                  </div>

                  {/* Email (Readonly Identifier) */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Indirizzo E-mail di Autenticazione (Identificativo Primario)
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        readOnly
                        disabled
                        value={user.email}
                        className="w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border border-slate-800 bg-[#070D14] text-slate-400 cursor-not-allowed outline-none"
                      />
                      <Lock className="w-4 h-4 text-slate-600 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    </div>
                    <p className="text-[10.5px] text-slate-400">
                      L'indirizzo email funge da chiave univoca e login di accesso. Il dato non è modificabile.
                    </p>
                  </div>

                  {/* Profile Metadata Details */}
                  <div className="p-3 rounded-xl bg-[#09131E] border border-[#1E3347] space-y-2 text-xs">
                    <div>
                      <span className="text-slate-400 text-[11px] block">Data Creazione Profilo:</span>
                      <span className="font-mono text-slate-200">
                        {user.createdAt ? new Date(user.createdAt).toLocaleDateString('it-IT') : 'N/D'}
                      </span>
                    </div>
                    {user.termsAcceptedAt && (
                      <div className="pt-1 border-t border-[#18293B] text-[11px] text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Condizioni Generali di Contratto approvate il {new Date(user.termsAcceptedAt).toLocaleString('it-IT')} ({user.termsVersion || TERMS_VERSION})
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#B8862E] hover:bg-[#A07425] text-slate-950 flex items-center gap-2 transition cursor-pointer shadow-md"
                  >
                    <Save className="w-4 h-4" />
                    <span>Salva Dati Personali</span>
                  </button>
                </div>
              </form>
            )}

            {/* ========================================================================= */}
            {/* TAB 1B: DATI DI FATTURAZIONE */}
            {/* ========================================================================= */}
            {activeTab === 'fatturazione' && !isRestrictedRole && (
              <form onSubmit={handleSaveBillingData} className="space-y-4">
                <div className="p-3 rounded-xl bg-blue-950/30 border border-blue-800/50 text-blue-200 text-xs flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                  <p className="text-slate-300 text-[11px] leading-relaxed">
                    Questi dati vengono utilizzati per l'emissione della fattura elettronica verso la piattaforma. Sono richiesti tutti i campi; per <strong>Codice Destinatario SDI</strong> e <strong>PEC</strong> è sufficiente compilarne almeno uno dei due.
                  </p>
                </div>

                {billingSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{billingSuccessMsg}</span>
                  </div>
                )}

                {billingErrorMsg && (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-300 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{billingErrorMsg}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleCopyFromPersonalData}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#8CB8DE] hover:text-white cursor-pointer"
                    title="Copia Ragione Sociale e Partita IVA dalla scheda Dati Personali"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copia dati da Dati Personali</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {/* Ragione Sociale / Nome e Cognome */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Ragione Sociale/Nome e Cognome <span className="text-rose-400">*</span>
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={billingRagioneSociale}
                        onChange={e => setBillingRagioneSociale(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                        placeholder="Es. Studio Dott. Commercialista Mario Rossi"
                      />
                    </div>
                  </div>

                  {/* Partita IVA + Codice Fiscale */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-300">
                        Partita IVA <span className="text-rose-400">*</span>
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          maxLength={11}
                          value={billingPartitaIva}
                          onChange={e => setBillingPartitaIva(e.target.value.toUpperCase())}
                          className="w-full pl-10 pr-4 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                          placeholder="11 cifre"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-300">
                        Codice Fiscale <span className="text-rose-400">*</span>
                      </label>
                      <div className="relative">
                        <Hash className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          maxLength={16}
                          value={billingCodiceFiscale}
                          onChange={e => setBillingCodiceFiscale(e.target.value.toUpperCase())}
                          className="w-full pl-10 pr-4 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                          placeholder="16 caratteri (o 11 cifre societario)"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Indirizzo di Fatturazione */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Indirizzo di Fatturazione <span className="text-rose-400">*</span>
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={billingIndirizzo}
                        onChange={e => setBillingIndirizzo(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                        placeholder="Via, numero civico, CAP, Città (Provincia)"
                      />
                    </div>
                  </div>

                  {/* Codice Destinatario SDI + PEC */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                        <span>Codice Destinatario SDI</span>
                        <span className="text-[10px] text-slate-400 font-normal">(uno dei due)</span>
                      </label>
                      <div className="relative">
                        <Hash className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          maxLength={7}
                          value={billingSdi}
                          onChange={e => setBillingSdi(e.target.value.toUpperCase())}
                          className="w-full pl-10 pr-4 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                          placeholder="7 caratteri"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                        <span>PEC</span>
                        <span className="text-[10px] text-slate-400 font-normal">(uno dei due)</span>
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          value={billingPec}
                          onChange={e => setBillingPec(e.target.value.toLowerCase())}
                          className="w-full pl-10 pr-4 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                          placeholder="es. fatturazione@pec.it"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#B8862E] hover:bg-[#A07425] text-slate-950 flex items-center gap-2 transition cursor-pointer shadow-md"
                  >
                    <Save className="w-4 h-4" />
                    <span>Salva Dati di Fatturazione</span>
                  </button>
                </div>
              </form>
            )}

            {/* ========================================================================= */}
            {/* TAB 2: MODIFICA PASSWORD (CON CRITERI DI SICUREZZA) */}
            {/* ========================================================================= */}
            {activeTab === 'password' && (
              <form onSubmit={handleUpdatePasswordSubmit} className="space-y-4">
                <div className="p-3 rounded-xl bg-blue-950/30 border border-blue-800/50 text-blue-200 text-xs flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-white">Criteri di Sicurezza Password</span>
                    <p className="mt-0.5 text-slate-300 text-[11px] leading-relaxed">
                      La nuova password deve soddisfare i requisiti crittografici di sicurezza della piattaforma prima del salvataggio.
                    </p>
                  </div>
                </div>

                {passwordSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{passwordSuccessMsg}</span>
                  </div>
                )}

                {passwordErrorMsg && (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-300 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{passwordErrorMsg}</span>
                  </div>
                )}

                {/* New Password Field */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Nuova Password <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="Inserisci la nuova password"
                      className="w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Dynamic Strength Bar */}
                  {newPassword.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Robustezza Password:</span>
                        <span className={`font-semibold ${strength.text}`}>{strength.label}</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-300 ${strength.color}`} 
                          style={{ width: strength.width }} 
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Security Criteria Live Checklist */}
                <div className="p-3 rounded-xl bg-[#08111B] border border-[#1E3347] space-y-2">
                  <span className="text-[11px] font-bold text-slate-300 block">
                    Requisiti Obbligatori di Sicurezza:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                    <div className={`flex items-center gap-1.5 ${pwdValidation.hasMinLength ? 'text-emerald-400 font-medium' : 'text-slate-400'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 ${pwdValidation.hasMinLength ? 'text-emerald-400' : 'text-slate-600'}`} />
                      <span>Almeno 8 caratteri</span>
                    </div>

                    <div className={`flex items-center gap-1.5 ${pwdValidation.hasUppercase ? 'text-emerald-400 font-medium' : 'text-slate-400'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 ${pwdValidation.hasUppercase ? 'text-emerald-400' : 'text-slate-600'}`} />
                      <span>Almeno una maiuscola (A-Z)</span>
                    </div>

                    <div className={`flex items-center gap-1.5 ${pwdValidation.hasLowercase ? 'text-emerald-400 font-medium' : 'text-slate-400'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 ${pwdValidation.hasLowercase ? 'text-emerald-400' : 'text-slate-600'}`} />
                      <span>Almeno una minuscola (a-z)</span>
                    </div>

                    <div className={`flex items-center gap-1.5 ${pwdValidation.hasNumber ? 'text-emerald-400 font-medium' : 'text-slate-400'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 ${pwdValidation.hasNumber ? 'text-emerald-400' : 'text-slate-600'}`} />
                      <span>Almeno un numero (0-9)</span>
                    </div>

                    <div className={`flex items-center gap-1.5 sm:col-span-2 ${pwdValidation.hasSpecialChar ? 'text-emerald-400 font-medium' : 'text-slate-400'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 ${pwdValidation.hasSpecialChar ? 'text-emerald-400' : 'text-slate-600'}`} />
                      <span>Almeno un carattere speciale (!@#$%^&*()_+-=...)</span>
                    </div>
                  </div>
                </div>

                {/* Confirm Password Field */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Conferma Nuova Password <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder="Ripeti la nuova password"
                      className={`w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border bg-slate-950 text-white placeholder:text-slate-500 outline-none transition ${
                        confirmPassword.length > 0 
                          ? (passwordsMatch ? 'border-emerald-500/80 focus:ring-emerald-500' : 'border-rose-500/80 focus:ring-rose-500') 
                          : 'border-slate-700 focus:border-amber-500 focus:ring-amber-500'
                      }`}
                    />
                  </div>
                  {confirmPassword.length > 0 && (
                    <p className={`text-[11px] ${passwordsMatch ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {passwordsMatch ? '✓ Le password inserite coincidono.' : '✗ Le due password non coincidono.'}
                    </p>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={!isPasswordReady}
                    className={`px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
                      isPasswordReady
                        ? 'bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950 cursor-pointer shadow-md'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Aggiorna Password Personale</span>
                  </button>
                </div>
              </form>
            )}

            {/* ========================================================================= */}
            {/* TAB 3: TERMINI E CONDIZIONI DI CONTRATTO */}
            {/* ========================================================================= */}
            {activeTab === 'contratto' && !isRestrictedRole && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-[#091421] border border-[#1E3347] space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-[#B8862E]/15 border border-[#B8862E]/30 text-[#B8862E]">
                        <Scale className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-white">
                          {CONTRACT_SECTIONS.header.title}
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          {CONTRACT_SECTIONS.header.subtitle} • <span className="text-[#E7C581] font-mono">{TERMS_VERSION}</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0E1B29] border border-[#1B2F44] text-[11px] text-slate-300 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Versione Contrattuale Attiva:</span>
                      <span className="font-mono text-amber-300">1.0 – Settembre 2026</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Stato Approvazione:</span>
                      <span className="text-emerald-400 font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Sottoscritto e Accettato ex Artt. 1341-1342 C.C.</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Contract Actions: Open Full, Download, Print */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsTermsModalOpen(true)}
                    className="p-3 rounded-xl bg-[#132335] hover:bg-[#1A3048] border border-[#274463] text-xs font-semibold text-white flex flex-col items-center justify-center gap-1.5 transition cursor-pointer group"
                  >
                    <ExternalLink className="w-4 h-4 text-amber-400 group-hover:scale-110 transition" />
                    <span>Apri e Consulta Testo Integrale</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadContract}
                    className="p-3 rounded-xl bg-[#12271D] hover:bg-[#1A3B2B] border border-[#3C6E47]/60 text-xs font-semibold text-emerald-300 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer group"
                  >
                    <Download className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition" />
                    <span>Scarica Contratto (.txt)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintContract}
                    className="p-3 rounded-xl bg-[#142335] hover:bg-[#1B2F44] border border-[#274463] text-xs font-semibold text-slate-200 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer group"
                  >
                    <Printer className="w-4 h-4 text-sky-400 group-hover:scale-110 transition" />
                    <span>Stampa / Salva in PDF</span>
                  </button>
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 4: CANCELLAZIONE UTENZA & DATI (DANGER ZONE) */}
            {/* ========================================================================= */}
            {activeTab === 'cancella' && !isRestrictedRole && (
              <div className="space-y-4">
                {/* Critical Warning Box */}
                <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-200 space-y-3">
                  <div className="flex items-center gap-2.5 text-rose-400 font-bold text-sm">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <span>Attenzione: Azione Irreversibile di Eliminazione Totale</span>
                  </div>

                  <p className="text-xs text-rose-200 leading-relaxed">
                    La richiesta di cancellazione dell'utenza comporta la <strong>chiusura immediata dell'account</strong> e l'<strong>eliminazione irrevocabile e definitiva di tutti i dati memorizzati</strong> sulla piattaforma per il tuo studio.
                  </p>

                  {/* Explicit Non-Refund Credits Warning */}
                  <div className="p-3 rounded-lg bg-black/40 border border-rose-700/60 text-xs text-amber-200 space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-amber-300">
                      <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>AVVERTENZA CREDITI RESIDUI ({user.credits ?? 0} CREDITI)</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-amber-200/90">
                      Ai sensi dell'<strong>Art. 4.1 e 4.3 delle Condizioni Generali di Contratto</strong>, i crediti operativi residui presenti sul tuo portafoglio <strong>NON saranno in alcun caso rimborsati</strong> né convertiti in denaro. Procedendo con la cancellazione, ogni credito andrà definitivamente perso.
                    </p>
                  </div>

                  {/* Scope of Data Deleted */}
                  <div className="space-y-1 text-xs">
                    <span className="font-semibold text-white block">
                      Elementi che verranno cancellati per sempre:
                    </span>
                    <ul className="space-y-1 text-[11px] text-slate-300 pl-2">
                      <li className="flex items-start gap-1.5">
                        <span className="text-rose-400">•</span>
                        <span><strong>Tutte le Imprese e Pratiche</strong> caricate nel Portfolio dello Studio.</span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <span className="text-rose-400">•</span>
                        <span><strong>Tutti i Collaboratori</strong> creati e abilitati per lo studio.</span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <span className="text-rose-400">•</span>
                        <span><strong>Tutti gli Account Cliente</strong> collegati e i rispettivi permessi di accesso.</span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <span className="text-rose-400">•</span>
                        <span><strong>Tutte le Check-list Documentali</strong>, note, file e perizie elaborate.</span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <span className="text-rose-400">•</span>
                        <span><strong>Tutte le Simulazioni e Operazioni Pregresse</strong> (De Minimis Reg. 2023/2831, SIMEST Fondo 394/81, Fondo Centrale di Garanzia MCC).</span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <span className="text-rose-400">•</span>
                        <span><strong>Lo storico dei consumi e delle transazioni</strong> del portafoglio crediti.</span>
                      </li>
                    </ul>
                  </div>
                </div>

                {/* Strong Confirmation Section */}
                <div className="p-4 rounded-xl bg-[#09111B] border border-[#253D57] space-y-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-slate-200">
                      Conferma Forte di Sicurezza Richiesta:
                    </label>
                    <p className="text-[11px] text-slate-400">
                      Per autorizzare la cancellazione definitiva, digita esattamente la seguente frase nel riquadro:
                    </p>
                    <div className="p-2 rounded-lg bg-black/60 border border-slate-700 font-mono text-xs font-bold text-rose-400 select-all text-center tracking-wider">
                      {REQUIRED_CONFIRM_TEXT}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={deleteConfirmInput}
                      onChange={e => setDeleteConfirmInput(e.target.value)}
                      placeholder="Digita qui la frase di conferma esatta..."
                      className={`w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border bg-slate-950 text-white outline-none transition ${
                        deleteConfirmInput.trim().toUpperCase() === REQUIRED_CONFIRM_TEXT.toUpperCase()
                          ? 'border-emerald-500 ring-1 ring-emerald-500'
                          : 'border-slate-700 focus:border-rose-500'
                      }`}
                    />
                    {deleteConfirmInput.trim().toUpperCase() === REQUIRED_CONFIRM_TEXT.toUpperCase() && (
                      <p className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Frase di sicurezza verificata.</span>
                      </p>
                    )}
                  </div>

                  {/* Checkbox acknowledgement */}
                  <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none group">
                    <input
                      type="checkbox"
                      checked={hasConfirmedTermsLoss}
                      onChange={e => setHasConfirmedTermsLoss(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-rose-600 border-slate-700 focus:ring-rose-500 cursor-pointer accent-rose-600 shrink-0"
                    />
                    <span className="text-[11px] text-slate-300 group-hover:text-white leading-snug">
                      Dichiaro di essere pienamente consapevole che l'eliminazione è <strong>immediata e irreversibile</strong>, che comporterà la perdita definitiva di tutti i dati dello Studio, collaboratori e clienti, e che gli <strong>eventuali crediti residui non saranno in nessun caso rimborsati</strong>.
                    </span>
                  </label>

                  {/* Execute Button */}
                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={!isDeleteConfirmed || isDeleting}
                      onClick={handleExecuteDeleteAccount}
                      className={`w-full py-3 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition ${
                        isDeleteConfirmed && !isDeleting
                          ? 'bg-rose-600 hover:bg-rose-700 text-white cursor-pointer shadow-lg shadow-rose-900/40 active:scale-[0.99]'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>
                        {isDeleting 
                          ? 'Cancellazione in corso...' 
                          : "CANCELLA DEFINITIVAMENTE L'UTENZA E TUTTI I DATI"}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-3 sm:p-4 bg-[#081018] border-t border-[#1E3347] flex items-center justify-between text-xs text-slate-400 shrink-0">
            <span className="text-[11px]">
              ID Utenza: <span className="font-mono text-slate-300">{user.id}</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>

      {/* Full Terms & Conditions Modal */}
      <TermsAndConditionsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
      />
    </>
  );
};
