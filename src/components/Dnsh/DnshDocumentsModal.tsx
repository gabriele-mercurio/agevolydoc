import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, X } from 'lucide-react';
import { DnshDocumentChecklistRow, DnshCespiteStatus } from '../../types';
import { countDnshOutcomes, computeObjectiveSummary } from '../../utils/dnshCalculations';
import { OUTCOME_STYLES, VerticalOutcomeList, ObjectiveSummaryList, getInvestmentStatusDisplay } from './dnshReportShared';

interface DnshDocumentsModalProps {
  investmentName: string;
  moduleLabel: string;
  status: DnshCespiteStatus;
  questionnaireComplete: boolean;
  rows: DnshDocumentChecklistRow[];
  onClose: () => void;
  onDownloadPdf: () => void;
}

type Filter = 'tutti' | 'raccolti' | 'mancanti';

/**
 * Report di sintesi di un investimento: nome, modulo, stato generale ben evidenziato, i 4
 * indicatori in verticale, lo stato dei 6 obiettivi DNSH (derivato dalle righe della checklist
 * attribuite a ciascuno) e, in coda e normalmente collassato, l'elenco dei documenti
 * raccolti/mancanti — complementare ai frame a due colonne nel questionario, pensato come
 * riferimento stampabile per il cliente o per il fascicolo di progetto.
 */
export const DnshDocumentsModal: React.FC<DnshDocumentsModalProps> = ({ investmentName, moduleLabel, status, questionnaireComplete, rows, onClose, onDownloadPdf }) => {
  const [filter, setFilter] = useState<Filter>('tutti');
  const [documentsExpanded, setDocumentsExpanded] = useState(false);

  const counts = useMemo(() => countDnshOutcomes(rows), [rows]);
  const objectiveSummary = useMemo(() => computeObjectiveSummary(rows), [rows]);

  const raccolti = rows.filter(r => r.outcome === 'conforme');
  const mancanti = rows.filter(r => r.outcome !== 'conforme');
  const showRaccolti = filter === 'tutti' || filter === 'raccolti';
  const showMancanti = filter === 'tutti' || filter === 'mancanti';

  const renderDocRow = (row: DnshDocumentChecklistRow) => {
    const { badge, label, Icon } = OUTCOME_STYLES[row.outcome];
    return (
      <div key={row.id} className={`p-2.5 rounded-lg border text-xs ${badge}`}>
        <div className="flex items-center gap-1.5 font-bold">
          <Icon className="w-3.5 h-3.5 shrink-0" />
          {label}
        </div>
        <p className="mt-1 leading-snug">{row.documento}</p>
        {row.obiettivoDnsh && <p className="mt-0.5 text-[10px] opacity-75">Obiettivo DNSH: {row.obiettivoDnsh}</p>}
        {row.soggettoEmittente && <p className="mt-0.5 text-[10px] opacity-75">Soggetto emittente: {row.soggettoEmittente}</p>}
      </div>
    );
  };

  const statusDisplay = getInvestmentStatusDisplay(status, questionnaireComplete);
  const StatusIcon = statusDisplay.Icon;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 p-4 border-b border-slate-100 shrink-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Report Investimento</p>
          <button type="button" onClick={onClose} className="shrink-0 p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer" aria-label="Chiudi">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Nome investimento, sottotitolo modulo, stato generale ben evidenziato */}
          <div>
            <h3 className="text-base font-serif font-bold text-[#12202F]">{investmentName || 'Investimento senza nome'}</h3>
            <p className="text-xs text-slate-500">{moduleLabel}</p>
            <div className={`mt-2.5 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold ${statusDisplay.badge}`}>
              <StatusIcon className="w-4 h-4" />
              {statusDisplay.label}
            </div>
          </div>

          {/* Indicatori in verticale */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Indicatori</p>
            <VerticalOutcomeList counts={counts} />
          </div>

          {/* 6 obiettivi DNSH */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Obiettivi DNSH</p>
            <ObjectiveSummaryList summary={objectiveSummary} />
          </div>

          {/* Elenco documenti, collassabile e normalmente collassato */}
          <div>
            <button
              type="button"
              onClick={() => setDocumentsExpanded(prev => !prev)}
              className="w-full flex items-center justify-between gap-2 cursor-pointer"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Elenco documenti ({rows.length})</p>
              {documentsExpanded ? <ChevronUp className="w-3.5 h-3.5 text-slate-500" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-500" />}
            </button>

            {documentsExpanded && (
              <div className="mt-2">
                <div className="flex items-center gap-1.5 mb-2.5">
                  {([
                    { key: 'tutti', label: `Tutti (${rows.length})` },
                    { key: 'raccolti', label: `Raccolti (${raccolti.length})` },
                    { key: 'mancanti', label: `Mancanti (${mancanti.length})` },
                  ] as { key: Filter; label: string }[]).map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setFilter(opt.key)}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-full border transition cursor-pointer ${
                        filter === opt.key ? 'bg-[#1F3A5F] border-[#1F3A5F] text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-3">
                  {rows.length === 0 && (
                    <p className="text-xs text-slate-500 italic">Nessun documento ancora generato — rispondi alle domande del questionario.</p>
                  )}

                  {showRaccolti && raccolti.length > 0 && (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 mb-1.5">Documenti raccolti</p>
                      <div className="flex flex-col gap-2">{raccolti.map(renderDocRow)}</div>
                    </div>
                  )}

                  {showMancanti && mancanti.length > 0 && (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">Documenti mancanti</p>
                      <div className="flex flex-col gap-2">{mancanti.map(renderDocRow)}</div>
                    </div>
                  )}

                  {((showRaccolti && !showMancanti && raccolti.length === 0) || (showMancanti && !showRaccolti && mancanti.length === 0)) && rows.length > 0 && (
                    <p className="text-xs text-slate-500 italic">Nessun documento in questo gruppo.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-slate-100 shrink-0">
          <button
            type="button"
            onClick={onDownloadPdf}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#1F3A5F] hover:bg-[#12202F] text-white text-xs font-bold rounded-lg shadow-xs transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Stampa PDF
          </button>
        </div>
      </div>
    </div>
  );
};
