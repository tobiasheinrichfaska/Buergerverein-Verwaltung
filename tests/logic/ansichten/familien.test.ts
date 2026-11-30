import { describe, expect, it } from 'vitest';
import {
  alterAm,
  familien,
  familienHinweise,
  volljaehrigAb,
} from '../../../src/logic/ansichten/familien';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import type { Bestand, Objektart, Wert } from '../../../src/logic/modell/typen';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
let n = 0;
const setzen = (b: Bestand, id: string, feld: string, wert: Wert, ab?: string): Bestand =>
  aendern(
    b,
    `c${++n}`,
    id,
    feld,
    [{ wert, ...(ab ? { gueltigAb: ab } : {}), erfasstAm: wer.am, quelle: 'app' }],
    wer,
  );
const neu = (
  b: Bestand,
  id: string,
  art: Objektart,
  bezug: Record<string, string>,
  felder: Record<string, Wert>,
) => {
  let r = objektAnlegen(b, id, art, bezug);
  for (const [f, w] of Object.entries(felder)) r = setzen(r, id, f, w);
  return r;
};
const person = (b: Bestand, id: string, vorname: string, geburt?: string) =>
  neu(
    b,
    id,
    'person',
    {},
    { vorname, nachname: 'Muster', ...(geburt ? { geburtsdatum: geburt } : {}) },
  );
const mitgliedschaft = (b: Bestand, id: string, nummer: string, art = 'familie') =>
  neu(b, id, 'mitgliedschaft', {}, { mitgliedsnummer: nummer, art, eintritt: '2020-01-01' });
const teilnahme = (b: Bestand, m: string, p: string, rolle: string | null) =>
  neu(
    b,
    `t:${m}:${p}`,
    'teilnahme',
    { mitgliedschaftId: m, personId: p },
    rolle === null ? {} : { rolle },
  );

const TAG = '2026-11-19';

function grund(): Bestand {
  let b = LEERER_BESTAND;
  b = person(b, 'p1', 'Anna', '1980-05-05');
  b = person(b, 'p2', 'Ben', '1982-05-05');
  b = person(b, 'p3', 'Cleo', '2010-12-24');
  b = mitgliedschaft(b, 'm1', '100');
  b = setzen(b, 'm1', 'zahlerPersonId', 'p1');
  b = teilnahme(b, 'm1', 'p1', 'haupt');
  b = teilnahme(b, 'm1', 'p2', 'partner');
  b = teilnahme(b, 'm1', 'p3', 'kind');
  b = neu(b, 'art1', 'beitragsart', { code: '2' }, { bezeichnung: 'Familie', betragJahr: 30.5 });
  b = neu(b, 'z1', 'beitragszuordnung', { mitgliedschaftId: 'm1', beitragsartId: 'art1' }, {});
  b = neu(b, 'md1', 'mandat', { mitgliedschaftId: 'm1' }, { referenz: 'R1' });
  return b;
}

describe('Alter und 18. Geburtstag', () => {
  it('counts full years on the day', () => {
    expect(alterAm('2010-12-24', '2026-12-23')).toBe(15);
    expect(alterAm('2010-12-24', '2026-12-24')).toBe(16);
    expect(alterAm('2026-11-19', '2026-11-19')).toBe(0);
  });
  it('29 February is reached on 28 February in a non-leap year, on 29 February in a leap year', () => {
    expect(alterAm('2008-02-29', '2026-02-27')).toBe(17);
    expect(alterAm('2008-02-29', '2026-02-28')).toBe(18);
    expect(volljaehrigAb('2008-02-29')).toBe('2026-02-28');
    expect(volljaehrigAb('2004-02-29')).toBe('2022-02-28');
    expect(volljaehrigAb('2006-02-28')).toBe('2024-02-28');
    expect(alterAm('2004-02-29', '2024-02-28')).toBe(19);
    expect(alterAm('2006-02-28', '2024-02-27')).toBe(17);
    expect(volljaehrigAb('2002-02-28')).toBe('2020-02-28');
    expect(alterAm('2000-02-29', '2028-02-28')).toBe(27);
    expect(alterAm('2000-02-29', '2028-02-29')).toBe(28);
  });
  it('no or wrong birth date gives null', () => {
    expect(alterAm('', TAG)).toBeNull();
    expect(alterAm(null, TAG)).toBeNull();
    expect(alterAm('2010-02-30', TAG)).toBeNull();
    expect(alterAm('2030-01-01', TAG)).toBeNull();
    expect(volljaehrigAb('x')).toBeNull();
  });
});

