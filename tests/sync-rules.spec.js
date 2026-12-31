// The rules for joining devices, with made-up data. Runs in the page because the app's files are browser modules.
import { test, expect } from './helpers.js';
test.beforeEach(async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(async () => {
    const R = await import('/js/sync-rules.js'), { demoData } = await import('/js/demo.js'), { DEFAULT_CONFIG } = await import('/js/merchants.js'), { _test } = await import('/js/app.js');
    const copy = x => JSON.parse(JSON.stringify(x));
    const blank = () => ({ schema: 2, appVersion: 'x', accounts: {}, statements: [], txns: [], config: copy(DEFAULT_CONFIG), labels: [], labelsInfo: null, overrides: {}, matches: [], guesses: {}, trips: [], settings: { autoLock: 5, notTrips: [], nicknames: {}, features: { trips: true }, trip: { km: 100, days: 2 }, usual: [], setup: { done: true } } });
    const same = (a, b) => { const x = [...R.takeApart(a)].sort(), y = [...R.takeApart(b)].sort(); return JSON.stringify(x) === JSON.stringify(y); };
    const diff = (a, b) => { const x = R.takeApart(a), y = R.takeApart(b); return [...new Set([...x.keys(), ...y.keys()])].filter(k => x.get(k) !== y.get(k)).slice(0, 5).map(k => [k, x.get(k), y.get(k)]); };
    // One made-up device: its data, its cells, and what it does when it meets another's cells.
    class Dev {
      constructor(S) { this.S = S; this.doc = R.newDoc(); this.n = 0; }
      save(at) { R.record(this.doc, this.S, at); return this; }
      meet(o) { R.join(this.doc, copy([...o.doc.cells])); this.S = R.putTogether(this.doc.cells, this.S); this.doc.view = R.takeApart(this.S); return this; }
    }
    // Loads a made-up statement by the app's own rules (they are in addStatement; this keeps the parts that matter here).
    const load = (S, { from, to, kind, imported, rows, acct = '1' }) => {
      const id = `${acct}|${from}|${to}${kind === 'interim' ? '|interim' : kind === 'csv' ? '|csv|' + imported : ''}`;
      const pdf = d => S.statements.some(s => s.acct === acct && !s.csv && !s.interim && d >= s.from && d <= s.to), any = d => S.statements.some(s => s.acct === acct && !s.csv && d >= s.from && d <= s.to);
      const later = d => S.statements.some(s => s.acct === acct && s.interim && s.to > to && d >= s.from && d <= s.to);
      if (kind === 'pdf' && S.statements.some(s => s.id === id)) return;
      const skip = d => (kind === 'csv' ? any(d) : kind === 'interim' ? pdf(d) || later(d) : false);
      const gone = kind === 'csv' ? [] : S.txns.filter(t => t.acct === acct && t.date >= from && t.date <= to && (t.src === 'csv' || (t.src === 'interim' && !(kind === 'interim' && skip(t.date)))));
      S.txns = S.txns.filter(t => !gone.includes(t));
      if (kind === 'interim') S.statements = S.statements.filter(s => s.id !== id);
      S.accounts[acct] ||= { num: acct, product: 'Made up' };
      let seq = Math.max(0, ...S.txns.map(t => t.seq)), added = 0;
      for (const [date, cents, words] of rows) {
        const tid = `${acct}|${date}|${kind === 'csv' ? 'c' : ''}${words}|${cents}`;
        if (skip(date) || S.txns.some(t => t.id === tid)) continue;
        const t = { id: tid, acct, stmt: id, seq: ++seq, date, cents, lines: [words], ...(kind === 'pdf' ? {} : { src: kind }) };
        const old = gone.find(o => o.cents === cents && o.date === date); if (old) for (const e of R.EDITS) if (old[e] !== undefined) t[e] = old[e];
        S.txns.push(t); added++;
      }
      if (kind === 'csv' && !added) return; // the app doesn't keep a CSV file with nothing new
      S.statements.push({ id, acct, from, to, imported, ...(kind === 'interim' ? { interim: true } : kind === 'csv' ? { csv: true } : { interim: false }) });
    };
    Object.assign(window, { R, Dev, blank, same, diff, copy, load, demoData });
  });
});
const ROWS = [['2026-01-02', -500, 'SHOP A'], ['2026-01-09', -700, 'SHOP B'], ['2026-01-20', -900, 'SHOP C']];

