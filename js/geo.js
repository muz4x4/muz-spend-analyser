// Where spending happened, offline: town names on card purchases matched to a list of
// Australian places (data/places.txt, from GeoNames, CC BY 4.0), then distance from home.
// Nothing here uses the network apart from loading the app's own places file.

let PLACES = null; // Map normalised name -> [{ name, st, lat, lon }]
let BYLEN = null;  // word count -> sorted names, for cut-off town names ("NAMBUCCA HEA")

const nm = s => String(s || '').toUpperCase().replace(/'/g, '').replace(/[^A-Z]/g, ' ').replace(/\s+/g, ' ').trim();
const ABBR = { MT: 'MOUNT', STH: 'SOUTH', NTH: 'NORTH', PT: 'PORT', ST: 'SAINT', CK: 'CREEK', BCH: 'BEACH', HTS: 'HEIGHTS', WTRS: 'WATERS', HD: 'HEADS', HDS: 'HEADS' };
// Words that are part of a longer place name, never a place on their own.
const PART = new Set(['MOUNT', 'PORT', 'POINT', 'NORTH', 'SOUTH', 'EAST', 'WEST', 'UPPER', 'LOWER', 'LAKE', 'LAKES', 'CAPE', 'GLEN', 'NEW', 'SAINT', 'BEACH', 'CREEK', 'HEADS', 'BAY', 'PARK', 'HILL', 'HILLS', 'WATER', 'WATERS', 'RIVER', 'ISLAND', 'VALE', 'VALLEY', 'GARDENS', 'HEIGHTS', 'DOWNS', 'CENTRAL', 'STATION', 'CENTRE', 'PLAZA', 'SHOP', 'STORE', 'MARKET', 'HOTEL']);
const DROP = new Set(['CIT', 'CITY', 'CBD', 'AU', 'AUS', 'AUST', 'AUSTRALIA', 'QLD', 'NSW', 'VIC', 'TAS', 'ACT']);
// Everyday words that a cut-off shop name can look like ("KITCHE" is not Kitchener, "AUSTRALI" is not Australind).
const COMMON = ['KITCHEN', 'AUSTRALIA', 'AUSTRALIAN', 'VINEYARD', 'VINEYARDS', 'ELIZABETH', 'GEORGE', 'QUEEN', 'QUEENS', 'VICTORIA', 'ALBERT', 'EDWARD', 'WILLIAM', 'MARGARET', 'CHARLOTTE', 'ADELAIDE', 'BRUNSWICK', 'WICKHAM', 'CREEK', 'HOSPITALITY', 'ENTERPRISES', 'INTERNATIONAL', 'NATIONAL', 'SERVICES', 'SOLUTIONS', 'SUPPLIES', 'RESTAURANT', 'BAKERY', 'BREWERY', 'BREWING', 'GARDENS', 'CENTRE', 'CENTER', 'STATION', 'HOLDINGS', 'TRADING', 'ESPRESSO', 'COFFEE', 'MARKET', 'MARKETS', 'PHARMACY', 'CHEMIST', 'HOTEL', 'TAVERN', 'PARKING', 'PETROLEUM', 'MEDICAL', 'DENTAL', 'CLINIC', 'TOURIST', 'CARAVAN', 'SUPERMARKET', 'GROCERIES', 'LIQUOR', 'CELLARS', 'FITNESS', 'PLUMBING', 'ELECTRICAL', 'AUTOMOTIVE', 'MOTORS', 'OUTDOORS', 'CAMPING', 'FISHING', 'MARINE', 'BOUTIQUE', 'FASHION', 'STUDIO', 'GALLERY', 'SCHOOL', 'COLLEGE', 'CHURCH', 'COUNCIL', 'GOVERNMENT', 'PACIFIC', 'PLAZA', 'SQUARE', 'STREET', 'HIGHWAY'];
const ONLINE = /\.COM|\.NET|WWW|HTTP|ONLINE|INTERNET|PAYPAL|AMAZON|EBAY|APPLE\.|GOOGLE|NETFLIX|SPOTIFY|UBER|DOORDASH|MENULOG|AIRBNB|BOOKING|EXPEDIA|STARLINK/;

export async function loadPlaces() {
  if (PLACES) return true;
  const res = await fetch('data/places.txt');
  if (!res.ok) throw new Error('Could not load the list of places.');
  const txt = await res.text();
  PLACES = new Map();
  for (const line of txt.split('\n')) {
    if (!line || line[0] === '#') continue;
    const [name, st, lat, lon] = line.split('|');
    const k = nm(name);
    if (!PLACES.has(k)) PLACES.set(k, []);
    PLACES.get(k).push({ name, st, lat: +lat, lon: +lon });
    // Statements shorten "Kingston South East" to "Kingston SE".
    const short = k.replace(/ SOUTH EAST$/, ' SE').replace(/ NORTH EAST$/, ' NE').replace(/ SOUTH WEST$/, ' SW').replace(/ NORTH WEST$/, ' NW');
    if (short !== k) { if (!PLACES.has(short)) PLACES.set(short, []); PLACES.get(short).push({ name, st, lat: +lat, lon: +lon }); }
    // "IKEA LOGAN" means Logan City.
    const city = k.replace(/ CITY$/, '');
    if (city !== k && city.length >= 4) { if (!PLACES.has(city)) PLACES.set(city, []); PLACES.get(city).push({ name, st, lat: +lat, lon: +lon }); }
  }
  BYLEN = new Map();
  for (const k of PLACES.keys()) { const n = k.split(' ').length; if (!BYLEN.has(n)) BYLEN.set(n, []); BYLEN.get(n).push(k); }
  for (const l of BYLEN.values()) l.sort();
  return true;
}
export const placesReady = () => !!PLACES;

/** All the places with names starting with some text (for choosing home). */
export function searchPlaces(q, max = 12) {
  if (!PLACES) return [];
  const k = nm(q);
  if (k.length < 2) return [];
  const out = [];
  for (const [name, list] of PLACES) if (name.startsWith(k)) for (const p of list) out.push(p);
  return out.sort((a, b) => a.name.length - b.name.length).slice(0, max);
}

function startsWithUnique(prefix, minWords) {
  let found = null;
  for (const [n, list] of BYLEN) {
    if (n < minWords) continue;
    // binary search for the first name >= prefix
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < prefix) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < list.length && list[i].startsWith(prefix); i++) {
      const rest = list[i].slice(prefix.length);
      if (rest.length > 6 || rest.includes(' ')) continue; // a cut-off name loses only the end of its last word
      if (found && found !== list[i]) return null;
      found = list[i];
    }
  }
  return found;
}

