import { testTresor, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { PLATZ_BESTAND, bestandSpeichern, type Kasten } from '../../src/io/ablage';
import {
  datenBeiSperreLoeschen,
  ereignisseLaden,
  ereignisseSpeichern,
  geraeteLaden,
  geraeteSpeichern,
  geraetekennung,
  gesperrtVomServer,
  kontaktVermerken,
  letzteNutzung,
  letzterKontakt,
  nutzungVermerken,
  uhrZurueckGesehen,
} from '../../src/io/geraet';
import { beispielstand } from '../logic/speicher/beispielstand';

function speicherKasten(): Kasten & { daten: Map<string, unknown>; tresor: TestTresor } {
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

describe('device store', () => {
  it('id is made once and stays', async () => {
    const k = speicherKasten();
    const a = await geraetekennung(k);
    expect(a.length).toBeGreaterThan(10);
    expect(await geraetekennung(k, () => 'andere')).toBe(a);
  });
  it('last use never moves backwards, contact only forward', async () => {
    const k = speicherKasten();
    expect(await letzteNutzung(k)).toBeUndefined();
    await nutzungVermerken(k, 100);
    await nutzungVermerken(k, 50);
    expect(await letzteNutzung(k)).toBe(100);
    await kontaktVermerken(k, 10);
    await kontaktVermerken(k, 5);
    expect(await letzterKontakt(k)).toBe(10);
  });
  it('a set-back clock is remembered until the next server contact', async () => {
    const k = speicherKasten();
    await nutzungVermerken(k, 100);
    expect(await uhrZurueckGesehen(k)).toBe(false);
    await nutzungVermerken(k, 50); // the clock was set back
    expect(await uhrZurueckGesehen(k)).toBe(true);
    await nutzungVermerken(k, 200); // put right again: still remembered
    expect(await uhrZurueckGesehen(k)).toBe(true);
    await kontaktVermerken(k, 300);
    expect(await uhrZurueckGesehen(k)).toBe(false);
  });
  it('list and log round trip; garbage is dropped', async () => {
    const k = speicherKasten();
    expect(await geraeteLaden(k)).toEqual([]);
    const g = {
      kennung: 'a',
      geraetename: 'A',
      benutzer: 'u',
      angemeldetSeit: '2026-01-01T00:00:00',
      letzterKontakt: '',
      gesperrt: false,
    };
    await geraeteSpeichern(k, [g]);
    k.daten.set('geraet:ereignisse', [{ art: 'x' }, 5]);
    expect(await geraeteLaden(k)).toEqual([g]);
    expect(await ereignisseLaden(k)).toEqual([]);
    const e = { art: 'gesperrt' as const, kennung: 'a', benutzer: 'u', zeit: 't' };
    await ereignisseSpeichern(k, [e]);
    expect(await ereignisseLaden(k)).toEqual([e]);
  });
  it('blocked by the server deletes the stock only, keeps the device data', async () => {
    const k = speicherKasten();
    const kennung = await geraetekennung(k);
    await bestandSpeichern(k, beispielstand());
    expect(k.tresor.env.blobs.has(PLATZ_BESTAND)).toBe(true);
    await datenBeiSperreLoeschen(k);
    expect(k.tresor.env.blobs.has(PLATZ_BESTAND)).toBe(false);
    expect(await gesperrtVomServer(k)).toBe(true);
    expect(await geraetekennung(k)).toBe(kennung);
  });
  it('own keys do not touch the stock', async () => {
    const k = speicherKasten();
    await bestandSpeichern(k, beispielstand());
    const vorher = k.tresor.env.blobs.get(PLATZ_BESTAND);
    await nutzungVermerken(k, 1);
    await kontaktVermerken(k, 1);
    expect(k.tresor.env.blobs.get(PLATZ_BESTAND)).toBe(vorher);
  });
});
