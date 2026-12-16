// CSV transaction files: read the text, recognise ING's transaction log, or apply a column layout
// you set up once for another bank. Nothing here touches the network; files are read on the device.

/** Parse CSV text (RFC 4180: quoted fields, doubled quotes, CRLF or LF). Returns an array of rows. */
export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  const sep = guessSep(text);
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); if (row.length > 1 || row[0] !== '') rows.push(row); }
  return rows.map(r => r.map(x => x.trim()));
}
function guessSep(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const n = ch => first.split(ch).length;
  return n(';') > n(',') && n(';') > n('\t') ? ';' : n('\t') > n(',') ? '\t' : ',';
}

const MONS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, '0');
const yr = y => (String(y).length === 2 ? 2000 + +y : +y);
const okDate = (y, m, d) => y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
/** A date in the given format ('dmy', 'mdy' or 'ymd') as YYYY-MM-DD, or null. "12 Dec 2026" also works. */
export function csvDate(s, fmt = 'dmy') {
  s = String(s || '').trim();
  let m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2,4})/.exec(s);
  if (m && MONS[m[2].toLowerCase()]) { const y = yr(m[3]), mo = MONS[m[2].toLowerCase()], d = +m[1]; return okDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null; }
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return okDate(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (!m) return null;
  const [a, b, y] = [+m[1], +m[2], yr(m[3])];
  const [d, mo] = fmt === 'mdy' ? [b, a] : [a, b];
  return okDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
}
/** "$1,234.50", "-12.00", "(12.00)", "12.00 CR/DR" as cents, or null when blank or not a number. */
export function csvCents(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bDR$/i.test(s) || /-$/.test(s);
  const n = s.replace(/[()$,\s+]|CR$|DR$|-/gi, '');
  if (!/^\d*\.?\d+$/.test(n)) return null;
  const c = Math.round(parseFloat(n) * 100);
  return neg ? -c : c;
}

// ---------------------------------------------------------------- ING transaction log
// ING's online banking exports a log (Date, Description, Credit, Debit, Balance), newest first,
// with everything about a transaction run together in Description, e.g.
//   PAYEE - Visa Purchase - Receipt 123456In TOWN Date 12 Dec 2026 Card 123456xxxxxx7890
// It is turned into the same shape the PDF reader produces, so your payee rules still match.
export const isIngLog = rows => rows.length > 0 && rows[0].map(x => x.toLowerCase()).join(',') === 'date,description,credit,debit,balance';

