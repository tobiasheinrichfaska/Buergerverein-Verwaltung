import { testTresor, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { PLATZ_BESTAND, bestandSpeichern, tresorVon, type Kasten } from '../../src/io/ablage';
import { dateiSpeichern } from '../../src/io/dokumentablage';
import { vereinsZugangSpeichern } from '../../src/io/abgleich/vereinsschluessel';
import {
  K_GELOESCHT,
  datenBeiSperreLoeschen,
  geraetekennung,
  gesperrtVomServer,
  istSperrAnlass,
  kontaktVermerken,
  loeschMarke,
  loeschungFertig,
  nutzungVermerken,
  sperreAktivAus,
} from '../../src/io/geraet';
import { fakeServer, keinServer, sperrePruefen } from '../../src/io/serverKontakt';
import { TAG_MS } from '../../src/logic/geraete/frist';
import { beispielstand } from '../logic/speicher/beispielstand';

function mapKasten(): Kasten & { daten: Map<string, unknown>; tresor: TestTresor } {
  const daten = new Map<string, unknown>();
  return {
    daten,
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

const JETZT = 1000 * TAG_MS;
const keinLocal = { removeItem: () => undefined };

async function geraetMitDaten() {
  const k = mapKasten();
  await bestandSpeichern(k, beispielstand());
  await geraetekennung(k);
  k.daten.set('geraeteschluessel', 'schluessel');
  k.daten.set('echtheit:eigen', 'eigen');
  k.daten.set('echtheit:vertraute', [1]);
  await dateiSpeichern(k, new Uint8Array([1]));
  k.daten.set('benutzer', { x: 1 });
  return k;
}

const geloescht = (k: { tresor: TestTresor }) => !k.tresor.env.blobs.has(PLATZ_BESTAND);

describe('sperrePruefen: grace period (lock on)', () => {
  for (const [tage, erwartet] of [
    [6, 'ok'],
    [7, 'warnung'],
    [9, 'warnung'],
    [10, 'geloescht'],
    [11, 'geloescht'],
  ] as const) {
    it(`day ${tage} without contact (server unreachable) → ${erwartet}`, async () => {
      const k = await geraetMitDaten();
      await kontaktVermerken(k, JETZT - tage * TAG_MS, JETZT - tage * TAG_MS);
      const p = await sperrePruefen(k, keinServer, JETZT, true, keinLocal);
      expect(p.art).toBe(erwartet);
      expect(geloescht(k)).toBe(erwartet === 'geloescht');
      if (p.art === 'geloescht') expect(p.marke.anlass).toBe('karenz');
    });
  }
  it('day 10 but the server is reachable and does not block: contact resets, nothing deleted', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT - 12 * TAG_MS, JETZT - 12 * TAG_MS);
    const s = fakeServer(() => JETZT);
    const p = await sperrePruefen(k, s, JETZT, true, keinLocal);
    expect(p).toMatchObject({ art: 'ok', erreicht: true });
    expect(geloescht(k)).toBe(false);
    expect(k.daten.has(K_GELOESCHT)).toBe(false);
  });
  it('a warning day with the server reachable clears the warning', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT - 8 * TAG_MS, JETZT - 8 * TAG_MS);
    expect((await sperrePruefen(k, keinServer, JETZT, true, keinLocal)).art).toBe('warnung');
    expect(
      (
        await sperrePruefen(
          k,
          fakeServer(() => JETZT),
          JETZT,
          true,
          keinLocal,
        )
      ).art,
    ).toBe('ok');
  });
  it('clock set back, server unreachable → deleted', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT, JETZT);
    await nutzungVermerken(k, JETZT + TAG_MS);
    const p = await sperrePruefen(k, keinServer, JETZT, true, keinLocal);
    expect(p).toMatchObject({ art: 'geloescht', marke: { anlass: 'uhr' } });
    expect(geloescht(k)).toBe(true);
  });
  it('clock set back but the server reachable → contact trusts the time again', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT, JETZT);
    await nutzungVermerken(k, JETZT + TAG_MS);
    const p = await sperrePruefen(
      k,
      fakeServer(() => JETZT),
      JETZT,
      true,
      keinLocal,
    );
    expect(p.art).toBe('ok');
    expect(geloescht(k)).toBe(false);
  });
  it('server says blocked → deleted at once, even with fresh contact', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT, JETZT);
    const s = fakeServer(() => JETZT);
    s.gesperrt = true;
    const p = await sperrePruefen(k, s, JETZT, true, keinLocal);
    expect(p).toMatchObject({ art: 'geloescht', marke: { anlass: 'server', zeit: JETZT } });
    expect(geloescht(k)).toBe(true);
  });
  it('never any contact and no server → deleted', async () => {
    const k = await geraetMitDaten();
    expect((await sperrePruefen(k, keinServer, JETZT, true, keinLocal)).art).toBe('geloescht');
  });
  it('a throwing server counts as unreachable', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT - 2 * TAG_MS, JETZT - 2 * TAG_MS);
    const p = await sperrePruefen(
      k,
      {
        lebenszeichen: async () => {
          throw new Error('netz');
        },
      },
      JETZT,
      true,
      keinLocal,
    );
    expect(p.art).toBe('ok');
    expect(geloescht(k)).toBe(false);
  });
});

