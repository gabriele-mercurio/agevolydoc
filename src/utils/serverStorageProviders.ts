// Livello comune sui provider di archiviazione del consulente (Google Drive, Dropbox): il server
// parla sempre con questa interfaccia, senza sapere quale servizio c'è dietro.
import type { Firestore } from 'firebase-admin/firestore';
import * as google from './serverGoogleDrive';
import * as dropbox from './serverDropbox';

export type StorageProviderName = 'google_drive' | 'dropbox';
export const STORAGE_PROVIDER_NAMES: StorageProviderName[] = ['google_drive', 'dropbox'];
export const isStorageProviderName = (v: unknown): v is StorageProviderName => v === 'google_drive' || v === 'dropbox';

export interface FolderContext {
  db: Firestore;
  consultantId: string;
  checklistId: string;
  companyName: string;
  companyVat: string;
  checklistName: string;
  rootRef: string;
}

export interface StorageProvider {
  name: StorageProviderName;
  isConfigured(): boolean;
  buildAuthUrl(redirectUri: string, state: string): string;
  exchangeCode(code: string, redirectUri: string): Promise<{ refreshToken: string; accessToken: string; email: string; scopes?: string[] }>;
  getAccessToken(cacheKey: string, refreshToken: string): Promise<string>;
  revoke(cacheKey: string, refreshToken: string): Promise<void>;
  // Cartella radice per il consulente (Google: crea "Agevoly - Documenti clienti"; Dropbox: radice dell'app = "").
  initRoot(token: string, consultantId: string): Promise<string>;
  ensureChecklistFolder(token: string, ctx: FolderContext): Promise<string>;
  uploadFile(token: string, folderRef: string, name: string, mime: string, data: Buffer, props: { checklistId: string; itemId: string }): Promise<string>;
  // Restituisce i dati del file solo se esiste, non è nel cestino ed è stato creato per questa check-list.
  verifyFile(token: string, db: Firestore, fileId: string, checklistId: string): Promise<{ name: string; mimeType?: string } | null>;
  downloadFile(token: string, fileId: string): Promise<Buffer>;
  copyFile(token: string, fileId: string, name: string, folderRef: string, props: { checklistId: string; itemId: string }): Promise<string>;
  trashFile(token: string, fileId: string): Promise<void>;
}

const googleProvider: StorageProvider = {
  name: 'google_drive',
  isConfigured: () => google.getGoogleDriveConfig().configured,
  buildAuthUrl: google.buildGoogleAuthUrl,
  exchangeCode: google.exchangeGoogleCode,
  getAccessToken: google.getGoogleAccessToken,
  revoke: async (_k, refreshToken) => google.revokeGoogleToken(refreshToken),
  initRoot: (token, consultantId) => google.ensureDriveFolder(token, `root:${consultantId}`, 'Agevoly - Documenti clienti'),
  async ensureChecklistFolder(token, ctx) {
    const name = ctx.companyName || 'Azienda';
    const companyKey = `company:${ctx.consultantId}:${(ctx.companyVat || name).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
    const companyFolder = await google.ensureDriveFolder(token, companyKey, google.sanitizeDriveName(name, 'Azienda'), ctx.rootRef);
    return google.ensureDriveFolder(token, `checklist:${ctx.checklistId}`, google.sanitizeDriveName(ctx.checklistName, 'Check-list'), companyFolder);
  },
  async uploadFile(token, folderRef, name, mime, data, props) {
    return (await google.uploadDriveFile(token, folderRef, name, mime, data, props)).id;
  },
  async verifyFile(token, _db, fileId, checklistId) {
    const meta = await google.getDriveFileMeta(token, fileId);
    if (!meta || meta.trashed || meta.appProperties?.checklistId !== checklistId) return null;
    return { name: meta.name, mimeType: meta.mimeType };
  },
  downloadFile: google.downloadDriveFile,
  copyFile: (token, fileId, name, folderRef, props) => google.copyDriveFile(token, fileId, name, folderRef, props),
  trashFile: google.trashDriveFile,
};

// Dropbox non ha proprietà applicative sui file: l'appartenenza a una check-list si verifica dal
// percorso, confrontandolo con la cartella registrata in `storage_folders/{checklistId}`.
const dropboxProvider: StorageProvider = {
  name: 'dropbox',
  isConfigured: () => dropbox.getDropboxConfig().configured,
  buildAuthUrl: dropbox.buildDropboxAuthUrl,
  exchangeCode: dropbox.exchangeDropboxCode,
  getAccessToken: dropbox.getDropboxAccessToken,
  async revoke(cacheKey, refreshToken) {
    try { await dropbox.revokeDropboxToken(await dropbox.getDropboxAccessToken(cacheKey, refreshToken)); } catch { /* best effort */ }
  },
  initRoot: async () => '',
  async ensureChecklistFolder(token, ctx) {
    const ref = ctx.db.collection('storage_folders').doc(ctx.checklistId);
    const existing = await ref.get();
    if (existing.exists && existing.data()?.provider === 'dropbox' && existing.data()?.path) return String(existing.data()!.path);

    const companyPath = `/${google.sanitizeDriveName(ctx.companyName || 'Azienda', 'Azienda')}`;
    await dropbox.ensureDropboxFolder(token, companyPath);
    const base = google.sanitizeDriveName(ctx.checklistName, 'Check-list');
    for (let n = 1; n <= 30; n++) {
      const path = `${companyPath}/${n === 1 ? base : `${base} (${n})`}`;
      if (await dropbox.createDropboxFolder(token, path)) {
        await ref.set({ provider: 'dropbox', path, pathLower: path.toLowerCase(), consultantId: ctx.consultantId, createdAt: new Date().toISOString() });
        return path;
      }
    }
    throw new Error('Impossibile trovare un nome di cartella libero su Dropbox.');
  },
  async uploadFile(token, folderRef, name, _mime, data) {
    return (await dropbox.uploadDropboxFile(token, folderRef, name, data)).id;
  },
  async verifyFile(token, db, fileId, checklistId) {
    const meta = await dropbox.getDropboxFileMeta(token, fileId);
    if (!meta) return null;
    const folder = await db.collection('storage_folders').doc(checklistId).get();
    const folderLower = String(folder.data()?.pathLower || '');
    if (!folderLower || !meta.pathLower.startsWith(`${folderLower}/`)) return null;
    return { name: meta.name };
  },
  downloadFile: dropbox.downloadDropboxFile,
  copyFile: (token, fileId, name, folderRef) => dropbox.copyDropboxFile(token, fileId, `${folderRef}/${name}`),
  trashFile: dropbox.deleteDropboxFile,
};

export function getStorageProvider(name: StorageProviderName): StorageProvider {
  return name === 'dropbox' ? dropboxProvider : googleProvider;
}
