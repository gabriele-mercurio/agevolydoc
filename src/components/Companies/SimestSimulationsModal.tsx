import React, { useMemo } from 'react';
import { 
  X, 
  TrendingUp, 
  Plus, 
  Eye, 
  CheckCircle2, 
  AlertCircle, 
  AlertTriangle, 
  Calendar, 
  Building2, 
  ArrowRight,
  Sparkles,
  Layers,
  Coins,
  Percent
} from 'lucide-react';
import { 
  ManagedCompany, 
  SavedSimestAnalysis, 
  SimestVerificationInput,
  SimestMeasureId
} from '../../types';
import { SIMEST_MEASURES } from '../../data/simestMeasures';
import { calculateSimestEligibility } from '../../utils/simestCalculations';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { getSimestAnalysesList } from '../../utils/simestAnalyses';

interface SimestSimulationsModalProps {
  company: ManagedCompany | null;
  isOpen: boolean;
  onClose: () => void;
  onViewSimulation: (company: ManagedCompany, simulation: SavedSimestAnalysis) => void;
  onNewSimulation: (company: ManagedCompany) => void;
  canCreateSimestSimulation?: boolean;
}

// Helper to determine if a SIMEST simulation has all core inputs filled
export function checkIsSimestSimulationComplete(input?: SimestVerificationInput): boolean {
  if (!input) return false;
  const hasFinancials = (input.annualRevenueAvg || 0) > 0;
  const hasGeneralChecks = Boolean(
    input.ca1_legalActiveDurc && 
    input.ca2_financialStatements2Years && 
    input.ca3_catastrophePolicy
  );
  const hasAccessCondition = Boolean(
    input.ca4_export10Percent ||
    input.ca5_export3PercentEnergyAi ||
    input.ca6_supplyChainExport10Percent ||
    (input.ca_energy_international_competitiveness && (input.ca_energy_cost_increase_10 || input.ca_energy_revenue_decrease_10)) ||
    (input.ca_energy_intensive_or_efficiency && (input.ca_energy_csea_list || input.ca_energy_iso_certified || input.ca_energy_certification_valid || input.ca_energy_diagnosis_commitment)) ||
    input.ca_latam_investment_plan_30 ||
    (input.ca_latam_export_5_percent && (input.ca_latam_stable_presence || input.ca_latam_export_2_percent || input.ca_latam_import_2_percent)) ||
    input.ca_latam_supply_chain_10_percent
  );
  return Boolean(hasFinancials && hasGeneralChecks && hasAccessCondition);
}

