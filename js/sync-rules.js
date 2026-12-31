// How two devices' data become one. Pure functions: no storage, no network, no screen.
//
// Everything saved is taken apart into small "cells", each with a key, the time it last changed, and its value as text
// (null when deleted). Joining two devices keeps the later version of each cell, so devices that join the same cells, in
// any order, end up the same. A change is always given a later time than anything the device has seen, so a wrong clock
// can't make old data win over a change made after seeing it.
//
// Bank transactions need more care, or loading overlapping statements on two devices would count money twice, or lose it.
// So each row is a cell under its own statement, and `rowsShown` works out which rows count, by the rules for loading files.
//
// Every new kind of saved data goes through `takeApart` and `putTogether`, or it won't sync. `x` and `z` catch what
// isn't listed, as one cell each.
export const EDITS = ['cat', 'trip', 'oneoff', 'note'];
/** Settings that belong to one device. */
const LOCAL = new Set(['autoLock', 'lastBackup', 'lockChoice', 'changed', 'bk', 'setup']);
const MAPS = new Set(['nicknames', 'cardNames', 'csvLayouts', 'inPerson', 'features', 'trip', 'picks']);
const SETS = new Set(['notTrips', 'notJoins', 'later', 'bcHide']);
const TOP = new Set(['schema', 'appVersion', 'accounts', 'statements', 'txns', 'config', 'labels', 'labelsInfo', 'overrides', 'matches', 'guesses', 'trips', 'settings', 'budget']);
const key = (...parts) => parts.join('\t');
const sorted = (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const text = v => JSON.stringify(v, sorted);
const by = (...fs) => (a, b) => { for (const f of fs) { const x = f(a), y = f(b); if (x !== y) return x < y ? -1 : 1; } return 0; };
/** Rows, statements and accounts change only when a file is loaded, and are most of the size, so they travel apart from the rest. */
export const isRow = k => 'tsk'.includes(k[0]) && k[1] === '\t';

/** The app's data as a Map of key to text. */
export function takeApart(S) {
  const M = new Map(), put = (v, ...k) => { if (v !== undefined) M.set(key(...k), text(v)); };
  for (const [num, a] of Object.entries(S.accounts || {})) for (const [f, v] of Object.entries(a)) put(v, 'a', num, f);
  for (const s of S.statements || []) put(s, 's', s.id);
  for (const t of S.txns || []) {
    const row = {};
    for (const f in t) if (f[0] !== '_' && f !== 'id' && f !== 'stmt' && !EDITS.includes(f) && t[f] !== undefined) row[f] = t[f];
    put(row, 't', t.stmt ?? '', t.id);
    for (const f of EDITS) put(t[f], 'e', t.id, f);
  }
  for (const [k, o] of Object.entries(S.overrides || {})) put(o, 'o', k);
  for (const [k, g] of Object.entries(S.guesses || {})) put(g, 'g', k);
  for (const m of S.matches || []) put(m, 'm', m.sign || 'o', String(m.text).trim().toUpperCase());
  for (const r of S.trips || []) put(r, 'r', r.id);
  if (S.labels?.length) put({ labels: S.labels, info: S.labelsInfo }, 'l');
  if (S.budget) {
    const { set, ...rest } = S.budget;
    put(1, 'b', '');
    for (const [k, v] of Object.entries(rest)) put(v, 'b', k);
    for (const [k, v] of Object.entries(set || {})) put(v, 'n', k);
  }
  if (S.config) {
    const { taxonomy = {}, rollups, ...rest } = S.config, order = [];
    for (const [cls, groups] of Object.entries(taxonomy)) for (const [group, list] of Object.entries(groups || {})) for (const c of list || []) { put({ cls, group, c }, 'c', c.id); order.push(c.id); }
    put(order, 'f', 'order');
    for (const [k, v] of Object.entries(rest)) put(v, 'f', k);
    (rollups || []).forEach(({ includes, ...r }, at) => { put({ ...r, at }, 'u', r.id); for (const i of includes || []) put(1, 'i', r.id, i); });
  }
  const { settings = {} } = S;
  put(settings.setup?.done || undefined, 'z', 'setupDone');
  for (const [k, v] of Object.entries(settings)) {
    if (LOCAL.has(k) || v === undefined) continue;
    if (MAPS.has(k)) for (const [id, x] of Object.entries(v || {})) put(x, 'y', k, id);
    else if (SETS.has(k)) for (const id of v || []) put(1, 'y', k, String(id));
    else if (k === 'usual') for (const p of v || []) put(p, 'y', k, `${p.name}|${p.st}`);
    else if (k === 'formats') for (const f of v || []) put(f, 'y', k, `${f.name}|${f.created}|${f.from || ''}`);
    else if (v !== null) put(v, 'z', k);
  }
  for (const [k, v] of Object.entries(S)) if (!TOP.has(k) && k[0] !== '_') put(v, 'x', k);
  return M;
}

/** Which rows count. Two devices may each have loaded files that cover the same days. */
function rowsShown(rows, stmts, kept) {
  const covers = new Map(); // account -> its statements
  for (const s of stmts.values()) { if (!covers.has(s.acct)) covers.set(s.acct, []); covers.get(s.acct).push(s); }
  // As when loading: a statement beats a transaction update, which beats a CSV file. Of two updates, the newer wins.
  const rank = s => (!s ? 0 : s.csv ? 1 : s.interim ? 2 : 3);
  const newer = (a, b) => rank(a) - rank(b) || (a.to < b.to ? -1 : a.to > b.to ? 1 : (a.imported || '') < (b.imported || '') ? -1 : (a.imported || '') > (b.imported || '') ? 1 : 0);
  const shown = new Map(), hidden = [];
  for (const r of rows) {
    const s = stmts.get(r.stmt);
    r.kept = kept.has(key(r.stmt, r.t.id));
    if (!s && !r.kept) continue; // its statement was deleted, so it is gone too
    const beaten = !r.kept && (covers.get(r.t.acct) || []).some(o => o.id !== r.stmt && r.t.date >= o.from && r.t.date <= o.to
      && (rank(o) > rank(s) ? !(s.csv && o.csv) : rank(s) === 2 && rank(o) === 2 && newer(o, s) > 0));
    if (beaten) { hidden.push(r.t); continue; }
    const was = shown.get(r.t.id);
    const better = !was || (r.kept !== was.kept ? r.kept : s && stmts.get(was.stmt) ? (newer(s, stmts.get(was.stmt)) || (r.stmt < was.stmt ? 1 : -1)) > 0 : !!s);
    if (better) shown.set(r.t.id, r);
  }
  return { shown: [...shown.values()].map(r => r.t), hidden };
}
const words = t => (t.lines || []).join(' ').toUpperCase().replace(/\s+/g, ' ').trim();
const dayNo = d => Math.round(Date.parse(d + 'T00:00:00Z') / 864e5);

/** The app's data from the cells. `here` gives the settings that belong to this device. */
export function putTogether(cells, here) {
  const kinds = {};
  for (const [k, [, v]] of cells) if (v !== null) { const p = k.split('\t'); (kinds[p[0]] ||= []).push([p, JSON.parse(v)]); }
  const all = kind => (kinds[kind] || []).sort((a, b) => (a[0].join('\t') < b[0].join('\t') ? -1 : 1));
  const map = kind => Object.fromEntries(all(kind).map(([p, v]) => [p.slice(1).join('\t'), v]));
  const S = { schema: here.schema, appVersion: here.appVersion, accounts: {}, statements: [], txns: [], config: null, labels: [], labelsInfo: null, overrides: map('o'), guesses: map('g'), matches: all('m').map(x => x[1]).sort(by(m => m.created || '')), trips: all('r').map(x => x[1]).sort(by(t => t.start || '')), settings: {} };

  const stmts = new Map(all('s').map(([, s]) => [s.id, s]));
  const rows = all('t').map(([p, row]) => ({ stmt: p[1], t: { ...row, id: p.slice(2).join('\t'), ...(p[1] ? { stmt: p[1] } : {}) } }));
  const { shown, hidden } = rowsShown(rows, stmts, new Set(all('k').map(([p]) => p.slice(1).join('\t'))));
  S.txns = shown.sort(by(t => t.seq || 0, t => t.id));
  const own = new Map(S.txns.map(t => [t.id, t]));
  const edits = new Map(); // row id -> its edits, deleted ones too
  for (const [k, [, v]] of cells) if (k[0] === 'e' && k[1] === '\t') { const p = k.split('\t'), id = p.slice(1, -1).join('\t'); if (!edits.has(id)) edits.set(id, {}); edits.get(id)[p.at(-1)] = v === null ? null : JSON.parse(v); }
  for (const t of S.txns) for (const [f, v] of Object.entries(edits.get(t.id) || {})) if (v !== null) t[f] = v;
  // Edits made to a row that another file has replaced move to its copy, as when loading. An edit made to the copy itself comes first.
  const copies = new Map();
  if (hidden.length) for (const t of S.txns) { const k = key(t.acct, t.cents); if (!copies.has(k)) copies.set(k, []); copies.get(k).push(t); }
  const used = new Set();
  for (const old of hidden.sort(by(t => t.id))) {
    const ed = Object.entries(edits.get(old.id) || {}).filter(([, v]) => v !== null);
    if (!ed.length || own.has(old.id)) continue;
    const to = (copies.get(key(old.acct, old.cents)) || []).filter(t => !used.has(t.id) && Math.abs(dayNo(t.date) - dayNo(old.date)) <= 3)
      .sort(by(t => words(t) !== words(old), t => Math.abs(dayNo(t.date) - dayNo(old.date)), t => t.id))[0];
    if (!to) continue;
    used.add(to.id);
    for (const [f, v] of ed) if (!(f in (edits.get(to.id) || {}))) to[f] = v;
  }
  // The same CSV file loaded on two devices is one file.
  const full = new Set(S.txns.map(t => t.stmt)), csvKey = s => key(s.acct, s.from, s.to);
  const csvs = new Set([...stmts.values()].filter(s => s.csv && full.has(s.id)).map(csvKey));
  S.statements = [...stmts.values()].filter(s => !s.csv || full.has(s.id) || !csvs.has(csvKey(s))).sort(by(s => s.imported || '', s => s.id));

  for (const [p, v] of all('a')) (S.accounts[p[1]] ||= {})[p[2]] = v;
  for (const [num, a] of Object.entries(S.accounts)) if (!a.num) delete S.accounts[num]; // deleted on one device while renamed on another
  for (const x of [...S.statements, ...S.txns]) if (x.acct && !S.accounts[x.acct]) S.accounts[x.acct] = { num: x.acct, product: x.product || 'Account', bank: '', bsb: '' };

  const [labels] = all('l');
  if (labels) { S.labels = labels[1].labels; S.labelsInfo = labels[1].info ?? null; }
  if (kinds.b || kinds.n) { S.budget = { ...map('b'), set: map('n') }; delete S.budget['']; }
  if (kinds.c || kinds.f) {
    const { order = [], ...rest } = map('f'), at = new Map(order.map((id, i) => [id, i])), taxonomy = { transfer: {}, capital: {}, living: {}, income: {} };
    const cats = all('c').sort(by(([, v]) => at.get(v.c.id) ?? 1e9, ([p]) => p[1]));
    for (const [, { cls, group, c }] of cats) ((taxonomy[cls] ||= {})[group] ||= []).push(c);
    const has = new Set(cats.map(([, v]) => v.c.id));
    S.config = { ...rest, taxonomy, rules: (rest.rules || []).filter(r => has.has(r.category_id) || BUILT_IN.has(r.category_id)) }; // one rule for a deleted category would stop them all
    const inc = {};
    for (const [p] of all('i')) (inc[p[1]] ||= []).push(p.slice(2).join('\t'));
    if (kinds.u) S.config.rollups = all('u').map(x => x[1]).sort(by(r => r.at)).map(({ at: _, ...r }) => ({ ...r, includes: inc[r.id] || [] }));
  }
  const set = S.settings;
  for (const k of LOCAL) if (here.settings?.[k] !== undefined) set[k] = here.settings[k];
  for (const k of MAPS) if (here.settings?.[k]) set[k] = {};
  for (const k of [...SETS, 'usual', 'formats']) if (here.settings?.[k]) set[k] = [];
  for (const [p, v] of all('y')) {
    const id = p.slice(2).join('\t');
    if (MAPS.has(p[1])) (set[p[1]] ||= {})[id] = v; else (set[p[1]] ||= []).push(SETS.has(p[1]) ? id : v);
  }
  for (const [k, v] of Object.entries(map('z'))) if (k === 'setupDone') set.setup = { ...set.setup, done: true }; else set[k] = v;
  Object.assign(S, map('x'));
  return S;
}
const BUILT_IN = new Set(['other.uncategorised', 'income.refunds_other', 'travel.trip_other']);

/** Takes in another device's cells. True if anything here changed. */
export function join(doc, theirs) {
  let changed = false;
  for (const [k, c] of theirs) {
    if (typeof k !== 'string' || !Array.isArray(c) || !Number.isFinite(c[0]) || (c[1] !== null && typeof c[1] !== 'string')) throw new Error('A synced file is damaged.');
    const mine = doc.cells.get(k);
    if (mine && (mine[0] > c[0] || (mine[0] === c[0] && (mine[1] ?? '') >= (c[1] ?? '')))) continue;
    doc.cells.set(k, [c[0], c[1]]); changed = true;
    if (c[0] > doc.clock) doc.clock = c[0];
  }
  return changed;
}

/** Notes what has changed in the app's data since `doc.view`, at the time it changed. Gives { rows, rest }: which part has something new to send. */
export function record(doc, S, at) {
  const now = takeApart(S), sent = { rows: false, rest: false };
  let time = 0;
  const put = (k, v) => {
    if (!time) time = doc.clock = Math.max(at, doc.clock + 1);
    doc.cells.set(k, [time, v]);
    sent[isRow(k) ? 'rows' : 'rest'] = true;
  };
  let deep = false;
  for (const [k, v] of now) if (doc.view.get(k) !== v) { put(k, v); deep ||= isRow(k); }
  // A row that is gone is left to the check below, because it may only have been replaced, or its statement deleted.
  for (const k of doc.view.keys()) if (!now.has(k)) { if (k[0] === 't') deep = true; else { put(k, null); deep ||= isRow(k); } }
  // The cells must give back exactly what the app has. Never take a row away here that the user can see.
  for (let n = 0; deep && n < 5; n++) {
    const view = takeApart(putTogether(doc.cells, S)), wrong = [];
    for (const [k, v] of now) if (view.get(k) !== v) wrong.push(k[0] === 't' && !view.has(k) ? ['k' + k.slice(1), '1'] : [k, v]);
    for (const k of view.keys()) if (!now.has(k)) wrong.push([k, null]);
    if (!wrong.length) break;
    for (const [k, v] of wrong) put(k, v);
  }
  doc.view = now;
  return sent;
}

export const newDoc = () => ({ cells: new Map(), view: new Map(), clock: 0 });
/** For a device that already has data and joins others: its own changes count as older than theirs. */
export function joinWith(theirs, S) {
  const doc = newDoc(), old = newDoc();
  record(old, S, 1);
  join(doc, theirs);
  const there = kind => [...doc.cells].some(([k, [, v]]) => k.startsWith(kind + '\t') && v !== null);
  const has = { config: there('c'), budget: there('b') }, used = new Set();
  for (const [k, [, v]] of old.cells) if (v && 'eomg'.includes(k[0])) used.add(k[0] === 'e' ? (k.endsWith('\tcat') ? JSON.parse(v) : '') : JSON.parse(v).cat);
  const mine = [...old.cells].filter(([k]) => {
    // One set of categories and one budget, plus any category that this device's choices use.
    if (has.config && (k[0] === 'f' || k[0] === 'u' || k[0] === 'i')) return false;
    if (has.config && k[0] === 'c') return used.has(k.slice(2));
    return !(has.budget && (k[0] === 'b' || k[0] === 'n'));
  }).map(([k, [, v]]) => [k, [1, v]]);
  join(doc, mine);
  doc.clock = Math.max(doc.clock, 1);
  return doc;
}