test('taking the data apart and putting it together changes nothing', async ({ page }) => {
  expect(await page.evaluate(() => {
    const S = { ...blank(), ...copy(demoData('2026-12-31')) }; S.config = blank().config;
    S.txns[0].note = 'made up'; S.txns[1].cat = 'home.bills'; S.txns[2].oneoff = true;
    S.overrides = { SHOP: { cat: 'home.bills', sign: 'o' } }; S.matches = [{ text: 'SHOP', cat: 'home.bills', sign: 'o', created: '2026' }];
    S.trips = [{ id: 't1', name: 'Away', start: '2026-10-01', end: '2026-10-03' }]; S.budget = { saved: 'x', target: 5, set: { 'home.bills': 100 } };
    S.labels = [{ a: '1', d: '2026-01-01' }]; S.labelsInfo = { rows: 1 };
    Object.assign(S.settings, { notTrips: ['2026-01-01'], usual: [{ name: 'Town', st: 'QLD' }], picks: { 'home.bills': 2 }, formats: [{ name: 'Bank', created: 'c' }], home: { name: 'Town' }, somethingNew: { a: 1 } }); S.later = [1, 2];
    const d = new Dev(copy(S)).save(10), back = R.putTogether(d.doc.cells, S);
    const plain = x => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
    return Object.keys(S).filter(k => k !== 'config' && plain(S[k]) !== plain(back[k])).concat(diff(S, back));
  })).toEqual([]);
});

test('a statement on one device and an update or CSV for the same days on another are never counted twice', async ({ page }) => {
  expect(await page.evaluate(rows => {
    const out = [];
    for (const kind of ['interim', 'csv']) {
      const a = new Dev(blank()), b = new Dev(blank());
      load(a.S, { from: '2026-01-01', to: '2026-01-31', kind: 'pdf', imported: '1', rows }); a.save(10);
      load(b.S, { from: '2026-01-01', to: '2026-01-31', kind, imported: '2', rows: rows.map(([d, c, w]) => [d, c, w + ' X']) }); b.S.txns[1].note = 'keep me'; b.save(20);
      const c = new Dev(copy(a.S)); c.doc.cells = new Map(a.doc.cells);
      a.meet(b); b.meet(a);
      out.push([a.S.txns.length, b.S.txns.length, a.S.txns.reduce((n, t) => n + t.cents, 0), a.S.txns.filter(t => t.note === 'keep me').length, same(a.S, b.S)]);
    }
    return out;
  }, ROWS)).toEqual([[3, 3, -2100, 1, true], [3, 3, -2100, 1, true]]);
});

test('a statement deleted on one device and loaded again on another is whole or gone, never part', async ({ page }) => {
  expect(await page.evaluate(rows => {
    const st = { from: '2026-01-01', to: '2026-01-31', kind: 'pdf', rows };
    const run = (del, again) => {
      const a = new Dev(blank()); load(a.S, { ...st, imported: '1' }); a.save(10);
      const b = new Dev(blank()).meet(a);
      a.S.txns = []; a.S.statements = []; a.S.accounts = {}; a.save(del);
      b.S.txns = []; b.S.statements = []; load(b.S, { ...st, imported: '2' }); b.save(again);
      a.meet(b); b.meet(a);
      return [a.S.txns.length, a.S.statements.length, same(a.S, b.S), a.S.txns.every(t => a.S.accounts[t.acct])];
    };
    return [run(20, 30), run(30, 20)];
  }, ROWS)).toEqual([[3, 1, true, true], [0, 0, true, true]]);
});