/** The place name a card purchase was made in, from its statement text, or null. */
export function townKey(lines) {
  if (!PLACES) return null;
  const text = (lines || []).join(' ');
  if (ONLINE.test(text.toUpperCase())) return null;
  let w = nm(text).split(' ').filter(Boolean);
  while (w.length && DROP.has(w[w.length - 1])) w.pop();
  w = w.map(x => ABBR[x] || x);
  for (const n of [3, 2, 1]) {
    if (w.length < n) continue;
    const c = w.slice(-n).join(' ');
    if (c.length < 3 || (n === 1 && PART.has(c))) continue;
    if (PLACES.has(c)) return c;
    const last = w[w.length - 1];
    if ((n >= 2 && last.length >= 2) || (n === 1 && c.length >= 5 && !COMMON.some(x => x !== c && x.startsWith(c)))) {
      const m = startsWithUnique(c, n);
      if (m) return m;
    }
  }
  return null;
}

/** Kilometres between two points. */
export function km(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const dayN = iso => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);

const isCard = t => t._d && t._d.kind === 'card';

// Overseas card spending: ING shows "Foreign currency amount NZD 80.00". The country comes from the currency.
const FX_RE = /FOREIGN\s+CURRENCY\s+AMOUNT\s*:?\s*([A-Z]{3})\b/;
const COUNTRY = { NZD: 'New Zealand', USD: 'United States', GBP: 'United Kingdom', EUR: 'Europe', JPY: 'Japan', CAD: 'Canada', SGD: 'Singapore',
  HKD: 'Hong Kong', IDR: 'Indonesia', THB: 'Thailand', FJD: 'Fiji', VND: 'Vietnam', MYR: 'Malaysia', PHP: 'Philippines', CNY: 'China',
  KRW: 'South Korea', INR: 'India', CHF: 'Switzerland', XPF: 'New Caledonia', VUV: 'Vanuatu', WST: 'Samoa', TOP: 'Tonga', PGK: 'Papua New Guinea',
  NOK: 'Norway', SEK: 'Sweden', DKK: 'Denmark', ISK: 'Iceland', ZAR: 'South Africa', MXN: 'Mexico', AED: 'United Arab Emirates', TWD: 'Taiwan',
  KHR: 'Cambodia', LKR: 'Sri Lanka', NPR: 'Nepal', CZK: 'Czech Republic', HUF: 'Hungary', PLN: 'Poland', TRY: 'Turkey', EGP: 'Egypt', ARS: 'Argentina',
  BRL: 'Brazil', CLP: 'Chile', PEN: 'Peru', COP: 'Colombia', MOP: 'Macau', MVR: 'Maldives', XCD: 'Caribbean' };
