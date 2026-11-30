// public/sw.js is plain JavaScript outside the type check. These guards run it with stand-ins for the
// browser and keep it in step with the page: same cache names, the compiled public key, the rules of
// the signed release, only its own folder, never /api/ or /_zugang/.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import { FREIGABE_CACHE, FREIGABE_STATUS } from '../../src/io/freigabe';
import { freigabeUnterschreiben, pruefwert } from '../../src/logic/freigabe/freigabe';
import {
  FREIGABE_PLATZHALTER,
  FREIGABE_SCHLUESSEL,
  PLATZHALTER_X,
} from '../../src/logic/freigabe/schluessel';

const SW = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://verwaltung.example';
const SCOPE = `${ORIGIN}/`;
const CACHE = 'bv-live-v1';

describe('the compiled key', () => {
  it('is the same in the app and in the worker', () => {
    const k = FREIGABE_SCHLUESSEL;
    for (const wert of [k.kty, k.crv, k.x, k.y]) expect(SW).toContain(`'${wert}'`);
  });

  // the placeholder must be switched off together with the key, not before and not after
  it('the placeholder flag says whether the compiled key is the placeholder', () => {
    expect(FREIGABE_PLATZHALTER).toBe(FREIGABE_SCHLUESSEL.x === PLATZHALTER_X);
  });
});

describe('names shared with the page', () => {
  it('uses the cache and status names the page reads', () => {
    expect(SW).toContain(`const FREIGABE_CACHE = '${FREIGABE_CACHE}';`);
    expect(SW).toContain(`const FREIGABE_STATUS = '${FREIGABE_STATUS}';`);
    expect(SW).toContain("const FREIGABE_MARKE = 'bv-freigabe:1';");
  });

  it('keeps /api/ and /_zugang/ out, and has a cache version of its own', () => {
    expect(SW).toContain("const HERAUS = ['/api/', '/_zugang/'];");
    expect(SW).toContain(`const CACHE = '${CACHE}';`);
    expect(SW).not.toContain('tkd-');
  });
});

let testSchluessel: CryptoKeyPair;
let swMitTestschluessel: string;
beforeAll(async () => {
  testSchluessel = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', testSchluessel.publicKey);
  swMitTestschluessel = SW.replace(FREIGABE_SCHLUESSEL.x, jwk.x ?? '').replace(
    FREIGABE_SCHLUESSEL.y,
    jwk.y ?? '',
  );
  expect(swMitTestschluessel).not.toBe(SW);
});

/** A release signed with the test key, naming these bodies. */
async function release(nummer: number, dateien: Record<string, string>, privat?: CryptoKey) {
  const werte: Record<string, string> = {};
  for (const [name, body] of Object.entries(dateien)) {
    werte[name] = await pruefwert(new TextEncoder().encode(body));
  }
  return JSON.stringify(
    await freigabeUnterschreiben(
      { nummer, stand: `s${nummer}`, dateien: werte },
      privat ?? testSchluessel.privateKey,
    ),
  );
}

/** The Cache API in memory: per cache name, per address. */
function fakeCaches() {
  const store = new Map<string, Map<string, Response>>();
  const adresse = (r: string | { url: string }) =>
    (typeof r === 'string' ? new URL(r, SCOPE).href : r.url).split('?')[0] ?? '';
  const open = (name: string) => {
    const m = store.get(name) ?? new Map<string, Response>();
    store.set(name, m);
    return Promise.resolve({
      put: (r: string | { url: string }, res: Response) => (
        m.set(adresse(r), res),
        Promise.resolve()
      ),
      match: (r: string | { url: string }) => Promise.resolve(m.get(adresse(r))?.clone()),
    });
  };
  const match = (r: string | { url: string }) => {
    for (const m of store.values()) {
      const hit = m.get(adresse(r));
      if (hit) return Promise.resolve(hit.clone());
    }
    return Promise.resolve(undefined);
  };
  return { store, caches: { open, match } };
}

interface Datei {
  body: string;
  status?: number;
}

async function runFetch(
  path: string,
  options: {
    dateien?: Record<string, Datei>;
    mode?: string;
    caches?: ReturnType<typeof fakeCaches>;
  },
) {
  const handlers: Record<string, (event: unknown) => void> = {};
  const requests: string[] = [];
  const c = options.caches ?? fakeCaches();
  const fetch = (input: string | { url: string }) => {
    const url = typeof input === 'string' ? input : input.url;
    requests.push(url);
    const d = options.dateien?.[url];
    return Promise.resolve(new Response(d?.body ?? '', { status: d ? (d.status ?? 200) : 404 }));
  };
  const self = {
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      handlers[type] = handler;
    },
    registration: { scope: SCOPE },
    clients: { matchAll: () => Promise.resolve([]) },
  };
  vm.runInContext(
    swMitTestschluessel,
    vm.createContext({
      self,
      fetch,
      caches: c.caches,
      crypto,
      atob,
      btoa,
      TextEncoder,
      setTimeout,
      URL,
      Response,
    }),
  );
  let answer: Promise<Response> | undefined;
  handlers.fetch?.({
    request: { method: 'GET', url: `${ORIGIN}${path}`, mode: options.mode ?? 'no-cors' },
    respondWith: (p: Promise<Response>) => (answer = p),
  });
  const response = answer ? await answer : undefined;
  await new Promise((r) => setTimeout(r, 0));
  const status = c.store.get(FREIGABE_CACHE)?.get(`${SCOPE}${FREIGABE_STATUS}`);
  return {
    response,
    body: response ? await response.text() : undefined,
    requests,
    stored: [...(c.store.get(CACHE)?.keys() ?? [])],
    status: status ? ((await status.clone().json()) as Record<string, unknown>) : undefined,
  };
}

