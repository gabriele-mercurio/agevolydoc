export type DeMinimisRegulationId = 
  | 'reg_2023_2831_generale' 
  | 'reg_1407_2013_generale_old' 
  | 'reg_2023_2832_sieg' 
  | 'reg_1408_2013_agricoltura' 
  | 'reg_717_2014_pesca';

export interface DeMinimisRegulation {
  id: DeMinimisRegulationId;
  name: string;
  shortName: string;
  ceiling: number; // in euro (e.g., 300000)
  periodYears: number; // 3
  periodType: 'rolling_3_years' | 'three_fiscal_years';
  effectiveDate: string;
  description: string;
  legalBasis: string;
  notes: string;
}

export interface EnterpriseEntity {
  id: string;
  companyName: string;
  vatNumber: string; // P.IVA o Codice Fiscale
  // Codice fiscale con cui l'RNA registra gli aiuti, se noto: la P.IVA stessa quando con questa si
  // trovano aiuti, oppure quello diverso confermato dall'utente. Il De Minimis cerca con entrambi.
  fiscalCode?: string;
  relationship: 'richiedente' | 'controllante' | 'controllata' | 'collegata' | 'altra_gruppo';
  ownershipPercentage?: number;
  votingRightsPercentage?: number;
  relationshipReason?: string; // e.g., "Maggioranza dei diritti di voto", "Influenza dominante"
  atecoCode?: string;
  city?: string;
  isMainApplicant?: boolean;
}

export interface DeMinimisAid {
  id: string;
  concessionDate: string; // YYYY-MM-DD
  grantor: string; // Ente concedente (es. SIMEST, Mediocredito Centrale, Invitalia, Regione, Agenzia Entrate)
  measureTitle: string; // Titolo bando/misura (es. "SIMEST Transizione Digitale", "Fondo Garanzia PMI", "Credito Formazione 4.0")
  corCode?: string; // Codice Univoco Rilascio RNA
  rnaCode?: string; // Codice Aiuto RNA / CAR
  cupCode?: string; // Codice Unico Progetto
  nominalAmount: number; // Importo nominale concesso (€)
  eslAmount: number; // Elemento di Aiuto Equivalente - ESL (€)
  beneficiaryEntityId: string; // Riferimento all'impresa dell'Impresa Unica
  regulationId: DeMinimisRegulationId;
  regimeCode?: '13' | '23' | 'other' | string; // Codice regime RNA (rc)
  isDeMinimis?: boolean; // Se identificato formalmente come De Minimis
  isSelected?: boolean; // Checkbox per includere/escludere manualmente dal calcolo del plafond
  notes?: string;
}

export type SimestMeasureId =
  | 'transizione_digitale_ecologica'
  | 'fiere_eventi_internazionali'
  | 'ecommerce'
  | 'inserimento_mercati'
  | 'certificazioni_consulenze'
  | 'temporary_manager'
  | 'competitivita_america_latina'
  | 'potenziamento_mercati_africani'
  | 'affiancamento_strategico_india';

export interface SimestMeasure {
  id: SimestMeasureId;
  title: string;
  subtitle: string;
  maxAmount: number; // Max importo finanziabile (€)
  maxRevenuePercent: number; // Max % sul fatturato medio ultimo biennio (es. 35%)
  minAmount?: number;
  description: string;
  eligibleExpenses: string[];
  maxDurationMonths: number; // e.g. 72 (6 anni)
  preAmortizationMonths: number; // e.g. 24 (2 anni)
  baseGrantPercentage: number; // e.g. 0.10 (10% a fondo perduto base)
  maxGrantPercentage: number; // e.g. 0.40 (40% fondo perduto max con premialità)
  maxGrantCeiling?: number; // e.g. 100000€ max quota a fondo perduto
  exportTurnoverRequiredPercent?: number; // e.g. 10% o 0
  minYearsActivity: number; // bilanci depositati (es. 1 o 2)
  targetEnterprises: ('Micro' | 'PMI' | 'MidCap' | 'GrandeImpresa' | 'StartupInnovativa')[];
}

export interface SimestVerificationInput {
  measureId?: SimestMeasureId | '';
  requestedAmount: number; // Importo richiesto (€)
  companyType: 'Micro' | 'PMI' | 'GrandeImpresa' | 'MidCap' | 'StartupInnovativa';
  isInnovativeStartup?: boolean; // Start-up o Impresa Innovativa
  annualRevenueAvg: number; // Fatturato medio ultimi due bilanci (€)
  exportRevenuePercent: number; // Quota export % del fatturato
  financialStatementsCount: number; // Numero bilanci completi depositati
  mccRatingClass?: number; // Classe di Scoring MCC (0 = non disponibile, 1..9)

  // Dettaglio Fatturato per singolo esercizio (usato dalla misura Fiere ed Eventi Internazionali,
  // che ammette anche un solo bilancio depositato): annualRevenueAvg resta il valore calcolato
  // usato da tutti i calcoli a valle (finanziamento massimo, scenari, ecc.)
  revenueYearT?: number; // Fatturato ultimo esercizio (€)
  revenueYearTMinus1?: number; // Fatturato penultimo esercizio (€)
  hasSingleYearBalance?: boolean; // L'azienda dispone di un solo bilancio riferito ad un esercizio completo

  // Parametri di Ammissibilità Generali (Obbligatori: CA1, CA2, CA3, Scoring MCC <= 9)
  ca1_legalActiveDurc?: boolean; // Sede legale/operativa in Italia, attiva e iscritta RI, no procedure fallimentari, DURC regolare, non morosa SIMEST
  ca2_financialStatements2Years?: boolean; // Depositato almeno 2 bilanci riferiti a 2 esercizi completi
  ca3_catastrophePolicy?: boolean; // Assolto obbligo di stipula Polizza Catastrofale
  ca_mcc_scoring_lte_9?: boolean; // L'azienda non rientra in una classe di scoring MCC superiore a 9
  ca_ecommerce_min_revenue_threshold?: boolean; // E-Commerce per i Mercati Esteri: fatturato medio sufficiente a raggiungere l'importo minimo di spesa della misura (measure.minAmount)

  // Parametri di ammissibilità specifici di Inserimento Mercati Esteri
  ca_inserimento_mercati_italian_goods?: boolean; // Il progetto ha ad oggetto prevalentemente beni e/o servizi dell'Impresa prodotti in Italia o distribuiti con marchio italiano registrato o in fase di registrazione
  ca_inserimento_mercati_no_pure_trading?: boolean; // Il progetto non riguarda operazioni di mero trading commerciale

  // Condizioni di Accesso Export/Filiera (Almeno una richiesta: CA4, CA5, CA6 o Misura Energia)
  ca4_export10Percent?: boolean; // Fatturato export almeno 10%
  ca5_export3PercentEnergyAi?: boolean; // Fatturato export almeno 3% ed energivora/efficientamento o 100% AI
  ca6_supplyChainExport10Percent?: boolean; // Fatturato almeno 10% verso esportatrici (con export >= 3%)
  
  // Opzione 1: Misura “Energia per la Competitività Internazionale”
  ca_energy_international_competitiveness?: boolean; // Impresa rientrante nella Misura “Energia per la Competitività Internazionale”
  ca_energy_cost_increase_10?: boolean; // L'impresa ha subito un incremento dei costi medi unitari energetici pari almeno al 10%
  ca_energy_revenue_decrease_10?: boolean; // L'impresa ha subito una riduzione del fatturato pari almeno al 10%

  // Opzione 2: Impresa Energivora o percorso efficientamento
  ca_energy_intensive_or_efficiency?: boolean; // Impresa Energivora o che ha intrapreso un percorso di efficientamento energetico
  ca_energy_csea_list?: boolean; // Impresa Energivora presente nell'elenco CSEA
  ca_energy_iso_certified?: boolean; // Impresa certificata ISO 50001, ISO 14064-1, ISO 14064-2 o ISO 14068
  ca_energy_certification_valid?: boolean; // Impresa con una Certificazione Energetica in corso di validità
  ca_energy_diagnosis_commitment?: boolean; // Impresa che si impegna a effettuare una Diagnosi Energetica prima della stipula del contratto di finanziamento

  // La condizione "Impresa con interessi nei Balcani Occidentali" (con i 4 sotto-check che la
  // rendevano selezionabile) è stata rimossa dalla circolare Transizione Digitale ed Ecologica e
  // dalle misure E-Commerce/Inserimento Mercati/Certificazioni e Consulenze/Temporary Manager
  // (insieme ai suoi effetti su % Fondo Perduto e garanzie). Per Fiere ed Eventi Internazionali,
  // dove il check resta con i medesimi effetti, è stata sostituita da un check singolo e senza
  // sotto-condizioni — vedi ca_fiere_expo_belgrado_2027 più sotto, vicino agli altri campi
  // specifici di quella misura.

  // Condizioni di accesso specifiche delle misure Competitività delle imprese Italiane in America
  // Latina, Potenziamento Mercati Africani e Affiancamento strategico per il mercato Indiano
  // (sostituiscono interamente CA4/CA5/CA6 e le Opzioni Speciali generiche per queste misure);
  // il nome del campo resta "latam" per tutte e tre le misure, che condividono l'identica
  // struttura (vedi "usesLatamStyleRules" e "getLatamStyleRegion" in simestCalculations.ts)
  // variando solo la regione target nei testi mostrati all'utente.
  ca_latam_investment_plan_30?: boolean; // Piano di Investimenti per almeno il 30% dell'importo ammissibile da rendicontare nella regione target della misura
  ca_latam_export_5_percent?: boolean; // Fatturato export di almeno il 5% con riferimento all'ultimo esercizio (condizione madre, richiede almeno una delle sotto-condizioni)
  ca_latam_stable_presence?: boolean; // Impresa stabilmente presente nella regione target della misura
  ca_latam_export_2_percent?: boolean; // Fatturato export di almeno il 2% verso la regione target della misura
  ca_latam_import_2_percent?: boolean; // Impresa che importa dalla regione target della misura per almeno il 2% del proprio fatturato
  ca_latam_supply_chain_10_percent?: boolean; // Fatturato di almeno il 10% verso aziende che rispettano la condizione di importazione di cui sopra

