import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Building2, 
  Loader2, 
  CheckCircle2, 
  AlertTriangle, 
  Sparkles, 
  Plus,
  X,
  Building,
  TrendingUp,
  History,
  Eye,
  Calendar,
  Pencil,
  FileText,
  ChevronDown,
  Briefcase,
  Trash2
} from 'lucide-react';
import { 
  EnterpriseEntity, 
  SimestVerificationInput, 
  SimestVerificationResult,
  ManagedCompany, 
  SavedSimestAnalysis,
  AppUser
} from '../../types';
import { SIMEST_MEASURES } from '../../data/simestMeasures';
import { DE_MINIMIS_REGULATIONS } from '../../data/deMinimisRegulations';
import { lookupCompanyOnly } from '../../utils/rnaFetcher';
import { formatEuro, calculateDeMinimis } from '../../utils/deMinimisCalculations';
import { getCollaboratorPermissions } from '../../utils/accessControl';
import { getSimestAnalysesList } from '../../utils/simestAnalyses';
import { isLockHeldByOther } from '../../utils/operationLocks';

interface SimestVatLookupProps {
  currentEntity?: EnterpriseEntity;
  activeInput: SimestVerificationInput;
  activeResult?: SimestVerificationResult;
  companies: ManagedCompany[];
  currentUser: AppUser;
  isReadOnly?: boolean;
  isEditing?: boolean;
  evaluationMode?: 'none' | 'new' | 'view' | 'edit';
  selectedAnalysisId?: string | null;
  onApplyCompany: (entity: EnterpriseEntity, simestInput?: SimestVerificationInput) => void;
  onAddCompanyToPortfolio: (company: ManagedCompany) => void;
  onViewHistoricalAnalysis: (analysis: SavedSimestAnalysis) => void;
  onEditHistoricalAnalysis: (analysis: SavedSimestAnalysis) => void;
  onDeleteHistoricalAnalysis?: (analysis: SavedSimestAnalysis) => void;
  canDeleteSimestSimulation?: boolean;
  onStartNewEvaluation: () => void;
}

