import { 
  SimestMeasure, 
  SimestVerificationInput, 
  SimestVerificationResult, 
  AmortizationInstallment 
} from '../types';

export interface MaxFinanziabileInfo {
  maxAmount: number;
  cap: number;
  percent: number;
  isCapped: boolean;
}

// Id delle 3 misure "latam-style": Competitività delle imprese Italiane in America Latina,
// Potenziamento Mercati Africani e Affiancamento strategico per il mercato Indiano. Condividono
// un'identica struttura dedicata (condizioni di accesso, Quadro Informativo & Limiti Operativi,
// Scenario Simulato a 4 voci di investimento), differendo solo per la regione geografica target
// citata nei testi mostrati all'utente (vedi getLatamStyleRegion più sotto).
const LATAM_STYLE_MEASURE_IDS = new Set([
  'competitivita_america_latina',
  'potenziamento_mercati_africani',
  'affiancamento_strategico_india',
]);

export function usesLatamStyleRules(measureId?: string | null): boolean {
  return Boolean(measureId && LATAM_STYLE_MEASURE_IDS.has(measureId));
}

export interface LatamStyleRegion {
  name: string; // nome nudo della regione, per titoli e riepiloghi brevi (es. "di cui Piano [name]:")
  locative: string; // "presente/localizzato ..." (es. "in America Centrale o meridionale" / "nei Paesi Africani" / "in India")
  toward: string; // "Fatturato Export ... " (es. "verso l'America Centrale o meridionale" / "verso i Paesi Africani" / "verso l'India")
  from: string; // "importa ..." (es. "dall'America Centrale o Meridionale" / "dai Paesi Africani" / "dall'India")
  genitive: string; // "mercati ..." (es. "dell'America Latina" / "dei Paesi Africani" / "dell'India")
}

/**
 * Restituisce le forme testuali della regione target per le 3 misure "latam-style", usate ovunque
 * il testo mostrato all'utente citi la regione geografica (condizioni di accesso, voci di
 * investimento dedicate, alert dello Scenario Simulato, PDF).
 */
export function getLatamStyleRegion(measureId?: string | null): LatamStyleRegion {
  if (measureId === 'potenziamento_mercati_africani') {
    return {
      name: 'Paesi Africani',
      locative: 'nei Paesi Africani',
      toward: 'verso i Paesi Africani',
      from: 'dai Paesi Africani',
      genitive: 'dei Paesi Africani',
    };
  }
  if (measureId === 'affiancamento_strategico_india') {
    return {
      name: 'India',
      locative: 'in India',
      toward: "verso l'India",
      from: "dall'India",
      genitive: "dell'India",
    };
  }
  // Default: competitivita_america_latina
  return {
    name: 'America Latina',
    locative: 'in America Centrale o meridionale',
    toward: "verso l'America Centrale o meridionale",
    from: "dall'America Centrale o Meridionale",
    genitive: "dell'America Latina",
  };
}

/**
 * Tetto assoluto in base alla dimensione d'impresa: € 500.000 Micro, € 2.500.000 PMI /
 * Start-up o Impresa Innovativa, € 5.000.000 Grande Impresa.
 */
export function resolveCompanySizeCap(companyType: string, isInnovativeStartup?: boolean): number {
  const isStartup = Boolean(isInnovativeStartup || companyType === 'StartupInnovativa');
  if (companyType === 'GrandeImpresa') {
    return 5000000;
  } else if (isStartup) {
    return 2500000;
  } else if (companyType === 'Micro') {
    return 500000;
  }
  return 2500000; // PMI
}

export function calculateMaxFinanziabile(
  annualRevenueAvg: number,
  companyType: string,
  isInnovativeStartup?: boolean
): MaxFinanziabileInfo {
  const cap = resolveCompanySizeCap(companyType, isInnovativeStartup);

  if (!annualRevenueAvg || annualRevenueAvg <= 0) {
    return { maxAmount: 0, cap, percent: 35, isCapped: false };
  }

  const raw35 = annualRevenueAvg * 0.35;
  const isCapped = raw35 >= cap;
  const maxAmount = Math.min(raw35, cap);
  return { maxAmount, cap, percent: 35, isCapped };
}

/**
 * Calcola la durata del finanziamento e gli anni di preammortamento
 * applicando l'estensione a 8 anni per le casistiche speciali (Energy, USA, AI)
 */
export function getSimestLoanDuration(
  input: SimestVerificationInput,
  measure?: SimestMeasure
): { durationYears: number; preAmortizationYears: number; is8Years: boolean } {
  // Misure "latam-style": durata sempre 6 anni, nessuna estensione.
  if (usesLatamStyleRules(measure?.id)) {
    const preAmortizationYears = input.preAmortizationYears || (measure?.preAmortizationMonths ? measure.preAmortizationMonths / 12 : 2);
    return { durationYears: 6, preAmortizationYears, is8Years: false };
  }

  const isEnergyIntensiveActive = Boolean(input.ca_energy_intensive_or_efficiency);
  const isEnergyActive = Boolean(input.ca_energy_international_competitiveness);
  const isUsaActive = Boolean(
    input.ca_usa_interests && (
      input.ca_usa_direct_export_import ||
      input.ca_usa_stable_presence ||
      input.ca_usa_investments_intent_30
    )
  );
  const isAiCommitmentActive = Boolean(input.ca_ai_100_percent_commitment);
  // Inserimento Mercati Esteri: durata 6 anni, estesa a 8 anni se "Impresa con interessi negli
  // Stati Uniti" (check geografico condiviso con Fiere/E-Commerce) è attivo.
  const isInserimentoMercatiUsaActive = measure?.id === 'inserimento_mercati' && Boolean(input.ca_fiere_usa_interests);

  const is8Years = Boolean(
    isEnergyIntensiveActive ||
    isEnergyActive ||
    isUsaActive ||
    isAiCommitmentActive ||
    isInserimentoMercatiUsaActive
  );

  const defaultDuration = is8Years ? 8 : (measure?.maxDurationMonths ? measure.maxDurationMonths / 12 : 6);
  let durationYears = defaultDuration;
  if (input.durationYears && input.durationYears !== 6 && input.durationYears !== 8) {
    durationYears = input.durationYears;
  } else if (is8Years) {
    durationYears = 8;
  } else if (input.durationYears) {
    durationYears = input.durationYears;
  } else {
    durationYears = defaultDuration;
  }

  const preAmortizationYears = input.preAmortizationYears || (measure?.preAmortizationMonths ? measure.preAmortizationMonths / 12 : 2);

  return { durationYears, preAmortizationYears, is8Years };
}

