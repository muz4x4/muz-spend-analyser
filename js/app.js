import * as store from './store.js';
import { parseStatement } from './parser.js';
import { parseCSV, readRows, isIngLog, ING_LAYOUT, signature, guessLayout } from './csv.js';
import {
  analyse, prepareConfig, labelsFromCSV, reviewQueue, findRecurring, suggestTrips, inRollup, spendOf,
  dayNum, isoFromDay, UNCAT, TRIP_OTHER, OTHER_IN, norm, CAT_CARD_FEES, CAT_CARD_UNKNOWN,
} from './engine.js';
import { DEFAULT_CONFIG } from './merchants.js';
import { icon, groupIcon } from './icons.js';
import { buildXlsx } from './xlsx.js';
import { HELP, OWN_RISK } from './help.js';
import { loadPlaces, placesReady, searchPlaces, locate, guessHome, findTrips, regularPayees } from './geo.js';
import { makeGuesser } from './guess.js';
import { demoData } from './demo.js';
import { pdfFacts, pdfKind, csvFacts, csvLooksLikeTransactions, STATUS, bankHint } from './check.js';
import { extractJson, validateFormat, parseWithFormat, csvLayoutOf, maskedPdfSample, maskedCsvSample, aiRequest as fmtRequest, formatSummary } from './formats.js';
import { suggestPassphrase } from './words.js';
import { device } from './device.js';
import { startUpdates, switchBeforeStart } from './update.js';
import * as drive from './drive.js';
import * as sync from './sync.js';

export const VERSION = '0.19.5';
const SCHEMA = 2;

let S = null;          // decrypted app state (only while unlocked)
let CFG = null;        // prepared categories file (regexes compiled)
let A = null;          // derived analysis
let view = 'overview';
let DBL = null; // last double-counting check, so Overview and Statements don't repeat the work on every render
let share = false;     // Share mode: hide dollar amounts
const F = { range: '12m', acct: 'all', trips: 'incl', from: '', to: '' };
const CP = { kind: 'group', id: '', gran: 'auto', back: 'overview' }; // category page
let lockOff = false;   // opens without passphrase on this device
const TF = { q: '', cat: 'all', acct: 'all', trip: '', sort: 'new', limit: 150, fees: false, oneoff: false, range: 'all', from: '', to: '' };
/** Transactions tab date range: rolling months back from the newest statement date, or custom dates. */
function txBounds() {
  if (!A.last) return [null, null];
  if (TF.range === 'custom') return [TF.from || A.first, TF.to || A.last];
  if (TF.range === 'tm') return [A.last.slice(0, 8) + '01', A.last];
  if (TF.range === 'lm') {
    const [ly, lm] = A.last.split('-').map(Number);
    const ps = new Date(Date.UTC(ly, lm - 2, 1)), pe = new Date(Date.UTC(ly, lm - 1, 0));
    return [ps.toISOString().slice(0, 10), pe.toISOString().slice(0, 10)].map(d => (d < A.first ? A.first : d));
  }
  const n = { '1m': 1, '3m': 3, '6m': 6, '12m': 12 }[TF.range];
  if (!n) return [A.first, A.last];
  const [y, m, d] = A.last.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 - n, 1));
  const dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, dim) + 1);
  const from = dt.toISOString().slice(0, 10);
  return [from < A.first ? A.first : from, A.last];
}
/** A link that searches the web for a payee. It opens in the browser; the app itself still sends nothing. */
// Payments to or from a person: no web search, so their name doesn't go to Google.
const isPersonPay = t => ((t._d.kind === 'payment' || t._d.kind === 'deposit') && looksLikePerson(t._d.mkey)) || PERSON.test(t._d.mkey) || /bsb account/i.test(t._full || '');
function webLink(name, town, cls = '') {
  // Drop store numbers, single letters and repeated words ("Ampol Wyong P N 28593f Wyong" -> "Ampol Wyong")
  const words = `${name} ${town && !name.toLowerCase().includes(town.toLowerCase()) ? town : ''}`.split(/\s+/).filter(w => w.length > 1 && !/\d/.test(w))
    .filter((w, i, a) => !i || w.toLowerCase() !== a[i - 1].toLowerCase());
  const q = words.join(' ') || name;
  return `<a class="weblink ${cls}" href="https://www.google.com/search?q=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">${icon('search')}<span>Search the web</span></a>`;
}
const open = new Set(); // expanded groups on Overview
// Payees put aside with "Later" stay out of Review (saved, so they stay aside after a restart) until you show them again.
const skipped = { has: k => !!S?.settings.later?.includes(k), get size() { return S?.settings.later?.length || 0; }, add(k) { (S.settings.later ||= []).includes(k) || S.settings.later.push(k); }, clear() { S.settings.later = []; } };
const SEL = { on: false, ids: new Set(), shown: [] }; // multi-select in Transactions
const RSEL = new Set(); // payee keys selected in Review
const ROPEN = new Set(); // Review cards with the transaction list opened or closed by you
// Transaction details under a payee when checking guesses or AI suggestions: open payees, and those showing all.
const DET = new Set(), DET_ALL = new Set();
const txFor = key => S.txns.filter(t => t._okey === key).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq));
function detList(key) {
  const list = txFor(key);
  const shown = DET_ALL.has(key) ? list : list.slice(0, 10);
  const sum = list.reduce((a, t) => a + t.cents, 0);
  return `<div class="detl">${list.length > 1 ? `<div class="muted small">${plural(list.length, 'transaction')} · ${fdy(list[list.length - 1].date)} – ${fdy(list[0].date)}${share ? '' : ` · total ${sum > 0 ? '+' : ''}${money(Math.abs(sum))}`}</div>` : ''}
    ${shown.map(t => `<div class="rtx-b detrow" data-tx="${esc(t.id)}"><div class="rtx-1"><span>${fdy(t.pdate || t.date)}</span><b class="${t.cents > 0 ? 'in' : ''}">${share ? '•••' : (t.cents > 0 ? '+' : '') + money(Math.abs(t.cents), 2)}</b></div>
      <div class="rtx-2">${t.type ? `${esc(t.type)} · ` : ''}${esc((t.lines || []).join(' / ') || t._d.display)}</div>
      <div class="rtx-3">${esc(S.accounts[t.acct]?.nick || maskAcct(t.acct))}${t._trip ? ` <span class="tag trip">${esc(tripName(t._trip))}</span>` : ''}${t.note ? ` · ${esc(t.note)}` : ''}</div></div>`).join('') || '<div class="muted small">No transactions.</div>'}
    ${list.length > shown.length ? `<button class="linkbtn small" data-act="det-all" data-k="${esc(key)}">Show all ${list.length}</button>` : ''}</div>`;
}
const aiPay = k => { const n = txFor(k).length; return `<div class="pay" data-detk="${esc(k)}"><span>${esc(k)}${n ? `<br>${detBtn(k, n)}` : ''}</span><button class="linkbtn small" data-act="aip-move" data-k="${esc(k)}">Move</button>${DET.has(k) ? detList(k) : ''}</div>`; };
const detBtn = (key, n) => `<button class="linkbtn small detb" data-act="det" data-k="${esc(key)}" aria-expanded="${DET.has(key)}">${DET.has(key) ? 'Hide' : 'Show'} ${plural(n, 'transaction')}</button>`;
const TSEL = new Set(); // transaction ids ticked in Review (for trips)
const ALW = new Map(); // edited "Always for" text per payee: key|sign -> { text, also }
let NC_CB = null; // what to do with a category made with "New category"
let lastImport = null;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c, dp) => {
  if (share) return '•••';
  const v = c / 100, d = dp ?? (Math.abs(v) >= 1000 ? 0 : 2);
  return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
};
const pct = (a, b) => (b ? (Math.abs(a / b) * 100 < 10 && a ? (a / b * 100).toFixed(1) : Math.round(a / b * 100)) : 0) + '%';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fd = iso => { const [, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1]}`; };
const fdy = iso => { const [y, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1]} ${y}`; };
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (k[0] === '_' ? undefined : v)));
const maskAcct = n => '••' + String(n).slice(-4);
const localDate = iso => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
// A date and time the way this device shows them.
const moment = iso => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const localISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const plural = (n, w) => `${n.toLocaleString('en-AU')} ${w}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- state
function blank() {
  return {
    schema: SCHEMA, appVersion: VERSION, accounts: {}, statements: [], txns: [],
    config: null, labels: [], labelsInfo: null, overrides: {}, matches: [], guesses: {}, trips: [],
    settings: { autoLock: 5, notTrips: [], nicknames: {}, lastBackup: null, setup: { done: false }, features: { trips: false, accountant: false, business: false }, home: null, usual: [], trip: { km: 100, days: 2, near: 30, gap: 5 }, inPerson: {} },
  };
}
// Upgrades data saved by older versions. Add a step here whenever the schema changes.
function migrate(s) {
  if (!s) return blank();
  if (s.schema > SCHEMA) throw new Error('This was saved by a newer version of the app. Update the app, then try again.');
  const b = blank();
  if ((s.schema || 1) < 2) {
    // v0.2: new categories. Old categories, rules and per-transaction choices no longer apply.
    delete s.rules; delete s.categories;
    for (const t of s.txns || []) delete t.cat;
    s.settings = { autoLock: s.settings?.autoLock || 5, lastBackup: s.settings?.lastBackup || null };
    s._migrated = true;
  }
  const hadSetup = !!s.settings?.setup;
  const hadFeatures = !!s.settings?.features;
  s.settings = { ...b.settings, ...(s.settings || {}) };
  for (const k of ['accounts', 'statements', 'txns', 'labels', 'overrides', 'matches', 'trips']) s[k] ||= b[k];
  s.guesses ||= {};
  s.settings.trip = { ...b.settings.trip, ...(s.settings.trip || {}) };
  s.settings.usual ||= [];
  // v0.7: people already using the app skip the guided setup.
  if (!hadSetup) s.settings.setup = { done: !!(s.config || s.txns.length) };
  // v0.11: features you use stay on. New people choose in setup (all off until then).
  if (!hadFeatures && (s.config || s.txns.length)) s.settings.features = { trips: s.trips.length > 0, accountant: true, business: false };
  s.settings.features = { ...b.settings.features, ...s.settings.features };
  if (s.config === undefined) s.config = null;
  s.schema = SCHEMA;
  return s;
}
let saving = 0, joining = null; // joining: while data from another device is being saved
async function persist(changed = true) {
  if (DEMO || !S) return; // the demo is never saved
  if (changed) S.settings.changed = new Date().toISOString();
  while (joining) await joining;
  if (DEMO || !S) return;
  saving++;
  try { await store.save(strip(S)); } catch (e) { saveFailed(e); throw e; } finally { saving--; }
}
function saveFailed(e) {
  console.error('Save', e);
  e.shown = true;
  openSheet(`<h3>Your last change wasn't saved</h3>
    <p>${e.elsewhere ? 'The app was also changed in another window or tab. Nothing was written over. Reload to get the latest, then make your change again.' : `This device's storage had a problem: ${esc(e.message)}. Your earlier data has not been changed. Reload, then make your change again.`}</p>
    <div class="btns"><button class="primary" data-act="reload">Reload</button></div>`);
}

// ---------------------------------------------------------------- demo mode (v0.12.1)
// A made-up household for showing the app to friends. Your own data stays encrypted on the device and
// untouched in memory; nothing done in the demo is saved, and anything that would change or export data is off.
let DEMO = false, REAL = null;
const DEMO_BLOCK = new Set(['backup', 'restore', 'pick', 'import-config', 'export-config', 'import-labels', 'del-labels', 'erase', 'change-pass', 'bio-on', 'bio-off', 'lock-toggle', 'basic-config', 'su-file', 'drive-connect', 'drive-backup', 'drive-restore', 'drive-signin', 'drive-off', 'sync-on', 'sync-off', 'sync-pass']);
function demoUI(on) {
  document.body.classList.toggle('demo', on);
  $('#demobar').classList.toggle('hidden', !on);
  document.title = on ? 'Demo · Muz Spend Analyser' : 'Muz Spend Analyser';
}
function enterDemo() {
  if (DEMO) return;
  const fromGate = !S;
  REAL = S ? { S, view } : null;
  const st = migrate(null);
  Object.assign(st, demoData(localISO()));
  st.config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  // The default categories have no rent; the demo renter needs one.
  (st.config.taxonomy.living.Home ||= []).unshift({ id: 'home.rent', name: 'Rent', notes: '' });
  st.config.rules.unshift({ priority: 1, category_id: 'home.rent', pattern: 'REALTY RENT' });
  st.settings.setup = { done: true };
  st.settings.lockChoice = 'off';
  S = st; DEMO = true; DBL = null; budgetTarget = null; budgetMonth = null;
  loadConfig();
  demoUI(true);
  if (fromGate) { $('#gate').classList.add('hidden'); $('#app').classList.remove('hidden'); updateLockUI(); }
  refresh();
  S.budget = { saved: new Date().toISOString(), target: Math.round(budgetPlan(null).total * 0.92 / 10000) * 10000, set: {} };
  setShare(false);
  go('overview');
  toast('Demo: made-up data. Tap anything; nothing is saved. <b>Exit demo</b> is at the top.', 5000);
}
// ---------------------------------------------------------------- backup reminders (v0.12.1)
// After significant work (loading files, AI sorting, a budget, finishing setup, about 25 review changes, or
// a month with changes) a card on Overview suggests a backup. "Later" waits a week or for more changes.
const BK = () => (S.settings.bk ||= { n: 0, big: 0 });
function noteWork(n = 1, big = false) { if (DEMO || !S) return; const b = BK(); b.n += n; if (big) b.big++; }
function backupDue() {
  if (DEMO || !S?.txns.length) return false;
  if (drive.isOn()) return !drive.isBackedUp() && !drive.needsUser() && Date.now() - (drive.status().at || Date.now()) > 3 * 864e5;
  const b = BK(), now = Date.now();
  const old = S.settings.lastBackup && now - Date.parse(S.settings.lastBackup) > 30 * 864e5;
  const want = b.big > 0 || b.n >= 25 || (old && b.n > 0);
  const snoozed = b.until && now < Date.parse(b.until) && b.n - (b.sn || 0) < 25 && b.big === (b.sb || 0);
  return want && !snoozed;
}
const backupAct = () => (drive.isOn() ? 'drive-backup' : 'backup');
function backupCard() {
  if (!DEMO && S?.txns.length && drive.needsUser() && !drive.status().snoozed) return `<div class="card bkcard"><div class="bkhead">${icon('lock')}<div><b>Sign in to Google to keep backing up</b><div class="small">${esc(drive.status().problem || 'Google’s sign-in has run out.')} Your latest changes are saved on this device, but not in Google Drive yet.</div></div></div>
    <div class="sbtns"><button class="primary sm" data-act="drive-signin">Sign in to Google</button><button class="iconbtn" data-act="drive-later">Later</button></div></div>`;
  if (!DEMO && S?.txns.length) { const c = syncCard(); if (c) return c; }
  if (!backupDue()) return '';
  const last = drive.isOn() ? drive.status().at : S.settings.lastBackup;
  return `<div class="card bkcard"><div class="bkhead">${icon('lock')}<div><b>Time for a backup</b><div class="small">You've done a lot since ${last ? `your last backup (${localDate(last)})` : 'you started, and there\'s no backup yet'}. A backup is your safety copy if this device is lost, replaced or reset.</div></div></div>
    <div class="sbtns"><button class="primary sm" data-act="${backupAct()}">Back up now</button><button class="iconbtn" data-act="bk-later">Later</button><button class="linkbtn small" data-act="bk-why">Why?</button><button class="linkbtn small" data-act="help-open" data-h="backup">More help</button></div></div>`;
}
function backupWhy() {
  return `<h3>Why back up?</h3>
    <p><b>Your data lives only on this device.</b> Unless you connect Google Drive, there's no cloud copy. If this phone or iPad is lost, replaced or reset, or Safari clears its storage, a backup is the only way to get your categories, choices, notes and budget back.</p>
    <p><b>How it works.</b> A backup is one file, encrypted with a passphrase: your app passphrase (recommended, so there's only one to remember) or a different one just for that backup. Save it to the Files app: iCloud Drive keeps it safe if the device is lost. Without the passphrase nobody can open it, including the developer.</p>
    <p><b>Backing up by itself.</b> Connect Google Drive in Settings → Data, and the app keeps encrypted backups in your own Drive. If you don't, nothing leaves your device unless you move the file yourself.</p>
    <p><b>Restoring.</b> Settings → Data → <b>Restore from backup</b>, pick the file, enter its passphrase. Everything comes back. Two settings belong to the device, so you switch them on again: Face ID unlock, and opening without the passphrase.</p>
    <p><b>Moving to another device</b> (phone to iPad, or a new phone): back up on one, open the app on the other, then restore the file there (via iCloud Drive or AirDrop). A restore <b>replaces</b> what's on that device: it's a copy, not a sync. To keep devices the same, connect Google Drive on each and turn on <b>Sync this device</b>.</p>
    <div class="btns"><button class="iconbtn" data-act="help-open" data-h="backup">More help</button><button class="primary" data-act="${backupAct()}">Back up now</button></div>`;
}
function exitDemo() {
  if (!DEMO) return;
  DEMO = false; demoUI(false);
  if (!REAL) { location.reload(); return; }
  S = REAL.S; const back = REAL.view; REAL = null; DBL = null; budgetTarget = null; budgetMonth = null;
  loadConfig(); refresh(); go(back);
  toast('Back to your own data.');
}

const cardSet = () => new Set(Object.values(S.accounts || {}).filter(a => a.card).map(a => a.num));
/** Two categories the credit card support needs, added to your categories if they're missing. */
function ensureCardCats(cfg) {
  const living = (cfg.taxonomy ||= {}).living ||= {};
  const all = Object.values(cfg.taxonomy).flatMap(g => Object.values(g).flat());
  const add = (group, id, name, notes) => { if (all.some(c => c.id === id)) return false; (living[group] ||= []).push({ id, name, notes }); return true; };
  const a = add('Fees', CAT_CARD_FEES, 'Card interest & fees', 'Interest, annual and late fees on credit cards');
  const b = add('Other', CAT_CARD_UNKNOWN, 'Credit card repayment (no details)', 'A payment to a credit card whose statement isn\'t loaded: what it paid for is unknown');
  return a || b;
}
function loadConfig() {
  CFG = null;
  if (!S.config) return;
  if (ensureCardCats(S.config) && !DEMO) persist().catch(() => {});
  try { CFG = prepareConfig(S.config); }
  catch (e) { console.error(e); toast('Your categories file has a problem: ' + esc(e.message), 8000); }
}

// Places you live or spend most of your time: trips are measured from the nearest one.
/** Optional parts of the app, turned on in Settings → Features or in setup. */
const FEAT = k => !!S?.settings.features?.[k];
const homes = () => [S.settings.home, ...(S.settings.usual || [])].filter(Boolean);
let GUESS = { cfg: null, fn: null };
function guesser() {
  if (GUESS.cfg !== CFG) GUESS = { cfg: CFG, fn: CFG ? makeGuesser(CFG.cats, CFG.tripTag.never) : null };
  return GUESS.fn;
}
// In person: spending in these categories near home shows you were home, so it ends a trip.
// Bills, subscriptions and online shopping never do. Starting values come from the category's name.
const IN_PERSON = /fuel|petrol|grocer|supermarket|dining|cafe|coffee|takeaway|restaurant|alcohol|liquor|bottle|pharmac|chemist|medical|doctor|hardware|haircut|barber|hairdress/i;
const canInPerson = id => cat(id)?.cls === 'living';
const inPersonDefault = id => { const c = cat(id); return !!c && IN_PERSON.test(`${c.name} ${c.id}`); };
const inPerson = id => canInPerson(id) && (S.settings.inPerson?.[id] ?? inPersonDefault(id));
const ipTag = id => `<button class="kind ip${inPerson(id) ? ' on' : ''}" data-act="inperson" data-id="${esc(id)}" aria-label="${esc(catName(id))}: ${inPerson(id) ? 'in person' : 'not in person'}. Tap to change.">${inPerson(id) ? 'in person' : 'not in person'}</button>`;
const tripOpts = () => { const T = S.settings.trip; return { far: T.km, minDays: T.days, near: T.near, maxGap: T.gap || 5, isHome: t => t._d?.kind === 'card' && inPerson(t._cat) }; };
/** Saved trips that look like one trip now: found as one stretch away that overlaps two or more of them. */
function tripJoins() {
  if (!CFG || !FEAT('trips') || !placesReady() || !S.settings.home) return [];
  const no = new Set(S.settings.notJoins || []), out = [], seen = new Set();
  for (const f of findTrips(S.txns, tripOpts())) {
    const ov = S.trips.filter(tr => tr.start && tr.end && tr.start <= f.end && tr.end >= f.start).sort((a, b) => (a.start < b.start ? -1 : 1));
    if (ov.length < 2) continue;
    const key = ov.map(t => t.id).join('+');
    if (no.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, ids: ov.map(t => t.id), names: ov.map(t => t.name), start: ov[0].start, end: ov.reduce((m, t) => (t.end > m ? t.end : m), ov[0].end) });
  }
  return out;
}
/** Trips found from where you spent, not yet a trip and not turned down. */
function tripSuggestions() {
  if (!CFG || !FEAT('trips')) return [];
  if (!placesReady() || !S.settings.home) return suggestTrips(S, CFG);
  const no = new Set(S.settings.notTrips || []);
  return findTrips(S.txns, tripOpts())
    .filter(s => !no.has(s.start) && !S.trips.some(tr => tr.start && tr.start <= s.end && tr.end >= s.start))
    .map(s => ({ ...s, name: `${s.name} ${MON[+s.start.slice(5, 7) - 1]} ${s.start.slice(0, 4)}` }));
}
function refresh() {
  const run = () => {
    const geo = placesReady() && homes().length;
    return analyse(S, CFG, { locate: geo ? txns => locate(txns, homes()) : null, trip: geo ? { far: S.settings.trip.km, near: S.settings.trip.near } : null, regular: regularPayees, guess: guesser(), trips: FEAT('trips'), biz: bizSet(), cards: cardSet() });
  };
  let res = run();
  if (placesReady() && !S.settings.home && S.txns.length) {
    // First time: guess home from where you spend most often. You can change it on the Trips tab.
    locate(S.txns, []);
    const h = guessHome(S.txns);
    if (h) { S.settings.home = { ...h, guessed: true }; persist(); res = run(); }
  }
  for (const t of S.txns) t._class0 = t._class;
  const recurring = CFG ? findRecurring(S) : [];
  const unknown = CFG ? reviewQueue(S, 'unknown').filter(g => !skipped.has(g.key)) : [];
  const guesses = CFG ? reviewQueue(S, 'guess').map(g => ({ ...g, cat: g.txns[0]._cat, conf: g.txns[0]._conf || 'medium', why: g.txns[0]._why })) : [];
  const dates = S.txns.map(t => t.date).sort();
  // Group colours: the 8 biggest living-spending groups get the palette, the rest grey.
  const gTot = new Map();
  for (const t of S.txns) if (t._class === 'living') gTot.set(t._group, (gTot.get(t._group) || 0) + spendOf(t));
  const liv = [...gTot.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  if (CFG) for (const c of CFG.cats.values()) if (c.cls === 'living' && !liv.includes(c.group)) liv.push(c.group);
  const gColor = new Map(liv.map((g, i) => [g, `--s${(i % 8) + 1}`]));
  A = { matched: res.matched, recurring, unknown, guesses, gColor, first: dates[0], last: dates[dates.length - 1], suggestions: tripSuggestions(), joins: tripJoins() };
  const n = unknown.length + guesses.length;
  const b = $('#badge');
  b.textContent = n;
  b.classList.toggle('hidden', !n);
  render();
}


// ---------------------------------------------------------------- messages for this device
const DEV = device();
const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const SITE = '<b class="nolig">muz4x4.github.io</b>';
// Password managers file a saved password under the web address. A username field (out of sight) makes them save it
// as "Muz Spend Analyser" too, so it can be told apart from other apps at the same address.
const APP_USER = '<input type="text" class="vh" name="username" autocomplete="username" value="Muz Spend Analyser" readonly tabindex="-1" aria-hidden="true">';
// Each tip: [key, who it's for, html]. The key matches device(): os, or os-browser.
const TIPS = {
  save: [
    ['iphone-safari ipad-safari', 'iPhone or iPad (Safari, or the Home Screen app)', `It may offer to save the passphrase “for ${SITE}”. That's this app's web address (it's hosted free on GitHub Pages; nothing is sent to GitHub). <b>Saving is fine</b>: it's kept in the <b>Passwords</b> app and fills in with Face ID or Touch ID. If it suggests a <b>Strong Password</b>, tap <b>Other Options → Choose My Own Password</b> so you can use words you can write down.`],
    ['iphone-chrome ipad-chrome iphone-edge ipad-edge iphone-firefox ipad-firefox', 'iPhone or iPad (Chrome, Edge or Firefox)', `Your browser may offer to save the passphrase for ${SITE} (this app's web address), in its own password manager or in Apple's Passwords app, depending on its settings. Saving is fine; it fills in with Face ID.`],
    ['android-chrome android-other', 'Android (Chrome)', `Google Password Manager may offer to save the passphrase for ${SITE} (this app's web address). <b>Saving is fine</b>: it fills in with your fingerprint or screen lock.`],
    ['android-samsung', 'Android (Samsung Internet)', `Samsung Pass may offer to save the passphrase for ${SITE} (this app's web address). <b>Saving is fine</b>: it fills in with your fingerprint.`],
    ['windows mac', 'Windows or Mac computer', `Your browser (Edge, Chrome, Safari or Firefox) may offer to save the passphrase for ${SITE} (this app's web address). That's fine on <b>your own</b> computer. Don't save it on a shared or work computer.`],
  ],
  install: [
    ['iphone-safari ipad-safari', 'iPhone or iPad (Safari)', `Tap <b>Share</b> (the square with an arrow) → <b>Add to Home Screen</b>, then open the app from that icon. Safari and the Home Screen icon keep separate data, so use the icon from then on.`],
    ['iphone-chrome ipad-chrome iphone-edge ipad-edge iphone-firefox ipad-firefox', 'iPhone or iPad (Chrome, Edge or Firefox)', `Tap <b>Share</b> → <b>Add to Home Screen</b> if your browser shows it. If not, open this page in <b>Safari</b> and add it from there. Use the Home Screen icon from then on: it keeps its own data.`],
    ['android-chrome android-other', 'Android (Chrome)', `Tap the <b>⋮</b> menu → <b>Add to Home screen</b> (or <b>Install app</b>), then open the app from that icon.`],
    ['android-samsung', 'Android (Samsung Internet)', `Tap the <b>☰</b> menu → <b>Add page to → Home screen</b>, then open the app from that icon.`],
    ['windows-edge windows-chrome mac-chrome mac-edge', 'Windows or Mac (Edge or Chrome)', `Click the install icon at the right of the address bar (a screen with an arrow, or <b>App available</b>), or the menu → <b>Apps → Install</b>. The app then opens in its own window.`],
    ['mac-safari', 'Mac (Safari)', `Choose <b>File → Add to Dock</b>. The app then opens in its own window.`],
    ['windows-firefox mac-firefox windows-other mac-other', 'Computer (Firefox or another browser)', `Firefox can't install it as an app. Bookmark this page and use it in the browser, or use Edge or Chrome to install it.`],
  ],
  files: [
    ['iphone ipad', 'iPhone or iPad', `Download each statement from your bank's app or website and save it to the <b>Files</b> app (usually <b>Downloads</b> or iCloud Drive). Then tap <b>Choose files</b>, open that folder, tap <b>Select</b> and pick them all.`],
    ['android', 'Android', `Download each statement from your bank's app or website; it goes to your <b>Downloads</b> folder. Then tap <b>Choose files</b>, open <b>Downloads</b>, and press and hold to pick several.`],
    ['windows mac', 'Windows or Mac computer', `Download each statement from online banking; it goes to your <b>Downloads</b> folder. Then click <b>Choose files</b> and select them all (Ctrl-click or ⌘-click picks several).`],
  ],
};
const tipFits = keys => keys.split(' ').some(k => k === DEV.os || k === `${DEV.os}-${DEV.browser}`);
/** The tip for this device, with the others folded underneath ("Using something else?"). */
function devTips(kind, intro = '') {
  const all = TIPS[kind];
  const mine = all.find(([k]) => tipFits(k));
  const rest = all.filter(t => t !== mine);
  return `${intro}${mine ? `<p class="devtip"><b>On your ${esc(mine[1])}:</b> ${mine[2]}</p>` : ''}
    <details class="devmore"><summary>${mine ? 'Using something else?' : 'Choose your device'}</summary>${(mine ? rest : all).map(([, who, html]) => `<p><b>${esc(who)}:</b> ${html}</p>`).join('')}</details>`;
}

// ---------------------------------------------------------------- gate
let unlocking = false;
async function showGate() {
  $('#app').classList.add('hidden');
  $('#gate').classList.remove('hidden');
  closeSheet();
  const body = $('#gate-body');
  let meta;
  try { meta = await store.getMeta(); } catch (e) { return cantOpen(e); }
  if (!meta) return welcome();

  if (meta.dev && !showGate.manual) {
    body.innerHTML = '<p class="muted"><span class="spinner"></span>Opening…</p>';
    if (await store.unlockWithDevice()) { lockOff = true; return enterApp(); }
  }
  showGate.manual = false;
  // Before there is anything to tap or type, so unlocking and renewing can't get in each other's way.
  const pass = await drive.lockedRenewal();
  if (pass) {
    body.innerHTML = '<p class="muted"><span class="spinner"></span>Renewing Google’s sign-in…</p>';
    if (await drive.renewLocked(pass)) await new Promise(r => setTimeout(r, 10e3)); // the page is leaving. If it can't, carry on.
  }
  body.innerHTML = `
    ${APP_USER}<input type="password" id="p1" placeholder="Passphrase" autocomplete="current-password">
    <button class="primary" data-act="unlock">Unlock</button>
    ${meta.bio ? '<button class="iconbtn" data-act="unlock-bio">Unlock with Face ID / Touch ID</button>' : ''}
    <div class="err" id="gerr"></div>
    <p class="small"><button class="linkbtn" data-act="forgot">Forgot passphrase?</button> · <button class="linkbtn" data-act="gate-help">Help</button></p>`;
  if (!meta.bio) $('#p1').focus();
}

// New on this device: a welcome screen, then the passphrase, then a check that it's written down.
function welcome() {
  $('#gate-body').innerHTML = `
    <div class="welcome">
      <p><b>Welcome.</b> This app reads your bank statements (PDF or CSV) and shows where your money goes: categories, budget, trips and more.</p>
      <ul>
        <li>${icon('lock')}<span>Everything stays on this device, encrypted, unless you choose to back it up.</span></li>
        <li>${icon('spark')}<span>Setting up takes about 15 minutes, one step at a time. You can stop and come back.</span></li>
        <li>${icon('review')}<span>Optional: use <b>your own AI chat</b> (e.g. free Google Gemini) to sort payees faster. You talk to it directly; only its category suggestions come back into the app.</span></li>
      </ul>
    </div>
    ${installed() ? '' : `<div class="small gate-note devbox">${devTips('install', '<p class="small" style="margin:0 0 4px"><b>Do this first.</b> The browser and the installed app keep separate data, so always open it the same way.</p>')}</div>`}
    <button class="primary" data-act="gate-start">Get started</button>
    <button class="iconbtn demo-start" data-act="demo-start">See a demo first (made-up data)</button>
    <button class="iconbtn gate-help" data-act="gate-help">${icon('help')} How it works: read the help</button>
    <p class="muted small">${OWN_RISK}</p>`;
}
let NEW_PASS = ''; // the passphrase just chosen, kept in memory only until step 2 starts, so it can be shown to write down
function passphraseForm() {
  $('#gate-body').innerHTML = `
    <div class="stepno">Step 1 of 6</div>
    <h2 class="gate-h2">Choose a passphrase</h2>
    <p class="small" style="text-align:left">Make up a <b>new passphrase just for this app</b>. It can be anything you like. It locks (encrypts) your data on this device and opens your backups. <b>Don't use your bank, email or Apple/Google password.</b></p>
    <div class="pp-rec"><b>Best: 4 random everyday words</b>, like <i>harbour pencil mango tiger</i>. Easy to type, very hard to guess. Don't use that example: tap below for your own.
      <button class="iconbtn" data-act="pp-suggest">${icon('spark')} Suggest one for me</button></div>
    <div class="pp-shown hidden" id="pp-shown"></div>
    ${APP_USER}<input type="password" id="p1" placeholder="Passphrase" autocomplete="new-password">
    <div class="pp-meter small" id="pp-meter"></div>
    <input type="password" id="p2" placeholder="Type it again" autocomplete="new-password">
    <div class="err" id="gerr"></div>
    <button class="primary" data-act="create">Set passphrase</button>
    <div class="small gate-note devbox">${devTips('save', '<p class="small" style="margin:0 0 4px"><b>Will my device offer to save it?</b> Saving it is optional. Write it on paper as well: a saved passphrase can be seen by anyone who can unlock your device.</p>')}</div>
    <p class="small"><button class="linkbtn" data-act="gate-back">Back</button> · <button class="linkbtn" data-act="gate-help">Help</button></p>`;
  $('#p1').oninput = ppMeter;
  $('#p1').focus();
}
function ppMeter() {
  const v = $('#p1').value, words = v.trim().split(/\s+/).filter(w => w.length >= 3).length;
  const m = $('#pp-meter');
  if (!v) { m.textContent = ''; m.className = 'pp-meter small'; return; }
  const [cls, txt] = v.length < 8 ? ['bad', 'Too short: at least 8 characters.'] : words >= 4 || v.length >= 20 ? ['good', 'Strong ✓'] : words >= 3 || v.length >= 14 ? ['ok', 'OK. Four words would be stronger.'] : ['weak', 'Weak: easy to guess. Try 4 random words.'];
  m.textContent = txt; m.className = `pp-meter small ${cls}`;
}
function passphraseDone() {
  $('#gate-body').innerHTML = `
    <div class="done-tick">${icon('check')}</div>
    <h2 class="gate-h2">Now write it down</h2>
    <p class="small">Your data on this device is now encrypted with your passphrase. Use it for your backups too, so there's only one to remember: you'll need it to open a backup, for example on a new phone. <b>Nobody can recover it for you</b>, including us.</p>
    ${NEW_PASS ? `<div class="pp-show"><span id="pp-val" class="pp-dots">${'•'.repeat(Math.min(NEW_PASS.length, 24))}</span><button class="iconbtn" data-act="pp-reveal">Show</button></div>` : ''}
    <label class="pp-written" id="pp-written"><input type="checkbox" id="p-written"><span>I've written my passphrase down and put it somewhere safe</span></label>
    <div class="err" id="gerr2"></div>
    <button class="primary" data-act="gate-continue">Continue to step 2</button>
    <p class="small muted">Want the app to ask for your passphrase every time it opens? You can turn that on later in <b>Settings → Security</b>.</p>`;
  $('#p-written').onchange = e => { $('#pp-written').classList.toggle('on', e.target.checked); $('#pp-written').classList.remove('nudge'); $('#gerr2').textContent = ''; };
}
// The saved data is there but can't be read. Nothing is saved from here on, so it can't be written over.
function cantOpen(err) {
  console.error('Load', err);
  S = null;
  closeSheet();
  $('#app').classList.add('hidden');
  $('#gate').classList.remove('hidden');
  $('#gate-body').innerHTML = `
    <h2 class="gate-h2">Your data couldn't be opened</h2>
    <p class="small" style="text-align:left"><b>Nothing has been deleted or changed.</b> This is usually a passing problem with this device's storage.</p>
    <ol class="small" style="text-align:left;padding-left:20px">
      <li>Tap <b>Try again</b>.</li>
      <li>If that doesn't work, close the app fully, open it again, then restart the device.</li>
      <li>Only if it still won't open: erase the app's data on this device, then restore your latest backup.</li>
    </ol>
    <button class="primary" data-act="load-again">Try again</button>
    <div class="err" id="gerr">${esc(err?.message || '')}</div>
    <p class="small"><button class="linkbtn" data-act="load-erase">Erase and restore a backup</button> · <button class="linkbtn" data-act="gate-help">Help</button></p>`;
}
async function enterApp() {
  let data;
  try { data = migrate(await store.load()); } catch (e) { return cantOpen(e); }
  const isNew = !data.appVersion;
  S = data;
  const migrated = S._migrated; delete S._migrated;
  const upgraded = data && data.appVersion && data.appVersion !== VERSION;
  S.appVersion = VERSION;
  if (isNew || upgraded || migrated) await persist(false);
  loadConfig();
  // The list of Australian places, for trips by distance. If it can't load, trips work by dates only.
  if (!placesReady()) loadPlaces().then(() => { if (S) refresh(); }).catch(e => console.warn('Places not loaded', e));
  $('#gate').classList.add('hidden');
  $('#app').classList.remove('hidden');
  if (!SU().done) {
    // New user: start with the standard categories so loaded statements show something straight away.
    if (!S.config) { S.config = JSON.parse(JSON.stringify(DEFAULT_CONFIG)); await persist(); loadConfig(); }
    view = 'setup';
  } else if (!S.config || !S.txns.length) view = S.config ? 'statements' : 'overview';
  setShare(false);
  refresh();
  returnToPlace();
  touch();
  if (migrated) toast(`Updated to v${VERSION}. The old categories were removed; your statements were kept. Import your categories file to continue, or reset the app in Settings to start fresh.`, 9000);
  else if (upgraded) toast(`Updated to v${VERSION}. Your data was kept.`, 5000);
  store.requestPersist();
  const meta = await store.getMeta();
  lockOff = !!meta.dev;
  if (!lockOff && !S.settings.lockChoice) {
    // v0.3: the app opens without a passphrase unless you choose otherwise (Settings).
    S.settings.lockChoice = 'off';
    await store.enableDevice(); lockOff = true; await persist();
    toast('The app now opens without a passphrase on this device; your device lock protects it. Change this in Settings → Security.', 8000);
  }
  updateLockUI();
  await openDrive();
}
// ---------------------------------------------------------------- Google Drive backup (v0.18.0)
async function openDrive() {
  const next = await drive.start({
    state: () => (DEMO || !S ? null : strip(S)), held: updateHeld, leaving: rememberPlace,
    locks: () => !lockOff,
    changed: () => {
      if (!S || DEMO) return;
      const row = $('#driverow');
      if (row) row.outerHTML = driveRow();
      else if (view === 'overview' && !document.querySelector('.sheet:not(.hidden)')) render();
    },
  });
  if (drive.status().problem) toast(esc(drive.status().problem), 7000);
  else if (!next && drive.status().unfinished) toast('The last Google Drive backup was interrupted. The app makes it again by itself.', 6000);
  if (drive.needsUser() && view === 'overview') render();
  await sync.start({
    state: () => (DEMO || !S ? null : S), held: syncHeld, check: next => prepareConfig(next.config), changed: showSync,
    take: async (next, save) => {
      S = next;
      saving++;
      joining = save(strip(S)).finally(() => { saving--; joining = null; });
      const done = joining.catch(e => { saveFailed(e); throw e; });
      joining = joining.catch(() => {});
      DBL = null; loadConfig();
      if (view === 'setup' && SU().done) view = 'overview';
      refresh();
      await done;
    },
  });
  if (next === 'sync') return syncOn();
  if (next === 'connected') {
    let found, synced;
    try { found = await drive.backups(); synced = await sync.find(); } catch (e) { return toast(esc(e.message), 8000); }
    if (found.length || synced) return driveList(found, true, !!synced);
  }
  if (next === 'connected' || next === 'backup') return driveBackup();
  if (next === 'restore') return driveRestore();
}
const driveSignIn = async then => { rememberPlace(); try { await drive.signIn(then); } catch (e) { toast(esc(e.message), 6000); } };
/** For something the user asked for. True if it went well. */
async function driveJob(text, work, then) {
  if (drive.status().needsSignIn) { driveSignIn(then); return null; }
  const say = t => toast(`<span class="spinner"></span>${esc(t)}… Don’t leave the app.`, 0);
  say(text);
  try { const r = await work(say); hideToast(); return r ?? true; } catch (e) {
    if (['signed-out', 'account'].includes(e.reason)) { hideToast(); openSheet(`<h3>Sign in to Google</h3><p>${esc(e.message)}</p><div class="btns"><button class="iconbtn" data-act="close-sheet">Later</button><button class="primary" data-act="drive-signin" data-then="${then}">Sign in to Google</button></div>`); } else toast(esc(e.message), 8000);
    return null;
  }
}
async function driveBackup() {
  if (!S.txns.length) return toast('There’s nothing to back up yet. Load a statement first.', 5000);
  if (await driveJob('Backing up to Google Drive', say => drive.backUp(false, say), 'backup')) toast('Backed up to Google Drive.', 4000);
}
let DLIST = [];
async function driveRestore() {
  const found = await driveJob('Looking in Google Drive', drive.backups, 'restore');
  if (found) driveList(found);
}
function driveList(found, isNew = false, synced = false) {
  DLIST = found;
  openSheet(`<h3>${isNew ? 'Connected. Your Drive already has backups' : 'Backups in Google Drive'}</h3>
    ${synced ? `<p>Your other devices sync. Turn it on here to bring their data to this device and keep them all the same.</p><div class="btns"><button class="primary" data-act="sync-on">Sync this device</button></div><p class="small">Or, without syncing:</p>` : ''}
    <p class="small">${found.length ? `${isNew ? 'To bring your data to this device, pick one. Otherwise, back up this device: the others stay.' : 'Pick one to restore. You see its date and size of data before anything is replaced.'}` : 'There are none yet.'}</p>
    <div class="dlist">${found.map((f, i) => `<button class="iconbtn" data-act="drive-pick" data-i="${i}"><b>${moment(f.at)}</b><span class="small muted">${esc(f.label || 'Unknown device')}${f.here ? ' · this device' : ''} · ${Math.max(1, Math.round(f.size / 1024)).toLocaleString('en-AU')} KB</span></button>`).join('')}</div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Close</button>${isNew && S.txns.length ? `<button class="${synced ? 'iconbtn' : 'primary'}" data-act="drive-backup">Back up this device</button>` : ''}</div>`);
}
// ---------------------------------------------------------------- syncing (v0.19.0)
/** What joining another device's changes would interrupt. */
let syncAsked = false; // the user tapped Sync now, so their tap isn't a reason to wait
const syncHeld = () => workHeld() || (!syncAsked && Date.now() - lastActive < 1500 ? 'you pause' : '');
const SYNC_WORDS = {
  synced: 'Synced.', syncing: 'Syncing…', waiting: 'Changes are waiting to sync.', offline: 'Offline. Changes sync once you’re online.', 'sign-in': 'Sign in to Google to keep syncing.',
  update: 'Another device has a newer version of the app. Update this one to keep syncing.', passphrase: 'The passphrase was changed on another device. Type the new one to keep syncing.',
};
const syncWords = s => (s.is === 'problem' ? s.problem : s.is === 'sign-in' && drive.status().refused ? 'Sign in to Google to keep syncing. The app couldn’t renew it by itself.' : SYNC_WORDS[s.is]);
function showSync() {
  const s = sync.status(), el = $('#syncsign');
  el.classList.toggle('hidden', s.is === 'off');
  el.classList.toggle('on', s.is === 'syncing');
  el.classList.toggle('wait', s.is === 'waiting');
  el.classList.toggle('bad', ['offline', 'sign-in', 'update', 'passphrase', 'problem'].includes(s.is));
  if (s.is !== 'off') { el.innerHTML ||= icon('synced'); el.title = syncWords(s); el.setAttribute('aria-label', syncWords(s)); }
  if (!S || DEMO) return;
  const row = $('#syncrow'), card = $('#synccard');
  if (row) row.outerHTML = syncRow();
  if (view === 'overview' && !!card !== !!syncCard() && !workHeld()) render();
}
const syncFix = s => ({ 'sign-in': '<button class="primary sm" data-act="drive-signin" data-then="synced">Sign in to Google</button>', update: '<button class="primary sm" data-act="update-ask">Update now</button>', passphrase: '<button class="primary sm" data-act="sync-pass">Type the passphrase</button>' })[s.is] || '';
function syncCard() {
  const s = sync.status();
  if (!['sign-in', 'update', 'passphrase'].includes(s.is) || (s.is === 'sign-in' && drive.status().snoozed)) return '';
  return `<div class="card bkcard" id="synccard"><div class="bkhead">${icon('synced')}<div><b>Syncing is paused</b><div class="small">${esc(syncWords(s))} Your changes are saved on this device.</div></div></div>
    <div class="sbtns">${syncFix(s)}${s.is === 'sign-in' ? '<button class="iconbtn" data-act="drive-later">Later</button>' : ''}</div></div>`;
}
function syncRow() {
  const s = sync.status(), how = '<button class="linkbtn small" data-act="help-open" data-h="sync">How it works</button>';
  if (s.is === 'off') return `<div class="setrow" id="syncrow"><div>Sync this device<div class="d">${s.problem ? `<b>${esc(s.problem)}</b>` : `Off. Keeps your own devices the same, through your Google Drive.${drive.isOn() ? '' : ' Connect Google Drive first.'}`} ${how}</div></div>${drive.isOn() ? '<button class="iconbtn" data-act="sync-on">Turn on</button>' : ''}</div>`;
  const good = ['synced', 'syncing', 'waiting'].includes(s.is);
  return `<div class="setrow" id="syncrow"><div>Sync this device<div class="d">${good ? esc(syncWords(s)) : `<b>${esc(syncWords(s))}</b>`} ${s.last ? `Last synced ${moment(s.last)}.` : ''} ${how}</div></div>
    <div class="sbtns">${syncFix(s) || '<button class="primary sm" data-act="sync-now">Sync now</button>'}<button class="iconbtn" data-act="sync-off">Turn off</button></div></div>`;
}
async function syncOn() {
  const found = await driveJob('Looking for your other devices', sync.find, 'sync');
  if (!found) return;
  if (found.isNewer) return openSheet(`<h3>Update first</h3><p>${SYNC_WORDS.update}</p><div class="btns"><button class="iconbtn" data-act="close-sheet">Later</button><button class="primary" data-act="update-ask">Update now</button></div>`);
  if (found === true) {
    if (!S.txns.length) return toast('Turn syncing on first on the device that has your data, then here.', 7000);
    if (!(await confirmBox('Sync your devices?', `This is the first device to sync, so its data goes to your Google Drive, encrypted with your app passphrase. Then turn syncing on for your other devices too.</p>
      <p class="small">Changes, deletions and restores then reach every synced device. If two devices change the same thing while apart, the later change wins.</p><p class="small"><b>Syncing isn’t a backup.</b> The backups in your Drive carry on as well.`, 'Turn on'))) return;
    if (await driveJob('Sending your data', () => sync.begin('new'), 'sync')) { render(); toast('Syncing is on. Now turn it on for your other devices.', 6000); }
    return;
  }
  const from = `${esc(found.label || 'another device')}, ${moment(found.at)}`;
  const how = S.txns.length ? await new Promise(res => {
    openSheet(`<h3>Your Drive already has synced data</h3><p class="small">Last sent by ${from}. This device has ${plural(S.txns.length, 'transaction')} too. It’s backed up to your Drive first, whichever you pick.</p>
      <div class="dlist"><button class="iconbtn" id="sy-theirs"><b>Use the synced data</b><span class="small muted">Replaces what’s on this device. Best if this one holds a copy, or nothing you need.</span></button>
      <button class="iconbtn" id="sy-both"><b>Combine both</b><span class="small muted">Keeps statements, choices and notes from both. Where they differ, the synced data wins.</span></button></div>
      <div class="btns"><button class="iconbtn" id="sy-no">Cancel</button></div>`);
    for (const [id, v] of [['theirs', 'theirs'], ['both', 'both'], ['no', '']]) $('#sy-' + id).onclick = () => { closeSheet(); res(v); };
  }) : 'theirs';
  if (!how) return;
  const good = await syncAsk(`Last sent by ${from}. Type the app passphrase from the device where you first turned syncing on.`, async pass => {
    if (S.txns.length && !drive.isBackedUp() && !(await driveJob('Backing up this device first', say => drive.backUp(false, say), 'sync'))) return null;
    return driveJob('Getting your data', () => sync.begin(how, pass).then(r => (r ? true : 'wrong')), 'sync');
  });
  if (good) { if (view === 'setup') go('overview'); else render(); toast(`Syncing is on. This device has ${plural(S.txns.length, 'transaction')}.`, 6000); }
}
/** Asks for a passphrase until it works, or the user stops. */
async function syncAsk(note, work) {
  for (let wrong = false; ; wrong = true) {
    const pass = await ask({ title: 'Passphrase for syncing', label: 'Passphrase', ac: 'current-password', user: true, note: (wrong ? '<b>That passphrase doesn’t open the synced data.</b> Nothing has changed. ' : '') + note });
    if (!pass) return false;
    const r = await work(pass);
    if (r !== 'wrong') return !!r;
  }
}
async function driveConnect() {
  const pass = await provePassphrase({ title: 'Back up to Google Drive', ok: 'Continue to Google', wrong: 'Nothing has been connected.', text: `The app will keep encrypted backups in <b>your own</b> Google Drive, by itself after you make changes: the newest 7 from this device.</p>
    <p class="small">They're locked with your app passphrase before they leave. Google can't read them, but it can see that they exist, their size and when they were made. The app can't see anything else in your Drive.</p>
    <p class="small"><b>You need your passphrase to open them.</b> Nobody can recover it.` });
  if (!pass) return;
  rememberPlace();
  toast('<span class="spinner"></span>Opening Google…', 0);
  try { await drive.connect(pass); } catch (e) { toast(esc(e.message), 6000); render(); }
}
function driveRow() {
  const d = drive.status();
  if (!d.on) return `<div class="setrow" id="driverow"><div>Google Drive backup<div class="d">Off. Turn it on and the app keeps encrypted backups in your own Google Drive, by itself. <button class="linkbtn small" data-act="help-open" data-h="drive">How it works</button></div></div><button class="iconbtn" data-act="drive-connect">Connect</button></div>`;
  const now = drive.isBackingUp() ? 'Backing up…' : d.problem ? `<b>${esc(d.problem)}</b>` : d.saved ? 'Everything is backed up.' : d.needsSignIn && drive.needsUser() ? '<b>Sign in to Google to back up your latest changes.</b>' : 'Your latest changes will be backed up shortly.';
  return `<div class="setrow" id="driverow"><div>Google Drive backup<div class="d">${now} ${d.at ? `Last backup ${moment(d.at)}.` : 'No backup yet.'}${d.email && !share ? ` ${esc(d.email)}.` : ''} <button class="linkbtn small" data-act="help-open" data-h="drive">How it works</button></div>
    <div class="sbtns">${d.needsSignIn ? '<button class="primary sm" data-act="drive-signin">Sign in to Google</button>' : '<button class="primary sm" data-act="drive-backup">Back up now</button>'}<button class="iconbtn" data-act="drive-restore">Restore</button><button class="iconbtn" data-act="drive-off">Disconnect</button></div></div></div>`;
}
let ticking = false;
setInterval(async () => {
  if (!S || DEMO || ticking) return;
  ticking = true;
  try { await sync.tick(Date.now() - lastActive); if (S && !DEMO) await drive.tick(Date.now() - lastActive); } catch (e) { console.warn('Google Drive', e); } finally { ticking = false; }
}, 3000);
document.addEventListener('visibilitychange', () => { if (document.hidden) sync.leave(); else { sync.look(); renewAtLock(); } });
addEventListener('online', () => sync.look());
addEventListener('offline', () => sync.offline());
/** Coming back to the lock screen: it is shown again, which renews Google's sign-in first if that is due. */
async function renewAtLock() {
  const waiting = () => !S && !unlocking && $('#gate-body [data-act=unlock]') && !$('#p1').value;
  if (waiting() && await drive.lockedRenewal() && waiting()) { showGate.manual = true; showGate(); }
}

function updateLockUI() {
  $('#lockbtn').classList.toggle('hidden', lockOff);
}

function lockNow() {
  if (DEMO) { DEMO = false; demoUI(false); if (REAL) S = REAL.S; REAL = null; }
  showGate.manual = true;
  S = null; A = null; CFG = null;
  store.lock(); drive.stop(); sync.stop(); showSync();
  $('#view').innerHTML = '';
  setShare(false);
  showGate();
}

// Auto-lock after inactivity.
let lastActive = Date.now();
function touch() { lastActive = Date.now(); }
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(e => addEventListener(e, touch, { passive: true }));
setInterval(() => {
  if (S && !lockOff && Date.now() - lastActive > (S.settings.autoLock || 5) * 60000) lockNow();
}, 10000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S && !lockOff && Date.now() - lastActive > (S.settings.autoLock || 5) * 60000) lockNow();
});

function setShare(on) {
  share = on;
  document.body.classList.toggle('sharing', on);
  const b = $('#share');
  if (b) { b.innerHTML = on ? `${icon('eyeoff')}<span>Share mode</span>` : icon('eye'); b.setAttribute('aria-pressed', on); b.title = on ? 'Show dollar amounts' : 'Share mode: hide dollar amounts'; }
}

// ---------------------------------------------------------------- render
const helpBody = () => `<div class="searchbox" style="margin-bottom:12px">${icon('search')}<input type="search" id="help-q" placeholder="Search help…" autocomplete="off"></div>
  <div class="card help">${HELP.map(([id, title, body]) => `<details name="help" data-h="${id}"><summary>${esc(title)}${icon('chev', 'chev')}</summary><div class="hb">${body.replace('<!--DEV:install-->', devTips('install'))}</div></details>`).join('')}
  <p class="muted small" id="help-none" hidden>Nothing matches. Try another word.</p></div>
  <p class="muted small" style="text-align:center;margin-top:14px">Muz Spend Analyser v${VERSION}</p>`;
function vHelp() {
  return `<div class="pagehead"><span class="gi" style="--c:var(--accent)">${icon('help')}</span><div><h1>Help</h1><div class="muted small">How Muz Spend works. Tap a heading to open it.</div></div></div>
  ${helpBody()}`;
}
// Help before setting up or unlocking: the same sections, in a sheet over the welcome or passphrase screen.
function gateHelp() {
  openSheet(`<div class="gh-head"><h3>Help: how the app works</h3><button class="iconbtn" data-act="close-sheet">Close</button></div>
    <p class="small muted">Tap a heading to open it. Some sections describe screens you'll see after setting up.</p>${helpBody()}`);
  $('#sheet').classList.add('ghelp');
  const first = $('#sheet-card details[data-h="how"]'); if (first) first.open = true;
}
// Redraw a container but leave the element matching keepSel (and its .searchbox) in place,
// so a search field keeps focus and the iPhone/iPad keyboard stays up while you type.
function patchAround(root, html, keepSel) {
  const tpl = document.createElement('div'); tpl.innerHTML = html;
  const liveIn = root.querySelector(keepSel), newIn = tpl.querySelector(keepSel);
  let ln = liveIn?.closest('.searchbox') || liveIn, nn = newIn?.closest('.searchbox') || newIn;
  const depth = (n, top) => { let d = 0; while (n && n !== top) { n = n.parentNode; d++; } return n ? d : -1; };
  if (!ln || !nn || !root.contains(ln) || depth(ln, root) !== depth(nn, tpl)) { root.innerHTML = html; return; }
  for (;;) {
    const lp = ln.parentNode, np = nn.parentNode;
    for (const c of [...lp.childNodes]) if (c !== ln) c.remove();
    const kids = [...np.childNodes], at = kids.indexOf(nn);
    for (const c of kids.slice(0, at)) lp.insertBefore(c, ln);
    for (const c of kids.slice(at + 1)) lp.appendChild(c);
    if (lp === root) break;
    for (const a of [...lp.attributes]) if (!np.hasAttribute(a.name)) lp.removeAttribute(a.name);
    for (const a of [...np.attributes]) lp.setAttribute(a.name, a.value);
    ln = lp; nn = np;
  }
}
function render(keep) {
  if (!S) return;
  document.body.classList.toggle('no-trips', !FEAT('trips'));
  // Household and business are kept apart: the other side's money counts as neither spending nor income here.
  // Budget and tracking are always household.
  const book = BIZON() ? (['overview', 'cat', 'tx'].includes(view) ? BOOK : 'home') : null;
  for (const t of S.txns) t._class = !book || t._book === book ? t._class0 ?? t._class : 'other';
  document.body.classList.toggle('book-biz', book === 'biz');
  if (!FEAT('trips')) F.trips = 'incl', TF.trip = '';
  const tab = view === 'cat' || view === 'bcheck' ? 'overview' : view;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === tab || (b.dataset.act === 'menu' && ['recurring', 'statements', 'settings', 'help', 'setup', 'ai'].includes(tab))));
  const v = { bcheck: vBcheck, overview: vOverview, review: vReview, tx: vTx, budget: vBudget, cat: vCat, trips: vTrips, recurring: vRecurring, statements: vStatements, settings: vSettings, help: vHelp, setup: vSetup, ai: vAI }[view];
  const html = v();
  if (keep) patchAround($('#view'), html, keep); else $('#view').innerHTML = html;
  for (const k in LQ) if (LQ[k] && document.getElementById(k)) lqApply(k);
  afterRender();
}
function go(v) { if (v !== view) { SEL.on = false; SEL.ids.clear(); } if (v !== 'tx') TF.bud = null; view = v; if (PK) closePicker(null); render(); window.scrollTo(0, 0); }

const cat = id => CFG?.cats.get(id);
const catName = id => cat(id)?.name || 'Unknown category';
const catColor = id => A.gColor.get(cat(id)?.group) || '--other';
const gColor = g => A.gColor.get(g) || '--other';
const gIcon = g => icon(groupIcon(g));
const chip = id => `<span class="chip${id === UNCAT ? ' unk' : ''}" style="--c:var(${catColor(id)})"><i></i>${esc(catName(id))}</span>`;
const tripName = id => S.trips.find(t => t.id === id)?.name || id;
const SRC = {
  manual: 'set by you', history: 'from your spreadsheet', override: 'your choice for this payee', confirmed: 'you chose to leave it uncategorised',
  rule: 'from your rules', 'rule-cond': 'from a rule that depends on amount or month: check it', learned: 'what this payee usually was in your spreadsheet',
  guess: 'a guess from the name: check it', match: 'your “Always for” text', trip: 'unknown payee on a trip', none: 'no rule matched',
};

function catSelect(current, attrs = '') {
  const byGroup = new Map();
  for (const c of CFG.cats.values()) {
    if (!byGroup.has(c.group)) byGroup.set(c.group, []);
    byGroup.get(c.group).push(c);
  }
  const order = { living: 0, income: 1, capital: 2, transfer: 3 };
  const groups = [...byGroup.entries()].sort((a, b) => (order[a[1][0].cls] ?? 9) - (order[b[1][0].cls] ?? 9));
  return `<select ${attrs}><option value="">Choose a category…</option>${groups.map(([g, list]) => `<optgroup label="${esc(g)}${list[0].cls !== 'living' ? ` (${list[0].cls}, not spending)` : ''}">${list.map(c => `<option value="${esc(c.id)}"${c.id === current ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select>`;
}

function setupCard() {
  return `<div class="card"><h2>Set up your categories</h2>
    <div class="sub">The app sorts transactions with a categories file. Your file and spreadsheet stay on this device, encrypted, and are never uploaded anywhere.</div>
    <div class="setrow"><div><b>1. Categories file</b> (categories.json)<div class="d">Your categories, rules and trips.${S.config ? ` Loaded: ${esc(S.config.version || '')} ✓` : ''}</div></div>
      <span><button class="primary sm" data-act="import-config">Import file</button> ${S.config ? '' : '<button class="iconbtn" data-act="basic-config">Use basic set</button>'}</span></div>
    <div class="setrow"><div><b>2. Transaction spreadsheet</b> (optional, CSV)<div class="d">Gives past transactions exactly the categories and trips you agreed. Columns: date, account, amount, description, category_id, trip_id.${S.labels.length ? ` Loaded: ${plural(S.labels.length, 'row')} ✓` : ''}</div></div>
      <button class="iconbtn" data-act="import-labels">Import CSV</button></div>
    <div class="setrow"><div><b>3. Bank statements</b><div class="d">PDF statements or CSV downloads from any bank, any order.${S.statements.length ? ` Loaded: ${plural(S.statements.length, 'statement')} ✓` : ''}</div></div>
      <button class="iconbtn" data-go="statements">Add PDFs</button></div>
  </div>`;
}

// ---------------------------------------------------------------- overview
function rangeBounds() {
  if (!A.last) return [null, null];
  const last = A.last;
  const [y, m] = last.split('-').map(Number);
  const monthStart = (yy, mm) => { while (mm < 1) { mm += 12; yy--; } return `${yy}-${String(mm).padStart(2, '0')}-01`; };
  if (/^\d{4}$/.test(F.range)) return [`${F.range}-01-01`, `${F.range}-12-31` < last ? `${F.range}-12-31` : last];
  if (/^FY\d{4}$/.test(F.range)) { const e = +F.range.slice(2); return [`${e - 1}-07-01`, `${e}-06-30` < last ? `${e}-06-30` : last]; }
  const monthEnd = (yy, mm) => isoFromDay(dayNum(monthStart(yy, mm + 1)) - 1);
  const qs = Math.floor((m - 1) / 3) * 3 + 1;
  switch (F.range) {
    case 'custom': return [F.from || A.first, F.to || last];
    case 'month': return [monthStart(y, m), last];
    case 'lmonth': return [monthStart(y, m - 1), monthEnd(y, m - 1)];
    case 'q': return [monthStart(y, qs), last];
    case 'lq': return [monthStart(y, qs - 3), monthEnd(y, qs - 1)];
    case '3m': return [monthStart(y, m - 2), last];
    case '6m': return [monthStart(y, m - 5), last];
    case '12m': return [monthStart(y, m - 11), last];
    case 'fy': return [m >= 7 ? `${y}-07-01` : `${y - 1}-07-01`, last];
    case 'lfy': return [m >= 7 ? `${y - 1}-07-01` : `${y - 2}-07-01`, m >= 7 ? `${y}-06-30` : `${y - 1}-06-30`];
    default: return [A.first, last];
  }
}
function inScope(t, from, to) {
  return t.date >= from && t.date <= to && inAcct(t, F.acct) &&
    (F.trips === 'incl' || (F.trips === 'excl' ? !t._trip : !!t._trip));
}
function prevPeriod(from, to) {
  const n = dayNum(to) - dayNum(from) + 1;
  const pf = isoFromDay(dayNum(from) - n), pt = isoFromDay(dayNum(from) - 1);
  return A.first && pf >= A.first ? [pf, pt] : null;
}
const acctLabel = a => `${a.nick || a.product} ${maskAcct(a.num)}`;
// Shared credit cards: each cardholder's card number (last four digits) seen on a card account's transactions.
const cardHolders = num => { if (!S.accounts[num]?.card) return []; const s = new Set(); for (const t of S.txns) if (t.acct === num && t.card) s.add(t.card); return [...s].sort(); };
const holderName = (num, d) => S.settings.cardNames?.[`${num}|${d}`] || `Card …${d}`;
// An account filter value is an account number, or "number#last4" for one cardholder on a shared card.
const inAcct = (t, v) => v === 'all' || t.acct === v || (v.includes('#') && `${t.acct}#${t.card}` === v);
const acctOf = v => v.split('#')[0];
function acctButtons(accts, cur, attr) {
  return accts.map(a => {
    const hs = cardHolders(a.num);
    return `<button class="${cur === a.num ? 'on' : ''}" ${attr}="acct" data-v="${esc(a.num)}">${a.card ? '💳 ' : ''}${esc(a.nick || a.product)}</button>` +
      (hs.length > 1 ? hs.map(d => `<button class="${cur === `${a.num}#${d}` ? 'on' : ''}" ${attr}="acct" data-v="${esc(`${a.num}#${d}`)}">💳 ${esc(holderName(a.num, d))}</button>`).join('') : '');
  }).join('');
}

function periodChips(withAcct = true) {
  const bk = BIZON() && ['overview', 'cat'].includes(view);
  const accts = Object.values(S.accounts).filter(a => !bk || bizSet().has(a.num) === (BOOK === 'biz'));
  if (bk && F.acct !== 'all' && !accts.some(a => a.num === acctOf(F.acct))) F.acct = 'all';
  const years = [...new Set(S.txns.map(t => t.date.slice(0, 4)))].sort().reverse();
  const fys = [...new Set(S.txns.map(t => (+t.date.slice(5, 7) >= 7 ? +t.date.slice(0, 4) + 1 : +t.date.slice(0, 4))))].sort().reverse();
  const opts = [['month', 'This month'], ['lmonth', 'Last month'], ['q', 'This quarter'], ['lq', 'Last quarter'], ['3m', '3 months'], ['6m', '6 months'], ['12m', '12 months'],
    ['fy', 'This FY'], ['lfy', 'Last FY'], ...fys.slice(2).map(y => [`FY${y}`, `FY ${String(y - 1).slice(2)}/${String(y).slice(2)}`]), ...years.map(y => [y, y]), ['all', 'All'], ['custom', 'Custom…']];
  const [from, to] = rangeBounds();
  return `<div class="bar-ctl">
    <div class="chips" role="group" aria-label="Period">${opts.map(([v, l]) => `<button class="chipbtn${F.range === v ? ' on' : ''}" data-fset="range" data-v="${v}">${l}</button>`).join('')}</div>
    ${F.range === 'custom' ? `<div class="custom-dates"><label class="small muted">From <input type="date" data-fd="from" value="${from}" min="${A.first}" max="${A.last}"></label><label class="small muted">To <input type="date" data-fd="to" value="${to}" min="${A.first}" max="${A.last}"></label></div>` : ''}
    <div class="range-line">${bk ? bookSeg() : ''}${withAcct && (accts.length > 1 || accts.some(a => cardHolders(a.num).length > 1)) ? `<div class="seg" role="group" aria-label="Account"><button class="${F.acct === 'all' ? 'on' : ''}" data-fset="acct" data-v="all">All accounts</button>${acctButtons(accts, F.acct, 'data-fset')}</div>` : ''}
      ${FEAT('trips') ? `<div class="seg" role="group" aria-label="Trips">${[['incl', 'With trips'], ['excl', 'No trips'], ['only', 'Trips only']].map(([v, l]) => `<button class="${F.trips === v ? 'on' : ''}" data-fset="trips" data-v="${v}">${l}</button>`).join('')}</div>` : ''}
      <span>${fdy(from)} – ${fdy(to)}${share ? ' · <b>Share mode</b>: percentages only' : ''}</span></div>
  </div>`;
}
const filtersBar = () => periodChips();

function vOverview() {
  if (!SU().done && (!CFG || !S.txns.length)) return setupCardSmall();
  if (!CFG) return setupCard();
  if (!S.txns.length) return setupCard();
  const [from, to] = rangeBounds();
  const tx = S.txns.filter(t => inScope(t, from, to));
  const living = tx.filter(t => t._class === 'living');
  const total = living.reduce((s, t) => s + spendOf(t), 0);
  const oneoffs = living.filter(t => t._oneoff);
  const oneoffTotal = oneoffs.reduce((s, t) => s + spendOf(t), 0);
  const regular = living.filter(t => !t._oneoff);
  const regularTotal = total - oneoffTotal;
  const days = dayNum(to) - dayNum(from) + 1;
  const months = Math.max(1, days / 30.44);
  const tripTotal = living.filter(t => t._trip).reduce((s, t) => s + spendOf(t), 0);
  const tripIds = new Set(living.filter(t => t._trip).map(t => t._trip));
  const unknown = living.filter(t => t._flag === 'unknown');

  // Groups and categories
  const byG = new Map();
  for (const t of living) {
    if (!byG.has(t._group)) byG.set(t._group, { name: t._group, total: 0, cats: new Map() });
    const g = byG.get(t._group);
    g.total += spendOf(t);
    g.cats.set(t._cat, (g.cats.get(t._cat) || 0) + spendOf(t));
  }
  const groups = [...byG.values()].filter(g => g.total > 0).sort((a, b) => b.total - a.total);
  const maxG = Math.max(1, ...groups.map(g => g.total));

  // Payees
  const byM = new Map();
  for (const t of regular) {
    const k = t._d.mkey;
    if (!byM.has(k)) byM.set(k, { name: t._d.display, cat: t._cat, total: 0, n: 0 });
    const m = byM.get(k); m.total += spendOf(t); m.n++;
  }
  const topM = [...byM.values()].sort((a, b) => b.total - a.total).slice(0, 8);

  // Capital and income
  const other = new Map();
  for (const t of tx) if (t._class === 'capital' || t._class === 'income') other.set(t._cat, (other.get(t._cat) || 0) + t.cents);

  const prev = prevPeriod(from, to);
  const prevTotal = prev ? S.txns.filter(t => t._class === 'living' && !t._oneoff && inScope(t, prev[0], prev[1])).reduce((s, t) => s + spendOf(t), 0) : null;
  const change = prevTotal ? (regularTotal - prevTotal) / prevTotal : null;
  const own = BIZON() ? S.txns.filter(t => t._owner && t._book === BOOK && t.date >= from && t.date <= to && inAcct(t, F.acct)) : [];
  const ownCard = own.length ? `<div class="card"><h2>Between business and household</h2><div class="sub">Transfers between the business's accounts and yours. Not spending or income.</div>
    <div class="setrow"><div>Owner drawings<div class="d">Business to you</div></div><b>${money(own.filter(t => t._owner === 'draw').reduce((a, t) => a + Math.abs(t.cents), 0), 0)}</b></div>
    <div class="setrow"><div>Owner funds in<div class="d">You to the business</div></div><b>${money(own.filter(t => t._owner === 'in').reduce((a, t) => a + Math.abs(t.cents), 0), 0)}</b></div></div>` : '';
  const tilesHtml = tripTotal > 0 || oneoffs.length ? `<div class="grid g3">
    ${tripTotal > 0 ? `<div class="card tile trip-only" style="--c:var(--trip)"><div class="lbl"><span class="dot"></span>On trips</div><div class="val">${share ? pct(tripTotal, total) : money(tripTotal, 0)}</div><div class="delta">${plural(tripIds.size, 'trip')}${share ? '' : ` · ${pct(tripTotal, total)} of spending`}</div></div>` : ''}
    ${oneoffs.length ? `<div class="card tile" style="--c:var(--s4)"><div class="lbl"><span class="dot"></span>One-offs</div><div class="val">${share ? pct(oneoffTotal, total) : money(oneoffTotal, 0)}</div><div class="delta">${plural(oneoffs.length, 'item')} · not in averages</div></div>
    <div class="card tile" style="--c:var(--s3)"><div class="lbl"><span class="dot"></span>Total incl. one-offs</div><div class="val">${share ? '' : money(total, 0)}</div><div class="delta">Excludes transfers, super, tax & capital</div></div>` : ''}
  </div>` : '';
  return `${SU().done ? '' : setupCardSmall()}${backupCard()}${doublesNote('ov')}${budSlim()}${filtersBar()}${ownCard}
  ${unknown.length && !share ? `<div class="note"><span>${plural(unknown.length, 'transaction')} (${money(unknown.reduce((s, t) => s - t.cents, 0))}) in this period still need a category.</span><button class="linkbtn" data-go="review">Review now</button></div>` : ''}
  <div class="hero">
    <div class="lbl">${BIZON() && BOOK === 'biz' ? 'Business spending' : 'Living spending'}${oneoffTotal ? ' (without one-offs)' : ''}</div>
    <div class="big">${share ? '100%' : money(regularTotal, 0)}</div>
    <div class="row">
      <div><b>${money(regularTotal / months, 0)}</b><span>per month</span></div>
      <div><b>${money(regularTotal / (days / 7), 0)}</b><span>per week</span></div>
      ${change != null && !share ? `<div><b>${change > 0 ? '▲' : '▼'} ${Math.abs(Math.round(change * 100))}%</b><span>vs previous ${months < 1.5 ? 'period' : Math.round(months) + ' months'}</span></div>` : ''}
    </div>
  </div>
  ${tilesHtml}
  <div class="grid g2">
    <div class="card"><h2>Spending by group</h2><div class="sub">Tap a group for its categories, trends and totals</div>
      ${groups.map(g => `<div class="catrow" data-open="group" data-id="${esc(g.name)}" style="--c:var(${gColor(g.name)})">
          <span class="gi">${gIcon(g.name)}</span><span class="nm">${esc(g.name)}</span><div class="track"><div class="bar" style="width:${(g.total / maxG * 100).toFixed(1)}%"></div></div>
          <span class="amt">${share ? pct(g.total, total) : `${money(g.total, 0)}<span class="pct">${pct(g.total, total)}</span>`}</span>${icon('chev')}</div>`).join('') || '<p class="muted">No spending in this period.</p>'}
    </div>
    <div class="card"><h2>${days > 190 ? 'Monthly' : 'Weekly'} spending</h2><div class="sub">${tripTotal > 0 ? 'At home vs on trips' : 'All spending'}${oneoffTotal ? ', without one-offs' : ''}</div>
      ${barChart(regular, from, to, days > 190)}
    </div>
  </div>
  <div class="grid g2">
    <div class="card home-only"><h2>Rollups</h2><div class="sub">A transaction can count in several rollups${share ? '' : ' · average per month'}</div>
      <table><tbody>${CFG.rollups.filter(r => r.id !== 'rollup.living_spend').map(r => {
        const v = living.filter(t => inRollup(CFG, r.id, t)).reduce((s, t) => s + spendOf(t), 0);
        return `<tr><td>${esc(r.name)}</td><td class="n">${share ? pct(v, total) : `${money(v, 0)}<div class="muted small">${money(v / months, 0)}/mth · ${pct(v, total)}</div>`}</td></tr>`;
      }).join('')}${(() => {
        const u = living.filter(t => !t._trip && hasFlex(t._cat) && flexState(t._cat) === 'u').reduce((s, t) => s + spendOf(t), 0);
        return u > 0 ? `<tr><td>Not set as essential or discretionary<div class="muted small">Counted as discretionary in Budget. Set them in Settings → Your categories.</div></td><td class="n">${share ? pct(u, total) : money(u, 0)}</td></tr>` : '';
      })()}</tbody></table>
    </div>
    <div class="card"><h2>Insights</h2><div class="sub">Patterns found in this period</div>
      <table><tbody>${insights(regular, months, from, to).map(([i, h]) => `<tr><td style="width:1%">${i}</td><td>${h}</td></tr>`).join('')}</tbody></table>
    </div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Top payees</h2><div class="sub">By spending in this period${oneoffTotal ? ', without one-offs' : ''}</div>
      <table><tbody>${topM.map(m => `<tr class="click" data-search="${esc(m.name)}"><td style="overflow-wrap:anywhere">${esc(m.name)}<div class="muted small">${plural(m.n, 'transaction')}</div><div style="margin-top:3px">${chip(m.cat)}</div></td><td class="n">${share ? pct(m.total, total) : money(m.total, 0)}</td></tr>`).join('')}</tbody></table>
    </div>
    ${oneoffs.length ? `<div class="card"><h2>One-offs</h2><div class="sub">Counted in totals, left out of averages and charts</div>
      <table><tbody>${oneoffs.sort((a, b) => a.cents - b.cents).map(t => `<tr class="click" data-tx="${esc(t.id)}"><td>${fd(t.date)} ${t.date.slice(0, 4)}</td><td>${esc(t._d.display)}<div style="margin-top:3px">${chip(t._cat)}</div></td><td class="n${t.cents > 0 ? ' in' : ''}">${share ? '' : (t.cents > 0 ? '+' : '') + money(Math.abs(t.cents), 0)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  </div>
  ${!share && other.size ? `<div class="card"><h2>Capital, super, tax & income</h2><div class="sub">Not living costs. Positive = money in, negative = money out</div>
    <table><tbody>${[...other.entries()].sort((a, b) => a[1] - b[1]).map(([id, v]) => `<tr class="click" data-cat="${esc(id)}"><td>${esc(catName(id))}<div class="muted small">${esc(cat(id)?.cls || '')}</div></td><td class="n${v > 0 ? ' in' : ''}">${v > 0 ? '+' : ''}${money(v, 0)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

function insights(regular, months, from, to) {
  const out = [];
  const total = regular.reduce((s, t) => s + spendOf(t), 0);
  const of = id => regular.filter(t => t._cat === id);
  const sum = l => l.reduce((s, t) => s + spendOf(t), 0);
  const dining = of('food.dining').filter(t => t.cents < 0);
  if (dining.length) {
    const byM = new Map();
    for (const t of dining) byM.set(t._d.display, (byM.get(t._d.display) || 0) + 1);
    const fav = [...byM.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    out.push(['☕', `Dining out: <b>${dining.length}</b> times (about ${Math.round(dining.length / months)}/month)${share ? '' : `, averaging <b>${money(sum(dining) / dining.length)}</b>`}. Most visited: ${fav.map(([n, c]) => `${esc(n)} (${c}×)`).join(', ')}.`]);
  }
  const groc = of('food.groceries').filter(t => !t._trip);
  if (groc.length && !share) out.push(['🛒', `Groceries at home: about <b>${money(sum(groc) / (months * 30.44 / 7), 0)}/week</b>.`]);
  const fuel = of('vehicle.fuel');
  if (fuel.length) {
    const onTrip = sum(fuel.filter(t => t._trip));
    if (onTrip) out.push(['⛽', `${pct(onTrip, sum(fuel))} of fuel was bought on trips${share ? '' : ` (${money(onTrip, 0)} of ${money(sum(fuel), 0)})`}.`]);
  }
  const trips = new Map();
  for (const t of regular) if (t._trip) trips.set(t._trip, (trips.get(t._trip) || 0) + spendOf(t));
  if (trips.size) {
    const [id, v] = [...trips.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push(['🧭', `Biggest trip in this period: <b>${esc(tripName(id))}</b>${share ? ` (${pct(v, total)} of spending)` : ` ${money(v, 0)}`}.`]);
  }
  const big = regular.filter(t => t.cents < 0).sort((a, b) => a.cents - b.cents).slice(0, 3);
  if (big.length && !share) out.push(['💰', `Largest purchases: ${big.map(t => `${esc(t._d.display)} <b>${money(-t.cents, 0)}</b>`).join(', ')}.`]);
  const subs = A.recurring.filter(r => !r.ended && r.cls === 'living');
  if (subs.length) out.push(['🔁', `${plural(subs.length, 'regular payment')}${share ? '' : `, about ${money(subs.reduce((s, r) => s + r.perYear, 0) / 12, 0)}/month`}. See Recurring.`]);
  return out;
}

function seg(x, y, w, h, r, fill) {
  if (h <= 0) return '';
  r = Math.min(r, h);
  return `<path d="M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z" fill="${fill}"/>`;
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

// ---------------------------------------------------------------- charts
const qOf = iso => Math.floor((+iso.slice(5, 7) - 1) / 3) + 1;
const fyOf = iso => (+iso.slice(5, 7) >= 7 ? +iso.slice(0, 4) + 1 : +iso.slice(0, 4));
const fyLabel = y => `FY ${String(y - 1).slice(2)}/${String(y).slice(2)}`;
function bucketKey(iso, gran) {
  if (gran === 'month') return iso.slice(0, 7);
  if (gran === 'quarter') return `${iso.slice(0, 4)}-Q${qOf(iso)}`;
  if (gran === 'year') return 'FY' + fyOf(iso);
  const n = dayNum(iso); const dow = (new Date(n * 86400000).getUTCDay() + 6) % 7; return isoFromDay(n - dow);
}
function bucketLabel(k, gran, i) {
  if (gran === 'month') return MON[+k.slice(5) - 1] + (k.slice(5) === '01' || i === 0 ? ' ' + k.slice(2, 4) : '');
  if (gran === 'quarter') return `Q${k.slice(6)} ${k.slice(2, 4)}`;
  if (gran === 'year') return fyLabel(+k.slice(2));
  return fd(k);
}
function buckets(spend, from, to, gran) {
  const map = new Map(), list = [];
  for (let d = dayNum(from); d <= dayNum(to); d++) {
    const k = bucketKey(isoFromDay(d), gran);
    if (!map.has(k)) { const b = { k, home: 0, trip: 0, days: 0 }; map.set(k, b); list.push(b); }
    map.get(k).days++;
  }
  for (const t of spend) {
    const b = map.get(bucketKey(t.pdate >= from && t.pdate <= to ? t.pdate : t.date, gran));
    if (b) b[t._trip ? 'trip' : 'home'] += spendOf(t);
  }
  for (const b of list) { b.home = Math.max(0, b.home); b.trip = Math.max(0, b.trip); }
  return list;
}
function drawBars(list, gran, { avg = null, target = null, color = 'var(--home)', trip = true } = {}) {
  trip = trip && list.some(b => b.trip > 0);
  const lines = (S.settings.chart || 'lines') === 'lines';
  const sumAll = list.reduce((s, b) => s + b.home + b.trip, 0);
  const W = 520, H = 230, L = share ? 8 : 48, R = 8, T = 12, B = 26;
  const mx = Math.max(1, ...list.map(b => b.home + b.trip), avg || 0, target || 0);
  const step = niceStep(mx / 100 / 4) * 100;
  const top = Math.ceil(mx / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top);
  const bw = (W - L - R) / Math.max(1, list.length);
  const w = Math.max(2, Math.min(30, bw * 0.68));
  let s = '';
  for (let v = 0; v <= top + 1; v += step) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'grid' : 'axis'})" ${v ? 'stroke-dasharray="3 4"' : ''}/>`;
    if (!share) s += `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 100000 ? '$' + (v / 100000) + 'k' : '$' + v / 100}</text>`;
  }
  const every = Math.ceil(list.length / 7);
  list.forEach((b, i) => {
    const x = L + i * bw + (bw - w) / 2;
    const r = Math.min(6, w / 2);
    const tot = b.home + b.trip;
    if (!lines && b.home > 0) s += seg(x, y(b.home), w, y(0) - y(b.home), b.trip > 0 && trip ? 0 : r, color);
    if (!lines && b.trip > 0 && trip) s += seg(x, y(tot), w, y(b.home) - y(tot) - (b.home > 0 ? 2 : 0), r, 'var(--trip)');
    const lbl = bucketLabel(b.k, gran, i);
    if (i % every === 0) s += `<text x="${x + w / 2}" y="${H - 7}" text-anchor="middle">${lbl}</text>`;
    const val = v => (share ? pct(v, sumAll) + ' of period' : money(v, 0));
    const tip = `${gran === 'week' ? 'Week of ' + fd(b.k) : lbl}: <b>${val(tot)}</b>${b.trip && trip ? `<br>On trips ${val(b.trip)}` : ''}`;
    s += `<rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  if (lines && list.length) {
    const cx = i => L + i * bw + bw / 2;
    const path = f => list.map((b, i) => `${i ? 'L' : 'M'}${cx(i).toFixed(1)},${y(f(b)).toFixed(1)}`).join(' ');
    const tot = b => b.home + b.trip;
    s += `<path d="${path(tot)} L${cx(list.length - 1).toFixed(1)},${y(0)} L${cx(0).toFixed(1)},${y(0)} Z" fill="${color}" opacity=".12"/>`;
    s += `<path d="${path(tot)}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (trip) s += `<path d="${path(b => b.trip)}" fill="none" stroke="var(--trip)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const dot = list.length <= 40;
    list.forEach((b, i) => {
      if (dot || list.length === 1) s += `<circle cx="${cx(i).toFixed(1)}" cy="${y(tot(b)).toFixed(1)}" r="3" fill="${color}"/>`;
      if (trip && b.trip > 0 && dot) s += `<circle cx="${cx(i).toFixed(1)}" cy="${y(b.trip).toFixed(1)}" r="2.5" fill="var(--trip)"/>`;
    });
  }
  const line = (v, col, lbl) => (v ? `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-width="2" stroke-dasharray="6 5"/>${share ? '' : `<text x="${W - R}" y="${y(v) - 6}" text-anchor="end" style="fill:${col};font-weight:600">${lbl} ${money(v, 0)}</text>`}` : '');
  s += line(avg, 'var(--ink2)', 'avg');
  s += line(target, 'var(--good)', 'budget');
  const legend = `<div class="legend"><span style="--c:${color}"><i></i>${lines ? (trip ? 'All spending' : 'Spending') : (trip ? 'At home' : 'Spending')}</span>${trip ? `<span style="--c:var(--trip)"><i></i>${lines ? 'On trips' : 'On a trip'}</span>` : ''}</div>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending chart">${s}</svg>${legend}`;
}
function barChart(spend, from, to, monthly) {
  return drawBars(buckets(spend, from, to, monthly ? 'month' : 'week'), monthly ? 'month' : 'week');
}

// ---------------------------------------------------------------- category & group pages
function openCat(kind, id) { CP.kind = kind; CP.id = id; go('cat'); }
function vCat() {
  if (!CFG) return setupCard();
  const isG = CP.kind === 'group';
  const name = isG ? CP.id : catName(CP.id);
  const group = isG ? CP.id : cat(CP.id)?.group;
  const match = t => (isG ? t._group === CP.id : t._cat === CP.id);
  const [from, to] = rangeBounds();
  const all = S.txns.filter(t => match(t) && inAcct(t, F.acct) && (F.trips === 'incl' || (F.trips === 'excl' ? !t._trip : !!t._trip)));
  const inP = all.filter(t => t.date >= from && t.date <= to);
  const reg = inP.filter(t => !t._oneoff);
  const total = inP.reduce((s, t) => s + spendOf(t), 0);
  const regTotal = reg.reduce((s, t) => s + spendOf(t), 0);
  const days = dayNum(to) - dayNum(from) + 1, months = Math.max(1, days / 30.44);
  const livingAll = S.txns.filter(t => t._class === 'living' && inScope(t, from, to)).reduce((s, t) => s + spendOf(t), 0);
  const prev = prevPeriod(from, to);
  const prevTotal = prev ? all.filter(t => !t._oneoff && t.date >= prev[0] && t.date <= prev[1]).reduce((s, t) => s + spendOf(t), 0) : null;
  const change = prevTotal ? (regTotal - prevTotal) / prevTotal : null;
  const gran = CP.gran === 'auto' ? (days > 200 ? 'month' : 'week') : CP.gran;
  const bl = buckets(reg, from, to, gran);
  const avg = bl.length ? bl.reduce((s, b) => s + b.home + b.trip, 0) / bl.length : 0;
  const tripPart = reg.filter(t => t._trip).reduce((s, t) => s + spendOf(t), 0);
  // categories within a group
  let subs = '';
  if (isG) {
    const byC = new Map();
    for (const t of inP) byC.set(t._cat, (byC.get(t._cat) || 0) + spendOf(t));
    const list = [...byC.entries()].filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
    const mx = Math.max(1, ...list.map(([, v]) => v));
    subs = `<div class="card"><h2>Categories</h2><div class="sub">Tap one for its own trend and totals</div>
      ${list.map(([id, v]) => `<div class="catrow" data-open="cat" data-id="${esc(id)}" style="--c:var(${gColor(group)})"><span class="gi">${gIcon(group)}</span><span class="nm">${esc(catName(id))}</span>
        <div class="track"><div class="bar" style="width:${(Math.max(0, v) / mx * 100).toFixed(1)}%"></div></div><span class="amt">${share ? pct(v, total) : `${money(v, 0)}<span class="pct">${pct(v, total)}</span>`}</span>${icon('chev')}</div>`).join('') || '<p class="muted">No spending in this period.</p>'}</div>`;
  }
  // Year × quarter table: calendar years, Q1 = Jan–Mar (all dates, same account/trip filters, without one-offs)
  const allReg = all.filter(t => !t._oneoff);
  const yQ = new Map();
  for (const t of allReg) {
    const y = t.date.slice(0, 4);
    if (!yQ.has(y)) yQ.set(y, [0, 0, 0, 0]);
    yQ.get(y)[qOf(t.date) - 1] += spendOf(t);
  }
  const cell = v => (share ? '' : v ? money(v, 0) : '–');
  const yRows = [...yQ.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  // payees
  const byM = new Map();
  for (const t of reg) { const k = t._d.mkey; if (!byM.has(k)) byM.set(k, { name: t._d.display, total: 0, n: 0 }); const m = byM.get(k); m.total += spendOf(t); m.n++; }
  const topM = [...byM.values()].sort((a, b) => b.total - a.total).slice(0, 8);
  const recent = [...inP].sort((a, b) => (a.pdate < b.pdate ? 1 : -1)).slice(0, 25);
  return `<div class="pagehead" style="--c:var(${gColor(group)})"><button class="back" data-act="cat-back" aria-label="Back">${icon('back')}</button><span class="gi">${gIcon(group)}</span>
      <div><div class="crumb">${isG ? 'Group' : `<button class="linkbtn" data-open="group" data-id="${esc(group)}">${esc(group)}</button>`}</div><h1>${esc(name)}</h1></div></div>
    ${!isG && hasFlex(CP.id) ? `<div class="countsas">Counts as <b>${FLEXWORD[flexState(CP.id)]}</b> · <button class="linkbtn" data-act="flex" data-id="${esc(CP.id)}">change</button>${S.budget?.saved && isFlexible(CP.id) ? `<br>${bcHidden().has(CP.id) ? `Hidden from Budget check · <button class="linkbtn" data-act="bc-show" data-id="${esc(CP.id)}">show</button>` : `Shown in Budget check · <button class="linkbtn" data-act="bc-hide" data-id="${esc(CP.id)}">hide</button>`}` : ''}</div>` : ''}
    ${!isG && FEAT('trips') && canInPerson(CP.id) ? `<div class="countsas">In person: <b>${inPerson(CP.id) ? 'yes' : 'no'}</b> · <button class="linkbtn" data-act="inperson" data-id="${esc(CP.id)}">change</button><br><span class="small">${inPerson(CP.id) ? 'Spending here near home ends a trip.' : 'Spending here never ends a trip.'}</span></div>` : ''}
    ${periodChips()}
    <div class="grid g4">
      <div class="card tile" style="--c:var(${gColor(group)})"><div class="lbl"><span class="dot"></span>Total</div><div class="val">${share ? pct(total, livingAll) : money(total, 0)}</div><div class="delta">${share ? 'of all spending' : `${pct(total, livingAll)} of all spending`}</div></div>
      <div class="card tile"><div class="lbl">Per month</div><div class="val">${money(regTotal / months, 0)}</div><div class="delta">${change != null && !share ? `<span class="${change > 0 ? 'up' : 'down'}">${change > 0 ? '▲' : '▼'} ${Math.abs(Math.round(change * 100))}%</span> vs previous` : 'without one-offs'}</div></div>
      <div class="card tile"><div class="lbl">Transactions</div><div class="val">${reg.length.toLocaleString('en-AU')}</div><div class="delta">${reg.length && !share ? `avg ${money(regTotal / reg.length)} each` : ''}</div></div>
      <div class="card tile trip-only" style="--c:var(--trip)"><div class="lbl"><span class="dot"></span>On trips</div><div class="val">${share ? pct(tripPart, regTotal) : money(tripPart, 0)}</div><div class="delta">${pct(tripPart, regTotal)} of this</div></div>
    </div>
    <div class="card"><div class="hrow"><div><h2>Trend</h2><div class="sub">${total !== regTotal ? 'Without one-offs · ' : ''}dashed line = average per ${gran === 'year' ? 'year' : gran}</div></div>
      <div class="seg">${[['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter'], ['year', 'FY']].map(([v, l]) => `<button class="${gran === v ? 'on' : ''}" data-act="cp-gran" data-v="${v}">${l}</button>`).join('')}</div></div>
      ${drawBars(bl, gran, { avg, color: `var(${gColor(group)})` })}</div>
    ${subs}
    <div class="grid g2">
      <div class="card"><h2>By year and quarter</h2><div class="sub">All your data · Q1 = Jan–Mar · without one-offs</div>
        <table><thead><tr><th></th><th class="n">Q1</th><th class="n">Q2</th><th class="n">Q3</th><th class="n">Q4</th><th class="n">Total</th></tr></thead><tbody>
        ${yRows.map(([y, q]) => `<tr><td><b>${y}</b></td>${q.map(v => `<td class="n">${cell(v)}</td>`).join('')}<td class="n"><b>${share ? '' : money(q.reduce((a, b) => a + b, 0), 0)}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h2>Top payees</h2><div class="sub">In this period</div>
        <table><tbody>${topM.map(m => `<tr class="click" data-search="${esc(m.name)}"><td>${esc(m.name)}<div class="muted small">${plural(m.n, 'transaction')}</div></td><td class="n">${share ? pct(m.total, regTotal) : money(m.total, 0)}</td></tr>`).join('') || '<tr><td class="muted">None.</td></tr>'}</tbody></table></div>
    </div>
    <div class="card"><div class="hrow"><div><h2>Transactions</h2><div class="sub">Latest in this period</div></div><button class="iconbtn" data-act="cat-alltx">See all</button></div>
      <table class="txlist"><tbody>${recent.map(txRow).join('')}</tbody></table></div>`;
}
const txRow = t => `<tr class="click${SEL.on && SEL.ids.has(t.id) ? ' sel' : ''}" data-tx="${esc(t.id)}"><td>${SEL.on ? `<span class="tick" aria-hidden="true">${icon('check')}</span>` : ''}${fd(t.pdate)}<div class="small">${t.pdate.slice(0, 4)}</div></td>
  <td>${esc(t._d.display)}${t._trip ? `<span class="tag trip">${esc(tripName(t._trip))}</span>` : ''}${t._owner ? `<span class="tag">${OWNER[t._owner]}</span>` : ''}${t._oneoff ? '<span class="tag">one-off</span>' : ''}${t._recurring ? `<span class="tag">${t._recurring.toLowerCase()}</span>` : ''}${t._src === 'rule-cond' || t._flag === 'guess' ? '<span class="tag warn">check</span>' : ''}<div style="margin-top:4px">${chip(t._cat)}</div>${t.note ? `<div class="txnote"><b>Note:</b> <i>${esc(t.note)}</i></div>` : ''}</td>
  <td class="n${t.cents > 0 ? ' in' : ''}">${share ? '•••' : (t.cents > 0 ? '+' : '') + money(Math.abs(t.cents), 2)}</td></tr>`;

// ---------------------------------------------------------------- category picker (tiles)
function mostUsed(n = 9, biz = false) {
  const cnt = new Map();
  const since = A.last ? isoFromDay(dayNum(A.last) - 365) : '';
  if (BIZON()) for (const c of CFG.cats.values()) if (c.cls === 'living' && isBizCat(c.id) === biz) cnt.set(c.id, 0);
  for (const t of S.txns) if ((t._class0 ?? t._class) === 'living' && (!BIZON() || isBizCat(t._cat) === biz) && t.date >= since && t._cat !== UNCAT && t._cat !== TRIP_OTHER) cnt.set(t._cat, (cnt.get(t._cat) || 0) + 1);
  for (const [id, k] of Object.entries(S.settings.picks || {})) if (CFG.cats.has(id)) cnt.set(id, (cnt.get(id) || 0) + k * 3);
  return [...cnt.entries()].filter(([id]) => CFG.cats.has(id) && (!BIZON() || isBizCat(id) === biz)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id);
}
const ctile = (id, cls = '') => {
  const c = cat(id); if (!c) return '';
  const col = c.cls === 'living' ? catColor(id) : '--other';
  return `<button class="ctile ${cls}" data-pickv="${esc(id)}" style="--c:var(${col})">${gIcon(c.group)}<span>${esc(c.name)}</span><span class="g">${esc(c.group)}</span></button>`;
};
let PK = null;
function pickCategory({ title = 'Choose a category', current = '', suggest = [], extra = [], noNew = false, all = false } = {}) {
  return new Promise(res => {
    PK = { res, title, current, suggest: suggest.filter(id => CFG.cats.has(id)), extra, noNew, all, q: '' };
    drawPicker();
    $('#picker').classList.remove('hidden');
  });
}
function drawPicker(keep) {
  const { title, current, suggest, extra, noNew, all, q } = PK;
  const used = mostUsed(9).filter(id => !suggest.includes(id));
  const order = { living: 0, income: 1, capital: 2, transfer: 3 };
  const byG = new Map();
  for (const c of [...CFG.cats.values()].sort((a, b) => (order[a.cls] ?? 9) - (order[b.cls] ?? 9))) { if (!byG.has(c.group)) byG.set(c.group, []); byG.get(c.group).push(c); }
  const ql = q.trim().toLowerCase();
  const found = ql ? [...CFG.cats.values()].filter(c => (c.name + ' ' + c.group).toLowerCase().includes(ql)) : [];
  const html = `<div class="grab"></div><button class="x" data-act="pick-cancel" aria-label="Close">${icon('close')}</button>
    <h3>${esc(title)}</h3>
    <div class="searchbox">${icon('search')}<input type="search" id="pk-q" placeholder="Search categories" value="${esc(q)}" autocomplete="off"></div>
    ${ql ? `<div class="ctiles">${found.map(c => ctile(c.id, c.id === current ? 'on' : '')).join('')}${noNew ? '' : `<button class="ctile more" data-act="pick-new">${icon('plus')}<span>New category “${esc(q.trim())}”</span></button>`}</div>${found.length || !noNew ? '' : '<p class="muted small">No category matches.</p>'}` : `
    <div class="catacts"><button class="catact" data-act="${all ? 'pick-fewer' : 'pick-all'}">${icon('more')}<span>${all ? 'Fewer categories' : 'All categories'}</span></button>${noNew ? '' : `<button class="catact" data-act="pick-new">${icon('plus')}<span>New category</span></button>`}</div>
    ${extra.length ? `<div class="ctiles">${extra.map(([v, l, ic]) => `<button class="ctile${v === current ? ' on' : ''}" data-pickv="${esc(v)}" style="--c:var(--accent)">${icon(ic || 'other')}<span>${esc(l)}</span></button>`).join('')}</div>` : ''}
    ${suggest.length ? `<h4>Suggested</h4><div class="ctiles">${suggest.map(id => ctile(id, (id === current ? 'on ' : '') + 'sug')).join('')}</div>` : ''}
    <h4>Most used</h4><div class="ctiles">${used.map(id => ctile(id, id === current ? 'on' : '')).join('')}</div>
    ${all ? [...byG.entries()].map(([g, list]) => `<h4 class="gh">${esc(g)}${list[0].cls !== 'living' ? ` · ${esc(list[0].cls)}, not spending` : ''}</h4><div class="ctiles">${list.map(c => ctile(c.id, c.id === current ? 'on' : '')).join('')}</div>`).join('') : ''}`}`;
  if (keep) return patchAround($('#picker-card'), html, '#pk-q');
  $('#picker-card').innerHTML = html;
  const inp = $('#pk-q');
  inp.oninput = () => { PK.q = inp.value; drawPicker(true); };
}
function closePicker(v) {
  $('#picker').classList.add('hidden');
  const p = PK; PK = null;
  if (p) {
    if (v && CFG.cats.has(v)) { S.settings.picks ||= {}; S.settings.picks[v] = (S.settings.picks[v] || 0) + 1; }
    p.res(v || null);
  }
}

// ---------------------------------------------------------------- budget
const TRIPS_LINE = '__trips';
// Essential or discretionary: kept in the Essentials and Discretionary rollups.
// 'e' essential, 'd' discretionary, 'u' in neither (counts as discretionary).
const ESS = 'rollup.essentials', DIS = 'rollup.discretionary';
function flexState(id) {
  if (id === TRIPS_LINE) return 'd';
  const t = { _cat: id, _class: 'living', _trip: null };
  const has = r => CFG.rollups.some(x => x.id === r);
  if (!has(ESS) && !has(DIS)) return /dining|alcohol|leisure|gift|renovat|mods|gear|gym|apps|rideshare|entertain|hobb|shopping/.test(id) ? 'd' : 'e';
  if (has(DIS) && inRollup(CFG, DIS, t)) return 'd';
  if (has(ESS) && inRollup(CFG, ESS, t)) return 'e';
  return 'u';
}
const isFlexible = id => flexState(id) !== 'e';
// Only household spending categories have a tag (not business, income or transfers).
const hasFlex = id => id !== TRIPS_LINE && cat(id)?.cls === 'living' && !isBizCat(id);
const FLEXWORD = { e: 'essential', d: 'discretionary', u: 'discretionary · not set' };
const flexTag = (id, act = true) => {
  const st = flexState(id);
  return act ? `<button class="kind ${st === 'e' ? 'ess' : 'dis'}${st === 'u' ? ' unset' : ''}" data-act="flex" data-id="${esc(id)}" aria-label="${esc(catName(id))} counts as ${FLEXWORD[st]}. Tap to change.">${FLEXWORD[st]}</button>`
    : `<span class="kind ${st === 'e' ? 'ess' : 'dis'}">${FLEXWORD[st]}</span>`;
};
/** Make categories essential (flex false) or discretionary (flex true), by editing the two rollups. */
function setFlex(ids, flex) {
  const R = (S.config.rollups ||= []);
  const get = (rid, name) => R.find(x => x.id === rid) || (R.push({ id: rid, name, includes: [] }), R[R.length - 1]);
  const on = flex ? get(DIS, 'Discretionary') : get(ESS, 'Essentials');
  const off = flex ? get(ESS, 'Essentials') : get(DIS, 'Discretionary');
  const tmp = { rollups: R };
  for (const id of ids) {
    const t = { _cat: id, _class: 'living', _trip: null };
    off.includes = (off.includes || []).filter(p => p !== id);
    if (on.excludes) on.excludes = on.excludes.filter(p => p !== id);
    if (inRollup(tmp, off.id, t)) (off.excludes ||= []).push(id); // still caught by a wildcard such as vehicle.*
    if (!inRollup(tmp, on.id, t)) on.includes.push(id);
  }
  for (const r of [on, off]) if (r.excludes && !r.excludes.length) delete r.excludes;
}
function budgetBase() {
  const last = A.last;
  const [y, m] = last.split('-').map(Number);
  let yy = y, mm = m - 11; while (mm < 1) { mm += 12; yy--; }
  let from = `${yy}-${String(mm).padStart(2, '0')}-01`;
  if (A.first > from) from = A.first;
  const months = Math.max(1, (dayNum(last) - dayNum(from) + 1) / 30.44);
  const base = new Map();
  for (const t of S.txns) {
    if (t._class !== 'living' || t._oneoff || t.date < from || t.date > last) continue;
    const k = t._trip ? TRIPS_LINE : t._cat;
    base.set(k, (base.get(k) || 0) + spendOf(t));
  }
  for (const [k, v] of base) base.set(k, Math.max(0, Math.round(v / months / 100) * 100));
  return { base, from, to: last, months };
}
function budgetPlan(target) {
  const { base } = budgetBase();
  const set = S.budget?.set || {};
  const lines = [...base.keys()].filter(k => base.get(k) > 0 || set[k] != null).map(id => ({ id, base: base.get(id) || 0, flex: isFlexible(id), set: set[id] }));
  const total = lines.reduce((s, l) => s + l.base, 0);
  const fixed = lines.reduce((s, l) => s + (l.set != null ? l.set : l.flex ? 0 : l.base), 0);
  const flexBase = lines.reduce((s, l) => s + (l.set == null && l.flex ? l.base : 0), 0);
  const t = target ?? S.budget?.target ?? total;
  const k = flexBase ? Math.max(0, (t - fixed) / flexBase) : 0;
  for (const l of lines) l.amt = l.set != null ? l.set : l.flex ? Math.round(l.base * k / 100) * 100 : l.base;
  const sum = lines.reduce((s, l) => s + l.amt, 0);
  return { lines, total, fixed, flexBase, target: t, sum, k };
}
const lineName = id => (id === TRIPS_LINE ? 'Trips (all spending on trips)' : catName(id));
const lineGroup = id => (id === TRIPS_LINE ? 'Trips' : cat(id)?.group || 'Other');
let budgetTarget = null; // slider position while you move it (not saved yet)
let budgetMonth = null;
function vBudget() {
  if (!CFG || !S.txns.length) return setupCard();
  const P = budgetPlan(budgetTarget);
  const { months } = budgetBase();
  const min = Math.floor(P.fixed / 5000) * 5000, max = Math.ceil(P.total * 1.25 / 5000) * 5000;
  const saved = S.budget?.saved;
  const unsaved = budgetTarget != null && budgetTarget !== S.budget?.target;
  return `${saved ? budgetTracking(P) : `<div class="note"><span>Move the slider to set a monthly spending target, adjust any category, then save. Saving turns on month-by-month tracking.</span></div>`}
  <div class="card slider-card">
    <div class="hrow"><div><h2>Monthly spending target</h2><div class="sub">Based on your average over the last ${months < 1.5 ? 'month' : Math.round(months) + ' months'}, without one-offs${months < 6 ? ' · more statements give a better average' : ''}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${unsaved || !saved ? '<button class="primary sm" data-act="bud-save">Save budget</button>' : '<span class="tag">Saved ✓</span>'}<button class="iconbtn" data-act="bud-reset">Reset</button></div></div>
    <div id="bud-head">${budHead(P)}</div>
    <input type="range" id="bud-slider" min="${min}" max="${max}" step="5000" value="${Math.min(max, Math.max(min, P.target))}" aria-label="Monthly target">
    <div class="scale"><span>${share ? 'Minimum' : `Essentials & fixed ${money(P.fixed, 0)}`}</span><span>${share ? 'More' : money(max, 0)}</span></div>
  </div>
  <div class="card"><h2>Budget by category</h2><div class="sub">Essentials stay at your average; discretionary categories shrink as you lower the target. Tap an amount to set your own (it then stays fixed).</div>
    <div id="bud-lines">${budLines(P)}</div>
  </div>
  ${budgetIdeas()}`;
}
function budHead(P) {
  const diff = P.total - P.sum;
  return `<div class="target">${share ? pct(P.sum, P.total) + ' of average' : money(P.sum, 0)}<span class="vs"> / month</span></div>
    <div class="vs">${share ? '' : diff > 0 ? `<b class="down">${money(diff, 0)}/month less</b> than your average of ${money(P.total, 0)} · <b class="down">${money(diff * 12, 0)} a year</b>` : diff < 0 ? `${money(-diff, 0)}/month more than your average of ${money(P.total, 0)}` : 'Same as your average'}</div>
    ${P.k === 0 && P.flexBase ? '<div class="note" style="margin:10px 0 0">All discretionary spending is at zero. To go lower, tap an essential category and set a lower amount.</div>' : ''}`;
}
function budLines(P) {
  const byG = new Map();
  for (const l of P.lines) { const g = lineGroup(l.id); if (!byG.has(g)) byG.set(g, []); byG.get(g).push(l); }
  const groups = [...byG.entries()].map(([g, ls]) => ({ g, ls: ls.sort((a, b) => b.base - a.base), amt: ls.reduce((s, l) => s + l.amt, 0), base: ls.reduce((s, l) => s + l.base, 0) })).sort((a, b) => b.base - a.base);
  return `${groups.map(({ g, ls, amt, base }) => `<div class="brow" style="--c:var(${g === 'Trips' ? '--trip' : gColor(g)})"><span class="gi">${g === 'Trips' ? icon('trips') : gIcon(g)}</span><span class="nm">${esc(g)}<small>avg ${money(base, 0)}</small></span><span class="was">${share ? pct(amt, P.sum) : ''}</span><b class="num">${share ? '' : money(amt, 0)}</b></div>
      ${ls.map(l => `<div class="brow sub"><span class="nm">${esc(lineName(l.id))}${l.id === TRIPS_LINE ? flexTag(l.id, false) : flexTag(l.id)}</span><span class="was">${share ? '' : `avg ${money(l.base, 0)}`}</span>
        <button class="amtbtn${l.set != null ? ' lock' : ''}" data-act="bud-line" data-id="${esc(l.id)}">${share ? pct(l.amt, P.sum) : money(l.amt, 0)}</button></div>`).join('')}`).join('')}`;
}
function budgetIdeas() {
  const { base, from } = budgetBase();
  const out = [];
  const subs = A.recurring.filter(r => !r.ended && r.cls === 'living' && isFlexible(r.cat)).sort((a, b) => b.perYear - a.perYear).slice(0, 5);
  if (subs.length) out.push(['recurring', '--s1', `<b>Subscriptions and memberships</b>: ${subs.map(r => `${esc(r.display)} ${share ? '' : `${money(r.perYear, 0)}/yr`}`).join(', ')}. Cancelling one you rarely use is the easiest saving.`]);
  const din = base.get('food.dining');
  if (din) {
    const byM = new Map();
    for (const t of S.txns) if (t._cat === 'food.dining' && !t._trip && t.date >= from) byM.set(t._d.display, (byM.get(t._d.display) || 0) + spendOf(t));
    const top = [...byM.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    out.push(['food', '--s2', `<b>Dining out at home</b> averages ${money(din, 0)}/month. Cutting it by a third saves <b class="save">${money(din / 3 * 12, 0)} a year</b>. Most spent: ${top.map(([n, v]) => `${esc(n)}${share ? '' : ` ${money(v, 0)}`}`).join(', ')}.`]);
  }
  const trips = base.get(TRIPS_LINE);
  if (trips) out.push(['trips', '--trip', `<b>Trips</b> average ${money(trips, 0)}/month (${money(trips * 12, 0)} a year). One fewer trip, or shorter trips, is usually the biggest single lever.`]);
  // growing categories: last 3 months vs the 9 before
  const last = A.last, m3 = isoFromDay(dayNum(last) - 91), m12 = isoFromDay(dayNum(last) - 365);
  const recent = new Map(), before = new Map();
  for (const t of S.txns) if (t._class === 'living' && !t._oneoff && !t._trip && t.date > m12) (t.date > m3 ? recent : before).set(t._cat, ((t.date > m3 ? recent : before).get(t._cat) || 0) + spendOf(t));
  const grow = [...recent.entries()].map(([id, v]) => [id, v / 3, (before.get(id) || 0) / 9]).filter(([, r, b]) => r - b > 5000 && r > b * 1.25).sort((a, b) => (b[1] - b[2]) - (a[1] - a[2])).slice(0, 3);
  if (grow.length) out.push(['overview', '--s7', `<b>Going up lately</b> (last 3 months vs the 9 before): ${grow.map(([id, r, b]) => `${esc(catName(id))} ${share ? '' : `${money(b, 0)} → ${money(r, 0)}/month`}`).join(', ')}.`]);
  const flexTop = [...base.entries()].filter(([id]) => id !== TRIPS_LINE && isFlexible(id) && id !== 'food.dining').sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (flexTop.length) out.push(['bulb', '--s4', `<b>Biggest other discretionary categories</b>: ${flexTop.map(([id, v]) => `${esc(catName(id))} ${share ? '' : `${money(v, 0)}/month`}`).join(', ')}.`]);
  if (!out.length) return '';
  return `<div class="card"><h2>${icon('bulb')} Ideas</h2><div class="sub">From your own spending</div>${out.map(([ic, c, h]) => `<div class="idea" style="--c:var(${c})"><span class="ii">${icon(ic)}</span><div>${h}</div></div>`).join('')}</div>`;
}
// ---------------------------------------------------------------- month tracking
let BT = { kind: '', id: '' }; // what the tracking chart shows: '' = all, 'group', 'cat'
const lineOf = t => (t._trip ? TRIPS_LINE : t._cat);
const sumArr = (a, b) => a.map((v, i) => v + (b[i] || 0));
/** Day-by-day budget and actual for every budget line in one month. Amounts in cents. */
function monthTrack(P, mo) {
  const [y, m] = mo.split('-').map(Number);
  const dim = new Date(y, m, 0).getDate();
  const mStart = `${mo}-01`, mEnd = `${mo}-${String(dim).padStart(2, '0')}`;
  const asOf = A.last < mStart ? 0 : A.last >= mEnd ? dim : +A.last.slice(8);
  const lastN = dayNum(A.last), startN = dayNum(mStart), endN = dayNum(mEnd);
  const recs = A.recurring.filter(r => !r.ended && r.cls === 'living');
  const L = new Map();
  const get = id => {
    if (!L.has(id)) L.set(id, { id, B: 0, base: 0, ra: 0, bills: [], day: new Array(dim + 1).fill(0), billPaid: 0 });
    return L.get(id);
  };
  for (const l of P.lines) { const x = get(l.id); x.B = l.amt; x.base = l.base; }
  for (const r of recs) get(r.cat).ra += r.perYear / 12;
  // Actual spending, by day
  const tx = new Map();
  for (const t of S.txns) {
    if (t._class !== 'living' || t._oneoff || t.date < mStart || t.date > mEnd) continue;
    const x = get(lineOf(t));
    const d = +t.date.slice(8), v = spendOf(t);
    x.day[d] += v;
    if (!tx.has(x.id)) tx.set(x.id, []);
    tx.get(x.id).push(t);
    if (t._rid && v > 0) { const r = recs.find(q => q.id === t._rid); if (r) { x.bills.push({ d, amt: v, name: r.display, st: 'paid', date: t.date }); x.billPaid += v; } }
  }
  // Bills still to come (or late), from each regular payment's rhythm
  for (const r of recs) {
    const x = get(r.cat);
    const tol = r.days <= 14 ? 2 : 5;
    for (let n = dayNum(r.last) + Math.round(r.days); n <= endN; n += Math.round(r.days)) {
      if (n < startN) continue;
      const late = n + tol < lastN;
      if (n <= lastN && !late) continue; // could still be on its way; counted when it shows
      x.bills.push({ d: n - startN + 1, amt: r.avg, name: r.display, st: late ? 'late' : 'due', date: isoFromDay(n) });
    }
  }
  for (const x of L.values()) {
    const s = x.ra > 0 ? Math.min(1, x.B / x.ra) : 1;
    const flex = Math.max(0, x.B - x.ra);
    x.flex = flex;
    x.bud = new Array(dim + 1).fill(0);
    x.billDay = new Array(dim + 1).fill(0);
    for (const b of x.bills) x.billDay[Math.max(1, Math.min(dim, b.d))] += b.amt * s;
    for (let d = 1; d <= dim; d++) x.bud[d] = x.bud[d - 1] + x.billDay[d] + flex / dim;
    x.act = new Array(dim + 1).fill(0);
    for (let d = 1; d <= dim; d++) x.act[d] = x.act[d - 1] + x.day[d];
    x.month = x.bud[dim];
    x.spent = x.act[asOf];
    x.expect = x.bud[asOf];
    x.unpaid = x.bills.filter(b => b.st !== 'paid').reduce((a, b) => a + b.amt, 0);
    // Forecast: what's spent, bills still due, and the flexible part at a blend of this month's pace and the usual pace
    const histDaily = Math.max(0, x.base - x.ra) / 30.44;
    const curDaily = asOf ? Math.max(0, x.spent - x.billPaid) / asOf : histDaily;
    const w = Math.min(1, asOf / 10);
    x.rate = w * curDaily + (1 - w) * histDaily;
    x.fc = x.spent + x.unpaid + x.rate * (dim - asOf);
    x.tx = (tx.get(x.id) || []).sort((a, b) => (a.date < b.date ? 1 : -1));
  }
  return { mo, dim, asOf, lines: L, prevMo: m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` };
}
/** Combine budget lines (a group, one category, or everything). */
function trackSel(T, ids) {
  const z = () => new Array(T.dim + 1).fill(0);
  const o = { bud: z(), act: z(), billDay: z(), month: 0, spent: 0, expect: 0, unpaid: 0, fc: 0, flex: 0, bills: [], tx: [] };
  for (const id of ids) {
    const x = T.lines.get(id); if (!x) continue;
    o.bud = sumArr(o.bud, x.bud); o.act = sumArr(o.act, x.act); o.billDay = sumArr(o.billDay, x.billDay);
    for (const k of ['month', 'spent', 'expect', 'unpaid', 'fc', 'flex']) o[k] += x[k];
    o.bills.push(...x.bills); o.tx.push(...x.tx);
  }
  o.bills.sort((a, b) => a.d - b.d);
  o.tx.sort((a, b) => (a.date < b.date ? 1 : -1));
  // Last month, same day numbers
  const [py, pm] = T.prevMo.split('-').map(Number);
  const pdim = new Date(py, pm, 0).getDate();
  if (`${T.prevMo}-01` >= A.first) {
    const day = new Array(T.dim + 1).fill(0), set = new Set(ids);
    for (const t of S.txns) if (t._class === 'living' && !t._oneoff && t.date.startsWith(T.prevMo) && set.has(lineOf(t))) day[Math.min(T.dim, +t.date.slice(8))] += spendOf(t);
    o.prev = day.map((_, i) => 0); for (let d = 1; d <= T.dim; d++) o.prev[d] = o.prev[d - 1] + day[d];
    o.pdim = pdim;
  }
  return o;
}
/** Traffic light: judged on pace (spent so far vs budget so far). */
function light(o, T) {
  if (!T.asOf) return 'none';
  const over = o.spent - o.expect;
  if (o.month > 0 && o.spent > o.month + 500) return 'red';
  if (over <= 500) return 'green';
  return over <= Math.max(o.expect * 0.15, 5000) ? 'amber' : 'red';
}
const LIGHT = { green: 'On track', amber: 'A little over', red: 'Over', none: 'No data yet' };
function trackChart(o, T) {
  const narrow = window.innerWidth < 600;
  const W = narrow ? 340 : 520, H = narrow ? 250 : 240, Lp = share ? 8 : narrow ? 40 : 48, R = 10, Tp = 14, B = 26, dim = T.dim;
  const mx = Math.max(1, o.bud[dim], o.act[T.asOf], o.fc || 0, o.prev ? o.prev[dim] : 0);
  const step = niceStep(mx / 100 / 4) * 100, top = Math.ceil(mx / step) * step;
  const x = d => Lp + (W - Lp - R) * d / dim, y = v => Tp + (H - Tp - B) * (1 - v / top);
  let s = '';
  for (let v = 0; v <= top + 1; v += step) {
    s += `<line x1="${Lp}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'grid' : 'axis'})" ${v ? 'stroke-dasharray="3 4"' : ''}/>`;
    if (!share) s += `<text x="${Lp - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 100000 ? '$' + (v / 100000) + 'k' : '$' + v / 100}</text>`;
  }
  if (T.asOf < dim) s += `<rect x="${x(T.asOf)}" y="${Tp}" width="${x(dim) - x(T.asOf)}" height="${H - Tp - B}" fill="var(--grid)" opacity=".45"/>`;
  [1, 8, 15, 22, dim].forEach(d => { s += `<text x="${x(d - 0.5)}" y="${H - 7}" text-anchor="middle">${d}</text>`; });
  // Budget: steps on bill days, straight in between
  let bp = `M${x(0)},${y(0)}`;
  for (let d = 1; d <= dim; d++) bp += ` L${x(d - 1)},${y(o.bud[d - 1] + o.billDay[d])} L${x(d)},${y(o.bud[d])}`;
  s += `<path d="${bp}" fill="none" stroke="var(--good)" stroke-width="2.2" stroke-linejoin="round"/>`;
  if (o.prev) { let pp = `M${x(0)},${y(0)}`; for (let d = 1; d <= dim; d++) pp += ` L${x(d)},${y(o.prev[d])}`; s += `<path d="${pp}" fill="none" stroke="var(--ink3)" stroke-width="1.5" opacity=".55"/>`; }
  if (T.asOf) {
    let ap = `M${x(0)},${y(0)}`;
    for (let d = 1; d <= T.asOf; d++) ap += ` L${x(d)},${y(o.act[d])}`;
    s += `<path d="${ap} L${x(T.asOf)},${y(0)} Z" fill="var(--accent)" opacity=".08"/><path d="${ap}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round"/>`;
    if (T.asOf < dim) s += `<line x1="${x(T.asOf)}" y1="${y(o.act[T.asOf])}" x2="${x(dim)}" y2="${y(o.fc)}" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 5" opacity=".7"/>`;
    s += `<circle cx="${x(T.asOf)}" cy="${y(o.act[T.asOf])}" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`;
    if (T.asOf < dim) s += `<line x1="${x(T.asOf)}" x2="${x(T.asOf)}" y1="${Tp}" y2="${H - B}" stroke="var(--ink2)" stroke-width="1" stroke-dasharray="2 3"/><text x="${x(T.asOf) + (T.asOf > dim * 0.7 ? -5 : 5)}" y="${Tp + 10}" text-anchor="${T.asOf > dim * 0.7 ? 'end' : 'start'}" style="font-weight:600">data to ${fd(A.last)}</text>`;
  }
  for (const b of o.bills) { const d = Math.max(1, Math.min(dim, b.d)); s += `<circle cx="${x(d - 1)}" cy="${y(o.bud[d - 1] + o.billDay[d])}" r="3" fill="${b.st === 'late' ? 'var(--bad)' : 'var(--good)'}"/>`; }
  const val = v => (share ? pct(v, o.month) + ' of budget' : money(v, 0));
  for (let d = 1; d <= dim; d++) {
    const tip = `${d} ${MON[+T.mo.slice(5) - 1]}: ${d <= T.asOf ? `spent <b>${val(o.act[d])}</b><br>` : ''}budget ${val(o.bud[d])}${o.prev ? `<br>last month ${val(o.prev[d])}` : ''}`;
    s += `<rect x="${x(d - 1)}" y="${Tp}" width="${x(1) - x(0)}" height="${H - Tp - B}" fill="transparent" data-tip="${esc(tip)}"/>`;
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending this month against budget">${s}</svg>
    <div class="legend"><span><i style="--c:var(--accent)"></i>Spent</span><span><i style="--c:var(--good)"></i>Budget (steps = regular bills)</span>${T.asOf && T.asOf < T.dim ? '<span><i class="dash" style="--c:var(--accent)"></i>Forecast</span>' : ''}${o.prev ? '<span><i style="--c:var(--ink3)"></i>Last month</span>' : ''}</div>`;
}
// Budget check: this month against the saved budget. A slim summary on Overview opens its own page.
let BQ = null, BC_HID = false;
const bcHidden = () => new Set(S.settings.bcHide || []);
function budData() {
  if (!S.budget?.saved || (BIZON() && BOOK === 'biz') || !A.last || !CFG) return null;
  const P = budgetPlan(S.budget.target);
  const mo = A.last.slice(0, 7);
  const T = monthTrack(P, mo);
  const allIds = [...T.lines.keys()].filter(id => { const x = T.lines.get(id); return x.B || x.spent; });
  const flexIds = allIds.filter(id => isFlexible(id));
  // Order: the categories you usually use most often in a month, then by budget.
  const { from, to } = budgetBase();
  const n = new Map();
  for (const t of S.txns) if (t._class === 'living' && !t._oneoff && t.date >= from && t.date <= to) { const k = lineOf(t); n.set(k, (n.get(k) || 0) + 1); }
  flexIds.sort((a, b) => (n.get(b) || 0) - (n.get(a) || 0) || T.lines.get(b).B - T.lines.get(a).B);
  BQ = { mo, all: allIds, flex: flexIds };
  const current = T.asOf < T.dim;
  const fig = ids => {
    const o = trackSel(T, ids);
    const used = o.month ? o.spent / o.month : o.spent ? Infinity : 0;
    const pace = o.expect - o.spent; // more than 0: under pace
    const left = o.month - o.spent;
    const st = used > 1 ? 'over' : current && pace < 0 ? 'ahead' : 'ok';
    const pc = used === Infinity ? 'no budget' : Math.round(used * 100) + '%';
    const amt = v => (share ? pct(v, o.month) : money(v, 0));
    const paceTxt = !current ? (left >= 0 ? `${amt(left)} under budget` : `${amt(-left)} over budget`)
      : Math.abs(pace) < 500 ? 'on pace' : `${amt(Math.abs(pace))} ${pace > 0 ? 'under' : 'over'} pace`;
    return { o, used, pace, left, st, pc, paceTxt };
  };
  return { T, mo, allIds, flexIds, current, fig };
}
function budSlim() {
  const D = budData();
  if (!D) return '';
  const f = D.fig(D.flexIds);
  return `<button class="bslim ${f.st}" data-go="bcheck"><span class="nm">Budget check<small>Discretionary · ${MON[+D.mo.slice(5) - 1]}, as at ${fd(A.last)}</small></span><span class="pc">${f.pc} used<small>${f.paceTxt}</small></span>${icon('chev', 'chev')}<span class="bar"><i style="width:${Math.min(100, f.used === Infinity ? 100 : f.used * 100).toFixed(1)}%"></i></span></button>`;
}
function vBcheck() {
  const head = `<div class="pagehead"><button class="back" data-act="bc-back" aria-label="Back">${icon('back')}</button><div><div class="crumb">This month</div><h1>Budget check</h1></div></div>`;
  const D = budData();
  if (!D) return `${head}<div class="card empty"><p>Save a budget to see this.</p><button class="primary" data-go="budget">Set a budget</button></div>`;
  const hid = bcHidden();
  const row = (key, name, ids, big) => {
    const f = D.fig(ids), o = f.o;
    return `<div class="bqwrap"><button class="bq${big ? ' big' : ''} ${f.st}" data-act="bq-tx" data-k="${esc(key)}"><span class="nm">${esc(name)}<small>${share ? '' : `${money(o.spent, 0)} of ${money(o.month, 0)} · ${f.left >= 0 ? money(f.left, 0) + ' left' : money(-f.left, 0) + ' over'}`}</small></span>
      <span class="pc">${f.pc}<small>${f.paceTxt}</small></span><span class="bar"><i style="width:${Math.min(100, f.used === Infinity ? 100 : f.used * 100).toFixed(1)}%"></i>${D.current && o.month ? `<em style="left:${Math.min(100, o.expect / o.month * 100).toFixed(1)}%"></em>` : ''}</span></button>${big || share ? '' : `<button class="bqe" data-act="bc-amt" data-id="${esc(key)}" aria-label="Change budget for ${esc(name)}">${icon('edit')}</button>`}${big ? '' : `<button class="bqx" data-act="bc-hide" data-id="${esc(key)}" aria-label="Hide ${esc(name)} from Budget check">×</button>`}</div>`;
  };
  const shown = D.flexIds.filter(id => !hid.has(id));
  const hidden = D.flexIds.filter(id => hid.has(id));
  return `${head}<div class="card bqcard"><div class="sub" style="margin-bottom:6px">${MON[+D.mo.slice(5) - 1]} ${D.mo.slice(0, 4)} · ${D.current ? `day ${D.T.asOf} of ${D.T.dim}, as at ${fd(A.last)}` : 'whole month'} · one-offs not counted</div>
    ${row('*flex', 'Discretionary', D.flexIds, true)}
    ${row('*all', 'Whole budget', D.allIds, true)}
    <div class="sub" style="margin:12px 0 2px">Discretionary categories · tap one for its transactions · ✎ changes its budget · × hides it here</div>
    ${shown.map(id => row(id, lineName(id), [id])).join('') || '<div class="small muted">No categories shown.</div>'}
    ${hidden.length ? `<div class="bchid"><button class="linkbtn" data-act="bc-hidlist">${hidden.length} hidden · ${BC_HID ? 'close' : 'show'}</button>
      ${BC_HID ? hidden.map(id => `<div class="setrow"><div>${esc(lineName(id))}</div><button class="iconbtn" data-act="bc-show" data-id="${esc(id)}">Show</button></div>`).join('') : ''}</div>` : ''}
    <div class="small muted" style="margin-top:10px">Hidden categories still count in the Discretionary and Whole budget totals. The mark on each bar is where you'd be by ${D.current ? 'today' : 'month end'} at an even pace (regular bills on their due dates). Only as current as your newest statement: load a transaction update for an up-to-date figure.</div></div>`;
}
function budgetTracking(P) {
  const months = [...new Set(S.txns.map(t => t.date.slice(0, 7)))].sort().reverse().slice(0, 12);
  const mo = budgetMonth && months.includes(budgetMonth) ? budgetMonth : months[0];
  const T = monthTrack(P, mo);
  const current = T.asOf > 0 && T.asOf < T.dim;
  const early = current && T.asOf < 7;
  // Groups and their lines
  const byG = new Map();
  for (const x of T.lines.values()) {
    if (!x.B && !x.spent && !x.bills.length) continue;
    const g = lineGroup(x.id);
    if (!byG.has(g)) byG.set(g, []);
    byG.get(g).push(x.id);
  }
  const allIds = [...byG.values()].flat();
  let ids = allIds, title = 'All spending', selG = null;
  if (BT.kind === 'group' && byG.has(BT.id)) { ids = byG.get(BT.id); title = BT.id; selG = BT.id; }
  else if (BT.kind === 'cat' && T.lines.has(BT.id)) { ids = [BT.id]; title = lineName(BT.id); selG = lineGroup(BT.id); }
  else BT = { kind: '', id: '' };
  const o = trackSel(T, ids);
  const lt = light(o, T);
  const dot = (l, cls = '') => `<span class="light ${l}${early && l !== 'none' ? ' early' : ''}${cls}" title="${LIGHT[l]}"></span>`;
  const daysLeft = T.dim - T.asOf;
  const left = o.month - o.spent - o.unpaid;
  const fig = v => (share ? pct(v, o.month) : money(v, 0));
  // FY to date
  const [y, m] = mo.split('-').map(Number);
  const fyStart = `${m >= 7 ? y : y - 1}-07-01`;
  const fyMonths = (dayNum(A.last) - dayNum(fyStart) + 1) / 30.44;
  const fyA = S.txns.filter(t => t._class === 'living' && !t._oneoff && t.date >= fyStart && t.date <= A.last).reduce((s, t) => s + spendOf(t), 0);
  const rows = [...byG.entries()].map(([g, gi]) => ({ g, gi, o: trackSel(T, gi) })).sort((a, b) => b.o.month - a.o.month);
  const rank = { red: 0, amber: 1, green: 2, none: 3 };
  const row = (kind, id, name, so, sub) => {
    const l = light(so, T);
    const on = BT.kind === kind && BT.id === id;
    return `<button class="trk${sub ? ' sub' : ''}${on ? ' on' : ''}" data-act="bt-sel" data-kind="${kind}" data-id="${esc(id)}">${dot(l)}<span class="nm">${esc(name)}${T.asOf && !share ? `<small>${l === 'none' ? '' : `${money(so.spent, 0)} spent · ${money(so.expect, 0)} budget so far`}</small>` : ''}</span><span class="fig">${share ? pct(so.spent, so.month) : `<b>${money(so.spent, 0)}</b> / ${money(so.month, 0)}`}</span>${icon('chev', 'chev')}</button>`;
  };
  const billList = o.bills.length ? `<div class="sub" style="margin:16px 0 4px">Regular bills this month</div>
    ${o.bills.map(b => `<div class="bill ${b.st}"><span class="bd">${fd(b.date)}</span><span class="nm">${esc(b.name)}</span><span class="st">${b.st === 'paid' ? 'Paid ✓' : b.st === 'late' ? 'Late?' : 'Due'}</span><b class="num">${share ? '' : money(b.amt, 0)}</b></div>`).join('')}
    ${o.bills.some(b => b.st === 'late') ? '<div class="small muted" style="margin-top:6px">Late? = expected by now but not in your statements. Either a newer statement is needed, it moved, or it stopped.</div>' : ''}` : '';
  return `<div class="card track">
    <div class="hrow"><div><h2>How you're tracking</h2><div class="sub">${current ? `Day ${T.asOf} of ${T.dim} · data to ${fd(A.last)}` : T.asOf ? 'Whole month' : 'No statements for this month yet'} · one-offs not counted</div></div></div>
    <div class="chips" style="margin-bottom:12px">${months.map(k => `<button class="chipbtn${k === mo ? ' on' : ''}" data-act="bud-month" data-v="${k}">${MON[+k.slice(5) - 1]} ${k.slice(2, 4)}</button>`).join('')}</div>
    <div class="trk-head">${BT.kind ? `<button class="back" data-act="bt-all" aria-label="All spending">${icon('back')}</button>` : ''}${dot(lt, ' big')}<div><b>${esc(title)}</b><div class="small muted">${LIGHT[lt]}${early && lt !== 'none' ? ' · early in the month, so treat this lightly' : ''}${selG && BT.kind === 'cat' ? ` · ${esc(selG)}` : ''}</div></div></div>
    <div class="grid g3 trk-tiles">
      <div class="tile"><div class="lbl">${current ? 'Spent so far' : 'Spent'}</div><div class="val">${fig(o.spent)}</div><div class="delta">${share ? 'of month budget' : current ? `budget so far ${money(o.expect, 0)}` : `budget ${money(o.month, 0)}`}</div></div>
      ${current ? `<div class="tile"><div class="lbl">Forecast for month</div><div class="val ${o.fc > o.month * 1.02 ? 'up' : 'down'}">${fig(o.fc)}</div><div class="delta">${share ? 'of budget' : `budget ${money(o.month, 0)} · ${o.fc > o.month ? money(o.fc - o.month, 0) + ' over' : money(o.month - o.fc, 0) + ' under'}`}</div></div>
      <div class="tile"><div class="lbl">Safe to spend</div><div class="val ${left < 0 ? 'up' : 'down'}">${share ? (left < 0 ? 'Over' : 'OK') : left < 0 ? money(left, 0) : money(left / daysLeft, 0) + '<span class="vs">/day</span>'}</div><div class="delta">${share ? '' : left < 0 ? 'budget already used, after bills still due' : `${money(left, 0)} for ${daysLeft} days, after ${money(o.unpaid, 0)} of bills still due`}</div></div>`
      : `<div class="tile"><div class="lbl">Month budget</div><div class="val">${fig(o.month)}</div><div class="delta">${share ? '' : `average month ${money(ids === allIds ? P.sum : ids.reduce((a, id) => a + (T.lines.get(id)?.B || 0), 0), 0)}`}</div></div>
      <div class="tile"><div class="lbl">${o.spent > o.month ? 'Over' : 'Under'} budget</div><div class="val ${o.spent > o.month ? 'up' : 'down'}">${share ? pct(Math.abs(o.spent - o.month), o.month) : money(Math.abs(o.spent - o.month), 0)}</div><div class="delta">for the month</div></div>`}
    </div>
    ${trackChart(o, T)}
    <div class="small muted" style="margin-top:6px">This month's budget follows the bills actually due this month (steps) plus an even share of everything else, so a quarterly or yearly bill doesn't make a month look over.</div>
    ${BT.kind === 'cat' ? `${billList}<div class="hrow" style="margin-top:16px"><div class="sub" style="margin:0">Transactions this month</div><button class="iconbtn" data-open="cat" data-id="${esc(BT.id)}">Category page</button></div>
      ${o.tx.length ? `<table class="txlist"><tbody>${o.tx.slice(0, 12).map(txRow).join('')}</tbody></table>` : '<div class="small muted">None yet.</div>'}`
      : `<div class="sub" style="margin:18px 0 4px">${BT.kind === 'group' ? 'Categories' : 'Groups'} · worst first · tap to see its tracking</div>
      ${BT.kind === 'group' ? ids.map(id => ({ id, so: trackSel(T, [id]) })).sort((a, b) => rank[light(a.so, T)] - rank[light(b.so, T)] || b.so.month - a.so.month).map(({ id, so }) => row('cat', id, lineName(id), so, true)).join('')
        : rows.sort((a, b) => rank[light(a.o, T)] - rank[light(b.o, T)] || b.o.month - a.o.month).map(r => row('group', r.g, r.g, r.o)).join('')}
      ${BT.kind === 'group' ? billList : ''}`}
    <div class="trk-fy"><span>Financial year to date</span><span>${share ? pct(fyA, P.sum * fyMonths) + ' of budget' : `<b>${money(fyA, 0)}</b> vs ${money(P.sum * fyMonths, 0)} budget for ${fyMonths.toFixed(1)} months`}</span></div>
  </div>`;
}

// ---------------------------------------------------------------- bulk assign
function bulkBar(mode, info) {
  return `<div class="bulkbar" id="bulkbar"><div class="bb-info" id="bb-info">${info}</div>
    <div class="bb-row"><button class="primary sm" data-act="bulk-apply" data-mode="${mode}">Choose category…</button>${mode === 'tx' && FEAT('trips') ? `<button class="iconbtn" data-act="bulk-trip">${icon('trips')}Trip…</button>` : ''}<button class="iconbtn" data-act="${mode === 'tx' ? 'sel-toggle' : 'rsel-clear'}">${mode === 'tx' ? 'Done' : 'Clear'}</button></div>
    ${mode === 'tx' ? '<label class="small"><input type="checkbox" id="bulk-default" checked> Make it the default for any payee with 2 or more selected</label>' : '<div class="small muted">Each selected payee is remembered for future statements (unless you untick its “Always”).</div>'}</div>`;
}
function selInfo() {
  const sel = S.txns.filter(t => SEL.ids.has(t.id));
  const tot = sel.reduce((a, t) => a - t.cents, 0);
  return sel.length ? `<b>${plural(sel.length, 'transaction')} selected</b>${share ? '' : ` · ${money(tot)}`}` : '<b>Tap transactions to select them</b>';
}
function rselInfo() {
  const gs = A.unknown.filter(g => RSEL.has(g.key));
  const n = gs.reduce((a, g) => a + g.txns.length, 0);
  return `<b>${plural(gs.length, 'payee')} selected</b> · ${plural(n, 'transaction')}${share ? '' : ` · ${money(gs.reduce((a, g) => a + g.total, 0))}`}`;
}
async function bulkApplyTx(id, makeDefault) {
  const sel = S.txns.filter(t => SEL.ids.has(t.id));
  if (!sel.length) { toast('Select some transactions first.'); return; }
  const byKey = new Map();
  for (const t of sel) { if (!byKey.has(t._okey)) byKey.set(t._okey, []); byKey.get(t._okey).push(t); }
  const defs = new Map(); // key -> sign
  if (makeDefault && id !== UNCAT) for (const [k, a] of byKey) if (a.length >= 2) defs.set(k, a.filter(t => t.cents < 0).length * 2 >= a.length ? 'o' : 'i');
  const others = S.txns.filter(t => defs.has(t._okey) && !SEL.ids.has(t.id) && !t.cat && t._cat !== id && defs.get(t._okey) === (t.cents < 0 ? 'o' : 'i'));
  if (others.length) {
    const ex = new Map();
    for (const t of others) { const k = `${t._d.display}: ${catName(t._cat)}`; ex.set(k, (ex.get(k) || 0) + 1); }
    const list = [...ex.entries()].slice(0, 6).map(([k, n]) => `• ${esc(k)}${n > 1 ? ` (${n})` : ''}`).join('<br>');
    if (!(await confirmBox('Change other transactions too?', `Making ${esc(catName(id))} the default for ${plural(defs.size, 'payee')} also changes ${plural(others.length, 'other transaction')} from them:<br>${list}${ex.size > 6 ? '<br>…' : ''}<br><br>To change only the selected ones, choose Cancel and untick “Make it the default”.`, 'Change all'))) return;
  }
  const now = new Date().toISOString();
  for (const [k, sign] of defs) S.overrides[k] = { cat: id, sign, created: now, via: 'bulk' };
  for (const t of sel) { if (defs.has(t._okey)) delete t.cat; else t.cat = id; }
  SEL.ids.clear(); SEL.on = false;
  await persist();
  refresh();
  toast(`${plural(sel.length, 'transaction')} → ${esc(catName(id))}${defs.size ? ` · default set for ${plural(defs.size, 'payee')}` : ''}${others.length ? ` (+${others.length} others)` : ''}`, 5000);
}
async function bulkApplyReview(id) {
  const gs = A.unknown.filter(g => RSEL.has(g.key));
  if (!gs.length) { toast('Select some payees first.'); return; }
  const now = new Date().toISOString();
  let n = 0;
  for (const g of gs) {
    const card = document.querySelector(`.q[data-key="${CSS.escape(g.key)}"]`);
    const always = card ? card.querySelector('.always').checked : true;
    if (always && id !== UNCAT) { S.overrides[g.key] = { cat: id, sign: 'o', created: now, via: 'bulk' }; for (const t of g.txns) delete t.cat; }
    else for (const t of g.txns) t.cat = id;
    n += g.txns.length;
  }
  RSEL.clear();
  await persist();
  refresh();
  toast(`${plural(gs.length, 'payee')} (${plural(n, 'transaction')}) → ${esc(catName(id))}`, 5000);
}

// ---------------------------------------------------------------- review
function quick(onTrip, biz = false) {
  if (biz) return mostUsed(6, true);
  const base = [...(onTrip ? [TRIP_OTHER] : []), 'food.dining', 'food.groceries'].filter(id => CFG.cats.has(id));
  return [...base, ...mostUsed(8).filter(id => !base.includes(id))].slice(0, onTrip ? 7 : 6);
}
function vReview() {
  if (!CFG) return setupCard();
  const q = A.unknown, g = A.guesses;
  const SM = sortedMoney(), pctDone = SM.pct;
  const small = smallPayees();
  if (!q.length && !g.length) return `<div class="card empty"><p>✅ Nothing to review. Every money-out transaction has a category.</p>${unknownIncome().length ? `<p class="small">${plural(unknownIncome().length, 'payee')} paying you money are in “Refunds &amp; other receipts”. <button class="linkbtn" data-go="ai">Sort them with an AI</button></p>` : ''}${skipped.size ? '<button class="iconbtn" data-act="unskip">Show skipped</button>' : ''}</div>`;
  const shown = q.slice(0, 20);
  for (const k of [...RSEL]) if (!q.some(g => g.key === k)) RSEL.delete(k);
  const bigList = q.length >= 30;
  return `${q.length ? `<div class="note"><span>${plural(q.length, 'payee')} need a category, biggest first. One tap covers every transaction from that payee, now and in future statements. Tick several with ✓ to give them one category.</span></div>
  <div class="small muted"><b>Sorted: ${pctDone}% of spending</b>${share ? '' : ` · ${money(SM.left, 0)} left`} in ${plural(q.length, 'payee')}</div><div class="progress"><span style="width:${pctDone}%"></span></div>
  ${pctDone >= 95 ? `<div class="note ok"><span>The rest is small: under 5% of your spending. You can stop here. Unsorted payees stay in Review and count in your totals as <i>Uncategorised</i>.</span></div>` : ''}
  <div class="card aicta${bigList ? ' rec' : ''}"><div><b>${bigList ? `Recommended: let an AI sort these ${q.length}` : 'Faster: let an AI sort them'}</b><div class="muted small">Copy the payees into <b>your own AI chat</b> (e.g. Gemini, ChatGPT), paste its answer back, check it, apply.${bigList ? ' Most get placed in one go; Review then only has the leftovers.' : ''}</div></div><button class="${bigList ? 'primary sm' : 'iconbtn'}" data-go="ai">${icon('spark')}Sort with AI</button></div>
  ${small.length >= 5 ? `<div class="card smallcard"><div><b>${plural(small.length, 'small payee')}</b><div class="muted small">Seen once or twice, under $20 each${share ? '' : `, ${money(small.reduce((a, g) => a + g.total, 0), 0)} in total`}. Sort them together, or put them aside.</div></div><div class="sbtns"><button class="iconbtn" data-act="small-cat">One category for all…</button><button class="iconbtn" data-act="small-later">Later</button></div></div>` : ''}
  ${shown.map((grp, i) => {
    const onTrip = grp.txns.some(t => t._trip);
    return `<div class="q${RSEL.has(grp.key) ? ' sel' : ''}" data-q="${i}" data-key="${esc(grp.key)}">
    <div class="top"><button class="tick" data-act="rsel" aria-label="Select ${esc(grp.display)}" aria-pressed="${RSEL.has(grp.key)}">${icon('check')}</button><div style="flex:1;min-width:0"><div class="merch">${esc(grp.display)}${bookOf(grp.key) === 'biz' ? ' <span class="tag biz">Business</span>' : ''}</div><div>${isPersonPay(grp.txns[0]) ? '' : webLink(grp.display, grp.txns[0]._d.town, 'sm')}</div><div class="muted small">${esc(grp.txns[0].type || (grp.kind === 'payment' ? 'Payment' : 'Purchase'))} · ${plural(grp.txns.length, 'transaction')} · ${grp.txns.length > 1 ? `${fdy(grp.txns[grp.txns.length - 1].date)} – ` : ''}${fdy(grp.txns[0].date)}${onTrip ? ` · on trip: ${esc(tripName(grp.txns.find(t => t._trip)._trip))}` : ''}</div>${usualLine(grp) ? `<div class="usual small">Usually ${usualLine(grp)}</div>` : ''}</div><div class="amt">${money(grp.total)}</div></div>
    ${(() => { const sim = similarPayees(grp); return sim.length ? `<label class="chk simrow small"><input type="checkbox" class="simchk" checked> Same category for ${plural(sim.length, 'similar payee')}: ${sim.slice(0, 3).map(g => esc(g.display)).join(', ')}${sim.length > 3 ? ` and ${sim.length - 3} more` : ''}</label>` : ''; })()}
    ${rvTxList(grp)}
    <div class="catacts"><button class="catact" data-act="pick-more">${icon('more')}<span>All categories</span></button><button class="catact" data-act="rv-new">${icon('plus')}<span>New category</span></button></div>
    <div class="ctiles">${quick(onTrip, bookOf(grp.key) === 'biz').map(id => ctile(id).replace('data-pickv', 'data-pick')).join('')}</div>
    <div class="rule">${alwLine(grp.key, 'o')} · <button class="linkbtn" data-act="skip">Later</button> · <button class="linkbtn" data-pick="${UNCAT}">Leave uncategorised</button></div>
  </div>`;
  }).join('')}
  ${q.length > shown.length ? `<p class="muted small" style="text-align:center">${q.length - shown.length} more payees after these.</p>` : ''}
  ${skipped.size ? `<p class="muted small" style="text-align:center">${plural(skipped.size, 'payee')} put aside for later · <button class="linkbtn small" data-act="unskip">Show them</button></p>` : ''}
  ${RSEL.size ? bulkBar('review', rselInfo()) : ''}` : ''}
  ${g.length ? guessCard(g) : ''}`;
}

const CONF = { high: 'Likely', medium: 'Maybe', low: 'Unsure' };
function guessCard(g) {
  const hi = g.filter(x => x.conf === 'high');
  return `<div class="card" id="guesses"><h2>Check these guesses (${g.length})</h2><div class="sub">Best guesses from the payee's name${g.some(x => x.why === 'ai') ? ' or from the AI' : ''}. They count in your totals now. Tap <b>Keep</b> when right, or <b>Change</b>.</div>
    ${hi.length ? `<button class="primary sm" data-act="guess-hi">Keep all high-confidence (${hi.length})</button>` : ''}
    <table style="margin-top:8px"><tbody>${g.slice(0, 80).map((grp, i) => `<tr data-g="${i}"><td>${esc(grp.display)}<div style="margin-top:3px">${chip(grp.cat)} <span class="conf ${grp.conf}">${CONF[grp.conf] || 'Maybe'}${grp.why === 'ai' ? ' · AI' : grp.why === 'card' ? ' · likely a card repayment' : ''}</span></div><div class="muted small">${detBtn(grp.key, txFor(grp.key).length)} · ${fdy(grp.txns[0].date)}${isPersonPay(grp.txns[0]) ? '' : ` · ${webLink(grp.display, grp.txns[0]._d.town, 'sm')}`}</div><div data-detk="${esc(grp.key)}">${DET.has(grp.key) ? detList(grp.key) : ''}</div>
      <div class="gbtns"><button class="iconbtn" data-act="guess-ok">${icon('check')}Keep</button><button class="iconbtn" data-act="guess-change">Change</button></div></td><td class="n">${grp.total < 0 ? '+' : ''}${money(Math.abs(grp.total))}</td></tr>`).join('')}</tbody></table>
    ${g.length > 80 ? `<p class="muted small">${g.length - 80} more after these.</p>` : ''}</div>`;
}
async function assignGroup(grp, id, always, also = []) {
  const a = ALW.get(grp.key + '|o');
  if (always && a && id !== UNCAT && norm(a.text) !== norm(grp.key) && !also.length) {
    for (const t of grp.txns) delete t.cat;
    ALW.delete(grp.key + '|o');
    return applyMatch(a.text, 'o', id, a.also);
  }
  noteWork(1 + also.length);
  for (const g of [grp, ...also]) {
    if (always) {
      S.overrides[g.key] = { cat: id, sign: 'o', created: new Date().toISOString() };
      for (const t of g.txns) delete t.cat;
    } else for (const t of g.txns) t.cat = id;
  }
  await persist();
  toast(`${esc(grp.display)}${also.length ? ` and ${plural(also.length, 'similar payee')}` : ''} → ${esc(catName(id))}${always ? ' (remembered)' : ''}`);
  refresh();
}
// ---------------------------------------------------------------- faster review (v0.12)
// Brand words too general to group payees by (one word that covers very different things).
const NOBRAND = new Set(['ST', 'OF', 'AND', 'AT', 'IN', 'MY', 'TO', 'PP', 'ON', 'NO', 'DE', 'LA', 'EL', 'LE', 'THE', 'CAFE', 'SQ', 'SP', 'PAYPAL', 'ZLR', 'ZIP', 'AFTERPAY', 'UBER', 'AMAZON', 'APPLE', 'GOOGLE', 'MICROSOFT', 'EBAY', 'SHOP', 'STORE', 'HOTEL', 'BAR',
  'NEW', 'BIG', 'MR', 'MRS', 'MS', 'MISS', 'DR', 'TRANSFER', 'FROM', 'PTY', 'BEST', 'GOOD', 'GREAT', 'LITTLE', 'ROYAL', 'AUSTRALIA', 'AUSTRALIAN', 'QUEENSLAND', 'BRISBANE', 'CITY', 'GOLD', 'SUNSHINE', 'NORTH', 'SOUTH', 'EAST', 'WEST', 'CLUB', 'PARK', 'KITCHEN']);
const brandOf = key => { const w = String(key).replace(/^BIZ:/, '').split(' ')[0].replace(/[^A-Z0-9]/g, ''); return w.length >= 2 && !NOBRAND.has(w) && !/^\d+$/.test(w) ? w : ''; };
/** Other payees in Review that look like the same business ("BP YEPPOON", "BP EXPRESS ROCKHAMPTON" style chains), card purchases only. */
function similarPayees(grp) {
  const b = grp.kind === 'card' ? brandOf(grp.key) : '';
  if (!b) return [];
  return A.unknown.filter(g => g !== grp && g.kind === 'card' && brandOf(g.key) === b && bookOf(g.key) === bookOf(grp.key));
}
/** "about $15 · about weekly", from a payee's transactions. */
function usualLine(grp) {
  const n = grp.txns.length;
  if (n < 2) return '';
  const a = grp.txns.map(t => Math.abs(t.cents)).sort((x, y) => x - y);
  const med = a[n >> 1], lo = a[0], hi = a[n - 1];
  const amt = hi <= lo * 1.3 ? `about ${money(med, 0)}` : `${money(lo, 0)}–${money(hi, 0)}`;
  const days = dayNum(grp.txns[0].date) - dayNum(grp.txns[n - 1].date);
  const gap = days / (n - 1);
  const freq = n < 3 ? '' : gap <= 10 ? 'about weekly' : gap <= 20 ? 'about fortnightly' : gap <= 45 ? 'about monthly' : gap <= 120 ? 'every few months' : 'now and then';
  return share ? freq : [amt, freq].filter(Boolean).join(' · ');
}
/** Payees seen once or twice for under $20 in total: quick to sort together or leave for later. */
const smallPayees = () => A.unknown.filter(g => g.txns.length <= 2 && g.total > 0 && g.total < 2000 && bookOf(g.key) !== 'biz');
/** Share of money-out spending (not transactions) that has a category. */
function sortedMoney() {
  let all = 0, left = 0;
  for (const t of S.txns) if (t._class === 'living' && t.cents < 0) { all -= t.cents; if (t._flag === 'unknown') left -= t.cents; }
  return { pct: all ? Math.floor((all - left) / all * 100) : 100, left };
}

// ---------------------------------------------------------------- review: transactions, trips, "Always for" text (v0.8)
function rvTxList(grp) {
  const n = grp.txns.length;
  const open = ROPEN.has(grp.key) ? true : ROPEN.has('-' + grp.key) ? false : n <= 3;
  const sel = grp.txns.filter(t => TSEL.has(t.id)).length;
  const rows = grp.txns.slice(0, 40).map(t => `<div class="rtx${TSEL.has(t.id) ? ' sel' : ''}"><button class="tick" data-act="rt-sel" data-id="${esc(t.id)}" aria-label="Tick" aria-pressed="${TSEL.has(t.id)}">${icon('check')}</button>
    <div class="rtx-b" data-tx="${esc(t.id)}"><div class="rtx-1"><span>${fdy(t.pdate || t.date)}</span><b>${share ? '•••' : money(Math.abs(t.cents), 2)}</b></div>
    <div class="rtx-2">${esc((t.lines || []).join(' / ') || t._d.display)}</div>
    <div class="rtx-3">${esc(S.accounts[t.acct]?.nick || maskAcct(t.acct))}${t._trip ? ` <span class="tag trip">${esc(tripName(t._trip))}</span>` : ''}${t.note ? ` · ${esc(t.note)}` : ''}</div></div>${icon('chev', 'chev')}</div>`).join('');
  return `<details class="rtxs"${open ? ' open' : ''}><summary data-act="rtx-toggle">${plural(n, 'transaction')}: tap one for details, note${FEAT('trips') ? ' or trip' : ''}</summary>
    <div class="rtx-bar"><button class="linkbtn small" data-act="rt-all">${sel === Math.min(n, 40) ? 'Clear ticks' : 'Select all'}</button>${sel ? `<button class="primary sm" data-act="rt-trip">${icon('trips')}Trip for ${sel} ticked…</button>` : '<span class="muted small">Tick to set a trip for several</span>'}</div>
    ${rows}${n > 40 ? `<div class="muted small">${n - 40} older transactions not shown.</div>` : ''}</details>`;
}
/** Transactions and payees a piece of "Always for" text would cover. */
function matchInfo(text, sign, book) {
  const T = norm(text);
  if (T.length < 3) return { T, short: true, n: 0, payees: [] };
  const pay = new Map();
  let n = 0;
  for (const t of S.txns) {
    if ((t.cents < 0 ? 'o' : 'i') !== sign || !(t._P.includes(T) || t._F.includes(T))) continue;
    if (book && BIZON() && t._book !== book) continue; // household and business choices are kept apart
    n++;
    const k = t._okey;
    if (!pay.has(k)) pay.set(k, { key: k, display: t._d.display, n: 0, mine: false, cat: t._cat });
    const x = pay.get(k); x.n++;
    if (['manual', 'override', 'history', 'confirmed'].includes(t._src)) x.mine = true;
  }
  return { T, n, payees: [...pay.values()].sort((a, b) => b.n - a.n) };
}
function alwText(key, sign) { return ALW.get(key + '|' + sign)?.text || key.replace(/^biz:/, ''); }
function alwLine(key, sign) {
  const a = ALW.get(key + '|' + sign);
  const m = a ? matchInfo(a.text, sign, bookOf(key)) : null;
  return `<label><input type="checkbox" class="always" checked> Always for</label> <button class="linkbtn alwbtn" data-act="alw-edit" data-k="${esc(key)}" data-s="${sign}" title="Change the text">“${esc(alwText(key, sign))}” ${icon('edit')}</button>${m ? `<span class="tag">${plural(m.payees.length, 'payee')}</span>` : ''}`;
}
function alwInfoHtml(text, sign, key) {
  const m = matchInfo(text, sign, bookOf(key));
  if (m.short) return '<p class="small" style="color:var(--bad)">Enter at least 3 letters.</p>';
  const self = m.payees.some(p => p.key === key);
  const mine = m.payees.filter(p => p.mine);
  return `<p class="small"><b>Matches ${plural(m.n, 'transaction')} from ${plural(m.payees.length, 'payee')}</b> (money ${sign === 'o' ? 'out' : 'in'} only).</p>
    ${self ? '' : '<p class="small" style="color:var(--bad)">This text doesn’t match this payee’s statement text. Use part of the name shown on the statement.</p>'}
    <div class="alw-list">${m.payees.slice(0, 12).map(p => `<div><span>${esc(p.display)}</span><span class="muted small">${p.n} · ${p.mine ? `your choice: ${esc(catName(p.cat))}` : p.cat === UNCAT ? 'unsorted' : esc(catName(p.cat))}</span></div>`).join('')}${m.payees.length > 12 ? `<div class="muted small">and ${m.payees.length - 12} more</div>` : ''}</div>
    ${mine.length ? `<p class="small muted">${plural(mine.length, 'payee')} you chose before ${mine.length === 1 ? 'is' : 'are'} kept unless you tick below.</p>` : ''}`;
}
function alwSheet(key, sign) {
  const a = ALW.get(key + '|' + sign) || { text: key, also: false };
  openSheet(`<h3>Which transactions does “Always” cover?</h3>
    <p class="small muted">Shorten the text to cover more, for example <b>AMPOL</b> instead of <b>AMPOL TARINGA</b> to include every Ampol. It matches anywhere in the statement text, ignoring capitals.</p>
    <input type="text" id="alw-text" value="${esc(a.text)}" autocomplete="off" autocapitalize="characters" maxlength="60" data-k="${esc(key)}" data-s="${sign}">
    <div id="alw-info">${alwInfoHtml(a.text, sign, key)}</div>
    <label class="fl chk"><input type="checkbox" id="alw-also"${a.also ? ' checked' : ''}> Also change ones I chose before</label>
    <div class="btns"><button class="iconbtn" data-act="alw-reset" data-k="${esc(key)}" data-s="${sign}">Just this payee</button><button class="primary" data-act="alw-save" data-k="${esc(key)}" data-s="${sign}">Use this text</button></div>
    <p class="small muted">Then choose the category on the card.</p>`);
}
/** Save an "Always for" text and give everything it matches a category. */
async function applyMatch(text, sign, cat, also) {
  const m = matchInfo(text, sign, bookOfCat(cat));
  S.matches = (S.matches || []).filter(x => !(norm(x.text) === m.T && (x.sign || 'o') === sign));
  S.matches.push({ text: text.trim().toUpperCase(), cat, sign, created: new Date().toISOString() });
  let changed = 0;
  if (also) {
    const keys = new Set(m.payees.filter(p => p.mine).map(p => p.key));
    for (const k of keys) { S.overrides[k] = { cat, sign, created: new Date().toISOString(), via: 'match' }; changed++; }
    for (const t of S.txns) if (keys.has(t._okey) && (t.cents < 0 ? 'o' : 'i') === sign) delete t.cat;
  }
  await persist();
  refresh();
  const after = matchInfo(text, sign, bookOfCat(cat));
  const kept = after.payees.filter(p => p.cat !== cat).length;
  toast(`“${esc(text.trim().toUpperCase())}” → ${esc(catName(cat))}: ${plural(after.n - after.payees.filter(p => p.cat !== cat).reduce((s, p) => s + p.n, 0), 'transaction')} from ${plural(after.payees.length - kept, 'payee')}${kept ? `. ${plural(kept, 'payee')} you chose before kept.` : '.'}`, 7000);
}
let TRIP_FOR = null; // { ids, from } transactions waiting for a trip choice
let TRIP_AFTER = null; // after "New trip…" is saved: put the waiting transactions on it
async function setTrip(v) {
  if (!TRIP_FOR) return;
  const ids = new Set(TRIP_FOR.ids); let n = 0;
  for (const t of S.txns) if (ids.has(t.id)) { if (v === '__auto') delete t.trip; else t.trip = v; n++; }
  if (TRIP_FOR.from === 'tx') { SEL.ids.clear(); SEL.on = false; } else TSEL.clear();
  TRIP_FOR = null; TRIP_AFTER = null;
  closeSheet(); await persist(); refresh();
  toast(`${plural(n, 'transaction')}: ${v === '__auto' ? 'trip set automatically' : v ? esc(tripName(v)) : 'not on a trip'}.`, 4000);
}
function tripSheet(ids, from) {
  TRIP_FOR = { ids, from };
  const trips = [...S.trips].sort((a, b) => ((b.start || '') > (a.start || '') ? 1 : -1));
  openSheet(`<h3>Trip for ${plural(ids.length, 'transaction')}</h3>
    <p class="small muted">Your choice replaces the automatic trip tagging for these transactions.</p>
    <div class="menu-list">${trips.map(tr => `<button data-act="rt-tripset" data-v="${esc(tr.id)}">${icon('trips')}${esc(tr.name)}${tr.start ? ` <span class="muted small">${fdy(tr.start)}</span>` : ''}</button>`).join('')}
    <button data-act="rt-tripset" data-v="">${icon('home')}Not on a trip</button>
    <button data-act="rt-tripset" data-v="__auto">${icon('spark')}Automatic (by trip dates)</button>
    <button data-act="rt-tripnew">${icon('plus')}New trip…</button></div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button></div>`);
}

const PERSON = /BSB ACCOUNT|^(MR|MRS|MS|MISS|DR) |TRANSFER/;
// A deposit from "DAVID SMITH" is probably a person: keep their name out of what goes to Claude.
const BIZ = /\b(PTY|LTD|LIMITED|P\/L|CO|COMPANY|GROUP|SERVICES?|SOLUTIONS|HOLDINGS|TRUST|SUPER|PENSION|ATO|TAX|AUSTRALIA|AUST|COUNCIL|INSURANCE|BANK|PAY|PAYROLL|INC|CORP|ASSOC|CLUB|CHURCH|HEALTH|MEDICARE|CENTRELINK|GOV|DEPT|FUND|REFUND|INTEREST|DIVIDEND)\b/;
const looksLikePerson = k => /^[A-Z]+( [A-Z]+){1,2}$/.test(k) && !BIZ.test(k);
/** Money-in payees with no category yet (they land in "Refunds & other receipts"), not people or own transfers. */
function unknownIncome() {
  const groups = new Map();
  // A payee you also pay is a shop (a refund), not a person, even with a two-word name.
  const spentAt = new Set(S.txns.filter(t => t.cents < 0).map(t => t._d.mkey));
  for (const t of S.txns) {
    if (t.cents <= 0 || t._cat !== OTHER_IN || t._src !== 'none' || PERSON.test(t._d.mkey) || (!spentAt.has(t._d.mkey) && looksLikePerson(t._d.mkey))) continue;
    if (!groups.has(t._d.mkey)) groups.set(t._d.mkey, { key: t._d.mkey, txns: [], total: 0 });
    const g = groups.get(t._d.mkey); g.txns.push(t); g.total += t.cents;
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}
// ---------------------------------------------------------------- transactions
function vTx() {
  if (!S.txns.length) return `<div class="card empty"><p>No transactions yet.</p></div>`;
  if (!CFG) return setupCard();
  if (TF.bud) {
    const set = new Set(TF.bud.ids);
    const list = S.txns.filter(t => t._class === 'living' && !t._oneoff && t.date.startsWith(TF.bud.mo) && set.has(lineOf(t)))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq));
    const sum = list.reduce((a, t) => a + spendOf(t), 0);
    return `<div class="pagehead"><button class="back" data-act="bq-back" aria-label="Back">${icon('back')}</button><div><div class="crumb">Budget · ${MON[+TF.bud.mo.slice(5) - 1]} ${TF.bud.mo.slice(0, 4)}</div><h1>${esc(TF.bud.title)}</h1></div></div>
      <div class="muted small" style="margin:0 0 10px">${plural(list.length, 'transaction')}${share ? '' : ` · spent ${money(sum, 0)}`} · newest first · one-offs not counted · <button class="linkbtn" data-act="bq-full">Open in History</button></div>
      <div class="card" style="padding:4px 12px"><table class="txlist"><tbody>${list.map(txRow).join('') || '<tr><td class="muted">None yet this month.</td></tr>'}</tbody></table></div>`;
  }
  const q = TF.q.trim().toLowerCase();
  const catOK = t => TF.cat === 'all' || (TF.cat === 'flag' ? !!t._flag : TF.cat.startsWith('g:') ? t._group === TF.cat.slice(2) : t._cat === TF.cat);
  const [tf, tt] = txBounds();
  const bk = BIZON();
  if (bk && TF.acct !== 'all' && (S.txns.find(t => t.acct === acctOf(TF.acct))?._book || 'home') !== BOOK) TF.acct = 'all';
  let list = S.txns.filter(t => t.pdate >= tf && t.pdate <= tt && (!bk || t._book === BOOK) && inAcct(t, TF.acct) && catOK(t) &&
    (TF.fees || TF.cat === 'fees.bank_fx' || t._cat !== 'fees.bank_fx') &&
    (!TF.trip || t._trip === TF.trip) && (!TF.oneoff || t._oneoff) &&
    (!q || (t._d.display + ' ' + (t.lines || []).join(' ') + ' ' + (t.cents / 100).toFixed(2) + ' ' + catName(t._cat) + ' ' + (t.note || '')).toLowerCase().includes(q)));
  const sorters = { new: (a, b) => (a.pdate < b.pdate ? 1 : a.pdate > b.pdate ? -1 : b.seq - a.seq), old: (a, b) => (a.pdate > b.pdate ? 1 : a.pdate < b.pdate ? -1 : a.seq - b.seq), big: (a, b) => a.cents - b.cents };
  list.sort(sorters[TF.sort]);
  const sum = list.reduce((s, t) => s + t.cents, 0);
  const catLabel = TF.cat === 'all' ? 'All categories' : TF.cat === 'flag' ? 'Needs review' : TF.cat.startsWith('g:') ? TF.cat.slice(2) + ' (all)' : catName(TF.cat);
  const catCol = TF.cat.startsWith('g:') ? gColor(TF.cat.slice(2)) : CFG.cats.has(TF.cat) ? catColor(TF.cat) : '--accent';
  const accts = Object.values(S.accounts).filter(a => !bk || bizSet().has(a.num) === (BOOK === 'biz'));
  return `${bk ? `<div class="range-line" style="margin-bottom:8px">${bookSeg()}</div>` : ''}<div class="filters">
    <div class="searchbox">${icon('search')}<input type="search" data-tf="q" placeholder="Search payee, amount, note…" value="${esc(TF.q)}"></div>
    <button class="catbtn" data-act="tx-cat" style="--c:var(${catCol})">${CFG.cats.has(TF.cat) ? gIcon(cat(TF.cat).group) : TF.cat.startsWith('g:') ? gIcon(TF.cat.slice(2)) : icon('overview')}${esc(catLabel)}</button>
    ${S.trips.length && FEAT('trips') ? `<span class="selx${TF.trip ? ' has' : ''}"><select data-tf="trip" aria-label="Trip"><option value="">Any trip or none</option>${S.trips.map(t => `<option value="${esc(t.id)}"${TF.trip === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>${TF.trip ? '<button class="clrx" data-act="tf-trip-clear" aria-label="Clear trip">×</button>' : ''}</span>` : ''}
  </div>
  <div class="chips" role="group" aria-label="Period" style="margin-bottom:8px">${[['tm', 'This month'], ['lm', 'Last month'], ['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months'], ['12m', '12 months'], ['all', 'All'], ['custom', 'Dates…']].map(([v, l]) => `<button class="chipbtn${TF.range === v ? ' on' : ''}" data-tset="range" data-v="${v}">${l}</button>`).join('')}</div>
  ${TF.range === 'custom' ? `<div class="custom-dates" style="margin-bottom:8px"><label class="small muted">From <input type="date" data-tfd="from" value="${tf}" min="${A.first}" max="${A.last}"></label><label class="small muted">To <input type="date" data-tfd="to" value="${tt}" min="${A.first}" max="${A.last}"></label></div>` : ''}
  <div class="range-line" style="margin-bottom:10px">
    ${accts.length > 1 || accts.some(a => cardHolders(a.num).length > 1) ? `<div class="seg"><button class="${TF.acct === 'all' ? 'on' : ''}" data-tset="acct" data-v="all">All</button>${acctButtons(accts, TF.acct, 'data-tset')}</div>` : ''}
    <div class="seg">${[['new', 'Newest'], ['old', 'Oldest'], ['big', 'Largest']].map(([v, l]) => `<button class="${TF.sort === v ? 'on' : ''}" data-tset="sort" data-v="${v}">${l}</button>`).join('')}</div>
  </div>
  <div class="muted small" style="margin:0 0 10px;display:flex;gap:14px;flex-wrap:wrap;align-items:center">${fdy(tf)} – ${fdy(tt)} · ${plural(list.length, 'transaction')}${share ? '' : ` · net ${money(sum)}`}
    <button class="linkbtn" data-act="sel-toggle">${SEL.on ? 'Cancel selecting' : 'Select several'}</button>${SEL.on ? ` <button class="linkbtn" data-act="sel-all">Select all shown</button> <button class="linkbtn" data-act="sel-none">Clear</button>` : ''}
    <label><input type="checkbox" data-tfc="oneoff"${TF.oneoff ? ' checked' : ''}> One-offs only</label>
    <label><input type="checkbox" data-tfc="fees"${TF.fees ? ' checked' : ''}> Show FX fee & rebate rows</label></div>
  <div class="card" style="padding:4px 12px"><table class="txlist${SEL.on ? ' selmode' : ''}"><tbody>
    ${(SEL.shown = list.slice(0, TF.limit).map(t => t.id), list.slice(0, TF.limit)).map(txRow).join('')}
  </tbody></table>
  ${list.length > TF.limit ? `<div class="more"><button class="iconbtn" data-act="more">Show more (${list.length - TF.limit} left)</button></div>` : ''}</div>
  ${SEL.on ? bulkBar('tx', selInfo()) : ''}`;
}
function openTx(id) {
  const t = S.txns.find(x => x.id === id);
  if (!t || !CFG) return;
  const acct = S.accounts[t.acct];
  const autoTrip = t.trip === undefined;
  openSheet(`<h3>${esc(t._d.display)}</h3>
    <div class="bigamt${t.cents > 0 ? ' in' : ''}">${share ? '•••' : (t.cents > 0 ? '+' : '') + money(Math.abs(t.cents), 2)}</div>
    ${t._class === 'transfer' || isPersonPay(t) || /^(pay anyone|transfer|internal transfer|osko)/i.test(t._full || '') ? '' : `<div style="margin:4px 0 10px">${webLink(t._d.display, t._d.town)}</div>`}
    <div class="kv">
      <div>Date</div><div>${fdy(t.pdate)}${t.pdate !== t.date ? ` (posted ${fdy(t.date)})` : ''}</div>
      <div>Account</div><div>${esc(acct ? acctLabel(acct) : maskAcct(t.acct))}${acct?.card && t.card ? ` · ${esc(holderName(t.acct, t.card))}` : ''}${t.src === 'interim' ? ' · interim statement' : ''}</div>
      <div>Statement text</div><div>${esc(t._full || '—')}</div>
      ${share ? '' : `<div>Balance after</div><div>${money(t.balance, 2)}</div>`}
      <div>Category</div><div>${chip(t._cat)}<div class="muted small">${esc(SRC[t._src] || '')}</div></div>
      <div>Payee key</div><div>${esc(t._d.mkey)}</div>
    </div>
    <div class="fieldlbl">Category</div><input type="hidden" id="tx-cat" value="${esc(t._cat)}"><div style="margin-top:4px"><button class="catbtn" id="tx-catbtn" data-act="tx-pickcat" style="--c:var(${catColor(t._cat)})">${gIcon(cat(t._cat)?.group)}${esc(catName(t._cat))}</button></div>
    <label class="fl chk"><input type="checkbox" id="tx-always"> Always use this category for this payee</label>
    <div id="tx-alwbox" class="alwbox hidden"><label class="fl">Text to match (shorten it to cover more payees)<input type="text" id="tx-alwtext" value="${esc(t._d.mkey)}" autocomplete="off" maxlength="60" data-k="${esc(t._okey)}" data-s="${t.cents < 0 ? 'o' : 'i'}"></label>
      <div id="tx-alwinfo">${alwInfoHtml(t._d.mkey, t.cents < 0 ? 'o' : 'i', t._okey)}</div>
      <label class="fl chk"><input type="checkbox" id="tx-alwalso"> Also change ones I chose before</label></div>
    <label class="fl trip-only">Trip <select id="tx-trip"><option value="__auto"${autoTrip ? ' selected' : ''}>Automatic${autoTrip ? ` (${t._trip ? esc(tripName(t._trip)) : 'none'})` : ''}</option>
      <option value=""${!autoTrip && !t.trip ? ' selected' : ''}>Not on a trip</option>
      ${S.trips.map(tr => `<option value="${esc(tr.id)}"${!autoTrip && t.trip === tr.id ? ' selected' : ''}>${esc(tr.name)}</option>`).join('')}</select></label>
    <label class="fl chk"><input type="checkbox" id="tx-oneoff"${t._oneoff ? ' checked' : ''}> One-off (left out of averages and charts)</label>
    <label class="fl">Note <input type="text" id="tx-note" value="${esc(t.note || '')}" maxlength="200" placeholder="Optional"></label>
    <div class="btns">${t.cat || t.trip !== undefined || t.oneoff !== undefined ? `<button class="iconbtn" data-act="tx-reset" data-id="${esc(t.id)}">Reset to automatic</button>` : ''}<button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="tx-save" data-id="${esc(t.id)}">Save</button></div>`);
}
async function saveTx(id) {
  const t = S.txns.find(x => x.id === id);
  const newCat = $('#tx-cat').value;
  const always = $('#tx-always').checked;
  const sign = t.cents < 0 ? 'o' : 'i';
  const text = always ? $('#tx-alwtext').value.trim() : '';
  let match = false;
  if (always && newCat && norm(text) !== norm(t._d.mkey)) {
    const m = matchInfo(text, sign, t._book);
    if (m.short || !m.payees.some(p => p.key === t._okey)) { $('#tx-alwinfo').innerHTML = alwInfoHtml(text, sign, t._okey); $('#tx-alwtext').focus(); return; }
    match = true;
    delete t.cat;
  } else if (newCat && (newCat !== t._cat || always)) {
    if (always) {
      S.overrides[t._okey] = { cat: newCat, sign: t.cents < 0 ? 'o' : 'i', created: new Date().toISOString() };
      for (const x of S.txns) if (x._okey === t._okey && x.cat && x.cat !== newCat) delete x.cat;
      delete t.cat;
    } else t.cat = newCat;
  }
  const trip = $('#tx-trip').value;
  if (trip === '__auto') delete t.trip; else t.trip = trip;
  const oneoff = $('#tx-oneoff').checked;
  if (oneoff !== t._oneoff) t.oneoff = oneoff;
  const note = $('#tx-note').value.trim();
  if (note) t.note = note; else delete t.note;
  if (match) { closeSheet(); return applyMatch(text, sign, newCat, $('#tx-alwalso').checked); }
  await persist();
  closeSheet();
  toast('Saved.');
  refresh();
}

// ---------------------------------------------------------------- trips
function tripStats(tr) {
  const tx = S.txns.filter(t => t._trip === tr.id && t._class === 'living');
  const total = tx.reduce((s, t) => s + spendOf(t), 0);
  const byC = new Map();
  for (const t of tx) byC.set(t._cat, (byC.get(t._cat) || 0) + spendOf(t));
  const ds = tx.map(t => t.pdate).sort();
  return { tx, total, cats: [...byC.entries()].sort((a, b) => b[1] - a[1]), first: ds[0], last: ds[ds.length - 1] };
}
function vTrips() {
  if (!CFG) return setupCard();
  const trips = [...S.trips].sort((a, b) => ((b.start || '9') < (a.start || '9') ? -1 : 1));
  return `${homeCard()}${tripSuggestCard()}
  <div class="card"><h2>Trips</h2><div class="sub">${placesReady() && S.settings.home ? `Card spending on the trip dates is tagged to the trip when it is ${S.settings.trip.km} km or more from home (${S.settings.trip.near} km on the first and last day), plus bookings like flights and accommodation. Bills, transfers and regular payments are left out. Each transaction keeps its own category, so trip fuel also counts in Fuel.` : 'Spending is tagged to a trip by date (Daily Debit card spending), and by trip-specific payees such as bookings. Each transaction keeps its own category, so trip fuel also counts in Fuel.'}</div>
    <button class="primary sm" data-act="trip-add">+ Add a trip</button>
    ${trips.map(tr => {
      const st = tripStats(tr);
      const days = tr.start ? dayNum(tr.end) - dayNum(tr.start) + 1 : null;
      return `<div class="trip">
      <div class="head"><div><div class="t">${esc(tr.name)}</div><div class="muted small">${tr.start ? `${fdy(tr.start)} – ${fdy(tr.end)} · ${days} days` : 'Various dates (matched by payee)'} · ${plural(st.tx.length, 'transaction')}</div></div><div style="font-weight:650">${share ? '' : money(st.total, 0)}</div></div>
      ${st.cats.length ? `<div class="muted small" style="margin-top:4px">${st.cats.slice(0, 5).map(([id, v]) => `${esc(catName(id))} ${share ? pct(v, st.total) : money(v, 0)}`).join(' · ')}</div>` : ''}
      <div class="acts"><button class="iconbtn" data-act="trip-tx" data-id="${esc(tr.id)}">Transactions</button><button class="iconbtn" data-act="trip-edit" data-id="${esc(tr.id)}">Edit</button>${tr.user ? `<button class="iconbtn danger" data-act="trip-del" data-id="${esc(tr.id)}">Delete</button>` : ''}</div>
    </div>`;
    }).join('') || '<p class="muted">No trips yet.</p>'}
  </div>`;
}
const placeName = p => (p ? `${p.name} ${p.st}` : '');
function homeCard(inSetup) {
  if (!placesReady()) return '';
  const h = S.settings.home, T = S.settings.trip, us = S.settings.usual || [];
  return `<div class="card"><h2>Home</h2>${inSetup ? '' : '<div class="sub">Trips are found from where you spend: away from home on several days.</div>'}
    <div class="setrow"><div><b>${h ? esc(placeName(h)) : 'Not set'}</b><div class="d">${h?.guessed ? 'Guessed from where you spend most often. Check it.' : h ? 'Your home' : 'Load statements, or choose it yourself.'}</div></div>
      <span>${h?.guessed ? '<button class="primary sm" data-act="home-ok">That’s right</button> ' : ''}<button class="iconbtn" data-act="home-change">Change</button></span></div>
    ${us.map((u, i) => `<div class="setrow"><div><b>${esc(placeName(u))}</b><div class="d">Another usual place (not a trip)</div></div><button class="iconbtn" data-act="usual-del" data-i="${i}">Remove</button></div>`).join('')}
    <div class="setrow"><div><b>A trip is</b><div class="d">Spending ${T.km} km or more from home (or overseas) on ${T.days} or more days. It ends when you spend near home in an in-person category, or after ${T.gap || 5} days with no spending away.</div></div><button class="iconbtn" data-act="trip-rules">Change</button></div>
    <p class="small"><button class="linkbtn" data-act="usual-add">+ Add another usual place</button> <span class="muted">such as a holiday house or a town you work in</span></p></div>`;
}
function tripJoinCard() {
  const J = A.joins || [];
  if (!J.length) return '';
  return `<div class="card"><h2>Join these trips? (${J.length})</h2><div class="sub">You didn't come home in between (no in-person spending near home, and fewer than ${S.settings.trip.gap || 5} days without spending away), so these look like one trip.</div>
    ${J.map((j, i) => `<div class="setrow" data-jn="${i}"><div><b>${j.names.map(esc).join(' + ')}</b><div class="d">As one trip: ${fdy(j.start)} – ${fdy(j.end)} · ${plural(dayNum(j.end) - dayNum(j.start) + 1, 'day')}. Keeps the name “${esc(j.names[0])}”; change it with Edit.</div></div>
      <span><button class="primary sm" data-act="join-ok">Join</button> <button class="iconbtn" data-act="join-no">Keep separate</button></span></div>`).join('')}</div>`;
}
function tripSuggestCard() {
  const sg = A.suggestions;
  if (!sg.length) return tripJoinCard();
  return `${tripJoinCard()}<div class="card"><h2>Possible trips (${sg.length})</h2><div class="sub">Days of card spending ${placesReady() && S.settings.home ? `${S.settings.trip.km} km or more from home` : 'away from your usual places'}. Nothing is tagged until you say OK.</div>
    ${sg.map((x, i) => `<div class="setrow" data-sg="${i}"><div><b>${esc(x.name)}</b><div class="d">${fdy(x.start)} – ${fdy(x.end)} · ${plural(x.days || dayNum(x.end) - dayNum(x.start) + 1, 'day')}${x.spend ? ` · ${money(x.spend, 0)} away` : ''}${x.towns?.length > 2 ? ` · ${esc(x.towns.slice(2, 6).join(', '))}` : ''}</div></div>
      <span><button class="primary sm" data-act="sg-ok">OK</button> <button class="iconbtn" data-act="sg-change">Change</button> <button class="iconbtn" data-act="sg-no">Not a trip</button></span></div>`).join('')}</div>`;
}
/** Choose a place from the built-in list of Australian places. */
function placeSheet(title, then) {
  PLACE_CB = then;
  openSheet(`<h3>${esc(title)}</h3>
    <label class="fl">Suburb or town <input type="search" id="place-q" placeholder="e.g. Toowong" autocomplete="off" autocapitalize="words"></label>
    <div id="place-list" class="placelist"><p class="small muted">Type the first few letters.</p></div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button></div>`);
  setTimeout(() => $('#place-q')?.focus(), 50);
}
let PLACE_CB = null, PLACE_HITS = [];
function placeList(q) {
  PLACE_HITS = q.trim().length >= 2 ? searchPlaces(q, 12) : [];
  $('#place-list').innerHTML = PLACE_HITS.length ? PLACE_HITS.map((p, i) => `<button class="placeb" data-act="place-pick" data-i="${i}">${esc(p.name)} <span class="muted">${esc(p.st)}</span></button>`).join('')
    : `<p class="small muted">${q.trim().length >= 2 ? 'No place found with that name.' : 'Type the first few letters.'}</p>`;
}
function tripRulesSheet() {
  const T = S.settings.trip;
  openSheet(`<h3>What counts as a trip</h3>
    <label class="fl">At least this far from home (km) <input type="number" id="tr-km" min="20" max="2000" step="10" value="${T.km}"></label>
    <label class="fl">On at least this many days <input type="number" id="tr-days" min="1" max="14" value="${T.days}"></label>
    <label class="fl">First and last day: at least (km) <input type="number" id="tr-near" min="5" max="500" step="5" value="${T.near}"></label>
    <label class="fl">A trip ends after this many days with no spending away <input type="number" id="tr-gap" min="1" max="30" value="${T.gap || 5}"></label>
    <p class="small muted">The first and last day count the drive there and back, such as fuel and lunch on the way. Phone, internet and other regular bills are never part of a trip.</p>
    <p class="small muted">A trip also ends when you spend near home (within ${T.near} km) in an <b>in-person</b> category, such as fuel or groceries. Bills, subscriptions and online shopping never end a trip. Choose which categories are in person in Settings → Your categories. Spending overseas always counts as away.</p>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="trip-rules-save">Save</button></div>`);
}
function tripForm(tr = {}) {
  openSheet(`<h3>${tr.id ? 'Edit trip' : 'Add a trip'}</h3>
    <label class="fl">Name <input type="text" id="trip-name" value="${esc(tr.name || '')}" placeholder="e.g. Fraser Island Jul 2027" maxlength="60"></label>
    ${tr.method === 'payee_match' ? '<p class="small muted">This trip is matched by payee, not by dates.</p>' : `<div style="display:flex;gap:10px;flex-wrap:wrap"><label class="fl">First day <input type="date" id="trip-start" value="${esc(tr.start || '')}"></label>
    <label class="fl">Last day <input type="date" id="trip-end" value="${esc(tr.end || '')}"></label></div>
    <p class="small muted">Daily Debit card spending between these dates is tagged to the trip, apart from home suburbs and bills (rego, insurance, storage).</p>`}
    <div class="err small" id="trip-err" style="color:var(--bad)"></div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="trip-save" data-id="${esc(tr.id || '')}">Save</button></div>`);
}
async function saveTrip(id) {
  const name = $('#trip-name').value.trim();
  const start = $('#trip-start')?.value, end = $('#trip-end')?.value;
  const existing = S.trips.find(t => t.id === id);
  if (!name) { $('#trip-err').textContent = 'Give the trip a name.'; return; }
  if ((!existing || existing.method !== 'payee_match') && (!start || !end || end < start)) { $('#trip-err').textContent = 'Choose a first and last day (last on or after first).'; return; }
  if (existing) { existing.name = name; if (start) { existing.start = start; existing.end = end; } }
  else S.trips.push({ id: 'trip.user_' + Date.now().toString(36), name, start, end, method: 'date_window', user: true });
  const after = TRIP_AFTER; TRIP_AFTER = null;
  if (after && !existing) { await persist(); return after(S.trips[S.trips.length - 1].id); }
  await persist(); closeSheet(); refresh();
}

// ---------------------------------------------------------------- recurring
function vRecurring() {
  if (!CFG) return setupCard();
  const live = A.recurring.filter(r => !r.ended && r.cls !== 'capital');
  const ended = A.recurring.filter(r => r.ended && r.cls !== 'capital');
  const rows = list => list.map(r => `<tr class="click" data-search="${esc(r.display)}"><td>${esc(r.display)}<div style="margin-top:3px">${chip(r.cat)}</div></td><td>${r.period}</td><td class="muted">${r.ended ? 'last ' + fdy(r.last) : fd(r.next)}</td><td class="n">${r.varies ? '~' : ''}${money(r.avg, 2)}${r.was && !share ? `<div class="muted small">was ${money(r.was, 2)}</div>` : ''}</td><td class="n">${money(r.perYear, 0)}</td></tr>`).join('');
  return `<div class="card"><h2>Recurring payments & subscriptions</h2>
    <div class="sub">Same payee, similar amount, regular interval, at least 3 times.</div>
    ${live.length ? `<table><thead><tr><th>Payee</th><th>Every</th><th>Next due</th><th class="n">Amount</th><th class="n">Per year</th></tr></thead><tbody>${rows(live)}</tbody></table>` : '<p class="muted">None found yet.</p>'}
  </div>
  ${ended.length ? `<div class="card"><h2>Stopped</h2><div class="sub">Not seen for more than two periods</div><table><tbody>${rows(ended)}</tbody></table></div>` : ''}`;
}

// ---------------------------------------------------------------- statements
function vStatements() {
  const st = [...S.statements].sort((a, b) => (a.to < b.to ? 1 : a.to > b.to ? -1 : a.acct < b.acct ? -1 : 1));
  const gaps = [];
  const byAcct = {};
  for (const s of S.statements) (byAcct[s.acct] ||= []).push(s);
  for (const [acct, list] of Object.entries(byAcct)) {
    list.sort((a, b) => (a.from < b.from ? -1 : 1));
    let end = list[0].to;
    for (let i = 1; i < list.length; i++) {
      if (dayNum(list[i].from) > dayNum(end) + 1) gaps.push(`${esc(acctLabel(S.accounts[acct] || { num: acct, product: '' }))}: missing ${fdy(isoFromDay(dayNum(end) + 1))} – ${fdy(isoFromDay(dayNum(list[i].from) - 1))}`);
      if (list[i].to > end) end = list[i].to;
    }
  }
  const lab = S.labels.length;
  return `<div class="drop" id="drop">
      <strong>Add statements</strong><br>
      <span class="small"><b>PDF statements or CSV downloads from any bank or credit card.</b> ING is read straight away; other banks are set up once with <b>your own AI chat</b>. PDF statements are the official record: where a PDF and a CSV cover the same dates, the PDF is used.</span><br>
      <button class="primary" data-act="pick" style="margin-top:10px">Choose files</button>
      <div class="small" style="margin-top:8px">Files are read on this device and not kept. Only the transactions are saved (encrypted). Large PDFs: add about 4 at a time.</div>
    </div>
    ${lastImport ? `<div class="card"><h2>Last upload</h2>${pendingAi().length ? waitNote() : ''}${lastImport.map((r, i) => resultRow(r, i)).join('')}</div>` : ''}
    ${!CFG ? setupCard() : ''}
    ${lab ? `<div class="card"><h2>Spreadsheet</h2><div class="sub">${esc(S.labelsInfo?.file || '')} · imported ${S.labelsInfo ? localDate(S.labelsInfo.imported) : ''}</div>
      <p class="small">${plural(lab, 'row')} · <b>${A.matched.toLocaleString('en-AU')}</b> matched to loaded transactions · ${(lab - A.matched).toLocaleString('en-AU')} waiting for their statements.</p></div>` : ''}
    ${S.txns.length ? doublesNote('stmts') : ''}
    ${gaps.length ? `<div class="note">⚠️ Gaps between statements:<br>${gaps.join('<br>')}</div>` : ''}
    <div class="card"><h2>Statements loaded</h2><div class="sub">Newest first</div>
    ${st.length ? `<table><thead><tr><th>Period</th><th>Account</th><th class="n">Txns</th><th></th></tr></thead><tbody>
      ${st.map(s => `<tr><td>${fdy(s.from)} – ${fdy(s.to)}${s.interim ? ' <span class="tag">interim</span>' : ''}${s.csv ? ' <span class="tag">CSV</span>' : ''}<div class="muted small">Uploaded ${localDate(s.imported)} · ${s.checked ? 'balances verified ✓' : 'not verified'}${s.replaced ? ` · ${s.replaced} replaced by a newer statement` : ''}</div></td>
        <td>${esc(S.accounts[s.acct]?.nick || s.product)}<div class="muted small">${S.accounts[s.acct]?.csvOnly ? 'CSV' : maskAcct(s.acct)}</div></td><td class="n">${S.txns.filter(t => t.stmt === s.id).length}</td>
        <td class="n"><button class="iconbtn" data-act="del-stmt" data-id="${esc(s.id)}" aria-label="Remove statement">✕</button></td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">None yet.</p>'}
    </div>
    ${Object.keys(S.accounts).length ? `<div class="card"><h2>Your accounts</h2><div class="sub">Transfers between these are not spending</div>
      <table><tbody>${Object.values(S.accounts).map(a => `<tr><td>${esc(a.bank)} ${esc(a.product)}${a.nick ? ` · ${esc(a.nick)}` : ''}</td><td class="muted">${a.csvOnly ? 'CSV' : maskAcct(a.num)}</td><td class="n">${plural(S.txns.filter(t => t.acct === a.num).length, 'txn')}</td></tr>${cardHolders(a.num).length > 1 ? cardHolders(a.num).map(d => `<tr><td style="padding-left:22px">💳 ${esc(holderName(a.num, d))}<div class="muted small">Cardholder · card ending ${esc(d)}</div></td><td></td><td class="n"><button class="iconbtn" data-act="holder-name" data-k="${esc(`${a.num}|${d}`)}">Name</button></td></tr>`).join('') : ''}`).join('')}</tbody></table>${Object.values(S.accounts).some(a => cardHolders(a.num).length > 1) ? '<p class="muted small">A shared card has a line for each cardholder. Name them (e.g. “Sam’s card”) and pick them in the account buttons on Overview and History.</p>' : ''}</div>` : ''}`;
}

// PDF reading. Runs pdf.js on the main thread (no background worker): statements are
// small, and this avoids worker start-up problems seen in iPad Safari. Every step has a
// time limit so a stall becomes a clear error instead of an endless spinner.
let pdfjs = null;
function withTimeout(promise, ms, step) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`Timed out while ${step} (after ${Math.round(ms / 1000)} s).`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}
async function loadPdfjs(stage) {
  if (pdfjs) return pdfjs;
  stage('Loading the PDF reader');
  const [lib, worker] = await withTimeout(Promise.all([
    import('../vendor/pdfjs/pdf.min.mjs'),
    import('../vendor/pdfjs/pdf.worker.min.mjs'),
  ]), 60000, 'loading the PDF reader');
  globalThis.pdfjsWorker = worker; // pdf.js then uses this on the main thread instead of starting a worker
  lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  pdfjs = lib;
  return pdfjs;
}
async function readPdf(file, stage) {
  const lib = await loadPdfjs(stage);
  stage('Opening the file');
  const data = new Uint8Array(await withTimeout(file.arrayBuffer(), 60000, 'opening the file (if it is in iCloud, download it in Files first)'));
  stage('Reading the PDF');
  const task = lib.getDocument({
    data, isEvalSupported: false, enableXfa: false, disableFontFace: true, useWasm: false,
    isOffscreenCanvasSupported: false, isImageDecoderSupported: false, useWorkerFetch: false, stopAtErrors: false,
  });
  try {
    const doc = await withTimeout(task.promise, 30000, 'reading the PDF structure');
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      stage(`Reading page ${i} of ${doc.numPages}`);
      const p = await withTimeout(doc.getPage(i), 20000, `opening page ${i}`);
      const tc = await withTimeout(p.getTextContent(), 20000, `reading text on page ${i}`);
      pages.push({ items: tc.items.filter(it => 'str' in it).map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width })) });
    }
    return pages;
  } finally {
    task.destroy().catch(() => {});
  }
}

/** Things other than transactions that use a category (payee choices, texts, rules, budget). */
function catRefs(id) {
  const c = S.config || {};
  return Object.values(S.overrides).some(o => o.cat === id) || (S.matches || []).some(m => m.cat === id) || Object.values(S.guesses || {}).some(g => g.cat === id) ||
    (c.rules || []).some(r => r.category_id === id) || S.labels.some(l => l.cat === id) || S.budget?.set?.[id] != null;
}
/** Move everything that uses category `from` to category `to`, so `from` can be deleted. */
function moveCat(from, to) {
  for (const o of Object.values(S.overrides)) if (o.cat === from) o.cat = to;
  for (const m of S.matches || []) if (m.cat === from) m.cat = to;
  for (const g of Object.values(S.guesses || {})) if (g.cat === from) g.cat = to;
  for (const t of S.txns) if (t.cat === from) t.cat = to;
  for (const l of S.labels) if (l.cat === from) l.cat = to;
  const c = S.config;
  for (const r of [...(c.rules || []), ...(c.fallback_rules || []), ...(c.oneoff_rules || [])]) { if (r.category_id === from) r.category_id = to; if (r.cat === from) r.cat = to; }
  const tt = c.trip_tagging;
  if (tt?.never_tag_categories) tt.never_tag_categories = [...new Set(tt.never_tag_categories.map(x => (x === from ? to : x)))];
  for (const r of c.rollups || []) for (const k of ['includes', 'excludes']) if (r[k]) r[k] = [...new Set(r[k].map(x => (x === from ? to : x)))];
  const set = S.budget?.set;
  if (set && set[from] != null) { if (cat(to)?.cls === 'living') set[to] = (set[to] || 0) + set[from]; delete set[from]; } // only spending has a budget
  if (S.settings.bcHide) S.settings.bcHide = S.settings.bcHide.filter(x => x !== from);
  if (S.settings.inPerson) delete S.settings.inPerson[from];
}
/** Categories whose names say investment or trading but aren't Capital, so they count as spending or income. */
const CAP_RE = /invest|\btrad(e|es|ing)\b|\bshares?\b|\bstocks?\b|crypto|bitcoin|\betfs?\b|\bsuper\b|superannuation|brokerage/i;
const capWrong = () => (CFG ? [...CFG.cats.values()].filter(c => c.cls !== 'capital' && c.cls !== 'transfer' && CAP_RE.test(`${c.name} ${c.id} ${c.group}`)) : []);

// Search boxes that filter a list in place (Settings → payee choices and "Always for" texts).
const LQ = {};
const lqHide = (id, text) => (LQ[id] && !text.toLowerCase().includes(LQ[id].trim().toLowerCase()) ? ' hidden' : '');
function listSearch(id, ph, n) {
  if (n < 6) return '';
  return `<div class="searchbox listq">${icon('search')}<input type="search" data-lq="${id}" placeholder="${esc(ph)}" value="${esc(LQ[id] || '')}" autocomplete="off"></div><div class="small muted" id="${id}-n" style="margin:0 0 6px">${lqCount(id, n)}</div>`;
}
const lqCount = (id, n, shown) => (LQ[id]?.trim() ? `Showing ${shown ?? '…'} of ${n}` : `${n} in all`);
function lqApply(id) {
  const q = (LQ[id] || '').trim().toLowerCase();
  const rows = [...document.querySelectorAll(`#${id} > tr`)];
  let shown = 0;
  for (const r of rows) { const hit = !q || (r.dataset.s || '').includes(q); r.hidden = !hit; if (hit) shown++; }
  const el = document.getElementById(id + '-n');
  if (el) el.textContent = q ? `Showing ${shown} of ${rows.length}` : `${rows.length} in all`;
}

// A clear (✕) button for every text and search box, added as boxes appear. Not for passphrases or numbers.
function addClears(root = document) {
  for (const el of root.querySelectorAll('input[type=search], input[type=text]:not([readonly]), textarea')) {
    if (el.dataset.clr) continue;
    el.dataset.clr = '1';
    const w = document.createElement('span');
    w.className = 'clr' + (el.tagName === 'TEXTAREA' ? ' ta' : '');
    el.parentNode.insertBefore(w, el);
    w.appendChild(el);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'clrx'; b.tabIndex = -1; b.setAttribute('aria-label', 'Clear'); b.textContent = '×';
    w.appendChild(b);
    const sync = () => w.classList.toggle('has', !!el.value);
    el.addEventListener('input', sync);
    sync();
    b.addEventListener('pointerdown', e => e.preventDefault()); // keep the keyboard up
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      el.value = '';
      sync();
      el.focus();
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
}
new MutationObserver(() => addClears()).observe(document.documentElement, { childList: true, subtree: true });
const EDIT_KEYS = ['cat', 'trip', 'oneoff', 'note'];
/** Transactions that look counted twice: the same transaction in two statements that both cover its date.
 * Each statement lists every transaction for its dates, so a match across two overlapping statements is a copy. */
function findDoubles() {
  const stm = new Map(S.statements.map(x => [x.id, x]));
  const covers = (st, d) => st && d >= st.from && d <= st.to;
  const groups = new Map();
  for (const t of S.txns) { const k = t.acct + '|' + t.cents; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const pairs = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const cand = [];
    // Sorted by date, so each transaction is only compared with others a few days either side.
    g.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    const dn = g.map(t => dayNum(t.date));
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length && dn[j] - dn[i] <= 3; j++) {
      const a = g[i], b = g[j];
      if (a.stmt === b.stmt) continue;
      const sa = stm.get(a.stmt), sb = stm.get(b.stmt);
      const both = a.src === 'interim' && b.src === 'interim';
      const gap = Math.abs(dayNum(a.date) - dayNum(b.date));
      if (gap > (both ? 3 : 0)) continue;
      if (!covers(sa, b.date) || !covers(sb, a.date)) continue;
      const same = txText(a) === txText(b);
      if (!same && !both) continue;
      cand.push({ a, b, same, gap, both });
    }
    cand.sort((x, y) => y.same - x.same || x.gap - y.gap);
    const used = new Set();
    for (const c of cand) {
      if (used.has(c.a) || used.has(c.b)) continue;
      used.add(c.a); used.add(c.b);
      // Keep the copy from the newer statement (later end date, then loaded later).
      const sa = stm.get(c.a.stmt), sb = stm.get(c.b.stmt);
      const aNewer = sa.to > sb.to || (sa.to === sb.to && (sa.imported || '') > (sb.imported || ''));
      const keep = aNewer ? c.a : c.b, drop = aNewer ? c.b : c.a;
      pairs.push({ keep, drop, sure: c.both });
    }
  }
  return pairs.sort((x, y) => (x.drop.date < y.drop.date ? 1 : -1));
}
// The double-count check only depends on which transactions and statements exist, not on
// categories or notes, so it is recomputed only when those change (imports, deletes, restores).
const dblKey = () => `${S.txns.length}|${S.statements.length}|${S.txns.reduce((m, t) => Math.max(m, t.seq || 0), 0)}|${S.statements.map(x => x.id).join(',').length}`;
let DBLK = '';
const doubles = () => { const k = dblKey(); if (!DBL || k !== DBLK) { DBL = findDoubles(); DBLK = k; } return DBL; };
function doublesSheet() {
  const P = doubles();
  if (!P.length) { toast('No transactions counted twice ✓'); return; }
  const stLabel = id => { const x = S.statements.find(q => q.id === id); return x ? `${x.interim ? 'update' : 'statement'} to ${fdy(x.to)}` : 'removed statement'; };
  openSheet(`<h3>Counted twice?</h3>
    <p class="small">Each of these appears in two statements that both cover its date. Ticked ones will be removed; the copy from the newer statement stays. Your category, trip, one-off and note move to the copy that stays.</p>
    <div class="dbl">${P.map((p, i) => `<label class="dblrow"><input type="checkbox" data-dbl="${i}"${p.sure ? ' checked' : ''}><span><b>${esc(p.drop._d.display)}</b> <span class="muted small">${fd(p.drop.date)} ${p.drop.date.slice(0, 4)}${p.keep.date !== p.drop.date ? ` (stays: ${fd(p.keep.date)})` : ''}</span><div class="muted small">From the ${esc(stLabel(p.drop.stmt))}; the ${esc(stLabel(p.keep.stmt))} has it too${p.sure ? '' : ' · check this one'}</div></span><b class="num">${share ? '' : money(Math.abs(p.drop.cents))}</b></label>`).join('')}</div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="dbl-fix">Remove ticked</button></div>`);
}
function doublesNote(where) {
  const P = doubles();
  if (!P.length) return where === 'stmts' ? '<div class="small muted" style="margin-top:8px">Checked: no transactions counted twice ✓</div>' : '';
  return `<div class="note"><span>⚠️ ${plural(P.length, 'transaction')} (${share ? '' : money(P.reduce((a, p) => a + Math.abs(p.drop.cents), 0), 0)}) may be counted twice, from statements that overlap.</span><button class="linkbtn" data-act="dbl-open">Check</button></div>`;
}
const txText = t => (t.lines || []).join(' ').toUpperCase().replace(/\s+/g, ' ').trim();
/** The same transaction in another copy of a statement: same amount, date within 3 days; same text first, then nearest date. */
function sameTx(t, list) {
  const c = list.filter(x => x.cents === t.cents && Math.abs(dayNum(x.date) - dayNum(t.date)) <= 3);
  const txt = txText(t);
  c.sort((a, b) => (txText(b) === txt) - (txText(a) === txt) || Math.abs(dayNum(a.date) - dayNum(t.date)) - Math.abs(dayNum(b.date) - dayNum(t.date)));
  return c[0] || null;
}
/** Add a parsed statement to the state. Returns a message, or throws. */
function addStatement(r, fileName) {
  const h = r.header;
  const acct = h.accountNumber || 'unknown';
  const interim = !!h.interim;
  if (!interim && S.statements.some(s => s.acct === acct && s.from === h.from && s.to === h.to && !s.interim)) {
    return { skip: true, msg: `Already loaded: ${h.product || 'Account'} ${maskAcct(acct)}, ${fdy(h.from)} – ${fdy(h.to)}${interim ? ' (interim)' : ''}. Nothing changed.` };
  }
  S.accounts[acct] ||= { num: acct, product: h.product || 'Account', bank: h.bank || '', bsb: h.bsb || '' };
  const nick = /^\d+\.\s*(.+)$/.exec(r.sections?.[0] || '');
  if (nick) S.accounts[acct].nick = nick[1].trim();
  else if (!S.accounts[acct].nick && S.settings.nicknames[acct]) S.accounts[acct].nick = S.settings.nicknames[acct];
  const sid = `${acct}|${h.from}|${h.to}${interim ? '|interim' : ''}`;
  const ids = new Set(S.txns.map(t => t.id));
  let seq = S.txns.reduce((m, t) => Math.max(m, t.seq || 0), 0);
  const quarterlyCovers = d => S.statements.some(s => s.acct === acct && !s.interim && !s.csv && d >= s.from && d <= s.to);
  // An interim statement (transaction update) is a complete list for its dates, and can be loaded again later
  // with newer lines. The newest one for an account wins for its dates; an older one only fills days no newer one covers.
  const newer = interim ? S.statements.filter(s => s.acct === acct && s.interim && s.to > h.to) : [];
  const newerCovers = d => newer.some(s => d >= s.from && d <= s.to);
  // A quarterly statement, or a newer transaction update, replaces interim transactions for the same account and dates.
  // A PDF statement always takes priority over CSV rows for the same account and dates.
  const replaced = S.txns.filter(t => t.acct === acct && t.date >= h.from && t.date <= h.to && (t.src === 'csv' || (t.src === 'interim' && !(interim && (newerCovers(t.date) || quarterlyCovers(t.date))))));
  const before = new Set(replaced.map(t => t.id));
  if (replaced.length) {
    const gone = new Set(replaced);
    S.txns = S.txns.filter(t => !gone.has(t));
    for (const t of replaced) ids.delete(t.id);
    for (const s of S.statements) if ((s.interim || s.csv) && s.acct === acct && s.id !== sid) s.replaced = (s.replaced || 0) + replaced.filter(t => t.stmt === s.id).length;
  }
  if (interim) S.statements = S.statements.filter(s => s.id !== sid); // the same dates loaded again: the new copy takes its place
  let added = 0, covered = 0;
  const fresh = [];
  for (const t of r.txns) {
    if (interim && (quarterlyCovers(t.date) || newerCovers(t.date))) { covered++; continue; }
    const id = `${acct}|${t.date}|${t.receipt}|${t.cents}|${t.balance}`;
    if (ids.has(id)) continue;
    ids.add(id);
    const nt = { ...t, id, acct, stmt: sid, seq: ++seq };
    if (interim) nt.src = 'interim';
    S.txns.push(nt);
    fresh.push(nt);
    added++;
  }
  // Carry your edits across from replaced interim transactions (same amount, date within 3 days; same text first, then nearest date).
  let carried = 0;
  for (const old of replaced) {
    if (!EDIT_KEYS.some(k => old[k] !== undefined)) continue;
    const m = sameTx(old, fresh.filter(t => !t._carried));
    if (!m) continue;
    m._carried = true;
    for (const k of EDIT_KEYS) if (old[k] !== undefined) m[k] = old[k];
    carried++;
  }
  for (const t of fresh) delete t._carried;
  S.statements.push({ id: sid, acct, product: h.product || 'Account', from: h.from, to: h.to, count: r.txns.length, added, opening: h.opening, closing: h.closing, imported: new Date().toISOString(), file: fileName, checked: true, interim });
  const kept = fresh.filter(t => before.has(t.id)).length;
  if (replaced.length && kept === replaced.length && kept === fresh.length) {
    return { ok: true, msg: `${S.accounts[acct].nick || h.product || 'Account'} ${maskAcct(acct)} · ${fdy(h.from)} – ${fdy(h.to)} (interim) · already up to date, nothing changed.` };
  }
  return {
    ok: true,
    msg: `${S.accounts[acct].nick || h.product || 'Account'} ${maskAcct(acct)} · ${fdy(h.from)} – ${fdy(h.to)}${interim ? ' (interim)' : ''} · ${plural(r.txns.length, 'transaction')} · balances verified ✓` +
      (replaced.length ? `\nReplaced ${plural(replaced.length, 'transaction')} from an earlier ${replaced.every(t => t.src === 'csv') ? 'CSV file' : interim ? 'transaction update' : 'interim statement'} with the ${added} in this one (${added - kept} new or changed)${carried ? `; your changes to ${carried} carried across` : ''}.` : `\n${plural(added, 'transaction')} added.`) +
      (covered ? `\n${covered} already covered by ${newer.length ? 'a newer statement' : 'a quarterly statement'}, so skipped.` : ''),
  };
}

// ---------------------------------------------------------------- CSV files (v0.12)
const hashStr = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
const acctName = num => { const a = S.accounts[num]; return a ? `${a.card ? '💳 ' : ''}${a.nick || a.product || 'Account'}${a.csvOnly || a.card ? '' : ' ' + maskAcct(num)}` : num; };
/** Add rows read from a CSV file. PDF statements win: rows on dates a PDF already covers for this account are skipped. */
function addCsv(r, acct, fileName, label) {
  const pdfCovers = d => S.statements.some(s => s.acct === acct && !s.csv && d >= s.from && d <= s.to);
  // Wrong account? Where a PDF covers the same dates, most rows should line up with its transactions exactly.
  const overlap = r.txns.filter(t => pdfCovers(t.date));
  if (overlap.length >= 5 && r.hasBalance) {
    const keys = new Set(S.txns.filter(t => t.acct === acct && t.src !== 'csv').map(t => `${t.date}|${t.cents}|${t.balance}`));
    const hits = overlap.filter(t => keys.has(`${t.date}|${t.cents}|${t.balance}`)).length;
    if (hits < overlap.length / 2) return { ok: false, msg: `This file doesn't match the statements already loaded for ${acctName(acct)}: only ${hits} of ${overlap.length} transactions on the same dates line up. Was the right account chosen? Nothing was added.` };
  }
  const sid = `${acct}|${r.from}|${r.to}|csv|${Date.now().toString(36)}`;
  const ids = new Set(S.txns.map(t => t.id));
  let seq = S.txns.reduce((m, t) => Math.max(m, t.seq || 0), 0);
  const occ = new Map();
  let added = 0, covered = 0, dup = 0;
  for (const t of r.txns) {
    if (pdfCovers(t.date)) { covered++; continue; }
    // The same row in a later download gets the same id, so loading overlapping files never counts it twice.
    const k = `${t.date}|${t.cents}|${txText(t)}`;
    const n = occ.get(k) || 0; occ.set(k, n + 1);
    const id = `${acct}|${t.date}|c${hashStr(k)}|${t.cents}|${t.balance ?? ''}|${n}`;
    if (ids.has(id)) { dup++; continue; }
    ids.add(id);
    const { row, ...rest } = t;
    S.txns.push({ ...rest, id, acct, stmt: sid, seq: ++seq, src: 'csv' });
    added++;
  }
  const head = `${acctName(acct)} · ${fdy(r.from)} – ${fdy(r.to)} · ${esc(label)}`;
  const check = r.hasBalance ? (r.problems.length ? `⚠️ ${plural(r.problems.length, 'balance problem')}` : 'balances verified ✓') : 'no balance column, so not verified';
  const extra = (r.bad?.length ? `\n${plural(r.bad.length, 'row')} without a readable date or amount skipped (first: row ${r.bad[0]}).` : '') + (covered ? `\n${plural(covered, 'row')} on dates your PDF statements already cover, so skipped (the PDF is the official record).` : '') + (dup ? `\n${plural(dup, 'row')} already loaded from an earlier file.` : '');
  if (!added) return { skip: true, msg: `${head} · nothing new to add.${extra}` };
  S.statements.push({ id: sid, acct, product: S.accounts[acct]?.product || 'Account', from: r.from, to: r.to, count: r.txns.length, added, imported: new Date().toISOString(), file: fileName, checked: r.hasBalance && !r.problems.length, csv: true, layout: label });
  return { ok: true, msg: `${head} · ${plural(added, 'transaction')} added · ${check}${extra}` };
}

/** Ask which columns hold what, with a live preview. Resolves to a layout, or null if cancelled. */
function csvLayoutSheet(rows, L, fileName) {
  return new Promise(res => {
    const n = Math.max(...rows.slice(0, 30).map(r => r.length));
    const cols = [...Array(n).keys()];
    const draw = () => {
      const label = c => (L.header ? rows[0][c] || `Column ${c + 1}` : `Column ${c + 1}${rows[0][c] ? ` (${rows[0][c].slice(0, 16)})` : ''}`);
      const sel = (id, v, none) => `<select id="${id}">${none ? `<option value="">${none}</option>` : ''}${cols.map(c => `<option value="${c}"${v === c ? ' selected' : ''}>${esc(label(c))}</option>`).join('')}</select>`;
      const split = L.amount == null;
      const r = readRows(rows, L);
      const prev = r.ok ? r.txns.slice(-6).reverse() : [];
      openSheet(`<h3>Set up this CSV</h3>
        <p class="small muted">${esc(fileName)} · ${plural(rows.length - (L.header ? 1 : 0), 'row')}. Match the columns once; the app remembers this layout for files that look the same.</p>
        <div class="csvform">
          <label class="chk"><input type="checkbox" id="cl-h"${L.header ? ' checked' : ''}> First row is headings</label>
          <label>Date ${sel('cl-date', L.date)}</label>
          <label>Date format <select id="cl-fmt">${[['dmy', 'Day/month/year'], ['mdy', 'Month/day/year'], ['ymd', 'Year-month-day']].map(([v, l]) => `<option value="${v}"${L.dateFmt === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Description ${sel('cl-desc', L.desc[0])}</label>
          <label>Add to description ${sel('cl-desc2', L.desc[1] ?? null, 'Nothing')}</label>
          <label>Amounts <select id="cl-mode"><option value="one"${split ? '' : ' selected'}>One column (minus = money out)</option><option value="split"${split ? ' selected' : ''}>Separate money out and money in</option></select></label>
          ${split ? `<label>Money out ${sel('cl-dr', L.debit, 'None')}</label><label>Money in ${sel('cl-cr', L.credit, 'None')}</label>` : `<label>Amount ${sel('cl-amt', L.amount)}</label>`}
          <label>Balance ${sel('cl-bal', L.balance, 'No balance column')}</label>
          <label class="chk"><input type="checkbox" id="cl-flip"${L.flip ? ' checked' : ''}> Spending shows as a positive number (flip signs)</label>
        </div>
        <h4>Preview: newest ${prev.length}</h4>
        ${r.ok ? `<table class="txlist csvprev"><tbody>${prev.map(t => `<tr><td>${fd(t.date)}<div class="small">${t.date.slice(0, 4)}</div></td><td>${esc(t.lines.join(' '))}</td><td class="n${t.cents > 0 ? ' in' : ''}">${t.cents > 0 ? '+' : ''}${money(Math.abs(t.cents), 2)}</td></tr>`).join('')}</tbody></table>
          <p class="small ${r.hasBalance && r.problems.length ? 'err' : 'muted'}">${plural(r.txns.length, 'transaction')}, ${fdy(r.from)} – ${fdy(r.to)}${r.bad.length ? ` · ${plural(r.bad.length, 'row')} skipped (no date or amount)` : ''} · ${r.hasBalance ? (r.problems.length ? `⚠️ balances don't add up on ${plural(r.problems.length, 'row')}: check the amount and balance columns, or flip signs` : 'balances add up ✓') : 'no balance column, so the app can\'t check nothing is missing'}</p>
          <p class="small muted">Check: money you spent shows without a +, money in shows +.</p>` : `<p class="err small">${esc(r.error)}</p>`}
        <p class="small muted">Not sure which column is which? <button class="linkbtn small" id="cl-ai">Ask an AI to fill this in</button> (it sees a masked sample only).</p>
        <div class="btns"><button class="iconbtn" id="cl-cancel">Cancel</button><button class="primary" id="cl-ok"${r.ok ? '' : ' disabled'}>Use this layout</button></div>`);
      $('#cl-cancel').onclick = () => { closeSheet(); res(null); };
      $('#cl-ai').onclick = async () => {
        const got = await aiFormatSheet({
          type: 'csv', file: fileName, sample: maskedCsvSample(rows),
          test: fmt => {
            const L2 = csvLayoutOf(fmt), r2 = readRows(rows, L2);
            if (!r2.ok) return { ok: false, errors: [r2.error] };
            if (r2.hasBalance && r2.problems.length) return { ok: false, errors: r2.problems.slice(0, 3) };
            return { ok: true, L: L2, n: r2.txns.length, from: r2.from, to: r2.to, preview: r2.txns.slice(-5).reverse(), check: r2.hasBalance ? 'Balances add up on every line ✓' : 'No balance column, so the app can\'t prove nothing is missing' };
          },
        });
        if (got) { Object.assign(L, got.out.L, { name: got.fmt.name, card: got.fmt.card || undefined }); }
        draw();
      };
      $('#cl-ok').onclick = () => { closeSheet(); res(L); };
      $('#sheet-card').onchange = e => {
        if (!$('#cl-h')) return; // another step is showing in the sheet
        const v = id => { const x = $('#' + id); return x && x.value !== '' ? +x.value : null; };
        L.header = $('#cl-h').checked; L.flip = $('#cl-flip').checked; L.dateFmt = $('#cl-fmt').value;
        L.date = v('cl-date'); L.desc = [v('cl-desc'), v('cl-desc2')].filter(x => x != null);
        if (e.target.id === 'cl-mode') {
          if (e.target.value === 'split') { L.amount = null; L.debit ??= cols.find(c => c !== L.date && c !== L.balance) ?? 0; L.credit ??= L.debit; }
          else { L.amount = L.debit ?? cols.find(c => c !== L.date) ?? 0; L.debit = L.credit = null; }
        } else if (L.amount != null) L.amount = v('cl-amt');
        else { L.debit = v('cl-dr'); L.credit = v('cl-cr'); }
        L.balance = v('cl-bal');
        draw();
      };
    };
    draw();
  });
}

/** Which account the CSV belongs to (CSV files rarely say). Resolves to an account number, or null. */
function csvAccountSheet(def, fileName, ing) {
  return new Promise(res => {
    const accts = Object.values(S.accounts);
    const pick = def && S.accounts[def] ? def : accts.length === 1 && ing ? accts[0].num : '';
    openSheet(`<h3>Which account is this?</h3>
      <p class="small muted">${esc(fileName)}. CSV files usually don't include the account number, so choose it once; next time this one is ticked for you.${ing ? ' For an ING file, choose the same account as its PDF statements.' : ''}</p>
      <div class="csvacct">${accts.map(a => `<label class="chk"><input type="radio" name="csva" value="${esc(a.num)}"${a.num === pick ? ' checked' : ''}> ${esc(acctName(a.num))}${a.bank ? ` <span class="muted small">${esc(a.bank)}</span>` : ''}</label>`).join('')}
      <label class="chk"><input type="radio" name="csva" value=""${pick ? '' : ' checked'}> A new account</label></div>
      <div id="csva-new"${pick ? ' hidden' : ''}><input type="text" id="csva-name" placeholder="Name, e.g. CommBank Everyday" autocomplete="off"><input type="text" id="csva-bank" placeholder="Bank (optional)" autocomplete="off"><input type="text" id="csva-num" inputmode="numeric" placeholder="Account number (optional)" autocomplete="off"></div>
      <div class="err small" id="csva-err"></div>
      <div class="btns"><button class="iconbtn" id="csva-cancel">Cancel</button><button class="primary" id="csva-ok">Continue</button></div>`);
    $('#sheet-card').onchange = e => { if (e.target.name === 'csva') $('#csva-new').hidden = !!e.target.value; };
    $('#csva-cancel').onclick = () => { closeSheet(); res(null); };
    $('#csva-ok').onclick = () => {
      const v = document.querySelector('input[name=csva]:checked')?.value;
      if (v) { closeSheet(); res(v); return; }
      const name = $('#csva-name').value.trim();
      if (!name) { $('#csva-err').textContent = 'Give the account a name.'; return; }
      const digits = $('#csva-num').value.replace(/\D/g, '');
      let num = digits || 'csv-' + Date.now().toString(36);
      if (S.accounts[num]) num += '-' + Date.now().toString(36).slice(-3);
      S.accounts[num] = { num, product: name, nick: name, bank: $('#csva-bank').value.trim(), bsb: '', csvOnly: !digits };
      closeSheet(); res(num);
    };
  });
}

async function importCsv(f, stage) {
  stage('Reading CSV');
  const rows = parseCSV(await f.text());
  if (rows.length < 2) return { ok: false, status: 'notstmt', msg: 'This CSV file has no transactions in it. Nothing was loaded.' };
  const facts = csvFacts(rows);
  if (!csvLooksLikeTransactions(facts)) return { ok: false, status: 'notstmt', msg: `This CSV doesn't look like a list of bank transactions: ${Math.round((1 - Math.min(facts.dates, facts.money)) * 100)}% of its rows have no date or no amount. Nothing was loaded.` };
  const ing = isIngLog(rows);
  const sig = signature(rows);
  const saved = (S.settings.csvLayouts ||= {});
  hideToast();
  let L = ing ? { ...ING_LAYOUT, acct: saved[sig]?.acct } : saved[sig] ? { ...saved[sig] } : null;
  if (!L) { L = await csvLayoutSheet(rows, guessLayout(rows), f.name); if (!L) return { skip: true, msg: 'Cancelled: the columns weren\'t set up.' }; }
  const acct = await csvAccountSheet(L.acct, f.name, ing);
  if (!acct) return { skip: true, msg: 'Cancelled: no account chosen.' };
  L.acct = acct;
  if (L.card && S.accounts[acct]) S.accounts[acct].card = true;
  stage(`Checking ${plural(rows.length - 1, 'row')}`);
  await new Promise(r => setTimeout(r, 30));
  const r = readRows(rows, L);
  if (!r.ok) return { ok: false, status: 'problem', msg: `${r.error} Nothing was loaded.` };
  if (r.problems.length) {
    hideToast();
    if (!(await confirmBox('Balances don\'t add up', `${plural(r.problems.length, 'row')} in this file don't add up with the balance column. First: ${esc(r.problems[0])}<br><br>Some transactions may be missing from the file. Load it anyway?`, 'Load anyway'))) return { ok: false, status: 'problem', msg: `Not loaded: balances didn't add up on ${plural(r.problems.length, 'row')}. First: ${r.problems[0]}` };
  }
  const body = rows.length - (L.header ? 1 : 0);
  if (r.bad.length > body * 0.25) {
    hideToast();
    if (!(await confirmBox('Many rows couldn\'t be read', `${r.bad.length} of ${body} rows have no readable date or amount (first: row ${r.bad[0]}). The columns may be set up wrongly.<br><br>Load the ${plural(r.txns.length, 'row')} that could be read?`, 'Load anyway'))) return { ok: false, status: 'problem', msg: `Not loaded: ${r.bad.length} of ${body} rows had no readable date or amount.` };
  }
  saved[sig] = { ...L, name: L.name || (ing ? 'ING transaction log' : 'CSV') };
  stage(`Adding ${plural(r.txns.length, 'transaction')}`);
  return addCsv(r, acct, f.name, ing ? 'ING CSV' : 'CSV');
}

async function importFiles(files) {
  if (!files.length) return;
  if (DEMO) { toast('Not available in the demo. Exit demo to load your own statements.', 4000); return; }
  const results = [];
  toast(`<span class="spinner"></span>Starting…`, 0);
  for (const [n, f] of files.entries()) {
    const stage = msg => toast(`<span class="spinner"></span>${files.length > 1 ? `File ${n + 1} of ${files.length} · ` : ''}${esc(msg)}…`, 0);
    try {
      if (/\.csv$/i.test(f.name) || /csv|comma-separated/i.test(f.type)) { results.push({ file: f.name, ...(await importCsv(f, stage)) }); continue; }
      results.push({ file: f.name, ...(await readPdfFile(await readPdf(f, stage), f.name)) });
    } catch (e) {
      console.error(e);
      results.push({ file: f.name, ok: false, status: 'error', msg: `Could not read this ${/\.csv$/i.test(f.name) ? 'CSV' : 'PDF'}. ${e.message || e}\nTechnical detail: ${e.name || 'Error'}${e.stack ? ' · ' + String(e.stack).split('\n')[1]?.trim() : ''}` });
    }
  }
  for (const r of results) r.status ||= r.ok ? 'ok' : r.skip ? 'skip' : 'error';
  // Files from an earlier upload still waiting to be set up stay on the list.
  const waiting = pendingAi().map(x => x.r).filter(w => !results.some(r => r.file === w.file));
  lastImport = [...waiting, ...results];
  aiQ = { start: pendingAi().length, done: 0 };
  if (results.some(r => r.ok)) noteWork(0, true);
  try {
    await persist();
  } catch (e) {
    console.error(e);
    hideToast();
    toast(`The statements were read but could not be saved: ${esc(e.message || e)}`, 10000);
    refresh();
    return;
  }
  hideToast();
  refresh();
  const ok = results.filter(r => r.ok).length;
  if (results.some(r => !['ok', 'skip'].includes(r.status))) { showResults(results); return; }
  toast(ok ? `Loaded ${plural(ok, 'file')}.${A.unknown.length ? ` ${plural(A.unknown.length, 'payee')} to review.` : ''}` : 'No new statements loaded.', 4000);
}

/** Read a PDF that has been turned into text: what is it, and does it pass the checks? */
async function readPdfFile(pages, name) {
  const facts = pdfFacts(pages), kind = pdfKind(facts);
  if (kind === 'scanned') return { ok: false, status: 'scanned', msg: 'This PDF has no text in it, only pictures of pages (a scan, photo or screenshot), so it can\'t be read safely. Download the statement from internet banking as a PDF, or a CSV, instead. Nothing was loaded.' };
  const r = parseStatement(pages);
  if (r.ok) return addStatement(r, name);
  // Layouts you set up before (with an AI chat): the first one that reads the file and passes the balance check.
  for (const f of FMTS().filter(f => f.type === 'pdf')) {
    const r2 = parseWithFormat(pages, f.spec);
    if (!r2.ok) continue;
    const res = await loadWithFormat(r2, f, name);
    if (res) return { ...res, msg: `${res.msg}\nRead with your saved layout “${f.name}”.` };
  }
  const fix = { type: 'pdf', pages, bank: bankHint(pages) };
  if (kind === 'card') return { ok: false, status: 'card', fix, msg: 'This looks like a credit card statement the app hasn\'t seen before. Nothing was loaded. Tap Set up with your AI to teach the app this layout.' };
  if (kind === 'notstmt') return { ok: false, status: 'notstmt', fix, msg: `This doesn't look like a bank statement: no list of dated amounts was found${facts.pages > 1 ? ` on its ${facts.pages} pages` : ''}. Nothing was loaded.` };
  if (r.txns?.length) return { ok: false, status: 'problem', fix, msg: `${r.error}\nNothing from this file was loaded, and your existing data is unchanged. If this is a different bank's statement, or ING has changed its layout, tap Set up with your AI.` };
  return { ok: false, status: 'unknown', fix, msg: `${r.error || 'No transactions found.'}\nThe app reads ING statements and banks with a similar table. Nothing was loaded. Tap Set up with your AI to teach the app this layout.` };
}

// ---------------------------------------------------------------- layouts set up with an AI (v0.14)
const FMTS = () => (S.settings.formats ||= []);
/** Load a statement read with a saved layout: ask which account when the statement doesn't say. */
async function loadWithFormat(r, f, name) {
  if (!r.header.accountNumber) {
    hideToast();
    const acct = f.acct && S.accounts[f.acct] ? f.acct : await csvAccountSheet(f.acct, name, false);
    if (!acct) return null;
    f.acct = acct; r.header.accountNumber = acct;
  }
  f.used = new Date().toISOString();
  const res = addStatement(r, name);
  if (r.header.card && S.accounts[r.header.accountNumber]) S.accounts[r.header.accountNumber].card = true;
  return res;
}

/** Step by step: copy a masked sample to an AI chat, paste its reply, check it on the file. Resolves to { fmt, out } or null. */
function aiFormatSheet({ type, file, sample, test }) {
  return new Promise(res => {
    let retry = '', last = null;
    const draw = out => {
      openSheet(`<h3>Set up this layout with your AI</h3>
        <p class="small muted">${esc(file)}</p>
        <ol class="small fa-steps">
          <li><b>Copy the request.</b> It holds a <b>masked</b> sample of the file: names and payees become xxxx, account and card numbers ####, and the amounts are made up. Only the layout is shared.
            <details><summary>See exactly what's shared</summary><pre class="fmtsample">${esc(sample)}</pre></details></li>
          <li><b>Paste it into your own AI chat</b> (e.g. Gemini, ChatGPT, Claude) and send.</li>
          <li><b>Copy the AI's whole reply</b>, paste it below and tap <b>Check it</b>.</li>
        </ol>
        <button class="primary" id="fa-copy" style="width:100%">${retry ? 'Copy the follow-up for the AI' : 'Copy the request'}</button>
        <textarea id="fa-reply" rows="5" placeholder="Paste the AI's reply here" autocomplete="off" spellcheck="false"></textarea>
        <div id="fa-out">${out || ''}</div>
        <div class="btns"><button class="iconbtn" id="fa-cancel">Cancel</button><button class="primary" id="fa-check">Check it</button></div>
        <p class="small muted">The app itself never sends anything. The AI's reply is only a description of the layout: the app checks every part of it and loads nothing unless the balances add up. <button class="linkbtn small" data-act="help-open" data-h="formats">More help</button></p>`);
      $('#sheet-card').onchange = null;
      $('#fa-cancel').onclick = () => { closeSheet(); res(null); };
      $('#fa-copy').onclick = async () => {
        const text = fmtRequest(type, sample, retry);
        try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into the AI chat and send.', 4000); }
        catch { await saveFile(`layout-request-${localISO()}.txt`, text, 'text/plain', { title: 'Save the request', note: 'Copying was blocked. Save this text file, then open it and copy its text into the AI chat.' }); }
      };
      $('#fa-check').onclick = () => {
        const j = extractJson($('#fa-reply').value);
        let errs = null;
        if (!j.ok) errs = [j.error];
        else {
          const v = validateFormat(j.obj, type);
          if (!v.ok) errs = v.errors;
          else {
            const t = test(v.fmt);
            if (!t.ok) errs = t.errors;
            else { last = { fmt: v.fmt, out: t }; return drawOk(t); }
          }
        }
        retry = errs.join('\n');
        draw(`<div class="fa-bad"><b>That didn't work, so nothing was loaded.</b><ul class="small">${errs.slice(0, 5).map(e => `<li>${esc(e)}</li>`).join('')}</ul><p class="small">Tap <b>Copy the follow-up for the AI</b>: it tells the AI what went wrong. Paste its new reply above.</p></div>`);
      };
    };
    const drawOk = t => {
      openSheet(`<h3>It works ✓</h3>
        <p class="small muted">${esc(file)}</p>
        <div class="fa-good"><b>${plural(t.n, 'transaction')}, ${fdy(t.from)} – ${fdy(t.to)}</b><div class="small">${esc(t.check)}</div></div>
        <table class="txlist csvprev"><tbody>${t.preview.map(x => `<tr><td>${fd(x.date)}<div class="small">${x.date.slice(0, 4)}</div></td><td>${esc(x.lines.join(' '))}</td><td class="n${x.cents > 0 ? ' in' : ''}">${x.cents > 0 ? '+' : ''}${money(Math.abs(x.cents), 2)}</td></tr>`).join('')}</tbody></table>
        <p class="small muted">Check: spending shows without a +, money in shows +.</p>
        <label class="small">Name for this layout<input type="text" id="fa-name" value="${esc(last.fmt.name)}" maxlength="60" autocomplete="off"></label>
        <div class="btns"><button class="iconbtn" id="fa-cancel">Cancel</button><button class="primary" id="fa-save">Save layout and load</button></div>`);
      $('#fa-cancel').onclick = () => { closeSheet(); res(null); };
      $('#fa-save').onclick = () => { last.fmt.name = $('#fa-name').value.trim().slice(0, 60) || last.fmt.name; closeSheet(); res(last); };
    };
    draw();
  });
}

/** "Set up with your AI" on a file that didn't load. */
async function fmtFromResult(i) {
  const r0 = lastImport?.[i];
  if (!r0?.fix) return;
  const queued = aiQ.start >= 2;
  const pages = r0.fix.pages;
  const got = await aiFormatSheet({
    type: 'pdf', file: r0.file, sample: maskedPdfSample(pages),
    test: fmt => {
      const r = parseWithFormat(pages, fmt);
      if (!r.ok) return { ok: false, errors: (r.problems?.length ? r.problems.slice(0, 4) : [r.error]).filter(Boolean) };
      const ts = r.txns;
      return { ok: true, r, n: ts.length, from: r.header.from, to: r.header.to, preview: ts.slice(-5).reverse(), check: fmt.card ? 'Opening balance + transactions = closing balance ✓' : 'Balances add up on every line ✓' };
    },
  });
  if (!got) { if (queued && pendingAi().length) showResults(); return; }
  const f = { id: 'f' + Date.now().toString(36), type: 'pdf', name: got.fmt.name, spec: got.fmt, bank: got.fmt.bank || r0.fix.bank || '', from: got.out.from, created: new Date().toISOString() };
  // A bank that changed its layout: keep the old one too (older statements still use it) and tell them apart by date.
  const same = FMTS().filter(x => x.type === 'pdf' && ((f.bank && (x.bank || x.spec.bank || '').toLowerCase() === f.bank.toLowerCase()) || x.name.toLowerCase() === f.name.toLowerCase()));
  if (same.length && f.from) f.name = `${f.name.replace(/ \(from [^)]*\)$/, '')} (from ${monYear(f.from)})`;
  const res = await loadWithFormat(got.out.r, f, r0.file);
  if (!res) { if (queued && pendingAi().length) showResults(); return; }
  FMTS().push(f);
  lastImport[i] = { file: r0.file, status: res.ok ? 'ok' : res.skip ? 'skip' : 'error', ...res, msg: `${res.msg}\nLayout “${f.name}” saved: files like this load straight away from now on.` };
  aiQ.done++;
  // The other files still waiting: any the new layout reads (same bank) load now.
  let also = 0;
  for (const { r, i: j } of pendingAi()) {
    const r2 = parseWithFormat(r.fix.pages, f.spec);
    if (!r2.ok) continue;
    const res2 = await loadWithFormat(r2, f, r.file);
    if (!res2) continue;
    lastImport[j] = { file: r.file, status: res2.ok ? 'ok' : res2.skip ? 'skip' : 'error', ...res2, msg: `${res2.msg}\nRead with your new layout “${f.name}”.` };
    if (res2.ok) also++;
  }
  if (res.ok || also) noteWork(0, true);
  await persist();
  refresh();
  const left = pendingAi().length;
  const msg = `${res.ok ? `Loaded with the new layout “${esc(f.name)}”.` : esc(res.msg)}${also ? ` ${plural(also, 'more statement')} from the same bank loaded too.` : ''}`;
  if (queued) { showResults(); toast(msg, 4000); return; }
  toast(msg + (left ? ` ${plural(left, 'file')} still need${left === 1 ? 's' : ''} setting up.` : ''), 5000);
}

// ---------------------------------------------------------------- several files to set up at once (v0.15.7)
// Files that need an AI layout wait here (in memory only: the PDFs are never saved). One bank at a time:
// after each layout is saved, every waiting file is tried with it, so a bank's other statements load by themselves.
let aiQ = { start: 0, done: 0 };
const needsAi = r => !!r?.fix && !r.skipped && ['card', 'unknown', 'problem'].includes(r.status);
const pendingAi = () => (lastImport || []).map((r, i) => ({ r, i })).filter(x => needsAi(x.r));
/** Waiting files grouped by the bank they seem to be from (files with no bank name found are on their own). */
function aiGroups() {
  const g = new Map();
  for (const x of pendingAi()) { const k = x.r.fix.bank || 'file:' + x.i; if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
  return [...g.values()];
}
function aiSkip() {
  const grp = aiGroups()[0]; if (!grp) return;
  for (const { r } of grp) { r.skipped = true; r.msg = `Skipped: nothing loaded. You can set it up later from Statements → Last upload, or by loading it again.`; }
  showResults();
}
const qState = r => r.status === 'ok' ? ['✅', 'Loaded'] : needsAi(r) ? ['⏳', 'Needs setting up'] : r.skipped ? ['↩︎', 'Skipped'] : [STATUS[r.status]?.icon || '•', STATUS[r.status]?.title || ''];
/** The waiting list: what's done, what's next, one bank at a time. */
function showQueue() {
  const groups = aiGroups(), left = pendingAi().length, total = aiQ.done + groups.length;
  const next = groups[0]?.[0], skipped = (lastImport || []).filter(r => r.skipped).length;
  const inSetup = !SU().done;
  openSheet(`<h3>${left ? `${plural(left, 'statement')} to set up` : 'All done ✓'}</h3>
    <p class="small muted">${left
      ? `The app doesn't know ${groups.length === 1 ? 'this layout' : 'these layouts'} yet. Set up one bank at a time with <b>your own AI chat</b>: copy, paste into your AI, paste its reply back. Other statements from the same bank then load by themselves.`
      : `Every statement in this upload is ${skipped ? 'loaded or skipped' : 'loaded'}.${inSetup ? ' Next in setup: your categories, done once for all your statements together so they match.' : ''}`}</p>
    ${next ? `<div class="q-next"><div class="small"><b>Bank ${aiQ.done + 1} of ${total}</b>${next.r.fix.bank ? ` · ${esc(next.r.fix.bank)}` : ''}</div><div class="small muted">${esc(next.r.file)}${groups[0].length > 1 ? ` and ${plural(groups[0].length - 1, 'more file')} like it` : ''}</div>
      <button class="primary" data-act="q-next" data-i="${next.i}" style="width:100%;margin-top:8px">Set up bank ${aiQ.done + 1} of ${total} with your AI</button>
      <button class="linkbtn small" data-act="q-skip">Skip this bank for now</button></div>` : ''}
    <div class="q-list">${(lastImport || []).map(r => { const [ic, t] = qState(r); return `<div class="q-row${needsAi(r) ? ' wait' : ''}"><span aria-hidden="true">${ic}</span><div><b>${esc(r.file)}</b><div class="small muted">${esc(t)}${r.fix?.bank && needsAi(r) ? ` · ${esc(r.fix.bank)}` : ''}</div>${r.status !== 'ok' && (!needsAi(r) || r.status === 'problem') && !r.skipped ? `<div class="small">${esc(String(r.msg || '').split('\n')[0])}</div>` : ''}</div></div>`; }).join('')}</div>
    <div class="btns"><button class="iconbtn" data-act="help-open" data-h="formats">Help</button><button class="primary" id="res-ok">${left ? 'Finish later' : inSetup ? 'Continue setup' : 'OK'}</button></div>`);
  $('#res-ok').onclick = () => { closeSheet(); if (!left && inSetup) go('setup'); };
}
const waitNote = () => { const n = pendingAi().length, b = aiGroups().length; return `<div class="q-wait"><b>⏳ ${plural(n, 'statement')} still need${n === 1 ? 's' : ''} setting up</b>${b > 1 ? ` <span class="small muted">(${b} banks)</span>` : ''}<div class="small muted">Kept on this device only until the app is closed. If you close it first, just choose the files again.</div><div class="sbtns"><button class="primary sm" data-act="q-open">Continue setting up</button><button class="linkbtn small" data-act="q-skipall">Skip ${n === 1 ? 'it' : 'them'}</button></div></div>`; };
const resultRow = (r, i) => `<div class="fres ${r.status}"><div class="fres-h"><span aria-hidden="true">${STATUS[r.status]?.icon || '•'}</span><div><b>${esc(r.file)}</b><div class="small">${esc(STATUS[r.status]?.title || '')}</div></div></div><div class="small" style="white-space:pre-line">${esc(r.msg)}</div>${r.fix ? (r.status === 'notstmt' ? `<button class="linkbtn small" data-act="fmt-ai" data-i="${i}">It is a bank statement: set it up with your AI</button>` : `<button class="primary sm fa-btn" data-act="fmt-ai" data-i="${i}">Set up with your AI</button>`) : ''}</div>`;
/** After loading, when any file didn't go in cleanly: say what happened to each one. */
function showResults(results = lastImport || []) {
  if (aiQ.start >= 2) return showQueue();
  const good = results.filter(r => r.status === 'ok').length;
  openSheet(`<h3>${good ? `Loaded ${plural(good, 'file')}; ${plural(results.length - good, 'file')} need${results.length - good === 1 ? 's' : ''} a look` : 'Nothing was loaded'}</h3>
    <p class="small muted">Every file is checked before anything is saved. A file that fails the checks changes nothing.</p>
    ${results.map((r, i) => resultRow(r, i)).join('')}
    <div class="btns"><button class="iconbtn" data-act="help-open" data-h="files">How files are checked</button><button class="primary" id="res-ok">OK</button></div>`);
  $('#res-ok').onclick = closeSheet;
}

// ---------------------------------------------------------------- guided setup (v0.7)
const SU = () => (S.settings.setup ||= { done: true });
function setupSteps() {
  const su = SU();
  const list = [
    { id: 'pass', t: 'Passphrase', d: 'Done. It protects your data and opens your backups.', ok: true },
    { id: 'stmts', t: 'Add your bank statements', ok: S.statements.length > 0 && !pendingAi().length },
    { id: 'need', t: 'What do you need?', ok: !!su.need },
    { id: 'cats', t: 'Set up your categories', ok: !!su.cats },
    ...(FEAT('trips') ? [{ id: 'trips', t: 'Check your trips', ok: !!su.cats && (!!su.trips || (placesReady() && !A.suggestions.length && !S.settings.home?.guessed && S.txns.length > 0)) }] : []),
    { id: 'sort', t: 'Sort what’s left', ok: !!su.cats && (!!su.reviewDone || (!A.unknown.length && !A.guesses.length)) },
    { id: 'finish', t: 'Finish', ok: !!su.done },
  ];
  const st = list.map((x, i) => ({ ...x, n: i + 1 }));
  const cur = st.find(x => !x.ok)?.n || st.length;
  return { st, cur };
}
const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
function setupCardSmall() {
  const { st, cur } = setupSteps();
  return `<div class="card setup-mini"><div class="hrow"><div><h2>Finish setting up</h2><div class="sub">Step ${cur} of ${st.length}: ${esc(st[cur - 1].t)}</div></div><button class="primary sm" data-go="setup">Continue</button></div>
    <div class="dots">${st.map(s => `<span class="${s.ok ? 'ok' : s.n === cur ? 'cur' : ''}">${s.ok ? icon('check') : s.n}</span>`).join('<i></i>')}</div></div>`;
}
function vSetup() {
  const su = SU();
  const { st, cur } = setupSteps();
  const more = id => `<button class="linkbtn small" data-act="help-open" data-h="${id}">More help</button>`;
  const body = {
    stmts: `<p><b>Any bank, PDF or CSV.</b> Download statements for each account (and credit card, if you want card purchases broken down) from your bank's website or app. PDF statements are best: they're the official record and the app checks every balance.</p>
      <p><b>ING</b> statements are read straight away. Download the quarterly PDFs plus an <b>interim</b> one for recent weeks. A CSV download can add years of history in one go.</p>
      <p><b>Other banks and credit cards</b> (CBA, ANZ, Westpac, NAB, Amex…): the first statement from each is set up once with <b>your own AI chat</b>. The app copies a masked sample with names, numbers and amounts hidden. You paste it into your AI, then paste its short reply back. After that, statements like it load straight away. CSV downloads work too: you match the columns once.</p>
      <div class="small devbox">${devTips('files')}</div>
      ${S.statements.length ? `<p class="okline">${icon('check')} ${plural(S.statements.length, 'statement')} loaded · ${plural(S.txns.length, 'transaction')}</p>` : ''}
      ${pendingAi().length ? `${waitNote()}<p class="small muted">Categories come next, once every statement is in (or skipped), so they're set up for all of them together.</p>` : `<div class="sbtns"><button class="primary" data-act="pick">Choose files</button>${more('statements')}</div>`}`,
    need: `${featuresCard(true)}<div class="sbtns"><button class="primary" data-act="su-need">Continue</button></div>`,
    cats: `<p>Categories sort your spending, like <i>Food › Groceries</i>. Pick one way to start; you can change names and categories later.</p>
      <div class="choices">
        <button class="choice rec" data-act="su-ai">${icon('spark')}<b>Let an AI suggest them <span class="tag">Recommended</span></b><span>Copy a request into <b>your own AI chat</b> (e.g. Gemini, ChatGPT), paste its reply, check it, apply. About 10 minutes.</span></button>
        <button class="choice" data-act="su-standard">${icon('overview')}<b>Use the standard set</b><span>34 everyday categories that already know common shops.</span></button>
        <button class="choice" data-act="su-file">${icon('upload')}<b>Import a categories file</b><span>Someone in your household already set up? Ask them for theirs: in their app, <b>Settings → Categories → Export</b>. Their payee rules sort your matching transactions straight away, which can save most of the sorting.</span></button>
      </div>${more('ai')}`,
    trips: `<p>Trips are found from where you spent: card spending ${S.settings.trip.km} km or more from home on ${S.settings.trip.days} or more days. Check your home, then say OK to the trips that are right. Nothing is tagged until you do.</p>
      ${homeCard(true)}${tripSuggestCard()}${placesReady() && !A.suggestions.length ? '<p class="small muted">No trips found. You can add one any time on the Trips tab.</p>' : ''}
      <div class="sbtns"><button class="primary" data-act="su-tripsdone">Done</button>${more('trips')}</div>`,
    sort: `<p>Some payees still need a category, and some have a best guess for you to check. The <b>Review</b> tab lists them, biggest first. One tap covers every transaction from that payee.</p>
      ${A.unknown.length >= 30 ? `<p><b>${plural(A.unknown.length, 'payee')} is a lot to do one by one.</b> Start with <button class="linkbtn" data-go="ai">Sort with AI</button>: it places most of them in one go, and Review only has the leftovers.</p>` : ''}
      <p class="okline">${sortedMoney().pct}% of spending sorted · ${plural(A.unknown.length, 'payee')} to go${A.guesses.length ? ` · ${plural(A.guesses.length, 'guess')} to check`.replace('guesss', 'guesses') : ''}</p>
      <div class="sbtns"><button class="primary" data-go="review">Go to Review</button><button class="iconbtn" data-act="su-reviewdone">Done for now</button>${more('review')}</div>`,
    finish: `<p>You're set up. Two things worth doing now:</p>
      <div class="sbtns"><button class="iconbtn" data-act="backup">Make a backup</button><button class="iconbtn" data-go="budget">Set a budget</button></div>
      <p class="small">${icon('help')} Help is always under the <b>?</b> button at the top: short answers you can search.</p>
      <div class="sbtns"><button class="primary" data-act="su-finish">Finish setup</button></div>`,
  };
  return `<div class="pagehead"><span class="gi" style="--c:var(--accent)">${icon('spark')}</span><div><h1>Set up</h1><div class="muted small">${WORDS[st.length] || st.length} steps. You can stop and come back any time.</div><div class="small"><button class="linkbtn" data-act="help-open" data-h="setup">Need help? Open Help</button> · <button class="linkbtn" data-act="help-open" data-h="security">Is my data safe?</button></div></div></div>
  <div class="steps">${st.map(s => `<div class="sstep${s.ok ? ' ok' : ''}${s.n === cur ? ' cur' : ''}">
    <div class="sn">${s.ok ? icon('check') : s.n}</div>
    <div class="sb"><div class="st">${esc(s.t)}${s.ok && s.id === 'cats' ? ` <span class="muted small">· ${su.cats === 'ai' ? 'AI suggestions' : su.cats === 'file' ? 'your file' : 'standard set'} <button class="linkbtn" data-act="su-cats-again">change</button></span>` : ''}${s.ok && s.id === 'stmts' && s.n !== cur ? ` <span class="muted small">· ${plural(S.statements.length, 'statement')} <button class="linkbtn" data-act="pick">add more</button></span>` : ''}</div>
      ${s.n === cur ? `<div class="sbody">${s.id === 'pass' ? s.d : body[s.id]}</div>` : ''}</div></div>`).join('')}</div>
  ${su.done ? '' : '<p class="small muted" style="text-align:center"><button class="linkbtn" data-act="su-skip">Skip setup</button> (you can do everything from the tabs)</p>'}`;
}

// ---------------------------------------------------------------- categories with an AI (v0.7)
const aiMode = () => (!SU().done && !SU().cats && /^basic/.test(S.config?.version || '') ? 'replace' : 'merge');
const SIZE = c => { const v = Math.abs(c) / 100; return v < 100 ? 'under $100' : v < 500 ? '$100–500' : v < 2000 ? '$500–2k' : v < 10000 ? '$2k–10k' : 'over $10k'; };
/** Payees to send: one line each. People and own transfers are left out. */
function aiPayees(mode) {
  const spentAt = new Set(S.txns.filter(t => t.cents < 0).map(t => t._d.mkey));
  const unk = new Set(A.unknown.map(g => g.key));
  const g = new Map();
  for (const t of S.txns) {
    const m = t._d.mkey, k = t._okey; // business payees are sent as "biz:NAME"
    if (!m || (t._class0 ?? t._class) === 'transfer' || t._d.kind === 'internal' || PERSON.test(m)) continue;
    if (t.cents > 0 && !spentAt.has(m) && looksLikePerson(m)) continue;
    if (t.cents < 0 && t._d.kind === 'payment' && looksLikePerson(m)) continue;
    if (mode === 'merge' && !(unk.has(k) || (t._src === 'guess' && !S.overrides[k]) || (t.cents > 0 && t._cat === OTHER_IN && t._src === 'none'))) continue;
    if (!g.has(k)) g.set(k, { key: k, n: 0, out: 0, inn: 0, ex: ((t.lines || []).join(' ') || t._d.display).replace(/\d[\d ]{3,}\d/g, '#') });
    const x = g.get(k); x.n++; if (t.cents < 0) x.out -= t.cents; else x.inn += t.cents;
  }
  const years = Math.max(1 / 12, (dayNum(A.last) - dayNum(A.first) + 1) / 365);
  return [...g.values()].map(x => ({ ...x, dir: x.inn > x.out ? 'in' : 'out', yr: (x.inn > x.out ? x.inn : x.out) / years })).sort((a, b) => b.yr - a.yr);
}
function aiRequest() {
  const su = SU(), mode = aiMode(), ps = aiPayees(mode);
  su.reqKeys = Object.fromEntries(ps.map(p => [p.key, p.dir === 'in' ? 'i' : 'o']));
  const existing = mode === 'merge' && CFG ? [...CFG.cats.values()].filter(c => c.cls !== 'transfer').map(c => `${c.group} | ${c.name} | ${c.cls === 'living' ? (isFlexible(c.id) ? 'discretionary' : 'essential') : c.cls}`) : [];
  const text = `I'm setting up a spending tracker from my Australian bank statements. Please ${mode === 'replace' ? 'design a simple set of categories and put each payee below into one' : 'put each payee below into one of my categories (add a new category only if none fits)'}.

About me: ${su.desc?.trim() || '(not given)'}

Rules:
- Two levels: Group and Category${mode === 'replace' ? '. Aim for 8–15 groups and 25–45 categories; fewer is better. Use plain names.' : '.'}
- Each category is one of: essential (needed spending), discretionary (optional spending), income, capital (savings, investments, super, tax, loan principal; not spending).
- Keep any business categories in groups whose names start with "Business".${BIZON() ? `
- Payees whose key starts with "biz:" are from my business accounts: put them only in groups starting with "Business". Put all other payees only in groups that don't.` : ''}
- A refund from a shop goes to that shop's spending category.
- Give your best guess for every payee. If you don't recognise one, search the web for its name and town (from the example text) to find out what kind of business it is.
- After each payee, say how sure you are: high (you know or found it), medium (a good guess), or low (a rough guess). Leave a payee out only if you have no idea at all.

Reply in exactly this format and nothing else:

CATEGORIES
Group | Category | essential or discretionary or income or capital
PAYEES
PAYEE KEY => Group | Category | high or medium or low
${existing.length ? `
My existing categories:
${existing.join('\n')}
` : ''}
Payees (PAYEE KEY | money in or out | times | example statement text${su.sizes ? ' | yearly size' : ''}):
${ps.map(p => `${p.key} | ${p.dir} | ${p.n} | ${p.ex.slice(0, 80)}${su.sizes ? ` | ${SIZE(p.yr)}` : ''}`).join('\n')}`;
  return { text, n: ps.length };
}
const nCats = n => `${n.toLocaleString('en-AU')} categor${n === 1 ? 'y' : 'ies'}`;
const TYPES = ['essential', 'discretionary', 'income', 'capital'];
const normType = s => { s = (s || '').trim().toLowerCase(); return s.startsWith('ess') ? 'essential' : s.startsWith('inc') ? 'income' : s.startsWith('cap') ? 'capital' : 'discretionary'; };
const clean2 = s => (s || '').replace(/[`*_#]/g, '').replace(/^\s*[-•\d.)]+\s+/, '').trim();
function aiParse(text) {
  const req = SU().reqKeys || {};
  const cats = [], idx = new Map(), unplaced = new Set(Object.keys(req)), conf = {};
  const getCat = (g, n, t) => {
    g = clean2(g).slice(0, 30); n = clean2(n).slice(0, 40);
    if (!g || !n) return null;
    const k = `${g.toLowerCase()}|${n.toLowerCase()}`;
    if (!idx.has(k)) { idx.set(k, cats.length); cats.push({ g, n, t: normType(t), keys: [] }); }
    return cats[idx.get(k)];
  };
  let sec = '', bad = 0, placed = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\W*categories\W*$/i.test(line)) { sec = 'c'; continue; }
    if (/^\W*payees\W*$/i.test(line)) { sec = 'p'; continue; }
    const m = /^(.+?)\s*(?:=>|->|→)\s*(.+)$/.exec(line);
    if (m && sec !== 'c') {
      const key = clean2(m[1]).toUpperCase().replace(/^BIZ:\s*/, 'biz:');
      const [g, n, cf] = m[2].split(/\s*[|›>]\s*/);
      if (!req[key]) { bad++; continue; }
      conf[key] = /^\W*h/i.test(cf || '') ? 'high' : /^\W*l/i.test(cf || '') ? 'low' : 'medium';
      const c = getCat(g, n, req[key] === 'i' ? 'income' : 'discretionary');
      if (!c) { bad++; continue; }
      if (req[key] === 'o' && c.t === 'income') { bad++; continue; }
      for (const x of cats) x.keys = x.keys.filter(k => k !== key);
      c.keys.push(key); unplaced.delete(key); placed++;
      continue;
    }
    if (sec === 'c' || (!sec && line.includes('|'))) {
      const [g, n, t] = line.split('|');
      if (g && n && !/^\s*group\s*$/i.test(g)) getCat(g, n, t);
    }
  }
  return { cats, unplaced: [...unplaced], bad, placed, mode: aiMode(), conf };
}
function aiTxCount(keys) { const s = new Set(keys); return S.txns.filter(t => s.has(t._okey)).length; }
function vAI() {
  const su = SU(), P = su.preview, mode = aiMode();
  const num = (n, t) => `<div class="ainum">${n}</div><div class="aibody"><h3>${t}</h3>`;
  const groups = P ? [...new Set(P.cats.map(c => c.g))] : [];
  const tchip = (c, i) => `<button class="tchip ${c.t}" data-act="aip-type" data-i="${i}" title="Tap to change">${c.t}</button>`;
  return `<div class="pagehead"><button class="back" data-act="ai-back" aria-label="Back">${icon('back')}</button><span class="gi" style="--c:var(--accent)">${icon('spark')}</span><div><h1>Categories with an AI</h1><div class="muted small">${mode === 'replace' ? 'The AI designs your categories and sorts your payees. You check them before anything changes.' : 'The AI sorts payees that still need a category, using your categories.'}</div></div></div>
  <div class="card aistep">${num(1, 'Describe your situation')}
    <p class="small muted">One or two sentences. This helps the AI choose sensible categories.</p>
    <textarea id="ai-desc" rows="3" placeholder="e.g. Couple in Brisbane, two kids, two cars. I run a small physio business (sole trader, not registered for GST).">${esc(su.desc || '')}</textarea>
    <label class="small"><input type="checkbox" id="ai-sizes"${su.sizes ? ' checked' : ''}> Include rough yearly sizes (like “$100–500”), not exact amounts. Helps the AI tell small and large costs apart.</label></div></div>
  <div class="card aistep">${num(2, 'Copy the request and ask the AI')}
    <p class="small">Tap <b>Copy request</b>, open <b>your own AI chat</b> (e.g. Gemini, ChatGPT, Claude), paste it and send.</p>
    <div class="sbtns"><button class="primary" data-act="ai-copy">${icon('spark')}Copy request</button></div>
    <details class="small muted"><summary>What is sent?</summary>Only payee names, an example of each one's statement text, whether money goes in or out and how often${su.sizes ? ', and a rough yearly size' : ''}. No exact amounts, dates, balances or account numbers. Payments to and from people are left out.</details></div></div>
  <div class="card aistep">${num(3, 'Paste the AI’s reply')}
    <p class="small muted">Copy the AI's whole answer and paste it here.</p>
    <textarea id="ai-reply" rows="5" placeholder="CATEGORIES&#10;Food | Groceries | essential&#10;…&#10;PAYEES&#10;WOOLWORTHS => Food | Groceries | high">${esc(su.reply || '')}</textarea>
    <div class="sbtns"><button class="primary" data-act="ai-check">Check suggestions</button></div></div></div>
  ${P ? `<div class="card aistep" id="ai-preview">${num(4, 'Check, then apply')}
    <p class="small">${nCats(P.cats.length)} in ${plural(groups.length, 'group')} · ${plural(P.cats.reduce((s, c) => s + c.keys.length, 0), 'payee')} placed${P.unplaced.length ? ` · ${plural(P.unplaced.length, 'payee')} left for Review` : ''}${P.bad ? ` · ${P.bad} line${P.bad === 1 ? '' : 's'} not understood` : ''}</p>
    <p class="small muted">Tap a name to rename it, the coloured label to change its type, a category to see its payees, and <b>Move</b> to put a payee somewhere else. Nothing changes until you tap <b>Apply</b>.</p>
    ${groups.map(g => `<div class="pgrp"><div class="pg-head"><button class="nameb" data-act="aip-rg" data-g="${esc(g)}"><b>${esc(g)}</b></button></div>
      ${P.cats.map((c, i) => (c.g !== g ? '' : `<details class="pcat"><summary><button class="nameb" data-act="aip-rc" data-i="${i}">${esc(c.n)}</button>${tchip(c, i)}<span class="cnt">${plural(c.keys.length, 'payee')}</span><button class="xbtn" data-act="aip-del" data-i="${i}" aria-label="Delete category">${icon('close')}</button></summary>
        ${c.keys.length ? c.keys.map(k => aiPay(k)).join('') : '<div class="small muted pay">No payees yet.</div>'}</details>`)).join('')}</div>`).join('')}
    ${P.unplaced.length ? `<details class="pcat unpl"><summary><b>Left for Review</b><span class="cnt">${plural(P.unplaced.length, 'payee')}</span></summary>${P.unplaced.map(k => aiPay(k)).join('')}</details>` : ''}
    <div class="sbtns" style="margin-top:14px"><button class="iconbtn" data-act="ai-reset">Start over</button><button class="primary" data-act="ai-apply">Apply</button></div>
    ${P.mode === 'replace' ? '<p class="small muted">Apply replaces the standard categories with these. Choices you made yourself are kept.</p>' : ''}</div></div>` : ''}`;
}
function slug(s) { return (s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'x'; }
async function aiApply() {
  const su = SU(), P = su.preview;
  if (!P) return;
  const clsOf = t => (t === 'income' ? 'income' : t === 'capital' ? 'capital' : 'living');
  let cfg;
  const ids = new Set();
  const uid = (g, n) => { let id = `${slug(g)}.${slug(n)}`, i = 2; while (ids.has(id) || (P.mode === 'merge' && CFG?.cats.has(id))) id = `${slug(g)}.${slug(n)}_${i++}`; ids.add(id); return id; };
  const idOf = new Map();
  if (P.mode === 'replace') {
    cfg = { version: `ai-${localISO()}`, taxonomy: { transfer: { Transfer: [{ id: 'transfer.internal', name: 'Internal transfer', notes: '' }] }, living: {}, income: {}, capital: {} },
      rules: DEFAULT_CONFIG.rules.filter(r => r.category_id === 'transfer.internal').map((r, i) => ({ ...r, priority: i + 1 })), fallback_rules: [],
      trips: [], oneoff_rules: [], rollups: [] };
    for (const c of P.cats) {
      const id = uid(c.g, c.n); idOf.set(c, id);
      ((cfg.taxonomy[clsOf(c.t)][c.g] ||= [])).push({ id, name: c.n, notes: '' });
    }
    const of = t => P.cats.filter(c => c.t === t).map(c => idOf.get(c));
    cfg.rollups = [
      { id: 'rollup.essentials', name: 'Essentials', includes: of('essential') },
      { id: 'rollup.discretionary', name: 'Discretionary', includes: [...of('discretionary'), 'trip.*'] },
      { id: 'rollup.living_spend', name: 'Total living spending', includes: ['class:living'] },
    ];
    cfg.trip_tagging = { applies_to_groups: [...new Set(P.cats.filter(c => clsOf(c.t) === 'living' && !/^business/i.test(c.g)).map(c => c.g)), '(unmatched)'], never_tag_categories: [], only_accounts: [] };
  } else {
    cfg = JSON.parse(JSON.stringify(S.config));
    const byName = new Map([...CFG.cats.values()].map(c => [`${c.group.toLowerCase()}|${c.name.toLowerCase()}`, c.id]));
    for (const c of P.cats) {
      const have = byName.get(`${c.g.toLowerCase()}|${c.n.toLowerCase()}`);
      if (have) { idOf.set(c, have); continue; }
      const id = uid(c.g, c.n); idOf.set(c, id);
      ((cfg.taxonomy[clsOf(c.t)] ||= {})[c.g] ||= []).push({ id, name: c.n, notes: '' });
      const r = cfg.rollups?.find(x => x.id === (c.t === 'essential' ? 'rollup.essentials' : 'rollup.discretionary'));
      if (r && clsOf(c.t) === 'living') r.includes.push(id);
    }
  }
  try { prepareConfig(cfg); } catch (e) { toast('These suggestions could not be used: ' + esc(e.message), 8000); return; }
  if (P.mode === 'replace') {
    for (const [k, o] of Object.entries(S.overrides)) if (o.via === 'claude' || o.via === 'ai') delete S.overrides[k];
    S.guesses = {};
  }
  const newCats = prepareConfig(cfg).cats;
  let n = 0;
  // The AI's answers are best guesses: they count straight away, and wait in Review for you to keep or change.
  for (const c of P.cats) for (const k of c.keys) {
    const o = S.overrides[k];
    if (o && o.via !== 'claude' && o.via !== 'ai' && newCats.has(o.cat)) continue; // your own choice wins
    if (o && (o.via === 'claude' || o.via === 'ai')) delete S.overrides[k];
    S.guesses[k] = { cat: idOf.get(c), sign: su.reqKeys?.[k] || 'o', conf: P.conf?.[k] || 'medium', created: new Date().toISOString() };
    n++;
  }
  S.config = cfg;
  if (!su.done && !su.cats) su.cats = 'ai';
  su.preview = null; su.reply = '';
  loadConfig(); await persist(); refresh();
  toast(`Applied: ${nCats(P.cats.length)}, ${plural(n, 'payee')} with a best guess to check in Review.${A.unknown.length ? ` ${plural(A.unknown.length, 'payee')} still unknown.` : ''}`, 7000);
  go(su.done ? 'review' : 'setup');
}
function aiMoveSheet(key) {
  const P = SU().preview;
  openSheet(`<h3>Move ${esc(key)}</h3><div class="ctiles">${P.cats.map((c, i) => `<button class="ctile" data-act="aip-moveto" data-k="${esc(key)}" data-i="${i}" style="--c:var(--accent)"><span>${esc(c.n)}</span><span class="g">${esc(c.g)}</span></button>`).join('')}
    <button class="ctile more" data-act="aip-moveto" data-k="${esc(key)}" data-i="-1">${icon('more')}<span>Leave for Review</span></button></div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button></div>`);
}

// ---------------------------------------------------------------- settings
// Optional features: each can be turned on and off any time. Turning one off hides it; nothing is deleted.
const FEATURES = [
  ['trips', 'Trips', 'Finds trips from where you spent and tags their spending, so you can see what holidays cost. Off: the Trips tab and trip tags are hidden; your trips are kept.'],
  ['accountant', 'Spreadsheet for your accountant', 'An Excel file of every transaction with its category, by financial year (Settings → Data).'],
  ['business', 'Business accounts', 'Keeps a business’s accounts apart: their own Business categories, left out of household spending, Budget and tracking. Choose the accounts below.'],
];
/** Account numbers marked as business (only when Business accounts is on). */
const bizSet = () => new Set(FEAT('business') ? Object.values(S.accounts).filter(a => a.business).map(a => a.num) : []);
const BIZON = () => bizSet().size > 0;
const bookOf = k => (String(k).startsWith('biz:') ? 'biz' : 'home');
const isBizCat = id => /^business/i.test(cat(id)?.group || '');
const bookOfCat = id => (isBizCat(id) ? 'biz' : 'home');
const hasBizCats = () => !!CFG && [...CFG.cats.values()].some(c => /^business/i.test(c.group));
const OWNER = { draw: 'Owner drawings', in: 'Owner funds in' };
let BOOK = 'home'; // which side Overview and Transactions show when there are business accounts
function bookSeg() {
  if (!BIZON()) return '';
  return `<div class="seg" role="group" aria-label="Household or business">${[['home', 'Household'], ['biz', 'Business']].map(([v, l]) => `<button class="${BOOK === v ? 'on' : ''}" data-act="book" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function bizAccountsHtml() {
  if (!FEAT('business')) return '';
  const accts = Object.values(S.accounts);
  return `<div class="bizaccts"><div class="small"><b>Which accounts are the business's?</b></div>
    ${accts.length ? accts.map(a => `<div class="setrow"><div>${esc(acctLabel(a))}</div><button class="switch" role="switch" aria-checked="${!!a.business}" data-act="acct-biz" data-n="${esc(a.num)}" aria-label="${esc(acctLabel(a))} is a business account"></button></div>`).join('') : '<p class="small muted">Load statements first; the accounts will show here.</p>'}
    ${CFG && !hasBizCats() ? `<div class="setrow"><div>Business categories<div class="d">None yet. Add a standard set (sales, supplies, vehicle, phone, fees…) or make your own in a group starting with “Business”.</div></div><button class="iconbtn" data-act="biz-cats">Add</button></div>` : ''}</div>`;
}
/** A standard set of business categories, for a sole trader or small business. */
function addBizCats() {
  const c = (id, name) => ({ id: 'business.' + id, name, notes: '' });
  const cfg = S.config;
  cfg.taxonomy.income ||= {}; cfg.taxonomy.living ||= {};
  cfg.taxonomy.income['Business income'] ||= [c('sales', 'Sales & fees'), c('other_income', 'Other business income')];
  cfg.taxonomy.living['Business expenses'] ||= [c('stock', 'Stock & materials'), c('equipment', 'Equipment & tools'), c('vehicle', 'Vehicle & fuel'), c('phone', 'Phone & internet'),
    c('software', 'Software & subscriptions'), c('premises', 'Rent & premises'), c('insurance', 'Business insurance'), c('accounting', 'Accounting & legal'), c('advertising', 'Advertising'),
    c('wages', 'Wages & contractors'), c('travel', 'Business travel & meals'), c('fees', 'Bank & merchant fees'), c('office', 'Office supplies & postage'), c('other', 'Other business expenses')];
  loadConfig();
}
function tripSettingsCard() {
  if (!FEAT('trips') || !CFG) return '';
  const T = S.settings.trip;
  const ip = [...CFG.cats.values()].filter(c => inPerson(c.id));
  return `<div class="card"><h2>Trips</h2>
    <div class="setrow"><div>What counts as a trip<div class="d">${T.km} km or more from home (or overseas) on ${T.days} or more days. Ends after ${T.gap || 5} days with no spending away, or when you spend near home (within ${T.near} km) in an in-person category.</div></div><button class="iconbtn" data-act="trip-rules">Change</button></div>
    <div class="setrow"><div>In-person categories (${ip.length})<div class="d">${ip.length ? ip.map(c => esc(c.name)).join(', ') : 'None'}. Change them below in Your categories (tap <b>in person</b> / <b>not in person</b>).</div></div></div></div>`;
}
function featuresCard(inSetup) {
  return `<div class="card">${inSetup ? '' : '<h2>Features</h2>'}<div class="sub">${inSetup ? 'Turn on the parts you want. You can change these any time in Settings → Features.' : 'Turn parts of the app on or off. Turning one off hides it; nothing is deleted.'}</div>
    ${FEATURES.map(([k, t, d]) => `<div class="setrow"><div>${esc(t)}<div class="d">${esc(d)}</div></div><button class="switch" role="switch" aria-checked="${FEAT(k)}" data-act="feat" data-k="${k}" aria-label="${esc(t)}"></button></div>`).join('')}
    ${inSetup ? '' : `<div class="setrow"><div>Charts<div class="d">How spending charts are drawn. Budget tracking is always a line.</div></div><div class="seg">${[['lines', 'Lines'], ['bars', 'Bars']].map(([v, l]) => `<button class="${(S.settings.chart || 'lines') === v ? 'on' : ''}" data-act="chart" data-v="${v}">${l}</button>`).join('')}</div></div>`}
    ${bizAccountsHtml()}</div>`;
}
const monYear = d => new Date(d + 'T00:00').toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
function formatsCard() {
  const bankOf = f => (f.bank || f.spec.bank || '').trim();
  const pdfs = [...FMTS()].sort((a, b) => (bankOf(a) || a.name).localeCompare(bankOf(b) || b.name) || String(a.from || a.created).localeCompare(String(b.from || b.created))), csvs = Object.entries(S.settings.csvLayouts || {}).filter(([, L]) => !L.ing);
  if (!pdfs.length && !csvs.length) return '';
  return `<div class="card"><h2>File layouts</h2><div class="sub">Statement and CSV layouts you've set up. Each holds only how the file is laid out, no transactions or personal details. A bank that changed its layout has one for each version: every file is tried with all of them, so older statements still load.</div>
    ${pdfs.map(f => `<div class="setrow"><div>${f.spec.card ? '💳 ' : ''}${esc(f.name)}<div class="d">PDF${bankOf(f) ? ` · ${esc(bankOf(f))}` : ''}${f.from ? ` · first statement ${monYear(f.from)}` : ''} · ${esc(formatSummary(f.spec))}${f.used ? ` · last used ${fdy(f.used.slice(0, 10))}` : ''}</div></div><button class="iconbtn danger" data-act="fmt-del" data-id="${esc(f.id)}">Delete</button></div>`).join('')}
    ${csvs.map(([k, L]) => `<div class="setrow"><div>${esc(L.name || 'CSV')}<div class="d">CSV${L.acct ? ` · ${esc(acctName(L.acct))}` : ''}</div></div><button class="iconbtn danger" data-act="csvl-del" data-id="${esc(k)}">Delete</button></div>`).join('')}</div>`;
}
function vSettings() {
  const ov = Object.entries(S.overrides).sort((a, b) => a[0].localeCompare(b[0]));
  const byGroup = new Map();
  if (CFG) for (const c of CFG.cats.values()) { if (!byGroup.has(c.group)) byGroup.set(c.group, []); byGroup.get(c.group).push(c); }
  const used = new Set(S.txns.map(t => t._cat));
  const cw = capWrong();
  return `${featuresCard()}${tripSettingsCard()}<div class="card"><h2>Categories</h2>
    ${cw.length ? `<div class="note"><span>⚠️ ${cw.length === 1 ? 'This looks' : 'These look'} like investments or trading but ${cw.length === 1 ? "isn't" : "aren't"} Capital, so ${cw.length === 1 ? 'it counts' : 'they count'} as ${[...new Set(cw.map(c => (c.cls === 'living' ? 'spending' : c.cls)))].join(' or ')}: <b>${cw.map(c => esc(c.name)).join(', ')}</b>. To fix: tap <b>+ Add category</b> and add one as <b>Capital</b>, then delete ${cw.length === 1 ? 'this one' : 'these'} and move ${cw.length === 1 ? 'its' : 'their'} transactions to it.</span></div>` : ''}
    ${CFG ? `<div class="setrow"><div>Categories file<div class="d">Version ${esc(S.config.version || '—')} · ${CFG.cats.size} categories · ${CFG.rules.length} rules · ${S.trips.length} trips</div></div>
      <span><button class="iconbtn" data-act="import-config">Replace</button> <button class="iconbtn" data-act="export-config">Export</button></span></div>` : `<div class="setrow"><div>Categories file<div class="d">None yet</div></div><span><button class="primary sm" data-act="import-config">Import</button> <button class="iconbtn" data-act="basic-config">Use basic set</button></span></div>`}
    <div class="setrow"><div>Transaction spreadsheet<div class="d">${S.labels.length ? `${plural(S.labels.length, 'row')} · ${A.matched.toLocaleString('en-AU')} matched` : 'None'}. Sets past transactions to the categories and trips you agreed.</div></div>
      <span><button class="iconbtn" data-act="import-labels">${S.labels.length ? 'Replace' : 'Import'}</button>${S.labels.length ? ' <button class="iconbtn" data-act="del-labels">Remove</button>' : ''}</span></div>
    ${CFG ? `<div class="setrow"><div>Your categories<div class="d">Groups and categories. Rename, add or delete (a category in use asks where its transactions should go). A category's type (spending, income, capital) is set when you add it. Tap <b>essential</b> or <b>discretionary</b> to change how a spending category counts.</div></div><span class="sbtns" style="margin:0"><button class="iconbtn" data-go="ai">Sort with AI</button><button class="iconbtn" data-act="cat-add">+ Add category</button></span></div>
    <div class="cats">${[...byGroup.entries()].map(([g, list]) => `<details><summary><b>${esc(g)}</b> <span class="muted small">${esc(list[0].cls)} · ${list.length}</span> <button class="linkbtn small" data-act="group-rename" data-group="${esc(g)}">rename</button></summary>
      ${list.some(c => hasFlex(c.id)) ? `<div class="catline muted small"><span>Make all in this group</span><span><button class="linkbtn small" data-act="flex-group" data-group="${esc(g)}" data-v="e">essential</button> · <button class="linkbtn small" data-act="flex-group" data-group="${esc(g)}" data-v="d">discretionary</button></span></div>` : ''}
      ${list.map(c => `<div class="catline"><span>${esc(c.name)} <span class="muted small">${esc(c.id)}</span>${hasFlex(c.id) ? ' ' + flexTag(c.id) : ''}${FEAT('trips') && canInPerson(c.id) ? ' ' + ipTag(c.id) : ''}</span><span><button class="linkbtn small" data-act="cat-rename" data-id="${esc(c.id)}">rename</button>${!c.added ? ` · <button class="linkbtn small" data-act="cat-del" data-id="${esc(c.id)}">delete</button>` : ''}</span></div>`).join('')}</details>`).join('')}</div>` : ''}
    ${S.matches.length ? `<div class="setrow"><div>Your “Always for” texts (${S.matches.length})<div class="d">Each covers every payee whose statement text contains it. Your own payee choices and your spreadsheet come first. Tap ✕ to remove one.</div></div></div>
    ${listSearch('mlist', 'Search texts or categories', S.matches.length)}
    <div class="rules"><table><tbody id="mlist">${S.matches.map((m, i) => `<tr data-s="${esc((m.text + ' ' + (CFG ? catName(m.cat) : m.cat)).toLowerCase())}"${lqHide('mlist', m.text + ' ' + (CFG ? catName(m.cat) : m.cat))}><td>contains “${esc(m.text)}”${m.sign === 'i' ? ' <span class="tag">money in</span>' : ''}<div class="muted small">${plural(matchInfo(m.text, m.sign || 'o', bookOfCat(m.cat)).payees.length, 'payee')}</div></td><td>${CFG ? chip(m.cat) : esc(m.cat)}</td><td class="n"><button class="iconbtn" data-act="del-match" data-i="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="setrow"><div>Your payee choices (${ov.length})<div class="d">Made with “Always”. They come before the rules in your file. Tap ✕ to remove one.</div></div></div>
    ${listSearch('ovlist', 'Search payees or categories', ov.length)}
    <div class="rules"><table><tbody id="ovlist">${ov.map(([k, o]) => `<tr data-s="${esc((k + ' ' + (CFG ? catName(o.cat) : o.cat)).toLowerCase())}"${lqHide('ovlist', k + ' ' + (CFG ? catName(o.cat) : o.cat))}><td>${esc(k)}${o.sign === 'i' ? ' <span class="tag">money in</span>' : ''}</td><td>${CFG ? chip(o.cat) : esc(o.cat)}</td><td class="n"><button class="iconbtn" data-act="del-ov" data-key="${esc(k)}" aria-label="Remove">✕</button></td></tr>`).join('') || '<tr><td class="muted">None yet.</td></tr>'}</tbody></table></div>
  </div>
  <div class="card"><h2>Security</h2>
    <div class="setrow"><div>Open without passphrase on this device<div class="d">${lockOff ? 'On: the app opens straight in, and your device lock screen protects it. Data is still stored encrypted; backups still need your passphrase. Anyone using this device while it is unlocked can open the app.' : 'Off: the passphrase (or Face ID / Touch ID) is asked for each time, and the app locks when idle.'}</div></div>
      <button class="switch" role="switch" aria-checked="${lockOff}" data-act="lock-toggle" aria-label="Open without passphrase"></button></div>
    ${lockOff ? '' : `<div class="setrow"><div>Face ID / Touch ID unlock<div class="d">Uses a passkey saved on this device. Your passphrase always works too.</div></div>
      <span id="bio-slot"><button class="iconbtn" data-act="bio-on">Set up</button></span></div>
    <div class="setrow"><div>Auto-lock<div class="d">Locks and clears the key from memory when idle</div></div>
      <select data-set="autoLock">${[1, 5, 15, 30, 60, 240].map(n => `<option value="${n}"${S.settings.autoLock === n ? ' selected' : ''}>After ${n < 60 ? `${n} minute${n > 1 ? 's' : ''}` : `${n / 60} hour${n > 60 ? 's' : ''}`}</option>`).join('')}</select></div>`}
    <div class="setrow"><div>Change passphrase<div class="d">Your app passphrase: it opens the app when asked, and is the recommended passphrase for backups. Older backups keep the passphrase they were made with.</div></div><button class="iconbtn" data-act="change-pass">Change</button></div>
  </div>
  ${formatsCard()}
  <div class="card"><h2>Data</h2>
    ${FEAT('accountant') ? '<div class="setrow"><div>Spreadsheet for your accountant<div class="d">Excel file for one account and financial year: every transaction with its category, and totals by category.</div></div><button class="iconbtn" data-act="xp-open">Create</button></div>' : ''}
    <div class="setrow"><div>Export encrypted backup<div class="d">${S.settings.lastBackup ? `Last backup ${localDate(S.settings.lastBackup)}` : 'No backup yet'}. Includes everything: transactions, categories, choices, notes, budget. A file you save yourself, encrypted with a passphrase. <button class="linkbtn small" data-act="bk-why">Why back up?</button> · <button class="linkbtn small" data-act="help-open" data-h="backup">More help</button></div></div><button class="iconbtn" data-act="backup">Export</button></div>
    ${driveRow()}
    ${syncRow()}
    <div class="setrow"><div>Restore from backup<div class="d">Replaces all data on this device with the backup (a copy, not a merge). Also how you move your data to another phone or iPad. Afterwards, switch Face ID and “open without passphrase” on again if you use them.</div></div><button class="iconbtn" data-act="restore">Import</button></div>
    <div class="setrow"><div>Storage<div class="d" id="storage">${plural(S.txns.length, 'transaction')} · ${plural(S.statements.length, 'statement')} · ${plural(Object.keys(S.overrides).length, 'payee choice')}</div></div></div>
    <div class="setrow"><div>Reset app<div class="d">Erases everything on this device (statements, categories, spreadsheet, choices, keys) so you can start again.</div></div><button class="iconbtn danger" data-act="erase">Reset</button></div>
  </div>
  <p class="muted small" style="text-align:center">Muz Spend Analyser v${VERSION} · data format ${SCHEMA}<br>Personal project · provided as-is · no warranty · not financial advice<br>
  Runs on this device. It uses the internet only to update itself and, if you connect it, to keep encrypted backups in your Google Drive.</p>`;
}

async function afterSettings() {
  const meta = await store.getMeta();
  const slot = $('#bio-slot');
  if (slot) {
    if (!store.bioPossible()) slot.innerHTML = '<span class="muted small">Not available here</span>';
    else if (meta?.bio) slot.innerHTML = '<span class="small">On ✓</span> <button class="iconbtn" data-act="bio-off">Turn off</button>';
  }
  const el = $('#storage');
  if (el && navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    el.textContent += ` · ${(est.usage / 1048576).toFixed(1)} MB used · ${persisted ? 'protected from automatic clearing ✓' : 'may be cleared by the browser if unused: add to Home Screen and keep backups'}`;
  }
}

// Categories file and spreadsheet
async function useConfig(raw, label) {
  prepareConfig(raw); // throws a readable error if unusable
  S.config = raw;
  // Trips come from the file; trips you added in the app are kept.
  const mine = S.trips.filter(t => t.user && !(raw.trips || []).some(x => x.id === t.id));
  S.trips = [...(raw.trips || []).map(t => ({ ...t })), ...mine];
  for (const o of raw.payee_overrides || []) if (o.payee_key && o.category_id) S.overrides[o.payee_key] ||= { cat: o.category_id, sign: o.sign || 'o', created: new Date().toISOString() };
  for (const m of raw.payee_matches || []) if (m.contains && m.category_id && !S.matches.some(x => norm(x.text) === norm(m.contains) && x.sign === (m.sign || 'o'))) S.matches.push({ text: m.contains, cat: m.category_id, sign: m.sign || 'o', created: new Date().toISOString() });
  loadConfig();
  await persist();
  refresh();
  toast(`${label}: ${CFG.cats.size} categories, ${CFG.rules.length} rules, ${S.trips.length} trips.`, 5000);
}
function exportConfig() {
  const out = JSON.parse(JSON.stringify(S.config));
  out.trips = S.trips.map(({ user, ...t }) => t);
  out.payee_overrides = Object.entries(S.overrides).map(([payee_key, o]) => ({ payee_key, category_id: o.cat, sign: o.sign }));
  out.payee_matches = (S.matches || []).map(m => ({ contains: m.text, category_id: m.cat, sign: m.sign }));
  out.exported = new Date().toISOString();
  return JSON.stringify(out, null, 2);
}
function readTextFile(accept) {
  return new Promise(res => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.hidden = true;
    inp.onchange = async () => { const f = inp.files[0]; inp.remove(); res(f ? { name: f.name, text: await f.text() } : null); };
    document.body.appendChild(inp);
    inp.click();
  });
}

// ---------------------------------------------------------------- UI helpers
let toastTimer = null;
function toast(html, ms = 2600) {
  const t = $('#toast');
  t.innerHTML = html;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { $('#toast').classList.add('hidden'); }
function openSheet(html) { $('#sheet-card').innerHTML = html; $('#sheet').classList.remove('hidden'); }
function closeSheet() { TRIP_AFTER = null; $('#sheet').classList.add('hidden'); $('#sheet').classList.remove('ghelp'); $('#sheet-card').innerHTML = ''; if (SAVE_RES) { const r = SAVE_RES; SAVE_RES = null; r(false); } }
// The passphrase for a backup: the app passphrase (checked, so a typo can't make a backup nobody can open)
// or a different one just for this backup (typed twice).
function backupPassSheet() {
  return new Promise(res => {
    openSheet(`<h3>Backup passphrase</h3>
      <p class="small">The backup file is encrypted with a passphrase. Without it, nobody can open the file, including us. Choose one:</p>
      <label class="bk-opt"><input type="radio" name="bkp" value="app" checked><span><b>My app passphrase</b> <span class="tag">Recommended</span><span class="d">The one you wrote down when you set up the app. Only one passphrase to remember, and your device may fill it in.</span></span></label>
      <label class="bk-opt"><input type="radio" name="bkp" value="new"><span><b>A different passphrase just for this backup</b><span class="d">Write it down and note which backup it's for. The app keeps no record of it.</span></span></label>
      ${APP_USER}<input type="password" id="bk1" placeholder="Your app passphrase" autocomplete="current-password">
      <div id="bk-new" hidden>
        <button class="iconbtn bk-sugg" data-act="bk-suggest">${icon('spark')} Suggest one for me</button>
        <div class="pp-shown hidden" id="bk-shown"></div>
        <input type="password" id="bk2" placeholder="Type it again" autocomplete="new-password">
      </div>
      <div class="err small" id="bkerr" style="color:var(--bad)"></div>
      <div class="btns"><button class="iconbtn" id="bk-cancel">Cancel</button><button class="primary" id="bk-ok">Make backup</button></div>`);
    const mode = () => document.querySelector('input[name=bkp]:checked').value;
    const sync = () => {
      const n = mode() === 'new';
      $('#bk-new').hidden = !n; $('#bkerr').textContent = '';
      const i = $('#bk1'); i.value = ''; $('#bk2').value = ''; $('#bk-shown').classList.add('hidden');
      i.placeholder = n ? 'New passphrase for this backup' : 'Your app passphrase';
      i.autocomplete = n ? 'new-password' : 'current-password';
      i.focus();
    };
    document.querySelectorAll('input[name=bkp]').forEach(r => { r.onchange = sync; });
    $('#bk1').focus();
    const done = v => { closeSheet(); res(v); };
    $('#bk-cancel').onclick = () => done(null);
    const ok = async () => {
      const raw = $('#bk1').value, v = raw.trim();
      if (!v) { $('#bkerr').textContent = 'Type a passphrase first.'; return; }
      if (mode() === 'app') {
        $('#bk-ok').disabled = true;
        const good = (await store.checkPassphrase(raw)) ? raw : (raw !== v && (await store.checkPassphrase(v))) ? v : null;
        $('#bk-ok').disabled = false;
        if (!good) { $('#bkerr').textContent = 'That isn\'t your app passphrase. Check what you wrote down (capitals and spaces count), or choose a different passphrase for this backup.'; return; }
        return done(good);
      }
      if (v.length < 8) { $('#bkerr').textContent = 'Use at least 8 characters, or tap Suggest one for me.'; return; }
      if ($('#bk2').value.trim() !== v) { $('#bkerr').textContent = 'The two entries don\'t match.'; return; }
      done(v);
    };
    $('#bk-ok').onclick = ok;
    $('#sheet-card').onkeydown = e => { if (e.key === 'Enter') ok(); };
  });
}
function ask({ title, label, type = 'password', confirm = false, note = '', value = '', allowEmpty = false, inputmode = '', ac = 'off', user = false }) {
  return new Promise(res => {
    openSheet(`<h3>${esc(title)}</h3>${note ? `<p class="small muted">${note}</p>` : ''}
      ${user ? APP_USER : ''}<input type="${type}" id="ask1" placeholder="${esc(label)}" value="${esc(value)}" autocomplete="${ac}"${inputmode ? ` inputmode="${inputmode}"` : ''}${type === 'number' ? ' min="0" step="any"' : ''}>
      ${confirm ? `<input type="${type}" id="ask2" placeholder="Repeat" autocomplete="${ac}">` : ''}
      <div class="err small" id="askerr" style="color:var(--bad)"></div>
      <div class="btns"><button class="iconbtn" id="ask-cancel">Cancel</button><button class="primary" id="ask-ok">OK</button></div>`);
    const i1 = $('#ask1'); i1.focus();
    const done = v => { closeSheet(); res(v); };
    $('#ask-cancel').onclick = () => done(null);
    const ok = () => {
      const v = i1.value.trim();
      if (!v && !allowEmpty) return;
      if (confirm) {
        if (v.length < 8) { $('#askerr').textContent = 'Use at least 8 characters.'; return; }
        if ($('#ask2').value.trim() !== v) { $('#askerr').textContent = 'The two entries do not match.'; return; }
      }
      done(v);
    };
    $('#ask-ok').onclick = ok;
    $('#sheet-card').onkeydown = e => { if (e.key === 'Enter') ok(); };
  });
}
/** Before the lock goes on, make sure the passphrase is known: without it, the data could never be opened again. */
function provePassphrase({ title = 'Type your passphrase first', text = 'Once this is off, the app opens only with your passphrase. <b>Nobody can recover it for you</b>, so check that you know it now.', ok: okLabel = 'Turn the lock on', wrong = 'The lock has not been turned on.' } = {}) {
  return new Promise(res => {
    openSheet(`<h3>${title}</h3>
      <p class="small">${text}</p>
      ${APP_USER}<input type="password" id="pv1" placeholder="Your app passphrase" autocomplete="current-password">
      <div class="err small" id="pverr" style="color:var(--bad)"></div>
      <p class="small muted">Not sure what it is? Tap Cancel, then <b>Change passphrase</b> to set a new one.</p>
      <div class="btns"><button class="iconbtn" id="pv-cancel">Cancel</button><button class="primary" id="pv-ok">${okLabel}</button></div>`);
    const i = $('#pv1'); i.focus();
    const done = v => { closeSheet(); res(v); };
    $('#pv-cancel').onclick = () => done(false);
    let busy = false;
    const ok = async () => {
      if (busy) return;
      const raw = i.value, v = raw.trim();
      if (!v) { $('#pverr').textContent = 'Type your passphrase first.'; return; }
      busy = true; $('#pv-ok').disabled = true;
      const good = (await store.checkPassphrase(raw)) ? raw : (raw !== v && await store.checkPassphrase(v)) ? v : '';
      busy = false;
      if (!$('#pv-ok')) return; // closed while checking
      $('#pv-ok').disabled = false;
      if (good) return done(good);
      $('#pverr').textContent = `That isn't your app passphrase. ${wrong}`;
    };
    $('#pv-ok').onclick = ok;
    $('#sheet-card').onkeydown = e => { if (e.key === 'Enter') ok(); };
  });
}
function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    openSheet(`<h3>${esc(title)}</h3><p>${text}</p><div class="btns"><button class="iconbtn" id="c-no">Cancel</button><button class="${danger ? 'iconbtn danger' : 'primary'}" id="c-yes">${esc(okLabel)}</button></div>`);
    $('#c-no').onclick = () => { closeSheet(); res(false); };
    $('#c-yes').onclick = () => { closeSheet(); res(true); };
  });
}
function addCategoryForm(cb = null, name = '') {
  NC_CB = cb;
  // Groups hold one type only, so the list shows the groups of the type chosen below.
  const groupsOf = cls => [...new Set([...CFG.cats.values()].filter(c => c.cls === cls).map(c => c.group))];
  const opts = cls => `${groupsOf(cls).map(g => `<option>${esc(g)}</option>`).join('')}<option value="__new">New group…</option>`;
  openSheet(`<h3>Add a category</h3>
    <label class="fl">Group <select id="nc-group">${opts('living')}</select></label>
    <label class="fl hidden" id="nc-newg-l">New group name <input type="text" id="nc-newg" maxlength="30"></label>
    <label class="fl">Category name <input type="text" id="nc-name" maxlength="40" placeholder="e.g. Pets" value="${esc(name)}"></label>
    <label class="fl">Counts as <select id="nc-cls"><option value="living">Spending: essential</option><option value="living-d">Spending: optional (discretionary)</option><option value="capital">Capital (not spending)</option><option value="income">Income</option></select></label>
    <div class="err small" id="nc-err" style="color:var(--bad)"></div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="cat-add-save">Add</button></div>`);
  const syncNew = () => $('#nc-newg-l').classList.toggle('hidden', $('#nc-group').value !== '__new');
  $('#nc-group').onchange = syncNew;
  $('#nc-cls').onchange = e => { const c = e.target.value === 'living-d' ? 'living' : e.target.value; $('#nc-group').innerHTML = opts(c); syncNew(); };
  syncNew();
}
async function addCategory() {
  let group = $('#nc-group').value;
  if (group === '__new') group = $('#nc-newg').value.trim();
  const name = $('#nc-name').value.trim();
  const clsv = $('#nc-cls').value, cls = clsv === 'living-d' ? 'living' : clsv;
  if (!group || !name) { $('#nc-err').textContent = 'Enter a group and a name.'; return; }
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'x';
  let id = `${slug(group)}.${slug(name)}`;
  while (CFG.cats.has(id)) id += '_2';
  const tax = S.config.taxonomy;
  const existingCls = Object.keys(tax).find(k => tax[k][group]);
  if (existingCls && existingCls !== cls) { $('#nc-err').textContent = `${group} holds ${existingCls === 'living' ? 'spending' : existingCls} categories. Choose a ${cls === 'living' ? 'spending' : cls} group, or New group…`; return; }
  const useCls = existingCls || cls;
  tax[useCls] ||= {};
  (tax[useCls][group] ||= []).push({ id, name, notes: 'Added in the app' });
  if (useCls === 'living') {
    const r = (S.config.rollups || []).find(x => x.id === (clsv === 'living-d' ? 'rollup.discretionary' : 'rollup.essentials'));
    if (r && !r.includes.includes(id)) r.includes.push(id);
  }
  const cb = NC_CB; NC_CB = null;
  loadConfig(); await persist(); closeSheet();
  if (cb) { refresh(); return cb(id); }
  refresh();
  toast(`Added ${esc(group)} › ${esc(name)}.`);
}
function findCat(id) {
  for (const gs of Object.values(S.config.taxonomy)) for (const list of Object.values(gs)) { const c = list.find(x => x.id === id); if (c) return { c, list }; }
  return null;
}

// ---------------------------------------------------------------- spreadsheet for the accountant
const XP = { acct: '', range: '', from: '', to: '' };
let XPFILE = null, XPURL = '';
const CLASS_LABEL = { income: 'Income', living: 'Expense', capital: 'Capital & tax', transfer: 'Transfer between own accounts' };
const CLASS_ORDER = ['income', 'living', 'capital', 'transfer'];
const fyLong = e => `FY ${e - 1}–${String(e).slice(2)}`;
function xpFys() {
  const fys = [...new Set(S.txns.map(t => (+t.date.slice(5, 7) >= 7 ? +t.date.slice(0, 4) + 1 : +t.date.slice(0, 4))))].sort().reverse();
  return fys;
}
function xpBounds() {
  if (XP.range === 'custom') return [XP.from || A.first, XP.to || A.last];
  const e = +XP.range.slice(2);
  return [`${e - 1}-07-01`, `${e}-06-30`];
}
function xpDefaults() {
  const accts = Object.values(S.accounts);
  if (!XP.acct || (XP.acct !== 'all' && !S.accounts[XP.acct])) XP.acct = accts.length === 1 ? accts[0].num : (accts.find(a => a.business && FEAT('business'))?.num || accts.find(a => /business/i.test(`${a.nick} ${a.product}`))?.num || accts[0]?.num || 'all');
  if (!XP.range) {
    const fys = xpFys();
    const [y, m] = A.last.split('-').map(Number);
    const cur = m >= 7 ? y + 1 : y;
    XP.range = `FY${fys.find(f => f < cur) || fys[0]}`;
  }
}
/** Days in [from, to] not covered by a loaded statement for this account. */
function xpGaps(acct, from, to) {
  const sts = S.statements.filter(s => s.acct === acct).map(s => [dayNum(s.from), dayNum(s.to)]).sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let cur = dayNum(from); const end = Math.min(dayNum(to), dayNum(A.last));
  for (const [f, t] of sts) { if (t < cur) continue; if (f > cur) gaps.push([cur, Math.min(f - 1, end)]); cur = Math.max(cur, t + 1); if (cur > end) break; }
  if (cur <= end) gaps.push([cur, end]);
  return gaps.filter(([a, b]) => b >= a).map(([a, b]) => [isoFromDay(a), isoFromDay(b)]);
}
function xpSheet() {
  xpDefaults();
  const accts = Object.values(S.accounts);
  const [from, to] = xpBounds();
  const ids = XP.acct === 'all' ? accts.map(a => a.num) : [XP.acct];
  const n = S.txns.filter(t => ids.includes(t.acct) && t.date >= from && t.date <= to).length;
  const gaps = ids.flatMap(a => xpGaps(a, from, to).map(g => [a, ...g]));
  return `<h3>Spreadsheet for your accountant</h3>
    <div class="sub" style="margin:0 0 12px">An Excel file of one account: every transaction with its category, and totals by category (income, expenses, capital, transfers). Made on this device. No GST.</div>
    <div class="lbl small muted" style="margin-bottom:6px">Account</div>
    <div class="chips" style="margin-bottom:12px">${accts.map(a => `<button class="chipbtn${XP.acct === a.num ? ' on' : ''}" data-act="xp-set" data-k="acct" data-v="${esc(a.num)}">${esc(acctLabel(a))}</button>`).join('')}${accts.length > 1 ? `<button class="chipbtn${XP.acct === 'all' ? ' on' : ''}" data-act="xp-set" data-k="acct" data-v="all">All accounts</button>` : ''}</div>
    <div class="lbl small muted" style="margin-bottom:6px">Period</div>
    <div class="chips" style="margin-bottom:8px">${xpFys().map(e => `<button class="chipbtn${XP.range === 'FY' + e ? ' on' : ''}" data-act="xp-set" data-k="range" data-v="FY${e}">${fyLong(e)}</button>`).join('')}<button class="chipbtn${XP.range === 'custom' ? ' on' : ''}" data-act="xp-set" data-k="range" data-v="custom">Dates…</button></div>
    ${XP.range === 'custom' ? `<div class="custom-dates" style="margin-bottom:8px"><label class="small muted">From <input type="date" data-xpd="from" value="${from}"></label><label class="small muted">To <input type="date" data-xpd="to" value="${to}"></label></div>` : ''}
    <div class="small muted" style="margin-bottom:10px">${fdy(from)} – ${fdy(to)} · ${plural(n, 'transaction')}</div>
    ${gaps.length ? `<div class="note" style="margin:0 0 12px"><span><b>Missing statements:</b> ${gaps.slice(0, 6).map(([a, f, t]) => `${esc(acctLabel(S.accounts[a]))} ${fdy(f)} – ${fdy(t)}`).join('; ')}${gaps.length > 6 ? ' …' : ''}. Load them first or the totals will be short. The gaps are also listed in the file.</span></div>` : ''}
    ${S.txns.some(t => ids.includes(t.acct) && t.date >= from && t.date <= to && (t._cat === UNCAT || t._flag)) ? '<div class="note" style="margin:0 0 12px"><span>Some transactions in this period are uncategorised or need checking (Review tab). They are included as they are.</span></div>' : ''}
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="xp-go">Download Excel file</button></div>`;
}
function xpBuild() {
  const [from, to] = xpBounds();
  const accts = Object.values(S.accounts);
  const ids = XP.acct === 'all' ? accts.map(a => a.num) : [XP.acct];
  const tx = S.txns.filter(t => ids.includes(t.acct) && t.date >= from && t.date <= to)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.acct < b.acct ? -1 : a.acct > b.acct ? 1 : a.seq - b.seq));
  const who = XP.acct === 'all' ? 'All accounts' : acctLabel(S.accounts[XP.acct]);
  const period = XP.range === 'custom' ? `${fdy(from)} – ${fdy(to)}` : `${fyLong(+XP.range.slice(2))} (${fdy(from)} – ${fdy(to)})`;
  const N = tx.length + 1; // last data row on the Transactions sheet
  const H = ['Date', 'Account', 'Payee', 'Statement text', 'Money in', 'Money out', 'Amount', 'Balance after', 'Type', 'Group', 'Category', 'Trip', 'One-off', 'Note'];
  const rows = [H.map(h => ({ v: h, s: 'head' }))];
  for (const t of tx) {
    const c = cat(t._cat);
    const v = t.cents / 100;
    rows.push([{ date: t.date }, acctLabel(S.accounts[t.acct] || { num: t.acct, product: 'Account' }), t._d.display, t._full || (t.lines || []).join(' '),
      v > 0 ? { v, s: 'money' } : null, v < 0 ? { v: -v, s: 'money' } : null, { v, s: 'money' }, t.balance != null ? { v: t.balance / 100, s: 'money' } : null,
      CLASS_LABEL[(t._class0 ?? t._class)] || (t._class0 ?? t._class) || '', c?.group || '', t._owner ? OWNER[t._owner] : c?.name || catName(t._cat), t._trip ? tripName(t._trip) : '', t._oneoff ? 'Yes' : '', t.note || '']);
  }
  const txSheet = { name: 'Transactions', rows, widths: [11, 22, 30, 60, 12, 12, 12, 13, 14, 16, 30, 22, 8, 30], freeze: 1, filter: `A1:N${N}` };
  // Summary: one line per category, formulas over the Transactions sheet (cached values included)
  const R = col => `Transactions!$${col}$2:$${col}$${N}`;
  const sm = [
    [{ v: `Income and expenses – ${who}`, s: 'title' }],
    [{ v: period, s: 'bold' }],
    [{ v: `From bank statements, made ${fdy(new Date().toISOString().slice(0, 10))} by Muz Spend Analyser. Amounts in AUD. No GST shown. Categories are the owner's own; totals are formulas over the Transactions sheet, so re-categorising a row there updates them.`, s: 'muted' }],
    [],
    ['Type', 'Group', 'Category', 'Transactions', 'Money in', 'Money out', 'Net'].map(h => ({ v: h, s: 'head' })),
  ];
  const sectionTotals = [];
  for (const cls of CLASS_ORDER) {
    const lines = new Map();
    for (const t of tx) {
      if ((t._class0 ?? t._class) !== cls) continue;
      const c = cat(t._cat);
      const k = `${c?.group || ''}|${c?.name || catName(t._cat)}`;
      if (!lines.has(k)) lines.set(k, { g: c?.group || '', n: c?.name || catName(t._cat), cnt: 0, inn: 0, out: 0 });
      const l = lines.get(k); l.cnt++; if (t.cents > 0) l.inn += t.cents / 100; else l.out -= t.cents / 100;
    }
    if (!lines.size) continue;
    sm.push([{ v: CLASS_LABEL[cls], s: 'bold' }]);
    const first = sm.length + 1;
    const ls = [...lines.values()].sort((a, b) => (cls === 'income' ? b.inn - a.inn : b.out - a.out) || a.n.localeCompare(b.n));
    for (const l of ls) {
      const r = sm.length + 1;
      const crit = `${R('J')},$B${r},${R('K')},$C${r},${R('I')},"${CLASS_LABEL[cls]}"`;
      sm.push(['', l.g, l.n, { f: `COUNTIFS(${crit})`, v: l.cnt }, { f: `SUMIFS(${R('E')},${crit})`, v: l.inn, s: 'money' }, { f: `SUMIFS(${R('F')},${crit})`, v: l.out, s: 'money' }, { f: `E${r}-F${r}`, v: l.inn - l.out, s: 'money' }]);
    }
    const last = sm.length;
    const tot = ls.reduce((a, l) => ({ cnt: a.cnt + l.cnt, inn: a.inn + l.inn, out: a.out + l.out }), { cnt: 0, inn: 0, out: 0 });
    const r = sm.length + 1;
    sm.push([{ v: `Total ${CLASS_LABEL[cls].toLowerCase()}`, s: 'bold' }, '', '', { f: `SUM(D${first}:D${last})`, v: tot.cnt, s: 'bold' }, { f: `SUM(E${first}:E${last})`, v: tot.inn, s: 'boldMoney' }, { f: `SUM(F${first}:F${last})`, v: tot.out, s: 'boldMoney' }, { f: `SUM(G${first}:G${last})`, v: tot.inn - tot.out, s: 'boldMoney' }]);
    sectionTotals.push({ cls, r, ...tot });
    sm.push([]);
  }
  const inc = sectionTotals.find(s => s.cls === 'income'), exp = sectionTotals.find(s => s.cls === 'living');
  if (inc || exp) {
    const r = sm.length + 1;
    sm.push([{ v: 'Income less expenses', s: 'bold' }, '', '', '', '', '', { f: `${inc ? `G${inc.r}` : '0'}+${exp ? `G${exp.r}` : '0'}`, v: (inc ? inc.inn - inc.out : 0) + (exp ? exp.inn - exp.out : 0), s: 'boldMoney' }]);
    sm.push([{ v: 'Capital, tax and transfers between own accounts are shown separately and not included in this line.', s: 'muted' }]);
    void r;
  }
  const allNet = tx.reduce((s, t) => s + t.cents, 0) / 100;
  sm.push([]);
  sm.push([{ v: 'All transactions (should equal the sum of the sections)', s: 'muted' }, '', '', { f: `COUNTA(Transactions!$A$2:$A$${N})`, v: tx.length }, { f: `SUM(${R('E')})`, v: tx.filter(t => t.cents > 0).reduce((s, t) => s + t.cents, 0) / 100, s: 'money' }, { f: `SUM(${R('F')})`, v: -tx.filter(t => t.cents < 0).reduce((s, t) => s + t.cents, 0) / 100, s: 'money' }, { f: `SUM(${R('G')})`, v: allNet, s: 'money' }]);
  const sumSheet = { name: 'Summary', rows: sm, widths: [30, 20, 34, 13, 14, 14, 14], freeze: 5 };
  // Check: balances per account, and any days without a statement
  const ck = [[{ v: 'Balance check', s: 'title' }], [{ v: 'Opening balance plus money in, less money out, should equal the closing balance on the statements. A difference almost always means a statement is missing (see the list below).', s: 'muted' }], [],
    ['Account', 'First date', 'Opening balance', 'Money in', 'Money out', 'Calculated closing', 'Closing per statement', 'Difference'].map(h => ({ v: h, s: 'head' }))];
  for (const a of ids) {
    const at = tx.filter(t => t.acct === a);
    if (!at.length) continue;
    const f = at[0], l = at[at.length - 1];
    const open = (f.balance - f.cents) / 100, inn = at.filter(t => t.cents > 0).reduce((s, t) => s + t.cents, 0) / 100, out = -at.filter(t => t.cents < 0).reduce((s, t) => s + t.cents, 0) / 100;
    const r = ck.length + 1;
    ck.push([acctLabel(S.accounts[a]), { date: f.date }, { v: open, s: 'money' }, { v: inn, s: 'money' }, { v: out, s: 'money' }, { f: `C${r}+D${r}-E${r}`, v: open + inn - out, s: 'money' }, { v: l.balance / 100, s: 'money' }, { f: `G${r}-F${r}`, v: l.balance / 100 - (open + inn - out), s: 'money' }]);
  }
  const gaps = ids.flatMap(a => xpGaps(a, from, to).map(g => [a, ...g]));
  ck.push([]);
  ck.push([{ v: gaps.length ? 'Days with no statement loaded (transactions may be missing)' : 'Statements cover the whole period.', s: 'bold' }]);
  for (const [a, f, t] of gaps) ck.push([acctLabel(S.accounts[a]), { date: f }, { date: t }]);
  const ckSheet = { name: 'Check', rows: ck, widths: [26, 12, 16, 14, 14, 18, 20, 12] };
  const name = `${(XP.acct === 'all' ? 'All-accounts' : `${S.accounts[XP.acct].nick || S.accounts[XP.acct].product}-${String(XP.acct).slice(-4)}`).replace(/[^\w-]+/g, '-')}-${XP.range === 'custom' ? `${from}-to-${to}` : `FY${+XP.range.slice(2) - 1}-${XP.range.slice(4)}`}.xlsx`;
  return { bytes: buildXlsx([sumSheet, txSheet, ckSheet]), name, count: tx.length, gaps: gaps.length };
}

// Saving a file: show a Save button to tap. iPad only allows a download or share that starts
// straight from a tap, and slow work (encrypting, building) before it loses that.
let FILEURL = '', SAVE_RES = null;
function saveFile(name, data, type = 'application/json', { title = 'Your file is ready', note = '' } = {}) {
  const file = new File([data], name, { type });
  if (FILEURL) URL.revokeObjectURL(FILEURL);
  FILEURL = URL.createObjectURL(file);
  if (SAVE_RES) SAVE_RES(false);
  return new Promise(res => {
    SAVE_RES = res;
    openSheet(`<h3>${esc(title)}</h3><p class="small">${esc(name)}</p>
      <p class="small muted">${note || 'Tap <b>Save</b>. On iPad or iPhone, choose <b>Download</b>: the file goes to the Files app, in <b>Downloads</b>.'}</p>
      <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><a class="primary btnlink" href="${FILEURL}" download="${esc(name)}" data-save="1">Save</a></div>`);
  });
}

function afterRender() {
  if (view === 'settings') afterSettings();
  const drop = $('#drop');
  if (drop) {
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files].filter(f => /\.(pdf|csv)$/i.test(f.name) || /pdf|csv/i.test(f.type))); };
  }
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async e => {
  const goEl = e.target.closest('[data-go]');
  if (goEl && S) { closeSheet(); go(goEl.dataset.go); return; }
  const pv = e.target.closest('[data-pickv]');
  if (pv && PK) { closePicker(pv.dataset.pickv); return; }
  if (e.target.closest('select, input, textarea, label')) return;
  if (e.target.closest('[data-save]')) { // let the link do the download, then close
    const r = SAVE_RES; SAVE_RES = null;
    setTimeout(() => { closeSheet(); if (r) r(true); }, 400);
    return;
  }
  const opn = e.target.closest('[data-open]');
  if (opn) { if (view !== 'cat') CP.back = view; openCat(opn.dataset.open, opn.dataset.id); return; }
  const fs = e.target.closest('[data-fset]');
  if (fs) { if (fs.dataset.v === 'custom' && !F.from) { const [f0, t0] = rangeBounds(); F.from = f0; F.to = t0; } F[fs.dataset.fset] = fs.dataset.v; render(); return; }
  const ts = e.target.closest('[data-tset]');
  if (ts) { if (ts.dataset.tset === 'range' && ts.dataset.v === 'custom' && !TF.from) { const [f0, t0] = txBounds(); TF.from = f0; TF.to = t0; } TF[ts.dataset.tset] = ts.dataset.v; TF.limit = 150; render(); return; }
  if (e.target.closest('summary') && !e.target.closest('[data-act]')) return;
  const catRow = e.target.closest('[data-cat]');
  if (catRow) { TF.cat = catRow.dataset.cat; TF.q = ''; TF.trip = ''; TF.oneoff = false; TF.limit = 150; go('tx'); return; }
  const txRow = e.target.closest('[data-tx]');
  if (txRow) {
    if (SEL.on && txRow.closest('.txlist')) {
      const id = txRow.dataset.tx;
      SEL.ids.has(id) ? SEL.ids.delete(id) : SEL.ids.add(id);
      txRow.classList.toggle('sel', SEL.ids.has(id));
      const bi = $('#bb-info'); if (bi) bi.innerHTML = selInfo();
      return;
    }
    openTx(txRow.dataset.tx); return;
  }
  const searchRow = e.target.closest('[data-search]');
  if (searchRow) { TF.q = searchRow.dataset.search; TF.cat = 'all'; TF.trip = ''; TF.oneoff = false; go('tx'); return; }
  const pick = e.target.closest('[data-pick]');
  if (pick) {
    const q = pick.closest('.q');
    const grp = A.unknown[+q.dataset.q];
    return assignGroup(grp, pick.dataset.pick, q.querySelector('.always').checked, q.querySelector('.simchk')?.checked ? similarPayees(grp) : []);
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (DEMO && DEMO_BLOCK.has(act)) { toast('Not available in the demo. Nothing here is saved or exported; <b>Exit demo</b> to use your own data.', 4500); return; }
  if (act === 'demo-start') { enterDemo(); return; }
  if (act === 'demo-exit') { exitDemo(); return; }
  try {
    switch (act) {
      case 'create': {
        const p1 = $('#p1').value, p2 = $('#p2').value;
        if (p1.length < 8) { $('#gerr').textContent = 'Use at least 8 characters. Tip: tap Suggest one for me.'; return; }
        if (p1 !== p2) { $('#gerr').textContent = 'The two passphrases do not match.'; return; }
        el.disabled = true; el.innerHTML = '<span class="spinner"></span>Creating…';
        await store.create(p1);
        await store.enableDevice(); lockOff = true;
        showGate.lockChoice = 'off';
        NEW_PASS = p1;
        passphraseDone();
        return;
      }
      case 'reload': location.reload(); return;
      case 'licence': el.outerHTML = `<pre class="lic">${esc(await (await fetch('vendor/pdfjs/LICENSE')).text())}</pre>`; return;
      case 'gate-start': passphraseForm(); return;
      case 'gate-back': welcome(); return;
      case 'gate-help': gateHelp(); return;
      case 'pp-suggest': {
        const v = suggestPassphrase(4);
        $('#p1').value = v; $('#p2').value = v; ppMeter();
        const sh = $('#pp-shown'); sh.classList.remove('hidden');
        sh.innerHTML = `Your passphrase: <b class="pp-word">${esc(v)}</b><br><span class="small">Write it down now. Tap <b>Suggest</b> again for different words.</span>`;
        return;
      }
      case 'bk-suggest': {
        const v = suggestPassphrase(4);
        $('#bk1').value = v; $('#bk2').value = v;
        const sh = $('#bk-shown'); sh.classList.remove('hidden');
        sh.innerHTML = `This backup's passphrase: <b class="pp-word">${esc(v)}</b><br><span class="small">Write it down now, with the backup's date.</span>`;
        return;
      }
      case 'pp-reveal': {
        const v = $('#pp-val'); const on = v.classList.toggle('pp-dots');
        v.textContent = on ? '•'.repeat(Math.min(NEW_PASS.length, 24)) : NEW_PASS; el.textContent = on ? 'Show' : 'Hide';
        return;
      }
      case 'gate-continue':
        if (!$('#p-written').checked) {
          const w = $('#pp-written'); w.classList.remove('nudge'); void w.offsetWidth; w.classList.add('nudge');
          $('#gerr2').textContent = 'Tick the box first: without your passphrase, your backups can\'t be opened by anyone, including us.';
          return;
        }
        NEW_PASS = '';
        el.disabled = true;
        await enterApp();
        S.settings.lockChoice = showGate.lockChoice || 'off'; await persist(); updateLockUI();
        return;
      case 'holder-name': {
        const k = el.dataset.k, [num, d] = k.split('|');
        openSheet(`<h3>Name this card</h3><p class="small">Card ending ${esc(d)} on ${esc(acctName(num))}.</p>
          <label class="fl">Name <input type="text" id="hn-name" maxlength="30" placeholder="e.g. Sam's card" value="${esc(S.settings.cardNames?.[k] || '')}"></label>
          <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" id="hn-save">Save</button></div>`);
        $('#hn-save').onclick = async () => { const v = $('#hn-name').value.trim().slice(0, 30); S.settings.cardNames ||= {}; if (v) S.settings.cardNames[k] = v; else delete S.settings.cardNames[k]; closeSheet(); await persist(); render(); };
        return;
      }
      case 'unlock': {
        el.disabled = true; el.innerHTML = '<span class="spinner"></span>Unlocking…';
        const typed = $('#p1').value, tidy = typed.trim();
        // iPad and iPhone keyboards often add a space at the end, so try without it too.
        if (await store.unlockWithPassphrase(typed) || (tidy !== typed && await store.unlockWithPassphrase(tidy))) return enterApp();
        el.disabled = false; el.textContent = 'Unlock';
        $('#gerr').textContent = 'Wrong passphrase.';
        return;
      }
      case 'unlock-bio':
        unlocking = true;
        try { if (await store.unlockWithBio()) return enterApp(); } catch (err) { console.error(err); } finally { unlocking = false; }
        $('#gerr').textContent = 'Face ID / Touch ID did not unlock. Use your passphrase.';
        return;
      case 'load-again': location.reload(); return;
      case 'load-erase':
        if (await confirmBox('Erase and restore a backup', 'This permanently deletes the data on this device. Only do it if you have a backup file and know its passphrase. After this, create a passphrase, then go to Settings → Data → Restore from backup.', 'Erase this device', true)) {
          await store.erase(); location.reload();
        }
        return;
      case 'forgot':
        if (await confirmBox('Forgot passphrase', 'Your data cannot be recovered without the passphrase. You can erase everything and start again, then restore from a backup file if you have one (it needs the passphrase that was used when the backup was made).', 'Erase and start again', true)) {
          await store.erase(); location.reload();
        }
        return;
      case 'lock': return lockNow();
      case 'share': setShare(!share); render(); return;
      case 'chart': S.settings.chart = el.dataset.v; await persist(); render(); return;
      case 'pick': $('#file').click(); return;
      case 'skip': { const q = el.closest('.q'); skipped.add(A.unknown[+q.dataset.q].key); await persist(); refresh(); return; }
      case 'unskip': skipped.clear(); await persist(); refresh(); return;
      case 'small-later': { for (const g of smallPayees()) skipped.add(g.key); await persist(); refresh(); toast('Small payees put aside for later. They still count in totals as uncategorised.', 4000); return; }
      case 'small-cat': {
        const list = smallPayees();
        const id = await pickCategory({ title: `One category for ${plural(list.length, 'small payee')}` });
        if (!id) return;
        for (const g of list) { S.overrides[g.key] = { cat: id, sign: 'o', created: new Date().toISOString() }; for (const t of g.txns) delete t.cat; }
        noteWork(1);
        await persist(); toast(`${plural(list.length, 'payee')} → ${esc(catName(id))} (remembered)`, 4000); refresh(); return;
      }
      case 'more': TF.limit += 300; render(); return;
      case 'sel-toggle': SEL.on = !SEL.on; SEL.ids.clear(); render(); return;
      case 'sel-all': for (const id of SEL.shown) SEL.ids.add(id); render(); return;
      case 'sel-none': SEL.ids.clear(); render(); return;
      case 'rsel': { const k = el.closest('.q').dataset.key; RSEL.has(k) ? RSEL.delete(k) : RSEL.add(k); render(); return; }
      case 'rsel-clear': RSEL.clear(); render(); return;
      case 'bulk-apply': {
        noteWork(1);
        const mode = el.dataset.mode, makeDefault = $('#bulk-default')?.checked;
        const id = await pickCategory({ title: mode === 'tx' ? `Category for ${plural(SEL.ids.size, 'transaction')}` : `Category for ${plural(RSEL.size, 'payee')}` });
        if (!id) return;
        return mode === 'tx' ? bulkApplyTx(id, makeDefault) : bulkApplyReview(id);
      }
      case 'pick-cancel': closePicker(null); return;
      case 'pick-new': {
        const p = PK; PK = null; $('#picker').classList.add('hidden');
        addCategoryForm(id => p.res(id), p.q.trim());
        return;
      }
      case 'rv-new': {
        const q = el.closest('.q'); const grp = A.unknown[+q.dataset.q]; const always = q.querySelector('.always').checked;
        addCategoryForm(id => assignGroup(grp, id, always));
        return;
      }
      case 'rtx-toggle': {
        const k = el.closest('.q').dataset.key, d = el.closest('details');
        ROPEN.delete(k); ROPEN.delete('-' + k); ROPEN.add(d.open ? '-' + k : k);
        return; // the browser opens or closes it
      }
      case 'rt-sel': { const id = el.dataset.id; TSEL.has(id) ? TSEL.delete(id) : TSEL.add(id); render(); return; }
      case 'rt-all': {
        const grp = A.unknown[+el.closest('.q').dataset.q]; const ids = grp.txns.slice(0, 40).map(t => t.id);
        const all = ids.every(id => TSEL.has(id));
        for (const id of ids) all ? TSEL.delete(id) : TSEL.add(id);
        render(); return;
      }
      case 'rt-trip': {
        const grp = A.unknown[+el.closest('.q').dataset.q]; const mine = new Set(grp.txns.map(t => t.id));
        for (const id of [...TSEL]) if (!mine.has(id)) TSEL.delete(id); // one card at a time
        tripSheet([...TSEL], 'review'); return;
      }
      case 'bulk-trip': {
        if (!SEL.ids.size) { toast('Select some transactions first.'); return; }
        tripSheet([...SEL.ids], 'tx'); return;
      }
      case 'rt-tripnew': {
        const sel = S.txns.filter(t => TRIP_FOR?.ids.includes(t.id)).map(t => t.pdate || t.date).sort();
        TRIP_AFTER = id => setTrip(id);
        tripForm({ start: sel[0], end: sel[sel.length - 1] }); return;
      }
      case 'rt-tripset': return setTrip(el.dataset.v);
      case 'alw-edit': alwSheet(el.dataset.k, el.dataset.s); return;
      case 'alw-reset': ALW.delete(el.dataset.k + '|' + el.dataset.s); closeSheet(); render(); return;
      case 'alw-save': {
        noteWork(1);
        const text = $('#alw-text').value.trim(), k = el.dataset.k, sg = el.dataset.s;
        const m = matchInfo(text, sg, bookOf(k));
        if (m.short || !m.payees.some(p => p.key === k)) { $('#alw-info').innerHTML = alwInfoHtml(text, sg, k); return; }
        if (norm(text) === norm(k)) ALW.delete(k + '|' + sg); else ALW.set(k + '|' + sg, { text, also: $('#alw-also').checked });
        closeSheet(); render(); return;
      }
      case 'del-match': S.matches = S.matches.filter((x, i) => i !== +el.dataset.i); await persist(); refresh(); return;
      case 'pick-all': PK.all = true; drawPicker(); return;
      case 'pick-fewer': PK.all = false; drawPicker(); return;
      case 'pick-more': {
        const q = el.closest('.q'); const grp = A.unknown[+q.dataset.q];
        const id = await pickCategory({ title: grp.display, all: true, suggest: quick(grp.txns.some(t => t._trip), bookOf(grp.key) === 'biz') });
        if (id) return assignGroup(grp, id, q.querySelector('.always').checked, q.querySelector('.simchk')?.checked ? similarPayees(grp) : []);
        return;
      }
      case 'guess-change': {
        noteWork(1);
        const grp = A.guesses[+el.closest('[data-g]').dataset.g];
        const id = await pickCategory({ title: grp.display, current: grp.txns[0]._cat });
        if (!id) return;
        S.overrides[grp.key] = { cat: id, sign: grp.txns[0].cents < 0 ? 'o' : 'i', created: new Date().toISOString() };
        delete S.guesses[grp.key];
        await persist(); refresh(); toast(`${esc(grp.display)} → ${esc(catName(id))}`); return;
      }
      case 'tx-cat': {
        const groups = [...new Set([...CFG.cats.values()].filter(c => c.cls === 'living').map(c => c.group))];
        const v = await pickCategory({ title: 'Show transactions in', current: TF.cat, noNew: true, extra: [['all', 'All categories', 'overview'], ['flag', 'Needs review', 'review'], ...groups.map(g => [`g:${g}`, `${g} (all)`, groupIcon(g)])] });
        if (v) { TF.cat = v; TF.limit = 150; render(); }
        return;
      }
      case 'tx-pickcat': {
        const v = await pickCategory({ title: 'Category', current: $('#tx-cat').value });
        if (v) { $('#tx-cat').value = v; el.style.setProperty('--c', `var(${catColor(v)})`); el.innerHTML = `${gIcon(cat(v).group)}${esc(catName(v))}`; }
        return;
      }
      case 'cp-gran': CP.gran = el.dataset.v; render(); return;
      case 'cat-back': go(CP.back && CP.back !== 'cat' ? CP.back : 'overview'); return;
      case 'cat-alltx': TF.cat = CP.kind === 'group' ? 'g:' + CP.id : CP.id; TF.q = ''; TF.trip = ''; TF.oneoff = false; TF.limit = 150; go('tx'); return;
      case 'menu':
        openSheet(`<div class="grab"></div><h3>More</h3><div class="menu-list">${[...(SU().done ? [] : [['setup', 'Finish setting up', 'spark']]), ['recurring', 'Recurring payments'], ['statements', 'Statements'], ['settings', 'Settings'], ['help', 'Help']].map(([v, l, ic]) => `<button data-go="${v}">${icon(ic || v)}${l}</button>`).join('')}</div>`);
        return;
      case 'bud-save':
        noteWork(0, true);
        S.budget = { ...(S.budget || {}), target: budgetPlan(budgetTarget).sum, saved: new Date().toISOString() };
        budgetTarget = null; await persist(); render(); toast('Budget saved. Tracking is on.'); return;
      case 'bud-reset':
        if (S.budget?.set && Object.keys(S.budget.set).length && !(await confirmBox('Reset budget?', 'Removes your own amounts and sets the target back to your average.', 'Reset'))) return;
        S.budget = S.budget?.saved ? { saved: S.budget.saved, set: {}, target: null } : null; budgetTarget = null; await persist(); render(); return;
      case 'bud-month': budgetMonth = el.dataset.v; render(); return;
      case 'bt-sel': BT = { kind: el.dataset.kind, id: el.dataset.id }; render(); document.querySelector('.track')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
      case 'bt-all': BT = BT.kind === 'cat' && lineGroup(BT.id) ? { kind: 'group', id: lineGroup(BT.id) } : { kind: '', id: '' }; render(); return;
      case 'bud-line': {
        const id = el.dataset.id;
        const cur = S.budget?.set?.[id];
        const v = await ask({ title: lineName(id), label: 'Amount per month in dollars (blank = automatic)', type: 'text', value: cur != null ? String(cur / 100) : '', note: 'Your own amount stays fixed when you move the slider. Leave it blank to let the slider set it.', allowEmpty: true });
        if (v === null) return;
        S.budget ||= {}; S.budget.set ||= {};
        const n = parseFloat(String(v).replace(/[$,\s]/g, ''));
        if (v === '' || isNaN(n)) delete S.budget.set[id]; else S.budget.set[id] = Math.round(n * 100);
        await persist(); render(); return;
      }
      case 'book': BOOK = el.dataset.v; SEL.on = false; SEL.ids.clear(); render(); return;
      case 'acct-biz': {
        const a = S.accounts[el.dataset.n];
        a.business = !a.business;
        if (a.business && !hasBizCats()) addBizCats();
        await persist(); refresh();
        toast(`${esc(acctLabel(a))}: ${a.business ? 'business account. Its spending is kept apart from household.' : 'household account.'}`, 5000); return;
      }
      case 'biz-cats': addBizCats(); await persist(); refresh(); toast('Business categories added. Rename or add more in Settings → Your categories.', 5000); return;
      case 'feat': {
        const k = el.dataset.k;
        S.settings.features[k] = !FEAT(k);
        await persist(); refresh();
        toast(`${FEATURES.find(f => f[0] === k)[1]}: ${FEAT(k) ? 'on' : 'off'}.`); return;
      }
      case 'lock-toggle':
        if (lockOff) { if (!(await provePassphrase())) return; await store.disableDevice(); lockOff = false; S.settings.lockChoice = 'on'; toast('The app will now ask for your passphrase when it opens.', 5000); }
        else { await store.enableDevice(); lockOff = true; S.settings.lockChoice = 'off'; toast('The app now opens without a passphrase on this device.', 5000); }
        await persist(); updateLockUI(); render(); return;
      case 'close-sheet': closeSheet(); return;
      case 'tx-save': noteWork(1); return saveTx(el.dataset.id);
      case 'tx-reset': { const t = S.txns.find(x => x.id === el.dataset.id); for (const k of ['cat', 'trip', 'oneoff']) delete t[k]; await persist(); closeSheet(); refresh(); return; }
      case 'guess-ok': {
        noteWork(1);
        const grp = A.guesses[+el.closest('[data-g]').dataset.g];
        S.overrides[grp.key] = { cat: grp.cat, sign: grp.txns[0].cents < 0 ? 'o' : 'i', via: 'kept', created: new Date().toISOString() };
        delete S.guesses[grp.key];
        await persist(); refresh(); return;
      }
      case 'guess-hi': {
        noteWork(1);
        const hi = A.guesses.filter(x => x.conf === 'high');
        for (const grp of hi) { S.overrides[grp.key] ||= { cat: grp.cat, sign: grp.txns[0].cents < 0 ? 'o' : 'i', via: 'kept', created: new Date().toISOString() }; delete S.guesses[grp.key]; }
        await persist(); refresh(); toast(`Kept ${plural(hi.length, 'guess')}.`.replace('guesss', 'guesses')); return;
      }
      case 'fmt-ai': closeSheet(); if (lastImport?.[+el.dataset.i]) lastImport[+el.dataset.i].skipped = false; await fmtFromResult(+el.dataset.i); return;
      case 'q-next': closeSheet(); await fmtFromResult(+el.dataset.i); return;
      case 'q-skip': aiSkip(); render(); return;
      case 'q-skipall': for (const { r } of pendingAi()) { r.skipped = true; r.msg = 'Skipped: nothing loaded. Load the file again any time to set it up.'; } render(); return;
      case 'q-open': if (pendingAi().length >= 2 || aiQ.start >= 2) { aiQ.start = Math.max(aiQ.start, 2); showQueue(); } else { const x = pendingAi()[0]; if (x) await fmtFromResult(x.i); } return;
      case 'fmt-del': {
        const f = FMTS().find(x => x.id === el.dataset.id); if (!f) return;
        if (!(await confirmBox('Delete this layout?', `“${esc(f.name)}” will be forgotten. Transactions already loaded with it stay. Files like it will need setting up again.`, 'Delete', true))) return;
        S.settings.formats = FMTS().filter(x => x !== f); await persist(); render(); return;
      }
      case 'csvl-del': {
        const L = (S.settings.csvLayouts || {})[el.dataset.id]; if (!L) return;
        if (!(await confirmBox('Delete this CSV layout?', `“${esc(L.name || 'CSV')}” will be forgotten. Transactions already loaded stay. Files like it will need setting up again.`, 'Delete', true))) return;
        delete S.settings.csvLayouts[el.dataset.id]; await persist(); render(); return;
      }
      case 'help-open': {
        const h = el.dataset.h; closeSheet(); go('help');
        const d = document.querySelector(`.help details[data-h="${h}"]`);
        if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); }
        return;
      }
      case 'su-ai': go('ai'); return;
      case 'su-standard':
        if (!/^basic/.test(S.config?.version || '')) await useConfig(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), 'Standard categories loaded');
        SU().cats = 'standard'; await persist(); render(); window.scrollTo(0, 0); return;
      case 'su-file': {
        const f = await readTextFile('application/json,.json');
        if (!f) return;
        let raw;
        try { raw = JSON.parse(f.text); } catch { toast('That file is not valid JSON.', 5000); return; }
        await useConfig(raw, 'Categories loaded');
        SU().cats = 'file'; await persist(); render(); return;
      }
      case 'su-cats-again': SU().cats = null; SU().reviewDone = false; await persist(); render(); return;
      case 'su-need': SU().need = true; await persist(); refresh(); window.scrollTo(0, 0); return;
      case 'su-tripsdone': SU().trips = true; if (S.settings.home) delete S.settings.home.guessed; await persist(); render(); window.scrollTo(0, 0); return;
      case 'su-reviewdone': SU().reviewDone = true; await persist(); render(); window.scrollTo(0, 0); return;
      case 'su-finish': SU().done = true; noteWork(0, true); await persist(); toast('Setup finished. Help is under the ? button any time.', 5000); go('overview'); return;
      case 'su-skip':
        if (!(await confirmBox('Skip setup?', 'You can still do everything from the tabs. The standard categories stay loaded. Trips and the accountant spreadsheet are off; turn them on in Settings → Features.', 'Skip'))) return;
        SU().done = true; SU().cats ||= 'standard'; await persist(); go('overview'); return;
      case 'ai-back': go(SU().done ? 'review' : 'setup'); return;
      case 'ai-copy': {
        const su = SU();
        su.desc = $('#ai-desc').value; su.sizes = $('#ai-sizes').checked;
        const { text, n } = aiRequest();
        if (!n) { toast('There are no payees to send: everything already has a category.', 5000); return; }
        await persist();
        try { await navigator.clipboard.writeText(text); toast(`Copied a request with ${plural(n, 'payee')}. Paste it into the AI chat and send.`, 5000); }
        catch { await saveFile(`request-for-ai-${localISO()}.txt`, text, 'text/plain', { title: 'Save the request', note: 'Copying was blocked. Save this text file, then open it and copy its text into the AI chat.' }); }
        return;
      }
      case 'ai-check': {
        const su = SU();
        su.reply = $('#ai-reply').value;
        if (!su.reqKeys) { toast('Tap “Copy request” first, so the app knows which payees were sent.', 5000); return; }
        const P = aiParse(su.reply);
        if (!P.placed) { toast(P.bad ? 'None of the reply matched the payees that were sent. Copy the request again and ask the AI to keep the PAYEE KEY exactly.' : 'Nothing found. Paste the AI’s whole reply, starting at CATEGORIES.', 7000); return; }
        su.preview = P; await persist(); render();
        $('#ai-preview')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        return;
      }
      case 'ai-reset': SU().preview = null; await persist(); render(); return;
      case 'ai-apply': {
        noteWork(0, true);
        const P = SU().preview;
        if (P.mode === 'replace' && !(await confirmBox('Use these categories?', `${nCats(P.cats.length)} replace the standard set. Choices you made yourself are kept. You can rename or add categories later in Settings.`, 'Apply'))) return;
        return aiApply();
      }
      case 'aip-rg': {
        const P = SU().preview, g = el.dataset.g;
        const v = await ask({ title: 'Rename group', label: 'Group name', value: g });
        if (!v || v === g) return;
        for (const c of P.cats) if (c.g === g) c.g = v.trim().slice(0, 30);
        await persist(); render(); return;
      }
      case 'aip-rc': {
        e.preventDefault();
        const c = SU().preview.cats[+el.dataset.i];
        const v = await ask({ title: 'Rename category', label: `Category in ${c.g}`, value: c.n });
        if (!v || v === c.n) return;
        c.n = v.trim().slice(0, 40); await persist(); render(); return;
      }
      case 'aip-type': {
        e.preventDefault();
        const c = SU().preview.cats[+el.dataset.i];
        c.t = TYPES[(TYPES.indexOf(c.t) + 1) % TYPES.length]; await persist(); render(); return;
      }
      case 'aip-del': {
        e.preventDefault();
        const P = SU().preview, i = +el.dataset.i, c = P.cats[i];
        if (c.keys.length && !(await confirmBox(`Delete “${c.n}”?`, `Its ${plural(c.keys.length, 'payee')} go to Review for you to sort.`, 'Delete'))) return;
        P.unplaced.push(...c.keys); P.cats.splice(i, 1); await persist(); render(); return;
      }
      case 'aip-move': aiMoveSheet(el.dataset.k); return;
      case 'aip-moveto': {
        const P = SU().preview, k = el.dataset.k, i = +el.dataset.i;
        for (const c of P.cats) c.keys = c.keys.filter(x => x !== k);
        P.unplaced = P.unplaced.filter(x => x !== k);
        const to = P.cats[i];
        if (to && (SU().reqKeys?.[k] !== 'o' || to.t !== 'income')) to.keys.push(k); else P.unplaced.push(k);
        if (to && SU().reqKeys?.[k] === 'o' && to.t === 'income') toast('Money going out can’t be income. Left for Review.', 4000);
        closeSheet(); await persist(); render(); return;
      }
      case 'trip-tx': TF.trip = el.dataset.id; TF.cat = 'all'; TF.q = ''; TF.sort = 'old'; TF.oneoff = false; go('tx'); return;
      case 'trip-add':
        if (el.dataset.start) {
          S.trips.push({ id: 'trip.user_' + Date.now().toString(36), name: el.dataset.name, start: el.dataset.start, end: el.dataset.end, method: 'date_window', user: true });
          await persist(); refresh(); toast('Trip added. Tap Edit to rename it or change the dates.'); return;
        }
        tripForm(); return;
      case 'trip-edit': tripForm(S.trips.find(t => t.id === el.dataset.id)); return;
      case 'trip-save': return saveTrip(el.dataset.id);
      case 'trip-del':
        if (await confirmBox('Delete trip', 'Its transactions stay; they are just no longer tagged to this trip.', 'Delete', true)) {
          S.trips = S.trips.filter(t => t.id !== el.dataset.id); await persist(); refresh();
        }
        return;
      case 'trip-dismiss': S.settings.notTrips.push(el.dataset.start); await persist(); refresh(); return;
      case 'sg-ok': {
        const x = A.suggestions[+el.closest('[data-sg]').dataset.sg];
        S.trips.push({ id: 'trip.user_' + Date.now().toString(36), name: x.name, start: x.start, end: x.end, method: 'date_window', user: true });
        await persist(); refresh(); toast(`Trip added: ${esc(x.name)}.`); return;
      }
      case 'sg-change': { const x = A.suggestions[+el.closest('[data-sg]').dataset.sg]; tripForm({ name: x.name, start: x.start, end: x.end }); return; }
      case 'sg-no': S.settings.notTrips.push(A.suggestions[+el.closest('[data-sg]').dataset.sg].start); await persist(); refresh(); return;
      case 'home-ok': delete S.settings.home.guessed; await persist(); refresh(); return;
      case 'home-change': placeSheet('Where do you live?', async p => { S.settings.home = { name: p.name, st: p.st, lat: p.lat, lon: p.lon }; }); return;
      case 'usual-add': placeSheet('Another usual place', async p => { if (!S.settings.usual.some(u => u.name === p.name && u.st === p.st)) S.settings.usual.push({ name: p.name, st: p.st, lat: p.lat, lon: p.lon }); }); return;
      case 'usual-del': S.settings.usual.splice(+el.dataset.i, 1); await persist(); refresh(); return;
      case 'place-pick': { const p = PLACE_HITS[+el.dataset.i], cb = PLACE_CB; PLACE_CB = null; if (p && cb) await cb(p); closeSheet(); await persist(); refresh(); return; }
      case 'trip-rules': tripRulesSheet(); return;
      case 'trip-rules-save': {
        const v = (id, lo, hi, d) => { const n = Math.round(+$(id).value); return n >= lo && n <= hi ? n : d; };
        const T = S.settings.trip;
        S.settings.trip = { km: v('#tr-km', 20, 2000, T.km), days: v('#tr-days', 1, 14, T.days), near: v('#tr-near', 5, 500, T.near), gap: v('#tr-gap', 1, 30, T.gap || 5) };
        closeSheet(); await persist(); refresh(); return;
      }
      case 'del-stmt': {
        const s = S.statements.find(x => x.id === el.dataset.id);
        const n = S.txns.filter(t => t.stmt === s.id).length;
        if (!(await confirmBox('Remove statement', `Remove ${esc(S.accounts[s.acct]?.nick || s.product)} ${maskAcct(s.acct)}, ${fdy(s.from)} – ${fdy(s.to)} and its ${n} transactions? Your categories and choices are kept. You can upload it again later.`, 'Remove', true))) return;
        S.txns = S.txns.filter(t => t.stmt !== s.id);
        S.statements = S.statements.filter(x => x !== s);
        if (!S.txns.some(t => t.acct === s.acct)) delete S.accounts[s.acct];
        await persist(); refresh(); return;
      }
      case 'del-ov': delete S.overrides[el.dataset.key]; await persist(); refresh(); return;
      case 'import-config': {
        const f = await readTextFile('application/json,.json');
        if (!f) return;
        let raw;
        try { raw = JSON.parse(f.text); } catch { toast('That file is not valid JSON.', 5000); return; }
        if (S.config && !(await confirmBox('Replace categories file?', 'Your payee choices, per-transaction changes and trips you added are kept. Rules, categories and the file\'s trips are replaced.', 'Replace'))) return;
        await useConfig(raw, 'Categories loaded');
        return;
      }
      case 'basic-config': await useConfig(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), 'Basic categories loaded'); return;
      case 'export-config': await saveFile(`categories-${localISO()}.json`, exportConfig()); return;
      case 'import-labels': {
        const f = await readTextFile('text/csv,.csv');
        if (!f) return;
        const labels = labelsFromCSV(f.text);
        S.labels = labels;
        S.labelsInfo = { file: f.name, imported: new Date().toISOString(), rows: labels.length };
        for (const l of labels) if (l.n) S.settings.nicknames[l.a] ||= l.n;
        for (const a of Object.values(S.accounts)) if (!a.nick && S.settings.nicknames[a.num]) a.nick = S.settings.nicknames[a.num];
        await persist(); refresh();
        toast(`Spreadsheet loaded: ${plural(labels.length, 'row')}, ${A.matched.toLocaleString('en-AU')} matched to loaded transactions.${S.txns.length ? '' : ' Now add your statement PDFs.'}`, 6000);
        return;
      }
      case 'del-labels':
        if (await confirmBox('Remove spreadsheet', 'Past transactions will be categorised by your rules and choices instead.', 'Remove', true)) {
          S.labels = []; S.labelsInfo = null; await persist(); refresh();
        }
        return;
      case 'cat-add': addCategoryForm(); return;
      case 'cat-add-save': return addCategory();
      case 'flex': {
        const id = el.dataset.id;
        if (!hasFlex(id)) return;
        const flex = flexState(id) === 'e';
        setFlex([id], flex); loadConfig(); await persist(); refresh();
        toast(`${esc(catName(id))} now counts as ${flex ? 'discretionary' : 'essential'}. Tap again to change it back.`, 4000);
        return;
      }
      case 'flex-group': {
        const ids = [...CFG.cats.values()].filter(c => c.group === el.dataset.group && hasFlex(c.id)).map(c => c.id);
        const flex = el.dataset.v === 'd';
        setFlex(ids, flex); loadConfig(); await persist(); refresh();
        toast(`${ids.length === 1 ? '1 category' : ids.length + ' categories'} in ${esc(el.dataset.group)} now ${ids.length === 1 ? 'counts' : 'count'} as ${flex ? 'discretionary' : 'essential'}.`, 4000);
        return;
      }
      case 'bq-tx': {
        if (!BQ) return;
        const k = el.dataset.k;
        const ids = k === '*flex' ? BQ.flex : k === '*all' ? BQ.all : [k];
        TF.bud = { mo: BQ.mo, ids, title: k === '*flex' ? 'Discretionary' : k === '*all' ? 'Whole budget' : lineName(k), back: view };
        go('tx'); return;
      }
      case 'bq-back': go(TF.bud?.back || 'bcheck'); return;
      case 'bc-back': go('overview'); return;
      case 'bc-amt': {
        // Change one category's monthly budget from Budget check. The monthly total moves by the
        // difference; every other category keeps its amount.
        const id = el.dataset.id;
        const P = budgetPlan(S.budget?.target);
        const l = P.lines.find(x => x.id === id);
        const old = l ? l.amt : 0;
        const v = await ask({ title: lineName(id), label: 'Dollars per month (blank = automatic)', type: 'number', inputmode: 'decimal', value: String(Math.round(old / 100)), note: `Now ${money(old, 0)} a month${l?.set != null ? ' (your amount)' : ' (automatic)'}. Your monthly total changes by the difference; other categories stay the same. Leave blank to go back to automatic.`, allowEmpty: true });
        if (v === null) return;
        const n = parseFloat(String(v).replace(/[$,\s]/g, ''));
        S.budget ||= {}; S.budget.set ||= {};
        let amt;
        if (v === '' || isNaN(n) || n < 0) { delete S.budget.set[id]; amt = !l ? 0 : l.flex ? Math.round(l.base * P.k / 100) * 100 : l.base; }
        else { amt = Math.round(n * 100); S.budget.set[id] = amt; }
        S.budget.target = Math.max(0, P.target + amt - old);
        budgetTarget = null;
        await persist(); render();
        if (amt !== old) toast(`${esc(lineName(id))}: ${money(amt, 0)} a month. Monthly budget now ${money(S.budget.target, 0)}.`, 4000);
        return;
      }
      case 'bc-hidlist': BC_HID = !BC_HID; render(); return;
      case 'bc-hide': case 'bc-show': {
        const id = el.dataset.id, hide = act === 'bc-hide';
        const h = bcHidden(); hide ? h.add(id) : h.delete(id);
        S.settings.bcHide = [...h];
        await persist(); render();
        if (hide) toast(`${esc(lineName(id))} hidden from Budget check. <button class="linkbtn" data-act="bc-show" data-id="${esc(id)}">Undo</button>`, 5000);
        else toast(`${esc(lineName(id))} shown in Budget check.`, 2500);
        return;
      }
      case 'bq-full': {
        const b = TF.bud; TF.bud = null;
        TF.cat = b.ids.length === 1 && CFG.cats.has(b.ids[0]) ? b.ids[0] : 'all'; TF.range = 'tm'; TF.sort = 'new'; TF.q = ''; TF.trip = ''; TF.oneoff = false; TF.limit = 150;
        render(); window.scrollTo(0, 0); return;
      }
      case 'dbl-open': doublesSheet(); return;
      case 'dbl-fix': {
        const P = doubles();
        const pick = [...document.querySelectorAll('[data-dbl]')].filter(x => x.checked).map(x => P[+x.dataset.dbl]).filter(Boolean);
        if (!pick.length) { closeSheet(); return; }
        for (const p of pick) for (const k of EDIT_KEYS) if (p.drop[k] !== undefined && p.keep[k] === undefined) p.keep[k] = p.drop[k];
        const gone = new Set(pick.map(p => p.drop));
        S.txns = S.txns.filter(t => !gone.has(t));
        closeSheet(); await persist(); refresh();
        toast(`Removed ${gone.size === 1 ? '1 copy' : gone.size + ' copies'}.`, 4000);
        return;
      }
      case 'inperson': {
        const id = el.dataset.id;
        if (!canInPerson(id)) return;
        (S.settings.inPerson ||= {})[id] = !inPerson(id);
        await persist(); refresh();
        toast(`${esc(catName(id))}: ${inPerson(id) ? 'in person. Spending here near home now ends a trip.' : 'not in person. Spending here no longer ends a trip.'}`, 4000);
        return;
      }
      case 'join-ok': {
        const j = A.joins[+el.closest('[data-jn]').dataset.jn];
        const list = j.ids.map(id => S.trips.find(t => t.id === id)).filter(Boolean);
        const keep = list[0], gone = new Set(list.slice(1).map(t => t.id));
        keep.start = j.start; keep.end = j.end;
        const extra = [...new Set(list.flatMap(t => t.extra_payees || []))];
        if (extra.length) keep.extra_payees = extra;
        if (keep.method === 'payee_match' || !keep.method) keep.method = 'date_window';
        S.trips = S.trips.filter(t => !gone.has(t.id));
        for (const t of S.txns) if (gone.has(t.trip)) t.trip = keep.id;
        await persist(); refresh(); toast(`Joined into one trip: ${esc(keep.name)}, ${fdy(keep.start)} – ${fdy(keep.end)}.`, 5000); return;
      }
      case 'join-no': (S.settings.notJoins ||= []).push(A.joins[+el.closest('[data-jn]').dataset.jn].key); await persist(); refresh(); return;
      case 'det': case 'det-all': {
        const k = el.dataset.k;
        if (act === 'det-all') DET_ALL.add(k); else if (DET.has(k)) DET.delete(k); else DET.add(k);
        const host = el.closest('[data-detk]') || document.querySelector(`[data-detk="${CSS.escape(k)}"]`);
        if (!host) { render(); return; }
        host.querySelector(':scope > .detl')?.remove();
        if (DET.has(k)) host.insertAdjacentHTML('beforeend', detList(k));
        const b = document.querySelector(`.detb[data-k="${CSS.escape(k)}"]`);
        if (b) { const n = txFor(k).length; b.textContent = `${DET.has(k) ? 'Hide' : 'Show'} ${plural(n, 'transaction')}`; b.setAttribute('aria-expanded', DET.has(k)); }
        return;
      }
      case 'cat-rename': {
        const f = findCat(el.dataset.id);
        if (!f) { toast('Built-in category: rename it in your categories file.'); return; }
        const name = await ask({ title: 'Rename category', label: 'Name', type: 'text', value: f.c.name });
        if (name) { f.c.name = name.slice(0, 40); loadConfig(); await persist(); refresh(); }
        return;
      }
      case 'cat-del': {
        const f = findCat(el.dataset.id);
        if (!f) { toast('Built-in category: it cannot be deleted.'); return; }
        const id = f.c.id;
        const n = S.txns.filter(t => t._cat === id).length;
        let to = null;
        if (n || catRefs(id)) {
          if (!(await confirmBox(`Delete “${f.c.name}”?`, `${n ? `${plural(n, 'transaction')} use it. ` : ''}Choose the category they, and your payee choices, rules and budget amount for it, should move to.`, 'Choose category'))) return;
          to = await pickCategory({ title: `Move “${f.c.name}” to…` });
          if (!to || to === id) return;
        } else if (!(await confirmBox(`Delete “${f.c.name}”?`, 'It isn\'t used by any transaction.', 'Delete', true))) return;
        if (to) moveCat(id, to);
        f.list.splice(f.list.indexOf(f.c), 1);
        loadConfig(); await persist(); refresh();
        toast(to ? `Deleted ${esc(f.c.name)}; moved to ${esc(cat(to)?.group || '')} › ${esc(catName(to))}.` : `Deleted ${esc(f.c.name)}.`, 4000);
        return;
      }
      case 'tf-trip-clear': TF.trip = ''; TF.limit = 150; render(); return;
      case 'group-rename': {
        e.preventDefault();
        const old = el.dataset.group;
        const name = await ask({ title: 'Rename group', label: 'Name', type: 'text', value: old });
        if (!name || name === old) return;
        const tax = S.config.taxonomy;
        for (const cls of Object.keys(tax)) if (tax[cls][old]) {
          tax[cls] = Object.fromEntries(Object.entries(tax[cls]).map(([k, v]) => [k === old ? name : k, v]));
        }
        const tt = S.config.trip_tagging;
        if (tt?.applies_to_groups) tt.applies_to_groups = tt.applies_to_groups.map(g => (g === old ? name : g));
        if (open.delete(old)) open.add(name);
        loadConfig(); await persist(); refresh(); return;
      }
      case 'bio-on':
        try { await store.enableBio(); toast('Face ID / Touch ID unlock is on.'); render(); }
        catch (err) { console.error(err); toast(esc(err.name === 'NotAllowedError' ? 'Cancelled.' : err.message || String(err)), 5000); }
        return;
      case 'bio-off': await store.disableBio(); toast('Face ID / Touch ID unlock is off.'); render(); return;
      case 'change-pass': {
        const p = await ask({ title: 'New app passphrase', label: 'New passphrase (8+ characters)', confirm: true, ac: 'new-password', user: true, note: 'Write it down. Your <b>older backups still need the passphrase they were made with</b>, so make a fresh backup with the new one afterwards.' });
        if (p) { await store.changePassphrase(p); await drive.passphraseChanged(p); await sync.passphraseChanged(); toast(`Passphrase changed. ${sync.isOn() ? 'Your other synced devices will ask for the new one. ' : ''}${drive.isOn() ? 'Google Drive backups use the new one from now on.' : 'Make a fresh backup now, so a backup opens with the new one.'}`, 8000); if (drive.isOn()) await persist(); }
        return;
      }
      case 'xp-open': openSheet(xpSheet()); return;
      case 'xp-set': XP[el.dataset.k] = el.dataset.v; if (el.dataset.k === 'range' && el.dataset.v === 'custom' && !XP.from) { XP.from = A.first; XP.to = A.last; } $('#sheet-card').innerHTML = xpSheet(); return;
      case 'xp-go': {
        let r;
        try { r = xpBuild(); } catch (err) { console.error(err); toast('Could not make the spreadsheet: ' + esc(err.message), 10000); return; }
        if (!r.count) { toast('No transactions for that account and period. Pick another year or account.', 6000); return; }
        // Show the result first; opening then starts from its own tap (iPad is strict about that).
        XPFILE = new File([r.bytes], r.name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        if (XPURL) URL.revokeObjectURL(XPURL);
        XPURL = URL.createObjectURL(XPFILE);
        $('#sheet-card').innerHTML = `<h3>Your spreadsheet is ready</h3>
          <p class="small">${esc(r.name)} · ${plural(r.count, 'transaction')}${r.gaps ? ' · <b>some statements missing</b>, see the Check sheet' : ''}</p>
          <p class="small muted">Tap <b>Open</b>. The file opens in Numbers or a preview; use its share icon to email it to your accountant or save it to Files.</p>
          <div class="btns"><button class="iconbtn" data-act="close-sheet">Close</button><a class="primary btnlink" href="${XPURL}" download="${esc(r.name)}" target="_blank" rel="noopener">Open</a></div>`;
        return;
      }
      case 'backup': {
        const p = await backupPassSheet();
        if (!p) return;
        toast('<span class="spinner"></span>Encrypting…', 0);
        const text = await store.exportBackup(strip(S), p);
        hideToast();
        if (await saveFile(`muz-spend-backup-${localISO()}.json`, text, 'application/json', { title: 'Backup ready', note: 'Tap <b>Save</b>, then <b>Download</b>. It goes to the Files app → <b>Downloads</b>. Move it to iCloud Drive (or keep it there) so it survives losing this iPad. It opens only with the passphrase you just chose.' })) {
          S.settings.lastBackup = new Date().toISOString(); S.settings.bk = { n: 0, big: 0 }; await persist(false); render(); toast('Backup saved to Files → Downloads.', 6000);
        }
        return;
      }
      case 'restore': $('#backup-file').click(); return;
      case 'drive-connect': await driveConnect(); return;
      case 'drive-backup': closeSheet(); await driveBackup(); return;
      case 'drive-restore': await driveRestore(); return;
      case 'drive-pick': {
        const f = DLIST[+el.dataset.i]; closeSheet();
        const text = await driveJob('Getting the backup', () => drive.read(f), 'restore');
        if (text) await restoreBackup(text);
        return;
      }
      case 'drive-signin': closeSheet(); await driveSignIn(el.dataset.then || 'backup'); return;
      case 'sync-show': go('settings'); $('#syncrow')?.scrollIntoView({ block: 'center' }); return;
      case 'sync-on': closeSheet(); await syncOn(); return;
      case 'sync-now': toast('Syncing…', 0); syncAsked = true; try { await sync.now(); } finally { syncAsked = false; } { const s = sync.status(); toast(s.is === 'synced' ? 'Synced.' : esc(syncWords(s) || ''), 4000); } return;
      case 'sync-off': if (await confirmBox('Stop syncing this device?', 'Changes here no longer reach your other devices, or theirs this one. Your data on this device stays, and so do the synced files in your Drive.', 'Turn off')) { await sync.turnOff(); render(); toast('Syncing is off on this device.', 4000); } return;
      case 'sync-pass': if (await syncAsk('The app passphrase was changed on another device. Type the new one. This device’s own passphrase stays as it is.', pass => driveJob('Checking', () => sync.newPassphrase(pass).then(r => (r ? true : 'wrong')), 'synced'))) toast('Syncing again.', 4000); return;
      case 'drive-later': await drive.later(); render(); return;
      case 'drive-off': if (await confirmBox('Disconnect Google Drive?', 'The app stops backing up to Google Drive from this device. Backups already there stay, in the folder “Muz Spend Analyser”. Your data on this device stays too.' + (sync.isOn() ? ' <b>Syncing stops on this device as well.</b>' : ''), 'Disconnect')) { await sync.turnOff(); await drive.disconnect(); render(); toast('Disconnected. The backups are still in your Drive.', 5000); } return;
      case 'bk-later': { const b = BK(); b.until = new Date(Date.now() + 7 * 864e5).toISOString(); b.sn = b.n; b.sb = b.big; await persist(); render(); toast('OK, a reminder again in a week, or after more changes.'); return; }
      case 'bk-why': openSheet(backupWhy()); return;
      case 'erase': {
        const typed = await ask({ title: 'Reset app', label: 'Type RESET to confirm', type: 'text', note: 'This permanently deletes all statements, categories, spreadsheet, choices and keys from this device. Export a backup first if you might want them back.' + (sync.isOn() ? ' Your other synced devices, and the files in your Drive, are not touched.' : '') });
        if (typed === 'RESET') { await store.erase(); location.reload(); }
        else if (typed) toast('Not reset: type RESET in capitals.');
        return;
      }
      case 'update-ask': await askUpdate(); return;
      case 'apply-update': await applyUpdate(); return;
    }
  } catch (err) {
    if (err.shown) return;
    console.error(err);
    toast('Something went wrong: ' + esc(err.message || String(err)), 6000);
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'p1' && !$('#gate').classList.contains('hidden')) {
    const b = document.querySelector('[data-act="unlock"],[data-act="create"]');
    if (b && (b.dataset.act === 'unlock' || $('#p2')?.value)) b.click();
    else $('#p2')?.focus();
  }
  if (e.key === 'Enter' && e.target.id === 'p2') document.querySelector('[data-act="create"]')?.click();
  if (e.key === 'Escape') { if (PK) closePicker(null); else closeSheet(); }
});

document.addEventListener('change', async e => {
  const f = e.target.dataset?.f;
  if (f) { F[f] = e.target.value; render(); return; }
  const tf = e.target.dataset?.tf;
  if (tf && tf !== 'q') { TF[tf] = e.target.value; TF.limit = 150; render(); return; }
  const tfc = e.target.dataset?.tfc;
  if (tfc) { TF[tfc] = e.target.checked; TF.limit = 150; render(); return; }
  const xpd = e.target.dataset?.xpd;
  if (xpd) { XP[xpd] = e.target.value; if (XP.from && XP.to && XP.from > XP.to) [XP.from, XP.to] = [XP.to, XP.from]; $('#sheet-card').innerHTML = xpSheet(); return; }
  const tfd = e.target.dataset?.tfd;
  if (tfd) { const [f0, t0] = txBounds(); TF.from = f0; TF.to = t0; TF[tfd] = e.target.value; if (TF.from > TF.to) [TF.from, TF.to] = [TF.to, TF.from]; TF.limit = 150; render(); return; }
  const fdk = e.target.dataset?.fd;
  if (fdk) { const [f0, t0] = rangeBounds(); F.from = f0; F.to = t0; F[fdk] = e.target.value; if (F.from > F.to) [F.from, F.to] = [F.to, F.from]; render(); return; }
  if (e.target.id === 'bud-slider') { budgetTarget = +e.target.value; render(); return; }
  const set = e.target.dataset?.set;
  if (e.target.id === 'tx-always') { $('#tx-alwbox')?.classList.toggle('hidden', !e.target.checked); return; }
  if (e.target.id === 'ai-sizes') { SU().sizes = e.target.checked; await persist(); return; }
  if (set === 'autoLock') { S.settings.autoLock = +e.target.value; await persist(); return; }
  if (e.target.id === 'file') { const files = [...e.target.files]; e.target.value = ''; importFiles(files); return; }
  if (e.target.id === 'backup-file') {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    await restoreBackup(await file.text());
  }
});
/** Asks for the passphrase, says what is in the backup, then replaces everything or nothing. */
async function restoreBackup(text) {
    const p = await ask({ title: 'Restore backup', label: 'Passphrase used for this backup', ac: 'current-password', user: true, note: 'Type the passphrase this backup was made with: usually your app passphrase. Your device may offer to fill it in.' });
    if (!p) return;
    try {
      const { created, data } = await store.importBackup(text, p);
      const next = migrate(data); delete next._migrated; next.appVersion = VERSION;
      const changed = S.txns.length && S.settings.changed > created ? `<b>This device has newer changes, made ${moment(S.settings.changed)}. They will be lost.</b> Cancel and back up first if you want to keep them.</p><p>` : '';
      if (!(await confirmBox('Replace data?', `${changed}This backup was made ${moment(created)}. It has ${data.txns?.length || 0} transactions and ${data.statements?.length || 0} statements. This replaces everything currently on this device (it doesn't merge). Afterwards, switch Face ID and “open without passphrase” on again in Settings if you use them.${sync.isOn() ? '</p><p><b>This device syncs, so your other devices change to match.</b> Turn syncing off first if you don’t want that.' : ''}`, 'Replace'))) return;
      if (sync.isOn()) next.settings.changed = new Date().toISOString();
      saving++;
      try { await store.save(strip(next)); } catch (e) { if (e.elsewhere) return saveFailed(e); console.error(e); throw new Error('The backup could not be saved on this device. Your current data has not been changed.'); } finally { saving--; }
      S = next; loadConfig(); refresh(); if (view === 'setup' && SU().done) go('overview'); toast('Backup restored.');
    } catch (err) { toast(esc(err.message), 5000); }
}
let searchTimer = null, aiTimer = null;
document.addEventListener('input', e => {
  if (e.target.dataset?.lq) { LQ[e.target.dataset.lq] = e.target.value; lqApply(e.target.dataset.lq); return; }
  if (e.target.id === 'alw-text') { const i = e.target; $('#alw-info').innerHTML = alwInfoHtml(i.value, i.dataset.s, i.dataset.k); return; }
  if (e.target.id === 'tx-alwtext') { const i = e.target; $('#tx-alwinfo').innerHTML = alwInfoHtml(i.value, i.dataset.s, i.dataset.k); return; }
  if (S && ['ai-desc', 'ai-reply'].includes(e.target.id)) { SU()[e.target.id === 'ai-desc' ? 'desc' : 'reply'] = e.target.value; clearTimeout(aiTimer); aiTimer = setTimeout(persist, 800); return; }
  if (e.target.id === 'place-q') { placeList(e.target.value); return; }
  if (e.target.id === 'help-q') {
    const q = e.target.value.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll('.help details').forEach(d => {
      const hit = !q || d.textContent.toLowerCase().includes(q);
      d.hidden = !hit; if (hit) shown++;
      if (q && hit && shown === 1) d.open = true; else if (!q) d.open = false;
    });
    $('#help-none').hidden = shown > 0;
    return;
  }
  if (e.target.id === 'bud-slider') {
    budgetTarget = +e.target.value;
    const P = budgetPlan(budgetTarget);
    $('#bud-head').innerHTML = budHead(P); $('#bud-lines').innerHTML = budLines(P);
    return;
  }
  if (e.target.dataset?.tf === 'q') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      TF.q = e.target.value; TF.limit = 150;
      render('[data-tf="q"]');
    }, 250);
  }
});

// Chart tooltips
const tip = $('#tip');
function showTip(x, y, html) { tip.innerHTML = html; tip.style.opacity = 1; tip.style.left = Math.max(4, Math.min(x + 12, innerWidth - tip.offsetWidth - 8)) + 'px'; tip.style.top = Math.max(4, y - 44) + 'px'; }
document.addEventListener('pointermove', e => { const t = e.target.closest?.('[data-tip]'); if (t) showTip(e.clientX, e.clientY, t.dataset.tip); else tip.style.opacity = 0; });
document.addEventListener('pointerdown', e => { const t = e.target.closest?.('[data-tip]'); if (t) showTip(e.clientX, e.clientY, t.dataset.tip); else tip.style.opacity = 0; });

// ---------------------------------------------------------------- service worker / updates
// What a new version would interrupt if it took over now, in words that say how to let it through. '' means nothing.
// List what holds unsaved work here. Any screen not listed is safe.
let picking = 0; // when a file picker was opened: choosing a file can take a while without touching the app
document.addEventListener('click', e => { if (e.target.type === 'file') picking = Date.now(); }, true);
for (const ev of ['change', 'cancel', 'pointerdown']) document.addEventListener(ev, () => { picking = 0; }, true);
const TYPED = 'input:not([type]), input[type=text], input[type=password], input[type=number], input[type=date], textarea';
const typing = () => [...document.querySelectorAll(TYPED)].some(i => i.value !== i.defaultValue && i.checkVisibility?.() !== false);
function updateHeld() {
  if (drive.isBusy()) return 'Google Drive has finished';
  return workHeld() || (!S ? '' : share ? 'you turn Share mode off' : !lockOff ? 'the app locks' : '');
}
/** Work on screen that isn't saved yet. */
function workHeld() {
  if (saving || document.querySelector('#toast:not(.hidden) .spinner, #view .spinner, #sheet .spinner')) return 'the app has finished what it is doing';
  if (picking && Date.now() - picking < 5 * 60e3) return 'you have chosen a file';
  if (NEW_PASS || $('#p-written') || (S && !DEMO && view === 'setup')) return 'you have finished or left setup';
  if (DEMO) return 'you exit the demo';
  if (document.querySelector('.sheet:not(.hidden)')) return 'you close the open window';
  if (typing()) return 'you have saved or cleared what you typed';
  if (!S) return '';
  if (pendingAi().length) return 'the statements waiting to be set up are done or skipped';
  if (SEL.on || RSEL.size || TSEL.size || ALW.size) return 'you have finished with the items you ticked or edited';
  if (budgetTarget != null && budgetTarget !== S.budget?.target) return 'you have saved the budget';
  return '';
}
function showUpdate({ stage, version, held, stuck }) {
  document.querySelectorAll('.ver').forEach(el => el.classList.toggle('new', stage === 'ready'));
  const html = stuck ? '<span>A new version can’t get through. Close the app fully (swipe it away) and open it again. Your data stays.</span>'
    : stage === 'ready' && held ? `<span>Version ${esc(version || 'update')} is ready. It switches over once ${held}.</span> <button class="primary sm" data-act="update-ask">Update now</button>` : '';
  const bar = $('#update');
  if (bar.dataset.html !== html) { bar.dataset.html = html; bar.innerHTML = html; }
  bar.classList.toggle('hidden', !html);
}
// So the app comes back on the same tab after switching.
const PLACE = 'muz-spend:place', TABS = ['overview', 'review', 'tx', 'budget', 'trips', 'recurring', 'statements', 'settings', 'help'];
function rememberPlace() { if (S && !DEMO) sessionStorage.setItem(PLACE, JSON.stringify([view, scrollY])); }
function returnToPlace() {
  const saved = sessionStorage.getItem(PLACE);
  sessionStorage.removeItem(PLACE);
  if (!saved || view !== 'overview') return;
  const [v, y] = JSON.parse(saved);
  if (TABS.includes(v)) { go(v); scrollTo(0, y); }
}
let updates = null;
async function askUpdate() {
  if (updates.state().stage !== 'ready') {
    toast('<span class="spinner"></span>Checking for a new version…', 0);
    const r = await updates.check(true);
    if (r === 'failed') return toast('Could not check for a new version. Are you online?', 5000);
    if (r === 'newest') return toast(`You have the newest version, v${VERSION}.`, 4000);
    if (updates.state().stage !== 'ready') return toast('A new version is downloading. The app switches to it by itself.', 5000);
    hideToast();
  }
  const held = updateHeld();
  openSheet(`<h3>Version ${esc(updates.state().version || '')} is ready</h3>
    <p>The app closes and opens again on the new version. Your saved data stays.</p>
    ${held && held !== 'the app locks' ? '<p><b>Anything you haven’t saved is lost,</b> such as typing, ticks or statements still waiting to be set up.</p>' : ''}
    ${S && !DEMO && !lockOff ? '<p>You’ll need to unlock the app again.</p>' : ''}
    ${backupDue() ? '<p>You have changes that aren’t backed up. A backup first is a good idea.</p>' : ''}
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Later</button>${backupDue() ? `<button class="iconbtn" data-act="${backupAct()}">Back up first</button>` : ''}<button class="primary" data-act="apply-update">Update now</button></div>`);
}
async function applyUpdate() {
  if (saving) return toast('Still saving. Try again in a moment.');
  toast('<span class="spinner"></span>Updating…', 0);
  updates.switchNow();
}

// Show unexpected errors on screen (there is no console on an iPad).
addEventListener('error', e => toast('Unexpected error: ' + esc(e.message || String(e.error)), 8000));
addEventListener('unhandledrejection', e => e.reason?.shown || toast('Unexpected error: ' + esc(e.reason?.message || String(e.reason)), 8000));

// ---------------------------------------------------------------- boot
document.querySelectorAll('.ver').forEach(el => (el.textContent = 'v' + VERSION));
document.querySelectorAll('[data-icon]').forEach(el => (el.innerHTML = icon(el.dataset.icon)));
// Google's answer works only once, so a page that brings one never reloads first.
(drive.cameFromGoogle ? Promise.resolve(false) : switchBeforeStart()).then(leaving => {
  if (leaving) return;
  updates = startUpdates({ version: VERSION, holding: updateHeld, show: showUpdate, leaving: rememberPlace });
  return showGate();
});

// Redraw the tracking chart when the screen turns (it uses a narrower layout on phones).
let rsz = 0, wasNarrow = window.innerWidth < 600;
window.addEventListener('resize', () => {
  clearTimeout(rsz);
  rsz = setTimeout(() => { const n = window.innerWidth < 600; if (n !== wasNarrow && view === 'budget' && S?.budget?.saved) render(); wasNarrow = n; }, 250);
});

// For automated tests only (no effect in normal use).
export const _test = { addStatement, state: () => S, refresh: () => refresh(), persist: () => persist(), findDoubles: () => findDoubles() };
