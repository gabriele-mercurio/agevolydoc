import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, FileCode, Loader2, Plus, RotateCcw, Save, Trash2, Upload } from 'lucide-react';
import { BandoPhaseKey, BandoTemplate, ChecklistCustomTemplateItem } from '../../types';
import { uploadBandoDraftFile } from '../../firebase';
import { DEFAULT_CHECKLIST_TEMPLATE, normalizeCategory } from '../Checklist/checklistTemplate';
import { templateItemFromChecklistItem } from '../../utils/bandi';

interface BandoTemplateEditorProps {
  bandoId: string;
  uploaderName: string;
  phase: BandoPhaseKey;
  template?: BandoTemplate;
  canEdit: boolean;
  onSave: (items: ChecklistCustomTemplateItem[]) => Promise<void>;
}

const newId = () => 'tpl_item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
const CATEGORIES: Array<{ id: 'SOCIETARI' | 'PROGETTO'; label: string }> = [
  { id: 'SOCIETARI', label: 'Documenti societari' },
  { id: 'PROGETTO', label: 'Documenti di progetto' },
];

/** Check-list modello di un bando per una fase: documenti, in ordine, modificabili da admin e consulenti. */
// Bozze: gli stessi formati che il consulente può caricare nei progetti.
const DRAFT_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.odt,.ods,.rtf,.txt,.zip';
const MAX_DRAFT_BYTES = 20 * 1024 * 1024;

