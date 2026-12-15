import React, { useState } from 'react';
import { 
  KeyRound, 
  Lock, 
  Eye, 
  EyeOff, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldCheck, 
  Sparkles, 
  ArrowRight,
  Info
} from 'lucide-react';
import { AppUser } from '../../types';
import { validateSecurePassword } from '../../firebase';

interface ChangePasswordModalProps {
  user: AppUser;
  isOpen: boolean;
  isForcedFirstLogin?: boolean;
  onSavePassword: (newPassword: string) => void;
  onCancel?: () => void;
  // Solo nel primo accesso obbligato: esce senza cambiare la password (chi è entrato per sbaglio con
  // le credenziali provvisorie di un altro non deve essere costretto a sostituirle).
  onLogout?: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  user,
  isOpen,
  isForcedFirstLogin = false,
  onSavePassword,
  onCancel,
  onLogout,
}) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const pwdValidation = validateSecurePassword(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanPwd = newPassword.trim();
    if (!pwdValidation.isValid) {
      setError('La nuova password non rispetta tutti i criteri di sicurezza richiesti.');
      return;
    }

    if (!passwordsMatch) {
      setError('Le due password inserite non coincidono.');
      return;
    }

    if (user.initialPassword && cleanPwd === user.initialPassword) {
      setError('La nuova password deve essere diversa dalla password provvisoria generata.');
      return;
    }

    onSavePassword(cleanPwd);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-slate-100 animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-blue-900/40 via-indigo-900/30 to-slate-900 border-b border-slate-800 flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center shrink-0">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800/60 mb-1">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>{isForcedFirstLogin ? 'Primo Accesso Richiesto' : 'Aggiornamento Sicurezza'}</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              {isForcedFirstLogin ? 'Imposta Password Personalizzata' : 'Modifica la tua Password'}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Profilo: <span className="text-slate-200 font-semibold">{user.name}</span> ({user.email})
            </p>
          </div>
        </div>

        {/* Content & Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {isForcedFirstLogin && (
            <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-800/60 text-blue-200 text-xs flex items-start gap-2.5">
              <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-white">Benvenuto in Agevoly!</span>
                <p className="mt-0.5 text-slate-300 text-[11px]">
                  Questo è il tuo primo accesso alla piattaforma con password provvisoria. Scegli ora la tua password personalizzata definitiva per accedere al tuo portfolio e a tutte le funzioni.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800/80 text-rose-300 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* New Password */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Nuova Password Personalizzata <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                placeholder="Inserisci nuova password (min. 8 caratteri)"
                value={newPassword}
                onChange={e => {
                  setNewPassword(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Security Criteria Live Checklist */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-[11px] font-bold text-slate-300 block">
              Requisiti di Sicurezza Password:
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
                <span>Almeno un carattere speciale (!@#$%&*?)</span>
              </div>
            </div>
          </div>

          {/* Confirm Password */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Conferma Nuova Password <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                placeholder="Ripeti la nuova password"
                value={confirmPassword}
                onChange={e => {
                  setConfirmPassword(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full pl-10 pr-10 py-2.5 text-xs font-mono rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none transition"
              />
            </div>
          </div>

          {/* Notice for admin visibility as requested */}
          <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              La password scelta sarà registrata e accessibile all'Amministratore per finalità di gestione e assistenza tecnica.
            </span>
          </div>

          {/* Actions */}
          <div className="pt-3 flex items-center justify-end gap-2.5">
            {!isForcedFirstLogin && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                Annulla
              </button>
            )}
            <button
              type="submit"
              className="flex-1 py-2.5 px-4 rounded-xl text-xs font-bold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.99]"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Conferma e Salva Password</span>
            </button>
          </div>
          {isForcedFirstLogin && onLogout && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={onLogout}
                className="text-[11px] font-semibold text-slate-400 hover:text-white underline underline-offset-2 cursor-pointer transition"
              >
                Esci senza cambiare la password
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
