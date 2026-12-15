import React from 'react';
import { 
  FileText, 
  Building2, 
} from 'lucide-react';
import { ChecklistDocumentItem, DocumentAttachedFile } from '../../types';

// Un file con un dataUrl "blob:" (o senza né url né dataUrl) non è mai stato salvato davvero: era
// solo un riferimento temporaneo al browser di chi lo caricava, perso dopo un ricaricamento o su
// un altro dispositivo. Il contenuto non è recuperabile: va ricaricato.
export const isLostFile = (file?: DocumentAttachedFile | null): boolean => {
  if (!file) return false;
  if (file.url) return false;
  if (file.externalId) return false;
  if (file.dataUrl && file.dataUrl.startsWith('data:')) return false;
  return true;
};

// Helper per normalizzare eventuali vecchie categorie nelle due categorie unificate
export const normalizeCategory = (category?: string): 'SOCIETARI' | 'PROGETTO' => {
  if (!category) return 'SOCIETARI';
  const u = category.toUpperCase();
  if (u === 'PROGETTO' || u === 'AGEVOLATIVI' || u === 'BANCARI_PROGETTO' || u === 'FINANZIARI' || u.includes('PROGETTO')) {
    return 'PROGETTO';
  }
  return 'SOCIETARI';
};

// Helper per verificare se un documento ha superato la data di scadenza
export const isDocumentExpired = (expiryDate?: string | null): boolean => {
  if (!expiryDate || !expiryDate.trim()) return false;
  try {
    const cleanDate = expiryDate.trim();
    let expTimestamp: number | null = null;
    
    if (cleanDate.includes('/')) {
      const parts = cleanDate.split('/');
      if (parts.length === 3) {
        // Formato GG/MM/AAAA
        const day = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const year = parseInt(parts[2], 10);
        expTimestamp = new Date(year, month, day, 23, 59, 59).getTime();
      }
    } else if (cleanDate.includes('-')) {
      // Formato AAAA-MM-GG o ISO
      const parts = cleanDate.split('T')[0].split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        expTimestamp = new Date(year, month, day, 23, 59, 59).getTime();
      }
    }

    if (!expTimestamp || isNaN(expTimestamp)) {
      expTimestamp = new Date(cleanDate).getTime();
    }

    if (isNaN(expTimestamp)) return false;
    return expTimestamp < Date.now();
  } catch {
    return false;
  }
};

export const DEFAULT_CHECKLIST_TEMPLATE: Array<Omit<ChecklistDocumentItem, 'notes'>> = [
  // Categoria 1: Documenti societari & anagrafici (registrati a livello aziendale e riproposti ad ogni nuova check-list)
  {
    id: 'doc_visura_camerale',
    key: 'visura_camerale',
    category: 'SOCIETARI',
    title: 'Visura Camerale',
    description: 'Visura camerale ordinaria o storica aggiornata della CCIAA con composizione societaria e poteri di firma.',
    required: true, // Obbligatorio di default (disabilitabile dal consulente)
    requiresSignature: false, // Disabilitato di default (abilitabile dal consulente)
    isMasterCompanyDoc: true,
    status: 'da_compilare',
  },
  {
    id: 'doc_ultimo_bilancio',
    key: 'ultimo_bilancio',
    category: 'SOCIETARI',
    title: 'Ultimo bilancio approvato',
    description: 'Bilancio d\'esercizio dell\'ultimo anno con nota integrativa, verbale di assemblea e ricevuta di deposito telematico.',
    required: true,
    requiresSignature: false,
    isMasterCompanyDoc: true,
    status: 'da_compilare',
  },
  {
    id: 'doc_penultimo_bilancio',
    key: 'penultimo_bilancio',
    category: 'SOCIETARI',
    title: 'Penultimo bilancio approvato',
    description: 'Bilancio dell\'esercizio precedente completo per la valutazione dello storico economico-finanziario.',
    required: true,
    requiresSignature: false,
    isMasterCompanyDoc: true,
    status: 'da_compilare',
  },
  {
    id: 'doc_documento_identita_lr',
    key: 'documento_identita_lr',
    category: 'SOCIETARI',
    title: 'Documento d\'identità del legale rappresentante',
    description: 'Copia fronte/retro in corso di validità della carta d\'identità o passaporto e codice fiscale del legale rappresentante.',
    required: true,
    requiresSignature: false,
    isMasterCompanyDoc: true,
    status: 'da_compilare',
  },
  {
    id: 'doc_polizza_catastrofale',
    key: 'polizza_catastrofale',
    category: 'SOCIETARI',
    title: 'Polizza rischio catastrofale',
    description: 'Contratto di assicurazione contro calamità naturali ed eventi catastrofali stipulato per le immobilizzazioni materiali (L. Bilancio 2024).',
    required: true,
    requiresSignature: false,
    isMasterCompanyDoc: true,
    status: 'da_compilare',
  },

  // Categoria 2: Documenti specifici per il progetto / bando
  // All'apertura di un nuovo progetto la sezione è inizialmente vuota.
  // Il consulente o i suoi collaboratori possono aggiungere documenti personalizzati con bozza, note, firma, ecc.
];

export const CATEGORY_INFO: Record<'SOCIETARI' | 'PROGETTO', { label: string; icon: React.ReactNode; color: string }> = {
  SOCIETARI: {
    label: 'Documenti societari & anagrafici',
    icon: <Building2 className="w-4 h-4 text-blue-600" />,
    color: 'bg-blue-50/80 border-blue-200 text-blue-900',
  },
  PROGETTO: {
    label: 'Documenti specifici per il progetto',
    icon: <FileText className="w-4 h-4 text-emerald-600" />,
    color: 'bg-emerald-50/80 border-emerald-200 text-emerald-900',
  },
};


