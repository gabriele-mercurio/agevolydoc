import React from 'react';
import { DeMinimisCalculationResult } from '../../types';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { AlertTriangle, CheckCircle2, AlertCircle, Info, Calendar, Download, Loader2 } from 'lucide-react';

interface PlafondGaugeProps {
  calculation: DeMinimisCalculationResult;
  onCreateReportPdf?: () => void;
  isCreatingPdf?: boolean;
}

export const PlafondGauge: React.FC<PlafondGaugeProps> = ({ 
  calculation,
  onCreateReportPdf,
  isCreatingPdf = false,
}) => {
  const {
    totalCeiling,
    totalEslUsed,
    remainingCapacity,
    usagePercentage,
    isOverLimit,
    overLimitAmount,
    trienniumStartDate,
    trienniumEndDate,
    regulation,
    aidsInTriennium,
  } = calculation;

  let statusColor = 'text-[#3C6E47] bg-[#ECF4EE] border-[#88B792]';
  let progressColor = 'bg-[#3C6E47]';
  let statusText = 'Plafond Ampiamente Disponibile';
  let StatusIcon = CheckCircle2;

  if (isOverLimit) {
    statusColor = 'text-rose-700 bg-rose-50 border-rose-200';
    progressColor = 'bg-rose-600';
    statusText = 'SUPERATO MASSIMALE DE MINIMIS';
    StatusIcon = AlertCircle;
  } else if (usagePercentage >= 85) {
    statusColor = 'text-amber-700 bg-amber-50 border-amber-200';
    progressColor = 'bg-amber-500';
    statusText = 'Attenzione: Capienza in Esaurimento (>85%)';
    StatusIcon = AlertTriangle;
  } else if (usagePercentage >= 60) {
    statusColor = 'text-[#1F3A5F] bg-[#1F3A5F]/10 border-[#1F3A5F]/25';
    progressColor = 'bg-[#1F3A5F]';
    statusText = 'Capienza Moderata';
    StatusIcon = Info;
  }

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-4 transition-all">
      {/* Top Banner Status */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pb-3 border-b border-[#F0F2EF]">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Regime Applicato
          </span>
          <h2 className="text-sm sm:text-base font-serif font-bold text-[#12202F] flex items-center gap-1.5">
            {regulation.name}
          </h2>
        </div>
        {onCreateReportPdf ? (
          <button
            id="create-pdf-report-btn"
            type="button"
            onClick={onCreateReportPdf}
            disabled={isCreatingPdf}
            title="Genera ed esporta il Report PDF completo con tutti i dati dell'analisi RNA e De Minimis"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white shadow-2xs transition disabled:opacity-60 cursor-pointer shrink-0"
          >
            {isCreatingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Creazione PDF...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Crea Report PDF</span>
              </>
            )}
          </button>
        ) : (
          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${statusColor}`}>
            <StatusIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{statusText}</span>
          </div>
        )}
      </div>

      {/* Main Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-3.5">
        {/* Card 1: Massimale Complessivo */}
        <div className="p-3 rounded-lg bg-[#F0F2EF]/40 border border-[#D6DCD4]">
          <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-0.5">Massimale Concedibile</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-[#12202F] tracking-tight">
            {formatEuro(totalCeiling)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Periodo: {regulation.periodType === 'rolling_3_years' ? 'Triennio mobile continuo' : '3 esercizi fiscali'}
          </div>
        </div>

        {/* Card 2: ESL Utilizzato nel Triennio */}
        <div className="p-3 rounded-lg bg-[#1F3A5F]/5 border border-[#1F3A5F]/20">
          <div className="text-[11px] font-bold text-[#1F3A5F] uppercase tracking-wider mb-0.5">ESL Utilizzato (Aiuti Ricevuti)</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-[#12202F] tracking-tight">
            {formatEuro(totalEslUsed)}
          </div>
          <div className="text-[10px] text-[#1F3A5F] mt-0.5 flex items-center justify-between">
            <span>{aidsInTriennium.length} agevolazioni nel triennio</span>
            <span className="font-bold font-mono">{usagePercentage.toFixed(1)}%</span>
          </div>
        </div>

        {/* Card 3: Capienza Residua Disponibile */}
        <div className={`p-3 rounded-lg border ${
          isOverLimit 
            ? 'bg-rose-50/70 border-rose-200 text-rose-950' 
            : 'bg-[#ECF4EE] border-[#88B792] text-[#3C6E47]'
        }`}>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-0.5">
            {isOverLimit ? 'Supero Plafond (Eccedenza)' : 'Capienza Residua Spettante'}
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-[#12202F]">
            {isOverLimit ? formatEuro(overLimitAmount) : formatEuro(remainingCapacity)}
          </div>
          <div className="text-[10px] mt-0.5 font-medium">
            {isOverLimit 
              ? 'Eventuali nuove domande verrebbero respinte' 
              : `Disponibile per nuove domande (es. SIMEST)`}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1 mb-3">
        <div className="flex justify-between text-xs font-semibold text-slate-700">
          <span className="text-[11px] text-slate-500">Avanzamento Utilizzo Plafond</span>
          <span className="font-mono text-xs text-[#12202F]">
            {formatEuro(totalEslUsed)} / {formatEuro(totalCeiling)} ({usagePercentage.toFixed(1)}%)
          </span>
        </div>
        <div className="w-full h-2 bg-[#D6DCD4] rounded-full overflow-hidden border border-[#D6DCD4]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${progressColor}`}
            style={{ width: `${Math.min(100, usagePercentage)}%` }}
          />
        </div>
      </div>

      {/* Triennium Window Banner */}
      <div className="bg-[#F0F2EF]/50 border border-[#D6DCD4] rounded-lg px-3 py-2 flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-slate-600 gap-1.5">
        <div className="flex items-center gap-1.5 text-[11px]">
          <Calendar className="w-3.5 h-3.5 text-[#1F3A5F] shrink-0" />
          <span>
            Finestra triennale mobile: <strong className="font-mono text-[#12202F] font-bold">{trienniumStartDate}</strong> → <strong className="font-mono text-[#12202F] font-bold">{trienniumEndDate}</strong>
          </span>
        </div>
        <span className="text-[10px] bg-white text-[#1F3A5F] border border-[#D6DCD4] px-1.5 py-0.5 rounded font-mono font-bold">
          {regulation.periodType === 'rolling_3_years' ? 'Triennio Mobile Continuo' : 'Tre Esercizi Fiscali'}
        </span>
      </div>
    </div>
  );
};
