import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import {
  EINSTELLUNGEN_ID,
  EINSTELLUNGSARTEN,
  EINSTELLUNGSNAMEN,
  EinstellungFehler,
  STANDARD,
  einstellung,
  einstellungLesen,
  einstellungSetzen,
  einstellungenAnsicht,
} from '../../../src/logic/modell/einstellungen';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const NAME = 'geburtstageVorschauTage';

describe('settings as data', () => {
  it('without stored values the defaults apply', () => {
    expect(einstellung(LEERER_BESTAND, NAME, '2026-11-20')).toBe(30);
    expect(einstellung(LEERER_BESTAND, 'dokumentMaxMB', '2026-11-20')).toBe(10);
    expect(einstellung(LEERER_BESTAND, 'dokumentWarnungMB', '2026-11-20')).toBe(500);
  });

  it('a new value applies from its day on, the old one until the day before', () => {
    const b = einstellungSetzen(LEERER_BESTAND, 'a1', NAME, '45', '2026-12-01', wer);
    expect(einstellung(b, NAME, '2026-12-01')).toBe(45);
    expect(einstellung(b, NAME, '2026-11-30')).toBe(30);
    const b2 = einstellungSetzen(b, 'a2', NAME, ' 60 ', '2027-01-01', wer);
    expect(einstellung(b2, NAME, '2026-12-15')).toBe(45);
    expect(einstellung(b2, NAME, '2027-01-01')).toBe(60);
    // recorded with the whole field before and after
    const letzte = b2.protokoll.at(-1);
    expect(letzte?.vorher).toHaveLength(1);
    expect(letzte?.nachher).toHaveLength(2);
    expect(b2.objekte.get(EINSTELLUNGEN_ID)?.art).toBe('auswertung');
  });

  it('limits are enforced and refuse text, decimals and negatives', () => {
    for (const text of ['', 'x', '1.5', '-3', '0', '367', '1e2'])
      expect(() => einstellungLesen(NAME, text)).toThrow(EinstellungFehler);
    expect(einstellungLesen(NAME, '1')).toBe(1);
    expect(einstellungLesen(NAME, '366')).toBe(366);
  });

  it('only values that are read can be changed (placeholders refuse)', () => {
    for (const n of EINSTELLUNGSNAMEN.filter((x) => !EINSTELLUNGSARTEN[x].wirkt))
      expect(() => einstellungSetzen(LEERER_BESTAND, 'p', n, '5', '2026-11-20', wer)).toThrow(
        /nirgends gelesen/,
      );
    expect(EINSTELLUNGSNAMEN.filter((x) => EINSTELLUNGSARTEN[x].wirkt)).toEqual([
      NAME,
      'aufbewahrungJahre',
      'vorabankuendigungTage',
    ]);
  });

  it('an unusable stored value falls back to the default and is flagged', () => {
    let b = objektAnlegen(LEERER_BESTAND, EINSTELLUNGEN_ID, 'auswertung');
    b = aendern(
      b,
      'x1',
      EINSTELLUNGEN_ID,
      NAME,
      [{ wert: 'viel', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(einstellung(b, NAME, '2026-11-20')).toBe(30);
    const z = einstellungenAnsicht(b, '2026-11-20').find((r) => r.name === NAME);
    expect(z).toMatchObject({ wert: 30, gespeichert: false, unbrauchbar: true });
  });

  it('vorabankuendigungTage defaults to 14 and accepts 1 to 14 only', () => {
    const N = 'vorabankuendigungTage';
    expect(einstellung(LEERER_BESTAND, N, '2026-11-20')).toBe(14);
    expect(STANDARD[N]).toBe(14);
    for (const text of ['0', '15', '2,5', 'x', '']) {
      expect(() => einstellungLesen(N, text)).toThrow(EinstellungFehler);
    }
    expect(einstellungLesen(N, '1')).toBe(1);
    expect(einstellungLesen(N, '14')).toBe(14);
    const b = einstellungSetzen(LEERER_BESTAND, 'v1', N, '5', '2026-11-20', wer);
    expect(einstellung(b, N, '2026-11-20')).toBe(5);
  });

  it('the view lists every setting with its default', () => {
    const rows = einstellungenAnsicht(LEERER_BESTAND, '2026-11-20');
    expect(rows.map((r) => r.name)).toEqual(EINSTELLUNGSNAMEN);
    for (const r of rows) {
      expect(r.standard).toBe(STANDARD[r.name]);
      expect(r.gespeichert).toBe(false);
    }
  });
});