  // Interessi geografici specifici della misura Fiere ed Eventi Internazionali (partecipazione a
  // un'Iniziativa localizzata nell'area indicata, o in Italia con focus su quell'area)
  ca_fiere_usa_interests?: boolean; // Impresa con interessi negli Stati Uniti
  ca_fiere_africa_interests?: boolean; // Impresa con interessi in Africa
  ca_fiere_latam_interests?: boolean; // Impresa con interessi in America Centrale o meridionale
  ca_fiere_india_interests?: boolean; // Impresa con interessi in India
  ca_fiere_expo_belgrado_2027?: boolean; // Impresa che richiede la partecipazione a EXPO 2027 a Belgrado (ex "Balcani Occidentali", ora senza sotto-condizioni)

  // Opzione 4: Impresa con interessi negli Stati Uniti
  ca_usa_interests?: boolean; // Impresa con interessi negli Stati Uniti
  ca_usa_direct_export_import?: boolean; // Impresa con interesse diretto che esporta e/o importa verso e da gli USA
  ca_usa_stable_presence?: boolean; // Impresa con stabile presenza negli USA
  ca_usa_investments_intent_30?: boolean; // Impresa che intende effettuare investimenti negli USA (almeno il 30% dei costi del progetto)

  // Opzione 5: Impresa localizzata nei territori colpiti da un Eccezionale Evento Meteorologico
  ca_weather_events?: boolean; // Impresa localizzata nei territori colpiti da un Eccezionale Evento Meteorologico
  ca_weather_may_2023_er_marche_toscana?: boolean; // Evento Maggio 2023 in Emilia-Romagna, Marche e Toscana
  ca_weather_nov_2023_toscana?: boolean; // Evento Novembre 2023 in Toscana
  ca_weather_jan_2026_calabria_sardegna_sicilia?: boolean; // Evento Gennaio 2026 in Calabria, Sardegna e Sicilia

  // Intelligenza Artificiale
  ca_ai_100_percent_commitment?: boolean; // Impresa che si impegna a destinare il 100% delle risorse a spese per l'Intelligenza Artificiale
  
  // Premialità Fondo Perduto
  isMezzogiornoRegion: boolean; // Sede operativa in Abruzzo, Basilicata, Calabria, Campania, Molise, Puglia, Sardegna, Sicilia (+10-20% fondo perduto)
  isYouthOrFemaleEnterprise: boolean; // Impresa a prevalente partecipazione femminile/giovanile under 35 (+10%)
  hasEsgOrCyberCertifications: boolean; // Certificazioni ambientali/ESG/cybersecurity (+10%)
  hasIncreasedExportQuota: boolean; // Incremento quota export >20% (+10%)
  
  // Condizioni finanziarie
  subsidizedRate: number; // Tasso agevolato SIMEST (es. 0.05% o 0.50%)
  marketBenchmarkRate: number; // Tasso di mercato di confronto (es. 4.80%)
  durationYears: number; // Durata totale anni (es. 6)
  preAmortizationYears: number; // Anni preammortamento (es. 2)
  deMinimisAvailable?: number; // Importo De Minimis disponibile (€)

  // Scenario simulato (dettaglio investimenti)
  digitalEcoInvestments?: number; // Investimenti transizione digitale ed ecologica (€) (per le misure "latam-style": Investimenti in sostenibilità, innovazione e rafforzamento patrimoniale)
  otherInvestments?: number; // Altri investimenti (€) (per le misure "latam-style": Investimenti e sviluppo mercato nella regione target)
  subsidiaryFinancingAmount?: number; // Finanziamento a controllate (€) (di cui di altri investimenti; per le misure "latam-style": di cui di digitalEcoInvestments)

  // Scenario simulato - sotto-voci "di cui" specifiche delle misure "latam-style" (Competitività
  // America Latina, Potenziamento Mercati Africani, Affiancamento strategico India), nidificate
  // nella categoria "Investimenti e sviluppo mercato" (otherInvestments)
  latamInvestmentPlanAmount?: number; // Piano di investimenti da rendicontare nella regione target della misura (€) - min 30% dell'importo totale, applicabile solo se ca_latam_investment_plan_30 è selezionato
  latamEnvironmentalConsultingAmount?: number; // Consulenze per la conformità alle norme ambientali (€) - max 5% dell'importo totale
  latamApplicationConsultingAmount?: number; // Consulenze e asseverazioni per la presentazione della pratica (€) - max 5% dell'importo totale
  simulatedGrantPercentage?: number; // Percentuale fondo perduto simulata (da 0% al max fondo perduto)
  simulatedGrantAmount?: number; // Importo esatto fondo perduto simulato (€)
  simulatedRateTier?: 10 | 50 | 80; // 10% | 50% | 80% del tasso di riferimento
}

export interface SimestOfficialRateInfo {
  referenceRate: number; // Tasso di riferimento UE ufficiale (es. 3.71%)
  subsidizedRate10: number; // Tasso agevolato al 10% (es. 0.371%)
  subsidizedRate50: number; // Tasso agevolato al 50% (es. 1.855%)
  subsidizedRate80: number; // Tasso agevolato all'80% (es. 2.968%)
  validityPeriod: string; // Periodo di validità (es. 'Validità dal 1/7/2026 al 31/7/2026 - Tasso pari al 10% del tasso di riferimento UE')
  sourceUrl: string; // 'https://www.simest.it/tasso-agevolato-simest/'
  lastUpdated: string; // Data e ora aggiornamento ISO
  isLive: boolean; // Indica se il dato è stato sincronizzato in tempo reale da SIMEST
}

export interface SimestScenarioResult {
  investmentAmount: number; // Importo dell'investimento (€)
  grantAmount: number; // Importo del fondo perduto (€)
  grantPercentage: number; // Percentuale di fondo perduto (%)
  loanAmount: number; // Importo del finanziamento (€)
  loanEsl: number; // ESL del finanziamento (€)
  deMinimisAbsorbed: number; // De Minimis assorbito (€, fondo perduto + loanEsl)
  deMinimisAvailable: number; // Plafond De Minimis disponibile (€)
  deMinimisUsagePercent: number; // % di utilizzo del De Minimis disponibile
  isCappedByDeMinimis: boolean;
  isCappedByRevenue: boolean;
  isBelowMinInvestment: boolean; // true se l'importo ottenibile è inferiore alla spesa minima ammessa dalla misura (measure.minAmount)
}

export interface SimestOptimalRateTier {
  tierName: string; // "10% del tasso di riferimento" | "50% del tasso di riferimento" | "80% del tasso di riferimento"
  tierPercentage: 10 | 50 | 80;
  subsidizedRate: number; // es. 0.371%
  referenceRate: number; // es. 3.71%
  unitEslPercent: number; // ESL generato per 100€ di prestito (es. 11.5%)
  maxGrantScenario: SimestScenarioResult; // Scenario che massimizza il fondo perduto
  maxInvestmentScenario: SimestScenarioResult; // Scenario che massimizza l'investimento
}

export interface SimestOptimalMccGroup {
  mccGroupName: string; // "Classe 1 - 2" | "Classe 3 - 4 - 5" | "Classi superiori"
  mccCategory: 'class_1_2' | 'class_3_4_5' | 'class_superior';
  marginPercent: number; // es. 1.00%, 2.20%, 4.00%
  marketReferenceRate: number; // es. 3.71% + 1.00% = 4.71%
  guaranteeRequiredLabel: string; // "0% (Esenzione)", "10%", "20% - 40%"
  riskDescription: string; // "Rischio basso / Margine +1,00%", etc.
  rateTiers: SimestOptimalRateTier[];
}

export interface SimestVerificationResult {
  isEligible: boolean;
  eligibilityNotes: string[];
  blockers: string[];
  warnings: string[];
  
  // Importi calcolati
  eligibleProjectAmount: number;
  maxGrantPercentage?: number; // % Fondo Perduto massima teorica
  grantPercentage: number; // % Fondo Perduto applicata
  grantAmount: number; // Quota a Fondo Perduto (€)
  subsidizedLoanAmount: number; // Quota a Finanziamento Agevolato (€)

  // Importo massimo finanziabile (capienza teorica sul fatturato, con eventuale tetto per misura/dimensione)
  maxFinanziabileAmount?: number; // Importo massimo teorico finanziabile (€)
  maxFinanziabileIsCapped?: boolean; // true se il tetto assoluto (non la % fatturato) è il vincolo attivo
  maxFinanziabilePercent?: number; // % del fatturato medio applicata (es. 35 o 20 per Fiere)

  // Soglia minima di fatturato medio richiesta dalla misura E-Commerce per i Mercati Esteri per
  // poter raggiungere l'importo minimo di spesa ammesso (measure.minAmount / (maxRevenuePercent%));
  // mostrata come riferimento nel check manuale ca_ecommerce_min_revenue_threshold.
  minRevenueThreshold?: number;
  
  // Garanzie e Tassi
  requiredGuaranteePercent: number; // % di garanzia richiesta in base al rating MCC
  simestRate: number; // Tasso SIMEST applicato
  marketRate: number; // Tasso di confronto
  totalInterestSavings: number; // Risparmio totale interessi (€)
  
  // ESL SIMEST (Aiuto di Stato generato)
  grantEsl: number; // ESL dalla quota a fondo perduto (100% dell'importo)
  loanEsl: number; // ESL dal differenziale tassi agevolato attualizzato
  totalSimestEsl: number; // ESL Complessivo generato dall'intervento SIMEST
  
  // Piano Ammortamento
  amortizationSchedule: AmortizationInstallment[];
}

export interface AmortizationInstallment {
  periodNumber: number;
  year: number;
  isPreAmortization: boolean;
  remainingCapitalStart: number;
  capitalQuota: number;
  interestQuotaSubsidized: number;
  interestQuotaMarket: number;
  interestSavings: number;
  totalInstallment: number;
  remainingCapitalEnd: number;
}

export type UserRole = 'admin' | 'consulente' | 'collaboratore' | 'client';

