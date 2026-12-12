// Livello comune sui servizi cloud in cui l'amministratore può far salvare i documenti caricati
// (Google Drive, Dropbox): il server parla sempre con questa interfaccia, senza sapere quale
// servizio c'è dietro. Firebase Storage non passa da qui: lo scrive direttamente il browser.
import type { Firestore } from 'firebase-admin/firestore';
import * as google from './serverGoogleDrive';
import * as dropbox from './serverDropbox';

export type StorageProviderName = 'google_drive' | 'dropbox';
export type ActiveStorage = 'firebase' | StorageProviderName;
export const STORAGE_PROVIDER_NAMES: StorageProviderName[] = ['google_drive', 'dropbox'];
export const isStorageProviderName = (v: unknown): v is StorageProviderName => v === 'google_drive' || v === 'dropbox';
export const PROVIDER_LABELS: Record<StorageProviderName, string> = { google_drive: 'Google Drive', dropbox: 'Dropbox' };

/** Indirizzo breve usato nell'URL di ritorno dell'OAuth: /api/storage/<slug>/callback. */
export const PROVIDER_SLUGS: Record<string, StorageProviderName> = { google: 'google_drive', dropbox: 'dropbox' };
export const providerSlug = (p: StorageProviderName) => (p === 'dropbox' ? 'dropbox' : 'google');

export const STORAGE_ROOT_FOLDER = 'AgevolyDoc';

const normVat = (v?: string) => String(v || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/^IT/i, '');

/** Dati della fase (check-list) di cui serve la cartella. */
export interface FolderChecklist {
  id: string;
  name?: string;
  companyVat?: string;
  companyName?: string;
  projectId?: string;
  projectName?: string;
  projectPhase?: string;
}

export interface FolderRef {
  /** Identificativo della cartella: id su Google Drive, percorso su Dropbox. */
  ref: string;
  /** Indirizzo per aprirla nel browser, se il servizio ne ha uno stabile. */
  url?: string;
}

export interface StorageProvider {
  name: StorageProviderName;
  label: string;
  isConfigured(): boolean;
  buildAuthUrl(redirectUri: string, state: string): string;
  exchangeCode(code: string, redirectUri: string): Promise<{ refreshToken: string; accessToken: string; email: string; scopes?: string[] }>;
  getAccessToken(cacheKey: string, refreshToken: string): Promise<string>;
  revoke(cacheKey: string, refreshToken: string): Promise<void>;
  /** Prepara la cartella radice subito dopo il collegamento. */
  initRoot(token: string): Promise<void>;
  /** Cartella della fase: <Azienda>/<Progetto>/<Fase> (le fasi senza progetto stanno sotto l'azienda). */
  ensureChecklistFolder(token: string, db: Firestore, chk: FolderChecklist): Promise<FolderRef>;
  uploadFile(token: string, folderRef: string, name: string, mime: string, data: Buffer, props: { checklistId: string; itemId: string }): Promise<string>;
  /** Dati del file solo se esiste, non è nel cestino ed è stato creato per questa fase. */
  verifyFile(token: string, db: Firestore, fileId: string, checklistId: string): Promise<{ name: string; mimeType?: string } | null>;
  /** Nome e tipo di un file esistente, per scaricarlo. */
  fileMeta(token: string, fileId: string): Promise<{ name: string; mimeType?: string } | null>;
  downloadFile(token: string, fileId: string): Promise<Buffer>;
}

const googleProvider: StorageProvider = {
  name: 'google_drive',
  label: PROVIDER_LABELS.google_drive,
  isConfigured: () => google.getGoogleDriveConfig().configured,
  buildAuthUrl: google.buildGoogleAuthUrl,
  exchangeCode: google.exchangeGoogleCode,
  getAccessToken: google.getGoogleAccessToken,
  revoke: async (_k, refreshToken) => google.revokeGoogleToken(refreshToken),
  async initRoot(token) {
    await google.ensureDriveFolder(token, 'root', STORAGE_ROOT_FOLDER);
  },
  async ensureChecklistFolder(token, _db, chk) {
    const root = await google.ensureDriveFolder(token, 'root', STORAGE_ROOT_FOLDER);
    const vat = normVat(chk.companyVat) || 'senza-piva';
    const company = await google.ensureDriveFolder(token, `company:${vat}`, google.sanitizeDriveName(chk.companyName || vat, vat), root);
    const parent = chk.projectId
      ? await google.ensureDriveFolder(token, `project:${chk.projectId}`, google.sanitizeDriveName(chk.projectName || 'Progetto', 'Progetto'), company)
      : company;
    const folderId = await google.ensureDriveFolder(token, `checklist:${chk.id}`, google.sanitizeDriveName(chk.projectPhase || chk.name || '', 'Fase'), parent);
    return { ref: folderId, url: `https://drive.google.com/drive/folders/${folderId}` };
  },
  async uploadFile(token, folderRef, name, mime, data, props) {
    return (await google.uploadDriveFile(token, folderRef, name, mime, data, {
      agevolydocChecklistId: props.checklistId,
      agevolydocItemId: props.itemId,
    })).id;
  },
  async verifyFile(token, _db, fileId, checklistId) {
    const meta = await google.getDriveFileMeta(token, fileId);
    if (!meta || meta.trashed || meta.appProperties?.agevolydocChecklistId !== checklistId) return null;
    return { name: meta.name, mimeType: meta.mimeType };
  },
  async fileMeta(token, fileId) {
    const meta = await google.getDriveFileMeta(token, fileId);
    if (!meta || meta.trashed) return null;
    return { name: meta.name, mimeType: meta.mimeType };
  },
  downloadFile: google.downloadDriveFile,
};

