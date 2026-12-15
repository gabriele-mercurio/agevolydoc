import { DnshAssessmentInput, DnshAssessmentResult, DnshCespiteId, DnshCespiteResult, DnshDocRowOutcome, DnshDocumentChecklistRow } from '../types';
import { DNSH_MODULES, DNSH_OBJECTIVES, DnshObjective, getConditionalOutcomeKey, getConditionalOutcomeLabel } from '../data/dnshSchema';

/**
 * Valuta l'ammissibilità di ciascun investimento del progetto (non di ciascuna categoria): se più
 * investimenti appartengono alla stessa categoria A-E, il modulo corrispondente viene camminato una
 * volta per ciascuno, con le proprie risposte indipendenti. Gli investimenti in categoria 'altro'
 * sono esclusi dal check DNSH (nessun modulo previsto) e non compaiono nel risultato.
 *
 * Per ciascun investimento valutato si cammina l'albero di domande del modulo (solo le domande
 * effettivamente raggiunte e risposte, seguendo activatesQuestionIds) raccogliendo i trigger delle
 * opzioni scelte. La checklist documentale viene generata per OGNI domanda risposta, bloccante o
 * meno: un investimento "potenzialmente non conforme" non sparisce dalla checklist, resta
 * tracciabile e migliorabile nelle revisioni successive del progetto cambiando risposta.
 */
export function evaluateDnshAssessment(input: DnshAssessmentInput): DnshAssessmentResult {
  const cespiti: DnshCespiteResult[] = [];
  const documentChecklist: DnshDocumentChecklistRow[] = [];

  const evaluatedInvestments = input.investments.filter(
    (inv): inv is typeof inv & { cespiteId: DnshCespiteId } => inv.cespiteId !== 'altro' && inv.cespiteId !== ''
  );

  for (const investment of evaluatedInvestments) {
    const cespiteId = investment.cespiteId;
    const module = DNSH_MODULES[cespiteId];
    const answers = input.moduleAnswers[investment.id] || {};
    const blockReasons: string[] = [];
    const warnings: string[] = [];
    // Chiave di condizione -> id della domanda che l'ha attivata (ogni riga della tabella
    // documentale ha esattamente una condition, legata a un'unica opzione/domanda).
    const activeDocConditions = new Map<string, string>();

    // Cammina l'albero partendo dalle domande di primo livello, seguendo solo le sotto-domande
    // effettivamente rese visibili dall'opzione scelta nel genitore (una domanda mai raggiunta,
    // perché il genitore non è stato risposto in quel modo, non conta). Una domanda raggiunta ma
    // senza risposta marca il questionario come incompleto: l'interfaccia mostrerà "Questionario da
    // completare" al posto dell'esito, che a questo punto riflette solo le risposte date finora.
    const visited = new Set<string>();
    let questionnaireComplete = true;
    const queue: string[] = [...module.rootQuestionIds];
    while (queue.length > 0) {
      const questionId = queue.shift()!;
      if (visited.has(questionId)) continue;
      visited.add(questionId);

      const question = module.questions[questionId];
      if (!question) continue;
      const answerValue = answers[questionId];
      if (answerValue === undefined) {
        questionnaireComplete = false;
        continue;
      }

      const option = question.options.find(o => o.value === answerValue);
      if (!option) {
        questionnaireComplete = false;
        continue;
      }

      if (option.trigger === 'block' && option.triggerMessage) {
        blockReasons.push(option.triggerMessage);
        documentChecklist.push({
          id: `${investment.id}::block::${questionId}`,
          investmentId: investment.id,
          investmentName: investment.name,
          moduleId: cespiteId,
          questionId,
          outcome: 'potenzialmente_non_conforme',
          documento: option.triggerMessage,
          soggettoEmittente: '',
          obiettivoDnsh: option.obiettivoDnsh || '',
        });
      } else if (option.trigger === 'warning' && option.triggerMessage) {
        warnings.push(option.triggerMessage);
      }
      (option.activatesDocConditions || []).forEach(c => activeDocConditions.set(c, questionId));
      (option.activatesQuestionIds || []).forEach(id => queue.push(id));
    }

    // Una riga documentale (standard o condizionale) genera sempre una voce di checklist per la
    // domanda che l'ha attivata, indipendentemente dall'ammissibilità del cespite. L'esito è
    // interamente derivato dalla risposta scelta: nessun override separato da tenere sincronizzato.
    module.documentRows.forEach(row => {
      const sourceQuestionId = row.condition ? activeDocConditions.get(row.condition) : undefined;
      if (!sourceQuestionId) return;

      const isConditionalRow = row.ambito.toLowerCase().startsWith('condizionale');
      const outcome: DnshDocRowOutcome = isConditionalRow ? getConditionalOutcomeKey(row) : 'conforme';

      documentChecklist.push({
        id: `${investment.id}::${row.id}`,
        investmentId: investment.id,
        investmentName: investment.name,
        moduleId: cespiteId,
        questionId: sourceQuestionId,
        outcome,
        documento: row.documento,
        soggettoEmittente: row.soggettoEmittente,
        obiettivoDnsh: row.obiettivoDnsh,
      });

      if (isConditionalRow) {
        warnings.push(`${getConditionalOutcomeLabel(row)}: ${row.documento}`);
      }
    });

    const admissible = blockReasons.length === 0;
    const allWarnings = Array.from(new Set(warnings));
    const status = blockReasons.length > 0 ? 'non_ammissibile' : allWarnings.length > 0 ? 'condizionato' : 'ammissibile';
    cespiti.push({ investmentId: investment.id, investmentName: investment.name, cespiteId, admissible, status, questionnaireComplete, blockReasons, warnings: allWarnings });
  }

  const hasExclusions = cespiti.some(c => c.status === 'non_ammissibile');
  const hasConditional = cespiti.some(c => c.status === 'condizionato');
  const projectAdmissible = cespiti.length === 0 || cespiti.some(c => c.admissible);

  return { cespiti, projectAdmissible, hasExclusions, hasConditional, documentChecklist };
}