export interface CollaboratorPermissions {
  canAddCompanies: boolean;               // Aggiungere nuove aziende al portfolio (se no, i campi CF/partita iva di ogni pagina sono disabilitati)
  canManageDeMinimis: boolean;            // Avviare o aggiornare calcoli De Minimis (se no, "Nuova valutazione"/"Aggiorna" in De Minimis e controllo in SIMEST disabilitati)
  canManageMccRating: boolean;            // Avviare o aggiornare calcoli Rating MCC (se no, "Nuova valutazione"/"Aggiorna" in Rating MCC e controllo in SIMEST disabilitati)
  canRequestMccRatingFromClient: boolean; // Invitare i clienti a effettuare il calcolo Rating MCC (se no, "Richiedi Calcolo al Cliente" disabilitato)
  canManageCompanySize: boolean;          // Avviare o aggiornare il calcolo Dimensione d'Impresa (se no, "Avvia Calcolo Dimensione"/"Aggiorna Calcolo Dimensione" disabilitati)
  canRequestCompanySizeFromClient: boolean; // Invitare i clienti a effettuare il calcolo Dimensione d'Impresa (se no, "Richiedi Calcolo al Cliente" disabilitato)
  canCreateSimestSimulation: boolean;    // Avviare nuove Simulazioni SIMEST (se no, pulsante "Nuova Simulazione SIMEST" disabilitato)
  canEditSimestSimulation: boolean;      // Modificare nuove Simulazioni SIMEST (se no, pulsanti "Modifica" nelle card simulazioni disabilitati)
  canCreateDnshChecklist: boolean;       // Avviare nuove Check List DNSH (se no, pulsante "Nuova Valutazione DNSH" disabilitato)
  canEditDnshChecklist: boolean;         // Modificare Check List DNSH esistenti (se no, pulsante "Modifica" nelle card valutazioni DNSH disabilitato)
  canRequestDnshFromClient: boolean;     // Invitare i clienti a compilare una Check List DNSH (se no, "Richiedi Valutazione al Cliente" disabilitato)
  canCreateChecklists: boolean;          // Creare Check-list documentali (se no, pulsante "Nuova Check List" disabilitato)
  canEditChecklistSettings: boolean;     // Modificare le Impostazioni delle Check-list (se no, link "Modifica checklist & Gestione Email clienti" disabilitati)
  canManageChecklistDocuments: boolean;  // Aggiungere, modificare ed eliminare documenti dalle Check-list (se no, pulsanti aggiungi/elimina/obbligatorio/firma disabilitati)
  canVerifyChecklistDocuments: boolean;  // Verificare i documenti delle Check-list (se no, i check box "Verifica" sono disabilitati)
}

// Add-on a canone annuale. La versione base (gratuita) comprende Portfolio aziende e Calcolo De Minimis.
export type AddonId = 'analisi_aziendale' | 'checklist_documentale' | 'simulazione_simest' | 'multiutente';

export interface AddonGrant {
  activeUntil: string; // ISO: l'add-on è attivo fino a questa data (inclusa)
  // Stessa scadenza in millisecondi (calcolata automaticamente al salvataggio): serve alle regole
  // Firestore, che non sanno leggere una data scritta come testo.
  activeUntilMs?: number;
  grantedAt: string; // ISO: quando è stato attivato (o rinnovato)
  grantedBy?: string; // id di chi lo ha attivato (admin) — vuoto se acquistato online
  source?: 'admin' | 'stripe';
  note?: string;
}

export interface AppUser {
  id: string;
  username?: string; // Username per login client (email o codice)
  email: string;
  name: string;
  role: UserRole;
  password: string; // Placeholder locale ('••••••••'); la password reale è hashata server-side e non è mai letta da qui
  initialPassword?: string; // Password temporanea generata
  mustChangePassword?: boolean; // True al primo accesso del consulente/collaboratore/cliente
  parentConsultantId?: string; // Per i collaboratori e clienti: ID del consulente di appartenenza
  parentConsultantName?: string;
  assignedCompanyVat?: string; // Per gli utenti 'client': P.IVA/CF dell'azienda associata
  assignedCompanyName?: string; // Per gli utenti 'client': Denominazione azienda associata
  assignedChecklistIds?: string[]; // IDs delle check-list a cui il cliente o collaboratore ha accesso / assegnazione
  createdByUserId?: string; // ID dell'admin o consulente che ha creato l'account
  status?: 'attivo' | 'sospeso';
  createdAt: string;
  lastLoginAt?: string;
  permissions?: CollaboratorPermissions;
  credits?: number; // Crediti a disposizione per i consulenti (modello a crediti dismesso: non più usato)
  // Add-on a canone annuale attivi per questo consulente (collaboratori e clienti ereditano quelli del
  // consulente titolare). Scrivibile solo dall'admin o dal server (vedi firestore.rules).
  addons?: Partial<Record<AddonId, AddonGrant>>;
  partitaIva?: string; // Partita IVA
  pec?: string; // PEC aziendale per comunicazioni istituzionali e notifiche
  // Dati di fatturazione (per l'emissione di fatture elettroniche verso il professionista)
  billingRagioneSociale?: string; // Ragione Sociale o Nome e Cognome ai fini fiscali
  billingPartitaIva?: string; // Partita IVA (11 cifre numeriche)
  billingCodiceFiscale?: string; // Codice Fiscale (16 caratteri, o 11 cifre se societario)
  billingIndirizzo?: string; // Indirizzo di fatturazione completo
  billingCodiceDestinatarioSdi?: string; // Codice Destinatario SDI a 7 caratteri (obbligatorio in alternativa alla PEC)
  billingPec?: string; // PEC di fatturazione (obbligatoria in alternativa al Codice Destinatario SDI)
  isB2BVerified?: boolean; // Se la qualificazione aziendale B2B è stata completata
  b2bVerifiedAt?: string; // Data e ora ISO di completamento della qualificazione aziendale B2B
  creditLots?: CreditLot[]; // Lotti di crediti con data di accredito e scadenza a 36 mesi
  stripeCustomerId?: string; // ID Cliente Stripe: permette a Stripe Checkout di ricordare la carta usata per le ricariche successive
  dismissedCreditWarningAt?: string; // Data ISO in cui il consulente ha selezionato 'Non mostrare più questo messaggio'
  dismissedCreditWarningLotsHash?: string; // Hash/chiave identificativa dei lotti visualizzati al momento dell'avviso
  termsAcceptedAt?: string; // Data e ora ISO di accettazione Condizioni Generali
  termsVersion?: string; // Versione delle condizioni accettate (es. '1.0-2026')
  specificClausesAcceptedAt?: string; // Data e ora ISO approvazione specifica clausole ex artt. 1341-1342 c.c.
  credentialsSentAt?: string; // Data e ora ISO di invio credenziali via email da noreply@agevoly.it
  lastCredentialsEmailStatus?: 'sent' | 'simulated' | 'failed';
  pdfBranding?: PdfBrandingData; // Personalizzazione intestazione PDF (solo consulenti; collaboratori/client ereditano quella del consulente)
}

// Intestazione personalizzata mostrata come prima riga della prima pagina di ogni PDF generato
// dal consulente (o dai suoi collaboratori/client, che ereditano la personalizzazione del
// consulente di riferimento). Solo `name` è obbligatorio: marchio, telefono ed email sono
// opzionali e, se assenti, non lasciano spazio vuoto nella riga.
export interface PdfBrandingData {
  logoDataUrl?: string; // Data URL base64 (PNG o JPEG), già ridimensionato/compresso lato client
  logoFormat?: 'PNG' | 'JPEG';
  logoAspectRatio?: number; // larghezza / altezza, per calcolare la larghezza a parità di altezza di stampa
  name: string;
  phone?: string;
  email?: string;
  updatedAt?: string; // Data e ora ISO dell'ultimo salvataggio
}

export interface SavedSimestAnalysis {
  id: string;
  date: string;
  // Timestamp ISO impostato dal salvataggio (App.tsx), usato per ordinare i progetti dal più
  // recente. Assente sulle voci legacy mai più toccate dopo la migrazione a mappa (vedi
  // `simestAnalyses` su ManagedCompany) — quelle mantengono l'ordine originale dell'array.
  savedAt?: string;
  measureId: SimestMeasureId;
  measureTitle: string;
  requestedAmount: number;
  grantAmount?: number;
  subsidizedLoanAmount?: number;
  totalSimestEsl?: number;
  input: SimestVerificationInput;
  result?: Partial<SimestVerificationResult>;
  notes?: string;
}

// Check List DNSH: valutazione di ammissibilità (principio "Do No Significant Harm") dei cespiti
// di spesa di un progetto, a moduli verticali (A-E) con domande condizionali e trigger di
// esclusione/prescrizione — vedi src/data/dnshSchema.ts per lo schema completo e
// src/utils/dnshCalculations.ts per il motore. Nessun controllo economico (importi/soglie) in
// questa prima versione: solo ammissibilità dei cespiti e checklist documentale personalizzata.
export type DnshCespiteId = 'A' | 'B' | 'C' | 'D' | 'E';

// Un investimento del progetto: '' = categoria non ancora selezionata (nessun modulo mostrato);
// 'altro' = categoria fuori A-E, esclusa dal check DNSH (nessun modulo/domande/documenti, non
// impatta l'ammissibilità del progetto).
export interface DnshInvestmentItem {
  id: string;
  name: string;
  cespiteId: DnshCespiteId | 'altro' | '';
}

export interface DnshAssessmentInput {
  investments: DnshInvestmentItem[]; // Fase 1
  moduleAnswers: Record<string, Record<string, string>>; // Fase 2: investmentId -> (questionId -> valore opzione scelta)
}

// 'ammissibile' = solo requisiti standard, nessuna prescrizione condizionale attiva;
// 'condizionato' = ammissibile ma con almeno una prescrizione (conforme-con-prescrizione o verifica
// tecnica necessaria) ancora da risolvere;
// 'non_ammissibile' = almeno un trigger 'block' scattato.
export type DnshCespiteStatus = 'ammissibile' | 'condizionato' | 'non_ammissibile';

