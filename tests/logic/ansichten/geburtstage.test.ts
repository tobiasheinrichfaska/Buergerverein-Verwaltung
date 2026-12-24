import { describe, expect, it } from 'vitest';
import {
  STANDARDREGELN,
  GeburtstageFehler,
  alsCsv,
  alsText,
  auswahl,
  geburtstagImJahr,
  geburtstageImZeitraum,
  nachMonat,
  regelFuer,
  regelnLesen,
  regelnSpeichern,
  type Regel,
} from '../../../src/logic/ansichten/geburtstage';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

let zaehler = 0;
const wer = { am: '2026-11-19T10:00:00' };

/** A tiny stock: person + membership + participation, built by hand. */
function mit(
  b: Bestand,
  nr: number,
  nachname: string,
  geburt: string | null,
  opt: { eintritt?: string; austritt?: string } = {},
): Bestand {
  const p = `person:${nr}`;
  const m = `mitgliedschaft:${nr}`;
  const t = `teilnahme:${nr}`;
  b = objektAnlegen(b, p, 'person', { spgMitgliedId: String(nr) });
  b = objektAnlegen(b, m, 'mitgliedschaft');
  b = objektAnlegen(b, t, 'teilnahme', { personId: p, mitgliedschaftId: m });
  const setze = (id: string, feld: string, wert: string) => {
    b = aendern(
      b,
      `a${++zaehler}`,
      id,
      feld,
      [{ wert, erfasstAm: '2020-01-01T00:00:00', quelle: 'app' }],
      wer,
    );
  };
  setze(p, 'nachname', nachname);
  setze(p, 'vorname', 'Vera');
  if (geburt) setze(p, 'geburtsdatum', geburt);
  setze(m, 'eintritt', opt.eintritt ?? '2000-01-01');
  if (opt.austritt) setze(m, 'austritt', opt.austritt);
  setze(t, 'rolle', 'haupt');
  return b;
}

const alle: Regel[] = [{ ab: 0, bezeichnung: 'alle', aktion: 'glueckwunsch' }];

