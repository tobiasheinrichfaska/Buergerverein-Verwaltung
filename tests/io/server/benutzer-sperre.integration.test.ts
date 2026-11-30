// F': users, login with the wrapped data key, the write lock, the offline lock and proposals — the real client
// against the real PHP server (`php -S`, SQLite) with the club's rights switched on. Skipped without `php`.
import { testTresor } from '../tresorHilfe';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Kasten } from '../../../src/io/ablage';
import { ServerClient, ServerFehler } from '../../../src/io/server/client';
import { anmeldegeheimnis } from '../../../src/logic/speicher/anmeldegeheimnis';
import { bundEintragAlsText, bundEintragAusText } from '../../../src/logic/speicher/bundText';
import {
  eintragErzeugen,
  eintragOeffnen,
} from '../../../src/logic/speicher/zugangseintrag';

const SERVER = join(__dirname, '../../../server');
const EINRICHTUNG = 'einrichtungscode-fuer-den-test';
const RUNDEN = 1000;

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

const fehler = async (p: Promise<unknown>): Promise<ServerFehler> => {
  const e = await p.then(
    () => undefined,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(ServerFehler);
  return e as ServerFehler;
};

describe.skipIf(!hatPhp)('Benutzer und Schreibsperre gegen den echten PHP-Server', () => {
  let ordner = '';
  let proc: ChildProcess | undefined;
  let basis = '';
  const neu = () => new ServerClient({ adresse: basis, kasten: mapKasten() });
  // made in `beforeAll`, when the address is known
  let verwalter: ServerClient;
  let gA: ServerClient; // alice's device
  let gB: ServerClient; // bob's device
  let gL: ServerClient; // lena's device (reader)
  const PASS = { alice: 'Alices lange Passphrase', bob: 'Bobs lange Passphrase', lena: 'Lenas lange Passphrase' };
  const roh = crypto.getRandomValues(new Uint8Array(32));

  beforeAll(async () => {
    ordner = mkdtempSync(join(tmpdir(), 'bv-it-f-'));
    const hash = execFileSync('php', ['-r', 'echo password_hash($argv[1], PASSWORD_BCRYPT, ["cost" => 4]);', EINRICHTUNG]).toString();
    const konfig = join(ordner, 'config.php');
    writeFileSync(
      konfig,
      `<?php return [
  'datenbank' => ['dsn' => 'sqlite:${join(ordner, 'db.sqlite')}', 'benutzer' => null, 'passwort' => null],
  'speicher_pfad' => '${join(ordner, 'storage')}',
  'einrichtungscode_hash' => '${hash.replace(/'/g, "\\'")}',
  'benutzerrechte' => true,
  'bcrypt_kosten' => 4,
  'grenzen' => [],
];`,
    );
    const umgebung = { ...process.env, BV_KONFIG: konfig };
    execFileSync('php', [join(SERVER, 'bin/installieren.php')], { env: umgebung });
    const port = await freierPort();
    proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', join(SERVER, 'public')], { env: umgebung, stdio: 'ignore' });
    basis = `http://127.0.0.1:${port}/api.php`;
    for (let i = 0; i < 100; i++) {
      try {
        await fetch(`${basis}/pakete`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    // the verwalter device by set-up code, the others by invitation
    verwalter = neu();
    await verwalter.einladungAnnehmen(EINRICHTUNG, 'Verwalter');
    [gA, gB, gL] = [neu(), neu(), neu()];
  }, 30_000);

  afterAll(() => {
    proc?.kill();
    if (ordner) rmSync(ordner, { recursive: true, force: true });
  });

  it('a verwalter device creates users with the login secret and the wrapped key; others cannot', async () => {
    for (const g of [gA, gB, gL]) {
      const code = (await verwalter.einladungErstellen()).einladungscode;
      await g.einladungAnnehmen(code);
    }
    for (const [name, schreiben] of [['alice', true], ['bob', true], ['lena', false]] as const) {
      const bund = bundEintragAlsText(await eintragErzeugen(name, PASS[name], roh, RUNDEN, RUNDEN));
      await verwalter.benutzerAnlegen({
        name,
        auth: await anmeldegeheimnis(PASS[name], name, RUNDEN),
        lesen: true,
        schreiben,
        bund,
      });
    }
    expect((await verwalter.benutzerListe()).map((b) => [b.name, b.schreiben])).toEqual([
      ['alice', true],
      ['bob', true],
      ['lena', false],
    ]);
    const e = await fehler(gA.benutzerListe());
    expect(e.art).toBe('verboten');
  });

  it('nothing is read without a login; a wrong secret gets nothing; the right one the key', async () => {
    expect((await fehler(gA.paketeHolen(0))).art).toBe('keine-sitzung');
    const falsch = await fehler(gA.benutzerAnmelden('alice', await anmeldegeheimnis('falsche Passphrase!', 'alice', RUNDEN)));
    expect(falsch.art).toBe('anmeldung-falsch');
    const a = await gA.benutzerAnmelden('alice', await anmeldegeheimnis(PASS.alice, 'alice', RUNDEN));
    expect([a.lesen, a.schreiben]).toEqual([true, true]);
    // the wrapped key comes back and opens with the passphrase — the secret the server knows does not
    const eintrag = bundEintragAusText(a.bund, RUNDEN);
    expect(await eintragOeffnen(eintrag, PASS.alice, RUNDEN)).toEqual(roh);
    expect(await eintragOeffnen(eintrag, await anmeldegeheimnis(PASS.alice, 'alice', RUNDEN), RUNDEN)).toBeUndefined();
    expect((await gA.paketeHolen(0)).hoechste).toBe(0);
    await gB.benutzerAnmelden('bob', await anmeldegeheimnis(PASS.bob, 'bob', RUNDEN));
    await gL.benutzerAnmelden('lena', await anmeldegeheimnis(PASS.lena, 'lena', RUNDEN));
  });

  it('the write lock: taken with the head, needed for packages, held against the others, lost on a signal', async () => {
    expect((await gL.sperreStatus()).sperre).toEqual({ frei: true });
    expect((await fehler(gL.sperreAnfordern({ art: 'online', stand: 0 }))).art).toBe('verboten'); // a reader
    const s = await gA.sperreAnfordern({ art: 'online', stand: 0 });
    expect(s.marke).toMatch(/^[0-9a-f]{32}$/);
    expect((await fehler(gA.paketeSenden(new Uint8Array([1, 2, 3]), 'c2ln'))).art).toBe('sperre'); // no mark
    const p = await gA.paketeSenden(new Uint8Array([1, 2, 3]), 'c2ln', s.marke);
    expect(p.nr).toBe(1);
    const stand = await gB.sperreStatus();
    expect(stand.sperre).toMatchObject({ frei: false, art: 'online', benutzer: 'alice' });
    const belegt = await fehler(gB.sperreAnfordern({ art: 'online', stand: 1 }));
    expect(belegt.art).toBe('sperre');
    expect((belegt.rumpf as { sperre: { benutzer: string } }).sperre.benutzer).toBe('alice');
    await gA.sperreSignal(s.marke);
    await gA.sperreFreigeben(s.marke);
    const alt = await fehler(gB.sperreAnfordern({ art: 'online', stand: 0 }));
    expect(alt.art).toBe('nicht-aktuell');
    expect((alt.rumpf as { kopf: number }).kopf).toBe(1);
    const b = await gB.sperreAnfordern({ art: 'online', stand: 1 });
    expect((await fehler(gA.sperreSignal(s.marke))).art).toBe('sperre-verloren');
    const pl = await gL.paketeHolen(0);
    expect(pl.pakete.map((x) => x.nr)).toEqual([1]);
    expect(pl.aelteste).toBe(1);
    await gB.sperreFreigeben(b.marke);
  });

  it('the offline lock: kept, lifted by another writer, the holder hands in proposals', async () => {
    const jetzt = (await gB.sperreStatus()).serverzeit;
    const off = await gA.sperreAnfordern({ art: 'offline', stand: 1, bis: jetzt + 3 * 86400 });
    expect(off.art).toBe('offline');
    const st = (await gL.sperreStatus()).sperre;
    expect(st).toMatchObject({ frei: false, art: 'offline', benutzer: 'alice', bis: jetzt + 3 * 86400 });
    expect((await fehler(gB.sperreAnfordern({ art: 'online', stand: 1 }))).art).toBe('sperre');
    expect((await fehler(gL.sperreAufheben())).art).toBe('verboten'); // a reader may not lift
    // a full state during the offline lock (the head cannot move): by bob, who has write right
    const v = await gB.vollstandLegen('2026-11-20', new Uint8Array([9, 9, 9]), 1);
    expect(v.id).toBe('2026-11-20');
    const auf = await gB.sperreAufheben();
    expect(auf).toMatchObject({ benutzer: 'alice', art: 'offline' });
    const meine = (await gA.sperreStatus(off.marke)).meine;
    expect(meine).toEqual({ gueltig: false, aufgehoben: true });
    expect((await fehler(gA.paketeSenden(new Uint8Array([4]), 'c2ln', off.marke))).art).toBe('sperre');
    const vs = await gA.vorschlagSenden(new Uint8Array([7, 7, 7]), 'c2ln', off.marke);
    expect(vs.nr).toBeGreaterThan(0);
    expect((await fehler(gB.vorschlagSenden(new Uint8Array([7]), 'c2ln', off.marke))).art).toBe('verboten');
    const liste = await gB.vorschlaegeHolen(0);
    expect(liste).toHaveLength(1);
    expect([liste[0]?.benutzer, liste[0]?.basisNr, [...(liste[0]?.block ?? [])]]).toEqual(['alice', 1, [7, 7, 7]]);
    expect((await fehler(gL.vorschlaegeHolen(0))).art).toBe('verboten');
    await gB.vorschlagLoeschen(liste[0]?.nr ?? 0);
    expect(await gB.vorschlaegeHolen(0)).toHaveLength(0);
  });

  it('a new passphrase: the old secret goes, the new one brings the re-wrapped key', async () => {
    const alt = await anmeldegeheimnis(PASS.alice, 'alice', RUNDEN);
    const neuPass = 'Alices neue lange Passphrase';
    const neuGeh = await anmeldegeheimnis(neuPass, 'alice', RUNDEN);
    const bund = bundEintragAlsText(await eintragErzeugen('alice', neuPass, roh, RUNDEN, RUNDEN));
    await gA.benutzerPassphrase(alt, neuGeh, bund);
    await gA.benutzerAbmelden();
    expect((await fehler(gA.paketeHolen(0))).art).toBe('keine-sitzung');
    expect((await fehler(gA.benutzerAnmelden('alice', alt))).art).toBe('anmeldung-falsch');
    const a = await gA.benutzerAnmelden('alice', neuGeh);
    expect(await eintragOeffnen(bundEintragAusText(a.bund, RUNDEN), neuPass, RUNDEN)).toEqual(roh);
  });

  it('the rights are read live: taking them away shuts the session', async () => {
    await verwalter.benutzerRechte('lena', false, false);
    expect((await fehler(gL.paketeHolen(0))).art).toBe('verboten');
    await verwalter.benutzerEntfernen('lena');
    expect((await fehler(gL.benutzerAnmelden('lena', await anmeldegeheimnis(PASS.lena, 'lena', RUNDEN)))).art).toBe('anmeldung-falsch');
  });
});
