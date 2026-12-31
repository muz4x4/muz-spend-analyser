// Updating between two versions, with the real service worker. This server can publish a new version number.
import { createServer } from 'node:http';
import { test as base, expect, setUp, txns, THREE, PASS } from './helpers.js';
import { VERSION } from './version.mjs';

const test = base.extend({
  serviceWorkers: 'allow',
  site: async ({}, use) => {
    const site = { version: VERSION, stall: '', down: false };
    const server = createServer(async (req, res) => {
      if (site.down) return req.socket.destroy(); // no connection
      if (site.stall && req.url.includes(site.stall)) return; // never answers
      const r = await fetch('http://127.0.0.1:8099' + req.url);
      let body = Buffer.from(await r.arrayBuffer());
      if (/\/(sw|js\/app)\.js/.test(req.url)) body = Buffer.from(body.toString().replace(`VERSION = '${VERSION}'`, `VERSION = '${site.version}'`));
      res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') }).end(body);
    });
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    site.url = `http://127.0.0.1:${server.address().port}`;
    await use(site);
    server.closeAllConnections(); server.close();
  },
  baseURL: async ({ site }, use) => use(site.url),
});
const NEXT = '99.0.0';
const comeBack = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const ready = page => page.evaluate(async () => { await navigator.serviceWorker.ready; });
const shown = page => page.locator('.brand .ver');

test('a new version takes over by itself, and keeps the data and the tab', async ({ page, site }) => {
  await setUp(page); await ready(page); await page.reload();
  await page.locator('[data-go=statements]').first().dispatchEvent('click');
  await expect(shown(page)).toHaveText('v' + VERSION);
  site.version = NEXT;
  await comeBack(page);
  await expect(shown(page)).toHaveText('v' + NEXT, { timeout: 20_000 });
  expect(await txns(page)).toEqual(THREE);
  await expect(page.locator('[data-go=statements].on').first()).toBeAttached();
});

test('it waits for unfinished work, says why, then switches', async ({ page, site }) => {
  await setUp(page); await ready(page); await page.reload();
  await page.locator('#share').click();
  site.version = NEXT;
  await comeBack(page);
  await expect(page.locator('#update')).toContainText('once you turn Share mode off');
  await page.waitForTimeout(12_000); // longer than the 10 quiet seconds
  await expect(shown(page)).toHaveText('v' + VERSION);
  await page.locator('#share').click();
  await expect(shown(page)).toHaveText('v' + NEXT, { timeout: 20_000 });
});

test('with the passphrase lock on, it never locks someone out part way, and the button still works', async ({ page, site }) => {
  await setUp(page); await ready(page);
  await page.evaluate(async () => {
    const { _test } = await import('/js/app.js'), store = await import('/js/store.js');
    _test.state().settings.lockChoice = 'on'; await _test.persist(); await store.disableDevice();
  });
  await page.reload();
  await page.locator('#p1').fill(PASS); await page.locator('[data-act=unlock]').click();
  await expect(page.locator('#app:not(.hidden)')).toBeVisible();
  site.version = NEXT;
  await comeBack(page);
  await expect(page.locator('#update')).toContainText('once the app locks');
  await page.waitForTimeout(12_000);
  await expect(page.locator('#app:not(.hidden)')).toBeVisible();
  await page.locator('#update [data-act=update-ask]').click();
  await page.locator('#sheet [data-act=apply-update]').click();
  await expect(page.locator('#gate .ver')).toHaveText('v' + NEXT, { timeout: 20_000 });
  await page.locator('#p1').fill(PASS); await page.locator('[data-act=unlock]').click();
  await expect(page.locator('#app:not(.hidden)')).toBeVisible();
  expect(await txns(page)).toEqual(THREE);
});

test('a version that has already arrived opens straight away next time', async ({ page, site }) => {
  await setUp(page); await ready(page); await page.reload();
  await page.locator('#share').click(); // holds the switch
  site.version = NEXT;
  await comeBack(page);
  await expect(page.locator('#update')).toContainText('is ready');
  await page.reload();
  await expect(shown(page)).toHaveText('v' + NEXT, { timeout: 8_000 });
});

test('tapping the version says when it is the newest, and when it can’t tell', async ({ page, site }) => {
  await setUp(page); await ready(page); await page.reload();
  await shown(page).click();
  await expect(page.locator('#toast')).toContainText('You have the newest version');
  site.stall = 'sw.js';
  await shown(page).click();
  await expect(page.locator('#toast')).toContainText('Could not check', { timeout: 15_000 });
});

test('it still opens offline', async ({ page, site }) => {
  await setUp(page); await ready(page); await page.reload();
  site.down = true;
  await page.reload();
  await expect(page.locator('#app:not(.hidden)')).toBeVisible();
  expect(await txns(page)).toEqual(THREE);
});
