import { 
  MccSector, 
  MccBalanceSheetExercise, 
  MccRatingInput, 
  MccCrInput,
  MccRatingResult, 
  MccQualityCheckRule, 
  MccDiscriminantVariable 
} from '../types';

/**
 * Crea un esercizio di bilancio con tutti i campi vuoti/azzerati
 */
export function createEmptyMccExercise(year: number): MccBalanceSheetExercise {
  return {
    year,
    sp01_crediti_soci: undefined,
    sp02_immob_immateriali: undefined,
    sp03_immob_materiali: undefined,
    sp04_immob_finanziarie: undefined,
    sp05_totale_immobilizzazioni: undefined,
    sp06_rimanenze: undefined,
    sp07_crediti_entro_esercizio: undefined,
    sp08_crediti_oltre_esercizio: undefined,
    sp09_totale_crediti: undefined,
    sp10_attivita_finanziarie_non_immob: undefined,
    sp11_disponibilita_liquide: undefined,
    sp12_totale_attivo_circolante: undefined,
    sp13_ratei_risconti_attivo: undefined,
    sp14_totale_attivo: undefined,
    sp15_patrimonio_netto: undefined,
    sp16_utile_perdita_esercizio: undefined,
    sp17_fondi_rischi_oneri: undefined,
    sp18_tfr: undefined,
    sp19_debiti_entro_esercizio: undefined,
    sp20_debiti_oltre_esercizio: undefined,
    sp21_totale_debiti: undefined,
    sp22_ratei_risconti_passivo: undefined,
    sp23_totale_passivo: undefined,
    ce01_ricavi_vendite: undefined,
    ce02_var_rimanenze_prodotti: undefined,
    ce03_var_lavori_corso: undefined,
    ce04_incrementi_immob_lavori_interni: undefined,
    ce05_altri_ricavi: undefined,
    ce06_totale_valore_produzione: undefined,
    ce07_costi_materie_prime: undefined,
    ce08_costi_servizi: undefined,
    ce09_costi_godimento_beni_terzi: undefined,
    ce10_costi_personale: undefined,
    ce11_ammortamento_immateriali: undefined,
    ce12_ammortamento_materiali: undefined,
    ce13_totale_ammortamenti_svalutazioni: undefined,
    ce14_var_rimanenze_materie: undefined,
    ce15_accantonamento_rischi: undefined,
    ce16_altri_accantonamenti: undefined,
    ce17_oneri_diversi_gestione: undefined,
    ce18_totale_costi_produzione: undefined,
    ce19_interessi_oneri_finanziari: undefined,
    ce20_totale_proventi_oneri_finanziari: undefined,
    ce21_rettifiche_attivita_finanziarie: undefined,
    ce22_partite_straordinarie: undefined,
    ce23_risultato_prima_imposte: undefined,
    ce24_imposte_reddito: undefined,
    ce25_utile_perdita_ce: undefined,
  };
}

/**
 * Calcola l'anno di default per l'ultimo bilancio approvato (t).
 * Regola: Anno precedente se mese corrente > 3 (da Aprile in poi), altrimenti anno corrente - 2.
 */
export function getDefaultApprovedBalanceYear(): number {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1 = Gennaio, ..., 12 = Dicembre
  return currentMonth > 3 ? currentYear - 1 : currentYear - 2;
}

/**
 * Crea una configurazione di valutazione Rating MCC vuota per una nuova impresa
 */
export function createEmptyMccRatingInput(atecoCode: string = '', sector?: MccSector, customYearT?: number): MccRatingInput {
  const defaultYearT = customYearT || getDefaultApprovedBalanceYear();
  // Il Settore non viene più indovinato dall'ATECO: resta vuoto (campo obbligatorio) finché il
  // consulente non lo seleziona esplicitamente nel form.
  return {
    companyType: 'SDC',
    sector: sector || '',
    atecoCode: atecoCode || '',
    exerciseT: createEmptyMccExercise(defaultYearT),
    exerciseTMinus1: createEmptyMccExercise(defaultYearT - 1),
    hasBankruptcyEvents: false,
    hasMortgageOrJudicialEvents: false,
    crInput: {
      isActivated: false,
      hasSofferenze: false,
      totaleCassaAccordato: [],
      totaleCassaUtilizzato: [],
      rischiScadenzaAccordato: [],
      rischiScadenzaUtilizzato: [],
      sofferenze: [],
    },
  };
}

/**
 * Mappa di raccordo tra codice ATECO 2007 e Macrosettore MCC (Allegato 8.1 - Pagg. 57-59)
 * 5 Macrosettori: INDUSTRIA, EDILIZIA, COMMERCIO, SERVIZI, IMMOBILIARE
 */
export function getMccSectorFromAteco(atecoCode?: string): MccSector {
  if (!atecoCode) return 'SERVIZI';
  const clean = atecoCode.replace(/[^0-9]/g, '');
  if (clean.length === 0) return 'SERVIZI';

  // Controllo specifico a 3 cifre per Settore Immobiliare e Servizi (Pag. 5, nota 1 e Pag. 59)
  if (clean.startsWith('683')) {
    return 'SERVIZI';
  }
  if (clean.startsWith('680') || clean.startsWith('681') || clean.startsWith('682') || clean.startsWith('68')) {
    return 'IMMOBILIARE';
  }

  const prefix2 = clean.slice(0, 2);
  const num2 = parseInt(prefix2, 10);

  // EDILIZIA: 41, 42, 43
  if (num2 === 41 || num2 === 42 || num2 === 43) {
    return 'EDILIZIA';
  }

  // COMMERCIO: 45, 46, 47
  if (num2 === 45 || num2 === 46 || num2 === 47) {
    return 'COMMERCIO';
  }

  // INDUSTRIA: 01..03, 05..33, 35..39
  if (
    (num2 >= 1 && num2 <= 3) ||
    (num2 >= 5 && num2 <= 33) ||
    (num2 >= 35 && num2 <= 39)
  ) {
    return 'INDUSTRIA';
  }

  // SERVIZI: 49..53, 55, 56, 58..63, 69..75, 77..82, 85..88, 90..98
  return 'SERVIZI';
}

/**
 * Calcola i totali e le quadrature di bilancio
 */