export const OVERSEAS_KM = 99999;
/** The currency of an overseas card purchase, or null. */
export function fxOf(t) {
  const m = FX_RE.exec((t.lines || []).join(' ').toUpperCase());
  return m && m[1] !== 'AUD' ? m[1] : null;
}

/**
 * Give located transactions t._loc = { name, st, lat, lon, km } (km from the nearest home place).
 * A name used in several states (Paddington, Milton) is matched to the one nearest the other
 * places spent at the same day or either side, or else nearest home.
 */
export function locate(txns, homes) {
  if (!PLACES) return;
  const keyed = [];
  for (const t of txns) {
    t._loc = null; t._online = false;
    if (t.cents >= 0 || !isCard(t)) continue;
    t._online = ONLINE.test((t.lines || []).join(' ').toUpperCase()); // online shops show a head-office city, not where you were
    const cur = fxOf(t);
    if (cur) {
      // Paid in another currency at a shop that isn't online: you were overseas. Online ones (subscriptions, bookings) are not a place.
      if (!t._online) t._loc = { name: COUNTRY[cur] || `Overseas (${cur})`, st: '', km: OVERSEAS_KM, overseas: cur };
      continue;
    }
    const k = townKey(t.lines);
    if (k) keyed.push([t, k]);
  }
  const known = []; // [day, place] for names with one place only
  for (const [t, k] of keyed) { const l = PLACES.get(k); if (l.length === 1) known.push([dayN(t.pdate || t.date), l[0]]); }
  known.sort((a, b) => a[0] - b[0]);
  const near = d => {
    let lo = 0, hi = known.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (known[mid][0] < d - 1) lo = mid + 1; else hi = mid; }
    const pts = [];
    for (let i = lo; i < known.length && known[i][0] <= d + 1; i++) pts.push(known[i][1]);
    return pts;
  };
  const dist = p => (homes.length ? Math.min(...homes.map(h => km(h, p))) : null);
  for (const [t, k] of keyed) {
    const list = PLACES.get(k);
    let p = list[0];
    if (list.length > 1) {
      // Two or more other places that day (or either side) decide it; otherwise the one nearest home.
      const ctx = near(dayN(t.pdate || t.date));
      const score = c => (ctx.length >= 2 ? Math.min(...ctx.map(x => km(x, c))) : (homes.length ? dist(c) : 0));
      p = list.reduce((best, c) => (score(c) < score(best) ? c : best), list[0]);
    }
    const d = dist(p);
    t._loc = { name: p.name, st: p.st, lat: p.lat, lon: p.lon, km: d == null ? null : Math.round(d) };
  }
}

/** One payee at one place: chains like Woolworths are counted per town. */
export const regKey = t => `${t._d.mkey}|${t._loc ? t._loc.name : ''}`;
/** Payees you pay most months (3 or more of any 4 months in a row): bills, your local bar. Never a sign of a trip. Returns a set of regKey. */
export function regularPayees(txns) {
  const months = new Map();
  for (const t of txns) {
    if (t.cents >= 0 || !t._d) continue;
    const k = regKey(t), [y, m] = (t.pdate || t.date).split('-').map(Number);
    if (!months.has(k)) months.set(k, new Set());
    months.get(k).add(y * 12 + m);
  }
  const out = new Set();
  for (const [k, ms] of months) {
    if (ms.size < 3) continue;
    const l = [...ms].sort((a, b) => a - b);
    for (let i = 0; i + 2 < l.length; i++) if (l[i + 2] - l[i] <= 3) { out.add(k); break; }
  }
  return out;
}

