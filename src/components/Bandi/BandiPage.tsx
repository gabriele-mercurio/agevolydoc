import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Check, ExternalLink, Landmark, Link2, Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X,
} from 'lucide-react';
import { AppUser, BandoPhaseKey, BandoProposal, BandoRecord, BandoScheda, BandoTemplate } from '../../types';
import {
  decideBandoChange, fetchIncentiviScheda, saveBando, saveBandoTemplate, subscribeToBandi, subscribeToBandoProposals,
  subscribeToBandoTemplates, updateBandoFields,
} from '../../firebase';
import { hasFullAccess, isStaff } from '../../utils/accessControl';
import { applyChangeToTemplate, BANDO_PHASES, bandoPhaseLabel, describeChange } from '../../utils/bandi';
import { italianDateToIso } from '../../utils/incentiviScheda';
import { BandoTemplateEditor } from './BandoTemplateEditor';

interface BandiPageProps {
  currentUser: AppUser;
}

const fmtIso = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT') : '—');

// Campi della scheda nell'ordine in cui si mostrano.
const SCHEDA_FIELDS: Array<[keyof BandoScheda, string]> = [
  ['openingDate', 'Data apertura'], ['closingDate', 'Data chiusura'], ['notes', 'Note'],
  ['objective', 'Obiettivo - Finalità'], ['supportForm', 'Forma agevolazione'], ['eligibleSpend', 'Spesa ammessa (min-max)'],
  ['grantableAid', 'Agevolazione concedibile (min-max)'], ['eligibleCosts', 'Costi ammessi'], ['subjectType', 'Tipologia soggetto'],
  ['companySize', 'Dimensione'], ['sectors', 'Settore attività'], ['ateco', 'ATECO'], ['regions', 'Regioni'],
  ['municipalities', 'Comuni'], ['specialArea', 'Ambito territoriale speciale'], ['otherFeatures', 'Altre caratteristiche'],
  ['manager', 'Soggetto gestore'], ['allocation', 'Stanziamento'], ['primaryLegalBasis', 'Base normativa primaria'],
  ['secondaryLegalBasis', 'Base normativa secondaria'], ['implementingAct', 'Provvedimento attuativo'],
  ['officialJournal', 'Riferimenti Gazzetta Ufficiale'], ['referenceSite', 'Sito di riferimento'],
  ['rnaCode', 'COD Incentivo RNA'], ['bandoId', 'ID Bando'], ['car', 'CAR'], ['lastUpdate', 'Ultimo aggiornamento della scheda'],
];
const SCHEDA_TEXTS: Array<[keyof BandoScheda, string]> = [["whatIs", "Cos'è"], ['whoFor', 'A chi si rivolge'], ['whatProvides', 'Cosa prevede']];

/**
 * Bandi ingegnerizzati: elenco, caricamento dalle schede di Incentivi Italia, scadenza, check-list
 * modello per fase e modifiche proposte dalle fasi chiuse. Admin e consulenti modificano, i tecnici
 * consultano (scelgono il bando creando un progetto).
 */