const titleWords = s => s.replace(/\S+/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());
export function ingDescribe(desc, cents) {
  const d = desc.replace(/\s+/g, ' ').trim();
  const at = d.lastIndexOf(' - Receipt ');
  let head = d, receipt = '', rest = '';
  if (at >= 0) {
    head = d.slice(0, at);
    const m = /^(\d+)\s?(.*)$/.exec(d.slice(at + 11));
    if (m) { receipt = m[1]; rest = m[2]; }
  }
  const cut = head.lastIndexOf(' - ');
  let payee = cut >= 0 ? head.slice(0, cut).trim() : '';
  let kind = cut >= 0 ? head.slice(cut + 3).trim() : head.trim();
  if (cut < 0) { payee = kind; kind = ''; }
  // Card details at the end: [Foreign Currency Amount: USD 9.99][In TOWN ]Date 12 Dec 2026[ Time 3:47PM] Card 1234xxxxxx5678
  let town = '', pdate = null, card = '', fx = null;
  const fm = /Foreign Currency Amount:\s*([A-Z]{3})?\s*([\d.,]+)/i.exec(rest);
  if (fm && fm[1] && parseFloat(fm[2].replace(/,/g, '')) > 0) fx = `Foreign currency amount ${fm[1].toUpperCase()} ${(+fm[2].replace(/,/g, '')).toFixed(2)}`;
  const cm = /(?:In\s+(.*?)\s*)?Date (\d{1,2} [A-Za-z]{3} \d{4})(?: Time \S+)?(?: Card \S*?(\d{4}))?\s*$/.exec(rest.replace(/Foreign Currency Amount:\s*([A-Z]{3})?\s*[\d.,]+/i, ''));
  if (cm) { town = (cm[1] || '').trim(); pdate = csvDate(cm[2]); card = cm[3] || ''; }
  let tail = '';
  if (/^\d{5,}$/.test(town)) { tail = ' ' + town; town = ''; } // a phone number where the town would be, as on the PDF
  if (/\\|\d{5,}|[a-f0-9]{8}/i.test(town)) town = '';
  const strip = s => s.replace(/\\\s*(withdrawal)?\s*$/i, '').replace(/\\/g, ' ').trim();
  let type = kind, lines;
  if (/^visa purchase( correction)?$/i.test(kind)) { type = 'Visa Purchase'; lines = [strip(payee) + (town ? ' ' + town : tail)]; }
  else if (/^visa refund$/i.test(kind)) { type = 'Visa/Eftpos Refund'; lines = [strip(payee) + (town ? ' ' + town : '')]; }
  else if (/withdrawal$/i.test(kind) || /^eftpos (purchase|cash out)( correction)?$/i.test(kind)) { type = 'EFTPOS Purchase'; lines = [strip(/withdrawal$/i.test(kind) ? kind : payee)]; }
  else if (/^eftpos refund$/i.test(kind)) { type = 'Visa/Eftpos Refund'; lines = [strip(payee)]; }
  else if (/^internal transfer$/i.test(kind)) {
    type = 'Internal Transfer';
    lines = [`${cents > 0 ? 'From' : 'To'} ${rest.replace(/\b0+(\d{5,})\b/g, '$1').trim() || payee}`];
  } else if (/^bpay/i.test(kind)) { type = 'BPAY Bill Payment'; lines = [titleWords((/^To (.+)$/.exec(rest)?.[1] || payee).trim())]; }
  else if (/^transfer to /i.test(kind)) {
    const to = kind.slice(12).trim();
    type = 'Pay Anyone';
    const acct = /^To ([\d ]+)$/.exec(rest)?.[1];
    lines = /^[+\d][\d+-]*$|@/.test(to) || /^\d[\d ]+$/.test(to) ? [`Transfer To ${titleWords(payee)}`] : [titleWords(payee), titleWords(to), ...(acct ? [`To ${acct}`] : [])];
  } else if (/^osko payment/i.test(kind)) {
    type = 'Osko Payment';
    const nm = payee.replace(/\.\.\.$/, '').trim();
    lines = cents > 0 ? [nm] : [`Transfer To ${titleWords(nm)}`];
  } else if (/^deposit$/i.test(kind)) { type = 'Deposit'; lines = [payee]; }
  else if (/^direct debit$/i.test(kind)) { type = 'Direct Debit'; lines = [payee]; }
  else lines = [[payee, kind].filter(Boolean).join(' ')];
  if (fx) lines.push(fx);
  return { type, receipt, lines: lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean), pdate, card };
}

// ---------------------------------------------------------------- reading rows with a layout
/**
 * A layout says which columns hold what. { header: bool, date, desc: [cols], amount | debit+credit,
 * balance, dateFmt: 'dmy'|'mdy'|'ymd', flip: bool }. Columns are 0-based indexes.
 * Returns { ok, txns (oldest first), from, to, problems, hasBalance, bad } in the PDF reader's shape.
 */
export function readRows(rows, L) {
  const body = L.header ? rows.slice(1) : rows.slice();
  const out = [], bad = [];
  for (const [i, r] of body.entries()) {
    const date = csvDate(r[L.date], L.dateFmt);
    let cents = null;
    if (L.amount != null && L.amount !== '') cents = csvCents(r[L.amount]);
    else {
      const dr = csvCents(r[L.debit]), cr = csvCents(r[L.credit]);
      if (dr != null || cr != null) cents = (cr != null ? Math.abs(cr) : 0) - (dr != null ? Math.abs(dr) : 0);
    }
    if (cents != null && L.flip) cents = -cents;
    const desc = (L.desc || []).map(c => r[c] || '').filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (!date || cents == null) { if (r.some(x => x)) bad.push(i + (L.header ? 2 : 1)); continue; }
    const balance = L.balance != null && L.balance !== '' ? csvCents(r[L.balance]) : null;
    const holder = L.holder != null && L.holder !== '' ? String(r[L.holder] || '').replace(/\D/g, '').slice(-4) : '';
    const base = { date, pdate: date, cents, balance, type: '', receipt: '', card: holder.length === 4 ? holder : '', lines: [desc || 'No description'], section: '', row: i };
    if (L.ing) { const g = ingDescribe(desc, cents); Object.assign(base, g); base.pdate = g.pdate || date; }
    out.push(base);
  }
  return finish(out, bad, L);
}

