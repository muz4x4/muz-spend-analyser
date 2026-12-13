// A made-up household for showing the app to someone without your real data.
// Everything here is invented. It lives only in memory: nothing in the demo is saved.

/** Transactions, one account and a statement record covering about the last three months, ending yesterday. */
export function demoData(todayISO) {
  let seed = 20261213;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const between = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100);
  const day = 86400000;
  const end = new Date(todayISO + 'T00:00:00Z').getTime() - day;
  const start = end - 91 * day;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const rows = [];
  const add = (t, cents, type, line) => rows.push({ date: iso(t), cents, type, line });
  for (let t = start, i = 0; t <= end; t += day, i++) {
    const d = new Date(t), dow = d.getUTCDay(), dom = d.getUTCDate();
    if (dow === 4 && i % 14 < 7) add(t, 315000, 'Deposit', 'ACME PAYROLL PTY LTD SALARY');
    if (dom === 1) add(t, -240000, 'Direct Debit', 'HOMEGROUND REALTY RENT');
    if (dom === 2) add(t, -50000, 'Internal Transfer', 'To Savings Account 99887766');
    if (dow === 6) add(t, -between(120, 210), 'Visa Purchase', 'WOOLWORTHS 1234 TOOWONG');
    if (dow === 3 && i % 14 < 7) add(t, -between(55, 95), 'Visa Purchase', 'ALDI STORES 345 INDOOROOPILLY');
    if (dow === 1 || dow === 3 || (dow === 5 && rnd() < 0.6)) add(t, -between(4.5, 6.5), 'Visa Purchase', 'CAFE ONE TOOWONG');
    if (dow === 5 || (dow === 6 && rnd() < 0.4)) add(t, -between(38, 110), 'Visa Purchase', rnd() < 0.5 ? 'SUNNY THAI WEST END' : 'BEAN THERE CAFE PADDINGTON');
    if (dow === 2) add(t, -between(58, 82), 'Visa Purchase', 'AMPOL TOOWONG');
    if (dom === 8) add(t, -6500, 'Direct Debit', 'TELSTRA MOBILE');
    if (dom === 12) add(t, -1899, 'Visa Purchase', 'NETFLIX.COM MELBOURNE');
    if (dom === 15) add(t, -8900, 'Direct Debit', 'AUSSIE BROADBAND');
    if (dow === 1 && i % 14 >= 7) add(t, -2500, 'Direct Debit', 'MEGAFIT GYM');
    if (dom === 20) add(t, -between(20, 48), 'Visa Purchase', 'CHEMIST WAREHOUSE TOOWONG');
    if (dom === 18 && i > 40) add(t, -28772, 'BPAY', 'ENERGEX URBAN UTILITIES');
    if (dom === 25 && i > 30) add(t, -between(60, 180), 'Visa Purchase', 'BUNNINGS 512 MILTON');
    if (dom === 10 || dom === 27) add(t, -between(25, 90), 'Visa Purchase', 'KMART TOOWONG');
    if (dow === 0 && rnd() < 0.3) add(t, -between(14, 32), 'Visa Purchase', 'UBER *TRIP');
    // A few the app doesn't know yet, so there's something to sort in Review.
    if (dom === 6 || dom === 21) add(t, -between(70, 95), 'Visa Purchase', 'KOWALSKI & SONS ASHGROVE');
    if (i === 30) add(t, -24000, 'Visa Purchase', 'BRIGHTWAVE STUDIOS');
    if (dom === 14) add(t, -between(25, 40), 'Visa Purchase', 'THE GREEN SPOON PADDINGTON');
  }
  const acct = 'DEMO0001';
  let bal = 820000, seq = 0;
  const txns = rows.map((r, n) => {
    bal += r.cents;
    const receipt = String(800000 + n);
    return { date: r.date, pdate: r.date, cents: r.cents, balance: bal, type: r.type, receipt, card: '', lines: [r.line], section: '', id: `${acct}|${r.date}|${receipt}|${r.cents}|${bal}`, acct, stmt: `${acct}|${iso(start)}|${iso(end)}`, seq: ++seq };
  });
  return {
    accounts: { [acct]: { num: acct, product: 'Everyday', bank: 'Demo Bank', bsb: '', nick: 'Everyday' } },
    statements: [{ id: `${acct}|${iso(start)}|${iso(end)}`, acct, product: 'Everyday', from: iso(start), to: iso(end), count: txns.length, added: txns.length, opening: 820000, closing: bal, imported: new Date().toISOString(), file: 'demo', checked: true, interim: false }],
    txns,
  };
}
