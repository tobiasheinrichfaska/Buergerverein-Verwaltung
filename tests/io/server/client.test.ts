// The client's own rules, with a transport that never touches a network (the real server is in integration.test.ts).
import { testTresor } from '../tresorHilfe';
import { describe, expect, it } from 'vitest';
import type { Kasten } from '../../../src/io/ablage';
import { Gesperrt, ServerClient, ServerFehler, type Holer } from '../../../src/io/server/client';
import {
  STANDARD_ADRESSE,
  adresseNormalisieren,
  naechsterZaehler,
  serverAdresse,
  serverAdresseSetzen,
  serverAnmeldung,
  serverAnmeldungSpeichern,
} from '../../../src/io/server/zugang';
import { ServerKontakt, kontaktWaehlen, keinServer } from '../../../src/io/serverKontakt';

function mapKasten(): Kasten {
  const daten = new Map<string, unknown>();
  return {
    tresor: testTresor(),
    get: async (k) => daten.get(k),
    put: async (k, v) => void daten.set(k, v),
    del: async (k) => void daten.delete(k),
    holenOderAnlegen: async (k, neu) => {
      if (!daten.has(k)) daten.set(k, neu);
      return daten.get(k);
    },
  };
}

const ID = '0123456789abcdef0123456789abcdef';
const json = (status: number, v: unknown, kopf: Record<string, string> = {}) =>
  new Response(JSON.stringify(v), {
    status,
    headers: { 'Content-Type': 'application/json', ...kopf },
  });
const kopfVon = (init: RequestInit) => init.headers as Record<string, string>;
const bodyText = (init: RequestInit) => new TextDecoder().decode(init.body as Uint8Array);

async function angemeldet(holer: Holer, kasten = mapKasten()) {
  await serverAnmeldungSpeichern(kasten, {
    geraetId: ID,
    adresse: 'x',
    verwalter: false,
    angemeldetAm: 1,
  });
  return {
    kasten,
    client: new ServerClient({ adresse: 'https://v.example/api/', kasten, holer }),
  };
}

describe('address', () => {
  it('defaults to the same origin below /api and accepts only safe forms', () => {
    expect(adresseNormalisieren('')).toBe(STANDARD_ADRESSE);
    expect(adresseNormalisieren(' /api/ ')).toBe('/api');
    expect(adresseNormalisieren('https://verein.example/api/')).toBe('https://verein.example/api');
    expect(adresseNormalisieren('http://127.0.0.1:8080/api.php')).toBe(
      'http://127.0.0.1:8080/api.php',
    );
    expect(adresseNormalisieren('http://verein.example/api')).toBeUndefined();
    expect(adresseNormalisieren('https://u:p@verein.example')).toBeUndefined();
    expect(adresseNormalisieren('https://verein.example/api?x=1')).toBeUndefined();
    expect(adresseNormalisieren('//evil.example')).toBeUndefined();
    expect(adresseNormalisieren('javascript:alert(1)')).toBeUndefined();
  });
  it('is stored on the device', async () => {
    const k = mapKasten();
    expect(await serverAdresse(k)).toBe(STANDARD_ADRESSE);
    await serverAdresseSetzen(k, 'https://verein.example/api/');
    expect(await serverAdresse(k)).toBe('https://verein.example/api');
    await expect(serverAdresseSetzen(k, 'ftp://x')).rejects.toThrow(/ungültig/);
  });
});

describe('counter', () => {
  it('only grows, even when the clock stands still or goes back', async () => {
    const k = mapKasten();
    const a = await naechsterZaehler(k, 1000);
    const b = await naechsterZaehler(k, 1000);
    const c = await naechsterZaehler(k, 10);
    expect(b).toBe(a + 1);
    expect(c).toBe(b + 1);
  });
});