// Un risultato per ciascun investimento con categoria A-E (gli investimenti 'altro' non generano
// risultato: lo stesso modulo viene rivalutato una volta per ogni investimento che vi appartiene).
export interface DnshCespiteResult {
  investmentId: string;
  investmentName: string;
  cespiteId: DnshCespiteId;
  admissible: boolean; // true per 'ammissibile' e 'condizionato' (entrambi ammessi, solo 'non_ammissibile' è false)
  status: DnshCespiteStatus;
  // false se almeno una domanda raggiungibile (secondo le risposte già date, seguendo
  // activatesQuestionIds) non ha ancora risposta: in questo caso l'interfaccia mostra "Questionario
  // da completare" al posto dell'esito calcolato da status, che resta comunque disponibile (riflette
  // solo le risposte date finora, parziali).
  questionnaireComplete: boolean;
  blockReasons: string[]; // testo dei trigger di blocco effettivamente scattati
  warnings: string[]; // testo delle prescrizioni/verifiche tecniche ancora aperte
}

// Esito di una singola riga della checklist documentale — la stessa riga che compare accanto alla
// domanda che l'ha generata (frame a due colonne) e che alimenta gli indicatori di conformità.
// 'conforme' = requisito standard (la domanda è risposta con l'opzione pienamente conforme);
// 'conforme_con_prescrizione' = documento da raccogliere dalla filiera commerciale, requisito nella
// sostanza già soddisfatto; 'verifica_tecnica_necessaria' = manca ancora un accertamento tecnico
// sostanziale; 'potenzialmente_non_conforme' = trigger di blocco scattato sulla domanda. Per le
// domande che hanno sia un'opzione "conforme" sia una "da verificare", l'esito è interamente
// derivato dalla risposta scelta (moduleAnswers) — non esiste uno stato separato da sincronizzare:
// spuntare/togliere il flag nella checklist (vedi DnshQuestionTree) CAMBIA direttamente la risposta.
export type DnshDocRowOutcome = 'conforme' | 'conforme_con_prescrizione' | 'verifica_tecnica_necessaria' | 'potenzialmente_non_conforme';

export interface DnshDocumentChecklistRow {
  id: string; // chiave stabile: `${investmentId}::${documentRowId}` (o `${investmentId}::block::${questionId}` per i blocchi)
  investmentId: string;
  investmentName: string;
  moduleId: DnshCespiteId;
  questionId: string; // la domanda che ha generato questa riga, per l'accoppiamento nel frame a due colonne
  outcome: DnshDocRowOutcome;
  documento: string;
  soggettoEmittente: string;
  obiettivoDnsh: string;
}

export interface DnshAssessmentResult {
  cespiti: DnshCespiteResult[];
  projectAdmissible: boolean; // esiste almeno un investimento valutato ammissibile (o nessuno escluso)
  hasExclusions: boolean; // almeno un investimento valutato è stato escluso ('non_ammissibile')
  hasConditional: boolean; // almeno un investimento ammissibile ha prescrizioni condizionali attive ('condizionato')
  documentChecklist: DnshDocumentChecklistRow[]; // una riga per ogni domanda risposta, di ogni investimento valutato (anche se non ammissibile)
}

// Più valutazioni per la stessa azienda (come le simulazioni SIMEST): salvate in una mappa su
// ManagedCompany.dnshAssessments per poter scrivere per singola chiave via dot-notation
// (dnshAssessments.<id>), evitando la race condition di riscrivere l'intero campo a ogni salvataggio.
export interface SavedDnshAssessment {
  id: string;
  name?: string; // etichetta libera (es. nome del bando/progetto)
  savedAt: string;
  savedByUserId?: string;
  savedByUserName?: string;
  input: DnshAssessmentInput;
  result?: DnshAssessmentResult;
  notes?: string;
}

// Richiesta di compilazione al cliente per UNA specifica valutazione DNSH — a differenza del
// meccanismo analogo di Rating MCC/Calcolo Dimensione (un'unica richiesta per azienda, perché lì
// esiste una sola valutazione), qui ogni valutazione ha la propria richiesta: delegare un progetto
// al cliente blocca solo quel progetto, gli altri restano liberamente avviabili/visualizzabili/
// modificabili. Stessa chiave (id valutazione) usata in ManagedCompany.dnshAssessmentRequests e
// dnshAssessmentDrafts, per la stessa tecnica di scrittura mirata via dot-notation già usata per
// dnshAssessments/dnshAssessmentLocks. Stessa semantica di stato di CompanySizeClientRequest:
// 'pending' = il cliente sta compilando, in sola lettura lato consulente; 'submitted' = bozza
// inviata, da verificare (compare in dnshAssessmentDrafts, NON ancora in dnshAssessments);
// 'confirmed' = il consulente ha verificato e confermato, la valutazione è ufficiale in
// dnshAssessments e la bozza viene eliminata. Il record della richiesta resta per sempre una volta
// 'confirmed' (marcatore di accesso permanente del cliente), viene cancellato solo se il consulente
// annulla una richiesta ancora 'pending'/'submitted'.
export interface DnshClientRequest {
  id: string; // uguale all'id della valutazione a cui si riferisce
  status: 'pending' | 'submitted' | 'confirmed';
  clientUserId: string;
  clientEmail: string;
  requestedByUserId: string;
  requestedByUserName: string;
  projectName: string; // il nome del progetto, dato dal consulente alla creazione della richiesta
                        // (non esiste ancora una SavedDnshAssessment.name finché non si conferma)
  createdAt: string;
  submittedAt?: string;
  confirmedAt?: string;
}

export interface DnshAssessmentDraft {
  input: DnshAssessmentInput;
  savedAt: string;
  savedByUserId: string;
  savedByUserName: string;
}

export interface DocumentAttachedFile {
  name: string;
  size?: number;
  type?: string;
  uploadedAt: string;
  uploadedBy?: string;
  dataUrl?: string; // Data URL (contenuto incorporato) - solo per contenuti storici/piccoli
  isP7m?: boolean; // Se il file è firmato digitalmente in formato CAdES .p7m
  // Contenuto reale salvato in Firebase Storage (checklists/{checklistId}/{itemId}/...): storagePath
  // è il percorso nel bucket, url è il link di download risolto al momento del caricamento. Un file
  // caricato prima dell'introduzione di questo meccanismo non ha né questi campi né un dataUrl
  // valido: vedi isLostFile in components/Checklist/checklistTemplate.tsx.
  storagePath?: string;
  url?: string;
  // File salvato sul cloud personale del consulente titolare invece che su Firebase Storage: nessun
  // url (il cliente non ha accesso diretto al Drive), il contenuto si scarica dal server con
  // GET /api/checklist/file usando externalId + la check-list in cui il file è stato caricato.
  provider?: 'google_drive' | 'dropbox';
  externalId?: string;
  externalChecklistId?: string;
}

export type ChecklistItemStatus =
  | 'da_compilare'      // Iniziale: il cliente/consulente deve caricare o compilare il documento
  | 'da_verificare'     // Il file (o versione .p7m) è caricato, in attesa di verifica del consulente
  | 'da_firmare'        // Il consulente ha verificato la bozza e richiede la firma digitale .p7m al cliente
  | 'verificato'        // Il consulente ha verificato e approvato definitivamente il documento/firma
  | 'non_applicabile';  // Documento non applicabile / escluso

export type ChecklistCategory = 
  | 'societari' | 'finanziari' | 'agevolativi' | 'bancari_progetto' | 'altri'
  | 'SOCIETARI' | 'CONTABILI' | 'FISCALI' | 'AGEVOLATIVI' | 'PROGETTO';

export interface ChecklistDocumentItem {
  id: string;
  key?: string; // Chiave univoca del template (es. visura_camerale)
  category: ChecklistCategory;
  title: string;
  description: string;
  required: boolean;
  requiresSignature?: boolean; // Se il documento deve essere firmato digitalmente (.p7m)
  isMasterCompanyDoc?: boolean; // Se mantenuto nell'anagrafica documentale dell'azienda per le future check-list
  status: ChecklistItemStatus;
  isVerifiedByConsultant?: boolean; // Checkbox "Verificato" a disposizione del consulente/collaboratori
  verifiedAt?: string;
  verifiedBy?: string;
  expiryDate?: string; // Data di scadenza del documento (es. per visura camerale, documento identità, polizza catastrofale)
  draftFile?: DocumentAttachedFile; // 1. Bozza / format fornito dal consulente
  uploadedFile?: DocumentAttachedFile; // 2. Documento caricato da cliente o consulente
  signedFile?: DocumentAttachedFile; // 3. File firmato digitalmente in formato .p7m
  notes?: string; // Istruzioni o note del consulente per il cliente
  clientNotes?: string; // Nota / messaggio inserito dal cliente
  feedback?: string; // Commento di verifica o richiesta integrazione del consulente
  updatedAt?: string;
}

export interface CompanyMasterDocument {
  id: string;
  documentKey?: string;
  companyVat?: string;
  category: ChecklistCategory;
  title: string;
  description?: string;
  requiresSignature?: boolean;
  uploadedFile?: DocumentAttachedFile;
  file?: DocumentAttachedFile;
  expiryDate?: string; // Data di scadenza registrata
  isVerified?: boolean;
  notes?: string;
  lastVerifiedAt?: string;
  updatedAt: string;
}

export interface CompanyDocumentChecklist {
  id: string;
  name: string; // Nome Check-list
  projectName: string; // Nome del Bando / Progetto
  projectPhase?: string; // Fase del progetto (Domanda, Erogazione Intermedia, Erogazione Finale, Altro...)
  companyVat?: string; // P.IVA/CF dell'azienda associata
  companyName?: string; // Nome azienda
  status: 'aperta' | 'chiusa'; // Stato: aperta / chiusa
  createdAt: string; // Data di creazione (ISO o GG/MM/AAAA)
  closedAt?: string | null; // Data di chiusura (ISO o GG/MM/AAAA)
  clientEmails?: string[]; // Indirizzi email degli utenti clienti autorizzati
  assignedCollaboratorIds?: string[]; // IDs dei collaboratori a cui è assegnato il fascicolo documentale
  assignedCollaboratorNames?: string[]; // Nomi visualizzabili dei collaboratori assegnati
  notes?: string;
  items: ChecklistDocumentItem[];
  consultantId?: string; // ID del consulente titolare
  consultantName?: string;
  createdByUserId?: string;
  createdByEmail?: string;
  updatedAt?: string;
  visibleToUserIds?: string[]; // ACL: IDs di tutti gli utenti autorizzati a leggere questo documento (isolamento dati Firestore)
  // Registro attività: ogni azione rilevante sul fascicolo (caricamenti, verifiche, modifiche
  // struttura/impostazioni), più recente in testa. Visibile solo a consulente/admin (limite solo
  // in UI: il campo viaggia con lo stesso documento, non ha un'ACL propria). Troncato alle ultime
  // MAX_CHECKLIST_LOG_ENTRIES voci (vedi utils/checklistLog.ts) per non far crescere il documento
  // all'infinito.
  activityLog?: ChecklistLogEntry[];
}

