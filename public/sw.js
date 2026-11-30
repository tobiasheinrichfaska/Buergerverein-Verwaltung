// Service worker of the live build: offline start and signed releases.
// A new app file is taken only when the release next to it (freigabe.json) is signed with the compiled
// public key, is not older than the last one taken (`nummer`) and names exactly the bytes; else the
// last checked copy stays and the reason is noted (the page shows it). The same rules as
// src/logic/freigabe/freigabe.ts — tests/build/sw.test.ts runs both with the same releases.
// Not for the test area: that build has no worker. The worker serves only its own folder and keeps
// /api/ (the exchange server) and /_zugang/ out of every cache.
// v1: first version
const CACHE = 'bv-live-v1';
/** What the worker learned of the releases (the last one taken, a warning) — kept across versions. */
const FREIGABE_CACHE = 'bv-freigabe';
const FREIGABE_STATUS = 'bv-freigabe-status';
const FILES = ['./'];
const HERAUS = ['/api/', '/_zugang/'];
const APP_FILES = ['index.html', 'manifest.json', 'freigabe.json'];

// PLACEHOLDER key until the admin PC made the real one (src/logic/freigabe/schluessel.ts has the
// same; a test keeps them equal).
const FREIGABE_SCHLUESSEL = {
  kty: 'EC',
  crv: 'P-256',
  x: 'AMnq9xxey8rxMytSnJjYQOOJ94yw5e5yBsEJbYzP15Y',
  y: '4VVkSO8K0kFkqEAma-Tx46ikfnww7HMcxaUFSyz0EpM',
};
const FREIGABE_MARKE = 'bv-freigabe:1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.allSettled(FILES.map((file) => cache.add(file))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE && key !== FREIGABE_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function appFileOf(request) {
  const scope = new URL(self.registration.scope).pathname;
  const path = new URL(request.url).pathname;
  if (!path.startsWith(scope)) return null;
  const file = path.slice(scope.length) || 'index.html';
  return APP_FILES.includes(file) ? file : null;
}

const ausBase64url = (text) =>
  Uint8Array.from(
    atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)),
    (c) => c.charCodeAt(0),
  );
const zuBase64url = (buffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

let freigabeSchluessel;
async function freigabeLesen(raw) {
  try {
    if (!raw || raw.m !== FREIGABE_MARKE) return null;
    if (typeof raw.inhalt !== 'string' || typeof raw.sig !== 'string') return null;
    freigabeSchluessel =
      freigabeSchluessel ||
      crypto.subtle.importKey(
        'jwk',
        FREIGABE_SCHLUESSEL,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
    const echt = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      await freigabeSchluessel,
      ausBase64url(raw.sig),
      new TextEncoder().encode(raw.inhalt),
    );
    if (!echt) return null;
    const f = JSON.parse(raw.inhalt);
    return f && Number.isSafeInteger(f.nummer) && typeof f.stand === 'string' && f.dateien
      ? f
      : null;
  } catch {
    return null;
  }
}

const statusAdresse = () => new URL(FREIGABE_STATUS, self.registration.scope).href;

async function freigabeStatus() {
  try {
    const hit = await (await caches.open(FREIGABE_CACHE)).match(statusAdresse());
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function statusSetzen(status) {
  const cache = await caches.open(FREIGABE_CACHE);
  await cache.put(
    statusAdresse(),
    new Response(JSON.stringify(status), { headers: { 'Content-Type': 'application/json' } }),
  );
}

async function freigabeHolen() {
  try {
    const response = await fetch(new URL('freigabe.json', self.registration.scope).href, {
      cache: 'no-store',
    });
    return response && response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** A fresh app file, kept only when a signed release names exactly it; else why not. */
async function geprueft(file, frisch) {
  const [antwort, roh] = await Promise.all([frisch, freigabeHolen()]);
  if (!antwort || !antwort.ok) return { antwort: null };
  const f = await freigabeLesen(roh);
  const status = (await freigabeStatus()) || {};
  const wert = zuBase64url(
    await crypto.subtle.digest('SHA-256', await antwort.clone().arrayBuffer()),
  );
  const grund = !f
    ? 'keine gültige Freigabe auf dem Server'
    : typeof status.nummer === 'number' && f.nummer < status.nummer
      ? 'eine ältere Freigabe als die zuletzt angenommene'
      : f.dateien[file] !== wert
        ? `${file} ist nicht freigegeben`
        : null;
  if (grund) {
    await statusSetzen({ ...status, warnung: grund, um: Date.now() });
    return { antwort: null, grund };
  }
  // a checked page ends a warning; another file leaves it as it was
  const { warnung, ...rest } = status;
  await statusSetzen({
    ...rest,
    nummer: f.nummer,
    stand: f.stand,
    um: Date.now(),
    ...(warnung && file !== 'index.html' ? { warnung } : {}),
  });
  return { antwort };
}

const sperrseite = (grund) =>
  new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '<title>Nicht freigegeben</title><p style="font:17px sans-serif;padding:24px">' +
      `Diese Fassung der App ist nicht freigegeben (${grund}). Bitte nicht benutzen und den ` +
      'Vorstand informieren.</p>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // Only the page's own folder; the exchange server (/api/) and the login area (/_zugang/) go past
  // untouched — never cached, a refusal stays that server's own answer.
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const pfad = new URL(request.url).pathname;
  if (HERAUS.some((p) => pfad.startsWith(p))) return;
  const cached = () =>
    caches
      .match(request, { ignoreSearch: true })
      .then((hit) => hit || (request.mode === 'navigate' ? caches.match('./') : undefined));
  const keep = (response) => {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy));
    return response;
  };
  const network = () =>
    fetch(request)
      .then((response) => (response.ok ? keep(response) : cached().then((hit) => hit || response)))
      .catch(() => cached().then((hit) => hit || Response.error()));
  const file = appFileOf(request);
  // anything that is not one of APP_FILES is passed through: never cached, never answered from the cache
  if (!file) return;
  // the release itself is checked by whoever reads it
  if (file === 'freigabe.json') return event.respondWith(network());
  event.respondWith(
    (async () => {
      const r = await geprueft(
        file,
        fetch(request).catch(() => null),
      );
      if (r.antwort) return keep(r.antwort);
      const alt = await cached();
      if (alt) return alt;
      if (r.grund && file === 'index.html') return sperrseite(r.grund);
      return Response.error();
    })(),
  );
});
