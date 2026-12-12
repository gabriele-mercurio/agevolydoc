// Integrazione Dropbox (solo lato server): app con accesso "App folder", quindi AgevolyDoc vede
// soltanto la propria cartella dedicata (Apps/<nome app>), mai il resto del Dropbox del consulente.
// I percorsi sono relativi a quella cartella ("" = radice dell'app); i file si indirizzano per id.
import axios from 'axios';

const AUTH_URL = 'https://www.dropbox.com/oauth2/authorize';
const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const API = 'https://api.dropboxapi.com/2';
const CONTENT_API = 'https://content.dropboxapi.com/2';

export function getDropboxConfig(): { appKey: string; appSecret: string; configured: boolean } {
  const appKey = (process.env.DROPBOX_APP_KEY || '').trim();
  const appSecret = (process.env.DROPBOX_APP_SECRET || '').trim();
  const hasKey = Boolean((process.env.STORAGE_TOKEN_KEY || '').trim());
  return { appKey, appSecret, configured: Boolean(appKey && appSecret && hasKey) };
}

export const DROPBOX_REQUIRED_SCOPES = ['files.content.write', 'files.content.read', 'files.metadata.write', 'files.metadata.read'];

export function buildDropboxAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: getDropboxConfig().appKey,
    redirect_uri: redirectUri,
    response_type: 'code',
    token_access_type: 'offline',
    // Permessi richiesti in modo esplicito: senza, Dropbox può riproporre quelli di un consenso
    // precedente (dato prima che i permessi fossero salvati nella console) e il token resta incompleto.
    scope: [...DROPBOX_REQUIRED_SCOPES, 'account_info.read'].join(' '),
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function exchangeDropboxCode(code: string, redirectUri: string): Promise<{ refreshToken: string; accessToken: string; email: string; scopes: string[] }> {
  const cfg = getDropboxConfig();
  const res = await axios.post(TOKEN_URL, new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    client_id: cfg.appKey,
    client_secret: cfg.appSecret,
    redirect_uri: redirectUri,
  }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
  const { refresh_token, access_token } = res.data || {};
  if (!refresh_token || !access_token) throw new Error('Dropbox non ha restituito il token di accesso offline.');
  const scopes = String(res.data?.scope || '').split(/\s+/).filter(Boolean);
  let email = '';
  try {
    const info = await axios.post(`${API}/users/get_current_account`, null, { headers: authHeader(access_token), timeout: 10000 });
    email = String(info.data?.email || '');
  } catch { /* informativa */ }
  return { refreshToken: refresh_token, accessToken: access_token, email, scopes };
}

// Sintesi leggibile dell'errore di un'API Dropbox/Google, per messaggi e log diagnostici.
export function describeCloudError(e: any): string {
  const d = e?.response?.data;
  const requiredScope = d?.error?.required_scope ? ` richiesto: ${d.error.required_scope}` : '';
  const raw = requiredScope ? `${d?.error_summary || 'missing_scope'}${requiredScope}` : typeof d === 'string' ? d : (d?.error_summary || d?.error_description || d?.error?.message || (typeof d?.error === 'string' ? d.error : '') || e?.message || '');
  return String(raw).replace(/\s+/g, ' ').slice(0, 160);
}

const accessTokenCache = new Map<string, { token: string; expiresAt: number }>();

export async function getDropboxAccessToken(cacheKey: string, refreshToken: string): Promise<string> {
  const cached = accessTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const cfg = getDropboxConfig();
  try {
    const res = await axios.post(TOKEN_URL, new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: cfg.appKey,
      client_secret: cfg.appSecret,
    }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 });
    const token = String(res.data.access_token);
    accessTokenCache.set(cacheKey, { token, expiresAt: Date.now() + Number(res.data.expires_in || 14400) * 1000 });
    return token;
  } catch (e: any) {
    if (e?.response?.data?.error === 'invalid_grant') {
      accessTokenCache.delete(cacheKey);
      const err: any = new Error('Accesso a Dropbox revocato.');
      err.code = 'token_revoked';
      throw err;
    }
    throw e;
  }
}

export async function revokeDropboxToken(accessToken: string): Promise<void> {
  try { await axios.post(`${API}/auth/token/revoke`, null, { headers: authHeader(accessToken), timeout: 10000 }); } catch { /* best effort */ }
}

// Crea la cartella; se esiste già restituisce false (serve a scegliere un nome libero).
export async function createDropboxFolder(token: string, path: string): Promise<boolean> {
  try {
    await axios.post(`${API}/files/create_folder_v2`, { path, autorename: false }, { headers: authHeader(token), timeout: 15000 });
    return true;
  } catch (e: any) {
    if (e?.response?.status === 409 && String(e?.response?.data?.error_summary || '').includes('conflict')) return false;
    throw e;
  }
}

// Crea un livello di cartella se manca (idempotente), senza mai rinominare.
export async function ensureDropboxFolder(token: string, path: string): Promise<void> {
  await createDropboxFolder(token, path);
}

export async function uploadDropboxFile(token: string, folderPath: string, name: string, data: Buffer): Promise<{ id: string; path: string }> {
  const res = await axios.post(`${CONTENT_API}/files/upload`, data, {
    headers: {
      ...authHeader(token),
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({ path: `${folderPath}/${name}`, mode: 'add', autorename: true, mute: true }).replace(/[\u007f-￿]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4)),
    },
    maxBodyLength: 30 * 1024 * 1024,
    timeout: 120000,
  });
  return { id: String(res.data.id), path: String(res.data.path_lower || '') };
}

export async function getDropboxFileMeta(token: string, fileId: string): Promise<{ id: string; name: string; pathLower: string } | null> {
  try {
    const res = await axios.post(`${API}/files/get_metadata`, { path: fileId }, { headers: authHeader(token), timeout: 15000 });
    if (res.data?.['.tag'] !== 'file') return null;
    return { id: String(res.data.id), name: String(res.data.name), pathLower: String(res.data.path_lower || '') };
  } catch (e: any) {
    if (e?.response?.status === 409) return null;
    throw e;
  }
}

export async function downloadDropboxFile(token: string, fileId: string): Promise<Buffer> {
  const res = await axios.post(`${CONTENT_API}/files/download`, null, {
    headers: { ...authHeader(token), 'Dropbox-API-Arg': JSON.stringify({ path: fileId }) },
    responseType: 'arraybuffer',
    maxContentLength: 30 * 1024 * 1024,
    timeout: 120000,
  });
  return Buffer.from(res.data);
}

export async function copyDropboxFile(token: string, fileId: string, toPath: string): Promise<string> {
  const res = await axios.post(`${API}/files/copy_v2`, { from_path: fileId, to_path: toPath, autorename: true }, { headers: authHeader(token), timeout: 60000 });
  return String(res.data?.metadata?.id);
}

// Dropbox conserva i file eliminati e permette di ripristinarli (30 giorni).
export async function deleteDropboxFile(token: string, fileId: string): Promise<void> {
  try {
    await axios.post(`${API}/files/delete_v2`, { path: fileId }, { headers: authHeader(token), timeout: 15000 });
  } catch (e: any) {
    if (e?.response?.status === 409) return;
    throw e;
  }
}
