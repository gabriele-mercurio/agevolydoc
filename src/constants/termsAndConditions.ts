export const TERMS_VERSION = '1.0 – Settembre 2026';

export const TERMS_DECLARATION_INTRO = 
  "L'Utente dichiara di aver letto attentamente, compreso e di approvare specificamente ed espressamente, le disposizioni contenute nelle Condizioni Generali di Contratto e Termini di servizio.";

export const SPECIFIC_CLAUSES_DECLARATION = 
  "L'utente dichiara di aver letto attentamente, compreso e di approvare specificatamente ed espressamente le clausole di cui all'Art. 10 delle Condizioni Generali di Contratto e Termini di servizio ai sensi degli artt. 1341 e 1342 del Codice Civile Italiano.";

export interface ContractArticle {
  number: string;
  title: string;
  content: string[];
}

export const CONTRACT_SECTIONS = {
  header: {
    title: 'CONDIZIONI GENERALI DI CONTRATTO E TERMINI DI SERVIZIO',
    subtitle: 'Piattaforma Software SaaS "Agevoly"',
    version: 'Versione 1.0 – Ultimo aggiornamento: Settembre 2026'
  },
  premisesAndDefinitions: {
    title: 'PREMESSE E DEFINIZIONI',
    intro: 'Nelle presenti Condizioni Generali i seguenti termini hanno il significato qui attribuito:',
    definitions: [
      {
        term: 'Fornitore',
        desc: 'la ditta titolare e gestore della piattaforma software Agevoly Gabriele Chiocchetti, con sede in Viareggio (LU) p.iva 01979510490.'
      },
      {
        term: 'Piattaforma o Servizio',
        desc: "l'applicazione web SaaS (Software as a Service) denominata \"Agevoly\", accessibile via internet, comprensiva di tutti gli applicativi, algoritmi, database e interfacce utente tempo per tempo sviluppati."
      },
      {
        term: 'Utente o Consulente',
        desc: 'il professionista, studio professionale, società o intermediario titolare di Partita IVA che perfeziona la registrazione per scopi professionali (B2B).'
      },
      {
        term: 'Collaboratore',
        desc: "il soggetto dipendente o incaricato dall'Utente, autorizzato ad accedere alla piattaforma sotto la responsabilità dell'Utente medesimo."
      },
      {
        term: 'Cliente / Impresa',
        desc: "l'impresa terza per conto della quale l'Utente effettua elaborazioni o carica documenti sulla Piattaforma."
      },
      {
        term: 'Crediti Operativi',
        desc: "l'unità di misura virtuale prepagata necessaria per l'esecuzione delle singole operazioni all'interno della Piattaforma."
      }
    ]
  },
  articles: [
    {
      number: 'ART. 1',
      title: "OGGETTO DEL CONTRATTO E LICENZA D'USO",
      content: [
        "1.1. Il Fornitore concede all'Utente una licenza d'uso non esclusiva, personale, temporanea, non trasferibile e revocabile per l'accesso e l'utilizzo dei servizi offerti tramite la Piattaforma.",
        "1.2. I servizi offerti consistono in applicativi software di supporto operativo e di calcolo per la gestione della finanza agevolata, della documentazione aziendale e delle relative simulazioni tecniche, le cui specifiche e funzionalità correnti sono descritte sul sito web ufficiale del Fornitore e all'interno della Piattaforma stessa."
      ]
    },
    {
      number: 'ART. 2',
      title: 'REGISTRAZIONE, REQUISITI DI ACCESSO E MANLEVA',
      content: [
        "2.1. L'accesso al Servizio è riservato esclusivamente a professionisti e imprese titolari di regolare Partita IVA attiva (B2B).",
        "2.2. L'Utente garantisce la veridicità di tutti i dati forniti all'atto della registrazione. Le credenziali di accesso sono strettamente personali e riservate.",
        "2.3. L'Utente risponde in solido dell'operato dei propri Collaboratori autorizzati all'interno dell'applicazione.",
        "2.4. Clausola di Manleva: Qualora l'Utente si registri fornendo dati falsi o agisca in veste di consumatore finale (B2C), lo stesso si impegna a tenere interamente indenne e manlevato il Fornitore da qualsiasi danno, contestazione, sanzione o spesa legale avanzata da terzi o dalle autorità in conseguenza della violazione dei requisiti di accesso."
      ]
    },
    {
      number: 'ART. 3',
      title: 'NATURA DEGLI OUTPUT E LIMITAZIONE DI RESPONSABILITÀ',
      content: [
        "3.1. Gli esiti dei calcoli e delle simulazioni generati dai servizi offerti costituiscono elaborazioni algoritmiche di stima tecnica basate sui dati inseriti dall'Utente o desunti da fonti pubbliche. Essi non costituiscono e non sostituiscono un parere legale vincolante o una delibera formale di concessione da parte degli Enti Gestori.",
        "3.2. L'Utente, in qualità di professionista, ha l'onere esclusivo di verificare l'esattezza dei dati e dei documenti prima di qualsiasi utilizzo ufficiale. Il Fornitore non sarà responsabile per la mancata concessione o revoca di contributi, né per sanzioni scaturenti da errori nei dati interpretati dal software."
      ]
    },
    {
      number: 'ART. 4',
      title: 'SISTEMA DEI CREDITI E DECADENZA',
      content: [
        "4.1. L'esecuzione di determinate operazioni comporta il consumo di Crediti Operativi, secondo il tariffario vigente sulla Piattaforma. I crediti non sono rimborsabili.",
        "4.2. Qualora un'operazione fallisca per un'anomalia tecnica imputabile al sistema, la Piattaforma ripristinerà automaticamente i crediti scalati senza costi aggiuntivi.",
        "4.3. Termine di Decadenza dei Crediti: I Crediti Operativi acquistati o assegnati hanno una validità limitata. Tutti i crediti non consumati entro il termine tassativo di 36 (trentasei) mesi dalla data del loro acquisto o assegnazione scadranno automaticamente, senza alcun diritto di rimborso o compensazione."
      ]
    },
    {
      number: 'ART. 5',
      title: 'GESTIONE DOCUMENTALE',
      content: [
        '5.1. La Piattaforma consente il caricamento di documenti relativi alle imprese assistite. Ogni documento precaricato assume lo stato di default "Da Verificare", gravando sull\'Utente l\'obbligo di riscontrarne validità e aggiornamento.',
        "5.2. L'Utente si impegna a non caricare materiale illecito o infetto da malware."
      ]
    },
    {
      number: 'ART. 6',
      title: 'DISPONIBILITÀ DEL SERVIZIO (SLA)',
      content: [
        "6.1. Il Fornitore si impegna a garantire la disponibilità della Piattaforma con uno SLA del 99% su base annua, escluse le manutenzioni programmate. Il Fornitore non risponde di disservizi causati dai provider di hosting cloud (es. Google Cloud / Firebase) o da forza maggiore."
      ]
    },
    {
      number: 'ART. 7',
      title: 'RISERVATEZZA E NOMINA A RESPONSABILE DEL TRATTAMENTO DATI (ART. 28 GDPR)',
      content: [
        "7.1. Le Parti si impegnano a mantenere la massima riservatezza sulle informazioni scambiate. Il Fornitore tratta i dati dell'Utente per la gestione del contratto in conformità all'Informativa Privacy.",
        "7.2. Accordo sul Trattamento dei Dati (DPA): Con l'accettazione del presente contratto, l'Utente (in qualità di Titolare del trattamento) nomina il Fornitore (che accetta) Responsabile del Trattamento ai sensi dell'art. 28 del Regolamento UE 2016/679 (GDPR) in relazione ai dati personali delle Imprese Clienti e di terzi inseriti nella Piattaforma.",
        "7.3. Obblighi del Responsabile (Fornitore): Il Fornitore si impegna a:\n• Trattare i dati esclusivamente per l'erogazione dei servizi offerti e secondo le istruzioni scritte del Titolare;\n• Garantire che le persone autorizzate al trattamento dei dati si siano impegnate alla riservatezza;\n• Adottare tutte le misure di sicurezza tecniche e organizzative adeguate ai sensi dell'art. 32 GDPR (es. cifratura dei dati, sistemi di backup);\n• Inviare comunicazione tempestiva al Titolare in caso di violazione dei dati personali (Data Breach) entro 48 ore dalla scoperta;\n• Cancellare o restituire tutti i dati personali al termine della fornitura dei servizi, salvo obblighi di conservazione previsti dalla legge.",
        "7.4. Il Titolare autorizza fin d'ora il Fornitore a ricorrere a sub-responsabili (es. fornitori di servizi cloud infrastrutturali come Google Cloud / Firebase), garantendo il rispetto dei medesimi obblighi di protezione dei dati."
      ]
    },
    {
      number: 'ART. 8',
      title: 'DURATA, SOSPENSIONE E RECESSO',
      content: [
        "8.1. Il contratto è a tempo indeterminato. L'Utente può recedere in qualsiasi momento richiedendo la cancellazione del proprio account.",
        "8.2. Il Fornitore può sospendere l'account in caso di utilizzo abusivo, violazione dei sistemi di sicurezza o inserimento di Partite IVA fittizie."
      ]
    },
    {
      number: 'ART. 9',
      title: 'LEGGE APPLICABILE E FORO COMPETENTE',
      content: [
        "9.1. Il presente Contratto è regolato esclusivamente dalla legge italiana ed è esclusa la tutela dei consumatori. Per qualsiasi controversia sarà competente in via esclusiva il Foro della sede legale del Fornitore.",
        "9.2. Qualora una o più disposizioni del presente Contratto vengano dichiarate nulle o inefficaci dall'Autorità Giudiziaria, le restanti clausole rimarranno pienamente valide, e la clausola viziata si intenderà sostituita ex lege dalla disposizione legale più affine."
      ]
    },
    {
      number: 'ART. 10',
      title: 'APPROVAZIONE SPECIFICA DELLE CLAUSOLE AI SENSI DEGLI ARTT. 1341 E 1342 C.C.',
      content: [
        SPECIFIC_CLAUSES_DECLARATION
      ]
    }
  ]
};

