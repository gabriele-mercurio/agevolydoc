import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  SimestMeasure, 
  SimestVerificationInput,
  SimestVerificationResult,
  EnterpriseEntity,
  PdfBrandingData
} from '../../types';
import {
  getSimestTransitionPercentageRule,
  getSimestSubsidiariesLimitRule,
  getSimestLoanDuration,
  usesLatamStyleRules,
  getLatamStyleRegion
} from '../../utils/simestCalculations';
import { calculateUnitLoanEsl } from '../../utils/simestOptimalScenarios';
import { generateSimestSimulatedScenarioPdf } from '../../utils/simestSimulatedScenarioPdfGenerator';
import { 
  SlidersHorizontal, 
  Leaf, 
  Building2, 
  Layers, 
  AlertTriangle, 
  AlertCircle, 
  AlertOctagon, 
  CornerDownRight, 
  ChevronDown, 
  ChevronUp,
  Percent,
  Sparkles,
  CheckCircle2,
  Landmark,
  Info,
  Gauge,
  Scale,
  FileDown,
  Loader2
} from 'lucide-react';

interface SimulatedScenarioFrameProps {
  input: SimestVerificationInput;
  measure: SimestMeasure;
  result: SimestVerificationResult;
  currentEntity?: EnterpriseEntity;
  officialReferenceRate?: number;
  onChangeInput: (updated: SimestVerificationInput) => void;
  onGoToMccRatingTab?: (entity?: EnterpriseEntity) => void;
  pdfBranding?: PdfBrandingData;
}

// Utility di formattazione con separatore migliaia (punto) e 2 decimali (virgola)
export const formatNumber2Decimals = (val: number): string => {
  return new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);
};

export const formatEuro2Decimals = (val: number): string => {
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);
};

export const formatPercent2Decimals = (val: number): string => {
  return new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0) + '%';
};

export const formatRate3Decimals = (val: number): string => {
  return new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(val || 0) + '%';
};

// Componente input formattato per importi monetari (supporta digitazione e formattazione italiana)
interface CurrencyInputFieldProps {
  id: string;
  value: number;
  onChange: (val: number) => void;
  className?: string;
  placeholder?: string;
  min?: number; // se impostato, un valore positivo digitato sotto questa soglia viene riportato al minimo alla perdita del focus
}

