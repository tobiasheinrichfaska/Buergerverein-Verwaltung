import { describe, expect, it } from 'vitest';
import { loeschkandidaten, personAnonymisieren } from '../../../src/logic/datenschutz/loeschen';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { austrittZuruecknehmen } from '../../../src/logic/modell/mitglied';
import type { Bestand, Eintrag } from '../../../src/logic/modell/typen';

const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `k${++n}`;
};
const e = (wert: string, ab?: string, bis?: string): Eintrag => ({
  wert,
  ...(ab ? { gueltigAb: ab } : {}),
  ...(bis ? { gueltigBis: bis } : {}),
  erfasstAm: '2026-01-01T00:00:00',
  quelle: 'app',
});

function basis(): Bestand {
  let b: Bestand = { objekte: new Map(), protokoll: [] };
  b = objektAnlegen(b, 'person:1', 'person', { spgMitgliedId: '1' });
  b = aendern(
    b,
    'x1',
    'person:1',
    'nachname',
    [e('Muster', undefined, '2026-12-31'), e('Zukunft', '2027-01-01')],
    wer,
  );
  b = objektAnlegen(b, 'anschrift:1', 'anschrift', { personId: 'person:1', art: 'haupt' });
  b = aendern(
    b,
    'x2',
    'anschrift:1',
    'strasse',
    [e('Weg', undefined, '2026-12-31'), e('Neuweg', '2027-01-01')],
    wer,
  );
  b = objektAnlegen(b, 'mitgliedschaft:1', 'mitgliedschaft');
  b = aendern(b, 'x3', 'mitgliedschaft:1', 'austritt', [e('2010-01-01')], wer);
  b = objektAnlegen(b, 'teilnahme:1', 'teilnahme', {
    personId: 'person:1',
    mitgliedschaftId: 'mitgliedschaft:1',
  });
  b = aendern(b, 'x4', 'teilnahme:1', 'rolle', [e('haupt')], wer);
  return b;
}

describe('Datenschutz, Nachbesserung', () => {
  it('no value of a personal field applies after the anonymising day, also future entries', () => {
    const r = personAnonymisieren(basis(), zaehler(), 'person:1', wer).bestand;
    const f = (id: string, feld: string) => r.objekte.get(id)?.felder[feld] ?? [];
    expect(wertAm(f('person:1', 'nachname'), '2027-06-01')).toBe('Anonymisiert');
    expect(wertAm(f('anschrift:1', 'strasse'), '2027-06-01')).toBeNull();
    // history stays: the old entries are still in the lists
    expect(f('person:1', 'nachname').some((x) => x.wert === 'Muster')).toBe(true);
  });

  it('a withdrawn exit does not make a deletion candidate', () => {
    let b = basis();
    b = austrittZuruecknehmen(b, zaehler(), 'mitgliedschaft:1', wer);
    expect(loeschkandidaten(b, '2026-11-19')).toEqual([]);
  });
});

describe('membership deleted in SPG without a leaving day (owner decision 7, MIT-14)', () => {
  const mitGeloescht = (uebernommen: string | undefined): Bestand => {
    let b = objektAnlegen({ objekte: new Map(), protokoll: [] } as Bestand, 'person:7', 'person', {
      spgMitgliedId: '7',
    });
    b = aendern(b, 'g1', 'person:7', 'nachname', [e('Gelöscht')], wer);
    b = objektAnlegen(b, 'mitgliedschaft:7', 'mitgliedschaft');
    if (uebernommen !== undefined)
      b = aendern(
        b,
        'g2',
        'mitgliedschaft:7',
        'geloescht',
        [{ ...e('2012-05-01'), erfasstAm: `${uebernommen}T10:00:00` }],
        wer,
      );
    b = objektAnlegen(b, 'teilnahme:7', 'teilnahme', {
      personId: 'person:7',
      mitgliedschaftId: 'mitgliedschaft:7',
    });
    return aendern(b, 'g3', 'teilnahme:7', 'rolle', [e('haupt')], wer);
  };

  it('the period runs from the day of the takeover', () => {
    const alt = loeschkandidaten(mitGeloescht('2015-03-04'), '2026-11-20');
    expect(alt.map((k) => [k.personId, k.letzterAustritt])).toEqual([['person:7', '2015-03-04']]);
    // taken over only 5 years ago: not yet
    expect(loeschkandidaten(mitGeloescht('2021-03-04'), '2026-11-20')).toEqual([]);
  });

  it('without a deletion mark and without a leaving day nobody is a candidate (as before)', () => {
    expect(loeschkandidaten(mitGeloescht(undefined), '2026-11-20')).toEqual([]);
  });
});

describe('the payer of a running membership is not anonymised', () => {
  /** person:1 left in 2010 and pays for the membership of somebody else. */
  const mitZahler = (zahler: Eintrag[], austritt?: string): Bestand => {
    let b = objektAnlegen(basis(), 'mitgliedschaft:2', 'mitgliedschaft');
    b = aendern(b, 'z1', 'mitgliedschaft:2', 'mitgliedsnummer', [e('42')], wer);
    b = aendern(b, 'z2', 'mitgliedschaft:2', 'zahlerPersonId', zahler, wer);
    if (austritt) b = aendern(b, 'z3', 'mitgliedschaft:2', 'austritt', [e(austritt)], wer);
    return b;
  };
  const kandidaten = (b: Bestand) => loeschkandidaten(b, '2026-11-19').map((k) => k.personId);

  it.each([
    ['today', mitZahler([e('person:1')])],
    [
      'from a later day',
      mitZahler([e('person:9', undefined, '2026-12-31'), e('person:1', '2027-01-01')]),
    ],
    ['until the leaving day still to come', mitZahler([e('person:1')], '2026-12-31')],
  ])('payer %s: refused with the membership number, no candidate', (_, b) => {
    expect(() => personAnonymisieren(b, zaehler(), 'person:1', wer)).toThrow(
      /Zahler der Mitgliedschaft Nr\. 42/,
    );
    expect(kandidaten(b)).toEqual([]);
  });

  it.each([
    ['the membership has ended', mitZahler([e('person:1')], '2011-01-01')],
    [
      'somebody else pays now',
      mitZahler([e('person:1', undefined, '2020-12-31'), e('person:9', '2021-01-01')]),
    ],
  ])('%s: as before', (_, b) => {
    expect(kandidaten(b)).toEqual(['person:1']);
    expect(() => personAnonymisieren(b, zaehler(), 'person:1', wer)).not.toThrow();
  });
});
