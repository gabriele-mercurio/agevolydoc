import React, { useState } from 'react';
import { Lock, Mail, ArrowRight, Eye, EyeOff, AlertCircle, KeyRound, CheckCircle2, ArrowLeft, Loader2 } from 'lucide-react';
import { AppUser } from '../../types';
import { auth, loginWithEmail, getUserFromFirestore, logoutUser, requestPasswordReset } from '../../firebase';
import { EDI_LOGO } from '../../utils/brandLogo';

interface LoginPageProps {
  onLogin: (user: AppUser) => void;
}

// Messaggi comprensibili per gli errori di Firebase Auth. Credenziali errate ed email inesistente
// hanno lo stesso messaggio, per non rivelare quali indirizzi hanno un account.
function describeAuthError(code: string | undefined): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'Email o password non corretti.';
    case 'auth/user-disabled':
      return 'Questo account è stato disattivato. Contatta l\'amministratore.';
    case 'auth/too-many-requests':
      return 'Troppi tentativi non riusciti. Riprova tra qualche minuto o reimposta la password.';
    case 'auth/network-request-failed':
      return 'Connessione non riuscita. Controlla la rete e riprova.';
    case 'auth/operation-not-allowed':
      return 'L\'accesso con email e password non è attivo nel progetto Firebase (Authentication > Metodo di accesso).';
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/invalid-api-key':
      return 'Chiave Firebase non valida: controlla VITE_FIREBASE_API_KEY nel file .env e riavvia il server.';
    default:
      return `Accesso non riuscito${code ? ` (${code})` : ''}. Riprova.`;
  }
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const fbUser = await loginWithEmail(email.trim().toLowerCase(), password);
      let profile;
      try {
        profile = await getUserFromFirestore(fbUser.uid);
      } catch (profileErr) {
        // Password corretta ma profilo non leggibile: quasi sempre regole Firestore non pubblicate.
        console.error('Lettura del profilo non riuscita:', profileErr);
        await logoutUser().catch(() => {});
        setError('Accesso riuscito, ma il profilo utente non è leggibile. Verifica di aver pubblicato le regole Firestore (firebase deploy --only firestore:rules).');
        return;
      }
      // Un account Firebase senza profilo (o sospeso) non ha alcun ruolo: nessun accesso.
      if (!profile || profile.status === 'sospeso') {
        await logoutUser();
        setError('Il tuo account non è abilitato. Contatta l\'amministratore.');
        return;
      }
      sessionStorage.removeItem('fa_manual_logout');
      onLogin(profile);
    } catch (err: any) {
      console.error('Accesso non riuscito:', err);
      if (auth.currentUser) await logoutUser().catch(() => {});
      setError(describeAuthError(err?.code));
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      await requestPasswordReset(email);
      setResetSent(true);
    } catch (err: any) {
      // Anche un'email inesistente mostra la conferma: non riveliamo chi ha un account.
      if (err?.code === 'auth/user-not-found') {
        setResetSent(true);
      } else if (err?.code === 'auth/invalid-email' || err?.code === 'auth/missing-email') {
        setError('Inserisci un indirizzo email valido.');
      } else {
        setError(describeAuthError(err?.code));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = (next: 'login' | 'reset') => {
    setMode(next);
    setError(null);
    setResetSent(false);
  };

  const inputClass =
    'w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-[#2B4562] bg-[#0E1B28] text-white placeholder:text-slate-500 focus:border-[#B8862E] focus:ring-1 focus:ring-[#B8862E] outline-none transition';

  return (
    <div className="min-h-screen bg-[#0B1522] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="bg-white rounded-2xl px-6 py-4 mb-4 shadow-lg">
            <img src={EDI_LOGO.dataUrl} alt="EDI Consulting" className="h-12 w-auto" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">EdiGest</h1>
          <p className="text-sm text-slate-400 mt-1">Gestionale per la finanza agevolata</p>
        </div>

        <div className="bg-[#12202F] border border-[#1E3147] rounded-2xl shadow-2xl p-6">
          {error && (
            <div className="mb-4 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-xs font-semibold text-slate-200">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-200">Password</label>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs text-[#E2B968] hover:text-[#F3CD85] hover:underline font-semibold cursor-pointer"
                  >
                    Password dimenticata?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className={`${inputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                    aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#B8862E] hover:bg-[#9E7124] disabled:opacity-60 text-white text-sm font-bold transition cursor-pointer"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                <span>Accedi</span>
              </button>
            </form>
          ) : resetSent ? (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <p className="text-sm text-slate-200">
                Se <strong className="text-white">{email.trim()}</strong> ha un account, riceverai un'email con il link per impostare una nuova password.
              </p>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 text-xs text-[#E2B968] hover:underline font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Torna all'accesso</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              <p className="text-xs text-slate-300">
                Inserisci l'email del tuo account: ti invieremo un link per impostare una nuova password.
              </p>
              <div className="space-y-1.5">
                <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-200">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="reset-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isLoading}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#B8862E] hover:bg-[#9E7124] disabled:opacity-60 text-white text-sm font-bold transition cursor-pointer"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                <span>Invia link</span>
              </button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Torna all'accesso</span>
              </button>
            </form>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-500 mt-4">
          Gli account vengono creati dall'amministratore.
        </p>
      </div>
    </div>
  );
};