export const FULL_CONTRACT_TEXT = `CONDIZIONI GENERALI DI CONTRATTO E TERMINI DI SERVIZIO
Piattaforma Software SaaS "Agevoly"
(Versione 1.0 – Ultimo aggiornamento: Settembre 2026)

PREMESSE E DEFINIZIONI
Nelle presenti Condizioni Generali i seguenti termini hanno il significato qui attribuito:
• "Fornitore": la ditta titolare e gestore della piattaforma software Agevoly Gabriele Chiocchetti, con sede in Viareggio (LU) p.iva 01979510490.
• "Piattaforma" o "Servizio": l'applicazione web SaaS (Software as a Service) denominata "Agevoly", accessibile via internet, comprensiva di tutti gli applicativi, algoritmi, database e interfacce utente tempo per tempo sviluppati.
• "Utente" o "Consulente": il professionista, studio professionale, società o intermediario titolare di Partita IVA che perfeziona la registrazione per scopi professionali (B2B).
• "Collaboratore": il soggetto dipendente o incaricato dall'Utente, autorizzato ad accedere alla piattaforma sotto la responsabilità dell'Utente medesimo.
• "Cliente / Impresa": l'impresa terza per conto della quale l'Utente effettua elaborazioni o carica documenti sulla Piattaforma.
• "Crediti Operativi": l'unità di misura virtuale prepagata necessaria per l'esecuzione delle singole operazioni all'interno della Piattaforma.

ART. 1 – OGGETTO DEL CONTRATTO E LICENZA D'USO
1.1. Il Fornitore concede all'Utente una licenza d'uso non esclusiva, personale, temporanea, non trasferibile e revocabile per l'accesso e l'utilizzo dei servizi offerti tramite la Piattaforma.
1.2. I servizi offerti consistono in applicativi software di supporto operativo e di calcolo per la gestione della finanza agevolata, della documentazione aziendale e delle relative simulazioni tecniche, le cui specifiche e funzionalità correnti sono descritte sul sito web ufficiale del Fornitore e all'interno della Piattaforma stessa.

ART. 2 – REGISTRAZIONE, REQUISITI DI ACCESSO E MANLEVA
2.1. L'accesso al Servizio è riservato esclusivamente a professionisti e imprese titolari di regolare Partita IVA attiva (B2B).
2.2. L'Utente garantisce la veridicità di tutti i dati forniti all'atto della registrazione. Le credenziali di accesso sono strettamente personali e riservate.
2.3. L'Utente risponde in solido dell'operato dei propri Collaboratori autorizzati all'interno dell'applicazione.
2.4. Clausola di Manleva: Qualora l'Utente si registri fornendo dati falsi o agisca in veste di consumatore finale (B2C), lo stesso si impegna a tenere interamente indenne e manlevato il Fornitore da qualsiasi danno, contestazione, sanzione o spesa legale avanzata da terzi o dalle autorità in conseguenza della violazione dei requisiti di accesso.

ART. 3 – NATURA DEGLI OUTPUT E LIMITAZIONE DI RESPONSABILITÀ
3.1. Gli esiti dei calcoli e delle simulazioni generati dai servizi offerti costituiscono elaborazioni algoritmiche di stima tecnica basate sui dati inseriti dall'Utente o desunti da fonti pubbliche. Essi non costituiscono e non sostituiscono un parere legale vincolante o una delibera formale di concessione da parte degli Enti Gestori.
3.2. L'Utente, in qualità di professionista, ha l'onere esclusivo di verificare l'esattezza dei dati e dei documenti prima di qualsiasi utilizzo ufficiale. Il Fornitore non sarà responsabile per la mancata concessione o revoca di contributi, né per sanzioni scaturenti da errori nei dati interpretati dal software.

ART. 4 – SISTEMA DEI CREDITI E DECADENZA
4.1. L'esecuzione di determinate operazioni comporta il consumo di Crediti Operativi, secondo il tariffario vigente sulla Piattaforma. I crediti non sono rimborsabili.
4.2. Qualora un'operazione fallisca per un'anomalia tecnica imputabile al sistema, la Piattaforma ripristinerà automaticamente i crediti scalati senza costi aggiuntivi.
4.3. Termine di Decadenza dei Crediti: I Crediti Operativi acquistati o assegnati hanno una validità limitata. Tutti i crediti non consumati entro il termine tassativo di 36 (trentasei) mesi dalla data del loro acquisto o assegnazione scadranno automaticamente, senza alcun diritto di rimborso o compensazione.

ART. 5 – GESTIONE DOCUMENTALE
5.1. La Piattaforma consente il caricamento di documenti relativi alle imprese assistite. Ogni documento precaricato assume lo stato di default "Da Verificare", gravando sull'Utente l'obbligo di riscontrarne validità e aggiornamento.
5.2. L'Utente si impegna a non caricare materiale illecito o infetto da malware.

ART. 6 – DISPONIBILITÀ DEL SERVIZIO (SLA)
6.1. Il Fornitore si impegna a garantire la disponibilità della Piattaforma con uno SLA del 99% su base annua, escluse le manutenzioni programmate. Il Fornitore non risponde di disservizi causati dai provider di hosting cloud (es. Google Cloud / Firebase) o da forza maggiore.

ART. 7 – RISERVATEZZA E NOMINA A RESPONSABILE DEL TRATTAMENTO DATI (ART. 28 GDPR)
7.1. Le Parti si impegnano a mantenere la massima riservatezza sulle informazioni scambiate. Il Fornitore tratta i dati dell'Utente per la gestione del contratto in conformità all'Informativa Privacy.
7.2. Accordo sul Trattamento dei Dati (DPA): Con l'accettazione del presente contratto, l'Utente (in qualità di Titolare del trattamento) nomina il Fornitore (che accetta) Responsabile del Trattamento ai sensi dell'art. 28 del Regolamento UE 2016/679 (GDPR) in relazione ai dati personali delle Imprese Clienti e di terzi inseriti nella Piattaforma.
7.3. Obblighi del Responsabile (Fornitore): Il Fornitore si impegna a:
• Trattare i dati esclusivamente per l'erogazione dei servizi offerti e secondo le istruzioni scritte del Titolare;
• Garantire che le persone autorizzate al trattamento dei dati si siano impegnate alla riservatezza;
• Adottare tutte le misure di sicurezza tecniche e organizzative adeguate ai sensi dell'art. 32 GDPR (es. cifratura dei dati, sistemi di backup);
• Inviare comunicazione tempestiva al Titolare in caso di violazione dei dati personali (Data Breach) entro 48 ore dalla scoperta;
• Cancellare o restituire tutti i dati personali al termine della fornitura dei servizi, salvo obblighi di conservazione previsti dalla legge.
7.4. Il Titolare autorizza fin d'ora il Fornitore a ricorrere a sub-responsabili (es. fornitori di servizi cloud infrastrutturali come Google Cloud / Firebase), garantendo il rispetto dei medesimi obblighi di protezione dei dati.

ART. 8 – DURATA, SOSPENSIONE E RECESSO
8.1. Il contratto è a tempo indeterminato. L'Utente può recedere in qualsiasi momento richiedendo la cancellazione del proprio account.
8.2. Il Fornitore può sospendere l'account in caso di utilizzo abusivo, violazione dei sistemi di sicurezza o inserimento di Partite IVA fittizie.

ART. 9 – LEGGE APPLICABILE E FORO COMPETENTE
9.1. Il presente Contratto è regolato esclusivamente dalla legge italiana ed è esclusa la tutela dei consumatori. Per qualsiasi controversia sarà competente in via esclusiva il Foro della sede legale del Fornitore.
9.2. Qualora una o più disposizioni del presente Contratto vengano dichiarate nulle o inefficaci dall'Autorità Giudiziaria, le restanti clausole rimarranno pienamente valide, e la clausola viziata si intenderà sostituita ex lege dalla disposizione legale più affine.

ART. 10 – APPROVAZIONE SPECIFICA DELLE CLAUSOLE AI SENSI DEGLI ARTT. 1341 E 1342 C.C.
L'utente dichiara di aver letto attentamente, compreso e di approvare specificatamente ed espressamente le clausole di cui all'Art. 10 delle Condizioni Generali di Contratto e Termini di servizio ai sensi degli artt. 1341 e 1342 del Codice Civile Italiano.`;