describe('sperrePruefen: lock off', () => {
  it('asks no server, deletes nothing, even after 40 days', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT - 40 * TAG_MS);
    const s = fakeServer(() => JETZT);
    s.gesperrt = true;
    const p = await sperrePruefen(k, s, JETZT, false, keinLocal);
    expect(p.art).toBe('ok');
    expect(s.aufrufe).toBe(0);
    expect(geloescht(k)).toBe(false);
  });

  it('a deletion that was begun (the club blocked the device through the sync) is finished and shown anyway', async () => {
    const k = await geraetMitDaten();
    k.daten.set(K_GELOESCHT, { zeit: JETZT - 1000, anlass: 'server' });
    k.daten.set('abgleich:marken', [{ geraet: 'x' }]);
    const p = await sperrePruefen(
      k,
      fakeServer(() => JETZT),
      JETZT,
      false,
      keinLocal,
    );
    expect(p.art).toBe('geloescht');
    expect(geloescht(k)).toBe(true);
    expect(k.daten.has('abgleich:marken')).toBe(false);
  });
});

describe('build switch', () => {
  it('off by default, on for an / fake', () => {
    expect(sperreAktivAus({})).toBe(false);
    expect(sperreAktivAus({ VITE_SPERRE: 'aus' })).toBe(false);
    expect(sperreAktivAus({ VITE_SPERRE: 'an' })).toBe(true);
    expect(sperreAktivAus({ VITE_SPERRE: 'fake' })).toBe(true);
  });
  it('always off in the test area build (test instance)', () => {
    expect(sperreAktivAus({ VITE_SPERRE: 'an', MODE: 'testbereich' })).toBe(false);
  });
});