export const SimestSimulationsModal: React.FC<SimestSimulationsModalProps> = ({
  company,
  isOpen,
  onClose,
  onViewSimulation,
  onNewSimulation,
  canCreateSimestSimulation = true,
}) => {
  if (!isOpen || !company) return null;

  // Extract or build simulations list
  const simulations: SavedSimestAnalysis[] = useMemo(() => {
    const list = getSimestAnalysesList(company);
    
    // If company has a simestInput configured but history is empty, provide a fallback item
    if (company.simestInput && list.length === 0) {
      const measure = SIMEST_MEASURES[company.simestInput.measureId] || SIMEST_MEASURES.transizione_digitale_ecologica;
      list.push({
        id: 'sim_init_' + company.id,
        date: company.lastAnalysisDate 
          ? new Date(company.lastAnalysisDate).toLocaleDateString('it-IT') 
          : new Date().toLocaleDateString('it-IT'),
        measureId: company.simestInput.measureId as SimestMeasureId,
        measureTitle: measure.title,
        requestedAmount: company.simestInput.requestedAmount,
        input: company.simestInput,
      });
    }

    return list;
  }, [company]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div 
        id="modal-simulazioni-simest"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/80 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white flex items-center justify-center shadow-xs shrink-0 mt-0.5">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  Simulazioni SIMEST
                </h3>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                  Fondo 394/81
                </span>
                <span className="text-xs font-medium text-slate-500">
                  ({simulations.length} {simulations.length === 1 ? 'simulazione' : 'simulazioni'})
                </span>
              </div>
              <p className="text-xs text-slate-600 truncate mt-0.5">
                Azienda: <strong className="text-slate-800 font-semibold">{company.companyName}</strong> 
                <span className="font-mono text-slate-500 ml-1.5 font-normal">(P.IVA/CF: {company.vatNumber})</span>
                {company.city && <span className="text-slate-400 ml-1">• {company.city}</span>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              id="btn-modal-new-simulation-top"
              type="button"
              disabled={!canCreateSimestSimulation}
              onClick={() => {
                if (!canCreateSimestSimulation) return;
                onNewSimulation(company);
                onClose();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-2xs ${
                !canCreateSimestSimulation
                  ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white cursor-pointer'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuova simulazione</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition cursor-pointer"
              title="Chiudi finestra"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body: List of Simulations */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
          {simulations.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-3 max-w-md mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-100">
                <TrendingUp className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900">
                  Nessuna simulazione SIMEST registrata
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Per <strong className="text-slate-700">{company.companyName}</strong> non è ancora stata effettuata alcuna simulazione del Fondo 394/81. Avvia una simulazione per verificare i requisiti e stimare i contributi a fondo perduto.
                </p>
              </div>
              <button
                type="button"
                disabled={!canCreateSimestSimulation}
                onClick={() => {
                  if (!canCreateSimestSimulation) return;
                  onNewSimulation(company);
                  onClose();
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold shadow-xs transition mt-2 ${
                  !canCreateSimestSimulation
                    ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Avvia Nuova Simulazione</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {simulations.map((sim, index) => {
                const measure = SIMEST_MEASURES[sim.measureId] || SIMEST_MEASURES.transizione_digitale_ecologica;
                
                // Calculate real-time eligibility result
                const calcResult = calculateSimestEligibility(measure, sim.input);
                const isComplete = checkIsSimestSimulationComplete(sim.input);
                const isEligible = sim.result?.isEligible ?? calcResult.isEligible;
                
                const grantAmount = sim.grantAmount ?? calcResult.grantAmount;
                const subsidizedLoanAmount = sim.subsidizedLoanAmount ?? calcResult.subsidizedLoanAmount;
                const totalSimestEsl = sim.totalSimestEsl ?? calcResult.totalSimestEsl;

                return (
                  <div
                    key={sim.id || `sim_${index}`}
                    className="bg-white rounded-xl border border-slate-200 hover:border-emerald-300 transition shadow-2xs hover:shadow-xs p-3.5 sm:p-4 space-y-3"
                  >
                    {/* Top Row: Date, Measure Title, Status & Eligibility Badges */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-slate-100">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            <span>{sim.date}</span>
                          </span>
                          <span className="text-slate-300">•</span>
                          <h4 className="text-xs font-bold text-slate-900 truncate">
                            {sim.measureTitle || measure.title}
                          </h4>
                        </div>
                        <p className="text-[11px] text-slate-500 line-clamp-1">
                          {measure.subtitle}
                        </p>
                      </div>

                      {/* Status Badges */}
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        {/* Status: Completa vs Da completare */}
                        {isComplete ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Completa</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            <span>Da completare</span>
                          </span>
                        )}

                        {/* Status: Ammissibile vs Non ammissibile */}
                        {isEligible ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                            <span>Ammissibile</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            <span>Non ammissibile</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle: Financial Metrics Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-0.5">
                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                        <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider block">
                          Importo Richiesto
                        </span>
                        <span className="text-xs font-bold font-mono text-slate-800 mt-0.5 block">
                          {formatEuro(sim.requestedAmount || sim.input?.requestedAmount || 0)}
                        </span>
                      </div>

                      <div className="bg-emerald-50/60 p-2.5 rounded-lg border border-emerald-100">
                        <span className="text-[10px] font-medium text-emerald-700 uppercase tracking-wider block">
                          Fondo Perduto
                        </span>
                        <span className="text-xs font-bold font-mono text-emerald-700 mt-0.5 block">
                          {formatEuro(grantAmount || 0)}
                          <span className="text-[10px] font-normal text-emerald-600 ml-1">
                            ({calcResult.grantPercentage}%)
                          </span>
                        </span>
                      </div>

                      <div className="bg-blue-50/60 p-2.5 rounded-lg border border-blue-100">
                        <span className="text-[10px] font-medium text-blue-700 uppercase tracking-wider block">
                          Finanziamento
                        </span>
                        <span className="text-xs font-bold font-mono text-blue-700 mt-0.5 block">
                          {formatEuro(subsidizedLoanAmount || 0)}
                          <span className="text-[10px] font-normal text-blue-600 ml-1">
                            ({sim.input?.subsidizedRate || 0.371}%)
                          </span>
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                        <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider block">
                          ESL SIMEST
                        </span>
                        <span className="text-xs font-bold font-mono text-indigo-700 mt-0.5 block">
                          {formatEuro(totalSimestEsl || 0)}
                        </span>
                      </div>
                    </div>

                    {/* Bottom: Warnings/Notes preview & Visualizza Button */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                      <div className="text-[11px] text-slate-500 line-clamp-1">
                        {!isEligible && calcResult.blockers && calcResult.blockers.length > 0 ? (
                          <span className="text-rose-600 font-medium">
                            Attenzione: {calcResult.blockers[0]}
                          </span>
                        ) : isComplete ? (
                          <span className="text-slate-500">
                            Dimensione: {sim.input?.companyType || 'PMI'}{sim.input?.isInnovativeStartup ? ' (Innovativa)' : ''} • Fatturato: {formatEuro(sim.input?.annualRevenueAvg || 0)} • Scoring MCC: {sim.input?.mccRatingClass ? `Classe ${sim.input.mccRatingClass}` : 'Non disp.'}
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            Alcuni parametri generali o di fatturato richiedono compilazione.
                          </span>
                        )}
                      </div>

                      <button
                        id={`btn-view-simest-sim-${sim.id || index}`}
                        type="button"
                        onClick={() => {
                          onViewSimulation(company, sim);
                          onClose();
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white transition shadow-2xs shrink-0 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Visualizza</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-3.5 sm:p-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between gap-2">
          <div className="text-xs text-slate-500">
            {simulations.length > 0 && (
              <span>
                Totale: <strong>{simulations.length}</strong> {simulations.length === 1 ? 'simulazione' : 'simulazioni'} salvate per questa azienda.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/60 border border-slate-200 transition cursor-pointer"
            >
              Chiudi
            </button>

            <button
              id="btn-modal-new-simulation-bottom"
              type="button"
              onClick={() => {
                onNewSimulation(company);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white transition shadow-2xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuova simulazione</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
