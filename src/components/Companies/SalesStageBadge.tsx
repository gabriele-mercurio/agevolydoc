import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { SalesStage } from '../../types';
import { NO_STAGE_BADGE, SALES_STAGES, salesStageInfo } from '../../utils/salesFunnel';

interface SalesStageBadgeProps {
  stage?: SalesStage;
  /** Se presente la label è un menu per cambiare fase (solo admin e consulenti). */
  onChange?: (stage: SalesStage) => void;
  changedTitle?: string;
}

/** Label colorata della fase del funnel di vendita. */
export const SalesStageBadge: React.FC<SalesStageBadgeProps> = ({ stage, onChange, changedTitle }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const info = salesStageInfo(stage);
  const classes = `inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${info ? info.badge : NO_STAGE_BADGE}`;
  const text = info ? info.label : 'Fase non indicata';

  useEffect(() => {
    if (!isOpen) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isOpen]);

  if (!onChange) {
    return <span className={classes} title={changedTitle}>{text}</span>;
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); setIsOpen(v => !v); }}
        className={`${classes} cursor-pointer hover:brightness-95`}
        title={changedTitle ? `${changedTitle} · clicca per cambiare fase` : 'Clicca per indicare la fase del funnel di vendita'}
      >
        {text} <ChevronDown className="w-3 h-3" />
      </button>
      {isOpen && (
        <div className="absolute left-0 top-full mt-1 z-30 w-40 bg-white border border-[#D6DCD4] rounded-lg shadow-lg py-1">
          {SALES_STAGES.map(s => (
            <button
              key={s.id}
              type="button"
              onClick={e => {
                e.stopPropagation();
                setIsOpen(false);
                if (s.id !== stage) onChange(s.id);
              }}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[#F0F2EF] cursor-pointer"
            >
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${s.badge}`}>{s.label}</span>
              {s.id === stage && <Check className="w-3.5 h-3.5 text-[#1F3A5F]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