export function getDnshCespiteLabel(cespiteId: DnshCespiteId): string {
  return DNSH_MODULES[cespiteId].label;
}

// Conteggio dei 4 esiti su un insieme di righe della checklist documentale — usato sia a livello di
// intero progetto (tutte le righe) sia a livello di singolo investimento (righe filtrate per id).
export interface DnshOutcomeCounts {
  conforme: number;
  conforme_con_prescrizione: number;
  verifica_tecnica_necessaria: number;
  potenzialmente_non_conforme: number;
}

export function countDnshOutcomes(rows: DnshDocumentChecklistRow[]): DnshOutcomeCounts {
  const counts: DnshOutcomeCounts = { conforme: 0, conforme_con_prescrizione: 0, verifica_tecnica_necessaria: 0, potenzialmente_non_conforme: 0 };
  rows.forEach(row => { counts[row.outcome]++; });
  return counts;
}

// Stato di un singolo obiettivo DNSH nel Report Investimento: 'non_applicabile' se nessuna riga
// della checklist è attribuita a quell'obiettivo (es. "Uso sostenibile delle acque" per un
// investimento IT); altrimenti il peggiore tra i quesiti di quell'obiettivo — un solo
// 'potenzialmente_non_conforme' basta a marcare l'intero obiettivo come tale, coerentemente con
// come lo stato del cespite è già calcolato dal peggior quesito.
export type DnshObjectiveStatus = 'conforme' | 'con_prescrizioni' | 'potenzialmente_non_conforme' | 'non_applicabile';

export function computeObjectiveSummary(rows: DnshDocumentChecklistRow[]): Record<DnshObjective, DnshObjectiveStatus> {
  const summary = {} as Record<DnshObjective, DnshObjectiveStatus>;
  for (const objective of DNSH_OBJECTIVES) {
    const objectiveRows = rows.filter(r => r.obiettivoDnsh === objective);
    if (objectiveRows.length === 0) {
      summary[objective] = 'non_applicabile';
    } else if (objectiveRows.some(r => r.outcome === 'potenzialmente_non_conforme')) {
      summary[objective] = 'potenzialmente_non_conforme';
    } else if (objectiveRows.some(r => r.outcome === 'conforme_con_prescrizione' || r.outcome === 'verifica_tecnica_necessaria')) {
      summary[objective] = 'con_prescrizioni';
    } else {
      summary[objective] = 'conforme';
    }
  }
  return summary;
}
