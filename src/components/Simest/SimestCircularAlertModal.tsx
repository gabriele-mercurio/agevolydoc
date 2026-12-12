import React, { useState } from 'react';
import { AlertTriangle, FileText, ExternalLink, CheckCircle2, Loader2 } from 'lucide-react';
import { SimestCircularChange } from '../../firebase';

export interface SimestCircularAlertModalProps {
  changes: SimestCircularChange[];
  onAcknowledge: (measureIds: string[]) => Promise<void>;
}

export const SimestCircularAlertModal: React.FC<SimestCircularAlertModalProps> = ({
  changes,
  onAcknowledge,
}) => {
  const [isAcknowledging, setIsAcknowledging] = useState(false);

  if (changes.length === 0) return null;

  const handleAcknowledge = async () => {
    setIsAcknowledging(true);
    try {
      await onAcknowledge(changes.map(c => c.measureId));
    } finally {
      setIsAcknowledging(false);
    }
  };

  return (
    <div
      id="simest-circular-alert-backdrop"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
    >
      <div
        id="simest-circular-alert-container"
        className="bg-[#0B1D47] border border-[#244690] rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden text-slate-100 flex flex-col max-h-[92vh] my-auto animate-in zoom-in-95 duration-150"
      >
        <div className="p-4 sm:p-5 bg-gradient-to-r from-[#12306E] via-[#0C2455] to-[#0B1D47] border-b border-[#1A3A7C] flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              {changes.length === 1 ? 'Una circolare SIMEST è cambiata' : `${changes.length} circolari SIMEST sono cambiate`}
            </h3>
            <p className="text-xs text-slate-400">
              SIMEST ha pubblicato una nuova versione del documento ufficiale
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5">
          {changes.map(change => (
            <a
              key={change.measureId}
              href={change.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 p-3 rounded-xl border border-slate-700 bg-slate-950 hover:border-[#2F6FD8]/50 transition group"
            >
              <FileText className="w-4 h-4 text-[#8FB4F0] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">{change.title}</div>
                <div className="text-[10.5px] text-slate-500">
                  {new Date(change.lastChangedAt).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-slate-500 group-hover:text-[#8FB4F0] shrink-0" />
            </a>
          ))}
        </div>

        <div className="p-4 sm:p-5 border-t border-[#1C3C7E] flex justify-end shrink-0">
          <button
            type="button"
            onClick={handleAcknowledge}
            disabled={isAcknowledging}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#2F6FD8] hover:bg-[#265DBA] text-slate-950 flex items-center gap-2 transition cursor-pointer shadow-md disabled:opacity-60"
          >
            {isAcknowledging ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>Ho preso visione</span>
          </button>
        </div>
      </div>
    </div>
  );
};
