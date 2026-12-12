export interface AtecoItem {
  code: string;
  description: string;
  section: string;
  sectionName: string;
  deMinimisSector?: 'generale' | 'agricoltura' | 'pesca' | 'trasporto' | 'sieg';
  keywords?: string[];
}

export const ATECO_SECTIONS: Record<string, string> = {
  A: 'Agricoltura, silvicoltura e pesca',
  B: 'Estrazione di minerali da cave e miniere',
  C: 'Attività manifatturiere e industriali',
  D: 'Fornitura di energia elettrica, gas, vapore e aria condizionata',
  E: 'Fornitura di acqua; reti fognarie, gestione dei rifiuti e risanamento',
  F: 'Costruzioni ed edilizia',
  G: 'Commercio all\'ingrosso e al dettaglio; riparazione di autoveicoli e motocicli',
  H: 'Trasporto e magazzinaggio',
  I: 'Attività dei servizi di alloggio e di ristorazione',
  J: 'Servizi di informazione e comunicazione (Software, IT, Telecomunicazioni)',
  K: 'Attività finanziarie e assicurative',
  L: 'Attività immobiliari',
  M: 'Attività professionali, scientifiche e tecniche',
  N: 'Noleggio, agenzie di viaggio, servizi di supporto alle imprese',
  O: 'Amministrazione pubblica e difesa; assicurazione sociale obbligatoria',
  P: 'Istruzione e formazione',
  Q: 'Sanità e assistenza sociale',
  R: 'Attività artistiche, sportive, di intrattenimento e divertimento',
  S: 'Altre attività di servizi alla persona',
};

