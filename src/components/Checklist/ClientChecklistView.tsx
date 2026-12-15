import React, { useState, useMemo } from 'react';
import { 
  Building2, 
  ClipboardCheck, 
  FileText, 
  Upload, 
  Download, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  KeyRound, 
  ShieldCheck, 
  Lock, 
  Unlock, 
  ChevronRight, 
  FileCode,
  FileCheck,
  Sparkles,
  ExternalLink,
  HelpCircle,
  Eye,
  Trash2,
  RefreshCw
} from 'lucide-react';
import { 
  AppUser, 
  CompanyDocumentChecklist, 
  ChecklistDocumentItem, 
  ChecklistItemStatus,
  DocumentAttachedFile 
} from '../../types';
import { UploadDocumentModal, FileUploadTarget } from './UploadDocumentModal';
import { isLostFile } from './checklistTemplate';
import type { ClientChecklistItemOperation } from '../../firebase';
import { openExternalChecklistFile } from '../../firebase';

interface ClientChecklistViewProps {
  currentUser: AppUser;
  checklists: CompanyDocumentChecklist[];
  onUpdateChecklist: (updated: CompanyDocumentChecklist) => void;
  // Per un cliente reale le modifiche non si scrivono direttamente: passano da qui, e il server le
  // valida (vedi applyClientChecklistItemOperation). Se assente (anteprima del consulente) si usa
  // onUpdateChecklist.
  onClientItemOperation?: (
    updated: CompanyDocumentChecklist,
    operation: ClientChecklistItemOperation
  ) => Promise<{ success: boolean; error?: string }>;
  // Ricontrolla gli accessi del cliente e riapre il collegamento ai fascicoli sul cloud.
  onRetryLoad?: () => Promise<void>;
  onOpenChangePassword?: () => void;
  onExitPreviewMode?: () => void;
  isSimulatedPreview?: boolean;
}

