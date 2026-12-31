// Encrypted backups in the user's own Google Drive. The files are the same as a backup saved by hand, so either can be restored.
// What this device needs for it (the sign-in, and the key made from the passphrase) is saved encrypted and never goes in a backup.
import * as store from './store.js';
import { GoogleError, leaveForGoogle, takeAnswer, listFiles, readFile, accountEmail, binFile, makeFolder, addFile } from './google.js';
import { device } from './device.js';

const KEEP = 7;               // for each device, since two devices can hold different data
const WAIT = 20e3;            // after the last change, so one backup holds a run of them
const MARGIN = 60e3;          // a sign-in this close to its end counts as over
const LOCKED = 'locked';
const RENEW_GAP = 10 * 60e3;  // so a sign-in that doesn't work can't go round and round

let D = null;                 // this device's record, only while unlocked
let refused = false;          // Google wouldn't renew the sign-in at the lock screen
let answer = takeAnswer();    // read straight away, so the pass never stays in the address
let checked = '';             // the pass already known to be for the right account
let busy = '', problem = '', app = null;

export const cameFromGoogle = !!answer;
export const isOn = () => !!D?.key;
export const isBusy = () => !!busy;
export const isBackingUp = () => busy === 'user';
const token = () => (D?.token && Date.now() < D.expiresAt - MARGIN ? D.token : '');
const change = () => app.state()?.settings.changed || 'start';
export const isBackedUp = () => isOn() && !D.unfinished && D.saved === change();
export const status = () => ({ on: isOn(), email: D?.email || '', at: D?.at || null, problem, needsSignIn: isOn() && !token(), refused: refused && !token(), saved: isBackedUp(), unfinished: !!D?.unfinished, snoozed: Date.now() < (D?.later || 0) });
const keep = async patch => { if (!D) throw new Error('The app locked before Google Drive had finished.'); D = { ...D, ...patch }; await store.saveDrive(D); };

/** app: { state(): the data to back up or null, held(): what leaving would interrupt, locks(): true if opening again
 * needs the passphrase, leaving(): about to go to Google, changed(): something here changed } */
export async function start(a) {
  app = a; problem = ''; checked = ''; refused = false;
  D = await store.loadDrive() || { device: crypto.randomUUID() };
  const got = answer; answer = null;
  if (isOn() && D.expiresAt && !(await store.loadPassTime())) await store.savePassTime({ until: D.expiresAt, tried: 0 }); // connected before 0.19.1
  if (!got || !isOn()) return '';
  if (got.token) { await keep({ token: got.token, expiresAt: got.expiresAt, mustAsk: false }); await store.savePassTime({ until: got.expiresAt, tried: 0 }); }
  else if (got.then === LOCKED) { refused = true; return ''; } // tried without the account's name, so not the last word
  else { await keep({ token: '', mustAsk: true }); if (got.reason !== 'signed-out') problem = new GoogleError(got.reason).message; }
  return got.token ? got.then : '';
}
export function stop() { D = null; checked = ''; problem = ''; }

/** pass has been checked as the app passphrase. */
export async function connect(pass) {
  await keep({ ...(await store.backupKey(pass)), email: '', token: '', saved: null, at: null, unfinished: false, mustAsk: false, later: 0 });
  try { await leaveForGoogle({ then: 'connected' }); } catch (e) { await disconnect(); throw e; }
}
export const signIn = then => leaveForGoogle({ email: D.email, then });
export async function passphraseChanged(pass) { if (isOn()) await keep(await store.backupKey(pass)); }
export async function disconnect() { D = { device: D.device }; problem = ''; await store.saveDrive(D); await store.savePassTime(null); }
export const later = () => keep({ later: Date.now() + 864e5 });

/** Another account's Drive looks empty, so backing up there would seem to work while the real backups go stale. */
async function rightAccount() {
  if (!token()) throw new GoogleError('signed-out');
  if (checked === D.token) return;
  const email = await accountEmail(D.token);
  if (D.email && email.toLowerCase() !== D.email.toLowerCase()) {
    await keep({ token: '', mustAsk: true });
    throw new GoogleError('account', `You signed in as ${email}, but this device backs up to ${D.email}. Nothing was sent. Sign in as ${D.email}, or disconnect first to change accounts.`);
  }
  if (!D.email) await keep({ email });
  checked = D.token;
}
/** One job at a time, also across windows. Nothing happens in the others. */
async function job(work, isSync = false) {
  // Syncing looks at Drive every minute or so, which the user can't see. So wait for that rather than refuse.
  for (let n = 0; busy === 'sync' && !isSync && n < 200; n++) await new Promise(r => setTimeout(r, 100));
  if (busy) throw new Error('Google Drive is already busy. Wait a moment.');
  busy = isSync ? 'sync' : 'user';
  try {
    const run = async lock => { if (!lock) throw new Error('Google Drive is busy in another window.'); return work(); };
    const r = await (navigator.locks ? navigator.locks.request('muz-spend-drive', { ifAvailable: true }, run) : run(true));
    if (!isSync) problem = '';
    return r;
  } catch (e) {
    if (D && e.reason === 'signed-out') await keep({ token: '' });
    if (!isSync || e.reason === 'account') problem = e.message;
    throw e;
  } finally { busy = ''; if (!isSync) app.changed(); }
}
/** For sync.js: this device's record, the pass, and a turn at Drive after checking the account. */
export const forSync = { record: () => D, keep, token: () => D.token, hasPass: () => !!token(), job: work => job(async () => { await rightAccount(); return work(); }, true) };

