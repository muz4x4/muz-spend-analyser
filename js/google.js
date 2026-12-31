// Talks to Google: signing in, and the app's own files in the user's Google Drive. Used only once the user connects Drive.
// The app can reach only files it made itself (permission "drive.file"), never the rest of the Drive.
//
// The client ID is public by design: Google accepts it only from this app's address. It is shared with Muz Portfolio,
// so each app marks its files with its own name and lists only those.
const CLIENT = '143859906877-jutrdhuapac5icq971h96i8s9rpmcoi8.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file', API = 'https://www.googleapis.com', APP = 'muz-spend-analyser';
const PENDING = 'muz-spend:google';
const FIELDS = 'id,name,size,createdTime,modifiedTime,md5Checksum,appProperties';
const WORDS = {
  'signed-out': 'Google wants you to sign in again.',
  offline: 'Google Drive can’t be reached. Check that you’re online.',
  full: 'Your Google Drive is full. Free some space, then back up again.',
  gone: 'That file is no longer in Google Drive.',
  busy: 'Google Drive is busy. Try again in a few minutes.',
  refused: 'Google Drive refused. Disconnect, then connect again.',
  cancelled: 'You didn’t finish signing in to Google.',
  permission: 'Google didn’t give the app permission to keep its own files. Sign in again and leave that box ticked.',
  account: 'That’s a different Google account.',
};
export class GoogleError extends Error { constructor(reason, text) { super(text || WORDS[reason]); this.reason = reason; } }

// ---------------------------------------------------------------- signing in
// The whole page goes to Google and back: pop-ups are unreliable in Home Screen apps, and Google's own script would
// have to be loaded from Google. Must match an address listed in the Google project exactly.
const home = () => location.origin + location.pathname.replace(/index\.html$/, '');

/** ready: asked once Google is known to be there. False stays here. */
export async function leaveForGoogle({ email, silent = false, then = '', ready = () => true, wait = 5000 }) {
  // A Home Screen app has no Back button, so never leave for a page that won't load.
  try { await fetch(API + '/generate_204', { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(wait) }); } catch { throw new GoogleError('offline'); }
  if (!(await ready())) return false;
  const state = crypto.randomUUID();
  sessionStorage.setItem(PENDING, JSON.stringify({ state, then }));
  const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: home(), response_type: 'token', scope: SCOPE, state, prompt: silent ? 'none' : 'select_account' });
  if (email) q.set('login_hint', email);
  location.replace('https://accounts.google.com/o/oauth2/v2/auth?' + q);
  return true;
}
/** Google's answer, if this page was opened by one. It comes in the address, so it is taken out of there at once. */
export function takeAnswer() {
  const a = new URLSearchParams(location.hash.slice(1)), state = a.get('state');
  if (!state || !(a.get('access_token') || a.get('error'))) return null;
  history.replaceState(null, '', location.pathname + location.search);
  let asked = {};
  try { asked = JSON.parse(sessionStorage.getItem(PENDING)) || {}; } catch {}
  sessionStorage.removeItem(PENDING);
  if (asked.state !== state) return null; // not asked for by this app, so it could be for someone else's account
  const then = asked.then;
  if (a.get('error')) return { then, reason: a.get('error') === 'access_denied' ? 'cancelled' : 'signed-out' };
  if (!(a.get('scope') || '').split(' ').includes(SCOPE)) return { then, reason: 'permission' };
  return { then, token: a.get('access_token'), expiresAt: Date.now() + (+a.get('expires_in') || 3600) * 1000 };
}

// ---------------------------------------------------------------- files
async function call(token, path, options = {}, size = 0) {
  let r;
  try {
    r = await fetch(API + path, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      signal: AbortSignal.timeout(30e3 + size / 20) }); // longer for a big file on a slow connection
    if (r.ok) return options.text ? await r.text() : await r.json();
  } catch { throw new GoogleError('offline'); }
  if (r.status === 401) throw new GoogleError('signed-out');
  if (r.status === 404) throw new GoogleError('gone');
  const why = await r.text().catch(() => '');
  if (why.includes('storageQuotaExceeded')) throw new GoogleError('full');
  throw new GoogleError(r.status === 429 || r.status >= 500 || /[rR]ateLimitExceeded/.test(why) ? 'busy' : 'refused');
}
const json = (method, body) => ({ method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const tidy = f => ({ id: String(f.id), name: String(f.name), size: +f.size || 0, at: Date.parse(f.createdTime) || 0, role: f.appProperties?.role, device: f.appProperties?.device, label: f.appProperties?.label || '', auto: f.appProperties?.auto === 'yes',
  sum: f.md5Checksum || f.modifiedTime || '', changed: Date.parse(f.modifiedTime) || 0, props: f.appProperties || {} });

/** The app's files, newest first. */
export async function listFiles(token) {
  const q = new URLSearchParams({ q: `appProperties has { key='app' and value='${APP}' } and trashed=false`, fields: `files(${FIELDS})`, orderBy: 'createdTime desc', pageSize: '1000' });
  return ((await call(token, '/drive/v3/files?' + q)).files || []).map(tidy).sort((a, b) => b.at - a.at);
}
export const readFile = (token, f) => call(token, `/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`, { text: true }, f.size);
export const accountEmail = async token => String((await call(token, '/drive/v3/about?fields=user(emailAddress)')).user?.emailAddress || '');
/** To the Drive bin, where Google keeps it for 30 days. */
export const binFile = (token, id) => call(token, `/drive/v3/files/${encodeURIComponent(id)}?fields=id`, json('PATCH', { trashed: true }));
export async function makeFolder(token) {
  return tidy(await call(token, '/drive/v3/files?fields=' + FIELDS, json('POST', { name: 'Muz Spend Analyser', mimeType: 'application/vnd.google-apps.folder', appProperties: { app: APP, role: 'folder' } })));
}
export const addFile = (token, folder, name, text, props) => sendFile(token, 'POST', '', { name, parents: [folder], mimeType: BYTES }, text, props);
/** Puts new contents in a file the app made earlier. */
export const replaceFile = (token, id, text, props) => sendFile(token, 'PATCH', '/' + encodeURIComponent(id), {}, text, props);
const BYTES = 'application/octet-stream';
async function sendFile(token, method, path, meta, text, props) {
  const edge = 'part-' + crypto.randomUUID();
  const body = [`--${edge}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify({ ...meta, appProperties: { app: APP, ...props } }),
    `--${edge}`, 'Content-Type: ' + BYTES, '', text, `--${edge}--`].join('\r\n');
  return tidy(await call(token, `/upload/drive/v3/files${path}?uploadType=multipart&fields=` + FIELDS, { method, body, headers: { 'Content-Type': 'multipart/related; boundary=' + edge } }, body.length));
}
