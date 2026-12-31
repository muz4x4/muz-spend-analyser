// Encrypted on-device storage.
// A random 256-bit data key encrypts the app data (AES-GCM).
// The data key is stored only in wrapped (encrypted) form:
//   - wrapped with a key derived from the passphrase (PBKDF2-SHA256, 600k iterations)
//   - optionally wrapped with a key from a passkey (WebAuthn PRF, i.e. Face ID / Touch ID)
//   - optionally ("lock off") wrapped with a device key: a non-extractable AES key that the
//     browser keeps in IndexedDB. Scripts can use it but never read it out, so the data stays
//     encrypted at rest, and the device's own lock screen is the protection.

const DB = 'muz-spend-analyser';
const STORE = 'kv';
const ITER = 600000;
const enc = new TextEncoder();
const dec = new TextDecoder();

// Converted in chunks: Safari limits how many values can be passed to one function call,
// so spreading a large array (the encrypted data) throws "Maximum call stack size exceeded".
export const b64 = buf => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { d.close(); res(req && req.result); };
    tx.onerror = tx.onabort = () => { d.close(); rej(tx.error || new Error('Storage stopped part way')); };
  });
}
const get = k => idb('readonly', s => s.get(k));
const put = (k, v) => idb('readwrite', s => s.put(v, k));

async function passKey(pass, salt, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function prfKey(prfOutput) {
  const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('muz-spend-analyser'), info: enc.encode('data-key-wrap') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// Data is gzip-compressed before encryption when the browser can (CompressionStream: Safari 16.4+,
// Chrome 80+, Firefox 113+). Compress-then-encrypt is safe here: nothing an outsider controls is
// mixed in and no one observes sizes interactively. Older stored data has no z flag and opens as-is.
const canZip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
async function seal(key, bytes, zip = false) {
  const z = zip && canZip;
  if (z) bytes = await pipe(bytes, new CompressionStream('gzip'));
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return z ? { iv: b64(iv), ct: b64(ct), z: 1 } : { iv: b64(iv), ct: b64(ct) };
}
async function open(key, box) {
  const bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct)));
  if (!box.z) return bytes;
  if (!canZip) throw new Error('This browser is too old to open compressed data. Update iOS/Safari and try again.');
  return pipe(bytes, new DecompressionStream('gzip'));
}
const importData = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

let dataKey = null;
let rawKeyForWrap = null; // kept only while unlocked, to allow adding Face ID

export const isUnlocked = () => !!dataKey;
export async function getMeta() { return get('meta'); }
export async function hasVault() { return !!(await get('meta')); }

export async function create(pass) {
  if (await hasVault()) throw changedElsewhere(); // set up in another window meanwhile
  const raw = rand(32);
  const salt = rand(16);
  const meta = { v: 1, salt: b64(salt), iter: ITER, pw: await seal(await passKey(pass, salt), raw), bio: null, created: new Date().toISOString() };
  await put('meta', meta);
  dataKey = await importData(raw);
  rawKeyForWrap = raw;
}

export async function unlockWithPassphrase(pass) {
  const meta = await get('meta');
  try {
    const raw = await open(await passKey(pass, unb64(meta.salt), meta.iter), meta.pw);
    dataKey = await importData(raw);
    rawKeyForWrap = raw;
    return true;
  } catch { return false; }
}

/** Is this the app passphrase? Checks it against the saved key without unlocking or changing anything. */
export async function checkPassphrase(pass) {
  const meta = await get('meta');
  if (!meta || !pass) return false;
  try { await open(await passKey(pass, unb64(meta.salt), meta.iter), meta.pw); return true; } catch { return false; }
}

export async function changePassphrase(pass) {
  const meta = await get('meta');
  const salt = rand(16);
  meta.salt = b64(salt); meta.iter = ITER;
  meta.pw = await seal(await passKey(pass, salt), rawKeyForWrap);
  await put('meta', meta);
}

export function lock() { dataKey = null; rawKeyForWrap = null; }

// Every save has its own random iv, so it also tells saves apart. These are the ones this window has read or written.
const mine = new Set();
const changedElsewhere = () => Object.assign(new Error('The app was changed in another window or tab. Reload, then try again.'), { elsewhere: true });

