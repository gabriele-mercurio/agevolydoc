import { DnshCespiteId } from '../types';

// Schema della Check List DNSH (principio "Do No Significant Harm"), trascritto come dati: ogni
// domanda, opzione, trigger di esclusione/prescrizione e riga della tabella documentale vive qui,
// non nel codice del componente — un domani, se una circolare cambia una domanda o un documento
// richiesto, si modifica questo file, non l'interfaccia (stesso principio di deMinimisRegulations.ts
// o DEFAULT_CHECKLIST_TEMPLATE).
//
// Le domande A.5 (Risorse Idriche e Scarichi Industriali) e D.4 (Efficienza Energetica
// dell'Intervento Edile) erano inizialmente due domande aggiunte per coerenza interna, dato che il
// testo originariamente fornito non conteneva la domanda SÌ/NO che attiva le rispettive righe
// condizionali della tabella documentale ("Uso di acqua di processo" e "Riqualificazione
// energetica profonda"). Sostituite entrambe con il testo ufficiale fornito successivamente.

export interface DnshQuestionOption {
  value: string;
  label: string;
  // 'block' = il cespite diventa inammissibile; 'warning' = prescrizione/rischio non bloccante
  // (compare come avviso nell'esito, non esclude il cespite).
  trigger?: 'block' | 'warning';
  triggerMessage?: string;
  // Sotto-domande rese visibili da questa opzione (struttura ad albero, niente linguaggio di
  // espressioni per la visibilità condizionale).
  activatesQuestionIds?: string[];
  // Chiavi di condizione che, se attive, includono le righe condizionali corrispondenti della
  // tabella documentale del modulo.
  activatesDocConditions?: string[];
  // Obiettivo DNSH minacciato da un trigger 'block' (una delle 6 denominazioni canoniche, o una
  // categoria procedurale come "Titolarità giuridica"/"Autorizzazioni Edilizie"/"Autorizzazioni
  // ambientali" quando il blocco non riguarda un obiettivo ambientale specifico ma un prerequisito
  // amministrativo — esclusa dal riepilogo per obiettivo del report, vedi getObjectiveSummary).
  // Non ha senso per le opzioni senza trigger 'block': il loro obiettivo è quello della riga
  // documentale che attivano (DnshDocumentRowDef.obiettivoDnsh).
  obiettivoDnsh?: string;
}

export interface DnshQuestion {
  id: string;
  text: string;
  type: 'single';
  options: DnshQuestionOption[];
}

export interface DnshDocumentRowDef {
  id: string;
  ambito: string; // "Standard" oppure "Condizionale: <descrizione>"
  condition?: string; // assente = riga sempre inclusa se il cespite è ammissibile
  documento: string;
  soggettoEmittente: string;
  obiettivoDnsh: string;
}

export interface DnshModuleDefinition {
  id: DnshCespiteId;
  label: string;
  schedaRef: string;
  rootQuestionIds: string[];
  questions: Record<string, DnshQuestion>;
  documentRows: DnshDocumentRowDef[];
}

