import { describe, expect, it } from 'vitest';
import { stornierbareZahlungen } from '../../../src/logic/beitraege/stornierbar';
import { zahlungErfassen, zahlungStornieren } from '../../../src/logic/beitraege/zahlungen';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand, type Wert } from '../../../src/logic/modell/typen';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const tag = '2026-11-20';
let n = 0;
const neu = () => `z${++n}`;
const feld = (b: Bestand, id: string, f: string, wert: Wert) =>
  aendern(b, `t-${neu()}`, id, f, [{ wert, erfasstAm: wer.am, quelle: 'app' }], wer);

/** Eleven memberships with a payment on the same day each (a collection run), and an imported payment. */
function nachEinzug() {
  let b: Bestand = LEERER_BESTAND;
  const zahlungen: string[] = [];
  for (let i = 1; i <= 11; i++) {
    const m = `m${i}`;
    b = objektAnlegen(b, m, 'mitgliedschaft');
    b = feld(b, m, 'mitgliedsnummer', String(100 + i));
    const r = zahlungErfassen(
      b,
      neu,
      { mitgliedschaftId: m, datum: tag, betragCent: 3000, text: 'Einzug' },
      wer,
    );
    b = r.bestand;
    zahlungen.push(r.id);
  }
  b = objektAnlegen(b, 'buchung:spg:7', 'kontobuchung', { mitgliedschaftId: 'm1' });
  b = feld(b, 'buchung:spg:7', 'datum', '2025-03-01');
  b = feld(b, 'buchung:spg:7', 'art', 'zahlung');
  b = feld(b, 'buchung:spg:7', 'betragCent', 2400);
  b = objektAnlegen(b, 'buchung:spg:8', 'kontobuchung', { mitgliedschaftId: 'm1' });
  b = feld(b, 'buchung:spg:8', 'datum', '2025-03-01');
  b = feld(b, 'buchung:spg:8', 'art', 'soll');
  b = feld(b, 'buchung:spg:8', 'betragCent', 2400);
  return { b, zahlungen };
}

const ids = (liste: readonly { id: string }[]) => liste.map((o) => o.id);

describe('payments offered for reversal', () => {
  const { b, zahlungen } = nachEinzug();

  it('without a number: the ten newest payments entered in the app', () => {
    const liste = stornierbareZahlungen(b, tag);
    expect(liste).toHaveLength(10);
    expect(liste.every((o) => o.id.startsWith('buchung:app:'))).toBe(true);
  });

  it('every payment is reachable by the membership number, the eleventh too', () => {
    zahlungen.forEach((id, i) =>
      expect(ids(stornierbareZahlungen(b, tag, String(101 + i)))).toContain(id),
    );
  });

  it('with a number: all payments of that membership, imported ones too, no debits', () => {
    expect(ids(stornierbareZahlungen(b, tag, ' 0101 '))).toEqual([zahlungen[0], 'buchung:spg:7']);
  });

  it('a reversed payment is not offered again', () => {
    const r = zahlungStornieren(b, neu, 'buchung:spg:7', tag, wer);
    expect(ids(stornierbareZahlungen(r.bestand, tag, '101'))).toEqual([zahlungen[0]]);
  });

  it('an unknown number offers nothing', () => {
    expect(stornierbareZahlungen(b, tag, '999')).toEqual([]);
  });
});
