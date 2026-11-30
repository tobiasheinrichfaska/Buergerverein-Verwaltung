import { describe, expect, it } from 'vitest';
import {
  CacheFehler,
  MAX_GRENZE_BYTES,
  dateiAnnehmen,
  grenzeBytes,
  indexLesen,
  uebersicht,
  verdraengenWaehlen,
  type CacheEintrag,
} from '../../../src/logic/dokumente/cache';
import { MAX_DATEI_BYTES, kennungVon } from '../../../src/logic/dokumente/datei';

const MB = 1024 * 1024;
const k = (n: number) => n.toString(16).padStart(64, '0');
const e = (n: number, mb: number, benutzt: string, fest = false): CacheEintrag => ({
  kennung: k(n),
  groesse: mb * MB,
  geholtAm: benutzt,
  benutztAm: benutzt,
  fest,
});

describe('dateiAnnehmen', () => {
  const bytes = new TextEncoder().encode('Inhalt');
  it('accepts the complete file with the matching SHA-256', async () => {
    await expect(dateiAnnehmen(await kennungVon(bytes), bytes)).resolves.toBeUndefined();
  });
  it('refuses a wrong checksum, empty, too large and a bad identifier', async () => {
    const kennung = await kennungVon(bytes);
    await expect(dateiAnnehmen(kennung, new TextEncoder().encode('Inhalt!'))).rejects.toThrow(
      /Prüfsumme/,
    );
    await expect(dateiAnnehmen(kennung, new Uint8Array())).rejects.toThrow(/leer/);
    const gross = new Uint8Array(MAX_DATEI_BYTES + 1);
    await expect(dateiAnnehmen(await kennungVon(gross), gross)).rejects.toThrow(/10 MB/);
    await expect(dateiAnnehmen('xyz', bytes)).rejects.toThrow(CacheFehler);
  });
});

describe('verdraengenWaehlen', () => {
  const eintraege = [
    e(1, 10, '2026-01-03'),
    e(2, 10, '2026-01-01'),
    e(3, 10, '2026-01-02'),
    e(4, 10, '2026-01-00', true),
  ];
  it('nothing to evict while it fits', () => {
    expect(verdraengenWaehlen(eintraege, 40 * MB, 10 * MB, 60 * MB)).toEqual({ ok: true, weg: [] });
  });
  it('oldest temporary first, pinned never', () => {
    expect(verdraengenWaehlen(eintraege, 40 * MB, 25 * MB, 50 * MB)).toEqual({
      ok: true,
      weg: [k(2), k(3)],
    });
  });
  it('files being read are never evicted', () => {
    const r = verdraengenWaehlen(eintraege, 40 * MB, 10 * MB, 40 * MB, new Set([k(2)]));
    expect(r).toEqual({ ok: true, weg: [k(3)] });
  });
  it('reports what is missing when the temporary ones do not suffice', () => {
    const r = verdraengenWaehlen(eintraege, 40 * MB, 10 * MB, 15 * MB);
    expect(r).toEqual({ ok: false, fehlt: 5 * MB });
  });
});

describe('uebersicht, grenze, indexLesen', () => {
  it('splits temporary from pinned and hand-stored files', () => {
    const index = Object.fromEntries([e(1, 1, 'a'), e(2, 2, 'b', true)].map((x) => [x.kennung, x]));
    const u = uebersicht({ [k(1)]: MB, [k(2)]: 2 * MB, [k(3)]: 4 * MB }, index, 100 * MB);
    expect(u.temporaer).toEqual({ anzahl: 1, bytes: MB });
    expect(u.fest).toEqual({ anzahl: 2, bytes: 6 * MB });
    expect(u.freiBytes).toBe(93 * MB);
  });
  it('limit range', () => {
    expect(grenzeBytes(200)).toBe(200 * MB);
    expect(() => grenzeBytes(5)).toThrow(CacheFehler);
    expect(() => grenzeBytes(MAX_GRENZE_BYTES / MB + 1)).toThrow(CacheFehler);
  });
  it('a broken index entry is dropped', () => {
    const r = indexLesen({
      [k(1)]: { groesse: 5, geholtAm: 'a', benutztAm: 'b', fest: false },
      [k(2)]: { groesse: -1, geholtAm: 'a', benutztAm: 'b', fest: false },
      nope: {},
    });
    expect(Object.keys(r)).toEqual([k(1)]);
    expect(indexLesen('x')).toEqual({});
  });
});
