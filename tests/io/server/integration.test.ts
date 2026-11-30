// The real client against the real PHP server (`php -S` with a SQLite database). Skipped without `php`.
import { testTresor } from '../tresorHilfe';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Kasten } from '../../../src/io/ablage';
import { Gesperrt, ServerClient, ServerFehler, type Holer } from '../../../src/io/server/client';
import { ServerKontakt } from '../../../src/io/serverKontakt';
import { serverQuelle, QuelleNichtErreichbar } from '../../../src/io/dokumentquelle';
import { serverAnmeldung } from '../../../src/io/server/zugang';
import { sha256Hex } from '../../../src/logic/server/protokoll';

const SERVER = join(__dirname, '../../../server');
const EINRICHTUNG = 'einrichtungscode-fuer-den-test';

const hatPhp = (() => {
  try {
    execFileSync('php', ['-r', 'exit(extension_loaded("pdo_sqlite") && extension_loaded("openssl") ? 0 : 1);']);
    return true;
  } catch {
    return false;
  }
})();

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

const freierPort = () =>
  new Promise<number>((ok, nein) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
    s.on('error', nein);
  });

function zufall(n: number): Uint8Array<ArrayBuffer> {
  const r = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(r.subarray(i, Math.min(n, i + 65536)));
  return r;
}

async function bytesGleich(a: Uint8Array, b: Uint8Array) {
  expect(await sha256Hex(new Uint8Array(a))).toBe(await sha256Hex(new Uint8Array(b)));
}