/** The saved data, or null only when nothing has ever been saved. Throws if saved data is there but can't be read. */
export async function load() {
  // iPhone and iPad sometimes lose their connection to storage for a moment, so try a few times.
  for (let n = 0; ; n++) {
    try {
      const box = await get('data');
      if (!box) {
        const meta = await get('meta');
        if (meta?.saved) throw new Error('The saved data is missing');
        return null;
      }
      const state = JSON.parse(dec.decode(await open(dataKey, box)));
      mine.clear(); mine.add(box.iv);
      return state;
    } catch (e) {
      if (n >= 3) throw e;
      await new Promise(r => setTimeout(r, 200 * (n + 1)));
    }
  }
}
/** Saves everything, unless another window has saved since this one last read or saved. Then nothing is written. */
export async function save(state, sync) {
  const box = await seal(dataKey, enc.encode(JSON.stringify(state)), true);
  const notes = sync && await seal(dataKey, enc.encode(JSON.stringify(sync)), true);
  let why;
  try {
    await idb('readwrite', s => {
      const meta = s.get('meta'), now = s.get('data');
      now.onsuccess = () => {
        try {
          if (!meta.result || (now.result ? !mine.has(now.result.iv) : meta.result.saved)) throw changedElsewhere();
          mine.add(box.iv);
          s.put(box, 'data');
          if (notes) s.put(notes, 'sync'); // both or neither, or old data here could look like new changes
          // Also note that data has been saved, so missing data is never mistaken for a new, empty app.
          if (!meta.result.saved) s.put({ ...meta.result, saved: true }, 'meta');
        } catch (e) { why = e; s.transaction.abort(); }
      };
    });
  } catch (e) { throw why || e; }
}

export async function erase() {
  lock();
  await new Promise(res => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}

// ---------- Face ID / Touch ID via passkey PRF ----------
export const bioPossible = () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);

