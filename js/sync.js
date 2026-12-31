// Keeps the user's own devices the same, through encrypted files in their own Google Drive.
// Each device writes only its own two files: 'rows' (transactions and statements, large) and 'rest' (choices, notes, budget).
// Each holds everything that device knows, so one device is enough to bring another up to date. sync-rules.js joins them.
//
// All devices lock their files with one shared key, made from the passphrase of the device that started. Changing the
// passphrase on any of them makes a new key with a higher number, and the others ask for that passphrase before going on.
import * as store from './store.js';
import * as drive from './drive.js';
import { GoogleError, listFiles, readFile, makeFolder, addFile, replaceFile, binFile } from './google.js';
import { takeApart, putTogether, join, joinWith, record, newDoc, isRow } from './sync-rules.js';
import { device } from './device.js';

/** Raise when the cells change in a way an older version can't join. Older versions then stop syncing and ask to be updated. */
const FORMAT = 1;
const LOOK = 60e3, SETTLE = 3e3;
/** Tries again soon at first, because a phone says it is online before it really is, then less often. */
const retry = () => Math.min(5e3 * 2 ** (fails - 1), 60e3);
const PARTS = ['rest', 'rows']; // in this order, so choices are never missing for rows that have arrived

let doc = null;           // { cells, view, clock, at, seen, sent, dirty, last }
let app = null, state = '', problem = '', looked = 0, failed = 0, fails = 0, wanted = false, shown = '';
const got = new Map();    // files already fetched, while they wait for a good moment to be joined

const sync = () => drive.forSync.record()?.sync;
export const isOn = () => !!(doc && sync());
const pack = d => ({ cells: [...d.cells].map(([k, [t, v]]) => [k, t, v]), clock: d.clock, at: d.at, seen: d.seen, sent: d.sent, dirty: d.dirty, last: d.last });
const fresh = d => Object.assign(d, { at: '', seen: {}, sent: {}, dirty: { rows: true, rest: true }, last: 0 });
const pending = () => doc.dirty.rows || doc.dirty.rest || doc.at !== app.state()?.settings.changed;

/** off, synced, syncing, waiting, offline, sign-in, update, passphrase or problem. Synced only if the other devices can get every change. */
export function status() {
  if (!isOn()) return { is: 'off', problem };
  const is = state === 'update' || state === 'passphrase' ? state : state === 'offline' ? 'offline' : !drive.forSync.hasPass() ? (drive.needsUserToSync() ? 'sign-in' : 'waiting')
    : state === 'syncing' ? state : problem ? 'problem' : app.state() && pending() ? 'waiting' : !doc.last || !looked || state === 'held' ? 'waiting' : 'synced';
  return { is, problem, last: doc.last };
}
function say() { const s = JSON.stringify(status()); if (s !== shown) { shown = s; app.changed(); } }

/** app: { state(): the live data or null, held(): true while a change on screen would interrupt, check(S): throws if S can't be used,
 * take(S, save): show S and save it, changed(): the status is different } */
export async function start(a) {
  app = a; doc = null; state = problem = shown = ''; looked = failed = fails = 0; if (!navigator.onLine) state = 'offline'; wanted = true; got.clear();
  if (!sync()) return say();
  let saved = null;
  try { saved = await store.loadSync(); } catch (e) { console.warn('Sync notes', e); }
  if (!saved) { problem = 'Syncing stopped, because its notes on this device can’t be read. Your data is safe. Turn syncing on again.'; await drive.forSync.keep({ sync: undefined }); return say(); }
  doc = { ...saved, cells: new Map(saved.cells.map(([k, t, v]) => [k, [t, v]])) };
  if (app.state()) doc.view = takeApart(putTogether(doc.cells, app.state()));
  say();
}
export function stop() { doc = null; got.clear(); state = problem = ''; }
export async function turnOff() { stop(); if (sync()) await drive.forSync.keep({ sync: undefined }); await store.clearSync(); say(); }
/** The other devices will ask for the new passphrase. */
export async function passphraseChanged() {
  if (!isOn()) return;
  const { salt, iter, key } = drive.forSync.record(), { lock, old } = sync();
  await drive.forSync.keep({ sync: { lock: { n: lock.n + 1, salt, iter, key }, old: [lock, ...old].slice(0, 5) } });
  doc.dirty = { rows: true, rest: true }; wanted = true;
  await store.saveSync(pack(doc)); say();
}

// ---------------------------------------------------------------- the files
const lockOf = f => ({ n: +f.props.lock || 0, salt: String(f.props.salt || ''), iter: +f.props.iter || 0 });
const above = (a, b) => a.n - b.n || (a.salt > b.salt ? 1 : a.salt < b.salt ? -1 : 0);
const syncFiles = files => files.filter(f => f.role === 'sync');
const topLock = files => files.map(lockOf).sort(above).at(-1);
const isNewer = files => files.some(f => (+f.props.format || 0) > FORMAT);
const alive = d => { if (!d || d !== doc) throw Object.assign(new Error('The app locked before syncing had finished.'), { quiet: true }); };

