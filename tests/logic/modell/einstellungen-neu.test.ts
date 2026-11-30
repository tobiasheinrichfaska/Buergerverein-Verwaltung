import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import {
  EINSTELLUNGEN_ID,
  EINSTELLUNGSARTEN,
  EinstellungFehler,
  STANDARD,
  einstellung,
  einstellungLesen,
  einstellungenAnsicht,
} from '../../../src/logic/modell/einstellungen';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';

const TAG = '2026-11-20';

describe('new settings: retention, online mandate, VAT', () => {
  it('have their defaults without stored values', () => {
    expect(einstellung(LEERER_BESTAND, 'aufbewahrungJahre', TAG)).toBe(10);
    expect(einstellung(LEERER_BESTAND, 'onlineMandatErlaubt', TAG)).toBe(false);
    expect(einstellung(LEERER_BESTAND, 'steuerpflichtig', TAG)).toBe(false);
    expect(STANDARD.aufbewahrungJahre).toBe(10);
    expect(STANDARD.onlineMandatErlaubt).toBe(false);
    expect(STANDARD.steuerpflichtig).toBe(false);
  });

  it('retention is a whole number of years from 1 to 30', () => {
    expect(EINSTELLUNGSARTEN.aufbewahrungJahre.min).toBe(1);
    expect(EINSTELLUNGSARTEN.aufbewahrungJahre.max).toBe(30);
    expect(EINSTELLUNGSARTEN.aufbewahrungJahre.einheit).toBe('Jahre');
    expect(EINSTELLUNGSARTEN.aufbewahrungJahre.bezeichnung).toBe(
      'Aufbewahrung nach dem Austritt (Jahre)',
    );
  });

  it('typed values outside 1–30 or not whole numbers are refused', () => {
    for (const text of ['0', '31', '2,5', '2.5', 'zehn', '']) {
      expect(() => einstellungLesen('aufbewahrungJahre', text)).toThrow(EinstellungFehler);
    }
    expect(einstellungLesen('aufbewahrungJahre', '1')).toBe(1);
    expect(einstellungLesen('aufbewahrungJahre', '30')).toBe(30);
  });

  it('a stored retention outside 1–30 falls back to the default and is flagged', () => {
    let b = objektAnlegen(LEERER_BESTAND, EINSTELLUNGEN_ID, 'auswertung');
    b = aendern(
      b,
      'x1',
      EINSTELLUNGEN_ID,
      'aufbewahrungJahre',
      [{ wert: 0, erfasstAm: '2026-11-20T10:00:00', quelle: 'app' }],
      { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' },
    );
    expect(einstellung(b, 'aufbewahrungJahre', TAG)).toBe(10);
    const z = einstellungenAnsicht(b, TAG).find((r) => r.name === 'aufbewahrungJahre');
    expect(z).toMatchObject({ wert: 10, unbrauchbar: true });
  });

  it('yes/no settings refuse anything but a real yes or no', () => {
    let b = objektAnlegen(LEERER_BESTAND, EINSTELLUNGEN_ID, 'auswertung');
    b = aendern(
      b,
      'x2',
      EINSTELLUNGEN_ID,
      'steuerpflichtig',
      [{ wert: 'ja', erfasstAm: '2026-11-20T10:00:00', quelle: 'app' }],
      { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' },
    );
    expect(einstellung(b, 'steuerpflichtig', TAG)).toBe(false);
  });
});
