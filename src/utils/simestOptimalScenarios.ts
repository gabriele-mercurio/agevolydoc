import { 
  SimestMeasure, 
  SimestVerificationInput, 
  SimestVerificationResult,
  SimestScenarioResult,
  SimestOptimalRateTier,
  SimestOptimalMccGroup
} from '../types';
import { calculateMaxFinanziabile, calculateSimestLoanEsl, getSimestLoanDuration, usesLatamStyleRules } from './simestCalculations';

/**
 * Calculates the unit loan ESL factor (ESL generated per 1 euro of subsidized loan)
 * using the official SIMEST Excel formula:
 * ESL = ( SOMMA(N19:N_end) ) * ((1 + D11)^(-1))
 */
export function calculateUnitLoanEsl(
  durationYears: number,
  preAmortizationYears: number,
  subsidizedRatePercent: number,
  referenceRatePercent: number,
  // Inserimento Mercati Esteri: vedi calculateSimestLoanEsl, esclude i periodi (semestri) 3 e 4
  // dalla somma del delta interessi attualizzato.
  excludePeriods3And4: boolean = false
): number {
  if (referenceRatePercent <= subsidizedRatePercent || durationYears <= 0) {
    return 0;
  }
  const referencePrincipal = 100000;
  const eslAmount = calculateSimestLoanEsl(
    referencePrincipal,
    durationYears,
    preAmortizationYears,
    subsidizedRatePercent,
    referenceRatePercent,
    excludePeriods3And4
  );
  return eslAmount / referencePrincipal;
}

/**
 * Core Scenario Calculator for a specific subsidized rate and reference market rate
 */
