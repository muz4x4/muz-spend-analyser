// Which device and browser the app is running on, read on this device from what the browser reports.
// Used only to pick the most useful wording; nothing is sent anywhere. Not always right (some browsers
// hide or fake it), so every message keeps a way to see the others.
export function device() {
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 0; // real iPads report 5, Macs 0
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch); // iPads report themselves as a Mac
  const ios = ipad || /iPhone|iPod/.test(ua);
  let os = 'other';
  if (ios) os = ipad ? 'ipad' : 'iphone';
  else if (/Android/.test(ua)) os = 'android';
  else if (/Windows/.test(ua)) os = 'windows';
  else if (/Macintosh/.test(ua)) os = 'mac';
  let browser = 'other';
  if (/SamsungBrowser/.test(ua)) browser = 'samsung';
  else if (/EdgiOS|Edg\//.test(ua)) browser = 'edge';
  else if (/FxiOS|Firefox\//.test(ua)) browser = 'firefox';
  else if (/CriOS|Chrome\//.test(ua)) browser = 'chrome';
  else if (/Safari\//.test(ua) || ios) browser = 'safari';
  const OS = { iphone: 'iPhone', ipad: 'iPad', android: 'Android phone or tablet', windows: 'Windows computer', mac: 'Mac', other: 'device' };
  const BR = { safari: 'Safari', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', samsung: 'Samsung Internet', other: '' };
  return { os, browser, ios, label: os === 'other' ? 'this device' : `${OS[os]}${BR[browser] ? ` (${BR[browser]})` : ''}` };
}
