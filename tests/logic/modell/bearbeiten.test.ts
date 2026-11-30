import { describe, expect, it } from 'vitest';
import {
  eintragErsetzen,
  neuerWertAb,
  tagDavor,
  ueberschneidungen,
} from '../../../src/logic/modell/bearbeiten';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Feld } from '../../../src/logic/modell/typen';

const u = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc-1' };
const start: Feld = [{ wert: 'Alt', erfasstAm: '2026-11-01T09:00:00', quelle: 'spg-stand' }];

describe('editing entries', () => {
  it('day before, across month and leap year', () => {
    expect(tagDavor('2026-03-01')).toBe('2026-02-28');
    expect(tagDavor('2024-03-01')).toBe('2024-02-29');
    expect(tagDavor('2026-01-01')).toBe('2025-12-31');
    expect(() => tagDavor('1.3.2026')).toThrow();
  });

  it('a new value from a day ends the open one the day before', () => {
    const neu = neuerWertAb(start, 'Neu', '2026-12-01', u);
    expect(neu).toHaveLength(2);
    expect(neu[0]?.gueltigBis).toBe('2026-11-30');
    expect(neu[1]).toMatchObject({
      wert: 'Neu',
      gueltigAb: '2026-12-01',
      erfasstVon: 'anna',
      quelle: 'app',
    });
    expect(wertAm(neu, '2026-11-30')).toBe('Alt');
    expect(wertAm(neu, '2026-12-01')).toBe('Neu');
    expect(start[0]?.gueltigBis).toBeUndefined(); // input untouched
  });

  it('keeps entries that ended earlier and does not end ones starting later', () => {
    const f: Feld = [
      { wert: 'A', gueltigBis: '2020-12-31', erfasstAm: 'x', quelle: 'app' },
      {
        wert: 'B',
        gueltigAb: '2021-01-01',
        gueltigBis: '2026-06-30',
        erfasstAm: 'x',
        quelle: 'app',
      },
      { wert: 'C', gueltigAb: '2027-01-01', erfasstAm: 'x', quelle: 'app' },
    ];
    const neu = neuerWertAb(f, 'D', '2026-12-01', u);
    expect(neu[0]).toEqual(f[0]);
    expect(neu[1]).toEqual(f[1]);
    expect(neu[2]).toEqual(f[2]);
    expect(neu).toHaveLength(4);
  });

  it('corrects an entry and stamps the correction', () => {
    const neu = eintragErsetzen(start, 0, { wert: 'Richtig', gueltigBis: '2026-12-31' }, u);
    expect(neu[0]).toMatchObject({ wert: 'Richtig', gueltigBis: '2026-12-31', erfasstVon: 'anna' });
    const offen = eintragErsetzen(neu, 0, { gueltigBis: null }, u);
    expect(offen[0]?.gueltigBis).toBeUndefined();
    expect(() => eintragErsetzen(start, 3, {}, u)).toThrow();
    expect(() =>
      eintragErsetzen(start, 0, { gueltigAb: '2027-01-01', gueltigBis: '2026-01-01' }, u),
    ).toThrow();
  });

  it('reports overlaps', () => {
    const f: Feld = [
      { wert: 1, gueltigBis: '2026-06-30', erfasstAm: 'x', quelle: 'app' },
      { wert: 2, gueltigAb: '2026-06-01', erfasstAm: 'x', quelle: 'app' },
      { wert: 3, gueltigAb: '2026-08-01', erfasstAm: 'x', quelle: 'app' },
    ];
    expect(ueberschneidungen(f)).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });
});