// Una singola voce del registro attività di una check-list: chi ha fatto cosa e quando. Costruita
// sia lato client (azioni del consulente/collaboratore) sia lato server (azioni del cliente,
// nell'endpoint che ne valida i caricamenti — un cliente non scrive mai la check-list direttamente).
export interface ChecklistLogEntry {
  id: string;
  timestamp: string; // ISO
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string; // Descrizione leggibile in italiano, es. "Documento verificato"
  itemTitle?: string; // Titolo del documento coinvolto, se l'azione riguarda un item specifico
}

export interface ChecklistCustomTemplateItem {
  id: string;
  key?: string;
  category: ChecklistCategory;
  title: string;
  description: string;
  required: boolean;
  requiresSignature?: boolean;
  isMasterCompanyDoc?: boolean;
  notes?: string;
  draftFile?: DocumentAttachedFile; // Bozza / format fornito dal consulente (fac-simile conservato nel modello)
  expiryDate?: string;
}

export interface ChecklistCustomTemplate {
  id: string;
  name: string; // Nome modello generato da Progetto e Fase
  projectName: string; // Nome del Progetto / Bando
  projectPhase: string; // Fase del progetto
  createdAt: string;
  updatedAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  // Studio proprietario del modello: il consulente titolare (o l'admin) per cui è stato creato;
  // per un collaboratore è il suo consulente di riferimento. I modelli sono visibili SOLO a chi
  // appartiene a questo studio (mai ad altri consulenti né ai clienti).
  studioOwnerId?: string;
  items: ChecklistCustomTemplateItem[];
}

// Segnala che un calcolo a pagamento (De Minimis, Rating MCC o Dimensione d'Impresa) è "in corso"
// per un'azienda: chi lo detiene può proseguire/riprendere liberamente, chiunque altro nello
// stesso portfolio vede il pulsante disabilitato finché non viene rilasciato al salvataggio.
export interface CompanyOperationLock {
  byUserId: string;
  byUserEmail: string;
  byUserName: string;
  startedAt: string; // Data e ora ISO
}

export interface ManagedCompany {
  id: string;
  companyName: string;
  vatNumber: string;
  // Codice fiscale dell'impresa per la ricerca degli aiuti RNA (vedi EnterpriseEntity.fiscalCode).
  fiscalCode?: string;
  city?: string;
  province?: string;
  atecoCode?: string;
  // True once the user has manually corrected the ATECO code on this company: a later automatic
  // lookup (RNA, registro imprese) must never silently overwrite it again with fresh external data.
  atecoManuallySet?: boolean;
  legalForm?: string;
  status: 'attiva' | 'in_valutazione' | 'domanda_inviata' | 'archivio';
  notes?: string;
  tags?: string[];
  lastAnalysisDate?: string;
  applicant: EnterpriseEntity;
  relatedEntities: EnterpriseEntity[];
  aids: DeMinimisAid[];
  // Regime De Minimis applicabile a QUESTA azienda (id di DE_MINIMIS_REGULATIONS, es.
  // 'reg_2023_2831_generale' o 'reg_1408_2013_agricoltura') — è una caratteristica del settore
  // dell'azienda, non un'impostazione globale di sessione. Se assente, si assume il regime
  // generale (vedi CompaniesModule.tsx dove viene usato per calcolare la card di ciascuna azienda).
  regulationId?: string;
  simestInput?: SimestVerificationInput;
  // Storico legacy: array riscritto per intero ad ogni salvataggio (race condition tra progetti
  // diversi salvati in concorrenza). Non più scritto per le aziende nuove/aggiornate: mantenuto
  // solo per compatibilità in lettura sui dati già in produzione. Vedi `simestAnalyses` e
  // `getSimestAnalysesList()` in utils/simestAnalyses.ts, che è la fonte di verità attuale e
  // permette scritture atomiche per singolo progetto (chiave = id progetto).
  simestAnalysesHistory?: SavedSimestAnalysis[];
  simestAnalyses?: Record<string, SavedSimestAnalysis>;
  // Blocco per singola linea di intervento (misura), non per intero progetto: impedisce a due
  // utenti di lavorare in contemporanea sulla STESSA misura per questa azienda (sia "nuovo" che
  // "modifica"), lasciando liberi di lavorare in parallelo su misure diverse. Scritto per singola
  // chiave (mai l'intero oggetto) per lo stesso motivo di `simestAnalyses`.
  simestMeasureLocks?: Partial<Record<SimestMeasureId, CompanyOperationLock>>;
  // Valutazioni DNSH salvate (più di una per azienda, come simestAnalyses sopra): mappa per
  // scritture atomiche per singola chiave (dnshAssessments.<id>). Il lock è per singola
  // valutazione (chiave = id valutazione), non per intera azienda: due consulenti possono
  // lavorare in parallelo su valutazioni diverse della stessa azienda.
  dnshAssessments?: Record<string, SavedDnshAssessment>;
  dnshAssessmentLocks?: Partial<Record<string, CompanyOperationLock>>;
  // Delega al cliente di UNA specifica valutazione DNSH (mappa per id valutazione, stessa tecnica
  // di scrittura mirata) — vedi DnshClientRequest per la semantica degli stati.
  dnshAssessmentRequests?: Record<string, DnshClientRequest>;
  dnshAssessmentDrafts?: Record<string, DnshAssessmentDraft>;
  mccRatingAnalysis?: SavedMccRatingAnalysis;
  mccRatingHistory?: SavedMccRatingAnalysis[];
  companySizeAnalysis?: SavedCompanySizeAnalysis;
  // Richiesta al cliente di compilare/aggiornare il Calcolo Dimensione d'Impresa, presente solo
  // mentre è in corso (vedi CompanySizeClientRequest).
  companySizeRequest?: CompanySizeClientRequest;
  // Bozza di lavoro in corso sul Calcolo Dimensione d'Impresa non ancora confermata (vedi
  // CompanySizeDraft): permette di "congelare" e riprendere una compilazione interrotta.
  companySizeDraft?: CompanySizeDraft;
  // Richiesta al cliente e bozza sospesa del Rating MCC: stessa semantica dei due campi Dimensione
  // subito sopra, vedi MccRatingClientRequest/MccRatingDraft.
  mccRatingRequest?: MccRatingClientRequest;
  mccRatingDraft?: MccRatingDraft;
  // Presenti solo mentre un calcolo a pagamento è "in corso" per questa azienda: impediscono a un
  // altro utente dello stesso portfolio di avviare la stessa operazione in parallelo (e quindi di
  // detrarre crediti due volte o sovrascrivere il lavoro dell'altro). Rimossi al salvataggio.
  deMinimisLock?: CompanyOperationLock;
  mccRatingLock?: CompanyOperationLock;
  companySizeLock?: CompanyOperationLock;
  documentChecklists?: CompanyDocumentChecklist[];
  masterDocuments?: CompanyMasterDocument[];
  ownerId?: string; // ID dell'utente proprietario (consulente o admin)
  ownerEmail?: string; // Email dell'utente proprietario
  ownerName?: string; // Nome dell'utente proprietario
  consultantId?: string; // ID del consulente responsabile
  sharedWithCollaboratorIds?: string[]; // IDs dei collaboratori a cui il consulente ha concesso/assegnato l'accesso
  addedByUserId?: string; // ID dell'utente che ha materialmente aggiunto l'azienda
  addedByUserName?: string; // Nome dell'utente che ha aggiunto l'azienda
  addedByUserRole?: 'admin' | 'consulente' | 'collaboratore' | 'client';
  isSampleCompany?: boolean; // Azienda precaricata di sistema / dimostrativa accessibile a tutti i professionisti
  visibleToUserIds?: string[]; // ACL: IDs di tutti gli utenti autorizzati a leggere questo documento (isolamento dati Firestore)
  createdAt: string;
  updatedAt: string;
}

export interface DeMinimisCalculationResult {
  regulation: DeMinimisRegulation;
  totalCeiling: number;
  referenceDate: string;
  trienniumStartDate: string;
  trienniumEndDate: string;
  totalEslUsed: number;
  totalNominalUsed: number;
  remainingCapacity: number;
  usagePercentage: number;
  isOverLimit: boolean;
  overLimitAmount: number;
  
  // Dettagli aggregati
  aidsInTriennium: DeMinimisAid[];
  aidsOutsideTriennium: DeMinimisAid[];
  eslByYear: { [year: string]: number };
  eslByEntity: { entityId: string; entityName: string; esl: number; percentage: number }[];
  
  // Test nuova misura
  simulatedAidEsl?: number;
  simulatedRemainingCapacity?: number;
  isSimulatedAidFeasible?: boolean;
}

export interface UnifiedAnalysisResult {
  deMinimis: DeMinimisCalculationResult;
  simest: SimestVerificationResult;
  isSimestFeasibleWithDeMinimis: boolean;
  deMinimisExceedAmount: number;
  netRemainingCapacityAfterSimest: number;
  recommendations: string[];
}

// '' = non ancora selezionato (campo obbligatorio, vedi MccBalanceSheetEditor): non più
// indovinato dal codice ATECO, il consulente deve scegliere esplicitamente il settore corretto.
export type MccSector = 'INDUSTRIA' | 'EDILIZIA' | 'COMMERCIO' | 'SERVIZI' | 'IMMOBILIARE' | '';

export interface MccBalanceSheetExercise {
  year: number;
  