export const backUp = (auto = false, step = () => {}) => job(async () => {
  await rightAccount();
  if (!(await store.isCurrent())) throw new Error('The app was changed in another window. Reload first.');
  await keep({ unfinished: true });
  step('Locking your data with your passphrase');
  const at = Date.now(), made = change(), day = t => new Date(t).toDateString();
  const text = await store.sealBackup(app.state(), D);
  const files = await listFiles(D.token);
  step('Sending it to Google Drive');
  const folder = files.filter(f => f.role === 'folder').pop() || await makeFolder(D.token);
  const stamp = new Date(at - new Date(at).getTimezoneOffset() * 60e3).toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const added = await addFile(D.token, folder.id, `muz-spend-backup-${stamp}.json`, text, { role: 'backup', device: D.device, label: device().label.slice(0, 40), ...(auto ? { auto: 'yes' } : {}) });
  await keep({ unfinished: false, saved: made, at, later: 0 });
  // Old ones go only now that the new one is safely there. A day's later automatic backup replaces its earlier one.
  const mine = files.filter(f => f.role === 'backup' && f.device === D.device && f.id !== added.id);
  const same = auto ? mine.filter(f => f.auto && day(f.at) === day(at)) : [];
  const extra = mine.filter(f => !same.includes(f)).slice(KEEP - 1);
  // The backup itself is done, so a problem tidying up can wait for the next one.
  for (const f of [...same, ...extra]) await binFile(D.token, f.id).catch(e => console.warn('Old backup kept', e));
});
export const backups = () => job(async () => { await rightAccount(); return (await listFiles(D.token)).filter(f => f.role === 'backup').map(f => ({ ...f, here: f.device === D.device })); });
export const read = f => job(async () => { await rightAccount(); return readFile(D.token, f); });

/** Called every few seconds. Backs up by itself, and renews the sign-in when that interrupts nothing. */
export async function tick(idle) {
  if (!isOn() || busy || document.hidden || !navigator.onLine || !app.state()?.txns.length || isBackedUp()) return;
  if (!D.unfinished && Math.abs(Date.now() - (Date.parse(change()) || 0)) < WAIT) return;
  if (token()) {
    if (tick.failed && Date.now() - tick.failed < 5 * 60e3) return;
    try { await backUp(true); tick.failed = 0; } catch (e) { tick.failed = Date.now(); console.warn('Automatic backup', e); }
  } else await renew(idle);
}
/** Gets a new pass without asking, if that interrupts nothing. */
export async function renew(idle) {
  if (!D.email || D.mustAsk || idle < 10e3 || app.held() || Date.now() - (D.renewed || 0) < RENEW_GAP) return;
  if (Date.now() < noNet + NET_GAP) return;
  // Counts as a try only once Google can be reached. Otherwise one try with no connection would stop them all for a while.
  try { await leaveForGoogle({ email: D.email, silent: true, ready: async () => { if (app.held()) return false; await keep({ renewed: Date.now() }); app.leaving(); return !app.held(); } }); } catch { noNet = Date.now(); }
}
let noNet = 0; // when Google last couldn't be reached
const NET_GAP = 20e3;
/** While the app is locked a trip to Google interrupts nothing. Once unlocked it would, as coming back needs the passphrase again.
 * So the pass is renewed at the lock screen when it has under half an hour left. Gives its times if that is due, or null. */
export async function lockedRenewal() {
  try {
    const t = await store.loadPassTime();
    return !answer && t && Date.now() > t.until - 30 * 60e3 && Date.now() - t.tried > RENEW_GAP ? t : null;
  } catch { return null; }
}
/** True if the page is leaving for Google. */
export async function renewLocked(t) {
  try { return await leaveForGoogle({ silent: true, then: LOCKED, wait: 2000, ready: async () => { await store.savePassTime({ ...t, tried: Date.now() }); return true; } }); } catch { return false; }
}
/** Only the user can sign in now. */
const cantRenew = () => isOn() && !busy && !token() && (D.mustAsk || !D.email || Date.now() - (D.renewed || 0) < RENEW_GAP || app.locks());
export const needsUser = () => cantRenew() && !isBackedUp();
export const needsUserToSync = () => cantRenew();
