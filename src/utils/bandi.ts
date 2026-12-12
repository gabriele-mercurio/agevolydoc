// Bandi ingegnerizzati: check-list modello per fase e modifiche proposte dalle fasi chiuse.
// Funzioni pure (collaudo: npm run check:bandi).
//
// Ogni bando ha un modello per la Domanda, uno per tutte le rendicontazioni intermedie e uno per
// la rendicontazione finale (le fasi "Altro" non hanno modello). Una fase nata da un modello porta,
// su ogni documento, sourceItemId = id del documento del modello: così, quando la fase si chiude,
// si capisce che cosa il tecnico ha aggiunto, tolto o modificato e lo si propone al modello.
import type {
  BandoChange, BandoPhaseKey, BandoProposal, ChecklistCustomTemplateItem, ChecklistDocumentItem, ProjectPhaseType,
} from '../types';

export const BANDO_PHASES: Array<{ key: BandoPhaseKey; label: string }> = [
  { key: 'domanda', label: 'Domanda' },
  { key: 'rendicontazione_intermedia', label: 'Rendicontazioni intermedie' },
  { key: 'rendicontazione_finale', label: 'Rendicontazione finale' },
];

export const bandoPhaseLabel = (key: BandoPhaseKey) => BANDO_PHASES.find(p => p.key === key)?.label || key;

/** Modello del bando da usare per una fase del progetto (nessuno per le fasi "Altro"). */
export function bandoPhaseFor(type?: ProjectPhaseType): BandoPhaseKey | null {
  if (type === 'domanda' || type === 'rendicontazione_intermedia' || type === 'rendicontazione_finale') return type;
  return null;
}

const newItemId = () => 'tpl_item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);

/**
 * Documenti di una check-list come documenti del modello: solo la struttura (titolo, descrizione,
 * categoria, obbligatorio, da firmare, documento societario, istruzioni, bozza). Mai i file
 * caricati o firmati, gli stati, le verifiche o le scadenze, che appartengono all'azienda.
 */
export function templateItemFromChecklistItem(item: ChecklistDocumentItem, id?: string): ChecklistCustomTemplateItem {
  return {
    // Senza id esplicito: quello del documento del modello da cui è nato, altrimenti il suo stesso id
    // (così la fase che diventa modello si riconosce nel modello).
    id: id || item.sourceItemId || item.id || newItemId(),
    ...(item.key ? { key: item.key } : {}),
    category: item.category,
    title: item.title,
    description: item.description || '',
    required: Boolean(item.required),
    requiresSignature: Boolean(item.requiresSignature),
    isMasterCompanyDoc: Boolean(item.isMasterCompanyDoc),
    notes: '',
    ...(item.draftFile ? { draftFile: { ...item.draftFile } } : {}),
  };
}

// Campi che contano per il modello. Le note dei documenti restano fuori: nelle fasi contengono
// anche indicazioni sull'azienda (es. "precaricato dall'archivio aziendale").
const COMPARED: Array<keyof ChecklistCustomTemplateItem> = ['title', 'description', 'category', 'required', 'requiresSignature', 'isMasterCompanyDoc', 'draftFile'];
export const FIELD_LABELS: Record<string, string> = {
  title: 'titolo', description: 'descrizione', category: 'categoria', required: 'obbligatorio',
  requiresSignature: 'da firmare', isMasterCompanyDoc: 'documento societario', draftFile: 'bozza',
};

const norm = (v: unknown) => {
  if (v && typeof v === 'object') {
    const f = v as { name?: string; size?: number; url?: string; dataUrl?: string };
    return `${f.name || ''}|${f.size || ''}|${f.url || (f.dataUrl ? f.dataUrl.length : '')}`;
  }
  if (typeof v === 'string') return v.trim();
  return Boolean(v);
};