export async function enableBio() {
  const salt = rand(32);
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Muz Spend Analyser', id: location.hostname },
      user: { id: rand(16), name: 'Muz Spend Analyser', displayName: 'Muz Spend Analyser' },
      challenge: rand(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      timeout: 60000,
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  const ext = cred.getClientExtensionResults();
  if (!ext.prf || ext.prf.enabled === false) throw new Error('This browser or device does not support unlocking with a passkey (PRF). Use your passphrase instead.');
  let out = ext.prf.results && ext.prf.results.first;
  if (!out) out = await bioEval(cred.rawId, salt);
  if (!out) throw new Error('The passkey was created but did not return a key. Use your passphrase instead.');
  const meta = await get('meta');
  meta.bio = { id: b64(cred.rawId), salt: b64(salt), box: await seal(await prfKey(out), rawKeyForWrap) };
  await put('meta', meta);
}

async function bioEval(rawId, salt) {
  const a = await navigator.credentials.get({
    publicKey: {
      challenge: rand(32), timeout: 60000, userVerification: 'required', rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: rawId }],
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  const r = a.getClientExtensionResults();
  return r.prf && r.prf.results && r.prf.results.first;
}

export async function unlockWithBio() {
  const meta = await get('meta');
  if (!meta.bio) return false;
  const out = await bioEval(unb64(meta.bio.id), unb64(meta.bio.salt));
  if (!out) return false;
  const raw = await open(await prfKey(out), meta.bio.box);
  dataKey = await importData(raw);
  rawKeyForWrap = raw;
  return true;
}

export async function disableBio() {
  const meta = await get('meta');
  meta.bio = null;
  await put('meta', meta);
}

// ---------- Lock off: open without a passphrase on this device ----------
export async function enableDevice() {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const meta = await get('meta');
  meta.dev = await seal(key, rawKeyForWrap);
  await put('devkey', key);
  await put('meta', meta);
}
export async function disableDevice() {
  const meta = await get('meta');
  meta.dev = null;
  await put('meta', meta);
  await idb('readwrite', s => s.delete('devkey'));
}
export async function unlockWithDevice() {
  const meta = await get('meta');
  if (!meta?.dev) return false;
  try {
    const key = await get('devkey');
    if (!key) return false;
    const raw = await open(key, meta.dev);
    dataKey = await importData(raw);
    rawKeyForWrap = raw;
    return true;
  } catch { return false; }
}

// ---------- Encrypted backup file (uses the passphrase) ----------
export async function exportBackup(state, pass) {
  const salt = rand(16);
  const key = await passKey(pass, salt);
  const box = await seal(key, enc.encode(JSON.stringify(state)), true);
  return JSON.stringify({ app: 'muz-spend-analyser', kind: 'encrypted-backup', v: 1, created: new Date().toISOString(), salt: b64(salt), iter: ITER, ...box });
}
// ---------- Backups made without typing the passphrase (Google Drive) ----------
/** `from` gives the salt of a file to open. Without it: the key a backup made with this passphrase uses, so later ones can be made by themselves. Keep it only through saveDrive. */
export async function backupKey(pass, from) {
  const salt = from ? unb64(from.salt) : rand(16), iter = from?.iter || ITER, base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const key = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, 256);
  return { salt: b64(salt), iter, key: b64(key) };
}
/** The same file as exportBackup makes, opened with the passphrase that the key came from. */
export async function sealBackup(state, { salt, iter, key }) {
  const box = await seal(await importData(unb64(key)), enc.encode(JSON.stringify(state)), true);
  return JSON.stringify({ app: 'muz-spend-analyser', kind: 'encrypted-backup', v: 1, created: new Date().toISOString(), salt, iter, ...box });
}
/** This device's Google Drive record, encrypted like the rest. It can always be made again by connecting, so null if unreadable. */
export async function loadDrive() {
  const box = await get('drive');
  if (!box) return null;
  try { return JSON.parse(dec.decode(await open(dataKey, box))); } catch { return null; }
}
export async function saveDrive(d) { await put('drive', await seal(dataKey, enc.encode(JSON.stringify(d)))); }
/** When Google's pass runs out: { until, tried }. Only times, so it can be read while the app is locked. Null if there is no pass to renew. */
export const loadPassTime = async () => (await get('pass')) || null;
export const savePassTime = t => (t ? put('pass', t) : idb('readwrite', s => s.delete('pass')));
/** False if another window has saved since this one last read or saved. */
export async function isCurrent() { const box = await get('data'); return !!box && mine.has(box.iv); }

// ---------- Syncing ----------
/** What this device knows about syncing: every synced item and when it changed. Null if there is none. Throws if it can't be read. */
export async function loadSync() {
  const box = await get('sync');
  return box ? JSON.parse(dec.decode(await open(dataKey, box))) : null;
}
/** Saved only if no other window has changed the data since. */
export async function saveSync(sync) {
  const box = await seal(dataKey, enc.encode(JSON.stringify(sync)), true);
  let why;
  try {
    await idb('readwrite', s => {
      const now = s.get('data');
      now.onsuccess = () => { if (now.result && mine.has(now.result.iv)) s.put(box, 'sync'); else { why = changedElsewhere(); s.transaction.abort(); } };
    });
  } catch (e) { throw why || e; }
}
export const clearSync = () => idb('readwrite', s => s.delete('sync'));
/** Locks and opens what goes between devices. lock: { salt, iter, key } from backupKey. */
export async function sealSync(value, { salt, iter, key }) {
  return JSON.stringify({ app: 'muz-spend-analyser', kind: 'sync', v: 1, salt, iter, ...(await seal(await importData(unb64(key)), enc.encode(JSON.stringify(value)), true)) });
}
export async function openSync(text, { key }) {
  const f = JSON.parse(text);
  if (f.app !== 'muz-spend-analyser' || f.kind !== 'sync') throw new Error('Not a sync file.');
  return JSON.parse(dec.decode(await open(await importData(unb64(key)), f)));
}

export async function importBackup(text, pass) {
  const f = JSON.parse(text);
  if (f.app !== 'muz-spend-analyser' || f.kind !== 'encrypted-backup') throw new Error('This is not a Muz Spend Analyser backup file.');
  try {
    const key = await passKey(pass, unb64(f.salt), f.iter);
    return { created: f.created, data: JSON.parse(dec.decode(await open(key, f))) };
  } catch { throw new Error('Wrong passphrase for this backup.'); }
}

export async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
  return false;
}
