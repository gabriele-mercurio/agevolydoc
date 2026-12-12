// Archivio Google Drive della società (solo lato server): l'amministratore collega una volta un
// account Google di EDI Consulting e i file delle check-list (fasi dei progetti) vengono salvati lì,
// in EdiGest/<Azienda>/<Progetto>/<Fase>, invece che su Firebase Storage. Ogni cartella di fase è
// condivisa in sola lettura con le persone coinvolte (vedi server.ts, syncChecklistDriveAccess).
// Scope `drive.file`: l'app vede e condivide solo i file e le cartelle che ha creato lei stessa.
import axios from 'axios';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/userinfo.email'];
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function getGoogleDriveConfig(): { clientId: string; clientSecret: string; secretKey: string; configured: boolean } {
  const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  const secretKey = (process.env.STORAGE_TOKEN_KEY || '').trim();
  return { clientId, clientSecret, secretKey, configured: Boolean(clientId && clientSecret && secretKey) };
}

function aesKey(): Buffer {
  return createHash('sha256').update(getGoogleDriveConfig().secretKey).digest();
}

// Il refresh token non viene mai salvato in chiaro né inviato al browser.
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', aesKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

export function decryptSecret(payload: string): string {
  const buf = Buffer.from(payload, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', aesKey(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

// Parametro `state` dell'OAuth: lega il ritorno da Google all'utente che ha avviato il collegamento.
export function signOAuthState(uid: string): string {
  const body = Buffer.from(`${uid}.${Date.now() + 10 * 60 * 1000}`).toString('base64url');
  const sig = createHmac('sha256', aesKey()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOAuthState(state: string): string | null {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', aesKey()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [uid, exp] = Buffer.from(body, 'base64url').toString().split('.');
  if (!uid || !exp || Date.now() > Number(exp)) return null;
  return uid;
}

export function buildGoogleAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: getGoogleDriveConfig().clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeGoogleCode(code: string, redirectUri: string): Promise<{ refreshToken: string; accessToken: string; email: string }> {
  const cfg = getGoogleDriveConfig();
  const res = await axios.post(GOOGLE_TOKEN_URL, new URLSearchParams({
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
  const { refresh_token, access_token } = res.data || {};
  if (!refresh_token || !access_token) throw new Error('Google non ha restituito il token di accesso offline.');
  let email = '';
  try {
    const info = await axios.get('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${access_token}` }, timeout: 10000 });
    email = String(info.data?.email || '');
  } catch { /* l'email è solo informativa */ }
  return { refreshToken: refresh_token, accessToken: access_token, email };
}

const accessTokenCache = new Map<string, { token: string; expiresAt: number }>();

// Lancia un errore con code='token_revoked' se l'accesso di EdiGest al Drive è stato revocato.
export async function getGoogleAccessToken(cacheKey: string, refreshToken: string): Promise<string> {
  const cached = accessTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const cfg = getGoogleDriveConfig();
  try {
    const res = await axios.post(GOOGLE_TOKEN_URL, new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
    const token = String(res.data.access_token);
    accessTokenCache.set(cacheKey, { token, expiresAt: Date.now() + Number(res.data.expires_in || 3600) * 1000 });
    return token;
  } catch (e: any) {
    if (e?.response?.data?.error === 'invalid_grant') {
      accessTokenCache.delete(cacheKey);
      const err: any = new Error('Accesso a Google Drive revocato.');
      err.code = 'token_revoked';
      throw err;
    }
    throw e;
  }
}

export async function revokeGoogleToken(refreshToken: string): Promise<void> {
  try {
    await axios.post(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(refreshToken)}`, null, { timeout: 10000 });
  } catch { /* best effort */ }
}

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

export function sanitizeDriveName(name: string, fallback: string): string {
  const clean = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return clean || fallback;
}

// Trova (o crea) una cartella identificata da una chiave stabile in appProperties: resta valida
// anche se viene rinominata o spostata su Drive.
export async function ensureDriveFolder(token: string, key: string, name: string, parentId?: string): Promise<string> {
  const safeKey = key.replace(/'/g, '');
  let q = `mimeType='${FOLDER_MIME}' and trashed=false and appProperties has { key='edigestKey' and value='${safeKey}' }`;
  if (parentId) q += ` and '${parentId}' in parents`;
  const found = await axios.get(`${DRIVE_API}/files`, { headers: authHeader(token), params: { q, fields: 'files(id)', pageSize: 1, spaces: 'drive' }, timeout: 15000 });
  if (found.data?.files?.[0]?.id) return found.data.files[0].id as string;
  const created = await axios.post(`${DRIVE_API}/files`, {
    name,
    mimeType: FOLDER_MIME,
    ...(parentId ? { parents: [parentId] } : {}),
    appProperties: { edigestKey: key },
  }, { headers: authHeader(token), params: { fields: 'id' }, timeout: 15000 });
  return created.data.id as string;
}

export async function uploadDriveFile(
  token: string,
  parentId: string,
  name: string,
  mimeType: string,
  data: Buffer,
  appProperties: Record<string, string>
): Promise<{ id: string; webViewLink?: string }> {
  const boundary = `edigest_${randomBytes(12).toString('hex')}`;
  const metadata = JSON.stringify({ name, parents: [parentId], appProperties });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const res = await axios.post(`${DRIVE_UPLOAD_API}/files`, body, {
    headers: { ...authHeader(token), 'Content-Type': `multipart/related; boundary=${boundary}` },
    params: { uploadType: 'multipart', fields: 'id,webViewLink' },
    maxBodyLength: 30 * 1024 * 1024,
    timeout: 120000,
  });
  return { id: res.data.id as string, webViewLink: res.data.webViewLink as string | undefined };
}

export async function getDriveFileMeta(token: string, fileId: string): Promise<{ id: string; name: string; mimeType: string; trashed: boolean; appProperties?: Record<string, string> } | null> {
  try {
    const res = await axios.get(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { headers: authHeader(token), params: { fields: 'id,name,mimeType,trashed,appProperties' }, timeout: 15000 });
    return res.data;
  } catch (e: any) {
    if (e?.response?.status === 404) return null;
    throw e;
  }
}

export async function downloadDriveFile(token: string, fileId: string): Promise<Buffer> {
  const res = await axios.get(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
    headers: authHeader(token),
    params: { alt: 'media' },
    responseType: 'arraybuffer',
    maxContentLength: 30 * 1024 * 1024,
    timeout: 120000,
  });
  return Buffer.from(res.data);
}

// Sposta il file nel cestino del Drive (recuperabile per 30 giorni).
export async function trashDriveFile(token: string, fileId: string): Promise<void> {
  try {
    await axios.patch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { trashed: true }, { headers: authHeader(token), params: { fields: 'id' }, timeout: 15000 });
  } catch (e: any) {
    if (e?.response?.status === 404) return;
    throw e;
  }
}

// Copia un file già presente nel Drive in un'altra cartella (usata per i documenti societari
// ereditati da una nuova check-list), con le proprie proprietà applicative.
export async function copyDriveFile(token: string, fileId: string, name: string, parentId: string, appProperties: Record<string, string>): Promise<string> {
  const res = await axios.post(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/copy`, { name, parents: [parentId], appProperties }, {
    headers: authHeader(token),
    params: { fields: 'id' },
    timeout: 60000,
  });
  return res.data.id as string;
}

// ---------------------------------------------------------------------------------------------
// Condivisioni delle cartelle (sola lettura per le persone coinvolte nel progetto)
// ---------------------------------------------------------------------------------------------

export interface DrivePermission { id: string; type: string; role: string; emailAddress?: string }

export async function listDrivePermissions(token: string, fileId: string): Promise<DrivePermission[]> {
  const res = await axios.get(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions`, {
    headers: authHeader(token), params: { fields: 'permissions(id,type,role,emailAddress)', pageSize: 100 }, timeout: 15000,
  });
  return (res.data?.permissions || []) as DrivePermission[];
}

/**
 * Condivide in sola lettura senza email di avviso. Un indirizzo senza account Google non si può
 * aggiungere in silenzio: in quel caso Google richiede l'invito via email, e si riprova così.
 */
export async function addDriveReader(token: string, fileId: string, email: string): Promise<void> {
  const create = (notify: boolean) => axios.post(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions`,
    { type: 'user', role: 'reader', emailAddress: email },
    { headers: authHeader(token), params: { sendNotificationEmail: notify, fields: 'id' }, timeout: 15000 });
  try {
    await create(false);
  } catch (e: any) {
    const reason = JSON.stringify(e?.response?.data || '');
    if (e?.response?.status === 400 && /notify|invit|notification/i.test(reason)) await create(true);
    else throw e;
  }
}

export async function removeDrivePermission(token: string, fileId: string, permissionId: string): Promise<void> {
  try {
    await axios.delete(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}`, { headers: authHeader(token), timeout: 15000 });
  } catch (e: any) {
    if (e?.response?.status === 404) return;
    throw e;
  }
}
