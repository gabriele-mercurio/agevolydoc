import React, { useState } from 'react';
import { X, IdCard, MapPin, UserRound, Plus, Trash2, Save, AlertTriangle, Loader2, FolderOpen, Send, CheckCircle2 } from 'lucide-react';
import { AppUser, BeneficialOwner, CompanyContact, CompanyMasterDocument, CompanySite, CompanySiteType, DocumentAttachedFile, ManagedCompany } from '../../types';
import { AtecoPicker } from './AtecoPicker';
import { VisuraImportPanel, PendingVisura, VisuraSelection } from './VisuraImportPanel';
import { uploadCompanyDocumentFile, attachMasterDocumentToOpenChecklists, createManagedUser } from '../../firebase';
import { AccessLinkModal, AccessLinkNotice } from '../common/AccessLinkModal';
import { clientCompanies } from '../../utils/accessControl';
import { hasClientAccessed } from '../common/ClientAccessMark';
import { CompanyDocumentsModal } from './CompanyDocumentsModal';
import { BeneficialOwnersSection } from './BeneficialOwnersSection';
import { cleanBeneficialOwners } from '../../utils/beneficialOwners';

interface CompanyRegistryModalProps {
  company: ManagedCompany;
  currentUser: AppUser;
  allUsers: AppUser[];
  onSave: (company: ManagedCompany) => void;
  onClose: () => void;
}

// Chiave del documento societario "Visura Camerale" nei modelli dei progetti (checklistTemplate).
const VISURA_KEY = 'visura_camerale';

const REGIONS = [
  'Abruzzo', 'Basilicata', 'Calabria', 'Campania', 'Emilia-Romagna', 'Friuli-Venezia Giulia', 'Lazio',
  'Liguria', 'Lombardia', 'Marche', 'Molise', 'Piemonte', 'Puglia', 'Sardegna', 'Sicilia', 'Toscana',
  'Trentino-Alto Adige', 'Umbria', "Valle d'Aosta", 'Veneto',
];

const SITE_TYPES: Record<CompanySiteType, string> = { sede_legale: 'Sede legale', unita_locale: 'Unità locale' };

const newId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const inputClass =
  'w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white outline-hidden focus:ring-2 focus:ring-[#B8862E] focus:border-[#B8862E]';
const labelClass = 'block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1';

/**
 * Dati anagrafici di un'azienda: ATECO, PEC, codice destinatario, sedi, contatti e titolari effettivi. Non sono
 * richiesti alla creazione della card; si aggiungono e modificano qui. I contatti con email sono
 * proposti negli inviti ai clienti (Dimensione d'Impresa, Rating MCC, Progetti).
 */
