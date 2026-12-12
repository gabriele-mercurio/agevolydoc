# AgevolyDoc

Applicazione per **una sola** società di consulenza in finanza agevolata che fa **solo la check-list
documentale**: aziende → progetti → fasi → check-list di documenti, con stati e importi. Deriva da:

- **EdiGest** (copia del commit `8e5b4df`): repository documentale, utenti e autorizzazioni;
- **AgevolyApp**: salvataggio dei documenti su Firebase Storage, Google Drive e Dropbox, e grafica.

Niente crediti/Stripe, niente De Minimis, SIMEST, Rating MCC, dimensione d'impresa, contratti, compensi,
PDF, RNA, AI. Testi dell'interfaccia e commenti in italiano. Nell'interfaccia le check-list si chiamano
**"Progetti"** (nel codice e nei dati restano `checklist`).

Stack: React 19 + Vite + Tailwind 4, Express in `server.ts` (API + Vite in sviluppo), Firebase Auth +
Firestore + Storage (Admin SDK lato server). **Usa un progetto Firebase dedicato**: mai quello di
EdiGest o AgevolyApp (`.firebaserc` non è nel repository apposta).

## Grafica

Stessa impostazione di AgevolyApp: navy `#12202F` / `#1F3A5F`, oro `#B8862E`, sfondo `#F0F2EF`, bordi
`#D6DCD4`, verde `#3C6E47` per i successi; titoli serif; icona `AgevolyIcon` (`src/components/common`),
favicon `public/favicon.svg`. Le email usano `wrapEmailHtml` (solo testo, nessun logo allegato). I colori sono
scritti nelle classi (`bg-[#1F3A5F]`); i token di `src/index.css` coincidono con quelli di AgevolyApp.

## Comandi

- `npm run dev` — server Express + Vite su `PORT` (default 3000)
- `npm run lint` — `tsc --noEmit`
- `npm run build` — build frontend + bundle del server in `dist/`
- `npm run check:lifecycle` — collaudo del ciclo di vita dei progetti
- `npm run create-admin -- email "Nome" [--password]` — crea/promuove un amministratore e stampa il link per
  impostare la password (serve per il primo accesso)

## Modello degli accessi (come EdiGest)

Ruoli in `users/{uid}.role`: `admin` (tutto), `consulente` (aziende create da lui o assegnate dall'admin),
`collaboratore` (UI "Tecnico": aziende e fasi assegnate), `client` (solo le proprie fasi, scrive solo tramite
`POST /api/checklist/client-item-update`). L'accesso a aziende/fasi/progetti è l'elenco `visibleToUserIds`;
solo l'admin legge per ruolo. Gli utenti li crea il server (`POST /api/users/create`) con link Firebase per
impostare la password.

Da tenere allineati: `src/utils/accessControl.ts` (client), `firestore.rules` e `storage.rules`, `server.ts`
(`requireRole`, `canAccessCompanyDoc`: l'Admin SDK bypassa le regole). Progetti con fasi e importi:
`src/utils/projectLifecycle.ts`, `ProjectPanel`, regole `projectLocksRespected` (importi confermati bloccati,
li sblocca solo l'admin). Catalogo bandi con modelli di check-list: `src/utils/bandi.ts`, `BandiPage`.

## Archiviazione dei documenti

Una sola destinazione attiva alla volta, scelta dall'admin (menu del profilo → "Archiviazione file",
`StorageSettingsModal`): **Firebase Storage** (sempre disponibile), **Google Drive** o **Dropbox** collegati
con OAuth. I file già salvati restano dove sono e si aprono finché il servizio resta collegato.

- Stato in `serverSecrets/storage` (solo server): `{ activeProvider, providers: { google_drive?, dropbox? } }`
  con refresh token cifrato (AES-256-GCM, `STORAGE_TOKEN_KEY`); lo `state` OAuth è firmato.
- `src/utils/serverStorageProviders.ts` — interfaccia comune `StorageProvider` (implementazioni:
  `serverGoogleDrive.ts` con `appProperties` `agevolydocKey/ChecklistId/ItemId`, `serverDropbox.ts` con
  "App folder" e registro cartelle `storage_folders`). Cartelle: `AgevolyDoc/<Azienda>/<Progetto>/<Fase>`.
- Rotte `/api/storage/*` in `server.ts`: `status`, `google|dropbox/connect|callback`, `disconnect`, `active`,
  `checklist-init`, `sync-access`, `upload`, `file`. Il collegamento lo fa solo l'admin.
- Google Drive: ogni cartella di fase è condivisa in sola lettura con chi vede la fase
  (`syncChecklistDriveAccess`); Dropbox si legge solo tramite il server.
- Client: `src/firebase.ts` (`getStorageStatus`, `uploadChecklistFile`, `openAttachedFile`,
  `initChecklistStorageFolder`, `syncStorageAccessLater`). Il file allegato porta `provider` + `externalId`;
  la fase `storageFolder: { provider, ref, url? }`. Se il cloud attivo è stato revocato il caricamento si
  ferma con un errore (nessun ripiego silenzioso su Storage).
- I clienti non vedono mai il cloud: scaricano dal server, che controlla l'accesso alla fase.

## Configurazione

Variabili in `.env.example` (Firebase client e server, `APP_URL`, SMTP, `STORAGE_TOKEN_KEY`,
`GOOGLE_OAUTH_*`, `DROPBOX_APP_*`). URI di ritorno OAuth: `{APP_URL}/api/storage/google/callback` e
`{APP_URL}/api/storage/dropbox/callback`. Dropbox: app con accesso "App folder" e permessi
`files.content.write/read`, `files.metadata.write/read`, `account_info.read` (da salvare prima del collegamento).
Regole: `firebase deploy --only firestore:rules,storage` sul **progetto di AgevolyDoc**.

## Produzione

Render (`render.yaml`, Blueprint): ogni push su `main` ridistribuisce; `GET /api/health` per il controllo.
