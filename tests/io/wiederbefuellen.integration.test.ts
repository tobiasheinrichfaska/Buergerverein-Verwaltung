// Weg F': the 10-day deletion, the login and the refill — a device that deleted its data logs in at the real PHP
// server (`php -S`, SQLite), opens the club access sealed with its passphrase and fetches the stock again. Also the
// key hand-over: the verwalter device creates the user at the server together with the sealed club access.
// Skipped without php.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ankerAus } from '../../src/logic/abgleich/anker';
import { standPruefwert } from '../../src/logic/abgleich/anwenden';
import { antwortLesen } from '../../src/logic/abgleich/koppeln';
import { anwendStandVon } from '../../src/logic/speicher/anwendstand';
import type { Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import { bestandLaden, bestandSpeichern } from '../../src/io/ablage';
import { aenderungAusfuehren } from '../../src/io/abgleich/aktion';
import { ankerMerken } from '../../src/io/abgleich/anker';
import { kopplungAnnehmen, kopplungErstellen } from '../../src/io/abgleich/koppeln';
import { Maschine } from '../../src/io/abgleich/maschine';
import { vereinsZugangLaden } from '../../src/io/abgleich/vereinsschluessel';
import {
  datenBeiSperreLoeschen,
  gesperrtVomServer,
  kontaktVermerken,
  letzterKontakt,
  loeschMarke,
} from '../../src/io/geraet';
import { ServerClient, ServerFehler } from '../../src/io/server/client';
import { serverAdresseSetzen, serverAnmeldung } from '../../src/io/server/zugang';
import {
  benutzerBeimServerAnlegen,
  passphraseBeimServerAendern,
} from '../../src/io/serverBenutzer';
import {
  WiederbefuellenFehler,
  geraetNeuBefuellen,
  wartetAufBefuellung,
} from '../../src/io/wiederbefuellen';
import { objektAnlegen } from '../../src/logic/modell/bestand';
import { beispielstand } from '../logic/speicher/beispielstand';
import { mapKasten } from './abgleich/hilfen';

const SERVER = join(__dirname, '../../server');
const EINRICHTUNG = 'einrichtungscode-fuer-den-test';
const RUNDEN = 1000;
const PASS = 'Annas lange Passphrase';

const hatPhp = (() => {
  try {
    execFileSync('php', [
      '-r',
      'exit(extension_loaded("pdo_sqlite") && extension_loaded("openssl") ? 0 : 1);',
    ]);
    return true;
  } catch {
    return false;
  }
})();

const freierPort = () =>
  new Promise<number>((ok, nein) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
    s.on('error', nein);
  });