  // Stato Patrimoniale
  sp01_crediti_soci?: number; // SP01: Crediti verso soci per versamenti ancora dovuti
  sp02_immob_immateriali?: number; // SP02: Totale immobilizzazioni immateriali
  sp03_immob_materiali?: number; // SP03: Totale immobilizzazioni materiali
  sp04_immob_finanziarie?: number; // SP04: Totale immobilizzazioni finanziarie
  sp05_totale_immobilizzazioni?: number; // SP05: Totale Immobilizzazioni (SP02+SP03+SP04)
  sp06_rimanenze?: number; // SP06: Totale rimanenze
  sp07_crediti_entro_esercizio?: number; // SP07: Crediti esigibili entro l'esercizio successivo
  sp08_crediti_oltre_esercizio?: number; // SP08: Crediti esigibili oltre l'esercizio successivo
  sp09_totale_crediti?: number; // SP09: Totale Crediti (SP07+SP08)
  sp10_attivita_finanziarie_non_immob?: number; // SP10: Attività finanziarie non immobilizzate
  sp11_disponibilita_liquide?: number; // SP11: Disponibilità liquide
  sp12_totale_attivo_circolante?: number; // SP12: Totale attivo circolante (SP06+SP09+SP10+SP11)
  sp13_ratei_risconti_attivo?: number; // SP13: Totale ratei e risconti attivo
  sp14_totale_attivo?: number; // SP14: Totale Attivo (SP01+SP05+SP12+SP13)
  
  sp15_patrimonio_netto?: number; // SP15: Patrimonio netto
  sp16_utile_perdita_esercizio?: number; // SP16: Utile (Perdita) di esercizio
  sp17_fondi_rischi_oneri?: number; // SP17: Totale fondi per rischi e oneri
  sp18_tfr?: number; // SP18: Trattamento di fine rapporto
  sp19_debiti_entro_esercizio?: number; // SP19: Debiti esigibili entro l'esercizio successivo
  sp20_debiti_oltre_esercizio?: number; // SP20: Debiti esigibili oltre l'esercizio successivo
  sp21_totale_debiti?: number; // SP21: Totale debiti (SP19+SP20)
  sp22_ratei_risconti_passivo?: number; // SP22: Totale ratei e risconti passivo
  sp23_totale_passivo?: number; // SP23: Totale Passivo (SP15+SP17+SP18+SP21+SP22)

  // Conto Economico
  ce01_ricavi_vendite?: number; // CE01: Ricavi delle vendite e prestazioni (Fatturato)
  ce02_var_rimanenze_prodotti?: number; // CE02: Variazione rimanenze prodotti in corso/finiti
  ce03_var_lavori_corso?: number; // CE03: Variazione lavori in corso su ordinazione
  ce04_incrementi_immob_lavori_interni?: number; // CE04: Incrementi immobilizzazioni lavori interni
  ce05_altri_ricavi?: number; // CE05: Altri ricavi e proventi
  ce06_totale_valore_produzione?: number; // CE06: Totale valore della produzione (VDP)
  ce07_costi_materie_prime?: number; // CE07: Costi materie prime, sussidiarie, consumo
  ce08_costi_servizi?: number; // CE08: Costi per servizi
  ce09_costi_godimento_beni_terzi?: number; // CE09: Costi godimento beni terzi
  ce10_costi_personale?: number; // CE10: Totale costi personale
  ce11_ammortamento_immateriali?: number; // CE11: Ammortamento immob. immateriali
  ce12_ammortamento_materiali?: number; // CE12: Ammortamento immob. materiali
  ce13_totale_ammortamenti_svalutazioni?: number; // CE13: Totale ammortamenti e svalutazioni
  ce14_var_rimanenze_materie?: number; // CE14: Variazione rimanenze materie prime/merci
  ce15_accantonamento_rischi?: number; // CE15: Accantonamento per rischi
  ce16_altri_accantonamenti?: number; // CE16: Altri accantonamenti
  ce17_oneri_diversi_gestione?: number; // CE17: Oneri diversi di gestione
  ce18_totale_costi_produzione?: number; // CE18: Totale costi della produzione
  ce19_interessi_oneri_finanziari?: number; // CE19: Interessi e altri oneri finanziari
  ce20_totale_proventi_oneri_finanziari?: number; // CE20: Totale proventi e oneri finanziari
  ce21_rettifiche_attivita_finanziarie?: number; // CE21: Rettifiche di valore attività finanziarie
  ce22_partite_straordinarie?: number; // CE22: Totale partite straordinarie
  ce23_risultato_prima_imposte?: number; // CE23: Risultato prima delle imposte
  ce24_imposte_reddito?: number; // CE24: Totale imposte sul reddito
  ce25_utile_perdita_ce?: number; // CE25: Utile (perdita) di esercizio
}

export interface MccQualityCheckRule {
  id: string;
  description: string;
  expected: string;
  actual: string;
  isPassed: boolean;
  difference: number;
}

export interface MccDiscriminantVariable {
  code: string; // V1, V2, V3, etc.
  name: string;
  rawNumerator: number;
  rawDenominator: number;
  rawValue: number;
  treatedValue: number;
  cap?: number;
  floor?: number;
  preTreatment?: string;
  weight: number;
  contribution: number;
}

export interface MccCrInput {
  isActivated: boolean;
  hasSofferenze?: boolean; // Presenza di sofferenze in Centrale Rischi nei mesi analizzati
  totaleCassaAccordato: number[]; // 6 mesi t-1 .. t-6
  totaleCassaUtilizzato: number[];
  rischiScadenzaAccordato: number[];
  rischiScadenzaUtilizzato: number[];
  sofferenze: number[];
}

export interface MccCbInput {
  isActivated: boolean;
  provider: 'crif' | 'cerved';
  ratealiResidue: number;
  ratealiScadute: number;
  nonRatealiAccordato: number;
  nonRatealiUtilizzato: number;
  nonRatealiSconfinato: number;
  carteResidue: number;
  carteScadute: number;
}

export interface MccRatingInput {
  companyType: 'SDC'; // Società di Capitali
  sector: MccSector;
  atecoCode: string;
  exerciseT: MccBalanceSheetExercise; // Ultimo esercizio (t)
  exerciseTMinus1: MccBalanceSheetExercise; // Penultimo esercizio (t-1)
  
  // Modulo Andamentale (opzionale)
  crInput?: MccCrInput;
  cbInput?: MccCbInput;
  
  // Eventi Pregiudizievoli
  hasBankruptcyEvents?: boolean; // Fallimento o procedure concorsuali gravi (non ammissibile)
  hasMortgageOrJudicialEvents?: boolean; // Ipoteche giudiziali, pignoramenti, domande giudiziali (+2 classi peggiorative)
  prejudicialNotes?: string;
}

export interface MccRatingResult {
  isComplete: boolean; // Indica se tutti i dati necessari al calcolo sono stati interamente inseriti
  missingFields?: string[];
  isEligible: boolean;
  isUnrated: boolean;
  unratedReason?: string;
  qualityChecks: MccQualityCheckRule[];
  allQualityChecksPassed: boolean;
  
  // Modulo Economico Finanziario
  sector: MccSector;
  mol: number; // EBITDA
  mon: number; // EBIT
  variables: MccDiscriminantVariable[];
  economicScoreXb: number;
  economicClass: 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8' | 'F9' | 'F10' | 'F11' | 'UN';
  
  // Modulo Andamentale
  andamentaleScoreXb?: number;
  andamentaleClass?: 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7' | 'A8' | 'A9' | 'A10' | 'A11' | 'UN';
  
  // Valutazione Integrata Matrice (1..12)
  integratedClass: number | 'UN';
  
  // Aggiustamento Pregiudizievoli
  prejudicialNotchingDown: number; // 0, +2, +4
  
  // Rating Finale
  finalClass: number | 'UN'; // 1 .. 12 o UN
  finalFascia: 1 | 2 | 3 | 4 | 5 | 'UN'; // Fascia 1..5
  defaultProbability: number | null; // es. 0.33% (0.0033)
  
  // Raccordo SIMEST
  simestRatingValue: number; // 1..9 (o >9)
  simestGuaranteeRequired: string; // "0% (Esenzione)", "10%", "20% - 40%", "Non ammissibile (>9)"
  simestEligible: boolean;
}

export interface SavedMccRatingAnalysis {
  id: string;
  date: string;
  companyName: string;
  vatNumber: string;
  atecoCode: string;
  sector: MccSector;
  economicClass: string;
  finalClass: number | string;
  finalFascia: number | string;
  defaultProbability: number | null;
  simestRatingValue: number;
  input: MccRatingInput;
  result: MccRatingResult;
  notes?: string;
}

// ==================== CALCOLO DIMENSIONE D'IMPRESA (Racc. 2003/361/CE) ====================

export type EnterpriseRelationType = 'associata' | 'collegata';

// Tipo dichiarato dall'utente per una riga di RelatedEnterpriseInput: oltre a 'associata'/'collegata'
// (che determinano da sole l'esito individuale della riga) esiste 'nonAssociata', per una
// partecipazione sotto la soglia del 25% che DA SOLA non rileva ma può comunque contribuire al
// calcolo se legata (CompanySizePeerLink, legame >50%) ad altri soci sotto soglia con cui,
// sommata, supera le soglie (es. tre soci al 20% ciascuno ma collegati fra loro = gruppo al 60%).
export type DeclaredRelationType = EnterpriseRelationType | 'nonAssociata';

// Id speciale usato come parentId per indicare "impresa richiedente" (radice della rete di
// partecipazioni), quando una riga è direttamente associata/collegata all'impresa valutata.
export const COMPANY_SIZE_ROOT_ID = 'root';

export interface RelatedEnterpriseInput {
  id: string;
  name: string;
  // Tipo dichiarato dall'utente. Per i gruppi di soci collegati fra loro (vedi CompanySizePeerLink)
  // il tipo EFFETTIVO può essere ricalcolato in base alla quota combinata (vedi calculateCompanySize):
  // basta che UN membro del gruppo sia marcato 'collegata' perché l'intero gruppo sia trattato
  // come collegata al 100%, anche se le singole quote individuali sono sotto soglia.
  relationType: DeclaredRelationType;
  participationPercent: number; // rilevante per 'associata' (25-100) e 'nonAssociata' (0-24)
  employees: number;
  turnover: number; // €, fatturato annuo
  balanceSheetTotal: number; // €, totale di bilancio annuo
  // A quale nodo è collegata/associata QUESTA riga: COMPANY_SIZE_ROOT_ID (impresa richiedente)
  // oppure l'id di un'altra RelatedEnterpriseInput di questo stesso elenco (per modellare catene,
  // es. "C è associata di B, che è collegata all'impresa richiedente").
  parentId: string;
  // Impresa esente ex Art. 3 § 2 (università, investitore istituzionale pubblico, business angel,
  // società di capitale di rischio, ecc.): i suoi dati sono esclusi dal calcolo SE non è collegata
  // (tramite CompanySizePeerLink) ad altre imprese con cui, sommate, supera il 50% del genitore comune.
  isExemptEntity?: boolean;
}

