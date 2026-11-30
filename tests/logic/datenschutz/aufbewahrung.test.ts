import { describe, expect, it } from 'vitest';
import { aufbewahrungJahre, loeschkandidaten } from '../../../src/logic/datenschutz/loeschen';
import { EINSTELLUNGEN_ID } from '../../../src/logic/modell/einstellungen';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import type { Bestand, Eintrag, Wert } from '../../../src/logic/modell/typen';

const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const e = (wert: Wert, ab?: string): Eintrag => ({
  wert,
  ...(ab ? { gueltigAb: ab } : {}),
  erfasstAm: '2026-01-01T00:00:00',
  quelle: 'app',
});
const LEER: Bestand = { objekte: new Map(), protokoll: [] };

/**
 * One stock: a person who left on `austritt`, plus (optionally) the setting `aufbewahrungJahre`
 * stored from the beginning.
 */
function bestand(austritt: string, einstellung?: Wert): Bestand {
  let b: Bestand = LEER;
  if (einstellung !== undefined) {
    b = objektAnlegen(b, EINSTELLUNGEN_ID, 'auswertung');
    b = aendern(b, 'e1', EINSTELLUNGEN_ID, 'aufbewahrungJahre', [e(einstellung)], wer);
  }
  b = objektAnlegen(b, 'person:1', 'person', { spgMitgliedId: '1' });
  b = aendern(b, 'x1', 'person:1', 'nachname', [e('Muster')], wer);
  b = objektAnlegen(b, 'mitgliedschaft:1', 'mitgliedschaft');
  b = aendern(b, 'x2', 'mitgliedschaft:1', 'austritt', [e(austritt)], wer);
  b = objektAnlegen(b, 'teilnahme:1', 'teilnahme', {
    personId: 'person:1',
    mitgliedschaftId: 'mitgliedschaft:1',
  });
  b = aendern(b, 'x3', 'teilnahme:1', 'rolle', [e('haupt')], wer);
  return b;
}

describe('Aufbewahrungsfrist aus der Einstellung', () => {
  it('defaults to 10 years without any stored setting', () => {
    expect(aufbewahrungJahre(LEER, '2026-11-20')).toBe(10);
  });

  it('reads a stored whole number of years from the stock', () => {
    expect(aufbewahrungJahre(bestand('2020-01-01', 5), '2026-11-20')).toBe(5);
  });

  it('falls back to 10 for values that are not whole numbers from 1 to 30', () => {
    for (const ungueltig of [0, 31, -3, 2.5, '7', true, null, '']) {
      expect(aufbewahrungJahre(bestand('2020-01-01', ungueltig), '2026-11-20')).toBe(10);
    }
  });

  it('a deletion candidate depends on the stored period', () => {
    // left on 2020-01-01: six years before 2026-11-20
    const mit5 = bestand('2020-01-01', 5);
    const mit10 = bestand('2020-01-01', 10);
    const frist5 = aufbewahrungJahre(mit5, '2026-11-20');
    const frist10 = aufbewahrungJahre(mit10, '2026-11-20');
    expect(loeschkandidaten(mit5, '2026-11-20', frist5).map((k) => k.personId)).toEqual([
      'person:1',
    ]);
    expect(loeschkandidaten(mit10, '2026-11-20', frist10)).toEqual([]);
  });
});
