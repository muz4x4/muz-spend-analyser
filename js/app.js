import * as store from './store.js';
import { parseStatement } from './parser.js';
import { analyse, findRecurring, findTrips, reviewQueue, categoryMap, isSpend, dayNum, isoFromDay, titleCase } from './engine.js';
import { CATEGORIES } from './merchants.js';

export const VERSION = '0.1.2';
const SCHEMA = 1;

let S = null;          // decrypted app state (only while unlocked)
let A = null;          // derived analysis
let view = 'overview';
const F = { range: '3m', acct: 'all', trips: 'incl' };
const TF = { q: '', cat: 'all', acct: 'all', trip: '', sort: 'new', limit: 150 };
const skipped = new Set();
let lastImport = null;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c, dp) => {
  const v = c / 100, d = dp ?? (Math.abs(v) >= 1000 ? 0 : 2);
  return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fd = iso => { const [y, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1]}`; };
const fdy = iso => { const [y, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1]} ${y}`; };
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (k[0] === '_' ? undefined : v)));
const maskAcct = n => '••' + String(n).slice(-4);
const localDate = iso => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
const localISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------------------------------------------------------------- state
function blank() {
  return {
    schema: SCHEMA, appVersion: VERSION, accounts: {}, statements: [], txns: [], rules: [], categories: [],
    settings: { autoLock: 5, homeWords: [], tripNames: {}, notTrips: [], lastBackup: null },
  };
}
// Upgrades data saved by older versions. Add a step here whenever the schema changes.
function migrate(s) {
  if (!s) return blank();
  const b = blank();
  s.settings = { ...b.settings, ...(s.settings || {}) };
  for (const k of ['accounts', 'statements', 'txns', 'rules', 'categories']) s[k] ||= b[k];
  // if (s.schema < 2) { ...; s.schema = 2; }
  s.schema = SCHEMA;
  return s;
}
async function persist() { await store.save(strip(S)); }

function refresh() {
  analyse(S);
  const cats = categoryMap(S);
  const recurring = findRecurring(S, cats);
  const trips = findTrips(S, cats);
  const queue = reviewQueue(S, recurring).filter(g => !skipped.has(g.key));
  const dates = S.txns.map(t => t.date).sort();
  const pdates = S.txns.map(t => t.pdate).sort();
  A = { cats, recurring, trips, queue, first: dates[0], last: dates[dates.length - 1], firstAny: pdates[0] < dates[0] ? pdates[0] : dates[0] };
  const b = $('#badge');
  b.textContent = queue.length;
  b.classList.toggle('hidden', !queue.length);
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
  const upgraded = data && data.appVersion && data.appVersion !== VERSION;
  S.appVersion = VERSION;
  if (!data || upgraded) await persist();
  $('#gate').classList.add('hidden');
  $('#app').classList.remove('hidden');
  if (!S.txns.length) view = 'statements';
  refresh();
  touch();
  if (upgraded) toast(`Updated to v${VERSION}. Your data was kept. Consider exporting a backup (Settings).`, 6000);
  store.requestPersist();
}

function lockNow() {
  S = null; A = null;
  store.lock();
  $('#view').innerHTML = '';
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

// ---------------------------------------------------------------- render
function render() {
  if (!S) return;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === view));
  const v = { overview: vOverview, review: vReview, tx: vTx, trips: vTrips, recurring: vRecurring, statements: vStatements, settings: vSettings }[view];
  $('#view').innerHTML = v();
  afterRender();
}
function go(v) { view = v; render(); window.scrollTo(0, 0); }

const catName = id => (id ? A.cats.get(id)?.name || 'Unknown category' : 'Needs review');
const catColor = id => (id ? A.cats.get(id)?.color || '--other' : '--other');
const chip = id => `<span class="chip${id ? '' : ' unk'}" style="--c:var(${catColor(id)})"><i></i>${esc(catName(id))}</span>`;

function rangeBounds() {
  if (!A.last) return [null, null];
  const last = A.last;
  const [y, m] = last.split('-').map(Number);
  const monthStart = (yy, mm) => { while (mm < 1) { mm += 12; yy--; } return `${yy}-${String(mm).padStart(2, '0')}-01`; };
  switch (F.range) {
    case 'month': return [monthStart(y, m), last];
    case '3m': return [monthStart(y, m - 2), last];
    case '6m': return [monthStart(y, m - 5), last];
    case '12m': return [monthStart(y, m - 11), last];
    case 'fy': return [m >= 7 ? `${y}-07-01` : `${y - 1}-07-01`, last];
    default: return [A.first, last];
  }
}
function inScope(t, from, to) {
  return t.date >= from && t.date <= to && (F.acct === 'all' || t.acct === F.acct) &&
    (F.trips === 'incl' || (F.trips === 'excl' ? !t._trip : !!t._trip));
}
const spendOf = t => -t.cents;