function computeScenariosForRatePair(
  maxInvestmentCap: number,
  deMinimisAvailable: number,
  nominalGrantPercent: number,
  grantCeiling: number,
  unitEsl: number,
  minInvestmentAmount: number = 0
): { maxGrantScenario: SimestScenarioResult; maxInvestmentScenario: SimestScenarioResult } {
  // -------------------------------------------------------------
  // SCENARIO A: MASSIMIZZA IL FONDO PERDUTO
  // -------------------------------------------------------------
  let maxGrantScenario: SimestScenarioResult;

  if (nominalGrantPercent <= 0) {
    // No grant eligibility: Pure subsidized loan
    const loanAmount = Math.min(
      maxInvestmentCap,
      unitEsl > 0 ? Math.floor(deMinimisAvailable / unitEsl) : maxInvestmentCap
    );
    const loanEsl = Math.round(loanAmount * unitEsl * 100) / 100;
    const deMinimisAbsorbed = loanEsl;

    maxGrantScenario = {
      investmentAmount: loanAmount,
      grantAmount: 0,
      grantPercentage: 0,
      loanAmount: loanAmount,
      loanEsl: loanEsl,
      deMinimisAbsorbed: deMinimisAbsorbed,
      deMinimisAvailable: deMinimisAvailable,
      deMinimisUsagePercent: deMinimisAvailable > 0 ? (deMinimisAbsorbed / deMinimisAvailable) * 100 : 0,
      isCappedByDeMinimis: unitEsl > 0 && (deMinimisAvailable / unitEsl) < maxInvestmentCap,
      isCappedByRevenue: loanAmount >= maxInvestmentCap,
      isBelowMinInvestment: minInvestmentAmount > 0 && loanAmount < minInvestmentAmount,
    };
  } else {
    // -------------------------------------------------------------
    // SCENARIO A: MASSIMIZZA IL FONDO PERDUTO
    // Obiettivo: ottenere il massimo fondo perduto ottenibile (fino a grantCeiling)
    // -------------------------------------------------------------
    // 1. Target di investimento per ottenere il 100% del fondo perduto spettante
    const targetProjectForMaxGrant = nominalGrantPercent > 0 && grantCeiling < Infinity
      ? grantCeiling / nominalGrantPercent
      : maxInvestmentCap;

    // 2. L'investimento ideale per massimizzare il fondo perduto è limitato al cap di fatturato
    const idealProjectAmount = Math.min(targetProjectForMaxGrant, maxInvestmentCap);

    // 3. Calcolo del fondo perduto e finanziamento su tale importo
    let grantAmount = Math.min(
      idealProjectAmount * nominalGrantPercent,
      grantCeiling,
      deMinimisAvailable
    );
    let loanAmount = Math.max(0, idealProjectAmount - grantAmount);
    let loanEsl = Math.round(loanAmount * unitEsl * 100) / 100;
    let totalDeMinimisNeeded = grantAmount + loanEsl;

    let projectAmount = idealProjectAmount;

    // 4. Se il De Minimis non fosse sufficiente per l'investimento target, si scala in proporzione alla capienza De Minimis
    if (totalDeMinimisNeeded > deMinimisAvailable) {
      if (deMinimisAvailable <= 0) {
        projectAmount = 0;
        grantAmount = 0;
        loanAmount = 0;
        loanEsl = 0;
        totalDeMinimisNeeded = 0;
      } else {
        const deMinimisPerEuroProject = nominalGrantPercent + (1 - nominalGrantPercent) * unitEsl;
        projectAmount = deMinimisPerEuroProject > 0 
          ? Math.min(maxInvestmentCap, deMinimisAvailable / deMinimisPerEuroProject)
          : maxInvestmentCap;
        
        grantAmount = Math.min(projectAmount * nominalGrantPercent, grantCeiling, deMinimisAvailable);
        loanAmount = Math.max(0, projectAmount - grantAmount);
        loanEsl = Math.round(loanAmount * unitEsl * 100) / 100;
        totalDeMinimisNeeded = grantAmount + loanEsl;
      }
    }

    grantAmount = Math.round(grantAmount * 100) / 100;
    loanAmount = Math.round(loanAmount * 100) / 100;
    loanEsl = Math.round(loanAmount * unitEsl * 100) / 100;
    const deMinimisAbsorbed = Math.round((grantAmount + loanEsl) * 100) / 100;
    // Arrotonda al valore piu' vicino (non tronca per difetto): con Math.floor, un normalissimo
    // errore di virgola mobile nei calcoli intermedi (es. 0.0999999999 invece di 0.1 esatto) fa
    // apparire "9,99%" al posto di "10%", anche quando il valore vero e' esattamente un numero
    // tondo - lo stesso bug non si presenta nello scenario "Massimizza Investimento" qui sotto,
    // che gia' usa Math.round correttamente.
    const effectiveGrantPercent = projectAmount > 0
      ? Math.round((grantAmount / projectAmount) * 10000) / 100
      : 0;

    maxGrantScenario = {
      investmentAmount: Math.round(projectAmount * 100) / 100,
      grantAmount,
      grantPercentage: effectiveGrantPercent,
      loanAmount,
      loanEsl,
      deMinimisAbsorbed,
      deMinimisAvailable,
      deMinimisUsagePercent: deMinimisAvailable > 0 ? Math.min(100, (deMinimisAbsorbed / deMinimisAvailable) * 100) : 0,
      isCappedByDeMinimis: projectAmount < idealProjectAmount || totalDeMinimisNeeded >= deMinimisAvailable,
      isCappedByRevenue: projectAmount >= maxInvestmentCap,
      isBelowMinInvestment: minInvestmentAmount > 0 && projectAmount < minInvestmentAmount,
    };
  }

  // -------------------------------------------------------------
  // SCENARIO B: MASSIMIZZA L'INVESTIMENTO
  // -------------------------------------------------------------
  let maxInvestmentScenario: SimestScenarioResult;

  if (nominalGrantPercent <= 0) {
    // Same as pure loan
    const loanAmount = Math.min(
      maxInvestmentCap,
      unitEsl > 0 ? Math.floor(deMinimisAvailable / unitEsl) : maxInvestmentCap
    );
    const loanEsl = Math.round(loanAmount * unitEsl * 100) / 100;
    const deMinimisAbsorbed = loanEsl;

    maxInvestmentScenario = {
      investmentAmount: loanAmount,
      grantAmount: 0,
      grantPercentage: 0,
      loanAmount: loanAmount,
      loanEsl: loanEsl,
      deMinimisAbsorbed: deMinimisAbsorbed,
      deMinimisAvailable: deMinimisAvailable,
      deMinimisUsagePercent: deMinimisAvailable > 0 ? (deMinimisAbsorbed / deMinimisAvailable) * 100 : 0,
      isCappedByDeMinimis: unitEsl > 0 && (deMinimisAvailable / unitEsl) < maxInvestmentCap,
      isCappedByRevenue: loanAmount >= maxInvestmentCap,
      isBelowMinInvestment: minInvestmentAmount > 0 && loanAmount < minInvestmentAmount,
    };
  } else {
    // Check if with nominal grant we can already reach maxInvestmentCap within deMinimisAvailable
    const maxGrantAtCap = Math.min(maxInvestmentCap * nominalGrantPercent, grantCeiling, deMinimisAvailable);
    const minLoanAtCap = Math.max(0, maxInvestmentCap - maxGrantAtCap);
    const deMinimisNeededForMaxCap = maxGrantAtCap + minLoanAtCap * unitEsl;

    if (deMinimisNeededForMaxCap <= deMinimisAvailable) {
      // Can reach full cap with nominal grant!
      const grantAmount = maxGrantAtCap;
      const loanAmount = minLoanAtCap;
      const loanEsl = Math.round(loanAmount * unitEsl * 100) / 100;
      const deMinimisAbsorbed = Math.round((grantAmount + loanEsl) * 100) / 100;
      const effectiveGrantPercent = maxInvestmentCap > 0 
        ? Math.round((grantAmount / maxInvestmentCap) * 10000) / 100 
        : 0;

      maxInvestmentScenario = {
        investmentAmount: maxInvestmentCap,
        grantAmount: Math.round(grantAmount * 100) / 100,
        grantPercentage: effectiveGrantPercent,
        loanAmount: Math.round(loanAmount * 100) / 100,
        loanEsl,
        deMinimisAbsorbed,
        deMinimisAvailable,
        deMinimisUsagePercent: deMinimisAvailable > 0 ? Math.min(100, (deMinimisAbsorbed / deMinimisAvailable) * 100) : 0,
        isCappedByDeMinimis: false,
        isCappedByRevenue: true,
        isBelowMinInvestment: minInvestmentAmount > 0 && maxInvestmentCap < minInvestmentAmount,
      };
    } else {
      let optimalGrant = 0;
      let optimalInvestment = 0;
      let optimalLoan = 0;

      if (unitEsl < 1 && deMinimisAvailable >= maxInvestmentCap * unitEsl) {
        // We can achieve the FULL maxInvestmentCap by adjusting Grant!
        optimalInvestment = maxInvestmentCap;
        const rawG = (deMinimisAvailable - maxInvestmentCap * unitEsl) / (1 - unitEsl);
        optimalGrant = Math.max(0, Math.min(rawG, maxInvestmentCap * nominalGrantPercent, grantCeiling));
        optimalLoan = optimalInvestment - optimalGrant;
      } else {
        // Even with 0% grant, we cannot reach maxInvestmentCap, so max investment is capped by De Minimis on Loan
        optimalInvestment = unitEsl > 0 ? Math.floor(deMinimisAvailable / unitEsl) : maxInvestmentCap;
        optimalInvestment = Math.min(optimalInvestment, maxInvestmentCap);
        optimalGrant = 0;
        optimalLoan = optimalInvestment;
      }

      const loanEsl = Math.round(optimalLoan * unitEsl * 100) / 100;
      const grantRounded = Math.round(optimalGrant * 100) / 100;
      const deMinimisAbsorbed = Math.round((grantRounded + loanEsl) * 100) / 100;
      const effectiveGrantPercent = optimalInvestment > 0
        ? Math.round((grantRounded / optimalInvestment) * 10000) / 100
        : 0;

      maxInvestmentScenario = {
        investmentAmount: Math.round(optimalInvestment * 100) / 100,
        grantAmount: grantRounded,
        grantPercentage: effectiveGrantPercent,
        loanAmount: Math.round(optimalLoan * 100) / 100,
        loanEsl,
        deMinimisAbsorbed,
        deMinimisAvailable,
        deMinimisUsagePercent: deMinimisAvailable > 0 ? Math.min(100, (deMinimisAbsorbed / deMinimisAvailable) * 100) : 0,
        isCappedByDeMinimis: optimalInvestment < maxInvestmentCap || deMinimisAbsorbed >= deMinimisAvailable,
        isCappedByRevenue: optimalInvestment >= maxInvestmentCap,
        isBelowMinInvestment: minInvestmentAmount > 0 && optimalInvestment < minInvestmentAmount,
      };
    }
  }

  return { maxGrantScenario, maxInvestmentScenario };
}