describe.skipIf(!hatPhp)(
  'Löschen nach der Frist, Anmelden und Wiederbefüllen gegen den echten PHP-Server',
  () => {
    let ordner = '';
    let proc: ChildProcess | undefined;
    let basis = '';

    beforeEach(async () => {
      ordner = mkdtempSync(join(tmpdir(), 'bv-it-wb-'));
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
  'bcrypt_kosten' => 4,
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

    afterEach(() => {
      proc?.kill();
      if (ordner) rmSync(ordner, { recursive: true, force: true });
    });

    async function einrichten() {
      const kasten = mapKasten();
      await serverAdresseSetzen(kasten, basis);
      const client = new ServerClient({ adresse: basis, kasten });
      await client.einladungAnnehmen(EINRICHTUNG, 'Gerät A');
      let n = 0;
      const maschine = new Maschine({
        kasten,
        server: client,
        benutzer: () => 'anna',
        neueKennung: () => `a-${++n}`,
        sperreAktiv: true,
      });
      await bestandSpeichern(kasten, beispielstand());
      const { verein } = await maschine.gruenden({
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraetename: 'Gerät A',
      });
      await maschine.abgleichen();
      return { kasten, client, maschine, verein };
    }

    async function koppeln(a: Awaited<ReturnType<typeof einrichten>>, name: string) {
      const einladung = await kopplungErstellen({
        kasten: a.kasten,
        client: a.client,
        verein: a.verein,
        runden: RUNDEN,
      });
      const kasten = mapKasten();
      const angenommen = await kopplungAnnehmen({
        kasten,
        minRunden: 1_000,
        text: einladung.text,
        code: einladung.code.toLowerCase().replace(/-/g, ' '),
        geraetename: name,
      });
      const client = new ServerClient({ adresse: basis, kasten });
      let n = 0;
      const maschine = new Maschine({
        kasten,
        server: client,
        benutzer: () => 'anna',
        neueKennung: () => `b-${++n}`,
      });
      await a.maschine.geraetAufnehmen(await antwortLesen(angenommen.antwort), 'anna');
      await a.maschine.abgleichen();
      await maschine.abgleichen();
      await ankerMerken(kasten, ankerAus((await maschine.sicht()).bestand));
      return { kasten, client, maschine };
    }

    const stand = async (k: ReturnType<typeof mapKasten>) => {
      const g = await bestandLaden(k);
      if (g.art !== 'da') throw new Error(`kein Bestand: ${g.art}`);
      return anwendStandVon((g as { stand: Vereinsstand }).stand);
    };

    it('key hand-over, deletion after the period, wrong login, refill by full state and by protocol, passphrase change', async () => {
      const a = await einrichten();
      const optionen = { loginRunden: RUNDEN, bundRunden: RUNDEN };

      // the verwalter creates the user at the server with the sealed club access
      expect(
        await benutzerBeimServerAnlegen({
          kasten: a.kasten,
          client: a.client,
          kennung: 'Anna',
          passphrase: PASS,
          ...optionen,
        }),
      ).toEqual({ art: 'ok' });
      expect(
        await benutzerBeimServerAnlegen({
          kasten: a.kasten,
          client: a.client,
          kennung: 'anna',
          passphrase: PASS,
          ...optionen,
        }),
      ).toEqual({ art: 'schon-da' });
      // a device with no server: nothing happens
      expect(
        (
          await benutzerBeimServerAnlegen({
            kasten: mapKasten(),
            kennung: 'x1',
            passphrase: PASS,
            ...optionen,
          })
        ).art,
      ).toBe('kein-server');

      const b = await koppeln(a, 'Gerät B');
      const c = await koppeln(a, 'Gerät C');
      // a full state, confirmed by a second device's mark (everybody at the same receipt number first)
      for (const m of [a.maschine, b.maschine, c.maschine, a.maschine]) await m.abgleichen();
      await a.maschine.vollstandSichern();
      await c.maschine.markeSetzen();
      await c.maschine.abgleichen();
      await a.maschine.abgleichen();
      await aenderungAusfuehren(a.maschine, 'mitglieder', (x) =>
        objektAnlegen(x, 'p-nachher', 'person'),
      );
      await a.maschine.abgleichen();
      await b.maschine.abgleichen();
      // what the app's rounds do: keep the devices' public keys (C's mark is checked with C's key)
      await ankerMerken(b.kasten, ankerAus((await b.maschine.sicht()).bestand));

      // B has no contact for 10 days: it deletes its data, stays enrolled and is not locked
      await kontaktVermerken(b.kasten, 1_000_000, 1_000_000);
      await datenBeiSperreLoeschen(b.kasten, { zeit: 5, anlass: 'karenz' }, undefined);
      expect((await bestandLaden(b.kasten)).art).toBe('leer');
      expect(await vereinsZugangLaden(b.kasten)).toBeUndefined();
      expect(await serverAnmeldung(b.kasten)).toBeDefined();
      expect(await gesperrtVomServer(b.kasten)).toBe(false);
      expect(await wartetAufBefuellung(b.kasten)).toBe(true);

      // a wrong passphrase: clear message, nothing more is deleted, no key ring, still waiting
      const falsch = await geraetNeuBefuellen({
        kasten: b.kasten,
        benutzer: 'anna',
        passphrase: 'Falsche lange Passphrase',
        ...optionen,
      }).catch((e: unknown) => e);
      expect(falsch).toBeInstanceOf(WiederbefuellenFehler);
      expect((falsch as WiederbefuellenFehler).art).toBe('falsch');
      expect(await wartetAufBefuellung(b.kasten)).toBe(true);
      expect(b.kasten.tresor.offen()).toBe(false);
      expect(await serverAnmeldung(b.kasten)).toBeDefined();

      // the right one: by full state (confirmed by C's mark), then the packages after it
      const r = await geraetNeuBefuellen({
        kasten: b.kasten,
        benutzer: ' Anna ',
        passphrase: PASS,
        ...optionen,
      });
      expect(r, r.grund).toMatchObject({ benutzer: 'anna', start: 'vollstand' });
      expect(await loeschMarke(b.kasten)).toBeUndefined();
      expect(await wartetAufBefuellung(b.kasten)).toBe(false);
      expect(await gesperrtVomServer(b.kasten)).toBe(false);
      expect(await letzterKontakt(b.kasten)).toBeGreaterThan(1_000_000);
      expect(b.kasten.tresor.offen()).toBe(false); // nobody is logged in: the local login follows
      // the local login works with the same passphrase and opens the stock, which equals the club's
      expect(await b.kasten.tresor.anmelden('anna', PASS)).toBe('ok');
      await a.maschine.abgleichen();
      const sa = await stand(a.kasten);
      const sb = await stand(b.kasten);
      expect(sb.eingang).toBe(sa.eingang);
      expect(standPruefwert(sb)).toBe(standPruefwert(sa));
      expect(sb.bestand.objekte.has('p-nachher')).toBe(true);

      // a second deletion; without a confirmed full state of its own anchors the protocol is replayed
      await datenBeiSperreLoeschen(c.kasten, { zeit: 6, anlass: 'uhr' }, undefined);
      const r2 = await geraetNeuBefuellen({
        kasten: c.kasten,
        benutzer: 'anna',
        passphrase: PASS,
        ...optionen,
      });
      expect(['vollstand', 'protokoll']).toContain(r2.start);
      expect(await c.kasten.tresor.anmelden('anna', PASS)).toBe('ok');
      expect(standPruefwert(await stand(c.kasten))).toBe(standPruefwert(sa));
    }, 240_000);

    // the server limits logins to five a minute per user: this part has its own server
    it('a new passphrase goes to the server too; the old one does not work any more, the new one does', async () => {
      const a = await einrichten();
      const optionen = { loginRunden: RUNDEN, bundRunden: RUNDEN };
      await benutzerBeimServerAnlegen({
        kasten: a.kasten,
        client: a.client,
        kennung: 'anna',
        passphrase: PASS,
        ...optionen,
      });
      const b = await koppeln(a, 'Gerät B');
      const neu = 'Annas neue lange Passphrase';
      expect(
        await passphraseBeimServerAendern({
          kasten: a.kasten,
          client: a.client,
          kennung: 'anna',
          alt: PASS,
          neu,
          ...optionen,
        }),
      ).toEqual({ art: 'ok' });
      await datenBeiSperreLoeschen(b.kasten, { zeit: 7, anlass: 'karenz' }, undefined);
      const alt = await geraetNeuBefuellen({
        kasten: b.kasten,
        benutzer: 'anna',
        passphrase: PASS,
        ...optionen,
      }).catch((e: unknown) => e);
      expect((alt as WiederbefuellenFehler).art).toBe('falsch');
      await geraetNeuBefuellen({
        kasten: b.kasten,
        benutzer: 'anna',
        passphrase: neu,
        ...optionen,
      });
      expect(await b.kasten.tresor.anmelden('anna', neu)).toBe('ok');
    }, 240_000);

    it('a block by the club after all: the refill finds it, deletes and locks', async () => {
      const a = await einrichten();
      const optionen = { loginRunden: RUNDEN, bundRunden: RUNDEN };
      await benutzerBeimServerAnlegen({
        kasten: a.kasten,
        client: a.client,
        kennung: 'anna',
        passphrase: PASS,
        ...optionen,
      });
      const b = await koppeln(a, 'Gerät B');
      const id = (await serverAnmeldung(b.kasten))?.geraetId ?? '';
      await datenBeiSperreLoeschen(b.kasten, { zeit: 5, anlass: 'karenz' }, undefined);
      await a.client.geraetSperren(id, true);
      const e = await geraetNeuBefuellen({
        kasten: b.kasten,
        benutzer: 'anna',
        passphrase: PASS,
        ...optionen,
      }).catch((x: unknown) => x);
      expect((e as WiederbefuellenFehler).art).toBe('gesperrt');
      expect(await gesperrtVomServer(b.kasten)).toBe(true);
      expect(await loeschMarke(b.kasten)).toMatchObject({ anlass: 'server' });
      expect(await wartetAufBefuellung(b.kasten)).toBe(false);
    }, 120_000);

    it('a device that is not enrolled gets a clear message', async () => {
      const e = await geraetNeuBefuellen({
        kasten: mapKasten(),
        benutzer: 'anna',
        passphrase: PASS,
      }).catch((x: unknown) => x);
      expect((e as WiederbefuellenFehler).art).toBe('kein-server');
      expect(e).not.toBeInstanceOf(ServerFehler);
    });
  },
);
