# Agevoly — nuovo modello commerciale (versione base + add-on)

Questa cartella (`C:\Users\Gabriele\progetti\AgevolyDoc`, ramo `agevolyapp-addon`) è una **copia di AgevolyApp** da cui si sta
costruendo il nuovo modello: versione base gratuita (Portfolio aziende + Calcolo De Minimis) e quattro add-on a canone annuale:
1 **Analisi dati aziendali** (Rating MCC, Dimensione d'impresa, Check List DNSH), 2 **Check-list documentale**,
3 **Simulazioni SIMEST**, 4 **Gestione multiutente** (nomina dei collaboratori). Il vecchio AgevolyDoc (solo check-list) resta
nella storia git: etichetta `agevolydoc-originale` e ramo `main` su GitHub.

## Regole di lavoro
- **Tutto offline, niente pubblicazione**: nessun push, nessun deploy, nessuna modifica a `main` o al repository di AgevolyApp.
  AgevolyApp (`C:\Users\Gabriele\Il mio Drive\Agevoly\AgevolyApp`) **non si modifica**: da lì si può solo leggere.
- Firebase: progetto **dedicato `agevolydoc`** (`firebase-applet-config.json` + `.env` + service account locale, tutti ignorati
  da git tranne la config web). Mai il progetto/database di produzione di AgevolyApp. `.firebaserc` e `render.yaml` sono
  volutamente assenti (non c'è un deploy collegato). Database Firestore `(default)`.
- Le regole (`firestore.rules`, `storage.rules`) di questa cartella NON sono state pubblicate sul progetto: pubblicarle solo su richiesta.
- Stripe, SMTP, bucket RNA e altre chiavi di AgevolyApp non sono configurati: queste funzioni girano in modalità simulata.
- Attenzione: `@types/react` non è installato, quindi `tsc` NON controlla le props dei componenti JSX. Dopo modifiche a
  componenti verificare a mano (o con un render di prova, vedi sotto).

## Modello a add-on: com'è fatto
- **Dati**: `users/{consulenteId}.addons = { <addonId>: { activeUntil, grantedAt, grantedBy, source } }`. Il campo lo scrive solo
  l'admin (regole Firestore) o il server (Admin SDK); il salvataggio generico del profilo (`saveUserToFirestore`) lo scarta.
  Collaboratori e clienti **ereditano** gli add-on del consulente titolare (`parentConsultantId`/`createdByUserId`).
  Admin: tutti gli add-on sempre.
- **Logica pura condivisa** (app e server): `src/utils/addons.ts` (catalogo, scheda→add-on, scadenza, rinnovo).
- **Interfaccia**: `Header` (voci con lucchetto, pillola "Add-on n/4", "Il mio piano"), `components/Plan/PlanModal`,
  `components/Plan/AddonLockedPanel` (schermata al posto del modulo non attivo), hook `hooks/useAddonAccess`.
  Admin: `components/Admin/AdminAddonsModal` (attivazione manuale con scadenza, +12 mesi) dal pannello Gestione Utenti.
- **Server** (`server.ts`): `GET /api/addons/me` (add-on effettivi, anche per collaboratori/clienti); blocco 403 `addon_required`
  su upload/download/inizializzazione delle check-list e sulle risposte del cliente (add-on 2) e sulla creazione di
  collaboratori (add-on 4). Analisi aziendale e SIMEST: i dati stanno nel documento azienda su Firestore, quindi il blocco è
  nelle regole (`firestore.rules`, collezione `companies`): scrivere i campi di quei moduli (dnsh*, mccRating*, companySize*,
  simestAnalyses/History/MeasureLocks) richiede l'add-on attivo del consulente di chi scrive (`activeUntilMs` sul profilo,
  aggiunto automaticamente da `saveUserAddonsToFirestore`/`buildGrant`). Svuotare o cancellare resta permesso; `simestInput`
  è libero (scritto alla creazione di ogni azienda); la LETTURA non è bloccabile per campo (il documento si legge intero).
  Le regole NON sono state provate con l'emulatore (Java 8 sul PC, emulatore non scaricato): provarle prima di pubblicarle.
- **Crediti/token: eliminati** dall'interfaccia, dall'App, dal pannello admin e dalla registrazione (nessun accredito di
  benvenuto). Le funzioni `onPerformCreditOperation`/`onCheckCreditAvailability`/`onRefundCreditOperation` che i moduli ancora
  ricevono sono no-op in `App.tsx` (restano da togliere dai singoli moduli: pulizia futura). Restano sul server gli endpoint
  Stripe di ricarica crediti (da sostituire con l'abbonamento annuale quando i prezzi saranno decisi).
- **Migrazione utenti esistenti**: `scripts/grant-addons.ts` (anteprima di default; `--apply --addons=all` per attivare;
  rifiuta di girare se la chiave non è del progetto `agevolydoc`).

## Da fare / da decidere
- Prezzi e checkout Stripe ricorrente per gli add-on (oggi: attivazione manuale dall'admin).
- Rimozione definitiva delle props crediti dai moduli e degli endpoint Stripe di ricarica.
- Blocco lato dati (regole Firestore) per analisi aziendali e SIMEST.
- Pubblicare le regole sul progetto `agevolydoc` e creare l'utente admin per provare l'app in locale.
