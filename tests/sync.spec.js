// Two devices kept the same through Google Drive, against a stand-in for Google.
import { test as base, expect, setUp, opened, reopen, PASS } from './helpers.js';
import { google } from './google.js';

const OTHER = 'another made up phrase';
// A second device: its own storage, the same made-up Google account.
const test = base.extend({
  two: async ({ browser, page }, use) => {
    const c = await browser.newContext({ serviceWorkers: 'block' }), p = await c.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.origin = () => new URL('/index.html', page.url()).href;
    await use(p);
    expect(errors, 'errors on the second device').toEqual([]);
    await c.close();
  },
});
test.use({ actionTimeout: 15_000 });
test.setTimeout(60_000);
const call = (page, f, ...a) => page.evaluate(async ([f, a]) => { const m = await import('/js/sync.js'); return m[f](...a); }, [f, a]);
const run = (page, f, a) => page.evaluate(`(async () => { const { _test } = await import('/js/app.js'), S = _test.state(), a = ${JSON.stringify(a ?? null)}; const r = (${f})(S, a); await _test.persist(); return r; })()`);
const see = (page, f) => page.evaluate(`(async () => (${f})((await import('/js/app.js'))._test.state()))()`);
const settings = page => page.locator('[data-go=settings]').first().dispatchEvent('click');
const syncs = g => g.files.filter(f => f.appProperties.role === 'sync' && !f.trashed);
const status = async page => (await call(page, 'status')).is;
// The app waits for a pause in tapping before it changes what's on screen.
async function meet(page) { await page.waitForTimeout(1600); await expect.poll(async () => { await call(page, 'now'); return status(page); }, { timeout: 20_000 }).toBe('synced'); }

async function connect(page, pass) {
  await settings(page);
  await page.locator('[data-act=drive-connect]').click();
  await page.locator('#pv1').fill(pass); await page.locator('#pv-ok').click();
}
async function first(page) {
  await setUp(page);
  await run(page, `S => {
    S.accounts = { a: { num: 'a', product: 'Made up account' } };
    S.statements = [{ id: 'a|2026-12-01|2026-12-31', acct: 'a', from: '2026-12-01', to: '2026-12-31', interim: false, imported: '2026-12-31T00:00:00Z' }];
    S.txns = [1, 2, 3].map(n => ({ id: 't' + n, acct: 'a', stmt: 'a|2026-12-01|2026-12-31', seq: n, date: '2026-12-0' + n, cents: -1000 * n, balance: 0, type: '', lines: ['MADE UP SHOP ' + n] }));
  }`);
  const g = await google(page);
  await connect(page, PASS);
  await expect(page.locator('#toast')).toContainText('Backed up');
  await page.locator('[data-act=sync-on]').click();
  await page.locator('#c-yes').click();
  await expect(page.locator('#syncrow')).toContainText('Synced', { timeout: 15_000 });
  return g;
}
async function newDevice(two, g, pass = OTHER) {
  await two.goto(two.origin());
  await two.locator('[data-act=gate-start]').click();
  await two.locator('#p1').fill(pass); await two.locator('#p2').fill(pass); await two.locator('[data-act=create]').click();
  await two.locator('#p-written').check(); await two.locator('[data-act=gate-continue]').click();
  await opened(two); await google(two, g); await connect(two, pass);
  await expect(two.locator('#sheet-card')).toContainText('already has backups');
}
async function typePass(two, pass = PASS) { await two.locator('#ask1').fill(pass); await two.locator('#ask-ok').click(); }
async function second(two, g) {
  await newDevice(two, g);
  await two.locator('#sheet-card [data-act=sync-on]').click();
  await typePass(two);
  await expect(two.locator('#toast')).toContainText('Syncing is on', { timeout: 15_000 });
}
const shops = page => see(page, 'S => S.txns.map(t => t.lines[0])');
const ALL = ['MADE UP SHOP 1', 'MADE UP SHOP 2', 'MADE UP SHOP 3'];

