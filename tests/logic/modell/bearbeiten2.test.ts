import { describe, expect, it } from 'vitest';
import { neuerWertAb, ueberschneidungen } from '../../../src/logic/modell/bearbeiten';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Feld } from '../../../src/logic/modell/typen';

const u1 = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc-1' };
const u2 = { am: '2026-11-19T09:00:00', von: 'ben', geraet: 'pc-2' }; // clock set back

describe('second change on the same day', () => {
  const start: Feld = [{ wert: 'Alt', erfasstAm: '2026-11-01T09:00:00', quelle: 'spg-stand' }];

  it('corrects the entry that began that day in place', () => {
    const eins = neuerWertAb(start, 'A', '2026-12-01', u1);
    const zwei = neuerWertAb(eins, 'B', '2026-12-01', u2);
    expect(zwei).toHaveLength(2);
    expect(zwei[1]).toMatchObject({
      wert: 'B',
      gueltigAb: '2026-12-01',
      erfasstAm: u2.am,
      erfasstVon: 'ben',
      geraet: 'pc-2',
      quelle: 'app',
    });
    expect(ueberschneidungen(zwei)).toEqual([]);
    expect(wertAm(zwei, '2026-12-01')).toBe('B');
    expect(wertAm(zwei, '2026-11-30')).toBe('Alt');
  });

  it('keeps the end of the corrected entry and drops stale stamp fields', () => {
    const f: Feld = [
      {
        wert: 'X',
        gueltigAb: '2026-12-01',
        gueltigBis: '2026-12-31',
        erfasstAm: 'x',
        erfasstVon: 'anna',
        geraet: 'pc-1',
        quelle: 'app',
      },
    ];
    const neu = neuerWertAb(f, 'Y', '2026-12-01', { am: '2026-11-20T08:00:00' });
    expect(neu).toHaveLength(1);
    expect(neu[0]).toMatchObject({ wert: 'Y', gueltigBis: '2026-12-31' });
    expect(neu[0]?.erfasstVon).toBeUndefined();
    expect(neu[0]?.geraet).toBeUndefined();
  });
});
