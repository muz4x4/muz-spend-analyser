// A stand-in for Google that keeps files in memory.
import { createHash } from 'node:crypto';

const EMAIL = 'made.up@example.com';
export async function google(page, g = { files: [], email: EMAIL, refuse: '', n: 0, log: [] }) {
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
    const show = ({ text, trashed, ...f }) => ({ ...f, size: String(text?.length || 0), md5Checksum: text && createHash('md5').update(text).digest('hex') });
    const up = u.pathname.startsWith('/upload'), parts = up ? q.postData().split(/\r\n--part-[^\r]+/) : null;
    const sent = () => ({ ...JSON.parse(up ? parts[0].split('\r\n\r\n')[1] : q.postData()), ...(up ? { text: parts[1].split('\r\n\r\n')[1] } : {}), modifiedTime: new Date().toISOString() });
    if (up) g.sends = (g.sends || 0) + 1;
    if (q.method() === 'PATCH') { const f = g.files.find(f => f.id === id); if (!f) return send({}, 404); Object.assign(f, sent()); return send(show(f)); }
    if (q.method() === 'POST') { const f = { ...sent(), id: 'f' + g.files.length, createdTime: new Date(Date.now() + g.files.length).toISOString() }; g.files.push(f); return send(show(f)); }
    if (id) return send(g.files.find(f => f.id === id).text);
    return send({ files: g.files.filter(f => !f.trashed).map(show) });
  });
  return g;
}