test('a second device gets everything, and changes go both ways', async ({ page, two }) => {
  const g = await first(page);
  expect(syncs(g)).toHaveLength(2);
  expect(JSON.stringify(g.files)).not.toMatch(/MADE UP|Made up account/);
  await newDevice(two, g);
  await two.locator('#sheet-card [data-act=sync-on]').click();
  await typePass(two, 'not the passphrase');
  await expect(two.locator('#sheet-card')).toContainText('doesn’t open the synced data', { timeout: 15_000 });
  await typePass(two);
  await expect(two.locator('#toast')).toContainText('Syncing is on', { timeout: 15_000 });
  await expect(two.locator('#tabs .on').first()).toContainText('Overview'); // setup counts as done
  expect(await shops(two)).toEqual(ALL);
  await run(two, `S => { S.txns[0].note = 'from two'; S.overrides.SHOP = { cat: 'home.bills', sign: 'o' }; }`);
  await run(page, `S => { S.txns[1].note = 'from one'; S.trips.push({ id: 'x', name: 'Away', start: '2026-12-01', end: '2026-12-02' }); }`);
  await meet(two); await meet(page); await meet(two);
  for (const p of [page, two]) expect(await see(p, `S => [S.txns[0].note, S.txns[1].note, S.overrides.SHOP.cat, S.trips.map(t => t.name), S.settings.lockChoice]`)).toEqual(['from two', 'from one', 'home.bills', ['Away'], 'off']);
  // It is saved, not only on screen.
  await reopen(two);
  expect(await see(two, 'S => S.txns[1].note')).toBe('from one');
});

test('it syncs by itself, and does not when nothing has changed', async ({ page, two }) => {
  const g = await first(page); await second(two, g);
  await run(page, `S => { S.txns[2].note = 'by itself'; }`);
  expect(['waiting', 'syncing']).toContain(await status(page));
  await expect.poll(() => status(page), { timeout: 20_000 }).toBe('synced');
  await two.evaluate(async () => (await import('/js/sync.js')).look());
  await expect.poll(() => see(two, 'S => S.txns[2].note'), { timeout: 20_000 }).toBe('by itself');
  await meet(page); await meet(two); await meet(page);
  const before = syncs(g).map(f => f.modifiedTime).join();
  await meet(page); await meet(two); await meet(page);
  expect(syncs(g).map(f => f.modifiedTime).join()).toBe(before);
});