describe('familien', () => {
  it('lists the family with head, roles, ages, fee, payer and mandate', () => {
    const f = familien(grund(), TAG);
    expect(f).toHaveLength(1);
    const x = f[0];
    expect(x?.nummer).toBe('100');
    expect(x?.hauptName).toBe('Anna Muster');
    expect(x?.hauptPersonId).toBe('p1');
    expect(x?.teilnehmer.map((p) => [p.name, p.rolle, p.alter])).toEqual([
      ['Anna Muster', 'haupt', 46],
      ['Ben Muster', 'partner', 44],
      ['Cleo Muster', 'kind', 15],
    ]);
    expect(x?.jahressummeCent).toBe(3050);
    expect(x?.beitraege).toEqual([{ bezeichnung: 'Familie', betrag: 30.5 }]);
    expect(x?.zahlerName).toBe('Anna Muster');
    expect(x?.mandat).toBe(true);
    expect(x?.hinweise).toEqual([]);
  });
  it('leaves out individual, left and deleted memberships', () => {
    let b = grund();
    b = mitgliedschaft(b, 'm2', '101', 'einzel');
    b = mitgliedschaft(b, 'm3', '102');
    b = setzen(b, 'm3', 'austritt', '2025-12-31');
    b = mitgliedschaft(b, 'm4', '103');
    b = setzen(b, 'm4', 'geloescht', '2026-01-01');
    expect(familien(b, TAG).map((x) => x.nummer)).toEqual(['100']);
  });
  it('without fee, mandate and payer it says so', () => {
    let b = mitgliedschaft(person(LEERER_BESTAND, 'p', 'Al'), 'm', '5');
    b = teilnahme(b, 'm', 'p', 'haupt');
    const x = familien(b, TAG)[0];
    expect(x?.jahressummeCent).toBe(0);
    expect(x?.mandat).toBe(false);
    expect(x?.zahlerName).toBe('');
  });
});

