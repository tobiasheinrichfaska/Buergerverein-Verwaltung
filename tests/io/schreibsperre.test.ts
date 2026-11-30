// A tab that only reads must refuse every write to the data slots when it is saved — in addition to the
// disabled fields (owner decision 2026-11-20).
import { afterEach, describe, expect, it } from 'vitest';
import {
  NurLesenFehler,
  bestandLaden,
  bestandSpeichern,
  bestandVerwerfen,
  mitSchreibsperre,
  schreibsperreSetzen,
  type Kasten,
} from '../../src/io/ablage';
import { kastenAn, testTresor } from './tresorHilfe';
import { dateiLesen, dateiLoeschen, dateiSpeichern } from '../../src/io/dokumentablage';
import { ausgangEingang } from '../../src/io/ausgang';
import { vereinsZugangSpeichern } from '../../src/io/abgleich/vereinsschluessel';
import { beispielstand } from '../logic/speicher/beispielstand';
import { datenBeiSperreLoeschen, loeschMarke, loeschungFertig } from '../../src/io/geraet';
import { naechsterZaehler } from '../../src/io/server/zugang';

function mapKasten(): Kasten {
  const m = new Map<string, unknown>();
  return {
    get: (k) => Promise.resolve(m.get(k)),
    put: (k, v) => {
      m.set(k, v);
      return Promise.resolve();
    },
    del: (k) => {
      m.delete(k);
      return Promise.resolve();
    },
    holenOderAnlegen: (k, neu) => {
      if (!m.has(k)) m.set(k, neu);
      return Promise.resolve(m.get(k));
    },
  };
}

afterEach(() => schreibsperreSetzen(false));

describe('write lock of a reading tab', () => {
  it('writing tab: everything goes through', async () => {
    const k = mitSchreibsperre(mapKasten());
    await k.put('bestand', 1);
    await k.put('datei:abc', 2);
    expect(await k.get('bestand')).toBe(1);
    await k.del('datei:abc');
    expect(await k.get('datei:abc')).toBeUndefined();
  });

  it('reading tab: put, del and create of data slots are refused, reading still works', async () => {
    const roh = mapKasten();
    await roh.put('bestand', 'alt');
    await roh.put('dateien-index', { a: 1 });
    const k = mitSchreibsperre(roh);
    schreibsperreSetzen(true);
    await expect(k.put('bestand', 'neu')).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(k.put('datei:abc', 1)).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(k.put('echtheit:vertraute', [])).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(k.del('dateien-index')).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(k.holenOderAnlegen('neu', 1)).rejects.toBeInstanceOf(NurLesenFehler);
    expect(await k.get('bestand')).toBe('alt');
    expect(await k.holenOderAnlegen('bestand', 'x')).toBe('alt'); // existing value: a read
    expect(await roh.get('dateien-index')).toEqual({ a: 1 });
  });

  it('reading tab: login counters and the device bookkeeping stay writable', async () => {
    const k = mitSchreibsperre(mapKasten());
    schreibsperreSetzen(true);
    await k.put('benutzer', []);
    await k.put('geraet:letzteNutzung', 5);
    expect(await k.get('geraet:letzteNutzung')).toBe(5);
    // the device list and its log are shared data: refused in a reading tab
    await expect(k.put('geraet:liste', [])).rejects.toThrow();
    await expect(k.put('geraet:ereignisse', [])).rejects.toThrow();
  });

  it('saving the whole stock in a reading tab is refused and stores nothing', async () => {
    const roh = kastenAn(testTresor());
    const k = mitSchreibsperre(roh);
    schreibsperreSetzen(true);
    await expect(bestandSpeichern(k, beispielstand())).rejects.toBeInstanceOf(NurLesenFehler);
    expect(roh.tresor.env.blobs.size).toBe(0);
  });

  it('becoming the writing tab opens it again', async () => {
    const k = mitSchreibsperre(mapKasten());
    schreibsperreSetzen(true);
    await expect(k.put('bestand', 1)).rejects.toThrow();
    schreibsperreSetzen(false);
    await k.put('bestand', 1);
    expect(await k.get('bestand')).toBe(1);
  });

  it('reading tab: every write to the vault (stock, files, outbox, club key, removing) is refused, reading still works', async () => {
    const kern = kastenAn(testTresor());
    const k = mitSchreibsperre(kern);
    await bestandSpeichern(k, beispielstand());
    const kennung = await dateiSpeichern(k, new Uint8Array([1, 2, 3]));
    schreibsperreSetzen(true);
    await expect(
      bestandSpeichern(k, { ...beispielstand(), datei: 'andere.zip' }),
    ).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(dateiSpeichern(k, new Uint8Array([4, 5]))).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(dateiLoeschen(k, kennung)).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(bestandVerwerfen(k)).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(ausgangEingang(k, 'x', 1)).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(vereinsZugangSpeichern(k, 'v', new Uint8Array(32))).rejects.toBeInstanceOf(
      NurLesenFehler,
    );
    // reading goes on
    expect((await bestandLaden(k)).art).toBe('da');
    expect(await dateiLesen(k, kennung)).toBeDefined();
    schreibsperreSetzen(false);
    await dateiLoeschen(k, kennung);
    expect(await dateiLesen(k, kennung)).toBeUndefined();
  });

  it('SPE-10: the device lock works in a reading tab: sign-of-life counter and deletion go through', async () => {
    const roh = { ...mapKasten(), tresor: testTresor() };
    const k = mitSchreibsperre(roh);
    await bestandSpeichern(k, beispielstand());
    await k.put('echtheit:vertraute', [1]);
    schreibsperreSetzen(true);
    // the counter of the signed sign of life
    expect(await naechsterZaehler(k, 5)).toBeGreaterThanOrEqual(5);
    // the club blocked the device: everything goes although this tab only reads
    await datenBeiSperreLoeschen(k, { zeit: 9, anlass: 'server' }, { removeItem: () => undefined });
    expect(await loeschMarke(k)).toEqual({ zeit: 9, anlass: 'server' });
    expect(await loeschungFertig(k)).toBe(true);
    expect(await k.get('echtheit:vertraute')).toBeUndefined();
    expect(roh.tresor.env.blobs.size).toBe(0);
    // afterwards the tab refuses ordinary writes again
    await expect(k.put('echtheit:vertraute', [])).rejects.toBeInstanceOf(NurLesenFehler);
    await expect(dateiSpeichern(k, new Uint8Array([7]))).rejects.toThrow();
  });
});