test('a deletion and a restore reach the other device', async ({ page, two }) => {
  const g = await first(page); await second(two, g); await meet(page);
  const old = await page.evaluate(async () => { const { _test } = await import('/js/app.js'); return (await import('/js/store.js')).exportBackup(_test.state(), 'made up phrase'); });
  await run(two, `S => { S.txns = []; S.statements = []; }`);
  await meet(two); await meet(page);
  expect(await see(page, 'S => [S.txns.length, S.statements.length]')).toEqual([0, 0]);
  await page.locator('#backup-file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(old) });
  await page.locator('#ask1').fill('made up phrase'); await page.locator('#ask-ok').click();
  await expect(page.locator('#sheet-card')).toContainText('your other devices change to match');
  await page.locator('#c-yes').click();
  await expect(page.locator('#toast')).toContainText('Backup restored');
  await meet(page); await meet(two);
  expect(await shops(two)).toEqual(ALL);
});

test('two devices with the same restored data join without doubling anything, and a backup is made first', async ({ page, two }) => {
  const g = await first(page), data = await see(page, 'S => JSON.stringify(S)');
  for (const how of ['both', 'theirs']) {
    if (how === 'both') { await newDevice(two, g); await two.locator('#sheet-card [data-act=close-sheet]').click(); } else { await settings(two); await two.locator('[data-act=sync-off]').click(); await two.locator('#c-yes').click(); await expect(two.locator('#syncrow')).toContainText('Off.'); }
    await two.evaluate(async d => { const { _test } = await import('/js/app.js'), S = _test.state(); Object.assign(S, JSON.parse(d)); S.txns[0].note = 'only here'; await _test.persist(); }, data);
    const kept = g.files.filter(f => f.appProperties.role === 'backup').length;
    await settings(two);
    await two.locator('[data-act=sync-on]').click();
    if (how === 'theirs') await run(page, `S => { S.txns[0].note = 'the synced one'; }`), await meet(page);
    await two.locator('#sy-' + how).click(); await typePass(two);
    await expect(two.locator('#toast')).toContainText('Syncing is on', { timeout: 15_000 });
    expect(await shops(two)).toEqual(ALL);
    expect(g.files.filter(f => f.appProperties.role === 'backup').length).toBe(kept + 1);
    expect(await see(two, 'S => S.txns[0].note')).toBe(how === 'both' ? 'only here' : 'the synced one');
  }
});

test('a change made just before the app was closed is not lost', async ({ page, two }) => {
  const g = await first(page); await second(two, g);
  await run(two, `S => { S.txns[0].note = 'theirs'; }`); await meet(two);
  g.fail = { status: 503 };
  await run(page, `S => { S.txns[1].note = 'just before closing'; }`);
  await reopen(page); g.fail = null;
  await meet(page); await meet(two);
  for (const p of [page, two]) expect(await see(p, 'S => [S.txns[0].note, S.txns[1].note]')).toEqual(['theirs', 'just before closing']);
});

test('work on screen is never interrupted by another device’s change', async ({ page, two }) => {
  const g = await first(page); await second(two, g);
  await run(two, `S => { S.txns[0].note = 'new'; }`); await meet(two);
  await settings(page); await page.locator('[data-act=change-pass]').click(); await page.locator('#ask1').fill('half typed');
  await page.waitForTimeout(1600); await call(page, 'now');
  expect(await see(page, 'S => S.txns[0].note')).toBeUndefined();
  expect(await status(page)).toBe('waiting'); // not Synced
  await expect(page.locator('#ask1')).toHaveValue('half typed');
  await page.locator('#ask-cancel').click();
  await expect.poll(() => see(page, 'S => S.txns[0].note'), { timeout: 20_000 }).toBe('new');
});

test('offline or a full Drive never shows as synced', async ({ page }) => {
  const g = await first(page);
  g.fail = { status: 403, body: { error: { errors: [{ reason: 'storageQuotaExceeded' }] } } };
  await run(page, `S => { S.txns[0].note = 'x'; }`); await call(page, 'now');
  expect(await status(page)).toBe('problem');
  await expect(page.locator('#syncrow')).toContainText('Drive is full');
  await page.route('https://www.googleapis.com/**', r => r.abort());
  await call(page, 'now');
  expect(await status(page)).toBe('offline');
});

test('files deleted in Drive are made again, with everything in them', async ({ page, two }) => {
  const g = await first(page); await second(two, g);
  await run(two, `S => { S.txns[0].note = 'kept'; }`); await meet(two); await meet(page);
  for (const f of syncs(g)) f.trashed = true;
  await meet(page);
  expect(syncs(g)).toHaveLength(2);
  g.files = g.files.filter(f => f.appProperties.role !== 'sync'); // gone from the bin as well
  await run(page, `S => { S.txns[1].note = 'later'; }`); await meet(page); await meet(two);
  expect(await see(two, 'S => S.txns.map(t => t.note || "")')).toEqual(['kept', 'later', '']);
  expect(syncs(g)).toHaveLength(4);
});

test('after a passphrase change, the other device asks for the new one', async ({ page, two }) => {
  const g = await first(page); await second(two, g); await meet(page);
  const NEW = 'a newer made up phrase';
  await settings(page); await page.locator('[data-act=change-pass]').click();
  await page.locator('#ask1').fill(NEW); await page.locator('#ask2').fill(NEW); await page.locator('#ask-ok').click();
  await expect(page.locator('#toast')).toContainText('other synced devices will ask', { timeout: 15_000 });
  await run(page, `S => { S.txns[0].note = 'after'; }`); await meet(page);
  await run(two, `S => { S.txns[1].note = 'meanwhile'; }`);
  await call(two, 'now');
  expect(await status(two)).toBe('passphrase');
  await two.locator('[data-go=overview]').first().dispatchEvent('click');
  await two.locator('#synccard [data-act=sync-pass]').click();
  await typePass(two); await expect(two.locator('#sheet-card')).toContainText('Nothing has changed', { timeout: 15_000 });
  await typePass(two, NEW);
  await expect(two.locator('#toast')).toContainText('Syncing again', { timeout: 15_000 });
  await meet(two); await meet(page);
  for (const p of [page, two]) expect(await see(p, 'S => [S.txns[0].note, S.txns[1].note]')).toEqual(['after', 'meanwhile']);
});

test('files from a newer version stop syncing and say so, but not the backups', async ({ page }) => {
  const g = await first(page);
  g.files.push({ ...syncs(g)[0], id: 'newer', text: 'unreadable', appProperties: { ...syncs(g)[0].appProperties, device: 'z', format: '99' } });
  const sent = g.sends;
  await run(page, `S => { S.txns[0].note = 'x'; }`); await call(page, 'now');
  expect(await status(page)).toBe('update'); expect(g.sends).toBe(sent);
  await expect(page.locator('#syncrow')).toContainText('newer version');
  await page.locator('[data-act=drive-backup]').click();
  await expect(page.locator('#toast')).toContainText('Backed up');
});

test('the wrong Google account sends nothing', async ({ page }) => {
  const g = await first(page); const sent = g.sends;
  await run(page, `S => { S.txns[0].note = 'x'; }`);
  g.email = 'someone.else@example.com';
  await call(page, 'now'); // the pass in use is already checked
  await page.evaluate(async () => { const s = await import('/js/store.js'); await s.saveDrive({ ...(await s.loadDrive()), token: 'pass9' }); });
  await run(page, `S => { S.txns[0].note = 'y'; }`);
  const had = g.sends; await reopen(page); await call(page, 'now');
  expect(g.sends).toBe(had); expect(await status(page)).not.toBe('synced');
  expect(sent).toBeLessThanOrEqual(had);
});

test('what syncing knows is encrypted on the device, never in a backup, and gone when syncing is off', async ({ page }) => {
  await first(page);
  const raw = () => page.evaluate(() => new Promise(res => { const r = indexedDB.open('muz-spend-analyser'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('sync'); q.onsuccess = () => res(q.result); }; }));
  expect(Object.keys(await raw()).filter(k => k !== 'z').sort()).toEqual(['ct', 'iv']);
  await page.locator('[data-act=drive-off]').click(); await page.locator('#c-yes').click();
  await expect(page.locator('#syncrow')).toContainText('Connect Google Drive first');
  expect(await raw()).toBeUndefined();
  expect(await shops(page)).toEqual(ALL);
});

test('back online, it tries again within seconds, even if the first try is too early', async ({ page }) => {
  const g = await first(page);
  await page.route('https://www.googleapis.com/**', r => r.abort());
  await run(page, `S => { S.txns[0].note = 'offline edit'; }`);
  await page.evaluate(() => dispatchEvent(new Event('online'))); // the connection isn't really there yet
  await expect.poll(() => status(page), { timeout: 15_000 }).toBe('offline');
  await page.waitForTimeout(4000);
  await google(page, g); // and now it is, with no further sign from the browser
  await expect.poll(() => status(page), { timeout: 15_000 }).toBe('synced');
});

test('it syncs when the browser goes on saying it is offline', async ({ page }) => {
  await first(page);
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false }); dispatchEvent(new Event('offline')); });
  await run(page, `S => { S.txns[0].note = 'x'; }`);
  await expect.poll(() => status(page), { timeout: 25_000 }).toBe('synced');
});

