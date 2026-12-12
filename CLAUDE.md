# EdiGest

Gestionale interno per **una sola** società di consulenza in finanza agevolata. Nasce da AgevolyApp
(piattaforma multi-studio a crediti): stessi moduli, ma senza crediti/Stripe e con un modello di
accesso diverso. Testi dell'interfaccia e commenti in italiano.

Nell'interfaccia le check-list documentali si chiamano **"Progetti"** ("progetto" al singolare,
maschile: "nuovo progetto", "progetto chiuso"). Nel codice e nei dati restano `checklist`.

Stack: React 19 + Vite + Tailwind 4 (frontend), Express in `server.ts` (API + Vite in sviluppo),
Firebase Auth + Firestore (Admin SDK lato server).

## Grafica e marchio

L'aspetto segue il marchio EDI Consulting (originale in `LogoEdi.png`). Il marchio è solo blu:
niente oro o altri colori d'accento.

- `src/assets/logo-edi.png` — logo intero, esposto come data URL da `EDI_LOGO`
  (`src/utils/brandLogo.ts`). Lo usano la pagina di login, la barra in alto (`Header`, su tessera
  bianca) e l'intestazione dei PDF (`drawPdfBrandingHeader`), dove è il marchio predefinito se l'admin
  non ne carica un altro.
- `public/logo-icon.png` — solo il fumetto con la lampadina: favicon.
- `public/logo-email.png` — allegato come immagine incorporata (cid) a tutte le email:
  `dispatchEmail` avvolge l'HTML di ogni messaggio in `wrapEmailHtml` (intestazione con logo), quindi
  i singoli messaggi passano solo il corpo, senza cornice propria.

| Uso | Colore |
|---|---|
| Blu del marchio (primario) | `#1E4A9A`, hover `#173B7C`, fondo tenue `#EAF0FA` |
| Accento (pulsanti, evidenziazioni) | `#2F6FD8`, hover `#265DBA`; su fondo scuro testo `#8FB4F0` |
| Fondi scuri (header, footer, login) e testo principale | `#10275A`, più scuro `#0B1D47`, bordi/hover `#1A3A7A` |
| Sfondo pagina / bordi chiari | `#F1F4F9` / `#D5DDEA` |
| Successo, errori, avvisi | restano verde (`#3C6E47`) e rosso/arancio: hanno un significato |
| Ambra (`amber-*` di Tailwind) | solo per avvisi e stati: "Da verificare", bozze, soglie superate, finestre di conferma a rischio. Mai per pulsanti principali, selezioni, campi o icone decorative |

I colori sono in gran parte scritti direttamente nelle classi (`bg-[#1E4A9A]`); i token di
`src/index.css` hanno nomi storici (`gold` è l'accento blu, `doc` il blu del marchio, `ink` il navy).
Il logo, che è blu su trasparente, va messo su fondo bianco quando lo sfondo è scuro.

## Comandi

- `npm run dev` — server Express + Vite su `PORT` (default 3000)
- `npm run lint` — `tsc --noEmit` (unico controllo automatico, nessun test)
- `npm run build` — build frontend + bundle del server in `dist/`
- `npm run create-admin -- email@dominio.it "Nome"` — crea/promuove un amministratore e stampa il
  link per impostare la password (serve per il primo accesso)

## Modello degli accessi

Ruoli nel campo `role` di `users/{uid}`:

| Ruolo | Vede | Può |
|---|---|---|
| `admin` | tutto | gestire utenti (anche ruoli ed eliminazione), assegnare le aziende ai consulenti (`assignedConsultantIds`), eliminare aziende, intestazione PDF, tutto il resto |
| `consulente` | le aziende che ha creato (`ownerId`/`addedByUserId`) e quelle assegnate dall'admin, con i loro progetti | aggiungere aziende, cambiare la fase del funnel, lavorare sui progetti, invitare clienti (i nuovi utenti del personale li crea solo l'admin); non assegna le fasi, non elimina aziende |
| `collaboratore` (UI: "Tecnico") | le aziende assegnategli direttamente (`assignedTechnicianIds`) e quelle delle fasi dei progetti a cui è assegnato (`assignedCollaboratorIds`); dei progetti solo le fasi assegnate | lavorare sulle fasi assegnate, invitare clienti, aggiungere aziende cercandole per P.IVA (nascono assegnate a lui, senza consulente); non crea né elimina progetti, non cambia la fase del funnel |
| `client` | solo le proprie check-list e le richieste di compilazione rivolte a lui | caricare documenti (via server) e compilare Dimensione d'Impresa / Rating MCC |

Niente permessi per singolo utente: `getCollaboratorPermissions` deriva tutto dal ruolo.

Punti chiave (tenerli allineati):
- `src/utils/accessControl.ts` — logica lato client (`hasFullAccess` = admin o consulente, cioè chi
  gestisce; `readsEverything` = solo admin; `companyConsultantIds`, `isCompanyAccessibleToUser`,
  `computeCompanyVisibleUserIds`, `computeChecklistVisibleUserIds`, `creatableRoles`).