export function calculateSimestEligibility(
  measure?: SimestMeasure | null,
  input?: SimestVerificationInput
): SimestVerificationResult {
  if (!input) {
    return {
      isEligible: false,
      eligibilityNotes: [],
      blockers: ['Nessun dato inserito.'],
      warnings: [],
      eligibleProjectAmount: 0,
      maxGrantPercentage: 0,
      grantPercentage: 0,
      grantAmount: 0,
      subsidizedLoanAmount: 0,
      requiredGuaranteePercent: 0,
      simestRate: 0,
      marketRate: 0,
      totalInterestSavings: 0,
      grantEsl: 0,
      loanEsl: 0,
      totalSimestEsl: 0,
      amortizationSchedule: [],
    };
  }
  const blockers: string[] = [];
  const warnings: string[] = [];
  const eligibilityNotes: string[] = [];

  // Le misure Fiere ed Eventi Internazionali, E-Commerce per i Mercati Esteri, Inserimento
  // Mercati Esteri, Certificazioni e Consulenze Internazionali e Temporary Manager & Export
  // Specialist (parametri di misura identici a Certificazioni, salvo maxAmount € 150.000 e
  // maxGrantCeiling € 60.000, entrambi letti da measure.*) sostituiscono interamente le regole
  // generiche di condizione di accesso, capienza fatturato, % Fondo Perduto ed esenzione garanzie
  // con le proprie regole dedicate (vedi rami "usesFiereStyleRules" più sotto, con capienza
  // fatturato e cap assoluto letti da measure.maxRevenuePercent/measure.maxAmount così da restare
  // corretti per ciascuna misura pur condividendo la stessa struttura). Fiere ammette inoltre un
  // solo bilancio depositato (vedi "isFiereMeasure" da solo, usato unicamente per quella
  // specificità).
  const isFiereMeasure = measure?.id === 'fiere_eventi_internazionali';
  const isEcommerceMeasure = measure?.id === 'ecommerce';
  const isInserimentoMercatiMeasure = measure?.id === 'inserimento_mercati';
  const isCertificazioniConsulenzeMeasure = measure?.id === 'certificazioni_consulenze';
  const isTemporaryManagerMeasure = measure?.id === 'temporary_manager';
  const usesFiereStyleRules = isFiereMeasure || isEcommerceMeasure || isInserimentoMercatiMeasure || isCertificazioniConsulenzeMeasure || isTemporaryManagerMeasure;
  // Misure "latam-style" (Competitività America Latina, Potenziamento Mercati Africani,
  // Affiancamento strategico India): struttura generica (non fiere-style), ma con condizioni di
  // accesso interamente dedicate (vedi "hasLatamAccessCondition" più sotto) al posto delle
  // condizioni generiche CA4/CA5/CA6 ed Opzioni Speciali (Energia/Balcani/USA/Meteo/AI); il testo
  // mostrato varia solo per la regione target (vedi "latamRegion").
  const isLatamStyleMeasure = usesLatamStyleRules(measure?.id);
  const latamRegion = getLatamStyleRegion(measure?.id);

  // 0. Verifica Parametri di Ammissibilità Generali (Obbligatori)
  if (!input.ca1_legalActiveDurc) {
    blockers.push('Mancano i requisiti generali: sede legale/operativa in Italia, iscrizione Registro Imprese, assenza procedure fallimentari, DURC regolare o assenza morosità SIMEST.');
  } else {
    eligibilityNotes.push('Requisiti generali e DURC regolare verificati.');
  }

  if (!input.ca2_financialStatements2Years) {
    blockers.push('L\'azienda non ha depositato almeno 2 bilanci riferiti a 2 esercizi completi.');
  } else {
    eligibilityNotes.push('Deposito di almeno 2 bilanci completi verificato.');
  }

  if (!input.ca3_catastrophePolicy) {
    blockers.push('Mancata stipula della Polizza Catastrofale obbligatoria.');
  } else {
    eligibilityNotes.push('Obbligo stipula Polizza Catastrofale assolto.');
  }

  if (!input.ca_mcc_scoring_lte_9) {
    blockers.push('L\'azienda rientra in una classe di scoring MCC superiore a 9 (non ammissibile).');
  } else {
    eligibilityNotes.push('Verificato: classe di scoring MCC non superiore a 9.');
  }

  // Parametri di ammissibilità specifici di Inserimento Mercati Esteri: il progetto deve avere ad
  // oggetto prevalentemente beni/servizi italiani (prodotti in Italia o a marchio italiano
  // registrato/in fase di registrazione) e non può consistere in mero trading commerciale.
  if (isInserimentoMercatiMeasure) {
    if (!input.ca_inserimento_mercati_italian_goods) {
      blockers.push('Il progetto non ha ad oggetto prevalentemente beni e/o servizi dell\'Impresa prodotti in Italia o distribuiti con marchio italiano registrato o in fase di registrazione.');
    } else {
      eligibilityNotes.push('Verificato: progetto avente ad oggetto prevalentemente beni/servizi italiani o a marchio italiano.');
    }
    if (!input.ca_inserimento_mercati_no_pure_trading) {
      blockers.push('Il progetto riguarda operazioni di mero trading commerciale non ammesse dalla misura.');
    } else {
      eligibilityNotes.push('Verificato: il progetto non riguarda operazioni di mero trading commerciale.');
    }
  }

  // Condizioni di Accesso Export/Filiera/Energia (Almeno una richiesta tra CA4, CA5, CA6 o Misure Energia)
  const isLargeEnterprise = input.companyType === 'GrandeImpresa';

  const isEfficiencyConditionEligible = Boolean(
    input.ca_energy_csea_list ||
    input.ca_energy_iso_certified ||
    input.ca_energy_certification_valid ||
    input.ca_energy_diagnosis_commitment
  );
  const isEfficiencyConditionActive = Boolean(
    input.ca_energy_intensive_or_efficiency && isEfficiencyConditionEligible
  );

  const isEnergyCompetitivenessDisabled = isLargeEnterprise && isEfficiencyConditionActive;

  const isEnergyConditionEligible = !isEnergyCompetitivenessDisabled && Boolean(
    input.ca_energy_cost_increase_10 || input.ca_energy_revenue_decrease_10
  );
  const isEnergyConditionActive = !isEnergyCompetitivenessDisabled && Boolean(
    input.ca_energy_international_competitiveness && isEnergyConditionEligible
  );

  const isOtherConditionsDisabled = isEfficiencyConditionActive || isEnergyConditionActive;

  const isUsaConditionEligible = Boolean(
    input.ca_usa_direct_export_import ||
    input.ca_usa_stable_presence ||
    input.ca_usa_investments_intent_30
  );
  const isUsaConditionActive = !isOtherConditionsDisabled && Boolean(
    input.ca_usa_interests && isUsaConditionEligible
  );

  const isWeatherConditionEligible = Boolean(
    input.ca_weather_may_2023_er_marche_toscana ||
    input.ca_weather_nov_2023_toscana ||
    input.ca_weather_jan_2026_calabria_sardegna_sicilia
  );
  const isWeatherConditionActive = !isOtherConditionsDisabled && Boolean(
    input.ca_weather_events && isWeatherConditionEligible
  );

  // "Fatturato ≥10% verso aziende che rispettano le condizioni di cui al punto precedente"
  // (ca_latam_supply_chain_10_percent) è una terza condizione alternativa a sé stante (analoga a
  // come CA6 è alternativa a CA4/CA5 pur richiamandone testualmente la condizione di export), NON
  // una sotto-condizione del gruppo "Fatturato Export ≥5%".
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

  const hasExportAccessCondition = isLatamStyleMeasure
    ? hasLatamAccessCondition
    : Boolean(
        input.ca4_export10Percent ||
        input.ca5_export3PercentEnergyAi ||
        input.ca6_supplyChainExport10Percent ||
        (!isOtherConditionsDisabled && input.ca_ai_100_percent_commitment) ||
        isEnergyConditionActive ||
        isEfficiencyConditionActive ||
        isUsaConditionActive ||
        isWeatherConditionActive
      );

  if (!hasExportAccessCondition && !usesFiereStyleRules) {
    blockers.push(
      isLatamStyleMeasure
        ? `Nessuna delle condizioni di accesso previste (Piano di Investimenti ≥30% ${latamRegion.locative}, oppure Fatturato Export ≥5% unitamente ad almeno una condizione di presenza/export/import verso l'area, oppure Fatturato ≥10% verso aziende che rispettano tali condizioni) risulta soddisfatta.`
        : 'Nessuna delle condizioni di accesso previste (Fatturato Export ≥10%, oppure ≥3% con qualifica energivora/AI, fornitura di filiera ≥10%, impegno 100% AI, Misura/Qualifica Energetica, Interessi negli Stati Uniti, o Territori colpiti da Eccezionali Eventi Meteorologici) risulta soddisfatta.'
    );
  } else if (hasExportAccessCondition && isLatamStyleMeasure) {
    const satisfiedConditions: string[] = [];
    if (input.ca_latam_investment_plan_30) satisfiedConditions.push(`Piano di Investimenti ≥ 30% da rendicontare ${latamRegion.locative}`);
    if (isLatamExportConditionActive) {
      const subNotes: string[] = [];
      if (input.ca_latam_stable_presence) subNotes.push(`Stabile presenza ${latamRegion.locative}`);
      if (input.ca_latam_export_2_percent) subNotes.push('Fatturato Export ≥ 2% verso l\'area');
      if (input.ca_latam_import_2_percent) subNotes.push('Fatturato Import ≥ 2% dall\'area');
      satisfiedConditions.push(`Fatturato Export ≥ 5% (${subNotes.join('; ')})`);
    }
    if (input.ca_latam_supply_chain_10_percent) satisfiedConditions.push(`Fatturato ≥ 10% verso aziende che importano ${latamRegion.from}`);
    eligibilityNotes.push(`Condizione di accesso verificata: ${satisfiedConditions.join(', ')}.`);
  } else if (hasExportAccessCondition) {
    const satisfiedConditions: string[] = [];
    if (input.ca4_export10Percent) satisfiedConditions.push('Fatturato Export ≥ 10%');
    if (input.ca5_export3PercentEnergyAi) satisfiedConditions.push('Fatturato Export ≥ 3% ed Impresa Energivora / Efficientamento o 100% risorse a progetti AI');
    if (input.ca6_supplyChainExport10Percent) satisfiedConditions.push('Fatturato ≥ 10% verso imprese esportatrici');
    if (input.ca_ai_100_percent_commitment) satisfiedConditions.push('Impegno a destinare il 100% delle risorse a spese per l\'Intelligenza Artificiale');
    if (isEnergyConditionActive) {
      const subNotes: string[] = [];
      if (input.ca_energy_cost_increase_10) subNotes.push('Incremento costi medi unitari energetici ≥ 10%');
      if (input.ca_energy_revenue_decrease_10) subNotes.push('Riduzione del fatturato ≥ 10%');
      satisfiedConditions.push(`Misura “Energia per la Competitività Internazionale” (${subNotes.join('; ')})`);
    }
    if (isEfficiencyConditionActive) {
      const subNotes: string[] = [];
      if (input.ca_energy_csea_list) subNotes.push('Elenco CSEA');
      if (input.ca_energy_iso_certified) subNotes.push('Certificazione ISO');
      if (input.ca_energy_certification_valid) subNotes.push('Certificazione Energetica valida');
      if (input.ca_energy_diagnosis_commitment) subNotes.push('Impegno Diagnosi Energetica');
      satisfiedConditions.push(`Impresa Energivora / Efficientamento energetico (${subNotes.join('; ')})`);
    }
    if (isUsaConditionActive) {
      const subNotes: string[] = [];
      if (input.ca_usa_direct_export_import) subNotes.push('Export/Import USA');
      if (input.ca_usa_stable_presence) subNotes.push('Stabile presenza USA');
      if (input.ca_usa_investments_intent_30) subNotes.push('Investimenti USA (≥ 30%)');
      satisfiedConditions.push(`Impresa con interessi negli Stati Uniti (${subNotes.join('; ')})`);
    }
    if (isWeatherConditionActive) {
      const subNotes: string[] = [];
      if (input.ca_weather_may_2023_er_marche_toscana) subNotes.push('Evento Maggio 2023 (ER/Marche/Toscana)');
      if (input.ca_weather_nov_2023_toscana) subNotes.push('Evento Novembre 2023 (Toscana)');
      if (input.ca_weather_jan_2026_calabria_sardegna_sicilia) subNotes.push('Evento Gennaio 2026 (Calabria/Sardegna/Sicilia)');
      satisfiedConditions.push(`Territori colpiti da Eccezionale Evento Meteorologico (${subNotes.join('; ')})`);
    }
    eligibilityNotes.push(`Condizione di accesso verificata: ${satisfiedConditions.join(', ')}.`);
  }

  // 1. Verifica dimensione d'impresa e Start-up Innovativa
  if (input.isInnovativeStartup) {
    eligibilityNotes.push('Qualifica Start-up o Impresa Innovativa registrata.');
  }

  if (input.companyType === 'GrandeImpresa' && !measure.targetEnterprises.includes('GrandeImpresa')) {
    warnings.push('La misura selezionata è prioritariamente destinata a Micro e PMI. Verificare le condizioni di accesso per Grandi Imprese previste dalla circolare SIMEST.');
  }

  // 2. Verifica condizioni di accesso export
  if (hasExportAccessCondition) {
    eligibilityNotes.push('Condizione di accesso export/filiera soddisfatta.');
  } else {
    eligibilityNotes.push('Verificare la selezione di almeno una condizione di accesso export/filiera (CA4, CA5 o CA6).');
  }

  // 3. Verifica capienza fatturato medio: Fiere ed Eventi Internazionali ed E-Commerce per i
  // Mercati Esteri applicano un tetto dedicato (misura.maxRevenuePercent del fatturato, tetto
  // assoluto misura.maxAmount, o 150.000€ con un solo bilancio depositato per Fiere). Inserimento
  // Mercati Esteri usa invece il 35% del fatturato medio con tetto per dimensione d'impresa
  // (€ 500.000 Micro / € 2.500.000 PMI / € 5.000.000 Grande Impresa), come Transizione Digitale o
  // Ecologica, anziché il tetto fisso di misura.maxAmount.
  const maxFinInfo = usesFiereStyleRules
    ? (() => {
        const revenuePct = measure.maxRevenuePercent || 20;
        const cap = (isFiereMeasure && input.hasSingleYearBalance)
          ? 150000
          : isInserimentoMercatiMeasure
          ? resolveCompanySizeCap(input.companyType, input.isInnovativeStartup)
          : (measure.maxAmount || 500000);
        const rawAmount = (input.annualRevenueAvg || 0) * (revenuePct / 100);
        const isCapped = rawAmount > cap;
        return { maxAmount: Math.min(rawAmount, cap), cap, percent: revenuePct, isCapped };
      })()
    : calculateMaxFinanziabile(
        input.annualRevenueAvg,
        input.companyType,
        input.isInnovativeStartup
      );
  const theoreticalMax = maxFinInfo.maxAmount;
  const maxCap = maxFinInfo.cap;

  // 3b. E-Commerce per i Mercati Esteri, Inserimento Mercati Esteri e Certificazioni e Consulenze
  // Internazionali e Temporary Manager & Export Specialist prevedono un limite minimo di spesa
  // pari a misura.minAmount (€ 10.000 per tutte): la soglia di fatturato medio corrispondente
  // (misura.minAmount / misura.maxRevenuePercent%) è calcolata per tutte e usata per vincolare il
  // box "Fatturato Medio" (vedi SimestModule.tsx, min sul campo). Per E-Commerce, Certificazioni e
  // Consulenze e Temporary Manager (tutte al 20% del fatturato, soglia € 50.000) diventa anche un
  // vero requisito di ammissibilità con check manuale dedicato (ca_ecommerce_min_revenue_threshold,
  // riusato): per Inserimento Mercati Esteri, con il 35% del fatturato ammesso, la soglia
  // (€ 28.571) è troppo esigua per giustificare un check di ammissibilità a sé, ma resta comunque
  // un vincolo minimo sensato sul campo fatturato.
  const hasMinInvestmentCheck = isEcommerceMeasure || isCertificazioniConsulenzeMeasure || isTemporaryManagerMeasure;
  const hasMinInvestmentThreshold = hasMinInvestmentCheck || isInserimentoMercatiMeasure;
  const minRevenueThreshold = (hasMinInvestmentThreshold && measure.minAmount && measure.maxRevenuePercent)
    ? Math.ceil(measure.minAmount / (measure.maxRevenuePercent / 100))
    : 0;
  if (hasMinInvestmentCheck && minRevenueThreshold > 0 && !input.ca_ecommerce_min_revenue_threshold) {
    blockers.push(
      `Il fatturato medio degli ultimi 2 esercizi non raggiunge la soglia minima di € ${minRevenueThreshold.toLocaleString('it-IT')} richiesta per l'importo minimo di spesa della misura (€ ${measure.minAmount!.toLocaleString('it-IT')}).`
    );
  } else if (hasMinInvestmentCheck && minRevenueThreshold > 0) {
    eligibilityNotes.push(`Requisito fatturato medio minimo (€ ${minRevenueThreshold.toLocaleString('it-IT')}) verificato.`);
  }

  // Se non è stato ancora simulato/richiesto alcun importo, l'importo del progetto resta 0
  // (non il teorico massimo finanziabile): altrimenti l'intero scenario simulato (fondo perduto,
  // finanziamento agevolato, ESL, confronto plafond De Minimis) mostrerebbe valori calcolati su
  // un importo mai scelto dall'utente, invece di restare vuoto finché non viene valorizzato.
  let eligibleProjectAmount = (input.requestedAmount && input.requestedAmount > 0)
    ? Math.min(input.requestedAmount, theoreticalMax > 0 ? theoreticalMax : maxCap)
    : 0;

  if (input.requestedAmount && theoreticalMax > 0 && input.requestedAmount > theoreticalMax) {
    if (input.requestedAmount > maxCap) {
      warnings.push(
        `L'importo richiesto (€ ${input.requestedAmount.toLocaleString('it-IT')}) supera il massimale della dimensione aziendale (€ ${maxCap.toLocaleString('it-IT')}). Ricalcolato su € ${theoreticalMax.toLocaleString('it-IT')}.`
      );
    } else {
      warnings.push(
        `L'importo richiesto (€ ${input.requestedAmount.toLocaleString('it-IT')}) supera il 35% del fatturato medio aziendale (€ ${(input.annualRevenueAvg * 0.35).toLocaleString('it-IT')}). Importo ammissibile ridotto a € ${theoreticalMax.toLocaleString('it-IT')}.`
      );
    }
  }

  // 4. Calcolo percentuale Fondo Perduto
  let calculatedGrantPercent = 0;
  const bonusReasons: string[] = [];

  const isAiCommitmentActive = !isOtherConditionsDisabled && Boolean(input.ca_ai_100_percent_commitment);
  const isBonusDisabled = isEfficiencyConditionActive ||
    isEnergyConditionActive ||
    isUsaConditionActive ||
    isWeatherConditionActive ||
    isAiCommitmentActive;

  const isAnyOtherCheckActive = Boolean(
    isUsaConditionActive ||
    isWeatherConditionActive ||
    isAiCommitmentActive ||
    (!isBonusDisabled && (
      input.isMezzogiornoRegion ||
      input.isYouthOrFemaleEnterprise ||
      input.hasEsgOrCyberCertifications ||
      input.hasIncreasedExportQuota
    )) ||
    Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa')
  );

  if (usesFiereStyleRules) {
    // Regole dedicate Fiere ed Eventi Internazionali / E-Commerce per i Mercati Esteri:
    // - 20% se (Africa o LatAm o India) E (Regioni Sud o Start-Up/Impresa Innovativa)
    // - altrimenti 10% se almeno una tra: Start-Up, EXPO 2027 Belgrado (solo Fiere ed Eventi
    //   Internazionali), Stati Uniti, Africa, LatAm, India, Regioni Sud, Certificazioni
    //   ambientali/sostenibilità, Giovanile/Femminile, Export ≥ 20% è vera
    // - altrimenti 0%
    // "Regioni Sud", "Giovanile/Femminile" ed "Export ≥ 20%" non contano se risultano disattivate
    // (Grande Impresa, con "Regioni Sud" ammessa solo se è attiva una condizione geografica).
    const fiereGeoActive = Boolean(
      input.ca_fiere_africa_interests || input.ca_fiere_latam_interests || input.ca_fiere_india_interests
    );
    const fiereGrandeImpresa = input.companyType === 'GrandeImpresa';
    const fiereMezzogiornoEffective = (fiereGrandeImpresa && !fiereGeoActive) ? false : Boolean(input.isMezzogiornoRegion);
    const fiereYouthFemaleEffective = fiereGrandeImpresa ? false : Boolean(input.isYouthOrFemaleEnterprise);
    const fiereExportQuotaEffective = fiereGrandeImpresa ? false : Boolean(input.hasIncreasedExportQuota);
    const fiereStartupActive = Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa');
    // EXPO 2027 Belgrado (ex "Balcani Occidentali"): solo per Fiere ed Eventi Internazionali, non
    // per le altre misure "fiere-style" (E-Commerce/Inserimento Mercati/Certificazioni e
    // Consulenze/Temporary Manager), da cui il check è stato rimosso del tutto.
    const fiereBalkansActive = isFiereMeasure && Boolean(input.ca_fiere_expo_belgrado_2027);
    const fiereUsaActive = Boolean(input.ca_fiere_usa_interests);
    const fiereCertificationsActive = Boolean(input.hasEsgOrCyberCertifications);

    const fiereBonus20Active = Boolean(fiereMezzogiornoEffective || fiereStartupActive);
    const fiereAnyCheckActive = Boolean(
      fiereStartupActive ||
      fiereBalkansActive ||
      fiereUsaActive ||
      fiereGeoActive ||
      fiereMezzogiornoEffective ||
      fiereCertificationsActive ||
      fiereYouthFemaleEffective ||
      fiereExportQuotaEffective
    );

    if (fiereGeoActive && fiereBonus20Active) {
      calculatedGrantPercent = 0.20;
      bonusReasons.push(`Aliquota Fondo Perduto ${measure?.title || 'misura'} - condizione geografica e premialità (20%)`);
    } else if (fiereAnyCheckActive) {
      calculatedGrantPercent = 0.10;
      bonusReasons.push(`Aliquota Fondo Perduto ${measure?.title || 'misura'} (10%)`);
    } else {
      calculatedGrantPercent = 0;
    }
  } else if (isLatamStyleMeasure) {
    // Regola dedicata alle misure "latam-style": 20% se Start-Up o Impresa Innovativa oppure
    // Impresa con sede operativa nelle Regioni del Sud, altrimenti 10%.
    const latamBonus20Active = Boolean(
      input.isInnovativeStartup || input.companyType === 'StartupInnovativa' || input.isMezzogiornoRegion
    );
    if (latamBonus20Active) {
      calculatedGrantPercent = 0.20;
      bonusReasons.push(`Aliquota Fondo Perduto ${measure?.title || 'misura'} - Start-Up/Impresa Innovativa o Regioni del Sud (20%)`);
    } else {
      calculatedGrantPercent = 0.10;
      bonusReasons.push(`Aliquota Fondo Perduto ${measure?.title || 'misura'} (10%)`);
    }
  } else if (isEnergyConditionActive && !isLargeEnterprise) {
    calculatedGrantPercent = 0.30;
    bonusReasons.push('Aliquota Fondo Perduto Misura Energia Competitività (30%)');
  } else if ((isEnergyConditionActive && isLargeEnterprise) || isEfficiencyConditionActive) {
    calculatedGrantPercent = 0.20;
    if (isEnergyConditionActive) {
      bonusReasons.push('Aliquota Fondo Perduto Misura Energia Competitività per Grande Impresa (20%)');
    } else {
      bonusReasons.push('Aliquota Fondo Perduto Impresa Energivora / Efficientamento (20%)');
    }
  } else if (isAnyOtherCheckActive) {
    calculatedGrantPercent = 0.10;
    if (isUsaConditionActive) {
      bonusReasons.push('Aliquota Fondo Perduto Misura Stati Uniti (10%)');
    } else if (isWeatherConditionActive) {
      bonusReasons.push('Aliquota Fondo Perduto Eventi Meteorologici Eccezionali (10%)');
    } else if (isAiCommitmentActive) {
      bonusReasons.push('Aliquota Fondo Perduto Spese 100% Intelligenza Artificiale (10%)');
    } else if (!isBonusDisabled && input.isMezzogiornoRegion) {
      bonusReasons.push('Premialità Sede Operativa Mezzogiorno (10%)');
    } else if (!isBonusDisabled && input.isYouthOrFemaleEnterprise) {
      bonusReasons.push('Premialità Impresa Femminile/Giovanile (10%)');
    } else if (!isBonusDisabled && input.hasEsgOrCyberCertifications) {
      bonusReasons.push('Premialità Certificazioni Ambientali/Sostenibilità (10%)');
    } else if (!isBonusDisabled && input.hasIncreasedExportQuota) {
      bonusReasons.push('Premialità Export ≥ 20% (10%)');
    } else if (input.isInnovativeStartup || input.companyType === 'StartupInnovativa') {
      bonusReasons.push('Premialità Start-up / Impresa Innovativa (10%)');
    } else {
      bonusReasons.push('Premialità Fondo Perduto SIMEST (10%)');
    }
  } else {
    calculatedGrantPercent = 0;
  }

  // Cap alla % massima della misura
  const maxNormativeGrantPercent = Math.min(measure?.maxGrantPercentage ?? 0.40, calculatedGrantPercent);

  // Percentuale applicata (può essere personalizzata tramite simulatedGrantPercentage tra 0 e max)
  const appliedGrantPercent = (typeof input.simulatedGrantPercentage === 'number')
    ? Math.min(maxNormativeGrantPercent, Math.max(0, input.simulatedGrantPercentage / 100))
    : maxNormativeGrantPercent;

  // Calcolo importo fondo perduto con eventuale tetto massimo e cofinanziamento
  let maxCofinancingCeiling = 0;
  if (maxNormativeGrantPercent > 0.10) {
    maxCofinancingCeiling = 200000;
  } else if (maxNormativeGrantPercent === 0.10) {
    maxCofinancingCeiling = 100000;
  } else {
    maxCofinancingCeiling = 0;
  }

  const effectiveGrantCeiling = maxCofinancingCeiling;

  let grantAmount = (typeof input.simulatedGrantAmount === 'number' && input.simulatedGrantAmount >= 0)
    ? Math.min(input.simulatedGrantAmount, eligibleProjectAmount * maxNormativeGrantPercent)
    : eligibleProjectAmount * appliedGrantPercent;

  if (effectiveGrantCeiling < Infinity && grantAmount > effectiveGrantCeiling) {
    warnings.push(
      `La quota a fondo perduto è stata limitata al massimale di cofinanziamento previsto (€ ${effectiveGrantCeiling.toLocaleString('it-IT')}).`
    );
    grantAmount = effectiveGrantCeiling;
  }

  // Quota a finanziamento agevolato
  const subsidizedLoanAmount = Math.max(0, eligibleProjectAmount - grantAmount);

  // 5. Garanzie richieste in base alla classe di Scoring MCC
  // Esenzione totale se Impresa Energivora / Efficientamento, o (solo Fiere ed Eventi
  // Internazionali) EXPO 2027 Belgrado / interessi LatAm / interessi Africa.
  let requiredGuaranteePercent = 0;
  const isFiereGuaranteeExempt = usesFiereStyleRules && Boolean(
    input.mccRatingClass === 1 || input.mccRatingClass === 2 ||
    (isFiereMeasure && input.ca_fiere_expo_belgrado_2027) || input.ca_fiere_latam_interests || input.ca_fiere_africa_interests
  );
  if (isFiereGuaranteeExempt) {
    requiredGuaranteePercent = 0;
    eligibilityNotes.push(`Esenzione totale garanzie applicata (${measure?.title || 'misura'} - condizione speciale).`);
  } else if (usesFiereStyleRules) {
    // Per queste misure, al di fuori della condizione di esenzione, la garanzia richiesta segue
    // comunque la classe di scoring MCC (nessun'altra condizione generica come Energia/Balcani si applica).
    if (input.mccRatingClass === 3 || input.mccRatingClass === 4 || input.mccRatingClass === 5) {
      requiredGuaranteePercent = 10;
    } else if (input.mccRatingClass === 6 || input.mccRatingClass === 7) {
      requiredGuaranteePercent = 20;
    } else if (input.mccRatingClass === 8) {
      requiredGuaranteePercent = 30;
    } else if (input.mccRatingClass === 9) {
      requiredGuaranteePercent = 40;
    } else {
      requiredGuaranteePercent = 0;
    }
  } else if (isLatamStyleMeasure) {
    // Regola dedicata Competitività delle imprese Italiane in America Latina: esenzione totale
    // garanzie solo se Start-Up o Impresa Innovativa, altrimenti garanzia secondo classe MCC.
    const latamGuaranteeExempt = Boolean(input.isInnovativeStartup || input.companyType === 'StartupInnovativa');
    if (latamGuaranteeExempt) {
      requiredGuaranteePercent = 0;
      eligibilityNotes.push('Esenzione totale garanzie applicata (Start-Up o Impresa Innovativa).');
    } else if (input.mccRatingClass === 1 || input.mccRatingClass === 2) {
      requiredGuaranteePercent = 0;
    } else if (input.mccRatingClass === 3 || input.mccRatingClass === 4 || input.mccRatingClass === 5) {
      requiredGuaranteePercent = 10;
    } else if (input.mccRatingClass === 6 || input.mccRatingClass === 7) {
      requiredGuaranteePercent = 20;
    } else if (input.mccRatingClass === 8) {
      requiredGuaranteePercent = 30;
    } else if (input.mccRatingClass === 9) {
      requiredGuaranteePercent = 40;
    } else {
      requiredGuaranteePercent = 0;
    }
  } else if (isEfficiencyConditionActive) {
    requiredGuaranteePercent = 0;
    eligibilityNotes.push('Esenzione totale garanzie applicata (Impresa Energivora / Efficientamento Energetico).');
  } else if (input.mccRatingClass === 1 || input.mccRatingClass === 2) {
    requiredGuaranteePercent = 0;
  } else if (input.mccRatingClass === 3 || input.mccRatingClass === 4 || input.mccRatingClass === 5) {
    requiredGuaranteePercent = 10;
  } else if (input.mccRatingClass === 6 || input.mccRatingClass === 7) {
    requiredGuaranteePercent = 20;
  } else if (input.mccRatingClass === 8) {
    requiredGuaranteePercent = 30;
  } else if (input.mccRatingClass === 9) {
    requiredGuaranteePercent = 40;
  } else {
    // Scoring MCC non disponibile / non selezionato
    requiredGuaranteePercent = 0;
  }

  // 6. Piano di Ammortamento e Risparmio Interessi
  const { durationYears, preAmortizationYears } = getSimestLoanDuration(input, measure);

  // Tasso di riferimento UE e calcolo del tasso agevolato SIMEST secondo scaglione
  const officialRef = (input.marketBenchmarkRate && input.marketBenchmarkRate > 0) ? input.marketBenchmarkRate : 3.71;
  const tierPercentage = input.simulatedRateTier || 10;
  const subsidizedRatePercent = (typeof input.subsidizedRate === 'number' && input.subsidizedRate > 0 && input.subsidizedRate !== 0.05)
    ? input.subsidizedRate
    : Math.round(((officialRef * tierPercentage) / 100) * 1000) / 1000;

  // Spread applicabile in base allo scoring MCC (0% per 1-2, +1.20% per 3-5, +3.00% per 6-9)
  let mccSpread = 0.00;
  if (input.mccRatingClass === 1 || input.mccRatingClass === 2) {
    mccSpread = 0.00;
  } else if (input.mccRatingClass && input.mccRatingClass >= 3 && input.mccRatingClass <= 5) {
    mccSpread = 1.20;
  } else if (input.mccRatingClass && input.mccRatingClass >= 6 && input.mccRatingClass <= 9) {
    mccSpread = 3.00;
  }

  const effectiveMarketRatePercent = Math.round((officialRef + mccSpread) * 1000) / 1000;
  const simestRate = subsidizedRatePercent / 100;
  const marketRate = effectiveMarketRatePercent / 100;

  const amortizationSchedule = generateAmortizationSchedule(
    subsidizedLoanAmount,
    durationYears,
    preAmortizationYears,
    simestRate,
    marketRate
  );

  const totalInterestSavings = amortizationSchedule.reduce((sum, item) => sum + item.interestSavings, 0);

  // 7. Calcolo ESL SIMEST (Equivalente Sovvenzione Lordo)
  // Il Fondo Perduto è ESL al 100%
  const grantEsl = grantAmount;
  // L'ESL del Finanziamento è calcolato con la formula ufficiale del foglio Excel SIMEST
  const loanEsl = calculateSimestLoanEsl(
    subsidizedLoanAmount,
    durationYears,
    preAmortizationYears,
    subsidizedRatePercent,
    effectiveMarketRatePercent,
    isInserimentoMercatiMeasure
  );

  const totalSimestEsl = Math.round((grantEsl + loanEsl) * 100) / 100;

  const isEligible = blockers.length === 0;

  return {
    isEligible,
    eligibilityNotes,
    blockers,
    warnings,
    eligibleProjectAmount,
    maxGrantPercentage: maxNormativeGrantPercent * 100,
    grantPercentage: appliedGrantPercent * 100,
    grantAmount,
    subsidizedLoanAmount,
    maxFinanziabileAmount: maxFinInfo.maxAmount,
    maxFinanziabileIsCapped: maxFinInfo.isCapped,
    maxFinanziabilePercent: maxFinInfo.percent,
    minRevenueThreshold,
    requiredGuaranteePercent,
    simestRate: subsidizedRatePercent,
    marketRate: effectiveMarketRatePercent,
    totalInterestSavings,
    grantEsl,
    loanEsl,
    totalSimestEsl,
    amortizationSchedule,
  };
}

