import React, { useState } from 'react';
import { 
  MccSector, 
  MccBalanceSheetExercise, 
  MccRatingInput, 
  MccQualityCheckRule 
} from '../../types';
import { 
  AlertCircle,
  Building2, 
  Calculator, 
  Calendar,
  CheckCircle2,
  ChevronDown, 
  ChevronUp, 
  FileText, 
  Info,
  Lock,
  RotateCcw
} from 'lucide-react';
import { formatEuro } from '../../utils/deMinimisCalculations';
import {
  createEmptyMccRatingInput,
  getDefaultApprovedBalanceYear
} from '../../utils/mccRatingCalculations';
import { FormattedNumberInput } from '../common/FormattedNumberInput';

const BALANCE_YEAR_OPTIONS = Array.from({ length: 2035 - 2022 + 1 }, (_, i) => 2022 + i);

interface MccBalanceSheetEditorProps {
  input: MccRatingInput;
  onChangeInput: (newInput: MccRatingInput) => void;
  qualityChecks?: MccQualityCheckRule[];
  allQualityChecksPassed?: boolean;
  mol: number;
  mon: number;
  isReadOnly?: boolean;
  hasExistingRating?: boolean;
  onUnlock?: () => void;
}

export const MccBalanceSheetEditor: React.FC<MccBalanceSheetEditorProps> = ({
  input,
  onChangeInput,
  mol,
  mon,
  isReadOnly = false,
  hasExistingRating = false,
  onUnlock,
}) => {
  const [activeTab, setActiveTab] = useState<'t' | 't1'>('t');
  const [isSpOpen, setIsSpOpen] = useState(true);
  const [isCeOpen, setIsCeOpen] = useState(true);

  const defaultYear = getDefaultApprovedBalanceYear();
  const currentYearT = input.exerciseT.year || defaultYear;
  const currentYearT1 = currentYearT - 1;

  const t = input.exerciseT;
  const t1 = input.exerciseTMinus1;

  const isSectorFilled = Boolean(input.sector);
  const isFieldFilled = (v: number | undefined | null) => typeof v === 'number' && !isNaN(v);

  const getInputClass = (val: number | undefined | null, isBold = false) => {
    const isFilled = typeof val === 'number' && !isNaN(val);
    if (isReadOnly) {
      return `w-full text-xs font-mono px-3 py-2 border border-slate-300 rounded-md bg-slate-100 text-slate-700 cursor-not-allowed ${isBold ? 'font-bold' : ''}`;
    }
    if (isFilled) {
      return `w-full text-xs font-mono px-3 py-2 border border-emerald-500 bg-emerald-50/20 text-slate-900 rounded-md focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 focus:outline-hidden ${isBold ? 'font-bold text-slate-950' : 'font-medium'}`;
    }
    return `w-full text-xs font-mono px-3 py-2 border border-rose-400 bg-rose-50/30 text-slate-800 rounded-md focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500 focus:outline-hidden ${isBold ? 'font-bold' : ''}`;
  };

  const requiredFieldsT: (keyof MccBalanceSheetExercise)[] = [
    'sp01_crediti_soci',
    'sp05_totale_immobilizzazioni',
    'sp12_totale_attivo_circolante',
    'sp06_rimanenze',
    'sp07_crediti_entro_esercizio',
    'sp08_crediti_oltre_esercizio',
    'sp10_attivita_finanziarie_non_immob',
    'sp11_disponibilita_liquide',
    'sp14_totale_attivo',
    'sp15_patrimonio_netto',
    'sp21_totale_debiti',
    'sp19_debiti_entro_esercizio',
    'sp22_ratei_risconti_passivo',
    'sp23_totale_passivo',
    'ce01_ricavi_vendite',
    'ce06_totale_valore_produzione',
    'ce13_totale_ammortamenti_svalutazioni',
    'ce15_accantonamento_rischi',
    'ce18_totale_costi_produzione',
    'ce19_interessi_oneri_finanziari',
    'ce25_utile_perdita_ce',
  ];

  const requiredFieldsT1: (keyof MccBalanceSheetExercise)[] = [
    'sp14_totale_attivo',
    'ce01_ricavi_vendite',
    'ce06_totale_valore_produzione',
  ];

  const isFieldFilledOrFallbackT = (k: keyof MccBalanceSheetExercise) => {
    if (k === 'ce25_utile_perdita_ce') {
      return isFieldFilled(t.ce25_utile_perdita_ce) || isFieldFilled(t.sp16_utile_perdita_esercizio);
    }
    return isFieldFilled(t[k]);
  };

  const filledCountT = requiredFieldsT.filter((k) => isFieldFilledOrFallbackT(k)).length;
  const isCompleteT = filledCountT === requiredFieldsT.length;

  const filledCountT1 = requiredFieldsT1.filter((k) => isFieldFilled(t1[k])).length;
  const isCompleteT1 = filledCountT1 === requiredFieldsT1.length;

  const handleUpdateT = (field: keyof MccBalanceSheetExercise, val?: number) => {
    if (isReadOnly) return;
    const updatedT: MccBalanceSheetExercise = {
      ...t,
      year: currentYearT,
      [field]: val,
    };
    // Valorizza automaticamente "Totale passivo e patrimonio netto" con lo stesso valore inserito in "Totale Attivo"
    if (field === 'sp14_totale_attivo') {
      updatedT.sp23_totale_passivo = val;
    }
    // Sincronizza utile/perdita
    if (field === 'ce25_utile_perdita_ce') {
      updatedT.sp16_utile_perdita_esercizio = val;
    }
    onChangeInput({
      ...input,
      exerciseT: updatedT,
    });
  };

  const handleUpdateT1 = (field: keyof MccBalanceSheetExercise, val?: number) => {
    if (isReadOnly) return;
    const updatedT1: MccBalanceSheetExercise = {
      ...t1,
      year: currentYearT1,
      [field]: val,
    };
    if (field === 'sp14_totale_attivo') {
      updatedT1.sp23_totale_passivo = val;
    }
    onChangeInput({
      ...input,
      exerciseTMinus1: updatedT1,
    });
  };

  const handleYearChange = (newYear: number) => {
    if (isReadOnly) return;
    onChangeInput({
      ...input,
      exerciseT: {
        ...t,
        year: newYear,
      },
      exerciseTMinus1: {
        ...t1,
        year: newYear - 1,
      },
    });
  };

  const handleClearAll = () => {
    if (isReadOnly) return;
    // Azzera solo i dati di bilancio: il Settore già scelto (campo obbligatorio) resta invariato.
    onChangeInput(createEmptyMccRatingInput(input.atecoCode, input.sector, currentYearT));
  };

  const handleSectorChange = (newSector: MccSector) => {
    if (isReadOnly) return;
    onChangeInput({
      ...input,
      sector: newSector,
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
      {/* Header Configurazione Anno e Settore */}
      <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-blue-700" />
          <h3 className="font-bold text-slate-800 text-sm sm:text-base">
            Dati di Bilancio Riclassificati CEE (Modello MCC)
          </h3>
          {isReadOnly && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700 border border-slate-300">
              <Lock className="w-3 h-3 text-slate-600" />
              Sola Lettura
            </span>
          )}
        </div>

        <div className="flex items-center flex-wrap gap-3">
          {/* Selezione Anno Esercizio t */}
          <div className="flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-slate-500" />
            <label className="text-xs font-semibold text-slate-700">Ultimo Bilancio:</label>
            <select
              value={currentYearT}
              disabled={isReadOnly}
              onChange={(e) => handleYearChange(parseInt(e.target.value, 10))}
              className={`text-xs font-bold bg-white border border-slate-300 rounded-md px-2 py-1 text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-hidden ${
                isReadOnly ? 'bg-slate-100 text-slate-500 cursor-not-allowed opacity-80' : ''
              }`}
            >
              {BALANCE_YEAR_OPTIONS.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleClearAll}
            disabled={isReadOnly}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md transition-colors ${
              isReadOnly 
                ? 'opacity-40 cursor-not-allowed text-slate-400' 
                : 'hover:text-slate-900 hover:bg-slate-100 cursor-pointer'
            }`}
            title={isReadOnly ? 'Dati bloccati in sola lettura' : 'Azzera tutti i dati di bilancio inseriti'}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Azzera Dati</span>
          </button>
        </div>
      </div>



      {/* Riquadro Dati Aziendali Settore / Ateco */}
      <div className="p-4 bg-blue-50/40 border-b border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5 text-blue-600" />
            Settore Macro-Economico MCC
          </label>
          <select
            value={input.sector}
            disabled={isReadOnly}
            onChange={(e) => handleSectorChange(e.target.value as MccSector)}
            className={`w-full p-2 rounded-md text-xs font-semibold border focus:ring-2 focus:outline-hidden ${
              isReadOnly
                ? 'bg-slate-100 text-slate-600 border-slate-300 cursor-not-allowed'
                : isSectorFilled
                ? 'border-emerald-500 bg-emerald-50/20 text-slate-900 focus:border-emerald-600 focus:ring-emerald-500/30'
                : 'border-rose-400 bg-rose-50/30 text-slate-800 focus:border-rose-500 focus:ring-rose-500/30'
            }`}
          >
            <option value="" disabled>— Seleziona un settore —</option>
            <option value="INDUSTRIA">Industria / Manifatturiero</option>
            <option value="COMMERCIO">Commercio</option>
            <option value="SERVIZI">Servizi</option>
            <option value="EDILIZIA">Edilizia / Costruzioni</option>
            <option value="IMMOBILIARE">Immobiliare</option>
          </select>
        </div>

        {/* Indicatori sintetici calcolati */}
        <div className="flex items-center gap-4 bg-white p-2 rounded-lg border border-slate-200 justify-around">
          <div className="text-center">
            <span className="text-[10px] uppercase font-semibold text-slate-500 block">MOL (EBITDA)</span>
            <span className={`text-xs font-bold ${mol >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
              {formatEuro(mol)}
            </span>
          </div>
          <div className="h-6 w-px bg-slate-200"></div>
          <div className="text-center">
            <span className="text-[10px] uppercase font-semibold text-slate-500 block">MON (EBIT)</span>
            <span className={`text-xs font-bold ${mon >= 0 ? 'text-blue-700' : 'text-rose-600'}`}>
              {formatEuro(mon)}
            </span>
          </div>
        </div>
      </div>

      {/* Barra Linguette Tab Esercizi */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-5 pt-3 border-b border-slate-200 bg-slate-50/80 gap-2">
        <div className="flex items-center gap-2">
          {/* Linguetta Esercizio t */}
          <button
            type="button"
            onClick={() => setActiveTab('t')}
            className={`pb-2.5 px-3 font-semibold text-xs transition-colors relative flex items-center gap-2 cursor-pointer ${
              activeTab === 't'
                ? 'text-blue-700 border-b-2 border-blue-600 font-bold bg-white/60 rounded-t-md'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Ultimo Esercizio (t = {currentYearT})</span>
            {isCompleteT ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                Completo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                <AlertCircle className="w-3 h-3 text-rose-600" />
                Dati mancanti ({filledCountT}/{requiredFieldsT.length})
              </span>
            )}
          </button>

          {/* Linguetta Esercizio t-1 */}
          <button
            type="button"
            onClick={() => setActiveTab('t1')}
            className={`pb-2.5 px-3 font-semibold text-xs transition-colors relative flex items-center gap-2 cursor-pointer ${
              activeTab === 't1'
                ? 'text-blue-700 border-b-2 border-blue-600 font-bold bg-white/60 rounded-t-md'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Penultimo Esercizio (t-1 = {currentYearT1})</span>
            {isCompleteT1 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                Completo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                <AlertCircle className="w-3 h-3 text-rose-600" />
                Dati mancanti ({filledCountT1}/{requiredFieldsT1.length})
              </span>
            )}
          </button>
        </div>

        {/* Nota valorizzazione con 0 */}
        <div className="flex items-center gap-1.5 pb-2 sm:pb-0 text-xs text-amber-800 bg-amber-50 border border-amber-200/90 rounded-md px-3 py-1.5 shadow-2xs">
          <Info className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="font-medium">Valorizzare con 0 se il valore è nullo</span>
        </div>
      </div>

      {/* Contenuto Tab */}
      <div className="p-5">
        {activeTab === 't' && (
          <div className="space-y-6">
            {/* STATO PATRIMONIALE (t) */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setIsSpOpen(!isSpOpen)}
                className="w-full flex items-center justify-between p-3.5 bg-slate-100/80 hover:bg-slate-100 text-left font-semibold text-slate-800 text-sm cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
                  <span>Stato Patrimoniale (Esercizio {currentYearT})</span>
                </div>
                {isSpOpen ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
              </button>

              {isSpOpen && (
                <div className="p-4 bg-white space-y-5">
                  {/* Sezione ATTIVO */}
                  <div>
                    <h4 className="text-xs font-bold text-blue-900 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                      Attivo
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {/* A) Crediti verso soci */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          A) Crediti verso soci per versamenti dovuti
                        </label>
                        <FormattedNumberInput
                          value={t.sp01_crediti_soci}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp01_crediti_soci', val)}
                          placeholder="0"
                          className={getInputClass(t.sp01_crediti_soci)}
                        />
                      </div>

                      {/* B) Totale Immobilizzazioni */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          B) Totale Immobilizzazioni
                        </label>
                        <FormattedNumberInput
                          value={t.sp05_totale_immobilizzazioni}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp05_totale_immobilizzazioni', val)}
                          placeholder="0"
                          className={getInputClass(t.sp05_totale_immobilizzazioni)}
                        />
                      </div>

                      {/* C) Totale Attivo Circolante */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          C) Totale Attivo Circolante
                        </label>
                        <FormattedNumberInput
                          value={t.sp12_totale_attivo_circolante}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp12_totale_attivo_circolante', val)}
                          placeholder="0"
                          className={getInputClass(t.sp12_totale_attivo_circolante)}
                        />
                      </div>

                      {/* C.I) Rimanenze */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          C.I) Totale Rimanenze
                        </label>
                        <FormattedNumberInput
                          value={t.sp06_rimanenze}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp06_rimanenze', val)}
                          placeholder="0"
                          className={getInputClass(t.sp06_rimanenze)}
                        />
                      </div>

                      {/* C.II) Crediti entro l'esercizio */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          C.II) Crediti esigibili entro l'esercizio
                        </label>
                        <FormattedNumberInput
                          value={t.sp07_crediti_entro_esercizio}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp07_crediti_entro_esercizio', val)}
                          placeholder="0"
                          className={getInputClass(t.sp07_crediti_entro_esercizio)}
                        />
                      </div>

                      {/* C.II) Crediti oltre l'esercizio */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          C.II) Crediti esigibili oltre l'esercizio
                        </label>
                        <FormattedNumberInput
                          value={t.sp08_crediti_oltre_esercizio}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp08_crediti_oltre_esercizio', val)}
                          placeholder="0"
                          className={getInputClass(t.sp08_crediti_oltre_esercizio)}
                        />
                      </div>

                      {/* C.III) Attività finanziarie non immobilizzate */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          C.III) Attività finanziarie non immobilizzate
                        </label>
                        <FormattedNumberInput
                          value={t.sp10_attivita_finanziarie_non_immob}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp10_attivita_finanziarie_non_immob', val)}
                          placeholder="0"
                          className={getInputClass(t.sp10_attivita_finanziarie_non_immob)}
                        />
                      </div>

                      {/* C.IV) Disponibilità liquide */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          C.IV) Disponibilità liquide
                        </label>
                        <FormattedNumberInput
                          value={t.sp11_disponibilita_liquide}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp11_disponibilita_liquide', val)}
                          placeholder="0"
                          className={getInputClass(t.sp11_disponibilita_liquide)}
                        />
                      </div>

                      {/* TOTALE ATTIVO */}
                      <div className="bg-blue-50/70 p-3 rounded-lg border border-blue-200">
                        <label className="block text-xs font-bold text-blue-950 mb-1">
                          TOTALE ATTIVO
                        </label>
                        <FormattedNumberInput
                          value={t.sp14_totale_attivo}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp14_totale_attivo', val)}
                          placeholder="0"
                          className={getInputClass(t.sp14_totale_attivo, true)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Sezione PASSIVO E PATRIMONIO NETTO */}
                  <div className="pt-4 border-t border-slate-200">
                    <h4 className="text-xs font-bold text-blue-900 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                      Patrimonio Netto e Passivo
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {/* A) Patrimonio Netto */}
                      <div className="bg-emerald-50/60 p-3 rounded-lg border border-emerald-200">
                        <label className="block text-xs font-bold text-emerald-950 mb-1">
                          A) PATRIMONIO NETTO
                        </label>
                        <FormattedNumberInput
                          value={t.sp15_patrimonio_netto}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp15_patrimonio_netto', val)}
                          placeholder="0"
                          className={getInputClass(t.sp15_patrimonio_netto, true)}
                        />
                      </div>

                      {/* D) Totale Debiti */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          D) Totale Debiti verso terzi
                        </label>
                        <FormattedNumberInput
                          value={t.sp21_totale_debiti}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp21_totale_debiti', val)}
                          placeholder="0"
                          className={getInputClass(t.sp21_totale_debiti)}
                        />
                      </div>

                      {/* D) Debiti entro l'esercizio */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          D) Debiti esigibili entro l'esercizio
                        </label>
                        <FormattedNumberInput
                          value={t.sp19_debiti_entro_esercizio}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp19_debiti_entro_esercizio', val)}
                          placeholder="0"
                          className={getInputClass(t.sp19_debiti_entro_esercizio)}
                        />
                      </div>

                      {/* E) Ratei e risconti passivo */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          E) Ratei e risconti passivi
                        </label>
                        <FormattedNumberInput
                          value={t.sp22_ratei_risconti_passivo}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp22_ratei_risconti_passivo', val)}
                          placeholder="0"
                          className={getInputClass(t.sp22_ratei_risconti_passivo)}
                        />
                      </div>

                      {/* TOTALE PASSIVO E PATRIMONIO NETTO */}
                      <div className="bg-blue-50/70 p-3 rounded-lg border border-blue-200">
                        <label className="block text-xs font-bold text-blue-950 mb-1">
                          TOTALE PASSIVO E PATRIMONIO NETTO
                        </label>
                        <FormattedNumberInput
                          value={t.sp23_totale_passivo}
                          disabled={isReadOnly}
                          onChange={(val) => handleUpdateT('sp23_totale_passivo', val)}
                          placeholder="0"
                          className={getInputClass(t.sp23_totale_passivo, true)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* CONTO ECONOMICO (t) */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setIsCeOpen(!isCeOpen)}
                className="w-full flex items-center justify-between p-3.5 bg-slate-100/80 hover:bg-slate-100 text-left font-semibold text-slate-800 text-sm cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600"></span>
                  <span>Conto Economico (Esercizio {currentYearT})</span>
                </div>
                {isCeOpen ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
              </button>

              {isCeOpen && (
                <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 bg-white">
                  {/* A.1 Ricavi vendite */}
                  <div className="bg-emerald-50/60 p-3 rounded-lg border border-emerald-200">
                    <label className="block text-xs font-bold text-emerald-950 mb-1">
                      A.1) RICAVI DELLE VENDITE E PRESTAZIONI
                    </label>
                    <FormattedNumberInput
                      value={t.ce01_ricavi_vendite}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce01_ricavi_vendite', val)}
                      placeholder="0"
                      className={getInputClass(t.ce01_ricavi_vendite, true)}
                    />
                  </div>

                  {/* A) Totale Valore Produzione */}
                  <div className="bg-emerald-50/60 p-3 rounded-lg border border-emerald-200">
                    <label className="block text-xs font-bold text-emerald-950 mb-1">
                      A) TOTALE VALORE DELLA PRODUZIONE
                    </label>
                    <FormattedNumberInput
                      value={t.ce06_totale_valore_produzione}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce06_totale_valore_produzione', val)}
                      placeholder="0"
                      className={getInputClass(t.ce06_totale_valore_produzione, true)}
                    />
                  </div>

                  {/* B.10 Ammortamenti e Svalutazioni */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      B.10) Totale Ammortamenti e Svalutazioni
                    </label>
                    <FormattedNumberInput
                      value={t.ce13_totale_ammortamenti_svalutazioni}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce13_totale_ammortamenti_svalutazioni', val)}
                      placeholder="0"
                      className={getInputClass(t.ce13_totale_ammortamenti_svalutazioni)}
                    />
                  </div>

                  {/* B.12 + B.13 Accantonamenti Rischi & Altri */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      B.12 + B.13) Accantonamenti rischi e altri
                    </label>
                    <FormattedNumberInput
                      value={t.ce15_accantonamento_rischi}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce15_accantonamento_rischi', val)}
                      placeholder="0"
                      className={getInputClass(t.ce15_accantonamento_rischi)}
                    />
                  </div>

                  {/* B) Totale Costi Produzione */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      B) Totale Costi della Produzione
                    </label>
                    <FormattedNumberInput
                      value={t.ce18_totale_costi_produzione}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce18_totale_costi_produzione', val)}
                      placeholder="0"
                      className={getInputClass(t.ce18_totale_costi_produzione)}
                    />
                  </div>

                  {/* C.17 Interessi e Oneri Finanziari */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      C.17) Interessi e altri oneri finanziari
                    </label>
                    <FormattedNumberInput
                      value={t.ce19_interessi_oneri_finanziari}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce19_interessi_oneri_finanziari', val)}
                      placeholder="0"
                      className={getInputClass(t.ce19_interessi_oneri_finanziari)}
                    />
                  </div>

                  {/* 21 Utile / Perdita d'Esercizio */}
                  <div className="bg-emerald-50/60 p-3 rounded-lg border border-emerald-200">
                    <label className="block text-xs font-bold text-emerald-950 mb-1">
                      21) UTILE (PERDITA) D'ESERCIZIO
                    </label>
                    <FormattedNumberInput
                      value={t.ce25_utile_perdita_ce ?? t.sp16_utile_perdita_esercizio}
                      disabled={isReadOnly}
                      onChange={(val) => handleUpdateT('ce25_utile_perdita_ce', val)}
                      placeholder="0"
                      className={getInputClass(t.ce25_utile_perdita_ce ?? t.sp16_utile_perdita_esercizio, true)}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 't1' && (
          <div className="space-y-4">
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    TOTALE ATTIVO
                  </label>
                  <FormattedNumberInput
                    value={t1.sp14_totale_attivo}
                    disabled={isReadOnly}
                    onChange={(val) => handleUpdateT1('sp14_totale_attivo', val)}
                    placeholder="0"
                    className={getInputClass(t1.sp14_totale_attivo, true)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    A.1) Ricavi delle vendite (Fatturato)
                  </label>
                  <FormattedNumberInput
                    value={t1.ce01_ricavi_vendite}
                    disabled={isReadOnly}
                    onChange={(val) => handleUpdateT1('ce01_ricavi_vendite', val)}
                    placeholder="0"
                    className={getInputClass(t1.ce01_ricavi_vendite)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    A) Totale Valore della Produzione
                  </label>
                  <FormattedNumberInput
                    value={t1.ce06_totale_valore_produzione}
                    disabled={isReadOnly}
                    onChange={(val) => handleUpdateT1('ce06_totale_valore_produzione', val)}
                    placeholder="0"
                    className={getInputClass(t1.ce06_totale_valore_produzione)}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
