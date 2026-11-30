// The server deletes old packages (retention). A device that still needs one of them must say so instead of
// going on silently. Stand-in server that deletes like `server/src/Pakete.php`: the head stays, `aelteste`
// is the lowest number left, 0 for an empty table.
import { afterEach, describe, expect, it } from 'vitest';
import { abgleichAktivSetzen } from '../../../src/io/abgleich/aktion';
import { epochenLaden, vereinsZugangLaden } from '../../../src/io/abgleich/vereinsschluessel';
import { vereinsschluesselRohLaden } from '../../../src/io/abgleich/vereinsschluessel';
import { vereinsZugangSpeichern } from '../../../src/io/abgleich/vereinsschluessel';
import type { BetriebServer } from '../../../src/io/abgleich/betrieb';
import {
  antwortVon,
  betriebBauen,
  fakeServer,
  geraetBauen,
  geraetId,
  type FakeServer,
} from './hilfen';

function aufraeumend(server: FakeServer, n: number) {
  const basis = server.fuer(geraetId(n));
  const weg = { bis: 0 };
  const zugang: BetriebServer = {
    ...basis,
    paketeHolen: async (seit, limit) => {
      const liste = await basis.paketeHolen(Math.max(seit, weg.bis), limit);
      const da = server.pakete.find((p) => p.nr > weg.bis);
      return { ...liste, letzte: liste.pakete.at(-1)?.nr ?? seit, aelteste: da?.nr ?? 0 };
    },
  };
  return { zugang, weg };
}

/** A founds; B is coupled and up to date; then A writes two more packages B has not fetched. */
async function zurueckliegend() {
  const server = fakeServer();
  const a = await geraetBauen(server, 1);
  await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
  await a.maschine.abgleichen();
  const { zugang, weg } = aufraeumend(server, 2);
  const b = await geraetBauen(server, 2, 'anna', { server: zugang });
  await vereinsZugangSpeichern(
    b.kasten,
    (await vereinsZugangLaden(a.kasten))?.verein ?? '',
    (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    (await epochenLaden(a.kasten)) ?? [],
  );
  await a.maschine.geraetAufnehmen(await antwortVon(b, 'Gerät B'), 'anna');
  await a.maschine.abgleichen();
  await b.maschine.abgleichen();
  const stand = (await b.maschine.status()).eingang;
  for (let i = 0; i < 2; i++) {
    await a.maschine.markeSetzen();
    await a.maschine.abgleichen();
  }
  return { server, a, b, weg, zugang, stand };
}

const MELDUNG = /Der Vereinsserver hat Änderungen schon gelöscht, die diesem Gerät noch fehlen/;

afterEach(() => abgleichAktivSetzen(undefined));

describe('the server has deleted packages this device still needs', () => {
  it('some are left, but not the next one: the round fails with a message', async () => {
    const { server, b, weg, stand } = await zurueckliegend();
    weg.bis = stand + 1;
    expect(server.pakete.length).toBeGreaterThan(weg.bis);
    await expect(b.maschine.holen()).rejects.toThrow(MELDUNG);
    await expect(b.maschine.abgleichen()).rejects.toThrow(MELDUNG);
    expect((await b.maschine.status()).eingang).toBe(stand);
  });

  it('none are left (empty table): the round fails with a message', async () => {
    const { server, b, weg, stand } = await zurueckliegend();
    weg.bis = server.pakete.length;
    await expect(b.maschine.holen()).rejects.toThrow(MELDUNG);
    expect((await b.maschine.status()).eingang).toBe(stand);
  });

  it('only packages the device has already are gone: all is well', async () => {
    const { server, a, b, weg, stand } = await zurueckliegend();
    weg.bis = stand;
    await b.maschine.holen();
    expect((await b.maschine.status()).eingang).toBe((await a.maschine.status()).eingang);
    // up to date and the table empty: nothing is missing
    weg.bis = server.pakete.length;
    await expect(b.maschine.holen()).resolves.toMatchObject({ angewendet: 0 });
  });

  it('the status of the app shows the message and no successful round', async () => {
    const { server, b, weg, zugang, stand } = await zurueckliegend();
    weg.bis = server.pakete.length;
    const betrieb = betriebBauen(server, b, 'anna', { server: () => zugang });
    await betrieb.neuPruefen();
    await betrieb.anstossen();
    const z = betrieb.zustand();
    expect(z.fehler).toMatch(MELDUNG);
    expect(z.fehler).toContain(`Stand dieses Geräts: ${stand}`);
    expect(z.zeile.kurz).toContain('Abgleich gestört');
    expect(z.letzterErfolg).toBeUndefined();
    betrieb.beenden();
  });
});
