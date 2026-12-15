import React from 'react';
import { X, FileText, CheckCircle2, Shield, Scale, Printer, Download } from 'lucide-react';
import { CONTRACT_SECTIONS, TERMS_DECLARATION_INTRO, FULL_CONTRACT_TEXT } from '../../constants/termsAndConditions';

interface TermsAndConditionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAcceptAll?: () => void;
  isAccepted?: boolean;
}

export const TermsAndConditionsModal: React.FC<TermsAndConditionsModalProps> = ({
  isOpen,
  onClose,
  onAcceptAll,
  isAccepted
}) => {
  if (!isOpen) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleDownload = () => {
    const blob = new Blob([FULL_CONTRACT_TEXT], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Condizioni_Generali_Contratto_Agevoly_v1.0.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        className="bg-[#0B1522] border border-[#253D57] rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-[#20364F] flex items-center justify-between bg-[#0E1A29]/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#B8862E]/15 border border-[#B8862E]/30 text-[#B8862E]">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <span>{CONTRACT_SECTIONS.header.title}</span>
              </h3>
              <p className="text-xs text-slate-400">
                {CONTRACT_SECTIONS.header.subtitle} • <span className="text-[#B8862E] font-mono">{CONTRACT_SECTIONS.header.version}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-300 bg-[#1B291D] hover:bg-[#253B2A] border border-[#3C6E47]/50 transition cursor-pointer"
              title="Scarica documento contrattuale in formato testo"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Scarica Contratto</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#16273A] hover:bg-[#1E354F] border border-[#2B4562] transition cursor-pointer"
              title="Stampa documento"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Stampa</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
              title="Chiudi"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body - Scrollable contract text */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 text-slate-300 text-xs sm:text-sm leading-relaxed font-sans">
          {/* Top Legal Declaration Box */}
          <div className="p-4 rounded-xl bg-[#142335] border border-[#2C4866] text-slate-200">
            <p className="font-semibold text-[#D8E6F5]">
              {TERMS_DECLARATION_INTRO}
            </p>
          </div>

          {/* Premises & Definitions */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 pb-1 border-b border-[#20364F]">
              <FileText className="w-4 h-4 text-[#B8862E]" />
              <h4 className="font-bold text-white uppercase tracking-wider text-xs sm:text-sm">
                {CONTRACT_SECTIONS.premisesAndDefinitions.title}
              </h4>
            </div>
            <p className="text-slate-400 text-xs">
              {CONTRACT_SECTIONS.premisesAndDefinitions.intro}
            </p>
            <ul className="space-y-2.5 pl-2">
              {CONTRACT_SECTIONS.premisesAndDefinitions.definitions.map((def, idx) => (
                <li key={idx} className="text-xs sm:text-xs flex items-start gap-2">
                  <span className="text-[#B8862E] font-bold shrink-0">•</span>
                  <span>
                    <strong className="text-white">"{def.term}":</strong>{' '}
                    <span className="text-slate-300">{def.desc}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Articles 1 to 9 */}
          <div className="space-y-5">
            {CONTRACT_SECTIONS.articles.map((art) => {
              const isArt10 = art.number === 'ART. 10';
              return (
                <article 
                  key={art.number} 
                  className={`p-4 rounded-xl border transition ${
                    isArt10 
                      ? 'bg-[#182635] border-[#B8862E]/50 shadow-md' 
                      : 'bg-[#0E1A29]/60 border-[#1F3349]'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded ${
                      isArt10 ? 'bg-[#B8862E] text-slate-950' : 'bg-[#1C3147] text-[#8CB8DE]'
                    }`}>
                      {art.number}
                    </span>
                    <h4 className="font-bold text-white text-xs sm:text-sm">
                      {art.title}
                    </h4>
                  </div>

                  <div className="space-y-2 text-xs sm:text-xs text-slate-300 pl-1">
                    {art.content.map((paragraph, pIdx) => (
                      <p key={pIdx} className="whitespace-pre-line leading-relaxed">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Art. 10 Notice Callout */}
          <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/40 text-amber-200/90 text-xs">
            <div className="flex items-start gap-2.5">
              <Shield className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-amber-300 block mb-1">
                  Nota Legale per la Registrazione B2B
                </span>
                <p className="text-[11px] text-amber-200/80 leading-relaxed">
                  Ai sensi degli artt. 1341 e 1342 c.c., l'accettazione delle clausole onerose e limitative di responsabilità (Art. 10) deve essere confermata con specifica approvazione separata all'atto della registrazione.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 border-t border-[#20364F] bg-[#0E1A29] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-400">
            Documento contrattuale ufficiale • Gabriele Chiocchetti P.IVA 01979510490
          </span>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {onAcceptAll && (
              <button
                type="button"
                onClick={() => {
                  onAcceptAll();
                  onClose();
                }}
                className="flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-bold bg-[#3C6E47] hover:bg-[#325C3B] text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Accetta e Chiudi</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 bg-[#16273A] hover:bg-[#1E354F] border border-[#2B4562] transition cursor-pointer"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
