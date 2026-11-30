import { describe, expect, it } from 'vitest';
import { alterAm } from '../../../src/logic/ansichten/familien';

describe('alterAm before the birthday of the day', () => {
  it('gives null when the birth lies after the day in the same year', () => {
    expect(alterAm('2026-12-01', '2026-11-20')).toBeNull();
  });
  it('gives null when the birth lies after the day in a later year', () => {
    expect(alterAm('2027-01-01', '2026-12-31')).toBeNull();
  });
  it('gives null for a birth on the day after', () => {
    expect(alterAm('2026-11-21', '2026-11-20')).toBeNull();
  });
  it('still counts 0 on the birth day itself', () => {
    expect(alterAm('2026-11-20', '2026-11-20')).toBe(0);
  });
});