/**
 * Calculates optimal scenarios for each rate tier (10%, 50%, 80%)
 */
export function calculateOptimalScenariosForTiers(
  measure: SimestMeasure,
  input: SimestVerificationInput,
  result: SimestVerificationResult,
  officialReferenceRate: number = 3.71
): SimestOptimalRateTier[] {
  // 1. Available De Minimis Capacity
  const deMinimisAvailable = input.deMinimisAvailable !== undefined && input.deMinimisAvailable >= 0
    ? input.deMinimisAvailable
    : 300000;

  // 2. Company & Measure Max Investment Cap:
  // - Fiere ed Eventi Internazionali, E-Commerce per i Mercati Esteri e Inserimento Mercati Esteri
  //   usano direttamente l'Importo massimo finanziabile del Quadro Informativo (misura.maxRevenuePercent
  //   del fatturato, tetto misura.maxAmount, o 150k con un solo bilancio depositato per Fiere).
  // - Transizione Digitale o Ecologica e Competitività delle imprese Italiane in America Latina
  //   (stessa struttura) usano il minore tra il 35% del fatturato medio e il tetto per dimensione
  //   d'impresa (500k Micro / 2.500.000 PMI / 5.000.000 Grande Impresa), senza l'ulteriore tetto
  //   fisso di misura (che per queste misure varrebbe solo per le PMI e penalizzerebbe le Grandi
  //   Imprese, il cui tetto reale è 5.000.000).
  // - Le altre misure mantengono il tetto fisso di misura (measure.maxAmount) come vincolo
  //   aggiuntivo, effettivamente più basso del tetto per dimensione d'impresa.
  const isFiereMeasureScenario = measure?.id === 'fiere_eventi_internazionali';
  const isEcommerceMeasureScenario = measure?.id === 'ecommerce';
  const isInserimentoMercatiMeasureScenario = measure?.id === 'inserimento_mercati';
  const isCertificazioniConsulenzeMeasureScenario = measure?.id === 'certificazioni_consulenze';
  const isTemporaryManagerMeasureScenario = measure?.id === 'temporary_manager';
  const isTransizioneDigitaleScenario = measure?.id === 'transizione_digitale_ecologica';
  const isCompetitivitaAmericaLatinaScenario = usesLatamStyleRules(measure?.id);
  const hasValidRevenue = Boolean(input.annualRevenueAvg && input.annualRevenueAvg > 0);
  const revenuePercent = measure.maxRevenuePercent || 35;
  const rawRevenueCap = hasValidRevenue ? (input.annualRevenueAvg * revenuePercent) / 100 : 0;

  const maxFinInfo = calculateMaxFinanziabile(
    input.annualRevenueAvg || 0,
    input.companyType,
    input.isInnovativeStartup
  );

  const maxInvestmentCap = (isFiereMeasureScenario || isEcommerceMeasureScenario || isInserimentoMercatiMeasureScenario || isCertificazioniConsulenzeMeasureScenario || isTemporaryManagerMeasureScenario || isTransizioneDigitaleScenario || isCompetitivitaAmericaLatinaScenario)
    ? (result.maxFinanziabileAmount ?? 0)
    : (hasValidRevenue ? Math.min(rawRevenueCap, measure.maxAmount, maxFinInfo.cap) : 0);

  // 3. Max allowable Grant percentage and Cofinancing Ceiling
  const effectiveMaxGrant = result.maxGrantPercentage !== undefined ? result.maxGrantPercentage : (result.grantPercentage || 0);
  const nominalGrantPercent = effectiveMaxGrant / 100;
  let maxCofinancingAmount = 0;
  if (effectiveMaxGrant > 10) {
    maxCofinancingAmount = 200000;
  } else if (effectiveMaxGrant === 10) {
    maxCofinancingAmount = 100000;
  } else {
    maxCofinancingAmount = 0;
  }

  const grantCeiling = maxCofinancingAmount;

  // 4. Loan Duration & Preamortization
  const { durationYears, preAmortizationYears } = getSimestLoanDuration(input, measure);

  // Rate Tier Configurations
  const tiersConfig: Array<{ tierPercentage: 10 | 50 | 80; label: string }> = [
    { tierPercentage: 10, label: '10% del tasso di riferimento' },
    { tierPercentage: 50, label: '50% del tasso di riferimento' },
    { tierPercentage: 80, label: '80% del tasso di riferimento' },
  ];

  return tiersConfig.map(tier => {
    const subsidizedRate = (officialReferenceRate * tier.tierPercentage) / 100;
    const unitEsl = calculateUnitLoanEsl(
      durationYears,
      preAmortizationYears,
      subsidizedRate,
      officialReferenceRate,
      isInserimentoMercatiMeasureScenario
    );

    const { maxGrantScenario, maxInvestmentScenario } = computeScenariosForRatePair(
      maxInvestmentCap,
      deMinimisAvailable,
      nominalGrantPercent,
      grantCeiling,
      unitEsl,
      measure.minAmount || 0
    );

    return {
      tierName: tier.label,
      tierPercentage: tier.tierPercentage,
      subsidizedRate: Math.round(subsidizedRate * 1000) / 1000,
      referenceRate: officialReferenceRate,
      unitEslPercent: Math.round(unitEsl * 10000) / 100,
      maxGrantScenario,
      maxInvestmentScenario,
    };
  });
}

