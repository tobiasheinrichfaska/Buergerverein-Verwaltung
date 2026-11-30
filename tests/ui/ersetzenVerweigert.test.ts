import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIT_ABGLEICH, ablehnungsText, ersetzenVerweigert } from '../../src/ui/ersetzenVerweigert';

const frei = { mitAbgleich: false, nurLesen: false, ohneSperre: false };

// in a club „Ja, Bestand ersetzen“ did nothing at all: the reason was set but never shown
describe('a refused restore says why', () => {
  it('gives the reason for each refusal', () => {
    expect(ersetzenVerweigert(frei)).toBeUndefined();
    expect(ersetzenVerweigert({ ...frei, mitAbgleich: true })).toBe(MIT_ABGLEICH);
    expect(ersetzenVerweigert({ ...frei, nurLesen: true })).toMatch(/anderen Tab/);
    expect(ersetzenVerweigert({ ...frei, ohneSperre: true })).toMatch(/Schreibsperre/);
  });
  it('words it so that nobody thinks the backup was restored', () => {
    expect(ablehnungsText(MIT_ABGLEICH)).toBe(
      `Die Sicherung wurde nicht eingespielt: ${MIT_ABGLEICH} Der Bestand bleibt unverändert.`,
    );
  });
  it('the page shows it as an alert', () => {
    const seite = readFileSync('src/ui/seiten/Sicherung.tsx', 'utf8');
    expect(seite).toContain('setAbgelehnt(ablehnungsText(grund))');
    expect(seite).toMatch(/\{abgelehnt && \(\s*<p role="alert"/);
  });
});
