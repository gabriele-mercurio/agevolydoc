import { EnterpriseEntity, DeMinimisAid } from '../types';
import { KNOWN_RNA_COMPANIES, getRnaAidsForEntity } from '../data/knownRnaRecords';
import { throttledApiRequest } from './securityAndThrottling';

// 1. Unified date parser supporting ISO, DD/MM/YYYY, DD-MMM-YY (Oracle RNA), timestamp
export const parseRnaDate = (dateStr?: string | number): Date => {
  if (!dateStr) return new Date(0);
  const s = String(dateStr).trim();
  
  // DD/MM/YYYY
  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length === 3) {
      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const year = parseInt(parts[2], 10);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        return new Date(year, month, day, 0, 0, 0, 0);
      }
    }
  }

  // DD-MMM-YY (es. 13-NOV-23, 04-JUL-25, 27-MAR-26)
  const monthMap: Record<string, number> = {
    'GEN': 0, 'FEB': 1, 'MAR': 2, 'APR': 3, 'MAG': 4, 'GIU': 5,
    'LUG': 6, 'AGO': 7, 'SET': 8, 'OTT': 9, 'NOV': 10, 'DIC': 11,
    'JAN': 0, 'MAY': 4, 'JUN': 5, 'JUL': 6, 'AUG': 7, 'SEP': 8, 'OCT': 9, 'DEC': 11
  };
  const dashParts = s.split('-');
  if (dashParts.length === 3 && isNaN(Number(dashParts[1]))) {
    const day = parseInt(dashParts[0], 10);
    const month = monthMap[dashParts[1].toUpperCase()] ?? 0;
    let year = parseInt(dashParts[2], 10);
    if (year < 100) year = year > 50 ? 1900 + year : 2000 + year;
    return new Date(year, month, day, 0, 0, 0, 0);
  }

  // YYYY-MM-DD
  if (dashParts.length === 3 && !isNaN(Number(dashParts[0])) && !isNaN(Number(dashParts[1]))) {
    const year = parseInt(dashParts[0], 10);
    const month = parseInt(dashParts[1], 10) - 1;
    const day = parseInt(dashParts[2], 10);
    return new Date(year, month, day, 0, 0, 0, 0);
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? new Date(0) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
};