function generateAmortizationSchedule(
  principal: number,
  durationYears: number,
  preAmortizationYears: number,
  simestRate: number,
  marketRate: number
): AmortizationInstallment[] {
  const schedule: AmortizationInstallment[] = [];
  if (principal <= 0) return schedule;

  const numSemesters = Math.round(durationYears * 2);
  const preSemesters = Math.round(preAmortizationYears * 2);
  const amortSemesters = Math.max(1, numSemesters - preSemesters);
  let remainingCapital = principal;
  const semestralPrincipalQuota = principal / amortSemesters;

  for (let s = 1; s <= numSemesters; s++) {
    const isPreAmortization = s <= preSemesters;
    const startCapital = remainingCapital;
    const year = Math.ceil(s / 2);
    
    let capitalQuota = 0;
    if (!isPreAmortization) {
      capitalQuota = semestralPrincipalQuota;
      remainingCapital = Math.max(0, remainingCapital - capitalQuota);
    }

    const interestQuotaSubsidized = startCapital * (simestRate / 2);
    const interestQuotaMarket = startCapital * (marketRate / 2);
    const interestSavings = interestQuotaMarket - interestQuotaSubsidized;
    const totalInstallment = capitalQuota + interestQuotaSubsidized;

    schedule.push({
      periodNumber: s,
      year: year,
      isPreAmortization,
      remainingCapitalStart: Math.round(startCapital * 100) / 100,
      capitalQuota: Math.round(capitalQuota * 100) / 100,
      interestQuotaSubsidized: Math.round(interestQuotaSubsidized * 100) / 100,
      interestQuotaMarket: Math.round(interestQuotaMarket * 100) / 100,
      interestSavings: Math.round(interestSavings * 100) / 100,
      totalInstallment: Math.round(totalInstallment * 100) / 100,
      remainingCapitalEnd: Math.round(remainingCapital * 100) / 100,
    });
  }

  return schedule;
}

