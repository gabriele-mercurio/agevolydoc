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
  validateVatNumber
} from '../../firebase';

export interface PersonalDataModalProps {
  user: AppUser;
  isOpen: boolean;
  onClose: () => void;
  onUpdateUser: (updatedUser: AppUser) => void;
  onSavePassword: (newPassword: string) => void;
  // Scheda su cui aprire la modale. Default 'dati'.
  initialTab?: TabType;
}

type TabType = 'dati' | 'password';

export const PersonalDataModal: React.FC<PersonalDataModalProps> = ({
  user,
  isOpen,
  onClose,
  onUpdateUser,
  onSavePassword,
  initialTab
}) => {
  // Tecnici e clienti non modificano i propri dati anagrafici (li gestisce l'amministratore):
  // per questi ruoli la modale espone solo la modifica password.
  const isRestrictedRole = user.role === 'collaboratore' || user.role === 'client';

  const [activeTab, setActiveTab] = useState<TabType>(isRestrictedRole ? 'password' : (initialTab || 'dati'));

  // Riallinea la scheda attiva a initialTab ogni volta che la modale viene riaperta.
  React.useEffect(() => {
    if (isOpen) {
      setActiveTab(isRestrictedRole ? 'password' : (initialTab || 'dati'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // --- Dati Personali States ---
  const [name, setName] = useState(user.name || '');
  const [datiSuccessMsg, setDatiSuccessMsg] = useState<string | null>(null);
  const [datiErrorMsg, setDatiErrorMsg] = useState<string | null>(null);

  // --- Modifica Password States ---
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordSuccessMsg, setPasswordSuccessMsg] = useState<string | null>(null);
  const [passwordErrorMsg, setPasswordErrorMsg] = useState<string | null>(null);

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
      setDatiErrorMsg('Il nome non può essere vuoto.');
      return;
    }

    const updated: AppUser = {
      ...user,
      name: cleanName,
    };

    onUpdateUser(updated);
    setDatiSuccessMsg('Dati personali aggiornati con successo.');
    setTimeout(() => setDatiSuccessMsg(null), 4000);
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

    onSavePassword(newPassword);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordSuccessMsg('Password aggiornata con successo in conformità con i requisiti di sicurezza.');
    setTimeout(() => setPasswordSuccessMsg(null), 4000);
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'consulente':
        return 'Consulente';
      case 'collaboratore':
        return 'Tecnico';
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
          className="bg-[#0B1D47] border border-[#244690] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden text-slate-100 flex flex-col max-h-[92vh] my-auto animate-in zoom-in-95 duration-150"
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-4 sm:p-5 bg-gradient-to-r from-[#122B5E] via-[#0D214D] to-[#0B1D47] border-b border-[#1C3C7E] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#2F6FD8]/15 border border-[#2F6FD8]/30 text-[#2F6FD8] flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    Modifica Dati Personali
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#193776] text-[#8CB8DE] border border-[#27499A]">
                    {getRoleLabel(user.role)}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {user.email}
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

          {/* Navigation Tabs: avvolge su più righe invece di scorrere oltre il bordo della
              finestra, così tutte le schede restano sempre visibili e raggiungibili.
              Per collaboratori e clienti l'unica funzione disponibile è la modifica password,
              quindi la barra delle schede (superflua con una sola voce) non viene mostrata. */}
          {!isRestrictedRole && (
          <div className="flex flex-wrap border-b border-[#1B3B7C] bg-[#091A3E] px-2 sm:px-4 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('dati')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === 'dati'
                  ? 'border-[#2F6FD8] text-[#A9C6F5]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Dati Personali</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('password')}
              className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === 'password'
                  ? 'border-[#2F6FD8] text-[#A9C6F5]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Modifica Password</span>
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
                      Nome e cognome <span className="text-rose-400">*</span>
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={e => setName(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-[#2F6FD8] focus:ring-1 focus:ring-[#2F6FD8] outline-none transition"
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
                        className="w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border border-slate-800 bg-[#071431] text-slate-400 cursor-not-allowed outline-none"
                      />
                      <Lock className="w-4 h-4 text-slate-600 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    </div>
                    <p className="text-[10.5px] text-slate-400">
                      L'indirizzo email funge da chiave univoca e login di accesso. Il dato non è modificabile.
                    </p>
                  </div>

                  {/* Profile Metadata Details */}
                  <div className="p-3 rounded-xl bg-[#091A3E] border border-[#1B3B7C] space-y-2 text-xs">
                    <div>
                      <span className="text-slate-400 text-[11px] block">Data Creazione Profilo:</span>
                      <span className="font-mono text-slate-200">
                        {user.createdAt ? new Date(user.createdAt).toLocaleDateString('it-IT') : 'N/D'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#2F6FD8] hover:bg-[#265DBA] text-slate-950 flex items-center gap-2 transition cursor-pointer shadow-md"
                  >
                    <Save className="w-4 h-4" />
                    <span>Salva Dati Personali</span>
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
                      className="w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-[#2F6FD8] focus:ring-1 focus:ring-[#2F6FD8] outline-none transition"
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
                <div className="p-3 rounded-xl bg-[#08173A] border border-[#1B3B7C] space-y-2">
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
                          : 'border-slate-700 focus:border-[#2F6FD8] focus:ring-[#2F6FD8]'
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
                        ? 'bg-[#2F6FD8] hover:bg-[#265DBA] text-white cursor-pointer shadow-md'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Aggiorna Password Personale</span>
                  </button>
                </div>
              </form>
            )}

          </div>

          {/* Footer */}
          <div className="p-3 sm:p-4 bg-[#081636] border-t border-[#1B3B7C] flex items-center justify-between text-xs text-slate-400 shrink-0">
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
    </>
  );
};