/** Best guess of home: the place with card spending on the most different days. */
export function guessHome(txns) {
  const days = new Map();
  for (const t of txns) {
    if (!t._loc) continue;
    const k = `${t._loc.name}|${t._loc.st}`;
    if (!days.has(k)) days.set(k, { p: t._loc, d: new Set() });
    days.get(k).d.add(t.pdate || t.date);
  }
  const best = [...days.values()].sort((a, b) => b.d.size - a.d.size)[0];
  return best ? { name: best.p.name, st: best.p.st, lat: best.p.lat, lon: best.p.lon } : null;
}

/**
 * Trips found from where you spent: card spending at least `far` km from home on at least
 * `minDays` days. Stops in a row join into one trip unless you spent near home in between.
 * The day before and after count if you spent at least `near` km away (the drive there and back).
 */
/**
 * Trips from where you spent. A trip is spending `far` km or more from home (or overseas) on `minDays` or more days.
 * It continues until spending that shows you were home (an in-person category, such as fuel or groceries, within
 * `near` km: `isHome`) or until `maxGap` days in a row with no spending away.
 */
export function findTrips(txns, { far = 100, minDays = 2, near = 30, maxGap = 5, isHome = () => true } = {}) {
  const days = new Map(), reg = regularPayees(txns);
  // One overseas purchase on its own (a deposit paid before you go) isn't being there: it needs another within a day.
  const fxDay = new Map();
  for (const t of txns) if (t._loc?.overseas && t._class === 'living') { const d = dayN(t.pdate || t.date); fxDay.set(d, (fxDay.get(d) || 0) + 1); }
  const fxNear = d => (fxDay.get(d - 1) || 0) + (fxDay.get(d) || 0) + (fxDay.get(d + 1) || 0);
  for (const t of txns) {
    if (!t._loc || t._loc.km == null || t._class !== 'living') continue;
    // Payees you pay most months never make a trip, but your regular local shop is the best sign you were home.
    if (reg.has(regKey(t)) && !(t._loc.km < near && isHome(t))) continue;
    const d = dayN(t.pdate || t.date);
    if (t._loc.overseas && fxNear(d) < 2) continue;
    if (!days.has(d)) days.set(d, { far: 0, home: 0, mid: 0, spend: 0, towns: new Map(), iso: t.pdate || t.date });
    const x = days.get(d);
    if (t._loc.km >= far) { x.far++; x.spend -= t.cents; x.towns.set(t._loc.name, (x.towns.get(t._loc.name) || 0) - t.cents); if (t._loc.overseas) (x.countries ||= new Set()).add(t._loc.name); }
    else if (t._loc.km < near) { if (isHome(t)) x.home++; }
    else x.mid++;
  }
  const farDays = [...days.entries()].filter(([, x]) => x.far).map(([d]) => d).sort((a, b) => a - b);
  const homeDays = new Set([...days.entries()].filter(([, x]) => x.home && !x.far).map(([d]) => d));
  const runs = [];
  let cur = null;
  for (const d of farDays) {
    let joined = false;
    if (cur && d - cur.end - 1 < maxGap) { // fewer than maxGap empty days in between
      joined = true;
      for (let g = cur.end + 1; g < d; g++) if (homeDays.has(g)) { joined = false; break; }
    }
    if (joined) { cur.end = d; cur.n++; } else { cur = { start: d, end: d, n: 1 }; runs.push(cur); }
  }
  const out = [];
  for (const r of runs) {
    if (r.n < minDays) continue;
    const b = days.get(r.start - 1), a = days.get(r.end + 1);
    if (b && b.mid) r.start--;
    if (a && a.mid) r.end++;
    const towns = new Map(), countries = new Set();
    let spend = 0;
    for (let d = r.start; d <= r.end; d++) {
      const x = days.get(d);
      if (!x) continue;
      spend += x.spend;
      for (const [n, c] of x.towns) towns.set(n, (towns.get(n) || 0) + c);
      for (const c of x.countries || []) countries.add(c);
    }
    // Overseas trips are named by country only (an Australian town on the same dates is usually a head office).
    const top = [...towns.entries()].filter(([n]) => !countries.size || countries.has(n)).sort((x, y) => y[1] - x[1]).map(([n]) => n);
    const iso = d => new Date(d * 86400000).toISOString().slice(0, 10);
    out.push({ start: iso(r.start), end: iso(r.end), days: r.end - r.start + 1, spend, towns: top, name: top.slice(0, 2).join(' & ') || 'Trip' });
  }
  return out;
}
