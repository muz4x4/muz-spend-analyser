// Release checks: versions match, and every file the app needs is on the offline list.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const root = new URL('..', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const ver = f => /const VERSION = '([^']+)'/.exec(read(f))[1], problems = [];
if (ver('js/app.js') !== ver('sw.js')) problems.push(`js/app.js is v${ver('js/app.js')} but sw.js is v${ver('sw.js')}. Installed copies would not update.`);
const list = [...read('sw.js').matchAll(/'(?:\.\/)?([\w./-]+\.\w+)'/g)].map(m => m[1]);
for (const f of readdirSync(new URL('js/', root))) if (f.endsWith('.js') && !list.includes('js/' + f)) problems.push(`js/${f} is missing from ASSETS in sw.js, so the app would break offline.`);
for (const f of list) if (f.includes('.') && /\.(js|mjs|css|html|json|png|webmanifest|woff2?)$/.test(f) && !existsSync(new URL(f, root))) problems.push(`sw.js lists ${f}, which does not exist.`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('Release checks passed: v' + ver('js/app.js'));
