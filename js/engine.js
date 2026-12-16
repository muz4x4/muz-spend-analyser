// Analysis engine: payee cleaning, categorisation from a rules file, trips, one-offs,
// recurring payments. Everything is recomputed from stored transactions on each load,
// so improvements in a new app version apply to data imported by older versions.
//
// Order used to decide a transaction's category (first that applies wins):
//   1. set by you on that transaction
//   2. "always for this payee" choices you made in the app
//   3. your spreadsheet (imported history), when it has a real category
//   4. the rules in your categories file (priority order, optional amount/month condition)
//   5. what that payee usually was in your spreadsheet
//   6. the dining guess (low confidence, flagged)
//   7. uncategorised (money out) or other receipts (money in)
// Trips are a separate tag; unknown spending on a trip becomes "Trip – other".

import { PREFIXES } from './merchants.js';

const DAY = 86400000;
export const dayNum = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
export const isoFromDay = n => new Date(n * DAY).toISOString().slice(0, 10);

export const UNCAT = 'other.uncategorised';
export const OTHER_IN = 'income.refunds_other';
export const TRIP_OTHER = 'travel.trip_other';
const TRIP_OTHER_LIMIT = 30000; // cents: bigger unknown payments on a trip are still asked about

const SMALL = new Set(['BP', 'KFC', 'BWS', 'RSL', 'IGA', 'BCF', 'OTR', 'TCC', 'NSW', 'QLD', 'VIC', 'SA', 'WA', 'NT', 'ACT', 'TAS', 'AU', 'AUS', 'JB', 'HCF', 'NIB', 'AGL', 'TPG', 'ATO', 'IG', 'SE', 'NE', 'NW', 'SW', 'IC', 'TMR', 'ASIC', 'BCC', 'AHM', 'AAMI', 'QBE', 'PT', 'SMSF']);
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
  return s.replace(/[\/]/g, ' ')
    .replace(/\bTHE TRUSTEE FOR\b/g, ' ')
    .replace(/\bPTY\.? ?LTD\.?\b|\bPTY L\b|\bPTY\b|\bLTD\b|\bT\/AS\b|\bATF\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function keyFrom(cleaned, allWords) {
  const words = cleaned.replace(/[^A-Z&' .]/g, ' ').split(/\s+/).filter(w => w && !/^\d+$/.test(w) && w !== 'THE');
  if (!words.length) return cleaned.slice(0, 24);
  if (allWords) return words.slice(0, 4).join(' ');
  if (words[0].replace(/[^A-Z]/g, '').length >= 8 || words.length === 1) return words[0];
  const n = ['AND', '&', 'OF', 'N', 'S', 'DE', 'LA', 'LE'].includes(words[1]) || words[0].length <= 2 ? 3 : 2;
  return words.slice(0, n).join(' ');
}

/** Display name, payee key and town for a transaction. */
export function describe(t) {
  const type = (t.type || '').toLowerCase();
  const L = t.lines || [];
  let display, mkey, payee, ref = '', town = null, kind = 'card';
  if (/internal transfer/.test(type)) {
    kind = 'internal';
    payee = L.join(' ') || t.type;
    display = titleCase(payee.replace(/\s*\d{5,}$/, ''));
    mkey = clean(payee).replace(/\d+/g, '').trim();
  } else if (/pay anyone|osko|transfer|payment to|direct debit|deposit/.test(type) && !/bpay/.test(type)) {
    kind = t.cents > 0 ? 'deposit' : 'payment';
    let lines = L.filter(l => !/^(Transfer )?To [\d ]+$/i.test(l));
    const named = lines.map(l => l.replace(/^Transfer (To|From) /i, '').replace(/ Bsb Account$/i, '').trim()).filter(Boolean);
    payee = named.length >= 2 ? named[named.length - 1] : (named[0] || t.type);
    if (named.length >= 2) ref = named.slice(0, -1).join(' ');
    display = titleCase(payee);
    mkey = keyFrom(clean(payee), true);
  } else if (/bpay/.test(type)) {
    kind = 'bpay';
    payee = (L[0] || 'BPAY').replace(/\s*\d{5,}$/, '');
    display = titleCase(payee);
    mkey = keyFrom(clean(payee), true);
  } else {
    payee = L.join(' ') || t.type || 'Unknown';
    const c = clean(payee);
    display = titleCase(c) || payee;
    mkey = keyFrom(c, /^(transfer|mr |mrs |ms |miss )/i.test(payee) || / bsb account$/i.test(payee));
    if (/visa|eftpos/.test(type)) town = townFrom(L);
  }
  return { display, mkey: (mkey || display).toUpperCase(), payee, ref, town, kind };
}

/** The transaction text in the same form as the spreadsheet's description column. */
export function fullDesc(t) {
  const L = t.lines || [];
  if (t.receipt) return [`${t.type} - Receipt ${t.receipt}`, ...L].join(' | ');
  return [t.type, ...L].filter(Boolean).join(' | ');
}
export const norm = s => String(s || '').toUpperCase().replace(/\d{4,}/g, '#').replace(/\s+/g, ' ').trim();

// Words that only make sense with the word before them ("AGNES WATER", "UPPER MOUNT").
const TAIL = new Set(['WATER', 'WATERS', 'BEACH', 'BEAC', 'HARBOUR', 'HARBOU', 'HARBO', 'MOUNT', 'HILL', 'HILLS', 'CREEK', 'AVENUE',
  'PARK', 'POINT', 'POI', 'HEADS', 'HEA', 'HD', 'HDS', 'VALE', 'BAY', 'LANE', 'GARDENS', 'GARDE', 'VALLEY', 'PLAINS', 'PLAI', 'NORTH',
  'SOUTH', 'EAST', 'WEST', 'CITY', 'CIT', 'ISLAND', 'RIVER', 'DOWNS', 'GROVE', 'RIDGE', 'SPRINGS', 'LAKES', 'LAKE', 'HEIGHTS',
  'JUNCTION', 'CENTRAL', 'COAST', 'BEACHES', 'FALLS', 'GULLY', 'PLAIN', 'FLAT', 'FLATS', 'CROSSING', 'BRIDGE', 'VILLAGE']);
const HEAD = new Set(['MT', 'NTH', 'STH', 'UPPER', 'LOWER', 'NORTH', 'SOUTH', 'EAST', 'WEST', 'PORT', 'CAPE', 'NEW', 'GLEN', 'MOUNT', 'LAKE', 'POINT', 'FORT']);
const ONLINE = /\.COM|WWW|ONLINE|INTERNET|PAYPAL|AMAZON|EBAY/;
function townFrom(L) {
  const last = clean(L[L.length - 1] || '');
  if (ONLINE.test(clean(L.join(' ')))) return null;
  const raw = last.split(' ');
  if (/\d{6,}/.test(raw[raw.length - 1] || '')) return null;
  const words = raw.filter(w => w && !/\d/.test(w) && w !== '-');
  if (words.length < 2) return null;
  let i = words.length - 1;
  let w = words[i];
  if (w === 'CIT' || w === 'CITY' || w === 'CBD') return words[i - 1];
  if (w.length <= 3 || TAIL.has(w) || HEAD.has(words[i - 1])) w = words[i - 1] + ' ' + w;
  return w;
}

// ---------------------------------------------------------------- conditions
// Small safe evaluator for rule conditions such as
// "not (month == 12 and 400 <= abs(amount) <= 800)". Variables: amount (dollars, signed), month.
function tokenize(s) {
  const out = [];
  const re = /\s*(\d+(?:\.\d+)?|[A-Za-z_]+|<=|>=|==|!=|<|>|\(|\)|,)/y;
  let m;
  while (re.lastIndex < s.length) {
    const at = re.lastIndex;
    if (!(m = re.exec(s))) { if (/^\s*$/.test(s.slice(at))) break; throw new Error(`Cannot read condition: ${s}`); }
    out.push(m[1]);
  }
  return out;
}
export function compileCondition(src) {
  if (!src) return null;
  const tk = tokenize(src);
  let i = 0;
  const peek = () => tk[i], next = () => tk[i++];
  const expect = v => { if (next() !== v) throw new Error(`Cannot read condition: ${src}`); };
  const orE = () => { let a = andE(); while (peek() === 'or') { next(); const l = a, r = andE(); a = v => l(v) || r(v); } return a; };
  const andE = () => { let a = notE(); while (peek() === 'and') { next(); const l = a, r = notE(); a = v => l(v) && r(v); } return a; };
  const notE = () => { if (peek() === 'not') { next(); const a = notE(); return v => !a(v); } return cmpE(); };
  const OPS = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '==': (a, b) => a === b, '!=': (a, b) => a !== b };
  const cmpE = () => {
    const first = valE();
    const parts = [];
    while (OPS[peek()]) { const op = next(); parts.push([op, valE()]); }
    if (!parts.length) return first;
    return v => { let l = first(v); for (const [op, r] of parts) { const rv = r(v); if (!OPS[op](l, rv)) return false; l = rv; } return true; };
  };
  const valE = () => {
    const t = next();
    if (t === '(') { const a = orE(); expect(')'); return a; }
    if (t === 'abs') { expect('('); const a = orE(); expect(')'); return v => Math.abs(a(v)); }
    if (t === 'amount' || t === 'month') return v => v[t];
    if (/^\d/.test(t || '')) { const n = +t; return () => n; }
    throw new Error(`Cannot read condition: ${src}`);
  };
  const fn = orE();
  if (i !== tk.length) throw new Error(`Cannot read condition: ${src}`);
  return fn;
}

// ---------------------------------------------------------------- config
const parenNote = s => String(s).replace(/\s*\(.*\)\s*$/, '').trim();
// Short words must be whole words ("DESI" must not match "DESIGN"); longer ones may be cut off ("NOOSA NS FERR").
const payeeRegex = list => {
  const parts = list.map(parenNote).filter(Boolean).map(p => {
    const e = p.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return p.length <= 5 ? `\\b${e}\\b` : `\\b${e}`;
  });
  return parts.length ? new RegExp(parts.join('|')) : null;
};

/** Validate and index a categories file. Throws a readable error if it is not usable. */
export function prepareConfig(raw) {
  if (!raw || !raw.taxonomy || !Array.isArray(raw.rules)) throw new Error('This is not a categories file (it needs "taxonomy" and "rules").');
  const cats = new Map();
  const groups = [];
  for (const [cls, gs] of Object.entries(raw.taxonomy)) {
    for (const [group, list] of Object.entries(gs || {})) {
      if (!groups.some(g => g.name === group)) groups.push({ name: group, cls });
      for (const c of list || []) cats.set(c.id, { id: c.id, name: c.name, group, cls, notes: c.notes || '' });
    }
  }
  const ensure = (id, name, group, cls, notes) => {
    if (cats.has(id)) return;
    cats.set(id, { id, name, group, cls, notes, added: true });
    if (!groups.some(g => g.name === group)) groups.push({ name: group, cls });
  };
  ensure(UNCAT, 'Uncategorised / unknown', 'Other', 'living', 'Anything still unmatched (money out).');
  ensure(OTHER_IN, 'Refunds & other receipts', 'Income', 'income', 'Unmatched money in.');
  ensure(TRIP_OTHER, 'Trip – other', 'Travel', 'living', 'Spending on a trip with no other category (small operators, entry fees, camps).');
  const rules = raw.rules.map(r => {
    if (!cats.has(r.category_id)) throw new Error(`Rule ${r.priority} uses an unknown category "${r.category_id}".`);
    let re;
    try { re = new RegExp(r.pattern); } catch (e) { throw new Error(`Rule ${r.priority} (${r.category_id}) has a pattern this app cannot read: ${e.message}`); }
    return { ...r, re, cond: compileCondition(r.condition) };
  }).sort((a, b) => a.priority - b.priority);
  const fb = (raw.fallback_rules || []).find(f => f.pattern);
  let fallback = null;
  if (fb) {
    try { fallback = { cat: fb.category_id, re: new RegExp(fb.pattern) }; } catch (e) { throw new Error(`The fallback pattern cannot be read: ${e.message}`); }
  }
  const tt = raw.trip_tagging || {};
  const tripTag = {
    groups: new Set(tt.applies_to_groups || []),
    unmatched: (tt.applies_to_groups || []).includes('(unmatched)'),
    never: new Set(tt.never_tag_categories || []),
    accounts: (tt.only_accounts || []).map(a => String(a).replace(/^[\d.\s]+/, '').trim().toLowerCase()).filter(Boolean),
    local: tt.skip_if_payee_matches_local ? new RegExp(tt.skip_if_payee_matches_local) : null,
  };
  const rollups = (raw.rollups || []).map(r => ({ ...r, exclude_trips: r.exclude_trips ?? r.id === 'rollup.essentials' }));
  const oneoff = raw.oneoff_rules || [{ category_id: 'family.support_gifts', min_amount: 1000 }];
  return { raw, cats, groups, rules, fallback, tripTag, rollups, oneoff };
}

export function prepareTrips(list) {
  return (list || []).map(t => ({
    ...t,
    payRe: payeeRegex(t.extra_payees || []),
    payFrom: t.extra_payee_window ? t.extra_payee_window[0] : t.start ? isoFromDay(dayNum(t.start) - 120) : null,
    payTo: t.extra_payee_window ? t.extra_payee_window[1] : t.end || null,
  }));
}

// ---------------------------------------------------------------- spreadsheet import
export function parseCSV(text) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

/** Spreadsheet rows -> labels {a: account number, n: account name, d, c: cents, s: description, cat, trip}. */
export function labelsFromCSV(text) {
  const rows = parseCSV(text.replace(/^﻿/, ''));
  if (!rows.length) throw new Error('The file is empty.');
  const h = rows[0].map(x => x.trim().toLowerCase());
  const col = n => h.indexOf(n);
  const need = ['date', 'account', 'amount', 'description', 'category_id'];
  const missing = need.filter(n => col(n) < 0);
  if (missing.length) throw new Error(`The spreadsheet needs these columns: ${need.join(', ')} (missing ${missing.join(', ')}).`);
  const out = [];
  for (const r of rows.slice(1)) {
    const acc = (r[col('account')] || '').trim();
    const m = /(\d{5,})\s*$/.exec(acc);
    const d = (r[col('date')] || '').trim();
    const amt = parseFloat((r[col('amount')] || '').replace(/[$,\s]/g, ''));
    if (!m || !/^\d{4}-\d\d-\d\d$/.test(d) || !isFinite(amt)) continue;
    out.push({
      a: m[1], n: acc.slice(0, m.index).trim(), d, c: Math.round(amt * 100),
      s: (r[col('description')] || '').trim(), cat: (r[col('category_id')] || '').trim(),
      trip: col('trip_id') >= 0 ? (r[col('trip_id')] || '').trim() : '',
    });
  }
  if (!out.length) throw new Error('No usable rows found (expected dates like 2025-01-31 and account names ending in the account number).');
  return out;
}

// Pair labels with transactions: same account and amount, same date (or within 3 days if
// nothing matches exactly), then the description breaks ties.
function matchLabels(txns, labels) {
  const by = new Map();
  for (const l of labels || []) {
    const k = `${l.a}|${l.c}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(l);
  }
  const used = new Set();
  const pending = [];
  const pick = (t, list, sameDay) => {
    let cands = list.filter(l => !used.has(l) && (sameDay ? l.d === t.date : Math.abs(dayNum(l.d) - dayNum(t.date)) <= 3));
    if (!cands.length) return null;
    const exact = cands.find(l => l.s === t._full);
    return exact || cands.find(l => norm(l.s).includes(norm((t.lines || [])[0] || '~'))) || cands[0];
  };
  for (const t of txns) {
    t._label = null;
    const list = by.get(`${t.acct}|${t.cents}`);
    if (!list) continue;
    const l = pick(t, list, true);
    if (l) { used.add(l); t._label = l; } else pending.push([t, list]);
  }
  for (const [t, list] of pending) {
    const l = pick(t, list, false);
    if (l) { used.add(l); t._label = l; }
  }
  return used.size;
}

// ---------------------------------------------------------------- analysis
export function accountName(state, num) {
  const s = state.settings?.nicknames?.[num];
  return s || state.accounts?.[num]?.nick || '';
}

/**
 * Annotate every transaction with derived fields (prefixed with _, never saved):
 * _d, _full, _cat, _src, _trip, _tripSrc, _oneoff, _flag, _label.
 */
// Interim statements write payees differently from quarterly ones ("NETFLIX.COM" vs
// "Netflix.com Los Gatos", "Apple\\APPLE.COM/BILL\\MQLQ" vs "APPLE.COM/BILL SYDNEY").
// Give an interim transaction the payee key that quarterly transactions containing the
// same name use, so choices, recurring payments and totals treat them as one payee.
const words = s => ' ' + String(s || '').toUpperCase().replace(/[^A-Z0-9&']+/g, ' ').trim() + ' ';
function aliasInterimPayees(txns) {
  const full = txns.filter(t => t.src !== 'interim');
  const inter = txns.filter(t => t.src === 'interim');
  if (!full.length || !inter.length) return;
  const hay = full.map(t => ({ w: words((t.lines || []).join(' ')), k: t._d.mkey, o: t.cents < 0, a: t.acct }));
  const cache = new Map();
  for (const t of inter) {
    const raw = (t.lines || []).join(' ');
    const parts = raw.split('\\').map(x => x.trim()).filter(x => x.replace(/[^A-Za-z]/g, '').length >= 5);
    const needles = (parts.length ? parts : [raw]).map(words).filter(n => n.replace(/[^A-Z]/g, '').length >= 5);
    let best = null;
    for (const n of needles) {
      const ck = `${n}|${t.cents < 0}|${t.acct}`;
      if (!cache.has(ck)) {
        const count = new Map();
        for (const h of hay) if (h.o === (t.cents < 0) && h.w.includes(n)) count.set(h.k, (count.get(h.k) || 0) + (h.a === t.acct ? 2 : 1));
        cache.set(ck, [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null);
      }
      if ((best = cache.get(ck))) break;
    }
    if (best && best !== t._d.mkey) { t._d.mkey0 = t._d.mkey; t._d.mkey = best; }
  }
}

/**
 * opts.locate(txns): give card purchases t._loc (place and km from home), for trips by distance.
 * opts.trip: { far, near } km. opts.guess(t, biz): a best guess { cat, conf } from the payee's name.
 * opts.biz: account numbers kept as business accounts. Their transactions use only Business categories
 * (groups named "Business…"), and their payee choices are kept apart (key "biz:" + payee).
 */
// Credit cards (v0.15). On a card account, a payment in is money moved from the bank, not income.
const CARD_PAYMENT_IN = /PAYMENT|THANK YOU|BPAY|DIRECT DEBIT|AUTOPAY|TRANSFER/;
const CARD_FEE = /INTEREST|ANNUAL FEE|ANNUAL CARD FEE|LATE (PAYMENT )?FEE|OVER ?LIMIT FEE|CASH ADVANCE FEE|INTERNATIONAL TRANSACTION FEE|FOREIGN (CURRENCY |TRANSACTION )?FEE|CARD FEE/;
const CASH_ADVANCE = /CASH ADVANCE(?! FEE)/;
const BALANCE_TRANSFER = /BALANCE TRANSFER/;
// On a bank account: a payment to a credit card (when that card's statement isn't loaded, its details are unknown).
export const CARD_PAY_OUT = /\b(CREDIT ?CARD|CC PAYMENT|CARD REPAYMENT|AMEX|AMERICAN EXPRESS|MASTERCARD PAYMENT|VISA PAYMENT|LATITUDE|DINERS CLUB|CITI ?CARD)\b/;
export const CAT_CARD_FEES = 'fees.card', CAT_CARD_UNKNOWN = 'other.card_repay';

/** Pair each repayment from a bank account with the payment received on a card (same amount, within 5 days). */
const CARD_BRANDS = /\b(AMEX|AMERICAN EXPRESS|LATITUDE|DINERS CLUB|CITI ?CARD)\b/g;
const GENERIC = new Set(['CARD', 'CREDIT', 'PLATINUM', 'GOLD', 'VISA', 'MASTERCARD', 'STATEMENT', 'ACCOUNT', 'BANK', 'REWARDS', 'LOW', 'RATE', 'THE', 'AND']);
function matchCardPayments(txns, cards, statements = [], accounts = {}) {
  for (const t of txns) t._cardpay = null;
  if (!cards.size) return;
  const pays = txns.filter(t => cards.has(t.acct) && t.cents > 0 && CARD_PAYMENT_IN.test(t._F));
  // The loaded cards' names and brands, to tell which card a bank payment is for.
  const nameOf = c => { const a = accounts[c] || {}; return norm(`${a.nick || ''} ${a.product || ''} ${a.bank || ''}`); };
  const words = [...cards].map(c => new Set(nameOf(c).split(/[^A-Z]+/).filter(w => w.length >= 4 && !GENERIC.has(w))));
  const brandsOf = x => new Set((x.match(CARD_BRANDS) || []).map(b => b.replace(/ /g, '').replace('AMERICANEXPRESS', 'AMEX')));
  const cardBrands = [...cards].map(c => brandsOf(nameOf(c)));
  const otherBrand = t => [...brandsOf(t._F)].some(b => !cardBrands.some(cb => cb.has(b)));
  const outs = new Map();
  for (const t of txns) if (!cards.has(t.acct) && t.cents < 0) { const k = -t.cents; if (!outs.has(k)) outs.set(k, []); outs.get(k).push(t); }
  for (const p of pays) {
    const list = outs.get(p.cents) || [];
    let best = null, bd = 6;
    for (const b of list) { if (b._cardpay) continue; const d = Math.abs(dayNum(b.date) - dayNum(p.date)); if (d < bd) { bd = d; best = b; } }
    p._cardpay = best ? 'matched' : 'card';
    if (best) best._cardpay = 'matched';
  }
  // A repayment split across two bank payments (e.g. half from each partner's account): two payments out
  // within 5 days that add up to the card payment, each looking like a payment or transfer.
  const PAYLIKE = /BPAY|TRANSFER|PAYMENT|CARD/;
  const loose = txns.filter(t => !cards.has(t.acct) && t.cents < 0 && !t._cardpay && !otherBrand(t) && (CARD_PAY_OUT.test(t._F) || PAYLIKE.test(t._F)));
  for (const p of pays) {
    if (p._cardpay !== 'card') continue;
    const dp = dayNum(p.date);
    const near = loose.filter(b => !b._cardpay && -b.cents < p.cents && Math.abs(dayNum(b.date) - dp) <= 5);
    let pair = null, bd = 99;
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
      if (-(near[i].cents + near[j].cents) !== p.cents) continue;
      const d = Math.abs(dayNum(near[i].date) - dp) + Math.abs(dayNum(near[j].date) - dp);
      if (d < bd) { bd = d; pair = [near[i], near[j]]; }
    }
    if (pair) { p._cardpay = 'matched'; pair[0]._cardpay = pair[1]._cardpay = 'matched'; }
  }
  // Card statements loaded for these dates, but this bank payment to a card matched nothing on them:
  // most likely still a repayment (amount or date differs), so count it as moving money, flagged to check.
  // Covered dates: each card statement's period (or its transactions' dates), plus 5 days for the payment to arrive.
  const span = new Map();
  for (const t of txns) if (cards.has(t.acct)) { const s = span.get(t.acct) || [t.date, t.date]; if (t.date < s[0]) s[0] = t.date; if (t.date > s[1]) s[1] = t.date; span.set(t.acct, s); }
  const spans = [...span.values(), ...statements.filter(x => cards.has(x.acct) && x.from && x.to).map(x => [x.from, x.to])].map(([a, b]) => [dayNum(a), dayNum(b) + 5]);
  // Which card? A payment naming one of the loaded cards (a word of its name or bank) is that card's. With one card
  // loaded, any card payment is taken as that card's, unless it names another card brand (an Amex payment when the
  // loaded card isn't an Amex stays "no details": its statement isn't loaded).
  for (const t of txns) {
    if (t._cardpay || cards.has(t.acct) || t.cents >= 0 || !CARD_PAY_OUT.test(t._F)) continue;
    const d = dayNum(t.date);
    if (!spans.some(([a, b]) => d >= a && d <= b)) continue;
    const named = words.some(ws => [...ws].some(w => t._F.includes(w)));
    if (named || (cards.size === 1 && !otherBrand(t))) t._cardpay = 'guess';
  }
}

/** Money moved between two of your own bank accounts at different banks: the same amount out of one and into
 * another within 3 days, both described as a transfer. (ING's own transfers are already marked internal.) */
const XFER = /\b(TRANSFER|TRANSFERS|TFR|XFER|TRF)\b/;
function matchOwnTransfers(txns, cards) {
  for (const t of txns) t._xfer = false;
  const ins = new Map();
  for (const t of txns) if (t.cents > 0 && !cards.has(t.acct) && XFER.test(t._F)) { if (!ins.has(t.cents)) ins.set(t.cents, []); ins.get(t.cents).push(t); }
  for (const o of txns) {
    if (o.cents >= 0 || cards.has(o.acct) || o._cardpay || !XFER.test(o._F)) continue;
    let best = null, bd = 4;
    for (const i of ins.get(-o.cents) || []) { if (i._xfer || i.acct === o.acct) continue; const d = Math.abs(dayNum(i.date) - dayNum(o.date)); if (d < bd) { bd = d; best = i; } }
    if (best) o._xfer = best._xfer = true;
  }
}

export function analyse(state, cfg, opts = {}) {
  const txns = state.txns;
  for (const t of txns) {
    t._d = describe(t);
    t._full = fullDesc(t);
    t._P = norm(t._d.payee);
    t._F = norm(t._full);
  }
  if (opts.locate) opts.locate(txns); else for (const t of txns) t._loc = null;
  aliasInterimPayees(txns);
  const bizAcct = opts.biz || new Set();
  for (const t of txns) {
    t._book = bizAcct.has(t.acct) ? 'biz' : 'home';
    t._okey = t._book === 'biz' ? 'biz:' + t._d.mkey : t._d.mkey;
  }
  const matched = matchLabels(txns, state.labels);
  if (!cfg) {
    for (const t of txns) Object.assign(t, { _cat: t.cents < 0 ? UNCAT : OTHER_IN, _src: 'none', _trip: null, _oneoff: false, _flag: null });
    return { matched };
  }
  const C = cfg.cats;
  const cards = opts.cards || new Set();
  matchCardPayments(txns, cards, state.statements || [], state.accounts || {});
  matchOwnTransfers(txns, cards);
  const overrides = state.overrides || {};
  const guesses = state.guesses || {};
  // What each payee usually was in the spreadsheet.
  const learnedCount = new Map();
  for (const t of txns) {
    const l = t._label;
    if (!l || !C.has(l.cat) || l.cat === UNCAT || l.cat === OTHER_IN) continue;
    const k = `${t._d.mkey}|${t.cents < 0 ? 'o' : 'i'}`;
    if (!learnedCount.has(k)) learnedCount.set(k, new Map());
    const m = learnedCount.get(k);
    m.set(l.cat, (m.get(l.cat) || 0) + 1);
  }
  const learned = new Map();
  for (const [k, m] of learnedCount) {
    const tot = [...m.values()].reduce((a, b) => a + b, 0);
    const [cat, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n / tot >= 0.75) learned.set(k, cat);
  }

  // Your "Always for" texts: contains-matches, longest (most specific) first.
  const matches = (state.matches || []).filter(m => m.text && C.has(m.cat)).map(m => ({ ...m, T: norm(m.text) })).sort((a, b) => b.T.length - a.T.length);
  // With business accounts, each side uses its own categories: Business groups for business accounts, the rest for household.
  const BIZ = /^business/i;
  const fits = (id, t) => {
    const c = C.get(id);
    if (!c) return false;
    if (!bizAcct.size || c.cls === 'transfer' || id === UNCAT || id === OTHER_IN) return true;
    return BIZ.test(c.group) === (t._book === 'biz');
  };
  for (const t of txns) {
    const amount = t.cents / 100, month = +t.date.slice(5, 7);
    const l = t._label;
    const dir = t.cents < 0 ? 'o' : 'i';
    const ok = id => fits(id, t);
    let mt;
    const pre = t._book === 'biz' ? 'biz:' : '';
    const ov = overrides[pre + t._d.mkey] || (t._d.mkey0 && overrides[pre + t._d.mkey0]);
    let cat = null, src = null;
    t._why = null; t._conf = null;
    const onCard = cards.has(t.acct);
    if (t.cat && C.has(t.cat)) { cat = t.cat; src = 'manual'; }
    else if (t._cardpay && C.has('transfer.internal') && !(t._cardpay === 'guess' && ov && C.has(ov.cat) && (ov.sign || 'o') === dir)) { cat = 'transfer.internal'; src = t._cardpay === 'guess' ? 'cardpay-guess' : 'cardpay'; if (src === 'cardpay-guess') { t._why = 'card'; t._conf = 'medium'; } }
    else if (t._xfer && C.has('transfer.internal') && !(ov && C.has(ov.cat) && (ov.sign || 'o') === dir)) { cat = 'transfer.internal'; src = 'xfer'; }
    else if (onCard && t.cents < 0 && BALANCE_TRANSFER.test(t._F) && C.has('transfer.internal')) { cat = 'transfer.internal'; src = 'rule'; }
    else if (onCard && t.cents < 0 && CARD_FEE.test(t._F) && (C.has(CAT_CARD_FEES) || C.has('fees.bank_fx'))) { cat = C.has(CAT_CARD_FEES) ? CAT_CARD_FEES : 'fees.bank_fx'; src = 'rule'; }
    else if (onCard && t.cents < 0 && CASH_ADVANCE.test(t._F) && C.has('cash.atm')) { cat = 'cash.atm'; src = 'rule'; }
    else if (ov && C.has(ov.cat) && (ov.sign || 'o') === dir && !(ov.cat === UNCAT && l && ok(l.cat) && l.cat !== UNCAT)) { cat = ov.cat; src = ov.cat === UNCAT ? 'confirmed' : 'override'; }
    else if (l && ok(l.cat) && l.cat !== UNCAT) { cat = l.cat; src = 'history'; }
    else if (!onCard && t.cents < 0 && C.has(CAT_CARD_UNKNOWN) && CARD_PAY_OUT.test(t._F) && !(matches.some(m => (m.sign || 'o') === dir && (t._P.includes(m.T) || t._F.includes(m.T))))) { cat = CAT_CARD_UNKNOWN; src = 'rule'; }
    else if ((mt = matches.find(m => (m.sign || 'o') === dir && ok(m.cat) && (t._P.includes(m.T) || t._F.includes(m.T))))) { cat = mt.cat; src = 'match'; }
    else {
      for (const r of cfg.rules) {
        if (!ok(r.category_id) || !(r.re.test(t._P) || r.re.test(t._F))) continue;
        if (r.cond && !r.cond({ amount, month })) continue;
        cat = r.category_id; src = r.cond ? 'rule-cond' : 'rule';
        break;
      }
      if (!cat) {
        const lc = learned.get(`${t._d.mkey}|${dir}`);
        if (lc && ok(lc)) { cat = lc; src = 'learned'; }
      }
      if (!cat) {
        const g = guesses[t._okey];
        if (g && ok(g.cat) && (g.sign || 'o') === dir) { cat = g.cat; src = 'guess'; t._why = 'ai'; t._conf = g.conf || 'medium'; }
      }
      if (!cat && opts.guess) {
        const g = opts.guess(t, t._book === 'biz');
        if (g && ok(g.cat)) { cat = g.cat; src = 'guess'; t._why = 'name'; t._conf = g.conf || 'medium'; }
      }
      if (!cat && t.cents < 0 && cfg.fallback && ok(cfg.fallback.cat) && (cfg.fallback.re.test(t._P) || cfg.fallback.re.test(t._F))) { cat = cfg.fallback.cat; src = 'guess'; t._why = 'name'; t._conf = 'medium'; }
      if (!cat) { cat = t.cents < 0 ? UNCAT : OTHER_IN; src = 'none'; }
    }
    t._cat = cat;
    t._src = src;
  }

  // Trips.
  const trips = prepareTrips(state.trips);
  const TT = cfg.tripTag;
  const acctOK = t => !TT.accounts.length || TT.accounts.includes(accountName(state, t.acct).toLowerCase());
  // Trips by distance (when places are known): where you spent decides, not just the date.
  const geoOn = !!opts.locate && !!opts.trip && !!opts.regular;
  const far = opts.trip?.far || 100, near = opts.trip?.near || 30;
  const reg = geoOn ? opts.regular(txns) : new Set(); // payees you pay most months: bills, subscriptions, your local
  const regular = t => reg.has(`${t._d.mkey}|${t._loc ? t._loc.name : ''}`); // same key as geo.js regKey
  const TRAVEL = /travel|holiday|accommodation|trip|camping|caravan/i;
  for (const t of txns) {
    t._tripSrc = null;
    if (opts.trips === false) { t._trip = null; continue; }
    if (t._book === 'biz' && t.trip === undefined) { t._trip = null; continue; } // business accounts are never tagged to trips automatically // Trips turned off: your trips are kept but not applied
    if (t.trip !== undefined) { t._trip = t.trip || null; t._tripSrc = 'manual'; continue; }
    if (t._label) { t._trip = t._label.trip || null; t._tripSrc = 'history'; continue; }
    t._trip = null;
    if (t.cents >= 0) continue;
    const c = C.get(t._cat);
    const unmatched = t._src === 'none' || t._src === 'guess';
    const day = t.pdate || t.date;
    let hit = null;
    for (const tr of trips) {
      if (tr.method === 'payee_match') continue;
      if (tr.payRe && day >= tr.payFrom && day <= tr.payTo && (tr.payRe.test(t._P) || tr.payRe.test(t._F))) { hit = tr; break; }
    }
    if (!hit) {
      for (const tr of trips) {
        if (tr.method === 'payee_match' || !tr.start || day < tr.start || day > tr.end) continue;
        if (tr.method === 'foreign_currency_plus_payees' && !/foreign|intl/i.test(t._F)) continue;
        if (!acctOK(t) || TT.never.has(t._cat)) continue;
        if (geoOn) {
          // International transaction fees (and their rebates) on the trip dates belong to the trip.
          if (/INTL TRANSACTION FEE|INTERNATIONAL TRANSACTION FEE/.test(t._F)) { hit = tr; break; }
          // Bills, BPAY and transfers are never part of a trip, even on trip dates.
          if (t._d.kind !== 'card' || (c && c.cls !== 'living')) continue;
          if (regular(t) && !TRAVEL.test(`${c?.group} ${c?.name}`)) continue;
          if (t._loc && t._loc.km != null) {
            const edge = day === tr.start || day === tr.end; // the drive there and back
            if (!(t._loc.km >= far || (edge && t._loc.km >= near))) continue;
          } else {
            // No town on the statement: only bookings and unknown small operators, never regular payees.
            if (t._online || !(TRAVEL.test(`${c?.group} ${c?.name}`) || unmatched || t._cat === TRIP_OTHER)) continue;
          }
          hit = tr; break;
        }
        if (!(TT.groups.has(c?.group) || (unmatched && TT.unmatched) || !TT.groups.size)) continue;
        if (TT.local && TT.local.test(t._P)) continue;
        hit = tr; break;
      }
    }
    if (!hit) for (const tr of trips) if (tr.method === 'payee_match' && tr.payRe && (tr.payRe.test(t._P) || tr.payRe.test(t._F))) { hit = tr; break; }
    if (hit) { t._trip = hit.id; t._tripSrc = 'auto'; }
  }

  // Unknown spending on a trip, one-offs, and what needs your attention.
  for (const t of txns) {
    if (t._trip && t._cat === UNCAT && t._src === 'none' && -t.cents <= TRIP_OTHER_LIMIT) { t._cat = TRIP_OTHER; t._src = 'trip'; }
    const c = C.get(t._cat);
    if (t.oneoff !== undefined) t._oneoff = !!t.oneoff;
    else t._oneoff = cfg.oneoff.some(o => o.category_id === t._cat && Math.abs(t.cents) >= (o.min_amount || 0) * 100);
    t._flag = null;
    if (t._cat === UNCAT && t.cents < 0 && t._src !== 'confirmed' && t._src !== 'manual') t._flag = 'unknown';
    else if (t._src === 'guess' || t._src === 'cardpay-guess') t._flag = 'guess';
    t._class = c ? c.cls : 'living';
    t._group = c ? c.group : 'Other';
  }
  // Money between business and household accounts: owner drawings (business to you) and owner funds in (you to the business).
  if (bizAcct.size) {
    const open = new Map();
    for (const t of txns) {
      t._owner = null;
      if (t._class === 'transfer') { const k = Math.abs(t.cents); if (!open.has(k)) open.set(k, []); open.get(k).push(t); }
    }
    for (const list of open.values()) {
      for (const a of list) {
        if (a._owner || a.cents >= 0) continue;
        const b = list.find(x => !x._owner && x.cents > 0 && x._book !== a._book && Math.abs(dayNum(x.date) - dayNum(a.date)) <= 3);
        if (!b) continue;
        a._owner = b._owner = a._book === 'biz' ? 'draw' : 'in';
      }
    }
  }
  return { matched };
}

export const isLiving = t => t._class === 'living';
/** Spending amount in cents (refunds are negative and net off). */
export const spendOf = t => -t.cents;

/** Groups of transactions that need you: unknown payees and dining guesses, biggest first. */
export function reviewQueue(state, flag) {
  const groups = new Map();
  for (const t of state.txns) {
    if (t._flag !== flag) continue;
    const k = t._okey || t._d.mkey;
    if (!groups.has(k)) groups.set(k, { key: k, txns: [], display: t._d.display, kind: t._d.kind, ref: t._d.ref, total: 0 });
    const g = groups.get(k);
    g.txns.push(t);
    g.total -= t.cents;
  }
  const out = [...groups.values()];
  for (const g of out) g.txns.sort((a, b) => (a.date < b.date ? 1 : -1));
  return out.sort((a, b) => b.total - a.total);
}

/** Does a transaction count in a rollup? */
export function inRollup(cfg, id, t, depth = 0) {
  const r = cfg.rollups.find(x => x.id === id);
  if (!r || depth > 5) return false;
  if (r.exclude_trips && t._trip) return false;
  const test = p => {
    if (p.startsWith('class:')) return t._class === p.slice(6);
    if (p.startsWith('rollup.')) return inRollup(cfg, p, t, depth + 1);
    if (p === 'trip.*') return !!t._trip;
    if (p.endsWith('.*')) return t._cat.startsWith(p.slice(0, -1));
    return t._cat === p;
  };
  if ((r.excludes || []).some(test)) return false;
  return (r.includes || []).some(test);
}

/** Regular payments: same payee, regular interval, 3+ occurrences. */
export function findRecurring(state) {
  for (const t of state.txns) { t._recurring = null; t._rid = null; }
  const groups = new Map();
  for (const t of state.txns) {
    if (t.cents >= 0 || t._class === 'transfer') continue;
    const k = t._d.mkey;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  // The same payee sometimes appears with words run together ("FUNCTIONALFGYM" and
  // "FUNCTIONAL"): join a key to a shorter key it starts with.
  const squash = k => k.replace(/[^A-Z0-9]/g, '');
  const byS = new Map([...groups.keys()].map(k => [squash(k), k]));
  for (const k of [...groups.keys()]) {
    const sk = squash(k);
    for (let n = sk.length - 1; n >= 6; n--) {
      const base = byS.get(sk.slice(0, n));
      if (base && base !== k && groups.has(base)) { groups.get(base).push(...groups.get(k)); groups.delete(k); break; }
    }
  }
  const periods = [['Weekly', 7, 2], ['Fortnightly', 14, 3], ['Monthly', 30.4, 5], ['Quarterly', 91, 10], ['Yearly', 365, 20]];
  const detect = list => {
    list = [...list].sort((a, b) => (a.pdate < b.pdate ? -1 : 1));
    const days = [...new Set(list.map(t => dayNum(t.pdate)))];
    if (days.length < 3) return null;
    const gaps = days.slice(1).map((d, i) => d - days[i]);
    const med = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    const p = periods.find(([, n, tol]) => Math.abs(med - n) <= tol);
    if (!p || gaps.filter(g => Math.abs(g - p[1]) <= p[2]).length / gaps.length < 0.7) return null;
    return { list, p };
  };
  const out = [];
  for (const [key, all] of groups) {
    if (all.length < 3) continue;
    // Split by amount, so two subscriptions from one payee, or a price change, are seen.
    const amts = [...all].sort((a, b) => a.cents - b.cents);
    const clusters = [];
    for (const t of amts) {
      const c = clusters[clusters.length - 1];
      if (c && Math.abs(t.cents - c[0].cents) <= Math.abs(c[0].cents) * 0.15) c.push(t); else clusters.push([t]);
    }
    const found = clusters.filter(c => c.length >= 3).map(detect).filter(Boolean)
      .sort((a, b) => (a.list[0].pdate < b.list[0].pdate ? -1 : 1));
    // A price change: same period, the newer amount starts about when the older one ends.
    const merged = [];
    for (const f of found) {
      const prev = merged.find(m => m.p[0] === f.p[0] &&
        dayNum(f.list[0].pdate) - dayNum(m.list[m.list.length - 1].pdate) <= f.p[1] * 1.5 + f.p[2] &&
        dayNum(f.list[0].pdate) >= dayNum(m.list[m.list.length - 1].pdate) - f.p[1] * 1.5);
      if (prev) { prev.was = prev.latest.list.map(t => -t.cents); prev.list = [...prev.list, ...f.list].sort((a, b) => (a.pdate < b.pdate ? -1 : 1)); prev.latest = f; }
      else merged.push({ ...f, latest: f });
    }
    for (const m of merged) {
      const cur = m.latest.list.map(t => -t.cents);
      const avg = cur.reduce((a, b) => a + b, 0) / cur.length;
      const sd = Math.sqrt(cur.reduce((a, b) => a + (b - avg) ** 2, 0) / cur.length);
      const last = m.list[m.list.length - 1];
      const p = m.p;
      const rid = `${key}|${p[0]}|${m.list[0].pdate}`;
      out.push({
        id: rid, key, display: last._d.display, cat: last._cat, cls: last._class, period: p[0], avg: Math.round(avg), varies: sd / avg > 0.2,
        count: m.list.length, first: m.list[0].pdate, last: last.pdate, days: p[1],
        was: m.was ? Math.round(m.was.reduce((a, b) => a + b, 0) / m.was.length) : null,
        next: isoFromDay(dayNum(last.pdate) + Math.round(p[1])), perYear: Math.round(avg * 365 / p[1]),
      });
      for (const t of m.list) { t._recurring = p[0]; t._rid = rid; }
    }
  }
  // Ended: nothing for more than two periods before the newest data.
  const newest = state.txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  for (const r of out) r.ended = dayNum(newest) - dayNum(r.last) > r.days * 2 + 7;
  return out.sort((a, b) => (a.ended - b.ended) || b.perYear - a.perYear);
}

/** Possible new trips: runs of 4+ days of card spending away from usual towns, not already a trip. */
export function suggestTrips(state, cfg) {
  const located = state.txns.filter(t => t._d.town && t.cents < 0 && t._class === 'living');
  const byTown = new Map();
  for (const t of located) {
    if (!byTown.has(t._d.town)) byTown.set(t._d.town, new Set());
    byTown.get(t._d.town).add(dayNum(t.pdate));
  }
  const local = new Set();
  const localRe = cfg?.tripTag.local;
  for (const [town, days] of byTown) {
    const months = new Set([...days].map(d => isoFromDay(d).slice(0, 7))).size;
    if (months >= 3 || (localRe && localRe.test(town))) local.add(town);
  }
  const dayInfo = new Map();
  for (const t of located) {
    const d = dayNum(t.pdate);
    if (!dayInfo.has(d)) dayInfo.set(d, { away: 0, local: 0, tagged: 0, towns: new Map() });
    const di = dayInfo.get(d);
    if (t._trip) di.tagged++;
    if (local.has(t._d.town)) di.local++;
    else { di.away++; di.towns.set(t._d.town, (di.towns.get(t._d.town) || 0) + 1); }
  }
  const days = [...dayInfo.keys()].sort((a, b) => a - b);
  const runs = [];
  let cur = null;
  for (const d of days) {
    const di = dayInfo.get(d);
    if (di.away > di.local && !di.tagged) {
      if (cur && d - cur.end <= 2) { cur.end = d; cur.n++; }
      else { cur = { start: d, end: d, n: 1 }; runs.push(cur); }
    } else cur = null;
  }
  const dismissed = new Set(state.settings?.notTrips || []);
  return runs.filter(r => r.end - r.start >= 3 && r.n >= 3).map(r => {
    const towns = new Map();
    for (let d = r.start; d <= r.end; d++) for (const [tw, n] of dayInfo.get(d)?.towns || []) towns.set(tw, (towns.get(tw) || 0) + n);
    const top = [...towns.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([tw]) => titleCase(tw));
    return { start: isoFromDay(r.start), end: isoFromDay(r.end), name: top.join(' & ') || 'Trip' };
  }).filter(s => !dismissed.has(s.start));
}