export function normalizeBalanceSheet(exercise: MccBalanceSheetExercise): MccBalanceSheetExercise {
  const sp01 = exercise.sp01_crediti_soci || 0;
  const sp02 = exercise.sp02_immob_immateriali || 0;
  const sp03 = exercise.sp03_immob_materiali || 0;
  const sp04 = exercise.sp04_immob_finanziarie || 0;
  const sp05 = exercise.sp05_totale_immobilizzazioni ?? (sp02 + sp03 + sp04);
  const sp06 = exercise.sp06_rimanenze || 0;
  const sp07 = exercise.sp07_crediti_entro_esercizio || 0;
  const sp08 = exercise.sp08_crediti_oltre_esercizio || 0;
  const sp09 = exercise.sp09_totale_crediti ?? (sp07 + sp08);
  const sp10 = exercise.sp10_attivita_finanziarie_non_immob || 0;
  const sp11 = exercise.sp11_disponibilita_liquide || 0;
  const sp12 = exercise.sp12_totale_attivo_circolante ?? (sp06 + sp09 + sp10 + sp11);
  const sp13 = exercise.sp13_ratei_risconti_attivo || 0;
  const sp14 = exercise.sp14_totale_attivo ?? (sp01 + sp05 + sp12 + sp13);

  const sp15 = exercise.sp15_patrimonio_netto || 0;
  const sp16 = exercise.sp16_utile_perdita_esercizio ?? (exercise.ce25_utile_perdita_ce || 0);
  const sp17 = exercise.sp17_fondi_rischi_oneri || 0;
  const sp18 = exercise.sp18_tfr || 0;
  const sp19 = exercise.sp19_debiti_entro_esercizio || 0;
  const sp20 = exercise.sp20_debiti_oltre_esercizio || 0;
  const sp21 = exercise.sp21_totale_debiti ?? (sp19 + sp20);
  const sp22 = exercise.sp22_ratei_risconti_passivo || 0;
  const sp23 = exercise.sp23_totale_passivo ?? (sp15 + sp17 + sp18 + sp21 + sp22);

  const ce01 = exercise.ce01_ricavi_vendite || 0;
  const ce02 = exercise.ce02_var_rimanenze_prodotti || 0;
  const ce03 = exercise.ce03_var_lavori_corso || 0;
  const ce04 = exercise.ce04_incrementi_immob_lavori_interni || 0;
  const ce05 = exercise.ce05_altri_ricavi || 0;
  const ce06 = exercise.ce06_totale_valore_produzione ?? (ce01 + ce02 + ce03 + ce04 + ce05);

  const ce07 = exercise.ce07_costi_materie_prime || 0;
  const ce08 = exercise.ce08_costi_servizi || 0;
  const ce09 = exercise.ce09_costi_godimento_beni_terzi || 0;
  const ce10 = exercise.ce10_costi_personale || 0;
  const ce11 = exercise.ce11_ammortamento_immateriali || 0;
  const ce12 = exercise.ce12_ammortamento_materiali || 0;
  const ce13 = exercise.ce13_totale_ammortamenti_svalutazioni ?? (ce11 + ce12);
  const ce14 = exercise.ce14_var_rimanenze_materie || 0;
  const ce15 = exercise.ce15_accantonamento_rischi || 0;
  const ce16 = exercise.ce16_altri_accantonamenti || 0;
  const ce17 = exercise.ce17_oneri_diversi_gestione || 0;
  const ce18 = exercise.ce18_totale_costi_produzione ?? (ce07 + ce08 + ce09 + ce10 + ce13 + ce14 + ce15 + ce16 + ce17);

  const ce19 = exercise.ce19_interessi_oneri_finanziari || 0;
  const ce20 = exercise.ce20_totale_proventi_oneri_finanziari || 0;
  const ce21 = exercise.ce21_rettifiche_attivita_finanziarie || 0;
  const ce22 = exercise.ce22_partite_straordinarie || 0;
  const ce23 = exercise.ce23_risultato_prima_imposte ?? (ce06 - ce18 + ce20 + ce21 + ce22);
  const ce24 = exercise.ce24_imposte_reddito || 0;
  const ce25 = exercise.ce25_utile_perdita_ce ?? (ce23 - ce24);

  return {
    year: exercise.year,
    sp01_crediti_soci: sp01,
    sp02_immob_immateriali: sp02,
    sp03_immob_materiali: sp03,
    sp04_immob_finanziarie: sp04,
    sp05_totale_immobilizzazioni: sp05,
    sp06_rimanenze: sp06,
    sp07_crediti_entro_esercizio: sp07,
    sp08_crediti_oltre_esercizio: sp08,
    sp09_totale_crediti: sp09,
    sp10_attivita_finanziarie_non_immob: sp10,
    sp11_disponibilita_liquide: sp11,
    sp12_totale_attivo_circolante: sp12,
    sp13_ratei_risconti_attivo: sp13,
    sp14_totale_attivo: sp14,
    sp15_patrimonio_netto: sp15,
    sp16_utile_perdita_esercizio: sp16,
    sp17_fondi_rischi_oneri: sp17,
    sp18_tfr: sp18,
    sp19_debiti_entro_esercizio: sp19,
    sp20_debiti_oltre_esercizio: sp20,
    sp21_totale_debiti: sp21,
    sp22_ratei_risconti_passivo: sp22,
    sp23_totale_passivo: sp23,
    ce01_ricavi_vendite: ce01,
    ce02_var_rimanenze_prodotti: ce02,
    ce03_var_lavori_corso: ce03,
    ce04_incrementi_immob_lavori_interni: ce04,
    ce05_altri_ricavi: ce05,
    ce06_totale_valore_produzione: ce06,
    ce07_costi_materie_prime: ce07,
    ce08_costi_servizi: ce08,
    ce09_costi_godimento_beni_terzi: ce09,
    ce10_costi_personale: ce10,
    ce11_ammortamento_immateriali: ce11,
    ce12_ammortamento_materiali: ce12,
    ce13_totale_ammortamenti_svalutazioni: ce13,
    ce14_var_rimanenze_materie: ce14,
    ce15_accantonamento_rischi: ce15,
    ce16_altri_accantonamenti: ce16,
    ce17_oneri_diversi_gestione: ce17,
    ce18_totale_costi_produzione: ce18,
    ce19_interessi_oneri_finanziari: ce19,
    ce20_totale_proventi_oneri_finanziari: ce20,
    ce21_rettifiche_attivita_finanziarie: ce21,
    ce22_partite_straordinarie: ce22,
    ce23_risultato_prima_imposte: ce23,
    ce24_imposte_reddito: ce24,
    ce25_utile_perdita_ce: ce25,
  };
}

/**
 * Controlli di qualità e criteri di esclusione (Paragrafo 3.3 - Pag. 11)
 */