describe('deletion', () => {
  it('removes everything but device key, own signing key, id and times; writes the marker first', async () => {
    const k = await geraetMitDaten();
    const kennung = await geraetekennung(k);
    await kontaktVermerken(k, JETZT, JETZT);
    const entfernt: string[] = [];
    await datenBeiSperreLoeschen(
      k,
      { zeit: 42, anlass: 'karenz' },
      { removeItem: (s) => void entfernt.push(s) },
    );
    expect([...k.tresor.env.blobs.keys()]).toEqual([]); // stock, files, ring: the vault starts anew
    for (const platz of ['benutzer', 'echtheit:vertraute'])
      expect(k.daten.has(platz), platz).toBe(false);
    expect(entfernt).toEqual(['bv-abgleich-marke', 'bv-abgleich-geraet']);
    expect(k.daten.get('geraeteschluessel')).toBe('schluessel');
    expect(k.daten.get('echtheit:eigen')).toBe('eigen');
    expect(await geraetekennung(k)).toBe(kennung);
    expect(await loeschMarke(k)).toEqual({ zeit: 42, anlass: 'karenz' });
  });
  it('an interrupted deletion (marker there, data left) is finished at the next start', async () => {
    const k = await geraetMitDaten();
    k.daten.set(K_GELOESCHT, { zeit: 7, anlass: 'server' });
    const p = await sperrePruefen(
      k,
      fakeServer(() => JETZT),
      JETZT,
      true,
      keinLocal,
    );
    expect(p).toMatchObject({ art: 'geloescht', marke: { zeit: 7 } });
    expect(geloescht(k)).toBe(true);
  });
  it('SPE-2: a finished deletion is not run again while the device fills itself anew', async () => {
    const k = await geraetMitDaten();
    const server = fakeServer(() => JETZT);
    server.erreichbar = false;
    // day 10 without contact: deleted (grace period)
    expect((await sperrePruefen(k, server, JETZT + 10 * TAG_MS, true, keinLocal)).art).toBe(
      'geloescht',
    );
    expect(await loeschungFertig(k)).toBe(true);
    // step 1 of the refill notes the login as contact (R5B-3), step 2 sets the key ring up again; the
    // marker still stands
    await kontaktVermerken(k, JETZT + 10 * TAG_MS, JETZT + 10 * TAG_MS);
    await tresorVon(k).einrichten('anna', 'eine lange Passphrase', 1000);
    await bestandSpeichern(k, beispielstand());
    // the check of the next minute (lock on, and also off) leaves the refilled data alone
    for (const aktiv of [true, false])
      expect((await sperrePruefen(k, server, JETZT + 10 * TAG_MS, aktiv, keinLocal)).art).toBe(
        'geloescht',
      );
    expect(await tresorVon(k).hatRing()).toBe(true);
    expect(geloescht(k)).toBe(false);
    // the club's block still outranks it: then it wipes and locks
    server.erreichbar = true;
    server.gesperrt = true;
    const p = await sperrePruefen(k, server, JETZT + 10 * TAG_MS, true, keinLocal);
    expect(p).toMatchObject({ art: 'geloescht', marke: { anlass: 'server' } });
    expect(await tresorVon(k).hatRing()).toBe(false);
  });
  it('R5B-3: a refill that stopped half way is deleted again once the grace period runs out', async () => {
    const k = await geraetMitDaten();
    const server = fakeServer(() => JETZT);
    server.erreichbar = false;
    await sperrePruefen(k, server, JETZT + 10 * TAG_MS, true, keinLocal);
    // the refill logs in on day 10 (contact), sets up the ring and the stock, then the tab is closed
    await kontaktVermerken(k, JETZT + 10 * TAG_MS, JETZT + 10 * TAG_MS);
    await tresorVon(k).einrichten('anna', 'eine lange Passphrase', 1000);
    await bestandSpeichern(k, beispielstand());
    // within the grace period from that login: kept
    await sperrePruefen(k, server, JETZT + 15 * TAG_MS, true, keinLocal);
    expect(geloescht(k)).toBe(false);
    // 10 days after it without contact: deleted again, the marker stays
    const p = await sperrePruefen(k, server, JETZT + 20 * TAG_MS, true, keinLocal);
    expect(p.art).toBe('geloescht');
    expect(geloescht(k)).toBe(true);
    expect(await tresorVon(k).hatRing()).toBe(false);
    expect(await loeschungFertig(k)).toBe(true);
    // with the lock off nothing is judged
    const k2 = await geraetMitDaten();
    await sperrePruefen(k2, server, JETZT + 10 * TAG_MS, true, keinLocal);
    await tresorVon(k2).einrichten('anna', 'eine lange Passphrase', 1000);
    await bestandSpeichern(k2, beispielstand());
    await sperrePruefen(k2, server, JETZT + 40 * TAG_MS, false, keinLocal);
    expect(geloescht(k2)).toBe(false);
  });

  it('SPE-2: a deletion interrupted before its end (no „fertig“) is still finished', async () => {
    const k = await geraetMitDaten();
    k.daten.set(K_GELOESCHT, { zeit: 7, anlass: 'karenz' });
    expect(await loeschungFertig(k)).toBe(false);
    await sperrePruefen(
      k,
      fakeServer(() => JETZT),
      JETZT,
      false,
      keinLocal,
    );
    expect(geloescht(k)).toBe(true);
    expect(await loeschungFertig(k)).toBe(true);
  });
  it('the marker stays on later starts, also when the server is reachable', async () => {
    const k = await geraetMitDaten();
    await datenBeiSperreLoeschen(k, { zeit: 5, anlass: 'uhr' }, keinLocal);
    const p = await sperrePruefen(
      k,
      fakeServer(() => JETZT),
      JETZT,
      true,
      keinLocal,
    );
    expect(p).toMatchObject({ art: 'geloescht', marke: { zeit: 5, anlass: 'uhr' } });
  });
});

