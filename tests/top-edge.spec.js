import { test, expect, setUp } from './helpers.js';

test('the top edge has what iOS needs to leave out its blur, and nobody sees or feels it', async ({ page }) => {
  await setUp(page);
  const edge = page.locator('.top-edge');
  await expect(edge).toBeHidden();
  // No engine here can pretend to be on the Home Screen, so the rules for it are made to count everywhere.
  const found = await page.evaluate(() => [...document.styleSheets].flatMap(s => [...s.cssRules])
    .filter(r => r instanceof CSSMediaRule && r.media.mediaText.includes('standalone'))
    .map(r => { r.media.mediaText = 'all'; }).length);
  expect(found).toBeGreaterThan(0);
  await expect(edge).toBeVisible();
  expect(await edge.boundingBox()).toEqual({ x: 0, y: 0, width: page.viewportSize().width, height: 12 });
  await expect(edge).toHaveCSS('position', 'fixed');
  await expect(edge).toHaveCSS('background-color', 'rgb(244, 243, 251)');
  await expect(edge).toHaveCSS('background-clip', 'text');
  expect(await edge.evaluate(e => {
    const at = () => document.elementFromPoint(innerWidth / 2, 4), under = at();
    e.style.pointerEvents = 'auto';
    return under !== e && at() === e;
  })).toBe(true);
});
