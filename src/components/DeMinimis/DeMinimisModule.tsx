import React, { useState, useEffect } from 'react';
import { 
  DeMinimisAid, 
  DeMinimisRegulation, 
  EnterpriseEntity, 
  DeMinimisCalculationResult, 
  DeMinimisRegulationId,
  ManagedCompany,
  AppUser,
  CreditOperationType,
  PdfBrandingData
} from '../../types';
import { PlafondGauge } from './PlafondGauge';
import { AidTable } from './AidTable';
import { AidModal } from './AidModal';
import { VatQuickLookup } from './VatQuickLookup';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { generateDeMinimisPdfReport } from '../../utils/pdfReportGenerator';
import { 
  Building2, 
  Plus, 
  Settings2, 
  Calendar, 
  Calculator, 
  TrendingUp, 
  Layers, 
  CheckCircle2, 
  HelpCircle,
  Sparkles,
  RefreshCw,
  Loader2,
  FileText,
  Download
} from 'lucide-react';

interface DeMinimisModuleProps {
  aids: DeMinimisAid[];
  entities: EnterpriseEntity[];
  currentRegulation: DeMinimisRegulation;
  referenceDate: string;
  calculation: DeMinimisCalculationResult;
  onUpdateAids: (aids: DeMinimisAid[], regulationId?: string) => void;
  onUpdateEntities: (entities: EnterpriseEntity[], regulationId?: string) => void;
  onSwitchCompany?: (entity: EnterpriseEntity, aids: DeMinimisAid[], regulationId?: string) => void;
  onSimulateAidEslChange: (esl: number | undefined) => void;
  simulatedAidEsl?: number;
  companies?: ManagedCompany[];
  onAddCompanyToPortfolio?: (company?: ManagedCompany) => void;
  currentUser?: AppUser | null;
  onPerformCreditOperation?: (operation: CreditOperationType, options?: { companyName?: string; companyVat?: string; notes?: string }) => boolean;
  onRefundCreditOperation?: (amountOrOp: number | CreditOperationType, reason: string, options?: { companyName?: string; companyVat?: string; operation?: CreditOperationType }) => void;
  onCheckCreditAvailability?: (operation: CreditOperationType) => boolean;
  pdfBranding?: PdfBrandingData;
}

