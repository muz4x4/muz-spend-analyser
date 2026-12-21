// Saved file formats (v0.14). When a statement's layout isn't recognised, an AI chat can describe it:
// which heading marks each column, how dates and amounts are written. That description is plain data,
// checked here field by field and never run as code. A statement read with it must still pass the balance
// check before anything is loaded. Formats are stored with your (encrypted) data and used again next time.
import { toLines, toCents, reorderSameDay } from './parser.js';

const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const PDF_DATE_FORMATS = ['d/m/y', 'm/d/y', 'y-m-d', 'd mon y', 'd mon', 'mon d y', 'mon d'];
const CSV_DATE_FORMATS = ['d/m/y', 'm/d/y', 'y-m-d'];
const SIGNS = ['split', 'minus', 'crdr'];

// ---------------------------------------------------------------- checking what the AI wrote
const clean = (v, max = 60) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const bool = v => v === true || v === 'true';
const col = v => (v === null || v === undefined || v === '' ? null : Number.isInteger(+v) && +v >= 0 && +v <= 60 ? +v : NaN);

/** Pull the JSON object out of an AI reply (it may be wrapped in ``` fences or have words around it). */
export function extractJson(text) {
  const t = String(text || '');
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  const body = fence ? fence[1] : t;
  const a = body.indexOf('{'), b = body.lastIndexOf('}');
  if (a < 0 || b <= a) return { ok: false, error: 'No format found in the reply. Copy the whole answer from the AI, including the { } part.' };
  if (b - a > 20000) return { ok: false, error: 'The reply is too long to be a format description.' };
  try { return { ok: true, obj: JSON.parse(body.slice(a, b + 1)) }; } catch (e) { return { ok: false, error: `The reply isn't valid JSON (${e.message}). Ask the AI to reply with the JSON only.` }; }
}

/** Check a format description field by field. Unknown fields are dropped; anything out of range is an error. */
export function validateFormat(o, type) {
  const errors = [];
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, errors: ['The reply is not a format description.'] };
  const t = o.type || type;
  if (t !== type) errors.push(`This is a ${type.toUpperCase()} file, but the format is for "${clean(String(t))}".`);
  const f = { type, name: clean(o.name) || (type === 'pdf' ? 'Statement format' : 'CSV format'), bank: clean(o.bank, 40), card: bool(o.card), spendingPositive: bool(o.spendingPositive) };
  if (type === 'pdf') {
    const c = o.columns && typeof o.columns === 'object' ? o.columns : {};
    f.columns = {};
    for (const k of ['date', 'details', 'out', 'in', 'amount', 'balance']) { const v = clean(c[k], 40); if (v) f.columns[k] = v; }
    if (!f.columns.date) errors.push('columns.date (the heading above the dates) is missing.');
    if (!f.columns.out && !f.columns.in && !f.columns.amount) errors.push('No amount column: give columns.amount, or columns.out and columns.in.');
    f.dateFormat = PDF_DATE_FORMATS.includes(o.dateFormat) ? o.dateFormat : null;
    if (!f.dateFormat) errors.push(`dateFormat must be one of ${PDF_DATE_FORMATS.join(', ')}.`);
    f.amountSigns = SIGNS.includes(o.amountSigns) ? o.amountSigns : f.columns.amount ? 'minus' : 'split';
    f.skipLines = (Array.isArray(o.skipLines) ? o.skipLines : []).map(x => clean(x, 40)).filter(Boolean).slice(0, 15);
    for (const k of ['openingLabel', 'closingLabel', 'accountLabel', 'periodLabel', 'cardholderLabel']) f[k] = clean(o[k], 40);
  } else {
    f.header = o.header === undefined ? true : bool(o.header);
    f.date = col(o.date);
    f.description = (Array.isArray(o.description) ? o.description : [o.description]).map(col).filter(v => v !== null).slice(0, 3);
    for (const k of ['amount', 'out', 'in', 'balance', 'cardholder']) f[k] = col(o[k]);
    for (const k of ['date', 'amount', 'out', 'in', 'balance', 'cardholder']) if (Number.isNaN(f[k])) errors.push(`${k} must be a column number (0 = first column) or null.`);
    if (f.description.some(Number.isNaN)) errors.push('description must be a list of column numbers.');
    if (f.date == null) errors.push('date (the column number of the dates) is missing.');
    if (f.amount == null && f.out == null && f.in == null) errors.push('No amount column: give amount, or out and in.');
    f.dateFormat = CSV_DATE_FORMATS.includes(o.dateFormat) ? o.dateFormat : null;
    if (!f.dateFormat) errors.push(`dateFormat must be one of ${CSV_DATE_FORMATS.join(', ')}.`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, fmt: f };
}

