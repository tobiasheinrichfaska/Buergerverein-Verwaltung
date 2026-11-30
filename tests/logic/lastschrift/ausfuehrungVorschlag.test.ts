import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fruehesterAusfuehrungstag } from 'sepa-lastschrift';
import { ausfuehrungVorschlag, einzugTagOk } from '../../../src/logic/lastschrift/einzug';

// NEU-A: typing the Stichtag on „Einzug“ passes „0002-01-01“; it is a real day, the library's bank calendar
// throws on it („Invalid time value“), and the page computed it while rendering: the page crashed
describe('the execution day proposed while the Stichtag is typed (NEU-A)', () => {
  it('the library throws on a half-typed year (the cause)', () => {
    expect(() => fruehesterAusfuehrungstag('0002-01-01', 2)).toThrow();
  });

  it.each(['0002-01-01', '0099-12-31', '0100-03-01', '1899-12-31'])(
    '%s is no usable day and gives no proposal',
    (t) => {
      expect(einzugTagOk(t)).toBe(false);
      expect(ausfuehrungVorschlag(t, 2)).toBe('');
    },
  );

  it('a real day from 1900 on gives the earliest execution day', () => {
    expect(einzugTagOk('2026-11-27')).toBe(true);
    expect(ausfuehrungVorschlag('2026-11-27', 2)).toBe(fruehesterAusfuehrungstag('2026-11-27', 2));
  });

  it('without a valid lead time there is no proposal', () => {
    expect(ausfuehrungVorschlag('2026-11-27', undefined)).toBe('');
  });

  it('the page computes the proposal only through the guard', () => {
    const s = readFileSync('src/ui/seiten/Einzug.tsx', 'utf8');
    expect(s).not.toContain('fruehesterAusfuehrungstag');
    expect(s).toContain('ausfuehrungVorschlag(stichtag, vorlauf)');
  });
});
