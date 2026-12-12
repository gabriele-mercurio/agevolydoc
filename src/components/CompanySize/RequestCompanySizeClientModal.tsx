import React, { useMemo, useState } from 'react';
import { X, Send, Mail, UserRound, Loader2, AlertTriangle } from 'lucide-react';
import { AppUser, ManagedCompany } from '../../types';

export type CompanySizeRequestRecipient =
  | { mode: 'existing'; userId: string }
  | { mode: 'new'; email: string; name?: string };

interface RequestCompanySizeClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  company: ManagedCompany;
  users: AppUser[];
  currentUser: AppUser;
  hasExistingAnalysis: boolean;
  onSubmit: (recipient: CompanySizeRequestRecipient, requestType: 'nuovo' | 'aggiornamento') => Promise<boolean>;
}

const NEW_CLIENT_OPTION = '__new__';
const CONTACT_PREFIX = 'contact:';

export const RequestCompanySizeClientModal: React.FC<RequestCompanySizeClientModalProps> = ({
  isOpen,
  onClose,
  company,
  users,
  currentUser,
  hasExistingAnalysis,
  onSubmit,
}) => {
  const [selectedValue, setSelectedValue] = useState<string>('');
  const [newEmail, setNewEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestType: 'nuovo' | 'aggiornamento' = hasExistingAnalysis ? 'aggiornamento' : 'nuovo';

  // Clienti già registrati per questa azienda
  const existingClients = useMemo(() => {
    const normalizeVat = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
    const compVat = normalizeVat(company.vatNumber || company.applicant?.vatNumber);
    return users
      .filter(u => u.role === 'client' && normalizeVat(u.assignedCompanyVat) === compVat)
      .sort((a, b) => (a.email || '').localeCompare(b.email || ''));
  }, [users, company]);

  // Contatti dei dati anagrafici con email, non ancora registrati come clienti di questa azienda:
  // proposti come destinatari (il cliente viene creato con il nome del contatto).
  const contactOptions = useMemo(() => {
    const clientEmails = new Set(existingClients.map(u => (u.email || '').toLowerCase()));
    return (company.contacts || []).filter(c => c.email && !clientEmails.has(c.email.toLowerCase()));
  }, [company.contacts, existingClients]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    setError(null);
    let recipient: CompanySizeRequestRecipient;
    if (selectedValue === NEW_CLIENT_OPTION) {
      const cleanEmail = newEmail.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
        setError('Inserisci un indirizzo email valido.');
        return;
      }
      recipient = { mode: 'new', email: cleanEmail };
    } else if (selectedValue.startsWith(CONTACT_PREFIX)) {
      const contact = contactOptions.find(c => c.id === selectedValue.slice(CONTACT_PREFIX.length));
      if (!contact?.email) {
        setError('Contatto non trovato.');
        return;
      }
      // Se l'email appartiene già a un cliente registrato (anche di un'altra azienda), si usa quello.
      const registered = users.find(u => u.role === 'client' && (u.email || '').toLowerCase() === contact.email!.toLowerCase());
      recipient = registered
        ? { mode: 'existing', userId: registered.id }
        : { mode: 'new', email: contact.email.toLowerCase(), name: contact.name };
    } else if (selectedValue) {
      recipient = { mode: 'existing', userId: selectedValue };
    } else {
      setError('Seleziona un cliente esistente o inserisci un nuovo indirizzo email.');
      return;
    }

    setIsSubmitting(true);
    try {
      const success = await onSubmit(recipient, requestType);
      if (!success) {
        setError('Non è stato possibile inviare la richiesta. Riprova.');
        return;
      }
      onClose();
    } catch (err) {
      setError('Si è verificato un errore durante l\'invio della richiesta.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-4 py-3 border-b border-slate-200/90 flex items-center justify-between bg-slate-50/90">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-[#12202F] text-[#B8862E] rounded-lg">
              <Send className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {requestType === 'nuovo' ? 'Richiedi Nuovo Calcolo al Cliente' : 'Richiedi Aggiornamento al Cliente'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition cursor-pointer"
            title="Chiudi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          <p className="text-slate-600">
            Il cliente riceverà un invito ad accedere a EdiGest e compilare autonomamente il Calcolo
            Dimensione d'Impresa per <strong className="text-slate-900">{company.companyName}</strong>.
            Finché la richiesta è in corso, il calcolo resterà in sola lettura dal tuo lato.
          </p>

          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Destinatario
            </label>
            <select
              value={selectedValue}
              onChange={e => { setSelectedValue(e.target.value); setError(null); }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition cursor-pointer bg-white"
            >
              <option value="">-- Seleziona un cliente --</option>
              {existingClients.length > 0 && (
                <optgroup label="Clienti già registrati">
                  {existingClients.map(u => (
                    <option key={u.id} value={u.id}>{u.name && u.name !== u.email.split('@')[0] ? `${u.name} — ${u.email}` : u.email}</option>
                  ))}
                </optgroup>
              )}
              {contactOptions.length > 0 && (
                <optgroup label="Contatti dell'azienda">
                  {contactOptions.map(c => (
                    <option key={c.id} value={CONTACT_PREFIX + c.id}>{c.name}{c.role ? ` (${c.role})` : ''} — {c.email}</option>
                  ))}
                </optgroup>
              )}
              <option value={NEW_CLIENT_OPTION}>+ Nuovo cliente (nuovo indirizzo email)</option>
            </select>
          </div>

          {selectedValue === NEW_CLIENT_OPTION && (
            <div className="space-y-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                <Mail className="w-3 h-3 text-slate-400" /> Indirizzo Email del Cliente
              </label>
              <input
                type="email"
                value={newEmail}
                onChange={e => { setNewEmail(e.target.value); setError(null); }}
                placeholder="cliente@esempio.it"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:border-[#1F3A5F] focus:ring-1 focus:ring-[#1F3A5F]/30 outline-none transition"
              />
            </div>
          )}

          {selectedValue.startsWith(CONTACT_PREFIX) && (
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <UserRound className="w-3.5 h-3.5" />
              Il contatto riceverà l'invito ad accedere a EdiGest come cliente di questa azienda.
            </div>
          )}

          {selectedValue && selectedValue !== NEW_CLIENT_OPTION && !selectedValue.startsWith(CONTACT_PREFIX) && (
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <UserRound className="w-3.5 h-3.5" />
              Il cliente esistente riceverà un invito ad accedere con le credenziali che già possiede.
            </div>
          )}

          {error && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span className="font-medium">{error}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200/90 bg-slate-50/60 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 rounded-lg transition cursor-pointer disabled:opacity-50"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !selectedValue}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#3C6E47] hover:bg-[#2F5637] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {requestType === 'nuovo' ? 'Richiedi Nuovo Calcolo' : 'Richiedi Aggiornamento del Calcolo'}
          </button>
        </div>
      </div>
    </div>
  );
};
