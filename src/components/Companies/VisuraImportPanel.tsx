import React, { useRef, useState } from 'react';
import { FileText, Upload, Loader2, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { CompanySite, DocumentAttachedFile } from '../../types';
import { parseVisura, VisuraAddress, VisuraData } from '../../utils/visuraParser';

// Dati letti dalla visura che l'utente ha scelto di applicare ai dati anagrafici.
export interface VisuraSelection {
  ateco?: { code: string; description: string };
  pec?: string;
  legalSeat?: VisuraAddress;
  localUnits: VisuraAddress[];
  // Codice fiscale dell'impresa letto dalla visura: si usa solo se nei dati anagrafici manca.
  taxCode?: string;
}

// Visura da conservare al salvataggio (file + date lette dal documento).
export interface PendingVisura {
  file: File;
  issueDate: string;  // ISO
  expiryDate: string; // ISO, emissione + 6 mesi
}

interface VisuraImportPanelProps {
  companyVat: string;
  current: { atecoCode: string; pec: string; sites: CompanySite[] };
  existingVisura?: { file?: DocumentAttachedFile; expiryDate?: string };
  pending: PendingVisura | null;
  onApply: (selection: VisuraSelection, pending: PendingVisura) => void;
}

const MAX_BYTES = 20 * 1024 * 1024;
const normalizeId = (v: string) => v.trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/, '');
const sameText = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');
const formatIt = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : iso || '—');
const addressLine = (a: VisuraAddress | CompanySite) =>
  [a.address, [a.postalCode, a.city].filter(Boolean).join(' '), a.province ? `(${a.province})` : ''].filter(Boolean).join(', ').replace(', (', ' (');
const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const SOURCE_LABELS: Record<string, string> = {
  ateco2025: 'ATECO 2025',
  iva: 'classificazione dichiarata ai fini IVA',
  ateco2007: 'ATECO 2007 (classificazione precedente)',
};

/**
 * Caricamento della visura camerale: legge i dati (solo quelli presenti nel documento), li mostra
 * accanto a quelli attuali e applica solo quelli scelti. Il file viene conservato al salvataggio.
 */
