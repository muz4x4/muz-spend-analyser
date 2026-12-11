import * as store from './store.js';
import { parseStatement } from './parser.js';
import {
  analyse, prepareConfig, labelsFromCSV, reviewQueue, findRecurring, suggestTrips, inRollup, spendOf,
  dayNum, isoFromDay, UNCAT, TRIP_OTHER,
} from './engine.js';
import { DEFAULT_CONFIG } from './merchants.js';

export const VERSION = '0.2.3';
const SCHEMA = 2;

let S = null;          // decrypted app state (only while unlocked)
let CFG = null;        // prepared categories file (regexes compiled)
let A = null;          // derived analysis
let view = 'overview';
let share = false;     // Share mode: hide dollar amounts
const F = { range: '12m', acct: 'all', trips: 'incl' };
const TF = { q: '', cat: 'all', acct: 'all', trip: '', sort: 'new', limit: 150, fees: false, oneoff: false };
const open = new Set(); // expanded groups on Overview
const skipped = new Set();
const SEL = { on: false, ids: new Set(), shown: [] }; // multi-select in Transactions
const RSEL = new Set(); // payee keys selected in Review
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
const localISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const plural = (n, w) => `${n.toLocaleString('en-AU')} ${w}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- state
function blank() {
  return {
    schema: SCHEMA, appVersion: VERSION, accounts: {}, statements: [], txns: [],
    config: null, labels: [], labelsInfo: null, overrides: {}, trips: [],
    settings: { autoLock: 5, notTrips: [], nicknames: {}, lastBackup: null },
  };
}
// Upgrades data saved by older versions. Add a step here whenever the schema changes.
function migrate(s) {
  if (!s) return blank();
  const b = blank();
  if ((s.schema || 1) < 2) {
    // v0.2: new categories. Old categories, rules and per-transaction choices no longer apply.
    delete s.rules; delete s.categories;
    for (const t of s.txns || []) delete t.cat;
    s.settings = { autoLock: s.settings?.autoLock || 5, lastBackup: s.settings?.lastBackup || null };
    s._migrated = true;
  }
  s.settings = { ...b.settings, ...(s.settings || {}) };
  for (const k of ['accounts', 'statements', 'txns', 'labels', 'overrides', 'trips']) s[k] ||= b[k];
  if (s.config === undefined) s.config = null;
  s.schema = SCHEMA;
  return s;
}
async function persist() { await store.save(strip(S)); }

function loadConfig() {
  CFG = null;
  if (!S.config) return;
  try { CFG = prepareConfig(S.config); }
  catch (e) { console.error(e); toast('Your categories file has a problem: ' + esc(e.message), 8000); }
}

function refresh() {
  const res = analyse(S, CFG);
  const recurring = CFG ? findRecurring(S) : [];
  const unknown = CFG ? reviewQueue(S, 'unknown').filter(g => !skipped.has(g.key)) : [];
  const guesses = CFG ? reviewQueue(S, 'guess') : [];
  const dates = S.txns.map(t => t.date).sort();
  // Group colours: the 8 biggest living-spending groups get the palette, the rest grey.
  const gTot = new Map();
  for (const t of S.txns) if (t._class === 'living') gTot.set(t._group, (gTot.get(t._group) || 0) + spendOf(t));
  const gColor = new Map([...gTot.entries()].sort((a, b) => b[1] - a[1]).map(([g], i) => [g, i < 8 ? `--s${i + 1}` : '--other']));
  A = { matched: res.matched, recurring, unknown, guesses, gColor, first: dates[0], last: dates[dates.length - 1], suggestions: CFG ? suggestTrips(S, CFG) : [] };
  const n = unknown.length + (guesses.length ? 1 : 0);
  const b = $('#badge');
  b.textContent = unknown.length;
  b.classList.toggle('hidden', !n || !unknown.length);
  render();
}

// ---------------------------------------------------------------- gate
async function showGate() {
  $('#app').classList.add('hidden');
  $('#gate').classList.remove('hidden');
  closeSheet();
  const body = $('#gate-body');
  if (!(await store.hasVault())) {
    body.innerHTML = `
      <p>Create a passphrase to encrypt your data on this device.</p>
      <input type="password" id="p1" placeholder="Passphrase (at least 8 characters)" autocomplete="new-password">
      <input type="password" id="p2" placeholder="Repeat passphrase" autocomplete="new-password">
      <div class="warn">⚠️ There is no way to recover a forgotten passphrase. Your data would be lost. Write it down somewhere safe.</div>
      <button class="primary" data-act="create">Create</button>
      <div class="err" id="gerr"></div>`;
    $('#p1').focus();
    return;
  }
  const meta = await store.getMeta();
  body.innerHTML = `
    <input type="password" id="p1" placeholder="Passphrase" autocomplete="current-password">
    <button class="primary" data-act="unlock">Unlock</button>
    ${meta.bio ? '<button class="iconbtn" data-act="unlock-bio">Unlock with Face ID / Touch ID</button>' : ''}
    <div class="err" id="gerr"></div>
    <p class="small"><button class="linkbtn" data-act="forgot">Forgot passphrase?</button></p>`;
  if (!meta.bio) $('#p1').focus();
}

async function enterApp() {
  let data = null;
  try { data = await store.load(); } catch (e) { console.error(e); }
  S = migrate(data);
  const migrated = S._migrated; delete S._migrated;
  const upgraded = data && data.appVersion && data.appVersion !== VERSION;
  S.appVersion = VERSION;
  if (!data || upgraded || migrated) await persist();
  loadConfig();
  $('#gate').classList.add('hidden');
  $('#app').classList.remove('hidden');
  if (!S.config || !S.txns.length) view = S.config ? 'statements' : 'overview';
  setShare(false);
  refresh();
  touch();
  if (migrated) toast(`Updated to v${VERSION}. The old categories were removed; your statements were kept. Import your categories file to continue, or reset the app in Settings to start fresh.`, 9000);
  else if (upgraded) toast(`Updated to v${VERSION}. Your data was kept.`, 5000);
  store.requestPersist();
}

function lockNow() {
  S = null; A = null; CFG = null;
  store.lock();
  $('#view').innerHTML = '';
  setShare(false);
  showGate();
}

// Auto-lock after inactivity.
let lastActive = Date.now();
function touch() { lastActive = Date.now(); }
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(e => addEventListener(e, touch, { passive: true }));
setInterval(() => {
  if (S && Date.now() - lastActive > (S.settings.autoLock || 5) * 60000) lockNow();
}, 10000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S && Date.now() - lastActive > (S.settings.autoLock || 5) * 60000) lockNow();
});

function setShare(on) {
  share = on;
  document.body.classList.toggle('sharing', on);
  const b = $('#share');
  if (b) { b.textContent = on ? '👁 Share mode on' : '👁'; b.setAttribute('aria-pressed', on); b.title = on ? 'Show dollar amounts' : 'Share mode: hide dollar amounts'; }
}

// ---------------------------------------------------------------- render
function render() {
  if (!S) return;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === view));
  const v = { overview: vOverview, review: vReview, tx: vTx, trips: vTrips, recurring: vRecurring, statements: vStatements, settings: vSettings }[view];
  $('#view').innerHTML = v();
  afterRender();
}
function go(v) { if (v !== view) { SEL.on = false; SEL.ids.clear(); } view = v; render(); window.scrollTo(0, 0); }

const cat = id => CFG?.cats.get(id);
const catName = id => cat(id)?.name || 'Unknown category';
const catColor = id => A.gColor.get(cat(id)?.group) || '--other';
const chip = id => `<span class="chip${id === UNCAT ? ' unk' : ''}" style="--c:var(${catColor(id)})"><i></i>${esc(catName(id))}</span>`;
const tripName = id => S.trips.find(t => t.id === id)?.name || id;
const SRC = {
  manual: 'set by you', history: 'from your spreadsheet', override: 'your choice for this payee', confirmed: 'you chose to leave it uncategorised',
  rule: 'from your rules', 'rule-cond': 'from a rule that depends on amount or month: check it', learned: 'what this payee usually was in your spreadsheet',
  guess: 'a guess from the name: check it', trip: 'unknown payee on a trip', none: 'no rule matched',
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
    <div class="setrow"><div><b>3. Bank statements</b><div class="d">Quarterly or interim ING PDFs, any order.${S.statements.length ? ` Loaded: ${plural(S.statements.length, 'statement')} ✓` : ''}</div></div>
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
  switch (F.range) {
    case 'month': return [monthStart(y, m), last];
    case '3m': return [monthStart(y, m - 2), last];
    case '6m': return [monthStart(y, m - 5), last];
    case '12m': return [monthStart(y, m - 11), last];
    case 'fy': return [m >= 7 ? `${y}-07-01` : `${y - 1}-07-01`, last];
    case 'lfy': return [m >= 7 ? `${y - 1}-07-01` : `${y - 2}-07-01`, m >= 7 ? `${y}-06-30` : `${y - 1}-06-30`];
    default: return [A.first, last];
  }
}
function inScope(t, from, to) {
  return t.date >= from && t.date <= to && (F.acct === 'all' || t.acct === F.acct) &&
    (F.trips === 'incl' || (F.trips === 'excl' ? !t._trip : !!t._trip));
}
const acctLabel = a => `${a.nick || a.product} ${maskAcct(a.num)}`;

function filtersBar() {
  const accts = Object.values(S.accounts);
  const years = [...new Set(S.txns.map(t => t.date.slice(0, 4)))].sort().reverse();
  return `<div class="filters">
    <select data-f="range" aria-label="Period">
      ${[['month', 'Latest month'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'], ['12m', 'Last 12 months'], ['fy', 'This financial year'], ['lfy', 'Last financial year'], ...years.map(y => [y, `Calendar year ${y}`]), ['all', 'All time']]
      .map(([v, l]) => `<option value="${v}"${F.range === v ? ' selected' : ''}>${l}</option>`).join('')}
    </select>
    <select data-f="acct" aria-label="Account"><option value="all">All accounts</option>
      ${accts.map(a => `<option value="${esc(a.num)}"${F.acct === a.num ? ' selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}</select>
    <select data-f="trips" aria-label="Trips">
      ${[['incl', 'Including trips'], ['excl', 'Excluding trips'], ['only', 'Trips only']].map(([v, l]) => `<option value="${v}"${F.trips === v ? ' selected' : ''}>${l}</option>`).join('')}
    </select></div>`;
}

function vOverview() {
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

  return `${filtersBar()}
  <div class="muted small" style="margin:-4px 0 10px">${fdy(from)} – ${fdy(to)}${share ? ' · <b>Share mode</b>: percentages only' : ''}</div>
  ${unknown.length && !share ? `<div class="note">${plural(unknown.length, 'transaction')} (${money(unknown.reduce((s, t) => s - t.cents, 0))}) in this period still need a category. <button class="linkbtn" data-go="review">Review →</button></div>` : ''}
  <div class="grid g4">
    <div class="card tile"><div class="lbl">Living spending</div><div class="val">${share ? '100%' : money(total, 0)}</div><div class="delta">Excludes transfers, super, tax & capital</div></div>
    <div class="card tile"><div class="lbl">Average per month</div><div class="val">${money(regularTotal / months, 0)}</div><div class="delta">${oneoffTotal ? 'Without one-offs · ' : ''}${months < 1.5 ? 'about 1 month' : `${Math.round(months)} months`}</div></div>
    <div class="card tile"><div class="lbl">On trips</div><div class="val">${share ? pct(tripTotal, total) : money(tripTotal, 0)}</div><div class="delta">${plural(tripIds.size, 'trip')}${share ? '' : ` · ${pct(tripTotal, total)} of spending`}</div></div>
    <div class="card tile"><div class="lbl">One-offs</div><div class="val">${share ? pct(oneoffTotal, total) : money(oneoffTotal, 0)}</div><div class="delta">${plural(oneoffs.length, 'item')}${share ? '' : ` · ${pct(oneoffTotal, total)} of spending`}</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Spending by group</h2><div class="sub">Tap a group to see its categories${share ? ' (% of that group)' : ''}</div>
      ${groups.map(g => {
        const isOpen = open.has(g.name);
        const cats = [...g.cats.entries()].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
        return `<div class="catrow" data-group="${esc(g.name)}" style="--c:var(${A.gColor.get(g.name) || '--other'})">
          <span class="nm"><i></i>${isOpen ? '▾' : '▸'} ${esc(g.name)}</span><div><div class="bar" style="width:${(g.total / maxG * 100).toFixed(1)}%"></div></div>
          <span class="amt">${share ? pct(g.total, total) : `${money(g.total, 0)}<span class="pct">${pct(g.total, total)}</span>`}</span></div>
          ${isOpen ? `<div class="subcats">${cats.map(([id, v]) => `<div class="catrow sub" data-cat="${esc(id)}" style="--c:var(${A.gColor.get(g.name) || '--other'})">
            <span class="nm">${esc(catName(id))}</span><div><div class="bar" style="width:${(Math.max(0, v) / maxG * 100).toFixed(1)}%;opacity:.55"></div></div>
            <span class="amt">${share ? pct(v, g.total) : `${money(v, 0)}<span class="pct">${pct(v, g.total)}</span>`}</span></div>`).join('')}</div>` : ''}`;
      }).join('') || '<p class="muted">No spending in this period.</p>'}
    </div>
    <div class="card"><h2>${days > 190 ? 'Monthly' : 'Weekly'} spending</h2><div class="sub">At home vs on trips${oneoffTotal ? ', without one-offs' : ''}</div>
      ${barChart(regular, from, to, days > 190)}
      <div class="legend"><span style="--c:var(--home)"><i></i>At home</span><span style="--c:var(--trip)"><i></i>On a trip</span></div>
    </div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Rollups</h2><div class="sub">A transaction can count in several rollups${share ? '' : ' · average per month'}</div>
      <table><tbody>${CFG.rollups.filter(r => r.id !== 'rollup.living_spend').map(r => {
        const v = living.filter(t => inRollup(CFG, r.id, t)).reduce((s, t) => s + spendOf(t), 0);
        return `<tr><td>${esc(r.name)}</td><td class="n">${share ? pct(v, total) : `${money(v, 0)}<div class="muted small">${money(v / months, 0)}/mth · ${pct(v, total)}</div>`}</td></tr>`;
      }).join('')}</tbody></table>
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

function barChart(spend, from, to, monthly) {
  const buckets = [];
  const key = iso => {
    if (monthly) return iso.slice(0, 7);
    const n = dayNum(iso); const dow = (new Date(n * 86400000).getUTCDay() + 6) % 7; return isoFromDay(n - dow);
  };
  const map = new Map();
  for (let d = dayNum(from); d <= dayNum(to); d++) {
    const k = key(isoFromDay(d));
    if (!map.has(k)) { const b = { k, home: 0, trip: 0 }; map.set(k, b); buckets.push(b); }
  }
  for (const t of spend) {
    const b = map.get(key(t.pdate >= from ? t.pdate : t.date)) || map.get(key(t.date));
    if (b) b[t._trip ? 'trip' : 'home'] += spendOf(t);
  }
  for (const b of buckets) { b.home = Math.max(0, b.home); b.trip = Math.max(0, b.trip); }
  const sumAll = buckets.reduce((s, b) => s + b.home + b.trip, 0);
  const W = 480, H = 220, L = share ? 8 : 46, R = 6, T = 10, B = 26;
  const mx = Math.max(1, ...buckets.map(b => b.home + b.trip));
  const step = niceStep(mx / 100 / 4) * 100;
  const top = Math.ceil(mx / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top);
  const bw = (W - L - R) / buckets.length;
  const w = Math.max(2, Math.min(28, bw - 3));
  let s = '';
  for (let v = 0; v <= top + 1; v += step) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'grid' : 'axis'})"/>`;
    if (!share) s += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 100000 ? '$' + (v / 100000) + 'k' : '$' + v / 100}</text>`;
  }
  const every = Math.ceil(buckets.length / 7);
  buckets.forEach((b, i) => {
    const x = L + i * bw + (bw - w) / 2;
    const h1 = y(0) - y(b.home), h2 = y(0) - y(b.home + b.trip);
    const r = Math.min(4, w / 2);
    if (b.home > 0) s += seg(x, y(b.home), w, h1, b.trip > 0 ? 0 : r, 'var(--home)');
    if (b.trip > 0) s += seg(x, y(b.home + b.trip), w, h2 - h1 - (b.home > 0 ? 2 : 0), r, 'var(--trip)');
    const lbl = monthly ? MON[+b.k.slice(5) - 1] + (b.k.slice(5) === '01' || i === 0 ? ' ' + b.k.slice(2, 4) : '') : fd(b.k);
    if (i % every === 0) s += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${lbl}</text>`;
    const val = v => (share ? pct(v, sumAll) + ' of period' : money(v, 0));
    const tip = `${monthly ? lbl : 'Week of ' + fd(b.k)}: <b>${val(b.home + b.trip)}</b>${b.trip ? `<br>Trip ${val(b.trip)}` : ''}`;
    s += `<rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${monthly ? 'Monthly' : 'Weekly'} spending chart">${s}</svg>`;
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

// ---------------------------------------------------------------- bulk assign
function bulkBar(mode, info) {
  return `<div class="bulkbar" id="bulkbar"><div class="bb-info" id="bb-info">${info}</div>
    <div class="bb-row">${catSelect('', 'id="bulk-cat" aria-label="Category for selected"')}<button class="primary sm" data-act="bulk-apply" data-mode="${mode}">Apply</button><button class="iconbtn" data-act="${mode === 'tx' ? 'sel-toggle' : 'rsel-clear'}">${mode === 'tx' ? 'Done' : 'Clear'}</button></div>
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
  for (const t of sel) { if (!byKey.has(t._d.mkey)) byKey.set(t._d.mkey, []); byKey.get(t._d.mkey).push(t); }
  const defs = new Map(); // key -> sign
  if (makeDefault && id !== UNCAT) for (const [k, a] of byKey) if (a.length >= 2) defs.set(k, a.filter(t => t.cents < 0).length * 2 >= a.length ? 'o' : 'i');
  const others = S.txns.filter(t => defs.has(t._d.mkey) && !SEL.ids.has(t.id) && !t.cat && t._cat !== id && defs.get(t._d.mkey) === (t.cents < 0 ? 'o' : 'i'));
  if (others.length) {
    const ex = new Map();
    for (const t of others) { const k = `${t._d.display}: ${catName(t._cat)}`; ex.set(k, (ex.get(k) || 0) + 1); }
    const list = [...ex.entries()].slice(0, 6).map(([k, n]) => `• ${esc(k)}${n > 1 ? ` (${n})` : ''}`).join('<br>');
    if (!(await confirmBox('Change other transactions too?', `Making ${esc(catName(id))} the default for ${plural(defs.size, 'payee')} also changes ${plural(others.length, 'other transaction')} from them:<br>${list}${ex.size > 6 ? '<br>…' : ''}<br><br>To change only the selected ones, choose Cancel and untick “Make it the default”.`, 'Change all'))) return;
  }
  const now = new Date().toISOString();
  for (const [k, sign] of defs) S.overrides[k] = { cat: id, sign, created: now, via: 'bulk' };
  for (const t of sel) { if (defs.has(t._d.mkey)) delete t.cat; else t.cat = id; }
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
const QUICK = [['food.dining', 'Dining'], ['food.groceries', 'Groceries'], [TRIP_OTHER, 'Trip – other'], [UNCAT, 'Leave uncategorised']];
function vReview() {
  if (!CFG) return setupCard();
  const q = A.unknown, g = A.guesses;
  const allOut = S.txns.filter(t => t._class === 'living' && t.cents < 0).length;
  const flagged = S.txns.filter(t => t._flag === 'unknown').length;
  const pctDone = allOut ? Math.round((allOut - flagged) / allOut * 100) : 100;
  if (!q.length && !g.length) return `<div class="card empty"><p>✅ Nothing to review. Every transaction has a category.</p>${skipped.size ? '<button class="iconbtn" data-act="unskip">Show skipped</button>' : ''}</div>`;
  const shown = q.slice(0, 20);
  for (const k of [...RSEL]) if (!q.some(g => g.key === k)) RSEL.delete(k);
  return `${q.length ? `<div class="note">${plural(q.length, 'payee')} need a category, biggest first. One answer covers every transaction from that payee, now and in future statements (untick “Always” for just these). To give several payees the same category, tick them with ✓ and choose once.</div>
  <div class="small muted">${pctDone}% of spending transactions have a category</div><div class="progress"><span style="width:${pctDone}%"></span></div>
  <details class="card ask"><summary><b>Faster: ask Claude</b> <span class="muted small">copy the unknown payees, paste the answer back</span></summary>
    <p class="small">1. Copy the list (payee names and statement text only; no amounts, dates or account numbers; payments to people are left out).<br>2. Paste it into a Claude chat.<br>3. Copy Claude's whole reply, paste it below and apply.</p>
    <button class="iconbtn" data-act="ask-copy">Copy list for Claude</button>
    <textarea id="ask-reply" rows="5" placeholder="Paste Claude's reply here (lines like  PAYEE => category_id)"></textarea>
    <button class="primary sm" data-act="ask-apply">Apply answers</button>
  </details>
  ${shown.map((grp, i) => {
    const onTrip = grp.txns.some(t => t._trip);
    return `<div class="q${RSEL.has(grp.key) ? ' sel' : ''}" data-q="${i}" data-key="${esc(grp.key)}">
    <div class="top"><button class="tick" data-act="rsel" aria-label="Select ${esc(grp.display)}" aria-pressed="${RSEL.has(grp.key)}">✓</button><div style="flex:1;min-width:0"><div class="merch">${esc(grp.display)}</div><div class="muted small">${esc(grp.txns[0].type || (grp.kind === 'payment' ? 'Payment' : 'Purchase'))} · ${plural(grp.txns.length, 'transaction')} · ${grp.txns.length > 1 ? `${fdy(grp.txns[grp.txns.length - 1].date)} – ` : ''}${fdy(grp.txns[0].date)}${onTrip ? ` · on trip: ${esc(tripName(grp.txns.find(t => t._trip)._trip))}` : ''}</div></div><div class="amt">${money(grp.total)}</div></div>
    <details><summary>Statement text</summary>${grp.txns.slice(0, 6).map(t => `<div>${fdy(t.date)} · ${money(-t.cents)} · ${esc((t.lines || []).join(' / '))} · ${esc(S.accounts[t.acct]?.nick || maskAcct(t.acct))}</div>`).join('')}</details>
    <div class="opts">${QUICK.filter(([id]) => CFG.cats.has(id) && (id !== TRIP_OTHER || onTrip)).map(([id, l]) => `<button data-pick="${id}">${l}</button>`).join('')}</div>
    <div class="rule">${catSelect('', 'class="pick-sel" aria-label="Category"')}</div>
    <div class="rule"><label><input type="checkbox" class="always" checked> Always for “${esc(grp.key)}”</label> · <button class="linkbtn" data-act="skip">Skip for now</button></div>
  </div>`;
  }).join('')}
  ${q.length > shown.length ? `<p class="muted small" style="text-align:center">${q.length - shown.length} more payees after these.</p>` : ''}
  ${RSEL.size ? bulkBar('review', rselInfo()) : ''}` : ''}
  ${g.length ? `<div class="card"><h2>Check these dining guesses (${g.length})</h2><div class="sub">Not matched by a rule, but the name looks like food or drink. Confirm, or change the ones that are wrong.</div>
    <button class="primary sm" data-act="guess-all">All correct: confirm ${plural(g.length, 'payee')} as Dining</button>
    <table style="margin-top:8px"><tbody>${g.slice(0, 60).map((grp, i) => `<tr data-g="${i}"><td>${esc(grp.display)}<div class="muted small">${plural(grp.txns.length, 'transaction')} · ${fdy(grp.txns[0].date)}</div></td><td class="n">${money(grp.total)}</td>
      <td class="n"><button class="iconbtn" data-act="guess-ok">✓ Dining</button> ${catSelect('', 'class="guess-sel" aria-label="Change category" style="max-width:9em;font-size:13px;padding:5px"')}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

async function assignGroup(grp, id, always) {
  if (always) {
    S.overrides[grp.key] = { cat: id, sign: 'o', created: new Date().toISOString() };
    for (const t of grp.txns) delete t.cat;
  } else for (const t of grp.txns) t.cat = id;
  await persist();
  toast(`${esc(grp.display)} → ${esc(catName(id))}${always ? ' (remembered)' : ''}`);
  refresh();
}

function claudeList() {
  const person = /BSB ACCOUNT|^(MR|MRS|MS|MISS|DR) |TRANSFER/;
  const q = A.unknown.filter(g => g.kind !== 'payment' && g.kind !== 'deposit' && !person.test(g.key));
  const cats = [...CFG.cats.values()].filter(c => c.cls === 'living').map(c => `${c.id} = ${c.group} › ${c.name}${c.notes ? ` (${c.notes})` : ''}`);
  return `Please categorise these payees from my Australian bank statements (Brisbane household). Reply with one line per payee, exactly in the form:
PAYEE KEY => category_id
Use only these category ids. If you can't tell what a business is, use ${UNCAT}.

${cats.join('\n')}

Payees (PAYEE KEY | example statement text):
${q.map(g => `${g.key} | ${(g.txns[0].lines || []).join(' ')}`).join('\n')}`;
}
async function applyClaude(text) {
  const keys = new Map(A.unknown.map(g => [g.key, g]));
  let n = 0, bad = 0;
  for (const line of text.split('\n')) {
    const m = /^\s*[-*•]?\s*(.+?)\s*(?:=>|→|->)\s*`?([a-z_]+\.[a-z0-9_]+)`?\s*$/i.exec(line);
    if (!m) continue;
    const key = m[1].replace(/^`|`$/g, '').trim().toUpperCase();
    const id = m[2].toLowerCase();
    if (!keys.has(key) || !CFG.cats.has(id)) { bad++; continue; }
    if (id === UNCAT) continue;
    S.overrides[key] = { cat: id, sign: 'o', created: new Date().toISOString(), via: 'claude' };
    n++;
  }
  if (!n) { toast(bad ? 'No answers matched the payees or categories in the list.' : 'Nothing found to apply. Paste the lines that look like  PAYEE => category_id.', 6000); return; }
  await persist();
  refresh();
  toast(`Applied ${plural(n, 'answer')}${bad ? ` · ${bad} skipped (unknown payee or category)` : ''}. Check them in Transactions; tap any to change it.`, 6000);
}

// ---------------------------------------------------------------- transactions
function vTx() {
  if (!S.txns.length) return `<div class="card empty"><p>No transactions yet.</p></div>`;
  if (!CFG) return setupCard();
  const q = TF.q.trim().toLowerCase();
  const catOK = t => TF.cat === 'all' || (TF.cat === 'flag' ? !!t._flag : TF.cat.startsWith('g:') ? t._group === TF.cat.slice(2) : t._cat === TF.cat);
  let list = S.txns.filter(t => (TF.acct === 'all' || t.acct === TF.acct) && catOK(t) &&
    (TF.fees || TF.cat === 'fees.bank_fx' || t._cat !== 'fees.bank_fx') &&
    (!TF.trip || t._trip === TF.trip) && (!TF.oneoff || t._oneoff) &&
    (!q || (t._d.display + ' ' + (t.lines || []).join(' ') + ' ' + (t.cents / 100).toFixed(2) + ' ' + catName(t._cat) + ' ' + (t.note || '')).toLowerCase().includes(q)));
  const sorters = { new: (a, b) => (a.pdate < b.pdate ? 1 : a.pdate > b.pdate ? -1 : b.seq - a.seq), old: (a, b) => (a.pdate > b.pdate ? 1 : a.pdate < b.pdate ? -1 : a.seq - b.seq), big: (a, b) => a.cents - b.cents };
  list.sort(sorters[TF.sort]);
  const sum = list.reduce((s, t) => s + t.cents, 0);
  const groups = [...new Set([...CFG.cats.values()].map(c => c.group))];
  return `<div class="filters">
    <input type="search" data-tf="q" placeholder="Search payee, amount, note…" value="${esc(TF.q)}" style="flex:1;min-width:160px">
    <select data-tf="cat"><option value="all">All categories</option><option value="flag"${TF.cat === 'flag' ? ' selected' : ''}>Needs review</option>
      <optgroup label="Groups">${groups.map(g => `<option value="g:${esc(g)}"${TF.cat === 'g:' + g ? ' selected' : ''}>${esc(g)} (all)</option>`).join('')}</optgroup>
      <optgroup label="Categories">${[...CFG.cats.values()].map(c => `<option value="${esc(c.id)}"${TF.cat === c.id ? ' selected' : ''}>${esc(c.group)} › ${esc(c.name)}</option>`).join('')}</optgroup></select>
    <select data-tf="acct"><option value="all">All accounts</option>${Object.values(S.accounts).map(a => `<option value="${esc(a.num)}"${TF.acct === a.num ? ' selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}</select>
    <select data-tf="trip"><option value="">Any trip or none</option>${S.trips.map(t => `<option value="${esc(t.id)}"${TF.trip === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    <select data-tf="sort"><option value="new">Newest first</option><option value="old"${TF.sort === 'old' ? ' selected' : ''}>Oldest first</option><option value="big"${TF.sort === 'big' ? ' selected' : ''}>Largest spend first</option></select>
  </div>
  <div class="muted small" style="margin:-4px 0 8px;display:flex;gap:12px;flex-wrap:wrap">${plural(list.length, 'transaction')}${share ? '' : ` · net ${money(sum)}`}
    <button class="linkbtn" data-act="sel-toggle">${SEL.on ? 'Cancel selecting' : 'Select several'}</button>${SEL.on ? ` <button class="linkbtn" data-act="sel-all">Select all shown</button> <button class="linkbtn" data-act="sel-none">Clear</button>` : ''}
    <label><input type="checkbox" data-tfc="oneoff"${TF.oneoff ? ' checked' : ''}> One-offs only</label>
    <label><input type="checkbox" data-tfc="fees"${TF.fees ? ' checked' : ''}> Show FX fee & rebate rows</label></div>
  <div class="card" style="padding:4px 10px"><table class="txlist${SEL.on ? ' selmode' : ''}"><tbody>
    ${(SEL.shown = list.slice(0, TF.limit).map(t => t.id), list.slice(0, TF.limit)).map(t => `<tr class="click${SEL.on && SEL.ids.has(t.id) ? ' sel' : ''}" data-tx="${esc(t.id)}"><td>${SEL.on ? '<span class="tick" aria-hidden="true">✓</span>' : ''}${fd(t.pdate)}<div class="small">${t.pdate.slice(0, 4)}</div></td>
      <td>${esc(t._d.display)}${t._trip ? `<span class="tag trip">${esc(tripName(t._trip))}</span>` : ''}${t._oneoff ? '<span class="tag">one-off</span>' : ''}${t._recurring ? `<span class="tag">${t._recurring.toLowerCase()}</span>` : ''}${t._src === 'rule-cond' || t._flag === 'guess' ? '<span class="tag warn">check</span>' : ''}${t.note ? '<span class="tag">📝</span>' : ''}<div style="margin-top:3px">${chip(t._cat)}</div></td>
      <td class="n${t.cents > 0 ? ' in' : ''}">${share ? '•••' : (t.cents > 0 ? '+' : '') + money(Math.abs(t.cents), 2)}</td></tr>`).join('')}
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
    <div class="${t.cents > 0 ? 'in' : ''}" style="font-size:22px;font-weight:650">${share ? '•••' : (t.cents > 0 ? '+' : '') + money(t.cents, 2)}</div>
    <div class="kv">
      <div>Date</div><div>${fdy(t.pdate)}${t.pdate !== t.date ? ` (posted ${fdy(t.date)})` : ''}</div>
      <div>Account</div><div>${esc(acct ? acctLabel(acct) : maskAcct(t.acct))}${t.src === 'interim' ? ' · interim statement' : ''}</div>
      <div>Statement text</div><div>${esc(t._full || '—')}</div>
      ${share ? '' : `<div>Balance after</div><div>${money(t.balance, 2)}</div>`}
      <div>Category</div><div>${chip(t._cat)}<div class="muted small">${esc(SRC[t._src] || '')}</div></div>
      <div>Payee key</div><div>${esc(t._d.mkey)}</div>
    </div>
    <label class="fl">Category ${catSelect(t._cat, 'id="tx-cat"')}</label>
    <label class="fl chk"><input type="checkbox" id="tx-always"> Always use this category for “${esc(t._d.mkey)}”</label>
    <label class="fl">Trip <select id="tx-trip"><option value="__auto"${autoTrip ? ' selected' : ''}>Automatic${autoTrip ? ` (${t._trip ? esc(tripName(t._trip)) : 'none'})` : ''}</option>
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
  if (newCat && (newCat !== t._cat || always)) {
    if (always) {
      S.overrides[t._d.mkey] = { cat: newCat, sign: t.cents < 0 ? 'o' : 'i', created: new Date().toISOString() };
      for (const x of S.txns) if (x._d.mkey === t._d.mkey && x.cat && x.cat !== newCat) delete x.cat;
      delete t.cat;
    } else t.cat = newCat;
  }
  const trip = $('#tx-trip').value;
  if (trip === '__auto') delete t.trip; else t.trip = trip;
  const oneoff = $('#tx-oneoff').checked;
  if (oneoff !== t._oneoff) t.oneoff = oneoff;
  const note = $('#tx-note').value.trim();
  if (note) t.note = note; else delete t.note;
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
  return `${A.suggestions.length ? `<div class="card"><h2>Possible new trips</h2><div class="sub">Several days of card spending away from your usual places, not yet part of a trip.</div>
    ${A.suggestions.map(s => `<div class="setrow"><div><b>${esc(s.name)}</b><div class="d">${fdy(s.start)} – ${fdy(s.end)}</div></div>
      <span><button class="primary sm" data-act="trip-add" data-start="${s.start}" data-end="${s.end}" data-name="${esc(s.name)}">Add trip</button> <button class="iconbtn" data-act="trip-dismiss" data-start="${s.start}">Not a trip</button></span></div>`).join('')}</div>` : ''}
  <div class="card"><h2>Trips</h2><div class="sub">Spending is tagged to a trip by date (Daily Debit card spending), and by trip-specific payees such as bookings. Each transaction keeps its own category, so trip fuel also counts in Fuel.</div>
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
      <strong>Add bank statement PDFs</strong><br>
      <span class="small">Quarterly and interim ING statements. A quarterly statement replaces interim transactions for the same dates.</span><br>
      <button class="primary" data-act="pick" style="margin-top:10px">Choose PDFs</button>
      <div class="small" style="margin-top:8px">PDFs are read on this device and not kept. Only the transactions are saved (encrypted). Large files: add about 4 at a time.</div>
    </div>
    ${lastImport ? `<div class="card"><h2>Last upload</h2>${lastImport.map(r => `<div style="padding:6px 0;border-bottom:1px solid var(--grid)"><b>${r.ok ? '✅' : r.skip ? '↩︎' : '⚠️'} ${esc(r.file)}</b><div class="small ${r.ok ? 'muted' : ''}" style="white-space:pre-line">${esc(r.msg)}</div></div>`).join('')}</div>` : ''}
    ${!CFG ? setupCard() : ''}
    ${lab ? `<div class="card"><h2>Spreadsheet</h2><div class="sub">${esc(S.labelsInfo?.file || '')} · imported ${S.labelsInfo ? localDate(S.labelsInfo.imported) : ''}</div>
      <p class="small">${plural(lab, 'row')} · <b>${A.matched.toLocaleString('en-AU')}</b> matched to loaded transactions · ${(lab - A.matched).toLocaleString('en-AU')} waiting for their statements.</p></div>` : ''}
    ${gaps.length ? `<div class="note">⚠️ Gaps between statements:<br>${gaps.join('<br>')}</div>` : ''}
    <div class="card"><h2>Statements loaded</h2><div class="sub">Newest first</div>
    ${st.length ? `<table><thead><tr><th>Period</th><th>Account</th><th class="n">Txns</th><th></th></tr></thead><tbody>
      ${st.map(s => `<tr><td>${fdy(s.from)} – ${fdy(s.to)}${s.interim ? ' <span class="tag">interim</span>' : ''}<div class="muted small">Uploaded ${localDate(s.imported)} · ${s.checked ? 'balances verified ✓' : 'not verified'}${s.replaced ? ` · ${s.replaced} replaced by quarterly` : ''}</div></td>
        <td>${esc(S.accounts[s.acct]?.nick || s.product)}<div class="muted small">${maskAcct(s.acct)}</div></td><td class="n">${S.txns.filter(t => t.stmt === s.id).length}</td>
        <td class="n"><button class="iconbtn" data-act="del-stmt" data-id="${esc(s.id)}" aria-label="Remove statement">✕</button></td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">None yet.</p>'}
    </div>
    ${Object.keys(S.accounts).length ? `<div class="card"><h2>Your accounts</h2><div class="sub">Transfers between these are not spending</div>
      <table><tbody>${Object.values(S.accounts).map(a => `<tr><td>${esc(a.bank)} ${esc(a.product)}${a.nick ? ` · ${esc(a.nick)}` : ''}</td><td class="muted">${maskAcct(a.num)}</td><td class="n">${plural(S.txns.filter(t => t.acct === a.num).length, 'txn')}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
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

const EDIT_KEYS = ['cat', 'trip', 'oneoff', 'note'];
/** Add a parsed statement to the state. Returns a message, or throws. */
function addStatement(r, fileName) {
  const h = r.header;
  const acct = h.accountNumber || 'unknown';
  const interim = !!h.interim;
  if (S.statements.some(s => s.acct === acct && s.from === h.from && s.to === h.to && !!s.interim === interim)) {
    return { skip: true, msg: `Already loaded: ${h.product || 'Account'} ${maskAcct(acct)}, ${fdy(h.from)} – ${fdy(h.to)}${interim ? ' (interim)' : ''}. Nothing changed.` };
  }
  S.accounts[acct] ||= { num: acct, product: h.product || 'Account', bank: h.bank || '', bsb: h.bsb || '' };
  const nick = /^\d+\.\s*(.+)$/.exec(r.sections?.[0] || '');
  if (nick) S.accounts[acct].nick = nick[1].trim();
  else if (!S.accounts[acct].nick && S.settings.nicknames[acct]) S.accounts[acct].nick = S.settings.nicknames[acct];
  const sid = `${acct}|${h.from}|${h.to}${interim ? '|interim' : ''}`;
  const ids = new Set(S.txns.map(t => t.id));
  let seq = S.txns.reduce((m, t) => Math.max(m, t.seq || 0), 0);
  const quarterlyCovers = d => S.statements.some(s => s.acct === acct && !s.interim && d >= s.from && d <= s.to);
  // A quarterly statement replaces interim transactions for the same account and dates.
  let replaced = [];
  if (!interim) {
    replaced = S.txns.filter(t => t.acct === acct && t.src === 'interim' && t.date >= h.from && t.date <= h.to);
    if (replaced.length) {
      const gone = new Set(replaced);
      S.txns = S.txns.filter(t => !gone.has(t));
      for (const t of replaced) ids.delete(t.id);
      for (const s of S.statements) if (s.interim && s.acct === acct) s.replaced = (s.replaced || 0) + replaced.filter(t => t.stmt === s.id).length;
    }
  }
  let added = 0, covered = 0;
  const fresh = [];
  for (const t of r.txns) {
    if (interim && quarterlyCovers(t.date)) { covered++; continue; }
    const id = `${acct}|${t.date}|${t.receipt}|${t.cents}|${t.balance}`;
    if (ids.has(id)) continue;
    ids.add(id);
    const nt = { ...t, id, acct, stmt: sid, seq: ++seq };
    if (interim) nt.src = 'interim';
    S.txns.push(nt);
    fresh.push(nt);
    added++;
  }
  // Carry your edits across from replaced interim transactions (same amount, date within 3 days).
  let carried = 0;
  for (const old of replaced) {
    if (!EDIT_KEYS.some(k => old[k] !== undefined)) continue;
    const m = fresh.find(t => t.cents === old.cents && Math.abs(dayNum(t.date) - dayNum(old.date)) <= 3 && !t._carried);
    if (!m) continue;
    m._carried = true;
    for (const k of EDIT_KEYS) if (old[k] !== undefined) m[k] = old[k];
    carried++;
  }
  for (const t of fresh) delete t._carried;
  S.statements.push({ id: sid, acct, product: h.product || 'Account', from: h.from, to: h.to, count: r.txns.length, added, opening: h.opening, closing: h.closing, imported: new Date().toISOString(), file: fileName, checked: true, interim });
  return {
    ok: true,
    msg: `${S.accounts[acct].nick || h.product || 'Account'} ${maskAcct(acct)} · ${fdy(h.from)} – ${fdy(h.to)}${interim ? ' (interim)' : ''} · ${plural(r.txns.length, 'transaction')} (${added} new) · balances verified ✓` +
      (replaced.length ? `\nReplaced ${plural(replaced.length, 'interim transaction')}${carried ? `; your changes to ${carried} carried across` : ''}.` : '') +
      (covered ? `\n${covered} already covered by a quarterly statement, so skipped.` : ''),
  };
}

async function importFiles(files) {
  if (!files.length) return;
  const results = [];
  toast(`<span class="spinner"></span>Starting…`, 0);
  for (const [n, f] of files.entries()) {
    const stage = msg => toast(`<span class="spinner"></span>${files.length > 1 ? `File ${n + 1} of ${files.length} · ` : ''}${esc(msg)}…`, 0);
    try {
      const r = parseStatement(await readPdf(f, stage));
      if (!r.ok) { results.push({ file: f.name, ok: false, msg: r.error }); continue; }
      results.push({ file: f.name, ...addStatement(r, f.name) });
    } catch (e) {
      console.error(e);
      results.push({ file: f.name, ok: false, msg: `Could not read this PDF. ${e.message || e}\nTechnical detail: ${e.name || 'Error'}${e.stack ? ' · ' + String(e.stack).split('\n')[1]?.trim() : ''}` });
    }
  }
  lastImport = results;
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
  toast(ok ? `Loaded ${plural(ok, 'statement')}.${A.unknown.length ? ` ${plural(A.unknown.length, 'payee')} to review.` : ''}` : 'No new statements loaded.', 4000);
}

// ---------------------------------------------------------------- settings
function vSettings() {
  const ov = Object.entries(S.overrides).sort((a, b) => a[0].localeCompare(b[0]));
  const byGroup = new Map();
  if (CFG) for (const c of CFG.cats.values()) { if (!byGroup.has(c.group)) byGroup.set(c.group, []); byGroup.get(c.group).push(c); }
  const used = new Set(S.txns.map(t => t._cat));
  return `<div class="card"><h2>Categories</h2>
    ${CFG ? `<div class="setrow"><div>Categories file<div class="d">Version ${esc(S.config.version || '—')} · ${CFG.cats.size} categories · ${CFG.rules.length} rules · ${S.trips.length} trips</div></div>
      <span><button class="iconbtn" data-act="import-config">Replace</button> <button class="iconbtn" data-act="export-config">Export</button></span></div>` : `<div class="setrow"><div>Categories file<div class="d">None yet</div></div><span><button class="primary sm" data-act="import-config">Import</button> <button class="iconbtn" data-act="basic-config">Use basic set</button></span></div>`}
    <div class="setrow"><div>Transaction spreadsheet<div class="d">${S.labels.length ? `${plural(S.labels.length, 'row')} · ${A.matched.toLocaleString('en-AU')} matched` : 'None'}. Sets past transactions to the categories and trips you agreed.</div></div>
      <span><button class="iconbtn" data-act="import-labels">${S.labels.length ? 'Replace' : 'Import'}</button>${S.labels.length ? ' <button class="iconbtn" data-act="del-labels">Remove</button>' : ''}</span></div>
    ${CFG ? `<div class="setrow"><div>Your categories<div class="d">Groups and categories. Rename, or add new ones. A category in use cannot be deleted.</div></div><button class="iconbtn" data-act="cat-add">+ Add category</button></div>
    <div class="cats">${[...byGroup.entries()].map(([g, list]) => `<details><summary><b>${esc(g)}</b> <span class="muted small">${esc(list[0].cls)} · ${list.length}</span> <button class="linkbtn small" data-act="group-rename" data-group="${esc(g)}">rename</button></summary>
      ${list.map(c => `<div class="catline"><span>${esc(c.name)} <span class="muted small">${esc(c.id)}</span></span><span><button class="linkbtn small" data-act="cat-rename" data-id="${esc(c.id)}">rename</button>${!used.has(c.id) && !c.added ? ` · <button class="linkbtn small" data-act="cat-del" data-id="${esc(c.id)}">delete</button>` : ''}</span></div>`).join('')}</details>`).join('')}</div>` : ''}
    <div class="setrow"><div>Your payee choices (${ov.length})<div class="d">Made with “Always”. They come before the rules in your file. Tap ✕ to remove one.</div></div></div>
    <div class="rules"><table><tbody>${ov.map(([k, o]) => `<tr><td>${esc(k)}${o.sign === 'i' ? ' <span class="tag">money in</span>' : ''}</td><td>${CFG ? chip(o.cat) : esc(o.cat)}</td><td class="n"><button class="iconbtn" data-act="del-ov" data-key="${esc(k)}" aria-label="Remove">✕</button></td></tr>`).join('') || '<tr><td class="muted">None yet.</td></tr>'}</tbody></table></div>
  </div>
  <div class="card"><h2>Security</h2>
    <div class="setrow"><div>Face ID / Touch ID unlock<div class="d">Uses a passkey saved on this device. Your passphrase always works too.</div></div>
      <span id="bio-slot"><button class="iconbtn" data-act="bio-on">Set up</button></span></div>
    <div class="setrow"><div>Auto-lock<div class="d">Locks and clears the key from memory when idle</div></div>
      <select data-set="autoLock">${[1, 5, 15, 30].map(n => `<option value="${n}"${S.settings.autoLock === n ? ' selected' : ''}>After ${n} minute${n > 1 ? 's' : ''}</option>`).join('')}</select></div>
    <div class="setrow"><div>Change passphrase</div><button class="iconbtn" data-act="change-pass">Change</button></div>
  </div>
  <div class="card"><h2>Data</h2>
    <div class="setrow"><div>Export encrypted backup<div class="d">${S.settings.lastBackup ? `Last backup ${localDate(S.settings.lastBackup)}` : 'No backup yet'}. Includes your categories file, spreadsheet and choices. Needs a passphrase to open.</div></div><button class="iconbtn" data-act="backup">Export</button></div>
    <div class="setrow"><div>Restore from backup<div class="d">Replaces all data on this device with the backup.</div></div><button class="iconbtn" data-act="restore">Import</button></div>
    <div class="setrow"><div>Storage<div class="d" id="storage">${plural(S.txns.length, 'transaction')} · ${plural(S.statements.length, 'statement')} · ${plural(Object.keys(S.overrides).length, 'payee choice')}</div></div></div>
    <div class="setrow"><div>Reset app<div class="d">Erases everything on this device (statements, categories, spreadsheet, choices, keys) so you can start again.</div></div><button class="iconbtn danger" data-act="erase">Reset</button></div>
  </div>
  <p class="muted small" style="text-align:center">Muz Spend Analyser v${VERSION} · data format ${SCHEMA}<br>Personal project · provided as-is · no warranty · not financial advice<br>
  Runs entirely on this device; it makes no network requests apart from loading the app itself.</p>`;
}

async function afterSettings() {
  const meta = await store.getMeta();
  const slot = $('#bio-slot');
  if (slot) {
    if (!store.bioPossible()) slot.innerHTML = '<span class="muted small">Not available here</span>';
    else if (meta.bio) slot.innerHTML = '<span class="small">On ✓</span> <button class="iconbtn" data-act="bio-off">Turn off</button>';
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
  loadConfig();
  await persist();
  refresh();
  toast(`${label}: ${CFG.cats.size} categories, ${CFG.rules.length} rules, ${S.trips.length} trips.`, 5000);
}
function exportConfig() {
  const out = JSON.parse(JSON.stringify(S.config));
  out.trips = S.trips.map(({ user, ...t }) => t);
  out.payee_overrides = Object.entries(S.overrides).map(([payee_key, o]) => ({ payee_key, category_id: o.cat, sign: o.sign }));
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
function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheet-card').innerHTML = ''; }
function ask({ title, label, type = 'password', confirm = false, note = '', value = '' }) {
  return new Promise(res => {
    openSheet(`<h3>${esc(title)}</h3>${note ? `<p class="small muted">${note}</p>` : ''}
      <input type="${type}" id="ask1" placeholder="${esc(label)}" value="${esc(value)}" autocomplete="off">
      ${confirm ? `<input type="${type}" id="ask2" placeholder="Repeat" autocomplete="off">` : ''}
      <div class="err small" id="askerr" style="color:var(--bad)"></div>
      <div class="btns"><button class="iconbtn" id="ask-cancel">Cancel</button><button class="primary" id="ask-ok">OK</button></div>`);
    const i1 = $('#ask1'); i1.focus();
    const done = v => { closeSheet(); res(v); };
    $('#ask-cancel').onclick = () => done(null);
    const ok = () => {
      const v = i1.value.trim();
      if (!v) return;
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
function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    openSheet(`<h3>${esc(title)}</h3><p>${text}</p><div class="btns"><button class="iconbtn" id="c-no">Cancel</button><button class="${danger ? 'iconbtn danger' : 'primary'}" id="c-yes">${esc(okLabel)}</button></div>`);
    $('#c-no').onclick = () => { closeSheet(); res(false); };
    $('#c-yes').onclick = () => { closeSheet(); res(true); };
  });
}
function addCategoryForm() {
  const groups = [...new Set([...CFG.cats.values()].filter(c => c.cls === 'living').map(c => c.group))];
  openSheet(`<h3>Add a category</h3>
    <label class="fl">Group <select id="nc-group">${groups.map(g => `<option>${esc(g)}</option>`).join('')}<option value="__new">New group…</option></select></label>
    <label class="fl hidden" id="nc-newg-l">New group name <input type="text" id="nc-newg" maxlength="30"></label>
    <label class="fl">Category name <input type="text" id="nc-name" maxlength="40" placeholder="e.g. Pets"></label>
    <label class="fl">Counts as <select id="nc-cls"><option value="living">Living spending</option><option value="capital">Capital (not spending)</option><option value="income">Income</option></select></label>
    <div class="err small" id="nc-err" style="color:var(--bad)"></div>
    <div class="btns"><button class="iconbtn" data-act="close-sheet">Cancel</button><button class="primary" data-act="cat-add-save">Add</button></div>`);
  $('#nc-group').onchange = e => $('#nc-newg-l').classList.toggle('hidden', e.target.value !== '__new');
}
async function addCategory() {
  let group = $('#nc-group').value;
  if (group === '__new') group = $('#nc-newg').value.trim();
  const name = $('#nc-name').value.trim();
  const cls = $('#nc-cls').value;
  if (!group || !name) { $('#nc-err').textContent = 'Enter a group and a name.'; return; }
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'x';
  let id = `${slug(group)}.${slug(name)}`;
  while (CFG.cats.has(id)) id += '_2';
  const tax = S.config.taxonomy;
  const existingCls = Object.keys(tax).find(k => tax[k][group]);
  const useCls = existingCls || cls;
  tax[useCls] ||= {};
  (tax[useCls][group] ||= []).push({ id, name, notes: 'Added in the app' });
  loadConfig(); await persist(); closeSheet(); refresh();
  toast(`Added ${esc(group)} › ${esc(name)}.`);
}
function findCat(id) {
  for (const gs of Object.values(S.config.taxonomy)) for (const list of Object.values(gs)) { const c = list.find(x => x.id === id); if (c) return { c, list }; }
  return null;
}

async function saveFile(name, text, type = 'application/json') {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
    try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

function afterRender() {
  if (view === 'settings') afterSettings();
  const drop = $('#drop');
  if (drop) {
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files].filter(f => /pdf$/i.test(f.name) || f.type === 'application/pdf')); };
  }
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async e => {
  const goEl = e.target.closest('[data-go]');
  if (goEl && S) { closeSheet(); go(goEl.dataset.go); return; }
  if (e.target.closest('select, input, textarea, label')) return;
  if (e.target.closest('summary') && !e.target.closest('[data-act]')) return;
  const grpRow = e.target.closest('[data-group]');
  if (grpRow && !e.target.closest('[data-act]')) { const g = grpRow.dataset.group; open.has(g) ? open.delete(g) : open.add(g); render(); return; }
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
    return assignGroup(A.unknown[+q.dataset.q], pick.dataset.pick, q.querySelector('.always').checked);
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  try {
    switch (act) {
      case 'create': {
        const p1 = $('#p1').value, p2 = $('#p2').value;
        if (p1.length < 8) { $('#gerr').textContent = 'Use at least 8 characters.'; return; }
        if (p1 !== p2) { $('#gerr').textContent = 'The two passphrases do not match.'; return; }
        el.disabled = true; el.innerHTML = '<span class="spinner"></span>Creating…';
        await store.create(p1);
        await enterApp();
        return;
      }
      case 'unlock': {
        el.disabled = true; el.innerHTML = '<span class="spinner"></span>Unlocking…';
        if (await store.unlockWithPassphrase($('#p1').value)) return enterApp();
        el.disabled = false; el.textContent = 'Unlock';
        $('#gerr').textContent = 'Wrong passphrase.';
        return;
      }
      case 'unlock-bio':
        try { if (await store.unlockWithBio()) return enterApp(); } catch (err) { console.error(err); }
        $('#gerr').textContent = 'Face ID / Touch ID did not unlock. Use your passphrase.';
        return;
      case 'forgot':
        if (await confirmBox('Forgot passphrase', 'Your data cannot be recovered without the passphrase. You can erase everything and start again, then restore from a backup file if you have one (it needs the passphrase that was used when the backup was made).', 'Erase and start again', true)) {
          await store.erase(); location.reload();
        }
        return;
      case 'lock': return lockNow();
      case 'share': setShare(!share); render(); return;
      case 'pick': $('#file').click(); return;
      case 'skip': { const q = el.closest('.q'); skipped.add(A.unknown[+q.dataset.q].key); refresh(); return; }
      case 'unskip': skipped.clear(); refresh(); return;
      case 'more': TF.limit += 300; render(); return;
      case 'sel-toggle': SEL.on = !SEL.on; SEL.ids.clear(); render(); return;
      case 'sel-all': for (const id of SEL.shown) SEL.ids.add(id); render(); return;
      case 'sel-none': SEL.ids.clear(); render(); return;
      case 'rsel': { const k = el.closest('.q').dataset.key; RSEL.has(k) ? RSEL.delete(k) : RSEL.add(k); render(); return; }
      case 'rsel-clear': RSEL.clear(); render(); return;
      case 'bulk-apply': {
        const id = $('#bulk-cat').value;
        if (!id) { toast('Choose a category first.'); return; }
        return el.dataset.mode === 'tx' ? bulkApplyTx(id, $('#bulk-default').checked) : bulkApplyReview(id);
      }
      case 'close-sheet': closeSheet(); return;
      case 'tx-save': return saveTx(el.dataset.id);
      case 'tx-reset': { const t = S.txns.find(x => x.id === el.dataset.id); for (const k of ['cat', 'trip', 'oneoff']) delete t[k]; await persist(); closeSheet(); refresh(); return; }
      case 'guess-ok': {
        const grp = A.guesses[+el.closest('[data-g]').dataset.g];
        S.overrides[grp.key] = { cat: grp.txns[0]._cat, sign: 'o', created: new Date().toISOString() };
        await persist(); refresh(); return;
      }
      case 'guess-all':
        for (const grp of A.guesses) S.overrides[grp.key] ||= { cat: grp.txns[0]._cat, sign: 'o', created: new Date().toISOString() };
        await persist(); refresh(); toast('Confirmed.'); return;
      case 'ask-copy': {
        const text = claudeList();
        try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into a Claude chat.', 4000); }
        catch { await saveFile(`payees-for-claude-${localISO()}.txt`, text, 'text/plain'); }
        return;
      }
      case 'ask-apply': return applyClaude($('#ask-reply').value);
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
      case 'cat-rename': {
        const f = findCat(el.dataset.id);
        if (!f) { toast('Built-in category: rename it in your categories file.'); return; }
        const name = await ask({ title: 'Rename category', label: 'Name', type: 'text', value: f.c.name });
        if (name) { f.c.name = name.slice(0, 40); loadConfig(); await persist(); refresh(); }
        return;
      }
      case 'cat-del': {
        const f = findCat(el.dataset.id);
        if (!f) return;
        if (S.config.rules.some(r => r.category_id === f.c.id)) { toast('Rules in your file use this category, so it cannot be deleted here.', 5000); return; }
        f.list.splice(f.list.indexOf(f.c), 1);
        loadConfig(); await persist(); refresh(); return;
      }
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
        const p = await ask({ title: 'New passphrase', label: 'New passphrase (8+ characters)', confirm: true, note: 'Old backup files still need the passphrase they were made with.' });
        if (p) { await store.changePassphrase(p); toast('Passphrase changed.'); }
        return;
      }
      case 'backup': {
        const p = await ask({ title: 'Backup passphrase', label: 'Passphrase for this backup', confirm: true, note: 'The backup file is encrypted with this passphrase. Using your normal passphrase is fine.' });
        if (!p) return;
        toast('<span class="spinner"></span>Encrypting…', 0);
        const text = await store.exportBackup(strip(S), p);
        hideToast();
        if (await saveFile(`muz-spend-backup-${localISO()}.json`, text)) {
          S.settings.lastBackup = new Date().toISOString(); await persist(); render(); toast('Backup exported.');
        }
        return;
      }
      case 'restore': $('#backup-file').click(); return;
      case 'erase': {
        const typed = await ask({ title: 'Reset app', label: 'Type RESET to confirm', type: 'text', note: 'This permanently deletes all statements, categories, spreadsheet, choices and keys from this device. Export a backup first if you might want them back.' });
        if (typed === 'RESET') { await store.erase(); location.reload(); }
        else if (typed) toast('Not reset: type RESET in capitals.');
        return;
      }
      case 'apply-update': applyUpdate(); return;
    }
  } catch (err) {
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
  if (e.key === 'Escape') closeSheet();
});

document.addEventListener('change', async e => {
  const f = e.target.dataset?.f;
  if (f) { F[f] = e.target.value; render(); return; }
  const tf = e.target.dataset?.tf;
  if (tf && tf !== 'q') { TF[tf] = e.target.value; TF.limit = 150; render(); return; }
  const tfc = e.target.dataset?.tfc;
  if (tfc) { TF[tfc] = e.target.checked; TF.limit = 150; render(); return; }
  if (e.target.classList.contains('pick-sel') && e.target.value) {
    const q = e.target.closest('.q');
    return assignGroup(A.unknown[+q.dataset.q], e.target.value, q.querySelector('.always').checked);
  }
  if (e.target.classList.contains('guess-sel') && e.target.value) {
    const grp = A.guesses[+e.target.closest('[data-g]').dataset.g];
    S.overrides[grp.key] = { cat: e.target.value, sign: 'o', created: new Date().toISOString() };
    await persist(); refresh(); toast(`${esc(grp.display)} → ${esc(catName(e.target.value))}`); return;
  }
  const set = e.target.dataset?.set;
  if (set === 'autoLock') { S.settings.autoLock = +e.target.value; await persist(); return; }
  if (e.target.id === 'file') { const files = [...e.target.files]; e.target.value = ''; importFiles(files); return; }
  if (e.target.id === 'backup-file') {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const p = await ask({ title: 'Restore backup', label: 'Passphrase used for this backup' });
    if (!p) return;
    try {
      const data = await store.importBackup(await file.text(), p);
      if (!(await confirmBox('Replace data?', `The backup has ${data.txns?.length || 0} transactions and ${data.statements?.length || 0} statements. This replaces everything currently on this device.`, 'Replace'))) return;
      S = migrate(data); delete S._migrated; S.appVersion = VERSION;
      loadConfig(); await persist(); refresh(); toast('Backup restored.');
    } catch (err) { toast(esc(err.message), 5000); }
  }
});
let searchTimer = null;
document.addEventListener('input', e => {
  if (e.target.dataset?.tf === 'q') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      TF.q = e.target.value; TF.limit = 150;
      const pos = e.target.selectionStart;
      render();
      const el = document.querySelector('[data-tf="q"]'); el.focus(); el.setSelectionRange(pos, pos);
    }, 250);
  }
});

// Chart tooltips
const tip = $('#tip');
function showTip(x, y, html) { tip.innerHTML = html; tip.style.opacity = 1; tip.style.left = Math.max(4, Math.min(x + 12, innerWidth - tip.offsetWidth - 8)) + 'px'; tip.style.top = Math.max(4, y - 44) + 'px'; }
document.addEventListener('pointermove', e => { const t = e.target.closest?.('[data-tip]'); if (t) showTip(e.clientX, e.clientY, t.dataset.tip); else tip.style.opacity = 0; });
document.addEventListener('pointerdown', e => { const t = e.target.closest?.('[data-tip]'); if (t) showTip(e.clientX, e.clientY, t.dataset.tip); else tip.style.opacity = 0; });

// ---------------------------------------------------------------- service worker / updates
let waitingWorker = null;
let updateRequested = false;
function applyUpdate() { updateRequested = true; if (waitingWorker) waitingWorker.postMessage('skipWaiting'); else location.reload(); }
function offerUpdate(w) { waitingWorker = w; $('#update').classList.remove('hidden'); }
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker?.register('sw.js').then(reg => {
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(err => console.warn('Service worker not registered', err));
  let reloading = false;
  navigator.serviceWorker?.addEventListener('controllerchange', () => { if (updateRequested && !reloading) { reloading = true; location.reload(); } });
}

// Show unexpected errors on screen (there is no console on an iPad).
addEventListener('error', e => toast('Unexpected error: ' + esc(e.message || String(e.error)), 8000));
addEventListener('unhandledrejection', e => toast('Unexpected error: ' + esc(e.reason?.message || String(e.reason)), 8000));

// ---------------------------------------------------------------- boot
document.querySelectorAll('.ver').forEach(el => (el.textContent = 'v' + VERSION));
showGate();
