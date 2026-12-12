import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import { AppUser, CompensationStatement } from '../../types';
import { subscribeToStatements } from '../../firebase';
import { STATEMENT_STATUS_LABELS, STATEMENT_STATUS_STYLE } from './CompensationPage';

const eur = (v?: number) => (typeof v === 'number' ? v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions) : '—');
const itDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('it-IT') : '—');

/** Estratti conto dei compensi emessi all'utente collegato (le bozze non si vedono). */
export const MyStatementsPage: React.FC<{ currentUser: AppUser }> = ({ currentUser }) => {
  const [statements, setStatements] = useState<CompensationStatement[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => subscribeToStatements(list => setStatements(list.filter(s => s.userId === currentUser.id && s.status !== 'bozza')), currentUser), [currentUser]);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-serif font-bold text-[#10275A] flex items-center gap-2">
        <FileText className="w-5 h-5 text-[#1E4A9A]" /> I miei estratti conto
      </h2>
      {statements.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#D5DDEA] p-8 text-center text-sm text-slate-500">Nessun estratto conto.</div>
      ) : (
        <div className="space-y-2">
          {statements.map(s => (
            <div key={s.id} className="bg-white rounded-xl border border-[#D5DDEA]">
              <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left cursor-pointer">
                <span className="flex items-center gap-2">
                  <span className="font-mono font-bold text-[#10275A]">{s.number}</span>
                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATEMENT_STATUS_STYLE[s.status]}`}>{STATEMENT_STATUS_LABELS[s.status]}</span>
                  <span className="text-[11px] text-slate-500">emesso il {itDate(s.issuedAt)}{s.paidAt ? ` · pagato il ${itDate(s.paidAt)}` : ''}</span>
                </span>
                <span className="flex items-center gap-2 font-mono font-bold">{eur(s.total)}{open === s.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</span>
              </button>
              {open === s.id && (
                <div className="px-4 pb-3 overflow-x-auto">
                  <table className="w-full text-xs">
                    <tbody>
                      {(s.items || []).map(i => (
                        <tr key={i.creditId} className="border-t border-slate-100">
                          <td className="py-1.5 pr-2 font-mono whitespace-nowrap align-top">{itDate(i.at)}</td>
                          <td className="py-1.5 pr-2 align-top">{i.contractNumber}<div className="text-[10px] text-slate-500">{i.companyName}{i.projectTitle ? ` · ${i.projectTitle}` : ''}</div></td>
                          <td className="py-1.5 pr-2 align-top">{i.description}</td>
                          <td className="py-1.5 text-right font-mono align-top">{eur(i.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