// Legame dichiarato dall'utente tra due imprese associate/collegate CON LO STESSO parentId
// (soci diretti dello stesso genitore): le loro quote di partecipazione nel genitore comune si
// sommano per verificare se il gruppo, nel complesso, supera le soglie del 25%/50% (Art. 3 § 3
// Racc. 2003/361/CE — es. tre soci al 20% ciascuno ma collegati fra loro = gruppo che detiene il
// 60%). Il campo percent è solo documentale/di trasparenza (la quota di controllo reciproco
// dichiarata dall'utente, es. "B detiene il 70% di C"): non entra nel calcolo aggregato.
export interface CompanySizePeerLink {
  id: string;
  fromId: string;
  toId: string;
  percent: number;
}

export interface CompanySizeInput {
  companyName: string;
  ownEmployees: number;
  ownTurnover: number;
  ownBalanceSheetTotal: number;
  relatedEnterprises: RelatedEnterpriseInput[];
  peerLinks: CompanySizePeerLink[];
}

export type CompanySizeCategory = 'micro' | 'piccola' | 'media' | 'grande';

export interface CompanySizeBreakdownRow {
  id: string;
  source: string;
  relationType: 'richiedente' | EnterpriseRelationType;
  weight: number; // quota cumulata effettiva rispetto all'impresa richiedente (1 = 100%)
  employees: number;
  turnover: number;
  balanceSheetTotal: number;
  weightedEmployees: number;
  weightedTurnover: number;
  weightedBalanceSheetTotal: number;
  // Percorso leggibile che spiega perché la riga è inclusa (es. "collegata di Beta S.r.l."),
  // utile quando i dati arrivano da una catena di più livelli.
  includedVia: string;
  // Nodo genitore nella rete (COMPANY_SIZE_ROOT_ID o l'id di un'altra riga), e profondità dalla
  // richiedente (0 = richiedente stessa): usati per posizionare le righe nel diagramma ad albero.
  parentId: string;
  depth: number;
  // Quota LOCALE dichiarata rispetto al genitore diretto (solo per 'associata': la quota
  // combinata del gruppo di soci collegati fra loro, se presente), usata per etichettare il
  // singolo legame nel diagramma. Per 'collegata' non è tracciata una quota esatta (assunta
  // superiore al 50% o comunque di controllo), quindi il campo resta assente.
  localPercent?: number;
}

export interface CompanySizeExcludedRow {
  source: string;
  reason: string;
  // Nodo genitore a cui questa esclusione è agganciata e profondità raggiunta prima dello stop:
  // usati per disegnare il "ramo interrotto" nel diagramma ad albero.
  parentId: string;
  depth: number;
}

export interface CompanySizeResult {
  aggregatedEmployees: number;
  aggregatedTurnover: number;
  aggregatedBalanceSheetTotal: number;
  category: CompanySizeCategory;
  categoryLabel: string;
  employeesThresholdOk: { micro: boolean; piccola: boolean; media: boolean };
  financialThresholdOk: { micro: boolean; piccola: boolean; media: boolean };
  breakdown: CompanySizeBreakdownRow[];
  excluded: CompanySizeExcludedRow[];
}

export interface SavedCompanySizeAnalysis {
  id: string;
  date: string;
  companyName: string;
  vatNumber: string;
  category: CompanySizeCategory;
  categoryLabel: string;
  aggregatedEmployees: number;
  aggregatedTurnover: number;
  aggregatedBalanceSheetTotal: number;
  input: CompanySizeInput;
  result: CompanySizeResult;
  notes?: string;
}

// Richiesta del consulente/collaboratore al cliente di compilare (o aggiornare) il Calcolo
// Dimensione d'Impresa della propria azienda.
// - 'pending': il cliente sta compilando (calcolo bloccato lato consulente/collaboratore).
// - 'submitted': il cliente ha inviato la propria compilazione (salvata in
//   ManagedCompany.companySizeDraft, NON ancora in companySizeAnalysis) ma non è ancora il dato
//   ufficiale: il consulente/collaboratore la trova sbloccata in modifica, SENZA alcun addebito
//   di crediti aggiuntivo, per poterla verificare/correggere prima di confermarla — protegge da
//   un invio incompleto o scorretto da parte di un cliente inesperto.
// - 'confirmed': il consulente/collaboratore ha verificato e confermato (companySizeAnalysis è
//   ora il dato ufficiale, companySizeDraft viene svuotato). Il cliente mantiene da qui in poi un
//   accesso permanente in sola lettura (+ PDF), che segue anche eventuali revisioni successive.
// Il record viene rimosso da ManagedCompany.companySizeRequest SOLO quando il consulente annulla
// una richiesta ancora 'pending' o 'submitted' (revoca l'accesso, scarta l'eventuale bozza); una
// volta 'confirmed' resta stabilmente sull'azienda finché non parte una nuova richiesta.
export interface CompanySizeClientRequest {
  id: string;
  status: 'pending' | 'submitted' | 'confirmed';
  clientUserId: string;
  clientEmail: string;
  requestedByUserId: string;
  requestedByUserName: string;
  requestType: 'nuovo' | 'aggiornamento';
  createdAt: string;
  submittedAt?: string;
  confirmedAt?: string;
}

// Bozza "congelata" del Calcolo Dimensione d'Impresa, non ancora confermata in
// companySizeAnalysis. La sua semplice PRESENZA significa "compilazione sospesa, in attesa che
// qualcuno prema Riprendi compilazione" — sia che l'abbia congelata volontariamente chi la stava
// compilando (cliente durante 'pending', o consulente/collaboratore durante una modifica diretta)
// per interromperla e riprenderla più tardi, sia che sia il cliente ad averla inviata al
// consulente (companySizeRequest passa a 'submitted'): in ENTRAMBI i casi il form di chiunque la
// apra risulta in sola lettura (niente PDF, niente Conferma/Invio) finché non preme
// esplicitamente "Riprendi compilazione" — nessun addebito di crediti né alla sospensione né
// alla ripresa, stabile anche cambiando sessione/dispositivo. Viene svuotata non appena il
// calcolo è confermato/salvato definitivamente in companySizeAnalysis, o quando il consulente
// annulla la richiesta al cliente.
export interface CompanySizeDraft {
  input: CompanySizeInput;
  savedAt: string;
  savedByUserId: string;
  savedByUserName: string;
}

// Delega al cliente e sospensione/ripresa del Calcolo Rating MCC: stessa identica semantica di
// CompanySizeClientRequest/CompanySizeDraft sopra, applicata al Rating MCC.
export interface MccRatingClientRequest {
  id: string;
  status: 'pending' | 'submitted' | 'confirmed';
  clientUserId: string;
  clientEmail: string;
  requestedByUserId: string;
  requestedByUserName: string;
  requestType: 'nuovo' | 'aggiornamento';
  createdAt: string;
  submittedAt?: string;
  confirmedAt?: string;
}

export interface MccRatingDraft {
  input: MccRatingInput;
  savedAt: string;
  savedByUserId: string;
  savedByUserName: string;
}

// ==================== CREDIT MANAGEMENT & CONSUMPTION SYSTEM ====================

export type CreditOperationType = 
  | 'nuovo_calcolo_deminimis'
  | 'aggiorna_calcolo_deminimis'
  | 'nuovo_calcolo_mcc'
  | 'aggiorna_calcolo_mcc'
  | 'nuovo_calcolo_dimensione'
  | 'aggiorna_calcolo_dimensione'
  | 'richiesta_nuovo_calcolo_dimensione'
  | 'richiesta_aggiornamento_calcolo_dimensione'
  | 'richiesta_nuovo_calcolo_mcc'
  | 'richiesta_aggiornamento_calcolo_mcc'
  | 'nuova_simulazione_simest'
  | 'modifica_simulazione_simest'
  | 'nuova_checklist'
  | 'nuovo_calcolo_dnsh'
  | 'aggiorna_calcolo_dnsh'
  | 'richiesta_calcolo_dnsh'
  | 'nomina_collaboratore'
  | 'aggiornamento_manuale_admin'
  | 'ricarica_crediti_admin'
  | 'ricarica_crediti_stripe'
  | 'bonus_benvenuto_registrazione'
  | 'storno_crediti_errore';

export const DEFAULT_REGISTRATION_CREDITS = 500;

export interface CreditOperationInfo {
  cost: number;
  label: string;
  badge: string;
  description: string;
}

export const DEFAULT_CREDIT_COSTS: Record<CreditOperationType, number> = {
  nuovo_calcolo_deminimis: 50,
  aggiorna_calcolo_deminimis: 20,
  nuovo_calcolo_mcc: 80,
  aggiorna_calcolo_mcc: 30,
  nuovo_calcolo_dimensione: 50,
  aggiorna_calcolo_dimensione: 20,
  richiesta_nuovo_calcolo_dimensione: 15,
  richiesta_aggiornamento_calcolo_dimensione: 10,
  richiesta_nuovo_calcolo_mcc: 15,
  richiesta_aggiornamento_calcolo_mcc: 10,
  nuova_simulazione_simest: 120,
  modifica_simulazione_simest: 40,
  nomina_collaboratore: 80,
  nuova_checklist: 250,
  nuovo_calcolo_dnsh: 60,
  aggiorna_calcolo_dnsh: 20,
  richiesta_calcolo_dnsh: 15,
  ricarica_crediti_admin: 0,
  ricarica_crediti_stripe: 0,
  aggiornamento_manuale_admin: 0,
  bonus_benvenuto_registrazione: 0,
  storno_crediti_errore: 0
};

