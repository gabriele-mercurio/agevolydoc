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
  // Codice fiscale quando è diverso dalla P.IVA (ditte individuali: quello del titolare). Gli aiuti
  // RNA sono registrati sul codice fiscale, quindi il De Minimis cerca con entrambi.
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
  canCreateChecklists: boolean;          // Creare Check-list documentali (se no, pulsante "Nuova Check List" disabilitato)
  canEditChecklistSettings: boolean;     // Modificare le Impostazioni delle Check-list (se no, link "Modifica checklist & Gestione Email clienti" disabilitati)
  canManageChecklistDocuments: boolean;  // Aggiungere, modificare ed eliminare documenti dalle Check-list (se no, pulsanti aggiungi/elimina/obbligatorio/firma disabilitati)
  canVerifyChecklistDocuments: boolean;  // Verificare i documenti delle Check-list (se no, i check box "Verifica" sono disabilitati)
}

export interface AppUser {
  id: string; // Coincide con l'uid Firebase Auth
  email: string;
  name: string;
  role: UserRole;
  phone?: string; // telefono (es. del commerciale, riportato nei contratti)
  // Solo personale (admin, consulente, tecnico): dipendente di EDI Consulting sì/no. Assente = non indicato.
  isEmployee?: boolean;
  assignedCompanyVat?: string; // Per gli utenti 'client': P.IVA/CF dell'azienda associata
  assignedCompanyName?: string; // Per gli utenti 'client': Denominazione azienda associata
  // Cliente di più aziende (stessa email): all'accesso sceglie l'azienda. Il primo elemento vale anche
  // come assignedCompanyVat/Name per i clienti creati prima (vedi clientCompanies in accessControl).
  assignedCompanies?: Array<{ vat: string; name: string }>;
  assignedChecklistIds?: string[]; // IDs delle check-list a cui il cliente o il tecnico ha accesso
  createdByUserId?: string; // ID dell'utente che ha creato l'account
  status?: 'attivo' | 'sospeso';
  createdAt: string;
  lastLoginAt?: string;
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

// Chi ha salvato un calcolo e quando: impostato da App.tsx al salvataggio, mostrato negli elenchi
// dei calcoli (vedi CalculationsRegistry). Assente sui calcoli salvati prima che venisse introdotto.
export interface CalculationAuthorStamp {
  savedAt?: string; // Data e ora ISO
  savedById?: string;
  savedByName?: string;
}

export interface SavedSimestAnalysis extends CalculationAuthorStamp {
  id: string;
  date: string;
  // savedAt (da CalculationAuthorStamp) ordina i progetti dal più recente. Assente sulle voci legacy
  // mai più toccate dopo la migrazione a mappa (vedi `simestAnalyses` su ManagedCompany) — quelle
  // mantengono l'ordine originale dell'array.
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

export interface DocumentAttachedFile {
  name: string;
  size?: number;
  type?: string;
  uploadedAt: string;
  uploadedBy?: string;
  dataUrl?: string; // File incorporato nel documento (data URL): i caricamenti storici
  // File in Firebase Storage (es. la visura camerale): percorso e indirizzo per scaricarlo. L'indirizzo
  // contiene un token non indovinabile e sta solo in documenti già protetti dalle regole Firestore.
  storagePath?: string;
  url?: string;
  // File su un cloud collegato dall'amministratore (Google Drive o Dropbox, vedi server.ts,
  // ARCHIVIAZIONE DEI DOCUMENTI): si apre solo tramite il server (openAttachedFile), che controlla
  // l'accesso alla fase o all'azienda.
  provider?: 'google_drive' | 'dropbox';
  externalId?: string;
  externalChecklistId?: string; // fase per cui il file è stato caricato
  isP7m?: boolean; // Se il file è firmato digitalmente in formato CAdES .p7m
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
  sourceItemId?: string; // documento del modello del bando da cui è nato (per proporre le modifiche)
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
  // Nuova fase che eredita l'assegnatario dalla fase precedente dello stesso progetto (lo verificano
  // le regole Firestore: così anche un consulente può aprirla già assegnata).
  assigneeInheritedFromPhaseId?: string;
  // Cartella della fase sul cloud in cui sono stati salvati i file (la scrive il server): `ref` è
  // l'id su Google Drive o il percorso su Dropbox; `url` per aprirla nel browser, se disponibile.
  storageFolder?: { provider: 'google_drive' | 'dropbox'; ref: string; url?: string };
  name: string; // Nome Check-list
  projectName: string; // Nome del Bando / Progetto
  projectPhase?: string; // Fase del progetto (Domanda, Erogazione Intermedia, Erogazione Finale, Altro...)
  companyVat?: string; // P.IVA/CF dell'azienda associata
  companyName?: string; // Nome azienda
  // Consulenti dell'azienda (creatore + assegnati dall'admin), copiati qui perché le regole
  // Firestore non possono leggere l'azienda da una query: entrano in visibleToUserIds.
  companyConsultantIds?: string[];
  bandoId?: string; // bando del progetto (le fasi partono dal suo modello)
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
  // Fase di un progetto (vedi ProjectRecord): la check-list è la lista documentale di quella fase.
  projectId?: string;
  phaseType?: ProjectPhaseType;
}

// ==================== PROGETTI (ciclo di vita, vedi utils/projectLifecycle.ts) ====================

export type ProjectPhaseType = 'domanda' | 'rendicontazione_intermedia' | 'rendicontazione_finale' | 'altro';

export type ProjectStatus =
  | 'elaborazione_domanda'
  | 'attesa_esito_domanda'
  | 'domanda_approvata'
  | 'elaborazione_rendicontazione'        // con statusNumber: prima, seconda, ...
  | 'attesa_erogazione'                   // con statusNumber
  | 'parzialmente_erogato'
  | 'elaborazione_rendicontazione_finale'
  | 'attesa_erogazione_finale'
  | 'chiuso_positivo'
  | 'chiuso_negativo';

/** Una fase del progetto; la sua lista documentale è la check-list con lo stesso id. */
export interface ProjectPhase {
  id: string;
  type: ProjectPhaseType;
  number?: number;       // rendicontazioni intermedie: 1, 2, 3...
  label: string;         // "Domanda", "Prima rendicontazione", "Integrazioni"...
  openedAt: string;
  openedById: string;
  openedByName: string;
  closedAt?: string;
  closedById?: string;
  closedByName?: string;
}

export interface ProjectAmounts {
  // Domanda: investimento presentato; approvazione: importo del progetto ammesso; rendicontazione:
  // importo rendicontato (confrontato in percentuale con l'importo approvato).
  investment?: number;
  contribution?: number;
  financing?: number;
  esl?: number;         // ESL (equivalente sovvenzione lordo), facoltativo: base di calcolo dei contratti
}

/** Importi registrati da un'azione (chi e quando). */
export interface ProjectAmountRecord extends ProjectAmounts {
  at: string;
  byId: string;
  byName: string;
  // Ultima correzione dell'amministratore: at/by restano quelli della registrazione, così l'ordine dei passi non cambia.
  correctedAt?: string;
  correctedById?: string;
  correctedByName?: string;
}

/** Evento della cronologia del progetto (fasi aperte/chiuse, approvazione, erogazioni, sblocchi). */
export interface ProjectEvent {
  at: string;
  byId: string;
  byName: string;
  text: string;
}

export interface ProjectUploadNotify {
  enabled: boolean;
  email?: string;            // indirizzo a cui arriva l'avviso (resta salvato anche disattivando)
  changedAt?: string;
  changedById?: string;
  changedByName?: string;
}

export interface ProjectRecord {
  id: string;
  title: string;          // bando / progetto
  bandoId?: string;       // bando ingegnerizzato da cui partono le check-list delle fasi
  // Contratto dell'azienda a cui il progetto si riferisce (facoltativo; lo scelgono admin e consulenti).
  // Il numero è copiato qui perché chi non legge i contratti (tecnici) lo veda comunque.
  contractId?: string;
  contractNumber?: string;
  companyVat: string;
  companyName: string;
  createdAt: string;
  createdById: string;
  createdByName: string;
  status: ProjectStatus;
  statusNumber?: number;  // per gli stati numerati (N-esima rendicontazione / erogazione)
  phases: ProjectPhase[];
  submitted?: ProjectAmountRecord;                       // domanda presentata
  approved?: ProjectAmountRecord;                        // domanda approvata (bloccati)
  reportRequests?: Record<string, ProjectAmountRecord>;  // chiave "1", "2"... o "finale"
  disbursements?: Record<string, ProjectAmountRecord>;   // stesse chiavi (bloccati)
  // Sblocchi concessi dall'amministratore: finché valgono, quegli importi si possono correggere.
  approvedUnlocked?: boolean;
  unlockedDisbursements?: string[];
  closure?: { outcome: 'positivo' | 'negativo'; reason?: string; at: string; byId: string; byName: string };
  // Email quando un cliente carica un documento in una fase del progetto (di default disattivata;
  // la impostano admin e consulenti dalla testata del progetto, la invia il server).
  uploadNotify?: ProjectUploadNotify;
  events: ProjectEvent[];
  visibleToUserIds: string[]; // tecnici con almeno una fase assegnata + consulenti dell'azienda (l'admin legge per ruolo)
  updatedAt: string;
}

// ---------------------------------------------------------------------------------------------
// CONTRATTI (vedi utils/contracts.ts e utils/contractPdf.ts)
// ---------------------------------------------------------------------------------------------

export type ContractType = 'bando_singolo';
export type ContractStatus = 'creato' | 'proposta' | 'accettato' | 'firmato' | 'pagato';

/** Base su cui si calcola la percentuale dei moduli 2 e 3. */
export type ContractFeeBase = 'importo_progetto' | 'esl' | 'fondo_perduto' | 'finanziamento';

/**
 * Scaglione progressivo: la percentuale si applica alla parte della base che cade nello
 * scaglione. L'ultimo scaglione non ha limite (upTo assente). Una percentuale unica è un solo
 * scaglione senza limite.
 */
export interface ContractFeeTier {
  upTo?: number;
  percent: number;
}

export interface ContractFeeRule {
  base: ContractFeeBase;
  tiers: ContractFeeTier[];
}

export interface ContractAddress {
  name: string;
  address?: string;
  postalCode?: string;
  city?: string;
  province?: string;
}

export interface ContractEvent {
  at: string;
  byId: string;
  byName: string;
  text: string;
}

export interface ContractRecord {
  id: string;
  number: string;              // es. A07226 (progressivo + anno)
  type: ContractType;
  status: ContractStatus;
  date: string;                // data del contratto (aaaa-mm-gg)
  companyId: string;
  companyVat: string;
  companyName: string;
  recipient: ContractAddress & { phone?: string };   // destinatario dell'offerta
  contact: { name: string; email?: string; phone?: string };  // referente dell'azienda
  salesUserId: string;         // commerciale: consulente o admin che ha fatto il contratto
  salesName: string;
  salesEmail?: string;
  salesPhone?: string;
  bandoId?: string;            // bando dall'elenco dei bandi, oppure solo il titolo scritto a mano
  bandoTitle: string;
  projectAmount?: number;      // importo atteso del progetto
  module1Fee: number;          // Modulo 1: compenso fisso (IVA esclusa)
  module23Rules: ContractFeeRule[]; // Moduli 2 e 3: una condizione economica comune
  conditions: { validity: string; payment: string; delays?: string; exclusions: string };
  billing: ContractAddress & { taxCode?: string; pec?: string; recipientCode?: string };
  signature: 'autografa' | 'digitale';
  signerName?: string;         // firma digitale: nome e cognome di chi firma per l'azienda
  clientSignedPdf?: DocumentAttachedFile;
  fullySignedPdf?: DocumentAttachedFile;
  events: ContractEvent[];
  visibleToUserIds: string[];  // il commerciale (l'admin legge tutto)
  createdAt: string;
  createdById: string;
  createdByName: string;
  updatedAt: string;
  _deleted?: boolean;
}

// ---------------------------------------------------------------------------------------------
// BANDI (vedi utils/bandi.ts e utils/incentiviScheda.ts)
// ---------------------------------------------------------------------------------------------

/**
 * Dati della scheda di Incentivi Italia, così come la scheda li riporta (testo, senza
 * interpretazioni): un campo che la scheda non ha resta assente.
 */
export interface BandoScheda {
  title?: string;
  rnaCode?: string;          // COD Incentivo RNA
  rnaAlignmentId?: string;   // Id Allineamento RNA
  bandoId?: string;          // ID Bando
  car?: string;              // CAR
  openingDate?: string;      // gg/mm/aaaa
  closingDate?: string;      // gg/mm/aaaa
  notes?: string;
  lastUpdate?: string;       // "Ultimo aggiornamento" della scheda
  whatIs?: string;           // Cos'è
  whoFor?: string;           // A chi si rivolge
  whatProvides?: string;     // Cosa prevede
  objective?: string;        // Obiettivo - Finalità
  supportForm?: string;      // Forma agevolazione
  eligibleCosts?: string;    // Costi ammessi
  eligibleSpend?: string;    // Spesa ammessa (min-max)
  grantableAid?: string;     // Agevolazione concedibile (min-max)
  subjectType?: string;      // Tipologia soggetto
  companySize?: string;      // Dimensione
  sectors?: string;          // Settore attività
  ateco?: string;
  regions?: string;
  municipalities?: string;   // Comuni
  specialArea?: string;      // Ambito territoriale speciale
  otherFeatures?: string;    // Altre caratteristiche
  manager?: string;          // Soggetto gestore
  primaryLegalBasis?: string;
  secondaryLegalBasis?: string;
  implementingAct?: string;  // Provvedimento attuativo
  officialJournal?: string;  // Riferimenti Gazzetta Ufficiale
  allocation?: string;       // Stanziamento incentivo
  referenceSite?: string;    // Sito di riferimento (indirizzo completo)
}

/** Fasi di progetto che hanno una check-list modello nel bando (un modello per tutte le intermedie). */
export type BandoPhaseKey = 'domanda' | 'rendicontazione_intermedia' | 'rendicontazione_finale';

export interface BandoRecord {
  id: string;
  title: string;
  sourceUrl?: string;        // scheda di Incentivi Italia da cui è stato caricato
  scheda?: BandoScheda;
  schedaReadAt?: string;     // quando la scheda è stata letta l'ultima volta
  schedaEditedAt?: string;   // ultima modifica a mano dei dati (nome o scheda)
  schedaEditedByName?: string;
  deadline?: string;         // scadenza (aaaa-mm-gg): la "Data chiusura" della scheda, modificabile
  // Fasi con una check-list modello (i modelli stanno in bandi/{id}/templates/{fase})
  templatePhases?: BandoPhaseKey[];
  createdAt: string;
  createdById: string;
  createdByName: string;
  updatedAt: string;
  _deleted?: boolean;
}

/** Check-list modello di un bando per una fase. */
export interface BandoTemplate {
  phase: BandoPhaseKey;
  items: ChecklistCustomTemplateItem[];
  updatedAt: string;
  updatedByName?: string;
}

export type BandoChangeKind = 'added' | 'removed' | 'modified';

/** Una differenza tra la check-list di una fase chiusa e il modello del bando. */
export interface BandoChange {
  id: string;
  kind: BandoChangeKind;
  templateItemId?: string;               // documento del modello (tolto o modificato)
  item?: ChecklistCustomTemplateItem;    // documento come risulta nella fase (aggiunto o modificato)
  before?: ChecklistCustomTemplateItem;  // documento com'era nel modello (tolto o modificato)
  fields?: string[];                     // campi cambiati (modificato)
  status: 'pending' | 'accepted' | 'ignored';
  decidedAt?: string;
  decidedByName?: string;
}

/** Modifiche proposte al modello del bando da una fase (alla chiusura o prima, con "Proponi al modello"). */
export interface BandoProposal {
  id: string;
  bandoId: string;
  phase: BandoPhaseKey;
  projectId: string;
  projectTitle: string;
  companyName: string;
  checklistId: string;
  checklistName: string;
  closedAt: string;        // quando è stata inviata (alla chiusura della fase o prima)
  closedByName: string;
  beforeClosing?: boolean; // inviata dalla fase ancora aperta
  technicianNames?: string;
  changes: BandoChange[];
  createdAt: string;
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

// Dati anagrafici dell'azienda (finestra "Dati anagrafici" della card): facoltativi, si aggiungono
// dopo la creazione. I contatti con email vengono proposti negli inviti ai clienti.
export type CompanySiteType = 'sede_legale' | 'unita_locale';

export interface CompanySite {
  id: string;
  type: CompanySiteType;
  address: string;
  postalCode?: string; // CAP
  city: string; // Comune
  province?: string; // Sigla della provincia (es. MI)
  region: string;
}

export interface CompanyContact {
  id: string;
  name: string;
  role?: string;
  phone?: string;
  email?: string;
}

// Titolari effettivi dell'impresa (D.Lgs. 231/2007, art. 20: la persona fisica che possiede o controlla
// l'ente, di norma con oltre il 25% del capitale o dei voti). Elenco facoltativo dei Dati anagrafici,
// solo per il personale: contiene dati personali e del documento d'identità.
export type BeneficialOwnerControl = 'diretto' | 'indiretto' | 'altro';
export type BeneficialOwnerIdDocType = 'carta_identita' | 'passaporto' | 'patente' | 'altro';

export interface BeneficialOwner {
  id: string;
  name: string;              // Nome e cognome
  fiscalCode?: string;       // Codice fiscale (16 caratteri)
  birthDate?: string;        // aaaa-mm-gg
  birthPlace?: string;       // Luogo di nascita (comune o Stato)
  citizenship?: string;      // Cittadinanza
  residence?: string;        // Residenza: indirizzo completo
  role?: string;             // Ruolo (es. Socio, Amministratore unico)
  sharePercent?: number;     // Quota di partecipazione, da 0 a 100
  controlType?: BeneficialOwnerControl; // Titolarità diretta, indiretta (tramite altre società) o altro controllo
  idDocType?: BeneficialOwnerIdDocType;
  idDocNumber?: string;
  idDocExpiry?: string;      // aaaa-mm-gg
}

/** Fase del funnel di vendita di un'azienda del portfolio (vedi utils/salesFunnel). */
export type SalesStage = 'prospect' | 'lead' | 'negotiation' | 'client';

export interface ManagedCompany {
  id: string;
  companyName: string;
  vatNumber: string;
  // Codice fiscale dell'impresa se diverso dalla P.IVA (ditte individuali: 16 caratteri del titolare).
  // Dai Dati anagrafici o dalla visura; il De Minimis cerca gli aiuti RNA con P.IVA e codice fiscale.
  fiscalCode?: string;
  // Consulenti a cui l'amministratore ha assegnato l'azienda (oltre a chi l'ha creata): la vedono
  // loro e l'admin. Li cambia solo l'admin (anche nelle regole Firestore).
  assignedConsultantIds?: string[];
  // File di documenti societari eliminati dall'anagrafica (nome + data di caricamento): non vanno più
  // riportati in anagrafica né nei nuovi progetti, anche se restano nelle fasi che li avevano.
  removedMasterFiles?: Array<{ name: string; uploadedAt: string }>;
  // Funnel di vendita: la fase la cambiano solo admin e consulenti (anche nelle regole Firestore).
  salesStage?: SalesStage;
  salesStageChangedAt?: string;
  salesStageChangedById?: string;
  salesStageChangedByName?: string;
  city?: string;
  province?: string;
  atecoCode?: string;
  // True once the user has manually corrected the ATECO code on this company: a later automatic
  // lookup (RNA, registro imprese) must never silently overwrite it again with fresh external data.
  atecoManuallySet?: boolean;
  legalForm?: string;
  atecoDescription?: string; // Descrizione ATECO 2025 del codice (dati anagrafici)
  pec?: string;
  recipientCode?: string; // Codice destinatario SDI per la fatturazione elettronica
  sites?: CompanySite[];
  contacts?: CompanyContact[];
  beneficialOwners?: BeneficialOwner[]; // Titolari effettivi (Dati anagrafici)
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
  // Ultimo calcolo De Minimis (ricerca RNA o modifica degli aiuti): quando e da chi. Il De Minimis
  // non ha record propri, quindi l'elenco dei calcoli si basa su questi campi.
  deMinimisCalculatedAt?: string;
  deMinimisCalculatedById?: string;
  deMinimisCalculatedByName?: string;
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
  mccRatingAnalysis?: SavedMccRatingAnalysis;
  mccRatingHistory?: SavedMccRatingAnalysis[];
  companySizeAnalysis?: SavedCompanySizeAnalysis;
  // Simulazioni "Internazionalizzazione - Regione Toscana 2026", per id: si scrivono una alla volta
  // (updateDoc con chiave puntata), mai l'intero oggetto. Vedi utils/toscanaInternaz.ts.
  toscanaInternazSimulations?: Record<string, ToscanaInternazSimulation>;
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
  // Presenti solo mentre un calcolo è "in corso" per questa azienda: impediscono a un altro
  // utente di avviare la stessa operazione in parallelo (e quindi di sovrascrivere il lavoro
  // dell'altro). Rimossi al salvataggio.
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
  // Tecnici a cui admin o consulenti hanno assegnato l'azienda direttamente, anche senza progetti
  // (vedono l'azienda; i progetti solo nelle fasi a cui sono assegnati). Vedi setCompanyTechnicians.
  assignedTechnicianIds?: string[];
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

export interface SavedMccRatingAnalysis extends CalculationAuthorStamp {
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

export interface SavedCompanySizeAnalysis extends CalculationAuthorStamp {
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
//   ufficiale: il consulente/collaboratore la trova sbloccata in modifica, per poterla
//   verificare/correggere prima di confermarla — protegge da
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
// esplicitamente "Riprendi compilazione", stabile anche cambiando sessione/dispositivo. Viene svuotata non appena il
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

// ---------------------------------------------------------------------------------------------
// ESTRATTI CONTO DEI COMPENSI (vedi utils/compensation.ts)
// ---------------------------------------------------------------------------------------------

export type StatementStatus = 'bozza' | 'emesso' | 'pagato';

/** Voce di un estratto conto emesso: copia del compenso al momento dell'emissione. */
export interface StatementItem {
  creditId: string;
  at: string;
  description: string;
  contractNumber: string;
  companyName: string;
  projectTitle?: string;
  amount: number;
}

export interface CompensationStatement {
  id: string;
  number?: string;            // EC001/2026, assegnato all'emissione
  userId: string;
  userName: string;
  status: StatementStatus;
  creditIds: string[];        // compensi inclusi (in bozza si leggono dal calcolo aggiornato)
  items?: StatementItem[];    // congelati all'emissione
  total?: number;
  createdAt: string;
  createdById: string;
  createdByName: string;
  issuedAt?: string;
  paidAt?: string;
  updatedAt: string;
}

/** Percentuali di un compenso (somma 100). */
export interface CompensationShares {
  organization: number;
  sales: number;                  // commerciale del contratto
  technician: number;             // assegnatario della fase che fa maturare il compenso
  applicationTechnician: number;  // assegnatario della Domanda
}

/** Piano dei compensi: vale per i compensi che maturano dal giorno validFrom (aaaa-mm-gg) in poi. */
export interface CompensationPlan {
  id: string;
  validFrom: string;
  fixed: CompensationShares;      // Modulo 1
  variable: CompensationShares;   // Moduli 2 e 3
  createdAt: string;
  createdById: string;
  createdByName: string;
}

// ---------------------------------------------------------------------------------------------
// SIMULAZIONE INTERNAZIONALIZZAZIONE - REGIONE TOSCANA 2026 (vedi utils/toscanaInternaz.ts)
// ---------------------------------------------------------------------------------------------

export type ToscanaInternazRequirement =
  | 'attiva' | 'iscritta' | 'operante_toscana' | 'nessuna_procedura' | 'durc'
  | 'no_intestazioni_fiduciarie' | 'polizza_catastrofale' | 'progetto_toscana';

/** Voci di un bilancio approvato chieste dalla simulazione Toscana (euro; vuote se non indicate). */
export interface ToscanaInternazBalance {
  year?: number;
  creditiSoci?: number;        // Attivo A) Crediti verso soci per versamenti dovuti
  patrimonioNetto?: number;    // Passivo A) Patrimonio netto
  valoreProduzione?: number;   // CE A) Totale valore della produzione
  ricavi?: number;             // CE A.1) Ricavi delle vendite e delle prestazioni
  costiProduzione?: number;    // CE B) Totale costi della produzione
  ammortamenti?: number;       // CE B.10) Totale ammortamenti e svalutazioni
}

export interface ToscanaInternazFinancials {
  last: ToscanaInternazBalance;      // ultimo bilancio approvato
  previous: ToscanaInternazBalance;  // penultimo bilancio approvato
}

/**
 * Costi del progetto da simulare (euro). Le voci spuntate sono in selected; gli id non contengono punti.
 * Personale e spese generali non si indicano: sono forfettari (utils/toscanaInternaz.ts).
 */
export interface ToscanaInternazCosts {
  selected: string[];               // voci spuntate (Servizi all'internazionalizzazione e servizi qualificati)
  amounts: Record<string, number>;  // importo per voce spuntata (assente se non indicato)
}

/** Risposte per il punteggio in graduatoria (vedi utils/toscanaInternaz.ts); assenti finché non date. */
export interface ToscanaInternazScoring {
  emergingMarkets?: 'si' | 'no';                     // inserimento o consolidamento in mercati emergenti
  emergingMarketsList?: string[];                    // se sì: mercati scelti (TOSCANA_EMERGING_MARKETS)
  extraUeCountries?: 'nessuno' | 'uno' | 'due_o_piu'; // se no: Paesi extra-UE coinvolti
  extraUeExportShare?: 'fino_20' | 'da_20_a_40' | 'oltre_40'; // se 1 o più Paesi: quota di fatturato export extra-UE
  youthOrFemale?: 'si' | 'no';                       // impresa giovanile o femminile
  legalityAndGender?: 'si' | 'no';                   // rating di legalità e certificazione parità di genere
  province?: string;                                 // sigla della provincia toscana del comune di svolgimento
  comune?: string;
  hiring?: string[];                                 // incrementi dei dipendenti a tempo indeterminato (TOSCANA_HIRING_OPTIONS)
}

export interface ToscanaInternazSimulation extends CalculationAuthorStamp {
  id: string;
  createdAt: string;
  atecoCode: string;               // ATECO 2025 (00.00.00); di default quello dei Dati anagrafici
  atecoDescription?: string;
  size: CompanySizeCategory | '';  // di default quella dell'ultimo calcolo Dimensione d'Impresa
  sizeFromCalculation: boolean;    // la dimensione viene dal calcolo (non scelta a mano)
  requirements: Partial<Record<ToscanaInternazRequirement, boolean>>;
  eligible: boolean;               // esito dei criteri di ammissibilità al salvataggio
  notes?: string;
  financials?: ToscanaInternazFinancials; // dati di bilancio (facoltativi), chiesti se ammissibile
  deMinimisAvailable?: number;     // De Minimis disponibile (euro); di default la capienza dell'ultimo calcolo
  costs?: ToscanaInternazCosts;    // costi del progetto da simulare
  scoring?: ToscanaInternazScoring; // risposte per il punteggio in graduatoria
}