export const formatToIsoDate = (dateStr?: string | number): string => {
  const d = parseRnaDate(dateStr);
  if (isNaN(d.getTime()) || d.getTime() === 0) return new Date().toISOString().split('T')[0];
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const formatToItalianDate = (dateStr?: string | number): string => {
  const d = parseRnaDate(dateStr);
  if (isNaN(d.getTime()) || d.getTime() === 0) return dateStr ? String(dateStr) : '-';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

// 2. Unified monetary amount parser (handles currency symbols, comma/point decimal, string or numbers)
export const parseAmount = (val: any): number => {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const s = String(val).trim();
  if (/^\d+\.\d{2}$/.test(s)) {
    const n = parseFloat(s);
    if (!isNaN(n)) return n;
  }
  const cleaned = s.replace(/€/g, '').trim().replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
};

// 3. Unified De Minimis rule detector. Deliberately NEVER inspects the aid's title/description
// text: a measure's free-text title is not an authoritative classification (some funds can grant
// aid either as GBER-exempt or as De Minimis under the same boilerplate title, regardless of which
// one applied to a specific grant), and matching on it has produced false positives that inflated
// a company's real De Minimis usage. Only RNA's own regime tag (rc, populated by explicitly
// querying RNA filtered by regime 13/Reg.1407-2013 and 23/Reg.2831-2023) or an explicit flag from
// our own curated/demo data source counts as De Minimis.
export const isAidDeMinimis = (record: any): boolean => {
  return record.rc === '13' || record.rc === '23' || record._isDeMinimis || record.isDeMinimis || record._isDeMinimisSieg || false;
};

// 4. Unified Grantor (Soggetto / Ente Concedente) extractor and resolver
export const extractGrantor = (record: any): string => {
  if (!record) return 'Ente Concedente';

  // 1. Direct explicit fields
  const directCandidate = 
    record.grantor ||
    record.soggetto_concedente ||
    record.denominazione_soggetto_concedente ||
    record.des_soggetto_concedente ||
    record.ente_concedente ||
    record.autorita_responsabile ||
    record.denominazione_autorita_responsabile ||
    record.des_autorita_responsabile ||
    record.amministrazione_concedente ||
    record.denominazione_amministrazione ||
    record.amministrazione ||
    record.soggetto_gestore ||
    record.organismo_intermediario ||
    record.concedente ||
    record.xml?.DENOMINAZIONE_SOGGETTO_CONCEDENTE ||
    record.xml?.DES_SOGGETTO_CONCEDENTE ||
    record.xml?.SOGGETTO_CONCEDENTE ||
    record.xml?.DENOMINAZIONE_AUTORITA_RESPONSABILE ||
    record.xml?.AUTORITA_RESPONSABILE ||
    record.xml?.AMMINISTRAZIONE_CONCEDENTE ||
    record.xml?.DENOMINAZIONE_AMMINISTRAZIONE ||
    record.xml?.ENTE_CONCEDENTE ||
    record.xml?.ORGANISMO_INTERMEDIARIO ||
    record.xml?.DENOMINAZIONE_ORGANISMO_INTERMEDIARIO;

  if (directCandidate && typeof directCandidate === 'string' && directCandidate.trim()) {
    const trimmed = directCandidate.trim();
    if (trimmed !== 'Ente Concedente' && trimmed !== 'Non specificato' && trimmed !== '-') {
      return trimmed;
    }
  }

  // 2. Intelligent inference from measure title, project, description or codes
  const fullText = `${record.titolo || ''} ${record.titolo_misura || ''} ${record.titolo_progetto || ''} ${record.progetto || ''} ${record.descrizione || ''} ${record.notes || ''} ${record.car || ''} ${record.xml?.TITOLO_MISURA || ''} ${record.xml?.DES_TIPO_MISURA || ''} ${record.xml?.TITOLO_PROGETTO || ''}`.toLowerCase();

  if (fullText.includes('fondo di garanzia') || fullText.includes('garanzia diretta') || fullText.includes('662/96') || fullText.includes('mediocredito') || fullText.includes('mcc ')) {
    return 'Mediocredito Centrale S.p.A. (Fondo di Garanzia PMI)';
  }
  if (fullText.includes('simest') || fullText.includes('394/81') || fullText.includes('394') || fullText.includes('e-commerce') || fullText.includes('mostre e fiere') || fullText.includes('transizione digitale ed ecologica')) {
    return 'SIMEST S.p.A. (Gruppo CDP)';
  }
  if (fullText.includes('invitalia') || fullText.includes('smart&start') || fullText.includes('resto al sud') || fullText.includes('nuove imprese a tasso zero') || fullText.includes('oltre nuove imprese')) {
    return 'Invitalia S.p.A.';
  }
  if (fullText.includes('inps') || fullText.includes('esonero contributivo') || fullText.includes('decontribuzione') || fullText.includes('sg11')) {
    return 'INPS (Istituto Nazionale Previdenza Sociale)';
  }
  if (fullText.includes('inail') || fullText.includes('bando isi') || fullText.includes('isi inail')) {
    return 'INAIL';
  }
  if (fullText.includes('sabatini') || fullText.includes('nuova sabatini') || fullText.includes('beni strumentali')) {
    return 'Ministero delle Imprese e del Made in Italy (MIMIT)';
  }
  if (fullText.includes('agenzia delle entrate') || fullText.includes('credito d\'imposta') || fullText.includes('credito imposta') || fullText.includes('sanificazione') || fullText.includes('adempimento iva') || fullText.includes('investimenti mezzogiorno')) {
    return 'Agenzia delle Entrate';
  }
  if (fullText.includes('mimit') || fullText.includes('mise') || fullText.includes('sviluppo economico') || fullText.includes('ministero delle imprese') || fullText.includes('transizione 4.0') || fullText.includes('transizione 5.0')) {
    return 'Ministero delle Imprese e del Made in Italy (MIMIT)';
  }
  if (fullText.includes('emilia-romagna') || fullText.includes('emilia romagna') || fullText.includes('por fesr emilia')) {
    return 'Regione Emilia-Romagna';
  }
  if (fullText.includes('lombardia') || fullText.includes('finlombarda')) {
    return 'Regione Lombardia';
  }
  if (fullText.includes('toscana') || fullText.includes('sviluppo toscana')) {
    return 'Regione Toscana / Sviluppo Toscana';
  }
  if (fullText.includes('veneto') || fullText.includes('veneto sviluppo')) {
    return 'Regione Veneto';
  }
  if (fullText.includes('piemonte') || fullText.includes('finpiemonte')) {
    return 'Regione Piemonte';
  }
  if (fullText.includes('marche') || fullText.includes('sviluppo marche')) {
    return 'Regione Marche';
  }
  if (fullText.includes('lazio') || fullText.includes('lazio innova')) {
    return 'Regione Lazio';
  }
  if (fullText.includes('campania') || fullText.includes('sviluppo campania')) {
    return 'Regione Campania';
  }
  if (fullText.includes('puglia') || fullText.includes('puglia sviluppo')) {
    return 'Regione Puglia';
  }
  if (fullText.includes('sicilia') || fullText.includes('siciliana') || fullText.includes('irfis')) {
    return 'Regione Siciliana';
  }
  if (fullText.includes('calabria') || fullText.includes('fincalabra')) {
    return 'Regione Calabria';
  }
  if (fullText.includes('abruzzo')) {
    return 'Regione Abruzzo';
  }
  if (fullText.includes('friuli') || fullText.includes('fvg')) {
    return 'Regione Autonoma Friuli-Venezia Giulia';
  }
  if (fullText.includes('sardegna') || fullText.includes('sfirs')) {
    return 'Regione Autonoma della Sardegna';
  }
  if (fullText.includes('liguria') || fullText.includes('filse')) {
    return 'Regione Liguria';
  }
  if (fullText.includes('umbria') || fullText.includes('gepafin')) {
    return 'Regione Umbria';
  }
  if (fullText.includes('trento') || fullText.includes('bolzano') || fullText.includes('trentino') || fullText.includes('alto adige')) {
    return 'Provincia Autonoma';
  }
  if (fullText.includes('camera di commercio') || fullText.includes('cciaa') || fullText.includes('unioncamere')) {
    return 'Camera di Commercio (CCIAA)';
  }
  if (fullText.includes('gse') || fullText.includes('servizi energetici')) {
    return 'GSE S.p.A.';
  }
  if (fullText.includes('ismea')) {
    return 'ISMEA';
  }
  if (fullText.includes('ice') || fullText.includes('agenzia ice') || fullText.includes('ita agency')) {
    return 'Agenzia ICE';
  }
  if (fullText.includes('cdp') || fullText.includes('cassa depositi e prestiti')) {
    return 'Cassa Depositi e Prestiti (CDP)';
  }

  return 'Ministero / Regione Competente';
};

export interface FetchResult {
  vat: string;
  companyInfo?: {
    companyName?: string;
    vatNumber?: string;
    atecoCode?: string;
    atecoDescription?: string;
    city?: string;
    province?: string;
    legalForm?: string;
    status?: string;
    employees?: number;
  };
  aids: DeMinimisAid[];
  rawCount: number;
  /** Avviso del server: i dati RNA potrebbero essere incompleti (mese non pubblicato dal RNA). */
  dataWarning?: string;
  /** Data dell'ultima esportazione degli Open Data RNA: gli aiuti successivi possono non esserci. */
  dataUpdatedAt?: string;
}

/**
 * Fast lookup of company details (Denominazione, Sede, ATECO) without fetching the full RNA aids ledger.
 */
// Motivo dell'ultimo esito negativo di lookupCompanyOnly: null = azienda davvero non trovata,
// altrimenti il guasto (rete, limite richieste, registro non raggiungibile) da mostrare all'utente.
let lastLookupFailureReason: string | null = null;
export function getLastLookupFailureReason(): string | null {
  return lastLookupFailureReason;
}

export async function lookupCompanyOnly(fiscalCodeOrVatOrName: string): Promise<EnterpriseEntity | null> {
  lastLookupFailureReason = null;
  const natural = fiscalCodeOrVatOrName.trim();
  const clean = natural.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/, '');
  if (!clean || clean.length < 3) return null;

  // 1. Instant check from verified database dictionary by VAT/CF
  if (KNOWN_RNA_COMPANIES[clean]) {
    const k = KNOWN_RNA_COMPANIES[clean];
    return {
      id: 'ent_' + clean,
      companyName: k.companyName,
      vatNumber: k.vatNumber,
      atecoCode: k.atecoCode,
      city: `${k.city} (${k.province})`,
      relationship: 'richiedente',
      isMainApplicant: true,
    };
  }

  // 1b. Check by company name match in dictionary
  const matchedByName = Object.values(KNOWN_RNA_COMPANIES).find(k => 
    k.companyName.toLowerCase().includes(natural.toLowerCase()) ||
    natural.toLowerCase().includes(k.companyName.toLowerCase())
  );
  if (matchedByName) {
    return {
      id: 'ent_' + matchedByName.vatNumber,
      companyName: matchedByName.companyName,
      vatNumber: matchedByName.vatNumber,
      atecoCode: matchedByName.atecoCode,
      city: `${matchedByName.city} (${matchedByName.province})`,
      relationship: 'richiedente',
      isMainApplicant: true,
    };
  }

  // 2. Query server endpoint /api/lookup-company with automatic coalescing & throttling
  try {
    const callLookup = (key: string) => throttledApiRequest<any>(
      key,
      () => fetch('/api/lookup-company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fiscalCode: clean, vatNumber: clean, query: natural }),
      }),
      { minIntervalMs: 250 }
    );
    let data = await callLookup(`/api/lookup-company:${clean}`);
    // Guasto transitorio del registro (non "azienda inesistente"): un nuovo tentativo, dopo una pausa.
    if (data && data.temporaryError) {
      await new Promise(r => setTimeout(r, 1500));
      data = await callLookup(`/api/lookup-company:${clean}:retry`);
      if (data && data.temporaryError) lastLookupFailureReason = 'Registro imprese temporaneamente non raggiungibile, riprova tra qualche istante';
    }

    if (data && data.success && data.company && data.company.companyName) {
      const comp = data.company;
      const name = (comp.companyName || '').trim();
      if (name && !name.toLowerCase().includes('non trovat') && !name.startsWith('Impresa Partita IVA') && !name.startsWith('Impresa P.IVA')) {
        // Solo un ATECO reale, restituito dal server con fonte citata (VIES/RNA/ricerca AI), va
        // accettato — mai un'ipotesi per parole chiave dal nome azienda, che ha prodotto codici
        // sbagliati per aziende reali in passato. Se il server non lo trova, resta vuoto: la UI
        // mostra correttamente "ATECO: Non trovato" invece di un dato inventato.
        return {
          id: 'ent_' + (comp.vatNumber || clean),
          companyName: name,
          vatNumber: comp.vatNumber || clean,
          atecoCode: comp.atecoCode || '',
          city: comp.city ? `${comp.city} (${comp.province || 'IT'})` : 'Italia',
          relationship: 'richiedente',
          isMainApplicant: true,
        };
      }
    }
  } catch (err) {
    console.warn('Lookup company error:', err);
    lastLookupFailureReason = `Ricerca non riuscita (${err instanceof Error ? err.message : 'errore di rete'})`;
  }

  // 3. Fallback: Query /api/rna with throttling
  try {
    const data = await throttledApiRequest<any>(`/api/rna?vat=${encodeURIComponent(clean)}`, undefined, { minIntervalMs: 250 });
    if (data && data.success && data.company && data.company.companyName) {
      const comp = data.company;
      const name = (comp.companyName || '').trim();
      if (name && !name.toLowerCase().includes('non trovat') && !name.startsWith('Impresa Partita IVA') && !name.startsWith('Impresa P.IVA')) {
        // Solo un ATECO reale, restituito dal server con fonte citata (VIES/RNA/ricerca AI), va
        // accettato — mai un'ipotesi per parole chiave dal nome azienda, che ha prodotto codici
        // sbagliati per aziende reali in passato. Se il server non lo trova, resta vuoto: la UI
        // mostra correttamente "ATECO: Non trovato" invece di un dato inventato.
        return {
          id: 'ent_' + (comp.vatNumber || clean),
          companyName: name,
          vatNumber: comp.vatNumber || clean,
          atecoCode: comp.atecoCode || '',
          city: comp.city ? `${comp.city} (${comp.province || 'IT'})` : 'Italia',
          relationship: 'richiedente',
          isMainApplicant: true,
        };
      }
    }
  } catch (err) {
    console.warn('RNA fallback lookup error:', err);
  }

  // Not found in any registry or database
  return null;
}

