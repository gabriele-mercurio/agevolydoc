import React, { useState, useMemo } from 'react';
import { 
  X, 
  Search, 
  Check, 
  Sparkles, 
  Building2, 
  Briefcase, 
  AlertCircle, 
  Filter,
  ShieldCheck
} from 'lucide-react';
import { ATECO_CATALOG, ATECO_SECTIONS, searchAteco, AtecoItem } from '../../data/atecoFullDatabase';

interface AtecoSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentCode?: string;
  currentDescription?: string;
  companyName?: string;
  onSelectAteco: (item: AtecoItem) => void;
}

export const AtecoSelectorModal: React.FC<AtecoSelectorModalProps> = ({
  isOpen,
  onClose,
  currentCode = '',
  currentDescription = '',
  companyName = '',
  onSelectAteco,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSection, setSelectedSection] = useState<string>('ALL');
  const [customCode, setCustomCode] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);

  // Suggested keywords based on company name
  const suggestedResults = useMemo(() => {
    if (!companyName) return [];
    return searchAteco(companyName, 4);
  }, [companyName]);

  // Filtered catalog
  const filteredCatalog = useMemo(() => {
    let results: AtecoItem[] = [];
    if (searchQuery.trim()) {
      results = searchAteco(searchQuery, 30);
    } else {
      results = ATECO_CATALOG;
    }

    if (selectedSection !== 'ALL') {
      results = results.filter(item => item.section === selectedSection);
    }

    return results;
  }, [searchQuery, selectedSection]);

  if (!isOpen) return null;

  const handleSelect = (item: AtecoItem) => {
    onSelectAteco(item);
    onClose();
  };

  const handleApplyCustom = () => {
    if (!customCode.trim()) return;
    const item: AtecoItem = {
      code: customCode.trim(),
      description: customDesc.trim() || 'Attività economica registrata',
      section: 'M',
      sectionName: 'Attività professionali o varie',
      deMinimisSector: 'generale',
    };
    onSelectAteco(item);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold">
              <Briefcase className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <span>Classificazione Ufficiale ATECO 2007</span>
                <span className="text-[10px] bg-blue-500/30 text-blue-300 border border-blue-400/30 px-1.5 py-0.5 rounded font-mono">
                  ISTAT / CCIAA
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">
                Seleziona o cerca il codice attività esatto per attribuire il corretto massimale De Minimis
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Current / Suggested Banner */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-col gap-2">
          {currentCode && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Codice Attualmente Assegnato:</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-300 shadow-2xs">
                  {currentCode}
                </span>
                <span className="text-slate-700 font-medium truncate max-w-xs" title={currentDescription}>
                  {currentDescription}
                </span>
              </div>
            </div>
          )}

          {/* Suggested based on name */}
          {suggestedResults.length > 0 && !searchQuery && (
            <div>
              <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                <Sparkles className="w-3 h-3 text-[#2F6FD8]" />
                Suggeriti per "{companyName}":
              </span>
              <div className="flex flex-wrap gap-1.5">
                {suggestedResults.map(s => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => handleSelect(s)}
                    className="text-[11px] px-2 py-1 rounded-md bg-white hover:bg-blue-50 border border-slate-300 hover:border-blue-400 text-slate-800 transition flex items-center gap-1 shadow-2xs text-left"
                  >
                    <strong className="font-mono text-blue-700">{s.code}</strong>
                    <span className="truncate max-w-[200px]">{s.description}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Search & Section Filter Bar */}
        <div className="p-3 bg-white border-b border-slate-200 space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              placeholder="Cerca per codice ATECO (es. 25.62, 62.01, 41.20) o parola chiave (es. meccanica, software, ristorante, edilizia, stampa)..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Macro Sections Pill Filter */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs no-scrollbar">
            <button
              type="button"
              onClick={() => setSelectedSection('ALL')}
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 transition ${
                selectedSection === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Tutti i Settori
            </button>
            {Object.entries(ATECO_SECTIONS).map(([secKey, secLabel]) => (
              <button
                key={secKey}
                type="button"
                onClick={() => setSelectedSection(secKey)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 transition flex items-center gap-1 ${
                  selectedSection === secKey
                    ? 'bg-blue-600 text-white font-bold'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
                title={secLabel}
              >
                <span>{secKey}</span>
                <span className="text-[10px] opacity-80 truncate max-w-[120px]">{secLabel}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-3 divide-y divide-slate-100">
          {filteredCatalog.length === 0 ? (
            <div className="text-center py-8 text-slate-500 space-y-2">
              <AlertCircle className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-semibold">Nessun codice ATECO trovato per "{searchQuery}"</p>
              <p className="text-[11px] text-slate-400">
                Puoi inserire manualmente il codice ATECO a 6 cifre con il pulsante qui sotto.
              </p>
              <button
                type="button"
                onClick={() => setShowCustomInput(true)}
                className="mt-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
              >
                Inserisci Codice Manuale
              </button>
            </div>
          ) : (
            filteredCatalog.map(item => {
              const isSelected = item.code === currentCode || item.code.replace(/\./g, '') === currentCode.replace(/\./g, '');
              return (
                <div
                  key={item.code}
                  onClick={() => handleSelect(item)}
                  className={`p-2.5 rounded-xl cursor-pointer transition flex items-start justify-between gap-3 ${
                    isSelected
                      ? 'bg-blue-50/90 border border-blue-300'
                      : 'hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-black text-blue-700 bg-blue-100/70 border border-blue-200 px-2 py-0.5 rounded">
                        {item.code}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                        Sez. {item.section} - {item.sectionName}
                      </span>
                      {item.deMinimisSector === 'agricoltura' && (
                        <span className="text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                          🌾 Settore Agricolo (Reg. 1408)
                        </span>
                      )}
                      {item.deMinimisSector === 'pesca' && (
                        <span className="text-[10px] font-bold bg-cyan-100 text-cyan-800 border border-cyan-300 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                          🐟 Settore Pesca (Reg. 717)
                        </span>
                      )}
                      {item.deMinimisSector === 'trasporto' && (
                        <span className="text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-300 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                          🚛 Autotrasporto Merci
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-slate-900 leading-snug">
                      {item.description}
                    </p>
                  </div>

                  <div className="shrink-0 pt-0.5">
                    {isSelected ? (
                      <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-xs">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-blue-600 hover:text-white transition"
                      >
                        Seleziona
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Custom Input Drawer */}
        {showCustomInput && (
          <div className="p-3 bg-slate-900 text-white border-t border-slate-800 space-y-2 animate-in slide-in-from-bottom duration-150">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>Inserimento Manuale Codice ATECO Personalizzato:</span>
              <button
                type="button"
                onClick={() => setShowCustomInput(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <input
                  type="text"
                  placeholder="Es. 25.62.00"
                  value={customCode}
                  onChange={e => setCustomCode(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono font-bold text-white outline-none focus:border-blue-400"
                />
              </div>
              <div className="sm:col-span-2">
                <input
                  type="text"
                  placeholder="Descrizione attività (es. Lavori di meccanica generale)..."
                  value={customDesc}
                  onChange={e => setCustomDesc(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white outline-none focus:border-blue-400"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleApplyCustom}
              disabled={!customCode.trim()}
              className="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white text-xs font-bold transition"
            >
              Applica Codice ATECO Personalizzato
            </button>
          </div>
        )}

        {/* Modal Footer */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowCustomInput(!showCustomInput)}
            className="text-xs text-blue-600 hover:text-blue-800 font-semibold hover:underline flex items-center gap-1"
          >
            <span>+ Non trovi il codice? Inseriscilo manualmente</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition"
          >
            Chiudi
          </button>
        </div>
      </div>
    </div>
  );
};
