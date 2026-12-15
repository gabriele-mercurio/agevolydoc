import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  X, 
  FileCheck, 
  FileText, 
  ShieldCheck, 
  Check, 
  AlertCircle,
  FileCode,
  Download,
  Calendar,
  MessageSquare,
  Trash2,
  Loader2
} from 'lucide-react';
import { ChecklistDocumentItem, DocumentAttachedFile } from '../../types';
import { isLostFile } from './checklistTemplate';
import { uploadChecklistFile, trashChecklistDriveFiles } from '../../firebase';

export type FileUploadTarget = 'draft' | 'uploaded' | 'signed';

interface UploadDocumentModalProps {
  isOpen: boolean;
  checklistId: string; // il file va salvato in Storage sotto checklists/{checklistId}/{itemId}/
  onClose: () => void;
  documentItem: ChecklistDocumentItem | null;
  checklistName: string;
  isConsultant: boolean;
  initialTarget?: FileUploadTarget;
  onDeleteCurrentFile?: () => void;
  onSaveUpload: (
    docId: string,
    file: DocumentAttachedFile,
    fileTarget: FileUploadTarget,
    expiryDate?: string,
    notes?: string,
    clientNotes?: string,
    feedback?: string
  ) => void;
}

export const UploadDocumentModal: React.FC<UploadDocumentModalProps> = ({
  isOpen,
  checklistId,
  onClose,
  documentItem,
  checklistName,
  isConsultant,
  initialTarget,
  onDeleteCurrentFile,
  onSaveUpload,
}) => {
  const isSocietari = documentItem?.category === 'SOCIETARI' || Boolean(documentItem?.isMasterCompanyDoc);

  const getDefaultTarget = (): FileUploadTarget => {
    if (initialTarget) {
      if (!isConsultant && documentItem?.status === 'da_compilare' && initialTarget === 'signed') {
        return 'uploaded';
      }
      return initialTarget;
    }
    if (!isConsultant && documentItem?.status === 'da_compilare') {
      return 'uploaded';
    }
    if (documentItem?.status === 'da_firmare' || (documentItem?.requiresSignature && !documentItem?.signedFile && documentItem?.uploadedFile)) {
      return 'signed';
    }
    if (isConsultant && !isSocietari && !documentItem?.draftFile && documentItem?.status === 'da_compilare') {
      return 'draft';
    }
    return 'uploaded';
  };

  const [uploadMode, setUploadMode] = useState<FileUploadTarget>('uploaded');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileNameInput, setFileNameInput] = useState('');
  const [expiryDateInput, setExpiryDateInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [clientNotesInput, setClientNotesInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isClientInFillState = !isConsultant && documentItem?.status === 'da_compilare';

  useEffect(() => {
    if (documentItem && isOpen) {
      const mode = getDefaultTarget();
      setUploadMode(mode);
      setSelectedFile(null);
      setFileNameInput('');
      setFileError(null);
      // Precompila la scadenza solo se il documento è già caricato: senza file una scadenza
      // eventualmente presente non è attendibile e non va riproposta come dato reale.
      setExpiryDateInput(documentItem.uploadedFile ? (documentItem.expiryDate || '') : '');
      setNotesInput(documentItem.notes || '');
      setClientNotesInput(documentItem.clientNotes || '');
      setFeedbackInput(documentItem.feedback || '');
    }
  }, [documentItem, isOpen, initialTarget]);

  if (!isOpen || !documentItem) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const f = e.target.files[0];
      const isFileP7m = f.name.toLowerCase().endsWith('.p7m');

      // 1. If client is in 'da_compilare' state, strictly block .p7m files
      if (isClientInFillState && isFileP7m) {
        setFileError("Nello stato 'Da compilare/Caricare' non è consentito caricare file firmati digitalmente (.p7m). Si prega di caricare il documento in formato ordinario (PDF, DOCX, ecc.) affinché il consulente possa verificarlo prima della firma.");
        setSelectedFile(null);
        setFileNameInput('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      // 2. If upload mode is 'signed', enforce .p7m extension
      if (uploadMode === 'signed' && !isFileP7m) {
        setFileError('Estensione non consentita: quando è richiesto il caricamento del file firmato sono accettati esclusivamente file con estensione .p7m (es. file.pdf.p7m).');
        setSelectedFile(null);
        setFileNameInput('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      setFileError(null);
      setSelectedFile(f);
      setFileNameInput(f.name);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const f = e.dataTransfer.files[0];
      const isFileP7m = f.name.toLowerCase().endsWith('.p7m');

      // 1. If client is in 'da_compilare' state, strictly block .p7m files
      if (isClientInFillState && isFileP7m) {
        setFileError("Nello stato 'Da compilare/Caricare' non è consentito caricare file firmati digitalmente (.p7m). Si prega di caricare il documento in formato ordinario (PDF, DOCX, ecc.) affinché il consulente possa verificarlo prima della firma.");
        setSelectedFile(null);
        setFileNameInput('');
        return;
      }

      // 2. If upload mode is 'signed', enforce .p7m extension
      if (uploadMode === 'signed' && !isFileP7m) {
        setFileError('Estensione non consentita: quando è richiesto il caricamento del file firmato sono accettati esclusivamente file con estensione .p7m (es. file.pdf.p7m).');
        setSelectedFile(null);
        setFileNameInput('');
        return;
      }

      setFileError(null);
      setSelectedFile(f);
      setFileNameInput(f.name);
    }
  };

  // Scorciatoie data di scadenza
  const handleSetQuickExpiry = (months: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setExpiryDateInput(`${yyyy}-${mm}-${dd}`);
  };

  const [isUploading, setIsUploading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploading) return;
    const finalName = fileNameInput.trim() || selectedFile?.name || (uploadMode === 'signed' ? `${documentItem.title}.pdf.p7m` : `${documentItem.title}.pdf`);
    const isP7m = finalName.toLowerCase().endsWith('.p7m');

    // Strict validation: client in 'da_compilare' state cannot submit .p7m
    if (isClientInFillState && isP7m) {
      setFileError("Nello stato 'Da compilare/Caricare' non è consentito caricare file firmati digitalmente (.p7m). Carica prima il documento non firmato (PDF, DOCX, ecc.) per la verifica del consulente.");
      return;
    }

    // Strict validation: signed mode MUST have .p7m extension
    if (uploadMode === 'signed' && !isP7m) {
      setFileError('Errore di validazione: il file firmato deve obbligatoriamente terminare con l\'estensione .p7m (es. Visura.pdf.p7m).');
      return;
    }

    // Il file va salvato davvero (Firebase Storage), mai un segnaposto: senza un file scelto si
    // aggiornano solo nome/note del file già presente (se esiste ed è un contenuto vero); se non
    // c'è nulla di valido da riproporre, va scelto un file.
    const currentFile = uploadMode === 'draft' ? documentItem.draftFile : uploadMode === 'signed' ? documentItem.signedFile : documentItem.uploadedFile;
    let attached: DocumentAttachedFile;
    if (selectedFile) {
      setIsUploading(true);
      setFileError(null);
      try {
        const stored = await uploadChecklistFile(checklistId, documentItem.id, selectedFile, isConsultant ? 'Consulente' : 'Cliente', isP7m);
        attached = { ...stored, name: finalName };
        // Il file sostituito non serve più: se era sul Drive del consulente va nel cestino (per il
        // cliente lo fa il server dentro l'aggiornamento del documento).
        if (isConsultant && currentFile?.externalId && currentFile.externalId !== stored.externalId) {
          trashChecklistDriveFiles(checklistId, [currentFile]);
        }
      } catch (err: any) {
        const driveIssue = typeof err?.code === 'string' && err.code.startsWith('storage_');
        setFileError(driveIssue ? err.message : `Caricamento del file non riuscito: ${err?.message || 'riprova.'}${err?.code ? ` (${err.code})` : ''}`);
        setIsUploading(false);
        return;
      }
      setIsUploading(false);
    } else if (currentFile && !isLostFile(currentFile)) {
      attached = { ...currentFile, name: finalName };
    } else {
      setFileError('Scegli il file da caricare.');
      return;
    }

    onSaveUpload(
      documentItem.id,
      attached,
      uploadMode,
      expiryDateInput.trim() || undefined,
      notesInput.trim() || undefined,
      clientNotesInput.trim() || undefined,
      feedbackInput.trim() || undefined
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <span className={`p-2 rounded-xl ${
              uploadMode === 'draft' 
                ? 'bg-amber-100 text-amber-800' 
                : uploadMode === 'signed' 
                ? 'bg-indigo-100 text-indigo-800' 
                : 'bg-blue-100 text-blue-800'
            }`}>
              {uploadMode === 'draft' && <FileCode className="w-5 h-5" />}
              {uploadMode === 'signed' && <ShieldCheck className="w-5 h-5" />}
              {uploadMode === 'uploaded' && <Upload className="w-5 h-5" />}
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {uploadMode === 'draft' && 'Carica Bozza / Format per il Cliente'}
                {uploadMode === 'signed' && 'Carica File Firmato Digitalmente (.p7m)'}
                {uploadMode === 'uploaded' && (isConsultant ? 'Carica Documento Definitivo' : 'Carica Documento Richiesto')}
              </h3>
              <p className="text-[11px] text-slate-500 truncate max-w-xs">
                {documentItem.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* Target Selector if applicable */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
            {/* 1. Bozza (Only for Project Documents by Consultant) */}
            {!isSocietari && isConsultant && (
              <button
                type="button"
                onClick={() => { setUploadMode('draft'); setFileError(null); }}
                className={`py-1.5 px-2 rounded-lg font-semibold transition cursor-pointer flex items-center justify-center gap-1 text-[11px] ${
                  uploadMode === 'draft'
                    ? 'bg-white text-amber-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileCode className="w-3.5 h-3.5 text-amber-600" />
                <span>Bozza Format</span>
              </button>
            )}

            {/* 2. File / Documento */}
            <button
              type="button"
              onClick={() => { setUploadMode('uploaded'); setFileError(null); }}
              className={`py-1.5 px-2 rounded-lg font-semibold transition cursor-pointer flex items-center justify-center gap-1 text-[11px] ${
                uploadMode === 'uploaded'
                  ? 'bg-white text-blue-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              } ${isSocietari || isClientInFillState || (!isConsultant && documentItem.status !== 'da_firmare') ? 'col-span-1 sm:col-span-3' : (!isConsultant ? 'col-span-1 sm:col-span-2' : '')}`}
            >
              <FileCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>Documento / File {isClientInFillState ? 'Ordinario (Non Firmato)' : ''}</span>
            </button>

            {/* 3. File Firmato (Hidden for client when in 'da_compilare' state) */}
            {!isClientInFillState && (documentItem.requiresSignature || uploadMode === 'signed' || documentItem.status === 'da_firmare') && (
              <button
                type="button"
                onClick={() => { setUploadMode('signed'); setFileError(null); }}
                className={`py-1.5 px-2 rounded-lg font-semibold transition cursor-pointer flex items-center justify-center gap-1 text-[11px] ${
                  uploadMode === 'signed'
                    ? 'bg-white text-indigo-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                <span>File Firmato (.p7m)</span>
              </button>
            )}
          </div>

          {/* Client in 'da_compilare' state Informative Notice */}
          {isClientInFillState && (
            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-amber-950 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold text-amber-900">Fase 1: Caricamento Documento Non Firmato</div>
                <div className="text-[11px] text-amber-800 leading-relaxed">
                  In questo stato carica il documento ordinario (es. PDF, DOCX, XLSX). <strong>I file firmati digitalmente (.p7m) non sono consentiti</strong> in questa fase: la firma digitale sarà richiesta solo dopo che il consulente avrà verificato e approvato il documento (stato <em>"Da firmare"</em>).
                </div>
              </div>
            </div>
          )}

          {/* Signature info if signed mode */}
          {uploadMode === 'signed' && (
            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-900 text-xs flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">Firma Digitale CAdES (.p7m) Obbligatoria</div>
                <div className="text-[11px] text-indigo-800">
                  Carica il file firmato digitalmente con estensione <strong>.p7m</strong> (es. <em>{documentItem.title.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase()}.pdf.p7m</em>). Il sistema rifiuta qualsiasi file privo di estensione .p7m.
                </div>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {fileError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 text-xs flex items-start gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="font-semibold leading-relaxed">
                {fileError}
              </div>
            </div>
          )}

          {/* Existing File Notice with Delete action */}
          {(() => {
            const currentFile = uploadMode === 'draft' 
              ? documentItem.draftFile 
              : uploadMode === 'signed' 
              ? documentItem.signedFile 
              : documentItem.uploadedFile;
            
            if (!currentFile) return null;
            const lost = isLostFile(currentFile);

            return (
              <div className={`p-3 border rounded-xl flex items-center justify-between gap-3 ${lost ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className={`w-4 h-4 shrink-0 ${lost ? 'text-rose-600' : 'text-blue-600'}`} />
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider block">
                      {lost ? 'File non disponibile (va ricaricato):' : 'File attuale nel documento:'}
                    </span>
                    <span className="font-mono text-xs text-slate-900 font-semibold truncate block" title={currentFile.name}>
                      {currentFile.name}
                    </span>
                  </div>
                </div>
                {onDeleteCurrentFile && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteCurrentFile();
                      onClose();
                    }}
                    className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                    title="Elimina questo file dal documento"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>Elimina File</span>
                  </button>
                )}
              </div>
            );
          })()}

          {/* Drag and drop upload zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${
              fileError
                ? 'border-rose-400 bg-rose-50/40'
                : isDragOver
                ? 'border-amber-500 bg-amber-50/50'
                : 'border-slate-300 hover:border-amber-400 bg-slate-50/50'
            }`}
          >
            <input
              type="file"
              ref={fileInputRef}
              accept={
                uploadMode === 'signed'
                  ? '.p7m,application/pkcs7-mime,application/x-pkcs7-mime'
                  : isClientInFillState
                  ? '.pdf,.doc,.docx,.xls,.xlsx,.zip,.odt,.rtf,.txt,.jpg,.jpeg,.png'
                  : '.pdf,.doc,.docx,.xls,.xlsx,.zip,.odt,.rtf,.txt,.jpg,.jpeg,.png,.p7m'
              }
              onChange={handleFileChange}
              className="hidden"
            />
            <Upload className={`w-8 h-8 mx-auto mb-2 ${uploadMode === 'signed' ? 'text-indigo-600' : 'text-amber-600'}`} />
            <div className="font-bold text-slate-800">
              {uploadMode === 'signed' 
                ? 'Trascina qui il file .p7m oppure clicca per selezionarlo' 
                : 'Trascina qui il file oppure clicca per selezionarlo'}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {uploadMode === 'signed' ? (
                <strong className="text-indigo-700 font-semibold">Consentiti esclusivamente file firmati con estensione .p7m</strong>
              ) : isClientInFillState ? (
                <span>Supportati: PDF, Word (DOCX/DOC), Excel (XLSX), ZIP, Immagini <span className="text-rose-600 font-semibold">(No .p7m)</span></span>
              ) : (
                'Supportati: PDF, DOCX, ZIP, Immagini'
              )}
            </p>
          </div>

          {/* Selected File Name Input */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Nome File {uploadMode === 'signed' && <span className="text-indigo-600">(deve terminare in .p7m)</span>}
            </label>
            <input
              type="text"
              required
              value={fileNameInput}
              onChange={(e) => {
                setFileNameInput(e.target.value);
                if (fileError) setFileError(null);
              }}
              placeholder={uploadMode === 'signed' ? "Es. Atto_Costitutivo_Firmato.pdf.p7m" : "Es. Visura_Camerale_2026.pdf"}
              className={`w-full px-3 py-2 border rounded-lg text-xs font-mono outline-hidden focus:ring-2 ${
                fileError
                  ? 'border-rose-400 focus:ring-rose-500 bg-rose-50/20'
                  : 'border-slate-300 focus:ring-amber-500'
              }`}
            />
          </div>

          {/* Data di Scadenza per Documenti Societari */}
          {isSocietari && uploadMode !== 'draft' && (
            <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-blue-950 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>Data di Scadenza Documento</span>
                </label>
                <span className="text-[10px] text-blue-700">Per monitoraggio validità</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={expiryDateInput}
                  onChange={(e) => setExpiryDateInput(e.target.value)}
                  className="px-3 py-1.5 bg-white border border-blue-300 rounded-lg text-xs font-mono outline-hidden focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => handleSetQuickExpiry(6)}
                    className="px-2 py-1 bg-white hover:bg-blue-100 border border-blue-200 rounded text-blue-800 font-medium transition cursor-pointer"
                  >
                    +6 Mesi
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetQuickExpiry(12)}
                    className="px-2 py-1 bg-white hover:bg-blue-100 border border-blue-200 rounded text-blue-800 font-medium transition cursor-pointer"
                  >
                    +1 Anno
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpiryDateInput('')}
                    className="px-1.5 py-1 text-slate-500 hover:text-slate-700 text-[10px] cursor-pointer"
                  >
                    Nessuna
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Note del Cliente se è il cliente o se presenti */}
          {!isConsultant ? (
            <div>
              <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
                <span>Nota o Messaggio per il Consulente (Facoltativo)</span>
              </label>
              <textarea
                rows={2}
                value={clientNotesInput}
                onChange={(e) => setClientNotesInput(e.target.value)}
                placeholder="Es. Documento rinnovato in data odierna, vedi nota a pagina 2..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
              />
            </div>
          ) : (
            <>
              {/* Note Consulente */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Note / Istruzioni Consulente
                </label>
                <textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Es. Verificare data rilascio, accertarsi della presenza del timbro..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Feedback Consulente */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Commento di Verifica / Richiesta Integrazione (Opzionale)
                </label>
                <input
                  type="text"
                  value={feedbackInput}
                  onChange={(e) => setFeedbackInput(e.target.value)}
                  placeholder="Es. Documento conforme e archiviato, oppure: manca la firma a pagina 3..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </>
          )}

          {/* Footer actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <div>
              {onDeleteCurrentFile && (uploadMode === 'draft' ? documentItem.draftFile : uploadMode === 'signed' ? documentItem.signedFile : documentItem.uploadedFile) && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCurrentFile();
                    onClose();
                  }}
                  className="px-3 py-2 text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Elimina File Esistente</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-slate-600 hover:bg-slate-100 font-semibold rounded-lg cursor-pointer text-xs"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={!fileNameInput.trim() || isUploading}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-50 text-white font-semibold rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1.5 text-xs"
              >
                {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>{isUploading ? 'Caricamento…' : 'Conferma Caricamento'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