describe('birthdays in a period', () => {
  it('age, sorting by day and grouping by month', () => {
    let b = mit(LEERER_BESTAND, 1, 'Zorn', '1960-12-05');
    b = mit(b, 2, 'Adam', '1950-11-20');
    b = mit(b, 3, 'Berg', '1990-11-20');
    const e = geburtstageImZeitraum(b, '2026-11-19', '2026-12-31', alle).eintraege;
    expect(e.map((x) => [x.datum, x.nachname, x.alter])).toEqual([
      ['2026-11-20', 'Adam', 76],
      ['2026-11-20', 'Berg', 36],
      ['2026-12-05', 'Zorn', 66],
    ]);
    expect(nachMonat(e).map((m) => [m.monat, m.eintraege.length])).toEqual([
      ['2026-11', 2],
      ['2026-12', 1],
    ]);
  });

  it('a period across New Year finds both years', () => {
    let b = mit(LEERER_BESTAND, 1, 'Alt', '1950-12-30');
    b = mit(b, 2, 'Neu', '2000-01-02');
    const e = geburtstageImZeitraum(b, '2026-12-25', '2027-01-05', alle).eintraege;
    expect(e.map((x) => [x.datum, x.alter])).toEqual([
      ['2026-12-30', 76],
      ['2027-01-02', 27],
    ]);
  });

  it('29 February is celebrated on 28 February in a non-leap year', () => {
    expect(geburtstagImJahr('2000-02-29', 2027)).toBe('2027-02-28');
    expect(geburtstagImJahr('2000-02-29', 2028)).toBe('2028-02-29');
    expect(geburtstagImJahr('2000-02-29', 2100)).toBe('2100-02-28');
    const b = mit(LEERER_BESTAND, 1, 'Schalt', '2000-02-29');
    expect(geburtstageImZeitraum(b, '2027-02-27', '2027-03-02', alle).eintraege[0]).toMatchObject({
      datum: '2027-02-28',
      alter: 27,
    });
    expect(geburtstageImZeitraum(b, '2028-02-27', '2028-03-02', alle).eintraege[0]?.datum).toBe(
      '2028-02-29',
    );
  });

  it('those who left before the birthday are not listed, those leaving after are', () => {
    let b = mit(LEERER_BESTAND, 1, 'Weg', '1950-11-25', { austritt: '2026-11-20' });
    b = mit(b, 2, 'Bleibt', '1950-11-25', { austritt: '2026-11-25' });
    b = mit(b, 3, 'Spaet', '1950-11-25', { eintritt: '2026-11-30' });
    const e = geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', alle).eintraege;
    expect(e.map((x) => x.nachname)).toEqual(['Bleibt']);
  });

  it('members without birth date are counted, not listed', () => {
    let b = mit(LEERER_BESTAND, 1, 'Ohne', null);
    b = mit(b, 2, 'Weg', null, { austritt: '2020-01-01' });
    b = mit(b, 3, 'Mit', '1950-11-25');
    const r = geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', alle);
    expect(r.ohneGeburtsdatum).toBe(1);
    expect(r.eintraege).toHaveLength(1);
  });

  it('bad period is refused', () => {
    expect(() => geburtstageImZeitraum(LEERER_BESTAND, '2026-02-30', '2026-03-01', alle)).toThrow(
      GeburtstageFehler,
    );
    expect(() => geburtstageImZeitraum(LEERER_BESTAND, '2026-03-02', '2026-03-01', alle)).toThrow(
      /nach/,
    );
  });

  it('works on the example club', () => {
    const { bestand } = beispielAbbildung();
    const r = geburtstageImZeitraum(bestand, '2026-01-01', '2026-12-31', STANDARDREGELN);
    expect(r.eintraege.length).toBeGreaterThan(0);
    const sortiert = [...r.eintraege].map((x) => x.datum);
    expect(sortiert).toEqual([...sortiert].sort());
  });
});

