import { describe, expect, it } from 'vitest';
import {
  dublettenFinden,
  FELD_KEINE_DUBLETTE,
  levenshtein,
  normalisieren,
} from '../../../src/logic/ansichten/dubletten';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import type { Bestand, Objektart, Wert } from '../../../src/logic/modell/typen';

const wer: Wer = { am: '2026-11-19T10:00:00', von: 'anna' };
const TAG = '2026-11-19';
let zaehler = 0;

function mit(
  b: Bestand,
  id: string,
  art: Objektart,
  bezug: Record<string, string>,
  felder: Record<string, Wert>,
): Bestand {
  let r = objektAnlegen(b, id, art, bezug);
  for (const [f, w] of Object.entries(felder)) {
    r = aendern(r, `t${++zaehler}`, id, f, [{ wert: w, erfasstAm: wer.am, quelle: 'app' }], wer);
  }
  return r;
}
const person = (b: Bestand, id: string, felder: Record<string, Wert>) =>
  mit(b, id, 'person', {}, felder);
const leer: Bestand = { objekte: new Map(), protokoll: [] };

describe('helpers', () => {
  it('normalises umlauts, case, hyphens and spaces', () => {
    expect(normalisieren('Müller-Lüdenscheidt')).toBe(normalisieren('mueller luedenscheidt'));
    expect(normalisieren('Weiß')).toBe(normalisieren('WEISS'));
    expect(normalisieren('José')).toBe('jose');
  });
  it('levenshtein gives up above the limit', () => {
    expect(levenshtein('meier', 'meyer', 1)).toBe(1);
    expect(levenshtein('meier', 'maier', 1)).toBe(1);
    expect(levenshtein('abc', 'abc')).toBe(0);
    expect(levenshtein('abcdef', 'abc', 2)).toBe(3);
  });
});

