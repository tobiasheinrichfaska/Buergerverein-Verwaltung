// Refilling a device (`geraetNeuBefuellen`) must not report success when the stock did not arrive. The real
// client's calls are answered by the stand-in server (no PHP needed).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Maschine } from '../../src/io/abgleich/maschine';
import { datenBeiSperreLoeschen, loeschMarke } from '../../src/io/geraet';
import { ServerClient, ServerFehler } from '../../src/io/server/client';
import {
  epochenLaden,
  vereinsschluesselRohLaden,
  vereinsZugangSpeichern,
} from '../../src/io/abgleich/vereinsschluessel';
import { vereinsZugangLaden } from '../../src/io/abgleich/vereinsschluessel';
import { geraetNeuBefuellen, WiederbefuellenFehler } from '../../src/io/wiederbefuellen';
import { serverBundErzeugen } from '../../src/logic/speicher/vereinsNutzlast';
import {
  antwortVon,
  fakeServer,
  geraetBauen,
  type FakeServer,
  type TestGeraet,
} from './abgleich/hilfen';

const PASS = 'Annas lange Passphrase';
const RUNDEN = 1000;

afterEach(() => vi.restoreAllMocks());

async function gruenden(server: FakeServer): Promise<TestGeraet> {
  const a = await geraetBauen(server, 1);
  await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
  await a.maschine.abgleichen();
  return a;
}

/** A device coupled by `a` with all the keys `a` holds, and up to date. */
async function koppeln(server: FakeServer, a: TestGeraet, n: number): Promise<TestGeraet> {
  const d = await geraetBauen(server, n);
  await vereinsZugangSpeichern(
    d.kasten,
    (await vereinsZugangLaden(a.kasten))?.verein ?? '',
    (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    (await epochenLaden(a.kasten)) ?? [],
  );
  await a.maschine.geraetAufnehmen(await antwortVon(d, `Gerät ${n}`), 'anna');
  await a.maschine.abgleichen();
  await a.maschine.abgleichen();
  await d.maschine.abgleichen();
  return d;
}

/**
 * Answers the client's calls for the device `g`: the login hands out the club access sealed with the
 * founding key (as the real server holds it), `geloeschtBis` = packages deleted by the retention.
 */
async function anschliessen(server: FakeServer, a: TestGeraet, g: TestGeraet, geloeschtBis = 0) {
  const bund = await serverBundErzeugen(
    'anna',
    PASS,
    {
      verein: (await vereinsZugangLaden(a.kasten))?.verein ?? '',
      schluessel: (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    },
    RUNDEN,
    RUNDEN,
  );
  const s = server.fuer(g.id);
  const p = ServerClient.prototype;
  vi.spyOn(p, 'benutzerAnmelden').mockImplementation(
    async () => ({ bund, serverzeit: server.zeit }) as never,
  );
  vi.spyOn(p, 'benutzerAbmelden').mockResolvedValue(undefined);
  vi.spyOn(p, 'paketeHolen').mockImplementation(async (seit, limit) => {
    const liste = await s.paketeHolen(Math.max(seit, geloeschtBis), limit);
    const da = server.pakete.find((x) => x.nr > geloeschtBis);
    return { ...liste, letzte: liste.pakete.at(-1)?.nr ?? seit, aelteste: da?.nr ?? 0 };
  });
  vi.spyOn(p, 'dokumentHolen').mockImplementation(
    async (k) => (await s.dokumentHolen(k)) as Uint8Array<ArrayBuffer>,
  );
  vi.spyOn(p, 'vollstandListe').mockImplementation(async () => (await s.vollstandListe?.()) ?? []);
}

const befuellen = (g: TestGeraet) =>
  geraetNeuBefuellen({
    kasten: g.kasten,
    benutzer: 'anna',
    passphrase: PASS,
    loginRunden: RUNDEN,
    bundRunden: RUNDEN,
  }).then(
    (ergebnis) => ({ ergebnis, fehler: undefined }),
    (fehler: unknown) => ({ ergebnis: undefined, fehler }),
  );

describe('refilling reports what did not arrive', () => {
  it('all packages deleted and no full state: no success, the device stays waiting', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const d = await geraetBauen(server, 4);
    await anschliessen(server, a, d, server.pakete.length);
    await datenBeiSperreLoeschen(d.kasten, { zeit: 5, anlass: 'karenz' }, undefined);
    const { ergebnis, fehler } = await befuellen(d);
    expect(ergebnis).toBeUndefined();
    expect(fehler).toBeInstanceOf(WiederbefuellenFehler);
    expect((fehler as WiederbefuellenFehler).art).toBe('kein-stand');
    expect((fehler as Error).message).toContain('die ältesten Pakete sind gelöscht');
    expect(await loeschMarke(d.kasten)).toBeDefined();
  });

  it('a key of an older epoch is missing: no success, the message names it', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    for (let i = 0; i < 2; i++) {
      await a.maschine.schluesselWechseln({ immer: true });
      await a.maschine.abgleichen();
      await a.maschine.abgleichen();
      await a.maschine.markeSetzen(); // a package sealed under the new key
      await a.maschine.abgleichen();
    }
    // coupled after both changes: an envelope only for the newest epoch
    const d = await koppeln(server, a, 4);
    await anschliessen(server, a, d);
    await datenBeiSperreLoeschen(d.kasten, { zeit: 5, anlass: 'karenz' }, undefined);
    const { ergebnis, fehler } = await befuellen(d);
    expect(ergebnis).toBeUndefined();
    expect(fehler).toBeInstanceOf(WiederbefuellenFehler);
    expect((fehler as WiederbefuellenFehler).art).toBe('unvollstaendig');
    expect((fehler as Error).message).toMatch(
      /Ab Änderung \d+ fehlt diesem Gerät der Vereinsschlüssel der Epoche 1/,
    );
    expect(await loeschMarke(d.kasten)).toBeDefined();
  });

  it('a repeat after a break goes on from what arrived, although older packages are gone by now', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const d = await koppeln(server, a, 4);
    await datenBeiSperreLoeschen(d.kasten, { zeit: 5, anlass: 'karenz' }, undefined);
    await anschliessen(server, a, d);
    // the network breaks after the first package (the look for a full state is left out)
    vi.spyOn(Maschine.prototype, 'beitreten').mockResolvedValueOnce({
      art: 'protokoll',
      grund: 'Test',
    });
    const holen = vi.mocked(ServerClient.prototype.paketeHolen);
    const ganz = holen.getMockImplementation();
    if (!ganz) throw new Error('no stand-in');
    holen.mockImplementation(async function (this: ServerClient, seit) {
      if (seit > 0) throw new ServerFehler('netz', 'weg');
      const liste = await ganz.call(this, seit, 1);
      return { ...liste, mehr: true };
    });
    expect(((await befuellen(d)).fehler as WiederbefuellenFehler).art).toBe('netz');

    expect((await d.maschine.status()).eingang).toBe(1);

    vi.restoreAllMocks();
    await anschliessen(server, a, d, 1);
    const { ergebnis, fehler } = await befuellen(d);
    expect(fehler).toBeUndefined();
    expect(ergebnis?.eingang).toBe(server.pakete.length);
    expect(await loeschMarke(d.kasten)).toBeUndefined();
  });
});
