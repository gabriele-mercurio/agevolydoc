import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  Scale, 
  FileText, 
  Check, 
  AlertCircle, 
  CheckCircle2, 
  ChevronDown, 
  ChevronUp, 
  User, 
  Mail, 
  ArrowRight, 
  LogOut, 
  Loader2, 
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { AppUser } from '../../types';
import { validateVatNumber, checkVatExists, saveRegisteredVatToFirestore } from '../../firebase';
import { 
  CONTRACT_SECTIONS, 
  TERMS_DECLARATION_INTRO, 
  SPECIFIC_CLAUSES_DECLARATION, 
  TERMS_VERSION 
} from '../../constants/termsAndConditions';
import { TermsAndConditionsModal } from './TermsAndConditionsModal';

export interface B2BOnboardingModalProps {
  isOpen: boolean;
  currentUser: AppUser;
  allUsers: AppUser[];
  onComplete: (updatedUser: AppUser) => Promise<void> | void;
  onLogout: () => void;
}

export const B2BOnboardingModal: React.FC<B2BOnboardingModalProps> = ({
  isOpen,
  currentUser,
  allUsers,
  onComplete,
  onLogout,
}) => {
  // Form state - exactly matching ordinary registration
  const [regName, setRegName] = useState(() => {
    const raw = currentUser.name || '';
    // Se il nome corrente e' solo un placeholder (es. coincide con l'email), non precompilarlo:
    // l'utente deve inserire la vera Ragione Sociale/Nome e Cognome.
    if (!raw || raw.includes('@')) {
      return '';
    }
    return raw;
  });

  const [regVat, setRegVat] = useState(currentUser.partitaIva || '');
  const [vatError, setVatError] = useState<string | null>(null);
  const [isCheckingVat, setIsCheckingVat] = useState(false);

  // Contract Approvals state (identical to ordinary registration)
  const [regAcceptTerms, setRegAcceptTerms] = useState(Boolean(currentUser.termsAcceptedAt));
  const [regAcceptSpecificClauses, setRegAcceptSpecificClauses] = useState(Boolean(currentUser.specificClausesAcceptedAt));
  const [isTermsAccordionOpen, setIsTermsAccordionOpen] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Validate VAT in real-time
  const vatValidation = validateVatNumber(regVat);

  useEffect(() => {
    const rawVat = regVat.trim().replace(/[\s-]/g, '').toUpperCase();
    if (!rawVat) {
      setVatError(null);
      setIsCheckingVat(false);
      return;
    }

    const val = validateVatNumber(rawVat);
    if (!val.isValid) {
      setVatError(val.error || 'Formato Partita IVA non valido.');
      setIsCheckingVat(false);
      return;
    }

    let isCancelled = false;
    setIsCheckingVat(true);
    setVatError(null);

    const timer = setTimeout(async () => {
      try {
        const dup = await checkVatExists(rawVat, allUsers, currentUser.id, currentUser.email);
        if (isCancelled) return;
        const existingEmail = (dup.existingData?.userEmail || dup.existingData?.email || '').trim().toLowerCase();
        const isOwn = 
          dup.isOwnVat || 
          (existingEmail && existingEmail === currentUser.email.toLowerCase()) ||
          currentUser.role === 'admin' ||
          currentUser.email.toLowerCase() === 'c.gabriele@gmail.com' ||
          (dup.existingData && (dup.existingData.userId === currentUser.id || dup.existingData.id === currentUser.id));

        if (dup.exists && !isOwn) {
          setVatError(dup.message || 'Questa Partita IVA risulta già registrata nella piattaforma.');
        } else {
          setVatError(null);
        }
      } catch (err) {
        if (!isCancelled) {
          setVatError(null);
        }
      } finally {
        if (!isCancelled) {
          setIsCheckingVat(false);
        }
      }
    }, 350);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [regVat, allUsers, currentUser.id, currentUser.email]);

  if (!isOpen || currentUser.role !== 'consulente') return null;

  const isRegistrationValid = 
    regName.trim().length >= 2 &&
    vatValidation.isValid &&
    !vatError &&
    !isCheckingVat &&
    regAcceptTerms &&
    regAcceptSpecificClauses &&
    !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = regName.trim();
    if (!cleanName || cleanName.length < 2) {
      setFormError('Inserisci la Ragione Sociale o Denominazione dello Studio.');
      return;
    }

    const cleanVat = regVat.trim().replace(/[\s-]/g, '').toUpperCase();
    const val = validateVatNumber(cleanVat);
    if (!val.isValid) {
      setFormError(val.error || 'Partita IVA non valida.');
      return;
    }

    if (!regAcceptTerms) {
      setFormError('È necessaria l\'accettazione delle Condizioni Generali di Contratto per procedere.');
      return;
    }

    if (!regAcceptSpecificClauses) {
      setFormError('È necessaria l\'approvazione specifica delle clausole ai sensi degli artt. 1341 e 1342 C.C. (Art. 10) per procedere.');
      return;
    }

    setIsSubmitting(true);
    try {
      const dup = await checkVatExists(cleanVat, allUsers, currentUser.id, currentUser.email);
      const existingEmail = (dup.existingData?.userEmail || dup.existingData?.email || '').trim().toLowerCase();
      const isOwn = 
        dup.isOwnVat || 
        (existingEmail && existingEmail === currentUser.email.toLowerCase()) ||
        currentUser.role === 'admin' ||
        currentUser.email.toLowerCase() === 'c.gabriele@gmail.com' ||
        (dup.existingData && (dup.existingData.userId === currentUser.id || dup.existingData.id === currentUser.id));

      if (dup.exists && !isOwn) {
        setFormError(dup.message || 'Questa Partita IVA risulta già registrata da un altro studio.');
        setIsSubmitting(false);
        return;
      }

      const now = new Date().toISOString();
      const updatedUser: AppUser = {
        ...currentUser,
        name: cleanName,
        partitaIva: cleanVat,
        isB2BVerified: true,
        b2bVerifiedAt: now,
        termsAcceptedAt: now,
        termsVersion: TERMS_VERSION,
        specificClausesAcceptedAt: now,
        role: currentUser.role === 'admin' ? 'admin' : 'consulente',
        credits: currentUser.credits ?? 500,
        creditLots: currentUser.creditLots && currentUser.creditLots.length > 0 
          ? currentUser.creditLots 
          : [{
              id: `lot_${Date.now()}`,
              consultantId: currentUser.id,
              initialCredits: 500,
              remainingCredits: 500,
              creditedAt: now,
              expiresAt: new Date(Date.now() + 36 * 30 * 24 * 60 * 60 * 1000).toISOString(),
              sourceType: 'iscrizione',
              description: 'Crediti di Benvenuto Registrazione Studio B2B',
              notes: 'Bonus iniziale di registrazione'
            }],
        mustChangePassword: false,
        status: 'attivo',
        lastLoginAt: now,
      };

      try {
        await saveRegisteredVatToFirestore(
          cleanVat,
          currentUser.id,
          currentUser.email,
          cleanName
        );
      } catch (vatErr) {
        console.warn('Warning saving VAT to registered_vats index:', vatErr);
      }

      await onComplete(updatedUser);
    } catch (err: any) {
      console.error('Error completing B2B onboarding:', err);
      setFormError(err.message || 'Si è verificato un errore durante il salvataggio dei dati dello Studio.');
      setIsSubmitting(false);
    }
  };

  return (
    <div 
      id="b2b-onboarding-modal-overlay"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-[#040B12]/85 backdrop-blur-md overflow-y-auto"
    >
      <div 
        id="b2b-onboarding-card"
        className="w-full max-w-xl bg-gradient-to-b from-[#0F1E2E] via-[#0D1926] to-[#0A141F] rounded-2xl border border-[#25425F] shadow-2xl shadow-black/80 overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Top Gold Ribbon */}
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-[#B8862E] to-amber-600" />

        <div className="p-5 sm:p-7 space-y-5">
          {/* Header */}
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#B8862E] shrink-0" />
              <span>Registrazione Consulente</span>
            </h2>
          </div>

          {/* Authenticated Account Banner */}
          <div className="p-3 rounded-xl bg-[#09131D] border border-[#1C3247] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                <User className="w-4 h-4 text-slate-300" />
              </div>
              <div className="min-w-0">
                <div className="text-[10.5px] text-slate-400 font-medium">Account autenticato:</div>
                <div className="text-xs font-mono font-semibold text-white truncate">
                  {currentUser.email}
                </div>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-semibold shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              <span>Verificato</span>
            </div>
          </div>

          {/* Form Error Banner */}
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-snug">{formError}</div>
            </div>
          )}

          {/* Registration Form (identical to ordinary registration, minus the password fields:
              at this point the user is already authenticated, only the business/registration
              data - ragione sociale, P.IVA, termini - is missing) */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. Ragione Sociale / Nome e Cognome */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-200">
                Ragione Sociale / Nome e Cognome <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  placeholder="es. Studio Dott. Mario Rossi o Finanza & Sviluppo S.r.l."
                  value={regName}
                  onChange={e => setRegName(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-[#2B4562] bg-[#0E1B28] text-white placeholder:text-slate-500 focus:border-[#B8862E] outline-none transition"
                />
              </div>
            </div>

            {/* 2. Partita IVA */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-200">
                  Partita IVA <span className="text-rose-400">*</span>
                </label>
                {regVat && (
                  <span className={`text-[10px] font-mono font-semibold ${vatError ? 'text-rose-400' : vatValidation.isValid ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {regVat.replace(/\s+/g, '').length} cifre / caratteri
                  </span>
                )}
              </div>
              <div className="relative">
                <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  maxLength={16}
                  placeholder="es. 01234567890 (11 cifre o CF 16 car.)"
                  value={regVat}
                  onChange={e => {
                    setRegVat(e.target.value.toUpperCase());
                    if (vatError) setVatError(null);
                  }}
                  className={`w-full pl-10 pr-10 py-2 text-xs rounded-xl border bg-[#0E1B28] text-white font-mono placeholder:text-slate-500 outline-none transition uppercase ${
                    vatError 
                      ? 'border-rose-500 focus:border-rose-500' 
                      : vatValidation.isValid 
                        ? 'border-emerald-500/80 focus:border-emerald-500' 
                        : 'border-[#2B4562] focus:border-[#B8862E]'
                  }`}
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {isCheckingVat && (
                    <div className="w-3.5 h-3.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                  )}
                  {!isCheckingVat && vatError && (
                    <AlertCircle className="w-4 h-4 text-rose-400" title={vatError} />
                  )}
                  {!isCheckingVat && !vatError && vatValidation.isValid && (
                    <Check className="w-4 h-4 text-emerald-400" />
                  )}
                </div>
              </div>
              {vatError && (
                <p className="text-[11px] text-rose-400 flex items-center gap-1 mt-1 font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{vatError}</span>
                </p>
              )}
            </div>

            {/* 3. E-mail (utilizzata per l'accesso) */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-200">
                E-mail (utilizzata per l'accesso) <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  readOnly
                  disabled
                  value={currentUser.email || ''}
                  className="w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-[#2B4562] bg-[#0A1521] text-slate-300 cursor-not-allowed outline-none font-mono opacity-90"
                />
              </div>
            </div>

            {/* ========================================================================= */}
            {/* APPROVAL SYSTEM: TERMS OF SERVICE & SPECIFIC CLAUSES (ARTT. 1341-1342 C.C.) */}
            {/* ========================================================================= */}
            <div className="pt-3 pb-1 border-t border-[#253D57]/80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#E7C581] uppercase tracking-wider flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-[#B8862E]" />
                  <span>Condizioni Contrattuali e Termini di Servizio</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsTermsModalOpen(true)}
                  className="text-[11px] text-[#B8862E] hover:text-[#E7C581] underline underline-offset-2 flex items-center gap-1 font-medium transition cursor-pointer"
                >
                  <FileText className="w-3 h-3" />
                  <span>Consulta Testo Integrale</span>
                </button>
              </div>

              {/* Quick Expandable Preview Box */}
              <div className="bg-[#09131D] border border-[#1E3347] rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsTermsAccordionOpen(!isTermsAccordionOpen)}
                  className="w-full px-3 py-2 text-left flex items-center justify-between text-xs text-slate-300 hover:text-white hover:bg-white/5 transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 font-medium truncate">
                    <FileText className="w-3.5 h-3.5 text-[#B8862E] shrink-0" />
                    <span className="truncate">CONDIZIONI GENERALI DI CONTRATTO E TERMINI DI SERVIZIO (Versione 1.0)</span>
                  </span>
                  <span className="text-[10px] text-slate-400 flex items-center gap-1 font-mono shrink-0 ml-2">
                    {isTermsAccordionOpen ? (
                      <>
                        <span>Comprimi</span>
                        <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        <span>Leggi testo</span>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </span>
                </button>

                {isTermsAccordionOpen && (
                  <div className="p-3 border-t border-[#1E3347] bg-[#070F18] max-h-56 overflow-y-auto text-[11px] text-slate-300 space-y-3 leading-relaxed font-sans select-text">
                    <p className="text-white font-semibold italic border-b border-[#1E3347] pb-1.5">
                      {TERMS_DECLARATION_INTRO}
                    </p>

                    <div>
                      <h5 className="font-bold text-[#E7C581] text-xs">
                        {CONTRACT_SECTIONS.header.title}
                      </h5>
                      <p className="text-slate-400 text-[10px]">
                        {CONTRACT_SECTIONS.header.subtitle} ({CONTRACT_SECTIONS.header.version})
                      </p>
                    </div>

                    <div>
                      <h6 className="font-bold text-white mb-1">
                        {CONTRACT_SECTIONS.premisesAndDefinitions.title}
                      </h6>
                      <p className="text-slate-400 text-[10.5px] mb-1">
                        {CONTRACT_SECTIONS.premisesAndDefinitions.intro}
                      </p>
                      <ul className="space-y-1 pl-1">
                        {CONTRACT_SECTIONS.premisesAndDefinitions.definitions.map((d, i) => (
                          <li key={i} className="text-[10.5px]">
                            <strong className="text-slate-200">• &quot;{d.term}&quot;:</strong> {d.desc}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-2 pt-1">
                      {CONTRACT_SECTIONS.articles.map(art => (
                        <div key={art.number} className="p-2 rounded bg-[#0E1A29]/70 border border-[#1B2F44]">
                          <span className="font-bold text-white text-[11px] block">
                            {art.number} – {art.title}
                          </span>
                          <div className="text-[10.5px] text-slate-300 space-y-1 mt-1">
                            {art.content.map((c, ci) => (
                              <p key={ci} className="whitespace-pre-line">{c}</p>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* APPROVAL 1: General Terms of Contract & Terms of Service */}
              <div className={`p-3 rounded-xl border transition ${
                regAcceptTerms 
                  ? 'bg-[#12231A]/70 border-emerald-500/60' 
                  : 'bg-[#0E1B28] border-[#253D57]'
              }`}>
                <label className="flex items-start gap-2.5 cursor-pointer group select-none">
                  <input
                    id="b2b-accept-terms-checkbox"
                    type="checkbox"
                    required
                    checked={regAcceptTerms}
                    onChange={(e) => setRegAcceptTerms(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-[#B8862E] border-slate-600 focus:ring-[#B8862E] cursor-pointer accent-[#B8862E] shrink-0"
                  />
                  <div className="space-y-1">
                    <span className="text-[11.5px] font-semibold text-slate-200 group-hover:text-white leading-snug block">
                      {TERMS_DECLARATION_INTRO} <span className="text-rose-400 font-bold">*</span>
                    </span>
                  </div>
                </label>
              </div>

              {/* APPROVAL 2: ART. 10 - APPROVAZIONE SPECIFICA DELLE CLAUSOLE EX ARTT. 1341 E 1342 C.C. */}
              <div className={`p-3 rounded-xl border transition ${
                regAcceptSpecificClauses 
                  ? 'bg-[#12231A]/70 border-emerald-500/60' 
                  : 'bg-[#0E1B28] border-[#253D57]'
              }`}>
                <label className="flex items-start gap-2.5 cursor-pointer group select-none">
                  <input
                    id="b2b-accept-specific-clauses-checkbox"
                    type="checkbox"
                    required
                    checked={regAcceptSpecificClauses}
                    onChange={(e) => setRegAcceptSpecificClauses(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-[#B8862E] border-slate-600 focus:ring-[#B8862E] cursor-pointer accent-[#B8862E] shrink-0"
                  />
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold text-[#E7C581] uppercase tracking-wide block">
                      ART. 10 – APPROVAZIONE SPECIFICA DELLE CLAUSOLE AI SENSI DEGLI ARTT. 1341 E 1342 C.C. <span className="text-rose-400 font-bold">*</span>
                    </span>
                    <p className="text-[11px] text-slate-200 group-hover:text-white leading-relaxed">
                      {SPECIFIC_CLAUSES_DECLARATION}
                    </p>
                  </div>
                </label>
              </div>

              {/* Approval Status helper */}
              {regAcceptTerms && regAcceptSpecificClauses && (
                <div className="flex items-center gap-1.5 text-[10.5px] text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Condizioni generali e clausole onerose specificamente approvate.</span>
                </div>
              )}
            </div>

            {/* Actions: Submit Button & Logout Button */}
            <div className="space-y-2 pt-1">
              <button
                type="submit"
                disabled={!isRegistrationValid || isSubmitting}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white shadow-lg flex items-center justify-center gap-2 transition active:scale-[0.99] ${
                  isRegistrationValid && !isSubmitting
                    ? 'bg-[#3C6E47] hover:bg-[#325C3B] shadow-[#3C6E47]/20 cursor-pointer'
                    : 'bg-slate-700/60 border border-slate-600/50 text-slate-400 cursor-not-allowed opacity-80'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Registrazione in corso...</span>
                  </>
                ) : (
                  <>
                    <span>Registra Studio e Accedi</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onLogout}
                disabled={isSubmitting}
                className="w-full py-2 px-3 rounded-xl border border-slate-700/80 hover:bg-slate-800/80 text-slate-400 hover:text-white text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
                <span>Disconnetti ed Esci</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Full Terms & Conditions Modal */}
      <TermsAndConditionsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
        onAcceptAll={() => {
          setRegAcceptTerms(true);
          setRegAcceptSpecificClauses(true);
          setIsTermsModalOpen(false);
        }}
        isAccepted={regAcceptTerms && regAcceptSpecificClauses}
      />
    </div>
  );
};