// Dropbox non ha proprietà applicative sui file: l'appartenenza a una fase si verifica dal
// percorso, confrontandolo con la cartella registrata in `storage_folders/checklist:{id}`. Anche
// le cartelle di azienda e progetto si registrano, così restano le stesse anche se due aziende o
// due progetti hanno lo stesso nome (la seconda ottiene "Nome (2)").
async function ensureDropboxFolderFor(db: Firestore, token: string, key: string, parentPath: string, rawName: string, fallback: string): Promise<string> {
  const ref = db.collection('storage_folders').doc(key);
  const existing = await ref.get();
  if (existing.exists && existing.data()?.provider === 'dropbox' && existing.data()?.path) return String(existing.data()!.path);

  const base = google.sanitizeDriveName(rawName, fallback);
  for (let n = 1; n <= 30; n++) {
    const path = `${parentPath}/${n === 1 ? base : `${base} (${n})`}`;
    if (await dropbox.createDropboxFolder(token, path)) {
      await ref.set({ provider: 'dropbox', path, pathLower: path.toLowerCase(), createdAt: new Date().toISOString() });
      return path;
    }
  }
  throw new Error('Impossibile trovare un nome di cartella libero su Dropbox.');
}

const dropboxProvider: StorageProvider = {
  name: 'dropbox',
  label: PROVIDER_LABELS.dropbox,
  isConfigured: () => dropbox.getDropboxConfig().configured,
  buildAuthUrl: dropbox.buildDropboxAuthUrl,
  exchangeCode: dropbox.exchangeDropboxCode,
  getAccessToken: dropbox.getDropboxAccessToken,
  async revoke(cacheKey, refreshToken) {
    try { await dropbox.revokeDropboxToken(await dropbox.getDropboxAccessToken(cacheKey, refreshToken)); } catch { /* best effort */ }
  },
  // La radice è la cartella dell'app (Apps/<nome app>): non serve crearla.
  async initRoot() { /* niente da fare */ },
  async ensureChecklistFolder(token, db, chk) {
    const vat = normVat(chk.companyVat) || 'senza-piva';
    const company = await ensureDropboxFolderFor(db, token, `company:${vat}`, '', chk.companyName || vat, vat);
    const parent = chk.projectId
      ? await ensureDropboxFolderFor(db, token, `project:${chk.projectId}`, company, chk.projectName || 'Progetto', 'Progetto')
      : company;
    const path = await ensureDropboxFolderFor(db, token, `checklist:${chk.id}`, parent, chk.projectPhase || chk.name || '', 'Fase');
    return { ref: path };
  },
  async uploadFile(token, folderRef, name, _mime, data) {
    return (await dropbox.uploadDropboxFile(token, folderRef, name, data)).id;
  },
  async verifyFile(token, db, fileId, checklistId) {
    const meta = await dropbox.getDropboxFileMeta(token, fileId);
    if (!meta) return null;
    const folder = await db.collection('storage_folders').doc(`checklist:${checklistId}`).get();
    const folderLower = String(folder.data()?.pathLower || '');
    if (!folderLower || !meta.pathLower.startsWith(`${folderLower}/`)) return null;
    return { name: meta.name };
  },
  async fileMeta(token, fileId) {
    const meta = await dropbox.getDropboxFileMeta(token, fileId);
    return meta ? { name: meta.name } : null;
  },
  downloadFile: dropbox.downloadDropboxFile,
};

export function getStorageProvider(name: StorageProviderName): StorageProvider {
  return name === 'dropbox' ? dropboxProvider : googleProvider;
}

/** Identificativo di file accettato per ciascun servizio (Dropbox usa "id:..."). */
export const isPlausibleExternalId = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w:\-=]{6,256}$/.test(v);