const MODULE_A: DnshModuleDefinition = {
  id: 'A',
  label: 'Macchinari industriali, linee di produzione, attrezzature di fabbrica',
  // Non esiste, nella Guida Operativa MEF DNSH (ed. circolare RGS n. 22/2024), una scheda tecnica
  // dedicata all'acquisto di macchinari industriali generici (tipicamente finanziato da misure come
  // Transizione 4.0). La scheda di miglior riferimento è la 26 "Finanziamenti a impresa e ricerca",
  // che disciplina in generale le misure di sostegno alle imprese e riporta la stessa lista di
  // esclusione standard (combustibili fossili, ETS, discariche/inceneritori/trattamento meccanico
  // biologico) su cui sono modellate A.1/A.2/A.2.1/A.3/A.3.1. Le domande A.4a-c e A.5 (efficienza
  // motori, sostanze REACH/RoHS, ricambi, acqua di processo), non riconducibili a questa guida, sono
  // state rimosse su richiesta esplicita dell'utente.
  // L'Appendice della Scheda 26 riporta inoltre, per la specifica misura "Transizione 4.0 (M1C2)",
  // un elenco aggiuntivo di settori ATECO esclusi dal finanziamento (A.4/A.4.1) — non applicabile ad
  // altre misure di sostegno alle imprese che non condividano la stessa lista di esclusione settoriale.
  schedaRef: 'Scheda MEF 26',
  rootQuestionIds: ['A.1', 'A.2', 'A.3', 'A.4'],
  questions: {
    'A.1': {
      id: 'A.1',
      text: "Il macchinario è destinato a operare direttamente all'interno di discariche di rifiuti, inceneritori o impianti per il trattamento indifferenziato dei rifiuti?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: "Potenzialmente non conforme: attività connesse a discariche di rifiuti, inceneritori o impianti di trattamento meccanico biologico (lista di esclusione DNSH, Orientamenti tecnici C/2023/111).", obiettivoDnsh: 'Economia circolare' },
        { value: 'no', label: 'No', },
      ],
    },
    'A.2': {
      id: 'A.2',
      text: "Il macchinario o l'impianto ausiliario utilizza direttamente combustibili fossili?",
      type: 'single',
      options: [
        { value: 'no', label: "No, l'impianto è al 100% elettrico", activatesDocConditions: ['elettrico_scheda'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['elettrico_scheda_da_verificare'] },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['A.2.1'] },
      ],
    },
    'A.2.1': {
      id: 'A.2.1',
      text: 'L\'impianto è alimentato a combustione fossile convenzionale senza requisiti di transizione o abbattimento emissivo?',
      type: 'single',
      options: [
        { value: 'no', label: 'No, l\'impianto rientra in un regime transitorio (cogenerazione ad alto rendimento CAR a bassa emissione, impianti Hydrogen-ready, ecc.)', activatesDocConditions: ['regime_transitorio'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['regime_transitorio_da_verificare'] },
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: "Potenzialmente non conforme: attività connesse a combustibili fossili, incluso l'uso a valle, prive dei requisiti di deroga per impianti a gas naturale previsti dall'Allegato III degli Orientamenti tecnici DNSH (C/2023/111).", obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'A.3': {
      id: 'A.3',
      text: "Lo stabilimento dell'intervento ricade nell'obbligo europeo ETS?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['A.3.1'] },
      ],
    },
    'A.3.1': {
      id: 'A.3.1',
      text: 'Le emissioni di gas a effetto serra previste risultano sostanzialmente inferiori ai pertinenti parametri di riferimento per l\'assegnazione gratuita di quote ETS (Reg. di Esecuzione UE 2021/447)?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['ets_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['ets_conforme_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: emissioni di gas a effetto serra previste non sostanzialmente inferiori ai parametri di riferimento per l'assegnazione gratuita di quote ETS (Reg. di Esecuzione UE 2021/447).", obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'A.4': {
      id: 'A.4',
      text: 'Il finanziamento rientra nella misura Transizione 4.0 (M1C2) o in una misura assimilata con analoga lista di esclusione settoriale ATECO?',
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['A.4.1'] },
      ],
    },
    'A.4.1': {
      id: 'A.4.1',
      text: "L'azienda beneficiaria opera in uno dei settori ATECO esclusi dal finanziamento per la misura Transizione 4.0 (Appendice Scheda 26): 01 Coltivazioni agricole e produzione di prodotti animali, caccia e servizi connessi; 08 Altre attività di estrazione di minerali da cave e miniere; 17 Fabbricazione di carta e di prodotti di carta; 19 Fabbricazione di coke e prodotti derivanti dalla raffinazione del petrolio; 20 Fabbricazione di prodotti chimici; 22 Fabbricazione di articoli in gomma e materie plastiche; 23 Fabbricazione di altri prodotti della lavorazione di minerali non metalliferi; 24 Metallurgia; 29 Fabbricazione di autoveicoli, rimorchi e semirimorchi; 30 Fabbricazione di altri mezzi di trasporto; 35 Fornitura di energia elettrica, gas, vapore e aria condizionata; 38 Attività di raccolta, trattamento e smaltimento dei rifiuti, recupero dei materiali; 41 Costruzione di edifici; 42 Ingegneria civile; 43 Lavori di costruzione specializzati; 49 Trasporto terrestre e trasporto mediante condotte; 50 Trasporto marittimo e per vie d'acqua; 51 Trasporto aereo?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: "Potenzialmente non conforme: settore ATECO dell'azienda beneficiaria escluso dal finanziamento per la misura Transizione 4.0 M1C2 (Appendice Scheda 26).", obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
  },
  documentRows: [
    { id: 'A-std-elettrico', ambito: 'Standard', condition: 'elettrico_scheda', documento: "Scheda tecnica / Marcatura CE / Manuale d'uso del costruttore.", soggettoEmittente: 'Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'A-cond-elettrico-verifica', ambito: 'Condizionale: Documenti di fornitura', condition: 'elettrico_scheda_da_verificare', documento: "Scheda tecnica / Marcatura CE / Manuale d'uso del costruttore.", soggettoEmittente: 'Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'A-std-regime-transitorio', ambito: 'Standard', condition: 'regime_transitorio', documento: 'Perizia tecnica asseverata o relazione di calcolo energetico-ambientale.', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'A-cond-regime-transitorio-verifica', ambito: 'Condizionale: Asseverazione tecnica', condition: 'regime_transitorio_da_verificare', documento: 'Perizia tecnica asseverata o relazione di calcolo energetico-ambientale.', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'A-std-ets', ambito: 'Standard', condition: 'ets_conforme', documento: 'Perizia tecnica asseverata attestante che le emissioni orarie e di processo post-investimento risultano inferiori ai benchmark europei (Reg. UE 2021/447).', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'A-cond-ets-verifica', ambito: 'Condizionale: asseverazione emissioni', condition: 'ets_conforme_da_verificare', documento: 'Perizia tecnica asseverata attestante che le emissioni orarie e di processo post-investimento risultano inferiori ai benchmark europei (Reg. UE 2021/447).', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
  ],
};

const MODULE_B: DnshModuleDefinition = {
  id: 'B',
  label: 'Dispositivi IT, server, architetture cloud o software specialistici',
  schedaRef: 'Scheda MEF 3 / 6 / 8',
  // Riallineato alle Schede MEF 3 (computer/apparecchiature), 6 (hosting/cloud) e 8 (data center),
  // regime 2 (nessun contributo sostanziale — coerente con misure di sovvenzione a PMI sotto i 10
  // milioni di euro). La Scheda 3 valuta mitigazione, economia circolare e prevenzione
  // dell'inquinamento come tre percorsi indipendenti e paralleli (non sequenziali), ciascuno con
  // un'etichetta ambientale di Tipo I come via principale e una dichiarazione/certificazione
  // specifica come alternativa in sua assenza; da qui B.2a/B.2b/B.2c.
  rootQuestionIds: ['B.1', 'B.2a', 'B.2b', 'B.2c', 'B.2d', 'B.3a', 'B.3b'],
  questions: {
    'B.1': {
      id: 'B.1',
      text: "L'hardware o il software è impiegato esclusivamente nell'ambito di gestione ordinaria di discariche o inceneritori?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: connesso a filiere escluse (discariche, inceneritori).', obiettivoDnsh: 'Economia circolare' },
        { value: 'no', label: 'No' },
      ],
    },
    'B.2a': {
      id: 'B.2a',
      text: "I dispositivi (PC, apparati di rete, server) possiedono un'etichetta ambientale di Tipo I (es. TCO Certified, EPEAT, Blue Angel, TÜV Green Product Mark) o, in alternativa, l'etichetta EPA Energy Star o una dichiarazione del produttore sul consumo energetico tipico conforme ai criteri GPP UE?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['mitigazione_etichetta'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['mitigazione_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: nessuna evidenza di efficienza energetica del prodotto (etichetta ambientale di Tipo I, Energy Star o dichiarazione sul consumo tipico).", obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'B.2b': {
      id: 'B.2b',
      text: "Il fornitore è iscritto al registro RAEE e i dispositivi possiedono un'etichetta ambientale di Tipo I che attesti la conformità in tema di economia circolare, oppure — in assenza — una dichiarazione di conformità Ecodesign (Reg. UE 2019/424, per server e prodotti di archiviazione dati) o la marcatura ISO 11469/1043 dei componenti in plastica (PC fissi e display)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['economia_circolare_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['economia_circolare_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: violazione dei requisiti di economia circolare (iscrizione RAEE, etichettatura o dichiarazione di conformità mancanti).", obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'B.2c': {
      id: 'B.2c',
      text: "I dispositivi possiedono un'etichetta ambientale di Tipo I che attesti la prevenzione dell'inquinamento oppure, in assenza, una dichiarazione di conformità REACH (Reg. CE 1907/2006), RoHS (Direttiva 2011/65/UE) e Compatibilità Elettromagnetica (Direttiva 2014/30/UE)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['prevenzione_inquinamento_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['prevenzione_inquinamento_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: non conforme alle normative REACH, RoHS o Compatibilità Elettromagnetica.', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
      ],
    },
    'B.2d': {
      id: 'B.2d',
      text: 'Il progetto prevede la fornitura di apparecchiature TIC ricondizionate/rifabbricate?',
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['B.2d.1'] },
      ],
    },
    'B.2d.1': {
      id: 'B.2d.1',
      text: "Le apparecchiature ricondizionate/rifabbricate dispongono di una certificazione di sistema di gestione ISO 9001 e ISO 14001 (o Regolamento EMAS) oppure della norma EN 50614:2020 (per apparecchiature RAEE preparate per il riutilizzo)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['ricondizionati_conformi'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['ricondizionati_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: apparecchiature ricondizionate/rifabbricate prive delle certificazioni richieste (ISO 9001+14001/EMAS o EN 50614:2020).', obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'B.3a': {
      id: 'B.3a',
      text: 'Il progetto prevede l\'acquisto di server fisici on-premises?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesQuestionIds: ['B.3a.1'] },
        { value: 'no', label: 'No' },
      ],
    },
    'B.3a.1': {
      id: 'B.3a.1',
      text: "I server sono conformi alle linee guida del Codice Europeo di Condotta per i Data Center (o standard equivalente), con GWP dei refrigeranti ≤ 675, piano di gestione dei rifiuti RAEE e conformità REACH/RoHS/Compatibilità Elettromagnetica — oppure il fornitore dispone di certificazione ISO 14001 o EMAS del sistema di gestione ambientale (requisito trasversale che assorbe tutti gli obiettivi DNSH)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['server_onprem_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['server_onprem_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: non conforme ai requisiti DNSH sui Data Center (Codice di Condotta, GWP refrigeranti, piano RAEE, REACH/RoHS/EMC, in assenza di certificazione ISO 14001/EMAS).', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'B.3b': {
      id: 'B.3b',
      text: 'Il progetto prevede l\'acquisto di servizi Cloud / piattaforme SaaS?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesQuestionIds: ['B.3b.1'] },
        { value: 'no', label: 'No (solo PC client o software locale senza server dedicati)' },
      ],
    },
    'B.3b.1': {
      id: 'B.3b.1',
      text: "Il fornitore del servizio cloud rispetta i requisiti DNSH previsti dai Criteri UE in materia di data center e servizi cloud (GWP dei refrigeranti ≤ 675, adesione al Codice di Condotta europeo sull'efficienza energetica dei data center o standard equivalente, piano di gestione dei rifiuti RAEE, conformità REACH/RoHS/Compatibilità Elettromagnetica ed ecodesign dei server ex Reg. UE 2019/424) — oppure dispone di certificazione ISO 14001 o EMAS del sistema di gestione ambientale (requisito trasversale che assorbe tutti gli obiettivi DNSH)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['cloud_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['cloud_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: il fornitore cloud non rispetta i requisiti DNSH sui data center (Codice di Condotta, GWP refrigeranti, piano RAEE, REACH/RoHS/EMC, in assenza di certificazione ISO 14001/EMAS).', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
  },
  documentRows: [
    { id: 'B-std-mitigazione', ambito: 'Standard', condition: 'mitigazione_etichetta', documento: "Etichetta ambientale di Tipo I (UNI EN ISO 14024) quale TCO Certified, EPEAT, Blue Angel o TÜV Green Product Mark, oppure etichetta EPA Energy Star, oppure dichiarazione del produttore sul consumo energetico tipico (Etec) conforme ai criteri GPP UE.", soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'B-cond-mitigazione-verifica', ambito: 'Condizionale: Etichetta o dichiarazione di efficienza energetica', condition: 'mitigazione_da_verificare', documento: "Etichetta ambientale di Tipo I (UNI EN ISO 14024) quale TCO Certified, EPEAT, Blue Angel o TÜV Green Product Mark, oppure etichetta EPA Energy Star, oppure dichiarazione del produttore sul consumo energetico tipico (Etec) conforme ai criteri GPP UE.", soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'B-std-economia-circolare', ambito: 'Standard', condition: 'economia_circolare_conforme', documento: "Iscrizione alla piattaforma RAEE ed etichetta ambientale di Tipo I (es. EPEAT, Blauer Engel, TCO Certified) oppure, in assenza, dichiarazione di conformità Ecodesign (Reg. UE 2019/424, per server e prodotti di archiviazione dati) o marcatura ISO 11469/1043 dei componenti in plastica (PC fissi e display).", soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: 'Economia circolare' },
    { id: 'B-cond-economia-circolare-verifica', ambito: 'Condizionale: Attestazione Economia Circolare', condition: 'economia_circolare_da_verificare', documento: "Iscrizione alla piattaforma RAEE ed etichetta ambientale di Tipo I (es. EPEAT, Blauer Engel, TCO Certified) oppure, in assenza, dichiarazione di conformità Ecodesign (Reg. UE 2019/424, per server e prodotti di archiviazione dati) o marcatura ISO 11469/1043 dei componenti in plastica (PC fissi e display).", soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: 'Economia circolare' },
    { id: 'B-std-prevenzione-inquinamento', ambito: 'Standard', condition: 'prevenzione_inquinamento_conforme', documento: "Etichetta ambientale di Tipo I oppure, in assenza, dichiarazione di conformità REACH (Reg. CE 1907/2006), RoHS (Direttiva 2011/65/UE) e Compatibilità Elettromagnetica (Direttiva 2014/30/UE).", soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'B-cond-prevenzione-inquinamento-verifica', ambito: 'Condizionale: Dichiarazione REACH/RoHS/EMC', condition: 'prevenzione_inquinamento_da_verificare', documento: "Etichetta ambientale di Tipo I oppure, in assenza, dichiarazione di conformità REACH (Reg. CE 1907/2006), RoHS (Direttiva 2011/65/UE) e Compatibilità Elettromagnetica (Direttiva 2014/30/UE).", soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'B-std-ricondizionati', ambito: 'Standard', condition: 'ricondizionati_conformi', documento: 'Certificazione di sistema di gestione ISO 9001 e ISO 14001 (o Regolamento EMAS), oppure norma EN 50614:2020 per le apparecchiature RAEE preparate per il riutilizzo.', soggettoEmittente: 'Fornitore', obiettivoDnsh: 'Economia circolare' },
    { id: 'B-cond-ricondizionati-verifica', ambito: 'Condizionale: Certificazione apparecchiature ricondizionate', condition: 'ricondizionati_da_verificare', documento: 'Certificazione di sistema di gestione ISO 9001 e ISO 14001 (o Regolamento EMAS), oppure norma EN 50614:2020 per le apparecchiature RAEE preparate per il riutilizzo.', soggettoEmittente: 'Fornitore', obiettivoDnsh: 'Economia circolare' },
    { id: 'B-std-onprem', ambito: 'Standard', condition: 'server_onprem_conforme', documento: "Scheda Tecnica del Server con evidenza del rispetto dei parametri di efficienza energetica ex Regolamento Ecodesign (UE) 2019/424, Attestazione di conformità del modello hardware con le linee guida del Codice Europeo di Condotta per l'efficienza energetica dei Data Center, evidenza di un potenziale di riscaldamento globale (GWP) dei refrigeranti non superiore a 675 (Reg. UE 517/2014), piano di gestione dei rifiuti RAEE e dichiarazione di conformità REACH/RoHS/Compatibilità Elettromagnetica (Reg. CE 1907/2006, Direttiva 2011/65/UE, Direttiva 2014/30/UE) — oppure, in alternativa, certificazione ISO 14001 o EMAS del sistema di gestione ambientale rilasciata sotto accreditamento (requisito trasversale valido per tutti gli obiettivi DNSH).", soggettoEmittente: 'Distributore / Fornitore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'B-cond-onprem-verifica', ambito: 'Condizionale: Scheda tecnica e Attestazione produttore', condition: 'server_onprem_da_verificare', documento: "Scheda Tecnica del Server con evidenza del rispetto dei parametri di efficienza energetica ex Regolamento Ecodesign (UE) 2019/424, Attestazione di conformità del modello hardware con le linee guida del Codice Europeo di Condotta per l'efficienza energetica dei Data Center, evidenza di un potenziale di riscaldamento globale (GWP) dei refrigeranti non superiore a 675 (Reg. UE 517/2014), piano di gestione dei rifiuti RAEE e dichiarazione di conformità REACH/RoHS/Compatibilità Elettromagnetica (Reg. CE 1907/2006, Direttiva 2011/65/UE, Direttiva 2014/30/UE) — oppure, in alternativa, certificazione ISO 14001 o EMAS del sistema di gestione ambientale rilasciata sotto accreditamento (requisito trasversale valido per tutti gli obiettivi DNSH).", soggettoEmittente: 'Distributore / Fornitore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'B-std-cloud', ambito: 'Standard', condition: 'cloud_conforme', documento: "Attestazione del fornitore cloud di conformità ai Criteri UE in materia di data center e servizi cloud: adesione al Codice di Condotta europeo sull'efficienza energetica dei data center (o standard equivalente), potenziale di riscaldamento globale (GWP) dei refrigeranti non superiore a 675 (Reg. UE 517/2014), piano di gestione dei rifiuti RAEE e conformità REACH/RoHS/Compatibilità Elettromagnetica ed ecodesign dei server (Reg. UE 2019/424) — oppure, in alternativa, certificazione ISO 14001 o EMAS del sistema di gestione ambientale (requisito trasversale valido per tutti gli obiettivi DNSH).", soggettoEmittente: 'Fornitore/CSP', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'B-cond-cloud-verifica', ambito: 'Condizionale: Attestazione del Cloud Service Provider (CSP)', condition: 'cloud_da_verificare', documento: "Attestazione del fornitore cloud di conformità ai Criteri UE in materia di data center e servizi cloud: adesione al Codice di Condotta europeo sull'efficienza energetica dei data center (o standard equivalente), potenziale di riscaldamento globale (GWP) dei refrigeranti non superiore a 675 (Reg. UE 517/2014), piano di gestione dei rifiuti RAEE e conformità REACH/RoHS/Compatibilità Elettromagnetica ed ecodesign dei server (Reg. UE 2019/424) — oppure, in alternativa, certificazione ISO 14001 o EMAS del sistema di gestione ambientale (requisito trasversale valido per tutti gli obiettivi DNSH).", soggettoEmittente: 'Fornitore/CSP', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
  ],
};

