import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kontakteMitOffenem } from '../../../src/logic/modell/mitglied';

// UI-16: a contact typed but not taken with „Kontakt übernehmen“ was dropped silently on „Mitglied anlegen“
describe('the contacts of a new member', () => {
  const da = [{ art: 'telefon' as const, wert: '0721 000000' }];

  it('take a value still in the input', () => {
    expect(kontakteMitOffenem(da, 'email', '  berta@example.invalid ')).toEqual([
      ...da,
      { art: 'email', wert: 'berta@example.invalid' },
    ]);
  });

  it('an empty input adds nothing', () => {
    expect(kontakteMitOffenem(da, 'email', '   ')).toEqual(da);
    expect(kontakteMitOffenem([], 'email', undefined)).toEqual([]);
  });

  it('the page passes the open input', () => {
    expect(readFileSync('src/ui/seiten/MitgliedNeu.tsx', 'utf8')).toContain(
      'kontakte: kontakteMitOffenem(kontakte, kontaktart, f.kontaktwert)',
    );
  });
});
