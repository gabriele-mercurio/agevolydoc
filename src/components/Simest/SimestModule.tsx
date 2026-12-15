import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  SimestMeasure, 
  SimestMeasureId, 
  SimestVerificationInput, 
  SimestVerificationResult,
  DeMinimisCalculationResult,
  EnterpriseEntity,
  ManagedCompany,
  SavedSimestAnalysis,
  SavedMccRatingAnalysis,
  SavedCompanySizeAnalysis,
  CompanySizeCategory,
  AppUser,
  SimestOfficialRateInfo,
  SimestScenarioResult,
  CreditOperationType,
  PdfBrandingData
} from '../../types';
import { SIMEST_MEASURES } from '../../data/simestMeasures';
import { DE_MINIMIS_REGULATIONS } from '../../data/deMinimisRegulations';
import { SimestVatLookup } from './SimestVatLookup';
import { OptimalScenariosFrame } from './OptimalScenariosFrame';
import { SimulatedScenarioFrame } from './SimulatedScenarioFrame';
import { formatEuro, formatPercent, calculateDeMinimis } from '../../utils/deMinimisCalculations';
import { getSimestTransitionPercentageRule, usesLatamStyleRules, getLatamStyleRegion } from '../../utils/simestCalculations';
import { fetchSimestOfficialRate, formatRatePercent, DEFAULT_SIMEST_RATE } from '../../utils/simestRateFetcher';
import { FormattedNumberInput, formatIntegerItalian } from '../common/FormattedNumberInput';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { getSimestAnalysesList } from '../../utils/simestAnalyses';
import { buildOperationLock, isLockHeldByOther } from '../../utils/operationLocks';
import { auth, setSimestMeasureLock } from '../../firebase';
import { 
  TrendingUp, 
  CheckCircle2, 
  AlertCircle, 
  AlertTriangle, 
  Info, 
  HelpCircle, 
  Percent, 
  Shield, 
  Clock, 
  Globe2, 
  Building2, 
  Sparkles,
  ArrowRight,
  ChevronRight,
  Coins,
  Wallet,
  Landmark,
  ShieldCheck,
  Scale,
  Zap,
  Leaf,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Calculator,
  Plus,
  ExternalLink,
  Gauge,
  X,
  Save,
  BookmarkCheck,
  Lock,
  Trash2
} from 'lucide-react';

interface SimestModuleProps {
  input: SimestVerificationInput;
  onChangeInput: (input: SimestVerificationInput) => void;
  result: SimestVerificationResult;
  deMinimisCalculation: DeMinimisCalculationResult;
  onGoToDeMinimisTab?: () => void;
  onGoToMccRatingTab?: (entity?: EnterpriseEntity) => void;
  onGoToCompanySizeTab?: (entity?: EnterpriseEntity) => void;
  onNavigateToDeMinimis?: (
    target: ManagedCompany | EnterpriseEntity, 
    action: 'update' | 'calculate' | 'add_and_calculate'
  ) => void;
  currentUser: AppUser;
  companies: ManagedCompany[];
  currentEntity?: EnterpriseEntity;
  onSwitchCompany?: (entity: EnterpriseEntity, simestInput?: SimestVerificationInput) => void;
  onAddCompanyToPortfolio?: (company: ManagedCompany) => void;
  onSaveSimestAnalysisToPortfolio?: (company: ManagedCompany, analysis: SavedSimestAnalysis) => void;
  onDeleteSimestAnalysisFromPortfolio?: (company: ManagedCompany, analysis: SavedSimestAnalysis) => void;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  pdfBranding?: PdfBrandingData;
}