async function fetchCells(f, locks) {
  const lock = locks.find(l => l.salt === f.props.salt);
  if (!lock) return null; // from before a passphrase change. That device sends it again once it has the new one.
  if (got.get(f.id)?.sum !== f.sum) got.set(f.id, { sum: f.sum, cells: (await store.openSync(await readFile(drive.forSync.token(), f), lock)).cells.map(([k, t, v]) => [k, [t, v]]) });
  return got.get(f.id).cells;
}
/** Notes what the user has changed since last time. */
function note(d, S) {
  if (!d.view) d.view = takeApart(putTogether(d.cells, S));
  const sent = record(d, S, Date.parse(S.settings.changed) || Date.now());
  d.dirty = { rows: d.dirty.rows || sent.rows, rest: d.dirty.rest || sent.rest };
  d.at = S.settings.changed;
}
/** Joins what was fetched into the live data. Nothing waits between reading that data and replacing it, so no change slips past. */
async function takeIn(fetched) {
  const S = app.state(), next = { ...doc, cells: new Map(doc.cells), dirty: { ...doc.dirty }, seen: { ...doc.seen } };
  note(next, S);
  for (const [, cells] of fetched) join(next, cells);
  for (const [f] of fetched) next.seen[f.id] = f.sum;
  const S2 = putTogether(next.cells, S), view = takeApart(S2);
  const same = view.size === next.view.size && [...view].every(([k, v]) => next.view.get(k) === v);
  if (same) { doc = next; return store.saveSync(pack(doc)); }
  app.check(S2);
  next.view = view; next.at = S2.settings.changed = new Date().toISOString(); // so it is backed up too
  doc = next;
  await app.take(S2, clean => store.save(clean, pack(next)));
}
async function send(files) {
  const { record: D, token } = drive.forSync, { lock } = sync(), d = doc;
  let folder;
  for (const part of PARTS) {
    if (!d.dirty[part]) continue;
    const text = await store.sealSync({ cells: [...d.cells].filter(([k]) => isRow(k) === (part === 'rows')).map(([k, [t, v]]) => [k, t, v]) }, lock);
    const props = { role: 'sync', part, device: D().device, label: device().label.slice(0, 40), format: String(FORMAT), lock: String(lock.n), salt: lock.salt, iter: String(lock.iter) };
    alive(d);
    const make = async () => { folder ||= files.filter(f => f.role === 'folder').pop() || await makeFolder(token()); return addFile(token(), folder.id, `muz-spend-sync-${part}.json`, text, props); };
    let f;
    if (d.sent[part]) try { f = await replaceFile(token(), d.sent[part].id, text, props); } catch (e) { if (e.reason !== 'gone') throw e; }
    f ||= await make();
    alive(d);
    d.sent[part] = { id: f.id, sum: f.sum }; d.dirty[part] = false;
    await store.saveSync(pack(d));
    // A copy left behind when sending was cut off. What it held has been read and sent again.
    for (const old of syncFiles(files)) if (old.device === D().device && old.props.part === part && old.id !== f.id && d.seen[old.id] === old.sum) await binFile(token(), old.id).catch(() => {});
  }
}

async function run() {
  const d0 = doc;
  if (!(await store.isCurrent())) throw new Error('The app was changed in another window. Reload to keep syncing.');
  alive(d0);
  if (!app.state()) return;
  const all = await listFiles(drive.forSync.token()), files = syncFiles(all), { lock, old } = sync();
  alive(d0);
  if (isNewer(files)) { state = 'update'; return; }
  const top = topLock(files);
  if (top && above(top, lock) > 0) { state = 'passphrase'; return; }
  const ids = new Set(files.map(f => f.id)), fetched = [];
  for (const f of files) {
    if (doc.seen[f.id] === f.sum || Object.values(doc.sent).some(s => s.id === f.id && s.sum === f.sum)) continue;
    const cells = await fetchCells(f, [lock, ...old]);
    alive(d0);
    if (cells) fetched.push([f, cells]);
  }
  let held = false;
  if (!app.state()) return;
  if (fetched.length && app.held()) held = true;
  else if (fetched.length) await takeIn(fetched);
  if (!app.state()) return;
  const d = doc, mark = () => JSON.stringify([d.at, d.clock, d.seen, d.sent, d.dirty]), before = mark();
  note(d, app.state());
  // A file that has gone may have been the only one with something in it, so this device sends all it has.
  for (const id of Object.keys(d.seen)) if (!ids.has(id)) { delete d.seen[id]; d.dirty = { rows: true, rest: true }; }
  for (const part of PARTS) if (!ids.has(d.sent[part]?.id)) { delete d.sent[part]; d.dirty[part] = true; }
  if (mark() !== before) await store.saveSync(pack(d));
  await send(all);
  if (!held) { got.clear(); d.last = Date.now(); }
  state = held ? 'held' : '';
}
/** Everything a sync does, once. Errors end up in the status. */
export async function now() {
  if (!isOn() || drive.isBusy()) return;
  if (state !== 'offline') state = 'syncing'; // still offline until it gets through
  wanted = false; say();
  try { await drive.forSync.job(run); problem = ''; failed = fails = 0; looked = Date.now(); if (['syncing', 'offline'].includes(state)) state = ''; } catch (e) {
    state = e.reason === 'offline' ? 'offline' : '';
    if (!e.quiet) { failed = Date.now(); fails++; console.warn('Sync', e); if (doc) problem = ['offline', 'signed-out'].includes(e.reason) ? '' : e instanceof GoogleError || /window/.test(e.message) ? e.message : `Syncing had a problem: ${e.message}`; }
  }
  say();
}
/** Called every few seconds. */
export async function tick(idle) {
  if (!isOn()) return;
  say();
  // Not whether the browser says it is online: an iPhone app can go on saying no after the connection is back. So it tries.
  if (document.hidden || !app.state() || drive.isBusy()) return;
  if (!drive.forSync.hasPass()) return drive.renew(idle);
  if (failed && Date.now() - failed < retry() && !wanted) return;
  const changed = Math.abs(Date.now() - (Date.parse(app.state().settings.changed) || 0)) > SETTLE && pending() && state !== 'update' && state !== 'passphrase';
  if (wanted || changed || (state === 'held' && !app.held()) || Date.now() - looked > LOOK) await now();
}
/** Look now, for example when the app is opened again. */
export const look = () => { if (isOn()) { wanted = true; fails = 0; } };
/** The browser says the connection has gone. */
export const offline = () => { if (isOn() && state !== 'update' && state !== 'passphrase') { state = 'offline'; say(); } };
/** The app is going into the background, so send what is waiting now if there is time. */
export const leave = () => { if (isOn() && app.state() && drive.forSync.hasPass() && state === '' && pending()) now(); };