export const CompanyRegistryModal: React.FC<CompanyRegistryModalProps> = ({ company, currentUser, allUsers, onSave, onClose }) => {
  const uploaderName = currentUser.name || currentUser.email || 'Utente';
  const [atecoCode, setAtecoCode] = useState(company.atecoCode && company.atecoCode !== 'Non trovato' ? company.atecoCode : '');
  const [atecoDescription, setAtecoDescription] = useState(company.atecoDescription || '');
  const [pec, setPec] = useState(company.pec || '');
  const [recipientCode, setRecipientCode] = useState(company.recipientCode || '');
  const [fiscalCode, setFiscalCode] = useState(company.fiscalCode || company.applicant?.fiscalCode || '');
  const [sites, setSites] = useState<CompanySite[]>(company.sites || []);
  const [contacts, setContacts] = useState<CompanyContact[]>(company.contacts || []);
  const [owners, setOwners] = useState<BeneficialOwner[]>(company.beneficialOwners || []);
  const [error, setError] = useState<string | null>(null);
  const [pendingVisura, setPendingVisura] = useState<PendingVisura | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showDocuments, setShowDocuments] = useState(false);
  // Invito dei contatti come utenti cliente (accedono alla Dashboard dell'azienda).
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [inviteMessage, setInviteMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [accessLinks, setAccessLinks] = useState<AccessLinkNotice[]>([]);
  const userByEmail = (email?: string) => {
    const e = (email || '').trim().toLowerCase();
    return e ? allUsers.find(u => (u.email || '').toLowerCase() === e) : undefined;
  };
  const inviteContact = async (contact: CompanyContact) => {
    const email = (contact.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setInviteMessage({ ok: false, text: "Indica un'email valida per il contatto." }); return; }
    setInvitingId(contact.id);
    setInviteMessage(null);
    try {
      const result = await createManagedUser({
        email,
        name: contact.name.trim() || email.split('@')[0],
        role: 'client',
        assignedCompanyVat: (company.vatNumber || company.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, ''),
        assignedCompanyName: company.companyName,
        inviteContext: `Dashboard di ${company.companyName}`,
      });
      if (result.accessLink) setAccessLinks([{ email, link: result.accessLink }]);
      setInviteMessage({
        ok: true,
        text: result.existing
          ? (result.companyAdded
              ? `${email} era già cliente di un'altra azienda: ora accede anche a questa (all'accesso sceglie l'azienda).`
              : `${email} accede già a questa azienda.`)
          : result.emailSent
            ? `Invito inviato a ${email}: riceverà il link per impostare la password.`
            : `Utente creato: inoltra a ${email} il link di accesso.`,
      });
    } catch (e: any) {
      setInviteMessage({ ok: false, text: e?.message || 'Invito non riuscito.' });
    } finally {
      setInvitingId(null);
    }
  };
  const existingVisura = (company.masterDocuments || []).find(m => m.documentKey === VISURA_KEY);

  // Dati scelti dalla visura: sostituiscono quelli attuali solo per le voci spuntate.
  const applyVisura = (sel: VisuraSelection, pending: PendingVisura) => {
    if (sel.ateco) { setAtecoCode(sel.ateco.code); setAtecoDescription(sel.ateco.description); }
    if (sel.pec) setPec(sel.pec);
    if (sel.taxCode && !fiscalCode.trim()) setFiscalCode(sel.taxCode);
    setSites(prev => {
      let next = prev;
      if (sel.legalSeat) {
        const seat: CompanySite = { id: newId('site'), type: 'sede_legale', ...sel.legalSeat };
        const idx = next.findIndex(s => s.type === 'sede_legale');
        next = idx >= 0 ? next.map((s, i) => (i === idx ? { ...seat, id: s.id } : s)) : [seat, ...next];
      }
      return [...next, ...sel.localUnits.map(u => ({ id: newId('site'), type: 'unita_locale' as const, ...u }))];
    });
    setPendingVisura(pending);
  };

  const updateSite = (id: string, patch: Partial<CompanySite>) =>
    setSites(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));
  const updateContact = (id: string, patch: Partial<CompanyContact>) =>
    setContacts(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));

  const handleSave = async () => {
    setError(null);
    const cleanPec = pec.trim().toLowerCase();
    const cleanCode = recipientCode.trim().toUpperCase();
    const cleanSites = sites
      .map(s => ({
        ...s,
        address: s.address.trim(),
        postalCode: (s.postalCode || '').trim(),
        city: s.city.trim(),
        province: (s.province || '').trim().toUpperCase(),
        region: s.region.trim(),
      }))
      .filter(s => s.address || s.postalCode || s.city || s.province || s.region);
    const cleanContacts = contacts
      .map(c => ({
        ...c,
        name: c.name.trim(),
        role: c.role?.trim() || undefined,
        phone: c.phone?.trim() || undefined,
        email: c.email?.trim().toLowerCase() || undefined,
      }))
      .filter(c => c.name || c.email || c.phone);

    const cleanFiscalCode = fiscalCode.trim().toUpperCase().replace(/[\s-]/g, '');
    // 11 cifre (società) o 16 caratteri alfanumerici (persona fisica, anche con omocodia).
    if (cleanFiscalCode && !/^(\d{11}|[A-Z0-9]{16})$/.test(cleanFiscalCode)) {
      return setError('Il codice fiscale è di 11 cifre (società) o di 16 caratteri (ditte individuali).');
    }
    if (cleanPec && !isEmail(cleanPec)) return setError('La PEC non è un indirizzo valido.');
    if (cleanCode && !/^[A-Z0-9]{6,7}$/.test(cleanCode)) {
      return setError('Il codice destinatario è di 7 caratteri (6 per la Pubblica Amministrazione), solo lettere e numeri.');
    }
    if (cleanSites.filter(s => s.type === 'sede_legale').length > 1) return setError("L'azienda può avere una sola sede legale.");
    if (cleanSites.some(s => !s.address || !s.city)) return setError('Ogni sede deve avere almeno indirizzo e comune.');
    if (cleanSites.some(s => s.postalCode && !/^\d{5}$/.test(s.postalCode))) return setError('Il CAP è di 5 cifre.');
    if (cleanSites.some(s => s.province && !/^[A-Z]{2}$/.test(s.province))) return setError('La provincia va indicata con la sigla di 2 lettere (es. MI).');
    const cleanOwners = cleanBeneficialOwners(owners);
    if (cleanOwners.error) return setError(cleanOwners.error);
    if (cleanContacts.some(c => !c.name)) return setError('Ogni contatto deve avere un nome.');
    const badEmail = cleanContacts.find(c => c.email && !isEmail(c.email));
    if (badEmail) return setError(`L'email del contatto "${badEmail.name}" non è valida.`);

    const cleanAteco = atecoCode.trim();
    const atecoChanged = cleanAteco !== (company.atecoCode || '').trim() && !(cleanAteco === '' && company.atecoCode === 'Non trovato');

    // Visura caricata: il file va in Storage e diventa il documento societario "Visura Camerale",
    // con la sua scadenza, che i nuovi progetti dell'azienda ricevono già allegato.
    let masterDocuments = company.masterDocuments;
    let savedVisura: DocumentAttachedFile | null = null;
    if (pendingVisura) {
      setIsSaving(true);
      try {
        const file = await uploadCompanyDocumentFile(company.id, VISURA_KEY, pendingVisura.file, uploaderName);
        savedVisura = file;
        const visuraDoc: CompanyMasterDocument = {
          id: 'mdoc_' + VISURA_KEY,
          documentKey: VISURA_KEY,
          title: 'Visura Camerale',
          category: 'SOCIETARI',
          file,
          expiryDate: pendingVisura.expiryDate,
          isVerified: false,
          notes: `Visura estratta dal Registro Imprese il ${pendingVisura.issueDate.split('-').reverse().join('/')}: scade 6 mesi dopo.`,
          updatedAt: new Date().toISOString(),
        };
        masterDocuments = [...(company.masterDocuments || []).filter(m => m.documentKey !== VISURA_KEY), visuraDoc];
      } catch (e: any) {
        console.error('Caricamento visura non riuscito:', e);
        setIsSaving(false);
        // Il codice (es. storage/unauthorized) dice subito se è un problema di permessi o di rete.
        const code = e?.code ? ` (${e.code})` : '';
        return setError(`Non sono riuscito a conservare il file della visura${code}. Riprova; i dati anagrafici non sono stati salvati.`);
      }
    }

    onSave({
      ...company,
      ...(atecoChanged ? {
        atecoCode: cleanAteco,
        // Correzione manuale: una successiva ricerca automatica non deve più sovrascriverlo.
        atecoManuallySet: true,
        applicant: { ...company.applicant, atecoCode: cleanAteco },
      } : {}),
      // Stringa vuota (non undefined) per i campi svuotati: il salvataggio su Firestore fa un merge
      // che ignora i campi undefined, quindi il valore vecchio resterebbe.
      atecoDescription: cleanAteco ? atecoDescription.trim() : '',
      pec: cleanPec,
      recipientCode: cleanCode,
      fiscalCode: cleanFiscalCode,
      ...(company.applicant ? { applicant: { ...company.applicant, ...(atecoChanged ? { atecoCode: cleanAteco } : {}), fiscalCode: cleanFiscalCode } } : {}),
      sites: cleanSites,
      contacts: cleanContacts,
      beneficialOwners: cleanOwners.owners,
      ...(masterDocuments ? { masterDocuments } : {}),
      updatedAt: new Date().toISOString(),
    });

    // Anche nei progetti già aperti: la visura va nelle fasi aperte in cui il documento è ancora vuoto.
    if (savedVisura && pendingVisura) {
      try {
        const count = await attachMasterDocumentToOpenChecklists(
          company, VISURA_KEY, savedVisura, pendingVisura.expiryDate, currentUser, allUsers
        );
        if (count > 0) {
          setIsSaving(false);
          setNotice(`Visura inserita in ${count} ${count === 1 ? 'fase aperta' : 'fasi aperte'} dei progetti dell'azienda (da verificare).`);
          setTimeout(onClose, 2200);
          return;
        }
      } catch (e) {
        console.error('Inserimento della visura nei progetti aperti non riuscito:', e);
        setIsSaving(false);
        return setError("Dati salvati, ma non sono riuscito a inserire la visura nei progetti aperti: caricala dal progetto.");
      }
    }
    setIsSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 bg-[#EBF1F8] text-[#1F3A5F] rounded-lg shrink-0">
              <IdCard className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">Dati anagrafici</h3>
              <p className="text-[11px] text-slate-500 truncate">
                {company.companyName} · <span className="font-mono">{company.vatNumber}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Documenti societari salvati per l'azienda: scadenza, download e sostituzione */}
            <button
              type="button"
              onClick={() => setShowDocuments(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#A6BFDC] text-[#1F3A5F] hover:bg-[#F8F3EA] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Documenti societari ({(company.masterDocuments || []).length})
            </button>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer" title="Chiudi">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
          {/* Dati generali */}
          <VisuraImportPanel
            companyVat={company.vatNumber || company.applicant?.vatNumber || ''}
            current={{ atecoCode, pec, sites }}
            existingVisura={existingVisura}
            pending={pendingVisura}
            onApply={applyVisura}
          />
          <AtecoPicker
            code={atecoCode}
            description={atecoDescription}
            onChange={(code, description) => { setAtecoCode(code); setAtecoDescription(description); }}
            inputClass={inputClass}
            labelClass={labelClass}
          />
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Codice fiscale</label>
              <input
                value={fiscalCode}
                onChange={e => setFiscalCode(e.target.value.toUpperCase())}
                placeholder="Codice fiscale dell'impresa"
                maxLength={16}
                className={`${inputClass} font-mono uppercase`}
                title="Per le ditte individuali è il codice fiscale del titolare: serve a trovare gli aiuti RNA per il De Minimis"
              />
            </div>
            <div>
              <label className={labelClass}>PEC</label>
              <input type="email" value={pec} onChange={e => setPec(e.target.value)} placeholder="azienda@pec.it" className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Codice destinatario</label>
              <input value={recipientCode} onChange={e => setRecipientCode(e.target.value)} placeholder="Es. M5UXCR1" maxLength={7} className={`${inputClass} font-mono uppercase`} />
            </div>
          </section>

          {/* Sedi */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#1F3A5F]" /> Sedi aziendali
              </h4>
              <button
                type="button"
                onClick={() => setSites(prev => [...prev, {
                  id: newId('site'),
                  type: prev.some(s => s.type === 'sede_legale') ? 'unita_locale' : 'sede_legale',
                  address: '', postalCode: '', city: '', province: '', region: '',
                }])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F8F3EA] text-[#1F3A5F] border border-[#A6BFDC] transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Aggiungi sede
              </button>
            </div>
            {sites.length === 0 ? (
              <p className="text-[11px] text-slate-500 italic">Nessuna sede inserita.</p>
            ) : (
              <div className="space-y-2">
                {sites.map(site => (
                  <div key={site.id} className="grid grid-cols-1 sm:grid-cols-[8.5rem_minmax(0,2fr)_4.5rem_minmax(0,1.2fr)_3.5rem_minmax(0,1.2fr)_2rem] gap-2 items-end p-2.5 rounded-lg border border-slate-200 bg-slate-50/60">
                    <div>
                      <label className={labelClass}>Tipo</label>
                      <select value={site.type} onChange={e => updateSite(site.id, { type: e.target.value as CompanySiteType })} className={`${inputClass} cursor-pointer`}>
                        {Object.entries(SITE_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Indirizzo</label>
                      <input value={site.address} onChange={e => updateSite(site.id, { address: e.target.value })} placeholder="Via e numero civico" className={inputClass} />
                    </div>
                    <div>
                      <label className={labelClass}>CAP</label>
                      <input
                        value={site.postalCode || ''}
                        onChange={e => updateSite(site.id, { postalCode: e.target.value.replace(/\D/g, '').slice(0, 5) })}
                        inputMode="numeric"
                        placeholder="00000"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Comune</label>
                      <input value={site.city} onChange={e => updateSite(site.id, { city: e.target.value })} className={inputClass} />
                    </div>
                    <div>
                      <label className={labelClass}>Prov.</label>
                      <input
                        value={site.province || ''}
                        onChange={e => updateSite(site.id, { province: e.target.value.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() })}
                        placeholder="MI"
                        className={`${inputClass} font-mono uppercase`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Regione</label>
                      <select value={site.region} onChange={e => updateSite(site.id, { region: e.target.value })} className={`${inputClass} cursor-pointer`}>
                        <option value="">—</option>
                        {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSites(prev => prev.filter(s => s.id !== site.id))}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer justify-self-end"
                      title="Elimina sede"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Contatti */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <UserRound className="w-3.5 h-3.5 text-[#1F3A5F]" /> Contatti
              </h4>
              <button
                type="button"
                onClick={() => setContacts(prev => [...prev, { id: newId('contact'), name: '', role: '', phone: '', email: '' }])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F8F3EA] text-[#1F3A5F] border border-[#A6BFDC] transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Aggiungi contatto
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              I contatti con email vengono proposti quando inviti il cliente a compilare la Dimensione d'Impresa o il Rating MCC e nei progetti.
            </p>
            {inviteMessage && (
              <p className={`text-[11px] font-semibold ${inviteMessage.ok ? 'text-[#2F5637]' : 'text-rose-700'}`}>{inviteMessage.text}</p>
            )}
            {contacts.length === 0 ? (
              <p className="text-[11px] text-slate-500 italic">Nessun contatto inserito.</p>
            ) : (
              <div className="space-y-2">
                {contacts.map(contact => (
                  <div key={contact.id} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_2rem] gap-2 items-end p-2.5 rounded-lg border border-slate-200 bg-slate-50/60">
                    <div>
                      <label className={labelClass}>Nome</label>
                      <input value={contact.name} onChange={e => updateContact(contact.id, { name: e.target.value })} placeholder="Nome e cognome" className={inputClass} />
                    </div>
                    <div>
                      <label className={labelClass}>Ruolo</label>
                      <input value={contact.role || ''} onChange={e => updateContact(contact.id, { role: e.target.value })} placeholder="Es. Amministratore" className={inputClass} />
                    </div>
                    <div>
                      <label className={labelClass}>Telefono</label>
                      <input type="tel" value={contact.phone || ''} onChange={e => updateContact(contact.id, { phone: e.target.value })} className={inputClass} />
                    </div>
                    <div>
                      <label className={labelClass}>Email</label>
                      <input type="email" value={contact.email || ''} onChange={e => updateContact(contact.id, { email: e.target.value })} className={inputClass} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setContacts(prev => prev.filter(c => c.id !== contact.id))}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer justify-self-end"
                      title="Elimina contatto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    {/* Accesso al sistema: il contatto può diventare un utente cliente (Dashboard dell'azienda) */}
                    {(contact.email || '').trim() && (() => {
                      const user = userByEmail(contact.email);
                      const companyVat = (company.vatNumber || company.applicant?.vatNumber || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');
                      if (user && user.role === 'client' && !clientCompanies(user).some(c => c.vat === companyVat)) {
                        return (
                          <div className="sm:col-span-5 flex flex-wrap items-center gap-2">
                            <span className="text-[11px] text-slate-600">Cliente di un'altra azienda.</span>
                            <button
                              type="button"
                              disabled={invitingId === contact.id}
                              onClick={() => inviteContact(contact)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F8F3EA] text-[#1F3A5F] border border-[#A6BFDC] transition cursor-pointer disabled:opacity-60"
                              title="All'accesso sceglierà a quale azienda entrare"
                            >
                              {invitingId === contact.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Dai accesso anche a questa azienda
                            </button>
                          </div>
                        );
                      }
                      if (user && user.role === 'client') {
                        return hasClientAccessed(user) ? (
                          <p className="sm:col-span-5 text-[11px] text-[#2F5637] font-semibold flex items-center gap-1" title={`Ultimo accesso il ${new Date(user.lastLoginAt!).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}`}>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Cliente: ha effettuato l'accesso{user.status === 'sospeso' ? ' (sospeso)' : ''}
                          </p>
                        ) : (
                          <p className="sm:col-span-5 text-[11px] text-slate-600">
                            Invitato come cliente: non ha ancora effettuato il primo accesso{user.status === 'sospeso' ? ' (sospeso)' : ''}.
                          </p>
                        );
                      }
                      if (user) {
                        return <p className="sm:col-span-5 text-[11px] text-slate-500">Email di un utente del personale: non si invita come cliente.</p>;
                      }
                      return (
                        <div className="sm:col-span-5">
                          <button
                            type="button"
                            disabled={invitingId === contact.id}
                            onClick={() => inviteContact(contact)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white hover:bg-[#F8F3EA] text-[#1F3A5F] border border-[#A6BFDC] transition cursor-pointer disabled:opacity-60"
                            title="Crea l'utente cliente: accede alla Dashboard dell'azienda anche senza progetti"
                          >
                            {invitingId === contact.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Invita al sistema
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Titolari effettivi */}
          <BeneficialOwnersSection owners={owners} onChange={setOwners} inputClass={inputClass} labelClass={labelClass} />
        </div>

        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <div className="min-h-[1rem]">
            {notice && <span className="text-[11px] text-[#2F5637] font-semibold">{notice}</span>}
            {error && (
              <span className="text-[11px] text-rose-700 font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
              </span>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 rounded-lg transition cursor-pointer">
              Annulla
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B8862E] hover:bg-[#9E7124] active:bg-[#855D1A] text-white text-xs font-bold rounded-lg shadow-xs transition cursor-pointer disabled:opacity-60"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {isSaving ? 'Salvataggio…' : 'Salva dati anagrafici'}
            </button>
          </div>
        </div>
      </div>
      {accessLinks.length > 0 && <AccessLinkModal notices={accessLinks} onClose={() => setAccessLinks([])} />}
      {showDocuments && (
        <CompanyDocumentsModal company={company} currentUser={currentUser} allUsers={allUsers} onClose={() => setShowDocuments(false)} />
      )}
    </div>
  );
};
