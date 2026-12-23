// A family that has left has no roles any more: the row of its former head carries the balance, once.
import { describe, expect, it } from 'vitest';
import { auswertungAusfuehren } from '../../../src/logic/auswertung/ausfuehren';
import { rueckstaende } from '../../../src/logic/beitraege/rueckstaende';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import {
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  hauptmitgliedWechseln,
} from '../../../src/logic/modell/familie';
import { austrittErfassen, mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';

let n = 0;
const k = () => `a${++n}`;
const am = (tag: string) => ({ am: `${tag}T10:00:00`, von: 'anna', geraet: 'pc' });

/** The family of head A with partner B since 2020, owing 45,00 €. */
function familie() {
  const a = mitgliedAnlegen(
    LEERER_BESTAND,
    k,
    { nachname: 'A', eintritt: '2020-01-01' },
    am('2020-01-01'),
  );
  const mid = a.mitgliedschaftId;
  const personB = 'person:b';
  let b = objektAnlegen(a.bestand, personB, 'person');
  b = aendern(
    b,
    k(),
    personB,
    'nachname',
    [{ wert: 'B', erfasstAm: am('2020-01-01').am, quelle: 'app' }],
    am('2020-01-01'),
  );
  b = angehoerigenAufnehmen(
    b,
    k,
    { mitgliedschaftId: mid, personId: personB, rolle: 'partner', ab: '2020-01-01' },
    am('2020-01-01'),
  );
  const buchung = 'kontobuchung:1';
  b = objektAnlegen(b, buchung, 'kontobuchung', { mitgliedschaftId: mid });
  for (const [feld, wert] of [
    ['datum', '2026-01-01'],
    ['art', 'soll'],
    ['betragCent', 4500],
  ] as const)
    b = aendern(
      b,
      k(),
      buchung,
      feld,
      [{ wert, erfasstAm: am('2026-01-01').am, quelle: 'app' }],
      am('2026-01-01'),
    );
  return { b, mid, personA: a.personId, personB };
}

/** Name and balance of the rows that carry a balance, and the sum. */
function saldo(b: Bestand, tag: string) {
  const t = auswertungAusfuehren(
    b,
    {
      name: 'S',
      quelle: 'mitglieder',
      spalten: [{ id: 'name' }, { id: 'saldo' }],
      summen: ['saldo'],
    },
    tag,
  );
  return { zeilen: t.zeilen.filter((z) => z[1] !== null), summe: t.summen.saldo };
}

describe('the balance of a family that has left', () => {
  it('counts once when the head has two participations', () => {
    const f = familie();
    const tid = [...f.b.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === f.personB,
    )?.id;
    let b = angehoerigenEntfernen(f.b, k, tid ?? '', '2021-12-31', am('2021-12-01'));
    b = angehoerigenAufnehmen(
      b,
      k,
      { mitgliedschaftId: f.mid, personId: f.personB, rolle: 'partner', ab: '2023-01-01' },
      am('2023-01-01'),
    );
    b = hauptmitgliedWechseln(b, k, f.mid, f.personB, '2024-01-01', am('2024-01-01')).bestand;
    b = austrittErfassen(b, k, f.mid, { austritt: '2026-11-30' }, am('2026-11-01'));
    expect(rueckstaende(b, '2026-12-23').summeCent).toBe(4500);
    for (const t of ['2026-11-30', '2026-12-23'])
      expect(saldo(b, t)).toEqual({ zeilen: [['B', 4500]], summe: 4500 });
  });

  it('stays when the head was merged with a duplicate after the leaving', () => {
    const f = familie();
    const b = austrittErfassen(f.b, k, f.mid, { austritt: '2026-11-30' }, am('2026-11-01'));
    const doppelt = mitgliedAnlegen(
      b,
      k,
      { nachname: 'A2', eintritt: '2026-12-01' },
      am('2026-12-01'),
    );
    const m = personenZusammenfuehren(
      doppelt.bestand,
      k,
      doppelt.personId,
      f.personA,
      am('2026-12-10'),
    );
    expect(rueckstaende(m.bestand, '2026-12-23').summeCent).toBe(4500);
    expect(saldo(m.bestand, '2026-12-23').summe).toBe(4500);
    // the family's balance and the kept person's own, empty account
    expect(saldo(m.bestand, '2026-12-23').zeilen).toEqual([
      ['A2', 4500],
      ['A2', 0],
    ]);
  });

  it.each([
    ['running', undefined, ['2026-11-01', '2026-12-09']],
    ['left', '2026-11-30', ['2026-11-15', '2026-11-30', '2026-12-05']],
  ])(
    'counts once for a day before the merge of a duplicate head (%s family)',
    (_, austritt, tage) => {
      const f = familie();
      const b = austritt ? austrittErfassen(f.b, k, f.mid, { austritt }, am('2026-11-01')) : f.b;
      const doppelt = mitgliedAnlegen(
        b,
        k,
        { nachname: 'A2', eintritt: '2026-10-01' },
        am('2026-10-01'),
      );
      const m = personenZusammenfuehren(
        doppelt.bestand,
        k,
        doppelt.personId,
        f.personA,
        am('2026-12-10'),
      );
      for (const t of tage)
        expect(saldo(m.bestand, t)).toEqual({
          zeilen: [
            ['A2', 4500],
            ['A2', 0],
          ],
          summe: 4500,
        });
    },
  );
});
