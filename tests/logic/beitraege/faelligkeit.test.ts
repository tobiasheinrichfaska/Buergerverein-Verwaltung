// GLD-6 (owner decision 13, 2026-11-28): every instalment is judged on its own due day — membership,
// assignment, payment mode and rate — not on the cut-off day of the run.
import { describe, expect, it } from 'vitest';
import { laufVorschau } from '../../../src/logic/beitraege/lauf';
import {
  beitragsartAnlegen,
  beitragszuordnungAnlegen,
  satzAendern,
} from '../../../src/logic/modell/beitraege';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: wer.am, quelle: 'app' });
let n = 0;
const neu = () => `f${++n}`;

/** One membership with one fee type (yearly amount in euro) and the given payment mode. */
function stand(zahlweise: string, mitglied: { eintritt?: string; austritt?: string } = {}) {
  let b: Bestand = objektAnlegen(LEERER_BESTAND, 'm', 'mitgliedschaft');
  b = aendern(b, neu(), 'm', 'mitgliedsnummer', [e('7')], wer);
  b = aendern(b, neu(), 'm', 'eintritt', [e(mitglied.eintritt ?? '2020-01-01')], wer);
  if (mitglied.austritt) b = aendern(b, neu(), 'm', 'austritt', [e(mitglied.austritt)], wer);
  const art = beitragsartAnlegen(
    b,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 120, ab: '2020-01-01' },
    wer,
  );
  const zu = beitragszuordnungAnlegen(
    art.bestand,
    neu,
    {
      mitgliedschaftId: 'm',
      beitragsartId: art.id,
      zahlweise: 'j',
      status: 'a',
      seit: '2020-01-01',
    },
    wer,
  );
  let r = zu.bestand;
  if (zahlweise !== 'j') r = aendern(r, neu(), zu.id, 'zahlweise', [e(zahlweise)], wer);
  return { b: r, artId: art.id };
}

const posten = (b: Bestand, stichtag: string) =>
  laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag })
    .zeilen.flatMap((z) => z.positionen)
    .map((p) => [p.datum, p.betragCent]);

describe('each instalment on its due day (GLD-6)', () => {
  it('a rate raised from 1 July applies to the instalments due from then on, whatever the cut-off day', () => {
    const { b, artId } = stand('v');
    const teurer = satzAendern(b, neu, artId, 240, '2027-07-01', wer);
    // cut-off day in the November before: before GLD-6 all four instalments took the old 120 €
    expect(posten(teurer, '2026-11-20')).toEqual([
      ['2027-01-01', 3000],
      ['2027-04-01', 3000],
      ['2027-07-01', 6000],
      ['2027-10-01', 6000],
    ]);
  });

  it('a member leaving on 31 March pays only the instalment due before', () => {
    const { b } = stand('v', { austritt: '2027-03-31' });
    // cut-off day 01.01.: before GLD-6 the member was charged the whole year
    expect(posten(b, '2027-01-01')).toEqual([['2027-01-01', 3000]]);
  });

  it('a member joining on 1 April is charged from the instalment due on that day', () => {
    const { b } = stand('v', { eintritt: '2027-04-01' });
    // cut-off day 01.01.: before GLD-6 the new member was not charged at all
    expect(posten(b, '2027-01-01')).toEqual([
      ['2027-04-01', 3000],
      ['2027-07-01', 3000],
      ['2027-10-01', 3000],
    ]);
  });

  it('a yearly member joining during the year is reported, not charged pro rata (decision 12)', () => {
    const { b } = stand('j', { eintritt: '2027-03-15' });
    const v = laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag: '2027-01-01' });
    expect(v.anzahlNeu).toBe(0);
    expect(v.nichtZuordenbar.map((x) => x.grund)).toEqual([
      expect.stringContaining('9 Monate ohne Rate (April, Mai'),
    ]);
  });
});