export const SimestModule: React.FC<SimestModuleProps> = ({
  input,
  onChangeInput,
  result,
  deMinimisCalculation,
  onGoToDeMinimisTab,
  onGoToMccRatingTab,
  onGoToCompanySizeTab,
  onNavigateToDeMinimis,
  currentUser,
  companies,
  currentEntity,
  onSwitchCompany,
  onAddCompanyToPortfolio,
  onSaveSimestAnalysisToPortfolio,
  onDeleteSimestAnalysisFromPortfolio,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
  pdfBranding,
}) => {
  const permissions = getCollaboratorPermissions(currentUser);
  const canManageDeMinimis = permissions.canManageDeMinimis;
  const canManageMccRating = permissions.canManageMccRating;
  const canCreateSimestSimulation = permissions.canCreateSimestSimulation;
  const canEditSimestSimulation = permissions.canEditSimestSimulation;
  const canDeleteSimestSimulation = currentUser.role === 'consulente' || currentUser.role === 'admin';

  const [hideEligibilityCheckboxes, setHideEligibilityCheckboxes] = useState(false);
  const [hideEconomicData, setHideEconomicData] = useState(false);

  // SIMEST Official Rate State
  const [simestRateInfo, setSimestRateInfo] = useState<SimestOfficialRateInfo>(DEFAULT_SIMEST_RATE);
  const [isLoadingRate, setIsLoadingRate] = useState<boolean>(false);

  // Fetch official rate on every session access / component mount
  useEffect(() => {
    let isMounted = true;
    async function loadOfficialRate() {
      setIsLoadingRate(true);
      try {
        const data = await fetchSimestOfficialRate(false);
        if (isMounted && data) {
          setSimestRateInfo(data);
          // Sync subsidizedRate and marketBenchmarkRate if they have initial default values
          if (data.subsidizedRate10 && (input.subsidizedRate === 0.05 || !input.subsidizedRate)) {
            onChangeInput({
              ...input,
              subsidizedRate: data.subsidizedRate10,
              marketBenchmarkRate: data.referenceRate || 3.71,
            });
          }
        }
      } catch (err) {
        console.warn('Error loading SIMEST official rate on session load:', err);
      } finally {
        if (isMounted) {
          setIsLoadingRate(false);
        }
      }
    }
    loadOfficialRate();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleRefreshOfficialRate = async () => {
    setIsLoadingRate(true);
    try {
      const data = await fetchSimestOfficialRate(true);
      if (data) {
        setSimestRateInfo(data);
        onChangeInput({
          ...input,
          subsidizedRate: data.subsidizedRate10,
          marketBenchmarkRate: data.referenceRate || 3.71,
        });
      }
    } catch (err) {
      console.warn('Error refreshing SIMEST official rate:', err);
    } finally {
      setIsLoadingRate(false);
    }
  };

  const isMeasureSelected = Boolean(input.measureId && SIMEST_MEASURES[input.measureId as SimestMeasureId]);
  const currentMeasure = isMeasureSelected ? SIMEST_MEASURES[input.measureId as SimestMeasureId] : SIMEST_MEASURES.transizione_digitale_ecologica;
  // Fiere ed Eventi Internazionali: niente condizione di accesso Export/Filiera (CA4/CA5/CA6) -
  // i soli CA1, CA2 (testo dedicato), CA3 e lo scoring MCC (testo dedicato) sono richiesti, tutti in AND.
  const isFiereEventiMeasure = input.measureId === 'fiere_eventi_internazionali';
  // E-Commerce per i Mercati Esteri riusa la stessa struttura di Fiere ed Eventi Internazionali
  // (ammissibilita, condizioni geografiche, formule di Fondo Perduto/Esenzione/Anticipo, Scenario
  // Simulato a importo unico), ad eccezione delle specificita legate al singolo bilancio (che
  // restano esclusive di Fiere, dato che questa misura richiede sempre 2 bilanci depositati).
  const isEcommerceMeasure = input.measureId === 'ecommerce';
  // Inserimento Mercati Esteri riusa a sua volta la stessa struttura di E-Commerce per i Mercati
  // Esteri (misura più simile), mantenendo però i propri parametri di misura (fatturato 35%,
  // tetto € 2.500.000, durata 6 anni, spesa minima € 50.000, Grande Impresa ammessa) letti da
  // measure.* anziché duplicati: le formule condivise in questo file e in simestCalculations.ts
  // leggono sempre currentMeasure/measure invece di valori hardcoded Fiere/E-Commerce.
  const isInserimentoMercatiMeasure = input.measureId === 'inserimento_mercati';
  // Certificazioni e Consulenze Internazionali ha parametri di misura identici a E-Commerce per i
  // Mercati Esteri (20% fatturato, tetto € 500.000, spesa minima € 10.000, durata 4 anni): riusa
  // quindi la stessa struttura, incluso il check manuale sulla soglia minima di fatturato.
  const isCertificazioniConsulenzeMeasure = input.measureId === 'certificazioni_consulenze';
  // Temporary Manager & Export Specialist ha parametri di misura pressoché identici a
  // Certificazioni e Consulenze Internazionali (20% fatturato, spesa minima € 10.000, durata 4
  // anni), con tetto € 150.000 anziché € 500.000: riusa la stessa struttura, tetto letto da
  // measure.maxAmount.
  const isTemporaryManagerMeasure = input.measureId === 'temporary_manager';
  const usesFiereStyleRules = isFiereEventiMeasure || isEcommerceMeasure || isInserimentoMercatiMeasure || isCertificazioniConsulenzeMeasure || isTemporaryManagerMeasure;
  // Misure "latam-style" (Competitività America Latina, Potenziamento Mercati Africani,
  // Affiancamento strategico India): struttura generica (come Transizione Digitale ed Ecologica),
  // ma con condizioni di accesso interamente dedicate al posto delle condizioni generiche
  // CA4/CA5/CA6 ed Opzioni Speciali (Energia/USA/Meteo/AI); il testo mostrato varia solo per la
  // regione target (vedi "latamRegion").
  const isLatamStyleMeasure = usesLatamStyleRules(input.measureId);
  const latamRegion = getLatamStyleRegion(input.measureId);

  const isLargeEnterprise = input.companyType === 'GrandeImpresa';

  const isEfficiencyConditionEligible = Boolean(
    input.ca_energy_csea_list ||
    input.ca_energy_iso_certified ||
    input.ca_energy_certification_valid ||
    input.ca_energy_diagnosis_commitment
  );
  const isEnergyIntensiveActive = Boolean(
    input.ca_energy_intensive_or_efficiency && isEfficiencyConditionEligible
  );
  const isEfficiencyActive = isEnergyIntensiveActive;

  const isEnergyCompetitivenessDisabled = isLargeEnterprise && isEnergyIntensiveActive;

  // Verifica Parametri di Ammissibilità (Generali CA1, CA2, CA3 + almeno uno tra CA4, CA5, CA6 o Misure Energia)
  const isEnergyConditionEligible = !isEnergyCompetitivenessDisabled && Boolean(
    input.ca_energy_cost_increase_10 || input.ca_energy_revenue_decrease_10
  );
  const isEnergyActive = !isEnergyCompetitivenessDisabled && Boolean(
    input.ca_energy_international_competitiveness && isEnergyConditionEligible
  );

  const isOtherChecksDisabled = isEnergyIntensiveActive || isEnergyActive;

  const isUsaConditionEligible = Boolean(
    input.ca_usa_direct_export_import ||
    input.ca_usa_stable_presence ||
    input.ca_usa_investments_intent_30
  );
  const isUsaActive = !isOtherChecksDisabled && Boolean(
    input.ca_usa_interests && isUsaConditionEligible
  );

  const isWeatherConditionEligible = Boolean(
    input.ca_weather_may_2023_er_marche_toscana ||
    input.ca_weather_nov_2023_toscana ||
    input.ca_weather_jan_2026_calabria_sardegna_sicilia
  );
  const isWeatherActive = !isOtherChecksDisabled && Boolean(
    input.ca_weather_events && isWeatherConditionEligible
  );

  const isAiCommitmentActive = !isOtherChecksDisabled && Boolean(input.ca_ai_100_percent_commitment);

  // Calcolo % investimenti in Transizione Digitale o Ecologica
  let transitionPercentage = '50%';
  let transitionNote: string | null = null;

  if (isAiCommitmentActive) {
    transitionPercentage = '100%';
    transitionNote = 'Solo spese per AI';
  } else if (isEnergyIntensiveActive || isEnergyActive || isWeatherActive) {
    transitionPercentage = '10%';
  } else if (isUsaActive) {
    transitionPercentage = '20%';
  } else {
    transitionPercentage = '50%';
  }

  // Calcolo Limite finanziamento a controllate
  let subsidiariesLimit = '€ 600.000';
  let subsidiariesLimitNote: string | null = null;

  if (isLatamStyleMeasure) {
    subsidiariesLimit = '€ 600.000';
  } else if (isEnergyActive || isEnergyIntensiveActive) {
    subsidiariesLimit = '€ 1.500.000';
  } else if (isUsaActive) {
    subsidiariesLimit = '€ 1.000.000';
    subsidiariesLimitNote = 'solo per controllate USA';
  } else {
    subsidiariesLimit = '€ 600.000';
  }

  // Calcolo Durata massima finanziamento (8 anni vs 6 anni)
  const isMaxDuration8Years = Boolean(
    isEnergyIntensiveActive ||
    isEnergyActive ||
    isUsaActive ||
    isAiCommitmentActive
  );

  // Calcolo Esenzione Garanzie (SÌ se Impresa Energivora/Efficientamento, altrimenti NO)
  const isGuaranteeExempt = Boolean(isEnergyIntensiveActive);

  // Calcolo % anticipo (50% se Energivora/Efficientamento, Energia Competitività, USA o AI 100%, altrimenti 25%)
  const isAdvance50Percent = Boolean(
    isEnergyIntensiveActive ||
    isEnergyActive ||
    isUsaActive ||
    isAiCommitmentActive
  );

  // Competitività delle imprese Italiane in America Latina: esenzione garanzie solo se Start-Up o
  // Impresa Innovativa, anticipo sempre al 25% (mai 50%).
  const latamGuaranteeExempt = Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa');

  // ---- Regole "Quadro Informativo & Limiti Operativi" specifiche della misura Fiere ed Eventi
  // Internazionali: % Fondo Perduto, Importo max cofinanziamento, Esenzione garanzie ed Importo
  // massimo finanziabile sono calcolati centralmente in calculateSimestEligibility (l'unica fonte
  // usata anche per le valutazioni salvate/PDF/scenari), non ricalcolati qui: usare sempre `result`
  // per evitare che questa vista mostri un valore diverso da quello effettivamente salvato. ----
  const isGrandeImpresaFiere = input.companyType === 'GrandeImpresa';
  const fiereGeoInterestsActive = Boolean(
    input.ca_fiere_africa_interests || input.ca_fiere_latam_interests || input.ca_fiere_india_interests
  );
  // "Impresa con sede operativa nelle regioni del sud" può risultare disattivata (Grande Impresa
  // senza interessi Africa/LatAm/India): usata solo per lo stato disabled del checkbox.
  const fiereMezzogiornoDisabled = isGrandeImpresaFiere && !fiereGeoInterestsActive;
  // Esenzione garanzie: formula autonoma e diretta (non condivisa con altri rami di calcolo),
  // a differenza di % Fondo Perduto qui sotto non deriva da `result.requiredGuaranteePercent`
  // perché quel valore è 0 anche quando lo scoring MCC è semplicemente non disponibile.
  const fiereGuaranteeExempt = Boolean(
    input.mccRatingClass === 1 || input.mccRatingClass === 2 ||
    (isFiereEventiMeasure && input.ca_fiere_expo_belgrado_2027) || input.ca_fiere_latam_interests || input.ca_fiere_africa_interests
  );
  const fiereAdvance50Percent = Boolean(input.ca_fiere_usa_interests);
  const fiereYouthFemaleDisabled = isGrandeImpresaFiere;
  const fiereExportQuotaDisabled = isGrandeImpresaFiere;

  const normativeMaxGrant = typeof result.maxGrantPercentage === 'number'
    ? result.maxGrantPercentage
    : (result.grantPercentage || 0);

  let maxCofinancingAmount = 0;
  if (normativeMaxGrant > 10) {
    maxCofinancingAmount = 200000;
  } else if (normativeMaxGrant === 10) {
    maxCofinancingAmount = 100000;
  } else {
    maxCofinancingAmount = 0;
  }

  const isBonusChecksDisabled = isEnergyIntensiveActive ||
    isEnergyActive ||
    isUsaActive ||
    isWeatherActive ||
    isAiCommitmentActive;

  const isMezzogiornoDisabledEffective = usesFiereStyleRules ? fiereMezzogiornoDisabled : isBonusChecksDisabled;
  const isYouthFemaleDisabledEffective = usesFiereStyleRules ? fiereYouthFemaleDisabled : isBonusChecksDisabled;
  const isExportQuotaDisabledEffective = usesFiereStyleRules ? fiereExportQuotaDisabled : isBonusChecksDisabled;
  const effectiveGuaranteeExempt = usesFiereStyleRules
    ? fiereGuaranteeExempt
    : (isLatamStyleMeasure ? latamGuaranteeExempt : isGuaranteeExempt);
  const effectiveAdvance50Percent = usesFiereStyleRules
    ? fiereAdvance50Percent
    : (isLatamStyleMeasure ? false : isAdvance50Percent);

  // "Fatturato ≥10% verso aziende che rispettano le condizioni di cui al punto precedente" è una
  // terza condizione alternativa a sé stante (analoga a come CA6 è alternativa a CA4/CA5 pur
  // richiamandone testualmente la condizione di export), NON una sotto-condizione del gruppo
  // "Fatturato Export ≥5%".
  const isLatamExportSubConditionEligible = Boolean(
    input.ca_latam_stable_presence ||
    input.ca_latam_export_2_percent ||
    input.ca_latam_import_2_percent
  );
  const isLatamExportConditionActive = Boolean(
    input.ca_latam_export_5_percent && isLatamExportSubConditionEligible
  );
  const hasLatamAccessCondition = Boolean(
    input.ca_latam_investment_plan_30 ||
    isLatamExportConditionActive ||
    input.ca_latam_supply_chain_10_percent
  );

  const hasAccessCondition = isLatamStyleMeasure
    ? hasLatamAccessCondition
    : Boolean(
        input.ca4_export10Percent ||
        input.ca5_export3PercentEnergyAi ||
        input.ca6_supplyChainExport10Percent ||
        isAiCommitmentActive ||
        isEnergyActive ||
        isEfficiencyActive ||
        isUsaActive ||
        isWeatherActive
      );
  // E-Commerce per i Mercati Esteri, Certificazioni e Consulenze Internazionali e Temporary
  // Manager & Export Specialist (stessi parametri di misura): check manuale sulla soglia minima di
  // fatturato medio (mostrata come riferimento in result.minRevenueThreshold) sotto la quale
  // l'importo massimo finanziabile (20% del fatturato) non raggiunge la spesa minima di misura
  // (€ 10.000). Non applicabile come check di ammissibilità a Inserimento Mercati Esteri: con il
  // 35% del fatturato ammesso la soglia risulterebbe troppo esigua (€ 28.571) per giustificare un
  // check dedicato.
  const hasMinRevenueThreshold = Boolean((isEcommerceMeasure || isCertificazioniConsulenzeMeasure || isTemporaryManagerMeasure) && (result.minRevenueThreshold || 0) > 0);
  // La soglia resta comunque un vincolo minimo sensato sul campo "Fatturato Medio" anche per
  // Inserimento Mercati Esteri (result.minRevenueThreshold è calcolato per tutte le misure).
  const hasMinRevenueThresholdValue = Boolean((isEcommerceMeasure || isInserimentoMercatiMeasure || isCertificazioniConsulenzeMeasure || isTemporaryManagerMeasure) && (result.minRevenueThreshold || 0) > 0);

  const isCompanyEligible = Boolean(
    isMeasureSelected &&
    input.ca1_legalActiveDurc &&
    input.ca2_financialStatements2Years &&
    input.ca3_catastrophePolicy &&
    input.ca_mcc_scoring_lte_9 &&
    (!hasMinRevenueThreshold || input.ca_ecommerce_min_revenue_threshold) &&
    (!isInserimentoMercatiMeasure || (input.ca_inserimento_mercati_italian_goods && input.ca_inserimento_mercati_no_pure_trading)) &&
    (usesFiereStyleRules || hasAccessCondition)
  );

  const handleFieldChange = <K extends keyof SimestVerificationInput>(
    field: K,
    val: SimestVerificationInput[K]
  ) => {
    onChangeInput({
      ...input,
      [field]: val,
    });
  };

  const handleMeasureChange = (id: SimestMeasureId) => {
    if (matchedPortfolioCompany && !tryAcquireSimestMeasureLock(matchedPortfolioCompany.id, id)) {
      return;
    }
    const meas = SIMEST_MEASURES[id];
    onChangeInput({
      ...input,
      measureId: id,
      durationYears: meas.maxDurationMonths / 12,
      preAmortizationYears: meas.preAmortizationMonths / 12,
      // Non inventare un importo richiesto di default: resta vuoto (0) finché l'utente non lo
      // imposta manualmente (campi investimenti) o applica uno scenario ottimale.
      requestedAmount: Math.min(input.requestedAmount || 0, meas.maxAmount),
    });
  };

  // Importo massimo finanziabile: valore calcolato centralmente in calculateSimestEligibility
  // (35% del fatturato con tetti per dimensione, oppure 20% con tetto 500k/150k per Fiere ed
  // Eventi Internazionali), letto qui da `result` per restare sempre coerente col dato salvato.
  const maxFinanziabileAmount = result.maxFinanziabileAmount ?? 0;
  const maxFinanziabileIsCapped = Boolean(result.maxFinanziabileIsCapped);
  const maxFinanziabilePercent = result.maxFinanziabilePercent ?? (usesFiereStyleRules ? (currentMeasure.maxRevenuePercent || 20) : 35);

  const isStartup = Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa');
  const activeCapLabel = input.companyType === 'GrandeImpresa'
    ? '€ 5.000.000 (Grande Impresa)'
    : isStartup
    ? '€ 2.500.000 (Start-up / Impresa Innovativa)'
    : input.companyType === 'Micro'
    ? '€ 500.000 (Micro Impresa)'
    : '€ 2.500.000 (PMI)';

  // Matching portfolio company for current entity / active VAT
  const cleanVat = (currentEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  const matchedPortfolioCompany = useMemo(() => {
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat]);

  const isCompanyInPortfolio = Boolean(matchedPortfolioCompany);
  const hasPreviousCalculation = Boolean(
    matchedPortfolioCompany && (
      matchedPortfolioCompany.lastAnalysisDate || 
      (matchedPortfolioCompany.aids && matchedPortfolioCompany.aids.length > 0)
    )
  );

  // Calcolo De Minimis specifico per l'azienda selezionata se sono presenti aiuti nel dossier
  const portfolioCompanyDeMinimisCalc = useMemo(() => {
    if (!matchedPortfolioCompany) return null;
    if (matchedPortfolioCompany.aids && matchedPortfolioCompany.aids.length > 0) {
      const companyApplicant: EnterpriseEntity = matchedPortfolioCompany.applicant || {
        id: 'ent_' + cleanVat,
        companyName: matchedPortfolioCompany.companyName,
        vatNumber: matchedPortfolioCompany.vatNumber,
        relationship: 'richiedente',
        isMainApplicant: true,
      };
      return calculateDeMinimis(
        matchedPortfolioCompany.aids,
        [companyApplicant, ...(matchedPortfolioCompany.relatedEntities || [])],
        DE_MINIMIS_REGULATIONS.reg_2023_2831_generale,
        new Date().toISOString().split('T')[0]
      );
    }
    return null;
  }, [matchedPortfolioCompany, cleanVat]);

  // Capienza De Minimis sincronizzata disponibile per l'azienda
  const syncedDeMinimisCapacity = useMemo(() => {
    // Senza alcun calcolo De Minimis per QUESTA azienda non c'è nulla da sincronizzare: il calcolo
    // dell'ultima analisi aperta nell'app potrebbe riguardare un'altra azienda.
    if (!hasPreviousCalculation) return undefined;
    if (portfolioCompanyDeMinimisCalc && typeof portfolioCompanyDeMinimisCalc.remainingCapacity === 'number') {
      return Math.max(0, portfolioCompanyDeMinimisCalc.remainingCapacity);
    }
    if (hasPreviousCalculation && typeof deMinimisCalculation?.remainingCapacity === 'number') {
      return Math.max(0, deMinimisCalculation.remainingCapacity);
    }
    return undefined;
  }, [portfolioCompanyDeMinimisCalc, hasPreviousCalculation, deMinimisCalculation]);

  // Ultimo calcolo Rating MCC effettuato per l'azienda
  const latestMccAnalysis = useMemo<SavedMccRatingAnalysis | null>(() => {
    if (!matchedPortfolioCompany) return null;
    if (matchedPortfolioCompany.mccRatingHistory && matchedPortfolioCompany.mccRatingHistory.length > 0) {
      return matchedPortfolioCompany.mccRatingHistory[0];
    }
    return matchedPortfolioCompany.mccRatingAnalysis || null;
  }, [matchedPortfolioCompany]);

  // Ultimo calcolo Dimensione d'Impresa effettuato per l'azienda
  const latestCompanySizeAnalysis = useMemo<SavedCompanySizeAnalysis | null>(() => {
    if (!matchedPortfolioCompany) return null;
    return matchedPortfolioCompany.companySizeAnalysis || null;
  }, [matchedPortfolioCompany]);

  // Mappa la categoria PMI (Racc. 2003/361/CE) sulla Dimensione d'Impresa usata da SIMEST:
  // Piccola e Media Impresa confluiscono entrambe nel'unica fascia "PMI".
  const companySizeCategoryToSimestType = (category: CompanySizeCategory): 'Micro' | 'PMI' | 'GrandeImpresa' => {
    if (category === 'micro') return 'Micro';
    if (category === 'grande') return 'GrandeImpresa';
    return 'PMI';
  };

  // Ultima classe MCC estratta (1..9, oppure null)
  const latestMccClass = useMemo<number | null>(() => {
    if (!latestMccAnalysis) return null;
    const rawClass = latestMccAnalysis.finalClass;
    if (typeof rawClass === 'number' && rawClass >= 1 && rawClass <= 12) {
      return rawClass;
    }
    if (typeof rawClass === 'string') {
      const parsed = parseInt(rawClass, 10);
      if (!isNaN(parsed) && parsed >= 1 && parsed <= 12) {
        return parsed;
      }
    }
    if (typeof latestMccAnalysis.simestRatingValue === 'number' && latestMccAnalysis.simestRatingValue >= 1) {
      return latestMccAnalysis.simestRatingValue;
    }
    return null;
  }, [latestMccAnalysis]);

  // Media dei campi "A.1) RICAVI DELLE VENDITE E PRESTAZIONI" degli anni t e t-1 dell'ultimo calcolo rating MCC
  const latestMccAverageRevenue = useMemo<number | null>(() => {
    if (!latestMccAnalysis?.input) return null;
    const t = latestMccAnalysis.input.exerciseT?.ce01_ricavi_vendite;
    const tm1 = latestMccAnalysis.input.exerciseTMinus1?.ce01_ricavi_vendite;
    const validT = typeof t === 'number' && !isNaN(t) && t > 0;
    const validTm1 = typeof tm1 === 'number' && !isNaN(tm1) && tm1 > 0;
    if (validT && validTm1) {
      return Math.round((t + tm1) / 2);
    }
    if (validT) return Math.round(t);
    if (validTm1) return Math.round(tm1);
    return null;
  }, [latestMccAnalysis]);

  // Campo "A.1) RICAVI DELLE VENDITE E PRESTAZIONI" dei singoli esercizi t e t-1 dell'ultimo
  // calcolo rating MCC (usati dalla misura Fiere ed Eventi Internazionali, che richiede il
  // dettaglio dei due esercizi separatamente e non solo la media)
  const latestMccRevenueT = useMemo<number | null>(() => {
    if (!latestMccAnalysis?.input) return null;
    const t = latestMccAnalysis.input.exerciseT?.ce01_ricavi_vendite;
    return typeof t === 'number' && !isNaN(t) && t > 0 ? Math.round(t) : null;
  }, [latestMccAnalysis]);

  const latestMccRevenueTMinus1 = useMemo<number | null>(() => {
    if (!latestMccAnalysis?.input) return null;
    const tm1 = latestMccAnalysis.input.exerciseTMinus1?.ce01_ricavi_vendite;
    return typeof tm1 === 'number' && !isNaN(tm1) && tm1 > 0 ? Math.round(tm1) : null;
  }, [latestMccAnalysis]);

  // Fatturato medio ultimi 2 esercizi calcolato dai box per-esercizio della misura Fiere ed
  // Eventi Internazionali: se l'azienda dispone di un solo bilancio, coincide col fatturato
  // dell'ultimo esercizio; altrimenti è la media dei due esercizi disponibili.
  const computeFiereRevenueAvg = (yearT?: number, yearTMinus1?: number, singleYear?: boolean): number => {
    const t = typeof yearT === 'number' && yearT > 0 ? yearT : 0;
    if (singleYear) return t;
    const tm1 = typeof yearTMinus1 === 'number' && yearTMinus1 > 0 ? yearTMinus1 : 0;
    if (t > 0 && tm1 > 0) return Math.round((t + tm1) / 2);
    if (t > 0) return t;
    if (tm1 > 0) return tm1;
    return 0;
  };

  // Check if current company has previous SIMEST analysis in portfolio
  const hasExistingSimestAnalysis = Boolean(
    matchedPortfolioCompany && getSimestAnalysesList(matchedPortfolioCompany).length > 0
  );

  // Workflow modes: 'none' | 'new' | 'view' | 'edit'
  const [evaluationMode, setEvaluationMode] = useState<'none' | 'new' | 'view' | 'edit'>('none');
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
  const [showSimulations, setShowSimulations] = useState<boolean>(false);
  const [savedEligibilityToast, setSavedEligibilityToast] = useState<string | null>(null);
  const [activeSimestCreditOp, setActiveSimestCreditOp] = useState<{ op: CreditOperationType; vat: string; companyName?: string } | null>(null);
  const [analysisToDelete, setAnalysisToDelete] = useState<SavedSimestAnalysis | null>(null);
  const [measureLockConflict, setMeasureLockConflict] = useState<string | null>(null);

  // Blocco per singola LINEA (misura), non per intero progetto: impedisce a due utenti di
  // lavorare in contemporanea sulla stessa misura per la stessa azienda (sia "nuovo" che
  // "modifica"), lasciandoli liberi su misure diverse. Tenuto in un ref (non state) perché va
  // letto anche dalla cleanup di unmount e dal listener 'pagehide', dove uno state chiuderebbe
  // su un valore ormai stantio.
  const lockedSimestMeasureRef = useRef<{ companyId: string; measureId: string } | null>(null);

  const releaseSimestMeasureLock = () => {
    const locked = lockedSimestMeasureRef.current;
    if (locked) {
      setSimestMeasureLock(locked.companyId, locked.measureId, null).catch(e => console.warn('Firestore release SIMEST measure lock error', e));
      lockedSimestMeasureRef.current = null;
    }
  };

  // Prova ad acquisire il blocco sulla misura richiesta: se è già in uso da un altro utente,
  // mostra un avviso e ritorna false senza cambiare nulla. Altrimenti rilascia l'eventuale
  // blocco precedente (se si stava lavorando su un'altra misura) e acquisisce quello nuovo.
  const tryAcquireSimestMeasureLock = (companyId: string, measureId: string): boolean => {
    const existingLock = matchedPortfolioCompany?.simestMeasureLocks?.[measureId as SimestMeasureId];
    if (isLockHeldByOther(existingLock, currentUser)) {
      setMeasureLockConflict(`Questa linea di intervento è già in uso da ${existingLock!.byUserEmail}. Riprova più tardi o scegli un'altra linea.`);
      setTimeout(() => setMeasureLockConflict(null), 5500);
      return false;
    }
    if (lockedSimestMeasureRef.current &&
        (lockedSimestMeasureRef.current.companyId !== companyId || lockedSimestMeasureRef.current.measureId !== measureId)) {
      releaseSimestMeasureLock();
    }
    setSimestMeasureLock(companyId, measureId, buildOperationLock(currentUser)).catch(e => console.warn('Firestore set SIMEST measure lock error', e));
    lockedSimestMeasureRef.current = { companyId, measureId };
    return true;
  };

  const refundPendingSimestOp = (reason?: string) => {
    if (activeSimestCreditOp && onRefundCreditOperation) {
      onRefundCreditOperation(
        activeSimestCreditOp.op,
        reason || 'Ripristino crediti: nessuno scenario di simulazione SIMEST mostrato',
        {
          companyVat: activeSimestCreditOp.vat,
          companyName: activeSimestCreditOp.companyName,
          operation: activeSimestCreditOp.op,
        }
      );
      setActiveSimestCreditOp(null);
      setSavedEligibilityToast('Operazione non completata: i crediti addebitati sono stati ripristinati.');
      setTimeout(() => setSavedEligibilityToast(null), 4500);
    }
  };

  const lastTrackedCompanyRef = useRef<string>('');
  useEffect(() => {
    const currentCompanyKey = matchedPortfolioCompany?.id || cleanVat || '';
    if (lastTrackedCompanyRef.current !== currentCompanyKey) {
      if (lastTrackedCompanyRef.current && activeSimestCreditOp) {
        refundPendingSimestOp('Ripristino crediti: cambio azienda prima della visualizzazione dello scenario SIMEST');
      }
      releaseSimestMeasureLock();
      lastTrackedCompanyRef.current = currentCompanyKey;
      setEvaluationMode('none');
      setSelectedAnalysisId(null);
      setShowSimulations(false);
    }
  }, [matchedPortfolioCompany?.id, cleanVat, activeSimestCreditOp]);

  // Keep refs in sync so the unmount cleanup below always sees the latest values
  // (an effect cleanup created at mount would otherwise close over the initial, stale state).
  const activeSimestCreditOpRef = useRef(activeSimestCreditOp);
  useEffect(() => { activeSimestCreditOpRef.current = activeSimestCreditOp; }, [activeSimestCreditOp]);
  const onRefundCreditOperationRef = useRef(onRefundCreditOperation);
  useEffect(() => { onRefundCreditOperationRef.current = onRefundCreditOperation; }, [onRefundCreditOperation]);

  // Safety net: if the user navigates away (or the component is otherwise unmounted) while
  // a credit deduction is still pending - i.e. no scenario was ever shown/saved - refund it.
  // Without this, only an explicit company switch triggered a refund, leaving credits
  // silently lost whenever someone simply left the page mid-evaluation.
  useEffect(() => {
    return () => {
      const pending = activeSimestCreditOpRef.current;
      const refund = onRefundCreditOperationRef.current;
      if (pending && refund) {
        refund(
          pending.op,
          'Ripristino crediti: pagina abbandonata prima del completamento della simulazione SIMEST',
          {
            companyVat: pending.vat,
            companyName: pending.companyName,
            operation: pending.op,
          }
        );
      }
      const locked = lockedSimestMeasureRef.current;
      if (locked) {
        setSimestMeasureLock(locked.companyId, locked.measureId, null).catch(() => {});
        lockedSimestMeasureRef.current = null;
      }
    };
  }, []);

  // Sospensione automatica del blocco misura per inattività (20 minuti senza modifiche
  // all'input): se l'utente abbandona la sessione senza chiudere il tab né cambiare
  // azienda/misura, la linea si libera da sola per il resto del team.
  useEffect(() => {
    if ((evaluationMode !== 'new' && evaluationMode !== 'edit') || !lockedSimestMeasureRef.current) return;
    const timer = setTimeout(() => {
      releaseSimestMeasureLock();
    }, 20 * 60 * 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, evaluationMode]);

  // Rete di sicurezza per chi chiude il tab o il browser senza uscire dalla modifica: un
  // fetch/XHR normale non ha garanzia di completarsi mentre la pagina si scarica, quindi si usa
  // navigator.sendBeacon verso un endpoint dedicato che verifica il token a mano (sendBeacon non
  // permette header custom). Il dato SIMEST è già salvato dall'autosalvataggio regolare: qui
  // serve solo liberare subito la misura per gli altri utenti.
  const idTokenForSimestBeaconRef = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const refreshToken = () => {
      auth.currentUser?.getIdToken().then(t => { if (!cancelled) idTokenForSimestBeaconRef.current = t; }).catch(() => {});
    };
    refreshToken();
    const interval = setInterval(refreshToken, 4 * 60 * 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  useEffect(() => {
    const handlePageHide = () => {
      const locked = lockedSimestMeasureRef.current;
      const idToken = idTokenForSimestBeaconRef.current;
      if (!locked || !idToken) return;
      const payload = JSON.stringify({ idToken, companyId: locked.companyId, measureId: locked.measureId });
      navigator.sendBeacon('/api/beacon/release-simest-measure-lock', new Blob([payload], { type: 'application/json' }));
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, []);

  const isReadOnly = evaluationMode === 'view';
  const isPageContentVisible = isCompanyInPortfolio && evaluationMode !== 'none';

  // Verifica se "Fatturato Medio Ultimi 2 Esercizi (€)" e "Importo De Minimis Disponibile (€)" sono valorizzati
  const isRevenuePopulated = typeof input.annualRevenueAvg === 'number' && input.annualRevenueAvg > 0;

  const effectiveDeMinimisValue = useMemo(() => {
    // Quando viene mostrata una Simulazione SIMEST pregressa (in 'view', 'edit' o con ID selezionato),
    // NON sovrascrivere con l'ultimo calcolo De Minimis: rispetta esattamente il valore salvato nella simulazione
    const isHistorical = evaluationMode === 'view' || evaluationMode === 'edit' || selectedAnalysisId !== null;
    if (isHistorical) {
      if (input.deMinimisAvailable !== undefined && input.deMinimisAvailable !== null && !isNaN(Number(input.deMinimisAvailable))) {
        return Number(input.deMinimisAvailable);
      }
      return 300000;
    }

    // Nuova simulazione: se l'utente ha inserito un valore esplicito usa quello, altrimenti usa la capienza calcolata se disponibile, altrimenti 300000
    if (input.deMinimisAvailable !== undefined && input.deMinimisAvailable !== null && !isNaN(Number(input.deMinimisAvailable))) {
      return Number(input.deMinimisAvailable);
    }
    if (syncedDeMinimisCapacity !== undefined) {
      return syncedDeMinimisCapacity;
    }
    return undefined;
  }, [input.deMinimisAvailable, syncedDeMinimisCapacity, evaluationMode, selectedAnalysisId]);

  const isDeMinimisPopulated = effectiveDeMinimisValue !== undefined && !isNaN(effectiveDeMinimisValue);

  const canShowSimulations = isRevenuePopulated && isDeMinimisPopulated;

  // Monitora se gli scenari vengono mostrati a schermo con successo
  useEffect(() => {
    if (activeSimestCreditOp && showSimulations && canShowSimulations && result.isEligible) {
      // Scenario mostrato con successo! Operazione andata a buon fine.
      setActiveSimestCreditOp(null);
    }
  }, [activeSimestCreditOp, showSimulations, canShowSimulations, result.isEligible]);

  // Plafond effettivo da usare in tutte le simulazioni (sia scenari ottimali che scenario simulato)
  const effectiveDeMinimisToUse = effectiveDeMinimisValue !== undefined
    ? effectiveDeMinimisValue
    : 0;

  // Input arricchito con il deMinimisAvailable effettivo da passare ai frame di simulazione
  const effectiveInput: SimestVerificationInput = useMemo(() => ({
    ...input,
    deMinimisAvailable: effectiveDeMinimisToUse,
  }), [input, effectiveDeMinimisToUse]);

  // Sincronizza input.deMinimisAvailable se cambia azienda o se è disponibile una capienza reale dell'azienda
  // MA SOLO quando siamo in una nuova simulazione ('new'), MAI se stiamo visualizzando una simulazione pregressa
  const lastSyncedVatRef = useRef<string>('');
  useEffect(() => {
    if (!cleanVat) return;

    const isHistorical = evaluationMode === 'view' || evaluationMode === 'edit' || selectedAnalysisId !== null;
    if (isHistorical) return;

    const companyChanged = lastSyncedVatRef.current !== cleanVat;
    if (companyChanged) {
      lastSyncedVatRef.current = cleanVat;
      if (!hasExistingSimestAnalysis) {
        const defaultDeMinimis = syncedDeMinimisCapacity;
        const defaultMccClass = latestMccClass !== null && latestMccClass <= 9 ? latestMccClass : 0;
        const defaultRevenue = latestMccAverageRevenue !== null ? latestMccAverageRevenue : 0;
        onChangeInput({
          ...input,
          measureId: '' as any,
          annualRevenueAvg: input.annualRevenueAvg !== undefined ? input.annualRevenueAvg : defaultRevenue,
          mccRatingClass: input.mccRatingClass !== undefined ? input.mccRatingClass : defaultMccClass,
          deMinimisAvailable: input.deMinimisAvailable !== undefined ? input.deMinimisAvailable : defaultDeMinimis,
        });
      }
      return;
    }

    if (syncedDeMinimisCapacity !== undefined && input.deMinimisAvailable === undefined) {
      onChangeInput({
        ...input,
        deMinimisAvailable: syncedDeMinimisCapacity,
      });
    }
  }, [cleanVat, syncedDeMinimisCapacity, latestMccClass, latestMccAverageRevenue, evaluationMode, selectedAnalysisId, hasExistingSimestAnalysis, input, onChangeInput]);

  // Effective De Minimis available capacity to display / use
  const effectiveDeMinimisAvailable = input.deMinimisAvailable !== undefined
    ? input.deMinimisAvailable
    : (hasPreviousCalculation ? deMinimisCalculation.remainingCapacity : 0);

  // Auto-Save Effect when in edit mode or when eligible with revenue and de minimis filled and simulations revealed
  const lastAutoSavedRef = useRef<string>('');
  useEffect(() => {
    if (!matchedPortfolioCompany || !onSaveSimestAnalysisToPortfolio || isReadOnly) return;
    
    // Auto-save conditions:
    // 1. In 'edit' mode whenever parameters are modified
    // 2. In 'new' mode only when eligible, revenue is entered (> 0), and simulations are shown
    const canAutoSave = evaluationMode === 'edit' || (
      evaluationMode === 'new' && 
      isCompanyEligible && 
      (input.annualRevenueAvg || 0) > 0 && 
      showSimulations
    );

    if (!canAutoSave) return;

    const currentAnalysisId = selectedAnalysisId || `simest_${cleanVat}_${Date.now()}`;
    if (!selectedAnalysisId) {
      setSelectedAnalysisId(currentAnalysisId);
    }

    const payload: SavedSimestAnalysis = {
      id: currentAnalysisId,
      date: new Date().toLocaleDateString('it-IT'),
      measureId: input.measureId,
      measureTitle: currentMeasure.title,
      requestedAmount: input.requestedAmount || 0,
      grantAmount: result.grantAmount || 0,
      subsidizedLoanAmount: result.subsidizedLoanAmount || 0,
      totalSimestEsl: result.totalSimestEsl || 0,
      input: { ...input },
      result: {
        isEligible: isCompanyEligible,
        grantPercentage: result.grantPercentage,
        grantAmount: result.grantAmount,
        subsidizedLoanAmount: result.subsidizedLoanAmount,
        totalInterestSavings: result.totalInterestSavings,
        totalSimestEsl: result.totalSimestEsl,
      },
    };

    const serialized = JSON.stringify({
      id: currentAnalysisId,
      input,
      isEligible: isCompanyEligible,
    });

    if (serialized === lastAutoSavedRef.current) return;

    const timer = setTimeout(() => {
      lastAutoSavedRef.current = serialized;
      onSaveSimestAnalysisToPortfolio(matchedPortfolioCompany, payload);
    }, 700);

    return () => clearTimeout(timer);
  }, [
    input,
    isCompanyEligible,
    evaluationMode,
    isReadOnly,
    matchedPortfolioCompany?.id,
    selectedAnalysisId,
    effectiveDeMinimisAvailable,
    showSimulations,
  ]);

  // Handler to explicitly save a Non-Eligible evaluation to portfolio
  const handleSaveEligibilityAnalysis = () => {
    if (!matchedPortfolioCompany || !onSaveSimestAnalysisToPortfolio) return;
    const currentAnalysisId = selectedAnalysisId || `simest_${cleanVat}_${Date.now()}`;
    setSelectedAnalysisId(currentAnalysisId);

    const nonEligibleAnalysis: SavedSimestAnalysis = {
      id: currentAnalysisId,
      date: new Date().toLocaleDateString('it-IT'),
      measureId: input.measureId,
      measureTitle: currentMeasure.title,
      requestedAmount: input.requestedAmount || 0,
      grantAmount: 0,
      subsidizedLoanAmount: 0,
      totalSimestEsl: 0,
      input: { ...input },
      result: {
        isEligible: false,
        grantPercentage: 0,
        grantAmount: 0,
        subsidizedLoanAmount: 0,
        totalInterestSavings: 0,
        totalSimestEsl: 0,
      },
      notes: 'Esito: Azienda Non Ammissibile ai requisiti generali Fondo 394/81.',
    };

    onSaveSimestAnalysisToPortfolio(matchedPortfolioCompany, nonEligibleAnalysis);
    // Se era stata avviata un'operazione di simulazione con addebito crediti ma l'azienda non è ammissibile, ripristina i crediti
    refundPendingSimestOp('Ripristino crediti: azienda non ammissibile ai requisiti generali, scenario di simulazione non generabile');
    setSavedEligibilityToast('Analisi di ammissibilità (Non Ammissibile) salvata. Crediti per simulazione ripristinati.');
    setTimeout(() => setSavedEligibilityToast(null), 4500);
  };

  const handleStartNewEvaluation = () => {
    if (!canCreateSimestSimulation) return;

    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('nuova_simulazione_simest');
      if (!hasCredits) return;
    }

    if (activeSimestCreditOp) {
      refundPendingSimestOp('Ripristino crediti per nuova sessione di simulazione');
    }
    // Nessuna misura ancora scelta a questo punto (freshInput.measureId è vuoto): rilascia
    // l'eventuale blocco di una sessione precedente, verrà riacquisito su handleMeasureChange.
    releaseSimestMeasureLock();

    const vat = matchedPortfolioCompany?.vatNumber || currentEntity?.vatNumber || cleanVat;
    const compName = matchedPortfolioCompany?.companyName || currentEntity?.companyName;

    // Se non è già in modalità "new", addebita crediti per nuova simulazione SIMEST
    if (evaluationMode !== 'new' && onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('nuova_simulazione_simest', {
        companyName: compName,
        companyVat: vat,
        notes: 'Nuova simulazione agevolazione SIMEST Fondo 394'
      });
      if (!allowed) return;
      setActiveSimestCreditOp({ op: 'nuova_simulazione_simest', vat: vat || '', companyName: compName });
    }

    const defaultDeMinimis = syncedDeMinimisCapacity;
    const defaultMccClass = latestMccClass !== null && latestMccClass <= 9 ? latestMccClass : 0;
    const defaultRevenue = latestMccAverageRevenue !== null ? latestMccAverageRevenue : 0;

    const freshInput: SimestVerificationInput = {
      measureId: '' as any,
      requestedAmount: 0,
      companyType: 'PMI',
      annualRevenueAvg: defaultRevenue,
      exportRevenuePercent: 0,
      financialStatementsCount: 0,
      mccRatingClass: defaultMccClass,
      ca1_legalActiveDurc: false,
      ca2_financialStatements2Years: false,
      ca3_catastrophePolicy: false,
      ca_mcc_scoring_lte_9: false,
      ca4_export10Percent: false,
      ca5_export3PercentEnergyAi: false,
      ca6_supplyChainExport10Percent: false,
      ca_energy_international_competitiveness: false,
      ca_energy_cost_increase_10: false,
      ca_energy_revenue_decrease_10: false,
      ca_energy_intensive_or_efficiency: false,
      ca_energy_csea_list: false,
      ca_energy_iso_certified: false,
      ca_energy_certification_valid: false,
      ca_energy_diagnosis_commitment: false,
      ca_usa_interests: false,
      ca_usa_direct_export_import: false,
      ca_usa_stable_presence: false,
      ca_usa_investments_intent_30: false,
      ca_weather_events: false,
      ca_weather_may_2023_er_marche_toscana: false,
      ca_weather_nov_2023_toscana: false,
      ca_weather_jan_2026_calabria_sardegna_sicilia: false,
      ca_ai_100_percent_commitment: false,
      isMezzogiornoRegion: false,
      isYouthOrFemaleEnterprise: false,
      hasEsgOrCyberCertifications: false,
      hasIncreasedExportQuota: false,
      isInnovativeStartup: false,
      subsidizedRate: simestRateInfo.subsidizedRate10 || 0.371,
      marketBenchmarkRate: simestRateInfo.referenceRate || 3.71,
      durationYears: 6,
      preAmortizationYears: 2,
      deMinimisAvailable: defaultDeMinimis,
    };
    onChangeInput(freshInput);
    setSelectedAnalysisId(null);
    setEvaluationMode('new');
    setShowSimulations(false);
  };

  const handleViewHistoricalAnalysis = (analysis: SavedSimestAnalysis) => {
    if (activeSimestCreditOp) {
      refundPendingSimestOp('Ripristino crediti: passaggio alla consultazione storica');
    }
    // Sola lettura: non serve alcun blocco, ma se si stava modificando un'altra misura va
    // comunque rilasciato uscendone.
    releaseSimestMeasureLock();
    onChangeInput(analysis.input);
    setSelectedAnalysisId(analysis.id);
    setEvaluationMode('view');
    setShowSimulations(true);
  };

  const handleEditHistoricalAnalysis = (analysis: SavedSimestAnalysis) => {
    if (!canEditSimestSimulation || !matchedPortfolioCompany) return;

    if (!tryAcquireSimestMeasureLock(matchedPortfolioCompany.id, analysis.measureId)) return;

    if (onCheckCreditAvailability) {
      const hasCredits = onCheckCreditAvailability('modifica_simulazione_simest');
      if (!hasCredits) { releaseSimestMeasureLock(); return; }
    }

    if (activeSimestCreditOp) {
      refundPendingSimestOp('Ripristino crediti precedente simulazione non completata');
    }

    const vat = matchedPortfolioCompany?.vatNumber || currentEntity?.vatNumber || cleanVat;
    const compName = matchedPortfolioCompany?.companyName || currentEntity?.companyName;

    if (onPerformCreditOperation) {
      const allowed = onPerformCreditOperation('modifica_simulazione_simest', {
        companyName: compName,
        companyVat: vat,
        notes: `Modifica simulazione SIMEST (${analysis.measureTitle || 'Misura SIMEST'})`
      });
      if (!allowed) { releaseSimestMeasureLock(); return; }
      setActiveSimestCreditOp({ op: 'modifica_simulazione_simest', vat: vat || '', companyName: compName });
    }

    onChangeInput(analysis.input);
    setSelectedAnalysisId(analysis.id);
    setEvaluationMode('edit');
    setShowSimulations(true);
  };

  const handleDeleteHistoricalAnalysis = (analysis: SavedSimestAnalysis) => {
    if (!canDeleteSimestSimulation || !matchedPortfolioCompany || !onDeleteSimestAnalysisFromPortfolio) return;
    setAnalysisToDelete(analysis);
  };

  const confirmDeleteHistoricalAnalysis = () => {
    if (!analysisToDelete || !matchedPortfolioCompany || !onDeleteSimestAnalysisFromPortfolio) return;
    const analysis = analysisToDelete;

    onDeleteSimestAnalysisFromPortfolio(matchedPortfolioCompany, analysis);

    if (selectedAnalysisId === analysis.id) {
      releaseSimestMeasureLock();
      setSelectedAnalysisId(null);
      setEvaluationMode('none');
    }

    setAnalysisToDelete(null);
  };

  return (
    <div className="space-y-4">
      {/* Top: Codice Fiscale & Portfolio Verification Component (Frame del Titolo) */}
      <SimestVatLookup
        currentEntity={currentEntity}
        activeInput={input}
        activeResult={result}
        companies={companies}
        currentUser={currentUser}
        evaluationMode={evaluationMode}
        selectedAnalysisId={selectedAnalysisId}
        onApplyCompany={(entity, simestInput) => {
          if (onSwitchCompany) {
            onSwitchCompany(entity, simestInput);
          }
          if (simestInput) {
            onChangeInput(simestInput);
          }
        }}
        onAddCompanyToPortfolio={(newComp) => {
          if (onAddCompanyToPortfolio) {
            onAddCompanyToPortfolio(newComp);
          }
          setEvaluationMode('none');
          setSelectedAnalysisId(null);
          setShowSimulations(false);
        }}
        onViewHistoricalAnalysis={handleViewHistoricalAnalysis}
        onEditHistoricalAnalysis={handleEditHistoricalAnalysis}
        onDeleteHistoricalAnalysis={handleDeleteHistoricalAnalysis}
        canDeleteSimestSimulation={canDeleteSimestSimulation}
        onStartNewEvaluation={handleStartNewEvaluation}
      />

      {/* Non-eligible save feedback notification toast */}
      {savedEligibilityToast && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{savedEligibilityToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSavedEligibilityToast(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Avviso quando la linea scelta è già in uso da un altro utente sulla stessa azienda */}
      {measureLockConflict && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{measureLockConflict}</span>
          </div>
          <button
            type="button"
            onClick={() => setMeasureLockConflict(null)}
            className="text-amber-700 hover:text-amber-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Il resto della pagina si rende visibile solo se l'azienda è in portfolio e c'è una valutazione attiva/selezionata */}
      {isPageContentVisible && (
        <fieldset disabled={isReadOnly} className="contents border-0 p-0 m-0 min-w-0">
          {/* Edit mode information banner */}
          {evaluationMode === 'edit' && (
            <div className="bg-emerald-50 border border-emerald-200/90 rounded-xl p-3 text-emerald-900 text-xs flex items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>Modalità Modifica Attiva.</strong> La linea di intervento è bloccata sulla misura selezionata. Tutte le modifiche ai parametri sottostanti vengono <strong>salvate automaticamente</strong> nel portfolio.
                </span>
              </div>
            </div>
          )}

      {/* Measure Selection Grid */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-3.5 relative">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 mb-2.5 pb-2.5 border-b border-[#F0F2EF]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="text-xs sm:text-sm font-serif font-bold text-[#12202F] flex items-center gap-1.5">
              <span className="p-1 rounded bg-[#12202F] text-[#B8862E]">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
              <span>Linea di Intervento SIMEST Fondo 394/81</span>
            </h3>
          </div>

          {/* Label Tasso di Riferimento Ufficiale SIMEST */}
          <div className="flex items-center gap-2 flex-wrap">
            <div 
              id="simest-official-rate-badge"
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#ECF4EE] border border-[#88B792] text-[#12202F] text-xs shadow-2xs"
            >
              <div className="flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isLoadingRate ? 'bg-amber-400' : 'bg-[#3C6E47]'}`}></span>
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${isLoadingRate ? 'bg-amber-500' : 'bg-[#3C6E47]'}`}></span>
                </span>
                <span className="text-[11px] font-semibold text-slate-700">Tasso di Riferimento:</span>
                <span className="text-xs font-black font-mono text-[#3C6E47] bg-white px-1.5 py-0.5 rounded border border-[#88B792]">
                  {formatRatePercent(simestRateInfo.referenceRate)}
                </span>
              </div>

              <div className="flex items-center border-l border-[#88B792] pl-1.5">
                <button
                  type="button"
                  id="btn-refresh-simest-rate"
                  onClick={handleRefreshOfficialRate}
                  disabled={isLoadingRate}
                  className="p-1 rounded-md text-[#3C6E47] hover:text-[#2F5637] hover:bg-[#ECF4EE] transition cursor-pointer disabled:opacity-50"
                  title="Aggiorna dato ufficiale in tempo reale da simest.it"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRate ? 'animate-spin text-[#3C6E47]' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Measure Tabs / Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
          {Object.values(SIMEST_MEASURES).map((meas) => {
            const isSelected = meas.id === input.measureId;
            const cardLock = matchedPortfolioCompany?.simestMeasureLocks?.[meas.id];
            const isLockedByOther = evaluationMode === 'new' && isLockHeldByOther(cardLock, currentUser);
            const isDisabled = evaluationMode === 'edit' || isReadOnly || isLockedByOther;
            return (
              <button
                key={meas.id}
                type="button"
                disabled={isDisabled}
                onClick={() => handleMeasureChange(meas.id)}
                title={isLockedByOther ? `In uso da ${cardLock!.byUserEmail}` : undefined}
                className={`text-left p-2.5 rounded-lg border transition-all flex flex-col justify-between gap-1.5 ${
                  isSelected
                    ? 'border-[#3C6E47] bg-[#ECF4EE] ring-1 ring-[#3C6E47]/30 shadow-xs'
                    : isDisabled
                      ? 'border-[#D6DCD4] bg-[#F0F2EF]/60 opacity-60 cursor-not-allowed'
                      : 'border-[#D6DCD4] bg-white hover:border-[#1F3A5F]/40 hover:bg-[#F0F2EF]/40 cursor-pointer'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs font-bold ${isSelected ? 'text-[#12202F]' : 'text-slate-800'}`}>
                      {meas.title}
                    </span>
                    {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-[#3C6E47] shrink-0" />}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-2 leading-snug">
                    {isLockedByOther ? `In uso da ${cardLock!.byUserEmail}` : meas.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* When no measure is selected yet */}
      {!isMeasureSelected && (
        <div className="bg-[#F0F2EF]/60 border border-[#D6DCD4] rounded-xl p-6 text-center space-y-2 shadow-2xs animate-in fade-in duration-200">
          <div className="w-10 h-10 rounded-xl bg-[#12202F] text-[#B8862E] flex items-center justify-center mx-auto shadow-2xs">
            <TrendingUp className="w-5 h-5" />
          </div>
          <h4 className="text-xs sm:text-sm font-serif font-bold text-[#12202F]">
            Seleziona una Linea di Intervento SIMEST Fondo 394/81
          </h4>
          <p className="text-[11px] text-slate-600 max-w-lg mx-auto leading-relaxed">
            Clicca su una delle {Object.keys(SIMEST_MEASURES).length} linee d'intervento disponibili sopra per aprire i parametri e verificare i requisiti di ammissibilità dell'impresa.
          </p>
        </div>
      )}

      {/* Rendered only once a measure has been selected */}
      {isMeasureSelected && (
        <>
          {/* Selected Measure Overview Details */}
          <div className="bg-[#12202F] text-white rounded-xl p-3.5 shadow-xs border border-[#1F3A5F]">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#B8862E]">
                Misura Attiva: {currentMeasure.title}
              </span>
              <p className="text-[11px] text-[#F0F2EF]/80 mt-0.5 leading-relaxed">
                {currentMeasure.description}
              </p>
            </div>
          </div>

      {/* Frame: Parametri di ammissibilità */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#F0F2EF]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-serif font-bold text-[#12202F] flex items-center gap-1.5">
                <span>Parametri di ammissibilità alla linea di intervento {currentMeasure.title}</span>
              </h4>
            </div>
          </div>

          <button
            type="button"
            id="btn-toggle-eligibility-checkboxes"
            onClick={() => setHideEligibilityCheckboxes(prev => !prev)}
            className="p-1.5 rounded-lg text-slate-600 hover:text-[#12202F] bg-[#F0F2EF] hover:bg-[#D6DCD4] border border-[#D6DCD4] transition cursor-pointer self-start sm:self-auto shrink-0 select-none shadow-2xs"
            aria-label={hideEligibilityCheckboxes ? "Mostra i check box di ammissibilità" : "Nascondi i check box"}
            title={hideEligibilityCheckboxes ? "Mostra i check box di ammissibilità" : "Nascondi i check box"}
          >
            {hideEligibilityCheckboxes ? (
              <ChevronDown className="w-4 h-4 text-[#12202F]" />
            ) : (
              <ChevronUp className="w-4 h-4 text-[#12202F]" />
            )}
          </button>
        </div>

        {!hideEligibilityCheckboxes && (
          <>
            {/* Checkbox CA1, CA2, CA3 (Requisiti Generali) */}
            <div className="space-y-2">
              {/* CA1 */}
              <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                input.ca1_legalActiveDurc
                  ? 'border-[#88B792] bg-[#ECF4EE]/40'
                  : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
              }`}>
                <input
                  type="checkbox"
                  id="checkbox-ca1"
                  checked={Boolean(input.ca1_legalActiveDurc)}
                  onChange={e => handleFieldChange('ca1_legalActiveDurc', e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                />
                <div className="text-xs text-[#12202F] leading-snug">
                  L'azienda ha sede legale e operativa in Italia, è attiva e regolarmente iscritta al Registro delle Imprese, non è soggetta a procedure fallimentari, ha il DURC regolare e non è morosa verso Simest
                </div>
              </label>

              {/* CA2 */}
              <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                input.ca2_financialStatements2Years
                  ? 'border-[#88B792] bg-[#ECF4EE]/40'
                  : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
              }`}>
                <input
                  type="checkbox"
                  id="checkbox-ca2"
                  checked={Boolean(input.ca2_financialStatements2Years)}
                  onChange={e => handleFieldChange('ca2_financialStatements2Years', e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                />
                <div className="text-xs text-[#12202F] leading-snug">
                  {isFiereEventiMeasure
                    ? "L'azienda ha depositato almeno 1 bilancio riferito ad 1 esercizio completo"
                    : "L'azienda ha depositato almeno 2 bilanci riferiti a 2 esercizi completi"}
                </div>
              </label>

              {/* CA3 */}
              <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                input.ca3_catastrophePolicy
                  ? 'border-[#88B792] bg-[#ECF4EE]/40'
                  : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
              }`}>
                <input
                  type="checkbox"
                  id="checkbox-ca3"
                  checked={Boolean(input.ca3_catastrophePolicy)}
                  onChange={e => handleFieldChange('ca3_catastrophePolicy', e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                />
                <div className="text-xs text-[#12202F] leading-snug">
                  L'azienda ha assolto l'obbligo di stipula di una Polizza Catastrofale
                </div>
              </label>

              {/* CA Scoring MCC <= 9 */}
              <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                input.ca_mcc_scoring_lte_9
                  ? 'border-[#88B792] bg-[#ECF4EE]/40'
                  : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
              }`}>
                <input
                  type="checkbox"
                  id="checkbox-ca-mcc-scoring-lte-9"
                  checked={Boolean(input.ca_mcc_scoring_lte_9)}
                  onChange={e => handleFieldChange('ca_mcc_scoring_lte_9', e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                />
                <div className="text-xs text-[#12202F] leading-snug">
                  {usesFiereStyleRules
                    ? "L'azienda non si trova in difficoltà ai sensi del Regolamento UE 651/2014 ed ha un Rating MCC non superiore a 9"
                    : "L'azienda non rientra in una classe di scoring MCC superiore a 9"}
                </div>
              </label>

              {/* Check manuale: fatturato medio sufficiente a raggiungere la spesa minima di
                  misura - E-Commerce per i Mercati Esteri (misura.minAmount) */}
              {hasMinRevenueThreshold && (
                <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                  input.ca_ecommerce_min_revenue_threshold
                    ? 'border-[#88B792] bg-[#ECF4EE]/40'
                    : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                }`}>
                  <input
                    type="checkbox"
                    id="checkbox-ca-ecommerce-min-revenue-threshold"
                    checked={Boolean(input.ca_ecommerce_min_revenue_threshold)}
                    onChange={e => handleFieldChange('ca_ecommerce_min_revenue_threshold', e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                  />
                  <div className="text-xs text-[#12202F] leading-snug">
                    Il fatturato medio degli ultimi 2 esercizi consente di raggiungere l'importo minimo di spesa della misura (€ {(currentMeasure.minAmount || 10000).toLocaleString('it-IT')}), pari ad un fatturato medio di almeno € {(result.minRevenueThreshold || 50000).toLocaleString('it-IT')}
                  </div>
                </label>
              )}

              {/* Check manuali specifici di Inserimento Mercati Esteri */}
              {isInserimentoMercatiMeasure && (
                <>
                  <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                    input.ca_inserimento_mercati_italian_goods
                      ? 'border-[#88B792] bg-[#ECF4EE]/40'
                      : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                  }`}>
                    <input
                      type="checkbox"
                      id="checkbox-ca-inserimento-mercati-italian-goods"
                      checked={Boolean(input.ca_inserimento_mercati_italian_goods)}
                      onChange={e => handleFieldChange('ca_inserimento_mercati_italian_goods', e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                    />
                    <div className="text-xs text-[#12202F] leading-snug">
                      Il progetto ha ad oggetto prevalentemente beni e/o servizi dell'Impresa prodotti in Italia o distribuiti con marchio italiano registrato o in fase di registrazione
                    </div>
                  </label>

                  <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                    input.ca_inserimento_mercati_no_pure_trading
                      ? 'border-[#88B792] bg-[#ECF4EE]/40'
                      : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                  }`}>
                    <input
                      type="checkbox"
                      id="checkbox-ca-inserimento-mercati-no-pure-trading"
                      checked={Boolean(input.ca_inserimento_mercati_no_pure_trading)}
                      onChange={e => handleFieldChange('ca_inserimento_mercati_no_pure_trading', e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                    />
                    <div className="text-xs text-[#12202F] leading-snug">
                      Il progetto non riguarda operazioni di mero trading commerciale, ovvero programmi che non prevedano il transito in Italia, di beni oggetto di commercializzazione nel Paese Estero, di prodotti interamente realizzati in Paesi extra UE anche se distribuiti con marchio di imprese italiane
                    </div>
                  </label>
                </>
              )}
            </div>

            {/* Condizioni di Accesso Export/Filiera: CA4, CA5, CA6 as Checkboxes (o condizioni
                dedicate per Competitività America Latina) - non applicabili alla misura Fiere ed
                Eventi Internazionali, dove i 4 check precedenti sono gli unici richiesti (tutti in AND). */}
            {!usesFiereStyleRules && (
              <div className="pt-2 border-t border-[#F0F2EF] space-y-2">
                <p className="text-xs font-semibold text-[#12202F]">
                  L'azienda deve inoltre soddisfare almeno una delle seguenti condizioni:
                </p>

                <div className="space-y-2">
                  {isLatamStyleMeasure ? (
                    <>
                      {/* Condizione dedicata 1: Piano di Investimenti in America Centrale o meridionale */}
                      <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                        input.ca_latam_investment_plan_30
                          ? 'border-[#88B792] bg-[#ECF4EE]/40'
                          : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                      }`}>
                        <input
                          type="checkbox"
                          id="checkbox-ca-latam-investment-plan"
                          checked={Boolean(input.ca_latam_investment_plan_30)}
                          onChange={e => handleFieldChange('ca_latam_investment_plan_30', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                        />
                        <div className="text-xs text-[#12202F] leading-snug">
                          L'azienda ha un piano di Investimenti per almeno il 30% dell'importo ammissibile da rendicontare {latamRegion.locative}
                        </div>
                      </label>

                      {/* Condizione dedicata 2: Fatturato Export >= 5% (check manuale indipendente)
                          "e" verifica automatica (non modificabile manualmente) di almeno una delle 3
                          sotto-condizioni sottostanti - entrambe vere costituiscono una delle condizioni
                          di accesso alternative, riunite nello stesso riquadro. */}
                      <div className={`rounded-lg border p-2.5 transition ${
                        input.ca_latam_export_5_percent && isLatamExportSubConditionEligible
                          ? 'border-[#88B792] bg-[#ECF4EE]/40'
                          : 'border-[#D6DCD4] bg-[#F0F2EF]/40'
                      }`}>
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            id="checkbox-ca-latam-export-5-percent"
                            checked={Boolean(input.ca_latam_export_5_percent)}
                            onChange={e => handleFieldChange('ca_latam_export_5_percent', e.target.checked)}
                            className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                          />
                          <div className="text-xs text-[#12202F] leading-snug">
                            L'azienda ha un Fatturato Export di almeno il 5% con riferimento all'ultimo esercizio
                          </div>
                        </label>

                        <div className="text-[11px] font-semibold text-[#12202F] pl-7 py-1">e</div>

                        <div className="flex items-start gap-3 cursor-not-allowed">
                          <input
                            type="checkbox"
                            checked={isLatamExportSubConditionEligible}
                            disabled
                            readOnly
                            className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-not-allowed opacity-80"
                          />
                          <div className="text-xs font-semibold text-[#12202F] leading-snug">
                            L'azienda soddisfa almeno una delle seguenti condizioni:
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-2 pl-1">
                          <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-[#12202F]">
                            <input
                              type="checkbox"
                              checked={Boolean(input.ca_latam_stable_presence)}
                              onChange={e => handleFieldChange('ca_latam_stable_presence', e.target.checked)}
                              className="mt-0.5 w-3.5 h-3.5 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                            />
                            <span>L'azienda è stabilmente presente {latamRegion.locative}</span>
                          </label>

                          <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-[#12202F]">
                            <input
                              type="checkbox"
                              checked={Boolean(input.ca_latam_export_2_percent)}
                              onChange={e => handleFieldChange('ca_latam_export_2_percent', e.target.checked)}
                              className="mt-0.5 w-3.5 h-3.5 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                            />
                            <span>L'azienda ha un Fatturato Export di almeno il 2% {latamRegion.toward}</span>
                          </label>

                          <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-[#12202F]">
                            <input
                              type="checkbox"
                              checked={Boolean(input.ca_latam_import_2_percent)}
                              onChange={e => handleFieldChange('ca_latam_import_2_percent', e.target.checked)}
                              className="mt-0.5 w-3.5 h-3.5 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                            />
                            <span>L'azienda importa {latamRegion.from} per almeno il 2% del proprio fatturato</span>
                          </label>
                        </div>
                      </div>

                      {/* Condizione dedicata 3: alternativa a sé stante (non una sotto-condizione del
                          gruppo Fatturato Export >= 5%), pur richiamandone testualmente la condizione
                          di importazione, analogamente a come CA6 richiama CA4/CA5 */}
                      <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                        input.ca_latam_supply_chain_10_percent
                          ? 'border-[#88B792] bg-[#ECF4EE]/40'
                          : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                      }`}>
                        <input
                          type="checkbox"
                          id="checkbox-ca-latam-supply-chain-10-percent"
                          checked={Boolean(input.ca_latam_supply_chain_10_percent)}
                          onChange={e => handleFieldChange('ca_latam_supply_chain_10_percent', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                        />
                        <div className="text-xs text-[#12202F] leading-snug">
                          L'azienda ha un Fatturato di almeno il 10% verso aziende che rispettano le condizioni di cui al punto precedente
                        </div>
                      </label>
                    </>
                  ) : (
                    <>
                      {/* CA4 */}
                      <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                        input.ca4_export10Percent
                          ? 'border-[#88B792] bg-[#ECF4EE]/40'
                          : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                      }`}>
                        <input
                          type="checkbox"
                          id="checkbox-ca4"
                          checked={Boolean(input.ca4_export10Percent)}
                          onChange={e => handleFieldChange('ca4_export10Percent', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                        />
                        <div className="text-xs text-[#12202F] leading-snug">
                          L'azienda ha un Fatturato Export di almeno il 10% con riferimento all'ultimo esercizio
                        </div>
                      </label>

                      {/* CA5 */}
                      <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                        input.ca5_export3PercentEnergyAi
                          ? 'border-[#88B792] bg-[#ECF4EE]/40'
                          : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                      }`}>
                        <input
                          type="checkbox"
                          id="checkbox-ca5"
                          checked={Boolean(input.ca5_export3PercentEnergyAi)}
                          onChange={e => handleFieldChange('ca5_export3PercentEnergyAi', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                        />
                        <div className="text-xs text-[#12202F] leading-snug">
                          L'azienda ha un Fatturato Export di almeno il 3% con riferimento all'ultimo esercizio ed è un Impresa Energivora o ha intrapreso percorsi di efficientamento energetico o si impegna a destinare il 100% delle risorse a progetti di AI
                        </div>
                      </label>

                      {/* CA6 */}
                      <label className={`flex items-start gap-3 p-2.5 rounded-lg border transition cursor-pointer ${
                        input.ca6_supplyChainExport10Percent
                          ? 'border-[#88B792] bg-[#ECF4EE]/40'
                          : 'border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] hover:border-[#1F3A5F]/40'
                      }`}>
                        <input
                          type="checkbox"
                          id="checkbox-ca6"
                          checked={Boolean(input.ca6_supplyChainExport10Percent)}
                          onChange={e => handleFieldChange('ca6_supplyChainExport10Percent', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                        />
                        <div className="text-xs text-[#12202F] leading-snug">
                          L'azienda ha un Fatturato di almeno il 10% con riferimento all'ultimo esercizio verso una o più imprese esportatrici ciascuna delle quali abbia realizzato un Fatturato Export di almeno il 3% nell'ultimo esercizio
                        </div>
                      </label>
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* Alert di Esito Ammissibilità Parametri Generali & Accesso */}
        <div className={!hideEligibilityCheckboxes ? "pt-2 border-t border-[#F0F2EF]" : ""}>
          {isCompanyEligible ? (
            <div className="flex items-center gap-2.5 p-3 rounded-lg bg-[#ECF4EE] border border-[#88B792] text-[#3C6E47] shadow-xs">
              <CheckCircle2 className="w-5 h-5 text-[#3C6E47] shrink-0" />
              <div className="text-xs font-bold uppercase tracking-wide text-[#3C6E47]">
                Azienda Ammissibile
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 shadow-xs">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-rose-900">
                    Azienda NON Ammissibile
                  </div>
                  <div className="text-[11px] text-rose-700 mt-0.5">
                    L'azienda non soddisfa uno o più requisiti generali per accedere al finanziamento SIMEST Fondo 394/81.
                  </div>
                </div>
              </div>

              <button
                type="button"
                id="btn-save-eligibility-analysis"
                onClick={handleSaveEligibilityAnalysis}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Save className="w-3.5 h-3.5 text-rose-200" />
                <span>Salva analisi di ammissibilità</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Conditional Rendering / Locking of subsequent sections */}
      {!isCompanyEligible ? (
        <div className="bg-slate-50 border-2 border-dashed border-slate-300 rounded-xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6 text-slate-400" />
          </div>
          <div className="max-w-md mx-auto">
            <h4 className="text-sm font-bold text-slate-800">
              Sezioni di Analisi Finanziaria e Calcolo Non Accessibili
            </h4>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              L'azienda risulta <strong className="text-rose-600 font-semibold">NON Ammissibile</strong> ai parametri generali SIMEST Fondo 394/81.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* FRAME "Parametri e limiti" A TUTTA PAGINA (FULL WIDTH) */}
          <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-sm p-4 sm:p-5 space-y-5">
            {/* Header del Frame */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#D6DCD4]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-serif font-bold text-[#12202F]">
                    Parametri e limiti
                  </h3>
                </div>
              </div>
            </div>

            {/* FRAME INFORMATIVO (Sintesi Indicatori e Limiti Operativi) */}
            <div className="rounded-xl bg-[#F0F2EF]/60 border border-[#D6DCD4] p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#12202F] uppercase tracking-wider">
                  <Info className="w-4 h-4 text-[#1F3A5F]" />
                  <span>Quadro Informativo & Limiti Operativi</span>
                </div>
              </div>

              {/* Hero: Importo massimo finanziabile (a tutta larghezza, fuori dalla griglia
                  degli altri indicatori per evitare che il suo doppio ingombro rompa
                  l'allineamento delle colonne ad alcune larghezze di schermo) */}
              <div className="p-3.5 rounded-lg bg-white border border-[#88B792] shadow-xs ring-1 ring-[#3C6E47]/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <span className="text-[11px] font-bold text-[#12202F] uppercase tracking-wide flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-[#3C6E47]" />
                  Importo massimo finanziabile
                </span>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                    maxFinanziabileIsCapped
                      ? 'text-amber-800 bg-amber-50 border-amber-200'
                      : 'text-[#3C6E47] bg-[#ECF4EE] border-[#88B792]'
                  }`}>
                    {maxFinanziabileIsCapped ? 'nei limiti massimi della normativa' : `${maxFinanziabilePercent}% Fatturato`}
                  </span>
                  <span className="text-xl sm:text-2xl font-black text-[#12202F] font-mono tracking-tight">
                    {maxFinanziabileAmount > 0 ? formatEuro(maxFinanziabileAmount) : '€ 0'}
                  </span>
                </div>
              </div>

              {/* Grid dei restanti indicatori informativi: numero di colonne scelto in modo
                  da non lasciare mai una sola card orfana isolata in una riga altrimenti vuota */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">

                {/* 2. % massima Fondo Perduto */}
                <div className="p-3 rounded-lg bg-white border border-[#D6DCD4] shadow-xs flex flex-col justify-center">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-[#B8862E]" />
                    % max Fondo Perduto
                  </span>
                  <div className="text-xl font-black text-[#12202F] font-mono my-1">
                    {normativeMaxGrant > 0 ? `${normativeMaxGrant}%` : '0%'}
                  </div>
                </div>

                {/* 3. Importo massimo cofinanziamento */}
                <div className="p-3 rounded-lg bg-white border border-[#DEBA78] shadow-xs ring-1 ring-[#B8862E]/20 flex flex-col justify-center">
                  <span className="text-[11px] font-bold text-[#B8862E] uppercase tracking-wide block mb-1 flex items-center gap-1">
                    <Coins className="w-3.5 h-3.5 text-[#B8862E]" />
                    Importo max cofinanziamento
                  </span>
                  <div className="text-xl font-black text-[#12202F] font-mono my-1">
                    {formatEuro(maxCofinancingAmount)}
                  </div>
                </div>

                {/* 4. % investimenti in Transizione Digitale o Ecologica - non applicabile a Fiere ed
                    Eventi Internazionali né a Competitività America Latina (nessuna ripartizione per
                    categoria di spesa "transizione digitale/ecologica" prevista da questa misura) */}
                {!usesFiereStyleRules && !isLatamStyleMeasure && (
                  <div className="p-3 rounded-lg bg-white border border-[#D6DCD4] shadow-xs flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1 flex items-center gap-1">
                      <Leaf className="w-3.5 h-3.5 text-[#3C6E47]" />
                      % Transizione Dig./Ecol.
                    </span>
                    <div className="text-xl font-black text-[#12202F] font-mono my-1">
                      {transitionPercentage}
                    </div>
                    {transitionNote && (
                      <span className="text-[10px] font-semibold text-[#1F3A5F] bg-[#F0F2EF] border border-[#D6DCD4] px-1.5 py-0.5 rounded self-start">
                        {transitionNote}
                      </span>
                    )}
                  </div>
                )}

                {/* 5. Limite finanziamento a controllate - non applicabile a Fiere ed Eventi Internazionali */}
                {!usesFiereStyleRules && (
                  <div className="p-3 rounded-lg bg-white border border-[#D6DCD4] shadow-xs flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-[#1F3A5F]" />
                      Limite finanziamento a controllate
                    </span>
                    <div className="text-xl font-black text-[#12202F] font-mono my-1">
                      {subsidiariesLimit}
                    </div>
                    {subsidiariesLimitNote && (
                      <span className="text-[10px] font-semibold text-[#1F3A5F] bg-[#F0F2EF] border border-[#D6DCD4] px-1.5 py-0.5 rounded self-start">
                        {subsidiariesLimitNote}
                      </span>
                    )}
                  </div>
                )}

                {/* 6. Durata massima finanziamento */}
                <div className="p-3 rounded-lg bg-white border border-[#D6DCD4] shadow-xs flex flex-col justify-center">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#1F3A5F]" />
                    Durata massima finanziamento
                  </span>
                  <div className="text-xl font-black text-[#12202F] font-mono my-1">
                    {isInserimentoMercatiMeasure
                      ? (input.ca_fiere_usa_interests ? '8 anni' : '6 anni')
                      : usesFiereStyleRules
                      ? `${Math.round((currentMeasure.maxDurationMonths || 48) / 12)} anni`
                      : isLatamStyleMeasure
                      ? '6 anni'
                      : (isMaxDuration8Years ? '8 anni' : '6 anni')}
                  </div>
                </div>

                {/* 7. Esenzione garanzie */}
                <div className="p-3 rounded-lg bg-white border border-[#D6DCD4] shadow-xs flex flex-col justify-center">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#1F3A5F]" />
                    Esenzione garanzie
                  </span>
                  <div className={`text-xl font-black font-mono my-1 ${
                    effectiveGuaranteeExempt ? 'text-[#3C6E47]' : 'text-[#12202F]'
                  }`}>
                    {effectiveGuaranteeExempt ? 'SÌ' : 'NO'}
                  </div>
                </div>

                {/* 8. % anticipo */}
                <div className="p-3 rounded-lg bg-white border border-[#D6DCD4] shadow-xs flex flex-col justify-center">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1 flex items-center gap-1">
                    <Percent className="w-3.5 h-3.5 text-[#1F3A5F]" />
                    % anticipo
                  </span>
                  <div className="text-xl font-black text-[#12202F] font-mono my-1">
                    {effectiveAdvance50Percent ? '50%' : '25%'}
                  </div>
                </div>

              </div>
            </div>

            {/* SEZIONE INPUT PARAMETRI AZIENDALI & FINANZIARI (A TUTTA PAGINA) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-1.5 border-b border-[#D6DCD4]">
                <h4 className="text-xs font-serif font-bold uppercase tracking-wider text-[#12202F] flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-[#12202F]" />
                  Dati Economici e Parametri di Configurazione
                </h4>
                <button
                  type="button"
                  id="btn-toggle-economic-data"
                  onClick={() => setHideEconomicData(prev => !prev)}
                  className="p-1.5 rounded-lg text-slate-600 hover:text-[#12202F] bg-[#F0F2EF] hover:bg-[#D6DCD4] border border-[#D6DCD4] transition cursor-pointer shrink-0 select-none shadow-2xs"
                  aria-label={hideEconomicData ? "Mostra dati economici e parametri di configurazione" : "Nascondi dati economici e parametri di configurazione"}
                  title={hideEconomicData ? "Mostra dati economici e parametri di configurazione" : "Nascondi dati economici e parametri di configurazione"}
                >
                  {hideEconomicData ? (
                    <ChevronDown className="w-4 h-4 text-[#12202F]" />
                  ) : (
                    <ChevronUp className="w-4 h-4 text-[#12202F]" />
                  )}
                </button>
              </div>

              {!hideEconomicData && (
                <>
                  {/* Grid 3 Colonne per i Parametri Principali */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* 1. Fatturato Medio - misura Fiere ed Eventi Internazionali: dettaglio per singolo
                    esercizio (ammette anche un solo bilancio depositato); altre misure: box unico */}
                {isFiereEventiMeasure ? (
                  <>
                    {/* 1a. Fatturato ultimo esercizio (t) */}
                    <div>
                      <div className="flex items-center justify-between mb-1 gap-1 flex-wrap">
                        <label className="block text-[11px] font-semibold text-[#12202F]">
                          Fatturato Ultimo Esercizio (€) *
                        </label>
                        {latestMccAnalysis !== null && (
                          <button
                            type="button"
                            id="btn-update-revenue-t-from-mcc"
                            onClick={() => {
                              if (latestMccRevenueT !== null) {
                                const avg = computeFiereRevenueAvg(latestMccRevenueT, input.revenueYearTMinus1, input.hasSingleYearBalance);
                                onChangeInput({ ...input, revenueYearT: latestMccRevenueT, annualRevenueAvg: avg });
                              }
                            }}
                            disabled={latestMccRevenueT === null}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            title={latestMccRevenueT !== null
                              ? `Aggiorna con A.1 Ricavi vendite esercizio t calcolo MCC (${formatEuro(latestMccRevenueT)})`
                              : "Dato A.1 Ricavi vendite esercizio t non disponibile nel calcolo MCC"}
                          >
                            <RefreshCw className="w-3 h-3 text-[#1F3A5F] shrink-0" />
                            <span>Aggiorna dal calcolo MCC</span>
                          </button>
                        )}
                      </div>
                      <FormattedNumberInput
                        id="input-revenue-year-t"
                        value={input.revenueYearT !== undefined && input.revenueYearT !== null ? input.revenueYearT : undefined}
                        onChange={val => {
                          const avg = computeFiereRevenueAvg(val, input.revenueYearTMinus1, input.hasSingleYearBalance);
                          onChangeInput({ ...input, revenueYearT: val !== undefined ? val : 0, annualRevenueAvg: avg });
                        }}
                        placeholder="es. 1.500.000"
                        className="w-full px-3 py-2 rounded-lg border border-[#D6DCD4] text-xs font-mono font-medium focus:ring-2 focus:ring-[#1F3A5F]/20 focus:border-[#1F3A5F] outline-none shadow-2xs bg-white text-[#12202F]"
                      />
                    </div>

                    {/* 1b. Fatturato penultimo esercizio (t-1) */}
                    <div>
                      <div className="flex items-center justify-between mb-1 gap-1 flex-wrap">
                        <label className="block text-[11px] font-semibold text-[#12202F]">
                          Fatturato Penultimo Esercizio (€)
                        </label>
                        {latestMccAnalysis !== null && !input.hasSingleYearBalance && (
                          <button
                            type="button"
                            id="btn-update-revenue-tminus1-from-mcc"
                            onClick={() => {
                              if (latestMccRevenueTMinus1 !== null) {
                                const avg = computeFiereRevenueAvg(input.revenueYearT, latestMccRevenueTMinus1, input.hasSingleYearBalance);
                                onChangeInput({ ...input, revenueYearTMinus1: latestMccRevenueTMinus1, annualRevenueAvg: avg });
                              }
                            }}
                            disabled={latestMccRevenueTMinus1 === null}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            title={latestMccRevenueTMinus1 !== null
                              ? `Aggiorna con A.1 Ricavi vendite esercizio t-1 calcolo MCC (${formatEuro(latestMccRevenueTMinus1)})`
                              : "Dato A.1 Ricavi vendite esercizio t-1 non disponibile nel calcolo MCC"}
                          >
                            <RefreshCw className="w-3 h-3 text-[#1F3A5F] shrink-0" />
                            <span>Aggiorna dal calcolo MCC</span>
                          </button>
                        )}
                      </div>
                      <FormattedNumberInput
                        id="input-revenue-year-tminus1"
                        value={input.revenueYearTMinus1 !== undefined && input.revenueYearTMinus1 !== null ? input.revenueYearTMinus1 : undefined}
                        onChange={val => {
                          const avg = computeFiereRevenueAvg(input.revenueYearT, val, input.hasSingleYearBalance);
                          onChangeInput({ ...input, revenueYearTMinus1: val !== undefined ? val : 0, annualRevenueAvg: avg });
                        }}
                        placeholder="es. 1.400.000"
                        disabled={Boolean(input.hasSingleYearBalance)}
                        className="w-full px-3 py-2 rounded-lg border border-[#D6DCD4] text-xs font-mono font-medium focus:ring-2 focus:ring-[#1F3A5F]/20 focus:border-[#1F3A5F] outline-none shadow-2xs bg-white text-[#12202F] disabled:bg-[#F0F2EF] disabled:text-slate-400 disabled:cursor-not-allowed"
                      />
                    </div>

                    {/* 1c. Fatturato medio ultimi 2 esercizi (calcolato, sola lettura) */}
                    <div>
                      <label className="block text-[11px] font-semibold text-[#12202F] mb-1">
                        Fatturato Medio Ultimi 2 Esercizi (€)
                      </label>
                      <FormattedNumberInput
                        id="input-revenue-avg-computed"
                        value={input.annualRevenueAvg || undefined}
                        onChange={() => {}}
                        disabled
                        className="w-full px-3 py-2 rounded-lg border border-[#D6DCD4] text-xs font-mono font-medium outline-none shadow-2xs bg-[#F0F2EF] text-[#12202F] cursor-not-allowed"
                      />
                    </div>

                    {/* 1d. Checkbox: azienda con un solo bilancio */}
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[#D6DCD4] bg-[#F0F2EF]/40 hover:bg-[#F0F2EF] transition cursor-pointer">
                        <input
                          type="checkbox"
                          id="checkbox-single-year-balance"
                          checked={Boolean(input.hasSingleYearBalance)}
                          onChange={e => {
                            const checked = e.target.checked;
                            if (checked) {
                              const avg = computeFiereRevenueAvg(input.revenueYearT, undefined, true);
                              onChangeInput({ ...input, hasSingleYearBalance: true, revenueYearTMinus1: undefined, annualRevenueAvg: avg });
                            } else {
                              const avg = computeFiereRevenueAvg(input.revenueYearT, input.revenueYearTMinus1, false);
                              onChangeInput({ ...input, hasSingleYearBalance: false, annualRevenueAvg: avg });
                            }
                          }}
                          className="mt-0.5 w-4 h-4 rounded text-[#3C6E47] focus:ring-[#3C6E47] border-[#D6DCD4] shrink-0 cursor-pointer"
                        />
                        <div className="text-xs text-[#12202F] leading-snug">
                          L'azienda dispone di un solo bilancio riferito ad un esercizio completo
                        </div>
                      </label>
                    </div>
                  </>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1 flex-wrap">
                      <label className="block text-[11px] font-semibold text-[#12202F]">
                        Fatturato Medio Ultimi 2 Esercizi (€) *
                      </label>
                      {latestMccAnalysis !== null && (
                        <button
                          type="button"
                          id="btn-update-revenue-from-mcc"
                          onClick={() => {
                            if (latestMccAverageRevenue !== null) {
                              handleFieldChange('annualRevenueAvg', latestMccAverageRevenue);
                            }
                          }}
                          disabled={latestMccAverageRevenue === null}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          title={latestMccAverageRevenue !== null
                            ? `Aggiorna con la media A.1 Ricavi vendite calcolo MCC (${formatEuro(latestMccAverageRevenue)})`
                            : "Dati A.1 Ricavi vendite non disponibili nel calcolo MCC"}
                        >
                          <RefreshCw className="w-3 h-3 text-[#1F3A5F] shrink-0" />
                          <span>Aggiorna ai dati dell'ultimo calcolo MCC</span>
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <FormattedNumberInput
                        id="input-annual-revenue-avg"
                        value={input.annualRevenueAvg !== undefined && input.annualRevenueAvg !== null ? input.annualRevenueAvg : undefined}
                        onChange={val => handleFieldChange('annualRevenueAvg', val !== undefined ? val : 0)}
                        placeholder="es. 1.500.000"
                        min={hasMinRevenueThresholdValue ? (result.minRevenueThreshold || undefined) : undefined}
                        className="w-full px-3 py-2 rounded-lg border border-[#D6DCD4] text-xs font-mono font-medium focus:ring-2 focus:ring-[#1F3A5F]/20 focus:border-[#1F3A5F] outline-none shadow-2xs bg-white text-[#12202F]"
                      />
                    </div>
                  </div>
                )}

                {/* 2. Dimensione d'Impresa */}
                <div>
                  <div className="flex items-center justify-between mb-1 gap-1 flex-wrap">
                    <label className="block text-[11px] font-semibold text-[#12202F]">
                      Dimensione d'Impresa
                    </label>
                    <div className="flex items-center gap-2">
                      {latestCompanySizeAnalysis !== null && (
                        <button
                          type="button"
                          id="btn-update-company-type-from-size"
                          onClick={() => {
                            handleFieldChange('companyType', companySizeCategoryToSimestType(latestCompanySizeAnalysis.category));
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer"
                          title={`Aggiorna con la classificazione dell'ultimo calcolo Dimensione d'Impresa (${latestCompanySizeAnalysis.categoryLabel})`}
                        >
                          <RefreshCw className="w-3 h-3 text-[#1F3A5F] shrink-0" />
                          <span>Aggiorna ai dati dell'ultimo calcolo Dimensione</span>
                        </button>
                      )}
                      {onGoToCompanySizeTab && (
                        <button
                          type="button"
                          disabled={!canManageMccRating}
                          onClick={() => {
                            if (!canManageMccRating) return;
                            onGoToCompanySizeTab(currentEntity);
                          }}
                          className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                            !canManageMccRating
                              ? 'opacity-50 cursor-not-allowed text-slate-400 no-underline'
                              : 'text-[#3C6E47] hover:text-[#2F5637] hover:underline cursor-pointer'
                          }`}
                          title={
                            !canManageMccRating
                              ? undefined
                              : 'Calcola la Dimensione d\'Impresa secondo la Racc. 2003/361/CE'
                          }
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>Calcola Dimensione d'Impresa</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <select
                    id="select-company-type"
                    value={input.companyType === 'StartupInnovativa' ? 'PMI' : (input.companyType || 'PMI')}
                    onChange={e => handleFieldChange('companyType', e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D6DCD4] text-xs focus:ring-2 focus:ring-[#1F3A5F]/20 focus:border-[#1F3A5F] outline-none text-[#12202F] bg-white font-medium shadow-2xs"
                  >
                    <option value="Micro">Micro Impresa</option>
                    <option value="PMI">PMI</option>
                    <option value="GrandeImpresa">Grande Impresa</option>
                  </select>
                </div>

                {/* 3. Classe scoring MCC */}
                <div>
                  <div className="flex items-center justify-between mb-1 gap-1 flex-wrap">
                    <label className="block text-[11px] font-semibold text-[#12202F]">
                      Classe scoring MCC
                    </label>
                    <div className="flex items-center gap-2">
                      {latestMccAnalysis !== null && (
                        <button
                          type="button"
                          id="btn-update-mcc-class-from-rating"
                          onClick={() => {
                            const targetClass = latestMccClass !== null && latestMccClass <= 9 ? latestMccClass : 0;
                            handleFieldChange('mccRatingClass', targetClass);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer"
                          title={`Aggiorna con la classe dell'ultimo calcolo MCC (Classe ${latestMccClass ?? 'non disp.'})`}
                        >
                          <RefreshCw className="w-3 h-3 text-[#1F3A5F] shrink-0" />
                          <span>Aggiorna ai dati dell'ultimo calcolo MCC</span>
                        </button>
                      )}
                      {onGoToMccRatingTab && (
                        <button
                          type="button"
                          disabled={!canManageMccRating}
                          onClick={() => {
                            if (!canManageMccRating) return;
                            onGoToMccRatingTab(currentEntity);
                          }}
                          className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                            !canManageMccRating
                              ? 'opacity-50 cursor-not-allowed text-slate-400 no-underline'
                              : 'text-[#3C6E47] hover:text-[#2F5637] hover:underline cursor-pointer'
                          }`}
                          title={
                            !canManageMccRating
                              ? undefined
                              : 'Calcola la classe con il Modello Ufficiale del Fondo di Garanzia MCC'
                          }
                        >
                          <Gauge className="w-3.5 h-3.5" />
                          <span>Calcola Rating MCC</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <select
                    id="select-mcc-scoring-class"
                    value={input.mccRatingClass ?? 0}
                    onChange={e => handleFieldChange('mccRatingClass', parseInt(e.target.value) as any)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D6DCD4] text-xs focus:ring-2 focus:ring-[#1F3A5F]/20 focus:border-[#1F3A5F] outline-none text-[#12202F] bg-white font-medium shadow-2xs"
                  >
                    <option value={0}>Scoring MCC non disponibile</option>
                    <option value={1}>Classe 1 - Nessuna garanzia</option>
                    <option value={2}>Classe 2 - Nessuna garanzia</option>
                    <option value={3}>Classe 3 - Garanzia 10%</option>
                    <option value={4}>Classe 4 - Garanzia 10%</option>
                    <option value={5}>Classe 5 - Garanzia 10%</option>
                    <option value={6}>Classe 6 - Garanzia 20%</option>
                    <option value={7}>Classe 7 - Garanzia 20%</option>
                    <option value={8}>Classe 8 - Garanzia 30%</option>
                    <option value={9}>Classe 9 - Garanzia 40%</option>
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {effectiveGuaranteeExempt
                      ? 'Esenzione totale garanzie (Condizione speciale attiva)'
                      : (input.mccRatingClass === 0 || input.mccRatingClass === undefined)
                        ? 'Scoring MCC non disponibile'
                        : result.requiredGuaranteePercent === 0
                          ? 'Nessuna garanzia richiesta (0%)'
                          : `Garanzia richiesta: ${result.requiredGuaranteePercent}%`
                    }
                  </p>
                </div>
              </div>

              {/* Start-Up o Impresa Innovativa Checkbox */}
              <div className="p-3 rounded-lg border border-slate-200 transition flex items-center justify-between gap-3 bg-slate-50/70 hover:bg-slate-50">
                <label className="flex items-center gap-3 select-none flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    id="chk-innovative-startup"
                    checked={Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa')}
                    onChange={e => handleFieldChange('isInnovativeStartup', e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0 cursor-pointer"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 w-full">
                    <div>
                      <span className="font-bold text-slate-900 text-xs block">
                        Start-Up o Impresa Innovativa
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Iscritta nella sezione speciale del Registro delle Imprese
                      </span>
                    </div>
                    {!usesFiereStyleRules && Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa') && (
                      <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded self-start sm:self-center">
                        Plafond esteso: € 2.500.000
                      </span>
                    )}
                  </div>
                </label>
              </div>

              {/* Opzioni Speciali: Energia, EXPO 2027 Belgrado (solo Fiere ed Eventi Internazionali), USA
                  & Eventi Meteorologici (Full width responsive grid) - non applicabili alla misura
                  Competitività delle imprese Italiane in America Latina, che dispone delle proprie
                  condizioni di accesso dedicate al posto di queste opzioni generiche. */}
              {!isLatamStyleMeasure && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 pt-2">

                {/* Opzione 1: Efficientamento Energetico ed Opzione 2: Misura Energia Competitività -
                    non applicabili alla misura Fiere ed Eventi Internazionali */}
                {!usesFiereStyleRules && (
                <>
                <div className={`p-3 rounded-lg border transition ${
                  isEnergyIntensiveActive
                    ? 'border-emerald-400 bg-emerald-50/40 ring-1 ring-emerald-500/20'
                    : (isEfficiencyConditionEligible ? 'border-slate-300 bg-slate-50/70' : 'border-slate-200 bg-slate-50/40')
                }`}>
                  <div 
                    className={`flex items-start gap-2.5 pb-2 border-b border-slate-200/80 ${
                      isEfficiencyConditionEligible ? 'cursor-pointer' : 'cursor-not-allowed'
                    }`}
                    onClick={() => {
                      if (isEfficiencyConditionEligible) {
                        onChangeInput({
                          ...input,
                          ca_energy_intensive_or_efficiency: !input.ca_energy_intensive_or_efficiency,
                        });
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      id="checkbox-energy-efficiency-main"
                      disabled={!isEfficiencyConditionEligible}
                      checked={Boolean(isEfficiencyConditionEligible && input.ca_energy_intensive_or_efficiency)}
                      onChange={e => {
                        if (isEfficiencyConditionEligible) {
                          onChangeInput({
                            ...input,
                            ca_energy_intensive_or_efficiency: e.target.checked,
                          });
                        }
                      }}
                      className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <label 
                      htmlFor="checkbox-energy-efficiency-main" 
                      className={`text-xs font-bold leading-snug text-slate-900 ${
                        isEfficiencyConditionEligible ? 'cursor-pointer' : 'cursor-not-allowed'
                      }`}
                    >
                      Impresa Energivora o che ha intrapreso un percorso di efficientamento energetico
                    </label>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(input.ca_energy_csea_list)}
                        onChange={e => {
                          const checked = e.target.checked;
                          const isAny = checked || Boolean(input.ca_energy_iso_certified) || Boolean(input.ca_energy_certification_valid) || Boolean(input.ca_energy_diagnosis_commitment);
                          onChangeInput({
                            ...input,
                            ca_energy_csea_list: checked,
                            ca_energy_intensive_or_efficiency: isAny ? Boolean(input.ca_energy_intensive_or_efficiency) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                      />
                      <span>Impresa Energivora presente nell'elenco CSEA</span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(input.ca_energy_iso_certified)}
                        onChange={e => {
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_energy_csea_list) || checked || Boolean(input.ca_energy_certification_valid) || Boolean(input.ca_energy_diagnosis_commitment);
                          onChangeInput({
                            ...input,
                            ca_energy_iso_certified: checked,
                            ca_energy_intensive_or_efficiency: isAny ? Boolean(input.ca_energy_intensive_or_efficiency) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                      />
                      <span>Impresa certificata ISO 50001, ISO 14064-1, ISO 14064-2 o ISO 14068</span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(input.ca_energy_certification_valid)}
                        onChange={e => {
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_energy_csea_list) || Boolean(input.ca_energy_iso_certified) || checked || Boolean(input.ca_energy_diagnosis_commitment);
                          onChangeInput({
                            ...input,
                            ca_energy_certification_valid: checked,
                            ca_energy_intensive_or_efficiency: isAny ? Boolean(input.ca_energy_intensive_or_efficiency) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                      />
                      <span>Impresa con una Certificazione Energetica in corso di validità</span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(input.ca_energy_diagnosis_commitment)}
                        onChange={e => {
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_energy_csea_list) || Boolean(input.ca_energy_iso_certified) || Boolean(input.ca_energy_certification_valid) || checked;
                          onChangeInput({
                            ...input,
                            ca_energy_diagnosis_commitment: checked,
                            ca_energy_intensive_or_efficiency: isAny ? Boolean(input.ca_energy_intensive_or_efficiency) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                      />
                      <span>Impresa che si impegna a effettuare una Diagnosi Energetica prima della stipula del contratto di finanziamento</span>
                    </label>
                  </div>
                </div>

                {/* Opzione 2: Misura Energia Competitività (Disattivata per Grandi Imprese solo se Energivora/Efficientamento è attivo) */}
                <div className={`p-3 rounded-lg border transition ${
                  isEnergyCompetitivenessDisabled
                    ? 'opacity-40 bg-slate-50/40 border-slate-200 cursor-not-allowed'
                    : (isEnergyConditionEligible
                        ? (input.ca_energy_international_competitiveness ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-300 bg-slate-50/70')
                        : 'border-slate-200 bg-slate-50/40')
                }`}>
                  <div 
                    className={`flex items-start gap-2.5 pb-2 border-b border-slate-200/80 ${
                      !isEnergyCompetitivenessDisabled && isEnergyConditionEligible ? 'cursor-pointer' : 'cursor-not-allowed'
                    }`}
                    onClick={() => {
                      if (!isEnergyCompetitivenessDisabled && isEnergyConditionEligible) {
                        onChangeInput({
                          ...input,
                          ca_energy_international_competitiveness: !input.ca_energy_international_competitiveness,
                        });
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      id="checkbox-energy-competitiveness"
                      checked={!isEnergyCompetitivenessDisabled && Boolean(isEnergyConditionEligible && input.ca_energy_international_competitiveness)}
                      disabled={isEnergyCompetitivenessDisabled || !isEnergyConditionEligible}
                      onChange={() => {
                        if (!isEnergyCompetitivenessDisabled && isEnergyConditionEligible) {
                          onChangeInput({
                            ...input,
                            ca_energy_international_competitiveness: !input.ca_energy_international_competitiveness,
                          });
                        }
                      }}
                      className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <label 
                      htmlFor="checkbox-energy-competitiveness" 
                      className={`text-xs font-bold leading-snug text-slate-900 ${isEnergyCompetitivenessDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      Impresa rientrante nella Misura «Energia per la Competitività Internazionale»
                    </label>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isEnergyCompetitivenessDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isEnergyCompetitivenessDisabled}
                        checked={!isEnergyCompetitivenessDisabled && Boolean(input.ca_energy_cost_increase_10)}
                        onChange={e => {
                          if (isEnergyCompetitivenessDisabled) return;
                          const checked = e.target.checked;
                          const isAny = checked || Boolean(input.ca_energy_revenue_decrease_10);
                          onChangeInput({
                            ...input,
                            ca_energy_cost_increase_10: checked,
                            ca_energy_international_competitiveness: isAny ? Boolean(input.ca_energy_international_competitiveness) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed cursor-pointer"
                      />
                      <span>L'impresa ha subito un incremento dei costi medi unitari energetici pari almeno al 10%</span>
                    </label>

                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isEnergyCompetitivenessDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isEnergyCompetitivenessDisabled}
                        checked={!isEnergyCompetitivenessDisabled && Boolean(input.ca_energy_revenue_decrease_10)}
                        onChange={e => {
                          if (isEnergyCompetitivenessDisabled) return;
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_energy_cost_increase_10) || checked;
                          onChangeInput({
                            ...input,
                            ca_energy_revenue_decrease_10: checked,
                            ca_energy_international_competitiveness: isAny ? Boolean(input.ca_energy_international_competitiveness) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed cursor-pointer"
                      />
                      <span>L'impresa ha subito una riduzione del fatturato pari almeno al 10%</span>
                    </label>
                  </div>
                </div>
                </>
                )}

                {/* Ex "Opzione 3: Balcani Occidentali", rimossa dalla circolare SIMEST per tutte le
                    misure tranne Fiere ed Eventi Internazionali, dove resta con gli stessi effetti
                    (aliquota Fondo Perduto ed esenzione garanzie) ma senza più sotto-condizioni e
                    con testo aggiornato a EXPO 2027 Belgrado. */}
                {isFiereEventiMeasure && (
                  <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition md:col-span-2 lg:col-span-3 xl:col-span-5">
                    <label className="flex items-start gap-3 select-none cursor-pointer">
                      <input
                        type="checkbox"
                        id="checkbox-fiere-expo-belgrado"
                        checked={Boolean(input.ca_fiere_expo_belgrado_2027)}
                        onChange={e => handleFieldChange('ca_fiere_expo_belgrado_2027', e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                      />
                      <span className="font-bold text-slate-900 text-xs block">
                        Impresa che richiede la partecipazione a EXPO 2027 a Belgrado
                      </span>
                    </label>
                  </div>
                )}

                {/* Interessi geografici specifici della misura Fiere ed Eventi Internazionali */}
                {usesFiereStyleRules && (
                  <>
                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition md:col-span-2 lg:col-span-3 xl:col-span-5">
                      <label className="flex items-start gap-3 select-none cursor-pointer">
                        <input
                          type="checkbox"
                          id="checkbox-fiere-usa-interests"
                          checked={Boolean(input.ca_fiere_usa_interests)}
                          onChange={e => handleFieldChange('ca_fiere_usa_interests', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                        />
                        <div>
                          <span className="font-bold text-slate-900 text-xs block">
                            Impresa con interessi negli Stati Uniti
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {isEcommerceMeasure
                              ? "Impresa la cui Piattaforma oggetto dell'Intervento Agevolativo abbia un dominio di primo o di secondo livello localizzato negli Stati Uniti."
                              : isInserimentoMercatiMeasure
                              ? "Impresa il cui progetto di inserimento sui mercati esteri è localizzato negli Stati Uniti."
                              : isCertificazioniConsulenzeMeasure
                              ? "Impresa che richiede il finanziamento di un progetto localizzato negli Stati Uniti."
                              : isTemporaryManagerMeasure
                              ? "Azienda il cui progetto oggetto del finanziamento è localizzato negli Stati Uniti."
                              : "Impresa che richiede la partecipazione ad un'Iniziativa localizzata negli Stati Uniti o in Italia con focus negli Stati Uniti."}
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition md:col-span-2 lg:col-span-3 xl:col-span-5">
                      <label className="flex items-start gap-3 select-none cursor-pointer">
                        <input
                          type="checkbox"
                          id="checkbox-fiere-africa-interests"
                          checked={Boolean(input.ca_fiere_africa_interests)}
                          onChange={e => handleFieldChange('ca_fiere_africa_interests', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                        />
                        <div>
                          <span className="font-bold text-slate-900 text-xs block">
                            Impresa con interessi in Africa
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {isEcommerceMeasure
                              ? "Impresa la cui Piattaforma oggetto dell'Intervento Agevolativo abbia un dominio di primo o di secondo livello localizzato in un Paese Africano."
                              : isInserimentoMercatiMeasure
                              ? "Impresa il cui progetto di inserimento sui mercati esteri è localizzato in un Paese Africano."
                              : isCertificazioniConsulenzeMeasure
                              ? "Impresa che richiede il finanziamento di un progetto localizzato in un Paese Africano."
                              : isTemporaryManagerMeasure
                              ? "Azienda il cui progetto oggetto del finanziamento è localizzato in un Paese Africano."
                              : "Impresa che richiede la partecipazione ad un'Iniziativa localizzata in un Paese Africano o in Italia con focus sui Paesi Africani."}
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition md:col-span-2 lg:col-span-3 xl:col-span-5">
                      <label className="flex items-start gap-3 select-none cursor-pointer">
                        <input
                          type="checkbox"
                          id="checkbox-fiere-latam-interests"
                          checked={Boolean(input.ca_fiere_latam_interests)}
                          onChange={e => handleFieldChange('ca_fiere_latam_interests', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                        />
                        <div>
                          <span className="font-bold text-slate-900 text-xs block">
                            Impresa con interessi in America Centrale o meridionale
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {isEcommerceMeasure
                              ? "Impresa la cui Piattaforma oggetto dell'Intervento Agevolativo abbia un dominio di primo o di secondo livello localizzato in America Centrale o Meridionale."
                              : isInserimentoMercatiMeasure
                              ? "Impresa il cui progetto di inserimento sui mercati esteri è localizzato in America Centrale o Meridionale."
                              : isCertificazioniConsulenzeMeasure
                              ? "Impresa che richiede il finanziamento di un progetto localizzato in America Centrale o Meridionale."
                              : isTemporaryManagerMeasure
                              ? "Azienda il cui progetto oggetto del finanziamento è localizzato in America Centrale o Meridionale."
                              : "Impresa che richiede la partecipazione ad un'Iniziativa localizzata in America Centrale o Meridionale o in Italia con focus in America Centrale o meridionale."}
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 transition md:col-span-2 lg:col-span-3 xl:col-span-5">
                      <label className="flex items-start gap-3 select-none cursor-pointer">
                        <input
                          type="checkbox"
                          id="checkbox-fiere-india-interests"
                          checked={Boolean(input.ca_fiere_india_interests)}
                          onChange={e => handleFieldChange('ca_fiere_india_interests', e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer"
                        />
                        <div>
                          <span className="font-bold text-slate-900 text-xs block">
                            Impresa con interessi in India
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {isEcommerceMeasure
                              ? "Impresa la cui Piattaforma oggetto dell'Intervento Agevolativo abbia un dominio di primo o di secondo livello localizzato in India."
                              : isInserimentoMercatiMeasure
                              ? "Impresa il cui progetto di inserimento sui mercati esteri è localizzato in India."
                              : isCertificazioniConsulenzeMeasure
                              ? "Impresa che richiede il finanziamento di un progetto localizzato in India."
                              : isTemporaryManagerMeasure
                              ? "Azienda il cui progetto oggetto del finanziamento è localizzato in India."
                              : "Impresa che richiede la partecipazione ad un'Iniziativa localizzata in India o in Italia con focus in India."}
                          </span>
                        </div>
                      </label>
                    </div>
                  </>
                )}

                {/* Opzione 4: Stati Uniti ed Opzione 5: Eventi Meteorologici Eccezionali -
                    non applicabili alla misura Fiere ed Eventi Internazionali */}
                {!usesFiereStyleRules && (
                <>
                <div className={`p-3 rounded-lg border transition ${
                  isOtherChecksDisabled
                    ? 'opacity-40 bg-slate-50/40 border-slate-200 cursor-not-allowed'
                    : (isUsaConditionEligible
                        ? (input.ca_usa_interests ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-300 bg-slate-50/70')
                        : 'border-slate-200 bg-slate-50/40')
                }`}>
                  <div 
                    className={`flex items-start gap-2.5 pb-2 border-b border-slate-200/80 ${
                      !isOtherChecksDisabled && isUsaConditionEligible ? 'cursor-pointer' : 'cursor-not-allowed'
                    }`}
                    onClick={() => {
                      if (!isOtherChecksDisabled && isUsaConditionEligible) {
                        onChangeInput({
                          ...input,
                          ca_usa_interests: !input.ca_usa_interests,
                        });
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      id="checkbox-usa-interests"
                      checked={!isOtherChecksDisabled && Boolean(isUsaConditionEligible && input.ca_usa_interests)}
                      disabled={isOtherChecksDisabled || !isUsaConditionEligible}
                      onChange={() => {
                        if (!isOtherChecksDisabled && isUsaConditionEligible) {
                          onChangeInput({
                            ...input,
                            ca_usa_interests: !input.ca_usa_interests,
                          });
                        }
                      }}
                      className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <label 
                      htmlFor="checkbox-usa-interests" 
                      className={`text-xs font-bold leading-snug text-slate-900 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      Impresa con interessi negli Stati Uniti
                    </label>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isOtherChecksDisabled}
                        checked={!isOtherChecksDisabled && Boolean(input.ca_usa_direct_export_import)}
                        onChange={e => {
                          if (isOtherChecksDisabled) return;
                          const checked = e.target.checked;
                          const isAny = checked || Boolean(input.ca_usa_stable_presence) || Boolean(input.ca_usa_investments_intent_30);
                          onChangeInput({
                            ...input,
                            ca_usa_direct_export_import: checked,
                            ca_usa_interests: isAny ? (input.ca_usa_interests !== undefined ? input.ca_usa_interests : true) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed"
                      />
                      <span>Impresa con interesse diretto che esporta e/o importa verso e da gli USA</span>
                    </label>

                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isOtherChecksDisabled}
                        checked={!isOtherChecksDisabled && Boolean(input.ca_usa_stable_presence)}
                        onChange={e => {
                          if (isOtherChecksDisabled) return;
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_usa_direct_export_import) || checked || Boolean(input.ca_usa_investments_intent_30);
                          onChangeInput({
                            ...input,
                            ca_usa_stable_presence: checked,
                            ca_usa_interests: isAny ? (input.ca_usa_interests !== undefined ? input.ca_usa_interests : true) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed"
                      />
                      <span>Impresa con stabile presenza negli USA</span>
                    </label>

                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isOtherChecksDisabled}
                        checked={!isOtherChecksDisabled && Boolean(input.ca_usa_investments_intent_30)}
                        onChange={e => {
                          if (isOtherChecksDisabled) return;
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_usa_direct_export_import) || Boolean(input.ca_usa_stable_presence) || checked;
                          onChangeInput({
                            ...input,
                            ca_usa_investments_intent_30: checked,
                            ca_usa_interests: isAny ? (input.ca_usa_interests !== undefined ? input.ca_usa_interests : true) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed"
                      />
                      <span>Impresa che intende effettuare investimenti negli USA (almeno il 30% dei costi del progetto)</span>
                    </label>
                  </div>
                </div>

                {/* Opzione 5: Eventi Meteorologici Eccezionali */}
                <div className={`p-3 rounded-lg border transition ${
                  isOtherChecksDisabled
                    ? 'opacity-40 bg-slate-50/40 border-slate-200 cursor-not-allowed'
                    : (isWeatherConditionEligible
                        ? (input.ca_weather_events ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-300 bg-slate-50/70')
                        : 'border-slate-200 bg-slate-50/40')
                }`}>
                  <div 
                    className={`flex items-start gap-2.5 pb-2 border-b border-slate-200/80 ${
                      !isOtherChecksDisabled && isWeatherConditionEligible ? 'cursor-pointer' : 'cursor-not-allowed'
                    }`}
                    onClick={() => {
                      if (!isOtherChecksDisabled && isWeatherConditionEligible) {
                        onChangeInput({
                          ...input,
                          ca_weather_events: !input.ca_weather_events,
                        });
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      id="checkbox-weather-events"
                      checked={!isOtherChecksDisabled && Boolean(isWeatherConditionEligible && input.ca_weather_events)}
                      disabled={isOtherChecksDisabled || !isWeatherConditionEligible}
                      onChange={() => {
                        if (!isOtherChecksDisabled && isWeatherConditionEligible) {
                          onChangeInput({
                            ...input,
                            ca_weather_events: !input.ca_weather_events,
                          });
                        }
                      }}
                      className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <label 
                      htmlFor="checkbox-weather-events" 
                      className={`text-xs font-bold leading-snug text-slate-900 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      Impresa localizzata nei territori colpiti da un Eccezionale Evento Meteorologico
                    </label>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isOtherChecksDisabled}
                        checked={!isOtherChecksDisabled && Boolean(input.ca_weather_may_2023_er_marche_toscana)}
                        onChange={e => {
                          if (isOtherChecksDisabled) return;
                          const checked = e.target.checked;
                          const isAny = checked || Boolean(input.ca_weather_nov_2023_toscana) || Boolean(input.ca_weather_jan_2026_calabria_sardegna_sicilia);
                          onChangeInput({
                            ...input,
                            ca_weather_may_2023_er_marche_toscana: checked,
                            ca_weather_events: isAny ? (input.ca_weather_events !== undefined ? input.ca_weather_events : true) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed"
                      />
                      <span>Evento Maggio 2023 in Emilia-Romagna, Marche e Toscana</span>
                    </label>

                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isOtherChecksDisabled}
                        checked={!isOtherChecksDisabled && Boolean(input.ca_weather_nov_2023_toscana)}
                        onChange={e => {
                          if (isOtherChecksDisabled) return;
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_weather_may_2023_er_marche_toscana) || checked || Boolean(input.ca_weather_jan_2026_calabria_sardegna_sicilia);
                          onChangeInput({
                            ...input,
                            ca_weather_nov_2023_toscana: checked,
                            ca_weather_events: isAny ? (input.ca_weather_events !== undefined ? input.ca_weather_events : true) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed"
                      />
                      <span>Evento Novembre 2023 in Toscana</span>
                    </label>

                    <label className={`flex items-start gap-2 select-none text-[11px] text-slate-700 ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={isOtherChecksDisabled}
                        checked={!isOtherChecksDisabled && Boolean(input.ca_weather_jan_2026_calabria_sardegna_sicilia)}
                        onChange={e => {
                          if (isOtherChecksDisabled) return;
                          const checked = e.target.checked;
                          const isAny = Boolean(input.ca_weather_may_2023_er_marche_toscana) || Boolean(input.ca_weather_nov_2023_toscana) || checked;
                          onChangeInput({
                            ...input,
                            ca_weather_jan_2026_calabria_sardegna_sicilia: checked,
                            ca_weather_events: isAny ? (input.ca_weather_events !== undefined ? input.ca_weather_events : true) : false,
                          });
                        }}
                        className="mt-0.5 w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0 disabled:cursor-not-allowed"
                      />
                      <span>Evento Gennaio 2026 in Calabria, Sardegna e Sicilia</span>
                    </label>
                  </div>
                </div>
                </>
                )}

              </div>
              )}

              {/* Impresa che si impegna a destinare il 100% delle risorse a spese per l'Intelligenza Artificiale -
                  non applicabile alla misura Fiere ed Eventi Internazionali né a Competitività America Latina */}
              {!usesFiereStyleRules && !isLatamStyleMeasure && (
              <div className={`p-3 rounded-lg border border-slate-200 transition ${
                isOtherChecksDisabled ? 'opacity-40 bg-slate-50/40 cursor-not-allowed' : 'bg-slate-50/70 hover:bg-slate-50'
              }`}>
                <label className={`flex items-center gap-3 select-none ${isOtherChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    id="chk-ai-100-commitment"
                    disabled={isOtherChecksDisabled}
                    checked={!isOtherChecksDisabled && Boolean(input.ca_ai_100_percent_commitment)}
                    onChange={e => !isOtherChecksDisabled && handleFieldChange('ca_ai_100_percent_commitment', e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 w-full">
                    <div>
                      <span className="text-slate-800 text-xs block font-normal">
                        Impresa che si impegna a destinare il 100% delle risorse a spese per l'Intelligenza Artificiale
                      </span>
                    </div>
                  </div>
                </label>
              </div>
              )}

              {/* Impresa con sede operativa nelle Regioni del Sud */}
              <div className={`p-3 rounded-lg border border-slate-200 transition ${
                isMezzogiornoDisabledEffective ? 'opacity-40 bg-slate-50/40 cursor-not-allowed' : 'bg-slate-50/70 hover:bg-slate-50'
              }`}>
                <label className={`flex items-center gap-3 select-none ${isMezzogiornoDisabledEffective ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    id="chk-mezzogiorno-region"
                    disabled={isMezzogiornoDisabledEffective}
                    checked={!isMezzogiornoDisabledEffective && Boolean(input.isMezzogiornoRegion)}
                    onChange={e => !isMezzogiornoDisabledEffective && handleFieldChange('isMezzogiornoRegion', e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 w-full">
                    <div>
                      <span className="text-slate-800 text-xs block font-normal">
                        Impresa con sede operativa nelle Regioni del Sud
                      </span>
                    </div>
                  </div>
                </label>
              </div>

              {/* Impresa in possesso di certificazioni ambientali/di sostenibilità diverse dal percorso di
                  efficientamento energetico, L'impresa è giovanile o femminile, Impresa con export di
                  almeno il 20% - non applicabili alla misura Competitività America Latina */}
              {!isLatamStyleMeasure && (
                <>
              <div className={`p-3 rounded-lg border border-slate-200 transition ${
                isBonusChecksDisabled ? 'opacity-40 bg-slate-50/40 cursor-not-allowed' : 'bg-slate-50/70 hover:bg-slate-50'
              }`}>
                <label className={`flex items-center gap-3 select-none ${isBonusChecksDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    id="chk-environmental-certifications"
                    disabled={isBonusChecksDisabled}
                    checked={!isBonusChecksDisabled && Boolean(input.hasEsgOrCyberCertifications)}
                    onChange={e => !isBonusChecksDisabled && handleFieldChange('hasEsgOrCyberCertifications', e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 w-full">
                    <div>
                      <span className="text-slate-800 text-xs block font-normal">
                        {usesFiereStyleRules
                          ? "Impresa in possesso di certificazioni ambientali/di sostenibilità"
                          : "Impresa in possesso di certificazioni ambientali/di sostenibilità diverse dal percorso di efficientamento energetico"}
                      </span>
                    </div>
                  </div>
                </label>
              </div>

              {/* L'impresa è giovanile o femminile */}
              <div className={`p-3 rounded-lg border border-slate-200 transition ${
                isYouthFemaleDisabledEffective ? 'opacity-40 bg-slate-50/40 cursor-not-allowed' : 'bg-slate-50/70 hover:bg-slate-50'
              }`}>
                <label className={`flex items-center gap-3 select-none ${isYouthFemaleDisabledEffective ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    id="chk-youth-female"
                    disabled={isYouthFemaleDisabledEffective}
                    checked={!isYouthFemaleDisabledEffective && Boolean(input.isYouthOrFemaleEnterprise)}
                    onChange={e => !isYouthFemaleDisabledEffective && handleFieldChange('isYouthOrFemaleEnterprise', e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 w-full">
                    <div>
                      <span className="text-slate-800 text-xs block font-normal">
                        L'impresa è giovanile o femminile
                      </span>
                    </div>
                  </div>
                </label>
              </div>

              {/* Impresa con export di almeno il 20% */}
              <div className={`p-3 rounded-lg border border-slate-200 transition ${
                isExportQuotaDisabledEffective ? 'opacity-40 bg-slate-50/40 cursor-not-allowed' : 'bg-slate-50/70 hover:bg-slate-50'
              }`}>
                <label className={`flex items-center gap-3 select-none ${isExportQuotaDisabledEffective ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    id="chk-export-20-percent"
                    disabled={isExportQuotaDisabledEffective}
                    checked={!isExportQuotaDisabledEffective && Boolean(input.hasIncreasedExportQuota)}
                    onChange={e => !isExportQuotaDisabledEffective && handleFieldChange('hasIncreasedExportQuota', e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 w-full">
                    <div>
                      <span className="text-slate-800 text-xs block font-normal">
                        Impresa con export di almeno il 20%
                      </span>
                    </div>
                  </div>
                </label>
              </div>
                </>
              )}

                </>
              )}

            </div>
          </div>

          {/* FRAME DE MINIMIS DISPONIBILE (DOPO PARAMETRI E LIMITI) */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-3">
            {/* Header Frame */}
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200">
              <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
                <Shield className="w-4 h-4" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <span>Importo De Minimis disponibile</span>
                <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full font-sans">
                  Reg. UE 2023/2831
                </span>
              </h3>
            </div>

            {/* Input con eventuale label sincronizzazione e pulsante azione a destra */}
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 flex-wrap">
                <label 
                  htmlFor="input-de-minimis-available"
                  className="text-xs font-serif font-bold uppercase tracking-wider text-[#12202F] flex items-center gap-1.5"
                >
                  <Coins className="w-4 h-4 text-[#B8862E]" />
                  Importo De Minimis Disponibile (€)
                </label>

                <div className="flex items-center gap-2.5 flex-wrap">
                  {/* Controllo "Aggiorna all'ultimo calcolo De Minimis" se disponibile */}
                  {syncedDeMinimisCapacity !== undefined && (
                    <button
                      type="button"
                      id="btn-update-to-last-deminimis"
                      onClick={() => handleFieldChange('deMinimisAvailable', syncedDeMinimisCapacity)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1F3A5F] hover:text-[#12202F] hover:underline cursor-pointer"
                      title={`Aggiorna alla capienza residua dell'ultimo calcolo De Minimis (${formatEuro(syncedDeMinimisCapacity)})`}
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#1F3A5F]" />
                      <span>Aggiorna all'ultimo calcolo De Minimis</span>
                    </button>
                  )}

                  {/* Controllo "Calcola De Minimis" identico a "Calcola Rating MCC" */}
                  {(onGoToDeMinimisTab || onNavigateToDeMinimis) && (
                    <button
                      type="button"
                      id="btn-calculate-deminimis-header"
                      disabled={!canManageDeMinimis}
                      onClick={() => {
                        if (!canManageDeMinimis) return;
                        if (onNavigateToDeMinimis && matchedPortfolioCompany) {
                          onNavigateToDeMinimis(matchedPortfolioCompany, 'calculate');
                        } else if (onGoToDeMinimisTab) {
                          onGoToDeMinimisTab();
                        }
                      }}
                      className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                        !canManageDeMinimis
                          ? 'opacity-50 cursor-not-allowed text-slate-400 no-underline'
                          : 'text-[#3C6E47] hover:text-[#2F5637] hover:underline cursor-pointer'
                      }`}
                      title={
                        !canManageDeMinimis
                          ? undefined
                          : 'Calcola il De Minimis con interrogazione del Registro Nazionale Aiuti (RNA)'
                      }
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>Calcola De Minimis</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono font-bold text-sm z-10">
                    €
                  </span>
                  <FormattedNumberInput
                    id="input-de-minimis-available"
                    value={input.deMinimisAvailable !== undefined ? input.deMinimisAvailable : (effectiveDeMinimisValue !== undefined ? effectiveDeMinimisValue : undefined)}
                    onChange={val => handleFieldChange('deMinimisAvailable', val !== undefined ? val : (input.deMinimisAvailable === undefined ? undefined : 0))}
                    placeholder={effectiveDeMinimisValue !== undefined ? formatIntegerItalian(effectiveDeMinimisValue) : 'Inserisci l\'importo'}
                    className="w-full pl-8 pr-4 py-2.5 rounded-lg bg-white border border-[#D6DCD4] focus:border-[#1F3A5F] focus:ring-2 focus:ring-[#1F3A5F]/20 text-sm font-mono font-bold text-[#12202F] outline-none transition shadow-2xs"
                  />
                </div>

                {syncedDeMinimisCapacity !== undefined && input.deMinimisAvailable !== syncedDeMinimisCapacity && (
                  <button
                    type="button"
                    id="btn-update-to-last-deminimis-pill"
                    onClick={() => handleFieldChange('deMinimisAvailable', syncedDeMinimisCapacity)}
                    className="px-3 py-2.5 text-xs font-semibold text-[#1F3A5F] bg-[#F0F2EF] hover:bg-[#D6DCD4]/60 border border-[#D6DCD4] rounded-lg transition shrink-0 cursor-pointer flex items-center gap-1.5"
                    title="Ripristina capienza dell'ultimo calcolo De Minimis"
                  >
                    <RefreshCw className="w-3 h-3 text-[#1F3A5F]" />
                    <span>Aggiorna all'ultimo calcolo De Minimis ({formatEuro(syncedDeMinimisCapacity)})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Pulsante "Mostra Simulazioni" per rivelare le sezioni successive (non mostra più Nascondi Simulazioni) */}
            {(!showSimulations || !canShowSimulations) && (
              <div className="pt-3 border-t border-[#D6DCD4] flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-slate-600">
                  {!canShowSimulations ? (
                    <span className="text-amber-800 font-medium flex items-center gap-1.5">
                      <Info className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        Per abilitare le simulazioni, valorizza i campi <strong>"Fatturato Medio Ultimi 2 Esercizi (€)"</strong> e <strong>"Importo De Minimis Disponibile (€)"</strong>.
                      </span>
                    </span>
                  ) : (
                    "Clicca su \"Mostra Simulazioni\" per visualizzare gli Scenari Ottimali e lo Scenario Simulato."
                  )}
                </div>

                <button
                  type="button"
                  id="btn-toggle-simest-simulations"
                  disabled={!canShowSimulations}
                  onClick={() => {
                    try {
                      if (canShowSimulations) {
                        setShowSimulations(true);
                      }
                    } catch (simErr) {
                      console.error('Error showing SIMEST simulations:', simErr);
                      refundPendingSimestOp('Ripristino crediti: errore imprevisto nella visualizzazione degli scenari SIMEST');
                    }
                  }}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-xs transition ${
                    canShowSimulations
                      ? 'bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#223E28] text-white cursor-pointer'
                      : 'bg-[#F0F2EF] text-slate-400 cursor-not-allowed border border-[#D6DCD4]'
                  }`}
                  title={!canShowSimulations ? "Compila il Fatturato Medio e l'Importo De Minimis Disponibile per abilitare le simulazioni" : undefined}
                >
                  <TrendingUp className={`w-4 h-4 ${canShowSimulations ? 'text-[#DEBA78]' : 'text-slate-400'}`} />
                  <span>Mostra Simulazioni</span>
                  <ChevronDown className={`w-4 h-4 ${canShowSimulations ? 'text-[#DEBA78]' : 'text-slate-400'}`} />
                </button>
              </div>
            )}
          </div>

          {/* Frame Scenari Ottimali e Scenario Simulato - Visibili al click su Mostra Simulazioni quando abilitato */}
          {showSimulations && canShowSimulations && (
            <>
              {/* Frame Scenari Ottimali */}
              <OptimalScenariosFrame
                measure={currentMeasure}
                input={effectiveInput}
                result={result}
                currentEntity={currentEntity}
                officialReferenceRate={simestRateInfo.referenceRate || 3.71}
                pdfBranding={pdfBranding}
                onApplyScenario={(
                  scenario: SimestScenarioResult, 
                  ratePercent: number, 
                  tierPercentage?: 10 | 50 | 80,
                  mccCategory?: 'class_1_2' | 'class_3_4_5' | 'class_superior'
                ) => {
                  const transitionRule = getSimestTransitionPercentageRule(input, currentMeasure);
                  const totalInv = scenario.investmentAmount;
                  // La maggior parte delle misure con importo unico ("usesFiereStyleRules") non
                  // prevede la ripartizione transizione digitale/ecologica vs altri investimenti:
                  // l'intero importo va nell'unico campo "Importo Investimento" (otherInvestments),
                  // altrimenti lo Scenario Simulato mostrerebbe solo la quota "altri" invece del
                  // totale applicato. Temporary Manager & Export Specialist fa eccezione: pur
                  // condividendo il resto della struttura, prevede comunque la ripartizione di
                  // default 60% Spese Contratto TM / 40% Altre Spese Progetto.
                  const usesSingleInvestmentField = usesFiereStyleRules && !isTemporaryManagerMeasure;
                  const digitalEco = usesSingleInvestmentField ? 0 : Math.round(totalInv * transitionRule.fraction);
                  const other = usesSingleInvestmentField ? totalInv : Math.max(0, totalInv - digitalEco);
                  // Competitività America Latina: se la condizione di ammissibilità "Piano di
                  // Investimenti ≥30%" è selezionata, l'intera quota del 40% ("Altre spese e
                  // investimenti") va di default nel "di cui" Piano di investimenti America Latina
                  // (che ne costituisce così l'intero ammontare); altrimenti resta nel solo box
                  // "Investimenti e sviluppo mercato in America Centrale o meridionale".
                  const latamInvestmentPlanAmount = (isLatamStyleMeasure && input.ca_latam_investment_plan_30)
                    ? other
                    : 0;

                  let updatedMcc = input.mccRatingClass;
                  if (mccCategory === 'class_1_2') {
                    if (!input.mccRatingClass || input.mccRatingClass > 2) updatedMcc = 1;
                  } else if (mccCategory === 'class_3_4_5') {
                    if (!input.mccRatingClass || input.mccRatingClass < 3 || input.mccRatingClass > 5) updatedMcc = 3;
                  } else if (mccCategory === 'class_superior') {
                    if (!input.mccRatingClass || input.mccRatingClass < 6) updatedMcc = 6;
                  }

                  onChangeInput({
                    ...input,
                    deMinimisAvailable: effectiveDeMinimisToUse,
                    requestedAmount: scenario.investmentAmount,
                    subsidizedRate: ratePercent,
                    simulatedRateTier: tierPercentage || 10,
                    simulatedGrantPercentage: scenario.grantPercentage,
                    simulatedGrantAmount: scenario.grantAmount,
                    digitalEcoInvestments: digitalEco,
                    otherInvestments: other,
                    subsidiaryFinancingAmount: 0,
                    ...(isLatamStyleMeasure ? { latamInvestmentPlanAmount } : {}),
                    ...(updatedMcc ? { mccRatingClass: updatedMcc } : {}),
                  });
                }}
              />

              {/* Frame Scenario Simulato */}
              <SimulatedScenarioFrame
                input={effectiveInput}
                measure={currentMeasure}
                result={result}
                currentEntity={currentEntity}
                officialReferenceRate={simestRateInfo.referenceRate || 3.71}
                pdfBranding={pdfBranding}
                onChangeInput={onChangeInput}
                onGoToMccRatingTab={onGoToMccRatingTab}
              />
            </>
          )}
        </>
      )}
        </>
      )}
    </fieldset>
  )}

      {/* Modal Conferma Eliminazione Valutazione SIMEST */}
      {analysisToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">Eliminare la valutazione SIMEST?</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Stai per eliminare definitivamente la valutazione <strong className="text-slate-800">"{analysisToDelete.measureTitle || 'Misura SIMEST'}"</strong> del {analysisToDelete.date}. Questa azione non può essere annullata.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAnalysisToDelete(null)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={confirmDeleteHistoricalAnalysis}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white shadow-2xs transition cursor-pointer"
              >
                Elimina Definitivamente
              </button>
            </div>
          </div>
        </div>
      )}
</div>
  );
};