- `firestore.rules` e `storage.rules` — la stessa logica applicata da Firebase. Solo l'admin legge
  per ruolo; consulenti, tecnici e clienti tramite l'elenco `visibleToUserIds` su ogni
  azienda/check-list/progetto. Le fasi portano `companyConsultantIds` (copiati dall'azienda) perché le
  regole non leggono l'azienda da una query; cambiando i consulenti di un'azienda,
  `syncCompanyConsultantsAccess` riallinea fasi e progetti. Dati salvati prima: `npm run migrate-consultant-access`.
- Consulenti e tecnici non vedono le aziende degli altri: prima di inserirne una, `POST /api/companies/vat-exists`
  evita i doppioni (se c'è già, la assegna l'admin). Un'azienda inserita da un tecnico (`handleAddCompany`,
  `resolveOwnerForCompanyCreation`) nasce con `assignedTechnicianIds: [tecnico]` e senza `ownerId`/`addedByUserId`, che lo
  renderebbero consulente (`companyConsultantIds`); il consulente lo assegna l'admin. Le regole Firestore lo impongono.
- `server.ts` — `requireRole`, `canCreateRole`, `canAccessCompanyDoc` (l'Admin SDK bypassa le regole).
- **Progetti con fasi** (`projects/{id}`, logica in `src/utils/projectLifecycle.ts`, collaudo
  `npm run check:lifecycle`): un progetto passa per fasi (Domanda, rendicontazioni intermedie numerate,
  rendicontazione finale, Altro a nome libero) ed eventi (Domanda approvata, N-esima erogazione,
  Erogazione finale) con stati "Elaborazione domanda" → "Attesa esito domanda" → "Domanda approvata" →
  "Elaborazione N-esima rendicontazione" → "In attesa N-esima erogazione" → "Parzialmente erogato" …
  → "Chiuso con esito positivo"; chiusura anticipata con motivazione → "Chiuso con esito negativo".
  Ogni fase è una check-list (`checklists/{id}` con `projectId`/`phaseType`) con il suo tecnico e i suoi
  clienti; il tecnico vede il progetto se ha almeno una fase (`visibleToUserIds`, `syncProjectAccess`).
  Importi: presentati, ammessi, richiesti ed erogati per rendicontazione (investimento, contributo,
  finanziamento e, facoltativo, ESL, base di calcolo dei contratti); chiudendo una rendicontazione
  l'importo rendicontato (campo `investment` dei richiesti) è obbligatorio e si mostra in percentuale
  sull'importo del progetto approvato, anche come totale; quelli confermati sono
  bloccati anche nelle regole Firestore (`projectLocksRespected`) e li sblocca solo l'admin.
  Le azioni passano da `runProjectAction` (transazione) e `ProjectPanel`; il tecnico chiude solo le
  fasi, eventi/aperture/chiusura del progetto spettano ad admin e consulenti. Solo l'admin può fare
  un passo indietro (`undoLastStepAction`): riaprire l'ultima fase chiusa, annullare l'ultimo evento
  o la chiusura del progetto; lo stato torna quello precedente, gli importi di quel passo si tolgono
  (restano in cronologia) e la check-list della fase riaperta torna aperta con il contenuto invariato.
  Anche l'apertura dell'ultima fase si annulla (non della Domanda): la fase esce dal progetto e la sua
  check-list viene eliminata. Una check-list chiusa è congelata (`isChecklistFrozen` in
  DocumentChecklistModule, `isClosed` nella vista cliente, 409 dal server per i caricamenti dei
  clienti): si scaricano solo i file caricati, normali e firmati; niente bozze, caricamenti,
  sostituzioni, eliminazioni, verifiche, note o modifiche ai documenti. Le correzioni degli importi conservano data e autore della
  registrazione (`correctedAt/ById/ByName`), che servono a ordinare i passi. Le check-list create
  prima dei progetti si migrano con `npm run migrate-checklists-to-projects`.
- **Aziende assegnate ai tecnici** (`assignedTechnicianIds`, `setCompanyTechnicians`): admin e consulenti
  dell'azienda le assegnano dalla card dell'azienda ("Tecnici") o dal pannello Utenti ("N aziende" del tecnico), anche senza progetti;
  scrittura mirata di quel campo e di `visibleToUserIds`. Indipendenti dalle fasi: togliere l'azienda non
  toglie il tecnico dai progetti. Le regole vietano ai tecnici di cambiarle.
- **Assegnazione delle fasi** ("Assegna Fascicolo", `assignedCollaboratorIds` con una sola persona): solo
  l'admin assegna, a qualunque utente non cliente (tecnico, consulente o amministratore, anche sé stesso),
  dalla finestra del progetto o da "Assegna ora"/"Modifica assegnazione" (menu a tendina). Le fasi create
  da un consulente restano "Da assegnare" (così nell'elenco Progetti e nella testata); le regole Firestore
  vietano ai non admin di cambiare l'assegnatario. Un consulente assegnato a una fase vede anche l'azienda
  (`isCompanyAccessibleToUser`).
- Progetti (check-list): li leggono solo i tecnici assegnati e i clienti invitati
  (`computeChecklistVisibleUserIds`). Progetti e fasi li creano solo admin e consulenti (anche nelle
  regole); i consulenti dell'azienda e gli admin ci lavorano qualunque sia l'assegnatario. Il documento azienda contiene solo riferimenti ai progetti
  (`toChecklistRefs`: id, P.IVA, tecnici assegnati), mai titoli, documenti o file. Togliendo un
  tecnico da un'azienda, `saveCompanyToFirestore` lo toglie anche dai suoi progetti
  (`unassignTechniciansFromCompanyChecklists`). Dati salvati prima: `npm run migrate-project-access`.
- Un progetto si può associare (facoltativo) a un contratto della sua azienda, non già usato da un altro
  progetto: nella finestra "Nuovo progetto" o dalla testata del progetto ("Associa"/"Cambia",
  `setProjectContract`). Solo admin e consulenti (i tecnici non leggono i contratti e le regole non li
  lasciano impostare `contractId`); `contractNumber` è copiato sul progetto perché tutti lo vedano.
- Email ai caricamenti dei clienti (`uploadNotify` sul progetto, di default disattivata): admin e consulenti la
  attivano dalla testata del progetto (`ProjectPanel`, "Attiva"/"Cambia", `setProjectUploadNotify`) con l'indirizzo a cui
  arriva. Dopo ogni caricamento di un cliente (`client-item-update`, solo `op: upload`) il server la invia con
  `notifyClientUpload`: cliente, azienda, progetto, fase, documento, file e note; un errore di invio non cambia la
  risposta al cliente. I tecnici non la vedono né la cambiano (regole: non è tra i loro campi).
- L'admin elimina un progetto dall'elenco Progetti (`deleteProjectWithPhases`): progetto, fasi e
  check-list; i riferimenti alle fasi escono dall'azienda, i file in Storage restano.
- **Archivio Google Drive della società** (`src/utils/serverGoogleDrive.ts`, blocco "ARCHIVIO GOOGLE DRIVE" in
  server.ts, `DriveSettingsModal` nel menu del profilo dell'admin): l'admin collega una volta un account Google
  di EDI Consulting (OAuth, scope `drive.file`, refresh token cifrato con `STORAGE_TOKEN_KEY` in
  `serverSecrets/googleDrive`, che le regole negano al browser). Da lì i file delle fasi vanno in
  EdiGest/<Azienda>/<Progetto>/<Fase> (cartelle trovate per `appProperties.edigestKey`); la cartella nasce con
  la fase (`initChecklistDriveFolder`, `driveFolderId` sulla check-list) ed è condivisa **in sola lettura** con
  amministratori attivi, consulenti dell'azienda e assegnatario; chi non è più coinvolto (o è sospeso o
  eliminato) viene tolto (`/api/drive/sync-access`, chiamato al cambio di assegnatario, di consulenti
  dell'azienda, di ruolo/stato di un utente, e da "Riallinea condivisioni"). Caricamenti
  (`/api/drive/upload`) e download (`/api/drive/file`, `openAttachedFile`) passano dal server con i controlli
  di accesso: il file porta `provider: 'google_drive'`, `externalId`, `externalChecklistId`, e i clienti non
  vedono mai il Drive (`client-item-update` accetta solo file creati per quella fase). Senza le credenziali
  (`GOOGLE_OAUTH_CLIENT_ID/SECRET`, `STORAGE_TOKEN_KEY`) o senza collegamento tutto resta su Firebase Storage;
  se l'accesso è revocato i caricamenti si fermano (nessun ripiego silenzioso). I file caricati prima restano
  su Storage; eliminando o sostituendo un file nell'app quello sul Drive non si cancella.
- **File dei documenti delle fasi**: senza Drive collegato ogni caricamento (personale e clienti, `UploadDocumentModal`) va in
  Firebase Storage (`checklists/{fase}/{documento}/`, `uploadChecklistFile`; regole: l'admin e chi vede la fase) e
  si scarica da `file.url`. Il server (`client-item-update`) accetta dai clienti solo file di quella cartella.
  I file caricati prima (anche importati da AgevolyApp) hanno un indirizzo `blob:` mai salvato:
  `isLostFile` li riconosce, il download avvisa di ricaricarli e non vengono riportati nei nuovi progetti.
- "Documenti societari" (pulsante in Dati anagrafici, `CompanyDocumentsModal`): i `masterDocuments` dell'azienda
  con scadenza, download, sostituzione ed eliminazione (solo admin e consulenti: esce dall'anagrafica, le fasi
  che lo hanno lo tengono e il file resta in Storage; il file si ricorda in `removedMasterFiles` perché non
  torni salvando una fase né nei nuovi progetti, vedi `isRemovedMasterFile`). `saveCompanyMasterDocuments` scrive solo quel campo.
  Il file nuovo passa alle fasi aperte solo dove il documento è vuoto o ha un file perso
  (`attachMasterDocumentToOpenChecklists`): un file già presente in un progetto, verificato o no, non cambia mai.
- Documenti societari precaricati nei nuovi progetti (`getCompanyCorporateDocuments`): solo dall'anagrafica e
  dalle check-list con la stessa P.IVA; il modulo Progetti tiene in memoria solo le check-list
  dell'azienda aperta (mai file o scadenze di un'altra azienda).
- Eliminare un'azienda la marca `_deleted: true` (resta su Firestore, nascosta dall'app). Lo stesso
  vale per le check-list e le fasi di un progetto eliminato. I salvataggi non scrivono mai `_deleted`
  e ignorano un documento già eliminato, così una copia rimasta in memoria o in cache non lo fa
  ricomparire; solo admin (e consulenti, per le check-list) possono impostarlo.
- Il collegamento di un cliente a un'azienda passa sempre da `/api/users/create`, che per consulenti
  e tecnici verifica l'accesso all'azienda; nel pannello Utenti l'azienda di un cliente la cambia
  solo l'admin, e le regole Firestore lo impongono (`assignedCompanies`/`assignedCompanyVat`).
- **Aiuti RNA per il De Minimis** (`src/utils/rnaOpenData.ts`, collaudo `npm run check:rna`): la vecchia
  consultazione di rna.gov.it non esiste più (ora incentivitalia.gov.it, con reCAPTCHA, da non aggirare). Gli aiuti
  vengono dagli **Open Data** RNA (`OpenData_Aiuti_aaaa_mm.zip`, un file per mese di concessione, aggiornati ogni
  settimana; i mesi con più di 500.000 aiuti sono divisi in parti `_002`, `_003`…): si tengono solo le componenti con
  regolamento de minimis degli ultimi 40 mesi, in un indice nel bucket Google Cloud dedicato `RNA_INDEX_BUCKET`
  (default `edigest-rna-opendata`, accesso pubblico bloccato: `rna-index/manifest.json` con i mesi coperti e
  `rna-index/<build>/<00..ff>.json.gz`, 256 file per gruppi di codice fiscale). Lo costruisce solo EdiGest; AgevolyApp
  lo legge con "Storage Object Viewer" su quel bucket. `/api/rna` scarica il solo file della P.IVA
  (`fetchIndexedRnaRecords`, in memoria per un'ora); se manca uno dei 36 mesi precedenti risponde 503 con il motivo e
  il browser mostra l'errore (mai "nessun aiuto": la capienza sarebbe sbagliata). Gli aiuti sono registrati sul
  codice fiscale del beneficiario, che può essere diverso dalla P.IVA (società più vecchie; ditte individuali: quello
  del titolare). Nessuna fonte gratuita collega P.IVA e codice fiscale: l'indice ha anche una ricerca per denominazione
  (`normalizeRnaName`, senza forma giuridica e punteggiatura; `rna-index/<build>/names/<00..ff>.json.gz`, manifest
  `hasNames`; un indice senza si ricostruisce). L'analisi De Minimis cerca prima con la P.IVA (di solito coincide con
  il codice fiscale); solo se non trova aiuti e l'azienda non ha un codice fiscale, `/api/rna/by-name` propone i
  beneficiari con la stessa denominazione e un altro codice fiscale: l'utente conferma quale è la stessa azienda
  ("È questa azienda", il calcolo si rifà con il codice fiscale) o nessuna, mai scelto d'ufficio. Se con la P.IVA
  gli aiuti si trovano, il codice fiscale dell'azienda diventa la P.IVA stessa (solo se non era già indicato). Il codice fiscale sta in
  `fiscalCode` (ManagedCompany e applicant; anche dai Dati anagrafici o dalla visura) e `fetchAidsForSingleCompany`
  cerca con P.IVA e codice fiscale, unendo gli aiuti senza doppioni. `rc` 13/23 = de minimis generale
  (Reg. 1407/2013, 2831/2023), selezionato; gli altri de minimis (agricoli, pesca, SIEG) si vedono ma non sono
  selezionati. Ricostruzione (`rebuildRnaIndex`): il server la fa da solo se l'indice manca e poi ogni settimana, solo
  se i file Open Data sono cambiati (ETag/data/dimensione); l'admin da "Dati RNA (De Minimis)" nel menu del profilo;
  dal PC con `npm run rna-import` (`-- --force` per rifarla comunque). La nuova versione sostituisce la precedente
  solo a lavoro finito.
- Gli endpoint dei registri (`/api/rna`, `/api/lookup-company`, `/api/deminimis`, `/api/simest-rate`,
  `/api/ateco/search`) richiedono l'accesso: le chiamate passano il token (`rnaFetcher.ts`,
  `simestRateFetcher.ts`). Al logout si svuotano anche le cache locali delle check-list.
- Visura camerale (`VisuraImportPanel` nei Dati anagrafici): il PDF si legge nel browser (`pdfText.ts`,
  pdf.js caricato solo lì) e `parseVisura` (`src/utils/visuraParser.ts`) estrae solo ciò che c'è:
  data di estrazione (scadenza = +6 mesi), PEC e sede legale dalla sezione "Sede", ATECO
  dell'attività prevalente della sede (mai di un'unità locale), unità locali e sedi secondarie.
  Visure di un'altra P.IVA/CF vengono rifiutate; i dati si applicano solo quelli spuntati. Il file va
  in **Firebase Storage** (`companies/{id}/documents/visura_camerale/...`, regole in `storage.rules`,
  `firebase deploy --only storage`) e diventa il documento societario `visura_camerale` in
  `masterDocuments`, che i nuovi progetti ricevono già allegato con la scadenza. Il documento
  dell'azienda si aggiorna solo con un file più recente e si toglie solo se quel file viene
  eliminato da un progetto. I file in Storage si aprono da `file.url`; senza contenuto non si
  scarica mai un file sostitutivo.