export const BandoTemplateEditor: React.FC<BandoTemplateEditorProps> = ({ bandoId, uploaderName, phase, template, canEdit, onSave }) => {
  const draftInput = useRef<HTMLInputElement>(null);
  const [draftTarget, setDraftTarget] = useState<string | null>(null);   // documento a cui va la bozza
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [items, setItems] = useState<ChecklistCustomTemplateItem[]>(template?.items || []);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Il modello salvato cambia (altro utente o modifica acquisita): si ricarica se non ci sono modifiche in corso.
  useEffect(() => {
    if (!dirty) setItems(template?.items || []);
  }, [template, dirty]);
  useEffect(() => { setDirty(false); setError(null); }, [phase]);

  const change = (next: ChecklistCustomTemplateItem[]) => { setItems(next); setDirty(true); };
  const update = (id: string, patch: Partial<ChecklistCustomTemplateItem>) => change(items.map(i => (i.id === id ? { ...i, ...patch } : i)));
  const move = (index: number, delta: number) => {
    const next = [...items];
    const [it] = next.splice(index, 1);
    next.splice(index + delta, 0, it);
    change(next);
  };

  const save = async () => {
    if (items.some(i => !i.title.trim())) { setError('Ogni documento deve avere un titolo.'); return; }
    setSaving(true);
    setError(null);
    try {
      await onSave(items.map(i => ({ ...i, title: i.title.trim(), description: (i.description || '').trim() })));
      setDirty(false);
    } catch (e: any) {
      setError(e?.message || 'Salvataggio non riuscito.');
    } finally {
      setSaving(false);
    }
  };

  const pickDraft = (itemId: string) => {
    setDraftTarget(itemId);
    draftInput.current?.click();
  };

  // La bozza va subito in Storage; nel modello entra salvando ("Salva modello").
  const uploadDraft = async (file: File) => {
    const itemId = draftTarget;
    setDraftTarget(null);
    if (!itemId) return;
    if (file.size > MAX_DRAFT_BYTES) { setError('La bozza supera i 20 MB.'); return; }
    setUploadingId(itemId);
    setError(null);
    try {
      const draftFile = await uploadBandoDraftFile(bandoId, file, uploaderName);
      setItems(prev => prev.map(i => (i.id === itemId ? { ...i, draftFile } : i)));
      setDirty(true);
    } catch (e: any) {
      setError(`Caricamento della bozza non riuscito${e?.code ? ` (${e.code})` : ''}.`);
    } finally {
      setUploadingId(null);
    }
  };

  const openDraft = (it: ChecklistCustomTemplateItem) => {
    const f = it.draftFile;
    if (f?.url) window.open(f.url, '_blank', 'noopener,noreferrer');
    else if (f?.dataUrl) {
      const a = document.createElement('a');
      a.href = f.dataUrl;
      a.download = f.name;
      a.click();
    }
  };

  const startFromDefault = () => change(DEFAULT_CHECKLIST_TEMPLATE.map(d => templateItemFromChecklistItem({ ...d, notes: '' }, newId())));

  if (!canEdit && items.length === 0) {
    return <p className="text-xs text-slate-500 italic py-4 text-center">Nessuna check-list modello per questa fase: i progetti partono dalla check-list di default.</p>;
  }

  return (
    <div className="space-y-3">
      <input
        ref={draftInput}
        type="file"
        accept={DRAFT_ACCEPT}
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) uploadDraft(file);
          else setDraftTarget(null);
        }}
      />
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {items.length === 0 && (
            <button type="button" onClick={startFromDefault} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> Parti dalla check-list di default
            </button>
          )}
          <button type="button" onClick={() => change([...items, { id: newId(), category: 'PROGETTO', title: '', description: '', required: true }])} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Aggiungi documento
          </button>
          <div className="ml-auto flex items-center gap-2">
            {dirty && <span className="text-[11px] font-semibold text-amber-700">Modifiche non salvate</span>}
            <button type="button" disabled={!dirty || saving} onClick={save} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#2F6FD8] hover:bg-[#265DBA] text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Salva modello
            </button>
          </div>
        </div>
      )}
      {error && <p className="text-xs font-semibold text-rose-700">{error}</p>}
      {template?.updatedAt && !dirty && (
        <p className="text-[11px] text-slate-500">
          {items.length} documenti · aggiornato il {new Date(template.updatedAt).toLocaleDateString('it-IT')}{template.updatedByName ? ` da ${template.updatedByName}` : ''}
        </p>
      )}

      {CATEGORIES.map(cat => {
        const list = items.map((it, index) => ({ it, index })).filter(({ it }) => normalizeCategory(it.category) === cat.id);
        if (list.length === 0) return null;
        return (
          <div key={cat.id} className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{cat.label}</p>
            {list.map(({ it, index }) => (
              <div key={it.id} className="bg-white border border-[#D5DDEA] rounded-lg p-2.5 space-y-1.5">
                {canEdit ? (
                  <>
                    <div className="flex items-start gap-2">
                      <input value={it.title} onChange={e => update(it.id, { title: e.target.value })} placeholder="Titolo del documento" className="flex-1 min-w-0 px-2 py-1 text-xs font-semibold border border-slate-200 rounded-md outline-hidden focus:ring-2 focus:ring-[#2F6FD8]" />
                      <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className="p-1 text-slate-400 hover:text-[#1E4A9A] disabled:opacity-30 cursor-pointer" title="Sposta su"><ArrowUp className="w-3.5 h-3.5" /></button>
                      <button type="button" disabled={index === items.length - 1} onClick={() => move(index, 1)} className="p-1 text-slate-400 hover:text-[#1E4A9A] disabled:opacity-30 cursor-pointer" title="Sposta giù"><ArrowDown className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => change(items.filter(i => i.id !== it.id))} className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer" title="Togli dal modello"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                    <textarea value={it.description || ''} onChange={e => update(it.id, { description: e.target.value })} rows={2} placeholder="Descrizione / istruzioni per il cliente" className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded-md outline-hidden focus:ring-2 focus:ring-[#2F6FD8]" />
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                      <select value={normalizeCategory(it.category)} onChange={e => update(it.id, { category: e.target.value as 'SOCIETARI' | 'PROGETTO' })} className="px-1.5 py-0.5 border border-slate-200 rounded-md bg-white">
                        {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                      </select>
                      <label className="inline-flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={it.required} onChange={e => update(it.id, { required: e.target.checked })} className="accent-[#1E4A9A]" /> Obbligatorio</label>
                      <label className="inline-flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={Boolean(it.requiresSignature)} onChange={e => update(it.id, { requiresSignature: e.target.checked })} className="accent-[#1E4A9A]" /> Da firmare</label>
                      {uploadingId === it.id ? (
                        <span className="inline-flex items-center gap-1 text-slate-600"><Loader2 className="w-3 h-3 animate-spin" /> Caricamento bozza…</span>
                      ) : it.draftFile ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5 text-slate-600">
                          <FileCode className="w-3 h-3 text-[#1E4A9A]" /> Bozza: <strong className="font-semibold">{it.draftFile.name}</strong>
                          <button type="button" onClick={() => openDraft(it)} className="inline-flex items-center gap-0.5 text-[#1E4A9A] hover:underline cursor-pointer"><Download className="w-3 h-3" /> scarica</button>
                          <button type="button" onClick={() => pickDraft(it.id)} className="text-[#1E4A9A] hover:underline cursor-pointer">sostituisci</button>
                          <button type="button" onClick={() => update(it.id, { draftFile: undefined })} className="text-rose-600 hover:underline cursor-pointer">togli</button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => pickDraft(it.id)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-dashed border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
                          <Upload className="w-3 h-3" /> Carica bozza
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-slate-900">{it.title}</p>
                    {it.description && <p className="text-[11px] text-slate-600">{it.description}</p>}
                    <p className="text-[10px] text-slate-500">
                      {it.required ? 'Obbligatorio' : 'Facoltativo'}{it.requiresSignature ? ' · da firmare' : ''}
                      {it.draftFile && (
                        <> · <button type="button" onClick={() => openDraft(it)} className="inline-flex items-center gap-0.5 text-[#1E4A9A] hover:underline cursor-pointer"><Download className="w-3 h-3" /> bozza: {it.draftFile.name}</button></>
                      )}
                    </p>
                  </>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
};