const MODULE_C: DnshModuleDefinition = {
  id: 'C',
  label: 'Impianti fotovoltaici o di autoproduzione energia rinnovabile',
  schedaRef: 'Scheda MEF 12',
  // Riallineato alla Scheda MEF 12: la produzione elettrica da pannelli solari è tassonomicamente
  // "low carbon" e applica sempre il regime del contributo sostanziale (Regime 1) alla mitigazione
  // climatica, ma l'obiettivo "adattamento ai cambiamenti climatici" (analisi dei rischi climatici
  // fisici ex Appendice A Reg. Delegato UE 2021/2139) si applica solo agli impianti di potenza
  // superiore a 1 MW — raramente rilevante per investimenti PMI sotto i 10 milioni di euro (C.4/
  // C.4.1). Economia circolare (ecodesign + RAEE) e prevenzione dell'inquinamento (marcatura CE/
  // RoHS o certificazione GSE) sono due obiettivi distinti con requisiti distinti (C.2a/C.2b),
  // prima erroneamente accorpati in un'unica domanda. C.1.1 (titolo di disponibilità) e C.1.3
  // (sovraccarico strutturale) non sono requisiti esplicitamente previsti da questa scheda: restano
  // come verifiche di buona prassi tecnica/operativa supplementari.
  rootQuestionIds: ['C.1', 'C.2a', 'C.2b', 'C.3', 'C.4'],
  questions: {
    'C.1': {
      id: 'C.1',
      text: "Dove verrà installato l'impianto fotovoltaico?",
      type: 'single',
      options: [
        { value: 'tetto', label: 'Su tetto / copertura fabbricato esistente', activatesQuestionIds: ['C.1.1', 'C.1.3'] },
        { value: 'terra', label: 'A terra', activatesQuestionIds: ['C.1.2'] },
      ],
    },
    'C.1.1': {
      id: 'C.1.1',
      text: "Qual è il titolo di disponibilità dell'immobile su cui si installa l'impianto?",
      type: 'single',
      options: [
        { value: 'proprieta', label: "L'immobile è di proprietà dell'azienda richiedente" },
        { value: 'locazione', label: "L'immobile è in locazione o in leasing", activatesQuestionIds: ['C.1.1.1'] },
      ],
    },
    'C.1.1.1': {
      id: 'C.1.1.1',
      text: "La proprietà ha fornito assenso formale all'installazione dell'impianto?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['tetto_assenso_fornito'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['tetto_assenso_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mancanza del titolo di disponibilità.', obiettivoDnsh: 'Titolarità giuridica' },
      ],
    },
    'C.1.3': {
      id: 'C.1.3',
      text: 'Esiste una valutazione del sovraccarico strutturale?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['tetto_sovraccarico_verificato'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['tetto_sovraccarico_da_verificare'] },
        { value: 'no', label: 'No o relazione con esito negativo', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: staticità della copertura non verificata.', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
      ],
    },
    'C.1.2': {
      id: 'C.1.2',
      text: "In quale tipologia di area è prevista l'installazione dell'impianto fotovoltaico a terra?",
      type: 'single',
      options: [
        { value: 'industriale', label: 'Area industriale, artigianale, commerciale, turistica o altra pertinenza edificata' },
        { value: 'brownfield', label: 'Area degradata, cava dismessa, discarica bonificata o ex sito industriale (Brownfield)', activatesQuestionIds: ['C.1.2.1'] },
        { value: 'infrastrutture', label: 'Fasce di pertinenza di infrastrutture di trasporto (strade, ferrovie) o impianti tecnologici', activatesQuestionIds: ['C.1.2.2'] },
        { value: 'agricolo', label: 'Suolo agricolo', activatesQuestionIds: ['C.1.2.3', 'C.1.2.4', 'C.1.2.5'] },
      ],
    },
    'C.1.2.1': {
      id: 'C.1.2.1',
      text: "È documentata l'avvenuta bonifica o lo stato di dismissione/riqualificazione?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['terra_brownfield_bonifica'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['terra_brownfield_bonifica_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: carenze autorizzative.', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
    'C.1.2.2': {
      id: 'C.1.2.2',
      text: "È documentato l'assenso dell'ente gestore?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['terra_infrastrutture_assenso'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['terra_infrastrutture_assenso_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: carenze autorizzative.', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
    'C.1.2.3': {
      id: 'C.1.2.3',
      text: "L'area agricola interessata dall'intervento si trova all'interno o in adiacenza a siti protetti?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesQuestionIds: ['C.1.2.3.1'] },
        { value: 'no', label: 'No' },
      ],
    },
    'C.1.2.3.1': {
      id: 'C.1.2.3.1',
      text: 'È disponibile una Valutazione di Incidenza Ambientale (VInCA)?',
      type: 'single',
      options: [
        { value: 'vietato', label: "La normativa regionale/nazionale vieta categoricamente l'installazione in quel particolare habitat", trigger: 'block', triggerMessage: 'Potenzialmente non conforme: non conforme a obiettivo biodiversità/ecosistemi.', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
        { value: 'si_positivo', label: 'Sì, con esito positivo', activatesDocConditions: ['agricolo_vinca'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['agricolo_vinca_da_verificare'] },
        { value: 'no_o_negativo', label: 'No o con esito negativo', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: non conforme a obiettivo biodiversità/ecosistemi.', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
    'C.1.2.4': {
      id: 'C.1.2.4',
      text: 'È disponibile un Certificato di Destinazione Urbanistica (CDU)?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['agricolo_cdu'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['agricolo_cdu_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: carenza autorizzativa.', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
    'C.1.2.5': {
      id: 'C.1.2.5',
      text: "L'installazione prevede l'adozione di soluzioni tecniche per preservare la permeabilità del suolo e per la coesistenza di attività agricole o zootecniche?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['agricolo_permeabilita'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['agricolo_permeabilita_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: viola l'obiettivo della protezione degli ecosistemi.", obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
    'C.2a': {
      id: 'C.2a',
      text: "I moduli fotovoltaici e gli inverter sono conformi ai criteri di progettazione ecocompatibile (Direttiva 2009/125/CE) e il produttore è iscritto al Registro Nazionale dei produttori di Apparecchiature Elettriche ed Elettroniche (D.Lgs. 49/2014 e D.Lgs. 118/2020)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['economia_circolare_pv'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['economia_circolare_pv_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: violazione dei requisiti di economia circolare (progettazione ecocompatibile o iscrizione al Registro AEE mancanti).', obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'C.2b': {
      id: 'C.2b',
      text: "I moduli fotovoltaici dispongono della marcatura CE, con conformità alla Direttiva RoHS ove applicabile, oppure rispondono alle caratteristiche richieste dal GSE (Certificazioni componenti)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['prevenzione_inquinamento_pv'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['prevenzione_inquinamento_pv_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: materiali non conformi (marcatura CE/RoHS o certificazione GSE mancanti).', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
      ],
    },
    'C.3': {
      id: 'C.3',
      text: "L'impianto è progettato e realizzato in conformità alle norme CEI applicabili (CT82: CEI EN 61215/61646/61730/62108/61724-1/62446-1) e alle regole di connessione alla rete (CEI 0-16, CEI 0-21, CEI 316)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesQuestionIds: ['C.3.1'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['cei_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: impianto non conforme alle norme CEI applicabili.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'C.3.1': {
      id: 'C.3.1',
      text: "Qual è la potenza dell'impianto fotovoltaico?",
      type: 'single',
      options: [
        { value: 'fino_20kw', label: 'Fino a 20 kW', activatesDocConditions: ['potenza_fino_20kw'] },
        { value: 'oltre_20kw', label: 'Oltre 20 kW', activatesDocConditions: ['potenza_oltre_20kw'] },
      ],
    },
    'C.4': {
      id: 'C.4',
      text: "La potenza dell'impianto fotovoltaico è superiore a 1 MW?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['C.4.1'] },
      ],
    },
    'C.4.1': {
      id: 'C.4.1',
      text: "È stata condotta un'analisi dei rischi climatici fisici del sito, ai sensi dell'Appendice A del Regolamento Delegato (UE) 2021/2139?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['analisi_rischi_climatici'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['analisi_rischi_climatici_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: analisi dei rischi climatici fisici mancante per impianto di potenza superiore a 1 MW.", obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
      ],
    },
  },
  documentRows: [
    { id: 'C-std-economia-pv', ambito: 'Standard', condition: 'economia_circolare_pv', documento: 'Dichiarazione di conformità ai criteri di progettazione ecocompatibile (Direttiva 2009/125/CE) e attestazione di iscrizione al Registro Nazionale dei produttori di Apparecchiature Elettriche ed Elettroniche (AEE), ai sensi del D.Lgs. 49/2014 e D.Lgs. 118/2020.', soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: 'Economia circolare' },
    { id: 'C-cond-economia-pv-verifica', ambito: 'Condizionale: Attestazione Economia Circolare', condition: 'economia_circolare_pv_da_verificare', documento: 'Dichiarazione di conformità ai criteri di progettazione ecocompatibile (Direttiva 2009/125/CE) e attestazione di iscrizione al Registro Nazionale dei produttori di Apparecchiature Elettriche ed Elettroniche (AEE), ai sensi del D.Lgs. 49/2014 e D.Lgs. 118/2020.', soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: 'Economia circolare' },
    { id: 'C-std-prevenzione-pv', ambito: 'Standard', condition: 'prevenzione_inquinamento_pv', documento: 'Marcatura CE dei moduli fotovoltaici, con conformità alla Direttiva RoHS ove applicabile, oppure certificazione dei componenti rilasciata dal GSE.', soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'C-cond-prevenzione-pv-verifica', ambito: 'Condizionale: Marcatura CE / Certificazione GSE', condition: 'prevenzione_inquinamento_pv_da_verificare', documento: 'Marcatura CE dei moduli fotovoltaici, con conformità alla Direttiva RoHS ove applicabile, oppure certificazione dei componenti rilasciata dal GSE.', soggettoEmittente: 'Produttore / Distributore', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'C-std-cei-fino20', ambito: 'Standard', condition: 'potenza_fino_20kw', documento: "Dichiarazione di conformità dell'intero impianto ai sensi del D.M. 37/2008, rilasciata dall'installatore (impianti fino a 20 kW).", soggettoEmittente: 'Installatore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'C-std-cei-oltre20', ambito: 'Standard', condition: 'potenza_oltre_20kw', documento: 'Documentazione di prevenzione incendi prevista dalla Lettera Circolare M.I. Prot. n. P515/4101 sott. 72/E.6 del 24/4/2008 e ss.mm.ii., ai fini del rilascio del CPI (impianti oltre 20 kW).', soggettoEmittente: 'Tecnico antincendio abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'C-cond-cei-verifica', ambito: 'Condizionale: Conformità norme CEI', condition: 'cei_da_verificare', documento: 'Documentazione tecnica attestante la conformità dell\'impianto alle norme CEI applicabili (CT82, CEI 0-16/0-21/316) e la relativa documentazione di messa in esercizio (dichiarazione di conformità D.M. 37/2008 o CPI, secondo la potenza dell\'impianto).', soggettoEmittente: 'Installatore / Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'C-std-rischi-climatici', ambito: 'Standard', condition: 'analisi_rischi_climatici', documento: "Analisi dei rischi climatici fisici del sito, condotta ai sensi dell'Appendice A del Regolamento Delegato (UE) 2021/2139 (impianti di potenza superiore a 1 MW).", soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'C-cond-rischi-climatici-verifica', ambito: 'Condizionale: Analisi rischi climatici', condition: 'analisi_rischi_climatici_da_verificare', documento: "Analisi dei rischi climatici fisici del sito, condotta ai sensi dell'Appendice A del Regolamento Delegato (UE) 2021/2139 (impianti di potenza superiore a 1 MW).", soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'C-std-assenso', ambito: 'Standard', condition: 'tetto_assenso_fornito', documento: 'Atto di assenso formale della proprietà; copia del contratto di locazione registrato con scadenza conforme al vincolo di stabilità del bando.', soggettoEmittente: 'Proprietà immobile', obiettivoDnsh: 'Titolarità giuridica' },
    { id: 'C-cond-assenso-verifica', ambito: "Condizionale: Assenso della proprietà all'installazione", condition: 'tetto_assenso_da_verificare', documento: 'Atto di assenso formale della proprietà; copia del contratto di locazione registrato con scadenza conforme al vincolo di stabilità del bando.', soggettoEmittente: 'Proprietà immobile', obiettivoDnsh: 'Titolarità giuridica' },
    { id: 'C-std-statica', ambito: 'Standard', condition: 'tetto_sovraccarico_verificato', documento: 'Relazione tecnica di verifica statica della copertura e carico neve/vento.', soggettoEmittente: 'Ingegnere strutturista', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'C-cond-statica-verifica', ambito: 'Condizionale: Relazione Tecnica di verifica statica', condition: 'tetto_sovraccarico_da_verificare', documento: 'Relazione tecnica di verifica statica della copertura e carico neve/vento.', soggettoEmittente: 'Ingegnere strutturista', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'C-std-brownfield', ambito: 'Standard', condition: 'terra_brownfield_bonifica', documento: 'Certificato di avvenuta bonifica o attestazione dello stato di dismissione/riqualificazione del sito.', soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-cond-brownfield-verifica', ambito: 'Condizionale: Certificato bonifica/dismissione/riqualificazione', condition: 'terra_brownfield_bonifica_da_verificare', documento: 'Certificato di avvenuta bonifica o attestazione dello stato di dismissione/riqualificazione del sito.', soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-std-infrastrutture', ambito: 'Standard', condition: 'terra_infrastrutture_assenso', documento: 'Nulla Osta Ente Gestore.', soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-cond-infrastrutture-verifica', ambito: 'Condizionale: Nulla osta ente gestore', condition: 'terra_infrastrutture_assenso_da_verificare', documento: 'Nulla Osta Ente Gestore.', soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-std-vinca', ambito: 'Standard', condition: 'agricolo_vinca', documento: 'Valutazione di Incidenza Ambientale (VInCA) con esito favorevole.', soggettoEmittente: 'Autorità Competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-cond-vinca-verifica', ambito: 'Condizionale: VInCA', condition: 'agricolo_vinca_da_verificare', documento: 'Valutazione di Incidenza Ambientale (VInCA) con esito favorevole.', soggettoEmittente: 'Autorità Competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-std-cdu', ambito: 'Standard', condition: 'agricolo_cdu', documento: "Certificato di Destinazione Urbanistica (CDU) del terreno e per l'esatta perimetrazione dell'area di intervento.", soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-cond-cdu-verifica', ambito: 'Condizionale: CDU', condition: 'agricolo_cdu_da_verificare', documento: "Certificato di Destinazione Urbanistica (CDU) del terreno e per l'esatta perimetrazione dell'area di intervento.", soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-std-permeabilita', ambito: 'Standard', condition: 'agricolo_permeabilita', documento: "Relazione Tecnica Asseverata Descrittiva dell'Opera che attesta i requisiti di reversibilità dell'intervento e l'assenza di impermeabilizzazioni permanenti del terreno agricolo.", soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'C-cond-permeabilita-verifica', ambito: "Condizionale: Relazione Descrittiva dell'Opera", condition: 'agricolo_permeabilita_da_verificare', documento: "Relazione Tecnica Asseverata Descrittiva dell'Opera che attesta i requisiti di reversibilità dell'intervento e l'assenza di impermeabilizzazioni permanenti del terreno agricolo.", soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
  ],
};

const MODULE_D: DnshModuleDefinition = {
  id: 'D',
  label: 'Interventi Edilizi, Ristrutturazioni e nuove costruzioni',
  schedaRef: 'Scheda MEF 1 o 2',
  // Riallineato alle Schede MEF 1 (nuove costruzioni) e 2 (ristrutturazioni): D.6/D.6.1 (riqualificazione
  // energetica ≥30%) è il criterio di mitigazione climatica della Scheda 2, quindi ora è raggiunto solo
  // dal ramo 'esistente' di D.1 (non più una domanda indipendente valida per qualunque intervento); il
  // ramo 'nuova' ha un criterio di mitigazione climatica diverso (soglia NZEB, D.1.6). Aggiunte inoltre
  // l'esclusione degli edifici per combustibili fossili (D.0.3), la regola sulle caldaie a gas — sempre
  // escluse per nuova costruzione (D.1.7), ammesse a condizioni cumulative per ristrutturazione (D.1.8/
  // D.1.8.1) — e tre obiettivi DNSH prima del tutto assenti dal modulo: uso sostenibile delle risorse
  // idriche (D.8/D.8.1, limiti di consumo apparecchi idraulici), prevenzione dell'inquinamento da
  // materiali REACH (D.9) e protezione della biodiversità (D.10/D.10.1 aree sensibili, D.11/D.11.1 legno
  // FSC/PEFC). D.2/D.2.1 resta il proxy semplificato per l'adattamento climatico (Appendice A del
  // Regolamento Delegato UE 2021/2139), coerente con la metodologia indicata dalla guida per interventi
  // sotto i 10 milioni di euro.
  rootQuestionIds: ['D.0', 'D.0.3', 'D.1', 'D.2', 'D.3', 'D.4', 'D.5', 'D.8', 'D.9', 'D.10', 'D.11'],
  questions: {
    'D.0': {
      id: 'D.0',
      text: 'Le opere edili riguardano un impianto connesso al ciclo dei rifiuti?',
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.0.1'] },
      ],
    },
    'D.0.1': {
      id: 'D.0.1',
      text: "L'opera edifica o espande capacità di smaltimento in discarica o incenerimento di materiale riciclabile?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: divieto di connessione a filiere escluse ex art. 9 Reg. UE.', obiettivoDnsh: 'Economia circolare' },
        { value: 'no', label: 'No', activatesQuestionIds: ['D.0.2'] },
      ],
    },
    'D.0.2': {
      id: 'D.0.2',
      text: 'Si dispone di una valutazione di impatto ambientale?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['via_vinca'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['via_vinca_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: carenze autorizzative.', obiettivoDnsh: 'Autorizzazioni ambientali' },
      ],
    },
    'D.0.3': {
      id: 'D.0.3',
      text: "Le opere edili riguardano un edificio adibito all'estrazione, allo stoccaggio, al trasporto o alla produzione di combustibili fossili?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: "Potenzialmente non conforme: edificio adibito ad attività connesse ai combustibili fossili, incluso l'uso a valle (esclusione DNSH, salvo la deroga per impianti a gas naturale conformi all'Allegato III degli Orientamenti tecnici DNSH C/2023/111).", obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'D.1': {
      id: 'D.1',
      text: "Qual è la natura dell'intervento edilizio?",
      type: 'single',
      options: [
        { value: 'esistente', label: 'Ristrutturazione, manutenzione straordinaria o interventi su edificio esistente / area già urbanizzata', activatesQuestionIds: ['D.1.1', 'D.1.2', 'D.6', 'D.1.8'] },
        { value: 'nuova', label: 'Nuova costruzione o ampliamento volumetrico rilevante su suolo vergine / area libera', activatesQuestionIds: ['D.1.3', 'D.1.4', 'D.1.5', 'D.1.6', 'D.1.7'] },
      ],
    },
    'D.1.1': {
      id: 'D.1.1',
      text: "L'azienda detiene un titolo di godimento idoneo sull'immobile oggetto degli interventi?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['titolo_disponibilita'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['titolo_disponibilita_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mancanza del titolo di disponibilità.', obiettivoDnsh: 'Titolarità giuridica' },
      ],
    },
    'D.1.2': {
      id: 'D.1.2',
      text: "L'intervento è regolarmente assentito tramite i titoli edilizi previsti?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['titolo_edilizio'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['titolo_edilizio_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: carenze autorizzative.', obiettivoDnsh: 'Autorizzazioni Edilizie' },
      ],
    },
    'D.1.3': {
      id: 'D.1.3',
      text: "L'azienda detiene un titolo di godimento idoneo sull'area oggetto degli interventi?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['titolo_disponibilita'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['titolo_disponibilita_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mancanza del titolo di disponibilità.', obiettivoDnsh: 'Titolarità giuridica' },
      ],
    },
    'D.1.4': {
      id: 'D.1.4',
      text: "È disponibile il CDU per attestare l'inquadramento originario del terreno?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['cdu_terreno'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['cdu_terreno_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: carenze autorizzative.', obiettivoDnsh: 'Autorizzazioni Edilizie' },
      ],
    },
    'D.1.5': {
      id: 'D.1.5',
      text: 'La nuova costruzione comporta un aumento di superficie impermeabile?',
      type: 'single',
      options: [
        { value: 'no', label: 'No', activatesDocConditions: ['no_incremento_impermeabile'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['no_incremento_impermeabile_da_verificare'] },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.1.5.1'] },
      ],
    },
    'D.1.5.1': {
      id: 'D.1.5.1',
      text: 'Il progetto prevede sistemi di invarianza idraulica, vasche di laminazione o drenaggio per evitare sovraccarichi alla rete idrica?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['invarianza_idraulica'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['invarianza_idraulica_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: alterazione idrologica non mitigata.', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
      ],
    },
    'D.1.6': {
      id: 'D.1.6',
      text: "Il fabbisogno di energia primaria non rinnovabile dell'edificio, come costruito, non supera la soglia fissata per gli edifici a energia quasi zero (NZEB, D.I. 26 giugno 2015), attestato da APE?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['nzeb_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['nzeb_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: fabbisogno di energia primaria superiore alla soglia NZEB richiesta per gli edifici di nuova costruzione.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'D.1.7': {
      id: 'D.1.7',
      text: "Il progetto prevede l'installazione di caldaie a gas?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: per gli edifici di nuova costruzione le caldaie a gas sono esplicitamente escluse dal principio DNSH.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'D.1.8': {
      id: 'D.1.8',
      text: "Il progetto prevede l'installazione di caldaie a gas?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.1.8.1'] },
      ],
    },
    'D.1.8.1': {
      id: 'D.1.8.1',
      text: "L'installazione rispetta cumulativamente tutte le condizioni previste per l'ammissibilità delle caldaie a gas in un intervento di efficientamento (l'intervento fa parte di un programma di ristrutturazione/efficientamento che persegue almeno il 30% di risparmio di energia primaria, le nuove caldaie hanno etichetta energetica almeno A, il costo della sostituzione non supera il 20% del programma complessivo, l'installazione è inserita in una serie più ampia di misure di transizione energetica comprensive di fonti rinnovabili)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['caldaie_gas_conformi'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['caldaie_gas_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: caldaie a gas ammesse solo se rispettano cumulativamente tutte le condizioni previste (programma ≥30% di risparmio energetico, etichetta ≥A, costo ≤20% del programma, parte di misure di transizione più ampie).', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'D.2': {
      id: 'D.2',
      text: "L'immobile o l'area di intervento non ricade in zone classificate a rischio idrogeologico o idraulico elevato/molto elevato?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì, non ricade in zone a rischio', activatesDocConditions: ['rischio_idro_documentazione'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['rischio_idro_documentazione_da_verificare'] },
        { value: 'no', label: 'No, ricade in zona a rischio idrogeologico/idraulico elevato o molto elevato', activatesQuestionIds: ['D.2.1'] },
      ],
    },
    'D.2.1': {
      id: 'D.2.1',
      text: 'Il progetto prevede opere fisiche o accorgimenti strutturali specifici di mitigazione del rischio climatico locale?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['mitigazione_rischio'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['mitigazione_rischio_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: incremento del rischio climatico senza mitigazioni.', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
      ],
    },
    'D.3': {
      id: 'D.3',
      text: "Il capitolato speciale d'appalto e il computo metrico prevedono l'impiego di materiali edili conformi ai CAM Edilizia?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['cam_edilizia'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['cam_edilizia_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: violazione economia circolare dei materiali.', obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'D.4': {
      id: 'D.4',
      text: 'Il piano operativo di cantiere garantisce che almeno il 70% dei rifiuti non pericolosi sarà avviato a operazioni di recupero, riutilizzo o riciclo?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['pgrc'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['pgrc_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mancata garanzia di recupero dei rifiuti di cantiere.', obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'D.5': {
      id: 'D.5',
      text: "L'intervento comporta la rimozione o la manipolazione di manufatti contenenti amianto o altre sostanze pericolose?",
      type: 'single',
      options: [
        { value: 'nessuno', label: 'Nessun materiale pericoloso o amianto presente', activatesDocConditions: ['amianto_assente'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['amianto_assente_da_verificare'] },
        { value: 'si', label: 'Sì, presente amianto o materiali pericolosi', activatesQuestionIds: ['D.5.1'] },
      ],
    },
    'D.5.1': {
      id: 'D.5.1',
      text: "È previsto e autorizzato dall'ASL competente uno specifico piano di bonifica, rimozione e smaltimento in impianti certificati?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['amianto_bonifica'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['amianto_bonifica_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: carenza nella prevenzione dell'inquinamento.", obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
      ],
    },
    'D.6': {
      id: 'D.6',
      text: "L'intervento comporta una riqualificazione energetica dell'edificio (isolamento dell'involucro, impianti termici/elettrici, ecc.) tale da incidere sulla prestazione energetica?",
      type: 'single',
      options: [
        { value: 'no', label: "No, l'intervento non incide sulla prestazione energetica dell'edificio (es. manutenzione straordinaria non energetica)" },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.6.1'] },
      ],
    },
    'D.6.1': {
      id: 'D.6.1',
      text: 'L\'intervento comporta una riduzione del fabbisogno di energia primaria non rinnovabile pari o superiore al 30%, attestata da APE o Diagnosi Energetica ex-ante/ex-post asseverati?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['riqualificazione_energetica_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['riqualificazione_energetica_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mancato raggiungimento della soglia minima di risparmio energetico richiesta (≥30%).', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'D.8': {
      id: 'D.8',
      text: "Il progetto prevede l'installazione di apparecchi idraulici (rubinetti, docce, vasi sanitari, orinatoi)?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.8.1'] },
      ],
    },
    'D.8.1': {
      id: 'D.8.1',
      text: "Gli apparecchi idraulici rispettano i limiti di consumo/flusso previsti dai CAM Edilizia o da un'etichetta di prodotto equivalente riconosciuta nell'UE (es. European Water Label)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['acqua_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['acqua_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: apparecchi idraulici non conformi ai limiti di consumo idrico richiesti.', obiettivoDnsh: 'Uso sostenibile e protezione delle acque e delle risorse marine' },
      ],
    },
    'D.9': {
      id: 'D.9',
      text: "I materiali e le sostanze impiegati in cantiere sono privi di sostanze pericolose incluse nella Candidate List REACH (\"Authorization List\")?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['reach_materiali_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['reach_materiali_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: presenza di sostanze pericolose nei materiali impiegati (Regolamento REACH, Authorization List).', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
      ],
    },
    'D.10': {
      id: 'D.10',
      text: "L'intervento ricade in aree sensibili sotto il profilo della biodiversità (parchi e riserve naturali, siti della Rete Natura 2000, corridoi ecologici, altre aree tutelate, terreni ad elevata biodiversità/foreste) o in prossimità di esse?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.10.1'] },
      ],
    },
    'D.10.1': {
      id: 'D.10.1',
      text: 'È stata condotta la valutazione prevista (censimento floro-faunistico, Valutazione di Incidenza per siti Natura 2000, nulla osta per aree naturali protette) con esito favorevole?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['biodiversita_valutazione'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['biodiversita_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: valutazione di incidenza/censimento floro-faunistico mancante o con esito sfavorevole.', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
    'D.11': {
      id: 'D.11',
      text: "Il progetto prevede l'impiego di legno per strutture, rivestimenti o finiture?",
      type: 'single',
      options: [
        { value: 'no', label: 'No' },
        { value: 'si', label: 'Sì', activatesQuestionIds: ['D.11.1'] },
      ],
    },
    'D.11.1': {
      id: 'D.11.1',
      text: "Almeno l'80% del legno vergine impiegato è certificato FSC/PEFC (o certificazione equivalente) e il restante è legno riciclato/riutilizzato?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['legno_certificato'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['legno_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: legno impiegato privo delle certificazioni di sostenibilità richieste (FSC/PEFC o equivalente per almeno l'80% del legno vergine).", obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
      ],
    },
  },
  documentRows: [
    { id: 'D-std-nzeb', ambito: 'Standard', condition: 'nzeb_conforme', documento: "Attestato di Prestazione Energetica (APE) \"as built\" rilasciato da soggetto abilitato, che certifica il rispetto della soglia fissata per gli edifici a energia quasi zero (NZEB, D.I. 26 giugno 2015).", soggettoEmittente: 'Tecnico abilitato / Certificatore Energetico', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'D-cond-nzeb-verifica', ambito: 'Condizionale: Attestazione NZEB', condition: 'nzeb_da_verificare', documento: "Attestato di Prestazione Energetica (APE) \"as built\" rilasciato da soggetto abilitato, che certifica il rispetto della soglia fissata per gli edifici a energia quasi zero (NZEB, D.I. 26 giugno 2015).", soggettoEmittente: 'Tecnico abilitato / Certificatore Energetico', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'D-std-caldaie', ambito: 'Standard', condition: 'caldaie_gas_conformi', documento: 'Documentazione tecnica attestante il rispetto cumulativo delle condizioni di ammissibilità delle caldaie a gas (programma di efficientamento ≥30% di risparmio energetico, etichetta energetica ≥A, costo della sostituzione ≤20% del programma, misure di transizione energetica più ampie), conforme al Reg. UE 813/2013 e al Reg. Delegato UE 811/2013.', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'D-cond-caldaie-verifica', ambito: 'Condizionale: Ammissibilità caldaie a gas', condition: 'caldaie_gas_da_verificare', documento: 'Documentazione tecnica attestante il rispetto cumulativo delle condizioni di ammissibilità delle caldaie a gas (programma di efficientamento ≥30% di risparmio energetico, etichetta energetica ≥A, costo della sostituzione ≤20% del programma, misure di transizione energetica più ampie), conforme al Reg. UE 813/2013 e al Reg. Delegato UE 811/2013.', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'D-std-acqua', ambito: 'Standard', condition: 'acqua_conforme', documento: 'Schede tecniche di prodotto, certificazione dell\'edificio o etichetta di prodotto (es. European Water Label) attestanti il rispetto dei limiti di consumo/flusso previsti dai CAM Edilizia per gli apparecchi idraulici installati.', soggettoEmittente: 'Fornitore / Installatore', obiettivoDnsh: 'Uso sostenibile e protezione delle acque e delle risorse marine' },
    { id: 'D-cond-acqua-verifica', ambito: 'Condizionale: Conformità apparecchi idraulici', condition: 'acqua_da_verificare', documento: 'Schede tecniche di prodotto, certificazione dell\'edificio o etichetta di prodotto (es. European Water Label) attestanti il rispetto dei limiti di consumo/flusso previsti dai CAM Edilizia per gli apparecchi idraulici installati.', soggettoEmittente: 'Fornitore / Installatore', obiettivoDnsh: 'Uso sostenibile e protezione delle acque e delle risorse marine' },
    { id: 'D-std-reach', ambito: 'Standard', condition: 'reach_materiali_conforme', documento: 'Schede tecniche dei materiali e delle sostanze impiegati in cantiere attestanti l\'assenza di sostanze pericolose incluse nella Candidate List REACH (Authorization List, Reg. CE 1907/2006).', soggettoEmittente: 'Fornitore / Direttore dei lavori', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'D-cond-reach-verifica', ambito: 'Condizionale: Schede tecniche materiali REACH', condition: 'reach_materiali_da_verificare', documento: 'Schede tecniche dei materiali e delle sostanze impiegati in cantiere attestanti l\'assenza di sostanze pericolose incluse nella Candidate List REACH (Authorization List, Reg. CE 1907/2006).', soggettoEmittente: 'Fornitore / Direttore dei lavori', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'D-std-biodiversita', ambito: 'Standard', condition: 'biodiversita_valutazione', documento: 'Censimento floro-faunistico, Valutazione di Incidenza Ambientale (per siti Rete Natura 2000) o nulla osta dell\'ente competente (per aree naturali protette), con esito favorevole.', soggettoEmittente: 'Tecnico abilitato / Autorità competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'D-cond-biodiversita-verifica', ambito: 'Condizionale: Valutazione biodiversità', condition: 'biodiversita_da_verificare', documento: 'Censimento floro-faunistico, Valutazione di Incidenza Ambientale (per siti Rete Natura 2000) o nulla osta dell\'ente competente (per aree naturali protette), con esito favorevole.', soggettoEmittente: 'Tecnico abilitato / Autorità competente', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'D-std-legno', ambito: 'Standard', condition: 'legno_certificato', documento: 'Certificazioni FSC/PEFC o equivalente di prodotto rilasciata sotto accreditamento per il legno vergine impiegato (almeno l\'80%) e schede tecniche del legno riciclato/riutilizzato impiegato per la restante quota.', soggettoEmittente: 'Fornitore', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'D-cond-legno-verifica', ambito: 'Condizionale: Certificazione legno', condition: 'legno_da_verificare', documento: 'Certificazioni FSC/PEFC o equivalente di prodotto rilasciata sotto accreditamento per il legno vergine impiegato (almeno l\'80%) e schede tecniche del legno riciclato/riutilizzato impiegato per la restante quota.', soggettoEmittente: 'Fornitore', obiettivoDnsh: 'Protezione e ripristino della biodiversità e degli Ecosistemi' },
    { id: 'D-std-via', ambito: 'Standard', condition: 'via_vinca', documento: 'Valutazione di impatto ambientale (VIA/VInCA).', soggettoEmittente: 'Enti competenti', obiettivoDnsh: 'Autorizzazioni ambientali' },
    { id: 'D-cond-via-verifica', ambito: 'Condizionale: VInCA/VIA', condition: 'via_vinca_da_verificare', documento: 'Valutazione di impatto ambientale (VIA/VInCA).', soggettoEmittente: 'Enti competenti', obiettivoDnsh: 'Autorizzazioni ambientali' },
    { id: 'D-std-titolo', ambito: 'Standard', condition: 'titolo_disponibilita', documento: "Copia dell'atto di proprietà o del contratto di locazione/comodato registrato.", soggettoEmittente: 'Azienda/proprietario', obiettivoDnsh: 'Titolarità giuridica' },
    { id: 'D-cond-titolo-verifica', ambito: 'Condizionale: Titolo di disponibilità', condition: 'titolo_disponibilita_da_verificare', documento: "Copia dell'atto di proprietà o del contratto di locazione/comodato registrato.", soggettoEmittente: 'Azienda/proprietario', obiettivoDnsh: 'Titolarità giuridica' },
    { id: 'D-std-titoloedilizio', ambito: 'Standard', condition: 'titolo_edilizio', documento: 'Titoli edilizi previsti (es. CILA, SCIA, Permesso di Costruire rilasciato da SUE o SUAP).', soggettoEmittente: 'Enti competenti', obiettivoDnsh: 'Autorizzazioni Edilizie' },
    { id: 'D-cond-titoloedilizio-verifica', ambito: 'Condizionale: Titolo Edilizio', condition: 'titolo_edilizio_da_verificare', documento: 'Titoli edilizi previsti (es. CILA, SCIA, Permesso di Costruire rilasciato da SUE o SUAP).', soggettoEmittente: 'Enti competenti', obiettivoDnsh: 'Autorizzazioni Edilizie' },
    { id: 'D-std-cdu', ambito: 'Standard', condition: 'cdu_terreno', documento: "Certificato di Destinazione Urbanistica (CDU) attestante l'inquadramento originario dell'area.", soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Autorizzazioni Edilizie' },
    { id: 'D-cond-cdu-verifica', ambito: 'Condizionale: CDU', condition: 'cdu_terreno_da_verificare', documento: "Certificato di Destinazione Urbanistica (CDU) attestante l'inquadramento originario dell'area.", soggettoEmittente: 'Ente competente', obiettivoDnsh: 'Autorizzazioni Edilizie' },
    { id: 'D-std-impermeabile', ambito: 'Standard', condition: 'no_incremento_impermeabile', documento: 'Relazione tecnica descrittiva che attesta che il progetto non comporta aumento di superficie impermeabile.', soggettoEmittente: 'Tecnico Abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-cond-impermeabile-verifica', ambito: 'Condizionale: Relazione tecnica', condition: 'no_incremento_impermeabile_da_verificare', documento: 'Relazione tecnica descrittiva che attesta che il progetto non comporta aumento di superficie impermeabile.', soggettoEmittente: 'Tecnico Abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-std-invarianza', ambito: 'Standard', condition: 'invarianza_idraulica', documento: 'Progetto e calcolo di invarianza idraulica: Documento tecnico per la gestione delle acque meteoriche e dei drenaggi.', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-cond-invarianza-verifica', ambito: 'Condizionale: Progetto', condition: 'invarianza_idraulica_da_verificare', documento: 'Progetto e calcolo di invarianza idraulica: Documento tecnico per la gestione delle acque meteoriche e dei drenaggi.', soggettoEmittente: 'Tecnico abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-std-rischioidro', ambito: 'Standard', condition: 'rischio_idro_documentazione', documento: 'Estratto PAI / Relazione geologica e idrogeologica: Documentazione tecnica attestante la perimetrazione del rischio idrogeologico del sito.', soggettoEmittente: 'Enti competenti/tecnici abilitati', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-cond-rischioidro-verifica', ambito: 'Condizionale: Documentazione rischio idrogeologico', condition: 'rischio_idro_documentazione_da_verificare', documento: 'Estratto PAI / Relazione geologica e idrogeologica: Documentazione tecnica attestante la perimetrazione del rischio idrogeologico del sito.', soggettoEmittente: 'Enti competenti/tecnici abilitati', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-std-vulnerabilita', ambito: 'Standard', condition: 'mitigazione_rischio', documento: 'Relazione di vulnerabilità climatica e progetto delle opere di mitigazione: Elaborato firmato da tecnico abilitato che descrive le contromisure strutturali adottate.', soggettoEmittente: 'Tecnico Abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-cond-vulnerabilita-verifica', ambito: 'Condizionale: Relazione di vulnerabilità', condition: 'mitigazione_rischio_da_verificare', documento: 'Relazione di vulnerabilità climatica e progetto delle opere di mitigazione: Elaborato firmato da tecnico abilitato che descrive le contromisure strutturali adottate.', soggettoEmittente: 'Tecnico Abilitato', obiettivoDnsh: 'Adattamento ai cambiamenti climatici' },
    { id: 'D-std-cam', ambito: 'Standard', condition: 'cam_edilizia', documento: "Dichiarazione del progettista / direttore dei lavori o estratto del capitolato speciale d'appalto.", soggettoEmittente: 'Responsabile di cantiere', obiettivoDnsh: 'Economia circolare' },
    { id: 'D-cond-cam-verifica', ambito: 'Condizionale: Attestazione Conformità CAM Edilizia', condition: 'cam_edilizia_da_verificare', documento: "Dichiarazione del progettista / direttore dei lavori o estratto del capitolato speciale d'appalto.", soggettoEmittente: 'Responsabile di cantiere', obiettivoDnsh: 'Economia circolare' },
    { id: 'D-std-pgrc', ambito: 'Standard', condition: 'pgrc', documento: 'Piano di Gestione dei Rifiuti di Cantiere (PGRC).', soggettoEmittente: 'Tecnici di cantiere', obiettivoDnsh: 'Economia circolare' },
    { id: 'D-cond-pgrc-verifica', ambito: 'Condizionale: PGRC', condition: 'pgrc_da_verificare', documento: 'Piano di Gestione dei Rifiuti di Cantiere (PGRC).', soggettoEmittente: 'Tecnici di cantiere', obiettivoDnsh: 'Economia circolare' },
    { id: 'D-std-amianto', ambito: 'Standard', condition: 'amianto_assente', documento: 'Dichiarazione formale di accertamento di assenza di amianto o materiali pericolosi.', soggettoEmittente: 'Tecnico Abilitato', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'D-cond-amianto-verifica', ambito: 'Condizionale: Accertamento assenza amianto e materiali pericolosi', condition: 'amianto_assente_da_verificare', documento: 'Dichiarazione formale di accertamento di assenza di amianto o materiali pericolosi.', soggettoEmittente: 'Tecnico Abilitato', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'D-std-bonifica-amianto', ambito: 'Standard', condition: 'amianto_bonifica', documento: "Piano di Lavoro / Notifica di bonifica amianto: Provvedimento di approvazione rilasciato dall'ASL competente e formulari di identificazione rifiuti (FIR).", soggettoEmittente: 'Tecnici abilitati/Enti competenti', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'D-cond-bonifica-amianto-verifica', ambito: 'Condizionale: Documentazione sicurezza e bonifiche', condition: 'amianto_bonifica_da_verificare', documento: "Piano di Lavoro / Notifica di bonifica amianto: Provvedimento di approvazione rilasciato dall'ASL competente e formulari di identificazione rifiuti (FIR).", soggettoEmittente: 'Tecnici abilitati/Enti competenti', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'D-std-energetica', ambito: 'Standard', condition: 'riqualificazione_energetica_conforme', documento: 'Attestati di Prestazione Energetica (APE) o Diagnosi Energetica ex-ante ed ex-post asseverati, attestanti una riduzione di energia primaria non rinnovabile ≥30%.', soggettoEmittente: 'Tecnico abilitato / Certificatore Energetico', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'D-cond-energetica-verifica', ambito: 'Condizionale: Attestazione Efficienza Energetica', condition: 'riqualificazione_energetica_da_verificare', documento: 'Attestati di Prestazione Energetica (APE) o Diagnosi Energetica ex-ante ed ex-post asseverati, attestanti una riduzione di energia primaria non rinnovabile ≥30%.', soggettoEmittente: 'Tecnico abilitato / Certificatore Energetico', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
  ],
};

const MODULE_E: DnshModuleDefinition = {
  id: 'E',
  label: 'Carrelli elevatori, veicoli commerciali o mezzi di movimentazione interna',
  schedaRef: 'Scheda MEF 9',
  // Riverificato integralmente sul testo della Scheda MEF 9 (Acquisto, noleggio, leasing di veicoli),
  // Regime 2 (nessun contributo sostanziale — coerente con misure di sovvenzione a PMI sotto i 10
  // milioni di euro). La precedente E.1 (blocco per raccolta rifiuti indifferenziati/discariche/
  // inceneritori) è stata RIMOSSA: non trova riscontro nel testo della scheda, che anzi ammette
  // esplicitamente i veicoli N2/N3 adibiti alla raccolta rifiuti purché conformi al CAM D.M. 23 giugno
  // 2022 n. 255; la "lista di esclusione" citata dalla scheda è un concetto di Regime 1 (misure con
  // tagging climatico), non applicabile al Regime 2 qui modellato. Aggiunta la categoria L (due/tre
  // ruote e dispositivi per la mobilità personale, a zero emissioni) e due requisiti finora assenti:
  // Euro 6/veicoli puliti (prevenzione inquinamento, Reg. CE 715/2007 e Direttiva 2009/33/CE, solo
  // veicoli leggeri) e riutilizzabilità/riciclabilità 85%/recuperabilità 95% del peso (economia
  // circolare, Direttiva 2005/64/CE, categorie M1/N1/N2/N3). I carrelli elevatori e i mezzi di
  // movimentazione interna non circolano su strada e non rientrano nelle categorie di omologazione
  // M/N/L della scheda: il criterio per tipologia di alimentazione applicato (E.2i) resta quindi una
  // estrapolazione ragionevole (analoga a Reg. UE 2016/1628 "Stage V" per macchinari mobili non
  // stradali), non una citazione diretta della Scheda 9.
  rootQuestionIds: ['E.2', 'E.3', 'E.4'],
  questions: {
    'E.2': {
      id: 'E.2',
      text: "Qual è la tipologia del mezzo oggetto dell'investimento?",
      type: 'single',
      options: [
        { value: 'interna', label: 'Carrello elevatore o mezzo di movimentazione interna (non immatricolato per la circolazione su strada)', activatesQuestionIds: ['E.2i'] },
        { value: 'leggero', label: 'Veicolo leggero su strada (categoria M1/N1 — autovetture, furgoni ≤ 3,5 t)', activatesQuestionIds: ['E.2a'] },
        { value: 'passeggeri', label: 'Veicolo per trasporto passeggeri (categoria M2/M3 — autobus)', activatesQuestionIds: ['E.2b'] },
        { value: 'pesante', label: 'Veicolo pesante (categoria N2/N3 — autocarri > 3,5 t)', activatesQuestionIds: ['E.2c'] },
        { value: 'due_tre_ruote', label: 'Veicolo a due o tre ruote, o dispositivo per la mobilità personale (categoria L)', activatesQuestionIds: ['E.2e'] },
        { value: 'speciale', label: 'Veicolo per scopi speciali (sanitario di emergenza, raccolta/trasporto rifiuti, monitoraggio del territorio)', activatesQuestionIds: ['E.2d'] },
      ],
    },
    'E.2i': {
      id: 'E.2i',
      text: "Qual è la tipologia di alimentazione del mezzo?",
      type: 'single',
      options: [
        { value: 'elettrica', label: 'Elettrica pura', activatesQuestionIds: ['E.2i.1'] },
        { value: 'idrogeno', label: 'Idrogeno', activatesQuestionIds: ['E.2i.2'] },
        { value: 'ibrida', label: 'Ibrida', activatesQuestionIds: ['E.2i.3'] },
        { value: 'termica', label: 'Termica', activatesQuestionIds: ['E.2i.4'] },
      ],
    },
    'E.2i.1': {
      id: 'E.2i.1',
      text: 'I sistemi di ricarica delle batterie sono dotati di dispositivi per la riduzione delle perdite energetiche e la gestione intelligente dei cicli di carica?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['elettrica_ricarica'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['elettrica_ricarica_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: requisiti di ecoefficienza non rispettati.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2i.2': {
      id: 'E.2i.2',
      text: "L'azienda si impegna a non utilizzare idrogeno grigio (prodotto da reforming di gas naturale senza cattura di CO2)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['idrogeno_impegno'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['idrogeno_impegno_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: impronta fossile non mitigata.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2i.3': {
      id: 'E.2i.3',
      text: 'Il mezzo ibrido rispetta i limiti massimi di emissione di CO2 stabiliti per la categoria e sussistono motivazioni tecniche documentate per cui non è stato possibile optare per una soluzione 100% a zero emissioni?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['ibrida_relazione'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['ibrida_relazione_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: impronta fossile non mitigata.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2i.4': {
      id: 'E.2i.4',
      text: 'I motori termici rispettano i più recenti standard europei sulle emissioni inquinanti (Stage V per i macchinari mobili non stradali - Regolamento UE 2016/1628, o Euro 6 per i veicoli commerciali leggeri)?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['termica_omologazione'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['termica_omologazione_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: impronta fossile non mitigata.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2a': {
      id: 'E.2a',
      text: "Il veicolo rispetta la soglia di emissione CO2 DNSH prevista per la categoria M1/N1 in base alla data di acquisizione (fino al 31/12/2025: emissioni specifiche < 50 gCO2/km; dal 1/1/2026: emissioni pari a zero, ex Reg. UE 2019/631)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['leggero_conforme'], activatesQuestionIds: ['E.2a.1'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['leggero_da_verificare'], activatesQuestionIds: ['E.2a.1'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: emissioni CO2 superiori alla soglia prevista per la categoria M1/N1.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2a.1': {
      id: 'E.2a.1',
      text: "Il veicolo è inoltre conforme ai requisiti della più recente fase di omologazione Euro 6 (Reg. CE 715/2007) e alle soglie per veicoli puliti di cui alla Direttiva 2009/33/CE?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['euro6_conforme'], activatesQuestionIds: ['E.2a.2'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['euro6_da_verificare'], activatesQuestionIds: ['E.2a.2'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: veicolo leggero non conforme ai requisiti di omologazione Euro 6 e alle soglie per veicoli puliti (Direttiva 2009/33/CE).', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
      ],
    },
    'E.2a.2': {
      id: 'E.2a.2',
      text: "Il veicolo è riutilizzabile/riciclabile per almeno l'85% del peso e riutilizzabile/recuperabile per almeno il 95% del peso (Direttiva 2005/64/CE)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['riciclabilita_leggero_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['riciclabilita_leggero_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: veicolo leggero non conforme ai requisiti minimi di riutilizzabilità/riciclabilità (85%) e recuperabilità (95%) del peso (Direttiva 2005/64/CE).", obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'E.2e': {
      id: 'E.2e',
      text: 'Il veicolo/dispositivo ha emissioni di CO2 allo scarico pari a zero (calcolate secondo la prova prevista dal Regolamento UE 168/2013) ed è a trazione elettrica a batteria?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['due_tre_ruote_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['due_tre_ruote_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: veicolo di categoria L non conforme al requisito di zero emissioni previsto dal Regime 2 (Reg. UE 168/2013).', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2b': {
      id: 'E.2b',
      text: "Il veicolo rispetta i requisiti DNSH per il trasporto passeggeri di categoria M2/M3: emissioni dirette di CO2 pari a zero per i servizi urbani/suburbani, oppure — solo per i servizi interurbani e fino al 31/12/2025 — conformità alla normativa EURO VI più recente (Reg. UE 2019/1242 e Reg. CE 595/2009)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['passeggeri_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['passeggeri_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mezzo non conforme ai requisiti DNSH per il trasporto passeggeri (categoria M2/M3).', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2c': {
      id: 'E.2c',
      text: "Il veicolo pesante (categoria N2/N3) è a zero emissioni, oppure — solo se non tecnologicamente ed economicamente fattibile per mezzi oltre 7,5 t — è classificabile come veicolo pesante a basse emissioni o alimentato a biogas/biometano nel rispetto dei criteri di sostenibilità UE (Reg. UE 2019/1242)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['pesante_conforme'], activatesQuestionIds: ['E.2c.1'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['pesante_da_verificare'], activatesQuestionIds: ['E.2c.1'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: mezzo pesante non conforme ai requisiti DNSH per la categoria N2/N3.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.2c.1': {
      id: 'E.2c.1',
      text: "Il veicolo è riutilizzabile/riciclabile per almeno l'85% del peso e riutilizzabile/recuperabile per almeno il 95% del peso (Direttiva 2005/64/CE)?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['riciclabilita_pesante_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['riciclabilita_pesante_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: "Potenzialmente non conforme: veicolo pesante non conforme ai requisiti minimi di riutilizzabilità/riciclabilità (85%) e recuperabilità (95%) del peso (Direttiva 2005/64/CE).", obiettivoDnsh: 'Economia circolare' },
      ],
    },
    'E.2d': {
      id: 'E.2d',
      text: 'Per il veicolo a scopo speciale è dimostrata l\'assenza di una tecnologia a zero emissioni disponibile per lo scopo specifico, a giustificazione dell\'eventuale motorizzazione ibrida (combustibile/batteria) adottata?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì (zero emissioni disponibile e adottata, oppure deroga ibrida motivata)', activatesDocConditions: ['speciale_conforme'] },
        { value: 'da_verificare', label: 'Da verificare', activatesDocConditions: ['speciale_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: motorizzazione a combustione tradizionale senza giustificazione di assenza di alternative a zero emissioni.', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
      ],
    },
    'E.3': {
      id: 'E.3',
      text: 'È previsto un piano di manutenzione che garantisca la prevenzione di sversamenti accidentali di oli idraulici/lubrificanti e la corretta gestione a fine vita delle batterie?',
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['manutenzione'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['manutenzione_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: rischio di contaminazione ambientale.', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
      ],
    },
    'E.4': {
      id: 'E.4',
      text: "Il contratto con il fornitore prevede impegni formali per il ritiro e l'avvio a centri di recupero e riciclo autorizzati dei mezzi a fine vita e delle relative componenti critiche?",
      type: 'single',
      options: [
        { value: 'si', label: 'Sì', activatesDocConditions: ['contratto_ritiro'] },
        { value: 'da_valutare', label: 'Da valutare', activatesDocConditions: ['contratto_ritiro_da_verificare'] },
        { value: 'no', label: 'No', trigger: 'block', triggerMessage: 'Potenzialmente non conforme: rischio di contaminazione ambientale.', obiettivoDnsh: 'Economia circolare' },
      ],
    },
  },
  documentRows: [
    { id: 'E-std-ricarica', ambito: 'Standard', condition: 'elettrica_ricarica', documento: 'Scheda tecnica delle batterie e dei caricabatterie.', soggettoEmittente: 'Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-ricarica-verifica', ambito: 'Condizionale: Scheda tecnica', condition: 'elettrica_ricarica_da_verificare', documento: 'Scheda tecnica delle batterie e dei caricabatterie.', soggettoEmittente: 'Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-idrogeno', ambito: 'Standard', condition: 'idrogeno_impegno', documento: 'Dichiarazione impegno a non utilizzare idrogeno grigio (da verificare ex-post).', soggettoEmittente: 'Legale Rappresentante', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-idrogeno-verifica', ambito: "Condizionale: Dichiarazione d'impegno", condition: 'idrogeno_impegno_da_verificare', documento: 'Dichiarazione impegno a non utilizzare idrogeno grigio (da verificare ex-post).', soggettoEmittente: 'Legale Rappresentante', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-ibrida', ambito: 'Standard', condition: 'ibrida_relazione', documento: 'Relazione tecnica motivazionale e dati di omologazione CO2.', soggettoEmittente: 'Tecnico abilitato/Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-ibrida-verifica', ambito: 'Condizionale: Relazione e Dati omologazione', condition: 'ibrida_relazione_da_verificare', documento: 'Relazione tecnica motivazionale e dati di omologazione CO2.', soggettoEmittente: 'Tecnico abilitato/Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-termica', ambito: 'Standard', condition: 'termica_omologazione', documento: 'Certificato di Omologazione.', soggettoEmittente: 'Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-termica-verifica', ambito: 'Condizionale: Certificato di Omologazione', condition: 'termica_omologazione_da_verificare', documento: 'Certificato di Omologazione.', soggettoEmittente: 'Produttore', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-leggero', ambito: 'Standard', condition: 'leggero_conforme', documento: 'Carta di circolazione o libretto di omologazione attestante il rispetto della soglia di emissione CO2 prevista per la categoria M1/N1 in base alla data di acquisizione (Reg. UE 2019/631).', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-leggero-verifica', ambito: 'Condizionale: Omologazione emissioni M1/N1', condition: 'leggero_da_verificare', documento: 'Carta di circolazione o libretto di omologazione attestante il rispetto della soglia di emissione CO2 prevista per la categoria M1/N1 in base alla data di acquisizione (Reg. UE 2019/631).', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-passeggeri', ambito: 'Standard', condition: 'passeggeri_conforme', documento: "Documentazione di omologazione attestante emissioni dirette di CO2 pari a zero (categoria M2/M3), o conformità EURO VI più recente per i servizi interurbani ammessi in deroga transitoria (Reg. UE 2019/1242 e Reg. CE 595/2009).", soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-passeggeri-verifica', ambito: 'Condizionale: Omologazione emissioni M2/M3', condition: 'passeggeri_da_verificare', documento: "Documentazione di omologazione attestante emissioni dirette di CO2 pari a zero (categoria M2/M3), o conformità EURO VI più recente per i servizi interurbani ammessi in deroga transitoria (Reg. UE 2019/1242 e Reg. CE 595/2009).", soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-pesante', ambito: 'Standard', condition: 'pesante_conforme', documento: 'Documentazione di omologazione attestante la classificazione come veicolo pesante a zero o basse emissioni (categoria N2/N3, Reg. UE 2019/1242), o conformità ai criteri di sostenibilità UE per l\'alimentazione a biogas/biometano.', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-pesante-verifica', ambito: 'Condizionale: Omologazione emissioni N2/N3', condition: 'pesante_da_verificare', documento: 'Documentazione di omologazione attestante la classificazione come veicolo pesante a zero o basse emissioni (categoria N2/N3, Reg. UE 2019/1242), o conformità ai criteri di sostenibilità UE per l\'alimentazione a biogas/biometano.', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-euro6', ambito: 'Standard', condition: 'euro6_conforme', documento: 'Certificato di omologazione Euro 6 (Reg. CE 715/2007) attestante la conformità alle soglie per veicoli puliti di cui alla Direttiva 2009/33/CE.', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'E-cond-euro6-verifica', ambito: 'Condizionale: Certificato di omologazione Euro 6', condition: 'euro6_da_verificare', documento: 'Certificato di omologazione Euro 6 (Reg. CE 715/2007) attestante la conformità alle soglie per veicoli puliti di cui alla Direttiva 2009/33/CE.', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: "Prevenzione e riduzione dell'inquinamento" },
    { id: 'E-std-riciclabilita-leggero', ambito: 'Standard', condition: 'riciclabilita_leggero_conforme', documento: "Certificato di omologazione o dichiarazione del produttore attestante che il veicolo è riutilizzabile/riciclabile per almeno l'85% e riutilizzabile/recuperabile per almeno il 95% del peso (Direttiva 2005/64/CE).", soggettoEmittente: 'Costruttore', obiettivoDnsh: 'Economia circolare' },
    { id: 'E-cond-riciclabilita-leggero-verifica', ambito: 'Condizionale: Certificato/dichiarazione riciclabilità', condition: 'riciclabilita_leggero_da_verificare', documento: "Certificato di omologazione o dichiarazione del produttore attestante che il veicolo è riutilizzabile/riciclabile per almeno l'85% e riutilizzabile/recuperabile per almeno il 95% del peso (Direttiva 2005/64/CE).", soggettoEmittente: 'Costruttore', obiettivoDnsh: 'Economia circolare' },
    { id: 'E-std-riciclabilita-pesante', ambito: 'Standard', condition: 'riciclabilita_pesante_conforme', documento: "Documentazione presentata in fase di gara attestante che il veicolo è riutilizzabile/riciclabile per almeno l'85% e riutilizzabile/recuperabile per almeno il 95% del peso (Direttiva 2005/64/CE).", soggettoEmittente: 'Concorrente / Fornitore', obiettivoDnsh: 'Economia circolare' },
    { id: 'E-cond-riciclabilita-pesante-verifica', ambito: 'Condizionale: Documentazione riciclabilità', condition: 'riciclabilita_pesante_da_verificare', documento: "Documentazione presentata in fase di gara attestante che il veicolo è riutilizzabile/riciclabile per almeno l'85% e riutilizzabile/recuperabile per almeno il 95% del peso (Direttiva 2005/64/CE).", soggettoEmittente: 'Concorrente / Fornitore', obiettivoDnsh: 'Economia circolare' },
    { id: 'E-std-due-tre-ruote', ambito: 'Standard', condition: 'due_tre_ruote_conforme', documento: 'Certificato di conformità o dichiarazione del costruttore attestante emissioni di CO2 allo scarico pari a zero (Reg. UE 168/2013) e trazione elettrica a batteria.', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-due-tre-ruote-verifica', ambito: 'Condizionale: Certificato di conformità', condition: 'due_tre_ruote_da_verificare', documento: 'Certificato di conformità o dichiarazione del costruttore attestante emissioni di CO2 allo scarico pari a zero (Reg. UE 168/2013) e trazione elettrica a batteria.', soggettoEmittente: 'Costruttore / Concessionario', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-speciale', ambito: 'Standard', condition: 'speciale_conforme', documento: "Relazione tecnica giustificativa dell'assenza di una tecnologia a zero emissioni disponibile per lo scopo specifico del veicolo speciale, con indicazione della motorizzazione ibrida adottata.", soggettoEmittente: 'Tecnico abilitato / Ente richiedente', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-speciale-verifica', ambito: 'Condizionale: Relazione giustificativa deroga ibrida', condition: 'speciale_da_verificare', documento: "Relazione tecnica giustificativa dell'assenza di una tecnologia a zero emissioni disponibile per lo scopo specifico del veicolo speciale, con indicazione della motorizzazione ibrida adottata.", soggettoEmittente: 'Tecnico abilitato / Ente richiedente', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-manutenzione', ambito: 'Standard', condition: 'manutenzione', documento: 'Procedure di manutenzione/accordi di manutenzione e reso.', soggettoEmittente: 'Tecnici aziendali/Fornitori', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-cond-manutenzione-verifica', ambito: 'Condizionale: Procedure e Accordi di manutenzione', condition: 'manutenzione_da_verificare', documento: 'Procedure di manutenzione/accordi di manutenzione e reso.', soggettoEmittente: 'Tecnici aziendali/Fornitori', obiettivoDnsh: 'Mitigazione del cambiamento climatico' },
    { id: 'E-std-contratto', ambito: 'Standard', condition: 'contratto_ritiro', documento: 'Contratto con il fornitore con impegni formali al ritiro e allo smaltimento del mezzo e dei principali componenti a fine vita.', soggettoEmittente: 'Fornitore', obiettivoDnsh: 'Economia circolare' },
    { id: 'E-cond-contratto-verifica', ambito: 'Condizionale: Contratto', condition: 'contratto_ritiro_da_verificare', documento: 'Contratto con il fornitore con impegni formali al ritiro e allo smaltimento del mezzo e dei principali componenti a fine vita.', soggettoEmittente: 'Fornitore', obiettivoDnsh: 'Economia circolare' },
  ],
};

// I 6 obiettivi ambientali DNSH, con la dicitura esatta usata dalla Guida Operativa MEF (sezione
// "D. VINCOLI DNSH" di ogni scheda tecnica) — non la formulazione del Regolamento Tassonomia UE
// 2020/852, leggermente diversa (es. "Mitigazione del cambiamento climatico", singolare, non "dei
// cambiamenti climatici"). Ogni DnshDocumentRowDef.obiettivoDnsh e ogni opzione con trigger 'block'
// usano una di queste 6 diciture, salvo le categorie procedurali (Titolarità giuridica,
// Autorizzazioni Edilizie, Autorizzazioni ambientali) che non sono un obiettivo ambientale in senso
// stretto e restano escluse dal riepilogo per obiettivo.
export const DNSH_OBJECTIVES = [
  'Mitigazione del cambiamento climatico',
  'Adattamento ai cambiamenti climatici',
  'Uso sostenibile e protezione delle acque e delle risorse marine',
  'Economia circolare',
  "Prevenzione e riduzione dell'inquinamento",
  'Protezione e ripristino della biodiversità e degli Ecosistemi',
] as const;

export type DnshObjective = typeof DNSH_OBJECTIVES[number];

export function isDnshObjective(value: string): value is DnshObjective {
  return (DNSH_OBJECTIVES as readonly string[]).includes(value);
}

export const DNSH_MODULES: Record<DnshCespiteId, DnshModuleDefinition> = {
  A: MODULE_A,
  B: MODULE_B,
  C: MODULE_C,
  D: MODULE_D,
  E: MODULE_E,
};

export const DNSH_CESPITE_LABELS: Record<DnshCespiteId, string> = {
  A: MODULE_A.label,
  B: MODULE_B.label,
  C: MODULE_C.label,
  D: MODULE_D.label,
  E: MODULE_E.label,
};

// Un'opzione è "condizionale" — va evidenziata come prescrizione (giallo/triangolo nell'interfaccia)
// e porta il cespite allo stato 'condizionato' — se ha un trigger 'warning' esplicito, OPPURE se
// attiva almeno una riga della tabella documentale del modulo il cui ambito è "Condizionale: ..."
// (es. A.4b "Da verificare" attiva la riga "Condizionale: Dichiarazione SVHC REACH", pur non avendo
// un trigger 'warning' proprio: l'esito condizionale nasce dal documento richiesto, non da un
// rischio esplicito come nel caso di ETS o vincoli paesaggistici).
export function isOptionConditional(module: DnshModuleDefinition, option: DnshQuestionOption): boolean {
  if (option.trigger === 'warning') return true;
  if (!option.activatesDocConditions || option.activatesDocConditions.length === 0) return false;
  return option.activatesDocConditions.some(cond =>
    module.documentRows.some(row => row.condition === cond && row.ambito.toLowerCase().startsWith('condizionale'))
  );
}

// Una riga condizionale della tabella documentale ha due esiti possibili, derivati automaticamente
// dal soggetto che emette il documento richiesto (già presente in ogni riga, nessuna autorship
// aggiuntiva per domanda): se il documento richiede l'intervento di un soggetto tecnico/terzo
// indipendente (tecnico abilitato, certificatore, ingegnere, ente/autorità competente) l'esito è
// "Verifica tecnica necessaria" — manca ancora un accertamento sostanziale. Se il documento è
// emesso dalla filiera commerciale o dal beneficiario stesso (produttore, fornitore, costruttore,
// legale rappresentante, proprietà) l'esito è "Conforme con prescrizione" — il requisito è nella
// sostanza soddisfatto, manca solo la raccolta di un documento facilmente ottenibile.
const TECHNICAL_ISSUER_PATTERN = /tecnic|certificat|ingegner|autorit|ente compet|enti compet|antincendio/i;

export function getDocRowConditionalKind(row: DnshDocumentRowDef): 'prescrizione' | 'verifica_tecnica' {
  return TECHNICAL_ISSUER_PATTERN.test(row.soggettoEmittente) ? 'verifica_tecnica' : 'prescrizione';
}

// Esito testuale di una riga condizionale, usato nei messaggi di prescrizione mostrati nell'esito
// del cespite e come etichetta dello stato nel frame a due colonne domanda/documento.
export function getConditionalOutcomeLabel(row: DnshDocumentRowDef): string {
  return getDocRowConditionalKind(row) === 'verifica_tecnica' ? 'Verifica tecnica necessaria' : 'Conforme con prescrizione';
}

// Esito di dominio ('conforme_con_prescrizione' | 'verifica_tecnica_necessaria') di una riga
// condizionale, per DnshDocRowOutcome in types.ts.
export function getConditionalOutcomeKey(row: DnshDocumentRowDef): 'conforme_con_prescrizione' | 'verifica_tecnica_necessaria' {
  return getDocRowConditionalKind(row) === 'verifica_tecnica' ? 'verifica_tecnica_necessaria' : 'conforme_con_prescrizione';
}

// Etichetta del "flag" manuale che il consulente spunta per segnare una riga come risolta — diversa
// a seconda della natura della sospensione: un documento da raccogliere dalla filiera commerciale
// ("Documento raccolto") contro un accertamento tecnico ancora da svolgere ("Verifica completata").
export function getResolutionFlagLabel(row: DnshDocumentRowDef): string {
  return getDocRowConditionalKind(row) === 'verifica_tecnica' ? 'Verifica completata' : 'Documento raccolto';
}