export const CONFIGURABLE_CREDIT_OPERATIONS: CreditOperationType[] = [
  'nuovo_calcolo_deminimis',
  'aggiorna_calcolo_deminimis',
  'nuovo_calcolo_mcc',
  'aggiorna_calcolo_mcc',
  'nuovo_calcolo_dimensione',
  'aggiorna_calcolo_dimensione',
  'richiesta_nuovo_calcolo_dimensione',
  'richiesta_aggiornamento_calcolo_dimensione',
  'richiesta_nuovo_calcolo_mcc',
  'richiesta_aggiornamento_calcolo_mcc',
  'nuova_simulazione_simest',
  'modifica_simulazione_simest',
  'nomina_collaboratore',
  'nuova_checklist',
  'nuovo_calcolo_dnsh',
  'aggiorna_calcolo_dnsh',
  'richiesta_calcolo_dnsh'
];

export const CREDIT_OPERATION_CONFIG: Record<CreditOperationType, CreditOperationInfo> = {
  nuovo_calcolo_deminimis: {
    cost: 50,
    label: 'Nuovo calcolo De Minimis',
    badge: '(50 crediti)',
    description: 'Avvio nuova analisi RNA e calcolo capienza De Minimis'
  },
  aggiorna_calcolo_deminimis: {
    cost: 20,
    label: 'Aggiorna calcolo De Minimis',
    badge: '(20 crediti)',
    description: 'Ricalcolo e aggiornamento visura aiuti di Stato'
  },
  nuovo_calcolo_mcc: {
    cost: 80,
    label: 'Nuovo calcolo Rating MCC',
    badge: '(80 crediti)',
    description: 'Inserimento e calcolo scoring Fondo di Garanzia MCC'
  },
  aggiorna_calcolo_mcc: {
    cost: 30,
    label: 'Aggiorna calcolo MCC',
    badge: '(30 crediti)',
    description: 'Aggiornamento bilanci o parametri andamentali MCC'
  },
  nuovo_calcolo_dimensione: {
    cost: 50,
    label: 'Nuovo calcolo Dimensione d\'Impresa',
    badge: '(50 crediti)',
    description: 'Classificazione Micro/Piccola/Media/Grande Impresa secondo la Racc. 2003/361/CE'
  },
  aggiorna_calcolo_dimensione: {
    cost: 20,
    label: 'Aggiorna calcolo Dimensione d\'Impresa',
    badge: '(20 crediti)',
    description: 'Ricalcolo della classificazione dimensionale con dati aggiornati'
  },
  richiesta_nuovo_calcolo_dimensione: {
    cost: 15,
    label: 'Richiesta nuovo calcolo al cliente',
    badge: '(15 crediti)',
    description: 'Invito al cliente a compilare autonomamente il Calcolo Dimensione d\'Impresa'
  },
  richiesta_aggiornamento_calcolo_dimensione: {
    cost: 10,
    label: 'Richiesta aggiornamento al cliente',
    badge: '(10 crediti)',
    description: 'Invito al cliente ad aggiornare autonomamente il Calcolo Dimensione d\'Impresa'
  },
  richiesta_nuovo_calcolo_mcc: {
    cost: 15,
    label: 'Richiesta nuovo calcolo al cliente',
    badge: '(15 crediti)',
    description: 'Invito al cliente a compilare autonomamente il Calcolo Rating MCC'
  },
  richiesta_aggiornamento_calcolo_mcc: {
    cost: 10,
    label: 'Richiesta aggiornamento al cliente',
    badge: '(10 crediti)',
    description: 'Invito al cliente ad aggiornare autonomamente il Calcolo Rating MCC'
  },
  nuova_simulazione_simest: {
    cost: 120,
    label: 'Nuova simulazione SIMEST',
    badge: '(120 crediti)',
    description: 'Simulazione completa Fondo 394/81 con verifica parametri'
  },
  modifica_simulazione_simest: {
    cost: 40,
    label: 'Modifica simulazione SIMEST',
    badge: '(40 crediti)',
    description: 'Modifica importi, parametri o opzioni di una simulazione SIMEST salvata'
  },
  nuova_checklist: {
    cost: 250,
    label: 'Crea nuova Check-list',
    badge: '(250 crediti)',
    description: 'Creazione nuovo fascicolo documentale con assegnazione e notifiche'
  },
  nuovo_calcolo_dnsh: {
    cost: 60,
    label: 'Nuova valutazione DNSH',
    badge: '(60 crediti)',
    description: 'Valutazione di ammissibilità dei cespiti (principio Do No Significant Harm) e generazione checklist documentale'
  },
  aggiorna_calcolo_dnsh: {
    cost: 20,
    label: 'Aggiorna valutazione DNSH',
    badge: '(20 crediti)',
    description: 'Modifica di una valutazione DNSH già salvata'
  },
  richiesta_calcolo_dnsh: {
    cost: 15,
    label: 'Richiedi valutazione al cliente',
    badge: '(15 crediti)',
    description: 'Invito al cliente a compilare autonomamente il questionario DNSH di un progetto'
  },
  nomina_collaboratore: {
    cost: 80,
    label: 'Nomina di un collaboratore',
    badge: '(80 crediti)',
    description: 'Nomina e abilitazione di un nuovo collaboratore di studio'
  },
  ricarica_crediti_admin: {
    cost: 0,
    label: 'Ricarica crediti Amministratore',
    badge: 'Ricarica',
    description: 'Ricarica crediti assegnata dall\'amministratore di sistema'
  },
  ricarica_crediti_stripe: {
    cost: 0,
    label: 'Ricarica Crediti Online (Stripe)',
    badge: '+Ricarica',
    description: 'Ricarica pacchetto crediti acquistato online con Stripe Checkout'
  },
  aggiornamento_manuale_admin: {
    cost: 0,
    label: 'Rettifica Amministratore',
    badge: 'Rettifica',
    description: 'Rettifica manuale saldo crediti effettuata da Amministratore'
  },
  bonus_benvenuto_registrazione: {
    cost: 0,
    label: 'Bonus Benvenuto Registrazione',
    badge: '+500 crediti',
    description: 'Accredito automatico di benvenuto di 500 crediti alla nuova registrazione dello Studio'
  },
  storno_crediti_errore: {
    cost: 0,
    label: 'Ripristino Crediti (Operazione Non Riuscita)',
    badge: 'Ripristino',
    description: 'Ripristino automatico dei crediti a seguito di operazione non andata a buon fine'
  }
};

export interface CreditTransaction {
  id: string;
  consultantId: string;           // ID del consulente a cui appartiene il portafoglio
  consultantName: string;         // Denominazione del consulente
  performedByUserId: string;      // ID utente effettivo che ha premuto l'azione
  performedByUserName: string;    // Nome utente effettivo
  performedByUserRole: UserRole;  // Ruolo dell'utente ('consulente' | 'collaboratore')
  isCollaborator: boolean;        // True se l'azione è stata eseguita da un collaboratore
  collaboratorName?: string;      // Nome del collaboratore (se applicabile)
  operation: CreditOperationType; // Tipo di operazione
  operationLabel: string;         // Etichetta testuale dell'operazione
  creditsCost: number;            // Costo in crediti (5, 2, 8, 3, 12, 4, 25)
  remainingCredits: number;       // Saldo crediti del consulente dopo la deduzione
  companyName?: string;           // Eventuale azienda cliente associata
  companyVat?: string;            // P.IVA / CF azienda
  date: string;                   // Data e ora ISO
  notes?: string;                 // Note o causale (es. "Ricarica manuale Admin", ecc.)
  expiresAt?: string;             // Data di scadenza a 36 mesi (per accrediti/ricariche)
  lotId?: string;                 // ID del lotto di crediti associato
  hasInvoice?: boolean;           // True se e' stata caricata una copia di cortesia della fattura (PDF)
  invoiceFileName?: string;       // Nome del file PDF caricato, per mostrarlo nel registro
}

export type CreditSourceType = 
  | 'iscrizione'         // Accredito benvenuto di default alla registrazione (es. 500 crediti)
  | 'acquisto'           // Acquisto pacchetto crediti da listino
  | 'omaggio'            // Omaggio promozionale o speciale
  | 'ricarica_admin'     // Ricarica assegnata dall'Amministratore
  | 'storno_ripristino'  // Ripristino/storno crediti
  | 'altro';

export interface CreditLot {
  id: string;
  consultantId: string;           // ID del consulente proprietario
  initialCredits: number;         // Crediti originari del lotto
  remainingCredits: number;       // Crediti ancora disponibili da questo lotto
  creditedAt: string;             // Data ISO di accredito
  expiresAt: string;              // Data ISO di scadenza (esattamente 36 mesi dopo creditedAt)
  sourceType: CreditSourceType;   // Tipologia di accredito (acquisto, omaggio, iscrizione, ecc.)
  description: string;            // Descrizione es. "Bonus Benvenuto Registrazione", "Ricarica pacchetto 1000 crediti"
  notes?: string;
  isExpired?: boolean;            // Contrassegno se scaduto
}

export interface ExpiringCreditsSummary {
  hasExpiringCredits: boolean;
  totalExpiringCredits: number;
  expiringLots: CreditLot[];
  soonestExpiryDate: string | null;
  minDaysRemaining: number | null;
  allLots: CreditLot[];
}

// ==================== STRIPE CREDIT TOP-UP SYSTEM ====================

export interface CreditPackage {
  id: string;
  name: string;
  credits: number;
  priceEuros: number;
  vatRatePercent: number; // 22%
  popular?: boolean;
  badge?: string;
  savingsBadge?: string;
  description: string;
  highlightFeatures?: string[];
}

export interface StripeConfigResponse {
  success: boolean;
  isConfigured: boolean;
  publishableKey?: string;
  packages: CreditPackage[];
  mode?: 'live_stripe' | 'test_stripe' | 'unconfigured';
  message?: string;
}

export interface CreateCheckoutSessionRequest {
  packageId: string;
  consultantId: string;
  consultantEmail: string;
  consultantName?: string;
  successUrl?: string;
  cancelUrl?: string;
}

export interface CreateCheckoutSessionResponse {
  success: boolean;
  url?: string;
  sessionId?: string;
  isSimulated?: boolean;
  requiresSecretKey?: boolean;
  publishableKey?: string;
  error?: string;
  message?: string;
}