export const VisuraImportPanel: React.FC<VisuraImportPanelProps> = ({ companyVat, current, existingVisura, pending, onApply }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<{ data: VisuraData; file: File } | null>(null);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});

  const handleFile = async (file: File) => {
    setError(null);
    setRead(null);
    if (file.type && file.type !== 'application/pdf') return setError('Carica il PDF della visura camerale.');
    if (file.size > MAX_BYTES) return setError('Il file supera 20 MB.');
    setIsReading(true);
    try {
      const { extractPdfText } = await import('../../utils/pdfText');
      const data = parseVisura(await extractPdfText(file));
      if (!data.issueDate) {
        return setError('Non sembra una visura camerale del Registro Imprese: non trovo la data di estrazione.');
      }
      const target = normalizeId(companyVat);
      if (target && ![data.vatNumber, data.taxCode].filter(Boolean).map(normalizeId).includes(target)) {
        return setError(`La visura è di ${data.companyName || 'un\'altra impresa'} (P.IVA ${data.vatNumber || data.taxCode || '—'}), non di questa azienda.`);
      }
      // Proposte preselezionate: solo i dati presenti nella visura e diversi da quelli attuali.
      const currentSeat = current.sites.find(s => s.type === 'sede_legale');
      const initial: Record<string, boolean> = {};
      if (data.ateco) initial.ateco = data.ateco.code !== current.atecoCode;
      if (data.pec) initial.pec = !sameText(data.pec, current.pec);
      if (data.legalSeat) initial.seat = !currentSeat || !sameText(addressLine(data.legalSeat), addressLine(currentSeat));
      data.localUnits.forEach((u, i) => {
        initial[`unit${i}`] = !current.sites.some(s => sameText(addressLine(s), addressLine(u)));
      });
      setChosen(initial);
      setRead({ data, file });
    } catch (e) {
      console.error('Lettura visura non riuscita:', e);
      setError('Non riesco a leggere il PDF. Verifica che sia la visura scaricata dal Registro Imprese (non una scansione).');
    } finally {
      setIsReading(false);
    }
  };

  const apply = () => {
    if (!read) return;
    const { data, file } = read;
    onApply(
      {
        ateco: chosen.ateco && data.ateco ? { code: data.ateco.code, description: capitalize(data.ateco.description) } : undefined,
        pec: chosen.pec ? data.pec : undefined,
        legalSeat: chosen.seat && data.legalSeat ? data.legalSeat : undefined,
        localUnits: data.localUnits.filter((_, i) => chosen[`unit${i}`]),
        taxCode: data.taxCode || undefined,
      },
      { file, issueDate: data.issueDate, expiryDate: data.expiryDate }
    );
    setRead(null);
  };

  const row = (key: string, label: string, value: React.ReactNode, note?: string) => (
    <label key={key} className="flex items-start gap-2 py-1.5 cursor-pointer">
      <input
        type="checkbox"
        checked={!!chosen[key]}
        onChange={e => setChosen(prev => ({ ...prev, [key]: e.target.checked }))}
        className="mt-0.5 cursor-pointer accent-[#B8862E]"
      />
      <span className="min-w-0">
        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
        <span className="block text-slate-800 break-words">{value}</span>
        {note && <span className="block text-[10px] text-slate-500">{note}</span>}
      </span>
    </label>
  );

  return (
    <section className="space-y-2 p-3 rounded-xl border border-[#EBD3A0] bg-[#F8F3EA]/60">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#1F3A5F]" /> Visura camerale
          </h4>
          <p className="text-[11px] text-slate-600">
            {pending
              ? <>Nuova visura <strong>{pending.file.name}</strong> (emessa il {formatIt(pending.issueDate)}, scade il {formatIt(pending.expiryDate)}): viene conservata al salvataggio.</>
              : existingVisura?.file
                ? <>Visura attuale: scade il <strong>{formatIt(existingVisura.expiryDate)}</strong>.{' '}
                    {existingVisura.file.url && (
                      <a href={existingVisura.file.url} target="_blank" rel="noopener noreferrer" className="text-[#1F3A5F] font-semibold hover:underline inline-flex items-center gap-0.5">
                        Apri <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </>
                : 'Carica la visura: ne leggo ATECO, PEC, sede legale e unità locali, e la metto tra i documenti dei nuovi progetti.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={isReading}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F3E6C8] text-[#1F3A5F] border border-[#A6BFDC] transition cursor-pointer disabled:opacity-60"
        >
          {isReading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          {isReading ? 'Lettura in corso…' : existingVisura?.file || pending ? 'Carica visura aggiornata' : 'Carica visura camerale'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleFile(f); }}
        />
      </div>

      {error && (
        <p className="text-[11px] text-rose-700 font-semibold flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {error}
        </p>
      )}

      {read && (
        <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1 text-xs">
          <p className="text-[11px] text-slate-600 flex items-start gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#3C6E47] shrink-0 mt-px" />
            <span>
              Visura di <strong>{read.data.companyName}</strong>, emessa il {formatIt(read.data.issueDate)} (scade il {formatIt(read.data.expiryDate)}).
              Scegli quali dati usare:
            </span>
          </p>
          <div className="divide-y divide-slate-100">
            {read.data.ateco && row('ateco', 'Codice ATECO', `${read.data.ateco.code} — ${capitalize(read.data.ateco.description)}`,
              `Dalla ${SOURCE_LABELS[read.data.ateco.source]}.`)}
            {read.data.pec && row('pec', 'PEC', read.data.pec)}
            {read.data.legalSeat && row('seat', 'Sede legale', addressLine(read.data.legalSeat),
              current.sites.some(s => s.type === 'sede_legale') ? 'Sostituisce la sede legale attuale.' : undefined)}
            {read.data.localUnits.map((u, i) => row(`unit${i}`, `Unità locale ${u.kind ? `(${u.kind})` : ''}`, addressLine(u)))}
          </div>
          {read.data.expiryDate < new Date().toISOString().slice(0, 10) && (
            <p className="text-[11px] text-amber-800 flex items-start gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px text-amber-600" />
              Questa visura è già scaduta il {formatIt(read.data.expiryDate)}: nei progetti comparirà come scaduta.
            </p>
          )}
          {!read.data.ateco && <p className="text-[11px] text-slate-500">La visura non riporta un codice ATECO.</p>}
          {!read.data.pec && <p className="text-[11px] text-slate-500">La visura non riporta la PEC.</p>}
          <p className="text-[11px] text-slate-500">Il codice destinatario non è nella visura: va chiesto al cliente.</p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setRead(null)} className="px-3 py-1.5 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer">
              Annulla
            </button>
            <button
              type="button"
              onClick={apply}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#B8862E] hover:bg-[#9E7124] text-white cursor-pointer"
            >
              Usa la visura
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
