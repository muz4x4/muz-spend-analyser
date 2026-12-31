// The version in this folder, for tests that publish a newer one.
import { readFileSync } from 'node:fs';
export const VERSION = /const VERSION = '([^']+)'/.exec(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'))[1];