- Card dell'azienda: "Servizi" apre dentro la card De Minimis, Rating MCC e Dimensione; "Dati
  anagrafici" apre `CompanyRegistryModal` (ATECO con descrizione da `src/data/ateco2025.ts`, elenco ISTAT
  ATECO 2025 generato dal file ufficiale e caricato solo all'apertura (`AtecoPicker`), PEC, codice destinatario, `sites` con indirizzo/CAP/comune/provincia/regione, `contacts` su
  ManagedCompany), facoltativi e mai richiesti alla creazione. I `contacts` con email sono proposti
  negli inviti ai clienti (Request*ClientModal e campo clienti dei progetti) e danno il nome al
  cliente creato.
- Funnel di vendita (`src/utils/salesFunnel.ts`): `salesStage` su ManagedCompany (Prospect, Lead,
  Negotiation, Client; vuota = "Fase non indicata", mai assegnata d'ufficio). Label colorata sulle
  card (`SalesStageBadge`), cambiabile solo da admin e consulenti con una scrittura mirata
  (`saveCompanySalesStage`; `saveCompanyToFirestore` non la scrive mai); le regole vietano ai tecnici
  di cambiarla. La pagina "Funnel di vendita" (`SalesFunnelPage`, tab `sales-funnel`, menu Gestione
  clienti) è solo per admin e consulenti: card ridotte in colonne per fase, senza calcoli né pulsanti;
  trascinando una card su un'altra colonna se ne cambia la fase.
- **Dashboard Cliente** (`src/components/Dashboard/ClientDashboardPage.tsx`, calcoli in `src/utils/clientDashboard.ts`,
  collaudo `npm run check:dashboard`): totali (erogato; in attesa di erogazione = approvato − erogato dei progetti
  approvati non chiusi; in attesa di approvazione = presentato dei progetti in attesa di esito), contratti
  dell'azienda (solo admin e consulenti) e una card per progetto (`ProjectCard`: stato, date di avvio e chiusura;
  importi proposti finché la domanda non è approvata, poi approvati ed erogati, solo erogati se chiuso con esito
  positivo, nessuno se negativo; mai importi non maggiori di zero). Il personale la apre dalla
  card ("Dashboard") o dal menu; il cliente dal menu "Dashboard" (è la sua pagina iniziale) e i suoi dati li
  prepara `POST /api/client/dashboard` in base all'azienda del suo profilo (`assignedCompanyVat`). I contratti
  li leggono il commerciale e i consulenti dell'azienda (`visibleToUserIds`, riallineati da
  `syncCompanyConsultantsAccess`); nella pagina Contratti il consulente vede solo quelli di cui è commerciale.
  Dai Dati anagrafici un contatto con email si invita come utente cliente ("Invita al sistema").