test('rows already on a device are never hidden by turning syncing on', async ({ page }) => {
  expect(await page.evaluate(rows => {
    const S = blank(); load(S, { from: '2026-01-01', to: '2026-01-31', kind: 'pdf', imported: '1', rows });
    S.statements.push({ id: 'old', acct: '1', from: '2026-01-01', to: '2026-01-31', interim: true, imported: '0' });
    S.txns.push({ id: 'odd', acct: '1', stmt: 'old', src: 'interim', seq: 9, date: '2026-01-05', cents: -1, lines: ['ODD'] }, { id: 'no statement', acct: '1', seq: 10, date: '2026-01-05', cents: -2 });
    const a = new Dev(copy(S)).save(5), b = new Dev(blank()).meet(a);
    return [same(S, R.putTogether(a.doc.cells, S)), b.S.txns.length];
  }, ROWS)).toEqual([true, 5]);
});

test('a later change wins, also from a device whose clock is wrong', async ({ page }) => {
  expect(await page.evaluate(() => {
    const a = new Dev(blank()), b = new Dev(blank());
    a.S.overrides.SHOP = { cat: 'one' }; a.save(5_000_000);         // this clock is far ahead
    b.meet(a); b.S.overrides.SHOP = { cat: 'two' }; b.save(100);     // made after seeing it, by an earlier clock
    a.meet(b);
    return [a.S.overrides.SHOP.cat, b.S.overrides.SHOP.cat];
  })).toEqual(['two', 'two']);
});

test('a category deleted on one device never breaks the rules on another', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { prepareConfig } = await import('/js/engine.js');
    const a = new Dev(blank()).save(1), b = new Dev(blank()).meet(a);
    const id = a.S.config.rules[0].category_id;
    for (const gs of Object.values(a.S.config.taxonomy)) for (const g in gs) gs[g] = gs[g].filter(c => c.id !== id);
    a.S.config.rules = a.S.config.rules.filter(r => r.category_id !== id); a.save(10);
    b.S.config.rules = [...b.S.config.rules, { priority: 1, category_id: id, pattern: 'NEW' }]; b.save(20);
    a.meet(b); b.meet(a);
    prepareConfig(a.S.config);
    return same(a.S, b.S);
  })).toBe(true);
});

test('a second device that joins keeps its own choices and files, but not a second set of categories', async ({ page }) => {
  expect(await page.evaluate(rows => {
    const a = new Dev(blank()); a.S.config.taxonomy.living.Home[0].name = 'Renamed'; a.S.budget = { target: 1, set: {} }; load(a.S, { from: '2026-01-01', to: '2026-01-31', kind: 'pdf', imported: '1', rows }); a.S.overrides.SAME = { cat: 'home.bills' }; a.save(100);
    const S = blank(); load(S, { from: '2026-02-01', to: '2026-02-28', kind: 'pdf', imported: '2', rows: [['2026-02-03', -5, 'FEB']] });
    S.overrides = { SAME: { cat: 'mine.used' }, ONLY: { cat: 'mine.used' } }; S.budget = { target: 9, set: { x: 1 } };
    S.config.taxonomy.living.Mine = [{ id: 'mine.used', name: 'Used' }, { id: 'mine.unused', name: 'Unused' }];
    const b = new Dev(S); b.doc = R.joinWith(copy([...a.doc.cells]), S); b.S = R.putTogether(b.doc.cells, S);
    return [b.S.txns.length, b.S.overrides.SAME.cat, b.S.overrides.ONLY.cat, b.S.budget.target, Object.keys(b.S.budget.set), b.S.config.taxonomy.living.Home[0].name, (b.S.config.taxonomy.living.Mine || []).map(c => c.id)];
  }, ROWS)).toEqual([4, 'home.bills', 'mine.used', 1, [], 'Renamed', ['mine.used']]);
});