const seite = (body: string, freigabe: string) => ({
  [SCOPE]: { body },
  [`${SCOPE}freigabe.json`]: { body: freigabe },
});
const geladen = async (body: string) => {
  const c = fakeCaches();
  await (await c.caches.open(CACHE)).put(SCOPE, new Response(body));
  return c;
};

describe('loading the app (sw.js run with stand-ins)', () => {
  it('fetches the page from its own folder, signed there', async () => {
    const { body, requests, stored, status } = await runFetch('/', {
      mode: 'navigate',
      dateien: seite('die Seite', await release(5, { 'index.html': 'die Seite' })),
    });
    expect(body).toBe('die Seite');
    expect([...requests].sort()).toEqual([SCOPE, `${SCOPE}freigabe.json`]);
    expect(stored).toEqual([SCOPE]);
    expect(status).toEqual(expect.objectContaining({ nummer: 5, stand: 's5' }));
  });

  it('does not touch /api/ or /_zugang/ (no request, no cache)', async () => {
    for (const pfad of ['/api/paket', '/_zugang/berichte']) {
      const r = await runFetch(pfad, {});
      expect(r.requests).toEqual([]);
      expect(r.stored).toEqual([]);
      expect(r.response).toBeUndefined();
    }
  });
});

describe('files outside APP_FILES', () => {
  it('passes every other GET through: no respondWith, no request, nothing cached', async () => {
    for (const pfad of ['/andere.js', '/daten/export.json', '/index.html.map']) {
      const r = await runFetch(pfad, { dateien: { [`${ORIGIN}${pfad}`]: { body: 'x' } } });
      expect(r.response).toBeUndefined();
      expect(r.requests).toEqual([]);
      expect(r.stored).toEqual([]);
    }
  });
});

describe('signed releases in the worker', () => {
  it('a page the release does not name: the checked copy stays, the reason is noted', async () => {
    const r = await runFetch('/', {
      mode: 'navigate',
      caches: await geladen('geprüfte Fassung'),
      dateien: seite('untergeschoben', await release(5, { 'index.html': 'echte Fassung' })),
    });
    expect(r.body).toBe('geprüfte Fassung');
    expect(r.status?.warnung).toBe('index.html ist nicht freigegeben');
  });

  it('a release with another key, or none at all: refused', async () => {
    const fremd = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'sign',
      'verify',
    ]);
    for (const freigabe of [
      await release(5, { 'index.html': 'untergeschoben' }, fremd.privateKey),
      'keine Freigabe',
    ]) {
      const r = await runFetch('/', {
        mode: 'navigate',
        caches: await geladen('geprüfte Fassung'),
        dateien: seite('untergeschoben', freigabe),
      });
      expect(r.body).toBe('geprüfte Fassung');
      expect(r.status?.warnung).toBe('keine gültige Freigabe auf dem Server');
    }
  });

  it('an older release brought back is refused', async () => {
    const c = await geladen('geprüfte Fassung');
    await (
      await c.caches.open(FREIGABE_CACHE)
    ).put(`${SCOPE}${FREIGABE_STATUS}`, new Response(JSON.stringify({ nummer: 9, stand: 's9' })));
    const r = await runFetch('/', {
      mode: 'navigate',
      caches: c,
      dateien: seite('alte Fassung', await release(5, { 'index.html': 'alte Fassung' })),
    });
    expect(r.body).toBe('geprüfte Fassung');
    expect(r.status).toEqual(
      expect.objectContaining({
        nummer: 9,
        warnung: 'eine ältere Freigabe als die zuletzt angenommene',
      }),
    );
  });

  it('nothing checked here yet and the server unsigned: a page that says so, not the app', async () => {
    const r = await runFetch('/', {
      mode: 'navigate',
      dateien: seite('untergeschoben', 'keine Freigabe'),
    });
    expect(r.response?.status).toBe(503);
    expect(r.body).toMatch(/nicht freigegeben \(keine gültige Freigabe auf dem Server\)/);
  });

  it('a signed page ends an earlier warning', async () => {
    const c = await geladen('alt');
    await (
      await c.caches.open(FREIGABE_CACHE)
    ).put(`${SCOPE}${FREIGABE_STATUS}`, new Response(JSON.stringify({ nummer: 1, warnung: 'x' })));
    const r = await runFetch('/', {
      mode: 'navigate',
      caches: c,
      dateien: seite('neu', await release(5, { 'index.html': 'neu' })),
    });
    expect(r.body).toBe('neu');
    expect(r.status?.warnung).toBeUndefined();
  });

  it('keeps what it learned of the releases when a new worker clears the old caches', () => {
    expect(SW).toMatch(/key !== FREIGABE_CACHE/);
  });
});
