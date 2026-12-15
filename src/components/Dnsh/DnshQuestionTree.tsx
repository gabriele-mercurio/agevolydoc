import React from 'react';
import { AlertTriangle, CheckCircle2, Wrench, XCircle } from 'lucide-react';
import { DnshModuleDefinition, DnshQuestion, DnshQuestionOption, getDocRowConditionalKind, getResolutionFlagLabel } from '../../data/dnshSchema';
import { DnshDocumentChecklistRow, DnshDocRowOutcome } from '../../types';

interface DnshQuestionTreeProps {
  module: DnshModuleDefinition;
  answers: Record<string, string>;
  onAnswer: (questionId: string, value: string) => void;
  // Righe della checklist documentale di QUESTO investimento (già filtrate dal chiamante), usate per
  // popolare la colonna sinistra del frame a due colonne con il documento generato da ciascuna
  // domanda e il suo esito corrente.
  checklistRows: DnshDocumentChecklistRow[];
  readOnly?: boolean;
}

const OUTCOME_STYLES: Record<DnshDocRowOutcome, { badge: string; label: string; Icon: React.ElementType }> = {
  conforme: { badge: 'bg-emerald-50 border-emerald-300 text-emerald-900', label: 'Conforme', Icon: CheckCircle2 },
  conforme_con_prescrizione: { badge: 'bg-amber-50 border-amber-300 text-amber-900', label: 'Conforme con prescrizione', Icon: AlertTriangle },
  verifica_tecnica_necessaria: { badge: 'bg-orange-50 border-orange-300 text-orange-900', label: 'Verifica tecnica necessaria', Icon: Wrench },
  potenzialmente_non_conforme: { badge: 'bg-rose-50 border-rose-300 text-rose-900', label: 'Potenzialmente non conforme', Icon: XCircle },
};

// Tra le opzioni di una domanda, individua quella che porta a una riga "Standard" (pienamente
// conforme) e quella che porta a una riga "Condizionale" (documento da raccogliere o verifica
// tecnica da completare) — quando esistono ENTRAMBE ed esattamente una per tipo (nessuna
// ambiguità, es. una domanda con due esiti standard alternativi come una scelta di potenza non
// qualifica), la checklist offre un flag che le commuta direttamente, senza passare dal radio
// button.
function findDocOptions(module: DnshModuleDefinition, question: DnshQuestion) {
  const standardOptions: DnshQuestionOption[] = [];
  const conditionalOptions: DnshQuestionOption[] = [];
  for (const option of question.options) {
    for (const cond of option.activatesDocConditions || []) {
      const row = module.documentRows.find(r => r.condition === cond);
      if (!row) continue;
      if (row.ambito.toLowerCase().startsWith('condizionale')) conditionalOptions.push(option);
      else standardOptions.push(option);
    }
  }
  return {
    standardOption: standardOptions.length === 1 ? standardOptions[0] : undefined,
    conditionalOption: conditionalOptions.length === 1 ? conditionalOptions[0] : undefined,
  };
}

