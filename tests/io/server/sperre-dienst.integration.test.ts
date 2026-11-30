// The write lock service (`io/sperre.ts`) with the real client against the real PHP server (`php -S`, SQLite),
// the club's rights switched on: take, send under the mark, full state with the mark, give back, the offline
// lock, a full state during another's offline lock, lifting, a reader. Skipped without `php`.
import { testTresor } from '../tresorHilfe';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Kasten } from '../../../src/io/ablage';
import { SperreDienst } from '../../../src/io/sperre';
import { ServerClient } from '../../../src/io/server/client';
import { anmeldegeheimnis } from '../../../src/logic/speicher/anmeldegeheimnis';
import { bundEintragAlsText } from '../../../src/logic/speicher/bundText';
import { eintragErzeugen } from '../../../src/logic/speicher/zugangseintrag';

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

describe.skipIf(!hatPhp)('Schreibsperre-Dienst gegen den echten PHP-Server', () => {
  let ordner = '';
  let proc: ChildProcess | undefined;
  let basis = '';
  const neu = () => new ServerClient({ adresse: basis, kasten: mapKasten() });
  let verwalter: ServerClient;
  const PASS: Record<string, string> = { alice: 'Alices lange Passphrase', bob: 'Bobs lange Passphrase', lena: 'Lenas lange Passphrase' };

  /** A device with its own client, its own store and a service; the „sync“ is a stand-in that sends `ausstehend` packages. */
  async function geraet(name: 'alice' | 'bob' | 'lena') {
    const client = neu();
    await client.einladungAnnehmen((await verwalter.einladungErstellen()).einladungscode);
    await client.benutzerAnmelden(name, await anmeldegeheimnis(PASS[name] ?? '', name, RUNDEN));
    const kasten = mapKasten();
    const g = {
      client,
      kasten,
      stand: 0,
      ausstehend: 0,
      gesendet: [] as number[],
      vollstaende: [] as { bisNr: number; mitMarke: boolean }[],
      dienst: undefined as unknown as SperreDienst,
    };
    g.dienst = new SperreDienst({
      kasten,
      server: () => client,
      benutzer: () => name,
      stand: async () => g.stand,
      abgleichen: async () => {
        try {
          g.stand = (await client.paketeHolen(0, 1)).hoechste;
          // own pending packages go up under the mark; without one they wait (the machine's rule)
          while (g.ausstehend > 0) {
            const marke = g.dienst.marke();
            if (marke === undefined) break;
            const p = await client.paketeSenden(new Uint8Array([g.stand + 1, 7, 7]), 'c2ln', marke);
            g.gesendet.push(p.nr);
            g.stand = p.nr;
            g.ausstehend--;
          }
          return undefined;
        } catch (e) {
          return e instanceof Error ? e.message : String(e);
        }
      },
      ungespeichert: () => g.ausstehend > 0,
      vollstand: async () => {
        const marke = g.dienst.marke();
        await client.vollstandLegen('2026-11-21', new Uint8Array([9, 9, 9]), g.stand, marke);
        g.vollstaende.push({ bisNr: g.stand, mitMarke: marke !== undefined });
        await kasten.put('vollstand:letzter', { eingang: g.stand, zeitMs: Date.now() });
      },
      schreibenderTab: () => true,
      zone: 'UTC',
    });
    return g;
  }

  beforeAll(async () => {
    ordner = mkdtempSync(join(tmpdir(), 'bv-it-sd-'));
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
    verwalter = neu();
    await verwalter.einladungAnnehmen(EINRICHTUNG, 'Verwalter');
    const roh = crypto.getRandomValues(new Uint8Array(32));
    for (const [name, schreiben] of [['alice', true], ['bob', true], ['lena', false]] as const) {
      await verwalter.benutzerAnlegen({
        name,
        auth: await anmeldegeheimnis(PASS[name] ?? '', name, RUNDEN),
        lesen: true,
        schreiben,
        bund: bundEintragAlsText(await eintragErzeugen(name, PASS[name] ?? '', roh, RUNDEN, RUNDEN)),
      });
    }
  }, 30_000);

  afterAll(() => {
    proc?.kill();
    if (ordner) rmSync(ordner, { recursive: true, force: true });
  });

  it('write, send under the mark, full state with the mark, give back; others read meanwhile', async () => {
    const alice = await geraet('alice');
    const bob = await geraet('bob');
    await alice.dienst.starten();
    await bob.dienst.starten();
    expect(alice.dienst.ansicht().zustand.art).toBe('frei');
    // read-only: a package would wait
    alice.ausstehend = 2;
    await alice.dienst.aktualisieren();
    expect(alice.dienst.marke()).toBeUndefined();
    expect(await alice.dienst.schreiben()).toBe(true); // the sync inside sends the two drafts
    expect(alice.gesendet).toEqual([1, 2]);
    expect(alice.dienst.ansicht().zustand.art).toBe('meine-online');
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().oberflaeche.text).toMatch(/^Lesemodus – alice schreibt gerade seit \d\d:\d\d\.$/);
    expect(await bob.dienst.schreiben()).toBe(false);
    expect(await alice.dienst.fertig()).toBe(true);
    expect(alice.vollstaende).toEqual([{ bisNr: 2, mitMarke: true }]);
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().zustand.art).toBe('frei');
    // bob is behind (stand 0): „Schreiben“ first brings him to the head
    expect(await bob.dienst.schreiben()).toBe(true);
    expect(bob.stand).toBe(2);
    await bob.dienst.fertig();
    alice.dienst.beenden();
    bob.dienst.beenden();
  });

  it('the offline lock: others see it, a full state without own lock, lifting, the holder is told', async () => {
    const alice = await geraet('alice');
    const bob = await geraet('bob');
    const lena = await geraet('lena');
    alice.stand = 2;
    bob.stand = 2;
    await alice.dienst.starten();
    expect(await alice.dienst.offlineBeantragen(2)).toBe(true);
    expect(alice.dienst.ansicht().zustand).toMatchObject({ art: 'meine-offline' });
    // work offline: drafts do not go up before the return
    alice.ausstehend = 3;
    await alice.dienst.aktualisieren();
    expect(alice.dienst.marke()).toBeUndefined();
    // bob (write right) sees it; one full state is due and goes without a lock of his own (head stands still)
    await bob.dienst.starten();
    expect(bob.dienst.ansicht().oberflaeche.text).toMatch(/^Lesemodus – alice arbeitet offline seit .* bis .*\.$/);
    await vi.waitFor(() => expect(bob.vollstaende).toEqual([{ bisNr: 2, mitMarke: false }]));
    // a reader sees the same, may not write and may not lift
    await lena.dienst.starten();
    expect(lena.dienst.ansicht().zustand.art).toBe('fremd-offline');
    expect(await lena.dienst.schreiben()).toBe(false);
    expect(lena.dienst.ansicht().meldung?.text).toBe('Du hast am Server kein Schreibrecht.');
    expect(await lena.dienst.aufheben()).toBeUndefined();
    // bob lifts
    expect(await bob.dienst.aufheben()).toMatchObject({ benutzer: 'alice', art: 'offline' });
    await alice.dienst.aktualisieren();
    const a = alice.dienst.ansicht();
    expect(a.zustand.art).toBe('aufgehoben');
    expect(a.oberflaeche.nurLesen).toBe(true);
    expect(alice.dienst.marke()).toBeUndefined();
    expect(alice.ausstehend).toBe(3); // the draft is untouched
    await alice.dienst.verstanden();
    expect(alice.dienst.ansicht().zustand.art).toBe('frei');
    for (const g of [alice, bob, lena]) g.dienst.beenden();
  });

  it('the offline lock handed back: the drafts go up under its mark, then the lock is gone', async () => {
    const alice = await geraet('alice');
    const bob = await geraet('bob');
    alice.stand = 2;
    await alice.dienst.starten();
    await bob.dienst.starten();
    expect(await alice.dienst.offlineBeantragen(1)).toBe(true);
    alice.ausstehend = 2;
    expect(await alice.dienst.offlineZurueckgeben()).toBe(true);
    expect(alice.gesendet).toEqual([3, 4]);
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().zustand.art).toBe('frei');
    alice.dienst.beenden();
    bob.dienst.beenden();
  });

  it('a lost online lock: the other user took it after it ran out; the old holder is read-only with a draft', async () => {
    const alice = await geraet('alice');
    const bob = await geraet('bob');
    alice.stand = 4;
    bob.stand = 4;
    await alice.dienst.starten();
    await bob.dienst.starten();
    expect(await alice.dienst.schreiben()).toBe(true);
    // the lock is lifted by bob (as if it had run out and he had taken it)
    await bob.dienst.aktualisieren();
    await bob.dienst.aufheben();
    await bob.dienst.schreiben();
    alice.ausstehend = 1;
    // alice's package is refused: no valid mark
    const marke = alice.dienst.marke();
    expect(marke).toBeDefined();
    await alice.dienst.aktualisieren();
    expect(alice.dienst.ansicht().zustand.art).toBe('aufgehoben');
    expect(alice.dienst.ansicht().oberflaeche.text).toContain('Entwurf');
    expect(alice.ausstehend).toBe(1);
    await bob.dienst.fertig();
    alice.dienst.beenden();
    bob.dienst.beenden();
  });
});
