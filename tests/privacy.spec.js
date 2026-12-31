import { test, expect, setUp, app, PASS } from './helpers.js';

test('the lock turns on only with the right passphrase, and then asks for it', async ({ page }) => {
  await setUp(page);
  await page.locator('[data-go=settings]').first().dispatchEvent('click');
  const toggle = page.locator('[data-act=lock-toggle]');
  await toggle.click();
  await page.locator('#pv1').fill('wrong phrase');
  await page.locator('#pv-ok').click();
  await expect(page.locator('#pverr')).toContainText('has not been turned on');
  await page.locator('#pv1').fill(PASS + ' ');       // iPad keyboards often add a space
  await page.locator('#pv-ok').click();
  await expect(page.locator('#pv1')).toHaveCount(0);
  await page.reload();
  await page.locator('#p1').fill('wrong phrase');
  await page.locator('[data-act=unlock]').click();
  await expect(page.locator('#gerr')).toHaveText('Wrong passphrase.');
  await page.locator('#p1').fill(PASS + ' ');
  await page.locator('[data-act=unlock]').click();
  await expect(app(page)).toBeVisible();
});

test('masked samples for an AI chat hide names, numbers and amounts', async ({ page }) => {
  await page.goto('/index.html');
  const lines = ['MR ALEX TESTNAME', 'Account 12345678', '4111 1111 1111 1234', 'alex.testname@example.com'];
  const r = await page.evaluate(async ls => {
    const { maskText } = await import('/js/formats.js');
    return { lines: ls.map(maskText), amounts: Array.from({ length: 200 }, () => maskText('$98,765.43')) };
  }, lines);
  expect(r.lines.join(' ')).not.toMatch(/ALEX|TESTNAME|12345678|4111|1234/i);
  expect(new Set(r.amounts).size, 'amounts must be random, not a fixed swap').toBeGreaterThan(190);
  for (const a of r.amounts) expect(a).toMatch(/^\$[1-9]\d,\d{3}\.\d{2}$/);
});

test('the page can connect only to itself and Google Drive', async ({ page }) => {
  await page.goto('/index.html');
  const csp = await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content');
  expect(csp).toContain("connect-src 'self' https://www.googleapis.com;");
  expect(csp.match(/https?:/g)).toHaveLength(1);
  expect(csp).not.toContain('*');
});

test('the welcome screen shows the own-risk line, and Help credits other people’s work', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.getByText('© 2026 Muz. Free to use at your own risk.')).toBeVisible();
  await page.locator('[data-act=gate-help]').first().click();
  await page.locator('details[data-h=credits] summary').click();
  await expect(page.locator('details[data-h=credits]')).toContainText('© 2026 Muz. Free to use at your own risk.');
  await page.locator('[data-act=licence]').click();
  await expect(page.locator('.lic')).toContainText('Apache License');
});