export const BandiPage: React.FC<BandiPageProps> = ({ currentUser }) => {
  const canEdit = hasFullAccess(currentUser);
  const actorName = currentUser.name || currentUser.email;
  const [bandi, setBandi] = useState<BandoRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [newModal, setNewModal] = useState<'link' | 'manual' | null>(null);
  // Eliminazione (solo admin): il bando viene nascosto (_deleted), i progetti che lo usano restano.
  const canDelete = currentUser.role === 'admin';
  const [bandoToDelete, setBandoToDelete] = useState<BandoRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const confirmDelete = async () => {
    if (!bandoToDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await updateBandoFields(bandoToDelete.id, { _deleted: true });
      setBandoToDelete(null);
    } catch (e: any) {
      setDeleteError(e?.message || 'Eliminazione non riuscita.');
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => subscribeToBandi(setBandi, currentUser), [currentUser]);

  const selected = bandi.find(b => b.id === selectedId) || null;
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bandi
      .filter(b => !q || b.title.toLowerCase().includes(q) || (b.scheda?.manager || '').toLowerCase().includes(q))
      .sort((a, b) => (b.deadline || '').localeCompare(a.deadline || '') || a.title.localeCompare(b.title, 'it'));
  }, [bandi, search]);

  if (selected) {
    return <BandoDetail bando={selected} canEdit={canEdit} actorName={actorName} currentUser={currentUser} onBack={() => setSelectedId(null)} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-serif font-bold text-[#12202F] flex items-center gap-2">
            <Landmark className="w-5 h-5 text-[#1F3A5F]" /> Bandi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Bandi ingegnerizzati: scheda, scadenza e check-list modello per fase. Creando un progetto si sceglie il bando e le fasi partono dal suo modello.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca bando o gestore" className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#D6DCD4] rounded-lg bg-white outline-hidden focus:ring-2 focus:ring-[#B8862E]" />
          </label>
          {canEdit && (
            <>
              <button type="button" onClick={() => setNewModal('link')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer">
                <Link2 className="w-3.5 h-3.5" /> Nuovo da Incentivi Italia
              </button>
              <button type="button" onClick={() => setNewModal('manual')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Senza scheda
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-[#D6DCD4] overflow-x-auto">
        <table className="w-full text-xs min-w-[40rem]">
          <thead>
            <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-[#D6DCD4]">
              <th className="text-left py-2 px-3">Bando</th>
              <th className="text-left py-2 px-3">Soggetto gestore</th>
              <th className="text-left py-2 px-3">Apertura</th>
              <th className="text-left py-2 px-3">Scadenza</th>
              <th className="text-left py-2 px-3">Check-list modello</th>
              {canDelete && <th className="py-2 px-3" />}
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={canDelete ? 6 : 5} className="py-8 text-center text-slate-400">{bandi.length === 0 ? 'Nessun bando ingegnerizzato.' : 'Nessun bando corrisponde alla ricerca.'}</td></tr>
            )}
            {list.map(b => (
              <tr key={b.id} onClick={() => setSelectedId(b.id)} className="border-t border-slate-100 hover:bg-[#F0F2EF] cursor-pointer">
                <td className="py-2 px-3 font-semibold text-[#12202F]">{b.title}</td>
                <td className="py-2 px-3 text-slate-600">{b.scheda?.manager || '—'}</td>
                <td className="py-2 px-3 font-mono">{b.scheda?.openingDate || '—'}</td>
                <td className="py-2 px-3 font-mono">{fmtIso(b.deadline)}</td>
                <td className="py-2 px-3">
                  <div className="flex flex-wrap gap-1">
                    {BANDO_PHASES.map(p => (
                      <span key={p.key} className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${(b.templatePhases || []).includes(p.key) ? 'bg-[#ECF4EE] text-[#2F5637] border-[#88B792]' : 'bg-slate-50 text-slate-400 border-slate-200'}`}>
                        {p.label}
                      </span>
                    ))}
                  </div>
                </td>
                {canDelete && (
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); setDeleteError(null); setBandoToDelete(b); }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                      title="Elimina il bando"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {bandoToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-rose-700">Eliminare il bando?</h3>
            <p className="text-slate-600">
              <strong className="text-slate-900">{bandoToDelete.title}</strong> sparisce dall'elenco dei bandi, con la sua scheda,
              le check-list modello e le modifiche proposte. I progetti già creati con questo bando restano come sono; le loro
              nuove fasi partiranno dalla check-list di default.
            </p>
            {deleteError && <p className="font-semibold text-rose-700">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={deleting} onClick={() => setBandoToDelete(null)} className="px-3.5 py-2 font-bold text-slate-600 hover:text-slate-900 cursor-pointer disabled:opacity-50">Annulla</button>
              <button type="button" disabled={deleting} onClick={confirmDelete} className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Elimina bando
              </button>
            </div>
          </div>
        </div>
      )}

      {newModal && (
        <NewBandoModal
          mode={newModal}
          currentUser={currentUser}
          existing={bandi}
          onClose={() => setNewModal(null)}
          onCreated={id => { setNewModal(null); setSelectedId(id); }}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------

const NewBandoModal: React.FC<{
  mode: 'link' | 'manual';
  currentUser: AppUser;
  existing: BandoRecord[];
  onClose: () => void;
  onCreated: (id: string) => void;
}> = ({ mode, currentUser, existing, onClose, onCreated }) => {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [scheda, setScheda] = useState<{ scheda: BandoScheda; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetchIncentiviScheda(url);
      if (existing.some(b => b.sourceUrl === res.url)) throw new Error('Questo bando è già nell\'elenco.');
      setScheda(res);
      setTitle(res.scheda.title || '');
    } catch (e: any) {
      setError(e?.message || 'Lettura della scheda non riuscita.');
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!title.trim()) { setError('Indica il titolo del bando.'); return; }
    setBusy(true);
    setError(null);
    const now = new Date().toISOString();
    const bando: BandoRecord = {
      id: 'bando_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      title: title.trim(),
      ...(scheda ? { sourceUrl: scheda.url, scheda: scheda.scheda, schedaReadAt: now, deadline: italianDateToIso(scheda.scheda.closingDate) } : {}),
      templatePhases: [],
      createdAt: now,
      createdById: currentUser.id,
      createdByName: currentUser.name || currentUser.email,
      updatedAt: now,
    };
    try {
      await saveBando(bando);
      onCreated(bando.id);
    } catch (e: any) {
      setError(e?.message || 'Salvataggio non riuscito.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3 text-xs" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">{mode === 'link' ? 'Nuovo bando da Incentivi Italia' : 'Nuovo bando senza scheda'}</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer" aria-label="Chiudi"><X className="w-4 h-4" /></button>
        </div>
        {mode === 'link' && !scheda && (
          <>
            <p className="text-slate-600">Incolla l'indirizzo della scheda del bando su Incentivi Italia.</p>
            <input value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && url.trim()) read(); }} placeholder="https://www.incentivitalia.gov.it/incentivo/115844" className="w-full px-2.5 py-2 border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E] font-mono" autoFocus />
          </>
        )}
        {(mode === 'manual' || scheda) && (
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">Titolo del bando</span>
            <input value={title} onChange={e => setTitle(e.target.value)} className="w-full px-2.5 py-2 border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E]" autoFocus />
          </label>
        )}
        {scheda && (
          <div className="bg-[#F0F2EF] border border-[#D6DCD4] rounded-lg p-2.5 space-y-0.5 text-[11px] text-slate-700">
            <p><strong>Apertura:</strong> {scheda.scheda.openingDate || '—'} · <strong>Chiusura:</strong> {scheda.scheda.closingDate || '—'}</p>
            <p><strong>Forma:</strong> {scheda.scheda.supportForm || '—'} · <strong>Gestore:</strong> {scheda.scheda.manager || '—'}</p>
            <p className="text-slate-500">La scadenza del bando parte dalla data di chiusura: la puoi cambiare dalla scheda del bando.</p>
          </div>
        )}
        {error && <p className="font-semibold text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3.5 py-2 font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Annulla</button>
          {mode === 'link' && !scheda ? (
            <button type="button" disabled={busy || !url.trim()} onClick={read} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B8862E] hover:bg-[#9E7124] text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Leggi la scheda
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={create} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B8862E] hover:bg-[#9E7124] text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Crea bando
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------

const BandoDetail: React.FC<{
  bando: BandoRecord;
  canEdit: boolean;
  actorName: string;
  currentUser: AppUser;
  onBack: () => void;
}> = ({ bando, canEdit, actorName, currentUser, onBack }) => {
  const [templates, setTemplates] = useState<Partial<Record<BandoPhaseKey, BandoTemplate>>>({});
  const [proposals, setProposals] = useState<BandoProposal[]>([]);
  const [phase, setPhase] = useState<BandoPhaseKey>('domanda');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAllScheda, setShowAllScheda] = useState(false);
  // Scadenza: si salva uscendo dal campo (o con Invio) e solo se la data è completa, non a ogni
  // tasto: mentre si scrive l'anno il valore è incompleto e riscriverlo cancellerebbe il giorno.
  const [deadlineDraft, setDeadlineDraft] = useState(bando.deadline || '');
  useEffect(() => { setDeadlineDraft(bando.deadline || ''); }, [bando.deadline]);
  const [editing, setEditing] = useState<{ title: string; scheda: BandoScheda } | null>(null);
  const [confirmRefresh, setConfirmRefresh] = useState(false);

  useEffect(() => subscribeToBandoTemplates(bando.id, setTemplates), [bando.id]);
  useEffect(() => (canEdit ? subscribeToBandoProposals(bando.id, setProposals) : undefined), [bando.id, canEdit]);

  const notify = (ok: boolean, text: string) => { setMessage({ ok, text }); setTimeout(() => setMessage(null), 5000); };
  const run = async (key: string, action: () => Promise<void>, okText?: string) => {
    setBusy(key);
    try {
      await action();
      if (okText) notify(true, okText);
    } catch (e: any) {
      notify(false, e?.message || 'Operazione non riuscita.');
    } finally {
      setBusy(null);
    }
  };

  const saveDeadline = () => {
    const value = deadlineDraft.trim();
    if (value === (bando.deadline || '')) return;
    const valid = /^(19|20)\d{2}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00`).getTime());
    if (value && !valid) {
      notify(false, 'Data di scadenza non valida: indica giorno, mese e anno (es. 30/06/2027).');
      setDeadlineDraft(bando.deadline || '');
      return;
    }
    run('deadline', () => updateBandoFields(bando.id, { deadline: value || undefined }), value ? 'Scadenza salvata.' : 'Scadenza tolta.');
  };

  const saveEdits = () => {
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) { notify(false, 'Il titolo del bando non può essere vuoto.'); return; }
    // Solo i campi compilati: un campo svuotato viene tolto dalla scheda.
    const scheda: BandoScheda = {};
    for (const [k, v] of Object.entries(editing.scheda)) {
      const value = (v || '').trim();
      if (value) scheda[k as keyof BandoScheda] = value;
    }
    // Il titolo è solo nostro: lo segna come "modificato a mano" solo un cambio dei dati della scheda,
    // che "Aggiorna dalla scheda" sostituirebbe (il titolo non lo tocca mai).
    const before = bando.scheda || {};
    const keys = new Set([...Object.keys(before), ...Object.keys(scheda)]) as Set<keyof BandoScheda>;
    const schedaChanged = Array.from(keys).some(k => (before[k] || '') !== (scheda[k] || ''));
    run('edit', async () => {
      await updateBandoFields(bando.id, {
        title,
        scheda,
        ...(schedaChanged ? { schedaEditedAt: new Date().toISOString(), schedaEditedByName: actorName } : {}),
      });
      setEditing(null);
    }, 'Dati del bando salvati.');
  };

  const refreshScheda = () => run('refresh', async () => {
    if (!bando.sourceUrl) return;
    // Rileggere la scheda sovrascrive i suoi dati modificati a mano (mai il titolo del bando): si chiede
    // conferma una volta.
    if (bando.schedaEditedAt && !confirmRefresh) {
      setConfirmRefresh(true);
      return;
    }
    setConfirmRefresh(false);
    const res = await fetchIncentiviScheda(bando.sourceUrl);
    const closingChanged = res.scheda.closingDate !== bando.scheda?.closingDate;
    await updateBandoFields(bando.id, { scheda: res.scheda, schedaReadAt: new Date().toISOString(), schedaEditedAt: undefined, schedaEditedByName: undefined });
    notify(true, closingChanged
      ? `Scheda aggiornata. La data di chiusura è cambiata in ${res.scheda.closingDate || '—'}: controlla la scadenza.`
      : 'Scheda aggiornata da Incentivi Italia.');
  });

  const pendingCount = proposals.reduce((n, p) => n + p.changes.filter(c => c.status === 'pending').length, 0);
  const s = bando.scheda || {};
  const fields = SCHEDA_FIELDS.filter(([k]) => s[k]);
  const shownFields = showAllScheda ? fields : fields.slice(0, 8);

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#1F3A5F] cursor-pointer">
        <ArrowLeft className="w-3.5 h-3.5" /> Tutti i bandi
      </button>

      {/* Intestazione: nome, fonte, scadenza */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-serif font-bold text-[#12202F]">{bando.title}</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Inserito il {new Date(bando.createdAt).toLocaleDateString('it-IT')} da {bando.createdByName}
              {bando.schedaReadAt && ` · scheda letta il ${new Date(bando.schedaReadAt).toLocaleDateString('it-IT')}`}
              {bando.schedaEditedAt && ` · dati modificati il ${new Date(bando.schedaEditedAt).toLocaleDateString('it-IT')}${bando.schedaEditedByName ? ` da ${bando.schedaEditedByName}` : ''}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {bando.sourceUrl && (
              <a href={bando.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA]">
                <ExternalLink className="w-3.5 h-3.5" /> Scheda su Incentivi Italia
              </a>
            )}
            {canEdit && bando.sourceUrl && (
              <button type="button" onClick={refreshScheda} disabled={busy === 'refresh'} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer disabled:opacity-60">
                {busy === 'refresh' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {confirmRefresh ? 'Conferma: sostituisce i dati della scheda modificati a mano (il titolo resta)' : 'Aggiorna dalla scheda'}
              </button>
            )}
            {canEdit && !editing && (
              <button type="button" onClick={() => setEditing({ title: bando.title, scheda: { ...(bando.scheda || {}) } })} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer">
                <Pencil className="w-3.5 h-3.5" /> Modifica dati
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-slate-700">Scadenza</span>
          {canEdit ? (
            <input
              type="date"
              value={deadlineDraft}
              onChange={e => setDeadlineDraft(e.target.value)}
              onBlur={saveDeadline}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveDeadline(); } }}
              disabled={busy === 'deadline'}
              className="px-2 py-1 border border-slate-300 rounded-md font-mono"
            />
          ) : (
            <span className="font-mono">{fmtIso(bando.deadline)}</span>
          )}
          {s.closingDate && italianDateToIso(s.closingDate) !== bando.deadline && (
            <span className="text-[11px] text-slate-500">(data chiusura della scheda: {s.closingDate})</span>
          )}
        </div>
        {message && <p className={`text-xs font-semibold ${message.ok ? 'text-[#2F5637]' : 'text-rose-700'}`}>{message.text}</p>}
      </div>

      {/* Modifica dei dati del bando (nome e campi della scheda) */}
      {editing && (
        <div className="bg-white rounded-xl border-2 border-[#A6BFDC] p-4 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Modifica dei dati del bando</p>
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">Titolo del bando *</span>
            <input value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg outline-hidden focus:ring-2 focus:ring-[#B8862E] font-semibold" />
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2">
            {[...SCHEDA_FIELDS, ...SCHEDA_TEXTS].map(([k, label]) => {
              const long = ['notes', 'eligibleCosts', 'whatIs', 'whoFor', 'whatProvides', 'implementingAct', 'primaryLegalBasis'].includes(k);
              return (
                <label key={k} className={`block space-y-0.5 text-xs ${long ? 'md:col-span-2' : ''}`}>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
                  {long ? (
                    <textarea value={editing.scheda[k] || ''} onChange={e => setEditing({ ...editing, scheda: { ...editing.scheda, [k]: e.target.value } })} rows={k.startsWith('what') || k === 'whoFor' ? 4 : 2} className="w-full px-2 py-1 border border-slate-300 rounded-md outline-hidden focus:ring-2 focus:ring-[#B8862E]" />
                  ) : (
                    <input value={editing.scheda[k] || ''} onChange={e => setEditing({ ...editing, scheda: { ...editing.scheda, [k]: e.target.value } })} placeholder={k === 'openingDate' || k === 'closingDate' ? 'gg/mm/aaaa' : ''} className="w-full px-2 py-1 border border-slate-300 rounded-md outline-hidden focus:ring-2 focus:ring-[#B8862E]" />
                  )}
                </label>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">La scadenza si cambia a parte, qui sopra. Un campo lasciato vuoto viene tolto dalla scheda.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Annulla</button>
            <button type="button" disabled={busy === 'edit'} onClick={saveEdits} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs bg-[#B8862E] hover:bg-[#9E7124] text-white font-bold rounded-lg cursor-pointer disabled:opacity-60">
              {busy === 'edit' && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salva dati
            </button>
          </div>
        </div>
      )}

      {/* Scheda */}
      {bando.scheda && !editing && Object.keys(bando.scheda).length > 0 && (
        <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Scheda del bando</p>
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs">
            {shownFields.map(([k, label]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</dt>
                <dd className="text-slate-800 whitespace-pre-line break-words">
                  {k === 'referenceSite' ? <a href={s[k]} target="_blank" rel="noreferrer" className="text-[#1F3A5F] hover:underline break-all">{s[k]}</a> : s[k]}
                </dd>
              </div>
            ))}
          </dl>
          {fields.length > 8 && (
            <button type="button" onClick={() => setShowAllScheda(v => !v)} className="text-xs font-semibold text-[#1F3A5F] hover:underline cursor-pointer">
              {showAllScheda ? 'Mostra meno' : `Mostra tutti i dati (${fields.length})`}
            </button>
          )}
          {showAllScheda && SCHEDA_TEXTS.filter(([k]) => s[k]).map(([k, label]) => (
            <div key={k} className="text-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
              <p className="text-slate-800 whitespace-pre-line">{s[k]}</p>
            </div>
          ))}
        </div>
      )}

      {/* Check-list modello per fase */}
      <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Check-list modello per fase</p>
        <div className="flex flex-wrap gap-1.5">
          {BANDO_PHASES.map(p => (
            <button key={p.key} type="button" onClick={() => setPhase(p.key)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${phase === p.key ? 'bg-[#1F3A5F] text-white border-[#1F3A5F]' : 'bg-white text-slate-700 border-slate-200 hover:border-[#A6BFDC]'}`}>
              {p.label} {(templates[p.key]?.items.length || 0) > 0 && <span className="opacity-70">({templates[p.key]!.items.length})</span>}
            </button>
          ))}
        </div>
        <BandoTemplateEditor
          bandoId={bando.id}
          uploaderName={actorName}
          phase={phase}
          template={templates[phase]}
          // I modelli (e le loro bozze) li creano e salvano anche i tecnici; dati del bando e
          // modifiche proposte restano ad admin e consulenti.
          canEdit={isStaff(currentUser)}
          onSave={items => saveBandoTemplate(bando.id, { phase, items, updatedAt: new Date().toISOString(), updatedByName: actorName })}
        />
      </div>

      {/* Modifiche proposte dalle fasi chiuse */}
      {canEdit && (
        <div className="bg-white rounded-xl border border-[#D6DCD4] p-4 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Modifiche proposte dalle fasi {pendingCount > 0 && <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 normal-case">{pendingCount} da valutare</span>}
          </p>
          {proposals.length === 0 && <p className="text-xs text-slate-400 italic">Nessuna: compaiono quando si chiude una fase di un progetto di questo bando con documenti diversi dal modello, o prima con "Proponi al modello del bando".</p>}
          {proposals.map(p => (
            <div key={p.id} className="border border-slate-200 rounded-lg p-3 space-y-2">
              <p className="text-xs text-slate-700">
                <strong>{bandoPhaseLabel(p.phase)}</strong> · {p.companyName} — {p.projectTitle}
                <span className="text-slate-500"> · {p.beforeClosing ? 'inviata dalla fase aperta' : 'chiusa'} il {new Date(p.closedAt).toLocaleDateString('it-IT')} da {p.closedByName}{p.technicianNames ? ` · tecnici: ${p.technicianNames}` : ''}</span>
              </p>
              <ul className="space-y-1">
                {p.changes.map(c => (
                  <li key={c.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-[#F0F2EF] rounded-md px-2.5 py-1.5">
                    <span className={c.kind === 'added' ? 'text-[#2F5637]' : c.kind === 'removed' ? 'text-rose-700' : 'text-[#1F3A5F]'}>
                      {describeChange(c)}
                    </span>
                    {c.status === 'pending' ? (
                      <span className="flex gap-1.5 shrink-0">
                        <button type="button" disabled={busy === c.id} onClick={() => run(c.id, () => decideBandoChange(bando.id, p.id, c.id, true, applyChangeToTemplate, actorName), 'Modifica acquisita nel modello.')} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#3C6E47] hover:bg-[#2F5637] text-white cursor-pointer disabled:opacity-60">
                          <Check className="w-3 h-3" /> Acquisisci nel modello
                        </button>
                        <button type="button" disabled={busy === c.id} onClick={() => run(c.id, () => decideBandoChange(bando.id, p.id, c.id, false, applyChangeToTemplate, actorName))} className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-60">
                          Ignora
                        </button>
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {c.status === 'accepted' ? 'Acquisita' : 'Ignorata'}{c.decidedByName ? ` da ${c.decidedByName}` : ''}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
