// File checks (v0.13): before a file is loaded, decide what it is, so the app can say clearly
// "read and checked", "read but the checks failed", "format not recognised" or "not a bank statement".
// Nothing here changes data; it only looks at the text the file contains.
import { toLines } from './parser.js';
import { csvDate, csvCents } from './csv.js';

const MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const DATE_ANY = new RegExp(`(^|\\s)(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2} (${MON})[a-z]*\\.?( \\d{2,4})?|(${MON})[a-z]* \\d{1,2}(,? \\d{4})?)(\\s|$)`, 'i');
const MONEY_ANY = /(^|\s|\$|\()-?\$?-?\d{1,3}(,\d{3})*(\.\d{2})(\s?(CR|DR))?\)?(\s|$)/i;
// Wording only credit card statements use.
export const CARD_WORDS = /credit limit|available credit|minimum (monthly )?(payment|repayment|amount)|closing balance owing|amount owing|payment due( date)?|purchase rate|cash advance rate|interest[- ]free (days|period)/i;
const BANK_WORDS = /\b(statement|account|bsb|transaction|balance|deposit|withdrawal|debit|credit|opening|closing)\b/i;

/** What the text of a PDF looks like. */
export function pdfFacts(pages) {
  let words = 0, dated = 0;
  const all = [];
  for (const p of pages) {
    for (const l of toLines(p.items)) {
      words += l.text.split(/\s+/).filter(Boolean).length;
      if (DATE_ANY.test(l.text) && MONEY_ANY.test(l.text)) dated++;
      all.push(l.text);
    }
  }
  const text = all.join('\n');
  return { pages: pages.length, words, dated, card: CARD_WORDS.test(text), bankish: BANK_WORDS.test(text), balance: /balance/i.test(text) };
}

/** 'scanned' (no text), 'card' (credit card statement), 'notstmt' (not a bank statement) or 'statement'. */
export function pdfKind(f) {
  if (f.words < 15) return 'scanned';
  if (f.card && f.dated >= 2) return 'card';
  if (f.dated < 3 || !f.bankish) return 'notstmt';
  return 'statement';
}

/** What the rows of a CSV look like: share of rows with a date, and with an amount. */
export function csvFacts(rows) {
  const body = rows.filter(r => r.some(x => (x || '').trim()));
  const sample = body.slice(0, 200);
  const hasDate = r => r.some(x => csvDate(x, 'dmy') || csvDate(x, 'mdy') || csvDate(x, 'ymd'));
  const hasMoney = r => r.some(x => /\d/.test(x || '') && csvCents(x) != null && !csvDate(x, 'dmy') && !csvDate(x, 'ymd'));
  const n = Math.max(1, sample.length);
  return { rows: body.length, dates: sample.filter(hasDate).length / n, money: sample.filter(hasMoney).length / n };
}
export const csvLooksLikeTransactions = f => f.rows >= 2 && f.dates >= 0.5 && f.money >= 0.5;

/** How each kind of result is described to the user. */
export const STATUS = {
  ok: { icon: '✅', title: 'Read and checked' },
  skip: { icon: '↩︎', title: 'Nothing new' },
  problem: { icon: '⚠️', title: 'Read, but the checks failed: nothing loaded' },
  unknown: { icon: '❓', title: 'Layout not recognised: nothing loaded' },
  card: { icon: '💳', title: 'Credit card statement' },
  notstmt: { icon: '🚫', title: 'Not a bank statement' },
  scanned: { icon: '🖼️', title: 'Scanned or photographed: no text to read' },
  error: { icon: '⚠️', title: 'Could not be read' },
};

// Which bank a PDF is from, guessed from the top of its first page (v0.15.7). Only used to group files
// that need setting up, so several statements from one bank are set up once. A wrong guess costs nothing:
// after each layout is saved, every waiting file is tried with it anyway.
const BANKS = [
  ['CommBank', /COMMONWEALTH BANK|COMMBANK/], ['Westpac', /WESTPAC/], ['NAB', /NATIONAL AUSTRALIA BANK|\bNAB\b/],
  ['ANZ', /\bANZ\b/], ['American Express', /AMERICAN EXPRESS|\bAMEX\b/], ['ING', /\bING\b/],
  ['Macquarie', /MACQUARIE/], ['Suncorp', /SUNCORP/], ['BOQ', /BANK OF QUEENSLAND|\bBOQ\b/], ['Bendigo Bank', /BENDIGO/],
  ['St.George', /ST\.? ?GEORGE/], ['Bank of Melbourne', /BANK OF MELBOURNE/], ['BankSA', /BANKSA|BANK SA\b/], ['Bankwest', /BANKWEST/],
  ['HSBC', /HSBC/], ['Citi', /CITIBANK|\bCITI\b/], ['Latitude', /LATITUDE/], ['Coles', /COLES (FINANCIAL|MASTERCARD)/],
  ['Heritage', /HERITAGE (BANK|AND PEOPLE)/], ['Great Southern Bank', /GREAT SOUTHERN BANK/], ['Newcastle Permanent', /NEWCASTLE PERMANENT/],
  ['Bank Australia', /BANK AUSTRALIA/], ['ME Bank', /\bME BANK\b/], ['Ubank', /\bUBANK\b/], ['Up', /\bUP BANK\b/], ['Teachers Mutual', /TEACHERS MUTUAL/],
  ['Beyond Bank', /BEYOND BANK/], ['Police Bank', /POLICE BANK/], ['Defence Bank', /DEFENCE BANK/], ['People\'s Choice', /PEOPLE'?S CHOICE/],
  ['Kogan Money', /KOGAN MONEY/], ['Virgin Money', /VIRGIN MONEY/], ['Qudos Bank', /QUDOS/], ['Bank of Sydney', /BANK OF SYDNEY/],
];
export function bankHint(pages) {
  const top = toLines(pages[0]?.items || []).slice(0, 15).map(l => l.text).join('\n').toUpperCase();
  let best = '', at = Infinity;
  for (const [name, re] of BANKS) { const m = re.exec(top); if (m && m.index < at) { best = name; at = m.index; } }
  return best;
}