export function verifyMccQualityChecks(
  t: MccBalanceSheetExercise,
  tMinus1: MccBalanceSheetExercise
): { passed: boolean; rules: MccQualityCheckRule[] } {
  const normT = normalizeBalanceSheet(t);
  const normT1 = normalizeBalanceSheet(tMinus1);

  const rules: MccQualityCheckRule[] = [];

  // a) SP14 = SP23 (Totale Attivo = Totale Passivo)
  const diffA = Math.abs((normT.sp14_totale_attivo || 0) - (normT.sp23_totale_passivo || 0));
  rules.push({
    id: 'check_a_sp14_sp23',
    description: 'Pareggio Totale Attivo e Totale Passivo (SP14 = SP23)',
    expected: `${(normT.sp14_totale_attivo || 0).toLocaleString('it-IT')} €`,
    actual: `${(normT.sp23_totale_passivo || 0).toLocaleString('it-IT')} €`,
    isPassed: diffA <= 100,
    difference: diffA,
  });

  // b) SP16 = CE25 (Utile SP = Utile CE)
  const diffB = Math.abs((normT.sp16_utile_perdita_esercizio || 0) - (normT.ce25_utile_perdita_ce || 0));
  rules.push({
    id: 'check_b_sp16_ce25',
    description: 'Corrispondenza Utile/Perdita di esercizio (SP16 = CE25)',
    expected: `${(normT.ce25_utile_perdita_ce || 0).toLocaleString('it-IT')} €`,
    actual: `${(normT.sp16_utile_perdita_esercizio || 0).toLocaleString('it-IT')} €`,
    isPassed: diffB <= 100,
    difference: diffB,
  });

  // c) | SP05 - (SP02 + SP03 + SP04) | <= 100
  const sumImmob = (normT.sp02_immob_immateriali || 0) + (normT.sp03_immob_materiali || 0) + (normT.sp04_immob_finanziarie || 0);
  const diffC = Math.abs((normT.sp05_totale_immobilizzazioni || 0) - sumImmob);
  rules.push({
    id: 'check_c_sp05',
    description: 'Quadratura Immobilizzazioni [SP05 = SP02+SP03+SP04]',
    expected: `${sumImmob.toLocaleString('it-IT')} €`,
    actual: `${(normT.sp05_totale_immobilizzazioni || 0).toLocaleString('it-IT')} €`,
    isPassed: diffC <= 100,
    difference: diffC,
  });

  // d) | SP09 - (SP07 + SP08) | <= 100
  const sumCred = (normT.sp07_crediti_entro_esercizio || 0) + (normT.sp08_crediti_oltre_esercizio || 0);
  const diffD = Math.abs((normT.sp09_totale_crediti || 0) - sumCred);
  rules.push({
    id: 'check_d_sp09',
    description: 'Quadratura Totale Crediti [SP09 = SP07+SP08]',
    expected: `${sumCred.toLocaleString('it-IT')} €`,
    actual: `${(normT.sp09_totale_crediti || 0).toLocaleString('it-IT')} €`,
    isPassed: diffD <= 100,
    difference: diffD,
  });

  // e) | SP12 - (SP06 + SP09 + SP10 + SP11) | <= 100
  const sumCircolante = (normT.sp06_rimanenze || 0) + (normT.sp09_totale_crediti || 0) + (normT.sp10_attivita_finanziarie_non_immob || 0) + (normT.sp11_disponibilita_liquide || 0);
  const diffE = Math.abs((normT.sp12_totale_attivo_circolante || 0) - sumCircolante);
  rules.push({
    id: 'check_e_sp12',
    description: 'Quadratura Attivo Circolante [SP12 = SP06+SP09+SP10+SP11]',
    expected: `${sumCircolante.toLocaleString('it-IT')} €`,
    actual: `${(normT.sp12_totale_attivo_circolante || 0).toLocaleString('it-IT')} €`,
    isPassed: diffE <= 100,
    difference: diffE,
  });

  // f) | SP14 - (SP01 + SP05 + SP12 + SP13) | <= 100
  const sumAttivo = (normT.sp01_crediti_soci || 0) + (normT.sp05_totale_immobilizzazioni || 0) + (normT.sp12_totale_attivo_circolante || 0) + (normT.sp13_ratei_risconti_attivo || 0);
  const diffF = Math.abs((normT.sp14_totale_attivo || 0) - sumAttivo);
  rules.push({
    id: 'check_f_sp14',
    description: 'Quadratura Totale Attivo [SP14 = SP01+SP05+SP12+SP13]',
    expected: `${sumAttivo.toLocaleString('it-IT')} €`,
    actual: `${(normT.sp14_totale_attivo || 0).toLocaleString('it-IT')} €`,
    isPassed: diffF <= 100,
    difference: diffF,
  });

  // g) | SP21 - (SP19 + SP20) | <= 100
  const sumDebiti = (normT.sp19_debiti_entro_esercizio || 0) + (normT.sp20_debiti_oltre_esercizio || 0);
  const diffG = Math.abs((normT.sp21_totale_debiti || 0) - sumDebiti);
  rules.push({
    id: 'check_g_sp21',
    description: 'Quadratura Totale Debiti [SP21 = SP19+SP20]',
    expected: `${sumDebiti.toLocaleString('it-IT')} €`,
    actual: `${(normT.sp21_totale_debiti || 0).toLocaleString('it-IT')} €`,
    isPassed: diffG <= 100,
    difference: diffG,
  });

  // h) | SP23 - (SP15 + SP17 + SP18 + SP21 + SP22) | <= 100
  const sumPassivo = (normT.sp15_patrimonio_netto || 0) + (normT.sp17_fondi_rischi_oneri || 0) + (normT.sp18_tfr || 0) + (normT.sp21_totale_debiti || 0) + (normT.sp22_ratei_risconti_passivo || 0);
  const diffH = Math.abs((normT.sp23_totale_passivo || 0) - sumPassivo);
  rules.push({
    id: 'check_h_sp23',
    description: 'Quadratura Totale Passivo [SP23 = SP15+SP17+SP18+SP21+SP22]',
    expected: `${sumPassivo.toLocaleString('it-IT')} €`,
    actual: `${(normT.sp23_totale_passivo || 0).toLocaleString('it-IT')} €`,
    isPassed: diffH <= 100,
    difference: diffH,
  });

  // i) | CE18 - (CE07+CE08+CE09+CE10+CE13+CE14+CE15+CE16+CE17) | <= 100
  const sumCostiProd = (normT.ce07_costi_materie_prime || 0) + (normT.ce08_costi_servizi || 0) + (normT.ce09_costi_godimento_beni_terzi || 0) + 
    (normT.ce10_costi_personale || 0) + (normT.ce13_totale_ammortamenti_svalutazioni || 0) + (normT.ce14_var_rimanenze_materie || 0) + 
    (normT.ce15_accantonamento_rischi || 0) + (normT.ce16_altri_accantonamenti || 0) + (normT.ce17_oneri_diversi_gestione || 0);
  const diffI = Math.abs((normT.ce18_totale_costi_produzione || 0) - sumCostiProd);
  rules.push({
    id: 'check_i_ce18',
    description: 'Quadratura Costi della Produzione [CE18 = CE07..CE17]',
    expected: `${sumCostiProd.toLocaleString('it-IT')} €`,
    actual: `${(normT.ce18_totale_costi_produzione || 0).toLocaleString('it-IT')} €`,
    isPassed: diffI <= 100,
    difference: diffI,
  });

  // j) | CE23 - (CE06 - CE18 + CE20 + CE21 + CE22) | <= 100
  const sumRisultatoPrimaImposte = (normT.ce06_totale_valore_produzione || 0) - (normT.ce18_totale_costi_produzione || 0) + 
    (normT.ce20_totale_proventi_oneri_finanziari || 0) + (normT.ce21_rettifiche_attivita_finanziarie || 0) + (normT.ce22_partite_straordinarie || 0);
  const diffJ = Math.abs((normT.ce23_risultato_prima_imposte || 0) - sumRisultatoPrimaImposte);
  rules.push({
    id: 'check_j_ce23',
    description: 'Quadratura Risultato Prima Imposte [CE23 = CE06-CE18+CE20+CE21+CE22]',
    expected: `${sumRisultatoPrimaImposte.toLocaleString('it-IT')} €`,
    actual: `${(normT.ce23_risultato_prima_imposte || 0).toLocaleString('it-IT')} €`,
    isPassed: diffJ <= 100,
    difference: diffJ,
  });

  // k) | CE25 - (CE23 - CE24) | <= 100
  const sumUtileCE = (normT.ce23_risultato_prima_imposte || 0) - (normT.ce24_imposte_reddito || 0);
  const diffK = Math.abs((normT.ce25_utile_perdita_ce || 0) - sumUtileCE);
  rules.push({
    id: 'check_k_ce25',
    description: 'Quadratura Utile Netto [CE25 = CE23-CE24]',
    expected: `${sumUtileCE.toLocaleString('it-IT')} €`,
    actual: `${(normT.ce25_utile_perdita_ce || 0).toLocaleString('it-IT')} €`,
    isPassed: diffK <= 100,
    difference: diffK,
  });

  // Esclusione per Totale Attivo = 0 o Totale Passivo = 0
  const ativoT = normT.sp14_totale_attivo || 0;
  const passivoT = normT.sp23_totale_passivo || 0;
  const ativoT1 = normT1.sp14_totale_attivo || normT1.ce01_ricavi_vendite || 1;
  const hasZeroBalance = ativoT <= 0 || passivoT <= 0 || ativoT1 <= 0;

  if (hasZeroBalance) {
    rules.push({
      id: 'check_zero_balance',
      description: 'Totale Attivo / Passivo positivo per entrambi gli esercizi',
      expected: '> 0 €',
      actual: `${ativoT.toLocaleString('it-IT')} €`,
      isPassed: false,
      difference: 1,
    });
  }

  const allPassed = rules.every(r => r.isPassed);
  return { passed: allPassed, rules };
}

/**
 * Trattamento generico variabile con Cap, Floor e valore .a per Denominatore = 0
 * (Paragrafo 3.4 - Pag. 15-16)
 */
function applyCapFloorA(
  rawVal: number,
  isDenomZero: boolean,
  cap: number,
  floor: number,
  valA: number
): number {
  if (isDenomZero) {
    return valA;
  }
  if (rawVal >= cap) return cap;
  if (rawVal <= floor) return floor;
  return rawVal;
}

/**
 * Matrice di integrazione per Società di Capitali (SDC) - Figura 1 (Pag. 52)
 * Asse Y: Modulo Finanziario (F1..F11)
 * Asse X: Modulo Andamentale (A1..A11, UN)
 */
export const SDC_INTEGRATION_MATRIX: Record<string, Record<string, number>> = {
  F1:  { A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 2, A7: 3, A8: 4, A9: 5, A10: 6, A11: 6, UN: 1 },
  F2:  { A1: 1, A2: 2, A3: 2, A4: 2, A5: 2, A6: 3, A7: 3, A8: 4, A9: 5, A10: 6, A11: 7, UN: 2 },
  F3:  { A1: 1, A2: 2, A3: 3, A4: 3, A5: 3, A6: 3, A7: 4, A8: 5, A9: 5, A10: 6, A11: 8, UN: 3 },
  F4:  { A1: 1, A2: 2, A3: 3, A4: 4, A5: 4, A6: 5, A7: 5, A8: 6, A9: 6, A10: 7, A11: 9, UN: 4 },
  F5:  { A1: 2, A2: 2, A3: 3, A4: 4, A5: 5, A6: 5, A7: 5, A8: 6, A9: 7, A10: 8, A11: 10, UN: 5 },
  F6:  { A1: 3, A2: 3, A3: 3, A4: 4, A5: 5, A6: 6, A7: 6, A8: 6, A9: 8, A10: 9, A11: 11, UN: 6 },
  F7:  { A1: 3, A2: 3, A3: 3, A4: 4, A5: 5, A6: 6, A7: 7, A8: 7, A9: 8, A10: 10, A11: 11, UN: 7 },
  F8:  { A1: 4, A2: 4, A3: 4, A4: 5, A6: 7, A5: 6, A7: 7, A8: 8, A9: 9, A10: 10, A11: 12, UN: 8 },
  F9:  { A1: 5, A2: 5, A3: 5, A4: 5, A5: 7, A6: 8, A7: 8, A8: 9, A9: 9, A10: 11, A11: 12, UN: 9 },
  F10: { A1: 7, A2: 7, A3: 7, A4: 7, A5: 8, A6: 9, A7: 10, A8: 10, A9: 11, A10: 11, A11: 12, UN: 10 },
  F11: { A1: 9, A2: 9, A3: 9, A4: 9, A5: 10, A6: 11, A7: 11, A8: 12, A9: 12, A10: 12, A11: 12, UN: 12 },
};

export interface MccAndamentaleVariationMargin {
  financialClass: string;
  baseClass: number;
  bestClass: number;
  bestAndamentaleClasses: string[];
  worstClass: number;
  worstAndamentaleClasses: string[];
}