const CurrencyInputField: React.FC<CurrencyInputFieldProps> = ({
  id,
  value,
  onChange,
  className = '',
  placeholder = '0,00',
  min,
}) => {
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [displayText, setDisplayText] = useState<string>(
    value === 0 ? '' : formatNumber2Decimals(value)
  );

  useEffect(() => {
    if (!isFocused) {
      setDisplayText(value === 0 ? '' : formatNumber2Decimals(value));
    }
  }, [value, isFocused]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    if (value > 0) {
      setDisplayText(formatNumber2Decimals(value));
      setTimeout(() => e.target.select(), 10);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    setDisplayText(rawVal);

    // Parsing formato italiano: rimuove punti, converte virgola in punto
    const clean = rawVal.replace(/\./g, '').replace(',', '.').trim();
    const parsed = parseFloat(clean);
    if (!isNaN(parsed)) {
      onChange(Math.max(0, parsed));
    } else if (rawVal.trim() === '') {
      onChange(0);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const clean = displayText.replace(/\./g, '').replace(',', '.').trim();
    const parsed = parseFloat(clean);
    let finalVal = !isNaN(parsed) ? Math.max(0, parsed) : 0;
    if (finalVal > 0 && min !== undefined && finalVal < min) {
      finalVal = min;
    }
    onChange(finalVal);
    setDisplayText(finalVal === 0 ? '' : formatNumber2Decimals(finalVal));
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      value={displayText}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder={placeholder}
      className={className}
    />
  );
};

export const SimulatedScenarioFrame: React.FC<SimulatedScenarioFrameProps> = ({
  input,
  measure,
  result,
  currentEntity,
  officialReferenceRate = 3.71,
  onChangeInput,
  onGoToMccRatingTab,
  pdfBranding,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(true);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);

  const handleGeneratePdf = () => {
    try {
      setIsGeneratingPdf(true);
      generateSimestSimulatedScenarioPdf({
        measure,
        input: {
          ...input,
          deMinimisAvailable,
        },
        result,
        currentEntity,
        officialReferenceRate,
        branding: pdfBranding,
      });
    } catch (err) {
      console.error('Errore generazione PDF scenario simulato:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Fiere ed Eventi Internazionali, E-Commerce per i Mercati Esteri, Inserimento Mercati Esteri,
  // Certificazioni e Consulenze Internazionali e Temporary Manager & Export Specialist non
  // prevedono la distinzione tra investimenti transizione digitale/ecologica e altri investimenti
  // (né il finanziamento a controllate): esiste un unico importo di investimento complessivo,
  // senza alcuna suddivisione.
  const isFiereEventiMeasure = measure?.id === 'fiere_eventi_internazionali';
  const isEcommerceMeasure = measure?.id === 'ecommerce';
  const isInserimentoMercatiMeasure = measure?.id === 'inserimento_mercati';
  const isCertificazioniConsulenzeMeasure = measure?.id === 'certificazioni_consulenze';
  const isTemporaryManagerMeasure = measure?.id === 'temporary_manager';
  const usesFiereStyleRules = isFiereEventiMeasure || isEcommerceMeasure || isInserimentoMercatiMeasure || isCertificazioniConsulenzeMeasure || isTemporaryManagerMeasure;
  // Misure "latam-style" (Competitività America Latina, Potenziamento Mercati Africani,
  // Affiancamento strategico India): struttura dedicata a 2 categorie (60%/40%, come Temporary
  // Manager) con sotto-voci "di cui" specifiche nidificate in ciascuna categoria (vedi SEZIONE 2
  // più sotto); il testo mostrato varia solo per la regione target (vedi "latamRegion").
  const isLatamStyleMeasure = usesLatamStyleRules(measure?.id);
  const latamRegion = getLatamStyleRegion(measure?.id);
  // Temporary Manager & Export Specialist fa eccezione all'importo unico "usesFiereStyleRules":
  // pur condividendo tutte le altre regole della misura, lo Scenario Simulato prevede comunque la
  // ripartizione in due categorie di spesa ("Spese per il contratto del Temporary Manager", almeno
  // il 60%, e "Altre spese per il progetto", massimo il 40%), come Transizione Digitale ed
  // Ecologica.
  const showSingleInvestmentBox = usesFiereStyleRules && !isTemporaryManagerMeasure;

  // Calcolo regole % transizione e limite controllate
  const transitionRule = getSimestTransitionPercentageRule(input, measure);
  const subsidiariesLimitRule = getSimestSubsidiariesLimitRule(input, measure);

  // Etichetta della categoria "Altri investimenti", misura-specifica
  const otherCategoryLabel = isTemporaryManagerMeasure
    ? 'Altre spese per il progetto'
    : isLatamStyleMeasure
    ? `Investimenti e sviluppo mercato ${latamRegion.locative}`
    : 'Altri investimenti';

  // Etichetta della categoria "Investimenti transizione digitale ed ecologica", misura-specifica
  const digitalEcoCategoryLabel = isTemporaryManagerMeasure
    ? 'Spese per il contratto del Temporary Manager'
    : isLatamStyleMeasure
    ? 'Investimenti in sostenibilità, innovazione e rafforzamento patrimoniale'
    : 'Investimenti transizione digitale ed ecologica';

  // Calcolo % max Fondo Perduto teorica ammessa (normativa della circolare: 0, 10, 20 o 30)
  const maxNormativePercent = typeof result.maxGrantPercentage === 'number'
    ? result.maxGrantPercentage
    : (result.grantPercentage > 0 ? result.grantPercentage : 0);

  // Massimale di cofinanziamento a fondo perduto secondo circolare
  let maxCofinancingCeiling = Infinity;
  if (maxNormativePercent > 10) {
    maxCofinancingCeiling = 200000;
  } else if (maxNormativePercent === 10) {
    maxCofinancingCeiling = 100000;
  } else if (maxNormativePercent === 0) {
    maxCofinancingCeiling = 0;
  }

  // Plafond De Minimis disponibile (utilizza prioritariamente il valore configurato / sincronizzato)
  const deMinimisAvailable = typeof input.deMinimisAvailable === 'number' && input.deMinimisAvailable >= 0
    ? input.deMinimisAvailable
    : Math.max(0, 300000 - ((input as { deMinimisAcquired?: number }).deMinimisAcquired || 0));

  // Importo totale progetto d'investimento
  const currentTotal = input.requestedAmount || 0;
  const projectAmount = result.eligibleProjectAmount || currentTotal || 0;

  // Durata e preammortamento per calcolo ESL (identico a simestCalculations e simestOptimalScenarios)
  const { durationYears, preAmortizationYears } = getSimestLoanDuration(input, measure);

  // Opzioni di tasso: 10% (default), 50%, 80% del tasso di riferimento
  const activeRateTier: 10 | 50 | 80 = input.simulatedRateTier || 10;
  const currentSubsidizedRate = Math.round(((officialReferenceRate * activeRateTier) / 100) * 1000) / 1000;

  // Calcoli tassi di mercato e ESL unitario per le 3 fasce di Rating MCC (utilizzando calculateUnitLoanEsl validato)
  const marketRate1_2 = officialReferenceRate + 0.00;
  const unitEsl1_2 = calculateUnitLoanEsl(durationYears, preAmortizationYears, currentSubsidizedRate, marketRate1_2, isInserimentoMercatiMeasure);

  const marketRate3_4_5 = officialReferenceRate + 1.20;
  const unitEsl3_4_5 = calculateUnitLoanEsl(durationYears, preAmortizationYears, currentSubsidizedRate, marketRate3_4_5, isInserimentoMercatiMeasure);

  const marketRateSup = officialReferenceRate + 3.00;
  const unitEslSup = calculateUnitLoanEsl(durationYears, preAmortizationYears, currentSubsidizedRate, marketRateSup, isInserimentoMercatiMeasure);

  // Scoring MCC selezionato (se presente)
  const selectedRating = input.mccRatingClass;
  const hasSpecificRatingSelected = Boolean(selectedRating && selectedRating > 0);

  let selectedRatingGroup: 'class_1_2' | 'class_3_4_5' | 'class_superior' | null = null;
  if (hasSpecificRatingSelected) {
    if (selectedRating === 1 || selectedRating === 2) selectedRatingGroup = 'class_1_2';
    else if (selectedRating >= 3 && selectedRating <= 5) selectedRatingGroup = 'class_3_4_5';
    else if (selectedRating >= 6 && selectedRating <= 9) selectedRatingGroup = 'class_superior';
  }

  // Tasso ESL unitario attivo per la determinazione della capienza De Minimis. Senza scoring MCC si
  // usa la fascia intermedia (3-4-5), quella in cui rientra la maggior parte delle aziende.
  const activeUnitEsl = selectedRatingGroup === 'class_1_2'
    ? unitEsl1_2
    : selectedRatingGroup === 'class_3_4_5'
    ? unitEsl3_4_5
    : selectedRatingGroup === 'class_superior'
    ? unitEslSup
    : unitEsl3_4_5;

  // Calcolo residuo De Minimis per massimale fondo perduto (con formula esatta)
  let maxGrantByDeMinimis = Infinity;
  if (deMinimisAvailable < Infinity && projectAmount > 0) {
    const maxGrantNum = deMinimisAvailable - projectAmount * activeUnitEsl;
    const maxGrantDen = 1 - activeUnitEsl;
    maxGrantByDeMinimis = maxGrantDen > 0 ? Math.max(0, maxGrantNum / maxGrantDen) : deMinimisAvailable;
  }

  // Importo massimo fondo perduto concedibile nel rispetto congiunto di tutti i tetti
  const maxAllowableGrantAmount = Math.min(
    maxCofinancingCeiling,
    maxGrantByDeMinimis,
    projectAmount * (maxNormativePercent / 100)
  );

  // Percentuale massima concedibile effettiva (arrotondata per difetto per garantire il non superamento del de minimis)
  const maxConcedibilePercentage = projectAmount > 0
    ? Math.min(maxNormativePercent, Math.max(0, Math.floor((maxAllowableGrantAmount / projectAmount) * 10000) / 100))
    : maxNormativePercent;

  // % Fondo Perduto attualmente impostata: resta vuota (0) finché l'utente non la imposta
  // manualmente o applica uno scenario ottimale — non deve mai comparire un valore inventato.
  const currentGrantPercent = typeof input.simulatedGrantPercentage === 'number'
    ? Math.min(maxNormativePercent, Math.max(0, input.simulatedGrantPercentage))
    : 0;

  // Stato locale durante il trascinamento dello slider o input manuale
  const [sliderVal, setSliderVal] = useState<number>(currentGrantPercent);
  const [textInputVal, setTextInputVal] = useState<string>(currentGrantPercent === 0 ? '' : currentGrantPercent.toFixed(2).replace('.', ','));
  const [isEditingText, setIsEditingText] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showSnapAlert, setShowSnapAlert] = useState<boolean>(false);

  // Refs per garantire accesso sincrono ai valori correnti nei listener globali
  const sliderValRef = useRef<number>(sliderVal);
  sliderValRef.current = sliderVal;
  const maxConcedibileRef = useRef<number>(maxConcedibilePercentage);
  maxConcedibileRef.current = maxConcedibilePercentage;
  const inputRef = useRef(input);
  inputRef.current = input;
  const onChangeInputRef = useRef(onChangeInput);
  onChangeInputRef.current = onChangeInput;
  const snapTimerRef = useRef<any>(null);

  useEffect(() => {
    if (!isDragging) {
      setSliderVal(currentGrantPercent);
      if (!isEditingText) {
        setTextInputVal(currentGrantPercent === 0 ? '' : currentGrantPercent.toFixed(2).replace('.', ','));
      }
    }
  }, [currentGrantPercent, isDragging, isEditingText]);

  // Funzione unificata di completamento/snap-back
  const performSnapBack = useCallback(() => {
    setIsDragging(false);
    if (snapTimerRef.current) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }

    const currentVal = sliderValRef.current;
    const maxAllowed = maxConcedibileRef.current;

    if (currentVal > maxAllowed) {
      const snappedVal = Math.floor(maxAllowed * 100) / 100;
      setSliderVal(snappedVal);
      setTextInputVal(snappedVal.toFixed(2).replace('.', ','));
      setShowSnapAlert(true);
      onChangeInputRef.current({
        ...inputRef.current,
        simulatedGrantPercentage: snappedVal,
        simulatedGrantAmount: undefined,
      });
      setTimeout(() => setShowSnapAlert(false), 3500);
    } else {
      setShowSnapAlert(false);
      setTextInputVal(currentVal.toFixed(2).replace('.', ','));
      onChangeInputRef.current({
        ...inputRef.current,
        simulatedGrantPercentage: Math.round(currentVal * 100) / 100,
        simulatedGrantAmount: undefined,
      });
    }
  }, []);

  // Global window listeners per intercettare il rilascio del mouse o del tocco ovunque nello schermo
  useEffect(() => {
    const handleGlobalRelease = () => {
      if (isDragging) {
        performSnapBack();
      }
    };

    window.addEventListener('mouseup', handleGlobalRelease);
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('touchend', handleGlobalRelease);

    return () => {
      window.removeEventListener('mouseup', handleGlobalRelease);
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('touchend', handleGlobalRelease);
    };
  }, [isDragging, performSnapBack]);

  // Handler cambio percentuale fondo perduto durante il movimento dello slider
  const handleGrantPercentSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    const validVal = isNaN(val) ? 0 : Math.min(maxNormativePercent, Math.max(0, val));
    setSliderVal(validVal);
    setTextInputVal(validVal.toFixed(2).replace('.', ','));
    setIsDragging(true);

    if (validVal > maxConcedibilePercentage) {
      setShowSnapAlert(true);
      // Fallback timer: se l'evento di rilascio non dovesse scattare, riallinea dopo 400ms di stop
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      snapTimerRef.current = setTimeout(() => {
        performSnapBack();
      }, 500);
    } else {
      setShowSnapAlert(false);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      onChangeInput({
        ...input,
        simulatedGrantPercentage: Math.round(validVal * 100) / 100,
        simulatedGrantAmount: undefined,
      });
    }
  };

  // Handler fine spostamento (mouse up, touch end, pointer up, blur, key up)
  const handleSliderMovementEnd = () => {
    performSnapBack();
  };

  // Handler input manuale testo percentuale
  const handleTextPercentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setTextInputVal(e.target.value);
  };

  const handleTextPercentBlurOrSubmit = () => {
    setIsEditingText(false);
    let parsed = parseFloat(textInputVal.replace(',', '.').trim());
    if (isNaN(parsed) || parsed < 0) parsed = 0;
    if (parsed > maxNormativePercent) parsed = maxNormativePercent;

    if (parsed > maxConcedibilePercentage) {
      const snapped = Math.floor(maxConcedibilePercentage * 100) / 100;
      setSliderVal(snapped);
      setTextInputVal(snapped.toFixed(2).replace('.', ','));
      setShowSnapAlert(true);
      onChangeInput({
        ...input,
        simulatedGrantPercentage: snapped,
        simulatedGrantAmount: undefined,
      });
      setTimeout(() => setShowSnapAlert(false), 3500);
    } else {
      setShowSnapAlert(false);
      const cleanVal = Math.round(parsed * 100) / 100;
      setSliderVal(cleanVal);
      setTextInputVal(cleanVal.toFixed(2).replace('.', ','));
      onChangeInput({
        ...input,
        simulatedGrantPercentage: cleanVal,
        simulatedGrantAmount: undefined,
      });
    }
  };

  const handleApplyPresetTick = (preset: number) => {
    if (preset > maxNormativePercent) return;
    const target = Math.min(preset, maxConcedibilePercentage);
    setSliderVal(target);
    setTextInputVal(target.toFixed(2).replace('.', ','));
    onChangeInput({
      ...input,
      simulatedGrantPercentage: target,
      simulatedGrantAmount: undefined,
    });
  };

  // Tassi calcolati per le 3 opzioni
  const rateOptions: Array<{ tier: 10 | 50 | 80; label: string; rateValue: number }> = [
    {
      tier: 10,
      label: '10% del tasso di riferimento',
      rateValue: Math.round((officialReferenceRate * 0.10) * 1000) / 1000,
    },
    {
      tier: 50,
      label: '50% del tasso di riferimento',
      rateValue: Math.round((officialReferenceRate * 0.50) * 1000) / 1000,
    },
    {
      tier: 80,
      label: '80% del tasso di riferimento',
      rateValue: Math.round((officialReferenceRate * 0.80) * 1000) / 1000,
    },
  ];

  // Handler selezione opzione tasso
  const handleRateTierSelect = (tier: 10 | 50 | 80, rateVal: number) => {
    onChangeInput({
      ...input,
      simulatedRateTier: tier,
      subsidizedRate: rateVal,
    });
  };

  // Valori correnti investimenti: restano vuoti (0) finché non impostati manualmente o tramite
  // applicazione di uno scenario ottimale — mai un importo calcolato/inventato come default.
  const digitalEco = typeof input.digitalEcoInvestments === 'number'
    ? input.digitalEcoInvestments
    : 0;

  const other = typeof input.otherInvestments === 'number'
    ? input.otherInvestments
    : 0;

  const subsidiary = typeof input.subsidiaryFinancingAmount === 'number'
    ? input.subsidiaryFinancingAmount
    : 0;

  // Voci di spesa specifiche di Competitività America Latina: "Piano di investimenti America
  // Latina" resta un "di cui" nidificato nella categoria "Investimenti e sviluppo mercato in
  // America Centrale o meridionale" (other), mentre le due voci di Consulenza sono indipendenti
  // (non "di cui" di alcuna categoria) e concorrono anch'esse al totale investimento simulato.
  const isLatamInvestmentPlanConditionActive = Boolean(input.ca_latam_investment_plan_30);
  const latamInvestmentPlan = typeof input.latamInvestmentPlanAmount === 'number'
    ? input.latamInvestmentPlanAmount
    : 0;
  const latamEnvironmentalConsulting = typeof input.latamEnvironmentalConsultingAmount === 'number'
    ? input.latamEnvironmentalConsultingAmount
    : 0;
  const latamApplicationConsulting = typeof input.latamApplicationConsultingAmount === 'number'
    ? input.latamApplicationConsultingAmount
    : 0;

  const totalSimulated = isLatamStyleMeasure
    ? digitalEco + other + latamEnvironmentalConsulting + latamApplicationConsulting
    : digitalEco + other;

  // Calcoli quote percentuali
  const actualTransitionPercent = totalSimulated > 0 
    ? (digitalEco / totalSimulated) * 100 
    : 0;
  
  const actualOtherPercent = totalSimulated > 0 
    ? (other / totalSimulated) * 100 
    : 0;

  // Minimo richiesto per transizione
  const minRequiredDigitalEco = totalSimulated * transitionRule.fraction;

  // Quota % massima ammissibile per "Altri investimenti" (reciproco / complemento della % Transizione Dig./Ecol.)
  const maxOtherPercent = Math.max(0, 100 - transitionRule.percent);
  const maxOtherFraction = Math.max(0, 1 - transitionRule.fraction);

  // Importi massimi ammissibili per Altri Investimenti:
  // 1. In proporzione alla spesa per Transizione Digitale/Ecologica inserita:
  const maxOtherAmountByDigitalEco = transitionRule.fraction === 1
    ? 0
    : (transitionRule.fraction > 0
        ? Math.round(digitalEco * (maxOtherFraction / transitionRule.fraction) * 100) / 100
        : totalSimulated);

  // 2. Sul totale investimenti simulato corrente:
  const maxOtherAmountOnTotal = totalSimulated > 0
    ? Math.round(totalSimulated * maxOtherFraction * 100) / 100
    : 0;

  // Controllo superamento quota massima consentita per Altri Investimenti (non applicabile alle
  // misure con importo unico, che non prevedono alcuna ripartizione tra le due categorie di
  // investimento)
  const isOtherExceedsMaxPercent = !showSingleInvestmentBox && totalSimulated > 0 && actualOtherPercent > (maxOtherPercent + 0.01);
  const excessOtherAmount = Math.max(0, Math.round((other - maxOtherAmountByDigitalEco) * 100) / 100);

  // VALIDAZIONE CONTROLLI
  // Controllo 1: Investimenti transizione < % richiesta su (transizione + altri) - non applicabile
  // alle misure con importo unico
  const isTransitionBelowMin = !showSingleInvestmentBox && totalSimulated > 0 && digitalEco < (minRequiredDigitalEco - 0.01);
  const shortfallDigitalEco = Math.max(0, Math.round((minRequiredDigitalEco - digitalEco) * 100) / 100);
  // Importo minimo richiesto per Investimenti Transizione Dig./Ecol., in proporzione alla spesa
  // per "Altri Investimenti" (e Consulenze indipendenti per Competitività America Latina) già
  // inserita: reciproco di maxOtherAmountByDigitalEco, usato dal pulsante di reintegro rapido.
  const restOfTotalForDigitalEcoMin = isLatamStyleMeasure
    ? other + latamEnvironmentalConsulting + latamApplicationConsulting
    : other;
  const minRequiredDigitalEcoByRest = maxOtherFraction > 0
    ? Math.round(restOfTotalForDigitalEcoMin * (transitionRule.fraction / maxOtherFraction) * 100) / 100
    : restOfTotalForDigitalEcoMin;

  // Controllo 2: Finanziamento controllate > Altri investimenti
  // Per Competitività delle imprese Italiane in America Latina, "Finanziamento a controllate" è
  // "di cui" della categoria "Investimenti in sostenibilità, innovazione e rafforzamento
  // patrimoniale" (digitalEco), non di "Altre spese e investimenti" (other) come nelle altre misure.
  const isSubsidiaryExceedsOther = isLatamStyleMeasure
    ? subsidiary > digitalEco
    : subsidiary > other;

  // Controllo 3: Finanziamento controllate > Limite finanziamento a controllate
  const isSubsidiaryExceedsLimit = subsidiary > subsidiariesLimitRule.limit;

  // "Piano di investimenti America Latina" resta un "di cui" nidificato nella categoria
  // "Investimenti e sviluppo mercato in America Centrale o meridionale" (other): min 30% del
  // totale, mostrato solo se la condizione di ammissibilità corrispondente è selezionata.
  // "Consulenze per la conformità alle norme ambientali" e "Consulenze e asseverazioni per la
  // presentazione della pratica" sono voci di spesa indipendenti (non "di cui" di alcuna
  // categoria): solo la seconda è soggetta a un limite massimo (5% del totale).
  const minRequiredLatamInvestmentPlan = totalSimulated * 0.30;
  const maxAllowedLatamApplicationConsulting = totalSimulated * 0.05;

  const isLatamInvestmentPlanBelowMin = isLatamStyleMeasure && isLatamInvestmentPlanConditionActive &&
    totalSimulated > 0 && latamInvestmentPlan < (minRequiredLatamInvestmentPlan - 0.01);
  const isLatamInvestmentPlanExceedsOther = isLatamStyleMeasure && latamInvestmentPlan > other;
  const isLatamApplicationConsultingExceedsMax = isLatamStyleMeasure &&
    totalSimulated > 0 && latamApplicationConsulting > (maxAllowedLatamApplicationConsulting + 0.01);
  const actualLatamApplicationConsultingPercent = totalSimulated > 0
    ? (latamApplicationConsulting / totalSimulated) * 100
    : 0;
  const excessLatamApplicationConsultingAmount = Math.max(0, Math.round((latamApplicationConsulting - maxAllowedLatamApplicationConsulting) * 100) / 100);

  // Handler riallineamento rapido Altri Investimenti al valore massimo consentito
  const handleAlignOtherToMax = () => {
    const validMaxOther = Math.max(0, maxOtherAmountByDigitalEco);
    const newTotal = isLatamStyleMeasure
      ? digitalEco + validMaxOther + latamEnvironmentalConsulting + latamApplicationConsulting
      : digitalEco + validMaxOther;
    onChangeInput({
      ...input,
      otherInvestments: validMaxOther,
      requestedAmount: newTotal,
    });
  };

  // Handler reintegro rapido Investimenti Transizione Dig./Ecol. (o categoria equivalente) al
  // valore minimo richiesto, mantenendo invariate le altre voci di spesa già inserite
  const handleReintegrateDigitalEcoToMin = () => {
    const validMinDigitalEco = Math.max(0, minRequiredDigitalEcoByRest);
    const newTotal = validMinDigitalEco + restOfTotalForDigitalEcoMin;
    onChangeInput({
      ...input,
      digitalEcoInvestments: validMinDigitalEco,
      requestedAmount: newTotal,
    });
  };

  // Handler riallineamento rapido Consulenze e asseverazioni pratica al valore massimo consentito
  // (5% del totale investimento simulato, mantenendo invariate le altre voci già inserite)
  const handleAlignLatamApplicationConsultingToMax = () => {
    const restOfTotal = digitalEco + other + latamEnvironmentalConsulting;
    const validMaxApplicationConsulting = Math.max(0, Math.round(restOfTotal * (0.05 / 0.95) * 100) / 100);
    const newTotal = restOfTotal + validMaxApplicationConsulting;
    onChangeInput({
      ...input,
      latamApplicationConsultingAmount: validMaxApplicationConsulting,
      requestedAmount: newTotal,
    });
  };

  // Handler aggiornamenti investimenti - per Competitività America Latina il totale include anche
  // le due voci di Consulenza indipendenti (Conformità Ambientale e Asseverazioni Pratica)
  const handleUpdateDigitalEco = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    const newTotal = isLatamStyleMeasure
      ? validVal + other + latamEnvironmentalConsulting + latamApplicationConsulting
      : validVal + other;
    onChangeInput({
      ...input,
      digitalEcoInvestments: validVal,
      requestedAmount: newTotal,
    });
  };

  const handleUpdateOther = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    const newTotal = isLatamStyleMeasure
      ? digitalEco + validVal + latamEnvironmentalConsulting + latamApplicationConsulting
      : digitalEco + validVal;
    onChangeInput({
      ...input,
      otherInvestments: validVal,
      requestedAmount: newTotal,
    });
  };

  // Fiere ed Eventi Internazionali: unico importo di investimento, senza suddivisione tra
  // transizione digitale/ecologica e altri investimenti.
  const handleUpdateFiereInvestment = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    onChangeInput({
      ...input,
      digitalEcoInvestments: 0,
      otherInvestments: validVal,
      requestedAmount: validVal,
    });
  };

  const handleUpdateSubsidiary = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    onChangeInput({
      ...input,
      subsidiaryFinancingAmount: validVal,
    });
  };

  const handleUpdateLatamInvestmentPlan = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    onChangeInput({
      ...input,
      latamInvestmentPlanAmount: validVal,
    });
  };

  const handleUpdateLatamEnvironmentalConsulting = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    const newTotal = digitalEco + other + validVal + latamApplicationConsulting;
    onChangeInput({
      ...input,
      latamEnvironmentalConsultingAmount: validVal,
      requestedAmount: newTotal,
    });
  };

  const handleUpdateLatamApplicationConsulting = (val: number) => {
    const validVal = Math.max(0, isNaN(val) ? 0 : val);
    const newTotal = digitalEco + other + latamEnvironmentalConsulting + validVal;
    onChangeInput({
      ...input,
      latamApplicationConsultingAmount: validVal,
      requestedAmount: newTotal,
    });
  };

  const subsidizedLoanAmount = result.subsidizedLoanAmount || 0;
  const grantAmount = result.grantAmount || 0;

  // Calcoli ESL e De Minimis per le 3 fasce di Rating MCC (utilizzando calculateUnitLoanEsl validato)
  const loanEsl1_2 = Math.round(subsidizedLoanAmount * unitEsl1_2 * 100) / 100;
  const totalDeMinimis1_2 = Math.round((grantAmount + loanEsl1_2) * 100) / 100;
  const isExceeded1_2 = totalDeMinimis1_2 > deMinimisAvailable;
  const delta1_2 = Math.round(Math.abs(deMinimisAvailable - totalDeMinimis1_2) * 100) / 100;
  const usagePercent1_2 = deMinimisAvailable > 0 ? Math.round((totalDeMinimis1_2 / deMinimisAvailable) * 1000) / 10 : 0;

  const loanEsl3_4_5 = Math.round(subsidizedLoanAmount * unitEsl3_4_5 * 100) / 100;
  const totalDeMinimis3_4_5 = Math.round((grantAmount + loanEsl3_4_5) * 100) / 100;
  const isExceeded3_4_5 = totalDeMinimis3_4_5 > deMinimisAvailable;
  const delta3_4_5 = Math.round(Math.abs(deMinimisAvailable - totalDeMinimis3_4_5) * 100) / 100;
  const usagePercent3_4_5 = deMinimisAvailable > 0 ? Math.round((totalDeMinimis3_4_5 / deMinimisAvailable) * 1000) / 10 : 0;

  const loanEslSup = Math.round(subsidizedLoanAmount * unitEslSup * 100) / 100;
  const totalDeMinimisSup = Math.round((grantAmount + loanEslSup) * 100) / 100;
  const isExceededSup = totalDeMinimisSup > deMinimisAvailable;
  const deltaSup = Math.round(Math.abs(deMinimisAvailable - totalDeMinimisSup) * 100) / 100;
  const usagePercentSup = deMinimisAvailable > 0 ? Math.round((totalDeMinimisSup / deMinimisAvailable) * 1000) / 10 : 0;

  const activeLoanEsl = selectedRatingGroup === 'class_1_2'
    ? loanEsl1_2
    : selectedRatingGroup === 'class_3_4_5'
    ? loanEsl3_4_5
    : selectedRatingGroup === 'class_superior'
    ? loanEslSup
    : loanEsl3_4_5; // senza scoring MCC: fascia intermedia, come activeUnitEsl

  const activeTotalDeMinimis = Math.round((grantAmount + activeLoanEsl) * 100) / 100;
  const isActiveTotalExceeded = activeTotalDeMinimis > deMinimisAvailable;
  const activeDelta = Math.round(Math.abs(deMinimisAvailable - activeTotalDeMinimis) * 100) / 100;
  const activeUsagePercent = deMinimisAvailable > 0 ? Math.round((activeTotalDeMinimis / deMinimisAvailable) * 1000) / 10 : 0;

  return (
    <div id="simest-simulated-scenario-frame" className="space-y-4">
      {/* Main Header Card */}
      <div className="bg-white rounded-xl border border-[#D5DDEA] p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#10275A] text-[#2F6FD8] flex items-center justify-center font-bold text-sm shadow-2xs shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5">
              <h3 className="text-base font-serif font-bold text-[#10275A]">
                Scenario simulato
              </h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-semibold bg-[#F1F4F9] text-[#10275A] border border-[#D5DDEA]">
                Plafond De Minimis: <strong className="ml-1 text-[#10275A] font-mono">{formatEuro2Decimals(deMinimisAvailable)}</strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Pulsante creazione PDF scenario simulato a destra, prima della freccia di espansione */}
            <button
              type="button"
              id="btn-export-simulated-scenario-pdf"
              onClick={handleGeneratePdf}
              disabled={isGeneratingPdf}
              className="py-1.5 px-3 rounded-lg bg-[#10275A] hover:bg-[#1E4A9A] active:bg-[#10275A] text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
              title="Crea Report PDF dello scenario simulato"
              aria-label="Crea PDF Scenario Simulato"
            >
              {isGeneratingPdf ? (
                <Loader2 className="w-3.5 h-3.5 text-[#2F6FD8] animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5 text-[#2F6FD8]" />
              )}
              <span>{isGeneratingPdf ? 'Generazione...' : 'Crea PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              className="p-2 rounded-lg border border-[#D5DDEA] bg-[#F1F4F9] hover:bg-[#D5DDEA] text-slate-700 hover:text-[#10275A] shadow-2xs transition cursor-pointer flex items-center justify-center"
              title={isOpen ? 'Chiudi visualizzazione scenario simulato' : 'Apri visualizzazione scenario simulato'}
              aria-label={isOpen ? 'Chiudi visualizzazione scenario simulato' : 'Apri visualizzazione scenario simulato'}
              aria-expanded={isOpen}
            >
              {isOpen ? (
                <ChevronUp className="w-5 h-5" />
              ) : (
                <ChevronDown className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {isOpen && (
          <div className="space-y-5 pt-2 border-t border-[#D5DDEA]">
            
            {/* SEZIONE 1: CONTROLLI FONDO PERDUTO E TASSO AGEVOLATO SIMEST */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              
              {/* Card 1: Barra di selezione Percentuale Fondo Perduto */}
              <div className="p-4 rounded-xl border border-[#9CBDF2] bg-[#EEF4FD] shadow-2xs flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#2F6FD8]" />
                      <label 
                        htmlFor="range-grant-percentage" 
                        className="text-xs font-bold text-[#10275A] uppercase tracking-wide"
                      >
                        Percentuale Fondo Perduto
                      </label>
                    </div>
                    
                    {/* Campo di testo manuale + max circolare */}
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          id="input-grant-percentage-manual"
                          value={textInputVal}
                          onChange={handleTextPercentChange}
                          onFocus={() => setIsEditingText(true)}
                          onBlur={handleTextPercentBlurOrSubmit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className={`w-20 text-center text-xs font-mono font-black py-1 px-1.5 pr-5 rounded-md border text-[#10275A] bg-white shadow-2xs transition focus:outline-none focus:ring-2 ${
                            sliderVal > maxConcedibilePercentage 
                              ? 'border-red-500 ring-red-400 bg-red-50 text-red-900' 
                              : 'border-[#9CBDF2] focus:border-[#2F6FD8] focus:ring-[#2F6FD8]/30'
                          }`}
                          title="Inserisci manualmente la percentuale di fondo perduto"
                          placeholder="0,00"
                        />
                        <span className="absolute right-1.5 text-[11px] font-bold text-slate-500 pointer-events-none">
                          %
                        </span>
                      </div>
                      <span className="text-[11px] font-mono font-medium text-slate-500 shrink-0">
                        (max {formatPercent2Decimals(maxNormativePercent)})
                      </span>
                    </div>
                  </div>

                  {/* Range Slider Bar con snap-back e tacche per 10%, 20%, 30% */}
                  <div className="space-y-2 mt-3">
                    <div className="relative pt-1 pb-1">
                      <input
                        id="range-grant-percentage"
                        type="range"
                        min="0"
                        max={maxNormativePercent > 0 ? maxNormativePercent : 0}
                        step="0.01"
                        value={sliderVal}
                        disabled={maxNormativePercent === 0}
                        onChange={handleGrantPercentSliderChange}
                        onMouseUp={handleSliderMovementEnd}
                        onTouchEnd={handleSliderMovementEnd}
                        onPointerUp={handleSliderMovementEnd}
                        onKeyUp={handleSliderMovementEnd}
                        onBlur={handleSliderMovementEnd}
                        className="w-full h-2.5 bg-[#9CBDF2]/40 rounded-lg appearance-none cursor-pointer accent-[#2F6FD8] disabled:opacity-50 disabled:cursor-not-allowed"
                      />

                      {/* Tacche visive e cliccabili per i valori standard: 10%, 20%, 30% */}
                      {maxNormativePercent > 0 && (
                        <div className="relative w-full h-5 mt-1 pointer-events-auto">
                          {[10, 20, 30].filter(tick => tick <= maxNormativePercent).map((tick) => {
                            const leftPos = (tick / maxNormativePercent) * 100;
                            const isClickable = tick <= maxConcedibilePercentage;
                            const isCurrent = Math.abs(sliderVal - tick) < 0.05;
                            return (
                              <button
                                key={`tick-${tick}`}
                                type="button"
                                onClick={() => handleApplyPresetTick(tick)}
                                disabled={!isClickable}
                                style={{ left: `${leftPos}%` }}
                                className={`absolute -translate-x-1/2 flex flex-col items-center group transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40`}
                                title={`Imposta ${tick}% fondo perduto`}
                              >
                                <span className={`w-0.5 h-2 rounded-full transition-colors ${
                                  isCurrent ? 'bg-[#2F6FD8] h-2.5 w-1' : 'bg-slate-400 group-hover:bg-[#2F6FD8]'
                                }`} />
                                <span className={`text-[10px] font-mono font-bold leading-tight mt-0.5 px-1 py-0.2 rounded transition-colors ${
                                  isCurrent
                                    ? 'bg-[#2F6FD8] text-white shadow-2xs'
                                    : 'text-slate-600 group-hover:text-[#2F6FD8] group-hover:bg-[#EEF4FD]'
                                }`}>
                                  {tick}%
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex justify-between items-center text-[10px] font-mono text-slate-500 font-semibold px-0.5 pt-1">
                      <span>0,00%</span>
                      {maxConcedibilePercentage < maxNormativePercent && maxConcedibilePercentage > 0 && (
                        <span className="text-[#2F6FD8] font-bold">
                          {formatPercent2Decimals(maxConcedibilePercentage)} (max concedibile)
                        </span>
                      )}
                      <span>{formatPercent2Decimals(maxNormativePercent)} (max circolare)</span>
                    </div>
                  </div>

                  {/* Avviso superamento limite massimo concedibile */}
                  {showSnapAlert && (
                    <div className="mt-2 p-2 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[11px] flex items-center justify-between gap-2 shadow-2xs animate-fadeIn">
                      <div className="flex items-center gap-1.5 font-medium">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span>
                          {sliderVal > maxConcedibilePercentage
                            ? `Oltre il limite concedibile (${formatEuro2Decimals(maxAllowableGrantAmount)}): rilascio per riallineare al massimo.`
                            : `Percentuale riallineata al massimo concedibile (${formatPercent2Decimals(maxConcedibilePercentage)}).`}
                        </span>
                      </div>
                      <span className="font-mono font-bold shrink-0 text-amber-950">
                        {formatPercent2Decimals(maxConcedibilePercentage)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Importo Fondo Perduto calcolato associato */}
                <div className="pt-2 border-t border-[#9CBDF2]/70 flex items-center justify-between text-xs">
                  <span className="text-[#10275A] font-medium">
                    Importo Fondo Perduto simulato:
                  </span>
                  <strong className="font-mono font-black text-[#2F6FD8] text-sm">
                    {formatEuro2Decimals(result.grantAmount)}
                  </strong>
                </div>
              </div>

              {/* Card 2: Scelta delle tre opzioni di Tasso Agevolato */}
              <div className="p-4 rounded-xl border border-[#D5DDEA] bg-[#F1F4F9]/60 shadow-2xs flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5">
                      <Landmark className="w-4 h-4 text-[#1E4A9A]" />
                      <span className="text-xs font-bold text-[#10275A] uppercase tracking-wide">
                        Tasso agevolato SIMEST
                      </span>
                    </div>

                    <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-white text-[#1E4A9A] border border-[#D5DDEA]">
                      Rif. UE: {formatRate3Decimals(officialReferenceRate)}
                    </span>
                  </div>

                  {/* 3 Opzioni Tasso Segment/Radio Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                    {rateOptions.map((opt) => {
                      const isSelected = activeRateTier === opt.tier;
                      return (
                        <button
                          key={`rate-opt-${opt.tier}`}
                          type="button"
                          id={`btn-rate-tier-${opt.tier}`}
                          onClick={() => handleRateTierSelect(opt.tier, opt.rateValue)}
                          className={`p-2.5 rounded-lg border text-left transition flex flex-col justify-between gap-1.5 cursor-pointer ${
                            isSelected
                              ? 'bg-[#10275A] border-[#10275A] text-white shadow-xs ring-2 ring-[#10275A]/30'
                              : 'bg-white border-[#D5DDEA] text-slate-800 hover:bg-[#F1F4F9] hover:border-slate-400'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className={`text-[11px] font-bold leading-tight ${isSelected ? 'text-slate-200' : 'text-slate-700'}`}>
                              {opt.tier}% del tasso
                            </span>
                            {isSelected && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#2F6FD8] shrink-0" />
                            )}
                          </div>
                          
                          <div className="font-mono font-black text-sm">
                            {formatRate3Decimals(opt.rateValue)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dettaglio tasso selezionato */}
                <div className="pt-2 border-t border-[#D5DDEA] flex items-center justify-between text-xs">
                  <span className="text-[#10275A] font-medium">
                    Tasso applicato alla simulazione:
                  </span>
                  <strong className="font-mono font-black text-[#1E4A9A] text-sm">
                    {formatRate3Decimals(result.simestRate)}
                  </strong>
                </div>
              </div>

            </div>

            {/* ALERTS SECTION - la soglia minima di "digitalEcoCategoryLabel" (isTransitionBelowMin)
                ha ora un proprio frame dedicato, analogo a "Superamento % Massima Ammissibile" per
                "otherCategoryLabel", posizionato subito dopo i box investimenti. */}
            {(isSubsidiaryExceedsOther || isSubsidiaryExceedsLimit ||
              isLatamInvestmentPlanBelowMin || isLatamInvestmentPlanExceedsOther) && (
              <div className="space-y-2">
                {/* Alert 2: Finanziamento controllate > Altri investimenti (o > Investimenti in
                    sostenibilità per Competitività America Latina) */}
                {isSubsidiaryExceedsOther && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-red-900 text-xs flex items-start gap-2.5 shadow-2xs">
                    <AlertOctagon className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <div>
                      <strong>{isLatamStyleMeasure ? 'Superamento quota Investimenti in sostenibilità:' : 'Superamento quota Altri investimenti:'}</strong> l'importo{' '}
                      <strong>Finanziamento a controllate</strong> ({formatEuro2Decimals(subsidiary)}) non può superare la voce{' '}
                      <strong>{isLatamStyleMeasure ? 'Investimenti in sostenibilità, innovazione e rafforzamento patrimoniale' : 'Altri investimenti'}</strong> ({formatEuro2Decimals(isLatamStyleMeasure ? digitalEco : other)}), di cui costituisce una quota componente (&quot;di cui&quot;).
                    </div>
                  </div>
                )}

                {/* Alert 3: Finanziamento controllate > Limite controllate */}
                {isSubsidiaryExceedsLimit && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2.5 shadow-2xs">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <strong>Superamento limite controllate:</strong> l'importo{' '}
                      <strong>Finanziamento a controllate</strong> ({formatEuro2Decimals(subsidiary)}) è superiore al{' '}
                      <strong>Limite finanziamento a controllate</strong> consentito di {formatEuro2Decimals(subsidiariesLimitRule.limit)}
                      {subsidiariesLimitRule.note ? ` (${subsidiariesLimitRule.note})` : ''}.
                    </div>
                  </div>
                )}

                {/* Alert 4: Piano di investimenti America Latina inferiore al minimo (30% del totale) */}
                {isLatamInvestmentPlanBelowMin && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2.5 shadow-2xs">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <strong>Soglia minima Piano di investimenti {latamRegion.name} non rispettata:</strong> l'importo ({formatEuro2Decimals(latamInvestmentPlan)}) è inferiore alla quota minima richiesta del{' '}
                      <strong>30%</strong> ({formatEuro2Decimals(minRequiredLatamInvestmentPlan)}) applicata al totale investimenti ({formatEuro2Decimals(totalSimulated)}).
                    </div>
                  </div>
                )}

                {/* Alert 5: Piano di investimenti America Latina > Investimenti e sviluppo mercato in America Centrale o meridionale */}
                {isLatamInvestmentPlanExceedsOther && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-red-900 text-xs flex items-start gap-2.5 shadow-2xs">
                    <AlertOctagon className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <div>
                      <strong>Superamento quota Investimenti e sviluppo mercato:</strong> l'importo{' '}
                      <strong>Piano di investimenti da rendicontare {latamRegion.locative}</strong> ({formatEuro2Decimals(latamInvestmentPlan)}) non può superare la voce{' '}
                      <strong>{otherCategoryLabel}</strong> ({formatEuro2Decimals(other)}), di cui costituisce una quota componente (&quot;di cui&quot;).
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* SEZIONE 2: INPUT INVESTIMENTI - Fiere ed Eventi Internazionali, E-Commerce,
                Inserimento Mercati Esteri e Certificazioni e Consulenze usano un unico importo
                totale, senza ripartizione (né il finanziamento a controllate). Temporary Manager &
                Export Specialist fa eccezione: pur condividendo il resto della struttura, prevede
                comunque due categorie di spesa (contratto TM ≥ 60%, altre spese progetto ≤ 40%). */}
            {showSingleInvestmentBox ? (
              <div className="p-4 rounded-xl border border-[#D5DDEA] bg-[#F1F4F9]/40">
                <label
                  htmlFor="input-fiere-investment"
                  className="text-xs font-bold text-[#10275A] flex items-center gap-1.5 mb-1.5"
                >
                  <Layers className="w-4 h-4 text-slate-600" />
                  <span>Importo Investimento</span>
                </label>

                <div className="relative mt-2">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-sm pointer-events-none">
                    €
                  </span>
                  <CurrencyInputField
                    id="input-fiere-investment"
                    value={other}
                    onChange={handleUpdateFiereInvestment}
                    placeholder="0,00"
                    min={measure?.minAmount}
                    className="w-full pl-8 pr-4 py-2.5 rounded-lg border border-[#D5DDEA] bg-white font-mono font-bold text-base text-[#10275A] focus:outline-hidden focus:ring-2 focus:ring-[#1E4A9A] focus:border-[#1E4A9A] transition shadow-2xs"
                  />
                </div>
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Box 1: Investimenti transizione digitale ed ecologica */}
              <div className={`p-4 rounded-xl border transition-all ${
                isTransitionBelowMin || (isLatamStyleMeasure && (isSubsidiaryExceedsOther || isSubsidiaryExceedsLimit))
                  ? 'border-amber-300 bg-amber-50/40 ring-1 ring-amber-400/40'
                  : 'border-[#88B792] bg-[#ECF4EE]/40'
              }`}>
                <div className="flex items-center justify-between mb-1.5">
                  <label 
                    htmlFor="input-digital-eco-investments" 
                    className="text-xs font-bold text-[#10275A] flex items-center gap-1.5"
                  >
                    <Leaf className="w-4 h-4 text-[#3C6E47]" />
                    <span>{digitalEcoCategoryLabel}</span>
                  </label>
                  <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded ${
                    isTransitionBelowMin 
                      ? 'bg-amber-100 text-amber-900 border border-amber-300' 
                      : 'bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792]'
                  }`}>
                    {formatPercent2Decimals(actualTransitionPercent)} (min {formatPercent2Decimals(transitionRule.percent)})
                  </span>
                </div>

                <div className="relative mt-2">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-sm pointer-events-none">
                    €
                  </span>
                  <CurrencyInputField
                    id="input-digital-eco-investments"
                    value={digitalEco}
                    onChange={handleUpdateDigitalEco}
                    placeholder="0,00"
                    className="w-full pl-8 pr-4 py-2.5 rounded-lg border border-[#D5DDEA] bg-white font-mono font-bold text-base text-[#10275A] focus:outline-hidden focus:ring-2 focus:ring-[#3C6E47] focus:border-[#3C6E47] transition shadow-2xs"
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                  <span>Quota minima richiesta:</span>
                  <strong className="font-mono text-[#10275A]">
                    {formatEuro2Decimals(minRequiredDigitalEco)} ({formatPercent2Decimals(transitionRule.percent)})
                  </strong>
                </div>

                {/* di cui: Finanziamento a controllate - per Competitività America Latina è nidificato
                    qui (Investimenti in sostenibilità), non nella categoria "Altre spese e
                    investimenti" come per le altre misure */}
                {isLatamStyleMeasure && (
                <div className="pt-3 mt-3 border-t border-[#88B792]/60 pl-3 sm:pl-4 relative">
                  <div className="absolute left-0 top-3 bottom-1 w-0.5 bg-[#1E4A9A] rounded" />

                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="input-subsidiary-financing"
                      className="text-xs font-bold text-[#1E4A9A] flex items-center gap-1.5"
                    >
                      <CornerDownRight className="w-3.5 h-3.5 text-[#1E4A9A]" />
                      <Building2 className="w-3.5 h-3.5 text-[#1E4A9A]" />
                      <span>di cui: Finanziamento a controllate</span>
                    </label>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-[#1E4A9A] border border-[#D5DDEA] font-mono">
                      Cap: {formatEuro2Decimals(subsidiariesLimitRule.limit)}
                    </span>
                  </div>

                  <div className="relative mt-1.5">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-[#1E4A9A] font-bold text-sm pointer-events-none">
                      €
                    </span>
                    <CurrencyInputField
                      id="input-subsidiary-financing"
                      value={subsidiary}
                      onChange={handleUpdateSubsidiary}
                      placeholder="0,00"
                      className={`w-full pl-8 pr-4 py-2 rounded-lg border bg-white font-mono font-bold text-sm text-[#10275A] focus:outline-hidden transition shadow-2xs ${
                        isSubsidiaryExceedsOther || isSubsidiaryExceedsLimit
                          ? 'border-red-400 focus:ring-2 focus:ring-red-400'
                          : 'border-[#D5DDEA] focus:ring-2 focus:ring-[#1E4A9A]'
                      }`}
                    />
                  </div>
                </div>
                )}
              </div>

              {/* Box 2 & 3: Altri investimenti con di cui Finanziamento a controllate */}
              <div className={`p-4 rounded-xl border transition-all space-y-3.5 ${
                isOtherExceedsMaxPercent ||
                (!isLatamStyleMeasure && (isSubsidiaryExceedsOther || isSubsidiaryExceedsLimit)) ||
                (isLatamStyleMeasure && (isLatamInvestmentPlanBelowMin || isLatamInvestmentPlanExceedsOther))
                  ? 'border-amber-300 bg-amber-50/30 ring-1 ring-amber-400/30'
                  : 'border-[#D5DDEA] bg-[#F1F4F9]/40'
              }`}>
                {/* Box 2: Altri investimenti */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="input-other-investments"
                      className="text-xs font-bold text-[#10275A] flex items-center gap-1.5"
                    >
                      <Layers className="w-4 h-4 text-slate-600" />
                      <span>{otherCategoryLabel}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded ${
                        isOtherExceedsMaxPercent
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-white border border-[#D5DDEA] text-slate-800'
                      }`}>
                        {formatPercent2Decimals(actualOtherPercent)} (max {formatPercent2Decimals(maxOtherPercent)})
                      </span>
                    </div>
                  </div>

                  <div className="relative mt-2">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-sm pointer-events-none">
                      €
                    </span>
                    <CurrencyInputField
                      id="input-other-investments"
                      value={other}
                      onChange={handleUpdateOther}
                      placeholder="0,00"
                      className={`w-full pl-8 pr-4 py-2.5 rounded-lg border bg-white font-mono font-bold text-base text-[#10275A] focus:outline-hidden transition shadow-2xs ${
                        isOtherExceedsMaxPercent
                          ? 'border-amber-400 focus:ring-2 focus:ring-amber-500'
                          : 'border-[#D5DDEA] focus:ring-2 focus:ring-[#1E4A9A] focus:border-[#1E4A9A]'
                      }`}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                    <span>Valore massimo ammissibile:</span>
                    <strong className="font-mono text-[#10275A]">
                      {formatEuro2Decimals(maxOtherAmountByDigitalEco)} ({formatPercent2Decimals(maxOtherPercent)})
                    </strong>
                  </div>
                </div>

                {/* Box 3: Finanziamento a controllate (Di cui) - non previsto per Temporary
                    Manager & Export Specialist, che prevede solo le due categorie di spesa
                    (contratto TM / altre spese progetto); per Competitività America Latina è
                    nidificato invece nel Box 1 (Investimenti in sostenibilità), vedi sopra. */}
                {!isTemporaryManagerMeasure && !isLatamStyleMeasure && (
                <div className="pt-3 border-t border-[#D5DDEA] pl-3 sm:pl-4 relative">
                  <div className="absolute left-0 top-3 bottom-1 w-0.5 bg-[#1E4A9A] rounded" />

                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="input-subsidiary-financing"
                      className="text-xs font-bold text-[#1E4A9A] flex items-center gap-1.5"
                    >
                      <CornerDownRight className="w-3.5 h-3.5 text-[#1E4A9A]" />
                      <Building2 className="w-3.5 h-3.5 text-[#1E4A9A]" />
                      <span>di cui: Finanziamento a controllate</span>
                    </label>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-[#1E4A9A] border border-[#D5DDEA] font-mono">
                      Cap: {formatEuro2Decimals(subsidiariesLimitRule.limit)}
                    </span>
                  </div>

                  <div className="relative mt-1.5">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-[#1E4A9A] font-bold text-sm pointer-events-none">
                      €
                    </span>
                    <CurrencyInputField
                      id="input-subsidiary-financing"
                      value={subsidiary}
                      onChange={handleUpdateSubsidiary}
                      placeholder="0,00"
                      className={`w-full pl-8 pr-4 py-2 rounded-lg border bg-white font-mono font-bold text-sm text-[#10275A] focus:outline-hidden transition shadow-2xs ${
                        isSubsidiaryExceedsOther || isSubsidiaryExceedsLimit
                          ? 'border-red-400 focus:ring-2 focus:ring-red-400'
                          : 'border-[#D5DDEA] focus:ring-2 focus:ring-[#1E4A9A]'
                      }`}
                    />
                  </div>
                </div>
                )}

                {/* Sotto-voce "di cui" specifica di Competitività America Latina, nidificata in
                    "Investimenti e sviluppo mercato in America Centrale o meridionale": Piano di
                    investimenti America Latina, mostrato solo se la condizione di ammissibilità
                    corrispondente è selezionata. */}
                {isLatamStyleMeasure && isLatamInvestmentPlanConditionActive && (
                  <div className="pt-3 border-t border-[#D5DDEA] pl-3 sm:pl-4 relative">
                    <div className="absolute left-0 top-3 bottom-1 w-0.5 bg-[#1E4A9A] rounded" />

                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <label
                        htmlFor="input-latam-investment-plan"
                        className="text-xs font-bold text-[#1E4A9A] flex items-center gap-1.5"
                      >
                        <CornerDownRight className="w-3.5 h-3.5 text-[#1E4A9A] shrink-0" />
                        <span>di cui: Piano di investimenti da rendicontare {latamRegion.locative}</span>
                      </label>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-[#1E4A9A] border border-[#D5DDEA] font-mono shrink-0">
                        min 30% tot.
                      </span>
                    </div>

                    <div className="relative mt-1.5">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-[#1E4A9A] font-bold text-sm pointer-events-none">
                        €
                      </span>
                      <CurrencyInputField
                        id="input-latam-investment-plan"
                        value={latamInvestmentPlan}
                        onChange={handleUpdateLatamInvestmentPlan}
                        placeholder="0,00"
                        className={`w-full pl-8 pr-4 py-2 rounded-lg border bg-white font-mono font-bold text-sm text-[#10275A] focus:outline-hidden transition shadow-2xs ${
                          isLatamInvestmentPlanBelowMin || isLatamInvestmentPlanExceedsOther
                            ? 'border-red-400 focus:ring-2 focus:ring-red-400'
                            : 'border-[#D5DDEA] focus:ring-2 focus:ring-[#1E4A9A]'
                        }`}
                      />
                    </div>

                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600">
                      <span>Quota minima richiesta:</span>
                      <strong className="font-mono text-[#10275A]">
                        {formatEuro2Decimals(minRequiredLatamInvestmentPlan)} (30%)
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              {/* Box 4 e 5: Consulenze per la conformità alle norme ambientali e Consulenze e
                  asseverazioni per la presentazione della pratica - voci di spesa indipendenti
                  specifiche di Competitività America Latina (non "di cui" di alcuna categoria); solo
                  la seconda è soggetta a un limite massimo (5% del totale). */}
              {isLatamStyleMeasure && (
                <>
                  <div className="p-4 rounded-xl border transition-all border-[#D5DDEA] bg-[#F1F4F9]/40">
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="input-latam-environmental-consulting"
                        className="text-xs font-bold text-[#10275A] flex items-center gap-1.5"
                      >
                        <Layers className="w-4 h-4 text-slate-600" />
                        <span>Consulenze per la conformità alle norme ambientali</span>
                      </label>
                    </div>

                    <div className="relative mt-2">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-sm pointer-events-none">
                        €
                      </span>
                      <CurrencyInputField
                        id="input-latam-environmental-consulting"
                        value={latamEnvironmentalConsulting}
                        onChange={handleUpdateLatamEnvironmentalConsulting}
                        placeholder="0,00"
                        className="w-full pl-8 pr-4 py-2.5 rounded-lg border border-[#D5DDEA] bg-white font-mono font-bold text-base text-[#10275A] focus:outline-hidden focus:ring-2 focus:ring-[#1E4A9A] focus:border-[#1E4A9A] transition shadow-2xs"
                      />
                    </div>
                  </div>

                  <div className={`p-4 rounded-xl border transition-all ${
                    isLatamApplicationConsultingExceedsMax
                      ? 'border-amber-300 bg-amber-50/30 ring-1 ring-amber-400/30'
                      : 'border-[#D5DDEA] bg-[#F1F4F9]/40'
                  }`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="input-latam-application-consulting"
                        className="text-xs font-bold text-[#10275A] flex items-center gap-1.5"
                      >
                        <Layers className="w-4 h-4 text-slate-600" />
                        <span>Consulenze e asseverazioni per la presentazione della pratica</span>
                      </label>
                      <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded ${
                        isLatamApplicationConsultingExceedsMax
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-white border border-[#D5DDEA] text-slate-800'
                      }`}>
                        max 5% tot.
                      </span>
                    </div>

                    <div className="relative mt-2">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-sm pointer-events-none">
                        €
                      </span>
                      <CurrencyInputField
                        id="input-latam-application-consulting"
                        value={latamApplicationConsulting}
                        onChange={handleUpdateLatamApplicationConsulting}
                        placeholder="0,00"
                        className={`w-full pl-8 pr-4 py-2.5 rounded-lg border bg-white font-mono font-bold text-base text-[#10275A] focus:outline-hidden transition shadow-2xs ${
                          isLatamApplicationConsultingExceedsMax
                            ? 'border-amber-400 focus:ring-2 focus:ring-amber-500'
                            : 'border-[#D5DDEA] focus:ring-2 focus:ring-[#1E4A9A] focus:border-[#1E4A9A]'
                        }`}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                      <span>Valore massimo ammissibile:</span>
                      <strong className="font-mono text-[#10275A]">
                        {formatEuro2Decimals(maxAllowedLatamApplicationConsulting)} (5%)
                      </strong>
                    </div>
                  </div>
                </>
              )}
            </div>
            )}

            {/* RIGA ALERT: % Minima Non Raggiunta per digitalEcoCategoryLabel (subito dopo i box investimenti) */}
            {isTransitionBelowMin && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs shadow-xs space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold text-amber-900 text-sm flex items-center gap-1.5">
                        <span>% Massima Ammissibile per &quot;{digitalEcoCategoryLabel}&quot; insufficiente</span>
                      </div>
                      <p className="text-amber-900/90 leading-relaxed">
                        La quota di Investimenti per <strong>{digitalEcoCategoryLabel}</strong> inserita (<span className="font-mono font-bold">{formatEuro2Decimals(digitalEco)}</span>, pari al <span className="font-mono font-bold text-red-700">{formatPercent2Decimals(actualTransitionPercent)}</span> del totale) non raggiunge la <strong>percentuale minima richiesta del {formatPercent2Decimals(transitionRule.percent)}</strong>.
                        {transitionRule.note && (
                          <span className="block mt-0.5 text-amber-800 font-medium">
                            Nota: {transitionRule.note}
                          </span>
                        )}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] pt-1 text-amber-950 font-medium">
                        <span>
                          • Quota inserita: <strong className="font-mono text-red-700">{formatPercent2Decimals(actualTransitionPercent)}</strong>
                        </span>
                        <span>
                          • % minima richiesta: <strong className="font-mono text-[#10275A]">{formatPercent2Decimals(transitionRule.percent)}</strong>
                        </span>
                        <span>
                          • Importo minimo richiesto: <strong className="font-mono text-[#3C6E47]">{formatEuro2Decimals(minRequiredDigitalEco)}</strong>
                        </span>
                        {shortfallDigitalEco > 0 && (
                          <span className="text-red-700 font-bold">
                            • Differenza: +{formatEuro2Decimals(shortfallDigitalEco)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleReintegrateDigitalEcoToMin}
                    className="self-start sm:self-center shrink-0 px-3 py-1.5 rounded-lg bg-[#2F6FD8] hover:bg-[#2256AD] text-white font-bold text-[11px] shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Reintegra al minimo ({formatPercent2Decimals(transitionRule.percent)})</span>
                  </button>
                </div>
              </div>
            )}

            {/* RIGA ALERT: Superamento % Massima Ammissibile per "Altri investimenti" (subito dopo i box investimenti) */}
            {isOtherExceedsMaxPercent && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs shadow-xs space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold text-amber-900 text-sm flex items-center gap-1.5">
                        <span>Superamento % Massima Ammissibile per &quot;{otherCategoryLabel}&quot;</span>
                      </div>
                      <p className="text-amber-900/90 leading-relaxed">
                        La quota di <strong>{otherCategoryLabel}</strong> inserita (<span className="font-mono font-bold">{formatEuro2Decimals(other)}</span>, pari al <span className="font-mono font-bold text-red-700">{formatPercent2Decimals(actualOtherPercent)}</span> del totale) supera la <strong>percentuale massima ammissibile del {formatPercent2Decimals(maxOtherPercent)}</strong> (reciproco del vincolo minimo obbligatorio di {digitalEcoCategoryLabel} del {formatPercent2Decimals(transitionRule.percent)}).
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] pt-1 text-amber-950 font-medium">
                        <span>
                          • Quota inserita: <strong className="font-mono text-red-700">{formatPercent2Decimals(actualOtherPercent)}</strong>
                        </span>
                        <span>
                          • % massima consentita: <strong className="font-mono text-[#10275A]">{formatPercent2Decimals(maxOtherPercent)}</strong>
                        </span>
                        <span>
                          • Importo massimo ammissibile: <strong className="font-mono text-[#3C6E47]">{formatEuro2Decimals(maxOtherAmountByDigitalEco)}</strong>
                        </span>
                        {excessOtherAmount > 0 && (
                          <span className="text-red-700 font-bold">
                            • Eccedenza: +{formatEuro2Decimals(excessOtherAmount)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAlignOtherToMax}
                    className="self-start sm:self-center shrink-0 px-3 py-1.5 rounded-lg bg-[#2F6FD8] hover:bg-[#2256AD] text-white font-bold text-[11px] shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Riallinea al max ({formatPercent2Decimals(maxOtherPercent)})</span>
                  </button>
                </div>
              </div>
            )}

            {/* RIGA ALERT: Superamento % Massima Ammissibile per "Consulenze e asseverazioni per la
                presentazione della pratica" (5% del totale, unica voce indipendente soggetta a un
                limite massimo) */}
            {isLatamApplicationConsultingExceedsMax && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs shadow-xs space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold text-amber-900 text-sm flex items-center gap-1.5">
                        <span>Superamento % Massima Ammissibile per &quot;Consulenze e asseverazioni per la presentazione della pratica&quot;</span>
                      </div>
                      <p className="text-amber-900/90 leading-relaxed">
                        La quota di <strong>Consulenze e asseverazioni per la presentazione della pratica</strong> inserita (<span className="font-mono font-bold">{formatEuro2Decimals(latamApplicationConsulting)}</span>, pari al <span className="font-mono font-bold text-red-700">{formatPercent2Decimals(actualLatamApplicationConsultingPercent)}</span> del totale) supera la <strong>percentuale massima ammissibile del 5,00%</strong>.
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] pt-1 text-amber-950 font-medium">
                        <span>
                          • Quota inserita: <strong className="font-mono text-red-700">{formatPercent2Decimals(actualLatamApplicationConsultingPercent)}</strong>
                        </span>
                        <span>
                          • % massima consentita: <strong className="font-mono text-[#10275A]">5,00%</strong>
                        </span>
                        <span>
                          • Importo massimo ammissibile: <strong className="font-mono text-[#3C6E47]">{formatEuro2Decimals(maxAllowedLatamApplicationConsulting)}</strong>
                        </span>
                        {excessLatamApplicationConsultingAmount > 0 && (
                          <span className="text-red-700 font-bold">
                            • Eccedenza: +{formatEuro2Decimals(excessLatamApplicationConsultingAmount)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAlignLatamApplicationConsultingToMax}
                    className="self-start sm:self-center shrink-0 px-3 py-1.5 rounded-lg bg-[#2F6FD8] hover:bg-[#2256AD] text-white font-bold text-[11px] shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Riallinea al max (5%)</span>
                  </button>
                </div>
              </div>
            )}

            {/* RIEPILOGO INVESTIMENTO SIMULATO (subito dopo i box degli importi) - per le misure
                a importo unico non serve: l'unico box "Importo Investimento" coincide sempre col
                totale, quindi questo riepilogo ripeterebbe lo stesso identico dato senza
                aggiungere informazione. Temporary Manager, pur condividendo il resto della
                struttura, prevede due categorie di spesa e quindi mostra il riepilogo. */}
            {!showSingleInvestmentBox && (
              <div className="p-3 bg-[#F1F4F9] rounded-xl border border-[#D5DDEA] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#3C6E47]" />
                    <span className="text-slate-600">{isTemporaryManagerMeasure ? 'Contratto TM:' : isLatamStyleMeasure ? 'Sostenibilità/Innovazione:' : 'Transizione Dig./Ecol.:'}</span>
                    <strong className="font-mono text-[#10275A]">
                      {formatEuro2Decimals(digitalEco)} ({formatPercent2Decimals(actualTransitionPercent)})
                    </strong>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
                    <span className="text-slate-600">{otherCategoryLabel}:</span>
                    <strong className="font-mono text-[#10275A]">
                      {formatEuro2Decimals(other)} ({formatPercent2Decimals(actualOtherPercent)})
                    </strong>
                  </div>

                  {subsidiary > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#1E4A9A]" />
                      <span className="text-[#1E4A9A]">di cui Controllate:</span>
                      <strong className="font-mono text-[#1E4A9A]">
                        {formatEuro2Decimals(subsidiary)}
                      </strong>
                    </div>
                  )}

                  {isLatamStyleMeasure && isLatamInvestmentPlanConditionActive && latamInvestmentPlan > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#1E4A9A]" />
                      <span className="text-[#1E4A9A]">di cui Piano {latamRegion.name}:</span>
                      <strong className="font-mono text-[#1E4A9A]">
                        {formatEuro2Decimals(latamInvestmentPlan)}
                      </strong>
                    </div>
                  )}

                  {isLatamStyleMeasure && latamEnvironmentalConsulting > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                      <span className="text-slate-600">Consulenze Ambientali:</span>
                      <strong className="font-mono text-[#10275A]">
                        {formatEuro2Decimals(latamEnvironmentalConsulting)}
                      </strong>
                    </div>
                  )}

                  {isLatamStyleMeasure && latamApplicationConsulting > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                      <span className="text-slate-600">Consulenze Pratica:</span>
                      <strong className="font-mono text-[#10275A]">
                        {formatEuro2Decimals(latamApplicationConsulting)}
                      </strong>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-slate-500 font-medium">Totale Investimento Simulato:</span>
                  <strong className="text-sm font-mono font-black text-[#10275A] bg-white px-2.5 py-1 rounded-lg border border-[#D5DDEA] shadow-2xs">
                    {formatEuro2Decimals(totalSimulated)}
                  </strong>
                </div>
              </div>
            )}

            {/* SEZIONE 3: CONFRONTO CON IL PLAFOND DE MINIMIS & VERIFICA LIVELLI RATING MCC */}
            <div className="p-4 rounded-xl border border-[#D5DDEA] bg-white shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#D5DDEA]">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#10275A] text-[#2F6FD8] flex items-center justify-center font-bold text-xs shrink-0">
                    <Scale className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-serif font-bold uppercase tracking-wide text-[#10275A]">
                      Confronto Plafond De Minimis & Analisi per Livello di Rating MCC
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Verifica del rispetto del tetto massimo di aiuti De Minimis ({formatEuro2Decimals(deMinimisAvailable)})
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-md border ${
                    isActiveTotalExceeded
                      ? 'bg-red-100 text-red-900 border-red-300'
                      : 'bg-[#ECF4EE] text-[#3C6E47] border-[#88B792]'
                  }`}>
                    {isActiveTotalExceeded ? 'Attenzione: Eccedenza Plafond' : 'Plafond De Minimis Rispettato'}
                  </span>
                </div>
              </div>

              {/* Progress bar visuale capienza De Minimis */}
              <div className="p-3 rounded-lg bg-[#F1F4F9] border border-[#D5DDEA] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                    <Gauge className="w-3.5 h-3.5 text-[#1E4A9A]" />
                    Utilizzo Plafond De Minimis:
                  </span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-slate-600 font-bold">{formatEuro2Decimals(activeTotalDeMinimis)}</span>
                    <span className="text-slate-400">/</span>
                    <span className="text-[#10275A] font-black">{formatEuro2Decimals(deMinimisAvailable)}</span>
                    <span className={`text-[11px] font-bold px-1.5 py-0.2 rounded ${
                      isActiveTotalExceeded ? 'bg-red-100 text-red-800' : 'bg-[#ECF4EE] text-[#3C6E47]'
                    }`}>
                      ({activeUsagePercent}%)
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full h-2.5 bg-[#D5DDEA] rounded-full overflow-hidden flex">
                  <div 
                    className={`h-full transition-all duration-300 ${
                      isActiveTotalExceeded ? 'bg-red-600' : activeUsagePercent > 80 ? 'bg-[#2F6FD8]' : 'bg-[#3C6E47]'
                    }`}
                    style={{ width: `${Math.min(100, activeUsagePercent)}%` }}
                  />
                </div>

                <div className="flex justify-between items-center text-[10px] text-slate-500 font-mono">
                  <span>€ 0,00</span>
                  {isActiveTotalExceeded ? (
                    <span className="text-red-700 font-bold">
                      Eccedenza di {formatEuro2Decimals(activeDelta)} oltre il plafond consentito
                    </span>
                  ) : (
                    <span className="text-[#3C6E47] font-bold">
                      Capienza residua disponibile: {formatEuro2Decimals(activeDelta)}
                    </span>
                  )}
                  <span>{formatEuro2Decimals(deMinimisAvailable)}</span>
                </div>
              </div>

              {/* ANALISI PER TUTTI I LIVELLI DI RATING MCC */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#10275A]">
                    <Info className="w-3.5 h-3.5 text-[#1E4A9A]" />
                    <span>
                      {!hasSpecificRatingSelected
                        ? 'Verifica assorbimento De Minimis e rispetto plafond per ciascun livello di Rating MCC:'
                        : 'Verifica e confronto fasce di Rating MCC:'}
                    </span>
                  </div>
                  {onGoToMccRatingTab && (
                    <button
                      type="button"
                      onClick={() => onGoToMccRatingTab(currentEntity)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3C6E47] hover:underline cursor-pointer"
                      title="Calcola la classe con il Modello Ufficiale del Fondo di Garanzia MCC"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      <span>Calcola Rating MCC</span>
                    </button>
                  )}
                </div>

                {!hasSpecificRatingSelected && (
                  <p className="text-[11px] text-slate-600 leading-relaxed bg-[#F1F4F9] p-2 rounded-md border border-[#D5DDEA]">
                    Poiché non è stata selezionata una classe specifica di scoring MCC, l'ESL del finanziamento agevolato varia in base alla fascia di merito creditizio dell'impresa. La tabella sottostante evidenzia per ogni livello se la combinazione simulata eccede o rispetta il plafond De Minimis; il fondo perduto massimo e il totale De Minimis della simulazione usano la fascia intermedia (classi 3-5).
                  </p>
                )}

                {/* Griglia 3 Fasce MCC */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  
                  {/* Fascia 1: Classe 1 - 2 */}
                  <div 
                    onClick={() => {
                      const newMcc = selectedRatingGroup === 'class_1_2' ? undefined : 1;
                      onChangeInput({ ...input, mccRatingClass: newMcc });
                    }}
                    className={`p-3 rounded-xl border transition-all flex flex-col justify-between space-y-3 cursor-pointer hover:shadow-md ${
                      selectedRatingGroup === 'class_1_2'
                        ? 'border-[#3C6E47] bg-[#ECF4EE] ring-2 ring-[#3C6E47]/30 shadow-xs'
                        : isExceeded1_2
                        ? 'border-red-200 bg-red-50/20 hover:border-red-300'
                        : 'border-[#88B792] bg-white hover:border-[#3C6E47]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792] font-bold text-[10px]">
                            Classe 1 - 2
                          </span>
                          {selectedRatingGroup === 'class_1_2' && (
                            <span className="px-1.5 py-0.5 rounded bg-[#3C6E47] text-white font-bold text-[9px] uppercase">
                              Attivo
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Importo Finanziamento:</span>
                          <strong className="font-mono text-slate-900">{formatEuro2Decimals(subsidizedLoanAmount)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Fondo Perduto:</span>
                          <strong className="font-mono text-slate-900">{formatEuro2Decimals(grantAmount)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>ESL Finanziamento:</span>
                          <strong className="font-mono text-sky-900">{formatEuro2Decimals(loanEsl1_2)}</strong>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-slate-200/80 font-bold">
                          <span className="text-slate-900">De Minimis Totale:</span>
                          <span className={`font-mono text-sm ${isExceeded1_2 ? 'text-red-700' : 'text-slate-900'}`}>
                            {formatEuro2Decimals(totalDeMinimis1_2)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Esito rispetto plafond */}
                    <div className={`p-2 rounded-lg border text-center ${
                      isExceeded1_2
                        ? 'bg-red-50 border-red-300 text-red-900'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    }`}>
                      <div className="font-bold text-[11px] flex items-center justify-center gap-1">
                        {isExceeded1_2 ? (
                          <>
                            <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                            <span>ECCEDE IL PLAFOND</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>CONFORME AL PLAFOND</span>
                          </>
                        )}
                      </div>
                      <div className="text-[10px] font-mono mt-0.5">
                        {isExceeded1_2 
                          ? `Eccedenza: -${formatEuro2Decimals(delta1_2)} (${usagePercent1_2}%)` 
                          : `Residuo: +${formatEuro2Decimals(delta1_2)} (${usagePercent1_2}%)`}
                      </div>
                    </div>
                  </div>

                  {/* Fascia 2: Classe 3 - 4 - 5 */}
                  <div 
                    onClick={() => {
                      const newMcc = selectedRatingGroup === 'class_3_4_5' ? undefined : 3;
                      onChangeInput({ ...input, mccRatingClass: newMcc });
                    }}
                    className={`p-3 rounded-xl border transition-all flex flex-col justify-between space-y-3 cursor-pointer hover:shadow-md ${
                      selectedRatingGroup === 'class_3_4_5'
                        ? 'border-[#2F6FD8] bg-[#EEF4FD] ring-2 ring-[#2F6FD8]/30 shadow-xs'
                        : isExceeded3_4_5
                        ? 'border-red-200 bg-red-50/20 hover:border-red-300'
                        : 'border-[#9CBDF2] bg-white hover:border-[#2F6FD8]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#EEF4FD] text-[#2F6FD8] border border-[#9CBDF2] font-bold text-[10px]">
                            Classe 3 - 4 - 5
                          </span>
                          {selectedRatingGroup === 'class_3_4_5' && (
                            <span className="px-1.5 py-0.5 rounded bg-[#2F6FD8] text-white font-bold text-[9px] uppercase">
                              Attivo
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Importo Finanziamento:</span>
                          <strong className="font-mono text-[#10275A]">{formatEuro2Decimals(subsidizedLoanAmount)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Fondo Perduto:</span>
                          <strong className="font-mono text-[#10275A]">{formatEuro2Decimals(grantAmount)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>ESL Finanziamento:</span>
                          <strong className="font-mono text-[#1E4A9A]">{formatEuro2Decimals(loanEsl3_4_5)}</strong>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-[#D5DDEA] font-bold">
                          <span className="text-[#10275A]">De Minimis Totale:</span>
                          <span className={`font-mono text-sm ${isExceeded3_4_5 ? 'text-red-700' : 'text-[#10275A]'}`}>
                            {formatEuro2Decimals(totalDeMinimis3_4_5)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Esito rispetto plafond */}
                    <div className={`p-2 rounded-lg border text-center ${
                      isExceeded3_4_5
                        ? 'bg-red-50 border-red-300 text-red-900'
                        : 'bg-[#ECF4EE] border-[#88B792] text-[#3C6E47]'
                    }`}>
                      <div className="font-bold text-[11px] flex items-center justify-center gap-1">
                        {isExceeded3_4_5 ? (
                          <>
                            <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                            <span>ECCEDE IL PLAFOND</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#3C6E47]" />
                            <span>CONFORME AL PLAFOND</span>
                          </>
                        )}
                      </div>
                      <div className="text-[10px] font-mono mt-0.5">
                        {isExceeded3_4_5 
                          ? `Eccedenza: -${formatEuro2Decimals(delta3_4_5)} (${usagePercent3_4_5}%)` 
                          : `Residuo: +${formatEuro2Decimals(delta3_4_5)} (${usagePercent3_4_5}%)`}
                      </div>
                    </div>
                  </div>

                  {/* Fascia 3: Classi Superiori 6 - 9 */}
                  <div 
                    onClick={() => {
                      const newMcc = selectedRatingGroup === 'class_superior' ? undefined : 6;
                      onChangeInput({ ...input, mccRatingClass: newMcc });
                    }}
                    className={`p-3 rounded-xl border transition-all flex flex-col justify-between space-y-3 cursor-pointer hover:shadow-md ${
                      selectedRatingGroup === 'class_superior'
                        ? 'border-[#1E4A9A] bg-[#F1F4F9] ring-2 ring-[#1E4A9A]/30 shadow-xs'
                        : isExceededSup
                        ? 'border-red-200 bg-red-50/20 hover:border-red-300'
                        : 'border-[#D5DDEA] bg-white hover:border-slate-400'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#F1F4F9] text-[#1E4A9A] border border-[#D5DDEA] font-bold text-[10px]">
                            Classi Superiori (6-9)
                          </span>
                          {selectedRatingGroup === 'class_superior' && (
                            <span className="px-1.5 py-0.5 rounded bg-[#1E4A9A] text-white font-bold text-[9px] uppercase">
                              Attivo
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Importo Finanziamento:</span>
                          <strong className="font-mono text-[#10275A]">{formatEuro2Decimals(subsidizedLoanAmount)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Fondo Perduto:</span>
                          <strong className="font-mono text-[#10275A]">{formatEuro2Decimals(grantAmount)}</strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>ESL Finanziamento:</span>
                          <strong className="font-mono text-[#1E4A9A]">{formatEuro2Decimals(loanEslSup)}</strong>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-[#D5DDEA] font-bold">
                          <span className="text-[#10275A]">De Minimis Totale:</span>
                          <span className={`font-mono text-sm ${isExceededSup ? 'text-red-700' : 'text-[#10275A]'}`}>
                            {formatEuro2Decimals(totalDeMinimisSup)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Esito rispetto plafond */}
                    <div className={`p-2 rounded-lg border text-center ${
                      isExceededSup
                        ? 'bg-red-50 border-red-300 text-red-900'
                        : 'bg-[#ECF4EE] border-[#88B792] text-[#3C6E47]'
                    }`}>
                      <div className="font-bold text-[11px] flex items-center justify-center gap-1">
                        {isExceededSup ? (
                          <>
                            <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                            <span>ECCEDE IL PLAFOND</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#3C6E47]" />
                            <span>CONFORME AL PLAFOND</span>
                          </>
                        )}
                      </div>
                      <div className="text-[10px] font-mono mt-0.5">
                        {isExceededSup 
                          ? `Eccedenza: -${formatEuro2Decimals(deltaSup)} (${usagePercentSup}%)` 
                          : `Residuo: +${formatEuro2Decimals(deltaSup)} (${usagePercentSup}%)`}
                      </div>
                    </div>
                  </div>

                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