/**
 * Helper to compute the interest installment (IPMT) for French amortization schedule (constant annuity)
 * replicating Excel's -INTERESSI(rate, per, nper, pv)
 */
export function calculateExcelIpmt(rate: number, per: number, nper: number, pv: number): number {
  if (rate <= 0 || nper <= 0 || pv <= 0 || per <= 0) return 0;
  const pmt = pv * (rate / (1 - Math.pow(1 + rate, -nper)));
  let balance = pv;
  for (let k = 1; k < per; k++) {
    const interest = balance * rate;
    const principal = pmt - interest;
    balance -= principal;
  }
  return balance * rate;
}

/**
 * Calculates official SIMEST Loan ESL replicating the exact Excel workbook formula:
 * ESL = ( SOMMA(N19:N_end) ) * ((1 + D11)^(-1))
 * where:
 * - N_i = M_i / ((1 + D11)^(i / 2))
 * - M_i = J_i - H_i (Delta interessi teorico - agevolato)
 * - J_i = SE(rataNum == 0; pv * (D11/2); -INTERESSI(D11/2; rataNum; amortPeriods; pv))
 * - H_i = SE(rataNum == 0; pv * (D10/2); -INTERESSI(D10/2; rataNum; amortPeriods; pv))
 */
export function calculateSimestLoanEsl(
  principal: number,
  durationYears: number,
  preAmortizationYears: number,
  subsidizedRatePercent: number,
  referenceRatePercent: number,
  // Inserimento Mercati Esteri (codice "IM" nel tool ufficiale SIMEST): il foglio di calcolo
  // esclude dalla somma il delta interessi attualizzato dei periodi (semestri) 3 e 4, unica
  // eccezione fra tutte le misure ("Altri" nel tool): SOMMA(N19:N34)-SOMMA(N21:N22) anziché
  // semplicemente SOMMA(N19:N34).
  excludePeriods3And4: boolean = false
): number {
  if (principal <= 0 || durationYears <= 0) return 0;
  const D10 = subsidizedRatePercent / 100;
  const D11 = referenceRatePercent / 100;
  if (D11 <= D10) return 0;

  const totalPeriods = Math.round(durationYears * 2);
  const prePeriods = Math.round(preAmortizationYears * 2);
  const amortPeriods = Math.max(1, totalPeriods - prePeriods);

  let sumDiscountedDelta = 0;
  let excludedSum = 0;

  for (let period = 1; period <= totalPeriods; period++) {
    const isPre = period <= prePeriods;
    const rataNum = isPre ? 0 : period - prePeriods;

    let interestSub = 0;
    if (rataNum === 0) {
      interestSub = principal * (D10 / 2);
    } else {
      interestSub = calculateExcelIpmt(D10 / 2, rataNum, amortPeriods, principal);
    }

    let interestRef = 0;
    if (rataNum === 0) {
      interestRef = principal * (D11 / 2);
    } else {
      interestRef = calculateExcelIpmt(D11 / 2, rataNum, amortPeriods, principal);
    }

    const deltaInterests = interestRef - interestSub;
    const discountedDelta = deltaInterests / Math.pow(1 + D11, period / 2);
    sumDiscountedDelta += discountedDelta;
    if (excludePeriods3And4 && (period === 3 || period === 4)) {
      excludedSum += discountedDelta;
    }
  }

  // Formula ufficiale: SOMMA(N19:N34) * ((1 + D11)^(-1)), con l'eccezione Inserimento Mercati
  // Esteri che sottrae i periodi 3 e 4 (SOMMA(N19:N34)-SOMMA(N21:N22)) prima dell'attualizzazione finale.
  const finalEsl = (sumDiscountedDelta - excludedSum) * Math.pow(1 + D11, -1);
  return Math.round(finalEsl * 100) / 100;
}

