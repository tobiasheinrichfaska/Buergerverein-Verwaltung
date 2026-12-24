// An own fee that moves (split off, re-hung, persons merged) takes its booked instalments with it: a
// second run in the same year does not charge them again under the new person or membership.
import { describe, expect, it } from 'vitest';
import { laufBuchen, laufRueckgaengig, laufVorschau } from '../../../src/logic/beitraege/lauf';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../../src/logic/modell/beitraege';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { abtrennen, angehoerigenAufnehmen, umhaengen } from '../../../src/logic/modell/familie';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';

const wer = { am: '2027-01-02T10:00:00', von: 'anna', geraet: 'pc' };
const maerz = { ...wer, am: '2027-03-10T10:00:00' };
let n = 0;
const neu = () => `t${++n}`;
const einst = { jahr: 2027, zeitraum: 'jahr' as const, stichtag: '2027-01-01' };

function person(b: Bestand, id: string, nachname: string): Bestand {
  return aendern(
    objektAnlegen(b, id, 'person'),
    neu(),
    id,
    'nachname',
    [{ wert: nachname, erfasstAm: wer.am, quelle: 'app' }],
    wer,
  );
}

/** Two families; a child of the first pays an own half-yearly fee of 20 €. */
function aufbau() {
  const a = mitgliedAnlegen(LEERER_BESTAND, neu, { nachname: 'Eins', eintritt: '2020-01-01' }, wer);
  const z = mitgliedAnlegen(a.bestand, neu, { nachname: 'Zwei', eintritt: '2020-01-01' }, wer);
  const kind = angehoerigenAufnehmen(
    person(z.bestand, 'person:kind', 'Kind'),
    neu,
    {
      mitgliedschaftId: a.mitgliedschaftId,
      personId: 'person:kind',
      rolle: 'kind',
      ab: '2020-01-01',
    },
    wer,
  );
  const art = beitragsartAnlegen(
    kind,
    neu,
    { code: 'K', bezeichnung: 'Kind', familie: false, betrag: 20, ab: '2020-01-01' },
    wer,
  );
  const zu = beitragszuordnungAnlegen(
    art.bestand,
    neu,
    {
      mitgliedschaftId: a.mitgliedschaftId,
      beitragsartId: art.id,
      personId: 'person:kind',
      zahlweise: 'h',
      status: 'a',
      seit: '2020-01-01',
    },
    wer,
  );
  const teilnahme = [...zu.bestand.objekte.values()].find(
    (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:kind',
  );
  return {
    b: zu.bestand,
    teilnahme: teilnahme?.id ?? '',
    ziel: z.mitgliedschaftId,
  };
}

const { b, teilnahme, ziel } = aufbau();
const wege: [string, (x: Bestand) => Bestand][] = [
  [
    'merged persons',
    (x) =>
      personenZusammenfuehren(
        person(x, 'person:richtig', 'Kind'),
        neu,
        'person:richtig',
        'person:kind',
        maerz,
      ).bestand,
  ],
  ['re-hung', (x) => umhaengen(x, neu, teilnahme, ziel, '2027-03-10', undefined, maerz).bestand],
  ['split off', (x) => abtrennen(x, neu, teilnahme, '2027-03-10', maerz).bestand],
  [
    're-hung there and merged',
    (x) =>
      personenZusammenfuehren(
        person(
          umhaengen(x, neu, teilnahme, ziel, '2027-03-10', undefined, maerz).bestand,
          'person:richtig',
          'Kind',
        ),
        neu,
        'person:richtig',
        'person:kind',
        { ...maerz, am: '2027-04-10T10:00:00' },
      ).bestand,
  ],
];

describe.each(wege)('an own fee that moved: %s', (_name, weg) => {
  const gebucht = laufBuchen(b, neu, laufVorschau(b, einst), wer);

  it('is not charged again for the months booked before', () => {
    const v = laufVorschau(weg(gebucht.bestand), einst);
    expect(v.anzahlNeu).toBe(0);
    expect(v.nichtZuordenbar).toEqual([]);
  });

  it('is charged once, to the new place, after the run was reversed', () => {
    const zurueck = laufRueckgaengig(gebucht.bestand, neu, gebucht.laufId, wer);
    const v = laufVorschau(weg(zurueck), einst);
    expect(v.anzahlNeu).toBe(2);
    expect(v.summeCent).toBe(2000);
    expect(v.nichtZuordenbar).toEqual([]);
  });

  it('is judged the same in a preview of the whole year before anything is booked', () => {
    const v = laufVorschau(weg(b), einst);
    expect(v.summeCent).toBe(2000);
    expect(v.nichtZuordenbar).toEqual([]);
  });
});
