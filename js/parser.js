// Statement parser. Pure functions: input is text items with positions,
// output is a statement object with balance-checked transactions.
// Works on ING statements and on similar column layouts from other banks.

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;
const MONEY_RE = /^\$?-?\$?\(?[\d,]+\.\d{2}\)?(\s?(CR|DR|Cr|Dr))?$/;

export function toISO(d) {
  const m = DATE_RE.exec(d.trim());
  if (!m) return null;
  let y = +m[3];
  if (y < 100) y += 2000;
  return `${y}-${String(+m[2]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
}

// "$-1,234.56" / "-1,234.56" / "(12.00)" / "12.00 DR" -> integer cents
export function toCents(s) {
  let t = s.trim();
  let neg = /^\$?-|^\(|-\$|DR$/i.test(t);
  t = t.replace(/[^\d.]/g, '');
  if (!t) return null;
  const c = Math.round(parseFloat(t) * 100);
  return neg ? -c : c;
}

// Group text items into lines (same y within tolerance), each line sorted by x.
export function toLines(items) {
  const sorted = items.filter(i => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) < 2.5) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.map(i => i.str.trim()).join(' ');
  }
  return lines;
}

// Find the transaction table header on a page and return column x positions.
function findHeader(lines) {
  for (const l of lines) {
    const find = re => l.items.find(i => re.test(i.str.trim()));
    const date = find(/^date$/i);
    const bal = find(/^balance/i);
    if (!date || !bal) continue;
    const details = find(/^(details|description|transaction|particulars|narrative)/i);
    const out = find(/^(money out|debit|withdrawal|paid out|out)/i);
    const inn = find(/^(money in|credit|deposit|paid in|in)/i);
    const amount = find(/^amount/i);
    if (!out && !inn && !amount) continue;
    return {
      y: l.y,
      date: date.x,
      details: details ? details.x : date.x + 50,
      out: out ? out.x : null,
      in: inn ? inn.x : null,
      amount: amount ? amount.x : null,
      balance: bal.x,
    };
  }
  return null;
}

function nearestColumn(x, w, h) {
  // Compare by both left and right edges, since some banks right-align amounts.
  const cols = ['out', 'in', 'amount', 'balance'].filter(k => h[k] != null);
  let best = null, bd = 1e9;
  for (const k of cols) {
    const d = Math.min(Math.abs(h[k] - x), Math.abs(h[k] - (x + w)));
    if (d < bd) { bd = d; best = k; }
  }
  return bd < 60 ? best : null;
}

// Header details (account, period, balances) from page 1 text.
function readHeader(lines) {
  const out = { bank: null, product: null, accountNumber: null, from: null, to: null, opening: null, closing: null, bsb: null };
  const all = lines.map(l => l.text).join('\n');
  if (/\bING\b/.test(all) || /Orange Everyday|Savings Maximiser/i.test(all)) out.bank = 'ING';
  for (const l of lines) {
    for (const it of l.items) {
      const s = it.str.trim();
      let m = /^(.+?) (?:number|no\.?|account number):\s*([\d ]{5,})$/i.exec(s);
      if (m && !/^(client|bsb|statement|customer|member)/i.test(m[1]) && !out.accountNumber) {
        out.product = m[1].trim();
        out.accountNumber = m[2].replace(/\s/g, '');
      }
      m = /^BSB(?: number)?:\s*([\d -]{6,7})$/i.exec(s);
      if (m) out.bsb = m[1].replace(/\D/g, '');
    }
    const pm = /(\d{1,2}\/\d{1,2}\/\d{4})\s*(?:to|-|–)\s*(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(l.text);
    if (pm && !out.from) { out.from = toISO(pm[1]); out.to = toISO(pm[2]); }
  }
  // Opening / closing balance: label with a money value on the same line or just below.
  const labelValue = re => {
    for (let i = 0; i < lines.length; i++) {
      const lab = lines[i].items.find(it => re.test(it.str.trim()));
      if (!lab) continue;
      const same = lines[i].items.find(it => it !== lab && it.x > lab.x && MONEY_RE.test(it.str.trim()));
      if (same) return toCents(same.str);
      const inline = new RegExp(re.source.replace('$', '') + '\\s*(\\$?-?\\$?[\\d,]+\\.\\d{2})', 'i').exec(lab.str);
      if (inline) return toCents(inline[1]);
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        const below = lines[j].items.find(it => Math.abs(it.x - lab.x) < 6 && MONEY_RE.test(it.str.trim()));
        if (below) return toCents(below.str);
      }
    }
    return null;
  };
  out.opening = labelValue(/^opening balance$/i);
  out.closing = labelValue(/^closing balance$/i);
  if (!out.product) {
    const t = lines.find(l => /statement$/i.test(l.text));
    if (t) out.product = t.text.replace(/statement$/i, '').trim() || null;
  }
  return out;
}

/**
 * pages: [{ items: [{str, x, y, w}] }]  (y grows upward, as in PDF space)
 * returns { ok, error, header, sections:[{name}], txns:[...] }
 */
// Banks sometimes print same-day rows in a different order from the one they were
// processed in. If the balances only chain in another order, use that order.
export function reorderSameDay(list, start) {
  const out = [];
  let prev = start, i = 0;
  while (i < list.length) {
    let j = i;
    while (j < list.length && list[j].date === list[i].date) j++;
    const run = list.slice(i, j);
    if (prev != null && run.length > 1 && run.every(t => t.cents != null && t.balance != null)) {
      const left = [...run], ordered = [];
      let cur = prev;
      while (left.length) {
        const k = left.findIndex(t => cur + t.cents === t.balance);
        if (k < 0) break;
        cur = left[k].balance;
        ordered.push(left.splice(k, 1)[0]);
      }
      out.push(...(left.length ? run : ordered));
    } else out.push(...run);
    prev = out[out.length - 1].balance ?? null;
    i = j;
  }
  return out;
}

export function parseStatement(pages) {
  if (!pages.length) return { ok: false, error: 'The PDF has no pages.' };
  const firstLines = toLines(pages[0].items);
  if (firstLines.length < 3) {
    return { ok: false, error: 'No text found in this PDF. It may be a scanned image, which is not supported. Download the statement from internet banking instead.' };
  }
  if (firstLines.some(l => /^interim statement$/i.test(l.text))) return parseInterim(pages, firstLines);
  const header = readHeader(firstLines);
  const txns = [];
  let section = '';
  let lastHeader = null;

  for (let p = 0; p < pages.length; p++) {
    const lines = toLines(pages[p].items);
    const h = findHeader(lines) || null;
    if (h) lastHeader = h;
    const col = h || null;
    if (!col) continue; // pages without a transaction table
    let cur = null;
    let lastY = null;
    for (const l of lines) {
      const sec = /^account name:\s*(.+)$/i.exec(l.text);
      if (sec) { section = sec[1].trim(); cur = null; continue; }
      if (l.y >= col.y - 1) continue; // above or on header
      const first = l.items[0];
      const isDate = DATE_RE.test(first.str.trim()) && Math.abs(first.x - col.date) < 15;
      if (isDate) {
        cur = { page: p + 1, section, date: toISO(first.str), lines: [], out: null, in: null, amount: null, balance: null };
        txns.push(cur);
        lastY = l.y;
        for (const it of l.items.slice(1)) {
          const s = it.str.trim();
          if (MONEY_RE.test(s) && it.x > col.details + 60) {
            const c = nearestColumn(it.x, it.w, col);
            if (c) cur[c] = toCents(s);
          } else if (it.x >= col.details - 10 && it.x < col.balance + 60) {
            cur.lines.push(s);
          }
        }
        continue;
      }
      // Continuation line: details text just below the previous line.
      if (cur && lastY != null && lastY - l.y < 15 && first.x >= col.details - 10 && first.x < (col.out ?? col.amount ?? col.balance) - 5) {
        const s = l.items.filter(it => it.x < (col.out ?? col.amount ?? col.balance) - 5).map(it => it.str.trim()).join(' ');
        if (s) cur.lines.push(s);
        lastY = l.y;
        continue;
      }
      if (cur && lastY != null && lastY - l.y >= 15) cur = null;
    }
  }
  if (!lastHeader) {
    return { ok: false, error: 'Could not find a transaction table (looked for Date / Details / Money out / Money in / Balance columns). This statement layout is not supported yet.' };
  }
  if (!txns.length) return { ok: false, error: 'No transactions found in this statement.' };

  // Signed amounts.
  for (const t of txns) {
    if (t.amount != null) t.cents = t.amount;
    else if (t.out != null) t.cents = -Math.abs(t.out);
    else if (t.in != null) t.cents = Math.abs(t.in);
    else t.cents = null;
  }

  // Balance check per section: previous balance + amount = this balance.
  const problems = [];
  const bySection = {};
  for (const t of txns) (bySection[t.section] ||= []).push(t);
  const sections = Object.keys(bySection);
  for (const s of sections) {
    let prev = null;
    if (sections.length === 1 && header.opening != null) prev = header.opening;
    const list = bySection[s] = reorderSameDay(bySection[s], prev);
    for (const t of list) {
      if (t.cents == null || t.balance == null) {
        problems.push(`Row on ${t.date} (page ${t.page}) is missing an amount or balance.`);
        prev = t.balance;
        continue;
      }
      if (prev != null && prev + t.cents !== t.balance) {
        problems.push(`Balance mismatch on ${t.date} (page ${t.page}): ${(prev / 100).toFixed(2)} + ${(t.cents / 100).toFixed(2)} ≠ ${(t.balance / 100).toFixed(2)}.`);
      }
      prev = t.balance;
    }
    if (sections.length === 1 && header.closing != null && prev !== header.closing) {
      problems.push(`Final balance ${(prev / 100).toFixed(2)} does not match the closing balance ${(header.closing / 100).toFixed(2)}.`);
    }
  }

  if (sections.length === 1) txns.splice(0, txns.length, ...bySection[sections[0]]);

  // Split the first details line into type + receipt (ING style) and keep the rest.
  for (const t of txns) {
    const m = /^(.+?) - Receipt (\d+)$/i.exec(t.lines[0] || '');
    if (m) { t.type = m[1].trim(); t.receipt = m[2]; t.lines = t.lines.slice(1); }
    else { t.type = ''; t.receipt = ''; }
    const dm = t.lines.length && /^Date (\d{1,2}\/\d{1,2}\/\d{2,4})(?: Card (\d+))?$/i.exec(t.lines[t.lines.length - 1]);
    if (dm) { t.pdate = toISO(dm[1]); t.card = dm[2] || ''; t.lines = t.lines.slice(0, -1); }
    else t.pdate = t.date;
  }

  if (!header.from) {
    header.from = txns[0].date;
    header.to = txns[txns.length - 1].date;
  }
  return {
    ok: problems.length === 0,
    error: problems.length ? `The balance check failed, so this statement was not imported (to avoid wrong figures).\n${problems.slice(0, 3).join('\n')}${problems.length > 3 ? `\n…and ${problems.length - 3} more.` : ''}` : null,
    header,
    sections,
    txns: txns.map(t => ({
      date: t.date, pdate: t.pdate, cents: t.cents, balance: t.balance,
      type: t.type, receipt: t.receipt, card: t.card || '', lines: t.lines, section: t.section,
    })),
  };
}

// ---------------------------------------------------------------- ING interim statements
// One line per transaction: "01 Oct 2026  MERCHANT  [deposit]  [-withdrawal]  balance".
// Withdrawals carry a minus sign, so the amount sign does not depend on column positions.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const LONG_DATE_RE = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/;
export function longDateISO(s) {
  const m = LONG_DATE_RE.exec(s.trim());
  if (!m || !MONTHS[m[2].toLowerCase()]) return null;
  return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
}
const AMT_RE = /^-?\$-?[\d,]+\.\d{2}$/;

function parseInterim(pages, firstLines) {
  const header = { bank: 'ING', product: null, accountNumber: null, from: null, to: null, opening: null, closing: null, bsb: null, interim: true };
  for (const l of firstLines) {
    let m;
    if ((m = /ACC:\s*(\d+)/i.exec(l.text))) header.accountNumber = m[1];
    if ((m = /BSB:\s*(\d+)/i.exec(l.text))) header.bsb = m[1];
    if ((m = /^Account Type (.+)$/i.exec(l.text))) header.product = m[1].trim();
    if ((m = /Statement Start Date (\d{1,2} [A-Za-z]{3} \d{4})/i.exec(l.text))) header.from = longDateISO(m[1]);
    if ((m = /Statement End Date (\d{1,2} [A-Za-z]{3} \d{4})/i.exec(l.text))) header.to = longDateISO(m[1]);
  }
  const txns = [];
  let cur = null;
  for (let p = 0; p < pages.length; p++) {
    for (const l of toLines(pages[p].items)) {
      const amounts = l.items.filter(it => AMT_RE.test(it.str.trim()));
      if (/^Brought Forward/i.test(l.text) && amounts.length) { header.opening = toCents(amounts[amounts.length - 1].str); cur = null; continue; }
      if (/^Closing Balance/i.test(l.text) && amounts.length) { header.closing = toCents(amounts[amounts.length - 1].str); cur = null; continue; }
      const first = l.items[0];
      const date = longDateISO(first.str);
      if (date && amounts.length >= 2) {
        const bal = amounts[amounts.length - 1], amt = amounts[amounts.length - 2];
        const desc = l.items.filter(it => it !== first && !amounts.includes(it)).map(it => it.str.trim()).join(' ').trim();
        cur = { page: p + 1, date, cents: toCents(amt.str), balance: toCents(bal.str), lines: desc ? [desc] : [], descX: l.items[1]?.x ?? 0, y: l.y };
        txns.push(cur);
        continue;
      }
      // A wrapped description continues on the next line, aligned with the description column.
      if (cur && !amounts.length && Math.abs(first.x - cur.descX) < 4 && cur.y - l.y < 14) {
        cur.lines.push(l.text); cur.y = l.y; continue;
      }
      cur = null;
    }
  }
  if (!txns.length) return { ok: false, error: 'No transactions found in this interim statement.' };
  const problems = [];
  let prev = header.opening;
  txns.splice(0, txns.length, ...reorderSameDay(txns, header.opening));
  for (const t of txns) {
    if (prev != null && prev + t.cents !== t.balance) problems.push(`Balance mismatch on ${t.date} (page ${t.page}): ${(prev / 100).toFixed(2)} + ${(t.cents / 100).toFixed(2)} ≠ ${(t.balance / 100).toFixed(2)}.`);
    prev = t.balance;
  }
  if (header.closing != null && prev !== header.closing) problems.push(`Final balance ${(prev / 100).toFixed(2)} does not match the closing balance ${(header.closing / 100).toFixed(2)}.`);
  if (!header.accountNumber) problems.push('The account number was not found.');
  header.from ||= txns[0].date;
  header.to ||= txns[txns.length - 1].date;
  return {
    ok: problems.length === 0,
    error: problems.length ? `The balance check failed, so this statement was not imported (to avoid wrong figures).\n${problems.slice(0, 3).join('\n')}` : null,
    header,
    sections: [''],
    txns: txns.map(t => ({ date: t.date, pdate: t.date, cents: t.cents, balance: t.balance, type: '', receipt: '', card: '', lines: t.lines, section: '' })),
  };
}
