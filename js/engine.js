// Analysis engine: merchant cleaning, categorisation, recurring payments, trips.
// Everything is recomputed from stored transactions on each load, so improvements
// in a new app version apply to data imported by older versions.

import { CATEGORIES, KEYWORDS, PREFIXES } from './merchants.js';

const DAY = 86400000;
export const dayNum = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
export const isoFromDay = n => new Date(n * DAY).toISOString().slice(0, 10);

const SMALL = new Set(['BP', 'KFC', 'BWS', 'RSL', 'IGA', 'BCF', 'OTR', 'TCC', 'NSW', 'QLD', 'VIC', 'SA', 'WA', 'NT', 'ACT', 'TAS', 'AU', 'AUS', 'JB', 'HCF', 'NIB', 'AGL', 'TPG', 'ATO', 'IG', 'SE', 'NE', 'NW', 'SW', 'IC']);
export function titleCase(s) {
  return s.split(' ').map(w => {
    const u = w.toUpperCase();
    if (SMALL.has(u)) return u;
    if (/\d/.test(w) && /[A-Z]/i.test(w) && w.length <= 4) return u;
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(' ').replace(/\bMc(\w)/g, (m, c) => 'Mc' + c.toUpperCase());
}

export function clean(raw) {
  let s = ' ' + raw.toUpperCase().replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) s = ' ' + s.trim().replace(PREFIXES, '');
  s = s.replace(/[\/]/g, ' ')
    .replace(/\bTHE TRUSTEE FOR\b/g, ' ')
    .replace(/\bPTY\.? ?LTD\.?\b|\bPTY L\b|\bPTY\b|\bLTD\b|\bT\/AS\b|\bATF\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return s;
}

const normForMatch = s => ' ' + s.replace(/\b\d+\w*\b/g, ' ').replace(/[^A-Z0-9&'.\-* ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';

function keyFrom(cleaned, allWords) {
  const words = cleaned.replace(/[^A-Z&' .]/g, ' ').split(/\s+/).filter(w => w && !/^\d+$/.test(w) && w !== 'THE');
  if (!words.length) return cleaned.slice(0, 24);
  if (allWords) return words.slice(0, 4).join(' ');
  if (words[0].replace(/[^A-Z]/g, '').length >= 8 || words.length === 1) return words[0];
  const n = ['AND', '&', 'OF', 'N', 'S', 'DE', 'LA', 'LE'].includes(words[1]) || words[0].length <= 2 ? 3 : 2;
  return words.slice(0, n).join(' ');
}

// Derive display name, matching key and location from a raw transaction.
export function describe(t) {
  const type = (t.type || '').toLowerCase();
  const L = t.lines || [];
  let display, mkey, ref = '', town = null, kind = 'card';
  if (/internal transfer/.test(type)) {
    kind = 'internal';
    display = L.join(' ') || t.type;
    mkey = clean(display).replace(/\d+/g, '').trim();
  } else if (/pay anyone|osko|transfer|payment to|direct debit/.test(type) && !/bpay/.test(type)) {
    kind = 'payment';
    let lines = L.filter(l => !/^(Transfer )?To [\d ]+$/i.test(l));
    lines = lines.map(l => l.replace(/^Transfer To /i, '').replace(/ Bsb Account$/i, '').trim()).filter(Boolean);
    let payee = lines.length >= 2 ? lines[lines.length - 1] : (lines[0] || t.type);
    if (lines.length >= 2) ref = lines.slice(0, -1).join(' ');
    display = titleCase(payee);
    mkey = keyFrom(clean(payee), true);
  } else if (/bpay/.test(type)) {
    kind = 'bpay';
    const p = (L[0] || 'BPAY').replace(/\s*\d{5,}$/, '');
    display = titleCase(p);
    mkey = keyFrom(clean(p), true);
  } else if (/deposit|salary|pay$|interest|credit/.test(type) && t.cents > 0) {
    kind = 'deposit';
    display = L.length ? titleCase(L.join(' ')) : t.type;
    mkey = keyFrom(clean(L.join(' ') || t.type), true);
  } else {
    const raw = L.join(' ') || t.type || 'Unknown';
    const c = clean(raw);
    display = titleCase(c);
    mkey = keyFrom(c, false);
    if (/visa/.test(type)) town = townFrom(L);
  }
  return { display, mkey: mkey.toUpperCase(), norm: normForMatch(clean(L.join(' ') + ' ' + display)), ref, town, kind };
}

// Words that only make sense with the word before them ("AGNES WATER", "UPPER MOUNT").
const TAIL = new Set(['WATER', 'WATERS', 'BEACH', 'BEAC', 'HARBOUR', 'HARBOU', 'HARBO', 'MOUNT', 'HILL', 'HILLS', 'CREEK', 'AVENUE',
  'PARK', 'POINT', 'POI', 'HEADS', 'HEA', 'HD', 'HDS', 'VALE', 'BAY', 'LANE', 'GARDENS', 'GARDE', 'VALLEY', 'PLAINS', 'PLAI', 'NORTH',
  'SOUTH', 'EAST', 'WEST', 'CITY', 'CIT', 'ISLAND', 'RIVER', 'DOWNS', 'GROVE', 'RIDGE', 'SPRINGS', 'LAKES', 'LAKE', 'HEIGHTS',
  'JUNCTION', 'CENTRAL', 'COAST', 'BEACHES', 'FALLS', 'GULLY', 'PARK', 'PLAIN', 'FLAT', 'FLATS', 'CROSSING', 'BRIDGE', 'VILLAGE']);
const HEAD = new Set(['MT', 'NTH', 'STH', 'UPPER', 'LOWER', 'NORTH', 'SOUTH', 'EAST', 'WEST', 'PORT', 'CAPE', 'NEW', 'GLEN', 'MOUNT', 'LAKE', 'POINT', 'FORT']);
const ONLINE = /\.COM|WWW|ONLINE|INTERNET|PAYPAL|AMAZON|EBAY/;
function townFrom(L) {
  const last = clean(L[L.length - 1] || '');
  if (ONLINE.test(clean(L.join(' ')))) return null;
  const raw = last.split(' ');
  if (/\d{6,}/.test(raw[raw.length - 1] || '')) return null;
  const words = raw.filter(w => w && !/\d/.test(w) && w !== '-');
  if (words.length < 2 && L.length < 2) return null;
  let i = words.length - 1;
  if (i < 0) return null;
  let w = words[i];
  if (i > 0 && (w === 'CIT' || w === 'CITY' || w === 'CBD')) return words[i - 1];
  if (i > 0 && (w.length <= 3 || TAIL.has(w) || HEAD.has(words[i - 1]))) w = words[i - 1] + ' ' + w;
  return w;
}

const KW = KEYWORDS.map(([k, c]) => [' ' + k, c]).sort((a, b) => b[0].length - a[0].length);
function keywordMatch(norm) {
  for (const [k, c] of KW) if (norm.includes(k)) return c;
  return null;
}
function weakKeywordMatch(norm) {
  for (const [k, c] of KW) if (k.trim().length >= 5 && norm.includes(k.trim())) return c;
  return null;
}

export function ruleFor(rules, d, sign) {
  let best = null;
  for (const r of rules) {
    if ((r.sign || 'out') !== sign) continue;
    if (d.mkey === r.key || d.norm.includes(' ' + r.key + ' ') || d.norm.includes(' ' + r.key)) {
      if (!best || r.key.length > best.key.length) best = r;
    }
  }
  return best;
}

export function categoryMap(state) {
  const m = new Map();
  for (const c of CATEGORIES) m.set(c.id, c);
  for (const c of state.categories || []) m.set(c.id, { color: '--other', ...c });
  return m;
}

/** Annotate every transaction with derived fields (prefixed with _, never saved). */
export function analyse(state) {
  const own = new Set(Object.keys(state.accounts || {}));
  const rules = state.rules || [];
  for (const t of state.txns) {
    const d = describe(t);
    t._d = d;
    const sign = t.cents < 0 ? 'out' : 'in';
    const refund = /refund|reversal/i.test(t.type || '');
    let cat = null, src = null;
    const mentionsOwn = [...own].some(n => n !== t.acct && (t.lines || []).some(l => l.replace(/\s/g, '').includes(n)));
    if (t.cat) { cat = t.cat; src = 'manual'; }
    else if (d.kind === 'internal' || mentionsOwn) { cat = 'transfer'; src = 'type'; }
    else if (sign === 'in' && !refund) {
      const r = ruleFor(rules, d, 'in');
      if (r) { cat = r.cat; src = 'rule'; } else { cat = 'income'; src = 'type'; }
    } else {
      const r = ruleFor(rules, d, 'out');
      if (r) { cat = r.cat; src = 'rule'; }
      else if (/fee|charge/i.test(t.type || '')) { cat = 'fees'; src = 'type'; }
      else if (d.kind === 'card' || refund) {
        const k = keywordMatch(d.norm);
        if (k) { cat = k; src = 'builtin'; }
      } else if (d.kind === 'bpay' || d.kind === 'payment') {
        const k = keywordMatch(d.norm);
        if (k && ['bills', 'invest', 'family'].includes(k)) { cat = k; src = 'builtin'; }
      }
    }
    t._cat = cat;
    t._src = src;
  }
  // Link transfers between own accounts (same amount, opposite sign, within 3 days).
  const outs = state.txns.filter(t => t._cat === 'transfer' && t.cents < 0);
  const ins = state.txns.filter(t => t._cat === 'transfer' && t.cents > 0);
  const used = new Set();
  for (const o of outs) {
    const m = ins.find(i => !used.has(i) && i.acct !== o.acct && i.cents === -o.cents && Math.abs(dayNum(i.date) - dayNum(o.date)) <= 3);
    if (m) { used.add(m); o._pair = m.id; m._pair = o.id; }
  }
  return state;
}

export const isSpend = (t, cats) => t._cat && !cats.get(t._cat)?.excluded && (t.cents < 0 || /refund|reversal/i.test(t.type || ''));

/** Unknown transactions grouped by merchant key, with a suggestion and the reason for it. */
export function reviewQueue(state, recurring) {
  const groups = new Map();
  for (const t of state.txns) {
    if (t._cat || t.cents >= 0) continue;
    const k = t._d.mkey;
    if (!groups.has(k)) groups.set(k, { key: k, txns: [], display: t._d.display, kind: t._d.kind, type: t.type, ref: t._d.ref });
    groups.get(k).txns.push(t);
  }
  const recByKey = new Map(recurring.map(r => [r.key, r]));
  const out = [];
  for (const g of groups.values()) {
    g.total = g.txns.reduce((s, t) => s - t.cents, 0);
    g.txns.sort((a, b) => a.date < b.date ? 1 : -1);
    const reasons = [];
    let suggest = 'other';
    const rec = recByKey.get(g.key);
    if (g.txns.length > 1) reasons.push(`Seen ${g.txns.length} times, total $${(g.total / 100).toFixed(2)}.`);
    if (rec) reasons.push(`Repeats ${rec.period.toLowerCase()} for about $${(rec.avg / 100).toFixed(2)}.`);
    if (g.kind === 'payment') {
      suggest = 'family';
      reasons.push(`A transfer to a person or organisation${g.ref ? ` (reference “${g.ref}”)` : ''}.`);
    } else if (g.kind === 'bpay') {
      suggest = rec ? 'bills' : 'bills';
      reasons.push('BPAY is usually a bill, but can also be an investment or tax payment.');
    } else {
      const w = weakKeywordMatch(g.txns[0]._d.norm);
      if (w) { suggest = w; reasons.push('The name contains words that suggest this category.'); }
      else if (rec) { suggest = 'bills'; }
      else reasons.push('Not a recognised merchant.');
    }
    if (g.total >= 100000) reasons.push('Large amount: worth checking.');
    g.suggest = suggest;
    g.reason = reasons.join(' ');
    out.push(g);
  }
  return out.sort((a, b) => b.total - a.total);
}

/** Regular payments: same merchant key, regular interval, 3+ occurrences. */
export function findRecurring(state, cats) {
  const groups = new Map();
  for (const t of state.txns) {
    if (t.cents >= 0 || t._cat === 'transfer') continue;
    const k = t._d.mkey;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const periods = [
    ['Weekly', 7, 2], ['Fortnightly', 14, 3], ['Monthly', 30.4, 5], ['Quarterly', 91, 10], ['Yearly', 365, 20],
  ];
  const out = [];
  for (let [key, list] of groups) {
    if (list.length < 3) continue;
    // Keep the most common amount band (e.g. a weekly $500 among occasional one-off transfers).
    const sortedAmts = list.map(t => -t.cents).sort((a, b) => a - b);
    const median = sortedAmts[Math.floor(sortedAmts.length / 2)];
    list = list.filter(t => Math.abs(-t.cents - median) <= median * 0.15);
    if (list.length < 3) continue;
    list.sort((a, b) => a.pdate < b.pdate ? -1 : 1);
    const days = [...new Set(list.map(t => dayNum(t.pdate)))];
    if (days.length < 3) continue;
    const gaps = days.slice(1).map((d, i) => d - days[i]);
    const med = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    const p = periods.find(([, n, tol]) => Math.abs(med - n) <= tol);
    if (!p) continue;
    const ok = gaps.filter(g => Math.abs(g - p[1]) <= p[2]).length / gaps.length;
    if (ok < 0.7) continue;
    const amts = list.map(t => -t.cents);
    const avg = amts.reduce((a, b) => a + b, 0) / amts.length;
    const sd = Math.sqrt(amts.reduce((a, b) => a + (b - avg) ** 2, 0) / amts.length);
    const last = list[list.length - 1];
    out.push({
      key, display: last._d.display, cat: last._cat, period: p[0], avg: Math.round(avg), varies: sd / avg > 0.2,
      count: list.length, first: list[0].pdate, last: last.pdate,
      next: isoFromDay(dayNum(last.pdate) + Math.round(p[1])), perYear: Math.round(avg * 365 / p[1]),
    });
    for (const t of list) t._recurring = p[0];
  }
  return out.sort((a, b) => b.perYear - a.perYear);
}

/** Trips: runs of days where card purchases are mostly in towns not normally visited. */
export function findTrips(state, cats) {
  const settings = state.settings || {};
  const home = (settings.homeWords || []).map(w => w.toUpperCase().trim()).filter(Boolean);
  const located = state.txns.filter(t => t._d.town && t.cents < 0 && t._cat !== 'bills' && t._cat !== 'transfer');
  const byTown = new Map();
  for (const t of located) {
    if (!byTown.has(t._d.town)) byTown.set(t._d.town, new Set());
    byTown.get(t._d.town).add(dayNum(t.pdate));
  }
  const maxDays = Math.max(0, ...[...byTown.values()].map(s => s.size));
  const local = new Set();
  for (const [town, days] of byTown) {
    const months = new Set([...days].map(d => isoFromDay(d).slice(0, 7))).size;
    if (months >= 3 || days.size >= 0.5 * maxDays || home.some(h => town.includes(h) || h.includes(town))) local.add(town);
  }
  const dayInfo = new Map();
  for (const t of located) {
    const d = dayNum(t.pdate);
    if (!dayInfo.has(d)) dayInfo.set(d, { away: 0, local: 0 });
    const di = dayInfo.get(d);
    if (local.has(t._d.town)) di.local++; else di.away++;
  }
  const days = [...dayInfo.keys()].sort((a, b) => a - b);
  const runs = [];
  let cur = null;
  for (const d of days) {
    const di = dayInfo.get(d);
    if (di.away > di.local) {
      if (cur && d - cur.end <= 3) { cur.end = d; cur.days.push(d); }
      else { cur = { start: d, end: d, days: [d] }; runs.push(cur); }
    } else cur = null;
  }
  const trips = [];
  for (const r of runs) {
    const tx = state.txns.filter(t => (t._d.kind === 'card') && isSpend(t, cats) && t._cat !== 'bills' &&
      dayNum(t.pdate) >= r.start && dayNum(t.pdate) <= r.end);
    const hasStay = tx.some(t => t._cat === 'travel' && t._d.town && !local.has(t._d.town));
    if (!((hasStay && r.days.length >= 2) || r.days.length >= 5)) continue;
    const id = isoFromDay(r.start);
    if ((settings.notTrips || []).includes(id)) continue;
    const count = new Map(), order = [];
    for (const t of tx.slice().sort((a, b) => a.pdate < b.pdate ? -1 : 1)) {
      const tw = t._d.town;
      if (!tw || local.has(tw)) continue;
      if (!count.has(tw)) { count.set(tw, new Set()); order.push(tw); }
      count.get(tw).add(t.pdate);
    }
    const top = [...count.entries()].sort((a, b) => b[1].size - a[1].size).map(([t]) => titleCase(t));
    const total = tx.reduce((s, t) => s - t.cents, 0);
    const byCat = new Map();
    for (const t of tx) byCat.set(t._cat, (byCat.get(t._cat) || 0) - t.cents);
    trips.push({
      id, start: isoFromDay(r.start), end: isoFromDay(r.end), days: r.end - r.start + 1,
      name: (settings.tripNames || {})[id] || top.slice(0, 2).join(' & ') || 'Trip',
      route: order.map(titleCase), total, count: tx.length, txIds: new Set(tx.map(t => t.id)),
      topCats: [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => cats.get(c)?.name || 'Uncategorised'),
    });
    for (const t of tx) t._trip = id;
  }
  state._localTowns = local;
  state._homeGuess = [...byTown.entries()].sort((a, b) => b[1].size - a[1].size)[0]?.[0] || '';
  return trips.sort((a, b) => a.start < b.start ? 1 : -1);
}