/**
 * Calculates optimal scenarios for the 3 distinct MCC Scoring Groups
 * (Classe 1 - 2, Classe 3 - 4 - 5, Classi superiori)
 * where each group contains the complete set of rate tiers (10%, 50%, 80%).
 */
export function calculateOptimalScenariosForMccGroups(
  measure: SimestMeasure,
  input: SimestVerificationInput,
  result: SimestVerificationResult,
  officialReferenceRate: number = 3.71
): SimestOptimalMccGroup[] {
  // 1. Available De Minimis Capacity
  const deMinimisAvailable = input.deMinimisAvailable !== undefined && input.deMinimisAvailable >= 0
    ? input.deMinimisAvailable
    : 300000;

  // 2. Company & Measure Max Investment Cap:
  // - Fiere ed Eventi Internazionali, E-Commerce per i Mercati Esteri e Inserimento Mercati Esteri
  //   usano direttamente l'Importo massimo finanziabile del Quadro Informativo (misura.maxRevenuePercent
  //   del fatturato, tetto misura.maxAmount, o 150k con un solo bilancio depositato per Fiere).
  // - Transizione Digitale o Ecologica e Competitività delle imprese Italiane in America Latina
  //   (stessa struttura) usano il minore tra il 35% del fatturato medio e il tetto per dimensione
  //   d'impresa (500k Micro / 2.500.000 PMI / 5.000.000 Grande Impresa), senza l'ulteriore tetto
  //   fisso di misura (che per queste misure varrebbe solo per le PMI e penalizzerebbe le Grandi
  //   Imprese, il cui tetto reale è 5.000.000).
  // - Le altre misure mantengono il tetto fisso di misura (measure.maxAmount) come vincolo
  //   aggiuntivo, effettivamente più basso del tetto per dimensione d'impresa.
  const isFiereMeasureGroup = measure?.id === 'fiere_eventi_internazionali';
  const isEcommerceMeasureGroup = measure?.id === 'ecommerce';
  const isInserimentoMercatiMeasureGroup = measure?.id === 'inserimento_mercati';
  const isCertificazioniConsulenzeMeasureGroup = measure?.id === 'certificazioni_consulenze';
  const isTemporaryManagerMeasureGroup = measure?.id === 'temporary_manager';
  const isTransizioneDigitaleGroup = measure?.id === 'transizione_digitale_ecologica';
  const isCompetitivitaAmericaLatinaGroup = usesLatamStyleRules(measure?.id);
  const hasValidRevenue = Boolean(input.annualRevenueAvg && input.annualRevenueAvg > 0);
  const revenuePercent = measure.maxRevenuePercent || 35;
  const rawRevenueCap = hasValidRevenue ? (input.annualRevenueAvg * revenuePercent) / 100 : 0;

  const maxFinInfo = calculateMaxFinanziabile(
    input.annualRevenueAvg || 0,
    input.companyType,
    input.isInnovativeStartup
  );

  const maxInvestmentCap = (isFiereMeasureGroup || isEcommerceMeasureGroup || isInserimentoMercatiMeasureGroup || isCertificazioniConsulenzeMeasureGroup || isTemporaryManagerMeasureGroup || isTransizioneDigitaleGroup || isCompetitivitaAmericaLatinaGroup)
    ? (result.maxFinanziabileAmount ?? 0)
    : (hasValidRevenue ? Math.min(rawRevenueCap, measure.maxAmount, maxFinInfo.cap) : 0);

  // 3. Max allowable Grant percentage and Cofinancing Ceiling
  const effectiveMaxGrantGroup = result.maxGrantPercentage !== undefined ? result.maxGrantPercentage : (result.grantPercentage || 0);
  const nominalGrantPercent = effectiveMaxGrantGroup / 100;
  let maxCofinancingAmount = 0;
  if (effectiveMaxGrantGroup > 10) {
    maxCofinancingAmount = 200000;
  } else if (effectiveMaxGrantGroup === 10) {
    maxCofinancingAmount = 100000;
  } else {
    maxCofinancingAmount = 0;
  }

  const grantCeiling = maxCofinancingAmount;

  // 4. Loan Duration & Preamortization
  const { durationYears, preAmortizationYears } = getSimestLoanDuration(input, measure);

  // Rate Tier Configurations
  const tiersConfig: Array<{ tierPercentage: 10 | 50 | 80; label: string }> = [
    { tierPercentage: 10, label: '10% del tasso di riferimento' },
    { tierPercentage: 50, label: '50% del tasso di riferimento' },
    { tierPercentage: 80, label: '80% del tasso di riferimento' },
  ];

  // MCC Category Configurations according to official SIMEST & EU benchmark rules:
  // - Classe 1 - 2: Rating Eccellente/Buono (Spread 0%) -> Tasso mercato: 3,71% - Garanzie: Esenzione (0%)
  // - Classe 3 - 4 - 5: Classi intermedie (Spread +1,20%) -> Tasso mercato: 4,91% - Garanzie: 10%
  // - Classi superiori (6-9): Rating Debole (Spread +3,00%) -> Tasso mercato: 6,71% - Garanzie: 20% - 40%
  const mccConfigs: Array<{
    mccGroupName: string;
    mccCategory: 'class_1_2' | 'class_3_4_5' | 'class_superior';
    marginPercent: number;
    guaranteeRequiredLabel: string;
    riskDescription: string;
  }> = [
    {
      mccGroupName: 'Classe 1 - 2',
      mccCategory: 'class_1_2',
      marginPercent: 0.00,
      guaranteeRequiredLabel: '0% (Esenzione)',
      riskDescription: 'Rischio basso / Spread 0% (Tasso SIMEST 3,71%) • Esenzione totale garanzie (0%)',
    },
    {
      mccGroupName: 'Classe 3 - 4 - 5',
      mccCategory: 'class_3_4_5',
      marginPercent: 1.20,
      guaranteeRequiredLabel: '10%',
      riskDescription: 'Classi intermedie (Rischio medio) / Spread +1,20% (Tasso 4,91%) • Garanzia richiesta 10%',
    },
    {
      mccGroupName: 'Classi superiori',
      mccCategory: 'class_superior',
      marginPercent: 3.00,
      guaranteeRequiredLabel: '20% - 40%',
      riskDescription: 'Classi superiori (Classi 6 - 9 / Rischio elevato) / Spread +3,00% (Tasso 6,71%) • Garanzia richiesta 20% - 40%',
    },
  ];

  return mccConfigs.map(cfg => {
    const marketReferenceRate = Math.round((officialReferenceRate + cfg.marginPercent) * 10000) / 10000;

    const rateTiers: SimestOptimalRateTier[] = tiersConfig.map(tier => {
      const subsidizedRate = (officialReferenceRate * tier.tierPercentage) / 100;
      const unitEsl = calculateUnitLoanEsl(
        durationYears,
        preAmortizationYears,
        subsidizedRate,
        marketReferenceRate,
        isInserimentoMercatiMeasureGroup
      );

      const { maxGrantScenario, maxInvestmentScenario } = computeScenariosForRatePair(
        maxInvestmentCap,
        deMinimisAvailable,
        nominalGrantPercent,
        grantCeiling,
        unitEsl,
        measure.minAmount || 0
      );

      return {
        tierName: tier.label,
        tierPercentage: tier.tierPercentage,
        subsidizedRate: Math.round(subsidizedRate * 1000) / 1000,
        referenceRate: marketReferenceRate,
        unitEslPercent: Math.round(unitEsl * 10000) / 100,
        maxGrantScenario,
        maxInvestmentScenario,
      };
    });

    return {
      mccGroupName: cfg.mccGroupName,
      mccCategory: cfg.mccCategory,
      marginPercent: cfg.marginPercent,
      marketReferenceRate,
      guaranteeRequiredLabel: cfg.guaranteeRequiredLabel,
      riskDescription: cfg.riskDescription,
      rateTiers,
    };
  });
}
