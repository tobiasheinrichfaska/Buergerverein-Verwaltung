// Proposals after a lifted offline lock against the real PHP server (`php -S`, SQLite): a device that worked under an
// offline lock which was lifted meanwhile hands in its pending changes as proposals instead of packages; a device with
// write right takes them in (they apply as open proposals on every device), decides one by one and the server's copy
// is deleted once the taking-in transactions are uploaded. Skipped without php.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { standPruefwert } from '../../src/logic/abgleich/anwenden';
import { antwortLesen } from '../../src/logic/abgleich/koppeln';
import { vorschlagsListe } from '../../src/logic/abgleich/vorschlaege';
import { aendern, vorschlagPruefen } from '../../src/logic/modell/bestand';
import { wertAm } from '../../src/logic/modell/eintraege';
import { anwendStandVon, ausstehendVon } from '../../src/logic/speicher/anwendstand';
import type { Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import { bestandLaden, bestandSpeichern } from '../../src/io/ablage';
import { aenderungAusfuehren, aktionAusfuehren } from '../../src/io/abgleich/aktion';
import { kopplungAnnehmen, kopplungErstellen } from '../../src/io/abgleich/koppeln';
import { Maschine } from '../../src/io/abgleich/maschine';
import { nachOfflineSperre, sperreAufgehoben } from '../../src/io/abgleich/vorschlaege';
import { ausgangLaden } from '../../src/io/ausgang';
import { ServerClient } from '../../src/io/server/client';
import { serverAdresseSetzen } from '../../src/io/server/zugang';
import { benutzerBeimServerAnlegen } from '../../src/io/serverBenutzer';
import { anmeldegeheimnis } from '../../src/logic/speicher/anmeldegeheimnis';
import { beispielstand } from '../logic/speicher/beispielstand';
import { mapKasten } from './abgleich/hilfen';

const SERVER = join(__dirname, '../../server');
const EINRICHTUNG = 'einrichtungscode-fuer-den-test';
const RUNDEN = 1000;
const opt = { loginRunden: RUNDEN, bundRunden: RUNDEN };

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
  'Vorschläge nach dem Aufheben einer Offline-Sperre gegen den echten PHP-Server',
  () => {
    let ordner = '';
    let proc: ChildProcess | undefined;
    let basis = '';

    beforeEach(async () => {
      ordner = mkdtempSync(join(tmpdir(), 'bv-it-vs-'));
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

    const stand = async (k: ReturnType<typeof mapKasten>) => {
      const g = await bestandLaden(k);
      if (g.art !== 'da') throw new Error(`kein Bestand: ${g.art}`);
      return anwendStandVon((g as { stand: Vereinsstand }).stand);
    };

    it('handed in as proposals, taken in, decided one by one, deleted at the server; a valid lock hands in nothing', async () => {
      // A: founder and verwalter device; alice (A's server user) may write
      const kA = mapKasten();
      await serverAdresseSetzen(kA, basis);
      const cA = new ServerClient({ adresse: basis, kasten: kA });
      await cA.einladungAnnehmen(EINRICHTUNG, 'Gerät A');
      let nA = 0;
      const mA = new Maschine({
        kasten: kA,
        server: cA,
        benutzer: () => 'anna',
        neueKennung: () => `a-${++nA}`,
      });
      await bestandSpeichern(kA, beispielstand());
      const { verein } = await mA.gruenden({
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraetename: 'Gerät A',
      });
      await mA.abgleichen();
      for (const n of ['alice', 'bob'])
        expect(
          await benutzerBeimServerAnlegen({
            kasten: kA,
            client: cA,
            kennung: n,
            passphrase: `${n} lange Passphrase`,
            ...opt,
          }),
        ).toEqual({ art: 'ok' });

      // B: coupled, bob's device
      const einladung = await kopplungErstellen({ kasten: kA, client: cA, verein, runden: RUNDEN });
      const kB = mapKasten();
      const angenommen = await kopplungAnnehmen({
        kasten: kB,
        minRunden: 1_000,
        text: einladung.text,
        code: einladung.code.toLowerCase().replace(/-/g, ' '),
        geraetename: 'Gerät B',
      });
      const cB = new ServerClient({ adresse: basis, kasten: kB });
      let nB = 0;
      const mB = new Maschine({
        kasten: kB,
        server: cB,
        benutzer: () => 'anna',
        neueKennung: () => `b-${++nB}`,
      });
      await mA.geraetAufnehmen(await antwortLesen(angenommen.antwort), 'anna');
      await mA.abgleichen();
      await mB.abgleichen();

      // the server users log in (their devices carry the session)
      await cA.benutzerAnmelden(
        'alice',
        await anmeldegeheimnis('alice lange Passphrase', 'alice', RUNDEN),
      );
      await cB.benutzerAnmelden(
        'bob',
        await anmeldegeheimnis('bob lange Passphrase', 'bob', RUNDEN),
      );

      // B takes an offline lock and works
      const s0 = await cB.sperreStatus();
      const lock = await cB.sperreAnfordern({
        art: 'offline',
        stand: s0.kopf,
        bis: s0.serverzeit + 3 * 86_400,
      });
      expect(await sperreAufgehoben(cB, lock.marke)).toBe(false);
      // a lock still valid: nothing is handed in
      expect(await nachOfflineSperre(mB, cB, lock.marke)).toEqual({ art: 'nicht-aufgehoben' });
      const person = [...(await mB.sicht()).bestand.objekte.values()].find(
        (o) => o.art === 'person',
      );
      expect(person).toBeDefined();
      const id = person?.id ?? '';
      const alt = wertAm(person?.felder.nachname, '2026-11-21');
      const e = (wert: string) => ({
        wert,
        erfasstAm: '2026-11-21T10:00:00',
        quelle: 'app' as const,
      });
      await aenderungAusfuehren(mB, 'mitglieder', (x) =>
        aendern(x, 'off-1', id, 'nachname', [e('Offline-Name')], {
          am: '2026-11-21T10:00:00',
          von: 'anna',
        }),
      );
      await aenderungAusfuehren(mB, 'mitglieder', (x) =>
        aendern(x, 'off-2', id, 'vorname', [e('Offline-Vorname')], {
          am: '2026-11-21T10:00:01',
          von: 'anna',
        }),
      );
      expect(ausstehendVon(await stand0(kB))).toHaveLength(2);

      // meanwhile alice lifts the lock; she and the others go on
      await cA.sperreAufheben();
      expect(await sperreAufgehoben(cB, lock.marke)).toBe(true);

      // B returns: its pending transactions go as proposals, not as packages; its pending list is empty
      const kopfVorher = (await cB.paketeHolen(0, 1)).hoechste;
      const r = await nachOfflineSperre(mB, cB, lock.marke);
      expect(r).toMatchObject({ art: 'als-vorschlaege', abgegeben: 2 });
      expect((await cB.paketeHolen(0, 1)).hoechste).toBe(kopfVorher); // no package arrived
      expect(ausstehendVon(await stand0(kB))).toHaveLength(0);
      expect((await ausgangLaden(kB)).filter((x) => x.ausgang.art === 'vorschlag')).toHaveLength(2);
      expect(
        wertAm((await mB.sicht()).bestand.objekte.get(id)?.felder.nachname, '2026-11-21'),
      ).toBe(alt);
      expect((await cA.vorschlaegeHolen(0)).map((x) => x.benutzer)).toEqual(['bob', 'bob']);

      // A (write right) takes them in: two transactions of A, uploaded, then deleted at the server
      const a1 = await mA.vorschlaegeAufnehmen(cA);
      expect(a1).toEqual({ aufgenommen: 2, geloescht: 2, uebrig: 0, meldungen: [] });
      expect(await cA.vorschlaegeHolen(0)).toHaveLength(0);
      // a repeat takes in nothing twice
      expect(await mA.vorschlaegeAufnehmen(cA)).toMatchObject({
        aufgenommen: 0,
        geloescht: 0,
        uebrig: 0,
      });

      await mB.abgleichen();
      await mA.abgleichen();
      for (const m of [mA, mB]) {
        const b = (await m.sicht()).bestand;
        expect(wertAm(b.objekte.get(id)?.felder.nachname, '2026-11-21')).toBe(alt); // nothing changed yet
        const z = vorschlagsListe(b, '2026-11-21', anwendStandVon(await m.anzeige()).gruppen);
        expect(z.map((x) => x.feld).sort()).toEqual(['nachname', 'vorname']);
        expect(
          z.every(
            (x) => !x.gruppe && x.grund.includes('Offline-Änderung einer aufgehobenen Sperre'),
          ),
        ).toBe(true);
      }
      expect(standPruefwert(await stand(kA))).toBe(standPruefwert(await stand(kB)));

      // decided one by one: the name is taken over (as shown: before / now / proposed), the first name refused
      const b0 = (await mA.sicht()).bestand;
      const z = vorschlagsListe(b0, '2026-11-21', anwendStandVon(await mA.anzeige()).gruppen);
      const name = z.find((x) => x.feld === 'nachname');
      const vorname = z.find((x) => x.feld === 'vorname');
      const p = vorschlagPruefen(b0, name?.id ?? '');
      expect(p.vorgeschlagen.map((x) => x.wert)).toEqual(['Offline-Name']);
      await aktionAusfuehren(mA, 'vorschlag-bestaetigen', {
        vorschlagId: name?.id ?? '',
        bearbeitet: p.vorgeschlagen,
      });
      await aktionAusfuehren(mA, 'vorschlag-verwerfen', { vorschlagId: vorname?.id ?? '' });
      await mA.abgleichen();
      await mB.abgleichen();
      for (const m of [mA, mB]) {
        const b = (await m.sicht()).bestand;
        expect(wertAm(b.objekte.get(id)?.felder.nachname, '2026-11-21')).toBe('Offline-Name');
        expect(wertAm(b.objekte.get(id)?.felder.vorname, '2026-11-21')).not.toBe('Offline-Vorname');
        expect(
          vorschlagsListe(b, '2026-11-21', anwendStandVon(await m.anzeige()).gruppen),
        ).toHaveLength(0);
      }
      expect(standPruefwert(await stand(kA))).toBe(standPruefwert(await stand(kB)));
      // B's device numbers go on: its next transaction is applied everywhere (no gap)
      await aenderungAusfuehren(mB, 'mitglieder', (x) =>
        aendern(x, 'nach-1', id, 'titel', [e('Dr.')], { am: '2026-11-21T11:00:00', von: 'anna' }),
      );
      await mB.abgleichen();
      await mA.abgleichen();
      expect(wertAm((await mA.sicht()).bestand.objekte.get(id)?.felder.titel, '2026-11-21')).toBe(
        'Dr.',
      );
      expect(standPruefwert(await stand(kA))).toBe(standPruefwert(await stand(kB)));
    }, 240_000);

    const stand0 = async (k: ReturnType<typeof mapKasten>) => {
      const g = await bestandLaden(k);
      if (g.art !== 'da') throw new Error(`kein Bestand: ${g.art}`);
      return (g as { stand: Vereinsstand }).stand;
    };
  },
);