const DocumentCard: React.FC<{
  row: DnshDocumentChecklistRow;
  flagLabel?: string;
  onToggleFlag?: (checked: boolean) => void;
  readOnly?: boolean;
}> = ({ row, flagLabel, onToggleFlag, readOnly }) => {
  const { badge, label, Icon } = OUTCOME_STYLES[row.outcome];
  return (
    <div className={`p-2.5 rounded-lg border text-xs ${badge}`}>
      <div className="flex items-center gap-1.5 font-bold">
        <Icon className="w-3.5 h-3.5 shrink-0" />
        {label}
      </div>
      <p className="mt-1 leading-snug">{row.documento}</p>
      {row.obiettivoDnsh && <p className="mt-0.5 text-[10px] opacity-75">Obiettivo DNSH: {row.obiettivoDnsh}</p>}
      {row.soggettoEmittente && <p className="mt-0.5 text-[10px] opacity-75">Soggetto emittente: {row.soggettoEmittente}</p>}
      {onToggleFlag && (
        <label className={`mt-1.5 flex items-center gap-1.5 ${readOnly ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            checked={row.outcome === 'conforme'}
            disabled={readOnly}
            onChange={(e) => onToggleFlag(e.target.checked)}
          />
          <span className="font-semibold">{flagLabel}</span>
        </label>
      )}
    </div>
  );
};

/**
 * Renderer generico per un modulo DNSH: cammina le domande a partire da rootQuestionIds e, per
 * l'opzione scelta in ciascuna, renderizza ricorsivamente (indentate) le eventuali sotto-domande
 * che quella opzione rende visibili (activatesQuestionIds). Un solo componente per tutti e 5 i
 * moduli, dato che la struttura vive nei dati (src/data/dnshSchema.ts), non nel codice.
 *
 * Ogni domanda che può generare un documento (o un blocco) è renderizzata come frame a due colonne:
 * a sinistra il documento con il suo esito corrente, a destra la domanda stessa — la checklist ha
 * priorità visiva, il questionario resta lo strumento per aggiornarla. Quando la domanda ha sia
 * un'opzione pienamente conforme sia una "da verificare", il documento mostra anche un flag
 * ("Documento raccolto"/"Verifica completata"): spuntarlo o toglierlo CAMBIA direttamente la
 * risposta nel questionario (non è uno stato separato da tenere sincronizzato). Le domande
 * puramente di instradamento (nessun documento/blocco possibile su nessuna opzione) restano a
 * larghezza piena, senza colonna sinistra.
 */
export const DnshQuestionTree: React.FC<DnshQuestionTreeProps> = ({ module, answers, onAnswer, checklistRows, readOnly }) => {
  const renderQuestion = (questionId: string, depth: number): React.ReactNode => {
    const question: DnshQuestion | undefined = module.questions[questionId];
    if (!question) return null;
    const selectedValue = answers[questionId];
    const selectedOption = question.options.find(o => o.value === selectedValue);
    const isDisabled = readOnly;

    const hasPotentialDoc = question.options.some(o => (o.activatesDocConditions && o.activatesDocConditions.length > 0) || o.trigger === 'block');
    const rowsForQuestion = checklistRows.filter(r => r.questionId === questionId);
    const { standardOption, conditionalOption } = hasPotentialDoc ? findDocOptions(module, question) : { standardOption: undefined, conditionalOption: undefined };
    const flagLabel = conditionalOption
      ? getResolutionFlagLabel(module.documentRows.find(r => (conditionalOption!.activatesDocConditions || []).includes(r.condition || '')) || module.documentRows[0])
      : undefined;

    const questionBlock = (
      <div>
        <p className={`text-xs font-semibold mb-1.5 ${isDisabled ? 'text-slate-400' : 'text-slate-800'}`}>{question.text}</p>
        <div className="flex flex-col gap-1.5">
          {question.options.map(option => {
            const isSelected = option.value === selectedValue;
            return (
              <label
                key={option.value}
                className={`flex items-start gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                  isDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
                } ${
                  isSelected
                    ? option.trigger === 'block'
                      ? `bg-rose-50 border-rose-300 text-rose-900 ${isDisabled ? 'opacity-60' : ''}`
                      : `bg-emerald-50 border-emerald-300 text-emerald-900 ${isDisabled ? 'opacity-60' : ''}`
                    : `bg-white border-slate-200 text-slate-700 ${isDisabled ? 'opacity-60' : 'hover:border-slate-300'}`
                }`}
              >
                <input
                  type="radio"
                  className="mt-0.5"
                  name={questionId}
                  checked={isSelected}
                  disabled={isDisabled}
                  onChange={() => onAnswer(questionId, option.value)}
                />
                <span className="flex-1">{option.label}</span>
                {option.trigger === 'block' && (
                  <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                )}
              </label>
            );
          })}
        </div>
      </div>
    );

    const node = (
      <div className={depth > 0 ? 'mt-3 pl-4 border-l-2 border-slate-200' : 'mt-3 first:mt-0'}>
        {hasPotentialDoc ? (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 items-start">
            <div className="lg:col-span-2 lg:order-1">
              {rowsForQuestion.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {rowsForQuestion.map(row => (
                    <DocumentCard
                      key={row.id}
                      row={row}
                      flagLabel={flagLabel}
                      readOnly={readOnly}
                      onToggleFlag={
                        row.outcome !== 'potenzialmente_non_conforme' && standardOption && conditionalOption
                          ? (checked) => onAnswer(questionId, checked ? standardOption.value : conditionalOption.value)
                          : undefined
                      }
                    />
                  ))}
                </div>
              ) : (
                <div className="p-2.5 rounded-lg border border-dashed border-slate-200 text-[11px] text-slate-400 italic">
                  In attesa di una risposta che generi un documento.
                </div>
              )}
            </div>
            <div className="lg:col-span-3 lg:order-2">{questionBlock}</div>
          </div>
        ) : (
          questionBlock
        )}
      </div>
    );

    const subNodes = selectedOption?.activatesQuestionIds?.map(subId => renderQuestion(subId, depth + 1));
    return (
      <React.Fragment key={questionId}>
        {node}
        {subNodes}
      </React.Fragment>
    );
  };

  return <div>{module.rootQuestionIds.map(id => renderQuestion(id, 0))}</div>;
};
