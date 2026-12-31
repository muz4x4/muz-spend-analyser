import { test, expect, setUp, reopen, txns, failReads, app, THREE, PASS } from './helpers.js';

test('saved data is there when the app is opened again', async ({ page }) => {
  await setUp(page);
  expect(await txns(page)).toEqual(THREE);
});

test('a brief storage problem at start-up is retried', async ({ page }) => {
  await setUp(page);
  await failReads(page, 2);
  await reopen(page);
  expect(await txns(page)).toEqual(THREE);
});

test('if saved data can’t be read, it is never written over', async ({ page }) => {
  await setUp(page);
  await failReads(page, 50);
  await page.reload();
  await expect(page.getByText('Your data couldn\'t be opened')).toBeVisible();
  await expect(app(page)).toHaveCount(0);
  await page.evaluate(() => { sessionStorage.failReads = 0; });
  await page.locator('[data-act=load-again]').click();
  await expect(app(page)).toBeVisible();
  expect(await txns(page)).toEqual(THREE);
});

test('missing data is reported, not treated as a new app', async ({ page }) => {
  await setUp(page);
  await page.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('muz-spend-analyser', 1);
    r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').delete('data'); t.oncomplete = () => { r.result.close(); res(); }; t.onerror = rej; };
  }));
  await page.reload();
  await expect(page.getByText('Your data couldn\'t be opened')).toBeVisible();
});

test('settings opens in the demo before anything is set up', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('.demo-start').click();
  await expect(app(page)).toBeVisible();
  await page.locator('[data-go=settings]:visible, [data-act=settings]:visible').first().click();
  await expect(page.locator('#storage')).toContainText('MB used');
});

const exportBackup = (page, pass) => page.evaluate(async p => {
  const s = await import('/js/store.js'), { _test } = await import('/js/app.js');
  return s.exportBackup(_test.state(), p);
}, pass);
async function restore(page, text, pass) {
  await page.locator('#backup-file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.locator('#sheet-card input[type=password]').fill(pass);
  await page.keyboard.press('Enter');
}
const changeFirst = page => page.evaluate(async () => { const { _test } = await import('/js/app.js'); _test.state().txns[0].desc = 'CHANGED LATER'; await _test.persist(); });

test('a backup restores what was in it', async ({ page }) => {
  await setUp(page);
  const file = await exportBackup(page, 'another made up phrase');
  expect(file).not.toContain('MADE UP SHOP');
  await changeFirst(page);
  await restore(page, file, 'another made up phrase');
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect.poll(() => txns(page)).toEqual(THREE);
  await reopen(page);
  expect(await txns(page)).toEqual(THREE);
});

test('a wrong passphrase or damaged backup changes nothing', async ({ page }) => {
  await setUp(page);
  const file = await exportBackup(page, PASS);
  await changeFirst(page);
  const now = ['CHANGED LATER', ...THREE.slice(1)];
  for (const [text, pass] of [[file, 'wrong phrase'], [file.replace(/"ct":"......../, '"ct":"AAAAAAAA'), PASS], ['{"app":"other"}', PASS]]) {
    await restore(page, text, pass);
    await expect(page.getByText(/Wrong passphrase for this backup|not a Muz Spend Analyser backup/).first()).toBeVisible();
    await reopen(page);
    expect(await txns(page)).toEqual(now);
  }
});

test('running out of space while restoring changes nothing', async ({ page }) => {
  await setUp(page);
  const file = await exportBackup(page, PASS);
  await changeFirst(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v, k) { if (k === 'data') throw new DOMException('full', 'QuotaExceededError'); return put.call(this, v, k); };
  });
  await restore(page, file, PASS);
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(page.getByText('Your current data has not been changed')).toBeVisible();
  expect((await txns(page))[0]).toBe('CHANGED LATER');
  await reopen(page);
  expect((await txns(page))[0]).toBe('CHANGED LATER');
});

test('a second window never writes over the first one’s change', async ({ page, context }) => {
  await setUp(page);
  const other = await context.newPage();
  await other.goto('/index.html');
  await expect(app(other)).toBeVisible();
  await changeFirst(page);
  await other.evaluate(async () => {
    const { _test } = await import('/js/app.js');
    _test.state().txns[1].desc = 'STALE';
    await _test.persist().catch(() => {});
  });
  await expect(other.getByText('Your last change wasn\'t saved')).toBeVisible();
  await Promise.all([other.waitForEvent('load'), other.locator('[data-act=reload]').click()]);
  await expect(app(other)).toBeVisible();
  expect(await txns(other)).toEqual(['CHANGED LATER', ...THREE.slice(1)]);
  await changeFirst(other); // up to date again, so it can save
  await expect(other.getByText('Your last change wasn\'t saved')).toHaveCount(0);
});

test('several quick saves in one window all go through', async ({ page }) => {
  await setUp(page);
  await page.evaluate(async () => {
    const { _test } = await import('/js/app.js');
    await Promise.all([1, 2, 3, 4].map(n => { _test.state().txns[0].desc = 'QUICK ' + n; return _test.persist(); }));
  });
  await reopen(page);
  expect((await txns(page))[0]).toMatch(/QUICK/);
});

test('restoring says when the backup was made and warns about newer changes', async ({ page }) => {
  await setUp(page);
  const file = await exportBackup(page, PASS);
  await restore(page, file, PASS);
  await expect(page.locator('#sheet-card')).toContainText('This backup was made');
  await expect(page.locator('#sheet-card')).not.toContainText('newer changes');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await changeFirst(page);
  await restore(page, file, PASS);
  await expect(page.locator('#sheet-card')).toContainText('This device has newer changes');
});

test('a backup from a newer version is refused', async ({ page }) => {
  await setUp(page);
  const file = await page.evaluate(async p => {
    const s = await import('/js/store.js'), { _test } = await import('/js/app.js');
    return s.exportBackup({ ..._test.state(), schema: 99, txns: [] }, p);
  }, PASS);
  await restore(page, file, PASS);
  await expect(page.getByText('saved by a newer version')).toBeVisible();
  expect(await txns(page)).toEqual(THREE);
});

test('the welcome screen says how to install first, for this device', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('#gate-body')).toContainText('Everything stays on this device');
  await expect(page.locator('#gate-body .devbox')).toContainText('Add to Home Screen');
});

