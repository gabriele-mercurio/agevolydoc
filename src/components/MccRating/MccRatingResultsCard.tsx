import React from 'react';
import {
  MccRatingResult,
  MccRatingInput,
  EnterpriseEntity,
  PdfBrandingData
} from '../../types';
import {
  ShieldCheck,
  AlertTriangle,
  TrendingUp,
  Download,
  ArrowUpRight,
  ArrowDownRight,
  Lock,
  Clock,
  RefreshCw,
  XOctagon
} from 'lucide-react';
import { ClientAccessMark } from '../common/ClientAccessMark';
import { generateMccRatingPdfReport } from '../../utils/mccRatingPdfGenerator';
import { getAndamentaleVariationMargin } from '../../utils/mccRatingCalculations';

interface MccRatingBannerProps {
  currentEntity?: EnterpriseEntity;
  input: MccRatingInput;
  result: MccRatingResult;
  // True while the balance sheet / andamentale / prejudicial sections are unlocked for editing.
  // "Conferma e Consolida Valutazione" only appears in this state, once a result is calculable.
  isEditing?: boolean;
  onConfirmAndConsolidate?: () => void;
  pdfBranding?: PdfBrandingData;
  // Richiesta al cliente attualmente in corso (il cliente possiede ancora la sessione): sostituisce
  // PDF/Conferma con l'attesa e l'annullamento, esattamente come nel Calcolo Dimensione d'Impresa.
  hasPendingClientRequest?: boolean;
  clientRequestEmail?: string;
  clientRequestUser?: import('../../types').AppUser;
  onCancelRequest?: () => void;
  // Compilazione sospesa (propria, o bozza inviata dal cliente in attesa di ripresa): tutto
  // bloccato finché non si preme "Riprendi compilazione".
  isFrozen?: boolean;
  frozenBySavedByUserName?: string;
  onResume?: () => void;
  hasSubmittedClientRequest?: boolean;
  // "Sospendi compilazione": presente solo mentre si è davvero in modifica.
  onSuspend?: () => void;
}

function getBadgeColors(isDataComplete: boolean, isEligible: boolean, finalFascia: MccRatingResult['finalFascia']) {
  if (!isDataComplete) {
    return {
      badgeGradient: 'from-[#12202F] to-[#1F3A5F] text-white',
      classBadgeColor: 'bg-[#12202F]/60 text-[#F0F2EF] border-white/20',
    };
  }
  if (finalFascia === 1) {
    return {
      badgeGradient: 'from-[#3C6E47] via-[#2F5637] to-[#1E3B24] text-white',
      classBadgeColor: 'bg-[#1E3B24]/80 text-[#ECF4EE] border-[#88B792]/40',
    };
  }
  if (finalFascia === 2) {
    return {
      badgeGradient: 'from-[#3C6E47] via-[#35613E] to-[#26462C] text-white',
      classBadgeColor: 'bg-[#26462C]/80 text-[#ECF4EE] border-[#88B792]/40',
    };
  }
  if (finalFascia === 3) {
    return {
      badgeGradient: 'from-[#B8862E] via-[#9E7124] to-[#7D5814] text-white',
      classBadgeColor: 'bg-[#7D5814]/80 text-[#F8F3EA] border-[#DEBA78]/40',
    };
  }
  if (finalFascia === 4) {
    return {
      badgeGradient: 'from-[#C25E1A] via-[#A64E12] to-[#803808] text-white',
      classBadgeColor: 'bg-[#803808]/80 text-orange-100 border-orange-300/40',
    };
  }
  if (finalFascia === 5 || !isEligible) {
    return {
      badgeGradient: 'from-red-700 via-rose-800 to-rose-950 text-white',
      classBadgeColor: 'bg-rose-950/80 text-rose-100 border-rose-300/40',
    };
  }
  return {
    badgeGradient: 'from-[#12202F] to-[#1F3A5F] text-white',
    classBadgeColor: 'bg-[#12202F]/80 text-white border-white/20',
  };
}

/**
 * Banner colorato con Classe/Fascia e le azioni principali (PDF, Conferma e Consolida).
 * Reso volutamente compatto (niente riga "Settore...", spostata in MccRatingResultsCard) e
 * renderizzato dal chiamante come fratello diretto di TUTTE le altre sezioni della pagina
 * (bilancio, andamentale, pregiudizievoli), non annidato dentro la card dei risultati:
 * solo così lo sticky resta agganciato per l'intera lunghezza della pagina invece di
 * staccarsi non appena si supera la sola card dei risultati.
 */