- **Clienti di più aziende**: una stessa email può essere cliente di più aziende (`assignedCompanies` nel profilo;
  `clientCompanies` unisce anche il vecchio `assignedCompanyVat/Name`). Invitandola per un'altra azienda (dai Dati
  anagrafici o da una fase), l'azienda si aggiunge. All'accesso sceglie l'azienda (ricordata per la sessione,
  "Cambia azienda"); Dashboard e "I miei progetti" mostrano solo quella, e il server accetta solo aziende del
  profilo.
- **Contratti** (`src/components/Contracts/`, logica in `src/utils/contracts.ts`, PDF in
  `src/utils/contractPdf.ts`, collaudo `npm run check:contracts`): pagina "Contratti" (menu Gestione
  clienti) e pulsante "Contratto" sulla card dell'azienda. L'admin vede tutti i contratti, il
  consulente quelli di cui è il commerciale (`visibleToUserIds`, anche nelle regole). Per ora solo
  "Bando singolo": cliente, referente (dai contatti dell'azienda o nuovo, che si aggiunge ai contatti),
  destinatario e fatturazione dai Dati anagrafici o scritti a mano, bando (dall'elenco o a mano),
  importo atteso, Modulo 1 fisso, Moduli 2 e 3 in percentuale su importo del progetto / ESL / fondo
  perduto / finanziamento, unica o a scaglioni progressivi; firma autografa o digitale. Numero
  `A` + progressivo a 3 cifre + anno (A07226), dal contatore `counters/contracts` in transazione (riparte
  a gennaio); l'admin cambia il progressivo del prossimo contratto dal riquadro "Numerazione". Stati Creato → Proposta (spunta "Verifica": da qui non si modifica più) → Accettato (PDF
  firmato dal cliente) → Firmato (PDF firmato anche da EDI) → Pagato. Verifica e PDF del cliente: admin e
  commerciale; PDF firmato da EDI e Pagato: solo l'admin (`canDoContractStep`, anche nelle regole).
  Le regole Firestore bloccano i dati dopo "Proposta" e impongono la sequenza; i PDF firmati stanno in
  Storage (`contracts/{id}/`). Il PDF del contratto si rigenera dai dati (prima della firma, pagine 4 e 5:
  "Documento creato da:", chi l'ha creato e data e ora della creazione, poi la firma "EDI Consulting S.r.l." del
  legale rappresentante, `COMPANY.signatory` in contractPdf.ts); il telefono del commerciale è
  `phone` nel profilo utente.
- **Bandi** (`src/components/Bandi/`, logica in `src/utils/bandi.ts`, collaudo `npm run check:bandi`):
  pagina "Bandi" (menu Misure agevolative) che admin e consulenti modificano; i tecnici consultano i dati del
  bando ma creano e salvano anche i modelli delle fasi con le bozze (regole: sul bando solo `templatePhases`).
  Un bando si carica incollando il link della scheda di incentivi.gov.it: `POST /api/bandi/scheda`
  (solo indirizzi `https://www.incentivi.gov.it/it/catalogo/...`) la scarica e `parseIncentiviScheda`
  (`src/utils/incentiviScheda.ts`) ne legge i campi per etichetta, lasciando vuoto ciò che manca (i PDF
  delle schede salvati dal browser non hanno testo leggibile, per questo si usa il link). Scadenza = data di chiusura della scheda, modificabile. Check-list modello per Domanda,
  rendicontazioni intermedie (una per tutte) e rendicontazione finale in `bandi/{id}/templates/{fase}`. Le bozze dei
  documenti del modello stanno in Storage (`bandi/{id}/drafts/`, `uploadBandoDraftFile`) e le fasi create dal
  modello ne copiano l'indirizzo.
  Creando un progetto si sceglie il bando (`bandoId` su progetto e fasi): ogni fase parte dal modello
  del bando, altrimenti dalla check-list di default; i documenti portano `sourceItemId`. Chiudendo una
  fase, le differenze dal modello (`diffChecklistAgainstTemplate`) diventano modifiche proposte in
  `bandi/{id}/proposals`, che admin e consulenti acquisiscono nel modello o ignorano
  (`decideBandoChange`): i modelli cambiano solo dalla pagina del bando (editor o modifiche proposte).
  Anche prima della chiusura, admin e consulenti inviano le differenze di una fase aperta con "Proponi al
  modello del bando" (`beforeClosing`); ogni invio (e la chiusura) sostituisce le proposte ancora da
  decidere della stessa fase (`clearPendingBandoProposals`) e non ripropone quelle ignorate
  (`withoutIgnoredChanges`).
  I vecchi modelli di check-list (`checklist_templates`) non si usano più. Nome e campi della scheda
  si correggono a mano ("Modifica dati", `schedaEditedAt`); "Aggiorna dalla scheda" sostituisce i campi della
  scheda (dopo conferma se modificati a mano), mai il titolo del bando. Solo l'admin elimina un bando
  (`_deleted`, anche nelle regole): i progetti che lo usano restano, le nuove fasi partono dalla
  check-list di default e le fasi chiuse non propongono più modifiche.
- **Internazionalizzazione - Regione Toscana 2026** (`src/components/ToscanaInternaz/`, logica in
  `src/utils/toscanaInternaz.ts`, collaudo `npm run check:toscana`; tab `toscana-internaz`, menu Misure agevolative):
  elenco delle simulazioni (come SIMEST, `CalculationsRegistry`), poi ricerca per P.IVA/nome nel portfolio e nuova
  simulazione. Per ora i criteri di ammissibilità: ATECO 2025 (di default quello dei Dati anagrafici) ammissibile
  secondo l'Allegato A della DGR 704/2025 (`src/data/toscanaInternazAteco.ts`: i 250 codici non ammissibili, generati
  dal PDF ufficiale; ogni altra sottocategoria ATECO 2025 è ammessa, un codice non ATECO 2025 va verificato);
  dimensione (di default dall'ultimo calcolo Dimensione d'Impresa) micro, piccola o media (la grande no); otto requisiti da spuntare,
  mai spuntati d'ufficio. Il riquadro dei criteri si apre e chiude con la freccia (chiuso restano titolo ed esito) e si
  chiude da solo quando l'azienda diventa ammissibile; finché non è ammissibile i riquadri successivi non si vedono. Con
  l'azienda ammissibile l'esito ha "Dati di bilancio" (apre la finestra) e "Salva e continua" (salva e mostra i riquadri
  successivi; una simulazione ammissibile riaperta li mostra subito). Dati di bilancio facoltativi
  (`ToscanaFinancialsModal`, `financials`: ultimo bilancio approvato con crediti verso soci, patrimonio netto, valore
  della produzione, ricavi, costi della produzione, ammortamenti; penultimo con le stesse voci), proposti
  dall'ultimo Rating MCC (`financialsDefaults`: esercizi t e t-1, ciò che manca resta vuoto). Nella stessa finestra, con A), A.1) e B) di entrambi i bilanci,
  l'affidabilità economica ((EBITn·0,65 + EBITn-1·0,35) / (Sn·0,65 + Sn-1·0,35), EBIT = A − B, S = A.1) deve essere > 0,02,
  altrimenti "Affidabilità economica non verificata" (`toscanaEconomicReliability`). Riquadro "Importo De Minimis disponibile" (`deMinimisAvailable`): di default la capienza
  dell'ultimo calcolo De Minimis (`deMinimisCapacityOf` in `src/utils/toscanaDeMinimis.ts`, come SIMEST), con "Aggiorna
  all'ultimo calcolo De Minimis" e "Calcola De Minimis". Riquadro "Costi del progetto" (`ToscanaCostsFrame`, `costs`):
  voci da spuntare di Servizi all'internazionalizzazione (C.1-C.5) e servizi qualificati (B3, B5, B6), ciascuna con
  l'importo; voci in `TOSCANA_COST_SECTIONS` (id senza punti), massimo e intensità per micro/piccola/media in
  `TOSCANA_COST_RULES`. Riquadro delle spese ammesse e del contributo (`ToscanaContributionFrame`, subito dopo i criteri, intitolato con il nome dell'azienda come i riquadri SIMEST, sezioni "Spese ammesse e contributi", "Affidabilità economico
  finanziaria" e "Simulazione punteggio graduatoria" con il totale per regime e l'avviso sotto il minimo di 14, `TOSCANA_MIN_SCORE`): in tempo reale `toscanaCostCalculation` dà spese ammesse e contributo in de minimis e GBER:
  un importo oltre il massimo della voce è un errore (solo accanto al campo, in rosso; nel calcolo la voce conta fino al massimo); C.3 esclusa in de minimis; personale (10% di C) e spese generali (7% di C+B)
  forfettari, solo in de minimis (35/30/30%); C almeno 60% e B al massimo 25% del progetto, minimo 10.000 / 12.500 /
  20.000 € per dimensione, massimo 150.000 €, contributo de minimis fermato al disponibile (`cappedByDeMinimis`). Le regole non rispettate
  sono errori mostrati, mai correzioni d'ufficio. Con patrimonio netto e crediti verso soci nei dati di bilancio, per
  ogni regime PN / (CP − C) (PN = patrimonio netto − crediti verso soci, CP spese ammesse, C contributo) deve essere > 0,2
  (`capitalRatio`, `TOSCANA_MIN_CAPITAL_RATIO`). Affidabilità economico-finanziaria (`toscanaFinancialReliability`, D = CP − C):
  se l'affidabilità economica del bilancio è verificata, EBIT pesato / D > 0,2; altrimenti (o se non basta) EBITDA pesato
  (EBIT + B.10) / D > 0,25; se neanche questa, il finanziamento da deliberare è l'importo intero che, aggiunto all'EBITDA
  pesato, porta il rapporto sopra 0,25. Riquadro "Punteggio per graduatoria" (`ToscanaScoringFrame`, `scoring`): mercati emergenti
  Sì/No (se Sì elenco `TOSCANA_EMERGING_MARKETS`), sempre Paesi extra-UE e, con 1 o più, quota di export extra-UE, impresa
  giovanile o femminile, rating di legalità e parità di genere, provincia e comune (`src/data/toscanaComuni.ts`, 273 comuni
  dall'elenco ISTAT), incrementi dei dipendenti; le risposte che non valgono più si tolgono (`normalizeToscanaScoring`). Sotto, il
  punteggio per de minimis e GBER (`toscanaScore`, max 45): efficacia (servizi spuntati con importo > 0 e ammessi nel regime, C.3 no in de minimis: 1/2/3+ → 2/8/12), efficienza (B3 → 2,
  B5/B6 → 3), utilità (mercato emergente scelto 6, più 2+ Paesi extra-UE 6/4/2 e 1 Paese 5/3/1 per quota export
  ≤20%/20-40%/>40%), sostenibilità ((PNn·0,65 + PNn-1·0,35) / (CP − C), PN = patrimonio netto − crediti verso soci:
  ≥0,5 → 6, ≥0,35 → 4, ≥0,2 → 2), impresa giovanile o femminile 2, legalità e parità di genere 2, localizzazione 2 se il
  comune è in `src/data/toscanaSpecialAreas.ts` (unione per codice ISTAT di aree interne DGR 199/2022 classi D-E-F, DGR
  690/2022 e comuni dell'alluvione di novembre 2023), occupazione (almeno 2, 1 giovane o 1 donna → 6; almeno 1 → 4). Le simulazioni stanno in `toscanaInternazSimulations.<id>` dell'azienda (scrittura mirata
  con updateDoc).
- **Compensi** (`src/utils/compensation.ts`, collaudo `npm run check:compensation`; pagina "Compensi",
  tab `compensations`, menu Gestione Team, solo admin): si ricalcolano sempre da contratti, progetti collegati (`contractId`) e
  assegnatari delle fasi, quindi un passo indietro sul progetto toglie i compensi di quel passo. Modulo 1:
  1/3 organizzazione e 1/3 commerciale del contratto quando è "Pagato" (data dalla cronologia), 1/3 al
  tecnico (assegnatario) della Domanda quando è presentata. Moduli 2-3: variabile consolidato con la domanda
  approvata (`variableFee` sugli importi ammessi), matura a ogni rendicontazione chiusa in proporzione al
  rendicontato sull'importo approvato (la finale porta al 100%): 30% organizzazione, 30% tecnico della
  rendicontazione, 25% commerciale, 15% tecnico della Domanda. Se il destinatario manca o è dipendente
  (anche "Dipendente" non indicato) la quota va all'organizzazione. Le percentuali (organizzazione,
  commerciale, tecnico, tecnico della domanda, per fisso e variabile) vengono dai piani dei compensi
  (`compensationPlans/{id}`, "Piani dei compensi" nella pagina, solo admin): ogni quota usa il piano valido
  nel giorno in cui matura (`planFor`); senza piani vale `DEFAULT_PLAN` (i valori sopra). Per il fisso tecnico
  e tecnico della domanda sono la stessa persona. Estratti conto (`statements/{id}`):
  l'admin crea una bozza per un utente con i suoi compensi, la emette (numero EC001/2026 da
  `counters/statements`, voci congelate, visibile all'utente in "I miei estratti conto" nel menu del profilo, tab
  `my-statements`) e la segna pagata; le regole lo impongono. Le nuove fasi ereditano l'assegnatario della
  fase precedente (`assigneeInheritedFromPhaseId`, verificato dalle regole anche per i consulenti).
- Carico di lavoro del team (`TechWorkloadPage`, tab `tech-workload`, menu Gestione Team, solo
  admin): una colonna per ogni utente non cliente (con il ruolo) con i progetti in cui è assegnato ad almeno una fase (azienda,
  progetto, stato, fase aperta con avanzamento, apertura, chiusura); prima quelli con una fase aperta,
  poi quelli in attesa, poi i chiusi, ciascun gruppo dal più vecchio. Un clic apre il progetto.
- Elenchi dei calcoli (`CalculationsRegistry`): aprendo De Minimis, Dimensione, Rating MCC, SIMEST o
  Progetti dal menu, il personale vede prima l'elenco (dal più recente, con l'autore); "Nuovo" porta
  alla ricerca per P.IVA. L'autore viene da `CalculationAuthorStamp` (`savedAt/savedById/savedByName`,
  impostati in `App.tsx` al salvataggio), da `deMinimisCalculatedAt/ById/ByName` sull'azienda e da
  `createdByUserId` dei progetti. De Minimis, Dimensione e Rating MCC mostrano a tutti l'ultimo
  calcolo di ogni azienda del portfolio con "Aggiorna calcolo"; SIMEST mostra a tutti tutte le
  simulazioni delle aziende del portfolio con "Visualizza" e "Modifica" (`pendingAnalysisAction` di
  SimestModule); Progetti mostra ad admin e consulenti tutti i progetti delle aziende del portfolio e ai
  tecnici solo quelli a cui sono assegnati (`assignedCollaboratorIds`).
