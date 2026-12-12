import React, { useState } from 'react';
import { 
  SimestMeasure, 
  SimestVerificationInput, 
  SimestVerificationResult,
  SimestScenarioResult,
  SimestOptimalMccGroup,
  EnterpriseEntity,
  PdfBrandingData
} from '../../types';
import { calculateOptimalScenariosForMccGroups } from '../../utils/simestOptimalScenarios';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { generateSimestOptimalScenariosPdf } from '../../utils/simestScenariosPdfGenerator';
import { 
  Sparkles, 
  TrendingUp, 
  ArrowRight, 
  Table, 
  Info,
  ShieldCheck,
  CheckCircle2,
  Layers,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  FileDown,
  Loader2,
  Ban
} from 'lucide-react';

interface OptimalScenariosFrameProps {
  measure: SimestMeasure;
  input: SimestVerificationInput;
  result: SimestVerificationResult;
  currentEntity?: EnterpriseEntity;
  officialReferenceRate?: number;
  onApplyScenario?: (
    scenario: SimestScenarioResult, 
    ratePercent: number, 
    tierPercentage?: 10 | 50 | 80,
    mccCategory?: SimestOptimalMccGroup['mccCategory']
  ) => void;
  pdfBranding?: PdfBrandingData;
}

export const OptimalScenariosFrame: React.FC<OptimalScenariosFrameProps> = ({
  measure,
  input,
  result,
  currentEntity,
  officialReferenceRate = 3.71,
  onApplyScenario,
  pdfBranding,
}) => {
  const [activeMccCategory, setActiveMccCategory] = useState<SimestOptimalMccGroup['mccCategory']>('class_3_4_5');
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState<boolean>(true);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);

  const deMinimisAvailable = typeof input.deMinimisAvailable === 'number' && input.deMinimisAvailable >= 0
    ? input.deMinimisAvailable
    : 300000;

  const handleGeneratePdf = () => {
    try {
      setIsGeneratingPdf(true);
      generateSimestOptimalScenariosPdf({
        measure,
        input: {
          ...input,
          deMinimisAvailable,
        },
        result,
        currentEntity,
        officialReferenceRate,
        branding: pdfBranding,
      });
      setAppliedNotice('Report PDF degli scenari generato con successo.');
      setTimeout(() => setAppliedNotice(null), 4000);
    } catch (err) {
      console.error('Errore generazione PDF scenari:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Determina la categoria corrispondente allo scoring MCC selezionato (se impostato da 1 a 9)
  const selectedRatingCategory = React.useMemo<SimestOptimalMccGroup['mccCategory'] | null>(() => {
    const rating = input.mccRatingClass;
    if (!rating || rating === 0) return null;
    if (rating === 1 || rating === 2) return 'class_1_2';
    if (rating === 3 || rating === 4 || rating === 5) return 'class_3_4_5';
    if (rating >= 6 && rating <= 9) return 'class_superior';
    return null;
  }, [input.mccRatingClass]);

  // Sincronizza la categoria attiva con lo scoring selezionato. Senza scoring (non disponibile) si
  // mostra la fascia intermedia (3-4-5), quella in cui rientra la maggior parte delle aziende; le
  // altre fasce restano a un clic.
  React.useEffect(() => {
    setActiveMccCategory(selectedRatingCategory || 'class_3_4_5');
  }, [selectedRatingCategory]);

  const effectiveActiveCategory = selectedRatingCategory || activeMccCategory;

  // Tasso Base UE calcolato (3.71% - 1.00% maggiorazione sconto = 2.71%)
  const baseUeRate = Math.max(0, Math.round((officialReferenceRate - 1.00) * 100) / 100);

  const mccGroups: SimestOptimalMccGroup[] = calculateOptimalScenariosForMccGroups(
    measure,
    input,
    result,
    officialReferenceRate
  );

  // Se uno scoring MCC specifico è selezionato (1-9), mostra solo la sua fascia di rating;
  // altrimenti se "Scoring MCC non disponibile" (0) è selezionato, mostra tutte le fasce
  const visibleMccGroups = selectedRatingCategory 
    ? mccGroups.filter(g => g.mccCategory === selectedRatingCategory) 
    : mccGroups;

  const activeGroup = mccGroups.find(g => g.mccCategory === effectiveActiveCategory) || mccGroups[0];

  const handleApply = (
    scenario: SimestScenarioResult, 
    ratePercent: number, 
    groupLabel: string, 
    scenarioName: string,
    tierPercentage: 10 | 50 | 80
  ) => {
    if (onApplyScenario) {
      onApplyScenario(scenario, ratePercent, tierPercentage, activeGroup.mccCategory);
      setAppliedNotice(`Scenario "${scenarioName}" (${groupLabel} a ${tierPercentage}% del tasso di rif.) applicato alla simulazione.`);
      setTimeout(() => setAppliedNotice(null), 4000);
    }
  };

  // Visual styling presets for the 3 MCC rating frames
  const getMccStyle = (category: SimestOptimalMccGroup['mccCategory']) => {
    switch (category) {
      case 'class_1_2':
        return {
          cardBorder: 'border-[#88B792] bg-white shadow-xs',
          headerBg: 'bg-[#ECF4EE] border-b border-[#88B792]',
          badgeBg: 'bg-[#3C6E47] text-white',
          guaranteeBadge: 'bg-[#ECF4EE] text-[#3C6E47] border-[#88B792]',
          ratePill: 'bg-[#ECF4EE] text-[#3C6E47] border-[#88B792]',
          accentText: 'text-[#12202F]',
          tabActive: 'bg-[#12202F] text-white border-[#12202F] shadow-xs font-bold',
          tabInactive: 'bg-white text-slate-700 border-[#D6DCD4] hover:bg-[#F0F2EF]',
        };
      case 'class_3_4_5':
        return {
          cardBorder: 'border-[#DEBA78] bg-white shadow-xs',
          headerBg: 'bg-[#F8F3EA] border-b border-[#DEBA78]',
          badgeBg: 'bg-[#B8862E] text-white',
          guaranteeBadge: 'bg-[#F8F3EA] text-[#B8862E] border-[#DEBA78]',
          ratePill: 'bg-[#F8F3EA] text-[#B8862E] border-[#DEBA78]',
          accentText: 'text-[#12202F]',
          tabActive: 'bg-[#12202F] text-white border-[#12202F] shadow-xs font-bold',
          tabInactive: 'bg-white text-slate-700 border-[#D6DCD4] hover:bg-[#F0F2EF]',
        };
      case 'class_superior':
      default:
        return {
          cardBorder: 'border-[#D6DCD4] bg-white shadow-xs',
          headerBg: 'bg-[#F0F2EF] border-b border-[#D6DCD4]',
          badgeBg: 'bg-[#1F3A5F] text-white',
          guaranteeBadge: 'bg-[#F0F2EF] text-[#1F3A5F] border-[#D6DCD4]',
          ratePill: 'bg-[#F0F2EF] text-[#1F3A5F] border-[#D6DCD4]',
          accentText: 'text-[#12202F]',
          tabActive: 'bg-[#12202F] text-white border-[#12202F] shadow-xs font-bold',
          tabInactive: 'bg-white text-slate-700 border-[#D6DCD4] hover:bg-[#F0F2EF]',
        };
    }
  };

  const currentStyle = getMccStyle(activeGroup.mccCategory);

  return (
    <div id="simest-optimal-scenarios-frame" className="space-y-4">
      {/* Top Main Header Card */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold text-sm shadow-2xs shrink-0">
              <Table className="w-5 h-5" />
            </div>
            
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5">
              <h3 className="text-base font-serif font-bold text-[#12202F]">
                Scenari ottimali
              </h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-semibold bg-[#F0F2EF] text-[#12202F] border border-[#D6DCD4]">
                Plafond De Minimis: <strong className="ml-1 text-[#12202F] font-mono">{formatEuro(deMinimisAvailable)}</strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Pulsante creazione PDF a destra, prima della freccia di espansione */}
            <button
              type="button"
              id="btn-export-optimal-scenarios-pdf"
              onClick={handleGeneratePdf}
              disabled={isGeneratingPdf}
              className="py-1.5 px-3 rounded-lg bg-[#12202F] hover:bg-[#1F3A5F] active:bg-[#12202F] text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
              title="Crea Report PDF con dati azienda, parametri di misura e scenari ottimali"
              aria-label="Crea PDF Scenari Ottimali"
            >
              {isGeneratingPdf ? (
                <Loader2 className="w-3.5 h-3.5 text-[#B8862E] animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5 text-[#B8862E]" />
              )}
              <span>{isGeneratingPdf ? 'Generazione...' : 'Crea PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              className="p-2 rounded-lg border border-[#D6DCD4] bg-[#F0F2EF] hover:bg-[#D6DCD4] text-slate-700 hover:text-[#12202F] shadow-2xs transition cursor-pointer flex items-center justify-center"
              title={isOpen ? 'Chiudi visualizzazione scenari' : 'Apri visualizzazione scenari'}
              aria-label={isOpen ? 'Chiudi visualizzazione scenari' : 'Apri visualizzazione scenari'}
              aria-expanded={isOpen}
            >
              {isOpen ? (
                <ChevronUp className="w-5 h-5" />
              ) : (
                <ChevronDown className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {isOpen && (
          <>
            {/* Warning if revenue is missing */}
            {(!input.annualRevenueAvg || input.annualRevenueAvg <= 0) && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong>Fatturato medio biennale non inserito:</strong> per normativa SIMEST l'importo massimo finanziabile è pari al <strong>{measure.maxRevenuePercent || 35}% del fatturato medio</strong> degli ultimi due bilanci approvati (fino al tetto di {formatEuro(measure.maxAmount)}). Inserisci il fatturato per calcolare i valori reali.
                </div>
              </div>
            )}

            {/* Applied Notification */}
            {appliedNotice && (
              <div className="p-2.5 bg-[#ECF4EE] border border-[#88B792] rounded-lg text-[#3C6E47] text-xs font-bold flex items-center gap-2 animate-fadeIn">
                <CheckCircle2 className="w-4 h-4 text-[#3C6E47] shrink-0" />
                <span>{appliedNotice}</span>
              </div>
            )}

            {/* TAB CONTROL FOR MCC RATING CLASSES */}
            <div className="pt-2 border-t border-[#D6DCD4]">
              <div className={`grid gap-2 ${visibleMccGroups.length === 1 ? 'grid-cols-1 sm:w-64' : 'grid-cols-1 sm:grid-cols-3'}`}>
                {visibleMccGroups.map((group) => {
                  const isSelected = effectiveActiveCategory === group.mccCategory;

                  return (
                    <button
                      key={group.mccCategory}
                      type="button"
                      onClick={() => setActiveMccCategory(group.mccCategory)}
                      className={`py-2.5 px-4 rounded-lg font-bold text-xs sm:text-sm text-center transition-all cursor-pointer border ${
                        isSelected 
                          ? 'bg-[#12202F] text-white border-[#12202F] shadow-xs' 
                          : 'bg-white text-slate-700 border-[#D6DCD4] hover:bg-[#F0F2EF]'
                      }`}
                    >
                      {group.mccGroupName}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* SINGLE ACTIVE TABLE FRAME */}
      {isOpen && (
        <div 
          id={`simest-active-mcc-frame-${activeGroup.mccCategory}`}
          className={`rounded-xl border ${currentStyle.cardBorder} overflow-hidden`}
        >
        {/* Frame Header */}
        <div className={`p-3.5 sm:p-4 ${currentStyle.headerBg} flex items-center justify-between gap-3`}>
          <div className="flex items-center gap-2.5">
            <span className={`px-2.5 py-1 rounded-md font-bold text-xs shadow-2xs ${currentStyle.badgeBg}`}>
              {activeGroup.mccGroupName}
            </span>
            <h4 className={`text-sm sm:text-base font-serif font-bold ${currentStyle.accentText}`}>
              Scenari Ottimali — {activeGroup.mccGroupName}
            </h4>
          </div>
        </div>

        {/* Simulation Table for the Active MCC Group */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F0F2EF] text-[#12202F] font-bold border-b border-[#D6DCD4] text-[11px] uppercase tracking-wider">
                <th className="py-3 px-3 sm:px-4 font-bold border-r border-[#D6DCD4]">Obiettivo Scenario</th>
                <th className="py-3 px-3 sm:px-4 font-bold text-right border-r border-[#D6DCD4]">Importo Investimento</th>
                <th className="py-3 px-3 sm:px-4 font-bold text-right border-r border-[#D6DCD4]">Fondo Perduto</th>
                <th className="py-3 px-3 sm:px-4 font-bold text-center border-r border-[#D6DCD4]">% Fondo Perduto</th>
                <th className="py-3 px-3 sm:px-4 font-bold text-right border-r border-[#D6DCD4]">Finanziamento Agevolato</th>
                <th className="py-3 px-3 sm:px-4 font-bold text-right border-r border-[#D6DCD4]">ESL Finanziamento</th>
                <th className="py-3 px-3 sm:px-4 font-bold text-right border-r border-[#D6DCD4]">De Minimis Assorbito</th>
                {onApplyScenario && (
                  <th className="py-3 px-3 font-bold text-center">Azione</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D6DCD4] bg-white">
              {activeGroup.rateTiers.map((tier, tierIdx) => {
                const scenarios = [
                  {
                    type: 'grant' as const,
                    name: 'Massimizza Fondo Perduto',
                    data: tier.maxGrantScenario,
                    icon: <Sparkles className="w-3.5 h-3.5 text-[#B8862E] inline mr-1" />,
                    rowBg: 'hover:bg-[#F8F3EA]',
                    buttonStyle: 'bg-[#B8862E] hover:bg-[#966C22] text-white',
                  },
                  {
                    type: 'investment' as const,
                    name: 'Massimizza Investimento',
                    data: tier.maxInvestmentScenario,
                    icon: <TrendingUp className="w-3.5 h-3.5 text-[#1F3A5F] inline mr-1" />,
                    rowBg: 'hover:bg-[#F0F2EF]/60',
                    buttonStyle: 'bg-[#1F3A5F] hover:bg-[#12202F] text-white',
                  }
                ];

                return (
                  <React.Fragment key={`tier-group-${tier.tierPercentage}`}>
                    {/* Header row for the Rate Tier */}
                    <tr className="bg-[#F0F2EF]/80 border-t border-b border-[#D6DCD4]">
                      <td 
                        colSpan={onApplyScenario ? 8 : 7} 
                        className="py-2 px-3 sm:px-4 font-bold text-[#12202F]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-[#12202F] text-white font-bold text-[11px] font-mono">
                            {tier.tierPercentage}%
                          </span>
                          <span className="text-xs font-bold text-[#12202F]">
                            {tier.tierName}
                          </span>
                          <span className="text-xs font-mono text-[#3C6E47] font-bold">
                            ({tier.subsidizedRate.toLocaleString('it-IT', { minimumFractionDigits: 3 })}%)
                          </span>
                        </div>
                      </td>
                    </tr>

                    {/* Scenario rows */}
                    {scenarios.map((sc, scIdx) => {
                      const isLastRowOfTier = scIdx === scenarios.length - 1;

                      return (
                        <tr 
                          key={`${tier.tierPercentage}-${sc.type}`}
                          className={`transition-colors ${sc.rowBg} ${isLastRowOfTier && tierIdx < activeGroup.rateTiers.length - 1 ? 'border-b border-[#D6DCD4]' : ''}`}
                        >
                          {/* Col 1: Obiettivo Scenario */}
                          <td className="py-3 px-3 sm:px-4 font-semibold text-[#12202F] border-r border-[#D6DCD4] whitespace-nowrap">
                            <div className="flex items-center gap-1.5 pl-2">
                              {sc.icon}
                              <span>{sc.name}</span>
                            </div>
                          </td>

                          {sc.data.isBelowMinInvestment ? (
                            <td colSpan={6} className="py-3 px-3 sm:px-4 text-center border-r border-[#D6DCD4]">
                              <div className="inline-flex items-center gap-1.5 text-rose-700 font-semibold text-[11px]">
                                <Ban className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  Scenario non applicabile: la disponibilità del De Minimis non consente di raggiungere l'importo minimo di spesa della misura ({formatEuro(measure.minAmount || 0)})
                                </span>
                              </div>
                            </td>
                          ) : (
                            <>
                              {/* Col 2: Importo dell'investimento */}
                              <td className="py-3 px-3 sm:px-4 text-right font-mono font-bold text-[#12202F] border-r border-[#D6DCD4] whitespace-nowrap">
                                {formatEuro(sc.data.investmentAmount)}
                                {sc.data.isCappedByRevenue && sc.data.investmentAmount > 0 && (
                                  <div className="text-[9px] font-sans text-[#3C6E47] font-bold">
                                    (Massimale {measure.maxRevenuePercent || 35}%)
                                  </div>
                                )}
                              </td>

                              {/* Col 3: Importo del fondo perduto */}
                              <td className="py-3 px-3 sm:px-4 text-right font-mono font-bold text-[#B8862E] border-r border-[#D6DCD4] whitespace-nowrap">
                                {formatEuro(sc.data.grantAmount)}
                              </td>

                              {/* Col 4: Percentuale di fondo perduto */}
                              <td className="py-3 px-3 sm:px-4 text-center border-r border-[#D6DCD4] whitespace-nowrap">
                                <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-[#F8F3EA] text-[#B8862E] border border-[#DEBA78]">
                                  {sc.data.grantPercentage.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%
                                </span>
                              </td>

                              {/* Col 5: Importo del finanziamento */}
                              <td className="py-3 px-3 sm:px-4 text-right font-mono font-medium text-[#12202F] border-r border-[#D6DCD4] whitespace-nowrap">
                                {formatEuro(sc.data.loanAmount)}
                              </td>

                              {/* Col 6: ESL del finanziamento */}
                              <td className="py-3 px-3 sm:px-4 text-right font-mono font-bold text-[#1F3A5F] border-r border-[#D6DCD4] whitespace-nowrap">
                                {formatEuro(sc.data.loanEsl)}
                              </td>

                              {/* Col 7: De Minimis assorbito */}
                              <td className="py-3 px-3 sm:px-4 text-right border-r border-[#D6DCD4] whitespace-nowrap">
                                <div className="font-mono font-bold text-[#12202F]">
                                  {formatEuro(sc.data.deMinimisAbsorbed)}
                                </div>
                                <div className="text-[10px] text-slate-500 font-mono">
                                  ({sc.data.deMinimisUsagePercent.toFixed(1)}% plafond)
                                </div>
                              </td>
                            </>
                          )}

                          {/* Col 8: Azione / Applica */}
                          {onApplyScenario && (
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              {sc.data.isBelowMinInvestment ? (
                                <span className="text-[11px] text-slate-400 italic">Non disponibile</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleApply(sc.data, tier.subsidizedRate, activeGroup.mccGroupName, sc.name, tier.tierPercentage)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold shadow-2xs transition cursor-pointer ${sc.buttonStyle}`}
                                  title={`Applica lo scenario "${sc.name}" (${activeGroup.mccGroupName} a ${tier.subsidizedRate}%)`}
                                >
                                  <span>Applica</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
};
