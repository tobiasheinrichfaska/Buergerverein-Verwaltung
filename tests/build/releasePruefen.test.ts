import { describe, expect, it } from 'vitest';
import { pruefeRelease } from '../../scripts/release-pruefen.mjs';

const echt =
  "export const FREIGABE_PLATZHALTER = false;\nconst k = { x: 'Qm3vT8aZ1pLk9sD2fGh7JwXc4NbRy6UeIoPaSdFgHjK', y: 'z' };";
const platzhalter = "const k = { x: 'AMnq9xxey8rxMytSnJjYQOOJ94yw5e5yBsEJbYzP15Y', y: 'z' };";

describe('release gate', () => {
  it('fails on the placeholder key', () => {
    const r = pruefeRelease({ 'public/sw.js': platzhalter, 'a.ts': echt });
    expect(r.ok).toBe(false);
    expect(r.meldungen[0]).toContain('public/sw.js');
  });
  it('fails on key value x and on the flag', () => {
    expect(pruefeRelease({ a: "{ x: 'x' }" }).ok).toBe(false);
    expect(pruefeRelease({ a: 'export const FREIGABE_PLATZHALTER = true;' }).ok).toBe(false);
  });
  it('passes on a real-looking key', () => {
    expect(pruefeRelease({ a: echt, b: echt })).toEqual({ ok: true, meldungen: [] });
  });
});
