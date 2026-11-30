/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { rohBytes, testTresor, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import type { Kasten } from '../../src/io/ablage';
import {
  belegung,
  dateiLesen,
  dateiLoeschen,
  dateiSpeichern,
  gespeicherteKennungen,
} from '../../src/io/dokumentablage';
import { MAX_DATEI_BYTES, WARNSCHWELLE_BYTES, fuellstand } from '../../src/logic/dokumente/datei';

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
const bytes = (s: string) => new TextEncoder().encode(s);

describe('document files on the device', () => {
  it('round trip, encrypted at rest, same content once', async () => {
    const k = speicherKasten();
    const kennung = await dateiSpeichern(k, bytes('Geheimer Inhalt'));
    for (const t of rohBytes(k.tresor.env)) expect(t).not.toContain('Geheimer');
    expect(await dateiLesen(k, kennung)).toEqual(bytes('Geheimer Inhalt'));
    expect(await dateiSpeichern(k, bytes('Geheimer Inhalt'))).toBe(kennung);
    expect(await belegung(k)).toEqual({ anzahl: 1, bytes: 15, stand: 'ok' });
  });
  it('two files stored at once both stay in the list', async () => {
    const k = speicherKasten();
    const [a, b] = await Promise.all([
      dateiSpeichern(k, bytes('eins')),
      dateiSpeichern(k, bytes('zwei')),
    ]);
    expect((await gespeicherteKennungen(k)).sort()).toEqual([a, b].sort());
    expect((await belegung(k)).bytes).toBe(8);
  });
  it('delete removes content and size; reading gives undefined', async () => {
    const k = speicherKasten();
    const kennung = await dateiSpeichern(k, bytes('weg'));
    await dateiLoeschen(k, kennung);
    expect(await dateiLesen(k, kennung)).toBeUndefined();
    expect(await belegung(k)).toMatchObject({ anzahl: 0, bytes: 0 });
  });
  it('empty, too large, unknown or malformed identifiers', async () => {
    const k = speicherKasten();
    expect(() => dateiSpeichern(k, new Uint8Array(0))).toThrow(/leer/);
    expect(() => dateiSpeichern(k, new Uint8Array(MAX_DATEI_BYTES + 1))).toThrow(/zu groß/);
    expect(await dateiLesen(k, 'a'.repeat(64))).toBeUndefined();
    expect(await dateiLesen(k, '../x')).toBeUndefined();
  });
  it('a damaged or swapped piece is not returned', async () => {
    const k = speicherKasten();
    const a = await dateiSpeichern(k, bytes('A-Datei'));
    const b = await dateiSpeichern(k, bytes('B-Datei'));
    const blobs = k.tresor.env.blobs;
    blobs.set(`datei:${a}`, blobs.get(`datei:${b}`)!); // the head swapped between names
    expect(await dateiLesen(k, a)).toBeUndefined();
    const stuecke = [...blobs.keys()].filter((n) => n.startsWith(`~datei:${b}#`));
    expect(stuecke).toHaveLength(1);
    const stueck = blobs.get(stuecke[0]!)!;
    const ct = new Uint8Array(stueck.ct).slice();
    ct[0] = ct[0]! ^ 1;
    blobs.set(stuecke[0]!, { ...stueck, ct });
    expect(await dateiLesen(k, b)).toBeUndefined();
  });
  it('threshold at 500 MB', () => {
    expect(fuellstand(WARNSCHWELLE_BYTES)).toBe('warnung');
  });
});