/**
 * Calcola il potenziale margine di variazione del rating finale
 * in base alla classe del Modulo Finanziario e alla Matrice di Integrazione MCC
 */
export function getAndamentaleVariationMargin(
  financialClass: string,
  prejudicialNotching = 0
): MccAndamentaleVariationMargin | null {
  const row = SDC_INTEGRATION_MATRIX[financialClass];
  if (!row) return null;

  const rawBase = row.UN ?? 6;
  const aKeys = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'];

  let minClass = 12;
  let maxClass = 1;

  aKeys.forEach((key) => {
    const cls = row[key];
    if (cls !== undefined) {
      if (cls < minClass) minClass = cls;
      if (cls > maxClass) maxClass = cls;
    }
  });

  const bestAndamentaleClasses = aKeys.filter((k) => row[k] === minClass);
  const worstAndamentaleClasses = aKeys.filter((k) => row[k] === maxClass);

  return {
    financialClass,
    baseClass: Math.min(12, rawBase + prejudicialNotching),
    bestClass: Math.min(12, minClass + prejudicialNotching),
    bestAndamentaleClasses,
    worstClass: Math.min(12, maxClass + prejudicialNotching),
    worstAndamentaleClasses,
  };
}

/**
 * Mappatura dello Score xb del Modulo Economico-Finanziario nella classe F1..F11 (Tabella 30 - Pag. 29)
 */
export function mapScoreToFinancialClass(xb: number): 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8' | 'F9' | 'F10' | 'F11' {
  if (xb <= -4.706674576) return 'F1';
  if (xb <= -4.433824062) return 'F2';
  if (xb <= -4.254777908) return 'F3';
  if (xb <= -3.888909817) return 'F4';
  if (xb <= -3.467784882) return 'F5';
  if (xb <= -3.213093996) return 'F6';
  if (xb <= -2.884413958) return 'F7';
  if (xb <= -2.619804621) return 'F8';
  if (xb <= -2.19819808) return 'F9';
  if (xb <= -1.532480597) return 'F10';
  return 'F11';
}

/**
 * Mappatura dello Score Andamentale in A1..A11 (Tabella 54 - Pag. 51)
 */
export function mapScoreToAndamentaleClass(xbAnd: number): 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7' | 'A8' | 'A9' | 'A10' | 'A11' {
  if (xbAnd <= -4.706674576) return 'A1';
  if (xbAnd <= -4.433824062) return 'A2';
  if (xbAnd <= -4.254777908) return 'A3';
  if (xbAnd <= -3.888909817) return 'A4';
  if (xbAnd <= -3.467784882) return 'A5';
  if (xbAnd <= -3.213093996) return 'A6';
  if (xbAnd <= -2.884413958) return 'A7';
  if (xbAnd <= -2.619804621) return 'A8';
  if (xbAnd <= -2.19819808) return 'A9';
  if (xbAnd <= -1.532480597) return 'A10';
  return 'A11';
}

/**
 * Scala di valutazione finale (Tabella 57 - Pag. 56)
 */
export const MCC_FINAL_SCALE_DATA: Record<number, { fascia: 1 | 2 | 3 | 4 | 5; pd: number }> = {
  1: { fascia: 1, pd: 0.0012 }, // 0.12%
  2: { fascia: 1, pd: 0.0033 }, // 0.33%
  3: { fascia: 2, pd: 0.0067 }, // 0.67%
  4: { fascia: 2, pd: 0.0102 }, // 1.02%
  5: { fascia: 3, pd: 0.0161 }, // 1.61%
  6: { fascia: 3, pd: 0.0287 }, // 2.87%
  7: { fascia: 3, pd: 0.0362 }, // 3.62%
  8: { fascia: 4, pd: 0.0518 }, // 5.18%
  9: { fascia: 4, pd: 0.0845 }, // 8.45%
  10: { fascia: 4, pd: 0.0943 }, // 9.43%
  11: { fascia: 5, pd: 0.1630 }, // 16.30%
  12: { fascia: 5, pd: 0.2298 }, // 22.98%
};

/**
 * Verifica se i dati della Centrale Rischi sono completi
 */
export function isMccCrComplete(cr?: MccCrInput): boolean {
  if (!cr || !cr.isActivated) return false;
  if (cr.hasSofferenze) return true;
  const isNum = (v: number | undefined | null) => typeof v === 'number' && !isNaN(v);
  for (let i = 0; i < 6; i++) {
    if (!isNum(cr.totaleCassaAccordato?.[i])) return false;
    if (!isNum(cr.totaleCassaUtilizzato?.[i])) return false;
    if (!isNum(cr.rischiScadenzaAccordato?.[i])) return false;
    if (!isNum(cr.rischiScadenzaUtilizzato?.[i])) return false;
  }
  return true;
}

/**
 * Verifica se tutti i dati essenziali di bilancio necessari al calcolo del rating MCC sono stati compilati
 */
export function isMccDataComplete(input?: MccRatingInput): { isComplete: boolean; missingFields: string[] } {
  if (!input) {
    return { isComplete: false, missingFields: ['Dati di bilancio non inseriti'] };
  }

  const t: Partial<MccBalanceSheetExercise> = input.exerciseT || {};
  const t1: Partial<MccBalanceSheetExercise> = input.exerciseTMinus1 || {};
  const missing: string[] = [];

  // 0. Settore Macro-Economico MCC: campo obbligatorio, non più derivato automaticamente
  // dall'ATECO (che poteva essere sbagliato o assente) — deve essere scelto esplicitamente.
  if (!input.sector) missing.push('Settore Macro-Economico MCC');

  // 1. Verifica Totale Attivo o Passivo esercizio t
  const hasSp14Or23 = (t.sp14_totale_attivo !== undefined && t.sp14_totale_attivo !== null && t.sp14_totale_attivo > 0) ||
                      (t.sp23_totale_passivo !== undefined && t.sp23_totale_passivo !== null && t.sp23_totale_passivo > 0);
  if (!hasSp14Or23) missing.push('Totale Attivo (SP14) per esercizio t');

  // 2. Patrimonio Netto esercizio t
  const hasSp15 = t.sp15_patrimonio_netto !== undefined && t.sp15_patrimonio_netto !== null;
  if (!hasSp15) missing.push('Patrimonio Netto (SP15) per esercizio t');

  // 3. Totale Debiti o Debiti entro esercizio
  const hasDebiti = (t.sp21_totale_debiti !== undefined && t.sp21_totale_debiti !== null) || 
                    (t.sp19_debiti_entro_esercizio !== undefined && t.sp19_debiti_entro_esercizio !== null);
  if (!hasDebiti) missing.push('Debiti verso terzi (SP21 / SP19) per esercizio t');

  // 4. Ricavi vendite o Totale Valore della produzione esercizio t
  const hasRicaviT = (t.ce01_ricavi_vendite !== undefined && t.ce01_ricavi_vendite !== null && t.ce01_ricavi_vendite > 0) || 
                     (t.ce06_totale_valore_produzione !== undefined && t.ce06_totale_valore_produzione !== null && t.ce06_totale_valore_produzione > 0);
  if (!hasRicaviT) missing.push('Fatturato (CE01) o Valore produzione (CE06) per esercizio t');

  // 5. Costi della produzione o Ammortamenti esercizio t
  const hasCostiT = (t.ce18_totale_costi_produzione !== undefined && t.ce18_totale_costi_produzione !== null) || 
                    (t.ce07_costi_materie_prime !== undefined || t.ce08_costi_servizi !== undefined || t.ce10_costi_personale !== undefined || t.ce06_totale_valore_produzione !== undefined);
  if (!hasCostiT) missing.push('Costi della produzione (CE18) per esercizio t');

  // 6. Dati esercizio t-1 (Totale Attivo, Fatturato e Valore produzione: servono tutti e tre per
  // calcolare correttamente le variazioni V6/V13 - vedi requiredFieldsT1 in MccBalanceSheetEditor,
  // che deve restare allineato a questo controllo. Richiederli entrambi (non uno a scelta) evita
  // che la formula sostituisca silenziosamente il dato mancante con quello dell'esercizio t,
  // producendo un risultato apparentemente valido calcolato su dati incompleti.
  const hasSp14T1 = t1.sp14_totale_attivo !== undefined && t1.sp14_totale_attivo !== null;
  if (!hasSp14T1) missing.push('Totale Attivo (SP14) per esercizio t-1');

  const hasRicaviVenditeT1 = t1.ce01_ricavi_vendite !== undefined && t1.ce01_ricavi_vendite !== null;
  if (!hasRicaviVenditeT1) missing.push('Fatturato (CE01) per esercizio t-1');

  const hasValoreProduzioneT1 = t1.ce06_totale_valore_produzione !== undefined && t1.ce06_totale_valore_produzione !== null;
  if (!hasValoreProduzioneT1) missing.push('Valore produzione (CE06) per esercizio t-1');

  return {
    isComplete: missing.length === 0,
    missingFields: missing,
  };
}