test('random changes on three devices always end the same on all, and lose nothing', async ({ page }) => {
  const bad = await page.evaluate(() => {
    let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n, pick = a => a[rnd(a.length)];
    const months = ['01', '02', '03'], problems = [];
    const bank = {}; for (const m of months) bank[m] = [...Array(6)].map((_, i) => [`2026-${m}-${String(3 + i * 4).padStart(2, '0')}`, -(100 + i), 'SHOP' + m + i]);
    for (let round = 0; round < 60; round++) {
      const D = [0, 1, 2].map(() => new Dev(blank())); let clock = 10; const loaded = new Set(); let deleted = false;
      for (let step = 0; step < 40; step++) {
        const d = pick(D), S = d.S, m = pick(months); clock += rnd(5);
        const what = rnd(12);
        if (what < 3) { const kind = pick(['pdf', 'interim', 'csv']), end = kind === 'interim' ? pick(['15', '28']) : '28'; load(S, { from: `2026-${m}-01`, to: `2026-${m}-${end}`, kind, imported: String(clock).padStart(6, '0') + D.indexOf(d), rows: bank[m].filter(r => r[0].slice(8) <= end) }); if (end === '28') loaded.add(m); }
        else if (what === 3 && round % 2 && S.statements.length) { const s = pick(S.statements); S.statements = S.statements.filter(x => x !== s); S.txns = S.txns.filter(t => t.stmt !== s.id); if (!S.txns.length) S.accounts = {}; deleted = true; }
        else if (what < 6 && S.txns.length) { const t = pick(S.txns), f = pick(R.EDITS); if (rnd(4)) t[f] = 'v' + step; else delete t[f]; }
        else if (what === 6) S.overrides[pick(['A', 'B'])] = { cat: 'c' + step }; else if (what === 7) delete S.overrides[pick(['A', 'B'])];
        else if (what === 8) { const g = S.config.taxonomy.living.Home ||= []; if (rnd(2) && g.length) g.splice(rnd(g.length), 1); else g.push({ id: 'n' + step, name: 'N' }); }
        else if (what === 9) { S.budget ||= { set: {} }; S.budget.set[pick(['x', 'y'])] = step; } else if (what === 10) S.trips = rnd(2) ? [...S.trips, { id: 'r' + step, start: String(step) }] : S.trips.slice(1);
        else S.settings.notTrips = rnd(2) ? [...S.settings.notTrips, 'd' + step] : S.settings.notTrips.slice(1);
        const before = copy(S); d.save(clock + rnd(3) * 50);
        if (!same(before, R.putTogether(d.doc.cells, S))) problems.push(['record', round, step, diff(before, R.putTogether(d.doc.cells, S))]);
        if (!rnd(4)) d.meet(pick(D));
      }
      const order = rnd(2) ? [0, 1, 2] : [2, 0, 1];
      for (let n = 0; n < 2; n++) for (const i of order) for (const j of [...order].reverse()) if (i !== j) D[i].meet(D[j]);
      if (!same(D[0].S, D[1].S) || !same(D[1].S, D[2].S)) problems.push(['differ', round, diff(D[0].S, D[1].S)]);
      const got = D[0].S.txns, days = got.map(t => t.date + t.cents);
      if (new Set(days).size !== days.length) problems.push(['twice', round]);
      if (!deleted) for (const m of loaded) if (got.filter(t => t.date.slice(5, 7) === m).length !== 6) problems.push(['lost', round, m, got.filter(t => t.date.slice(5, 7) === m).length]);
      const again = copy(D[0].S); D[0].save(clock + 9999); if (!same(again, D[0].S)) problems.push(['unsettled', round]);
    }
    return problems.slice(0, 6);
  });
  expect(bad).toEqual([]);
});

test('it is quick with ten thousand transactions', async ({ page }) => {
  const ms = await page.evaluate(() => {
    const S = blank(); S.accounts['1'] = { num: '1' }; S.statements = [{ id: 's', acct: '1', from: '2000-01-01', to: '2030-01-01', interim: false }];
    S.txns = [...Array(10000)].map((_, i) => ({ id: 'x' + i, acct: '1', stmt: 's', seq: i, date: '2026-01-01', cents: -i, balance: i, type: 'Visa Purchase', lines: ['MADE UP SHOP ' + i, 'SOMEWHERE'] }));
    const d = new Dev(S).save(1), t0 = performance.now(); S.txns[5].note = 'x'; d.save(2); const t1 = performance.now(); R.putTogether(d.doc.cells, S);
    return [t1 - t0, performance.now() - t1];
  });
  console.log('10,000 transactions: note a change', Math.round(ms[0]), 'ms, put together', Math.round(ms[1]), 'ms');
  expect(ms[0]).toBeLessThan(1500);
});