- Registro attività delle check-list in `checklists/{id}/activity`: le voci nascono confrontando la
  versione prima/dopo (`describeChecklistChanges` in `src/utils/checklistActivity.ts`) nella stessa
  transazione del salvataggio — `saveChecklistToFirestore` per il personale, l'endpoint
  `client-item-update` per i clienti. Lo leggono solo admin e consulenti; le voci non si modificano
  né si cancellano. Le regole Firestore vanno pubblicate prima del codice: senza, il salvataggio
  delle check-list fallisce.

## Account e password

- Da "Nuovo utente" si crea solo personale, e solo l'admin (`creatableRoles`/`canCreateRole`: consulenti e
  tecnici creano solo clienti, dagli inviti) (nome, email, ruolo, telefono facoltativo e "Dipendente"
  Sì/No, `isEmployee`, da scegliere sempre; il titolare non lo cambia da sé). I clienti nascono solo
  dagli inviti di un'azienda (Dimensione, Rating MCC, progetti, Dati anagrafici): il server rifiuta
  un cliente senza `assignedCompanyVat`.
- Gli utenti **non si registrano**: li crea il personale con `createManagedUser` →
  `POST /api/users/create`. Il server crea l'utente Firebase Auth e il profilo con il ruolo, poi invia
  un link per impostare la password (`generatePasswordResetLink`). Senza SMTP il link torna al
  chiamante e l'app lo mostra da inoltrare (`AccessLinkModal`).
  Nel pannello Utenti, accanto a "Invia di nuovo il link", "Copia link di accesso" crea il link senza inviare
  l'email (`resendAccessLink(id, false)`, `send: false` su `/api/users/access-link`) e lo mostra da inoltrare a mano,
  per quando le email non arrivano; stessi permessi dell'invio (`canCreateRole`).