// ---------------------------------------------------------------- turning it on
/** What is in Drive already: null, or { label, at, isNewer }. */
export const find = () => drive.forSync.job(async () => {
  const files = syncFiles(await listFiles(drive.forSync.token()));
  if (isNewer(files)) return { isNewer: true };
  const last = files.filter(f => f.props.part).sort((a, b) => b.changed - a.changed)[0];
  return PARTS.every(p => files.some(f => f.props.part === p)) ? { label: last.label, at: last.changed } : null;
});
/** The shared key, if the passphrase opens the newest files. Null if it doesn't. */
async function lockFor(pass, files) {
  const top = topLock(files), lock = { n: top.n, ...(await store.backupKey(pass, top)) };
  const f = files.filter(x => x.props.salt === top.salt).sort((a, b) => a.size - b.size)[0];
  const text = await readFile(drive.forSync.token(), f);
  try { await store.openSync(text, lock); return lock; } catch { return null; }
}
/** how: 'new' (nothing in Drive yet), 'theirs' (replace what is here) or 'both' (join the two). False if the passphrase is wrong. */
export const begin = (how, pass) => drive.forSync.job(async () => {
  if (!(await store.isCurrent())) throw new Error('The app was changed in another window. Reload first.');
  const all = await listFiles(drive.forSync.token()), files = syncFiles(all);
  if (isNewer(files)) throw new Error('Another device has a newer version of the app. Update this one first.');
  if ((how === 'new') === PARTS.every(p => files.some(f => f.props.part === p))) throw new Error('Another device has just changed what is in Google Drive. Try again.');
  let lock, next = newDoc();
  if (how === 'new') { const { salt, iter, key } = drive.forSync.record(); lock = { n: (topLock(files)?.n || 0) + 1, salt, iter, key }; } else {
    lock = await lockFor(pass, files);
    if (!lock) return false;
    const seen = {}, theirs = newDoc();
    for (const f of files) { const cells = await fetchCells(f, [lock]); if (cells) { join(theirs, cells); seen[f.id] = f.sum; } }
    got.clear();
    const S = app.state();
    if (!S) throw new Error('The app locked. Try again.');
    next = Object.assign(fresh(how === 'both' ? joinWith(theirs.cells, S) : theirs), { seen });
    const S2 = putTogether(next.cells, S);
    app.check(S2);
    next.view = takeApart(S2); next.at = S2.settings.changed = new Date().toISOString();
    await app.take(S2, clean => store.save(clean, pack(next)));
  }
  if (how === 'new') { fresh(next); note(next, app.state()); await store.saveSync(pack(next)); }
  await drive.forSync.keep({ sync: { lock, old: [] } });
  doc = next; state = problem = ''; wanted = true;
  await send(all);
  doc.last = looked = Date.now();
  await store.saveSync(pack(doc));
  return true;
}).finally(say);
/** After a passphrase change on another device. False if this isn't it. */
export const newPassphrase = pass => drive.forSync.job(async () => {
  const lock = await lockFor(pass, syncFiles(await listFiles(drive.forSync.token())));
  if (!lock) return false;
  const { lock: was, old } = sync();
  await drive.forSync.keep({ sync: { lock, old: [was, ...old].slice(0, 5) } });
  doc.dirty = { rows: true, rest: true }; state = ''; wanted = true;
  await store.saveSync(pack(doc));
  return true;
}).finally(say);
