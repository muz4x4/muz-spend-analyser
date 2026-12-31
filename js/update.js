// Gets new versions and switches to them by itself at a quiet moment. Saved data is never touched.
//
// The browser alone isn't enough: an iPhone or iPad that has slept can miss that a version arrived, or sit on a
// download that never ends. So this also reads the published version number, asks the service worker in use what
// it can see, and as a last resort opens the app afresh. The same approach as Muz Portfolio.
const CHECK_EVERY = 30 * 60e3, LOOK_EVERY = 2e3, IDLE = 10e3, SLOW = 60e3, ANSWER = 10e3, TAKE_OVER = 3e3, REOPEN_GAP = 10 * 60e3;
const FROM = 'muz-spend:reopened-from', AT = 'muz-spend:reopened-at'; // kept only until the app is closed

const sw = navigator.serviceWorker;
const usable = !!sw && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname));
/** The answer, or undefined if it fails or takes too long. A phone that has slept may never answer. */
const within = (ms, p) => new Promise(res => { setTimeout(res, ms); Promise.resolve(p).then(res, () => res()); });
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;

async function published() {
  try {
    const r = await fetch('sw.js', { cache: 'no-store', signal: AbortSignal.timeout(ANSWER) });
    return /const VERSION = '([\d.]+)'/.exec(await r.text())?.[1] || null;
  } catch { return null; }
}

/** Moves to a version that has already downloaded before anything is shown. True if the page is about to reload. */
export async function switchBeforeStart() {
  if (!usable || !sw.controller) return false;
  const waiting = (await within(TAKE_OVER, sw.getRegistration()))?.waiting;
  if (!waiting) return false;
  const done = await within(TAKE_OVER, new Promise(res => {
    sw.addEventListener('controllerchange', () => res(true), { once: true });
    waiting.postMessage('skipWaiting');
  }));
  if (done) location.reload();
  return !!done;
}

/**
 * holding() says what a switch would interrupt, or '' if nothing. show(state) is called every time it may have changed:
 * { stage: 'current' | 'downloading' | 'ready', version, held, stuck }. leaving() is called just before the app reloads.
 */
export function startUpdates({ version, holding, show, leaving }) {
  let reg = null, stage = 'current', next = null, since = 0, lastTouch = Date.now();
  let cutOff = 0;           // when a newer version was first seen that the browser hasn't brought
  let unseen = false;       // it has arrived, but only the worker in use can see it
  let switching = false;
  const reopenedFrom = () => sessionStorage.getItem(FROM) === version;
  const tell = () => show({ stage, version: next, held: stage === 'ready' ? holding() : '', stuck: stage !== 'current' && Date.now() - since > SLOW && reopenedFrom() });

  function set(s) {
    if (s === stage) return;
    stage = s; since = Date.now(); tell();
    if (s === 'ready') published().then(v => { if (v) { next = v; tell(); } });
  }
  function reopen() {
    switching = true;
    leaving();
    sessionStorage.setItem(FROM, version); sessionStorage.setItem(AT, Date.now());
    location.reload();
  }
  async function switchNow() {
    if (switching) return;
    switching = true;
    leaving();
    if (reg?.waiting) reg.waiting.postMessage('skipWaiting');
    else if (unseen) sw.controller?.postMessage('passOnSkipWaiting');
    else {
      // Opening afresh didn't bring it last time, so let go of the stored copy and load from the web. Needs the internet.
      if (cutOff && reopenedFrom() && await published()) await within(ANSWER, reg?.unregister());
      return reopen();
    }
    setTimeout(reopen, TAKE_OVER); // in case it doesn't take over
  }
  async function askWorker() {
    if (!sw.controller) return false;
    const { port1, port2 } = new MessageChannel();
    const answer = new Promise(res => { port1.onmessage = e => res(e.data === true); });
    sw.controller.postMessage('isAnyWaiting', [port2]);
    const yes = await within(TAKE_OVER, answer);
    port1.close();
    return !!yes;
  }
  async function look() {
    if (switching) return;
    if (sw.controller) {
      if (reg?.waiting) { cutOff = 0; set('ready'); }
      else if (reg?.installing) {
        set('downloading');
        if (!reopenedFrom() && await askWorker() && stage === 'downloading') { unseen = true; set('ready'); }
      } else if (stage === 'downloading') set('current'); // the download failed; the next check tries again
    }
    tell();
    const quiet = !document.hidden && Date.now() - lastTouch >= IDLE && !holding() && !switching;
    const slow = stage === 'downloading' && Date.now() - since > SLOW;
    if (!quiet || Date.now() - (+sessionStorage.getItem(AT) || 0) < REOPEN_GAP) return;
    if (stage === 'ready' && !(cutOff && reopenedFrom())) switchNow();
    else if (slow && !reopenedFrom()) reopen();
  }
  /** 'found', 'newest', or 'failed' when there was no answer. */
  async function check(asked = false) {
    if (!usable) return 'newest';
    const [v] = await Promise.all([published(), within(ANSWER, reg?.update())]);
    await look();
    if (stage !== 'current') return 'found';
    if (!v) return 'failed';
    if (!newer(v, version)) { cutOff = 0; return 'newest'; }
    // Out, but not brought by the browser. The website can take a minute to catch up with itself, so look again first.
    if (!cutOff) { cutOff = Date.now(); if (!asked) { setTimeout(check, SLOW); return 'found'; } }
    next = v; set('ready');
    return 'found';
  }

  if (usable) {
    const had = !!sw.controller;
    sw.addEventListener('controllerchange', () => {
      if (switching) location.reload();
      else if (had) set('ready'); // another window switched, so this page is the old one
    });
    for (const e of ['pointerdown', 'pointermove', 'touchmove', 'keydown', 'wheel', 'scroll']) addEventListener(e, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastTouch = 0; check(); } }); // coming back is a quiet moment
    within(ANSWER, sw.register('sw.js', { updateViaCache: 'none' })).then(r => { reg = r || null; check(); });
    setInterval(look, LOOK_EVERY);
    setInterval(check, CHECK_EVERY);
  }
  return { check, switchNow, state: () => ({ stage, version: next }) };
}