const runOut = page => page.evaluate(async () => { const s = await import('/js/store.js'); await s.saveDrive({ ...(await s.loadDrive()), token: '', expiresAt: 1, renewed: 0 }); await s.savePassTime({ until: 1, tried: 0 }); });
test('a renewal tried with no connection is tried again soon, without asking', async ({ page }) => {
  const g = await first(page);
  await runOut(page); await page.route('https://www.googleapis.com/**', r => r.abort());
  await reopen(page);
  await page.waitForTimeout(16_000); // long enough untouched for one try
  expect(await status(page)).not.toBe('sign-in');
  await google(page, g);
  await expect.poll(() => g.log.at(-1), { timeout: 45_000 }).toBe('silent');
  await opened(page);
  await expect.poll(() => status(page), { timeout: 20_000 }).toBe('synced');
});

const lockOn = page => page.evaluate(async () => { const { _test } = await import('/js/app.js'); await (await import('/js/store.js')).disableDevice(); _test.state().settings.lockChoice = 'on'; await _test.persist(); });
const passTime = (page, t) => page.evaluate(async t => (await import('/js/store.js')).savePassTime(t), t);
const unlock = async page => { await page.locator('#p1').fill(PASS); await page.locator('[data-act=unlock]').click(); await expect(page.locator('#app')).toBeVisible(); };