export interface RnaNameCandidate { cf: string; name: string; region: string; aids: number }

/**
 * Codici fiscali con aiuti RNA registrati sotto la stessa denominazione dell'azienda ma diversi dalla
 * sua P.IVA (società con codice fiscale diverso dalla P.IVA). Candidati da far confermare all'utente.
 * In caso di errore restituisce un elenco vuoto: la ricerca per P.IVA resta comunque valida.
 */
export async function findRnaFiscalCodesByName(companyName: string, vat: string): Promise<RnaNameCandidate[]> {
  const name = (companyName || '').trim();
  if (name.length < 3) return [];
  try {
    const res = await fetch(`/api/rna/by-name?name=${encodeURIComponent(name)}&exclude=${encodeURIComponent(vat)}`);
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.candidates) ? json.candidates : [];
  } catch {
    return [];
  }
}

/**
 * Searches RNA for a SINGLE company using standard criteria.
 * Maps all registered concessions to DeMinimisAid with the specified beneficiaryEntityId.
 */
export async function fetchAidsForSingleCompany(
  rawVat: string,
  entityId: string,
  regulationId: string = 'reg_2023_2831_generale',
  rawFiscalCode?: string
): Promise<FetchResult> {
  const cleanVat = (rawVat || '').toUpperCase().replace(/^IT/i, '').replace(/[\s-]/g, '');
  if (!cleanVat || cleanVat.length < 8) {
    return { vat: cleanVat, aids: [], rawCount: 0 };
  }
  // Gli aiuti RNA sono registrati sul codice fiscale del beneficiario, che per alcune società è
  // diverso dalla P.IVA. Se è noto, si cerca con entrambi e si uniscono gli aiuti.
  const cleanCf = (rawFiscalCode || '').toUpperCase().replace(/^IT/i, '').replace(/[\s-]/g, '');
  const codes = [cleanVat, ...(cleanCf.length >= 11 && cleanCf !== cleanVat ? [cleanCf] : [])];

  let aids: DeMinimisAid[] = [];
  let companyInfo: any = undefined;
  let rawCount = 0;
  let dataWarning: string | undefined;
  let dataUpdatedAt: string | undefined;
  let fetchError: Error | null = null;

  try {
    const responses = await Promise.all(codes.map(code =>
      throttledApiRequest<any>(`/api/rna?vat=${encodeURIComponent(code)}`, undefined, { minIntervalMs: 200 })
    ));
    const seen = new Set<string>();
    const rawRecords: any[] = [];
    for (const json of responses) {
      if (!json || !json.success) continue;
      if (!companyInfo?.companyName && json.company?.companyName) companyInfo = json.company;
      dataWarning = dataWarning || json.rnaDataWarning?.message;
      dataUpdatedAt = dataUpdatedAt || json.rnaDataUpdatedAt;
      const list = Array.isArray(json.records) ? json.records : (Array.isArray(json.data) ? json.data : (Array.isArray(json.aids) ? json.aids : []));
      for (const r of list) {
        // Lo stesso aiuto non va contato due volte se compare con entrambi i codici.
        const key = String(r?.cor || r?.corCode || r?.id_concessione || r?.codice_concessione || r?.xml?.COR || JSON.stringify(r));
        if (seen.has(key)) continue;
        seen.add(key);
        rawRecords.push(r);
      }
    }
    // L'azienda resta identificata dalla P.IVA anche se il nome arriva dalla ricerca per codice fiscale.
    if (companyInfo && cleanCf && companyInfo.vatNumber === cleanCf) companyInfo = { ...companyInfo, vatNumber: cleanVat };
    if (responses.some(json => json && json.success)) {
      rawCount = rawRecords.length;

      aids = rawRecords.map((a: any, idx: number) => {
        const cor = a.cor || a.corCode || a.id_concessione || a.codice_concessione || a.xml?.COR || '';
        const rna = a.codice_aiuto_rna || a.rnaCode || a.car || a.xml?.COD_AIUTO_RNA || '';
        const isDm = isAidDeMinimis(a);
        const dateRaw = a.data || a.data_concessione || a.concessionDate || a.data_provvedimento || a.xml?.DATA_CONCESSIONE;
        const isoDate = formatToIsoDate(dateRaw);

        const esl = parseAmount(a.elemento_aiuto || a.eslAmount || a.importo_agevolazione || a.xml?.IMPORTO_AGEVOLAZIONE || a.importo || 0);
        const nominal = parseAmount(a.importo_nominale || a.nominalAmount || a.costo_ammesso || esl);

        const title = a.titolo || a.titolo_misura || a.xml?.TITOLO_MISURA || a.descrizione_misura || 'Agevolazione De Minimis';
        const grantor = extractGrantor(a);
        const notes = a.progetto || a.titolo_progetto || a.xml?.TITOLO_PROGETTO || a.descrizione || '';

        return {
          id: `aid_${cleanVat}_${cor || rna || idx}_${idx}`,
          concessionDate: isoDate,
          grantor,
          measureTitle: title,
          corCode: cor ? `COR${String(cor).replace(/^COR/i, '')}` : undefined,
          rnaCode: rna ? `CAR${String(rna).replace(/^CAR/i, '')}` : undefined,
          nominalAmount: nominal || esl,
          eslAmount: esl,
          beneficiaryEntityId: entityId,
          regulationId: regulationId as any,
          isDeMinimis: isDm,
          isSelected: isDm,
          notes: notes,
        };
      });
    }
  } catch (err) {
    console.warn(`[RNA Fetcher] Failed live API fetch for ${cleanVat}, checking local repository...`, err);
    fetchError = err instanceof Error ? err : new Error(String(err));
  }

  // Fallback to local curated repository if API returned 0 aids or was unavailable
  if (aids.length === 0 && KNOWN_RNA_COMPANIES[cleanVat]) {
    const known = KNOWN_RNA_COMPANIES[cleanVat];
    companyInfo = {
      companyName: known.companyName,
      vatNumber: known.vatNumber,
      atecoCode: known.atecoCode,
      atecoDescription: known.atecoDescription,
      city: known.city,
      province: known.province,
      legalForm: known.legalForm,
      status: known.status,
    };
    const entityMock: EnterpriseEntity = {
      id: entityId,
      companyName: known.companyName,
      vatNumber: known.vatNumber,
      relationship: 'richiedente',
      isMainApplicant: true,
    };
    aids = getRnaAidsForEntity(entityMock);
    rawCount = aids.length;
  } else if (fetchError) {
    // Mai "nessun aiuto" quando il registro non ha risposto: la capienza De Minimis sarebbe sbagliata.
    throw fetchError;
  }

  // If company info is missing or has no ATECO code, enrich with lookupCompanyOnly
  if (!companyInfo?.atecoCode || !companyInfo?.companyName || companyInfo.companyName.startsWith('Impresa ')) {
    try {
      const fastComp = await lookupCompanyOnly(cleanVat);
      if (fastComp) {
        companyInfo = {
          ...companyInfo,
          companyName: (companyInfo?.companyName && !companyInfo.companyName.startsWith('Impresa ')) ? companyInfo.companyName : fastComp.companyName,
          vatNumber: fastComp.vatNumber || cleanVat,
          atecoCode: fastComp.atecoCode || companyInfo?.atecoCode || '',
          city: fastComp.city || companyInfo?.city || 'Italia',
        };
      }
    } catch {
      // ignore
    }
  }

  // Nessun ATECO indovinato per parole chiave dal catalogo: se non è stato trovato un codice
  // reale nei passaggi sopra, resta vuoto e la UI mostra "ATECO: Non trovato" (mai un dato
  // inventato — vedi lookupCompanyOnly per lo stesso principio).

  return {
    vat: cleanVat,
    companyInfo,
    aids,
    rawCount,
    ...(dataWarning ? { dataWarning } : {}),
    ...(dataUpdatedAt ? { dataUpdatedAt } : {}),
  };
}

