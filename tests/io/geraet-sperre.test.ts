import { testTresor, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { PLATZ_BESTAND, bestandSpeichern, type Kasten } from '../../src/io/ablage';
import { dateiSpeichern } from '../../src/io/dokumentablage';
import { PLATZ_AUSGANG } from '../../src/io/ausgang';
import { vereinsZugangSpeichern } from '../../src/io/abgleich/vereinsschluessel';
import { kennungVon } from '../../src/logic/dokumente/datei';
import {
  SPERRE_AKTIV,
  datenBeiSperreLoeschen,
  geraetekennung,
  kontaktVermerken,
  nutzungVermerken,
  sperrStandBewerten,
} from '../../src/io/geraet';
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

describe('lock switch', () => {
  it('is off while there is no server', () => {
    expect(SPERRE_AKTIV).toBe(false);
  });
  it('never locks with the switch off, even without any contact', async () => {
    const k = mapKasten();
    expect((await sperrStandBewerten(k, Date.now())).art).toBe('ok');
    expect(k.daten.size).toBe(0);
  });
  it('locks without contact, warns from day 7, locks from day 10 when on', async () => {
    const k = mapKasten();
    const jetzt = 100 * TAG_MS;
    expect((await sperrStandBewerten(k, jetzt, true)).art).toBe('loeschen');
    await kontaktVermerken(k, jetzt - 8 * TAG_MS);
    const w = await sperrStandBewerten(k, jetzt, true);
    expect(w.art).toBe('warnung');
    expect(w.grund).toContain('In 2 Tagen werden die Daten');
    expect((await sperrStandBewerten(k, jetzt + 3 * TAG_MS, true)).art).toBe('loeschen');
  });
  it('locks on a set-back clock', async () => {
    const k = mapKasten();
    await kontaktVermerken(k, 100 * TAG_MS);
    await nutzungVermerken(k, 101 * TAG_MS);
    expect((await sperrStandBewerten(k, 100 * TAG_MS, true)).art).toBe('loeschen');
  });
});

describe('datenBeiSperreLoeschen', () => {
  it('also removes files, outbox, club key, key ring and users, but keeps device key and id', async () => {
    const k = mapKasten();
    await bestandSpeichern(k, beispielstand());
    const kennung = await geraetekennung(k);
    k.daten.set('geraeteschluessel', 'schluessel');
    const datei = new Uint8Array([1, 2, 3]);
    const dk = await dateiSpeichern(k, datei);
    expect(dk).toBe(await kennungVon(datei));
    await k.tresor.schreiben(PLATZ_AUSGANG, '[]');
    await vereinsZugangSpeichern(k, 'v-test', new Uint8Array(32));
    k.daten.set('benutzer', { x: 1 });
    expect(await k.tresor.benutzer()).toEqual(['test']);
    await datenBeiSperreLoeschen(k);
    // everything of the vault is gone, and the key ring with it (nobody logged in, nobody set up)
    expect([...k.tresor.env.blobs.keys()]).toEqual([]);
    for (const platz of [PLATZ_BESTAND, `datei:${dk}`, PLATZ_AUSGANG, 'abgleich:verein'])
      expect(k.tresor.env.blobs.has(platz), platz).toBe(false);
    expect(await k.tresor.benutzer()).toEqual([]);
    expect(await k.tresor.zustand()).toBe('setup');
    expect(k.daten.has('benutzer')).toBe(false);
    expect(k.daten.get('geraeteschluessel')).toBe('schluessel');
    expect(await geraetekennung(k)).toBe(kennung);
  }, 30_000);
});