describe('familienHinweise', () => {
  const arten = (b: Bestand, tag = TAG) => familienHinweise(b, tag).map((h) => h.art);

  it('a sound family has none', () => {
    expect(arten(grund())).toEqual([]);
  });
  it('family without head', () => {
    let b = mitgliedschaft(person(LEERER_BESTAND, 'p', 'Al'), 'm', '5');
    b = person(b, 'q', 'Bo');
    b = teilnahme(teilnahme(b, 'm', 'p', 'partner'), 'm', 'q', 'kind');
    expect(arten(b)).toEqual(['ohne-haupt']);
  });
  it('two heads', () => {
    let b = mitgliedschaft(person(person(LEERER_BESTAND, 'p', 'Al'), 'q', 'Bo'), 'm', '5');
    b = teilnahme(teilnahme(b, 'm', 'p', 'haupt'), 'm', 'q', 'haupt');
    const h = familienHinweise(b, TAG);
    expect(h.map((x) => x.art)).toEqual(['mehrere-haupt']);
    expect(h[0]?.text).toContain('Al Muster, Bo Muster');
  });
  it('family with one person only', () => {
    let b = mitgliedschaft(person(LEERER_BESTAND, 'p', 'Al'), 'm', '5');
    b = teilnahme(b, 'm', 'p', 'haupt');
    const h = familienHinweise(b, TAG);
    expect(h.map((x) => x.art)).toEqual(['nur-eine-person']);
    expect(h[0]?.personId).toBe('p');
  });
  it('a dependant with an own dormant mandate; the head’s own one is not reported', () => {
    let b = grund();
    b = neu(b, 'md2', 'mandat', { personId: 'p2' }, { referenz: 'R2' });
    b = neu(b, 'md3', 'mandat', { personId: 'p1' }, { referenz: 'R3' });
    const h = familienHinweise(b, TAG);
    expect(h.map((x) => [x.art, x.personId])).toEqual([['ruhendes-mandat', 'p2']]);
  });
  it('a child comes of age: within 90 days, already, and not further ahead', () => {
    const b = grund(); // Cleo turns 18 on 2028-12-24
    expect(arten(b, '2028-09-25')).toEqual(['kind-wird-volljaehrig']);
    expect(arten(b, '2028-09-24')).toEqual([]); // 91 days ahead
    expect(arten(b, '2028-09-25')).toEqual(['kind-wird-volljaehrig']);
    const am = familienHinweise(b, '2028-12-24');
    expect(am.map((x) => x.art)).toEqual(['kind-volljaehrig']);
    expect(am[0]?.datum).toBe('2028-12-24');
    expect(am[0]?.text).toContain('24.12.2028');
    expect(arten(b, '2029-06-01')).toEqual(['kind-volljaehrig']);
    expect(familienHinweise(b, '2028-06-01', { vorschauTage: 400 }).map((x) => x.art)).toEqual([
      'kind-wird-volljaehrig',
    ]);
  });
  it('born 29 February: the 18th birthday is 28 February in a non-leap year', () => {
    let b = mitgliedschaft(
      person(person(LEERER_BESTAND, 'p', 'Al'), 'k', 'Kim', '2008-02-29'),
      'm',
      '5',
    );
    b = teilnahme(teilnahme(b, 'm', 'p', 'haupt'), 'm', 'k', 'kind');
    const h = familienHinweise(b, '2026-02-01');
    expect(h[0]?.datum).toBe('2026-02-28');
    expect(arten(b, '2026-02-27')).toEqual(['kind-wird-volljaehrig']);
    expect(arten(b, '2026-02-28')).toEqual(['kind-volljaehrig']);
  });
  it('only children are reported, and not without a birth date', () => {
    let b = mitgliedschaft(
      person(person(LEERER_BESTAND, 'p', 'Al', '1960-01-01'), 'k', 'Kim'),
      'm',
      '5',
    );
    b = teilnahme(teilnahme(b, 'm', 'p', 'haupt'), 'm', 'k', 'kind');
    expect(arten(b)).toEqual([]);
  });
  it('a person in two active memberships; fine once one has ended', () => {
    let b = grund();
    b = mitgliedschaft(b, 'm2', '200', 'einzel');
    b = teilnahme(b, 'm2', 'p2', 'haupt');
    const h = familienHinweise(b, TAG);
    expect(h.map((x) => x.art)).toEqual(['doppelte-mitgliedschaft']);
    expect(h[0]?.mitgliedschaftIds).toEqual(['m1', 'm2']);
    expect(familien(b, TAG)[0]?.hinweise.map((x) => x.art)).toEqual(['doppelte-mitgliedschaft']);
    b = setzen(b, 'm2', 'austritt', '2026-06-30');
    expect(arten(b)).toEqual([]);
  });
  it('participation without a role', () => {
    let b = grund();
    b = person(b, 'p4', 'Dora');
    b = teilnahme(b, 'm1', 'p4', null);
    const h = familienHinweise(b, TAG);
    expect(h.map((x) => [x.art, x.personId])).toEqual([['ohne-rolle', 'p4']]);
  });
  it('a participation that has ended does not count', () => {
    let b = grund();
    b = aendern(
      b,
      `c${++n}`,
      't:m1:p3',
      'rolle',
      [{ wert: 'kind', gueltigBis: '2026-01-31', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(familien(b, TAG)[0]?.teilnehmer).toHaveLength(2);
    expect(arten(b, '2029-01-01')).toEqual([]);
  });
});

describe('on the example backup', () => {
  const { bestand } = beispielAbbildung();
  it('lists the active families; one-person families are reported, each hint is consistent', () => {
    const f = familien(bestand, TAG);
    expect(f.length).toBeGreaterThan(10);
    expect(f.some((x) => x.teilnehmer.length > 1)).toBe(true);
    const alle = familienHinweise(bestand, TAG);
    for (const x of f) {
      expect(x.nummer).not.toBe('');
      const einzeln = alle.some(
        (h) => h.art === 'nur-eine-person' && h.mitgliedschaftIds[0] === x.mitgliedschaftId,
      );
      expect(einzeln).toBe(x.teilnehmer.length === 1);
      expect(x.hinweise.every((h) => h.mitgliedschaftIds.includes(x.mitgliedschaftId))).toBe(true);
    }
    for (const h of alle) expect(h.text).not.toBe('');
    expect(familienHinweise(bestand, TAG)).toEqual(alle);
  });
});