export const ClientChecklistView: React.FC<ClientChecklistViewProps> = ({
  currentUser,
  checklists,
  onUpdateChecklist,
  onClientItemOperation,
  onRetryLoad,
  onOpenChangePassword,
  onExitPreviewMode,
  isSimulatedPreview = false,
}) => {
  const [isRetrying, setIsRetrying] = useState(false);
  const handleRetryLoad = async () => {
    if (!onRetryLoad || isRetrying) return;
    setIsRetrying(true);
    try {
      await onRetryLoad();
    } finally {
      // Il collegamento ai fascicoli si riapre in background: si lascia il tempo di una risposta.
      setTimeout(() => setIsRetrying(false), 4000);
    }
  };
  // Filter checklists accessible to this client (or all if simulated preview)
  // STRICT RULE: A client can ONLY access checklists where their email is enabled or their ID is assigned
  const clientChecklists = useMemo(() => {
    let filtered = checklists;
    if (!isSimulatedPreview && currentUser.role === 'client') {
      const userEmail = (currentUser.email || '').toLowerCase().trim();
      const userAssignedIds = currentUser.assignedChecklistIds || [];

      filtered = checklists.filter(chk => {
        if (!chk || !chk.id) return false;
        const chkEmails = (chk.clientEmails || []).map(e => (e || '').toLowerCase().trim());
        const isEmailAuthorized = chkEmails.includes(userEmail);
        const isIdAssigned = userAssignedIds.includes(chk.id);
        return isEmailAuthorized || isIdAssigned;
      });
    }

    // Deduplicate by ID
    const map = new Map<string, CompanyDocumentChecklist>();
    filtered.forEach(chk => {
      if (chk && chk.id) {
        map.set(chk.id, chk);
      }
    });
    return Array.from(map.values());
  }, [checklists, currentUser, isSimulatedPreview]);

  const [selectedChecklistId, setSelectedChecklistId] = useState<string>(() => {
    return clientChecklists[0]?.id || '';
  });

  // Sync selected checklist if list changes or current selection is invalid
  React.useEffect(() => {
    if (clientChecklists.length > 0) {
      if (!clientChecklists.some(c => c.id === selectedChecklistId)) {
        setSelectedChecklistId(clientChecklists[0].id);
      }
    } else {
      setSelectedChecklistId('');
    }
  }, [clientChecklists, selectedChecklistId]);

  const activeChecklist = useMemo(() => {
    return clientChecklists.find(c => c.id === selectedChecklistId) || clientChecklists[0] || null;
  }, [clientChecklists, selectedChecklistId]);

  const isClosed = activeChecklist?.status === 'chiusa';

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [activeUploadDoc, setActiveUploadDoc] = useState<ChecklistDocumentItem | null>(null);
  const [activeUploadTarget, setActiveUploadTarget] = useState<FileUploadTarget>('uploaded');
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const commitChange = (updated: CompanyDocumentChecklist, operation: ClientChecklistItemOperation) => {
    if (!onClientItemOperation || isSimulatedPreview) {
      onUpdateChecklist(updated);
      return;
    }
    setErrorToast(null);
    onClientItemOperation(updated, operation).then(result => {
      if (!result.success) {
        setSuccessToast(null);
        setErrorToast(result.error || 'Salvataggio non riuscito. Riprova.');
        setTimeout(() => setErrorToast(null), 8000);
      }
    });
  };
  const [deleteModalState, setDeleteModalState] = useState<{
    doc: ChecklistDocumentItem;
    target: 'uploaded' | 'signed';
    fileName: string;
    fileLabel: string;
    restoredState: ChecklistItemStatus;
    stateDisplay: string;
  } | null>(null);

  const items: ChecklistDocumentItem[] = useMemo(() => {
    return activeChecklist?.items || [];
  }, [activeChecklist]);

  // Statistics for client
  const stats = useMemo(() => {
    const total = items.length;
    const verified = items.filter(i => i.status === 'verificato').length;
    const toSign = items.filter(i => i.status === 'da_firmare').length;
    const toVerify = items.filter(i => i.status === 'da_verificare').length;
    const toFill = items.filter(i => i.status === 'da_compilare').length;
    const notApp = items.filter(i => i.status === 'non_applicabile').length;
    const applicable = total - notApp;
    const progressPct = applicable > 0 ? Math.round(((verified + toVerify) / applicable) * 100) : 100;

    return {
      total,
      verified,
      toSign,
      toVerify,
      toFill,
      notApp,
      applicable,
      progressPct,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (statusFilter === 'ALL') return true;
      return item.status === statusFilter;
    });
  }, [items, statusFilter]);

  // Helper date formatter
  const formatDateIt = (dateStr?: string | null) => {
    if (!dateStr) return '';
    if (dateStr.includes('/')) return dateStr;
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  // Handle file upload by client
  const handleSaveUpload = (
    docId: string,
    file: DocumentAttachedFile,
    fileTarget: FileUploadTarget,
    expiryDate?: string,
    notes?: string,
    clientNotes?: string,
    feedback?: string
  ) => {
    if (!activeChecklist || isClosed) return;

    const nextStatus: ChecklistItemStatus = 'da_verificare'; // Automatically goes to 'da_verificare' on upload!

    const updatedItems = items.map(it => {
      if (it.id === docId) {
        if (fileTarget === 'signed' || file.isP7m) {
          return {
            ...it,
            signedFile: file,
            status: nextStatus,
            isVerifiedByConsultant: false,
            clientNotes: clientNotes !== undefined ? clientNotes : it.clientNotes,
            updatedAt: new Date().toISOString(),
          };
        } else {
          return {
            ...it,
            uploadedFile: file,
            status: nextStatus,
            isVerifiedByConsultant: false,
            clientNotes: clientNotes !== undefined ? clientNotes : it.clientNotes,
            updatedAt: new Date().toISOString(),
          };
        }
      }
      return it;
    });

    const updatedChecklist: CompanyDocumentChecklist = {
      ...activeChecklist,
      items: updatedItems,
      updatedAt: new Date().toISOString(),
    };

    commitChange(updatedChecklist, {
      checklistId: activeChecklist.id,
      itemId: docId,
      op: 'upload',
      target: fileTarget === 'signed' || file.isP7m ? 'signed' : 'uploaded',
      file,
      clientNotes,
    });
    const toastMsg = fileTarget === 'signed' || file.isP7m
      ? `File firmato (.p7m) "${file.name}" caricato con successo. È ora in stato "Da verificare" per il consulente.`
      : `Documento "${file.name}" caricato con successo. È ora in stato "Da verificare" per il consulente.`;
    setSuccessToast(toastMsg);
    setTimeout(() => setSuccessToast(null), 4000);
  };

  // Apre il file: da Storage (url) o incorporato (dataUrl). Senza contenuto non si scarica nulla:
  // mai un file sostitutivo.
  const handleDownload = (file: DocumentAttachedFile, title: string) => {
    if (isLostFile(file)) {
      alert(`Il file "${file.name}" di "${title}" non è disponibile: va caricato di nuovo.`);
      return;
    }
    if (file.externalId) {
      if (!activeChecklist) return;
      openExternalChecklistFile(file, file.externalChecklistId || activeChecklist.id).catch(err => alert(err?.message || 'Impossibile aprire il file.'));
    } else if (file.url) {
      window.open(file.url, '_blank', 'noopener,noreferrer');
    } else if (file.dataUrl) {
      const a = document.createElement('a');
      a.href = file.dataUrl;
      a.download = file.name;
      a.click();
    }
  };

  // Initiate file deletion for client view
  const handleInitiateDeleteFile = (
    doc: ChecklistDocumentItem,
    target: 'uploaded' | 'signed',
    e?: React.MouseEvent
  ) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (isClosed) return;

    const isSigned = target === 'signed';
    const fileName = isSigned ? doc.signedFile?.name : doc.uploadedFile?.name;
    const fileLabel = isSigned ? 'il file firmato (.p7m)' : 'il file caricato';

    let restoredState: ChecklistItemStatus = 'da_compilare';
    if (isSigned) {
      if (doc.requiresSignature && (doc.uploadedFile || doc.isVerifiedByConsultant)) {
        restoredState = 'da_firmare';
      } else {
        restoredState = doc.uploadedFile ? 'da_verificare' : 'da_compilare';
      }
    } else {
      restoredState = 'da_compilare';
    }

    const stateDisplay = restoredState === 'da_firmare'
      ? 'Da firmare (.p7m)'
      : restoredState === 'da_verificare'
      ? 'Da verificare'
      : 'Da compilare / Caricare';

    setDeleteModalState({
      doc,
      target,
      fileName: fileName || 'Allegato',
      fileLabel,
      restoredState,
      stateDisplay,
    });
  };

  // Confirm file deletion
  const handleConfirmDeleteFile = () => {
    if (!deleteModalState || !activeChecklist || isClosed) return;
    const { doc, target, restoredState, stateDisplay } = deleteModalState;
    const isSigned = target === 'signed';

    const updatedItems = items.map(it => {
      if (it.id === doc.id) {
        if (isSigned) {
          return {
            ...it,
            signedFile: undefined,
            status: restoredState,
            isVerifiedByConsultant: false,
            updatedAt: new Date().toISOString(),
          };
        } else {
          return {
            ...it,
            uploadedFile: undefined,
            signedFile: undefined,
            status: restoredState,
            isVerifiedByConsultant: false,
            updatedAt: new Date().toISOString(),
          };
        }
      }
      return it;
    });

    const updatedChecklist: CompanyDocumentChecklist = {
      ...activeChecklist,
      items: updatedItems,
      updatedAt: new Date().toISOString(),
    };

    commitChange(updatedChecklist, {
      checklistId: activeChecklist.id,
      itemId: doc.id,
      op: 'delete_file',
      target,
    });
    setDeleteModalState(null);
    setSuccessToast(`File eliminato. Stato ripristinato a "${stateDisplay}".`);
    setTimeout(() => setSuccessToast(null), 4000);
  };

  return (
    <div className="space-y-4">
      {/* Simulation Banner if Consultant is previewing client view */}
      {isSimulatedPreview && (
        <div className="bg-amber-500 text-amber-950 px-4 py-2.5 rounded-xl border border-amber-400 font-medium text-xs flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-amber-900" />
            <span>
              <strong>Modalità Simulazione Portale Clienti:</strong> Stai visualizzando la schermata esattamente come la vede il cliente finale.
            </span>
          </div>
          {onExitPreviewMode && (
            <button
              type="button"
              onClick={onExitPreviewMode}
              className="px-3 py-1 bg-amber-950 text-white rounded-lg hover:bg-black text-[11px] font-bold cursor-pointer transition"
            >
              Torna alla Vista Consulente
            </button>
          )}
        </div>
      )}

      {/* First login mandatory password change warning banner */}
      {currentUser.mustChangePassword && (
        <div className="bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 border border-amber-400/40 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-amber-900">
                Primo Accesso - Imposta la tua Password Personale
              </h4>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Stai utilizzando la password temporanea creata dal tuo consulente. Per motivi di sicurezza, ti invitiamo a impostare una password riservata.
              </p>
            </div>
          </div>
          {onOpenChangePassword && (
            <button
              type="button"
              onClick={onOpenChangePassword}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer shrink-0"
            >
              Cambia Password Ora
            </button>
          )}
        </div>
      )}

      {/* Header Info Card for Client */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-gradient-to-tr from-amber-500 to-amber-600 text-white rounded-xl shadow-xs shrink-0">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Portale Raccolta Documenti Clienti
                </h2>
                <span className="text-[11px] font-bold px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full border border-amber-200">
                  Accesso Riservato
                </span>
                {isClosed && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 bg-slate-800 text-white rounded-full border border-slate-700 flex items-center gap-1 shadow-2xs">
                    <Lock className="w-3 h-3 text-slate-300" />
                    <span>Fascicolo Chiuso</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Azienda: <strong className="text-slate-900">{currentUser.assignedCompanyName || activeChecklist?.companyName || 'La Tua Impresa'}</strong>
                {currentUser.parentConsultantName && (
                  <span className="ml-2 pl-2 border-l border-slate-300">
                    Consulente Referente: <strong className="text-slate-900">{currentUser.parentConsultantName}</strong>
                  </span>
                )}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                Email autorizzata: <span className="text-slate-800 font-semibold">{currentUser.email}</span>
              </p>
            </div>
          </div>

          {/* Checklist Selector if multiple */}
          {clientChecklists.length > 1 && (
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-600 shrink-0">
                Fascicolo:
              </label>
              <select
                value={selectedChecklistId}
                onChange={(e) => setSelectedChecklistId(e.target.value)}
                className="text-xs font-bold px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 outline-hidden focus:ring-2 focus:ring-amber-500"
              >
                {clientChecklists.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.projectName})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Active Checklist Info & Progress bar */}
        {activeChecklist ? (
          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold text-slate-900 text-sm">{activeChecklist.name}</span>
                <span className="text-slate-500 ml-2">({activeChecklist.projectName})</span>
              </div>
              <div className="text-slate-700 font-semibold">
                Stato Avanzamento: <strong className="text-amber-700">{stats.verified + stats.toVerify} di {stats.applicable} documenti completati/trasmessi ({stats.progressPct}%)</strong>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
              <div 
                className={`h-full transition-all duration-500 rounded-full ${
                  stats.progressPct === 100 
                    ? 'bg-emerald-500' 
                    : stats.progressPct >= 50 
                    ? 'bg-amber-500' 
                    : 'bg-blue-600'
                }`}
                style={{ width: `${stats.progressPct}%` }}
              />
            </div>

            {/* Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-center">
                <span className="block text-[10px] font-semibold text-slate-500 uppercase">Da Compilare</span>
                <span className="text-base font-bold text-slate-800">{stats.toFill}</span>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-center">
                <span className="block text-[10px] font-semibold text-amber-700 uppercase">In Verifica</span>
                <span className="text-base font-bold text-amber-800">{stats.toVerify}</span>
              </div>
              <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2.5 text-center">
                <span className="block text-[10px] font-semibold text-indigo-700 uppercase">Da Firmare (.p7m)</span>
                <span className="text-base font-bold text-indigo-800">{stats.toSign}</span>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-center">
                <span className="block text-[10px] font-semibold text-emerald-700 uppercase">Verificati</span>
                <span className="text-base font-bold text-emerald-800">{stats.verified}</span>
              </div>
            </div>

            {/* Fascicolo Chiuso Informational Banner */}
            {isClosed && (
              <div className="p-2.5 bg-slate-900 text-white rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs shadow-xs">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-slate-800 text-amber-400 rounded-lg shrink-0 border border-slate-700">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="font-bold text-white text-xs sm:text-sm flex items-center gap-2">
                    <span>Fascicolo Chiuso</span>
                    <span className="text-[10px] font-normal px-2 py-0.5 bg-slate-800 text-slate-300 rounded-full border border-slate-700">
                      Sola Consultazione
                    </span>
                  </div>
                </div>
                {activeChecklist.closedAt && (
                  <span className="text-[11px] font-mono text-slate-200 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700 shrink-0 self-start sm:self-center">
                    Chiuso il: <strong className="text-white">{formatDateIt(activeChecklist.closedAt)}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-xl flex items-start gap-3">
              <div className="p-2 bg-amber-500 text-white rounded-lg shrink-0 mt-0.5">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-xs font-bold text-amber-950">
                  Nessun Fascicolo Abilitato per questa Email
                </h4>
                <p className="text-xs text-amber-800 leading-relaxed">
                  L'indirizzo email <strong className="font-mono text-amber-950">{currentUser.email}</strong> non è al momento abilitato ad alcun fascicolo documentale. Gli utenti cliente hanno accesso esclusivamente ai fascicoli in cui la propria email è stata inserita e autorizzata dal consulente.
                </p>
                <p className="text-[11px] text-amber-700 pt-1">
                  Se attendi un fascicolo, contatta il tuo referente ({currentUser.parentConsultantName || 'il tuo consulente'}) per abilitare la tua email.
                </p>
                {onRetryLoad && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleRetryLoad}
                      disabled={isRetrying}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-amber-950 bg-white hover:bg-amber-100 disabled:opacity-60 disabled:cursor-not-allowed border border-amber-300 rounded-lg transition cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
                      {isRetrying ? 'Controllo in corso…' : 'Riprova'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {clientChecklists.length === 0 ? null : (
        <>
          {/* Error feedback */}
      {errorToast && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2 animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorToast}</span>
        </div>
      )}

          {/* Success feedback */}
      {successToast && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto text-xs pb-1">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`px-3 py-1.5 rounded-full font-semibold whitespace-nowrap transition cursor-pointer ${
            statusFilter === 'ALL'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          Tutti i Documenti ({items.length})
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('da_compilare')}
          className={`px-3 py-1.5 rounded-full font-semibold whitespace-nowrap transition cursor-pointer ${
            statusFilter === 'da_compilare'
              ? 'bg-slate-800 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          Da Compilare ({stats.toFill})
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('da_firmare')}
          className={`px-3 py-1.5 rounded-full font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
            statusFilter === 'da_firmare'
              ? 'bg-indigo-600 text-white'
              : 'bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Da Firmare Digitalmente ({stats.toSign})</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('da_verificare')}
          className={`px-3 py-1.5 rounded-full font-semibold whitespace-nowrap transition cursor-pointer ${
            statusFilter === 'da_verificare'
              ? 'bg-amber-600 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          In Verifica ({stats.toVerify})
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('verificato')}
          className={`px-3 py-1.5 rounded-full font-semibold whitespace-nowrap transition cursor-pointer ${
            statusFilter === 'verificato'
              ? 'bg-emerald-600 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          Verificati ({stats.verified})
        </button>
      </div>

      {/* Documents List */}
      <div className="space-y-3">
        {filteredItems.map((doc) => {
          const isVerified = doc.status === 'verificato';
          const isToSign = doc.status === 'da_firmare';
          const isToVerify = doc.status === 'da_verificare';
          const isToFill = doc.status === 'da_compilare';

          return (
            <div
              key={doc.id}
              className={`bg-white rounded-xl border transition-all p-4 shadow-2xs ${
                isVerified
                  ? 'border-emerald-200 bg-emerald-50/15'
                  : isToSign
                  ? 'border-indigo-300 bg-indigo-50/20 ring-1 ring-indigo-200'
                  : isToVerify
                  ? 'border-amber-200 bg-amber-50/15'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Info */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">{doc.title}</span>
                    {doc.required && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.2 bg-rose-50 text-rose-700 border border-rose-200 rounded">
                        Obbligatorio
                      </span>
                    )}

                    {/* Status Badge */}
                    {isVerified && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-full flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Verificato & Approvato
                      </span>
                    )}

                    {isToSign && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-100 text-indigo-800 border border-indigo-300 rounded-full flex items-center gap-1 animate-pulse">
                        <ShieldCheck className="w-3 h-3" />
                        Da Firmare (.p7m)
                      </span>
                    )}

                    {isToVerify && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-full flex items-center gap-1">
                        <Clock className="w-3 h-3 text-amber-600" />
                        In Verifica dal Consulente
                      </span>
                    )}

                    {isToFill && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-300 rounded-full">
                        Da Compilare / Caricare
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {doc.description}
                  </p>

                  {/* Draft from consultant - ONLY visible/downloadable BEFORE verification in state da_compilare and ONLY IF checklist is OPEN */}
                  {!isClosed && doc.draftFile && doc.status === 'da_compilare' && !doc.isVerifiedByConsultant && (
                    <div className="flex items-center gap-2 p-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                      <FileCode className="w-4 h-4 text-amber-700 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold">Bozza / Modello fornito dal consulente: </span>
                        <span className="font-mono">{doc.draftFile.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownload(doc.draftFile!, doc.title)}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shrink-0"
                      >
                        <Download className="w-3 h-3" />
                        <span>Scarica Bozza</span>
                      </button>
                    </div>
                  )}

                  {/* Informational banner when closed */}
                  {isClosed && (
                    <div className="flex items-center gap-2 p-2 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-800">
                      <Lock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold">Fascicolo chiuso: </span>
                        <span className="text-[11px] text-slate-600">
                          {doc.uploadedFile || doc.signedFile
                            ? 'Upload e sostituzione disabilitati. È consentito solo il download dei documenti caricati/firmati.'
                            : 'Fascicolo chiuso. Nessun file caricato o disponibile per questo documento.'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Informational banner when verified and waiting for signature */}
                  {!isClosed && isToSign && doc.uploadedFile && (
                    <div className="flex items-center gap-2 p-2 bg-indigo-50/80 border border-indigo-200 rounded-lg text-xs text-indigo-950">
                      <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold text-indigo-900">Documento verificato e pronto per la firma: </span>
                        <span className="text-[11px] text-indigo-800">Scarica il file approvato dal consulente qui sotto, apponi la firma digitale CAdES/PAdES (.p7m) e caricalo.</span>
                      </div>
                    </div>
                  )}

                  {/* Informational banner when completely verified */}
                  {!isClosed && isVerified && (
                    <div className="flex items-center gap-2 p-2 bg-emerald-50/80 border border-emerald-200 rounded-lg text-xs text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold text-emerald-900">Documento Verificato & Convalidato: </span>
                        <span className="text-[11px] text-emerald-800">Pratica completata con successo. Puoi scaricare i file allegati in qualsiasi momento.</span>
                      </div>
                    </div>
                  )}

                  {/* File List (Uploaded File & Signed File) */}
                  {(doc.uploadedFile || doc.signedFile) && (
                    <div className="space-y-1.5 pt-1">
                      {/* Documento non firmato / originale */}
                      {doc.uploadedFile && (
                        <div className="flex items-center justify-between gap-2 p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-800">File {doc.signedFile ? '(non firmato)' : 'caricato'}: </span>
                              <span className="font-mono text-slate-900 truncate">{doc.uploadedFile.name}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDownload(doc.uploadedFile!, doc.title)}
                              className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer"
                              title="Scarica documento"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-600" />
                              <span>Scarica {doc.signedFile ? 'non firmato' : ''}</span>
                            </button>
                            {!isClosed && doc.status !== 'verificato' && (
                              <button
                                type="button"
                                onClick={(e) => handleInitiateDeleteFile(doc, 'uploaded', e)}
                                className="px-2 py-1 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-300 hover:border-rose-200 rounded text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer"
                                title="Elimina file caricato"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                                <span className="hidden sm:inline">Elimina</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Documento firmato digitalmente (.p7m) */}
                      {doc.signedFile && (
                        <div className="flex items-center justify-between gap-2 p-2 bg-indigo-50/80 border border-indigo-200 rounded-lg text-xs text-indigo-950">
                          <div className="flex items-center gap-2 min-w-0">
                            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                            <div className="min-w-0">
                              <span className="font-semibold text-indigo-900">File Firmato (.p7m): </span>
                              <span className="font-mono text-indigo-950 font-bold truncate">{doc.signedFile.name}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDownload(doc.signedFile!, `Firmato_${doc.title}`)}
                              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shadow-2xs"
                              title="Scarica file firmato (.p7m)"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Scarica Firmato (.p7m)</span>
                            </button>
                            {!isClosed && doc.status !== 'verificato' && (
                              <button
                                type="button"
                                onClick={(e) => handleInitiateDeleteFile(doc, 'signed', e)}
                                className="px-2 py-1 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-indigo-200 hover:border-rose-200 rounded text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer"
                                title="Elimina file firmato"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                                <span className="hidden sm:inline">Elimina</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Feedback / Notes from consultant */}
                  {doc.feedback && (
                    <div className="p-2 bg-blue-50 border border-blue-200 rounded-lg text-[11px] text-blue-900">
                      <strong>Nota del Consulente:</strong> {doc.feedback}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-center">
                  {/* If Checklist is CLOSED -> strictly downloads only, no upload/replace */}
                  {isClosed ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {doc.uploadedFile && (
                        <button
                          type="button"
                          onClick={() => handleDownload(doc.uploadedFile!, doc.title)}
                          className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                          title="Scarica documento caricato"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-600" />
                          <span>Scarica {doc.signedFile ? 'non firmato' : 'documento'}</span>
                        </button>
                      )}

                      {doc.signedFile && (
                        <button
                          type="button"
                          onClick={() => handleDownload(doc.signedFile!, `Firmato_${doc.title}`)}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                          title="Scarica documento firmato digitalmente (.p7m)"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Scarica Firmato (.p7m)</span>
                        </button>
                      )}

                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-lg font-bold text-xs">
                        <Lock className="w-3.5 h-3.5 text-slate-500" />
                        <span>Fascicolo chiuso</span>
                      </div>
                    </div>
                  ) : (
                    /* If Checklist is OPEN */
                    <>
                      {/* If state is 'da_firmare' */}
                      {isToSign && (
                        <>
                          {doc.uploadedFile && (
                            <button
                              type="button"
                              onClick={() => handleDownload(doc.uploadedFile!, doc.title)}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-600" />
                              <span>Scarica doc da firmare</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setActiveUploadDoc(doc);
                              setActiveUploadTarget('signed');
                            }}
                            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Carica File Firmato (.p7m)</span>
                          </button>
                        </>
                      )}

                      {/* If state is 'da_compilare' */}
                      {isToFill && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveUploadDoc(doc);
                            setActiveUploadTarget('uploaded');
                          }}
                          className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Carica Documento</span>
                        </button>
                      )}

                      {/* If state is 'da_verificare' */}
                      {isToVerify && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveUploadDoc(doc);
                              setActiveUploadTarget(doc.signedFile ? 'signed' : 'uploaded');
                            }}
                            className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5 text-slate-500" />
                            <span>Sostituisci File</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleInitiateDeleteFile(doc, doc.signedFile ? 'signed' : 'uploaded', e)}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                            title="Elimina file caricato e ripristina lo stato precedente"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            <span>Elimina File</span>
                          </button>
                        </div>
                      )}

                      {/* If state is 'verificato' (Solo Download abilitati, nessun caricamento) */}
                      {isVerified && (
                        <div className="flex flex-wrap items-center gap-2">
                          {doc.uploadedFile && (
                            <button
                              type="button"
                              onClick={() => handleDownload(doc.uploadedFile!, doc.title)}
                              className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                              title="Scarica documento non firmato"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-600" />
                              <span>Scarica {doc.signedFile ? 'non firmato' : 'documento'}</span>
                            </button>
                          )}

                          {doc.signedFile && (
                            <button
                              type="button"
                              onClick={() => handleDownload(doc.signedFile!, `Firmato_${doc.title}`)}
                              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                              title="Scarica documento firmato digitalmente (.p7m)"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Scarica Firmato (.p7m)</span>
                            </button>
                          )}

                          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-bold text-xs">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>Verificato</span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {filteredItems.length === 0 && (
          <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200">
            <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-700">Nessun documento in questa sezione</p>
          </div>
        )}
      </div>
    </>
  )}

      {/* Modal for Client Upload */}
      {activeUploadDoc && (
        <UploadDocumentModal
          isOpen={Boolean(activeUploadDoc)}
          checklistId={activeChecklist?.id || ''}
          onClose={() => {
            setActiveUploadDoc(null);
            setActiveUploadTarget('uploaded');
          }}
          documentItem={activeUploadDoc}
          checklistName={activeChecklist?.name || 'Check-list'}
          isConsultant={false}
          initialTarget={activeUploadTarget}
          onDeleteCurrentFile={() => {
            const target = activeUploadTarget || (activeUploadDoc.signedFile ? 'signed' : 'uploaded');
            handleInitiateDeleteFile(activeUploadDoc, target);
          }}
          onSaveUpload={handleSaveUpload}
        />
      )}

      {/* Modal for Confirming File Deletion in Client View */}
      {deleteModalState && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 border border-slate-200 animate-in fade-in zoom-in duration-150">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            
            <h3 className="text-base font-bold text-slate-900 text-center mb-2">
              Elimina {deleteModalState.fileLabel}
            </h3>
            
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 mb-4 text-xs text-slate-700 space-y-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="font-mono font-semibold text-slate-900 truncate">
                  {deleteModalState.fileName}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 text-slate-600">
                <span>Documento: </span>
                <strong className="text-slate-900">{deleteModalState.doc.title}</strong>
              </div>
              <div className="text-amber-800 bg-amber-50/80 p-2 rounded-lg border border-amber-200">
                <span className="font-semibold">Stato ripristinato: </span>
                <span className="font-bold underline">{deleteModalState.stateDisplay}</span>
              </div>
            </div>

            <p className="text-xs text-slate-500 text-center mb-6">
              Sei sicuro di voler rimuovere questo file? Il documento tornerà nello stato precedente e richiederà un nuovo caricamento.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteModalState(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteFile}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:bg-rose-800 rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Elimina File</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