describe('ServerClient', () => {
  it('signs: headers, the body hash and the path with its query are what the server will check', async () => {
    const gesehen: { url: string; init: RequestInit }[] = [];
    const { client } = await angemeldet(async (url, init) => {
      gesehen.push({ url, init });
      return json(200, { pakete: [], letzte: 0, hoechste: 0, mehr: false, serverzeit: 1 });
    });
    await client.paketeHolen(4, 10);
    const h = kopfVon(gesehen[0]?.init ?? {});
    expect(gesehen[0]?.url).toBe('https://v.example/api/pakete?seit=4&limit=10');
    expect(h['X-Geraet']).toBe(ID);
    expect(h['X-Zaehler']).toMatch(/^[1-9]\d*$/);
    expect(h['X-Einmalwert']).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(h['X-Signatur']).toMatch(/^[A-Za-z0-9_-]{86}$/); // raw r||s = 64 bytes
    expect(gesehen[0]?.init.body).toBeUndefined();
    expect(gesehen[0]?.init.credentials).toBe('omit');
  });

  it('draws a fresh counter and one-time value per request, also for parallel calls', async () => {
    const zaehler: string[] = [];
    const einmal: string[] = [];
    const { client } = await angemeldet(async (_u, init) => {
      zaehler.push(kopfVon(init)['X-Zaehler'] ?? '');
      einmal.push(kopfVon(init)['X-Einmalwert'] ?? '');
      return json(200, { ok: true, serverzeit: 1 });
    });
    await Promise.all([client.lebenszeichen(), client.lebenszeichen(), client.lebenszeichen()]);
    expect(new Set(zaehler).size).toBe(3);
    expect(new Set(einmal).size).toBe(3);
  });

  it('tries again with a new counter when another tab used it (409), but not forever', async () => {
    let n = 0;
    const { client } = await angemeldet(async () =>
      ++n < 3 ? json(409, { fehler: 'wiederholung' }) : json(200, { ok: true, serverzeit: 2 }),
    );
    expect((await client.lebenszeichen()).serverzeit).toBe(2000);
    expect(n).toBe(3);
    n = -100;
    const e = await client.lebenszeichen().catch((x: unknown) => x);
    expect((e as ServerFehler).art).toBe('wiederholung');
  });

  it('turns 403 {gesperrt:true} into Gesperrt, other failures into plain kinds', async () => {
    const f = async (h: Holer) =>
      (await angemeldet(h)).client.lebenszeichen().catch((x: unknown) => x);
    expect(await f(async () => json(403, { gesperrt: true }))).toBeInstanceOf(Gesperrt);
    const art = async (h: Holer) => ((await f(h)) as ServerFehler).art;
    expect(await art(async () => json(401, { fehler: 'anmeldung-ungueltig' }))).toBe('unangemeldet');
    expect(((await f(async () => json(429, {}, { 'Retry-After': '30' }))) as ServerFehler).wartenS).toBe(30);
    expect(await art(async () => json(500, { fehler: 'intern' }))).toBe('server');
    expect(
      await art(async () => {
        throw new TypeError('offline');
      }),
    ).toBe('netz');
    expect(await art(async () => new Response('<html>', { status: 200 }))).toBe('antwort');
    expect(await art(async () => json(200, { ok: true, serverzeit: 'jetzt' }))).toBe('antwort');
  });

  it('refuses without an enrolment and checks sizes and identifiers before sending', async () => {
    let gesendet = 0;
    const holer: Holer = async () => (gesendet++, json(200, {}));
    const ohne = new ServerClient({ adresse: '/api', kasten: mapKasten(), holer });
    expect(((await ohne.lebenszeichen().catch((x: unknown) => x)) as ServerFehler).art).toBe(
      'unangemeldet',
    );
    const { client } = await angemeldet(holer);
    for (const aufruf of [
      () => client.dokumentHolen('zz'),
      () => client.dokumentLegen('a'.repeat(64), new Uint8Array(0)),
      () => client.dokumentLegen('a'.repeat(64), new Uint8Array(10 * 1024 * 1024 + 1)),
      () => client.vollstandLegen('2026-02-30', new Uint8Array(1)),
      () => client.paketeHolen(-1),
      () => client.paketeSenden(new Uint8Array(1), 'nicht gültig!'),
    ])
      expect(await aufruf().catch((x: unknown) => x)).toBeInstanceOf(ServerFehler);
    expect(gesendet).toBe(0);
  });

  it('enrols: unsigned, with the public key and check code, never the private key', async () => {
    const aufrufe: { url: string; body: string; kopf: Record<string, string> }[] = [];
    const kasten = mapKasten();
    const client = new ServerClient({
      adresse: 'https://v.example/api',
      kasten,
      holer: async (url, init) => {
        aufrufe.push({ url, body: bodyText(init), kopf: kopfVon(init) });
        return url.endsWith('/geraete/einladung')
          ? json(201, { einladungscode: ID, gueltigBis: 9, verwalter: true })
          : json(201, {
              geraetId: (JSON.parse(bodyText(init)) as { geraetId: string }).geraetId,
              verwalter: true,
              serverzeit: 1,
            });
      },
    });
    const an = await client.einladungAnnehmen('  geheimer-einrichtungscode ', 'Test');
    expect(aufrufe.map((a) => a.url.replace('https://v.example/api', ''))).toEqual([
      '/geraete/einladung',
      '/geraete/anmelden',
    ]);
    expect(JSON.parse(aufrufe[0]?.body ?? '{}')).toEqual({
      einrichtungscode: 'geheimer-einrichtungscode',
    });
    const anm = JSON.parse(aufrufe[1]?.body ?? '{}') as Record<string, string>;
    expect(anm.einladungscode).toBe(ID);
    expect(anm.geraetId).toBe(an.geraetId);
    expect(anm.pruefcode).toMatch(/^[0-9a-f]{32}$/);
    expect(Buffer.from(anm.oeffentlicherSchluessel ?? '', 'base64').length).toBe(91); // P-256 SPKI
    expect(aufrufe[1]?.kopf['X-Signatur']).toBeUndefined();
    expect(await serverAnmeldung(kasten)).toMatchObject({ verwalter: true });
  });

  it('an invitation code (32 hex) goes straight to the enrolment', async () => {
    const urls: string[] = [];
    const client = new ServerClient({
      adresse: '/api',
      kasten: mapKasten(),
      holer: async (url, init) => {
        urls.push(url);
        const d = JSON.parse(bodyText(init)) as { geraetId: string };
        return json(201, { geraetId: d.geraetId, verwalter: false, serverzeit: 1 });
      },
    });
    await client.einladungAnnehmen(ID);
    expect(urls).toEqual(['/api/geraete/anmelden']);
  });
});

