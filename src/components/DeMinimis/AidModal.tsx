import React from 'react';
import { DeMinimisAid, EnterpriseEntity } from '../../types';
import { formatEuro } from '../../utils/deMinimisCalculations';
import { formatToItalianDate } from '../../utils/rnaFetcher';
import { X, Building2, Calendar, FileText, Landmark, Euro, Hash, Tag } from 'lucide-react';

interface AidModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave?: (aid: DeMinimisAid) => void;
  initialAid?: DeMinimisAid | null;
  entities: EnterpriseEntity[];
  currentRegulationId?: string;
}

export const AidModal: React.FC<AidModalProps> = ({
  isOpen,
  onClose,
  initialAid,
  entities,
}) => {
  if (!isOpen || !initialAid) return null;

  const beneficiaryEntity = entities.find(e => e.id === initialAid.beneficiaryEntityId) || entities[0];
  const isDeMinimis = initialAid.isDeMinimis !== false;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-4 py-2.5 border-b border-slate-200/90 flex items-center justify-between bg-slate-50/90">
          <div className="flex items-center gap-2">
            <div className="p-1 bg-blue-100 text-blue-800 rounded-md">
              <FileText className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              Dettaglio Agevolazione
            </h3>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full font-semibold text-[10px] tracking-wide ml-1 ${
              isDeMinimis 
                ? 'text-emerald-700 bg-emerald-50 border border-emerald-200' 
                : 'text-amber-700 bg-amber-50 border border-amber-200'
            }`}>
              {isDeMinimis ? 'De Minimis' : 'Altri Aiuti'}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition"
            title="Chiudi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body - Compact read-only view */}
        <div className="p-3.5 space-y-2.5 text-xs">
          {/* Row 1: Data Concessione & Impresa Beneficiaria */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/80">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1.5 mb-0.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Data Concessione
              </span>
              <p className="font-mono text-xs font-bold text-slate-900">
                {formatToItalianDate(initialAid.concessionDate)}
              </p>
            </div>

            <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/80">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1.5 mb-0.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Impresa Beneficiaria
              </span>
              <p className="text-xs font-semibold text-slate-900 truncate" title={beneficiaryEntity?.companyName}>
                {beneficiaryEntity?.companyName || 'Impresa Richiedente'}
              </p>
              <p className="text-[10px] font-mono text-slate-500">
                P.IVA: {beneficiaryEntity?.vatNumber || '-'}
              </p>
            </div>
          </div>

          {/* Row 2: Ente Concedente & Titolo Misura */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/80">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1.5 mb-0.5">
                <Landmark className="w-3.5 h-3.5 text-slate-400" />
                Ente Concedente
              </span>
              <p className="text-xs font-semibold text-slate-800 line-clamp-2">
                {initialAid.grantor || '-'}
              </p>
            </div>

            <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/80">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1.5 mb-0.5">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                Titolo Misura / Bando
              </span>
              <p className="text-xs font-semibold text-slate-800 line-clamp-2">
                {initialAid.measureTitle || '-'}
              </p>
            </div>
          </div>

          {/* Row 3: Importi con separatori delle migliaia */}
          <div className="grid grid-cols-2 gap-2 bg-blue-50/60 p-2.5 rounded-lg border border-blue-100">
            <div>
              <span className="text-[10px] font-semibold text-slate-600 flex items-center gap-1 mb-0.5">
                <Euro className="w-3 h-3 text-slate-400" />
                Importo Nominale
              </span>
              <p className="font-mono text-xs font-semibold text-slate-800">
                {formatEuro(Number(initialAid.nominalAmount) || 0)}
              </p>
            </div>

            <div>
              <span className="text-[10px] font-bold text-blue-900 flex items-center gap-1 mb-0.5">
                <Euro className="w-3 h-3 text-blue-600" />
                Importo Aiuto (ESL)
              </span>
              <p className="font-mono text-sm font-extrabold text-blue-900">
                {formatEuro(Number(initialAid.eslAmount) || 0)}
              </p>
            </div>
          </div>

          {/* Row 4: Codici Identificativi */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-slate-50 p-1.5 rounded-lg border border-slate-200/80">
              <span className="text-[9px] font-medium text-slate-500 flex items-center gap-1 mb-0.5">
                <Hash className="w-2.5 h-2.5 text-slate-400" />
                Codice COR
              </span>
              <p className="font-mono text-[11px] font-bold text-slate-800 truncate">
                {initialAid.corCode || '-'}
              </p>
            </div>

            <div className="bg-slate-50 p-1.5 rounded-lg border border-slate-200/80">
              <span className="text-[9px] font-medium text-slate-500 flex items-center gap-1 mb-0.5">
                <Hash className="w-2.5 h-2.5 text-slate-400" />
                Codice CAR
              </span>
              <p className="font-mono text-[11px] font-bold text-slate-800 truncate">
                {initialAid.rnaCode || '-'}
              </p>
            </div>

            <div className="bg-slate-50 p-1.5 rounded-lg border border-slate-200/80">
              <span className="text-[9px] font-medium text-slate-500 flex items-center gap-1 mb-0.5">
                <Hash className="w-2.5 h-2.5 text-slate-400" />
                Codice CUP
              </span>
              <p className="font-mono text-[11px] font-bold text-slate-800 truncate">
                {initialAid.cupCode || '-'}
              </p>
            </div>
          </div>

          {/* Note facoltative (se presenti) */}
          {initialAid.notes && (
            <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/80">
              <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1 mb-0.5">
                <Tag className="w-3 h-3 text-slate-400" />
                Note / Riferimenti
              </span>
              <p className="text-[11px] text-slate-700 italic">
                {initialAid.notes}
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-md text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white shadow-2xs transition"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};


