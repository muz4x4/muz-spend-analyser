// Google Drive backup, against a stand-in for Google that keeps files in memory.
import { test, expect, setUp, reopen, opened, txns, THREE, PASS } from './helpers.js';

const EMAIL = 'made.up@example.com';
async function google(page, g = { files: [], email: EMAIL, refuse: '', n: 0, log: [] }) {
  await page.route('https://accounts.google.com/**', r => {
    const q = new URL(r.request().url()).searchParams;
    g.log.push(q.get('prompt') === 'none' ? 'silent' : 'asked'); g.scope = q.get('scope');
    const back = g.refuse ? { error: g.refuse } : { access_token: 'pass' + ++g.n, expires_in: '3600', scope: g.scope };
    // Playwright can't stand in for a redirect in Safari's engine, so this page sends the browser back instead.
    const to = q.get('redirect_uri') + '#' + new URLSearchParams({ state: q.get('state'), ...back });
    return r.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(to)})</script>` });
  });
  await page.route('https://www.googleapis.com/**', async r => {
    const q = r.request(), u = new URL(q.url()), id = /files\/([^/]+)$/.exec(u.pathname)?.[1];
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    const send = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body) });
    if (q.method() === 'OPTIONS' || u.pathname === '/generate_204') return r.fulfill({ status: 204, headers: cors });
    if (g.fail) return send(g.fail.body || {}, g.fail.status);
    if (u.pathname.endsWith('/about')) return send({ user: { emailAddress: g.email } });
    const show = ({ text, trashed, ...f }) => ({ ...f, size: String(text?.length || 0) });
    if (q.method() === 'PATCH') { g.files.find(f => f.id === id).trashed = JSON.parse(q.postData()).trashed; return send({ id }); }
    if (q.method() === 'POST') {
      const up = u.pathname.startsWith('/upload'), parts = up ? q.postData().split(/\r\n--part-[^\r]+/) : null;
      const meta = JSON.parse(up ? parts[0].split('\r\n\r\n')[1] : q.postData());
      const f = { ...meta, id: 'f' + g.files.length, createdTime: new Date(Date.now() + g.files.length).toISOString(), text: up ? parts[1].split('\r\n\r\n')[1] : undefined };
      g.files.push(f); return send(show(f));
    }
    if (id) return send(g.files.find(f => f.id === id).text);
    return send({ files: g.files.filter(f => !f.trashed).map(show) });
  });
  return g;
}
const kept = g => g.files.filter(f => f.appProperties.role === 'backup' && !f.trashed);
const settings = page => page.locator('[data-go=settings]').first().dispatchEvent('click');
async function connect(page) {
  await settings(page);
  await page.locator('[data-act=drive-connect]').click();
  await page.locator('#pv1').fill(PASS);
  await page.locator('#pv-ok').click();
}
const edit = (page, text) => page.evaluate(async t => { const { _test } = await import('/js/app.js'); _test.state().txns[0].desc = t; await _test.persist(); }, text);
const drive = (page, what, ...a) => page.evaluate(async ([w, a]) => (await import('/js/drive.js'))[w](...a), [what, a]);

test('connecting makes an encrypted backup that the passphrase opens', async ({ page }) => {
  await setUp(page); const g = await google(page);
  await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up to Google Drive');
  await expect(page.locator('#driverow')).toContainText('Everything is backed up');
  expect(page.url()).not.toContain('pass1');
  expect(g.scope).toBe('https://www.googleapis.com/auth/drive.file');
  expect(kept(g)).toHaveLength(1);
  const { text } = kept(g)[0];
  expect(text).not.toMatch(/MADE UP|pass1|made\.up/);
  const back = await page.evaluate(async ([t, p]) => (await import('/js/store.js')).importBackup(t, p), [text, PASS]);
  expect(back.data.txns.map(t => t.desc)).toEqual(THREE);
  expect(JSON.stringify(back.data)).not.toMatch(/pass1|made\.up|access_token/);
});

test('the wrong passphrase connects nothing', async ({ page }) => {
  await setUp(page); const g = await google(page);
  await settings(page);
  await page.locator('[data-act=drive-connect]').click();
  await page.locator('#pv1').fill('wrong phrase'); await page.locator('#pv-ok').click();
  await expect(page.locator('#pverr')).toContainText('Nothing has been connected');
  expect(g.log).toEqual([]);
});

test('the sign-in and backup key are saved only in encrypted form', async ({ page }) => {
  await setUp(page); await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  const raw = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('muz-spend-analyser'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('drive'); q.onsuccess = () => res(q.result); }; }));
  expect(Object.keys(raw).sort()).toEqual(['ct', 'iv']);
  expect(await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]))).not.toContain('pass1');
});

test('a change is backed up by itself, and replaces the same day’s automatic one', async ({ page }) => {
  test.setTimeout(90_000);
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  await edit(page, 'CHANGE ONE');
  await expect.poll(() => kept(g).length, { timeout: 35_000 }).toBe(2);
  await page.evaluate(async () => { const { _test } = await import('/js/app.js'); _test.state().settings.changed = new Date(Date.now() - 60e3).toISOString(); });
  await expect.poll(() => g.files.filter(f => f.trashed).length, { timeout: 15_000 }).toBe(1);
  expect(kept(g)).toHaveLength(2);              // the one by hand, and the newest automatic one
  expect(kept(g)[0].appProperties.auto).toBeUndefined();
});

test('it keeps the newest 7 from this device and never touches another device’s', async ({ page }) => {
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  g.files.push({ id: 'other', name: 'x', createdTime: '2020-01-01T00:00:00Z', text: '{}', appProperties: { app: 'muz-spend-analyser', role: 'backup', device: 'another' } });
  for (let i = 0; i < 8; i++) await drive(page, 'backUp');
  expect(kept(g).filter(f => f.id !== 'other')).toHaveLength(7);
  expect(kept(g).map(f => f.id)).toContain('other');
  expect(g.files.find(f => f.name.startsWith('muz-spend-backup')).trashed).toBe(true); // the oldest went
});

test('a failed backup is never shown as done, and no old one goes', async ({ page }) => {
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  await edit(page, 'NOT BACKED UP');
  g.fail = { status: 403, body: { error: { errors: [{ reason: 'storageQuotaExceeded' }] } } };
  await page.locator('[data-act=drive-backup]').click();
  await expect(page.locator('#toast')).toContainText('Drive is full');
  await expect(page.locator('#driverow')).toContainText('Drive is full');
  await expect(page.locator('#driverow')).not.toContainText('Everything is backed up');
  g.fail = null;
  expect(kept(g)).toHaveLength(1);
  await page.locator('[data-act=drive-backup]').click();
  await expect(page.locator('#driverow')).toContainText('Everything is backed up');
});

test('restoring from Drive brings the data back, also on a second device with its own passphrase', async ({ page, browser }) => {
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  const two = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await two.goto(new URL('/index.html', page.url()).href);
  const other = 'another made up phrase';
  await two.locator('[data-act=gate-start]').click();
  await two.locator('#p1').fill(other); await two.locator('#p2').fill(other); await two.locator('[data-act=create]').click();
  await two.locator('#p-written').check(); await two.locator('[data-act=gate-continue]').click();
  await opened(two);
  await google(two, g);
  await settings(two);
  await two.locator('[data-act=drive-connect]').click();
  await two.locator('#pv1').fill(other); await two.locator('#pv-ok').click();
  await expect(two.locator('#sheet-card')).toContainText('already has backups');
  await two.locator('[data-act=drive-pick]').first().click();
  await two.locator('#sheet-card input[type=password]').fill(PASS);
  await two.locator('#sheet-card .primary').click();
  await expect(two.locator('#sheet-card')).toContainText('3 transactions');
  await two.locator('#sheet-card .btns button').last().click();
  await expect(two.locator('#toast')).toContainText('Backup restored');
  expect(await txns(two)).toEqual(THREE);
  await two.context().close();
});

test('signing in to a different account sends nothing', async ({ page }) => {
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  g.email = 'someone.else@example.com';
  await edit(page, 'FOR THE RIGHT ACCOUNT');
  await drive(page, 'signIn', 'backup').catch(() => {});
  await expect(page.locator('#sheet-card')).toContainText('Nothing was sent');
  expect(g.files.filter(f => f.text)).toHaveLength(1);
});

test('when the sign-in has run out, it is renewed quietly, or the app asks', async ({ page }) => {
  test.setTimeout(120_000);
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  await page.locator('[data-go=overview]').first().dispatchEvent('click');
  const runOut = () => page.evaluate(async () => { const s = await import('/js/store.js'); await s.saveDrive({ ...(await s.loadDrive()), token: '', renewed: 0 }); });
  await runOut(); await edit(page, 'LATER CHANGE'); await reopen(page);
  await expect.poll(() => kept(g).length, { timeout: 40_000 }).toBe(2);
  expect(g.log).toEqual(['asked', 'silent']);
  g.refuse = 'interaction_required';
  await runOut(); await edit(page, 'EVEN LATER'); await reopen(page);
  await expect(page.getByText('Sign in to Google to keep backing up')).toBeVisible({ timeout: 40_000 });
  g.refuse = '';
  await page.locator('[data-act=drive-signin]').click();
  await expect.poll(() => kept(g).length, { timeout: 10_000 }).toBe(3);
});

test('a new passphrase is used for later backups, and disconnecting forgets the sign-in', async ({ page }) => {
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  await page.evaluate(async () => { const s = await import('/js/store.js'); await s.changePassphrase('a newer made up phrase'); await (await import('/js/drive.js')).passphraseChanged('a newer made up phrase'); });
  await drive(page, 'backUp');
  const opens = p => page.evaluate(async ([t, p]) => (await import('/js/store.js')).importBackup(t, p).then(() => true, () => false), [kept(g).at(-1).text, p]);
  expect(await opens('a newer made up phrase')).toBe(true);
  expect(await opens(PASS)).toBe(false);
  await page.locator('[data-act=drive-off]').click();
  await page.locator('#sheet-card .btns button').last().click();
  await expect(page.locator('#driverow')).toContainText('Off.');
  expect(Object.keys(await page.evaluate(async () => (await import('/js/store.js')).loadDrive()))).toEqual(['device']);
  expect(kept(g)).toHaveLength(2);
});

test('an answer from Google that the app didn’t ask for is ignored', async ({ page }) => {
  await setUp(page);
  await page.goto('/index.html?x=1#state=made-up&access_token=stolen&scope=https://www.googleapis.com/auth/drive.file');
  await opened(page);
  expect(page.url()).not.toContain('stolen');
  expect(await page.evaluate(async () => (await import('/js/drive.js')).isOn())).toBe(false);
});

test('a backup cut off part way is noticed and made again', async ({ page }) => {
  await setUp(page); const g = await google(page); await connect(page);
  await expect(page.locator('#toast')).toContainText('Backed up');
  await page.evaluate(async () => { const s = await import('/js/store.js'); await s.saveDrive({ ...(await s.loadDrive()), unfinished: true }); });
  await page.reload();
  await expect(page.locator('#toast')).toContainText('was interrupted');
  await expect.poll(() => kept(g).length, { timeout: 15_000 }).toBe(2);
});