describe('server contact for the lock', () => {
  it('reads the time in milliseconds and reports a block as contact', async () => {
    const ok = new ServerKontakt({ lebenszeichen: async () => ({ serverzeit: 5000 }) });
    expect(await ok.lebenszeichen()).toEqual({ ok: true, gesperrt: false, serverzeit: 5000 });
    const gesperrt = new ServerKontakt(
      { lebenszeichen: async () => Promise.reject(new Gesperrt()) },
      () => 77,
    );
    expect(await gesperrt.lebenszeichen()).toEqual({ ok: true, gesperrt: true, serverzeit: 77 });
    const weg = new ServerKontakt({
      lebenszeichen: async () => Promise.reject(new ServerFehler('netz', 'x')),
    });
    expect((await weg.lebenszeichen()).ok).toBe(false);
  });
  it('is chosen only once the device is enrolled', async () => {
    const k = mapKasten();
    let gerufen = 0;
    const holer: Holer = async () => (gerufen++, json(200, { ok: true, serverzeit: 3 }));
    const kontakt = kontaktWaehlen(k, keinServer, { holer });
    expect(await kontakt.lebenszeichen()).toMatchObject({ ok: false });
    expect(gerufen).toBe(0);
    await serverAnmeldungSpeichern(k, {
      geraetId: ID,
      adresse: 'x',
      verwalter: false,
      angemeldetAm: 1,
    });
    expect(await kontakt.lebenszeichen()).toEqual({ ok: true, gesperrt: false, serverzeit: 3000 });
    expect(gerufen).toBe(1);
  });
});
