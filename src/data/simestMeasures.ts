import { SimestMeasure } from '../types';

export const SIMEST_MEASURES: Record<string, SimestMeasure> = {
  transizione_digitale_ecologica: {
    id: 'transizione_digitale_ecologica',
    title: 'Transizione Digitale o Ecologica',
    subtitle: 'Finanziamento per investimenti in digitalizzazione e sostenibilità ambientale',
    maxAmount: 2500000, // fino a 2.500.000 per PMI (5.000.000 per Grandi Imprese / MidCap)
    maxRevenuePercent: 35, // 35% del fatturato medio degli ultimi due bilanci
    minAmount: 10000,
    description: 'Supporta le aziende esportatrici che intendono realizzare investimenti per la transizione digitale e/o ecologica.',
    eligibleExpenses: [
      'Spese per investimenti digitali (software, licenze, AI, big data, cybersecurity, piattaforme CRM/ERP)',
      'Spese per efficientamento energetico, impianti fotovoltaici e sostenibilità ambientale',
      'Consulenze specialistiche e studi di fattibilità per transizione verde e digitale',
      'Formazione del personale su tecnologie abilitanti e sostenibilità',
      'Spese di promozione internazionale correlate ai nuovi prodotti sostenibili/digitali',
    ],
    maxDurationMonths: 72, // 6 anni
    preAmortizationMonths: 24, // 2 anni
    baseGrantPercentage: 0.0, // fondo perduto base default 0%
    maxGrantPercentage: 0.40, // fino al 40% con Mezzogiorno / Giovani / ESG
    maxGrantCeiling: 100000, // massimale fondo perduto (o fino al limite De Minimis)
    exportTurnoverRequiredPercent: 10, // 10% fatturato estero medio biennio
    minYearsActivity: 2, // 2 bilanci depositati
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
  fiere_eventi_internazionali: {
    id: 'fiere_eventi_internazionali',
    title: 'Fiere ed Eventi Internazionali',
    subtitle: 'Partecipazione a fiere, mostre ed eventi internazionali in Italia o all\'estero.',
    maxAmount: 500000,
    maxRevenuePercent: 20, // 20% del fatturato medio
    minAmount: 10000,
    description: 'Sostiene la partecipazione di imprese a un massimo di 3 eventi/fiere internazionali (in presenza o virtuali) di carattere internazionale, anche in Italia, compresi eventi B2B e missioni di sistema.',
    eligibleExpenses: [
      'Affitto area espositiva, quote di iscrizione e allestimento stand fieristico',
      'Spese per servizi di interpretariato, hostess e traduzioni',
      'Spese di trasporto campionari e logistica espositiva',
      'Consulenze esterne per matchmaking B2B e marketing fieristico',
      'Spese promozionali e campagne digital marketing dedicate alla fiera',
    ],
    maxDurationMonths: 48, // 4 anni
    preAmortizationMonths: 12, // 1 anno
    baseGrantPercentage: 0.0,
    maxGrantPercentage: 0.40,
    maxGrantCeiling: 100000,
    exportTurnoverRequiredPercent: 0, // aperto anche con 0% export per spingere l'avvio
    minYearsActivity: 1, // 1 bilancio depositato
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'GrandeImpresa', 'StartupInnovativa'],
  },
  ecommerce: {
    id: 'ecommerce',
    title: 'E-Commerce per i Mercati Esteri',
    subtitle: 'Sviluppo di piattaforme e-commerce proprietarie o adesione a marketplace internazionali.',
    maxAmount: 500000, // 500k per piattaforma propria, 300k per marketplace
    maxRevenuePercent: 20,
    minAmount: 10000,
    description: 'Finanzia la creazione o il potenziamento di una piattaforma e-commerce proprietaria oppure l\'attivazione di uno spazio vendita (storefront) su marketplace di terzi per la vendita all\'estero di beni e servizi.',
    eligibleExpenses: [
      'Sviluppo software, design e architettura della piattaforma e-commerce',
      'Integrazione sistemi di pagamento internazionali, logistica e sicurezza informatica',
      'Fee di ingresso e commissioni di gestione su marketplace internazionali (Amazon, Alibaba, ecc.)',
      'Consulenze per strategia SEO/SEM internazionale e web content multilingua',
      'Spese promozionali digitali (Google Ads, Social Media Advertising mirato su target esteri)',
    ],
    maxDurationMonths: 48, // 4 anni
    preAmortizationMonths: 12, // 1 anno
    baseGrantPercentage: 0.0,
    maxGrantPercentage: 0.40,
    maxGrantCeiling: 100000,
    exportTurnoverRequiredPercent: 0,
    minYearsActivity: 2,
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
  inserimento_mercati: {
    id: 'inserimento_mercati',
    title: 'Inserimento Mercati Esteri',
    subtitle: 'Apertura di nuove strutture commerciali permanenti (uffici, show-room, filiali) in Paesi target.',
    maxAmount: 2500000, // fino a 2.500.000 €
    maxRevenuePercent: 35, // 35% del fatturato medio
    minAmount: 10000,
    description: 'Supporta l\'insediamento stabile sui mercati esteri attraverso l\'apertura della prima struttura commerciale o il potenziamento di strutture già esistenti (uffici di rappresentanza, showroom, corner commerciali, magazzini di distribuzione).',
    eligibleExpenses: [
      'Spese per locazione, allestimento e funzionamento locali commerciali esteri',
      'Spese per personale locale addetto alla struttura commerciale',
      'Consulenze legali, fiscali, doganali e contrattualistiche locali',
      'Studi di mercato e piani strategici di penetrazione commerciale',
      'Attività promozionali continuative sul mercato di destinazione',
    ],
    maxDurationMonths: 72, // 6 anni
    preAmortizationMonths: 24, // 2 anni
    baseGrantPercentage: 0.0,
    maxGrantPercentage: 0.40,
    maxGrantCeiling: 100000,
    exportTurnoverRequiredPercent: 10,
    minYearsActivity: 2,
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'GrandeImpresa'],
  },
  certificazioni_consulenze: {
    id: 'certificazioni_consulenze',
    title: 'Certificazioni e Consulenze Internazionali',
    subtitle: 'Ottenimento di certificazioni di prodotto/processo, ESG, brevetti e consulenze strategiche.',
    maxAmount: 500000,
    maxRevenuePercent: 20,
    minAmount: 10000,
    description: 'Finanzia le spese per l\'ottenimento di certificazioni internazionali di prodotto (CE, FDA, UL, ecc.), certificazioni ambientali/ESG, registrazione di brevetti e marchi all\'estero, e consulenze strategiche per l\'export.',
    eligibleExpenses: [
      'Costi per prove di laboratorio, omologazioni e rilascio certificazioni tecniche',
      'Spese per certificazioni di sostenibilità (ISO 14001, ISO 50001, ESG Rating, carbon footprint)',
      'Registrazione e tutela di marchi e brevetti a livello internazionale',
      'Consulenze specialistiche per accordi doganali e accordi di libero scambio',
    ],
    maxDurationMonths: 48,
    preAmortizationMonths: 12,
    baseGrantPercentage: 0.0,
    maxGrantPercentage: 0.40,
    maxGrantCeiling: 100000,
    exportTurnoverRequiredPercent: 0,
    minYearsActivity: 2,
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
  temporary_manager: {
    id: 'temporary_manager',
    title: 'Temporary Manager & Export Specialist',
    subtitle: 'Inserimento temporaneo di figure professionali specializzate nell\'internazionalizzazione.',
    maxAmount: 500000, // minore tra il 20% del fatturato medio ultimi 2 esercizi e € 500.000
    maxRevenuePercent: 20,
    minAmount: 10000,
    description: 'Finanzia l\'impiego di figure professionali altamente qualificate (Temporary Export Manager - TEM o Digital Export Manager - DEM) per guidare e implementare strategie di crescita all\'estero.',
    eligibleExpenses: [
      'Compenso contrattuale per la società di Temporary Management o professionista accreditato',
      'Spese operative e di coordinamento del piano di espansione estera',
      'Formazione del personale interno condotta dal Temporary Manager',
    ],
    maxDurationMonths: 48,
    preAmortizationMonths: 12,
    baseGrantPercentage: 0.0,
    maxGrantPercentage: 0.40,
    maxGrantCeiling: 60000,
    exportTurnoverRequiredPercent: 0,
    minYearsActivity: 2,
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
  // Le seguenti 3 misure condividono un'identica struttura dedicata (condizioni di accesso,
  // Quadro Informativo & Limiti Operativi, Scenario Simulato a 4 voci di investimento - vedi
  // "usesLatamStyleRules" in simestCalculations.ts/SimestModule.tsx/SimulatedScenarioFrame.tsx),
  // differendo solo per la regione geografica target dei testi (vedi getLatamStyleRegion in
  // simestCalculations.ts): mantenute qui come ultime 3 voci dell'elenco linee di intervento.
  competitivita_america_latina: {
    id: 'competitivita_america_latina',
    title: 'Competitività delle imprese Italiane in America Latina',
    subtitle: 'Finanziamento per il rafforzamento della presenza commerciale e produttiva italiana in America Latina',
    maxAmount: 2500000, // fino a 2.500.000 per PMI (5.000.000 per Grandi Imprese / MidCap)
    maxRevenuePercent: 35, // 35% del fatturato medio degli ultimi due bilanci
    minAmount: 10000,
    description: 'Supporta le aziende esportatrici che intendono realizzare investimenti per rafforzare la propria competitività sui mercati dell\'America Latina.',
    eligibleExpenses: [
      'Spese per lo sviluppo di reti commerciali e distributive in America Latina',
      'Consulenze specialistiche e studi di fattibilità per l\'ingresso o il consolidamento sui mercati latinoamericani',
      'Spese per certificazioni di prodotto/processo richieste dai mercati di destinazione',
      'Formazione del personale su tematiche commerciali e normative locali',
      'Spese di promozione internazionale correlate ai nuovi mercati latinoamericani',
    ],
    maxDurationMonths: 72, // 6 anni
    preAmortizationMonths: 24, // 2 anni
    baseGrantPercentage: 0.0, // fondo perduto base default 0%
    maxGrantPercentage: 0.40, // fino al 40% con Mezzogiorno / Giovani / ESG
    maxGrantCeiling: 100000, // massimale fondo perduto (o fino al limite De Minimis)
    exportTurnoverRequiredPercent: 10, // 10% fatturato estero medio biennio
    minYearsActivity: 2, // 2 bilanci depositati
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
  potenziamento_mercati_africani: {
    id: 'potenziamento_mercati_africani',
    title: 'Potenziamento Mercati Africani',
    subtitle: 'Finanziamento per il rafforzamento della presenza commerciale e produttiva italiana nei Paesi Africani',
    maxAmount: 2500000, // fino a 2.500.000 per PMI (5.000.000 per Grandi Imprese / MidCap)
    maxRevenuePercent: 35, // 35% del fatturato medio degli ultimi due bilanci
    minAmount: 10000,
    description: 'Supporta le aziende esportatrici che intendono realizzare investimenti per rafforzare la propria competitività sui mercati dei Paesi Africani.',
    eligibleExpenses: [
      'Spese per lo sviluppo di reti commerciali e distributive nei Paesi Africani',
      'Consulenze specialistiche e studi di fattibilità per l\'ingresso o il consolidamento sui mercati africani',
      'Spese per certificazioni di prodotto/processo richieste dai mercati di destinazione',
      'Formazione del personale su tematiche commerciali e normative locali',
      'Spese di promozione internazionale correlate ai nuovi mercati africani',
    ],
    maxDurationMonths: 72, // 6 anni
    preAmortizationMonths: 24, // 2 anni
    baseGrantPercentage: 0.0, // fondo perduto base default 0%
    maxGrantPercentage: 0.40, // fino al 40% con Mezzogiorno / Giovani / ESG
    maxGrantCeiling: 100000, // massimale fondo perduto (o fino al limite De Minimis)
    exportTurnoverRequiredPercent: 10, // 10% fatturato estero medio biennio
    minYearsActivity: 2, // 2 bilanci depositati
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
  affiancamento_strategico_india: {
    id: 'affiancamento_strategico_india',
    title: 'Affiancamento strategico per il mercato Indiano',
    subtitle: 'Finanziamento per il rafforzamento della presenza commerciale e produttiva italiana in India',
    maxAmount: 2500000, // fino a 2.500.000 per PMI (5.000.000 per Grandi Imprese / MidCap)
    maxRevenuePercent: 35, // 35% del fatturato medio degli ultimi due bilanci
    minAmount: 10000,
    description: 'Supporta le aziende esportatrici che intendono realizzare investimenti per rafforzare la propria competitività sui mercati dell\'India.',
    eligibleExpenses: [
      'Spese per lo sviluppo di reti commerciali e distributive in India',
      'Consulenze specialistiche e studi di fattibilità per l\'ingresso o il consolidamento sui mercati indiani',
      'Spese per certificazioni di prodotto/processo richieste dai mercati di destinazione',
      'Formazione del personale su tematiche commerciali e normative locali',
      'Spese di promozione internazionale correlate ai nuovi mercati indiani',
    ],
    maxDurationMonths: 72, // 6 anni
    preAmortizationMonths: 24, // 2 anni
    baseGrantPercentage: 0.0, // fondo perduto base default 0%
    maxGrantPercentage: 0.40, // fino al 40% con Mezzogiorno / Giovani / ESG
    maxGrantCeiling: 100000, // massimale fondo perduto (o fino al limite De Minimis)
    exportTurnoverRequiredPercent: 10, // 10% fatturato estero medio biennio
    minYearsActivity: 2, // 2 bilanci depositati
    targetEnterprises: ['Micro', 'PMI', 'MidCap', 'StartupInnovativa'],
  },
};
