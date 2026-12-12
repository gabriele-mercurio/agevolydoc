import React, { useState } from 'react';
import { DeMinimisAid, EnterpriseEntity, DeMinimisCalculationResult, PdfBrandingData } from '../../types';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { parseRnaDate, formatToItalianDate } from '../../utils/rnaFetcher';
import { generateDeMinimisPdfReport } from '../../utils/pdfReportGenerator';
import { 
  Search, 
  Filter, 
  Eye, 
  Download, 
  AlertCircle, 
  CheckCircle2,
  ShieldCheck,
  CheckSquare,
  Square,
  FileText,
  Loader2
} from 'lucide-react';

interface AidTableProps {
  aids: DeMinimisAid[];
  entities: EnterpriseEntity[];
  calculation: DeMinimisCalculationResult;
  onEditAid: (aid: DeMinimisAid) => void;
  onDeleteAid: (id: string) => void;
  onToggleSelectAid?: (id: string, isSelected: boolean) => void;
  onSelectAllDeMinimis?: (selectAll: boolean) => void;
  isReadOnly?: boolean;
  pdfBranding?: PdfBrandingData;
}

export const AidTable: React.FC<AidTableProps> = ({
  aids,
  entities,
  calculation,
  onEditAid,
  onDeleteAid,
  onToggleSelectAid,
  onSelectAllDeMinimis,
  isReadOnly = false,
  pdfBranding,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEntityFilter, setSelectedEntityFilter] = useState('ALL');
  const [windowFilter, setWindowFilter] = useState<'ALL' | 'IN_WINDOW' | 'OUT_WINDOW'>('IN_WINDOW');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'DEMINIMIS' | 'OTHER'>('DEMINIMIS');

  const entityMap = new Map<string, EnterpriseEntity>(entities.map(e => [e.id, e]));
  const mainApplicant = entities.find(e => e.isMainApplicant) || entities[0];
  const inWindowIds = new Set(calculation.aidsInTriennium.map(a => a.id));

  // Helper to safely get entity for an aid
  const getEntityForAid = (aid: DeMinimisAid): EnterpriseEntity | undefined => {
    if (aid.beneficiaryEntityId && entityMap.has(aid.beneficiaryEntityId)) {
      return entityMap.get(aid.beneficiaryEntityId);
    }
    return mainApplicant || entities[0];
  };

  // Filter aids and sort by concession date descending (most recent first)
  const filteredAids = aids
    .filter(aid => {
      // Search query
      const matchSearch =
        aid.grantor.toLowerCase().includes(searchTerm.toLowerCase()) ||
        aid.measureTitle.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (aid.corCode && aid.corCode.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (aid.rnaCode && aid.rnaCode.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (aid.notes && aid.notes.toLowerCase().includes(searchTerm.toLowerCase()));

      // Entity filter
      const resolvedEntity = getEntityForAid(aid);
      const matchEntity = 
        selectedEntityFilter === 'ALL' || 
        aid.beneficiaryEntityId === selectedEntityFilter ||
        (resolvedEntity && resolvedEntity.id === selectedEntityFilter);

      // Window filter
      const inWindow = inWindowIds.has(aid.id);
      const matchWindow =
        windowFilter === 'ALL' ||
        (windowFilter === 'IN_WINDOW' && inWindow) ||
        (windowFilter === 'OUT_WINDOW' && !inWindow);

      // Category filter
      const isDm = aid.isDeMinimis !== false;
      const matchCategory =
        categoryFilter === 'ALL' ||
        (categoryFilter === 'DEMINIMIS' && isDm) ||
        (categoryFilter === 'OTHER' && !isDm);

      return matchSearch && matchEntity && matchWindow && matchCategory;
    })
    .sort((a, b) => {
      const timeA = parseRnaDate(a.concessionDate).getTime();
      const timeB = parseRnaDate(b.concessionDate).getTime();
      return timeB - timeA;
    });

  // Calculate totals of filtered list
  const totalNominal = filteredAids.reduce((sum, a) => sum + (Number(a.nominalAmount) || 0), 0);
  const totalEsl = filteredAids.reduce((sum, a) => sum + (Number(a.eslAmount) || 0), 0);
  const totalEslInWindowSelected = filteredAids
    .filter(a => inWindowIds.has(a.id) && (a.isSelected !== false && a.isDeMinimis !== false))
    .reduce((sum, a) => sum + (Number(a.eslAmount) || 0), 0);

  // CSV Export handler
  const handleExportPdf = () => {
    generateDeMinimisPdfReport({
      deMinimisCalculation: calculation,
      entities,
      currentRegulation: calculation.regulation,
      allAids: aids,
      branding: pdfBranding,
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Selezionato Plafond',
      'Data Concessione (gg/mm/aaaa)',
      'Ente Concedente',
      'Misura / Titolo',
      'Impresa Beneficiaria',
      'P.IVA Beneficiario',
      'Regime RNA (rc)',
      'Tipo Regime',
      'Codice COR (RNA)',
      'Codice CAR/Aiuto',
      'Importo Nominale (€)',
      'Elemento di Aiuto ESL (€)',
      'Nel Triennio Mobile',
      'Note',
    ];

    const rows = filteredAids.map(aid => {
      const ent = getEntityForAid(aid);
      const inWin = inWindowIds.has(aid.id) ? 'SI' : 'NO';
      const isSel = (aid.isSelected !== false && aid.isDeMinimis !== false) ? 'SI' : 'NO';
      const regType = aid.isDeMinimis !== false ? 'De Minimis' : 'Altro Regime (Esenzione/GBER)';
      return [
        isSel,
        formatToItalianDate(aid.concessionDate),
        `"${aid.grantor.replace(/"/g, '""')}"`,
        `"${aid.measureTitle.replace(/"/g, '""')}"`,
        `"${(ent?.companyName || '').replace(/"/g, '""')}"`,
        `"${ent?.vatNumber || ''}"`,
        aid.regimeCode || '13',
        regType,
        `"${aid.corCode || ''}"`,
        `"${aid.rnaCode || ''}"`,
        aid.nominalAmount,
        aid.eslAmount,
        inWin,
        `"${(aid.notes || '').replace(/"/g, '""')}"`,
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `registro_de_minimis_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
      {/* Controls Bar */}
      <div className="p-2.5 border-b border-slate-200 bg-slate-50/80 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cerca bando, ente concedente, codice COR, RNA o note..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-2.5 py-1 rounded-md border border-slate-300 text-xs bg-white focus:ring-1.5 focus:ring-blue-600 focus:border-blue-600 outline-none"
          />
        </div>

        {/* Filters and Actions */}
        <div className="flex items-center gap-1.5 flex-wrap justify-end">
          {/* Filter by Entity */}
          <select
            value={selectedEntityFilter}
            onChange={e => setSelectedEntityFilter(e.target.value)}
            className="px-2 py-1 rounded-md border border-slate-300 text-xs bg-white focus:ring-1.5 focus:ring-blue-600 outline-none font-medium text-slate-700"
          >
            <option value="ALL">Tutte le Imprese ({entities.length})</option>
            {entities.map((ent, idx) => (
              <option key={`${ent.id || 'ent'}_${idx}`} value={ent.id}>
                {ent.companyName} ({ent.relationship})
              </option>
            ))}
          </select>

          {/* Filter by Regime / Nature */}
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value as any)}
            className="px-2 py-1 rounded-md border border-slate-300 text-xs bg-white focus:ring-1.5 focus:ring-blue-600 outline-none font-medium text-slate-700"
          >
            <option value="ALL">Tutti i Regimi</option>
            <option value="DEMINIMIS">Solo De Minimis (rc 13/23)</option>
            <option value="OTHER">Altri Aiuti (GBER / Non De Minimis)</option>
          </select>

          {/* Filter by Window */}
          <select
            value={windowFilter}
            onChange={e => setWindowFilter(e.target.value as any)}
            className="px-2 py-1 rounded-md border border-slate-300 text-xs bg-white focus:ring-1.5 focus:ring-blue-600 outline-none font-medium text-slate-700"
          >
            <option value="ALL">Tutti i periodi</option>
            <option value="IN_WINDOW">Solo nel Triennio Mobile</option>
            <option value="OUT_WINDOW">Solo antecedenti (&gt;3 anni)</option>
          </select>

          {/* Export Report PDF */}
          <button
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-300 hover:bg-emerald-50 text-xs font-semibold text-emerald-800 bg-white transition shadow-2xs"
            title="Scarica il Report PDF completo con tutti i dati dell'analisi"
          >
            <FileText className="w-3 h-3 text-emerald-600" />
            <span>Report PDF</span>
          </button>

          {/* Export CSV */}
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 bg-white transition"
            title="Esporta elenco aiuti in formato Excel CSV"
          >
            <Download className="w-3 h-3 text-slate-500" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/90 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px] tracking-wider">
            <tr>
              <th className="py-2 px-2.5 text-center w-8">
                <span title="Includi/Escludi dal calcolo del plafond">Calc</span>
              </th>
              <th className="py-2 px-3">Data Concessione</th>
              <th className="py-2 px-3">Misura</th>
              <th className="py-2 px-3">Impresa Beneficiaria</th>
              <th className="py-2 px-3">REGIME</th>
              <th className="py-2 px-3 text-right">Importo Aiuto</th>
              <th className="py-2 px-3 text-center">Stato Triennio</th>
              <th className="py-2 px-3 text-center">Visualizza</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-normal text-slate-800">
            {filteredAids.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-slate-500 text-xs">
                  Nessuna agevolazione trovata con i filtri selezionati.
                </td>
              </tr>
            ) : (
              filteredAids.map((aid, index) => {
                const entity = getEntityForAid(aid);
                const isInWindow = inWindowIds.has(aid.id);
                const isDeMinimis = aid.isDeMinimis !== false;
                const isSelected = aid.isSelected !== undefined ? aid.isSelected : isDeMinimis;

                return (
                  <tr
                    key={`${aid.id || 'aid'}_${index}`}
                    className={`hover:bg-slate-50/80 transition ${
                      !isInWindow ? 'opacity-55 bg-slate-50/40' : !isSelected ? 'opacity-60 bg-amber-50/20' : ''
                    }`}
                  >
                    {/* Checkbox selector */}
                    <td className="py-2 px-2.5 text-center whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isReadOnly}
                        onChange={e => {
                          if (onToggleSelectAid) {
                            onToggleSelectAid(aid.id, e.target.checked);
                          }
                        }}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        title={isSelected ? 'Incluso nel calcolo De Minimis' : 'Escluso dal calcolo'}
                      />
                    </td>

                    {/* Date */}
                    <td className="py-2 px-3 whitespace-nowrap font-medium text-slate-900 font-mono text-[11px]">
                      {formatToItalianDate(aid.concessionDate)}
                    </td>

                    {/* Measure Title Only */}
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-900 text-xs">{aid.measureTitle}</div>
                    </td>

                    {/* Beneficiary Entity */}
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900 text-xs">{entity?.companyName || 'N/D'}</div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {entity?.vatNumber} • {entity?.relationship}
                      </div>
                    </td>

                    {/* Regime */}
                    <td className="py-2 px-3 whitespace-nowrap">
                      {isDeMinimis ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full font-semibold text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200">
                          De Minimis
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full font-semibold text-[11px] text-amber-700 bg-amber-50 border border-amber-200">
                          Altri Aiuti
                        </span>
                      )}
                    </td>

                    {/* Importo Aiuto */}
                    <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap text-xs">
                      {formatEuro(Number(aid.eslAmount) || 0)}
                    </td>

                    {/* Window Status */}
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      {isInWindow ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          <span>Nel Triennio</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600" title="Concesso prima dei 3 anni a ritroso">
                          <span>Oltre 3 anni</span>
                        </span>
                      )}
                    </td>

                    {/* Visualizza Details */}
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <button
                        onClick={() => onEditAid(aid)}
                        className="inline-flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition"
                        title="Visualizza dettagli agevolazione"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>

          {/* Table Footer Totals */}
          {filteredAids.length > 0 && (
            <tfoot className="bg-slate-50/90 font-bold text-slate-900 border-t border-slate-200 text-xs">
              <tr>
                <td colSpan={4} className="py-2 px-3 text-right uppercase text-[10px] tracking-wider text-slate-600">
                  Totale Filtrato ({filteredAids.length} aiuti) | Importo attivo nel calcolo triennale:
                </td>
                <td className="py-2 px-3 text-right font-mono text-blue-900 text-xs font-bold">
                  {formatEuro(totalEslInWindowSelected)}
                </td>
                <td colSpan={2} className="py-2 px-3 text-center text-[10px] text-slate-500 font-normal">
                  (Storico complessivo: {formatEuro(totalEsl)})
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
};