/** A CSV format as the column layout the CSV reader uses. */
export const csvLayoutOf = f => ({ header: f.header, date: f.date, desc: f.description, amount: f.amount ?? null, debit: f.amount != null ? null : f.out, credit: f.amount != null ? null : f.in, balance: f.balance, holder: f.cardholder ?? null, dateFmt: { 'd/m/y': 'dmy', 'm/d/y': 'mdy', 'y-m-d': 'ymd' }[f.dateFormat], flip: f.spendingPositive, name: f.name });

// ---------------------------------------------------------------- reading a PDF with a saved format
const MONEY = /^\(?[-+]?\$?[-+]?\(?\d{1,3}(,?\d{3})*\.\d{2}\)?(\s?(CR|DR|Cr|Dr|cr|dr))?-?$/;
const isMoney = s => MONEY.test(s.trim());
const lc = s => s.toLowerCase().replace(/\s+/g, ' ').trim();

function parseDate(text, fmt, years) {
  const s = text.trim().replace(/,/g, '');
  let d, m, y;
  if (fmt === 'd/m/y' || fmt === 'm/d/y') {
    const r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(s); if (!r) return null;
    [d, m] = fmt === 'd/m/y' ? [+r[1], +r[2]] : [+r[2], +r[1]]; y = +r[3];
  } else if (fmt === 'y-m-d') {
    const r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(s); if (!r) return null; [y, m, d] = [+r[1], +r[2], +r[3]];
  } else if (fmt === 'mon d y' || fmt === 'mon d') { // "March 1, 2026" or "March 1" (year from the statement period)
    const r = /^([A-Za-z]{3})[A-Za-z]*\.? (\d{1,2})(?: (\d{2}|\d{4}))?\b/.exec(s); if (!r) return null;
    m = MONS.indexOf(r[1].toLowerCase()) + 1; d = +r[2]; y = r[3] ? +r[3] : null;
    if (fmt === 'mon d y' && !y) return null;
  } else {
    const r = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?(?: (\d{2}|\d{4}))?\b/.exec(s); if (!r) return null;
    d = +r[1]; m = MONS.indexOf(r[2].toLowerCase()) + 1; y = r[3] ? +r[3] : null;
    if (fmt === 'd mon y' && !y) return null;
  }
  if (y != null && y < 100) y += 2000;
  if (y == null) { // "2 Mar": the year from the statement period (December lines in a January statement are last year)
    if (!years) return null;
    y = m >= years.fromM || years.from === years.to ? years.from : years.to;
    if (years.from === years.to) y = years.from;
  }
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Find where each heading sits on a line: [left, right] of the words that spell it. */
function findColumns(line, columns) {
  const out = {};
  const items = line.items;
  for (const [k, name] of Object.entries(columns)) {
    const want = lc(name);
    for (let i = 0; i < items.length && !out[k]; i++) {
      let txt = '';
      for (let j = i; j < items.length && j < i + 6; j++) {
        txt = lc(txt + ' ' + items[j].str);
        if (txt === want || (txt.startsWith(want) && txt.length - want.length <= 2)) { out[k] = { l: items[i].x, r: items[j].x + (items[j].w || 0) }; break; }
        if (!want.startsWith(txt)) break;
      }
    }
  }
  return out;
}

/** Words stacked in the same column across nearby lines, joined top to bottom, as one line. */
function stackLine(lines) {
  const items = lines.flatMap(l => l.items.map(it => ({ ...it, y: l.y }))).sort((a, b) => a.x - b.x);
  const groups = [];
  for (const it of items) {
    const g = groups.find(g => it.x < g.r + 2 && it.x + (it.w || 0) > g.l - 2 && !g.items.some(x => x.y === it.y));
    if (g) { g.items.push(it); g.l = Math.min(g.l, it.x); g.r = Math.max(g.r, it.x + (it.w || 0)); }
    else groups.push({ l: it.x, r: it.x + (it.w || 0), items: [it] });
  }
  return { items: groups.map(g => ({ str: g.items.sort((a, b) => b.y - a.y).map(x => x.str.trim()).join(' '), x: g.l, w: g.r - g.l })) };
}

/** A money word belongs to the column whose heading lines up with it best (left, right or centre). */
function nearestCol(it, cols, keys) {
  const l = it.x, r = it.x + (it.w || 0), c = (l + r) / 2;
  let best = null, bd = Infinity;
  for (const k of keys) {
    const h = cols[k]; if (!h) continue;
    const d = Math.min(Math.abs(r - h.r), Math.abs(l - h.l), Math.abs(c - (h.l + h.r) / 2));
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

const cents = s => toCents(s.replace(/\s?(CR|DR)$/i, ''));
const isCR = s => /CR$/i.test(s.trim());
const isDR = s => /DR$/i.test(s.trim()) || /^\(.*\)$/.test(s.trim());

function labelMoney(lines, label) {
  if (!label) return null;
  const want = lc(label);
  for (const l of lines) {
    const t = lc(l.text);
    const at = t.indexOf(want);
    if (at < 0) continue;
    const after = l.items.filter(it => isMoney(it.str));
    // the amount after the label on the same line
    const hit = after.find(it => lc(l.items.slice(0, l.items.indexOf(it)).map(x => x.str).join(' ')).includes(want)) || after[0];
    if (hit) return hit.str.trim();
    const m = /\$?-?[\d,]+\.\d{2}(\s?(CR|DR))?/i.exec(l.text.slice(at + want.length));
    if (m) return m[0];
  }
  return null;
}

/** Read a statement with a saved format. Returns what parseStatement returns, balance check included. */
/** The last four digits of the first card or account number in a piece of text ("4111 22xx xxxx 9876" → "9876"). */
const last4 = s => { const d = ((/[\dXx*•][\dXx*• -]{3,}\d/.exec(s) || [''])[0]).replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : ''; };

export function parseWithFormat(pages, fmt) {
  const pageLines = pages.map(p => toLines(p.items));
  const first = pageLines.flat();
  const allText = first.map(l => l.text).join('\n');
  // Statement period: two dates on the period line (or any line near the top).
  const any4 = /\b(19|20)\d{2}\b/g;
  let from = null, to = null;
  if (fmt.periodLabel) {
    const pl = first.find(l => lc(l.text).includes(lc(fmt.periodLabel)));
    if (pl) {
      const rest = pl.text.slice(lc(pl.text).indexOf(lc(fmt.periodLabel)) + fmt.periodLabel.length);
      const ds = [];
      const re = /(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2} [A-Za-z]{3}[a-z]* \d{4}|[A-Za-z]{3}[a-z]* \d{1,2},? \d{4})/g;
      let m; while ((m = re.exec(rest))) ds.push(m[1]);
      const tryFmt = s => parseDate(s, fmt.dateFormat.includes('mon') ? (/^\d/.test(s) ? 'd mon y' : 'mon d y') : fmt.dateFormat) || parseDate(s, 'd/m/y') || parseDate(s, 'y-m-d') || parseDate(s, 'd mon y') || parseDate(s, 'mon d y');
      if (ds.length >= 2) { from = tryFmt(ds[0]); to = tryFmt(ds[1]); }
    }
  }
  const yrs = (allText.match(any4) || []).map(Number);
  const years = from && to ? { from: +from.slice(0, 4), to: +to.slice(0, 4), fromM: +from.slice(5, 7) } : yrs.length ? { from: Math.min(...yrs), to: Math.max(...yrs), fromM: 1 } : null;

  const skip = fmt.skipLines.map(lc).concat([fmt.openingLabel, fmt.closingLabel].filter(Boolean).map(lc));
  const moneyKeys = ['out', 'in', 'amount', 'balance'].filter(k => fmt.columns[k]);
  const txns = [];
  let lastCols = null, headerFound = false, holder = '';
  for (const [pi, lines] of pageLines.entries()) {
    let cols = null, hy = null;
    for (const l of lines) {
      const c = findColumns(l, fmt.columns);
      if (!(c.date && moneyKeys.some(k => c[k]))) continue;
      // Headings can wrap onto two lines ("Running" above "total"): read the words stacked around this line too.
      const near = lines.filter(x => Math.abs(x.y - l.y) <= 14);
      const all = findColumns(stackLine(near), fmt.columns);
      cols = { ...all, ...c }; hy = Math.min(...near.map(x => x.y)); break;
    }
    if (cols) { lastCols = cols; headerFound = true; }
    else if (lastCols) { cols = lastCols; hy = Infinity; } else continue;
    const ev = []; // rows and loose text lines on this page, top to bottom
    for (const l of lines) {
      const t = lc(l.text);
      // A shared card: each cardholder's transactions sit under a line with their card number.
      if (fmt.cardholderLabel && t.includes(lc(fmt.cardholderLabel))) {
        const d = last4(l.text.slice(t.indexOf(lc(fmt.cardholderLabel)) + fmt.cardholderLabel.length));
        if (d) { holder = d; if (l.y < hy - 1) ev.push({ stop: true, y: l.y }); continue; }
      }
      if (l.y >= hy - 1) continue;
      // Skip lines (opening and closing balance, totals), also when they start with a date: "01 Mar 2026 OPENING BALANCE".
      const words = cols.details ? lc(l.items.filter(it => it.x >= cols.details.l - 4 && !isMoney(it.str)).map(it => it.str).join(' ')) : '';
      if (skip.some(s => t.startsWith(s) || (words && words.startsWith(s)))) { ev.push({ stop: true, y: l.y }); continue; }
      // A date at the start of the line, left of the details column.
      const lead = l.items.filter(it => !cols.details || it.x < cols.details.l - 2).slice(0, 4).map(it => it.str.trim()).join(' ');
      const date = parseDate(lead, fmt.dateFormat, years) || parseDate(l.items.slice(0, 3).map(it => it.str.trim()).join(' '), fmt.dateFormat, years);
      const money = l.items.filter(it => isMoney(it.str));
      // "123.45" and "CR" can be separate words
      for (const it of money) { const nx = l.items[l.items.indexOf(it) + 1]; if (nx && /^(CR|DR)$/i.test(nx.str.trim())) it.str = `${it.str.trim()} ${nx.str.trim()}`; }
      const text = l.items.filter(it => !isMoney(it.str) && !/^(CR|DR)$/i.test(it.str.trim()) && (!cols.details || it.x >= cols.details.l - 4 || !date)).map(it => it.str.trim()).filter(Boolean).join(' ');
      if (date && money.length) {
        const row = { page: pi + 1, date, out: null, in: null, amount: null, balance: null, lines: [], holder };
        for (const it of money) { const k = nearestCol(it, cols, moneyKeys.filter(x => cols[x])); if (k && row[k] == null) row[k] = it.str.trim(); }
        const desc = text.replace(lead, '').trim() || text;
        row.desc = desc;
        txns.push(row); ev.push({ row, y: l.y }); continue;
      }
      if (!money.length && !date && text) ev.push({ text, y: l.y }); else ev.push({ stop: true, y: l.y });
    }
    // A wrapped description belongs to the nearest transaction line, above or below it, with nothing in between.
    for (const [i, e] of ev.entries()) {
      if (!e.text) continue;
      let best = null, bd = 16;
      for (const dir of [-1, 1]) {
        for (let j = i + dir; j >= 0 && j < ev.length; j += dir) {
          if (ev[j].stop) break;
          if (ev[j].row) { const d = Math.abs(ev[j].y - e.y); if (d < bd || (d === bd && dir < 0)) { bd = d; best = { r: ev[j].row, above: dir > 0 }; } break; }
        }
      }
      if (best) (best.above ? (best.r.pre ||= []) : (best.r.post ||= [])).push(e.text);
    }
    for (const { row } of ev.filter(e => e.row)) row.lines = [...(row.pre || []), row.desc, ...(row.post || [])].filter(Boolean).map(x => x.trim());
  }
  if (!headerFound) return { ok: false, error: `The heading "${fmt.columns.date}" with an amount heading wasn't found on any page, so this format doesn't fit this file.` };
  if (!txns.length) return { ok: false, error: 'The headings were found but no transaction lines under them.' };

  // Signed amounts. Spending is negative, like on a bank account.
  const card = fmt.card || fmt.spendingPositive;
  for (const t of txns) {
    let c = null;
    if (fmt.amountSigns === 'split' || (!t.amount && (t.out || t.in))) {
      if (t.out) c = -Math.abs(cents(t.out)); else if (t.in) c = Math.abs(cents(t.in));
      if (fmt.spendingPositive && !fmt.columns.out) c = -c;
    } else if (t.amount) {
      const v = cents(t.amount);
      if (fmt.amountSigns === 'crdr') c = isCR(t.amount) ? Math.abs(v) : isDR(t.amount) ? -Math.abs(v) : card ? -Math.abs(v) : v;
      else c = isCR(t.amount) ? Math.abs(v) : fmt.spendingPositive ? -v : v;
    }
    t.cents = c;
    if (t.balance) { const b = cents(t.balance); t.bal = card ? (isCR(t.balance) ? Math.abs(b) : -Math.abs(b)) : isDR(t.balance) ? -Math.abs(b) : isCR(t.balance) ? Math.abs(b) : b; }
    else t.bal = null;
  }
  const ocl = labelMoney(first, fmt.openingLabel), ccl = labelMoney(first, fmt.closingLabel);
  const signBal = s => { if (!s) return null; const b = cents(s); return card ? (isCR(s) ? Math.abs(b) : -Math.abs(b)) : isDR(s) ? -Math.abs(b) : b; };
  const opening = signBal(ocl), closing = signBal(ccl);

  // Balance check: every printed balance must equal the running total; the last must equal the closing balance.
  const problems = [];
  const bad = txns.filter(t => t.cents == null);
  for (const t of bad) problems.push(`A line on ${t.date} (page ${t.page}) has no amount that could be read.`);
  let list = txns;
  const withBal = txns.filter(t => t.bal != null).length;
  if (withBal === txns.length) { for (const t of list) t.balance = t.bal; list = reorderSameDay(list, opening); }
  let run = opening != null ? opening : list[0].bal != null && list[0].cents != null ? list[0].bal - list[0].cents : null;
  if (run == null) problems.push(card ? 'No opening balance was found, so the card statement can\'t be checked. The format needs openingLabel and closingLabel.' : 'No balances were found to check against.');
  else {
    for (const t of list) {
      if (t.cents == null) continue;
      run += t.cents;
      if (t.bal != null) {
        if (t.bal !== run) problems.push(`Balance mismatch on ${t.date} (page ${t.page}): expected ${(run / 100).toFixed(2)}, the statement shows ${(t.bal / 100).toFixed(2)}.`);
        run = t.bal;
      }
      t.balance = run;
    }
    if (closing != null && run !== closing) problems.push(`The transactions add up to ${(run / 100).toFixed(2)}, but the closing balance is ${(closing / 100).toFixed(2)}.`);
    if (closing == null && !withBal) problems.push(card ? 'No closing balance was found, so the card statement can\'t be checked. The format needs closingLabel.' : 'No closing balance or running balance was found, so nothing can be checked.');
  }
  // Account number: the digits after the label (a card shows only its last four).
  let acct = null;
  if (fmt.accountLabel) {
    const al = first.find(l => lc(l.text).includes(lc(fmt.accountLabel)));
    if (al) {
      const rest = al.text.slice(lc(al.text).indexOf(lc(fmt.accountLabel)) + fmt.accountLabel.length);
      const digits = (/[\dXx*•][\dXx*• -]{3,}\d/.exec(rest) || [''])[0].replace(/\D/g, '');
      if (card && digits.length >= 4) acct = `card-${digits.slice(-4)}`;
      else if (digits.length >= 4) acct = digits;
    }
  }
  const dates = list.map(t => t.date).sort();
  const header = { bank: fmt.bank || null, product: fmt.name, accountNumber: acct, from: from || dates[0], to: to || dates[dates.length - 1], opening, closing, bsb: null, interim: false, card: !!fmt.card };
  return {
    ok: problems.length === 0,
    error: problems.length ? `The balance check failed, so nothing was loaded.\n${problems.slice(0, 3).join('\n')}${problems.length > 3 ? `\n…and ${problems.length - 3} more.` : ''}` : null,
    problems,
    header,
    sections: [''],
    txns: list.map(t => ({ date: t.date, pdate: t.date, cents: t.cents, balance: t.balance, type: '', receipt: '', card: t.holder || '', lines: t.lines.length ? t.lines : ['No description'], section: '' })),
  };
}

// ---------------------------------------------------------------- a masked sample for the AI
// Only the layout is shared: words that aren't everyday banking words become xxxx, account and other
// long numbers become ####, and amounts are replaced with made-up ones of the same shape.
const SAFE = new Set(`date dates details detail description descriptions transaction transactions particulars narrative narration reference ref memo payee merchant
money in out debit debits credit credits withdrawal withdrawals deposit deposits paid amount amounts value balance balances running total totals subtotal
opening closing open close brought carried forward previous new statement statements period from to of for the and on at by with page pages account accounts number no
bsb card cards holder available limit minimum payment payments due interest rate rates fee fees charge charges charged purchase purchases cash advance advances
refund refunds adjustment adjustments transfer transfers direct debit eftpos visa mastercard bpay atm osko pay anyone salary wages receipt posted posting effective
processed type summary your customer branch bank everyday savings transaction cheque cr dr aud nzd usd gbp eur international foreign currency conversion
jan feb mar apr may jun jul aug sep oct nov dec january february march april june july august september october november december
mon tue wed thu fri sat sun thank you received`.split(/\s+/));

// Random digits, so a real amount can't be worked out from its masked one. The first digit is never 0, to keep the shape.
function randomDigit(min) {
  const n = 10 - min, limit = 256 - (256 % n), b = new Uint8Array(1);
  do crypto.getRandomValues(b); while (b[0] >= limit); // reject values that would make some digits likelier
  return min + (b[0] % n);
}
function scramble(s) { let first = true; return s.replace(/\d/g, () => { const d = randomDigit(first ? 1 : 0); first = false; return d; }); }
function maskWord(w) {
  if (!w) return w;
  if (/^\(?[-+]?\$?[-+]?\(?\d{1,3}(,?\d{3})*\.\d{2}\)?(CR|DR)?-?$/i.test(w) || /^[-+]?\$?\d+\.\d{2}$/.test(w)) return scramble(w);                  // money: same shape, made-up digits
  if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$|^\d{4}-\d{2}-\d{2}$/.test(w)) return w;                              // dates stay (the format matters)
  if (/^\d{1,2}$/.test(w)) return w;                                                                         // day numbers ("2 Mar")
  if (/^(19|20)\d{2}$/.test(w)) return w;                                                                    // years
  if (/\d/.test(w)) return w.replace(/\d/g, '#').replace(/[A-Za-z]/g, 'x');                                  // account, card, receipt and phone numbers
  if (/@|https?:|www\./i.test(w)) return 'xxxx';
  const core = w.replace(/[^A-Za-z']/g, '');
  if (SAFE.has(core.toLowerCase())) return w;
  return w.replace(/[A-Za-z]/g, ch => (ch === ch.toUpperCase() ? 'X' : 'x'));
}
export const maskText = s => s.split(/(\s+)/).map(p => (/\s/.test(p) ? p : maskWord(p))).join('');

/** The PDF's text laid out roughly as it appears, masked, first pages only. */
export function maskedPdfSample(pages, maxLines = 70) {
  const out = [];
  for (const [pi, p] of pages.slice(0, 2).entries()) {
    out.push(`--- page ${pi + 1} ---`);
    for (const l of toLines(p.items).slice(0, maxLines)) {
      let row = '';
      for (const it of l.items) {
        const at = Math.round(it.x / 4.5);
        if (row.length < at) row += ' '.repeat(at - row.length); else if (row) row += ' ';
        row += maskText(it.str.trim());
      }
      out.push(row.replace(/\s+$/, ''));
    }
  }
  return out.join('\n');
}

/** The first rows of a CSV, masked (the heading row is kept: it's column names). */
export function maskedCsvSample(rows, n = 12) {
  const head = rows[0] || [];
  const isHead = head.some(x => /[a-z]{3}/i.test(x)) && !head.some(x => /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d+\.\d{2}/.test(x));
  return rows.slice(0, n).map((r, i) => r.map((c, j) => `${j}: ${i === 0 && isHead ? clean(c, 40) : maskText(String(c || '').trim())}`).join(' | ')).join('\n');
}

// ---------------------------------------------------------------- the request to paste into an AI
const PDF_SCHEMA = `{
  "type": "pdf",
  "name": "short name, e.g. Example Bank everyday statement",
  "bank": "bank name if you can tell, else empty",
  "card": false,                      // true for a credit card statement
  "columns": {                        // the exact heading text above each column, as printed
    "date": "Date",
    "details": "Description",
    "out": "Debit",                   // money out column heading, or null
    "in": "Credit",                   // money in column heading, or null
    "amount": null,                   // a single signed amount column heading, or null
    "balance": "Balance"              // running balance column heading, or null
  },
  "dateFormat": "d/m/y",              // one of: d/m/y, m/d/y, y-m-d, d mon y, d mon, mon d y, mon d
  "amountSigns": "split",             // split (separate out/in columns), minus (one column, minus = money out), crdr (one column with CR/DR)
  "spendingPositive": false,          // true if spending is printed as a positive number (usual on credit cards)
  "skipLines": ["Opening balance", "Closing balance", "Total"],   // start of lines inside the table that are not transactions
  "openingLabel": "Opening balance",  // text just before the opening balance, or ""
  "closingLabel": "Closing balance",  // text just before the closing balance, or ""
  "accountLabel": "Account number",   // text just before the account or card number, or ""
  "periodLabel": "Statement period",  // text just before the statement's from and to dates, or ""
  "cardholderLabel": ""               // shared card with a section per cardholder: text just before each section's card number, else ""
}`;
const CSV_SCHEMA = `{
  "type": "csv",
  "name": "short name, e.g. Example Bank CSV",
  "bank": "bank name if you can tell, else empty",
  "card": false,              // true for a credit card account
  "header": true,             // is the first row column headings?
  "date": 0,                  // column number of the date (the first column is 0)
  "dateFormat": "d/m/y",      // one of: d/m/y, m/d/y, y-m-d
  "description": [2],         // column number(s) of the description
  "amount": 1,                // column number of a single signed amount, or null
  "out": null,                // column number of money out, or null
  "in": null,                 // column number of money in, or null
  "balance": 3,               // column number of the running balance, or null
  "cardholder": null,         // shared card: column number of the card number for each line, or null
  "spendingPositive": false   // true if spending is a positive number in the amount column
}`;

export function aiRequest(type, sample, retry) {
  const pdf = type === 'pdf';
  return `I use a private budgeting app that reads bank statements on my phone. It doesn't recognise the layout of this ${pdf ? 'PDF statement' : 'CSV file'}. Please describe the layout so the app can read it.

Below is a sample of the file. Personal details are masked: names and payees are xxxx, account numbers are ####, and the amounts are made up (only their shape is real). ${pdf ? 'Words are placed roughly where they sit across the page, so columns line up.' : 'Each cell is shown as column number: value.'}

Reply with ONLY a JSON object in exactly this shape (the // comments explain each field; leave them out of your reply):

${pdf ? PDF_SCHEMA : CSV_SCHEMA}

Rules:
- Use the heading text exactly as printed in the sample${pdf ? '' : ' (column numbers start at 0)'}.
- Don't guess fields you can't see: use null or "".
- No explanation, no code: just the JSON.
${retry ? `\nMy app tried your previous answer and its check failed:\n${retry}\nPlease correct the JSON.\n` : ''}
SAMPLE:
${sample}`;
}

/** The heading line a PDF format matches on, for showing in Settings. */
export const formatSummary = f => f.type === 'pdf'
  ? [f.columns.date, f.columns.details, f.columns.out, f.columns.in, f.columns.amount, f.columns.balance].filter(Boolean).join(' · ')
  : `columns: date ${f.date}${f.amount != null ? `, amount ${f.amount}` : `, out ${f.out ?? '–'}, in ${f.in ?? '–'}`}${f.balance != null ? `, balance ${f.balance}` : ''}`;