function filtersBar() {
  const accts = Object.values(S.accounts);
  return `<div class="filters">
    <select data-f="range" aria-label="Period">
      ${[['month', 'Latest month'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'], ['12m', 'Last 12 months'], ['fy', 'This financial year'], ['all', 'All time']]
      .map(([v, l]) => `<option value="${v}"${F.range === v ? ' selected' : ''}>${l}</option>`).join('')}
    </select>
    <select data-f="acct" aria-label="Account"><option value="all">All accounts</option>
      ${accts.map(a => `<option value="${esc(a.num)}"${F.acct === a.num ? ' selected' : ''}>${esc(a.product)} ${maskAcct(a.num)}</option>`).join('')}</select>
    <select data-f="trips" aria-label="Trips">
      ${[['incl', 'Including trips'], ['excl', 'Excluding trips'], ['only', 'Trips only']].map(([v, l]) => `<option value="${v}"${F.trips === v ? ' selected' : ''}>${l}</option>`).join('')}
    </select></div>`;
}

function vOverview() {
  if (!S.txns.length) return `<div class="card empty"><p>No statements loaded yet.</p><button class="primary" data-go="statements">Add bank statements</button></div>`;
  const [from, to] = rangeBounds();
  const tx = S.txns.filter(t => inScope(t, from, to));
  const spend = tx.filter(t => isSpend(t, A.cats));
  const total = spend.reduce((s, t) => s + spendOf(t), 0);
  const unknown = tx.filter(t => !t._cat && t.cents < 0);
  const unknownTotal = unknown.reduce((s, t) => s - t.cents, 0);
  const income = tx.filter(t => t._cat === 'income').reduce((s, t) => s + t.cents, 0);
  const days = dayNum(to) - dayNum(from) + 1;
  const weeks = Math.max(1, days / 7);
  const tripSpend = spend.filter(t => t._trip).reduce((s, t) => s + spendOf(t), 0);
  const tripIds = new Set(spend.filter(t => t._trip).map(t => t._trip));
  const recMonthly = A.recurring.filter(r => !A.cats.get(r.cat)?.excluded).reduce((s, r) => s + r.perYear / 12, 0);

  // Categories
  const byCat = new Map();
  for (const t of spend) byCat.set(t._cat, (byCat.get(t._cat) || 0) + spendOf(t));
  if (unknownTotal) byCat.set(null, unknownTotal);
  const catRows = [...byCat.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...catRows.map(r => r[1]));
  const denom = total + unknownTotal;

  // Merchants
  const byM = new Map();
  for (const t of spend) {
    const k = t._d.mkey;
    if (!byM.has(k)) byM.set(k, { name: t._d.display, key: k, names: new Set(), cat: t._cat, total: 0, n: 0 });
    const m = byM.get(k); m.total += spendOf(t); m.n++; m.names.add(t._d.display);
  }
  for (const m of byM.values()) if (m.names.size > 1) m.name = titleCase(m.key.toLowerCase());
  const topM = [...byM.values()].sort((a, b) => b.total - a.total).slice(0, 8);

  return `${filtersBar()}
  <div class="muted small" style="margin:-4px 0 10px">${fdy(from)} – ${fdy(to)}</div>
  ${unknown.length ? `<div class="note">${unknown.length} transactions (${money(unknownTotal)}) still need a category. <button class="linkbtn" data-go="review">Review now →</button></div>` : ''}
  <div class="grid g4">
    <div class="card tile"><div class="lbl">Spending</div><div class="val">${money(total, 0)}</div><div class="delta">Transfers & investments excluded</div></div>
    <div class="card tile"><div class="lbl">Average per week</div><div class="val">${money(total / weeks, 0)}</div><div class="delta">over ${Math.round(weeks)} weeks</div></div>
    <div class="card tile"><div class="lbl">Trips</div><div class="val">${money(tripSpend, 0)}</div><div class="delta">${tripIds.size} trip${tripIds.size === 1 ? '' : 's'} · ${total ? Math.round(tripSpend / total * 100) : 0}% of spending</div></div>
    <div class="card tile"><div class="lbl">Recurring</div><div class="val">${money(recMonthly, 0)}<small>/month</small></div><div class="delta">${A.recurring.length} detected · Income ${money(income, 0)}</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Spending by category</h2><div class="sub">Tap a category to see its transactions</div>
      ${catRows.map(([id, v]) => `<div class="catrow" data-cat="${id ?? 'none'}" style="--c:var(${catColor(id)})">
        <span class="nm"><i></i>${esc(catName(id))}</span><div><div class="bar" style="width:${(v / maxCat * 100).toFixed(1)}%"></div></div>
        <span class="amt">${money(v, 0)}<span class="pct">${Math.round(v / denom * 100)}%</span></span></div>`).join('') || '<p class="muted">No spending in this period.</p>'}
    </div>
    <div class="card"><h2>${days > 190 ? 'Monthly' : 'Weekly'} spending</h2><div class="sub">At home vs on trips</div>
      ${barChart(spend, from, to, days > 190)}
      <div class="legend"><span style="--c:var(--home)"><i></i>At home</span><span style="--c:var(--trip)"><i></i>On a trip</span></div>
    </div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Top merchants</h2><div class="sub">By total spend in this period</div>
      <table><tbody>${topM.map(m => `<tr><td>${esc(m.name)}<div class="muted small">${m.n} transaction${m.n > 1 ? 's' : ''}</div></td><td>${chip(m.cat)}</td><td class="n">${money(m.total, 0)}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card"><h2>Insights</h2><div class="sub">Patterns found in this period</div>
      <table><tbody>${insights(spend, tx, total, weeks, from, to).map(([i, h]) => `<tr><td style="width:1%">${i}</td><td>${h}</td></tr>`).join('')}</tbody></table>
    </div>
  </div>`;
}

function insights(spend, tx, total, weeks, from, to) {
  const out = [];
  const eat = spend.filter(t => t._cat === 'eating');
  if (eat.length) {
    const sum = eat.reduce((s, t) => s + spendOf(t), 0);
    const byM = new Map();
    for (const t of eat) byM.set(t._d.display, (byM.get(t._d.display) || 0) + 1);
    const fav = [...byM.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push(['☕', `Cafés, eating out & pubs: <b>${eat.length}</b> purchases averaging <b>${money(sum / eat.length)}</b>. Most visited: ${esc(fav[0])} (${fav[1]}×).`]);
  }
  const groc = spend.filter(t => t._cat === 'groceries' && !t._trip);
  if (groc.length) {
    const sum = groc.reduce((s, t) => s + spendOf(t), 0);
    const homeWeeks = Math.max(1, weeks - A.trips.filter(tr => tr.end >= from && tr.start <= to).reduce((s, tr) => s + tr.days / 7, 0));
    out.push(['🛒', `Groceries at home: about <b>${money(sum / homeWeeks, 0)}/week</b>.`]);
  }
  const fuel = spend.filter(t => t._cat === 'transport');
  if (fuel.length && A.trips.length) {
    const onTrip = fuel.filter(t => t._trip).reduce((s, t) => s + spendOf(t), 0);
    if (onTrip) out.push(['🚗', `${money(onTrip, 0)} of ${money(fuel.reduce((s, t) => s + spendOf(t), 0), 0)} fuel, car & transport spending was on trips.`]);
  }
  const big = spend.filter(t => t.cents < 0).sort((a, b) => a.cents - b.cents).slice(0, 3);
  if (big.length) out.push(['💰', `Largest purchases: ${big.map(t => `${esc(t._d.display)} <b>${money(-t.cents, 0)}</b>`).join(', ')}.`]);
  const refunds = spend.filter(t => t.cents > 0);
  if (refunds.length) out.push(['↩︎', `${refunds.length} refund${refunds.length > 1 ? 's' : ''} (${money(refunds.reduce((s, t) => s + t.cents, 0))}) offset against spending.`]);
  if (A.recurring.length) out.push(['🔁', `Regular payments: ${A.recurring.slice(0, 3).map(r => `${esc(r.display)} (${r.period.toLowerCase()}, ${money(r.avg)})`).join(', ')}.`]);
  const tr = tx.filter(t => t._cat === 'transfer');
  if (tr.length) out.push(['⇄', `${tr.length} transfers between your own accounts (${money(tr.filter(t => t.cents < 0).reduce((s, t) => s - t.cents, 0), 0)} moved) are excluded from spending.`]);
  return out;
}

function barChart(spend, from, to, monthly) {
  const buckets = [];
  const key = iso => {
    if (monthly) return iso.slice(0, 7);
    const n = dayNum(iso); const dow = (new Date(n * 86400000).getUTCDay() + 6) % 7; return isoFromDay(n - dow);
  };
  const map = new Map();
  let d = dayNum(from);
  while (d <= dayNum(to)) {
    const k = key(isoFromDay(d));
    if (!map.has(k)) { const b = { k, home: 0, trip: 0 }; map.set(k, b); buckets.push(b); }
    d += monthly ? 1 : 7;
    if (!monthly && d > dayNum(to) && !map.has(key(to))) d = dayNum(to);
  }
  for (const t of spend) {
    const b = map.get(key(t.pdate >= from ? t.pdate : t.date)) || map.get(key(t.date));
    if (b) b[t._trip ? 'trip' : 'home'] += spendOf(t);
  }
  const W = 480, H = 220, L = 44, R = 6, T = 10, B = 26;
  const mx = Math.max(1, ...buckets.map(b => b.home + b.trip));
  const step = niceStep(mx / 100 / 4) * 100;
  const top = Math.ceil(mx / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top);
  const bw = (W - L - R) / buckets.length;
  const w = Math.max(2, Math.min(28, bw - 3));
  let s = '';
  for (let v = 0; v <= top + 1; v += step) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'grid' : 'axis'})"/>`;
    s += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 100000 ? '$' + (v / 100000) + 'k' : '$' + v / 100}</text>`;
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
    const tip = `${monthly ? lbl : 'Week of ' + fd(b.k)}: <b>${money(b.home + b.trip, 0)}</b>${b.trip ? `<br>Trip ${money(b.trip, 0)}` : ''}`;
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

// ---------------------------------------------------------------- review
function catOptions(current, suggest) {
  const list = [...A.cats.values()];
  return list.map(c => `<button data-cat-pick="${esc(c.id)}" class="${c.id === current ? 'cur' : c.id === suggest ? 'sug' : ''}">${c.id === suggest && c.id !== current ? '✓ ' : ''}${esc(c.name)}</button>`).join('') +
    `<button data-cat-pick="__new">+ New category</button>`;
}
function vReview() {
  const q = A.queue;
  const allUnknown = S.txns.filter(t => !t._cat && t.cents < 0).length;
  const done = S.txns.filter(t => t.cents < 0).length - allUnknown;
  const pct = S.txns.length ? Math.round(done / Math.max(1, S.txns.filter(t => t.cents < 0).length) * 100) : 100;
  if (!q.length) return `<div class="card empty"><p>✅ Nothing to review. All spending is categorised.</p>${skipped.size ? '<button class="iconbtn" data-act="unskip">Show skipped</button>' : ''}</div>`;
  return `<div class="note">${q.length} merchant${q.length > 1 ? 's' : ''} need a category. Tap the right one. With “Always” ticked, the app remembers it for future statements. Biggest amounts first.</div>
  <div class="small muted">${pct}% of spending transactions categorised</div><div class="progress"><span style="width:${pct}%"></span></div>
  ${q.slice(0, 25).map((g, i) => `<div class="q" data-q="${i}">
    <div class="top"><div><div class="merch">${esc(g.display)}</div><div class="muted small">${esc(g.type || 'Transaction')} · ${g.txns.length} transaction${g.txns.length > 1 ? 's' : ''} · ${g.txns.length > 1 ? `${fd(g.txns[g.txns.length - 1].pdate)} – ` : ''}${fd(g.txns[0].pdate)}</div></div><div class="amt">${money(g.total)}</div></div>
    <div class="why">💡 ${esc(g.reason)}</div>
    <details><summary>Statement text</summary>${g.txns.slice(0, 5).map(t => `<div>${fd(t.date)} · ${money(-t.cents)} · ${esc((t.lines || []).join(' / '))}</div>`).join('')}</details>
    <div class="opts">${catOptions(null, g.suggest)}</div>
    <div class="rule"><label><input type="checkbox" class="always" checked> Always use for transactions containing</label> <input type="text" class="key" value="${esc(g.key)}" aria-label="Match text"></div>
    <div class="rule"><button class="linkbtn" data-act="skip">Skip for now</button></div>
  </div>`).join('')}
  ${q.length > 25 ? `<p class="muted small" style="text-align:center">${q.length - 25} more after these.</p>` : ''}`;
}

async function assignGroup(i, cat) {
  const g = A.queue[i];
  const card = document.querySelector(`.q[data-q="${i}"]`);
  const always = card.querySelector('.always').checked;
  const key = card.querySelector('.key').value.trim().toUpperCase();
  if (always && key) addRule(key, cat, 'out');
  analyse(S);
  for (const t of g.txns) if (t._cat !== cat) t.cat = cat;
  await persist();
  toast(`${g.display} → ${catName(cat)}${always ? ' (remembered)' : ''}`);
  refresh();
}
function addRule(key, cat, sign) {
  S.rules = S.rules.filter(r => !(r.key === key && (r.sign || 'out') === sign));
  S.rules.push({ key, cat, sign, created: new Date().toISOString() });
}
async function newCategory() {
  const name = await ask({ title: 'New category', label: 'Category name', type: 'text' });
  if (!name) return null;
  const existing = [...A.cats.values()].find(c => c.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const id = 'c' + Date.now().toString(36);
  S.categories.push({ id, name: name.slice(0, 40) });
  A.cats = categoryMap(S);
  return id;
}

// ---------------------------------------------------------------- transactions
function vTx() {
  if (!S.txns.length) return `<div class="card empty"><p>No transactions yet.</p></div>`;
  const q = TF.q.trim().toLowerCase();
  let list = S.txns.filter(t => (TF.acct === 'all' || t.acct === TF.acct) &&
    (TF.cat === 'all' || (TF.cat === 'none' ? !t._cat : t._cat === TF.cat)) &&
    (!TF.trip || t._trip === TF.trip) &&
    (!q || (t._d.display + ' ' + (t.lines || []).join(' ') + ' ' + (t.cents / 100).toFixed(2) + ' ' + catName(t._cat)).toLowerCase().includes(q)));
  const sorters = { new: (a, b) => (a.pdate < b.pdate ? 1 : a.pdate > b.pdate ? -1 : b.seq - a.seq), old: (a, b) => (a.pdate > b.pdate ? 1 : a.pdate < b.pdate ? -1 : a.seq - b.seq), big: (a, b) => a.cents - b.cents };
  list.sort(sorters[TF.sort]);
  const sum = list.reduce((s, t) => s + t.cents, 0);
  const trip = TF.trip && A.trips.find(t => t.id === TF.trip);
  return `<div class="filters">
    <input type="search" data-tf="q" placeholder="Search merchant, amount…" value="${esc(TF.q)}" style="flex:1;min-width:160px">
    <select data-tf="cat"><option value="all">All categories</option><option value="none"${TF.cat === 'none' ? ' selected' : ''}>Needs review</option>
      ${[...A.cats.values()].map(c => `<option value="${esc(c.id)}"${TF.cat === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <select data-tf="acct"><option value="all">All accounts</option>${Object.values(S.accounts).map(a => `<option value="${esc(a.num)}"${TF.acct === a.num ? ' selected' : ''}>${esc(a.product)} ${maskAcct(a.num)}</option>`).join('')}</select>
    <select data-tf="sort"><option value="new">Newest first</option><option value="old"${TF.sort === 'old' ? ' selected' : ''}>Oldest first</option><option value="big"${TF.sort === 'big' ? ' selected' : ''}>Largest spend first</option></select>
  </div>
  ${trip ? `<div class="note">Showing trip: <b>${esc(trip.name)}</b> <button class="linkbtn" data-act="clear-trip">Show all</button></div>` : ''}
  <div class="muted small" style="margin:-4px 0 8px">${list.length} transactions · net ${money(sum)}</div>
  <div class="card" style="padding:4px 10px"><table class="txlist"><tbody>
    ${list.slice(0, TF.limit).map(t => `<tr class="click" data-tx="${esc(t.id)}"><td>${fd(t.pdate)}</td>
      <td>${esc(t._d.display)}${t._trip ? '<span class="tag">trip</span>' : ''}${t._recurring ? `<span class="tag">${t._recurring.toLowerCase()}</span>` : ''}<div style="margin-top:3px">${chip(t._cat)}</div></td>
      <td class="n${t.cents > 0 ? ' in' : ''}">${t.cents > 0 ? '+' : ''}${money(Math.abs(t.cents), 2)}</td></tr>`).join('')}
  </tbody></table>
  ${list.length > TF.limit ? `<div class="more"><button class="iconbtn" data-act="more">Show more (${list.length - TF.limit} left)</button></div>` : ''}</div>`;
}

function openTx(id) {
  const t = S.txns.find(x => x.id === id);
  if (!t) return;
  const acct = S.accounts[t.acct];
  openSheet(`<h3>${esc(t._d.display)}</h3>
    <div class="${t.cents > 0 ? 'in' : ''}" style="font-size:22px;font-weight:650">${t.cents > 0 ? '+' : ''}${money(t.cents, 2)}</div>
    <div class="kv">
      <div>Date</div><div>${fdy(t.pdate)}${t.pdate !== t.date ? ` (posted ${fdy(t.date)})` : ''}</div>
      <div>Account</div><div>${esc(acct ? acct.product : '')} ${maskAcct(t.acct)}</div>
      <div>Type</div><div>${esc(t.type || '—')}</div>
      <div>Statement text</div><div>${esc((t.lines || []).join(' / ') || '—')}</div>
      <div>Balance after</div><div>${money(t.balance, 2)}</div>
      <div>Category</div><div>${chip(t._cat)} <span class="muted small">${{ manual: 'set by you', rule: 'from your rule', builtin: 'built-in guess', type: 'from transaction type' }[t._src] || ''}</span></div>
      ${t._trip ? `<div>Trip</div><div>${esc(A.trips.find(x => x.id === t._trip)?.name || '')}</div>` : ''}
    </div>
    <div class="opts" data-txcat="${esc(t.id)}">${catOptions(t._cat, null)}</div>
    <div class="rule" style="margin-top:10px;font-size:13px"><label><input type="checkbox" id="tx-always"> Also apply to all transactions containing</label> <input type="text" id="tx-key" value="${esc(t._d.mkey)}" style="font-size:14px;padding:4px 8px;width:13em"></div>
    <div class="btns">${t.cat ? `<button class="iconbtn" data-act="tx-reset" data-id="${esc(t.id)}">Reset to automatic</button>` : ''}<button class="primary" data-act="close-sheet">Done</button></div>`);
}
async function setTxCat(id, cat) {
  const t = S.txns.find(x => x.id === id);
  const all = $('#tx-always')?.checked;
  const key = ($('#tx-key')?.value || '').trim().toUpperCase();
  if (all && key) {
    addRule(key, cat, t.cents < 0 || /refund/i.test(t.type) ? 'out' : 'in');
    for (const x of S.txns) if (x.cat && x._d.norm.includes(' ' + key)) delete x.cat;
    analyse(S);
    if (t._cat !== cat) t.cat = cat;
  } else t.cat = cat;
  await persist();
  closeSheet();
  toast(`${t._d.display} → ${catName(cat)}${all ? ' (rule saved)' : ''}`);
  refresh();
}

// ---------------------------------------------------------------- trips
function vTrips() {
  const span = A.first ? dayNum(A.last) - dayNum(A.firstAny) + 1 : 1;
  const homeWords = S.settings.homeWords.length ? S.settings.homeWords.join(', ') : `${S._homeGuess ? titleCase(S._homeGuess) : 'not yet known'} (worked out automatically)`;
  return `<div class="card"><h2>Detected trips</h2>
    <div class="sub">Runs of card spending away from your usual area. Home area: <b>${esc(homeWords)}</b> (change in Settings).</div>
    ${A.trips.length ? A.trips.map(tr => `<div class="trip">
      <div class="head"><div><div class="t">${esc(tr.name)}</div><div class="muted small">${fdy(tr.start)} – ${fdy(tr.end)} · ${tr.days} days · ${money(tr.total / tr.days, 0)}/day</div></div><div style="font-weight:650">${money(tr.total, 0)}</div></div>
      <div class="tl" aria-hidden="true"><span style="left:${((dayNum(tr.start) - dayNum(A.firstAny)) / span * 100).toFixed(2)}%;width:${(tr.days / span * 100).toFixed(2)}%"></span></div>
      <div class="muted small">Route: ${esc(tr.route.slice(0, 10).join(' → '))}${tr.route.length > 10 ? ` … +${tr.route.length - 10} more` : ''}</div>
      <div class="muted small">Top spending: ${esc(tr.topCats.join(', '))} · ${tr.count} purchases</div>
      <div class="acts"><button class="iconbtn" data-act="trip-tx" data-id="${tr.id}">Transactions</button><button class="iconbtn" data-act="trip-rename" data-id="${tr.id}">Rename</button><button class="iconbtn" data-act="trip-not" data-id="${tr.id}">Not a trip</button></div>
    </div>`).join('') : '<p class="muted">No trips found yet. Trips appear when several days of card spending happen away from your usual area.</p>'}
    ${A.trips.length ? `<p class="muted small">The grey bar spans all your data, ${fdy(A.firstAny)} – ${fdy(A.last)}.</p>` : ''}
    ${S.settings.notTrips.length ? `<p class="small"><button class="linkbtn" data-act="trips-reset">Restore ${S.settings.notTrips.length} hidden trip(s)</button></p>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- recurring
function vRecurring() {
  return `<div class="card"><h2>Recurring payments & subscriptions</h2>
    <div class="sub">Found from the same payee, a similar amount and a regular interval (at least 3 times). More statements = better detection.</div>
    ${A.recurring.length ? `<table><thead><tr><th>Payee</th><th>Every</th><th>Next due</th><th class="n">Amount</th><th class="n">Per year</th></tr></thead><tbody>
      ${A.recurring.map(r => `<tr class="click" data-search="${esc(r.display)}"><td>${esc(r.display)}<div style="margin-top:3px">${chip(r.cat)}</div></td><td>${r.period}</td><td class="muted">${fd(r.next)}</td><td class="n">${r.varies ? '~' : ''}${money(r.avg, 2)}</td><td class="n">${money(r.perYear, 0)}</td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">None found yet.</p>'}
  </div>`;
}

// ---------------------------------------------------------------- statements
function vStatements() {
  const st = [...S.statements].sort((a, b) => (a.to < b.to ? 1 : a.to > b.to ? -1 : a.acct < b.acct ? -1 : 1));
  const gaps = [];
  const byAcct = {};
  for (const s of S.statements) (byAcct[s.acct] ||= []).push(s);
  for (const [acct, list] of Object.entries(byAcct)) {
    list.sort((a, b) => (a.from < b.from ? -1 : 1));
    for (let i = 1; i < list.length; i++) {
      if (dayNum(list[i].from) > dayNum(list[i - 1].to) + 1) gaps.push(`${esc(S.accounts[acct]?.product || '')} ${maskAcct(acct)}: missing ${fdy(isoFromDay(dayNum(list[i - 1].to) + 1))} – ${fdy(isoFromDay(dayNum(list[i].from) - 1))}`);
    }
  }
  return `<div class="drop" id="drop">
      <strong>Add bank statement PDFs</strong><br>
      <span class="small">Choose one or more PDFs from Files. ING statements are fully supported; other banks may work if their layout is similar.</span><br>
      <button class="primary" data-act="pick" style="margin-top:10px">Choose PDFs</button>
      <div class="small" style="margin-top:8px">PDFs are read on this device and not kept. Only the transactions are saved (encrypted).</div>
    </div>
    ${lastImport ? `<div class="card"><h2>Last upload</h2>${lastImport.map(r => `<div style="padding:6px 0;border-bottom:1px solid var(--grid)"><b>${r.ok ? '✅' : r.skip ? '↩︎' : '⚠️'} ${esc(r.file)}</b><div class="small ${r.ok ? 'muted' : ''}" style="white-space:pre-line">${esc(r.msg)}</div></div>`).join('')}</div>` : ''}
    ${gaps.length ? `<div class="note">⚠️ Gaps between statements:<br>${gaps.join('<br>')}</div>` : ''}
    <div class="card"><h2>Statements loaded</h2><div class="sub">Newest first</div>
    ${st.length ? `<table><thead><tr><th>Period</th><th>Account</th><th class="n">Txns</th><th></th></tr></thead><tbody>
      ${st.map(s => `<tr><td>${fdy(s.from)} – ${fdy(s.to)}<div class="muted small">Uploaded ${localDate(s.imported)} · ${s.checked ? 'balances verified ✓' : 'not verified'}</div></td>
        <td>${esc(s.product)}<div class="muted small">${maskAcct(s.acct)}</div></td><td class="n">${s.count}${s.added !== s.count ? `<div class="muted small">${s.added} new</div>` : ''}</td>
        <td class="n"><button class="iconbtn" data-act="del-stmt" data-id="${esc(s.id)}" aria-label="Remove statement">✕</button></td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">None yet.</p>'}
    </div>
    ${Object.keys(S.accounts).length ? `<div class="card"><h2>Your accounts</h2><div class="sub">Transfers between these are not counted as spending</div>
      <table><tbody>${Object.values(S.accounts).map(a => `<tr><td>${esc(a.bank)} ${esc(a.product)}</td><td class="muted">${maskAcct(a.num)}</td><td class="n">${S.txns.filter(t => t.acct === a.num).length} txns</td></tr>`).join('')}</tbody></table></div>` : ''}`;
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

async function importFiles(files) {
  if (!files.length) return;
  const results = [];
  toast(`<span class="spinner"></span>Starting…`, 0);
  const ids = new Set(S.txns.map(t => t.id));
  let seq = S.txns.reduce((m, t) => Math.max(m, t.seq || 0), 0);
  for (const [n, f] of files.entries()) {
    const stage = msg => toast(`<span class="spinner"></span>${files.length > 1 ? `File ${n + 1} of ${files.length} · ` : ''}${esc(msg)}…`, 0);
    try {
      const r = parseStatement(await readPdf(f, stage));
      if (!r.ok) { results.push({ file: f.name, ok: false, msg: r.error }); continue; }
      const h = r.header;
      const acct = h.accountNumber || 'unknown';
      if (S.statements.some(s => s.acct === acct && s.from === h.from && s.to === h.to)) {
        results.push({ file: f.name, ok: false, skip: true, msg: `Already loaded: ${h.product || 'Account'} ${maskAcct(acct)}, ${fdy(h.from)} – ${fdy(h.to)}. Nothing changed.` });
        continue;
      }
      S.accounts[acct] ||= { num: acct, product: h.product || 'Account', bank: h.bank || '', bsb: h.bsb || '' };
      const sid = `${acct}|${h.from}|${h.to}`;
      let added = 0;
      for (const t of r.txns) {
        const id = `${acct}|${t.date}|${t.receipt}|${t.cents}|${t.balance}`;
        if (ids.has(id)) continue;
        ids.add(id);
        S.txns.push({ ...t, id, acct, stmt: sid, seq: ++seq });
        added++;
      }
      S.statements.push({ id: sid, acct, product: h.product || 'Account', from: h.from, to: h.to, count: r.txns.length, added, opening: h.opening, closing: h.closing, imported: new Date().toISOString(), file: f.name, checked: true });
      results.push({ file: f.name, ok: true, msg: `${h.product || 'Account'} ${maskAcct(acct)} · ${fdy(h.from)} – ${fdy(h.to)} · ${r.txns.length} transactions (${added} new) · balances verified ✓` });
    } catch (e) {
      console.error(e);
      results.push({ file: f.name, ok: false, msg: `Could not read this PDF. ${e.message || e}\nTechnical detail: ${e.name || 'Error'}${e.stack ? ' · ' + String(e.stack).split('\n')[1]?.trim() : ''}` });
    }
  }
  try {
    await persist();
  } catch (e) {
    console.error(e);
    hideToast();
    toast(`The statements were read but could not be saved: ${esc(e.message || e)}`, 10000);
    lastImport = results;
    refresh();
    return;
  }
  lastImport = results;
  hideToast();
  refresh();
  const ok = results.filter(r => r.ok).length;
  toast(ok ? `Loaded ${ok} statement${ok > 1 ? 's' : ''}.${A.queue.length ? ` ${A.queue.length} merchants to review.` : ''}` : 'No new statements loaded.', 4000);
}

// ---------------------------------------------------------------- settings
function vSettings() {
  const rules = [...S.rules].sort((a, b) => a.key.localeCompare(b.key));
  return `<div class="card"><h2>Security</h2>
    <div class="setrow"><div>Face ID / Touch ID unlock<div class="d">Uses a passkey saved on this device. Your passphrase always works too.</div></div>
      <span id="bio-slot"><button class="iconbtn" data-act="bio-on">Set up</button></span></div>
    <div class="setrow"><div>Auto-lock<div class="d">Locks and clears the key from memory when idle</div></div>
      <select data-set="autoLock">${[1, 5, 15, 30].map(n => `<option value="${n}"${S.settings.autoLock === n ? ' selected' : ''}>After ${n} minute${n > 1 ? 's' : ''}</option>`).join('')}</select></div>
    <div class="setrow"><div>Change passphrase</div><button class="iconbtn" data-act="change-pass">Change</button></div>
  </div>
  <div class="card"><h2>Analysis</h2>
    <div class="setrow"><div>Home area<div class="d">Suburbs or towns you live near, separated by commas (e.g. Newstead, Brisbane). Used to detect trips. Blank = automatic${S._homeGuess ? ` (currently ${esc(titleCase(S._homeGuess))})` : ''}.</div></div>
      <input type="text" data-set="homeWords" value="${esc(S.settings.homeWords.join(', '))}" placeholder="Automatic" style="width:16em"></div>
    <div class="setrow"><div>Learned rules (${rules.length})<div class="d">Created when you categorise with “Always”. Tap ✕ to remove one.</div></div></div>
    <div class="rules"><table><tbody>${rules.map((r, i) => `<tr><td>${esc(r.key)}${r.sign === 'in' ? ' <span class="tag">money in</span>' : ''}</td><td>${chip(r.cat)}</td><td class="n"><button class="iconbtn" data-act="del-rule" data-key="${esc(r.key)}" data-sign="${r.sign || 'out'}" aria-label="Remove rule">✕</button></td></tr>`).join('') || '<tr><td class="muted">None yet.</td></tr>'}</tbody></table></div>
    ${S.categories.length ? `<div class="setrow"><div>Your categories<div class="d">${S.categories.map(c => esc(c.name)).join(', ')}</div></div></div>` : ''}
  </div>
  <div class="card"><h2>Data</h2>
    <div class="setrow"><div>Export encrypted backup<div class="d">${S.settings.lastBackup ? `Last backup ${localDate(S.settings.lastBackup)}` : 'No backup yet'}. Save it to iCloud Drive or Files. Needs a passphrase to open.</div></div><button class="iconbtn" data-act="backup">Export</button></div>
    <div class="setrow"><div>Restore from backup<div class="d">Replaces all data on this device with the backup.</div></div><button class="iconbtn" data-act="restore">Import</button></div>
    <div class="setrow"><div>Storage<div class="d" id="storage">${S.txns.length} transactions · ${S.statements.length} statements · ${S.rules.length} rules</div></div></div>
    <div class="setrow"><div>Erase all data<div class="d">Deletes everything this app stored on this device, including keys.</div></div><button class="iconbtn danger" data-act="erase">Erase</button></div>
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
function ask({ title, label, type = 'password', confirm = false, note = '' }) {
  return new Promise(res => {
    openSheet(`<h3>${esc(title)}</h3>${note ? `<p class="small muted">${note}</p>` : ''}
      <input type="${type}" id="ask1" placeholder="${esc(label)}" autocomplete="off">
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

async function saveFile(name, text) {
  const file = new File([text], name, { type: 'application/json' });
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
  if (goEl && S) { go(goEl.dataset.go); return; }
  const catRow = e.target.closest('[data-cat]');
  if (catRow) {
    TF.cat = catRow.dataset.cat; TF.q = ''; TF.trip = ''; TF.limit = 150; go('tx'); return;
  }
  const txRow = e.target.closest('[data-tx]');
  if (txRow) { openTx(txRow.dataset.tx); return; }
  const searchRow = e.target.closest('[data-search]');
  if (searchRow) { TF.q = searchRow.dataset.search; TF.cat = 'all'; TF.trip = ''; go('tx'); return; }
  const pick = e.target.closest('[data-cat-pick]');
  if (pick) {
    let cat = pick.dataset.catPick;
    if (cat === '__new') { cat = await newCategory(); if (!cat) return; }
    const q = pick.closest('.q');
    if (q) return assignGroup(+q.dataset.q, cat);
    const txc = pick.closest('[data-txcat]');
    if (txc) return setTxCat(txc.dataset.txcat, cat);
    return;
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
      case 'pick': $('#file').click(); return;
      case 'skip': { const q = el.closest('.q'); skipped.add(A.queue[+q.dataset.q].key); refresh(); return; }
      case 'unskip': skipped.clear(); refresh(); return;
      case 'more': TF.limit += 300; render(); return;
      case 'clear-trip': TF.trip = ''; render(); return;
      case 'close-sheet': closeSheet(); return;
      case 'tx-reset': { const t = S.txns.find(x => x.id === el.dataset.id); delete t.cat; await persist(); closeSheet(); refresh(); return; }
      case 'trip-tx': TF.trip = el.dataset.id; TF.cat = 'all'; TF.q = ''; TF.sort = 'old'; go('tx'); return;
      case 'trip-rename': {
        const tr = A.trips.find(t => t.id === el.dataset.id);
        const name = await ask({ title: 'Rename trip', label: tr.name, type: 'text' });
        if (name) { S.settings.tripNames[tr.id] = name.slice(0, 60); await persist(); refresh(); }
        return;
      }
      case 'trip-not': S.settings.notTrips.push(el.dataset.id); await persist(); refresh(); toast('Hidden. Restore it at the bottom of this page.'); return;
      case 'trips-reset': S.settings.notTrips = []; await persist(); refresh(); return;
      case 'del-stmt': {
        const s = S.statements.find(x => x.id === el.dataset.id);
        if (!(await confirmBox('Remove statement', `Remove ${esc(s.product)} ${maskAcct(s.acct)}, ${fdy(s.from)} – ${fdy(s.to)} and its ${s.added} transactions? Your rules are kept. You can upload it again later.`, 'Remove', true))) return;
        S.txns = S.txns.filter(t => t.stmt !== s.id);
        S.statements = S.statements.filter(x => x !== s);
        if (!S.txns.some(t => t.acct === s.acct)) delete S.accounts[s.acct];
        await persist(); refresh(); return;
      }
      case 'del-rule':
        S.rules = S.rules.filter(r => !(r.key === el.dataset.key && (r.sign || 'out') === el.dataset.sign));
        await persist(); refresh(); return;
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
      case 'erase':
        if (await confirmBox('Erase all data', 'This permanently deletes all statements, transactions, rules and keys from this device. Export a backup first if you might want them back.', 'Erase everything', true)) {
          await store.erase(); location.reload();
        }
        return;
      case 'apply-update': applyUpdate(); return;
    }
  } catch (err) {
    console.error(err);
    toast('Something went wrong: ' + esc(err.message || String(err)), 5000);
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
  if (tf && tf !== 'q') { TF[tf] = e.target.value; TF.limit = 150; if (tf === 'cat') TF.trip = ''; render(); return; }
  const set = e.target.dataset?.set;
  if (set === 'autoLock') { S.settings.autoLock = +e.target.value; await persist(); return; }
  if (set === 'homeWords') { S.settings.homeWords = e.target.value.split(',').map(s => s.trim()).filter(Boolean); await persist(); refresh(); return; }
  if (e.target.id === 'file') { const files = [...e.target.files]; e.target.value = ''; importFiles(files); return; }
  if (e.target.id === 'backup-file') {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const p = await ask({ title: 'Restore backup', label: 'Passphrase used for this backup' });
    if (!p) return;
    try {
      const data = await store.importBackup(await file.text(), p);
      if (!(await confirmBox('Replace data?', `The backup has ${data.txns?.length || 0} transactions and ${data.statements?.length || 0} statements. This replaces everything currently on this device.`, 'Replace'))) return;
      S = migrate(data); S.appVersion = VERSION;
      await persist(); refresh(); toast('Backup restored.');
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
