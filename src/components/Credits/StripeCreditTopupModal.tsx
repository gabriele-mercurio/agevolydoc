import React, { useState, useEffect } from 'react';
import {
  X,
  Coins,
  CreditCard,
  ShieldCheck,
  Check,
  AlertCircle,
  Loader2,
  Clock,
  Receipt,
  ArrowRight,
  Building,
  Sliders,
  Plus,
  Minus,
  ExternalLink,
  RefreshCw,
  FileWarning
} from 'lucide-react';
import { AppUser, CreditPackage } from '../../types';
import {
  DEFAULT_CREDIT_PACKAGES,
  calcolaPrezzoCrediti,
  rechargeCreditsForConsultant,
  isBillingDataComplete
} from '../../utils/creditsManager';
import { auth } from '../../firebase';

// Le rotte Stripe richiedono una sessione Firebase autenticata (verificata lato server): senza
// un idToken valido l'acquisto crediti viene rifiutato con 401. Alcuni account (creati da un
// admin/altro consulente senza passare da una registrazione email+password) non hanno una vera
// sessione Firebase attiva: in quel caso occorre ri-accedere con email e password.
async function stripeAuthHeaders(): Promise<Record<string, string>> {
  const idToken = await auth.currentUser?.getIdToken();
  return idToken ? { Authorization: `Bearer ${idToken}` } : {};
}

const SESSION_REQUIRED_MESSAGE = 'Per acquistare crediti online e\' necessaria una sessione autenticata con email e password. Esci e accedi nuovamente inserendo email e password per attivare la sessione sicura, poi riprova.';

interface StripeCreditTopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AppUser;
  allUsers: AppUser[];
  onUpdateUser: (updatedUser: AppUser) => void;
  onSuccessToast?: (msg: string) => void;
  // Invoked when the user must complete billing data before proceeding with the purchase
  onRequireBillingData: () => void;
}

