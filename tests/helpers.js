import { test as base, expect } from 'playwright/test';
export { expect };
export const PASS = 'harbour pencil mango tiger';

// Every test starts with an empty app, fails on any page error, and fails if anything is sent to another site.
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [], outside = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(u => u.hostname !== '127.0.0.1', r => { outside.push(r.request().url()); return r.abort(); });
    await use(page);
    expect(errors, 'errors on the page').toEqual([]);
    expect(outside, 'requests to other sites').toEqual([]);
  },
});

export const app = page => page.locator('#app:not(.hidden)');

// A new app with a passphrase and three made-up transactions.
export async function setUp(page) {
  await page.goto('/index.html');
  await page.locator('[data-act=gate-start]').click();
  await page.locator('#p1').fill(PASS);
  await page.locator('#p2').fill(PASS);
  await page.locator('[data-act=create]').click();
  await page.locator('#p-written').check();
  await page.locator('[data-act=gate-continue]').click();
  await opened(page);
  await page.evaluate(async () => {
    const { _test } = await import('/js/app.js'), S = _test.state();
    S.txns = [1, 2, 3].map(n => ({ id: 't' + n, acct: 'a', date: '2026-12-0' + n, desc: 'MADE UP SHOP ' + n, amt: -10 * n }));
    S.settings.setup = { ...S.settings.setup, done: true };
    await _test.persist();
  });
  await reopen(page);
}
// Opening saves once more after the app shows, and only then hides the lock button. Reloading before that cuts the save off,
// which Safari's engine reports as an error on the page.
export async function opened(page) { await expect(app(page)).toBeVisible(); await expect(page.locator('#lockbtn')).toHaveClass(/hidden/); }
export async function reopen(page) { await page.reload(); await opened(page); }
export const txns = page => page.evaluate(async () => (await import('/js/app.js'))._test.state().txns.map(t => t.desc));
export const THREE = ['MADE UP SHOP 1', 'MADE UP SHOP 2', 'MADE UP SHOP 3'];

// Makes the next page load see storage problems: reading the saved data fails this many times.
export async function failReads(page, times) {
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (k) {
      const left = +sessionStorage.failReads || 0;
      if (k === 'data' && left > 0) { sessionStorage.failReads = left - 1; throw new DOMException('Connection to Indexed Database server lost', 'UnknownError'); }
      return get.call(this, k);
    };
  });
  await page.evaluate(n => { sessionStorage.failReads = n; }, times);
}