export const MccRatingStickyBanner: React.FC<MccRatingBannerProps> = ({
  currentEntity,
  input,
  result,
  isEditing = false,
  onConfirmAndConsolidate,
  pdfBranding,
  hasPendingClientRequest = false,
  clientRequestEmail,
  clientRequestUser,
  onCancelRequest,
  isFrozen = false,
  frozenBySavedByUserName,
  onResume,
  hasSubmittedClientRequest = false,
  onSuspend,
}) => {
  const isDataComplete = result.isComplete && !result.isUnrated;
  const isEligible = isDataComplete && result.isEligible;

  const displayClass = isDataComplete && typeof result.finalClass === 'number'
    ? result.finalClass
    : 'N/D';

  const displayFascia = isDataComplete && typeof result.finalFascia === 'number'
    ? result.finalFascia
    : 'N/D';

  const handleDownloadPdf = () => {
    const entity = currentEntity || {
      id: 'ent_mcc',
      companyName: 'Impresa Valutata',
      vatNumber: input.atecoCode || '-',
      atecoCode: input.atecoCode,
      relationship: 'richiedente',
      isMainApplicant: true,
    };
    generateMccRatingPdfReport({
      company: entity,
      input,
      result,
      branding: pdfBranding,
    });
  };

  const { badgeGradient, classBadgeColor } = getBadgeColors(isDataComplete, isEligible, result.finalFascia);

  return (
    <div
      id="mcc-rating-sticky-banner"
      className={`sticky top-[106px] z-30 rounded-xl shadow-lg overflow-hidden bg-gradient-to-r ${badgeGradient} p-6 text-white`}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-white/15 backdrop-blur-xs rounded-lg text-[#DEBA78]">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <span className="text-xs uppercase font-bold tracking-wider text-white/90">
              Esito Valutazione Rating MCC
            </span>
          </div>

          {/* Evidenziazione CLASSE rispetto a FASCIA */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {/* Box Classe (Elemento principale ad alta evidenza) */}
            <div className={`px-4 py-2 rounded-xl border backdrop-blur-xs shadow-inner flex items-baseline gap-2 ${classBadgeColor}`}>
              <span className="text-[11px] uppercase font-bold tracking-widest text-white/75">Classe</span>
              <span className="text-3xl sm:text-4xl font-black tracking-tight text-white font-mono">
                {displayClass}
              </span>
            </div>

            {/* Box Fascia (Elemento complementare) */}
            <div className="px-3.5 py-1.5 rounded-xl bg-white/15 border border-white/20 backdrop-blur-xs flex items-baseline gap-1.5">
              <span className="text-[11px] uppercase font-semibold text-white/80">Fascia</span>
              <span className="text-xl font-bold tracking-tight text-white font-mono">
                {displayFascia}
              </span>
            </div>

            {!isDataComplete && (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-200 border border-amber-400/30">
                Dati di bilancio non completi
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-stretch gap-2.5 w-full sm:w-auto">
          {hasPendingClientRequest ? (
            // Il cliente possiede ancora attivamente la sessione: nulla da riprendere da qui.
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="flex items-center gap-1.5 text-xs font-semibold shrink-0 text-amber-200">
                <Clock className="w-3.5 h-3.5" />
                In attesa di compilazione da parte di {clientRequestEmail}
                <ClientAccessMark user={clientRequestUser} />
              </span>
              <button
                type="button"
                onClick={onCancelRequest}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <XOctagon className="w-3.5 h-3.5" />
                Annulla richiesta
              </button>
            </div>
          ) : isFrozen ? (
            // Compilazione sospesa (da sé stessi, o inviata dal cliente in attesa di ripresa):
            // tutto bloccato — niente PDF, niente Conferma — finché non si riprende.
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="flex items-center gap-1.5 text-xs font-semibold shrink-0 text-white/90">
                <Lock className="w-3.5 h-3.5" />
                Compilazione sospesa{frozenBySavedByUserName ? ` da ${frozenBySavedByUserName}` : ''}
              </span>
              {hasSubmittedClientRequest && (
                <button
                  type="button"
                  onClick={onCancelRequest}
                  title="Scarta la bozza inviata dal cliente e annulla la richiesta"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <XOctagon className="w-3.5 h-3.5" />
                  Annulla richiesta
                </button>
              )}
              <button
                type="button"
                onClick={onResume}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white hover:bg-[#F0F2EF] text-[#12202F] text-xs font-bold rounded-lg shadow-md transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Riprendi compilazione
              </button>
            </div>
          ) : (
            <>
              {/* Pulsante Crea PDF Valutazione MCC */}
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={!isDataComplete}
                title={!isDataComplete ? 'Inserisci tutti i dati di bilancio per generare il PDF' : 'Scarica il report PDF'}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 font-bold text-xs rounded-lg shadow-md transition-all shrink-0 ${
                  isDataComplete
                    ? 'bg-white hover:bg-[#F0F2EF] text-[#12202F] cursor-pointer'
                    : 'bg-white/30 text-white/60 cursor-not-allowed opacity-60'
                }`}
              >
                <Download className="w-4 h-4 text-[#1F3A5F]" />
                Crea PDF Valutazione MCC
              </button>

              {/* Pulsante Conferma e Consolida Valutazione: visibile solo mentre il modulo è
                  sbloccato in modifica e il risultato è calcolabile. Blocca di nuovo il modulo
                  (bilancio, andamentale e pregiudizievoli) una volta premuto: ogni modifica
                  successiva richiederà un nuovo "Aggiorna Calcolo Rating MCC" a pagamento. */}
              {isEditing && (
                <>
                  {onSuspend && (
                    <button
                      type="button"
                      onClick={onSuspend}
                      title="Congela lo stato corrente e blocca il calcolo in sola lettura, per riprendere più tardi"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 font-bold text-xs rounded-lg shadow-md transition-all shrink-0 bg-white/10 hover:bg-white/20 border border-white/20 text-white cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      Sospendi compilazione
                    </button>
                  )}
                  {hasSubmittedClientRequest && (
                    <button
                      type="button"
                      onClick={onCancelRequest}
                      title="Scarta la bozza inviata dal cliente e annulla la richiesta"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 font-bold text-xs rounded-lg shadow-md transition-all shrink-0 bg-white/10 hover:bg-white/20 border border-white/20 text-white cursor-pointer"
                    >
                      <XOctagon className="w-4 h-4" />
                      Annulla richiesta
                    </button>
                  )}
                  <button
                    type="button"
                    id="btn-confirm-consolidate-mcc-rating"
                    onClick={onConfirmAndConsolidate}
                    disabled={!isDataComplete}
                    title={!isDataComplete ? 'Completa i dati di bilancio per poter consolidare la valutazione' : 'Blocca la valutazione con i dati attuali'}
                    className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 font-bold text-xs rounded-lg shadow-md transition-all shrink-0 ${
                      isDataComplete
                        ? 'bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer'
                        : 'bg-white/20 text-white/50 cursor-not-allowed opacity-60'
                    }`}
                  >
                    <Lock className="w-4 h-4" />
                    Conferma e Consolida Valutazione
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

interface MccRatingResultsCardProps {
  input: MccRatingInput;
  result: MccRatingResult;
}

/**
 * Dettaglio non fisso (Settore, moduli Finanziario/Andamentale, margine di variazione):
 * scorre normalmente sotto il banner sticky.
 */
export const MccRatingResultsCard: React.FC<MccRatingResultsCardProps> = ({
  input,
  result,
}) => {
  const isDataComplete = result.isComplete && !result.isUnrated;

  const isFinancialModuleDefined = Boolean(
    result.isComplete &&
    result.economicClass &&
    result.economicClass !== 'UN'
  );

  const financialClassDisplay = isFinancialModuleDefined
    ? result.economicClass
    : 'UN';

  const andamentaleClassDisplay = result.andamentaleClass && result.andamentaleClass !== 'UN'
    ? result.andamentaleClass
    : 'UN';

  // Margine di variazione andamentale (se modulo finanziario valutato ma andamentale è UN)
  const showVariationMargin = result.isComplete &&
    result.economicClass &&
    result.economicClass !== 'UN' &&
    (!result.andamentaleClass || result.andamentaleClass === 'UN');

  const variationMargin = showVariationMargin
    ? getAndamentaleVariationMargin(result.economicClass, result.prejudicialNotchingDown)
    : null;

  return (
    <div id="mcc-rating-results-card" className="bg-white border border-[#D6DCD4] rounded-xl shadow-xs overflow-hidden">
      {/* Settore e note (spostato fuori dal banner sticky per tenerlo compatto) */}
      <div className="p-4 bg-[#F0F2EF]/50 border-b border-[#D6DCD4] text-xs text-slate-600">
        Settore: <strong className="font-mono text-[#12202F]">{result.sector}</strong> | Modello Economico-Finanziario Società di Capitali
        {result.prejudicialNotchingDown > 0 && ` | Declassamento Pregiudizievoli: +${result.prejudicialNotchingDown} classi`}
      </div>

      {/* Se i dati di bilancio non sono completi, avviso esplicito */}
      {!isDataComplete && (
        <div className="p-4 bg-amber-50 border-b border-amber-200 text-amber-950 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <p className="font-bold">Dati essenziali di bilancio non ancora completati</p>
            <p className="text-amber-900 mt-0.5">
              Compilare tutti i campi obbligatori di bilancio (SP e CE dell'esercizio <strong>t</strong> e fatturato di <strong>t-1</strong>) nel modulo sottostante per ottenere la classe e la fascia di rating MCC definitive.
            </p>
          </div>
        </div>
      )}

      {/* Griglia Valutazioni Modulari */}
      <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F0F2EF]/40 border-b border-[#D6DCD4]">
        {/* Modulo Finanziario (F1-F11 o UN) */}
        <div className="bg-white p-4 rounded-xl border border-[#D6DCD4] shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[11px] font-bold text-[#12202F] uppercase tracking-wider block">
              Modulo Finanziario (F1-F11)
            </span>
            <div className="text-2xl font-black font-mono mt-1 flex items-center gap-2">
              <span className={financialClassDisplay === 'UN' ? 'text-slate-400' : 'text-[#1F3A5F]'}>
                {financialClassDisplay}
              </span>
              {result.isComplete && result.economicClass !== 'UN' && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#1F3A5F]/10 text-[#1F3A5F] font-mono">
                  xb = {result.economicScoreXb.toFixed(4)}
                </span>
              )}
            </div>
          </div>
          {financialClassDisplay === 'UN' && (
            <span className="text-[11px] text-slate-500 mt-1.5 block font-mono">
              Dati di bilancio non completi (UN)
            </span>
          )}
        </div>

        {/* Modulo Andamentale (A1-A11 o UN) */}
        <div className="bg-white p-4 rounded-xl border border-[#D6DCD4] shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[11px] font-bold text-[#12202F] uppercase tracking-wider block">
              Modulo Andamentale (A1-A11)
            </span>
            <div className="text-2xl font-black font-mono mt-1 flex items-center gap-2">
              <span className={andamentaleClassDisplay === 'UN' ? 'text-slate-400' : 'text-[#B8862E]'}>
                {andamentaleClassDisplay}
              </span>
              {input.crInput?.hasSofferenze && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-sans">
                  Sofferenze
                </span>
              )}
            </div>
          </div>
          {andamentaleClassDisplay === 'UN' && (
            <span className="text-[11px] text-slate-500 mt-1.5 block font-mono">
              {input.crInput?.isActivated ? 'Dati CR incompleti (UN)' : 'Centrale Rischi non inclusa (UN)'}
            </span>
          )}
        </div>
      </div>

      {/* Margine di variazione possibile a seguito della valorizzazione del modulo andamentale */}
      {showVariationMargin && variationMargin && (
        <div className="p-6 bg-[#F0F2EF]/60">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-[#12202F] text-[#B8862E] shadow-2xs shrink-0 mt-0.5">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 flex-1">
              <h4 className="text-sm font-bold font-serif text-[#12202F]">
                Potenziale Margine di Variazione con Modulo Andamentale (Centrale Rischi)
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {/* Miglioramento */}
                <div className="p-3 rounded-lg bg-[#ECF4EE] border border-[#88B792] flex items-start gap-2.5">
                  <ArrowUpRight className="w-4 h-4 text-[#3C6E47] shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <span className="font-bold text-[#3C6E47] block font-mono">
                      Miglioramento fino a Classe {variationMargin.bestClass}
                    </span>
                    <span className="text-emerald-900 text-[11px]">
                      In caso di andamentale favorevole ({variationMargin.bestAndamentaleClasses.join(', ')}).
                    </span>
                  </div>
                </div>

                {/* Peggioramento */}
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2.5">
                  <ArrowDownRight className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <span className="font-bold text-rose-950 block font-mono">
                      Peggioramento fino a Classe {variationMargin.worstClass}
                    </span>
                    <span className="text-rose-800 text-[11px]">
                      In caso di andamentale critico o sofferenze ({variationMargin.worstAndamentaleClasses.join(', ')}).
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