/**
 * Algoritmo Completo di Calcolo Rating MedioCredito Centrale (MCC)
 * per Società di Capitali con almeno due bilanci
 */
export function calculateMccRating(input: MccRatingInput): MccRatingResult {
  const completeness = isMccDataComplete(input);
  if (!completeness.isComplete) {
    return {
      isComplete: false,
      missingFields: completeness.missingFields,
      isEligible: false,
      isUnrated: true,
      unratedReason: 'Dati essenziali di bilancio non interamente compilati.',
      qualityChecks: [],
      allQualityChecksPassed: true,
      sector: input.sector || getMccSectorFromAteco(input.atecoCode),
      mol: 0,
      mon: 0,
      variables: [],
      economicScoreXb: 0,
      economicClass: 'UN',
      integratedClass: 'UN',
      prejudicialNotchingDown: 0,
      finalClass: 'UN',
      finalFascia: 'UN',
      defaultProbability: null,
      simestRatingValue: 10,
      simestGuaranteeRequired: 'In attesa di compilazione dati',
      simestEligible: false,
    };
  }

  const normT = normalizeBalanceSheet(input.exerciseT);
  const normT1 = normalizeBalanceSheet(input.exerciseTMinus1);

  // Se presenza di evento pregiudizievole grave "Fallimento o similari" -> NON AMMISSIBILE (Pag. 55)
  if (input.hasBankruptcyEvents) {
    return {
      isComplete: true,
      isEligible: false,
      isUnrated: true,
      unratedReason: 'Presenza di eventi pregiudizievoli della famiglia "Fallimento e similari". Soggetto non ammissibile.',
      qualityChecks: [],
      allQualityChecksPassed: true,
      sector: input.sector,
      mol: (normT.ce06_totale_valore_produzione || 0) - (normT.ce18_totale_costi_produzione || 0) + (normT.ce13_totale_ammortamenti_svalutazioni || 0) + (normT.ce15_accantonamento_rischi || 0) + (normT.ce16_altri_accantonamenti || 0),
      mon: (normT.ce06_totale_valore_produzione || 0) - (normT.ce18_totale_costi_produzione || 0),
      variables: [],
      economicScoreXb: 0,
      economicClass: 'UN',
      integratedClass: 'UN',
      prejudicialNotchingDown: 0,
      finalClass: 'UN',
      finalFascia: 'UN',
      defaultProbability: null,
      simestRatingValue: 10,
      simestGuaranteeRequired: 'Non ammissibile per eventi pregiudizievoli',
      simestEligible: false,
    };
  }

  const sector = input.sector || getMccSectorFromAteco(input.atecoCode);

  // Variabili base di bilancio esercizio t
  const SP01 = normT.sp01_crediti_soci || 0;
  const SP05 = normT.sp05_totale_immobilizzazioni || 0;
  const SP06 = normT.sp06_rimanenze || 0;
  const SP07 = normT.sp07_crediti_entro_esercizio || 0;
  const SP08 = normT.sp08_crediti_oltre_esercizio || 0;
  const SP10 = normT.sp10_attivita_finanziarie_non_immob || 0;
  const SP11 = normT.sp11_disponibilita_liquide || 0;
  const SP12 = normT.sp12_totale_attivo_circolante || 0;
  const SP13 = normT.sp13_ratei_risconti_attivo || 0;
  const SP14 = normT.sp14_totale_attivo || 0;
  const SP15 = normT.sp15_patrimonio_netto || 0;
  const SP19 = normT.sp19_debiti_entro_esercizio || 0;
  const SP21 = normT.sp21_totale_debiti || 0;
  const SP22 = normT.sp22_ratei_risconti_passivo || 0;
  const SP23 = normT.sp23_totale_passivo || 0;

  const CE01_t = normT.ce01_ricavi_vendite || 0;
  // A genuinely entered 0 for t-1 must be respected (per the "valorizzare con 0 se nullo" UI
  // guidance), not silently replaced by the t-year value - only a true missing value (which
  // isMccDataComplete already blocks upstream) should fall back.
  const CE01_t1 = normT1.ce01_ricavi_vendite ?? CE01_t;
  const CE06_t = normT.ce06_totale_valore_produzione || 0;
  const CE06_t1 = normT1.ce06_totale_valore_produzione ?? CE06_t;
  const CE13 = normT.ce13_totale_ammortamenti_svalutazioni || 0;
  const CE15 = normT.ce15_accantonamento_rischi || 0;
  const CE16 = normT.ce16_altri_accantonamenti || 0;
  const CE18 = normT.ce18_totale_costi_produzione || 0;
  const CE19 = normT.ce19_interessi_oneri_finanziari || 0;
  const CE25 = normT.ce25_utile_perdita_ce || 0;

  // Calcolo MOL e MON
  const MOL = CE06_t - CE18 + CE13 + CE15 + CE16;
  const MON = CE06_t - CE18;

  // Costruzione variabili grezze (Tabella 4 - Pagg. 12-14)
  // V1 = SP19 / CE01
  const v1_num = SP19;
  const v1_den = CE01_t;
  const v1_raw = v1_den !== 0 ? v1_num / v1_den : 0;

  // V2 = CE19 / MOL
  const v2_num = CE19;
  const v2_den = MOL;
  const v2_raw = v2_den !== 0 ? v2_num / v2_den : 0;

  // V3 = CE19 / SP21
  const v3_num = CE19;
  const v3_den = SP21;
  const v3_raw = v3_den !== 0 ? v3_num / v3_den : 0;

  // V4 = SP11 / CE01
  const v4_num = SP11;
  const v4_den = CE01_t;
  const v4_raw = v4_den !== 0 ? v4_num / v4_den : 0;

  // V5 = CE01 / SP06
  const v5_num = CE01_t;
  const v5_den = SP06;
  const v5_raw = v5_den !== 0 ? v5_num / v5_den : 0;

  // V6 = (CE01_t - CE01_t-1) / CE01_t-1
  const v6_num = CE01_t - CE01_t1;
  const v6_den = CE01_t1;
  const v6_raw = v6_den !== 0 ? v6_num / v6_den : 0;

  // V7 = (SP15 - SP01) / (SP23 - SP01)
  const v7_num = SP15 - SP01;
  const v7_den = SP23 - SP01;
  const v7_raw = v7_den !== 0 ? v7_num / v7_den : 0;

  // V9 = SP21 / CE06
  const v9_num = SP21;
  const v9_den = CE06_t;
  const v9_raw = v9_den !== 0 ? v9_num / v9_den : 0;

  // V10 = (SP19 + SP22) / (SP23 - SP01)
  const v10_num = SP19 + SP22;
  const v10_den = SP23 - SP01;
  const v10_raw = v10_den !== 0 ? v10_num / v10_den : 0;

  // V11 = CE25 / CE06
  const v11_num = CE25;
  const v11_den = CE06_t;
  const v11_raw = v11_den !== 0 ? v11_num / v11_den : 0;

  // V12 = (SP15 - SP01) / (SP05 + SP08)
  const v12_num = SP15 - SP01;
  const v12_den = SP05 + SP08;
  const v12_raw = v12_den !== 0 ? v12_num / v12_den : 0;

  // V13 = (CE06_t - CE06_t-1) / CE06_t-1
  const v13_num = CE06_t - CE06_t1;
  const v13_den = CE06_t1;
  const v13_raw = v13_den !== 0 ? v13_num / v13_den : 0;

  // V14 = MOL / (CE19 + SP21)
  const v14_num = MOL;
  const v14_den = CE19 + SP21;
  const v14_raw = v14_den !== 0 ? v14_num / v14_den : 0;

  // V15 = (SP11 + SP07 + SP10) / (SP19 + SP22)
  const v15_num = SP11 + SP07 + SP10;
  const v15_den = SP19 + SP22;
  const v15_raw = v15_den !== 0 ? v15_num / v15_den : 0;

  // V16 = CE01 / (SP14 - SP01)
  const v16_num = CE01_t;
  const v16_den = SP14 - SP01;
  const v16_raw = v16_den !== 0 ? v16_num / v16_den : 0;

  // V18 = CE19 / CE06
  const v18_num = CE19;
  const v18_den = CE06_t;
  const v18_raw = v18_den !== 0 ? v18_num / v18_den : 0;

  // V19 = SP21 / (SP15 - SP01)
  const v19_num = SP21;
  const v19_den = SP15 - SP01;
  const v19_raw = v19_den !== 0 ? v19_num / v19_den : 0;

  // V21 = CE06 / SP12
  const v21_num = CE06_t;
  const v21_den = SP12;
  const v21_raw = v21_den !== 0 ? v21_num / v21_den : 0;

  // Dummy comuni per SDC (Tabella 17 - Pagg. 20-21)
  const D2 = MOL < 0 ? 1 : 0;
  const D4 = CE01_t <= 500000 ? 1 : 0;
  const D12 = (SP15 - SP01) < 0 ? 1 : 0;

  // Calcolo delle variabili trattate per settore
  let constant = 0;
  const discriminantVars: MccDiscriminantVariable[] = [];

  if (sector === 'INDUSTRIA') {
    // Tabella 6 & 19
    constant = -4.584023;

    const v1_star = applyCapFloorA(v1_raw, v1_den === 0, 1.4, 0.4, 1.0);
    const v2_star = applyCapFloorA(v2_raw, v2_den === 0, 1.0, -1.0, 0.1);
    const v3_star = applyCapFloorA(v3_raw, v3_den === 0, 0.06, 0.01, 0.06);
    const v4_star = applyCapFloorA(v4_raw, v4_den === 0, 0.3, 0.01, 0.2);
    const v5_star = applyCapFloorA(v5_raw, v5_den === 0, 11.0, 1.4, 11.0);
    const v7_star = applyCapFloorA(v7_raw, v7_den === 0, 0.64, 0.0, 0.1);
    const v6_pre = v6_raw - 0.1;
    const v6_star = applyCapFloorA(v6_pre, v6_den === 0, 0.6, -0.4, 0.2);

    const D1 = MOL < 0 ? v2_star : 0;
    const D3 = v6_star < 0 ? v6_star : 0;
    const D5 = v1_star * D4;
    const D6 = v3_star * D4;
    const D7 = v4_star * D4;

    discriminantVars.push(
      { code: 'V1*', name: 'Debiti a breve / Fatturato', rawNumerator: v1_num, rawDenominator: v1_den, rawValue: v1_raw, treatedValue: v1_star, cap: 1.4, floor: 0.4, weight: 1.709764, contribution: v1_star * 1.709764 },
      { code: 'V2*', name: 'Oneri Finanziari / MOL', rawNumerator: v2_num, rawDenominator: v2_den, rawValue: v2_raw, treatedValue: v2_star, cap: 1.0, floor: -1.0, weight: 1.006155, contribution: v2_star * 1.006155 },
      { code: 'D1', name: 'Oneri Finanziari / MOL (MOL < 0)', rawNumerator: 0, rawDenominator: 0, rawValue: D1, treatedValue: D1, weight: -1.380648, contribution: D1 * -1.380648 },
      { code: 'D2', name: 'MOL Negativo (dummy)', rawNumerator: 0, rawDenominator: 0, rawValue: D2, treatedValue: D2, weight: 0.502537, contribution: D2 * 0.502537 },
      { code: 'V3*', name: 'Costo dei mezzi di terzi', rawNumerator: v3_num, rawDenominator: v3_den, rawValue: v3_raw, treatedValue: v3_star, cap: 0.06, floor: 0.01, weight: 21.7339, contribution: v3_star * 21.7339 },
      { code: 'V4*', name: 'Liquidità / Fatturato', rawNumerator: v4_num, rawDenominator: v4_den, rawValue: v4_raw, treatedValue: v4_star, cap: 0.3, floor: 0.01, weight: -3.257383, contribution: v4_star * -3.257383 },
      { code: 'V5*', name: 'Rotazione magazzino', rawNumerator: v5_num, rawDenominator: v5_den, rawValue: v5_raw, treatedValue: v5_star, cap: 11.0, floor: 1.4, weight: -0.035931, contribution: v5_star * -0.035931 },
      { code: 'V7*', name: 'Indice autonomia finanziaria', rawNumerator: v7_num, rawDenominator: v7_den, rawValue: v7_raw, treatedValue: v7_star, cap: 0.64, floor: 0.0, weight: -1.842869, contribution: v7_star * -1.842869 },
      { code: 'V6*', name: 'Variazione % Fatturato (pre-0.10)', rawNumerator: v6_num, rawDenominator: v6_den, rawValue: v6_raw, treatedValue: v6_star, preTreatment: 'V6 - 0.10', cap: 0.6, floor: -0.4, weight: 0.874921, contribution: v6_star * 0.874921 },
      { code: 'D3', name: 'Variazione % Fatturato negativa', rawNumerator: 0, rawDenominator: 0, rawValue: D3, treatedValue: D3, weight: -1.318575, contribution: D3 * -1.318575 },
      { code: 'D4', name: 'Fascia Fatturato <= 500k', rawNumerator: 0, rawDenominator: 0, rawValue: D4, treatedValue: D4, weight: 0.925375, contribution: D4 * 0.925375 },
      { code: 'D5', name: 'Debiti breve/Fatturato x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D5, treatedValue: D5, weight: -0.672704, contribution: D5 * -0.672704 },
      { code: 'D6', name: 'Costo mezzi terzi x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D6, treatedValue: D6, weight: -11.51058, contribution: D6 * -11.51058 },
      { code: 'D7', name: 'Liquidità/Fatturato x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D7, treatedValue: D7, weight: 1.934049, contribution: D7 * 1.934049 }
    );
  } else if (sector === 'EDILIZIA') {
    // Tabella 7 & 20
    constant = -4.258458;

    const v2_star = applyCapFloorA(v2_raw, v2_den === 0, 1.0, -1.0, 1.0);
    const v3_star = applyCapFloorA(v3_raw, v3_den === 0, 0.03, 0.0, 0.01);
    const v7_star = applyCapFloorA(v7_raw, v7_den === 0, 2.0, 0.0, 0.03);
    const v9_star = applyCapFloorA(v9_raw, v9_den === 0, 1.0, 0.0, 1.0);
    const v10_star = applyCapFloorA(v10_raw, v10_den === 0, 1.0, 0.0, 0.8);
    const v11_star = applyCapFloorA(v11_raw, v11_den === 0, 0.07, 0.0, 0.05);
    const v12_star = applyCapFloorA(v12_raw, v12_den === 0, 8.0, 0.0, 3.0);
    const v13_pre = v13_raw - 0.1;
    const v13_star = applyCapFloorA(v13_pre, v13_den === 0, 1.6, -0.6, 0.2);

    const D1 = MOL < 0 ? v2_star : 0;
    const D8 = v13_star < 0 ? v13_star : 0;
    const D9 = v9_star * D4;

    discriminantVars.push(
      { code: 'V2*', name: 'Oneri Finanziari / MOL', rawNumerator: v2_num, rawDenominator: v2_den, rawValue: v2_raw, treatedValue: v2_star, cap: 1.0, floor: -1.0, weight: 0.37765, contribution: v2_star * 0.37765 },
      { code: 'D1', name: 'Oneri Finanziari / MOL (MOL < 0)', rawNumerator: 0, rawDenominator: 0, rawValue: D1, treatedValue: D1, weight: -0.779867, contribution: D1 * -0.779867 },
      { code: 'V3*', name: 'Costo dei mezzi di terzi', rawNumerator: v3_num, rawDenominator: v3_den, rawValue: v3_raw, treatedValue: v3_star, cap: 0.03, floor: 0.0, weight: 34.64145, contribution: v3_star * 34.64145 },
      { code: 'V7*', name: 'Indice autonomia finanziaria', rawNumerator: v7_num, rawDenominator: v7_den, rawValue: v7_raw, treatedValue: v7_star, cap: 2.0, floor: 0.0, weight: -1.882866, contribution: v7_star * -1.882866 },
      { code: 'V9*', name: 'Totale debiti / VDP', rawNumerator: v9_num, rawDenominator: v9_den, rawValue: v9_raw, treatedValue: v9_star, cap: 1.0, floor: 0.0, weight: 1.314629, contribution: v9_star * 1.314629 },
      { code: 'V10*', name: 'Incidenza Passivo Corrente', rawNumerator: v10_num, rawDenominator: v10_den, rawValue: v10_raw, treatedValue: v10_star, cap: 1.0, floor: 0.0, weight: 0.448655, contribution: v10_star * 0.448655 },
      { code: 'V11*', name: 'Risultato Netto / VDP', rawNumerator: v11_num, rawDenominator: v11_den, rawValue: v11_raw, treatedValue: v11_star, cap: 0.07, floor: 0.0, weight: -5.638927, contribution: v11_star * -5.638927 },
      { code: 'V12*', name: 'Copertura immobilizzazioni PN', rawNumerator: v12_num, rawDenominator: v12_den, rawValue: v12_raw, treatedValue: v12_star, cap: 8.0, floor: 0.0, weight: -0.05176, contribution: v12_star * -0.05176 },
      { code: 'V13*', name: 'Variazione % VDP (pre-0.10)', rawNumerator: v13_num, rawDenominator: v13_den, rawValue: v13_raw, treatedValue: v13_star, preTreatment: 'V13 - 0.10', cap: 1.6, floor: -0.6, weight: 0.329288, contribution: v13_star * 0.329288 },
      { code: 'D8', name: 'Variazione % VDP negativa', rawNumerator: 0, rawDenominator: 0, rawValue: D8, treatedValue: D8, weight: -0.998434, contribution: D8 * -0.998434 },
      { code: 'D4', name: 'Fascia Fatturato <= 500k', rawNumerator: 0, rawDenominator: 0, rawValue: D4, treatedValue: D4, weight: 0.48568, contribution: D4 * 0.48568 },
      { code: 'D9', name: 'Totale debiti/VDP x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D9, treatedValue: D9, weight: -0.655727, contribution: D9 * -0.655727 }
    );
  } else if (sector === 'COMMERCIO') {
    // Tabella 8 & 21
    constant = -1.88977;

    const v14_star = applyCapFloorA(v14_raw, v14_den === 0, 0.3, 0.0, 0.2);
    const v7_star = applyCapFloorA(v7_raw, v7_den === 0, 1.6, 0.0, 0.04);
    const v2_star = applyCapFloorA(v2_raw, v2_den === 0, 1.0, -1.0, 1.0);
    const v3_star = applyCapFloorA(v3_raw, v3_den === 0, 0.08, 0.0, 0.06);
    const v4_star = applyCapFloorA(v4_raw, v4_den === 0, 0.1, 0.01, 0.02);
    const v15_star = applyCapFloorA(v15_raw, v15_den === 0, 2.0, 0.0, 2.0);
    const v16_star = applyCapFloorA(v16_raw, v16_den === 0, 1.7, 0.5, 0.9);
    const v6_pre = v6_raw - 0.06;
    const v6_star = applyCapFloorA(v6_pre, v6_den === 0, 0.54, -0.36, 0.24);

    const D1 = MOL < 0 ? v2_star : 0;
    const D3 = v6_star < 0 ? v6_star : 0;
    const D10 = v7_star * D4;
    const D11 = v16_star * D4;
    const D6 = v3_star * D4;

    discriminantVars.push(
      { code: 'V14*', name: 'MOL / (Oneri fin. + Tot. debiti)', rawNumerator: v14_num, rawDenominator: v14_den, rawValue: v14_raw, treatedValue: v14_star, cap: 0.3, floor: 0.0, weight: -1.68061, contribution: v14_star * -1.68061 },
      { code: 'V7*', name: 'Indice autonomia finanziaria', rawNumerator: v7_num, rawDenominator: v7_den, rawValue: v7_raw, treatedValue: v7_star, cap: 1.6, floor: 0.0, weight: -2.86327, contribution: v7_star * -2.86327 },
      { code: 'V2*', name: 'Oneri Finanziari / MOL', rawNumerator: v2_num, rawDenominator: v2_den, rawValue: v2_raw, treatedValue: v2_star, cap: 1.0, floor: -1.0, weight: 0.73753, contribution: v2_star * 0.73753 },
      { code: 'D1', name: 'Oneri Finanziari / MOL (MOL < 0)', rawNumerator: 0, rawDenominator: 0, rawValue: D1, treatedValue: D1, weight: -1.3164, contribution: D1 * -1.3164 },
      { code: 'V3*', name: 'Costo dei mezzi di terzi', rawNumerator: v3_num, rawDenominator: v3_den, rawValue: v3_raw, treatedValue: v3_star, cap: 0.08, floor: 0.0, weight: 16.97147, contribution: v3_star * 16.97147 },
      { code: 'V4*', name: 'Liquidità / Fatturato', rawNumerator: v4_num, rawDenominator: v4_den, rawValue: v4_raw, treatedValue: v4_star, cap: 0.1, floor: 0.01, weight: -3.97341, contribution: v4_star * -3.97341 },
      { code: 'V15*', name: 'Quick Ratio (liquidità primaria)', rawNumerator: v15_num, rawDenominator: v15_den, rawValue: v15_raw, treatedValue: v15_star, cap: 2.0, floor: 0.0, weight: -0.33307, contribution: v15_star * -0.33307 },
      { code: 'V16*', name: 'Turnover (Fatturato / Attivo netto)', rawNumerator: v16_num, rawDenominator: v16_den, rawValue: v16_raw, treatedValue: v16_star, cap: 1.7, floor: 0.5, weight: -0.85672, contribution: v16_star * -0.85672 },
      { code: 'V6*', name: 'Variazione % Fatturato (pre-0.06)', rawNumerator: v6_num, rawDenominator: v6_den, rawValue: v6_raw, treatedValue: v6_star, preTreatment: 'V6 - 0.06', cap: 0.54, floor: -0.36, weight: 1.446892, contribution: v6_star * 1.446892 },
      { code: 'D3', name: 'Variazione % Fatturato negativa', rawNumerator: 0, rawDenominator: 0, rawValue: D3, treatedValue: D3, weight: -2.98436, contribution: D3 * -2.98436 },
      { code: 'D10', name: 'Indice autonomia x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D10, treatedValue: D10, weight: 1.368938, contribution: D10 * 1.368938 },
      { code: 'D11', name: 'Turnover x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D11, treatedValue: D11, weight: 0.207691, contribution: D11 * 0.207691 },
      { code: 'D6', name: 'Costo mezzi terzi x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D6, treatedValue: D6, weight: -8.28285, contribution: D6 * -8.28285 }
    );
  } else if (sector === 'IMMOBILIARE') {
    // Tabella 9 & 22
    constant = -2.569235;

    const v7_star = applyCapFloorA(v7_raw, v7_den === 0, 1.0, 0.0, 0.1);
    const v3_star = applyCapFloorA(v3_raw, v3_den === 0, 0.06, 0.0, 0.01);
    const v2_star = applyCapFloorA(v2_raw, v2_den === 0, 1.0, -0.8, 0.8);
    const v21_star = applyCapFloorA(v21_raw, v21_den === 0, 10.0, 0.3, 1.5);

    const D1 = MOL < 0 ? v2_star : 0;
    const D10 = v7_star * D4;

    discriminantVars.push(
      { code: 'V7*', name: 'Indice autonomia finanziaria', rawNumerator: v7_num, rawDenominator: v7_den, rawValue: v7_raw, treatedValue: v7_star, cap: 1.0, floor: 0.0, weight: -2.721187, contribution: v7_star * -2.721187 },
      { code: 'V3*', name: 'Costo dei mezzi di terzi', rawNumerator: v3_num, rawDenominator: v3_den, rawValue: v3_raw, treatedValue: v3_star, cap: 0.06, floor: 0.0, weight: 14.0119, contribution: v3_star * 14.0119 },
      { code: 'V2*', name: 'Oneri Finanziari / MOL', rawNumerator: v2_num, rawDenominator: v2_den, rawValue: v2_raw, treatedValue: v2_star, cap: 1.0, floor: -0.8, weight: 0.8130648, contribution: v2_star * 0.8130648 },
      { code: 'D1', name: 'Oneri Finanziari / MOL (MOL < 0)', rawNumerator: 0, rawDenominator: 0, rawValue: D1, treatedValue: D1, weight: -1.401464, contribution: D1 * -1.401464 },
      { code: 'V21*', name: 'Rotazione attivo circolante VDP', rawNumerator: v21_num, rawDenominator: v21_den, rawValue: v21_raw, treatedValue: v21_star, cap: 10.0, floor: 0.3, weight: -0.1391083, contribution: v21_star * -0.1391083 },
      { code: 'D4', name: 'Fascia Fatturato <= 500k', rawNumerator: 0, rawDenominator: 0, rawValue: D4, treatedValue: D4, weight: -0.5688427, contribution: D4 * -0.5688427 },
      { code: 'D10', name: 'Indice autonomia x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D10, treatedValue: D10, weight: 1.765224, contribution: D10 * 1.765224 }
    );
  } else {
    // SERVIZI (Tabella 10 & 23)
    constant = -4.689249;

    const v1_star = applyCapFloorA(v1_raw, v1_den === 0, 2.5, 0.2, 2.0);
    const v2_star = applyCapFloorA(v2_raw, v2_den === 0, 1.0, -1.0, 0.4);
    // V2A* = 1 if V2* < 0 & D2 = 1 else V2A* = V2* (Pag. 17)
    const v2A_star = (v2_star < 0 && D2 === 1) ? 1.0 : v2_star;

    const v18_star = applyCapFloorA(v18_raw, v18_den === 0, 0.04, 0.0, 0.04);
    const v19_star = applyCapFloorA(v19_raw, v19_den === 0, 20.0, -2.0, 10.0);
    const v4_star = applyCapFloorA(v4_raw, v4_den === 0, 0.16, 0.01, 0.02);
    const v6_pre = v6_raw - 0.06;
    const v6_star = applyCapFloorA(v6_pre, v6_den === 0, 0.84, -0.36, 0.14);
    const v10_star = applyCapFloorA(v10_raw, v10_den === 0, 1.0, 0.0, 0.8);

    const D3 = v6_star < 0 ? v6_star : 0;
    const D5 = v1_star * D4;
    const D7 = v4_star * D4;

    discriminantVars.push(
      { code: 'V1*', name: 'Debiti a breve / Fatturato', rawNumerator: v1_num, rawDenominator: v1_den, rawValue: v1_raw, treatedValue: v1_star, cap: 2.5, floor: 0.2, weight: 0.427293, contribution: v1_star * 0.427293 },
      { code: 'V2A*', name: 'Oneri Finanziari / MOL (aggiustata)', rawNumerator: v2_num, rawDenominator: v2_den, rawValue: v2_raw, treatedValue: v2A_star, weight: 0.400514, contribution: v2A_star * 0.400514 },
      { code: 'V18*', name: 'Oneri finanziari / Valore produzione', rawNumerator: v18_num, rawDenominator: v18_den, rawValue: v18_raw, treatedValue: v18_star, cap: 0.04, floor: 0.0, weight: 29.88155, contribution: v18_star * 29.88155 },
      { code: 'V19*', name: 'Incidenza debito / PN', rawNumerator: v19_num, rawDenominator: v19_den, rawValue: v19_raw, treatedValue: v19_star, cap: 20.0, floor: -2.0, weight: 0.031407, contribution: v19_star * 0.031407 },
      { code: 'D12', name: 'Patrimonio Netto negativo (dummy)', rawNumerator: 0, rawDenominator: 0, rawValue: D12, treatedValue: D12, weight: 0.542214, contribution: D12 * 0.542214 },
      { code: 'V4*', name: 'Liquidità / Fatturato', rawNumerator: v4_num, rawDenominator: v4_den, rawValue: v4_raw, treatedValue: v4_star, cap: 0.16, floor: 0.01, weight: -7.428313, contribution: v4_star * -7.428313 },
      { code: 'V6*', name: 'Variazione % Fatturato (pre-0.06)', rawNumerator: v6_num, rawDenominator: v6_den, rawValue: v6_raw, treatedValue: v6_star, preTreatment: 'V6 - 0.06', cap: 0.84, floor: -0.36, weight: 0.668981, contribution: v6_star * 0.668981 },
      { code: 'D3', name: 'Variazione % Fatturato negativa', rawNumerator: 0, rawDenominator: 0, rawValue: D3, treatedValue: D3, weight: -1.558519, contribution: D3 * -1.558519 },
      { code: 'V10*', name: 'Incidenza Passivo Corrente', rawNumerator: v10_num, rawDenominator: v10_den, rawValue: v10_raw, treatedValue: v10_star, cap: 1.0, floor: 0.0, weight: 0.82794, contribution: v10_star * 0.82794 },
      { code: 'D5', name: 'Debiti breve/Fatturato x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D5, treatedValue: D5, weight: -0.245774, contribution: D5 * -0.245774 },
      { code: 'D7', name: 'Liquidità/Fatturato x Fascia', rawNumerator: 0, rawDenominator: 0, rawValue: D7, treatedValue: D7, weight: 5.362561, contribution: D7 * 5.362561 }
    );
  }

  // Calcolo score economico finanziario xb (Pag. 22)
  const sumVariables = discriminantVars.reduce((acc, v) => acc + v.contribution, 0);
  const economicScoreXb = constant + sumVariables;
  const economicClass = mapScoreToFinancialClass(economicScoreXb);

  // Calcolo Modulo Andamentale (se attivato da input)
  let andamentaleScoreXb: number | undefined = undefined;
  let andamentaleClass: 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7' | 'A8' | 'A9' | 'A10' | 'A11' | 'UN' = 'UN';

  // Se è presente input Centrale Rischi o Credit Bureau
  if (input.crInput?.isActivated) {
    const cr = input.crInput;
    if (cr.hasSofferenze) {
      // Presenza di segnalazioni a sofferenza nei mesi analizzati: peggiore classe andamentale A11
      andamentaleScoreXb = 999;
      andamentaleClass = 'A11';
    } else if (isMccCrComplete(cr)) {
      // CR57 = Somma accordato cassa t-1..t-6
      const cr57 = (cr.totaleCassaAccordato || []).reduce((a, b) => a + (b || 0), 0);
      // CR58 = Somma utilizzato cassa
      const cr58 = (cr.totaleCassaUtilizzato || []).reduce((a, b) => a + (b || 0), 0);
      // CR59 = Somma accordato scadenza
      const cr59 = (cr.rischiScadenzaAccordato || []).reduce((a, b) => a + (b || 0), 0);
      // CR60 = Somma utilizzato scadenza
      const cr60 = (cr.rischiScadenzaUtilizzato || []).reduce((a, b) => a + (b || 0), 0);

      const c1_raw = cr57 > 0 ? (cr58 - cr60) / (cr57 - cr59) : 0;
      const c1_star = Math.min(1.2, Math.max(0, c1_raw));
      const dc1 = c1_star; // DM_uti_acc_autrev
      const c2 = (cr.totaleCassaUtilizzato || []).filter((u, i) => (u || 0) > (cr.totaleCassaAccordato?.[i] || 0)).length;
      const c3 = (cr.rischiScadenzaUtilizzato || []).filter((u, i) => (u || 0) > (cr.rischiScadenzaAccordato?.[i] || 0)).length;
      const dc3 = c3 > 0 ? 1 : 0;

      // Score SDC CR (Tabella 49 - Pag. 47)
      const xb_cr_sdc = -4.984468 + (c1_star * 3.179026) + (dc1 * -1.066972) + (dc3 * 0.720867) + (c2 * 0.0326226);
      // Aggiustamento: + ln( (0.0518888/(1-0.0518888)) * ((1-0.0502134)/0.0502134) )
      const adj = Math.log((0.0518888 / (1 - 0.0518888)) * ((1 - 0.0502134) / 0.0502134));
      andamentaleScoreXb = xb_cr_sdc + adj;
      andamentaleClass = mapScoreToAndamentaleClass(andamentaleScoreXb);
    } else {
      andamentaleClass = 'UN';
    }
  }

  // Integrazione a Matrice (Figura 1 - Pag. 52)
  const andClassKey = andamentaleClass !== 'UN' ? andamentaleClass : 'UN';
  const rawIntegratedClass = SDC_INTEGRATION_MATRIX[economicClass]?.[andClassKey] ?? 6;

  // Pregiudizievoli Notching Down (Pagg. 53-55)
  // Presenza di ipoteche giudiziali, pignoramenti, domande giudiziali -> +2 classi peggiorative (max 12)
  let prejudicialNotchingDown = 0;
  if (input.hasMortgageOrJudicialEvents) {
    prejudicialNotchingDown = 2;
  }

  const finalClassNum = Math.min(12, rawIntegratedClass + prejudicialNotchingDown);
  const scaleInfo = MCC_FINAL_SCALE_DATA[finalClassNum] || { fascia: 3, pd: 0.0161 };

  // Compatibilità e Raccordo con SIMEST (Scoring MCC 1..9 per ammissibilità e garanzia richiesta)
  const simestEligible = finalClassNum <= 9;
  let simestGuaranteeRequired = '20% - 40%';
  if (scaleInfo.fascia === 1) {
    simestGuaranteeRequired = '0% (Esenzione)';
  } else if (scaleInfo.fascia === 2) {
    simestGuaranteeRequired = '10%';
  } else if (scaleInfo.fascia >= 3 && simestEligible) {
    simestGuaranteeRequired = '20% - 40%';
  } else {
    simestGuaranteeRequired = 'Non ammissibile SIMEST (> 9)';
  }

  return {
    isComplete: true,
    isEligible: true,
    isUnrated: false,
    qualityChecks: [],
    allQualityChecksPassed: true,
    sector,
    mol: MOL,
    mon: MON,
    variables: discriminantVars,
    economicScoreXb,
    economicClass,
    andamentaleScoreXb,
    andamentaleClass,
    integratedClass: rawIntegratedClass,
    prejudicialNotchingDown,
    finalClass: finalClassNum,
    finalFascia: scaleInfo.fascia,
    defaultProbability: scaleInfo.pd,
    simestRatingValue: finalClassNum,
    simestGuaranteeRequired,
    simestEligible,
  };
}