- Nessuna password viene salvata o trasmessa dall'app: login, reset e cambio password sono solo Firebase Auth.
- Un account Firebase senza profilo (o con `status: 'sospeso'`) non ha accesso.
- Nella console Firebase va **disattivata la registrazione autonoma** (Authentication > Settings >
  User actions > Enable create (sign-up)), altrimenti chiunque abbia la API key può creare account
  (restano comunque senza profilo e quindi senza accesso).

## Configurazione

Vedi `.env.example`. Serve un progetto Firebase dedicato (non quello di AgevolyApp): chiavi client
`VITE_FIREBASE_*`, service account in `FIREBASE_SERVICE_ACCOUNT_KEY`, `APP_URL`, SMTP facoltativo.
Regole: `firebase deploy --only firestore:rules`.

## Produzione

Su Render (`render.yaml`, Blueprint) all'indirizzo https://edigest.agevoly.it: ogni push su `main`
rifà build e deploy. Le variabili `VITE_FIREBASE_*` finiscono nel bundle in fase di build, quindi dopo
averle cambiate serve un nuovo deploy. Il dominio deve stare anche tra i domini autorizzati di Firebase
Authentication. Il disco di Render non è persistente: niente file salvati in locale, tutto su Firestore.

La ricerca web a pagamento con Claude per l'ATECO è disattivata di proposito
(`DISABLE_AI_ENRICHMENT="true"`): l'ATECO non trovato resta "Non trovato" e si corregge a mano.

**Mai dati anagrafici inventati o dedotti**: ciò che una fonte (VIES, RNA, Registro Imprese) non
restituisce resta vuoto. Niente ATECO ricavato dal nome, niente comune/provincia dalla partita IVA,
niente stato o data di iscrizione fissi, niente segnaposto come "Italia"/"IT" (nei PDF un dato
mancante si mostra "—"). Le aziende fittizie di `KNOWN_COMPANIES` (P.IVA 00000000001-5) sono solo
dimostrative.