export const StripeCreditTopupModal: React.FC<StripeCreditTopupModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  allUsers,
  onUpdateUser,
  onSuccessToast,
  onRequireBillingData
}) => {
  const [packages, setPackages] = useState<CreditPackage[]>(DEFAULT_CREDIT_PACKAGES);
  const [selectionMode, setSelectionMode] = useState<'preset' | 'custom'>('preset');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('pack_100');
  const [customCredits, setCustomCredits] = useState<number>(2000);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isVerifyingSession, setIsVerifyingSession] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Track active checkout session to provide new-tab link & auto-poll
  const [activeCheckoutSession, setActiveCheckoutSession] = useState<{
    url: string;
    sessionId: string;
    credits: number;
    price: number;
  } | null>(null);

  const [successInfo, setSuccessInfo] = useState<{
    creditsAdded: number;
    newTotal: number;
    amountPaid: number;
    isSimulated?: boolean;
  } | null>(null);

  // Applica localmente il risultato di un pagamento gia' confermato dal server (Stripe webhook
  // per le sessioni reali, endpoint verify-session per quelle simulate in sandbox). I valori di
  // crediti/importo vengono presi dalla risposta del server (mai dalla cache locale
  // pre-acquisto), e se il server indica un saldo autoritativo gia' scritto su Firestore
  // (currentCreditsBalance) lo si usa direttamente invece di ri-aggiungere i crediti in locale,
  // evitando un doppio accredito quando webhook/polling/verifica manuale si sovrappongono.
  const applyConfirmedPayment = (
    data: any,
    session: { sessionId: string; credits: number; price: number },
    isSimulated: boolean
  ) => {
    const credits = typeof data.credits === 'number' && data.credits > 0 ? data.credits : session.credits;
    const price = typeof data.amountTotal === 'number' ? data.amountTotal : session.price;
    const authoritativeNewBalance = typeof data.currentCreditsBalance === 'number' ? data.currentCreditsBalance : undefined;

    const rechargeRes = rechargeCreditsForConsultant({
      consultantId: currentUser.id,
      creditsToAdd: credits,
      amountPaidEuros: price,
      paymentReference: session.sessionId,
      packageName: `+${credits} crediti`,
      allUsers,
      onUpdateUser,
      authoritativeNewBalance,
      notes: `Ricarica Stripe: +${credits} crediti (${price.toFixed(2)} € - Operazione non soggetta a IVA ex L. 190/2014) [Rif: ${session.sessionId}]`
    });

    if (rechargeRes.success) {
      setSuccessInfo({
        creditsAdded: credits,
        newTotal: rechargeRes.newBalance,
        amountPaid: price,
        isSimulated
      });
      setActiveCheckoutSession(null);
      if (onSuccessToast && !rechargeRes.alreadyProcessed) {
        onSuccessToast(`Ricarica completata! +${credits} crediti accreditati con successo.`);
      }
    } else {
      setErrorMessage(rechargeRes.error || 'Errore durante l\'accredito dei crediti.');
    }
  };

  // Fetch server Stripe config on modal open
  useEffect(() => {
    if (!isOpen) {
      setSuccessInfo(null);
      setErrorMessage(null);
      setActiveCheckoutSession(null);
      return;
    }

    let isMounted = true;
    fetch('/api/stripe/config')
      .then(res => res.json())
      .then(data => {
        if (isMounted && data.success && Array.isArray(data.packages) && data.packages.length > 0) {
          setPackages(data.packages);
        }
      })
      .catch(err => {
        console.warn('Errore lettura config Stripe:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Automatic background polling when an active checkout session is waiting for payment
  useEffect(() => {
    if (!activeCheckoutSession || successInfo) return;

    let isSubscribed = true;
    const interval = setInterval(async () => {
      try {
        const headers = await stripeAuthHeaders();
        const res = await fetch(`/api/stripe/verify-session?session_id=${encodeURIComponent(activeCheckoutSession.sessionId)}`, { headers });
        const data = await res.json();
        if (isSubscribed && data.success && data.paid) {
          clearInterval(interval);
          applyConfirmedPayment(data, activeCheckoutSession, /* isSimulated */ !!data.isSimulated);
        }
      } catch (pollErr) {
        console.warn('Verifica automatica sessione:', pollErr);
      }
    }, 1000);

    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeCheckoutSession, successInfo, currentUser.id, allUsers, onUpdateUser, onSuccessToast]);

  if (!isOpen) return null;

  const currentCredits = typeof currentUser.credits === 'number' ? currentUser.credits : 1000;

  // Selected preset package
  const selectedPreset = packages.find(p => p.id === selectedPackageId) || packages[2] || packages[0];

  const MIN_CUSTOM_CREDITS = 100;
  const MAX_CUSTOM_CREDITS = 100000;

  // Custom calculation - il minimo di 100 e' applicato qui indipendentemente dal fatto che
  // l'utente abbia perso il focus dal campo (handleCustomCreditsBlur) prima di confermare
  // l'acquisto, cosi' il valore realmente addebitato non puo' mai scendere sotto la soglia.
  const customCalculation = calcolaPrezzoCrediti(Math.max(MIN_CUSTOM_CREDITS, customCredits));

  // Determine active purchase attributes based on mode
  const isCustom = selectionMode === 'custom';
  const activeCredits = isCustom ? customCalculation.crediti : selectedPreset.credits;
  const activePrice = isCustom ? customCalculation.prezzoFinaleEuro : selectedPreset.priceEuros;
  const activeUnitCost = isCustom
    ? customCalculation.costoUnitarioEffettivo
    : (selectedPreset.priceEuros / selectedPreset.credits);

  // Durante la digitazione non forziamo il minimo di 100: bloccarlo ad ogni carattere renderebbe
  // impossibile digitare un valore come "150" (si fermerebbe su "100" al primo tasto). Il minimo
  // viene applicato solo alla perdita del focus (handleCustomCreditsBlur) o dai pulsanti -/+ che
  // agiscono su uno step discreto (handleCustomCreditsStep).
  const handleCustomCreditsChange = (val: number) => {
    const validVal = Math.max(1, Math.min(MAX_CUSTOM_CREDITS, Math.round(val || 1)));
    setCustomCredits(validVal);
    setSelectionMode('custom');
  };

  const handleCustomCreditsStep = (delta: number) => {
    const validVal = Math.max(MIN_CUSTOM_CREDITS, Math.min(MAX_CUSTOM_CREDITS, Math.round(customCredits + delta)));
    setCustomCredits(validVal);
    setSelectionMode('custom');
  };

  const handleCustomCreditsBlur = () => {
    if (customCredits < MIN_CUSTOM_CREDITS) {
      setCustomCredits(MIN_CUSTOM_CREDITS);
    }
  };

  // I dati di fatturazione non sono richiesti alla registrazione, ma diventano condizione
  // bloccante al primo acquisto di crediti: senza di essi non è possibile emettere la fattura
  // elettronica via SDI/PEC (vedi footer "Fattura elettronica inviata automaticamente via SDI").
  const billingDataComplete = isBillingDataComplete(currentUser);

  const handleProceedCheckout = async () => {
    if (!billingDataComplete) {
      onRequireBillingData();
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);

    // Pre-open new tab synchronously on user click to prevent browser popup blockers from blocking Stripe
    let stripeWindow: Window | null = null;
    try {
      stripeWindow = window.open('about:blank', '_blank');
    } catch {
      // In case window.open is restricted, we provide fallback link in UI
    }

    try {
      const payload = isCustom
        ? {
            customCredits: activeCredits,
            consultantEmail: currentUser.email,
            consultantName: currentUser.name,
            returnOrigin: window.location.origin
          }
        : {
            packageId: selectedPreset.id,
            consultantEmail: currentUser.email,
            consultantName: currentUser.name,
            returnOrigin: window.location.origin
          };

      const authHeaders = await stripeAuthHeaders();
      if (!authHeaders.Authorization) {
        if (stripeWindow && !stripeWindow.closed) stripeWindow.close();
        setErrorMessage(SESSION_REQUIRED_MESSAGE);
        setIsLoading(false);
        return;
      }

      const res = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(payload)
      });

      if (res.status === 401) {
        if (stripeWindow && !stripeWindow.closed) stripeWindow.close();
        setErrorMessage(SESSION_REQUIRED_MESSAGE);
        setIsLoading(false);
        return;
      }

      const data = await res.json();

      if (data.success && data.url) {
        // Direct pre-opened tab safely to Stripe Checkout URL (avoiding frame restrictions)
        if (stripeWindow && !stripeWindow.closed) {
          stripeWindow.location.href = data.url;
        } else {
          try {
            window.open(data.url, '_blank');
          } catch {
            // Popup blocker prevented auto-open, button in UI will allow manual click
          }
        }

        // Set active session state so the modal transitions to the checkout status view
        setActiveCheckoutSession({
          url: data.url,
          sessionId: data.sessionId,
          credits: activeCredits,
          price: activePrice
        });
        return;
      }

      // If Stripe returned error or test simulation fallback
      if (stripeWindow && !stripeWindow.closed) {
        stripeWindow.close();
      }

      // If server requires secret key or allows sandbox simulation fallback: the credit grant
      // itself happens server-side (verify-session resolves the sim_ id against its own ledger
      // and credits Firestore atomically/once), never by trusting activeCredits/activePrice
      // computed locally before the "purchase" — that was the critical vulnerability.
      if ((data.requiresSecretKey || data.canSimulate) && data.simulatedSessionId) {
        try {
          const verifyRes = await fetch(`/api/stripe/verify-session?session_id=${encodeURIComponent(data.simulatedSessionId)}`, {
            headers: authHeaders
          });
          const verifyData = await verifyRes.json();
          if (verifyData.success && verifyData.paid) {
            applyConfirmedPayment(
              verifyData,
              { sessionId: data.simulatedSessionId, credits: activeCredits, price: activePrice },
              true
            );
          } else {
            setErrorMessage(verifyData.error || 'Errore durante l\'accredito simulato dei crediti.');
          }
        } catch (simErr: any) {
          setErrorMessage(simErr?.message || 'Errore durante l\'accredito simulato dei crediti.');
        }
      } else {
        setErrorMessage(data.error || 'Impossibile completare la richiesta a Stripe.');
      }
    } catch (err: any) {
      if (stripeWindow && !stripeWindow.closed) {
        stripeWindow.close();
      }
      console.error('Checkout error:', err);
      setErrorMessage(err?.message || 'Errore di connessione con il gateway di pagamento Stripe.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualVerify = async () => {
    if (!activeCheckoutSession) return;
    setIsVerifyingSession(true);
    setErrorMessage(null);
    try {
      const authHeaders = await stripeAuthHeaders();
      if (!authHeaders.Authorization) {
        setErrorMessage(SESSION_REQUIRED_MESSAGE);
        setIsVerifyingSession(false);
        return;
      }
      const res = await fetch(`/api/stripe/verify-session?session_id=${encodeURIComponent(activeCheckoutSession.sessionId)}`, {
        headers: authHeaders
      });
      if (res.status === 401) {
        setErrorMessage(SESSION_REQUIRED_MESSAGE);
        return;
      }
      const data = await res.json();
      if (data.success && data.paid) {
        applyConfirmedPayment(data, activeCheckoutSession, !!data.isSimulated);
        if (onSuccessToast) {
          onSuccessToast(`Pagamento confermato! +${activeCheckoutSession.credits} crediti accreditati al tuo Studio.`);
        }
      } else {
        setErrorMessage('La sessione di pagamento non risulta ancora conclusa su Stripe. Se hai appena completato il pagamento, attendi qualche secondo e riprova.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Impossibile verificare lo stato del pagamento.');
    } finally {
      setIsVerifyingSession(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        id="modal-stripe-credit-topup"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200"
      >
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white p-4 sm:p-5 border-b border-slate-700 flex items-center justify-between relative">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shrink-0 shadow-md font-bold">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-bold text-white tracking-tight">
                  Ricarica Crediti Operativi
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  <CreditCard className="w-3 h-3" />
                  Stripe Checkout
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  <Clock className="w-3 h-3" />
                  Validità 36 Mesi
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title="Chiudi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {successInfo ? (
            /* Success confirmation screen */
            <div className="py-8 px-4 text-center space-y-5 animate-in fade-in duration-300">
              <div className="w-16 h-16 rounded-2xl bg-emerald-100 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
                <Check className="w-8 h-8 stroke-[2.5]" />
              </div>

              <div>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <h4 className="text-xl font-bold text-slate-900">
                    Ricarica Effettuata con Successo!
                  </h4>
                  {successInfo.isSimulated && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      TEST SANDBOX · Nessun pagamento reale
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
                  {successInfo.isSimulated
                    ? 'Simulazione completata: Stripe non è ancora configurato con una Secret Key sul server, quindi nessun importo reale è stato addebitato. I crediti sono stati accreditati solo a scopo di test.'
                    : 'I crediti sono stati accreditati immediatamente nel portafoglio del tuo Studio con decorrenza e validità garantita di 36 mesi.'}
                </p>
              </div>

              <div className="max-w-md mx-auto bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-2.5">
                <div className="flex justify-between items-center text-xs pb-2 border-b border-slate-200">
                  <span className="text-slate-500">Crediti Aggiunti:</span>
                  <span className="font-bold text-emerald-600 text-sm">+{successInfo.creditsAdded} crediti</span>
                </div>
                <div className="flex justify-between items-center text-xs pb-2 border-b border-slate-200">
                  <span className="text-slate-500">Nuovo Saldo Totale:</span>
                  <span className="font-mono font-bold text-indigo-700 text-sm">{successInfo.newTotal} crediti</span>
                </div>
                <div className="flex justify-between items-center text-xs pb-2 border-b border-slate-200">
                  <span className="text-slate-500">Importo Corrisposto:</span>
                  <span className="font-semibold text-slate-900">{successInfo.amountPaid.toFixed(2)} €</span>
                </div>
                <div className="text-[11px] text-slate-500 italic pt-1">
                  Operazione non soggetta a IVA ex Legge 190/2014 (commi 54-89)
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition shadow-sm cursor-pointer"
              >
                Torna all&apos;Area di Lavoro
              </button>
            </div>
          ) : activeCheckoutSession ? (
            /* Active Stripe Checkout screen (Stripe opened in a new tab) */
            <div className="py-6 px-4 text-center space-y-5 animate-in fade-in duration-300">
              <div className="w-14 h-14 rounded-2xl bg-amber-100 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto shadow-sm animate-pulse">
                <CreditCard className="w-7 h-7" />
              </div>

              <div>
                <h4 className="text-lg sm:text-xl font-bold text-slate-900">
                  Pagamento Protetto in Corso su Stripe
                </h4>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-lg mx-auto">
                  La sessione sicura di pagamento è stata aperta in una nuova scheda del browser per conformità ai protocolli di sicurezza SSL e 3D Secure di Stripe.
                </p>
              </div>

              <div className="max-w-md mx-auto bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-3">
                <div className="flex justify-between items-center text-xs pb-2 border-b border-slate-200">
                  <span className="text-slate-500">Ricarica richiesta:</span>
                  <span className="font-bold text-slate-900">+{activeCheckoutSession.credits} crediti</span>
                </div>
                <div className="flex justify-between items-center text-xs pb-2 border-b border-slate-200">
                  <span className="text-slate-500">Importo da pagare:</span>
                  <span className="font-bold text-indigo-700 text-sm">{activeCheckoutSession.price.toFixed(2)} €</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200/50">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-amber-600" />
                  <span>In attesa di conferma del pagamento. Questa pagina si aggiornerà automaticamente non appena completato.</span>
                </div>
              </div>

              {/* Action Buttons for Active Session */}
              <div className="max-w-md mx-auto space-y-3">
                <a
                  href={activeCheckoutSession.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-bold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 transition shadow-md hover:shadow-amber-500/20 active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Apri la Pagina di Pagamento Stripe ({activeCheckoutSession.price.toFixed(2)} €)</span>
                </a>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveCheckoutSession(null)}
                    className="flex-1 py-2 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                  >
                    Torna alle Opzioni
                  </button>

                  <button
                    type="button"
                    onClick={handleManualVerify}
                    disabled={isVerifyingSession}
                    className="flex-1 py-2 px-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    {isVerifyingSession ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Verifica in corso...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Verifica Saldo</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div className="max-w-md mx-auto p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5 text-left">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="flex-1">{errorMessage}</div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Studio & Wallet Quick Summary */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center font-bold shrink-0">
                    <Building className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Studio: {currentUser.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Email di fatturazione: {currentUser.email}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 bg-white px-3 py-1 rounded-lg border border-slate-200 shadow-2xs">
                  <span className="text-[11px] text-slate-500 font-medium">Saldo attuale:</span>
                  <div className="flex items-center gap-1 text-amber-600 font-mono font-bold text-sm">
                    <Coins className="w-3.5 h-3.5" />
                    <span>{currentCredits}</span>
                    <span className="text-[10px] text-slate-600 font-normal">crediti</span>
                  </div>
                </div>
              </div>

              {/* Billing Data Required Gate: acquisto bloccato finché non sono compilati i
                  Dati di Fatturazione (non richiesti alla registrazione, ma obbligatori qui) */}
              {!billingDataComplete && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                  <FileWarning className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-1.5">
                    <p className="font-bold text-amber-950">Dati di Fatturazione mancanti</p>
                    <p className="text-amber-800">
                      Per acquistare crediti è necessario completare prima i Dati di Fatturazione (Ragione Sociale, Partita IVA, Codice Fiscale, indirizzo e Codice Destinatario SDI o PEC), necessari per l'emissione della fattura elettronica.
                    </p>
                    <button
                      type="button"
                      onClick={onRequireBillingData}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Completa Dati di Fatturazione</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Error banner if any */}
              {errorMessage && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="flex-1">{errorMessage}</div>
                </div>
              )}

              {/* Predefined Recharge Options */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  Opzioni Predefinite
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {packages.map(pkg => {
                    const isSelected = !isCustom && pkg.id === selectedPackageId;
                    const unitCost = pkg.priceEuros / pkg.credits;
                    return (
                      <div
                        key={pkg.id}
                        id={`option-${pkg.id}`}
                        onClick={() => {
                          setSelectedPackageId(pkg.id);
                          setSelectionMode('preset');
                        }}
                        className={`rounded-xl p-3.5 border transition cursor-pointer flex flex-col justify-between text-left ${
                          isSelected
                            ? 'bg-amber-500/10 border-amber-500 shadow-sm ring-2 ring-amber-500/25'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="text-lg sm:text-xl font-black text-slate-950 tracking-tight">
                            +{pkg.credits} crediti
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />}
                        </div>

                        <div className="mt-3 pt-2 border-t border-slate-100">
                          <div className="text-sm sm:text-base font-bold text-slate-900">
                            {pkg.priceEuros.toFixed(2)} €
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {unitCost.toFixed(2)} € / credito
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Custom Credit Box */}
              <div 
                id="box-custom-credits"
                onClick={() => setSelectionMode('custom')}
                className={`rounded-xl p-4 border transition cursor-pointer ${
                  isCustom
                    ? 'bg-amber-500/10 border-amber-500 shadow-sm ring-2 ring-amber-500/25'
                    : 'bg-slate-50/80 border-slate-200 hover:border-slate-300 hover:bg-slate-100/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center ${isCustom ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-slate-200 text-slate-600'}`}>
                      <Sliders className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Oppure inserisci una quantità personalizzata di crediti
                    </span>
                  </div>
                  {isCustom && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full">
                      <Check className="w-3 h-3" />
                      Attivo
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  {/* Input Controls */}
                  <div className="sm:col-span-6 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCustomCreditsStep(-100);
                      }}
                      className="w-9 h-9 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer shadow-2xs"
                      title="-100 crediti"
                    >
                      <Minus className="w-4 h-4" />
                    </button>

                    <div className="relative flex-1">
                      <input
                        type="number"
                        id="input-custom-credits"
                        min="100"
                        max="100000"
                        step="50"
                        value={customCredits}
                        onChange={(e) => handleCustomCreditsChange(Number(e.target.value))}
                        onFocus={() => setSelectionMode('custom')}
                        onBlur={handleCustomCreditsBlur}
                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-center text-base font-black text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 shadow-inner"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-medium pointer-events-none">
                        crediti
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCustomCreditsStep(100);
                      }}
                      className="w-9 h-9 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer shadow-2xs"
                      title="+100 crediti"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Calculated Price & Unit Cost Output */}
                  <div className="sm:col-span-6 bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-around text-center shadow-2xs">
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        Numero Crediti
                      </div>
                      <div className="text-base font-black text-slate-950">
                        +{customCalculation.crediti} crediti
                      </div>
                    </div>
                    <div className="w-px h-8 bg-slate-200" />
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        Costo
                      </div>
                      <div className="text-base font-black text-slate-950">
                        {customCalculation.prezzoFinaleEuro.toFixed(2)} €
                      </div>
                    </div>
                    <div className="w-px h-8 bg-slate-200" />
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">
                        Costo Unitario
                      </div>
                      <div className="text-xs font-bold text-amber-700 font-mono">
                        {customCalculation.costoUnitarioEffettivo.toFixed(2)} € / credito
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Order Summary & Pricing Breakdown */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-slate-900 pb-2 border-b border-slate-200">
                  <span>Riepilogo Ricarica Selezionata</span>
                  <span className="text-amber-600 font-bold">+{activeCredits} Crediti Operativi</span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-baseline">
                    <span className="text-slate-600">Imponibile:</span>
                    <span className="font-semibold text-slate-900 text-sm">{activePrice.toFixed(2)} €</span>
                  </div>

                  <div className="text-[11px] text-slate-600 bg-amber-50/80 border border-amber-200/60 rounded-lg px-2.5 py-1.5">
                    Operazione non soggetta a IVA ex Legge 190/2014 (commi 54-89)
                  </div>

                  <div className="flex justify-between items-baseline text-sm font-bold text-slate-950 pt-2 border-t border-slate-200">
                    <span>Totale da corrispondere:</span>
                    <span className="text-lg font-black text-indigo-700">{activePrice.toFixed(2)} €</span>
                  </div>
                </div>

                {/* Features & Guarantees */}
                <div className="pt-2.5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Accredito istantaneo nel portafoglio dello Studio</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Validità garantita 36 mesi dalla data di accredito</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Consumo FIFO sui moduli De Minimis, MCC, SIMEST e Check-list</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Tariffa unitaria applicata: {activeUnitCost.toFixed(2)} € / credito</span>
                  </div>
                </div>
              </div>

              {/* Stripe Trust & Security */}
              <div className="bg-indigo-50/60 border border-indigo-100 rounded-xl p-3 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                <div className="text-xs text-indigo-950 space-y-0.5">
                  <div className="font-bold flex items-center gap-2">
                    <span>Pagamento Protetto e Crittografato con Stripe</span>
                    <span className="text-[10px] bg-indigo-200/70 text-indigo-800 px-1.5 py-0.2 rounded font-mono font-medium">SSL 256-bit</span>
                  </div>
                  <p className="text-[11px] text-indigo-800">
                    Accettiamo tutte le principali carte di credito e debito (Visa, Mastercard, Maestro, American Express), Apple Pay e Google Pay.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        {!successInfo && !activeCheckoutSession && (
          <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-slate-400" />
              <span>Fattura elettronica inviata automaticamente via SDI</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isLoading}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
              >
                Annulla
              </button>

              <button
                type="button"
                id="btn-stripe-checkout-proceed"
                onClick={handleProceedCheckout}
                disabled={isLoading}
                className={`px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md active:scale-[0.98] cursor-pointer flex items-center gap-2 disabled:opacity-50 ${
                  billingDataComplete
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 hover:shadow-amber-500/20'
                    : 'bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200'
                }`}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connessione a Stripe in corso...</span>
                  </>
                ) : billingDataComplete ? (
                  <>
                    <CreditCard className="w-4 h-4" />
                    <span>Procedi al Pagamento ({activePrice.toFixed(2)} €)</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <FileWarning className="w-4 h-4" />
                    <span>Completa i Dati di Fatturazione per procedere</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
