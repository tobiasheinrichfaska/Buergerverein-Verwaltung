// Audit round 4 „Rest“ (2026-11-28): splitting off and head changes (MIT-10, MIT-12, MIT-15); invented data.
import { describe, expect, it } from 'vitest';
import { bestandPruefen } from '../../../src/logic/pruefung/feld';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  hauptmitgliedWechseln,
} from '../../../src/logic/modell/familie';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand, type Feld } from '../../../src/logic/modell/typen';

const wer = { am: '2026-11-28T10:00:00', von: 'anna', geraet: 'pc' };
const e = (wert: string) => [{ wert, erfasstAm: wer.am, quelle: 'app' as const }];

/** A family „0100“ (head Dora Esche) with the child Emil, whose SPG number is also 0100. */
function familie() {
  let n = 0;
  const neu = () => `f${++n}`;
  const h = mitgliedAnlegen(
    LEERER_BESTAND,
    neu,
    { nachname: 'Esche', vorname: 'Dora', eintritt: '2015-01-01', mitgliedsnummer: '0100' },
    wer,
  );
  let b = objektAnlegen(h.bestand, 'person:emil', 'person', { spgMitgliedId: '0100' });
  b = aendern(b, 'p1', 'person:emil', 'vorname', e('Emil'), wer);
  b = aendern(b, 'p2', 'person:emil', 'nachname', e('Esche'), wer);
  b = angehoerigenAufnehmen(
    b,
    neu,
    {
      mitgliedschaftId: h.mitgliedschaftId,
      personId: 'person:emil',
      rolle: 'kind',
      ab: '2016-01-01',
    },
    wer,
  );
  const teilnahme = (x: Bestand, ab: string) =>
    [...x.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.personId === 'person:emil' &&
        o.bezug.mitgliedschaftId === h.mitgliedschaftId &&
        wertAm(o.felder.rolle, ab) !== null,
    )?.id ?? '';
  return { b, neu, mid: h.mitgliedschaftId, teilnahme };
}

const nummern = (b: Bestand, tag: string) =>
  [...b.objekte.values()]
    .filter((o) => o.art === 'mitgliedschaft')
    .map((o) => String(wertAm(o.felder.mitgliedsnummer, tag)));

describe('MIT-10: splitting off never gives a number twice', () => {
  it('the family carries the SPG number of the child: the new membership gets the next free one', () => {
    const f = familie();
    const r = abtrennen(f.b, f.neu, f.teilnahme(f.b, '2026-12-31'), '2027-01-01', wer);
    const liste = nummern(r.bestand, '2027-02-01');
    expect(new Set(liste).size).toBe(liste.length);
    expect(r.bestand.objekte.get(r.neu.mitgliedschaftId)?.bezug.spgMitgliedId).toBeUndefined();
  });

  it('a second split after rejoining gets a new number too', () => {
    const f = familie();
    let b = objektAnlegen(f.b, 'person:fritz', 'person', { spgMitgliedId: '0207' });
    b = angehoerigenAufnehmen(
      b,
      f.neu,
      { mitgliedschaftId: f.mid, personId: 'person:fritz', rolle: 'kind', ab: '2016-01-01' },
      wer,
    );
    const t = (x: Bestand, ab: string) =>
      [...x.objekte.values()].find(
        (o) =>
          o.art === 'teilnahme' &&
          o.bezug.personId === 'person:fritz' &&
          o.bezug.mitgliedschaftId === f.mid &&
          wertAm(o.felder.rolle, ab) !== null,
      )?.id ?? '';
    const eins = abtrennen(b, f.neu, t(b, '2026-12-31'), '2027-01-01', wer);
    expect(
      wertAm(
        eins.bestand.objekte.get(eins.neu.mitgliedschaftId)?.felder.mitgliedsnummer,
        '2027-01-01',
      ),
    ).toBe('0207');
    let c = angehoerigenAufnehmen(
      eins.bestand,
      f.neu,
      { mitgliedschaftId: f.mid, personId: 'person:fritz', rolle: 'kind', ab: '2027-06-01' },
      wer,
    );
    c = abtrennen(c, f.neu, t(c, '2027-12-31'), '2028-01-01', wer).bestand;
    const liste = nummern(c, '2028-02-01');
    expect(liste.filter((x) => x === '0207')).toHaveLength(1);
  });
});