/**
 * Calcola la quota % minima richiesta per la prima categoria di investimento dello Scenario
 * Simulato: per Transizione Digitale ed Ecologica dipende dalle condizioni di accesso attive; per
 * Temporary Manager & Export Specialist è una quota fissa del 60% (spese per il contratto del
 * Temporary Manager), indipendente da qualunque condizione.
 */
export function getSimestTransitionPercentageRule(
  input: SimestVerificationInput,
  measure?: SimestMeasure | null
): {
  percent: number;
  fraction: number;
  label: string;
  note: string | null;
} {
  if (measure?.id === 'temporary_manager' || usesLatamStyleRules(measure?.id)) {
    return { percent: 60, fraction: 0.60, label: '60%', note: null };
  }

  const isAiCommitmentActive = Boolean(input.ca_ai_100_percent_commitment);
  const isEnergyActive = Boolean(input.ca_energy_international_competitiveness);
  const isEnergyIntensiveActive = Boolean(input.ca_energy_intensive_or_efficiency);
  const isWeatherActive = Boolean(input.ca_weather_events);
  const isUsaActive = Boolean(input.ca_usa_interests);

  if (isAiCommitmentActive) {
    return { percent: 100, fraction: 1.0, label: '100%', note: 'Solo spese per AI' };
  } else if (isEnergyIntensiveActive || isEnergyActive || isWeatherActive) {
    return { percent: 10, fraction: 0.10, label: '10%', note: null };
  } else if (isUsaActive) {
    return { percent: 20, fraction: 0.20, label: '20%', note: null };
  } else {
    return { percent: 50, fraction: 0.50, label: '50%', note: null };
  }
}