describe('rules per age group', () => {
  it('default rules: children never, round ages, every year from 80', () => {
    const a = (n: number) => regelFuer(n, STANDARDREGELN)?.aktion;
    expect(a(10)).toBe('keine');
    expect(a(18)).toBe('vereinsheft');
    expect(a(45)).toBeUndefined();
    expect(a(65)).toBe('vereinsheft');
    expect(a(70)).toBe('vereinsheft');
    expect(a(71)).toBeUndefined();
    expect(a(75)).toBe('vereinsheft');
    expect(a(83)).toBe('vereinsheft');
    expect(a(91)).toBe('ehrung');
  });

  it('jahrestakt counts from ab; first matching rule wins', () => {
    const regeln: Regel[] = [
      { ab: 50, bezeichnung: 'x', aktion: 'ehrung', jahrestakt: 10 },
      { ab: 0, bezeichnung: 'y', aktion: 'keine' },
    ];
    expect(regelFuer(60, regeln)?.aktion).toBe('ehrung');
    expect(regelFuer(61, regeln)?.aktion).toBe('keine');
  });

  it('actions land in the list; invalid rules are refused', () => {
    const b = mit(LEERER_BESTAND, 1, 'Alt', '1946-11-25');
    const e = geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', STANDARDREGELN).eintraege;
    // the club magazine needs a consent (see datenschutz.test.ts); the rule stays visible
    expect(e[0]).toMatchObject({ alter: 80, aktion: 'keine', ohneEinwilligung: true });
    expect(e[0]?.regel).toBe('ab 80: jedes Jahr im Vereinsheft (keine Einwilligung)');
    expect(() =>
      geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', [
        { ab: -1, bezeichnung: '', aktion: 'keine' },
      ]),
    ).toThrow(/ab/);
    expect(() =>
      geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', [
        { ab: 5, bis: 2, bezeichnung: '', aktion: 'keine' },
      ]),
    ).toThrow(/bis/);
    expect(() =>
      geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', [
        { ab: 5, bezeichnung: '', aktion: 'x' as never },
      ]),
    ).toThrow(/Aktion/);
  });

  it('stored via aendern with validity; read back by day; corrupt text is reported', () => {
    let b: Bestand = LEERER_BESTAND;
    expect(regelnLesen(b, '2026-11-19')).toEqual(STANDARDREGELN);
    const neu: Regel[] = [{ ab: 0, bezeichnung: 'alle', aktion: 'ehrung' }];
    b = regelnSpeichern(b, 'r1', neu, '2026-11-19', wer);
    const neu2: Regel[] = [{ ab: 0, bezeichnung: 'nur Glückwunsch', aktion: 'glueckwunsch' }];
    b = regelnSpeichern(b, 'r2', neu2, '2027-01-01', wer);
    expect(regelnLesen(b, '2026-12-31')).toEqual(neu);
    expect(regelnLesen(b, '2027-01-01')).toEqual(neu2);
    expect(b.protokoll.map((a) => [a.id, a.feld, a.vorher.length, a.nachher.length])).toEqual([
      ['r1', 'regeln', 0, 1],
      ['r2', 'regeln', 1, 2],
    ]);
    expect(() =>
      regelnSpeichern(
        b,
        'r3',
        [{ ab: 0, bezeichnung: '', aktion: 'zz' as never }],
        '2027-01-01',
        wer,
      ),
    ).toThrow(GeburtstageFehler);
    const kaputt = aendern(
      objektAnlegen(LEERER_BESTAND, 'auswertung:geburtstage', 'auswertung'),
      'k1',
      'auswertung:geburtstage',
      'regeln',
      [{ wert: '{nicht json', erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
      wer,
    );
    expect(() => regelnLesen(kaputt, '2026-11-19')).toThrow(/JSON/);
  });
});

describe('export', () => {
  it('text and CSV (semicolon, German dates, formula guard)', () => {
    const e = [
      {
        personId: 'p',
        nummer: '1',
        nachname: 'Müller; "M"',
        vorname: '=x',
        datum: '2026-11-20',
        alter: 70,
        aktion: 'vereinsheft' as const,
        regel: 'r',
      },
    ];
    expect(alsText(e)).toBe('20.11.2026  Müller; "M", =x (70) – Vereinsheft');
    expect(alsCsv(e)).toBe(
      'Datum;Nummer;Nachname;Vorname;Alter;Aktion;Regel\r\n20.11.2026;1;"Müller; ""M""";\'=x;70;Vereinsheft;r\r\n',
    );
  });
});

describe('what is shown and what is handed out', () => {
  it('without consent: visible on the page, not in text and CSV unless everything is asked for', () => {
    let b = mit(LEERER_BESTAND, 1, 'Ohne', '1946-11-25'); // 80: vereinsheft, no consent
    b = mit(b, 2, 'Ehre', '1935-11-26'); // 91: ehrung needs no consent
    b = mit(b, 3, 'Nie', '1979-11-27'); // 47: no rule
    const { eintraege } = geburtstageImZeitraum(b, '2026-11-19', '2026-11-30', STANDARDREGELN);
    const namen = (l: readonly { nachname: string }[]) => l.map((e) => e.nachname);
    const knapp = auswahl(eintraege, false);
    expect(namen(knapp.gezeigt)).toEqual(['Ohne', 'Ehre']);
    expect(namen(knapp.ausgabe)).toEqual(['Ehre']);
    const alles = auswahl(eintraege, true);
    expect(namen(alles.ausgabe)).toEqual(['Ohne', 'Ehre', 'Nie']);
    expect(alsText(alles.ausgabe)).toContain('(80) – keine (keine Einwilligung)');
  });
});