describe.skipIf(!hatPhp)('ServerClient gegen den echten PHP-Server', () => {
  let ordner = '';
  let proc: ChildProcess | undefined;
  let basis = '';
  const gesendet: { url: string; init: RequestInit }[] = [];
  const holer: Holer = (url, init) => {
    gesendet.push({ url, init });
    return fetch(url, init);
  };
  const neuerClient = (k: Kasten, h: Holer = holer) =>
    new ServerClient({ adresse: basis, kasten: k, holer: h });

  beforeAll(async () => {
    ordner = mkdtempSync(join(tmpdir(), 'bv-it-'));
    const hash = execFileSync('php', [
      '-r',
      'echo password_hash($argv[1], PASSWORD_BCRYPT, ["cost" => 4]);',
      EINRICHTUNG,
    ]).toString();
    const konfig = join(ordner, 'config.php');
    writeFileSync(
      konfig,
      `<?php return [
  'datenbank' => ['dsn' => 'sqlite:${join(ordner, 'db.sqlite')}', 'benutzer' => null, 'passwort' => null],
  'speicher_pfad' => '${join(ordner, 'storage')}',
  'einrichtungscode_hash' => '${hash.replace(/'/g, "\\'")}',
  'grenzen' => [],
];`,
    );
    const umgebung = { ...process.env, BV_KONFIG: konfig };
    execFileSync('php', [join(SERVER, 'bin/installieren.php')], { env: umgebung });
    const port = await freierPort();
    proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', join(SERVER, 'public')], {
      env: umgebung,
      stdio: 'ignore',
    });
    basis = `http://127.0.0.1:${port}/api.php`;
    for (let i = 0; i < 100; i++) {
      try {
        await fetch(`${basis}/pakete`);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error('php -S did not start');
  }, 30_000);

  afterAll(() => {
    proc?.kill();
    if (ordner) rmSync(ordner, { recursive: true, force: true });
  });

  const a = mapKasten();
  const b = mapKasten();
  let clientA: ServerClient;
  let clientB: ServerClient;
  let idB = '';

  it('refuses everything while the device is not enrolled', async () => {
    const e = await neuerClient(mapKasten()).lebenszeichen().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ServerFehler);
    expect((e as ServerFehler).art).toBe('unangemeldet');
  });

  it('a wrong set-up code is refused in plain words', async () => {
    const e = await neuerClient(mapKasten()).einladungAnnehmen('falscher-code').catch((x: unknown) => x);
    expect((e as ServerFehler).art).toBe('verboten');
    expect((e as ServerFehler).message).toContain('Einrichtungscode');
  });

  it('enrols the first device with the set-up code as verwalter', async () => {
    clientA = neuerClient(a);
    const an = await clientA.einladungAnnehmen(EINRICHTUNG, 'Gerät A');
    expect(an.verwalter).toBe(true);
    expect(an.geraetId).toMatch(/^[0-9a-f]{32}$/);
    expect(await serverAnmeldung(a)).toMatchObject({ geraetId: an.geraetId, adresse: basis });
  });

  it('answers a sign of life with the server time in milliseconds', async () => {
    const z = await clientA.lebenszeichen();
    expect(Math.abs(z.serverzeit - Date.now())).toBeLessThan(60_000);
    expect(z.serverzeit % 1000).toBe(0);
  });

  it('keeps the signed request identical to what the server checks, counters only grow', async () => {
    const zaehler = gesendet
      .filter((g) => (g.init.headers as Record<string, string>)['X-Zaehler'])
      .map((g) => Number((g.init.headers as Record<string, string>)['X-Zaehler']));
    expect(zaehler.length).toBeGreaterThan(0);
    for (let i = 1; i < zaehler.length; i++) expect(zaehler[i]).toBeGreaterThan(zaehler[i - 1] ?? 0);
  });

  it('refuses a replayed request (409) and a damaged signature (401)', async () => {
    await clientA.lebenszeichen();
    const letzte = gesendet[gesendet.length - 1];
    expect(letzte).toBeDefined();
    const nochmal = await fetch(letzte?.url ?? '', letzte?.init);
    expect(nochmal.status).toBe(409);
    const kaputt: Holer = (url, init) => {
      const h = { ...(init.headers as Record<string, string>) };
      const sig = h['X-Signatur'] ?? '';
      h['X-Signatur'] = (sig.startsWith('A') ? 'B' : 'A') + sig.slice(1);
      return fetch(url, { ...init, headers: h });
    };
    const e = await neuerClientMitSchluesselVon(a, kaputt).lebenszeichen().catch((x: unknown) => x);
    expect((e as ServerFehler).art).toBe('unangemeldet');
  });

  function neuerClientMitSchluesselVon(k: Kasten, h: Holer) {
    return new ServerClient({ adresse: basis, kasten: k, holer: h });
  }

  it('stores packages in order, idempotent by content, and hands them back unchanged', async () => {
    const p1 = new Uint8Array([1, 2, 3, 4, 5]);
    const p2 = zufall(70_000);
    const r1 = await clientA.paketeSenden(p1, 'c2lnLTE');
    const r2 = await clientA.paketeSenden(p2, 'c2lnLTI');
    expect([r1.nr, r2.nr, r1.neu, r2.neu]).toEqual([1, 2, true, true]);
    const nochmal = await clientA.paketeSenden(p1, 'c2lnLTE');
    expect(nochmal).toMatchObject({ nr: 1, neu: false });
    const alle = await clientA.paketeHolen(0);
    expect(alle.pakete.map((p) => p.nr)).toEqual([1, 2]);
    await bytesGleich(alle.pakete[0]?.block ?? new Uint8Array(), p1);
    await bytesGleich(alle.pakete[1]?.block ?? new Uint8Array(), p2);
    expect(alle.pakete[0]?.signatur).toBe('c2lnLTE');
    expect(alle).toMatchObject({ mehr: false, hoechste: 2 });
    const ab1 = await clientA.paketeHolen(1);
    expect(ab1.pakete.map((p) => p.nr)).toEqual([2]);
    const begrenzt = await clientA.paketeHolen(0, 1);
    expect(begrenzt.pakete).toHaveLength(1);
    expect(begrenzt.mehr).toBe(true);
  });

  it('refuses a package over 256 KB before sending it', async () => {
    const vorher = gesendet.length;
    const e = await clientA.paketeSenden(new Uint8Array(262145), 'c2ln').catch((x: unknown) => x);
    expect((e as ServerFehler).art).toBe('zu-gross');
    expect(gesendet.length).toBe(vorher);
  });

  it('puts, asks for (HEAD) and fetches a document by its SHA-256', async () => {
    const bytes = zufall(5000);
    const kennung = await sha256Hex(bytes);
    expect(await clientA.dokumentDa(kennung)).toBe(false);
    await clientA.dokumentLegen(kennung, bytes);
    await clientA.dokumentLegen(kennung, bytes); // again: the same content, nothing changes
    expect(await clientA.dokumentDa(kennung)).toBe(true);
    await bytesGleich(await clientA.dokumentHolen(kennung), bytes);
    const quelle = serverQuelle(clientA);
    expect(await quelle.hat(kennung)).toBe(true);
    await bytesGleich(await quelle.hole(kennung), bytes);
    const fremd = 'f'.repeat(64);
    const e = await clientA.dokumentHolen(fremd).catch((x: unknown) => x);
    expect((e as ServerFehler).art).toBe('nicht-gefunden');
  });

  it('refuses a document whose bytes are not its identifier', async () => {
    const e = await clientA.dokumentLegen('a'.repeat(64), new Uint8Array([1, 2, 3])).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ServerFehler);
    expect((e as ServerFehler).art).toBe('ungueltig');
  });

  it('puts, lists and fetches a full snapshot; the same day is replaced', async () => {
    const eins = zufall(3000);
    const zwei = zufall(4000);
    const r = await clientA.vollstandLegen('2026-11-20', eins);
    expect(r).toMatchObject({ id: '2026-11-20', groesse: 3000, sha256: await sha256Hex(eins) });
    await clientA.vollstandLegen('2026-11-20', zwei);
    const liste = await clientA.vollstandListe();
    expect(liste.map((v) => [v.id, v.groesse])).toEqual([['2026-11-20', 4000]]);
    await bytesGleich(await clientA.vollstandHolen('2026-11-20'), zwei);
  });

  it('enrols a second device with an invitation of the verwalter; it is no verwalter', async () => {
    const e = await clientA.einladungErstellen();
    expect(e.verwalter).toBe(false);
    clientB = neuerClient(b);
    const an = await clientB.einladungAnnehmen(e.einladungscode, 'Gerät B');
    idB = an.geraetId;
    expect(an.verwalter).toBe(false);
    expect((await clientB.lebenszeichen()).serverzeit).toBeGreaterThan(0);
    // the invitation is used up
    const nochmal = await neuerClient(mapKasten()).einladungAnnehmen(e.einladungscode).catch((x: unknown) => x);
    expect(nochmal).toBeInstanceOf(ServerFehler);
    // a normal device cannot invite, and the set-up code no longer works
    const ohneRecht = await clientB.einladungErstellen().catch((x: unknown) => x);
    expect((ohneRecht as ServerFehler).art).toBe('verboten');
    const zu = await neuerClient(mapKasten()).einladungAnnehmen(EINRICHTUNG).catch((x: unknown) => x);
    expect((zu as ServerFehler).message).toContain('abgeschlossen');
  });

  it('a blocked device gets Gesperrt on every call; unblocking lets it in again', async () => {
    await clientA.geraetSperren(idB);
    const e = await clientB.lebenszeichen().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Gesperrt);
    expect((e as Gesperrt).art).toBe('gesperrt');
    expect(await clientB.paketeHolen(0).catch((x: unknown) => x)).toBeInstanceOf(Gesperrt);
    expect(await clientB.dokumentDa('a'.repeat(64)).catch((x: unknown) => x)).toBeInstanceOf(Gesperrt);
    expect(await new ServerKontakt(clientB).lebenszeichen()).toMatchObject({ ok: true, gesperrt: true });
    const q = await serverQuelle(clientB).hat('a'.repeat(64)).catch((x: unknown) => x);
    expect(q).toBeInstanceOf(QuelleNichtErreichbar);
    await clientA.geraetSperren(idB, false);
    expect(await new ServerKontakt(clientB).lebenszeichen()).toMatchObject({ ok: true, gesperrt: false });
  });

  it('the lock contact reports „not reached“ when the server cannot be reached', async () => {
    const tot = new ServerClient({
      adresse: 'http://127.0.0.1:1/api.php',
      kasten: b,
    });
    expect(await new ServerKontakt(tot).lebenszeichen()).toEqual({
      ok: false,
      gesperrt: false,
      serverzeit: 0,
    });
  });
});
