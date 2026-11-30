import { describe, expect, it } from 'vitest';
import { stichtagVorschlag } from '../../../src/logic/beitraege/lauf';

describe('pre-filled cut-off day of a fee run', () => {
  it('is the first of January of the chosen year for a yearly run, not the day of today', () => {
    expect(stichtagVorschlag('2027', 'jahr')).toBe('2027-01-01');
    expect(stichtagVorschlag(' 2031 ', 'jahr')).toBe('2031-01-01');
  });

  // NA-5: a run for part of the year charges who is a member on the first day of that part
  it('is the first day of the charged period for half-years, quarters and months', () => {
    expect(stichtagVorschlag('2027', 'halbjahr1')).toBe('2027-01-01');
    expect(stichtagVorschlag('2027', 'halbjahr2')).toBe('2027-07-01');
    expect(stichtagVorschlag('2027', 'quartal1')).toBe('2027-01-01');
    expect(stichtagVorschlag('2027', 'quartal2')).toBe('2027-04-01');
    expect(stichtagVorschlag('2027', 'quartal3')).toBe('2027-07-01');
    expect(stichtagVorschlag('2027', 'quartal4')).toBe('2027-10-01');
    expect(stichtagVorschlag('2027', 'monat:5')).toBe('2027-05-01');
    expect(stichtagVorschlag('2027', 'monat:12')).toBe('2027-12-01');
  });

  it('is empty while the year is not a complete year', () => {
    for (const jahr of ['', '20', '202', '20270', 'abcd', '1899'])
      expect(stichtagVorschlag(jahr, 'jahr')).toBe('');
  });

  it('is empty for a period that does not exist', () => {
    for (const zeitraum of ['', 'quartal5', 'monat:13', 'monat:0'])
      expect(stichtagVorschlag('2027', zeitraum)).toBe('');
  });
});