export const DeMinimisModule: React.FC<DeMinimisModuleProps> = ({
  aids,
  entities,
  currentRegulation,
  referenceDate,
  calculation,
  onUpdateAids,
  onUpdateEntities,
  onSwitchCompany,
  onSimulateAidEslChange,
  simulatedAidEsl,
  companies = [],
  onAddCompanyToPortfolio,
  currentUser,
  onPerformCreditOperation,
  onRefundCreditOperation,
  onCheckCreditAvailability,
  pdfBranding,
}) => {
  const [isAidModalOpen, setIsAidModalOpen] = useState(false);
  const [editingAid, setEditingAid] = useState<DeMinimisAid | null>(null);
  const [isSyncingGroup, setIsSyncingGroup] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  // Regime SELEZIONATO nel menu ma non ancora applicato: cambiare il regime non deve modificare a
  // schermo capienza/importi finché l'utente non preme Nuovo Calcolo/Aggiorna. `currentRegulation`
  // (prop) resta il regime EFFETTIVAMENTE applicato e salvato per l'azienda corrente — usato per
  // il calcolo mostrato — e questo stato locale riparte allineato a esso ogni volta che cambia
  // (cambio azienda, o dopo che un nuovo calcolo lo ha appena aggiornato).
  const [pendingRegulation, setPendingRegulation] = useState<DeMinimisRegulation>(currentRegulation);
  useEffect(() => {
    setPendingRegulation(currentRegulation);
  }, [currentRegulation]);

  const mainApplicant = entities.find(e => e.isMainApplicant) || entities[0];
  const relatedCount = entities.filter(e => !e.isMainApplicant).length;

  const cleanMainVat = (mainApplicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
  const matchedCompany = companies.find(c => {
    const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    return (cVat === cleanMainVat || appVat === cleanMainVat) && cleanMainVat.length >= 8;
  });
  const isMainApplicantInPortfolio = Boolean(matchedCompany);
  const lastCalculationDate = matchedCompany?.lastAnalysisDate;

  // Check if company has an existing calculation in portfolio or current state (Aggiorna / view mode)
  const hasExistingCalculation = Boolean(
    (matchedCompany && (
      Boolean(matchedCompany.lastAnalysisDate) || 
      (matchedCompany.aids && matchedCompany.aids.length > 0)
    )) ||
    Boolean(lastCalculationDate) ||
    (aids && aids.length > 0)
  );

  const [hasStartedEvaluation, setHasStartedEvaluation] = useState<boolean>(() => {
    return hasExistingCalculation;
  });
  const [isEditing, setIsEditing] = useState<boolean>(false);

  useEffect(() => {
    // When switching company or portfolio updates, if an existing calculation exists, propose it in visualization mode
    if (hasExistingCalculation) {
      setHasStartedEvaluation(true);
      setIsEditing(false);
    } else {
      setHasStartedEvaluation(false);
      setIsEditing(false);
    }
  }, [matchedCompany?.id, cleanMainVat, hasExistingCalculation]);

  const isPageContentVisible = hasStartedEvaluation;

  const handleDownloadReportPdf = () => {
    try {
      setIsDownloadingPdf(true);
      generateDeMinimisPdfReport({
        deMinimisCalculation: calculation,
        entities,
        currentRegulation,
        allAids: aids,
        branding: pdfBranding,
      });
    } catch (err) {
      console.error('Error generating PDF report:', err);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleSyncGroupRna = async () => {
    setIsSyncingGroup(true);
    try {
      await onUpdateEntities(entities);
    } finally {
      setIsSyncingGroup(false);
    }
  };

  const handleOpenAddAid = () => {
    setEditingAid(null);
    setIsAidModalOpen(true);
  };

  const handleOpenEditAid = (aid: DeMinimisAid) => {
    setEditingAid(aid);
    setIsAidModalOpen(true);
  };

  const handleSaveAid = (savedAid: DeMinimisAid) => {
    if (editingAid) {
      onUpdateAids(aids.map(a => (a.id === savedAid.id ? savedAid : a)));
    } else {
      onUpdateAids([...aids, savedAid]);
    }
  };

  const handleDeleteAid = (id: string) => {
    if (window.confirm('Sei sicuro di voler eliminare questa agevolazione dal registro?')) {
      onUpdateAids(aids.filter(a => a.id !== id));
    }
  };

  return (
    <div className="space-y-4">
      {/* P.IVA Quick De Minimis Calculation & RNA Verification (Unified Title & Enterprise Perimeter Frame).
          Il selettore Regolamento De Minimis vive DENTRO questo componente (frame "Perimetro
          Aziendale", sopra checkbox Impresa Singola/pulsante Aggiorna): sceglierlo aggiorna solo
          `pendingRegulation` (locale a questo modulo, sotto), non modifica capienza/importi già
          mostrati finché non si preme Nuovo Calcolo/Aggiorna. */}
      <VatQuickLookup
        currentEntity={mainApplicant}
        entities={entities}
        currentRegulation={pendingRegulation}
        onChangeRegulation={setPendingRegulation}
        referenceDate={referenceDate}
        activeCalculation={calculation}
        aids={aids}
        companies={companies}
        isEditing={isEditing}
        hasStartedEvaluation={hasStartedEvaluation}
        onResetEvaluation={() => setHasStartedEvaluation(false)}
        onUnlockEditing={() => {
          setHasStartedEvaluation(true);
          setIsEditing(true);
        }}
        onAddCompanyToPortfolio={onAddCompanyToPortfolio ? () => onAddCompanyToPortfolio() : undefined}
        onUpdateEntities={onUpdateEntities}
        onUpdateAids={onUpdateAids}
        lastCalculationDate={lastCalculationDate}
        currentUser={currentUser}
        onPerformCreditOperation={onPerformCreditOperation}
        onRefundCreditOperation={onRefundCreditOperation}
        onCheckCreditAvailability={onCheckCreditAvailability}
        onApplyCompany={(entity, rnaAids, regulationId) => {
          if (onSwitchCompany) {
            onSwitchCompany(entity, rnaAids, regulationId);
          } else {
            onUpdateEntities([entity], regulationId);
            onUpdateAids(rnaAids, regulationId);
          }
        }}
      />

      {/* Il resto della pagina si rende visibile solo se è presente un'analisi pregressa oppure dopo il click su Nuova valutazione */}
      {isPageContentVisible && (
        <div className="space-y-4">
          {/* Main Plafond Visualizer / Frame dei Risultati */}
          <PlafondGauge 
            calculation={calculation} 
            onCreateReportPdf={handleDownloadReportPdf}
            isCreatingPdf={isDownloadingPdf}
          />

          {/* Yearly and Entity Breakdown Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Breakdown by Year */}
            <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs p-3.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-2.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                Distribuzione ESL per Anno
              </h4>
              <div className="space-y-2">
                {Object.keys(calculation?.eslByYear || {}).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">Nessun aiuto registrato nel triennio.</p>
                ) : (
                  Object.entries(calculation?.eslByYear || {})
                    .sort(([a], [b]) => Number(b) - Number(a))
                    .map(([year, rawAmount]) => {
                      const amount = Number(rawAmount) || 0;
                      const pct = (calculation?.totalEslUsed ?? 0) > 0 ? (amount / calculation.totalEslUsed) * 100 : 0;
                      return (
                        <div key={year} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium text-slate-700">
                            <span className="font-mono text-[11px]">Anno {year}</span>
                            <span className="font-mono font-bold text-slate-900 text-xs">{formatEuro(amount)} ({pct.toFixed(0)}%)</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-500 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            </div>

            {/* Breakdown by Group Entity */}
            <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs p-3.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-2.5 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                Ripartizione Plafond per Impresa
              </h4>
              <div className="space-y-2">
                {(calculation?.eslByEntity || []).map(item => (
                  <div key={item.entityId} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span className="truncate max-w-[200px] text-[11px]">{item.entityName}</span>
                      <span className="font-mono font-bold text-slate-900 text-xs">{formatEuro(item.esl)}</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-500 rounded-full"
                        style={{ width: `${item.percentage}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Aid Ledger Section Header & Table */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <span>Registro Aiuti Concessi</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 bg-blue-50 text-blue-800 border border-blue-100 rounded-full font-mono">
                    {(calculation?.aidsInTriennium?.length ?? 0)} computati nel plafond
                  </span>
                </h3>
              </div>
            </div>

            {/* The Aid Table */}
            <AidTable
              aids={aids}
              entities={entities}
              calculation={calculation}
              isReadOnly={false}
              pdfBranding={pdfBranding}
              onEditAid={handleOpenEditAid}
              onDeleteAid={handleDeleteAid}
              onToggleSelectAid={(id, isSelected) => {
                onUpdateAids(aids.map(a => a.id === id ? { ...a, isSelected } : a));
              }}
              onSelectAllDeMinimis={(selectAll) => {
                onUpdateAids(aids.map(a => ({ ...a, isSelected: selectAll })));
              }}
            />

            {/* Disclaimer in calce all'elenco degli aiuti */}
            <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-3 text-slate-500 text-[10px] leading-relaxed shadow-2xs">
              <p className="italic">
                I dati contenuti nel presente report riassumono le risultanze estratte dal Registro Nazionale degli Aiuti di Stato (RNA) e le informazioni inserite dall&apos;utente. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; <strong>NON costituisce un documento ufficiale né una certificazione avente valore legale</strong>, e <strong>NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell&apos;Ente Istruttore o dell&apos;Amministrazione Concedente</strong>. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore, nonché per eventuali mancate registrazioni, ritardi di aggiornamento o difformità presenti nelle banche dati pubbliche.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <AidModal
        isOpen={isAidModalOpen}
        onClose={() => setIsAidModalOpen(false)}
        onSave={handleSaveAid}
        initialAid={editingAid}
        entities={entities}
        currentRegulationId={currentRegulation.id}
      />
    </div>
  );
};