test('the logo, version, syncing sign and buttons don’t squash or cover each other at any width', async ({ page }) => {
  await setUp(page);
  await page.evaluate(async () => {
    const { icon } = await import('/js/icons.js'), el = document.querySelector('#syncsign');
    el.innerHTML = icon('synced');
    for (const b of [el, document.querySelector('#lockbtn')]) { b.classList.remove('hidden'); b.style.display = ''; } // the most crowded it gets
  });
  for (const width of [320, 341, 360, 375, 390, 402, 430, 480, 481, 600, 601, 820]) {
    await page.setViewportSize({ width, height: 800 });
    const { wrong, mark } = await page.evaluate(() => {
      // Measures what is drawn (the text or picture), because the tap areas reach further on purpose.
      const drawn = q => { const r = document.createRange(); r.selectNodeContents(document.querySelector(q)); return r.getBoundingClientRect(); };
      const box = q => document.querySelector(q).getBoundingClientRect();
      const parts = { logo: box('.brand .mark'), version: drawn('.brand .ver'), sign: drawn('#syncsign'), demo: box('#demobtn'), share: box('#share'), help: box('#helpbtn'), gear: box('#gear'), lock: box('#lockbtn') };
      if (!parts.gear.width) delete parts.gear; // on a wide screen, Settings is in the menu instead
      const wrong = [], all = Object.entries(parts);
      for (const [n, a] of all) {
        if (!a.width || a.left < 0 || a.right > innerWidth) wrong.push(`${n} is missing or off the screen`);
        for (const [m, b] of all) if (n < m && a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5) wrong.push(`${n} covers ${m}`);
      }
      return { wrong, mark: { w: Math.round(parts.logo.width), h: Math.round(parts.logo.height) } };
    });
    expect(wrong, `at ${width} wide`).toEqual([]);
    expect(mark.w, `logo is square at ${width} wide`).toBe(mark.h);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/w${width}.png`, clip: { x: 0, y: 0, width, height: 90 } });
  }
});