// Put the rows oldest first (files are often newest first) and check the running balance where there is one.
function finish(list, bad, L) {
  if (list.length > 1 && list[0].date > list[list.length - 1].date) list.reverse();
  else if (list.length > 1 && list[0].date === list[list.length - 1].date && list[0].balance != null && list[1].balance != null && list[0].balance + list[1].cents !== list[1].balance && list[1].balance + list[0].cents === list[0].balance) list.reverse();
  const hasBalance = list.length > 0 && list.every(t => t.balance != null);
  const problems = [];
  if (hasBalance) {
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a.balance + b.cents !== b.balance) problems.push(`Balance doesn't add up on ${b.date}: ${(a.balance / 100).toFixed(2)} + ${(b.cents / 100).toFixed(2)} ≠ ${(b.balance / 100).toFixed(2)}.`);
    }
  }
  if (!list.length) return { ok: false, error: 'No transactions found. Check which columns hold the date and amount.', bad };
  return { ok: true, txns: list, from: list[0].date, to: list[list.length - 1].date, problems, hasBalance, bad, ing: !!L.ing };
}

export const ING_LAYOUT = { name: 'ING transaction log', ing: true, header: true, date: 0, desc: [1], credit: 2, debit: 3, balance: 4, dateFmt: 'dmy' };

/** A short signature of a file's columns, used to recognise the same bank's file next time. */
// A first row of headings has words in it and no dates or amounts.
const isHeaderRow = h => h.some(x => /[a-z]{3}/i.test(x)) && !h.some(x => csvDate(x) || csvCents(x) != null);
export const signature = rows => {
  const h = rows[0] || [];
  const looksHeader = isHeaderRow(h);
  return looksHeader ? 'h:' + h.map(x => x.toLowerCase().replace(/\s+/g, ' ')).join('|') : 'n:' + h.length + ':' + h.map(x => (csvDate(x) ? 'd' : csvCents(x) != null ? 'a' : 't')).join('');
};

/** A first guess at a layout for an unknown file, from header words and what the first rows look like. */
export function guessLayout(rows) {
  const h = rows[0] || [];
  const header = isHeaderRow(h);
  const sample = rows.slice(header ? 1 : 0, header ? 21 : 20);
  const n = Math.max(...rows.slice(0, 20).map(r => r.length));
  const kind = c => {
    const v = sample.map(r => r[c] || '').filter(Boolean);
    if (!v.length) return 'empty';
    if (v.every(x => csvDate(x))) return 'date';
    if (v.every(x => csvCents(x) != null)) return 'num';
    return 'text';
  };
  const name = c => (header ? (h[c] || '').toLowerCase() : '');
  const L = { header, desc: [], dateFmt: 'dmy', flip: false };
  const cols = [...Array(n).keys()];
  const find = (re, k) => cols.find(c => re.test(name(c)) && (!k || kind(c) === k));
  L.date = find(/date/, 'date') ?? cols.find(c => kind(c) === 'date') ?? 0;
  L.balance = find(/balance/, 'num') ?? null;
  L.debit = find(/debit|withdraw|money out|paid out/, 'num') ?? null;
  L.credit = find(/credit|deposit|money in|paid in/, 'num') ?? null;
  L.amount = L.debit != null && L.credit != null ? null : find(/amount|value/, 'num') ?? cols.find(c => kind(c) === 'num' && c !== L.balance) ?? null;
  if (L.amount != null) { L.debit = L.credit = null; }
  const textCols = cols.filter(c => kind(c) === 'text' && !/category|serial|account|bsb|currency|type/.test(name(c)));
  const pref = cols.find(c => /desc|narrat|details|memo|payee|merchant|transaction/.test(name(c)) && kind(c) === 'text');
  L.desc = pref != null ? [pref] : textCols.length ? [textCols.reduce((a, c) => (avgLen(sample, c) > avgLen(sample, a) ? c : a), textCols[0])] : [];
  // A balance column without a header: the last number column whose values chain with the amounts.
  if (L.balance == null && !header && L.amount != null) {
    const nums = cols.filter(c => c !== L.amount && kind(c) === 'num');
    for (const c of nums) if (chains(sample, L.amount, c)) { L.balance = c; break; }
  }
  // Day/month or month/day: if any first number is over 12 it must be the day.
  const ds = sample.map(r => r[L.date] || '');
  if (ds.some(x => /^\d{4}/.test(x))) L.dateFmt = 'ymd';
  else if (ds.some(x => +(/^(\d{1,2})[/.-](\d{1,2})/.exec(x)?.[2]) > 12)) L.dateFmt = 'mdy';
  return L;
}
const avgLen = (rows, c) => rows.reduce((s, r) => s + (r[c] || '').length, 0) / Math.max(1, rows.length);
function chains(rows, a, b) {
  let ok = 0;
  for (let i = 1; i < rows.length; i++) {
    const x = csvCents(rows[i - 1][b]), y = csvCents(rows[i][b]), d1 = csvCents(rows[i][a]), d0 = csvCents(rows[i - 1][a]);
    if (x == null || y == null) return false;
    if (x + d1 === y || y + d0 === x) ok++;
  }
  return ok >= Math.max(1, rows.length - 3);
}