export const ATECO_CATALOG: AtecoItem[] = [
  // SEZIONE C: MANIFATTURA E MECCANICA
  {
    code: '25.62.00',
    description: 'Lavori di meccanica generale, tornitura, fresatura e lavorazione metalli di precisione',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['meccanica', 'tornitura', 'fresatura', 'officina', 'metalli', 'carpenteria', 'baldacci', 'lavorazioni metalliche', 'cnc', 'macchinari']
  },
  {
    code: '25.11.00',
    description: 'Fabbricazione di strutture metalliche e parti di strutture',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['strutture metalliche', 'carpenteria metallica', 'ferro', 'acciaio', 'travi', 'capannoni']
  },
  {
    code: '25.50.00',
    description: 'Fucinatura, imbutitura, stampaggio e profilatura dei metalli; metallurgia delle polveri',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['stampaggio', 'fucinatura', 'pressopiegatura', 'lamiere', 'tranciatura']
  },
  {
    code: '25.61.00',
    description: 'Trattamento e rivestimento dei metalli (zincatura, verniciatura, trattamenti termici)',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['zincatura', 'verniciatura metalli', 'trattamenti termici', 'sabbiatura', 'cromatura', 'anodizzazione']
  },
  {
    code: '28.11.00',
    description: 'Fabbricazione di motori, generatori e trasformatori elettrici',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['motori', 'generatori', 'trasformatori', 'elettromeccanica']
  },
  {
    code: '28.41.00',
    description: 'Fabbricazione di macchine utensili per la formatura e il taglio dei metalli',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['macchine utensili', 'torni', 'fresatrici', 'centri di lavoro', 'taglio laser']
  },
  {
    code: '18.12.00',
    description: 'Altra stampa (stampa tipografica, serigrafica, flessografica, digitale e promozionale)',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['stampa', 'tipografia', 'serigrafia', 'pubblicita', 'insegne', 'cartellonistica', 'dori', 'grafica']
  },
  {
    code: '18.13.00',
    description: 'Lavorazioni preliminari alla stampa e ai media (fotocomposizione, prestampa, incisione)',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['prestampa', 'incisione', 'cliche', 'fotolito', 'grafica editoriale']
  },
  {
    code: '10.71.10',
    description: 'Produzione di prodotti di panetteria e forni',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['panificio', 'pane', 'forno', 'focacce', 'pizza da asporto']
  },
  {
    code: '10.71.20',
    description: 'Produzione di pasticceria fresca, dolci e prodotti da forno freschi',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['pasticceria', 'dolci', 'torte', 'gelati artigianali']
  },
  {
    code: '14.13.00',
    description: 'Confezione di altro abbigliamento esterno e moda',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['abbigliamento', 'moda', 'confezioni', 'tessile', 'sartoria', 'camiceria']
  },
  {
    code: '31.09.00',
    description: 'Fabbricazione di altri mobili e complementi d\'arredo',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['mobili', 'arredamento', 'falegnameria', 'legno', 'cucine', 'salotti']
  },
  {
    code: '33.12.00',
    description: 'Riparazione e manutenzione di macchinari industriali',
    section: 'C',
    sectionName: ATECO_SECTIONS.C,
    deMinimisSector: 'generale',
    keywords: ['manutenzione macchinari', 'riparazione impianti', 'assistenza tecnica industriale']
  },

  // SEZIONE F: COSTRUZIONI ED EDILIZIA
  {
    code: '41.20.00',
    description: 'Costruzione di edifici residenziali e non residenziali',
    section: 'F',
    sectionName: ATECO_SECTIONS.F,
    deMinimisSector: 'generale',
    keywords: ['costruzioni', 'edilizia', 'edifici', 'ristrutturazioni', 'muratori', 'cantiere', 'impresa edile']
  },
  {
    code: '43.21.01',
    description: 'Installazione di impianti elettrici in edifici o in altre opere di costruzione',
    section: 'F',
    sectionName: ATECO_SECTIONS.F,
    deMinimisSector: 'generale',
    keywords: ['impianti elettrici', 'elettricista', 'fotovoltaico', 'antifurto', 'domotica', 'quadri elettrici']
  },
  {
    code: '43.22.01',
    description: 'Installazione di impianti idraulici, di riscaldamento e di condizionamento dell\'aria',
    section: 'F',
    sectionName: ATECO_SECTIONS.F,
    deMinimisSector: 'generale',
    keywords: ['termoidraulica', 'idraulico', 'caldaie', 'condizionamento', 'pompe di calore', 'climatizzazione']
  },
  {
    code: '43.32.02',
    description: 'Posa in opera di infissi, serramenti, porte e finestre',
    section: 'F',
    sectionName: ATECO_SECTIONS.F,
    deMinimisSector: 'generale',
    keywords: ['infissi', 'serramenti', 'porte', 'finestre', 'pvc', 'alluminio', 'vetri']
  },
  {
    code: '43.34.00',
    description: 'Tinteggiatura e posa in opera di vetri e finiture edilizie',
    section: 'F',
    sectionName: ATECO_SECTIONS.F,
    deMinimisSector: 'generale',
    keywords: ['tinteggiatura', 'verniciatura edile', 'cartongesso', 'cappotto termico', 'imbianchino']
  },
  {
    code: '43.12.00',
    description: 'Preparazione del cantiere edile e sistemazione del terreno (movimento terra e scavi)',
    section: 'F',
    sectionName: ATECO_SECTIONS.F,
    deMinimisSector: 'generale',
    keywords: ['scavi', 'movimento terra', 'demolizioni', 'sbancamento', 'ruspe', 'fondazioni']
  },

  // SEZIONE J: INFORMATICA, SOFTWARE E DIGITALE
  {
    code: '62.01.00',
    description: 'Produzione di software, consulenza informatica e attività connesse',
    section: 'J',
    sectionName: ATECO_SECTIONS.J,
    deMinimisSector: 'generale',
    keywords: ['software', 'sviluppo software', 'app', 'applicativi', 'programmatore', 'cloud', 'saas', 'web app']
  },
  {
    code: '62.02.00',
    description: 'Consulenza nel settore delle tecnologie dell\'informatica (IT Consulting)',
    section: 'J',
    sectionName: ATECO_SECTIONS.J,
    deMinimisSector: 'generale',
    keywords: ['consulenza it', 'system integrator', 'cybersecurity', 'infrastrutture it', 'reti']
  },
  {
    code: '62.03.00',
    description: 'Gestione di strutture e apparecchiature informatiche (hosting, data center)',
    section: 'J',
    sectionName: ATECO_SECTIONS.J,
    deMinimisSector: 'generale',
    keywords: ['hosting', 'data center', 'server', 'cloud computing', 'gestione infrastruttura']
  },
  {
    code: '63.11.20',
    description: 'Gestione database, elaborazione dati e servizi applicativi (Data processing)',
    section: 'J',
    sectionName: ATECO_SECTIONS.J,
    deMinimisSector: 'generale',
    keywords: ['elaborazione dati', 'database', 'big data', 'portali web', 'data analytics']
  },
  {
    code: '63.12.00',
    description: 'Portali web, motori di ricerca e piattaforme internet',
    section: 'J',
    sectionName: ATECO_SECTIONS.J,
    deMinimisSector: 'generale',
    keywords: ['portali web', 'e-commerce platform', 'motori di ricerca', 'marketplace']
  },

  // SEZIONE M: ATTIVITÀ PROFESSIONALI, CONSULENZA E PUBBLICITÀ
  {
    code: '70.22.09',
    description: 'Altre attività di consulenza imprenditoriale, economico-finanziaria e amministrativo-gestionale',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['consulenza aziendale', 'management', 'business plan', 'finanza agevolata', 'advisor', 'consulting', 'edi consulting', 'gestione']
  },
  {
    code: '73.11.01',
    description: 'Ideazione e conduzione di campagne pubblicitarie (Agenzie pubblicitarie e marketing)',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['agenzia pubblicitaria', 'marketing', 'social media', 'advertising', 'comunicazione', 'branding', 'pubblicita']
  },
  {
    code: '73.11.02',
    description: 'Conduzione di campagne di marketing e altri servizi pubblicitari',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['marketing digitale', 'campagne promozionali', 'volantinaggio', 'gadget']
  },
  {
    code: '74.10.21',
    description: 'Attività di design grafico e grafica pubblicitaria',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['grafica', 'graphic design', 'loghi', 'layout', 'art director', 'illustrazione']
  },
  {
    code: '74.90.99',
    description: 'Altre attività professionali, scientifiche e tecniche n.c.a.',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['servizi tecnici', 'perizie', 'startup', 'brevetti', 'mercurio', 'altre attivita professionali']
  },
  {
    code: '71.12.10',
    description: 'Attività di studi di ingegneria e progettazione tecnica integrata',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['ingegneria', 'studio tecnico', 'progettazione meccanica', 'progettazione civile', 'calcolo strutturale']
  },
  {
    code: '71.11.00',
    description: 'Attività degli studi di architettura',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['architettura', 'architetto', 'interior design', 'urbanistica', 'ristrutturazione architettura']
  },
  {
    code: '69.20.11',
    description: 'Attività degli studi commerciali, tributari e di consulenza del lavoro',
    section: 'M',
    sectionName: ATECO_SECTIONS.M,
    deMinimisSector: 'generale',
    keywords: ['commercialista', 'tenuta contabilita', 'fisco', 'dichiarazione redditi', 'bilanci']
  },

  // SEZIONE H: TRASPORTO E LOGISTICA
  {
    code: '49.41.00',
    description: 'Trasporto di merci su strada (Autotrasporto merci per conto di terzi)',
    section: 'H',
    sectionName: ATECO_SECTIONS.H,
    deMinimisSector: 'trasporto',
    keywords: ['autotrasporti', 'camion', 'trasporto merci', 'tir', 'furgoni', 'trasportatore', 'padroncino']
  },
  {
    code: '52.10.10',
    description: 'Magazzini di custodia e deposito per conto terzi',
    section: 'H',
    sectionName: ATECO_SECTIONS.H,
    deMinimisSector: 'generale',
    keywords: ['magazzino', 'deposito', 'stoccaggio', 'polo logistico', 'ce.di']
  },
  {
    code: '52.29.10',
    description: 'Spedizionieri e agenzie di operazioni doganali',
    section: 'H',
    sectionName: ATECO_SECTIONS.H,
    deMinimisSector: 'generale',
    keywords: ['spedizioniere', 'dogana', 'logistica internazionale', 'noli marittimi', 'trasporto aereo']
  },
  {
    code: '53.20.00',
    description: 'Altre attività postali e di corriere senza obbligo di servizio universale',
    section: 'H',
    sectionName: ATECO_SECTIONS.H,
    deMinimisSector: 'generale',
    keywords: ['corriere espresso', 'consegne a domicilio', 'pony express', 'rider']
  },

  // SEZIONE I: RISTORAZIONE E ALBERGHI
  {
    code: '56.10.11',
    description: 'Ristorazione con somministrazione (Ristoranti, trattorie, pizzerie)',
    section: 'I',
    sectionName: ATECO_SECTIONS.I,
    deMinimisSector: 'generale',
    keywords: ['ristorante', 'trattoria', 'pizzeria', 'osteria', 'cucina tipica', 'food']
  },
  {
    code: '56.30.00',
    description: 'Bar e altri esercizi simili senza cucina (Caffetterie, lounge bar)',
    section: 'I',
    sectionName: ATECO_SECTIONS.I,
    deMinimisSector: 'generale',
    keywords: ['bar', 'caffe', 'cocktail bar', 'pub', 'caffetteria']
  },
  {
    code: '55.10.00',
    description: 'Alberghi e hotel con o senza ristorante',
    section: 'I',
    sectionName: ATECO_SECTIONS.I,
    deMinimisSector: 'generale',
    keywords: ['hotel', 'albergo', 'resort', 'motel', 'struttura ricettiva']
  },
  {
    code: '55.20.51',
    description: 'Affittacamere per brevi soggiorni, case ed appartamenti per vacanze, bed and breakfast',
    section: 'I',
    sectionName: ATECO_SECTIONS.I,
    deMinimisSector: 'generale',
    keywords: ['b&b', 'bed and breakfast', 'casa vacanze', 'affittacamere', 'locazione turistica']
  },

  // SEZIONE G: COMMERCIO INGROSSO E DETTAGLIO
  {
    code: '46.90.00',
    description: 'Commercio all\'ingrosso non specializzato',
    section: 'G',
    sectionName: ATECO_SECTIONS.G,
    deMinimisSector: 'generale',
    keywords: ['commercio ingrosso', 'wholesale', 'distribuzione', 'import export', 'forniture']
  },
  {
    code: '47.91.10',
    description: 'Commercio al dettaglio di qualsiasi tipo di prodotto effettuato via internet (E-commerce)',
    section: 'G',
    sectionName: ATECO_SECTIONS.G,
    deMinimisSector: 'generale',
    keywords: ['e-commerce', 'vendita online', 'negozio online', 'commercio elettronico']
  },
  {
    code: '45.20.01',
    description: 'Riparazioni meccaniche di autoveicoli (Autofficine e meccatronica)',
    section: 'G',
    sectionName: ATECO_SECTIONS.G,
    deMinimisSector: 'generale',
    keywords: ['autofficina', 'meccanico auto', 'meccatronica', 'tagliando', 'elettrauto']
  },
  {
    code: '45.20.02',
    description: 'Riparazione di carrozzeria di autoveicoli (Carrozzerie)',
    section: 'G',
    sectionName: ATECO_SECTIONS.G,
    deMinimisSector: 'generale',
    keywords: ['carrozzeria', 'verniciatura auto', 'lattoniere', 'riparazione parabrezza']
  },

  // SEZIONE A: AGRICOLTURA E PESCA (REGIMI SPECIALI DE MINIMIS)
  {
    code: '01.11.00',
    description: 'Coltivazione di cereali, legumi da granella e semi oleosi',
    section: 'A',
    sectionName: ATECO_SECTIONS.A,
    deMinimisSector: 'agricoltura',
    keywords: ['agricoltura', 'cereali', 'grano', 'mais', 'soia', 'coltivazioni agricole']
  },
  {
    code: '01.21.00',
    description: 'Coltivazione di uva e viticoltura',
    section: 'A',
    sectionName: ATECO_SECTIONS.A,
    deMinimisSector: 'agricoltura',
    keywords: ['viticoltura', 'vigneto', 'uva da vino', 'cantina viticola', 'agricola']
  },
  {
    code: '01.41.00',
    description: 'Allevamento di bovini e bufalini da latte',
    section: 'A',
    sectionName: ATECO_SECTIONS.A,
    deMinimisSector: 'agricoltura',
    keywords: ['allevamento', 'stalla', 'latte', 'bovini', 'zootecnia']
  },
  {
    code: '03.11.00',
    description: 'Pesca marina e costiera',
    section: 'A',
    sectionName: ATECO_SECTIONS.A,
    deMinimisSector: 'pesca',
    keywords: ['pesca', 'peschereccio', 'pescatori', 'pesca marittima']
  },
  {
    code: '03.21.00',
    description: 'Acquacoltura marina e maricoltura',
    section: 'A',
    sectionName: ATECO_SECTIONS.A,
    deMinimisSector: 'pesca',
    keywords: ['acquacoltura', 'mitilicoltura', 'allevamento pesci', 'maricoltura']
  },
  {
    code: '01.61.00',
    description: 'Attività di supporto alla produzione vegetale e contoterzismo agricolo',
    section: 'A',
    sectionName: ATECO_SECTIONS.A,
    deMinimisSector: 'agricoltura',
    keywords: ['contoterzista', 'trebbiatura', 'aratura', 'lavorazioni agromeccaniche']
  }
];

