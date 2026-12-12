import React, { useRef, useState } from 'react';
import { AlertTriangle, Calendar, Download, FileText, FolderOpen, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
import { AppUser, CompanyMasterDocument, DocumentAttachedFile, ManagedCompany } from '../../types';
import {
  attachMasterDocumentToOpenChecklists, isLostFile, openAttachedFile, isRemovedMasterFile, saveCompanyMasterDocuments, uploadCompanyDocumentFile,
} from '../../firebase';

interface CompanyDocumentsModalProps {
  company: ManagedCompany;
  currentUser: AppUser;
  allUsers: AppUser[];
  onClose: () => void;
}

const MAX_BYTES = 25 * 1024 * 1024;
const ACCEPT = '.pdf,.p7m,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.odt,.zip';
const itDate = (iso?: string) => (iso ? new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('it-IT') : '');
const isExpired = (iso?: string) => Boolean(iso) && new Date(`${iso!.slice(0, 10)}T23:59:59`).getTime() < Date.now();
const fileOf = (d: CompanyMasterDocument) => d.file || d.uploadedFile;

/**
 * Documenti societari salvati per l'azienda (anagrafica documentale): scadenza, download e
 * sostituzione. Il file nuovo va in Storage e passa alle fasi aperte dei progetti dell'azienda solo
 * dove quel documento è vuoto o ha un file mai salvato: un file presente non si tocca. Admin e
 * consulenti possono anche eliminare un documento dall'anagrafica.
 */
export const CompanyDocumentsModal: React.FC<CompanyDocumentsModalProps> = ({ company, currentUser, allUsers, onClose }) => {
  const docs = [...(company.masterDocuments || [])].sort((a, b) => a.title.localeCompare(b.title, 'it'));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [expiry, setExpiry] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploaderName = currentUser.name || currentUser.email;
  const canDelete = currentUser.role === 'admin' || currentUser.role === 'consulente';
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Toglie il documento dall'anagrafica: i nuovi progetti non lo ricevono più. Le fasi che lo hanno
  // già lo tengono, e il file in Storage resta perché lo usano ancora.
  const remove = async (d: CompanyMasterDocument) => {
    setBusy(true);
    setMessage(null);
    try {
      // Il file eliminato si ricorda: salvando una fase che lo contiene non torna in anagrafica, e i
      // nuovi progetti non lo riprendono dalle fasi vecchie.
      const f = fileOf(d);
      const removed = [...(company.removedMasterFiles || [])];
      if (f?.name && f.uploadedAt && !isRemovedMasterFile(company, f)) removed.push({ name: f.name, uploadedAt: f.uploadedAt });
      await saveCompanyMasterDocuments(company.id, (company.masterDocuments || []).filter(m => m.id !== d.id), removed);
      setDeletingId(null);
      setMessage({ ok: true, text: `"${d.title}" eliminato dai documenti societari dell'azienda.` });
    } catch (e: any) {
      setMessage({ ok: false, text: `Eliminazione non riuscita${e?.code ? ` (${e.code})` : ''}: riprova.` });
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (d: CompanyMasterDocument) => {
    setEditingId(d.id);
    setNewFile(null);
    setExpiry(d.expiryDate || '');
    setMessage(null);
  };

  const download = (d: CompanyMasterDocument) => {
    const f = fileOf(d);
    if (!f || isLostFile(f)) {
      setMessage({ ok: false, text: `Il file di "${d.title}" non è mai stato salvato: va caricato di nuovo con "Sostituisci".` });
      return;
    }
    openAttachedFile(f, { companyId: company.id })
      .catch(err => setMessage({ ok: false, text: err?.message || `Il file di "${d.title}" non è disponibile.` }));
  };

  const save = async (d: CompanyMasterDocument) => {
    const previous = fileOf(d);
    if (!newFile && (!previous || isLostFile(previous))) {
      setMessage({ ok: false, text: 'Scegli il file da caricare: quello attuale non è disponibile.' });
      return;
    }
    if (newFile && newFile.size > MAX_BYTES) {
      setMessage({ ok: false, text: 'Il file supera i 25 MB.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const key = d.documentKey || d.id.replace(/^mdoc_/, '');
      let file: DocumentAttachedFile | undefined = previous;
      if (newFile) file = await uploadCompanyDocumentFile(company.id, key, newFile, uploaderName);
      const updatedDoc: CompanyMasterDocument = {
        ...d,
        file,
        expiryDate: expiry || undefined,
        isVerified: false,
        updatedAt: new Date().toISOString(),
        ...(newFile ? { notes: `Sostituito nei dati anagrafici da ${uploaderName}` } : {}),
      };
      delete updatedDoc.uploadedFile;
      if (!expiry) delete updatedDoc.expiryDate;
      await saveCompanyMasterDocuments(company.id, (company.masterDocuments || []).map(m => (m.id === d.id ? updatedDoc : m)));
      // Il file nuovo passa solo alle fasi aperte in cui il documento è vuoto o ha un file perso.
      let phases = 0;
      if (newFile && file) {
        phases = await attachMasterDocumentToOpenChecklists(company, key, file, expiry || undefined, currentUser, allUsers)
          .catch(err => { console.error('Aggiornamento delle fasi aperte non riuscito', err); return -1; });
      }
      setEditingId(null);
      setMessage({
        ok: phases >= 0,
        text: newFile
          ? `"${d.title}" sostituito.${phases > 0 ? ` Aggiornato anche in ${phases} ${phases === 1 ? 'fase aperta' : 'fasi aperte'} (da verificare).` : ''}${phases < 0 ? ' Non sono riuscito ad aggiornare le fasi aperte: caricalo da lì.' : ''}`
          : `Scadenza di "${d.title}" ${expiry ? 'aggiornata' : 'tolta'}.`,
      });
    } catch (e: any) {
      setMessage({ ok: false, text: `Salvataggio non riuscito${e?.code ? ` (${e.code})` : ''}: riprova.` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3" onClick={e => { e.stopPropagation(); onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 bg-[#EAF0FA] text-[#1E4A9A] rounded-lg shrink-0"><FolderOpen className="w-4 h-4" /></span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">Documenti societari</h3>
              <p className="text-[11px] text-slate-500 truncate">{company.companyName} · <span className="font-mono">{company.vatNumber}</span></p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer" title="Chiudi"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 text-xs">
          <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={e => { setNewFile(e.target.files?.[0] || null); e.target.value = ''; }} />
          {docs.length === 0 && (
            <p className="text-slate-500 text-center py-8">Nessun documento societario salvato: si aggiungono caricandoli nei progetti dell'azienda (o la visura dai Dati anagrafici).</p>
          )}
          {docs.map(d => {
            const f = fileOf(d);
            const lost = !f || isLostFile(f);
            const editing = editingId === d.id;
            return (
              <div key={d.id} className={`border rounded-lg p-3 space-y-2 ${lost ? 'border-rose-200 bg-rose-50/40' : 'border-[#D5DDEA] bg-white'}`}>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">{d.title}</p>
                    {lost ? (
                      <p className="text-[11px] text-rose-700 font-semibold flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> File non salvato: va caricato di nuovo</p>
                    ) : (
                      <p className="text-[11px] text-slate-600 flex items-center gap-1 truncate"><FileText className="w-3 h-3 shrink-0" /> {f!.name}{f!.uploadedAt ? ` · caricato il ${itDate(f!.uploadedAt)}` : ''}</p>
                    )}
                    {d.expiryDate && (
                      <p className={`text-[11px] font-semibold flex items-center gap-1 ${isExpired(d.expiryDate) ? 'text-rose-700' : 'text-slate-700'}`}>
                        <Calendar className="w-3 h-3" /> {isExpired(d.expiryDate) ? 'Scaduto il' : 'Scadenza:'} {itDate(d.expiryDate)}
                      </p>
                    )}
                  </div>
                  {!editing && deletingId !== d.id && (
                    <div className="flex gap-1.5 shrink-0">
                      {!lost && (
                        <button type="button" onClick={() => download(d)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold bg-white border border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
                          <Download className="w-3.5 h-3.5" /> Scarica
                        </button>
                      )}
                      <button type="button" onClick={() => startEdit(d)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold bg-white border border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
                        <RefreshCw className="w-3.5 h-3.5" /> {lost ? 'Carica' : 'Sostituisci'}
                      </button>
                      {canDelete && (
                        <button type="button" onClick={() => { setDeletingId(d.id); setEditingId(null); setMessage(null); }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer" title="Elimina dai documenti societari dell'azienda">
                          <Trash2 className="w-3.5 h-3.5" /> Elimina
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {deletingId === d.id && (
                  <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 space-y-2">
                    <p className="text-rose-800">
                      Eliminare <strong>{d.title}</strong> dai documenti societari dell'azienda? I nuovi progetti non lo riceveranno più;
                      le fasi dei progetti che lo hanno già lo tengono.
                    </p>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => remove(d)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-60">
                        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Elimina
                      </button>
                      <button type="button" disabled={busy} onClick={() => setDeletingId(null)} className="px-3 py-1.5 font-semibold text-slate-600 cursor-pointer">Annulla</button>
                    </div>
                  </div>
                )}

                {editing && (
                  <div className="bg-[#F1F4F9] border border-[#D5DDEA] rounded-lg p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold bg-white border border-[#A9BEE3] text-[#1E4A9A] hover:bg-[#EEF4FD] cursor-pointer">
                        Scegli il file
                      </button>
                      <span className="text-slate-600 truncate">{newFile ? newFile.name : lost ? 'nessun file scelto' : 'nessun file nuovo: si cambia solo la scadenza'}</span>
                    </div>
                    <label className="inline-flex items-center gap-2">
                      <span className="font-semibold text-slate-700">Scadenza</span>
                      <input type="date" value={expiry} onChange={e => setExpiry(e.target.value)} className="px-2 py-1 border border-slate-300 rounded-md font-mono" />
                      {expiry && <button type="button" onClick={() => setExpiry('')} className="text-[11px] text-slate-500 hover:underline cursor-pointer">nessuna</button>}
                    </label>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => save(d)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold bg-[#2F6FD8] hover:bg-[#265DBA] text-white cursor-pointer disabled:opacity-60">
                        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salva
                      </button>
                      <button type="button" disabled={busy} onClick={() => setEditingId(null)} className="px-3 py-1.5 font-semibold text-slate-600 cursor-pointer">Annulla</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {message && <p className={`font-semibold ${message.ok ? 'text-[#2F5637]' : 'text-rose-700'}`}>{message.text}</p>}
          <p className="text-[11px] text-slate-500 pt-1">
            Un file sostituito qui vale per i nuovi progetti e passa alle fasi aperte solo dove quel documento è vuoto o ha un file non salvato (in "Da verificare"). I documenti già caricati nei progetti, verificati o no, e le fasi chiuse non cambiano.
          </p>
        </div>
      </div>
    </div>
  );
};