export const SimestVatLookup: React.FC<SimestVatLookupProps> = ({
  currentEntity,
  activeInput,
  companies,
  currentUser,
  evaluationMode = 'none',
  selectedAnalysisId,
  onApplyCompany,
  onAddCompanyToPortfolio,
  onViewHistoricalAnalysis,
  onEditHistoricalAnalysis,
  onDeleteHistoricalAnalysis,
  canDeleteSimestSimulation = false,
  onStartNewEvaluation,
}) => {
  const [vatInput, setVatInput] = useState(() => currentEntity?.vatNumber || '');
  const [detectedCompany, setDetectedCompany] = useState<EnterpriseEntity | null>(() => currentEntity || null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const lastLookedUpVatRef = useRef<string>(currentEntity?.vatNumber || '');

  const permissions = getCollaboratorPermissions(currentUser);
  const canAddCompanies = permissions.canAddCompanies;
  const canCreateSimestSimulation = permissions.canCreateSimestSimulation;
  const canEditSimestSimulation = permissions.canEditSimestSimulation;

  // Synchronize when currentEntity changes from parent / external tabs
  useEffect(() => {
    if (currentEntity?.vatNumber) {
      const clean = currentEntity.vatNumber.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      setVatInput(clean);
      setDetectedCompany(currentEntity);
      lastLookedUpVatRef.current = clean;
    } else {
      setVatInput('');
      setDetectedCompany(null);
      lastLookedUpVatRef.current = '';
    }
  }, [currentEntity?.vatNumber, currentEntity?.companyName]);

  const cleanVat = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

  // Check if the company currently searched / detected is already in the user's Portfolio
  const matchedPortfolioCompany = useMemo(() => {
    if (!cleanVat || cleanVat.length < 8) return null;
    return companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return (cVat === cleanVat || appVat === cleanVat);
    }) || null;
  }, [companies, cleanVat]);

  const isCompanyInPortfolio = Boolean(matchedPortfolioCompany);

  // Retrieve historical SIMEST analyses for this company
  const historicalAnalyses: SavedSimestAnalysis[] = useMemo(() => {
    if (!matchedPortfolioCompany) return [];
    return getSimestAnalysesList(matchedPortfolioCompany);
  }, [matchedPortfolioCompany]);

  // Real-time lookup on Codice Fiscale / Partita IVA typing
  useEffect(() => {
    const clean = vatInput.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

    if (clean.length < 8) {
      if (lastLookedUpVatRef.current && clean.length === 0) {
        lastLookedUpVatRef.current = '';
        setDetectedCompany(null);
      }
      return;
    }

    if (clean === lastLookedUpVatRef.current) {
      return;
    }

    const timer = setTimeout(async () => {
      lastLookedUpVatRef.current = clean;

      // 1. Check if already in portfolio
      const inPortfolio = companies.find(c => {
        const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        const appVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
        return (cVat === clean || appVat === clean);
      });

      if (inPortfolio) {
        setDetectedCompany(inPortfolio.applicant);
        setError(null);
        let compDeMinimis: number | undefined = undefined;
        if (inPortfolio.aids && inPortfolio.aids.length > 0) {
          const calc = calculateDeMinimis(
            inPortfolio.aids,
            [inPortfolio.applicant, ...(inPortfolio.relatedEntities || [])],
            DE_MINIMIS_REGULATIONS.reg_2023_2831_generale,
            new Date().toISOString().split('T')[0]
          );
          if (typeof calc.remainingCapacity === 'number') {
            compDeMinimis = Math.max(0, calc.remainingCapacity);
          }
        }

        const hasHistory = getSimestAnalysesList(inPortfolio).length > 0;
        let updatedInput: SimestVerificationInput;

        if (hasHistory && inPortfolio.simestInput) {
          // Quando viene mostrata una simulazione pregressa, mantieni esattamente i valori salvati!
          updatedInput = inPortfolio.simestInput;
        } else {
          // Nuova simulazione: nessuna misura selezionata (measureId: ''), inserisci i valori di default derivati da MCC e De Minimis
          const lastMcc = inPortfolio.mccRatingHistory && inPortfolio.mccRatingHistory.length > 0
            ? inPortfolio.mccRatingHistory[0]
            : inPortfolio.mccRatingAnalysis;
          const mccClass = typeof lastMcc?.finalClass === 'number' && lastMcc.finalClass >= 1 && lastMcc.finalClass <= 9
            ? lastMcc.finalClass
            : (typeof lastMcc?.finalClass === 'string' && parseInt(lastMcc.finalClass, 10) >= 1 && parseInt(lastMcc.finalClass, 10) <= 9 ? parseInt(lastMcc.finalClass, 10) : 0);

          let avgRevenue = 0;
          if (lastMcc?.input) {
            const revT = lastMcc.input.exerciseT?.ce01_ricavi_vendite;
            const revTm1 = lastMcc.input.exerciseTMinus1?.ce01_ricavi_vendite;
            const validT = typeof revT === 'number' && !isNaN(revT) && revT > 0;
            const validTm1 = typeof revTm1 === 'number' && !isNaN(revTm1) && revTm1 > 0;
            if (validT && validTm1) avgRevenue = Math.round((revT + revTm1) / 2);
            else if (validT) avgRevenue = Math.round(revT);
            else if (validTm1) avgRevenue = Math.round(revTm1);
          }

          updatedInput = {
            measureId: '',
            requestedAmount: 0,
            companyType: (inPortfolio.simestInput?.companyType as any) || 'PMI',
            annualRevenueAvg: avgRevenue,
            exportRevenuePercent: 0,
            financialStatementsCount: 0,
            mccRatingClass: mccClass,
            ca1_legalActiveDurc: false,
            ca2_financialStatements2Years: false,
            ca3_catastrophePolicy: false,
            ca_mcc_scoring_lte_9: false,
            ca4_export10Percent: false,
            ca5_export3PercentEnergyAi: false,
            ca6_supplyChainExport10Percent: false,
            ca_energy_international_competitiveness: false,
            ca_energy_cost_increase_10: false,
            ca_energy_revenue_decrease_10: false,
            ca_energy_intensive_or_efficiency: false,
            ca_energy_csea_list: false,
            ca_energy_iso_certified: false,
            ca_energy_certification_valid: false,
            ca_energy_diagnosis_commitment: false,
            ca_usa_interests: false,
            ca_usa_direct_export_import: false,
            ca_usa_stable_presence: false,
            ca_usa_investments_intent_30: false,
            ca_weather_events: false,
            ca_weather_may_2023_er_marche_toscana: false,
            ca_weather_nov_2023_toscana: false,
            ca_weather_jan_2026_calabria_sardegna_sicilia: false,
            ca_ai_100_percent_commitment: false,
            isMezzogiornoRegion: false,
            isYouthOrFemaleEnterprise: false,
            hasEsgOrCyberCertifications: false,
            hasIncreasedExportQuota: false,
            isInnovativeStartup: false,
            subsidizedRate: activeInput.subsidizedRate || 0.371,
            marketBenchmarkRate: activeInput.marketBenchmarkRate || 3.71,
            durationYears: 6,
            preAmortizationYears: 2,
            deMinimisAvailable: compDeMinimis !== undefined ? compDeMinimis : 300000,
          };
        }

        onApplyCompany(inPortfolio.applicant, updatedInput);
        return;
      }

      // 2. Otherwise execute online registry lookup
      setIsLookingUp(true);
      setError(null);

      try {
        const comp = await lookupCompanyOnly(clean);
        // A newer keystroke may have started (and possibly already resolved) another lookup
        // while this one was in flight — clearTimeout only cancels a timer, not an already-fired
        // async call, so a slower stale result must not clobber what the user is now seeing.
        if (lastLookedUpVatRef.current !== clean) return;
        if (comp && comp.companyName && !comp.companyName.startsWith('Impresa Partita IVA') && !comp.companyName.startsWith('Impresa P.IVA')) {
          setDetectedCompany(comp);
          setError(null);
          onApplyCompany(comp);
        } else {
          setDetectedCompany(null);
          if (clean.length >= 8) {
            setError('Nessuna azienda trovata');
          }
        }
      } catch (err) {
        if (lastLookedUpVatRef.current !== clean) return;
        console.error('Error looking up company for SIMEST:', err);
        setDetectedCompany(null);
        setError('Nessuna azienda trovata');
      } finally {
        if (lastLookedUpVatRef.current === clean) {
          setIsLookingUp(false);
        }
      }
    }, clean.length === 11 || clean.length === 16 ? 200 : 500);

    return () => clearTimeout(timer);
  }, [vatInput, companies, onApplyCompany]);

  // Handler: "Aggiungi a portfolio"
  const handleAddCompany = () => {
    if (!detectedCompany || !canAddCompanies) return;

    const raw = cleanVat || detectedCompany.vatNumber;
    const now = new Date().toISOString();

    const newComp: ManagedCompany = {
      id: 'comp_' + raw + '_' + Date.now(),
      companyName: detectedCompany.companyName,
      vatNumber: raw,
      city: detectedCompany.city,
      atecoCode: (detectedCompany.atecoCode && detectedCompany.atecoCode.trim() !== '' && detectedCompany.atecoCode !== 'Non trovato')
        ? detectedCompany.atecoCode 
        : '',
      status: 'attiva',
      notes: `Aggiunta da Simulazioni SIMEST da ${currentUser.name} il ${new Date().toLocaleDateString('it-IT')}`,
      tags: ['PMI', 'SIMEST Fondo 394'],
      applicant: detectedCompany,
      relatedEntities: [],
      aids: [],
      simestAnalysesHistory: [],
      ownerId: currentUser.id,
      ownerEmail: currentUser.email,
      ownerName: currentUser.name,
      consultantId: currentUser.role === 'consulente' ? currentUser.id : undefined,
      createdAt: now,
      updatedAt: now,
    };

    onAddCompanyToPortfolio(newComp);
    onStartNewEvaluation();
    if (currentUser.role === 'collaboratore') {
      setSuccessMessage(`Azienda "${detectedCompany.companyName}" aggiunta al portfolio del consulente e condivisa con te! Ora puoi procedere con la valutazione SIMEST.`);
    } else {
      setSuccessMessage(`Azienda "${detectedCompany.companyName}" aggiunta al Portfolio! Ora puoi procedere con la valutazione SIMEST.`);
    }
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  const handleClear = () => {
    setVatInput('');
    setDetectedCompany(null);
    lastLookedUpVatRef.current = '';
    setError(null);
    setSuccessMessage(null);
  };

  // Lista ordinata delle aziende accessibili nel portafoglio dell'utente
  const sortedPortfolioCompanies = useMemo(() => {
    return [...companies].sort((a, b) =>
      (a.companyName || '').localeCompare(b.companyName || '', 'it', { sensitivity: 'base' })
    );
  }, [companies]);

  // Calcola il valore selezionato nel menu a tendina
  const selectedDropdownVat = useMemo(() => {
    const cleanCurrent = (vatInput || currentEntity?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    if (!cleanCurrent) return '';
    const match = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === cleanCurrent || aVat === cleanCurrent;
    });
    return match ? (match.vatNumber || match.applicant?.vatNumber || '') : '';
  }, [vatInput, currentEntity?.vatNumber, companies]);

  // Selezione diretta da menu a tendina
  const handleSelectCompanyFromDropdown = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const chosenVat = e.target.value;
    if (!chosenVat) {
      handleClear();
      return;
    }

    const clean = chosenVat.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const inPortfolio = companies.find(c => {
      const cVat = (c.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      const aVat = (c.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
      return cVat === clean || aVat === clean;
    });

    if (inPortfolio) {
      const vatToSet = inPortfolio.vatNumber || inPortfolio.applicant?.vatNumber || chosenVat;
      setVatInput(vatToSet);
      lastLookedUpVatRef.current = clean;
      setDetectedCompany(inPortfolio.applicant);
      setError(null);

      let compDeMinimis: number | undefined = undefined;
      if (inPortfolio.aids && inPortfolio.aids.length > 0) {
        const calc = calculateDeMinimis(
          inPortfolio.aids,
          [inPortfolio.applicant, ...(inPortfolio.relatedEntities || [])],
          DE_MINIMIS_REGULATIONS.reg_2023_2831_generale,
          new Date().toISOString().split('T')[0]
        );
        if (typeof calc.remainingCapacity === 'number') {
          compDeMinimis = Math.max(0, calc.remainingCapacity);
        }
      }

      const hasHistory = getSimestAnalysesList(inPortfolio).length > 0;
      let updatedInput: SimestVerificationInput;

      if (hasHistory && inPortfolio.simestInput) {
        updatedInput = inPortfolio.simestInput;
      } else {
        // Nuova simulazione: nessuna misura selezionata (measureId: ''), inserisci i valori di default derivati da MCC e De Minimis
        const lastMcc = inPortfolio.mccRatingHistory && inPortfolio.mccRatingHistory.length > 0
          ? inPortfolio.mccRatingHistory[0]
          : inPortfolio.mccRatingAnalysis;
        const mccClass = typeof lastMcc?.finalClass === 'number' && lastMcc.finalClass >= 1 && lastMcc.finalClass <= 9
          ? lastMcc.finalClass
          : (typeof lastMcc?.finalClass === 'string' && parseInt(lastMcc.finalClass, 10) >= 1 && parseInt(lastMcc.finalClass, 10) <= 9 ? parseInt(lastMcc.finalClass, 10) : 0);

        let avgRevenue = 0;
        if (lastMcc?.input) {
          const revT = lastMcc.input.exerciseT?.ce01_ricavi_vendite;
          const revTm1 = lastMcc.input.exerciseTMinus1?.ce01_ricavi_vendite;
          const validT = typeof revT === 'number' && !isNaN(revT) && revT > 0;
          const validTm1 = typeof revTm1 === 'number' && !isNaN(revTm1) && revTm1 > 0;
          if (validT && validTm1) avgRevenue = Math.round((revT + revTm1) / 2);
          else if (validT) avgRevenue = Math.round(revT);
          else if (validTm1) avgRevenue = Math.round(revTm1);
        }

        updatedInput = {
          measureId: '',
          requestedAmount: 0,
          companyType: (inPortfolio.simestInput?.companyType as any) || 'PMI',
          annualRevenueAvg: avgRevenue,
          exportRevenuePercent: 0,
          financialStatementsCount: 0,
          mccRatingClass: mccClass,
          ca1_legalActiveDurc: false,
          ca2_financialStatements2Years: false,
          ca3_catastrophePolicy: false,
          ca_mcc_scoring_lte_9: false,
          ca4_export10Percent: false,
          ca5_export3PercentEnergyAi: false,
          ca6_supplyChainExport10Percent: false,
          ca_energy_international_competitiveness: false,
          ca_energy_cost_increase_10: false,
          ca_energy_revenue_decrease_10: false,
          ca_energy_intensive_or_efficiency: false,
          ca_energy_csea_list: false,
          ca_energy_iso_certified: false,
          ca_energy_certification_valid: false,
          ca_energy_diagnosis_commitment: false,
          ca_usa_interests: false,
          ca_usa_direct_export_import: false,
          ca_usa_stable_presence: false,
          ca_usa_investments_intent_30: false,
          ca_weather_events: false,
          ca_weather_may_2023_er_marche_toscana: false,
          ca_weather_nov_2023_toscana: false,
          ca_weather_jan_2026_calabria_sardegna_sicilia: false,
          ca_ai_100_percent_commitment: false,
          isMezzogiornoRegion: false,
          isYouthOrFemaleEnterprise: false,
          hasEsgOrCyberCertifications: false,
          hasIncreasedExportQuota: false,
          isInnovativeStartup: false,
          subsidizedRate: activeInput.subsidizedRate || 0.371,
          marketBenchmarkRate: activeInput.marketBenchmarkRate || 3.71,
          durationYears: 6,
          preAmortizationYears: 2,
          deMinimisAvailable: compDeMinimis !== undefined ? compDeMinimis : 300000,
        };
      }

      onApplyCompany(inPortfolio.applicant, updatedInput);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-[#D6DCD4] shadow-xs p-4 space-y-3">
      {/* Header */}
      <div className="pb-3 border-b border-[#F0F2EF]">
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg shadow-2xs">
            <TrendingUp className="w-5 h-5" />
          </span>
          <h3 className="text-base font-serif font-bold text-[#12202F]">
            Simulazione SIMEST
          </h3>
        </div>
      </div>

      {/* Top Search Input Line: Box CF/Partita IVA & Controllo a tendina Portfolio */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
        {/* Col 1: Box CF / Partita IVA */}
        <div className="space-y-1">
          <label
            htmlFor="simest-vat-input"
            className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#1F3A5F]" />
              CODICE FISCALE / PARTITA IVA
            </span>
          </label>

          <div className="relative">
            <input
              type="text"
              id="simest-vat-input"
              disabled={!canAddCompanies}
              placeholder={!canAddCompanies ? "Seleziona un'azienda dal portfolio" : "Inserisci Codice Fiscale o Partita IVA (es. 06804260484)"}
              value={vatInput}
              onChange={e => {
                const val = e.target.value.toUpperCase().replace(/\s+/g, '');
                setVatInput(val);
                if (error) setError(null);
              }}
              className={`w-full pl-9 pr-8 py-2 rounded-lg border text-xs font-mono font-bold tracking-wider outline-none transition ${
                !canAddCompanies
                  ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed placeholder:font-sans placeholder:font-normal'
                  : 'bg-[#F0F2EF]/40 border-[#D6DCD4] focus:border-[#1F3A5F] focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 text-[#12202F] placeholder:font-sans placeholder:font-normal placeholder:text-slate-400'
              }`}
            />
            <Building2 className="w-4 h-4 text-[#1F3A5F] absolute left-3 top-1/2 -translate-y-1/2" />
            {vatInput && canAddCompanies && (
              <button
                type="button"
                onClick={handleClear}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                title="Cancella"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Col 2: Controllo a tendina portfolio */}
        <div className="space-y-1">
          <label
            htmlFor="simest-portfolio-select"
            className="block text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[#1F3A5F]" />
              AZIENDE NEL TUO PORTFOLIO ({companies.length})
            </span>
          </label>
          <div className="relative">
            <select
              id="simest-portfolio-select"
              value={selectedDropdownVat}
              onChange={handleSelectCompanyFromDropdown}
              className="w-full pl-9 pr-9 py-2 rounded-lg bg-[#F0F2EF]/40 border border-[#D6DCD4] focus:border-[#1F3A5F] focus:bg-white focus:ring-2 focus:ring-[#1F3A5F]/15 text-xs font-semibold text-[#12202F] outline-none transition appearance-none cursor-pointer truncate"
            >
              <option value="">
                {companies.length > 0 ? `-- Seleziona dal portfolio (${companies.length}) --` : 'Nessuna azienda in portfolio'}
              </option>
              {sortedPortfolioCompanies.map(c => {
                const vat = c.vatNumber || c.applicant?.vatNumber || '';
                return (
                  <option key={c.id} value={vat}>
                    {c.companyName} {vat ? `(${vat})` : ''}
                  </option>
                );
              })}
            </select>
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Loading state indicator */}
      {isLookingUp && (
        <div className="flex items-center gap-2 text-xs text-[#1F3A5F] bg-[#1F3A5F]/10 px-3 py-2 rounded-lg border border-[#1F3A5F]/20 animate-in fade-in duration-150">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1F3A5F] shrink-0" />
          <span>Ricerca in corso sul Registro Imprese / RNA...</span>
        </div>
      )}

      {/* Detected Company Card & Portfolio Actions */}
      {detectedCompany && !isLookingUp && (
        <div className="p-3.5 rounded-xl bg-[#F0F2EF]/40 border border-[#D6DCD4] text-xs space-y-3 animate-in fade-in duration-200 shadow-2xs">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#12202F] text-[#B8862E] flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                <Building className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-slate-500 text-[11px] font-medium">Azienda:</span>
                  <strong className="text-[#12202F] font-bold text-xs sm:text-sm truncate">
                    {detectedCompany.companyName}
                  </strong>
                  {detectedCompany.city && (
                    <span className="text-slate-500 text-[11px]">• {detectedCompany.city}</span>
                  )}
                </div>

                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="text-[#12202F] font-mono text-[11px] bg-white border border-[#D6DCD4] px-1.5 py-0.5 rounded font-bold">
                    CF/P.IVA: {detectedCompany.vatNumber}
                  </span>

                  {detectedCompany.atecoCode && detectedCompany.atecoCode.trim() !== '' && detectedCompany.atecoCode !== 'Non trovato' ? (
                    <span className="text-[#3C6E47] font-mono text-[11px] bg-[#ECF4EE] border border-[#88B792] px-1.5 py-0.5 rounded font-bold">
                      ATECO {detectedCompany.atecoCode}
                    </span>
                  ) : (
                    <span className="text-amber-800 font-semibold text-[10px] bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                      <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                      ATECO: Non trovato
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right side: Portfolio status or Add to portfolio button */}
            <div className="flex items-center gap-2 shrink-0 self-start lg:self-center">
              {isCompanyInPortfolio ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792] shadow-2xs">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#3C6E47]" />
                  <span>In portfolio</span>
                </span>
              ) : canAddCompanies ? (
                <div className="flex flex-col items-start lg:items-end gap-1">
                  <button
                    type="button"
                    id="btn-add-company-to-portfolio-simest"
                    onClick={handleAddCompany}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white shadow-2xs transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Aggiungi a portfolio</span>
                  </button>
                  <span className="text-[10px] text-slate-500 font-medium text-left lg:text-right">
                    Aggiungere l'azienda al portfolio per procedere alla valutazione Simest
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Se l'azienda non ha ancora effettuato alcuna simulazione SIMEST: Mostra il pulsante "Nuova Simulazione SIMEST" */}
          {isCompanyInPortfolio && historicalAnalyses.length === 0 && (
            <div className="mt-3 pt-3 border-t border-[#D6DCD4] flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 bg-white rounded-lg border border-[#D6DCD4] shadow-2xs">
              <div className="space-y-0.5 text-center sm:text-left">
                <h5 className="font-serif font-bold text-xs text-[#12202F] flex items-center justify-center sm:justify-start gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[#B8862E]" />
                  <span>
                    {evaluationMode === 'new' ? 'Nuova Simulazione SIMEST avviata' : 'Nessuna simulazione SIMEST effettuata'}
                  </span>
                </h5>
                {evaluationMode === 'new' && (
                  <p className="text-[11px] text-slate-600">
                    Seleziona una delle {Object.keys(SIMEST_MEASURES).length} linee d'intervento nel riquadro sottostante per configurare i parametri e verificare l'ammissibilità.
                  </p>
                )}
              </div>

              <button
                type="button"
                id="btn-new-simest-simulation-empty"
                disabled={!canCreateSimestSimulation}
                onClick={onStartNewEvaluation}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition shrink-0 ${
                  !canCreateSimestSimulation
                    ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500 border border-slate-300'
                    : evaluationMode === 'new'
                    ? 'bg-[#ECF4EE] text-[#3C6E47] border border-[#88B792] hover:bg-[#DDF0E1] cursor-pointer'
                    : 'bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#26462C] text-white shadow-xs cursor-pointer'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{evaluationMode === 'new' ? 'Reimposta Simulazione' : 'Nuova Simulazione SIMEST'}</span>
              </button>
            </div>
          )}

          {/* Se l'azienda ha già effettuato valutazioni SIMEST: Mostra l'elenco delle card con Visualizza, Modifica e pulsante Nuova Simulazione SIMEST */}
          {isCompanyInPortfolio && historicalAnalyses.length > 0 && (
            <div className="mt-3 pt-3 border-t border-[#D6DCD4] space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#12202F] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#1F3A5F]" />
                  Valutazioni SIMEST registrate ({historicalAnalyses.length})
                </span>

                <button
                  type="button"
                  id="btn-new-simest-evaluation-top"
                  disabled={!canCreateSimestSimulation}
                  onClick={onStartNewEvaluation}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition self-start sm:self-auto ${
                    !canCreateSimestSimulation
                      ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-500 border border-slate-300'
                      : 'bg-[#3C6E47] hover:bg-[#2F5637] active:bg-[#26462C] text-white shadow-2xs cursor-pointer'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-white" />
                  <span>Nuova Simulazione SIMEST</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {historicalAnalyses.map((analysis) => {
                  const measure = SIMEST_MEASURES[analysis.measureId] || SIMEST_MEASURES.transizione_digitale_ecologica;
                  const isCurrentlyActive = selectedAnalysisId === analysis.id;
                  const measureLock = matchedPortfolioCompany?.simestMeasureLocks?.[analysis.measureId];
                  const isMeasureLockedByOther = isLockHeldByOther(measureLock, currentUser);

                  return (
                    <div
                      key={analysis.id}
                      className={`relative p-3 rounded-lg border text-xs transition flex flex-col justify-between gap-2.5 ${
                        isCurrentlyActive
                          ? 'bg-[#ECF4EE] border-[#88B792] ring-1 ring-[#88B792]/50 shadow-xs'
                          : 'bg-white border-[#D6DCD4] hover:border-[#1F3A5F]/40 shadow-2xs'
                      }`}
                    >
                      {canDeleteSimestSimulation && (
                        <button
                          type="button"
                          id={`btn-delete-analysis-${analysis.id}`}
                          onClick={() => onDeleteHistoricalAnalysis && onDeleteHistoricalAnalysis(analysis)}
                          className="absolute top-2 right-2 p-1 rounded text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Elimina definitivamente questa valutazione SIMEST"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1 pr-6">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#12202F] bg-[#F0F2EF] px-1.5 py-0.5 rounded font-mono">
                            <Calendar className="w-3 h-3 text-[#1F3A5F]" />
                            {analysis.date}
                          </span>
                          {isCurrentlyActive && (
                            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#3C6E47] text-white">
                              {evaluationMode === 'edit' ? 'In Modifica' : 'Attiva'}
                            </span>
                          )}
                        </div>

                        <h5 className="font-bold text-[#12202F] text-xs leading-snug line-clamp-1" title={analysis.measureTitle || measure.title}>
                          {analysis.measureTitle || measure.title}
                        </h5>

                        <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono">
                          <span>Investimento: <strong className="text-[#12202F] font-bold">{formatEuro(analysis.requestedAmount)}</strong></span>
                          {analysis.grantAmount ? (
                            <span className="text-[#3C6E47] font-bold">F.do Perduto: {formatEuro(analysis.grantAmount)}</span>
                          ) : (
                            <span className="text-slate-500 font-medium">Durata: {analysis.input.durationYears}a</span>
                          )}
                        </div>
                      </div>

                      {/* Bottoni Azione: Visualizza (sola lettura) e Modifica (modifica con linea bloccata) */}
                      <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          id={`btn-view-analysis-${analysis.id}`}
                          onClick={() => onViewHistoricalAnalysis(analysis)}
                          className="py-1 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1 bg-white hover:bg-[#F0F2EF] text-[#12202F] transition cursor-pointer border border-[#D6DCD4]"
                          title="Visualizza in sola lettura ed esporta PDF"
                        >
                          <Eye className="w-3 h-3 text-[#1F3A5F]" />
                          <span>Visualizza</span>
                        </button>

                        <button
                          type="button"
                          id={`btn-edit-analysis-${analysis.id}`}
                          disabled={!canEditSimestSimulation || isMeasureLockedByOther}
                          onClick={() => onEditHistoricalAnalysis(analysis)}
                          className={`py-1 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1 transition ${
                            !canEditSimestSimulation || isMeasureLockedByOther
                              ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400 border border-slate-200'
                              : 'bg-[#3C6E47] hover:bg-[#2F5637] text-white cursor-pointer shadow-2xs'
                          }`}
                          title={
                            isMeasureLockedByOther
                              ? `In modifica da ${measureLock!.byUserEmail}`
                              : !canEditSimestSimulation ? undefined : "Modifica parametri con salvataggio automatico"
                          }
                        >
                          <Pencil className="w-3 h-3" />
                          <span>{isMeasureLockedByOther ? `In uso da ${measureLock!.byUserEmail}` : 'Modifica'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error message */}
      {error && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-1.5 animate-in fade-in duration-150">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Success Feedback message */}
      {successMessage && (
        <div className="p-2.5 rounded-lg bg-[#ECF4EE] border border-[#88B792] text-[#3C6E47] text-xs flex items-center justify-between animate-in fade-in duration-150">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#3C6E47] shrink-0" />
            <span className="font-bold">{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-[#3C6E47] hover:text-[#2F5637] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