describe('MIT-15: splitting off moves the mandate reference', () => {
  it('the reference is valid once after the split, and a second split copies only the current mandate', () => {
    const f = familie();
    let b = objektAnlegen(f.b, 'mandat:emil', 'mandat', { personId: 'person:emil' });
    b = aendern(b, 'm1', 'mandat:emil', 'referenz', e('EMIL-0001'), wer);
    b = aendern(b, 'm2', 'mandat:emil', 'datum', e('2020-03-01'), wer);
    const eins = abtrennen(b, f.neu, f.teilnahme(b, '2026-12-31'), '2027-01-01', wer).bestand;
    const doppelt = (x: Bestand, tag: string) =>
      bestandPruefen(x, tag).filter((fund) => fund.meldung.includes('EMIL-0001'));
    expect(doppelt(eins, '2027-02-01')).toEqual([]);
    let c = angehoerigenAufnehmen(
      eins,
      f.neu,
      { mitgliedschaftId: f.mid, personId: 'person:emil', rolle: 'kind', ab: '2027-06-01' },
      wer,
    );
    c = abtrennen(c, f.neu, f.teilnahme(c, '2027-12-31'), '2028-01-01', wer).bestand;
    const mandate = [...c.objekte.values()].filter((o) => o.art === 'mandat');
    expect(mandate).toHaveLength(3);
    expect(
      mandate.filter((o) => wertAm(o.felder.referenz, '2028-02-01') === 'EMIL-0001'),
    ).toHaveLength(1);
    expect(doppelt(c, '2028-02-01')).toEqual([]);
  });
});

describe('round 5: splitting off with a reference that ends or changes (R5A-1 to R5A-3)', () => {
  const mitMandat = (referenz: Feld) => {
    const f = familie();
    let b = objektAnlegen(f.b, 'mandat:emil', 'mandat', { personId: 'person:emil' });
    b = aendern(b, 'm1', 'mandat:emil', 'referenz', referenz, wer);
    b = aendern(b, 'm2', 'mandat:emil', 'datum', e('2020-03-01'), wer);
    return { ...f, b };
  };
  const stamp = { erfasstAm: wer.am, quelle: 'app' as const };
  const kopie = (b: Bestand) =>
    [...b.objekte.values()].find((o) => o.art === 'mandat' && o.id !== 'mandat:emil');
  const fehler = (b: Bestand, tag: string) =>
    bestandPruefen(b, tag).filter((x) => x.objektart === 'mandat' && x.art === 'fehler');

  it('R5A-1: a reference ended by hand on the day before does not stop the split', () => {
    const f = mitMandat([{ wert: 'EMIL-0001', gueltigBis: '2026-12-31', ...stamp }]);
    const r = abtrennen(f.b, f.neu, f.teilnahme(f.b, '2026-12-31'), '2027-01-01', wer).bestand;
    expect(r.objekte.get('mandat:emil')?.felder.referenz).toEqual(
      f.b.objekte.get('mandat:emil')?.felder.referenz,
    );
    // nothing applies from the split on, so the mandate is not copied
    expect(kopie(r)).toBeUndefined();
    expect(fehler(r, '2026-12-01')).toEqual([]);
    expect(fehler(r, '2027-02-01')).toEqual([]);
  });

  it('R5A-2: a reference change scheduled after the split goes with the copy', () => {
    const f = mitMandat([
      { wert: 'REF-1', gueltigBis: '2027-03-31', ...stamp },
      { wert: 'REF-2', gueltigAb: '2027-04-01', ...stamp },
    ]);
    const r = abtrennen(f.b, f.neu, f.teilnahme(f.b, '2026-12-31'), '2027-01-01', wer).bestand;
    const alt = r.objekte.get('mandat:emil');
    expect(wertAm(alt?.felder.referenz, '2026-12-31')).toBe('REF-1');
    expect(wertAm(alt?.felder.referenz, '2027-05-01')).toBeNull();
    expect(wertAm(kopie(r)?.felder.referenz, '2027-02-01')).toBe('REF-1');
    expect(wertAm(kopie(r)?.felder.referenz, '2027-05-01')).toBe('REF-2');
    expect(fehler(r, '2027-05-01')).toEqual([]);
  });

  it('R5A-3: a split recorded ahead shows the reference once before and after the day', () => {
    const f = mitMandat(e('EMIL-0001'));
    const r = abtrennen(f.b, f.neu, f.teilnahme(f.b, '2026-12-31'), '2027-01-01', wer).bestand;
    expect(fehler(r, '2026-12-01')).toEqual([]);
    expect(fehler(r, '2027-02-01')).toEqual([]);
    expect(wertAm(kopie(r)?.felder.referenz, '2026-12-01')).toBeNull();
    expect(wertAm(kopie(r)?.felder.referenz, '2027-01-01')).toBe('EMIL-0001');
  });
});

describe('MIT-12: a head change keeps a planned removal', () => {
  it('a dependant removed for 31.12. who becomes head before still leaves on 31.12.', () => {
    const f = familie();
    const b = angehoerigenEntfernen(f.b, f.neu, f.teilnahme(f.b, '2026-06-01'), '2026-12-31', wer);
    const t = f.teilnahme(b, '2026-06-01');
    const r = hauptmitgliedWechseln(b, f.neu, f.mid, 'person:emil', '2026-09-01', wer);
    expect(wertAm(r.bestand.objekte.get(t)?.felder.rolle, '2026-09-01')).toBe('haupt');
    expect(wertAm(r.bestand.objekte.get(t)?.felder.rolle, '2027-01-01')).toBeNull();
    expect(r.hinweise.join(' ')).toContain('31.12.2026');
  });
});