/** Il documento del modello a cui corrisponde un documento della fase (se c'è). */
function matchTemplateItem(item: ChecklistDocumentItem, template: ChecklistCustomTemplateItem[]) {
  return template.find(t => item.sourceItemId && t.id === item.sourceItemId) ||
    template.find(t => t.id === item.id) ||
    template.find(t => item.key && t.key && t.key === item.key);
}

/**
 * Differenze tra la check-list di una fase chiusa e il modello del bando per quella fase:
 * documenti aggiunti, tolti e modificati. Senza modello, ogni documento della fase è un'aggiunta.
 */
export function diffChecklistAgainstTemplate(
  items: ChecklistDocumentItem[],
  template: ChecklistCustomTemplateItem[] = []
): BandoChange[] {
  const changes: BandoChange[] = [];
  const matched = new Set<string>();
  let n = 0;
  const changeId = () => `chg_${Date.now().toString(36)}_${(n++).toString(36)}`;

  for (const item of items) {
    const t = matchTemplateItem(item, template);
    if (!t) {
      changes.push({ id: changeId(), kind: 'added', item: templateItemFromChecklistItem(item, newItemId()), status: 'pending' });
      continue;
    }
    matched.add(t.id);
    const after = templateItemFromChecklistItem(item, t.id);
    const fields = COMPARED.filter(f => norm(after[f]) !== norm(t[f]));
    if (fields.length > 0) {
      changes.push({ id: changeId(), kind: 'modified', templateItemId: t.id, item: after, before: t, fields: fields as string[], status: 'pending' });
    }
  }
  for (const t of template) {
    if (!matched.has(t.id)) changes.push({ id: changeId(), kind: 'removed', templateItemId: t.id, before: t, status: 'pending' });
  }
  return changes;
}

/**
 * Applica al modello una modifica accettata. Se il modello nel frattempo è cambiato, la modifica
 * si applica solo se ha ancora senso: un documento già presente non si aggiunge due volte, uno
 * già tolto non si toglie, uno che non c'è più non si modifica.
 */
export function applyChangeToTemplate(template: ChecklistCustomTemplateItem[], change: BandoChange): ChecklistCustomTemplateItem[] {
  switch (change.kind) {
    case 'added': {
      if (!change.item) return template;
      const exists = template.some(t => t.id === change.item!.id ||
        (change.item!.key && t.key === change.item!.key) ||
        t.title.trim().toLowerCase() === change.item!.title.trim().toLowerCase());
      return exists ? template : [...template, change.item];
    }
    case 'removed':
      return template.filter(t => t.id !== change.templateItemId);
    case 'modified':
      return change.item ? template.map(t => (t.id === change.templateItemId ? { ...change.item!, id: t.id } : t)) : template;
  }
}

/** Descrizione breve di una modifica, per l'elenco delle modifiche proposte. */
export function describeChange(change: BandoChange): string {
  switch (change.kind) {
    case 'added': return `Aggiunto "${change.item?.title}"`;
    case 'removed': return `Tolto "${change.before?.title}"`;
    case 'modified': return `Modificato "${change.before?.title}": ${(change.fields || []).map(f => FIELD_LABELS[f] || f).join(', ')}`;
  }
}

/** Firma di una modifica: stesso tipo, stesso documento del modello e stesso titolo. */
const changeSignature = (c: BandoChange) =>
  [c.kind, c.templateItemId || '', (c.item?.title || c.before?.title || '').trim().toLowerCase()].join('|');

/**
 * Toglie dalle nuove modifiche quelle che chi decide ha già ignorato in proposte precedenti della
 * stessa fase: inviando di nuovo (o chiudendo la fase) non si ripropongono.
 */
export function withoutIgnoredChanges(changes: BandoChange[], previous: Array<Pick<BandoProposal, 'changes'>>): BandoChange[] {
  const ignored = new Set(previous.flatMap(p => p.changes.filter(c => c.status === 'ignored').map(changeSignature)));
  return changes.filter(c => !ignored.has(changeSignature(c)));
}