describe('the grace period deletes but does not lock (Beschluss 21.11.2026)', () => {
  it("only the club's block locks", () => {
    expect(istSperrAnlass('server')).toBe(true);
    for (const a of ['karenz', 'uhr', 'nie'] as const) expect(istSperrAnlass(a)).toBe(false);
  });
  for (const anlass of ['karenz', 'uhr', 'nie'] as const) {
    it(`${anlass}: data gone, enrolment, device id and anchors stay, device not locked`, async () => {
      const k = await geraetMitDaten();
      k.daten.set('geraet:serverAnmeldung', { x: 1 });
      k.daten.set('geraet:vertrauensanker', [{ x: 1 }]);
      await vereinsZugangSpeichern(k, 'v-test', new Uint8Array(32));
      expect(k.tresor.env.blobs.has('abgleich:verein')).toBe(true);
      await datenBeiSperreLoeschen(k, { zeit: 9, anlass }, keinLocal);
      expect(geloescht(k)).toBe(true);
      expect(k.tresor.env.blobs.has('abgleich:verein')).toBe(false);
      expect(k.daten.get('geraet:serverAnmeldung')).toEqual({ x: 1 });
      expect(k.daten.get('geraet:vertrauensanker')).toEqual([{ x: 1 }]);
      expect(await gesperrtVomServer(k)).toBe(false);
      expect(await loeschMarke(k)).toEqual({ zeit: 9, anlass });
    });
  }
  it("the club's block locks and outranks an earlier deletion of the grace period", async () => {
    const k = await geraetMitDaten();
    await datenBeiSperreLoeschen(k, { zeit: 9, anlass: 'karenz' }, keinLocal);
    expect(await gesperrtVomServer(k)).toBe(false);
    await datenBeiSperreLoeschen(k, { zeit: 10, anlass: 'server' }, keinLocal);
    expect(await gesperrtVomServer(k)).toBe(true);
    expect(await loeschMarke(k)).toEqual({ zeit: 10, anlass: 'server' });
    // and the other way round the block stays
    await datenBeiSperreLoeschen(k, { zeit: 11, anlass: 'karenz' }, keinLocal);
    expect(await loeschMarke(k)).toEqual({ zeit: 10, anlass: 'server' });
  });
  it('day 10: deleted, not locked; the next start shows the same deletion, still not locked', async () => {
    const k = await geraetMitDaten();
    await kontaktVermerken(k, JETZT - 10 * TAG_MS, JETZT - 10 * TAG_MS);
    const p = await sperrePruefen(k, keinServer, JETZT, true, keinLocal);
    expect(p).toMatchObject({ art: 'geloescht', marke: { anlass: 'karenz' } });
    expect(await gesperrtVomServer(k)).toBe(false);
    const q = await sperrePruefen(k, keinServer, JETZT + TAG_MS, true, keinLocal);
    expect(q).toMatchObject({ art: 'geloescht', marke: { anlass: 'karenz' } });
    expect(await gesperrtVomServer(k)).toBe(false);
  });
  it('a block by the club locks', async () => {
    const k = await geraetMitDaten();
    const s = fakeServer(() => JETZT);
    s.gesperrt = true;
    await sperrePruefen(k, s, JETZT, true, keinLocal);
    expect(await gesperrtVomServer(k)).toBe(true);
  });
});