/**
 * Calcola il limite massimo per finanziamento a società controllate
 */
export function getSimestSubsidiariesLimitRule(input: SimestVerificationInput, measure?: SimestMeasure): {
  limit: number;
  label: string;
  note: string | null;
} {
  // Misure "latam-style": limite sempre € 600.000.
  if (usesLatamStyleRules(measure?.id)) {
    return { limit: 600000, label: '€ 600.000', note: null };
  }

  const isEnergyActive = Boolean(input.ca_energy_international_competitiveness);
  const isEnergyIntensiveActive = Boolean(input.ca_energy_intensive_or_efficiency);
  const isUsaActive = Boolean(input.ca_usa_interests);

  if (isEnergyActive || isEnergyIntensiveActive) {
    return { limit: 1500000, label: '€ 1.500.000', note: null };
  } else if (isUsaActive) {
    return { limit: 1000000, label: '€ 1.000.000', note: 'solo per controllate USA' };
  } else {
    return { limit: 600000, label: '€ 600.000', note: null };
  }
}

/**
 * Genera un input SIMEST vuoto predefinito per form puliti
 */
export function createEmptySimestInput(): SimestVerificationInput {
  return {
    measureId: '',
    requestedAmount: 0,
    companyType: 'PMI',
    annualRevenueAvg: 0,
    exportRevenuePercent: 0,
    financialStatementsCount: 0,
    mccRatingClass: 0,
    ca1_legalActiveDurc: false,
    ca2_financialStatements2Years: false,
    ca3_catastrophePolicy: false,
    ca_mcc_scoring_lte_9: false,
    ca4_export10Percent: false,
    ca5_export3PercentEnergyAi: false,
    ca6_supplyChainExport10Percent: false,
    isMezzogiornoRegion: false,
    isYouthOrFemaleEnterprise: false,
    hasEsgOrCyberCertifications: false,
    hasIncreasedExportQuota: false,
    subsidizedRate: 0.371,
    marketBenchmarkRate: 3.71,
    durationYears: 6,
    preAmortizationYears: 2,
  };
}