test('unlocking straight away doesn’t stop the sign-in being renewed', async ({ page }) => {
  const g = await first(page);
  await lockOn(page); await page.reload(); await unlock(page);
  await runOut(page);
  // A phone's connection takes a moment after it wakes.
  await page.route('**/generate_204', async r => { await new Promise(f => setTimeout(f, 700)); await r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } }).catch(() => {}); });
  await page.locator('#lockbtn').click();
  await page.waitForTimeout(250); await page.mouse.click(5, 5); // the user is already tapping
  await expect.poll(() => g.log.at(-1), { timeout: 8_000 }).toBe('silent');
  await unlock(page);
  await expect.poll(() => status(page), { timeout: 20_000 }).toBe('synced');
});

test('a sign-in with little time left is renewed at the lock screen, and a fresh one isn’t', async ({ page }) => {
  const g = await first(page); await lockOn(page);
  await passTime(page, { until: Date.now() + 40 * 60e3, tried: 0 });
  await page.reload(); await expect(page.locator('#p1')).toBeVisible(); await page.waitForTimeout(1000);
  expect(g.log).toEqual(['asked']);
  await passTime(page, { until: Date.now() + 20 * 60e3, tried: 0 });
  await page.reload();
  await expect.poll(() => g.log.at(-1), { timeout: 8_000 }).toBe('silent');
  await unlock(page);
});

test('with no connection the lock screen still comes up', async ({ page }) => {
  await first(page); await lockOn(page); await runOut(page);
  await page.route('https://www.googleapis.com/**', () => {}); // never answers
  await page.reload();
  await expect(page.locator('#p1')).toBeVisible({ timeout: 6_000 });
  await unlock(page);
});

test('with the passphrase lock on, the sign-in is renewed at the lock screen', async ({ page }) => {
  const g = await first(page);
  await lockOn(page);
  expect(await page.evaluate(async () => Object.keys(await (await import('/js/store.js')).loadPassTime()).sort())).toEqual(['tried', 'until']); // readable while locked, so only times
  await runOut(page);
  await page.reload();
  await expect.poll(() => g.log.at(-1), { timeout: 10_000 }).toBe('silent');
  await expect(page.locator('#p1')).toBeVisible();
  expect(page.url()).not.toContain('pass');
  await page.locator('#p1').fill(PASS); await page.locator('[data-act=unlock]').click();
  await expect(page.locator('#app')).toBeVisible();
  await expect.poll(() => status(page), { timeout: 20_000 }).toBe('synced');
  // If Google won't, the lock screen comes up as usual, and the app asks once it is open.
  g.refuse = 'interaction_required'; await runOut(page);
  await page.reload();
  await expect.poll(() => g.log.length, { timeout: 10_000 }).toBe(3);
  await expect(page.locator('#p1')).toBeVisible();
  await page.locator('#p1').fill(PASS); await page.locator('[data-act=unlock]').click();
  await expect.poll(() => status(page), { timeout: 20_000 }).toBe('sign-in');
  await settings(page); await expect(page.locator('#syncrow')).toContainText('couldn’t renew it by itself');
});