// Helper per trovare il miglior codice ATECO a partire da codice, nome azienda o testo libero
export function searchAteco(query: string, limit = 15): AtecoItem[] {
  if (!query || query.trim() === '') {
    return ATECO_CATALOG.slice(0, limit);
  }
  const cleanQ = query.trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const terms = cleanQ.split(/\s+/).filter(Boolean);

  const scored = ATECO_CATALOG.map(item => {
    let score = 0;
    const cleanCode = item.code.toLowerCase().replace(/\./g, '');
    const cleanDesc = item.description.toLowerCase();

    // Exact code match
    if (item.code.toLowerCase() === query.trim().toLowerCase() || cleanCode === query.trim().toLowerCase().replace(/\./g, '')) {
      score += 100;
    } else if (cleanCode.startsWith(query.trim().toLowerCase().replace(/\./g, ''))) {
      score += 50;
    }

    terms.forEach(term => {
      if (cleanDesc.includes(term)) {
        score += 20;
      }
      if (item.keywords?.some(k => k.toLowerCase().includes(term))) {
        score += 30;
      }
      if (item.sectionName.toLowerCase().includes(term)) {
        score += 5;
      }
    });

    return { item, score };
  });

  return scored
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(s => s.item)
    .slice(0, limit);
}

// Trova per codice esatto
export function getAtecoByCode(code: string): AtecoItem | undefined {
  if (!code) return undefined;
  const clean = code.trim().replace(/\s+/g, '');
  return ATECO_CATALOG.find(a => a.code === clean || a.code.replace(/\./g, '') === clean.replace(/\./g, ''));
}
