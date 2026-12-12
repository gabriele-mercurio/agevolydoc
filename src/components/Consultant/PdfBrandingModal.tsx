import React, { useRef, useState } from 'react';
import {
  X,
  Upload,
  Trash2,
  User,
  Phone,
  Mail,
  Save,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  FileText
} from 'lucide-react';
import { AppUser, PdfBrandingData } from '../../types';
import { processPdfLogoFile, ProcessedPdfLogo } from '../../utils/pdfBranding';
import { EDI_LOGO } from '../../utils/brandLogo';

export interface PdfBrandingModalProps {
  user: AppUser;
  /** Intestazione attuale della società. */
  branding?: PdfBrandingData;
  isOpen: boolean;
  onClose: () => void;
  onSave: (branding: PdfBrandingData) => void;
}

export const PdfBrandingModal: React.FC<PdfBrandingModalProps> = ({
  user,
  branding,
  isOpen,
  onClose,
  onSave,
}) => {
  const existing = branding;
  const [name, setName] = useState(existing?.name || '');
  const [phone, setPhone] = useState(existing?.phone || '');
  const [email, setEmail] = useState(existing?.email ?? user.email ?? '');
  const [logo, setLogo] = useState<ProcessedPdfLogo | null>(
    existing?.logoDataUrl && existing.logoFormat
      ? { dataUrl: existing.logoDataUrl, format: existing.logoFormat, aspectRatio: existing.logoAspectRatio || 1 }
      : null
  );
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // consente di ricaricare lo stesso file dopo un errore
    if (!file) return;
    setLogoError(null);
    setIsProcessingLogo(true);
    try {
      const processed = await processPdfLogoFile(file);
      setLogo(processed);
    } catch (err: any) {
      setLogoError(err?.message || 'Impossibile elaborare l\'immagine.');
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMsg('Il nome è obbligatorio.');
      return;
    }

    const branding: PdfBrandingData = {
      name: cleanName,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      logoDataUrl: logo?.dataUrl,
      logoFormat: logo?.format,
      logoAspectRatio: logo?.aspectRatio,
      updatedAt: new Date().toISOString(),
    };

    onSave(branding);
    setSuccessMsg('Personalizzazione PDF salvata con successo.');
  };

  const previewName = name.trim();
  const previewPhone = phone.trim();
  const previewEmail = email.trim();

  return (
    <div
      id="pdf-branding-modal-backdrop"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        id="pdf-branding-modal-container"
        className="bg-[#0B1522] border border-[#253D57] rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden text-slate-100 flex flex-col max-h-[92vh] my-auto animate-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-[#122437] via-[#0E1A29] to-[#0B1522] border-b border-[#1F3349] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#B8862E]/15 border border-[#B8862E]/30 text-[#B8862E] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white">Personalizza PDF</h3>
              <p className="text-xs text-slate-400">
                Mostrata in alto sulla prima pagina di ogni report generato
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
            title="Chiudi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Marchio */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">Marchio (facoltativo)</label>
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl border border-slate-700 bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                {isProcessingLogo ? (
                  <Loader2 className="w-5 h-5 text-slate-500 animate-spin" />
                ) : (
                  <img src={logo?.dataUrl ?? EDI_LOGO.dataUrl} alt="Marchio" className="max-w-full max-h-full object-contain" />
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isProcessingLogo}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1B2F44] hover:bg-[#22384F] text-[#8CB8DE] border border-[#264361] transition cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{logo ? 'Cambia' : 'Carica'} immagine</span>
                  </button>
                  {logo && (
                    <button
                      type="button"
                      onClick={() => { setLogo(null); setLogoError(null); }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-950/60 hover:bg-rose-950 text-rose-300 border border-rose-500/40 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Rimuovi</span>
                    </button>
                  )}
                </div>
                <p className="text-[10.5px] text-slate-500">{logo ? 'Marchio personalizzato.' : 'Senza immagine caricata si usa il logo EDI Consulting.'} PNG o JPEG, max 3 MB. Consigliato: sfondo trasparente, orientamento orizzontale.</p>
                {logoError && <p className="text-[10.5px] text-rose-400">{logoError}</p>}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={handleLogoFileChange}
              />
            </div>
          </div>

          {/* Nome */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Nome <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-[#B8862E] focus:ring-1 focus:ring-[#B8862E] outline-none transition"
                placeholder="Ragione sociale o nome e cognome"
              />
            </div>
          </div>

          {/* Telefono */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">Telefono (facoltativo)</label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-[#B8862E] focus:ring-1 focus:ring-[#B8862E] outline-none transition"
                placeholder="Es. 02 1234567"
              />
            </div>
          </div>

          {/* Email */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">Email (facoltativo)</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-[#B8862E] focus:ring-1 focus:ring-[#B8862E] outline-none transition"
                placeholder="Es. info@studio.it"
              />
            </div>
          </div>

          {/* Anteprima */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">Anteprima intestazione PDF</label>
            <div className="rounded-xl border border-slate-700 bg-white px-3 py-2.5 flex items-center gap-2 overflow-x-auto">
              <img src={logo?.dataUrl ?? EDI_LOGO.dataUrl} alt="Marchio" className="h-5 w-auto object-contain shrink-0" />
              {previewName ? (
                <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <span className="font-bold text-slate-900">{previewName}</span>
                  {previewPhone && (
                    <>
                      <span className="text-slate-300">|</span>
                      <span className="text-slate-600">{previewPhone}</span>
                    </>
                  )}
                  {previewEmail && (
                    <>
                      <span className="text-slate-300">|</span>
                      <span className="text-slate-600">{previewEmail}</span>
                    </>
                  )}
                </div>
              ) : (
                <span className="text-[11px] text-slate-400 italic">Inserisci almeno il nome per vedere l'anteprima</span>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={isProcessingLogo}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#B8862E] hover:bg-[#9E7124] text-slate-950 flex items-center gap-2 transition cursor-pointer shadow-md disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>Salva Personalizzazione</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