/**
 * Searches RNA individually for EVERY company in the group using the identical criteria.
 * Combines all aids cleanly with appropriate entity references.
 */
export async function fetchAllGroupAids(
  entities: EnterpriseEntity[],
  regulationId: string = 'reg_2023_2831_generale'
): Promise<{ updatedEntities: EnterpriseEntity[]; allAids: DeMinimisAid[]; dataWarning?: string; dataUpdatedAt?: string }> {
  const updatedEntities: EnterpriseEntity[] = [...entities];
  const allAids: DeMinimisAid[] = [];

  // Query each entity in parallel
  const results = await Promise.all(
    entities.map(async (ent, index) => {
      const res = await fetchAidsForSingleCompany(ent.vatNumber, ent.id, regulationId, ent.fiscalCode);
      
      // Update entity details if improved info is found
      if (res.companyInfo && res.companyInfo.companyName) {
        if (!ent.companyName || ent.companyName.startsWith('Impresa ') || ent.companyName.startsWith('P.IVA ')) {
          updatedEntities[index] = {
            ...ent,
            companyName: res.companyInfo.companyName,
            atecoCode: ent.atecoCode || res.companyInfo.atecoCode,
            city: ent.city || (res.companyInfo.city ? `${res.companyInfo.city} (${res.companyInfo.province || 'IT'})` : undefined),
          };
        }
      }

      return {
        entityId: ent.id,
        aids: res.aids,
        dataWarning: res.dataWarning,
        dataUpdatedAt: res.dataUpdatedAt,
      };
    })
  );

  // Deduplicate and gather all aids
  const seenKeys = new Set<string>();
  for (const item of results) {
    for (const aid of item.aids) {
      const key = `${aid.beneficiaryEntityId}_${aid.corCode || aid.rnaCode || aid.id}_${aid.concessionDate}_${aid.eslAmount}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        allAids.push(aid);
      }
    }
  }

  const dataWarning = results.find(r => r.dataWarning)?.dataWarning;
  const dataUpdatedAt = results.find(r => r.dataUpdatedAt)?.dataUpdatedAt;
  return {
    updatedEntities,
    allAids,
    ...(dataWarning ? { dataWarning } : {}),
    ...(dataUpdatedAt ? { dataUpdatedAt } : {}),
  };
}