describe('dublettenFinden on built stock', () => {
  const basis = () => {
    let b = person(leer, 'p1', { nachname: 'Müller', vorname: 'Anna', geburtsdatum: '1960-01-02' });
    b = person(b, 'p2', { nachname: 'Mueller', vorname: 'ANNA', geburtsdatum: '1960-01-02' });
    b = person(b, 'p3', { nachname: 'Meier', vorname: 'Karl', geburtsdatum: '1950-05-05' });
    b = person(b, 'p4', { nachname: 'Meyer', vorname: 'Karl', geburtsdatum: '1950-05-05' });
    b = person(b, 'p5', { nachname: 'Schulz', vorname: 'Eva', geburtsdatum: '1970-01-01' });
    return b;
  };

  it('finds the same name across umlauts and case, and a one-letter typo with the same birthday', () => {
    const f = dublettenFinden(basis(), TAG);
    expect(f.map((x) => [x.a, x.b])).toEqual([
      ['p1', 'p2'], // name + birthday = 80
      ['p3', 'p4'], // typo 35 + birthday 30 = 65
    ]);
    expect(f[0]?.gruende.map((g) => g.art)).toEqual(['name', 'geburtsdatum']);
    expect(f[1]?.gruende.map((g) => g.art)).toEqual(['name-aehnlich', 'geburtsdatum']);
    expect(f[1]?.punkte).toBe(65);
  });

  it('a typo alone or a birthday alone stays below the minimum; the minimum is configurable', () => {
    let b = person(leer, 'a', { nachname: 'Meier', vorname: 'Karl' });
    b = person(b, 'b', { nachname: 'Meyer', vorname: 'Karl' });
    b = person(b, 'c', { nachname: 'Huber', vorname: 'Max', geburtsdatum: '1980-03-03' });
    b = person(b, 'd', { nachname: 'Bauer', vorname: 'Tim', geburtsdatum: '1980-03-03' });
    expect(dublettenFinden(b, TAG)).toEqual([]);
    const niedrig = dublettenFinden(b, TAG, { mindestPunkte: 30 });
    expect(niedrig.map((x) => [x.a, x.b])).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('two typos or different people are not paired; namesakes with different birthdays stay below', () => {
    let b = person(leer, 'a', { nachname: 'Meier', vorname: 'Karl', geburtsdatum: '1950-01-01' });
    b = person(b, 'b', { nachname: 'Maier', vorname: 'Karla', geburtsdatum: '1950-01-01' });
    b = person(b, 'c', { nachname: 'Meier', vorname: 'Karl', geburtsdatum: '1980-01-01' });
    expect(dublettenFinden(b, TAG)).toEqual([]);
  });

  it('IBAN, e-mail and address count as reasons', () => {
    let b = person(leer, 'a', { nachname: 'Huber', vorname: 'Franz' });
    b = person(b, 'b', { nachname: 'Hubert', vorname: 'Franz' });
    b = mit(b, 'ba', 'bankverbindung', { personId: 'a' }, { iban: 'DE02 1203 0000 0000 2020 51' });
    b = mit(b, 'bb', 'bankverbindung', { personId: 'b' }, { iban: 'de02120300000000202051' });
    b = mit(b, 'ea', 'kontakt', { personId: 'a', art: 'email' }, { wert: 'Franz@Beispiel.de' });
    b = mit(b, 'eb', 'kontakt', { personId: 'b', art: 'email' }, { wert: 'franz@beispiel.de' });
    const adr = { strasse: 'Hauptstr.', hausnummer: '1', plz: '12345', ort: 'Dorf' };
    b = mit(b, 'aa', 'anschrift', { personId: 'a', art: 'haupt' }, adr);
    b = mit(b, 'ab', 'anschrift', { personId: 'b', art: 'haupt' }, adr);
    const [f] = dublettenFinden(b, TAG);
    expect(f?.gruende.map((g) => g.art)).toEqual(['name-aehnlich', 'iban', 'email', 'anschrift']);
    expect(f?.punkte).toBe(35 + 40 + 30 + 15);
  });

  it('never pairs persons of the same membership (family), unless configured', () => {
    let b = person(leer, 'v', { nachname: 'Huber', vorname: 'Franz', geburtsdatum: '1960-01-01' });
    b = person(b, 'k', { nachname: 'Huber', vorname: 'Franz', geburtsdatum: '1960-01-01' });
    b = mit(b, 'm', 'mitgliedschaft', {}, { art: 'familie' });
    b = mit(b, 't1', 'teilnahme', { mitgliedschaftId: 'm', personId: 'v' }, { rolle: 'haupt' });
    b = mit(b, 't2', 'teilnahme', { mitgliedschaftId: 'm', personId: 'k' }, { rolle: 'kind' });
    expect(dublettenFinden(b, TAG)).toEqual([]);
    expect(dublettenFinden(b, TAG, { familienAusnehmen: false })).toHaveLength(1);
  });

  it('leaves out deleted persons (configurable) and persons marked „kein Duplikat“', () => {
    let b = basis();
    b = aendern(
      b,
      'del',
      'p2',
      'geloescht',
      [{ wert: '2025-01-01', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(dublettenFinden(b, TAG).map((x) => x.a)).toEqual(['p3']);
    expect(dublettenFinden(b, TAG, { geloeschteAusnehmen: false })).toHaveLength(2);
    b = aendern(
      b,
      'keine',
      'p3',
      FELD_KEINE_DUBLETTE,
      [{ wert: 'p4', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(dublettenFinden(b, TAG)).toEqual([]);
  });

  it('is deterministic: best first, then by ids, whatever the insertion order', () => {
    const a = dublettenFinden(basis(), TAG);
    const umgekehrt = new Map([...basis().objekte].reverse());
    const b = dublettenFinden({ ...basis(), objekte: umgekehrt }, TAG);
    expect(b).toEqual(a);
  });

  it('empty stock and persons without names give nothing', () => {
    expect(dublettenFinden(leer, TAG)).toEqual([]);
    expect(dublettenFinden(person(person(leer, 'a', {}), 'b', {}), TAG)).toEqual([]);
  });
});
