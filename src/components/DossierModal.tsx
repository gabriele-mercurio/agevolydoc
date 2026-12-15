import React, { useState } from 'react';
import {
  DeMinimisCalculationResult,
  SimestVerificationResult,
  EnterpriseEntity,
  SimestVerificationInput,
  DeMinimisRegulation,
  PdfBrandingData
} from '../types';
import { SIMEST_MEASURES } from '../data/simestMeasures';
import { formatEuro } from '../utils/deMinimisCalculations';
import { parseRnaDate, formatToItalianDate } from '../utils/rnaFetcher';
import { generateDeMinimisPdfReport } from '../utils/pdfReportGenerator';
import { X, Printer, Download, ShieldCheck, FileText, Loader2 } from 'lucide-react';

interface DossierModalProps {
  isOpen: boolean;
  onClose: () => void;
  deMinimisCalculation: DeMinimisCalculationResult;
  simestResult: SimestVerificationResult;
  simestInput: SimestVerificationInput;
  entities: EnterpriseEntity[];
  currentRegulation: DeMinimisRegulation;
  pdfBranding?: PdfBrandingData;
}

export const DossierModal: React.FC<DossierModalProps> = ({
  isOpen,
  onClose,
  deMinimisCalculation,
  simestResult,
  simestInput,
  entities,
  currentRegulation,
  pdfBranding,
}) => {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  if (!isOpen) return null;

  const mainApplicant = entities.find(e => e.isMainApplicant) || entities[0];
  const measure = SIMEST_MEASURES[simestInput.measureId] || SIMEST_MEASURES.transizione_digitale_ecologica;
  const isCapient = deMinimisCalculation.remainingCapacity >= simestResult.totalSimestEsl;
  const currentDateFormatted = new Date().toLocaleDateString('it-IT', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = () => {
    try {
      setIsGeneratingPdf(true);
      generateDeMinimisPdfReport({
        deMinimisCalculation,
        entities,
        currentRegulation,
        branding: pdfBranding,
      });
    } catch (err) {
      console.error('Error generating PDF report:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
        {/* Modal Toolbar (hidden in print) */}
        <div className="px-4 py-2.5 border-b border-slate-200/90 bg-slate-50/80 flex items-center justify-between print:hidden flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span className="font-bold text-slate-800 text-xs sm:text-sm">
              Dossier Peritale di Conformità Agevolativa
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition disabled:opacity-60"
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generazione...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Scarica PDF</span>
                </>
              )}
            </button>
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-2xs transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Stampa</span>
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-slate-800 text-xs font-sans print:p-0 print:m-0 print:text-black">
          {/* Formal Header */}
          <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between">
            <div>
              <div className="text-[9px] uppercase font-bold tracking-widest text-slate-500">
                Relazione Tecnica & Attestazione di Conformità
              </div>
              <h1 className="text-base sm:text-lg font-black text-slate-900 mt-0.5">
                QUADRO DI COMPATIBILITÀ DE MINIMIS & SIMEST
              </h1>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Ai sensi del Regolamento (UE) 2023/2831 e della Circolare Operativa SIMEST Fondo 394/81
              </p>
            </div>
            <div className="text-right text-[10px] text-slate-500 font-mono">
              <div>Data emissione: <strong className="text-slate-700">{currentDateFormatted}</strong></div>
              <div>Rif. Pratica: <strong className="text-slate-700">DM-SIM-{Date.now().toString().slice(-6)}</strong></div>
            </div>
          </div>

          {/* Section 1: Anagrafica Impresa Unica */}
          <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-3 space-y-1.5">
            <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
              1. Identificazione Impresa Richiedente e Perimetro "Impresa Unica"
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-0.5">
              <div>
                <span className="text-slate-500 block text-[9px]">Ragione Sociale:</span>
                <strong className="font-semibold text-slate-900 text-xs">{mainApplicant?.companyName}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[9px]">P.IVA / C.F.:</span>
                <strong className="font-mono text-slate-900 text-xs">{mainApplicant?.vatNumber}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[9px]">Sede / Città:</span>
                <span className="text-slate-900 text-xs">{mainApplicant?.city || 'N/D'}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[9px]">Entità Collegate nel Gruppo:</span>
                <span className="font-bold text-slate-900 text-xs font-mono">{entities.length} impresa/e</span>
              </div>
            </div>
          </div>

          {/* Section 2: Quadro De Minimis Attuale */}
          <div className="space-y-2">
            <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
              2. Situazione Registro Storico Aiuti De Minimis (Triennio Mobile)
            </h2>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 bg-slate-50 rounded-md border border-slate-200">
                <span className="text-slate-500 text-[9px] block">Massimale Concedibile:</span>
                <strong className="font-mono text-xs text-slate-900">{formatEuro(deMinimisCalculation.totalCeiling)}</strong>
              </div>
              <div className="p-2 bg-blue-50/60 rounded-md border border-blue-200">
                <span className="text-blue-800 text-[9px] block">ESL Storico Utilizzato:</span>
                <strong className="font-mono text-xs text-blue-950">{formatEuro(deMinimisCalculation.totalEslUsed)}</strong>
              </div>
              <div className="p-2 bg-emerald-50/70 rounded-md border border-emerald-200">
                <span className="text-emerald-800 text-[9px] block">Capienza Residua Attuale:</span>
                <strong className="font-mono text-xs text-emerald-950">{formatEuro(deMinimisCalculation.remainingCapacity)}</strong>
              </div>
            </div>

            {/* Table of active aids */}
            <div className="rounded-md border border-slate-200 overflow-hidden">
              <table className="w-full text-left text-[10px] divide-y divide-slate-200">
                <thead className="bg-slate-100/80 font-semibold text-slate-700">
                  <tr>
                    <th className="p-1.5">Data</th>
                    <th className="p-1.5">Ente Concedente</th>
                    <th className="p-1.5">Misura / Titolo</th>
                    <th className="p-1.5">Beneficiario</th>
                    <th className="p-1.5 text-right">Nominale</th>
                    <th className="p-1.5 text-right">ESL (€)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {deMinimisCalculation.aidsInTriennium
                    .filter(a => a.isSelected !== false && a.isDeMinimis !== false)
                    .sort((a, b) => parseRnaDate(b.concessionDate).getTime() - parseRnaDate(a.concessionDate).getTime())
                    .map(a => {
                      const ent = entities.find(e => e.id === a.beneficiaryEntityId);
                      return (
                        <tr key={a.id}>
                          <td className="p-1.5 font-mono">{formatToItalianDate(a.concessionDate)}</td>
                          <td className="p-1.5">{a.grantor}</td>
                          <td className="p-1.5">{a.measureTitle}</td>
                          <td className="p-1.5">{ent?.companyName || 'Richiedente'}</td>
                          <td className="p-1.5 text-right font-mono">{formatEuro(a.nominalAmount)}</td>
                          <td className="p-1.5 text-right font-mono font-bold">{formatEuro(a.eslAmount)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 3: Progetto SIMEST e Calcolo Agevolazione */}
          <div className="space-y-2">
            <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1">
              3. Configurazione Intervento SIMEST Fondo 394/81 ({measure.title})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2 bg-slate-50 rounded-md border border-slate-200">
                <span className="text-slate-500 text-[9px] block">Importo Ammesso:</span>
                <strong className="font-mono text-xs text-slate-900">{formatEuro(simestResult.eligibleProjectAmount)}</strong>
              </div>
              <div className="p-2 bg-emerald-50/70 rounded-md border border-emerald-200">
                <span className="text-emerald-800 text-[9px] block">Fondo Perduto ({simestResult.grantPercentage}%):</span>
                <strong className="font-mono text-xs text-emerald-950">{formatEuro(simestResult.grantAmount)}</strong>
              </div>
              <div className="p-2 bg-blue-50/70 rounded-md border border-blue-200">
                <span className="text-blue-800 text-[9px] block">Finanziamento Agevolato:</span>
                <strong className="font-mono text-xs text-blue-950">{formatEuro(simestResult.subsidizedLoanAmount)}</strong>
              </div>
              <div className="p-2 bg-slate-900 text-white rounded-md">
                <span className="text-amber-300 text-[9px] block">ESL Totale SIMEST:</span>
                <strong className="font-mono text-xs text-amber-300">{formatEuro(simestResult.totalSimestEsl)}</strong>
              </div>
            </div>
          </div>

          {/* Section 4: Verdetto Peritale */}
          <div className={`p-3 rounded-lg border-2 ${
            isCapient ? 'bg-emerald-50/90 border-emerald-500 text-emerald-950' : 'bg-rose-50/90 border-rose-500 text-rose-950'
          }`}>
            <div className="font-bold text-[10px] uppercase tracking-wider mb-0.5">
              4. Attestazione di Capienza & Fattibilità Giuridico-Economica
            </div>
            <p className="text-[11px] leading-relaxed">
              {isCapient ? (
                <>
                  Si attesta che, alla data odierna, l'operazione SIMEST proposta risulta <strong>PIENAMENTE AMMISSIBILE</strong> e rispettosa dei massimali comunitari De Minimis. La capienza residua dell'Impresa Unica (€ {deMinimisCalculation.remainingCapacity.toLocaleString('it-IT')}) assorbe integralmente l'Elemento di Aiuto Equivalente generato (€ {simestResult.totalSimestEsl.toLocaleString('it-IT')}), lasciando una capienza netta disponibile di <strong>{formatEuro(deMinimisCalculation.remainingCapacity - simestResult.totalSimestEsl)}</strong>.
                </>
              ) : (
                <>
                  Si rileva che l'operazione SIMEST genera un aiuto equivalente che <strong>SUPERA IL PLAFOND DE MINIMIS RESIDUO</strong> per un importo di {formatEuro(simestResult.totalSimestEsl - deMinimisCalculation.remainingCapacity)}. È necessario rimodulare la quota a fondo perduto o presentare la domanda a regime di esenzione prima dell'invio a SIMEST.
                </>
              )}
            </p>
          </div>

          {/* Disclaimer & Note informative */}
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-500 text-[10px] leading-relaxed">
            <p className="italic">
              I dati contenuti nel presente report riassumono le risultanze estratte dal Registro Nazionale degli Aiuti di Stato (RNA) e le informazioni inserite dall&apos;utente. Il presente documento ha finalità esclusivamente informative, gestionali e di supporto decisionale; <strong>NON costituisce un documento ufficiale né una certificazione avente valore legale</strong>, e <strong>NON sostituisce in alcun modo le verifiche, le istruttorie e le valutazioni formali di competenza esclusiva dell&apos;Ente Istruttore o dell&apos;Amministrazione Concedente</strong>. Si declina espressamente qualsiasi responsabilità in merito alla completezza, veridicità o accuratezza delle informazioni fornite o imputate dal compilatore, nonché per eventuali mancate registrazioni, ritardi di aggiornamento o difformità presenti nelle banche dati pubbliche.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
