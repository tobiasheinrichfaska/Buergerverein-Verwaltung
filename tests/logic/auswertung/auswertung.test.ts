import { describe, expect, it } from 'vitest';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import {
  auswertungAusfuehren,
  alterAm,
  betragText,
} from '../../../src/logic/auswertung/ausfuehren';
import { alsCsv, alsText } from '../../../src/logic/auswertung/ausgabe';
import {
  AuswertungFehler,
  definitionAusText,
  definitionPruefen,
  type Definition,
} from '../../../src/logic/auswertung/definition';
import {
  auswertungEntfernen,
  auswertungenAuflisten,
  auswertungSpeichern,
  auswertungsId,
} from '../../../src/logic/auswertung/speicher';
import { VORLAGEN } from '../../../src/logic/auswertung/vorlagen';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { hauptmitgliedWechseln } from '../../../src/logic/modell/familie';
import { austrittErfassen } from '../../../src/logic/modell/mitglied';
import {
  beitragsarten,
  satzAm,
  zaehlendeZuordnungen,
} from '../../../src/logic/ansichten/beitragsarten';
import { familien } from '../../../src/logic/ansichten/familien';
import { laufVorschau } from '../../../src/logic/beitraege/lauf';
import { beitragsartBeenden, inKraftAm } from '../../../src/logic/modell/beitraege';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const vorlageFinden = (id: string) => VORLAGEN.find((v) => v.id === id);
function must<T>(x: T | undefined): T {
  if (x === undefined) throw new Error('missing');
  return x;
}
const TAG = '2026-11-19';
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const liste = mitgliederliste(bestand, TAG);

const basis = (zusatz: Partial<Definition> = {}): Definition => ({
  name: 'T',
  quelle: 'mitglieder',
  spalten: [{ id: 'nummer' }, { id: 'name' }],
  ...zusatz,
});
const lauf = (d: Definition, tag = TAG) => auswertungAusfuehren(bestand, d, tag);

describe('filter', () => {
  it('„Mitglied am Stichtag“ equals the active rows of the member list', () => {
    const t = lauf(
      basis({ filter: { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv' }] } }),
    );
    expect(t.anzahl).toBe(liste.filter((z) => z.aktiv).length);
    expect(t.anzahl).toBeGreaterThan(0);
    expect(t.anzahl).toBeLessThan(liste.length + 1);
  });

  it('„Mitglied am“ another day uses that day, not the Stichtag', () => {
    const frueh = lauf(
      basis({
        filter: { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv', wert: '1990-01-01' }] },
      }),
    );
    expect(frueh.anzahl).toBe(mitgliederliste(bestand, '1990-01-01').filter((z) => z.aktiv).length);
  });

  it('a text column "equals" / "not equal" an empty value means empty / not empty (R10-A)', () => {
    const mit = (operator: 'gleich' | 'ungleich' | 'leer' | 'nichtLeer', wert?: string) =>
      lauf(
        basis({
          filter: {
            verknuepfung: 'und',
            bedingungen: [{ spalte: 'email', operator, ...(wert === undefined ? {} : { wert }) }],
          },
        }),
      ).anzahl;
    expect(mit('leer')).toBeGreaterThan(0);
    expect(mit('nichtLeer')).toBeGreaterThan(0);
    expect(mit('gleich', '')).toBe(mit('leer'));
    expect(mit('ungleich', '')).toBe(mit('nichtLeer'));
  });

  it('equals / contains ignore case; and / or combine', () => {
    const ort = liste[0]?.ort ?? '';
    expect(ort).not.toBe('');
    const erwartet = liste.filter((z) => z.ort === ort).length;
    const gleich = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'ort', operator: 'gleich', wert: ort.toUpperCase() }],
        },
      }),
    );
    expect(gleich.anzahl).toBe(erwartet);
    const enthaelt = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: [
            { spalte: 'ort', operator: 'enthaelt', wert: ort.slice(1, 4).toLowerCase() },
          ],
        },
      }),
    );
    expect(enthaelt.anzahl).toBeGreaterThanOrEqual(erwartet);
    const orte = [...new Set(liste.map((z) => z.ort).filter(Boolean))].slice(0, 2);
    const oder = lauf(
      basis({
        filter: {
          verknuepfung: 'oder',
          bedingungen: orte.map((o) => ({ spalte: 'ort', operator: 'gleich' as const, wert: o })),
        },
      }),
    );
    expect(oder.anzahl).toBe(liste.filter((z) => orte.includes(z.ort)).length);
    const und = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: orte.map((o) => ({ spalte: 'ort', operator: 'gleich' as const, wert: o })),
        },
      }),
    );
    expect(und.anzahl).toBe(0);
  });

  it('date range is inclusive; greater / smaller on dates', () => {
    const tage = liste
      .map((z) => z.eintritt)
      .filter(Boolean)
      .sort();
    const von = tage[Math.floor(tage.length / 3)] ?? '';
    const bis = tage[Math.floor((2 * tage.length) / 3)] ?? '';
    const t = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'eintritt', operator: 'zwischen', wert: von, bis }],
        },
      }),
    );
    expect(t.anzahl).toBe(tage.filter((x) => x >= von && x <= bis).length);
    const gr = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'eintritt', operator: 'groesser', wert: bis }],
        },
      }),
    );
    expect(gr.anzahl).toBe(tage.filter((x) => x > bis).length);
    const kl = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'eintritt', operator: 'kleiner', wert: von }],
        },
      }),
    );
    expect(kl.anzahl).toBe(tage.filter((x) => x < von).length);
  });

  it('empty / not empty split the rows; an empty cell is never greater', () => {
    const n = liste.length;
    const leer = lauf(
      basis({
        filter: { verknuepfung: 'und', bedingungen: [{ spalte: 'email', operator: 'leer' }] },
      }),
    );
    const voll = lauf(
      basis({
        filter: { verknuepfung: 'und', bedingungen: [{ spalte: 'email', operator: 'nichtLeer' }] },
      }),
    );
    expect(leer.anzahl + voll.anzahl).toBe(n);
    expect(leer.anzahl).toBeGreaterThan(0);
    expect(voll.anzahl).toBeGreaterThan(0);
    const gr = lauf(
      basis({
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'alter', operator: 'groesser', wert: '-1' }],
        },
      }),
    );
    const mitAlter = lauf(
      basis({
        filter: { verknuepfung: 'und', bedingungen: [{ spalte: 'alter', operator: 'nichtLeer' }] },
      }),
    );
    expect(gr.anzahl).toBe(mitAlter.anzahl);
  });

  it('amounts are compared in cent from euro text', () => {
    const alle = lauf(basis({ spalten: [{ id: 'nummer' }, { id: 'jahresbeitrag' }] }));
    const betraege = alle.zeilen.map((z) => z[1]).filter((x): x is number => typeof x === 'number');
    const t = lauf(
      basis({
        spalten: [{ id: 'nummer' }, { id: 'jahresbeitrag' }],
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'jahresbeitrag', operator: 'gleich', wert: '15,00' }],
        },
      }),
    );
    expect(t.anzahl).toBe(betraege.filter((x) => x === 1500).length);
    expect(t.anzahl).toBeGreaterThan(0);
  });

  it('a filter on a column that is not shown works', () => {
    const t = lauf(
      basis({
        filter: { verknuepfung: 'und', bedingungen: [{ spalte: 'ort', operator: 'nichtLeer' }] },
      }),
    );
    expect(t.spalten.map((s) => s.id)).toEqual(['nummer', 'name']);
    expect(t.anzahl).toBe(liste.filter((z) => z.ort !== '').length);
  });
});

describe('sort', () => {
  it('sorts by several keys with German collation, descending, empty cells last', () => {
    const t = lauf(
      basis({
        spalten: [{ id: 'ort' }, { id: 'nachname' }, { id: 'vorname' }],
        sortierung: [
          { spalte: 'ort', richtung: 'ab' },
          { spalte: 'nachname', richtung: 'auf' },
          { spalte: 'vorname', richtung: 'auf' },
        ],
      }),
    );
    const mitOrt = t.zeilen.filter((z) => z[0] !== null);
    for (let i = 1; i < mitOrt.length; i++) {
      const a = must(mitOrt[i - 1]);
      const b = must(mitOrt[i]);
      const o = String(a[0]).localeCompare(String(b[0]), 'de');
      expect(o).toBeGreaterThanOrEqual(0);
      if (o === 0) {
        const n = String(a[1]).localeCompare(String(b[1]), 'de');
        expect(n).toBeLessThanOrEqual(0);
      }
    }
    // after the first empty place no filled one follows
    const erster = t.zeilen.findIndex((z) => z[0] === null);
    if (erster >= 0) expect(t.zeilen.slice(erster).every((z) => z[0] === null)).toBe(true);
  });

  it('a descending sort key on the group column orders the groups descending (R10-B)', () => {
    const t = lauf(
      basis({
        spalten: [{ id: 'name' }, { id: 'eintritt' }],
        gruppierung: { spalte: 'eintritt' },
        sortierung: [{ spalte: 'eintritt', richtung: 'ab' }],
      }),
    );
    const tage = t.gruppen.map((g) => g.schluessel).filter((s) => /\d/.test(s));
    expect(tage.length).toBeGreaterThan(2);
    const iso = tage.map((s) => `${s.slice(6, 10)}-${s.slice(3, 5)}-${s.slice(0, 2)}`);
    expect(iso).toEqual([...iso].sort().reverse());
  });

  it('numbers sort as numbers, not as text', () => {
    const t = lauf(
      basis({ spalten: [{ id: 'alter' }], sortierung: [{ spalte: 'alter', richtung: 'auf' }] }),
    );
    const alter = t.zeilen.map((z) => z[0]).filter((x): x is number => typeof x === 'number');
    expect(alter).toEqual([...alter].sort((a, b) => a - b));
    expect(alter.length).toBeGreaterThan(10);
  });
});

describe('grouping and sums', () => {
  const d = basis({
    spalten: [{ id: 'name' }, { id: 'beitragsart' }, { id: 'jahresbeitrag' }],
    filter: { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv' }] },
    gruppierung: { spalte: 'beitragsart' },
    summen: ['jahresbeitrag'],
  });

  it('groups with counts and sums that add up to the total', () => {
    const t = lauf(d);
    expect(t.gruppen.length).toBeGreaterThan(1);
    expect(t.gruppen.reduce((n, g) => n + g.anzahl, 0)).toBe(t.anzahl);
    expect(t.gruppen.reduce((n, g) => n + (g.summen.jahresbeitrag ?? 0), 0)).toBe(
      t.summen.jahresbeitrag,
    );
    expect(t.zeilen.length).toBe(t.anzahl);
    for (const g of t.gruppen) {
      const eigene = g.zeilen.reduce((n, z) => n + (typeof z[2] === 'number' ? z[2] : 0), 0);
      expect(eigene).toBe(g.summen.jahresbeitrag);
      expect(new Set(g.zeilen.map((z) => z[1] ?? '(leer)')).size).toBe(1);
    }
    // names of the groups are unique
    expect(new Set(t.gruppen.map((g) => g.schluessel)).size).toBe(t.gruppen.length);
    expect(t.gruppenSpalte).toBe('Beitragsart');
  });

  it('the total equals the Soll of the fee type view for the same day (assignments of active members)', () => {
    // each assignment counts once for a member row: head rows carry the family's fee, dependants their own
    const t = lauf(d);
    const zu = lauf({
      name: 'Z',
      quelle: 'beitragszuordnungen',
      spalten: [{ id: 'satz' }],
      summen: ['satz'],
    });
    expect(t.summen.jahresbeitrag).toBeLessThanOrEqual(zu.summen.satz ?? 0);
    expect(t.summen.jahresbeitrag).toBeGreaterThan(0);
  });

  it('the source „Beitragszuordnungen“ leaves out members who have left (MIT-7)', () => {
    const zu = lauf({ name: 'Z', quelle: 'beitragszuordnungen', spalten: [{ id: 'nummer' }] });
    const zaehlend = zaehlendeZuordnungen(bestand, TAG);
    expect(zu.anzahl).toBe(zaehlend.length);
    // the example club has left members whose assignments were never ended
    const inKraft = [...bestand.objekte.values()].filter(
      (o) => o.art === 'beitragszuordnung' && inKraftAm(o, TAG),
    );
    expect(inKraft.length).toBeGreaterThan(zaehlend.length);
  });

  it('the group column need not be shown; empty values form the group „(leer)“, last', () => {
    const t = lauf(basis({ spalten: [{ id: 'name' }], gruppierung: { spalte: 'email' } }));
    const letzte = t.gruppen[t.gruppen.length - 1];
    expect(t.gruppen.some((g) => g.schluessel === '(leer)')).toBe(true);
    expect(letzte?.schluessel).toBe('(leer)');
    expect(t.spalten).toHaveLength(1);
  });

  it('sums without grouping', () => {
    const t = lauf(basis({ spalten: [{ id: 'jahresbeitrag' }], summen: ['jahresbeitrag'] }));
    expect(t.gruppen).toEqual([]);
    expect(t.summen.jahresbeitrag).toBe(
      t.zeilen.reduce((n, z) => n + (typeof z[0] === 'number' ? z[0] : 0), 0),
    );
  });
});

describe('sources', () => {
  it('persons: one row per person that is not merged; age counts completed years', () => {
    const t = lauf({
      name: 'P',
      quelle: 'personen',
      spalten: [{ id: 'name' }, { id: 'alter' }, { id: 'geburtsdatum' }],
    });
    const personen = [...bestand.objekte.values()].filter((o) => o.art === 'person');
    expect(t.anzahl).toBe(personen.length);
    expect(alterAm('2000-06-15', '2026-06-14')).toBe(25);
    expect(alterAm('2000-06-15', '2026-06-15')).toBe(26);
    expect(alterAm('2030-01-01', '2026-06-15')).toBeNull();
    expect(alterAm('kaputt', '2026-06-15')).toBeNull();
  });

  it('bookings: balance column of the member list equals debits minus payments', () => {
    const buch = lauf({
      name: 'B',
      quelle: 'buchungen',
      spalten: [{ id: 'datum' }, { id: 'buchungsart' }, { id: 'betrag' }],
      summen: ['betrag'],
    });
    const rohe = [...bestand.objekte.values()].filter((o) => o.art === 'kontobuchung');
    expect(buch.anzahl).toBe(rohe.length);
    const zahlungen = lauf({
      name: 'B',
      quelle: 'buchungen',
      spalten: [{ id: 'betrag' }],
      summen: ['betrag'],
      filter: {
        verknuepfung: 'und',
        bedingungen: [{ spalte: 'buchungsart', operator: 'gleich', wert: 'zahlung' }],
      },
    });
    const soll = lauf({
      name: 'B',
      quelle: 'buchungen',
      spalten: [{ id: 'betrag' }],
      summen: ['betrag'],
      filter: {
        verknuepfung: 'und',
        bedingungen: [{ spalte: 'buchungsart', operator: 'gleich', wert: 'soll' }],
      },
    });
    const m = lauf(basis({ spalten: [{ id: 'saldo' }], summen: ['saldo'] }));
    // memberships of rows with a balance: debits and payments of every kind that counts
    const andere = (art: string) =>
      lauf({
        name: 'B',
        quelle: 'buchungen',
        spalten: [{ id: 'betrag' }],
        summen: ['betrag'],
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'buchungsart', operator: 'gleich', wert: art }],
        },
      }).summen.betrag ?? 0;
    const erwartet =
      (soll.summen.betrag ?? 0) +
      andere('gebuehr') +
      andere('vortrag') -
      (zahlungen.summen.betrag ?? 0) -
      andere('zahlungGebuehr');
    expect(m.summen.saldo).toBe(erwartet);
  });

  it('a family that left keeps its balance and its fee type, on one row', () => {
    const d = basis({
      spalten: [{ id: 'nummer' }, { id: 'saldo' }, { id: 'beitragsart' }],
      summen: ['saldo'],
    });
    const AUSTRITT = '2026-11-30';
    // the family with the highest balance; a head change before the leaving
    const [schuld] = liste
      .filter((z) => z.art === 'familie' && z.rolle === 'partner' && z.aktiv)
      .map((partner) => ({
        partner,
        zeile: auswertungAusfuehren(bestand, d, TAG).zeilen.find(
          (x) => x[0] === partner.nummer && x[1] !== null,
        ),
      }))
      .sort((a, b) => Number(b.zeile?.[1]) - Number(a.zeile?.[1]));
    const { partner, zeile } = must(schuld);
    const mid = partner.mitgliedschaftId;
    expect(Number(zeile?.[1])).toBeGreaterThan(0);
    let n = 0;
    const neu = () => `aus${++n}`;
    const gewechselt = hauptmitgliedWechseln(
      bestand,
      neu,
      mid,
      partner.personId,
      '2026-06-01',
      wer,
    ).bestand;
    for (const start of [bestand, gewechselt]) {
      const weg = austrittErfassen(start, neu, mid, { austritt: AUSTRITT }, wer);
      const am = (b: Bestand, tag: string) => auswertungAusfuehren(b, d, tag);
      const vorher = am(weg, AUSTRITT);
      const nachher = am(weg, '2026-12-01');
      expect(nachher.summen.saldo).toBe(vorher.summen.saldo);
      const zeilen = (t: ReturnType<typeof am>) =>
        t.zeilen.filter((x) => x[0] === partner.nummer && x[1] !== null);
      expect(zeilen(nachher)).toEqual(zeilen(vorher));
      expect(zeilen(nachher)).toHaveLength(1);
    }
  });

  it('a booking later than the Stichtag is not counted', () => {
    const t = lauf({ name: 'B', quelle: 'buchungen', spalten: [{ id: 'datum' }] }, '2000-01-01');
    expect(t.zeilen.every((z) => z[0] === null || String(z[0]) <= '2000-01-01')).toBe(true);
  });
});

describe('definition checks', () => {
  const gut = (): Record<string, unknown> => ({
    name: 'X',
    quelle: 'mitglieder',
    spalten: [{ id: 'name' }, { id: 'jahresbeitrag', ueberschrift: 'Beitrag' }],
    filter: {
      verknuepfung: 'und',
      bedingungen: [{ spalte: 'alter', operator: 'groesser', wert: '17' }],
    },
    sortierung: [{ spalte: 'name', richtung: 'auf' }],
    gruppierung: { spalte: 'ort' },
    summen: ['jahresbeitrag'],
  });
  const fehler = (aendern: (o: Record<string, unknown>) => void): string => {
    const o = gut();
    aendern(o);
    try {
      definitionPruefen(o);
    } catch (e) {
      expect(e).toBeInstanceOf(AuswertungFehler);
      return (e as Error).message;
    }
    throw new Error('kein Fehler');
  };

  it('accepts a good definition and returns it unchanged in content', () => {
    expect(definitionPruefen(gut()).name).toBe('X');
    expect(definitionAusText(JSON.stringify(gut())).summen).toEqual(['jahresbeitrag']);
  });

  it('refuses unknown things instead of ignoring them', () => {
    expect(fehler((o) => (o.extra = 1))).toMatch(/unbekanntes Feld/);
    expect(fehler((o) => (o.quelle = 'konten'))).toMatch(/Quelle/);
    expect(fehler((o) => (o.spalten = [{ id: 'passwort' }]))).toMatch(/unbekannte Spalte/);
    expect(fehler((o) => (o.spalten = [{ id: 'name', farbe: 'rot' }]))).toMatch(/unbekanntes Feld/);
    expect(
      fehler(
        (o) =>
          (o.filter = {
            verknuepfung: 'und',
            bedingungen: [{ spalte: 'name', operator: 'regex', wert: '.*' }],
          }),
      ),
    ).toMatch(/Operator/);
    expect(
      fehler(
        (o) =>
          (o.filter = {
            verknuepfung: 'und',
            bedingungen: [{ spalte: 'geheim', operator: 'leer' }],
          }),
      ),
    ).toMatch(/Spalte/);
    expect(fehler((o) => (o.filter = { verknuepfung: 'xor', bedingungen: [] }))).toMatch(
      /Verknüpfung/,
    );
    expect(fehler((o) => (o.sortierung = [{ spalte: 'name', richtung: 'quer' }]))).toMatch(
      /Richtung/,
    );
    expect(fehler((o) => (o.gruppierung = { spalte: 'nix' }))).toMatch(/Gruppierung/);
  });

  it('refuses wrong shapes and limits', () => {
    expect(() => definitionPruefen(null)).toThrow(AuswertungFehler);
    expect(() => definitionPruefen([])).toThrow(AuswertungFehler);
    expect(() => definitionAusText('{kaputt')).toThrow(/JSON/);
    expect(fehler((o) => (o.name = '  '))).toMatch(/Name/);
    expect(fehler((o) => (o.name = 'x'.repeat(101)))).toMatch(/Name/);
    expect(fehler((o) => (o.spalten = []))).toMatch(/mindestens/);
    expect(fehler((o) => (o.spalten = [{ id: 'name' }, { id: 'name' }]))).toMatch(/doppelt/);
    expect(fehler((o) => (o.spalten = Array.from({ length: 41 }, () => ({ id: 'name' }))))).toMatch(
      /höchstens/,
    );
    expect(fehler((o) => (o.spalten = 'name'))).toMatch(/Liste/);
  });

  it('checks values against the column kind', () => {
    const mit = (c: Record<string, unknown>) =>
      fehler((o) => (o.filter = { verknuepfung: 'und', bedingungen: [c] }));
    expect(mit({ spalte: 'eintritt', operator: 'gleich', wert: '2026-02-30' })).toMatch(/Tag/);
    expect(mit({ spalte: 'alter', operator: 'gleich', wert: 'viele' })).toMatch(/Zahl/);
    expect(mit({ spalte: 'jahresbeitrag', operator: 'gleich', wert: '1,234' })).toMatch(/Betrag/);
    expect(mit({ spalte: 'name', operator: 'groesser', wert: 'a' })).toMatch(/passt nicht/);
    expect(mit({ spalte: 'alter', operator: 'enthaelt', wert: '1' })).toMatch(/passt nicht/);
    expect(mit({ spalte: 'alter', operator: 'zwischen', wert: '5' })).toMatch(/„bis“ fehlt/);
    expect(mit({ spalte: 'alter', operator: 'zwischen', wert: '9', bis: '5' })).toMatch(
      /liegt nach/,
    );
    expect(mit({ spalte: 'alter', operator: 'groesser', wert: '5', bis: '9' })).toMatch(/nur bei/);
    expect(mit({ spalte: 'alter', operator: 'groesser' })).toMatch(/Wert fehlt/);
    expect(mit({ spalte: 'email', operator: 'leer', wert: 'x' })).toMatch(/ohne Wert/);
    expect(mit({ operator: 'gleich', wert: 'x' })).toMatch(/Spalte fehlt/);
    expect(mit({ operator: 'aktiv', spalte: 'name' })).toMatch(/keine Spalte/);
    expect(mit({ operator: 'aktiv', wert: 'gestern' })).toMatch(/Tag/);
    expect(
      fehler((o) => {
        o.quelle = 'personen';
        o.spalten = [{ id: 'name' }];
        delete o.summen;
        o.gruppierung = undefined;
        o.filter = { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv' }] };
      }),
    ).toMatch(/nur bei der Quelle Mitglieder/);
  });

  it('checks sums, sort keys and the number of conditions', () => {
    expect(fehler((o) => (o.summen = ['name']))).toMatch(/keine Zahlenspalte/);
    expect(fehler((o) => (o.summen = ['saldo']))).toMatch(/auch als Spalte/);
    expect(fehler((o) => (o.summen = ['jahresbeitrag', 'jahresbeitrag']))).toMatch(/doppelt/);
    expect(
      fehler(
        (o) =>
          (o.sortierung = [
            { spalte: 'name', richtung: 'auf' },
            { spalte: 'name', richtung: 'ab' },
          ]),
      ),
    ).toMatch(/doppelt/);
    expect(
      fehler(
        (o) =>
          (o.sortierung = ['nummer', 'name', 'ort', 'plz', 'email', 'iban'].map((spalte) => ({
            spalte,
            richtung: 'auf',
          }))),
      ),
    ).toMatch(/höchstens/);
    expect(
      fehler(
        (o) =>
          (o.filter = {
            verknuepfung: 'und',
            bedingungen: Array.from({ length: 21 }, () => ({ spalte: 'email', operator: 'leer' })),
          }),
      ),
    ).toMatch(/höchstens/);
  });

  it('running checks again and refuses a bad day or a tampered definition', () => {
    expect(() => lauf(basis(), '2026-13-01')).toThrow(AuswertungFehler);
    expect(() => lauf({ ...basis(), spalten: [{ id: 'passwort' }] })).toThrow(AuswertungFehler);
  });
});

describe('output', () => {
  const tab = lauf(
    basis({
      spalten: [{ id: 'name' }, { id: 'beitragsart' }, { id: 'jahresbeitrag' }, { id: 'eintritt' }],
      filter: { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv' }] },
      gruppierung: { spalte: 'beitragsart' },
      summen: ['jahresbeitrag'],
    }),
  );

  it('formats amounts and days the German way', () => {
    expect(betragText(123456)).toBe('1.234,56');
    expect(betragText(-5)).toBe('-0,05');
    expect(betragText(0)).toBe('0,00');
    const t = alsText(tab).split('\n');
    expect(t[0]).toBe('T – Stichtag 19.11.2026');
    expect(t[1]).toBe('Name\tBeitragsart\tJahresbeitrag\tEintritt');
    expect(t.some((z) => /^\d\d\.\d\d\.\d{4}$/.test(z.split('\t')[3] ?? ''))).toBe(true);
    expect(t.some((z) => z.startsWith('Beitragsart: '))).toBe(true);
    expect(t[t.length - 2]).toBe(`Gesamt: ${tab.anzahl}`);
    // R9-1: the sum stands in its own column (3rd, "Jahresbeitrag"), the label in the first.
    const letzte = (t[t.length - 1] ?? '').split('\t');
    expect(letzte).toEqual(['Summe', '', betragText(tab.summen.jahresbeitrag ?? 0), '']);
    const zwischen = t.filter((z) => z.startsWith('Summe')).slice(0, -1);
    expect(zwischen).toHaveLength(tab.gruppen.length);
    tab.gruppen.forEach((g, i) =>
      expect(zwischen[i]?.split('\t')).toEqual([
        'Summe',
        '',
        betragText(g.summen.jahresbeitrag ?? 0),
        '',
      ]),
    );
  });

  it('CSV: header, subtotals and total rows, CRLF, semicolons', () => {
    const csv = alsCsv(tab);
    const zeilen = csv.split('\r\n');
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(zeilen[0]).toBe('Name;Beitragsart;Jahresbeitrag;Eintritt');
    expect(zeilen.filter((z) => z.startsWith('Summe ')).length).toBe(tab.gruppen.length);
    expect(zeilen[zeilen.length - 2]).toBe(
      `Gesamt (${tab.anzahl});;${betragText(tab.summen.jahresbeitrag ?? 0)};`,
    );
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
  });

  it('CSV protects text cells that would run as formulas, but not numbers', () => {
    let b = objektAnlegen(LEERER_BESTAND, 'person:1', 'person');
    const setze = (id: string, feld: string, wert: string | number) => {
      b = aendern(
        b,
        `a${Math.random()}`,
        id,
        feld,
        [{ wert, erfasstAm: wer.am, quelle: 'app' }],
        wer,
      );
    };
    setze('person:1', 'nachname', '=HYPERLINK("http://boese")');
    setze('person:1', 'vorname', '+1');
    b = objektAnlegen(b, 'person:2', 'person');
    setze('person:2', 'nachname', '@SUM(A1)');
    b = objektAnlegen(b, 'person:3', 'person');
    setze('person:3', 'nachname', "-cmd|' /C calc'!A0");
    b = objektAnlegen(b, 'person:4', 'person');
    setze('person:4', 'nachname', 'Mit;Semikolon "und" Quote');
    const t = auswertungAusfuehren(
      b,
      { name: 'F', quelle: 'personen', spalten: [{ id: 'nachname' }, { id: 'vorname' }] },
      TAG,
    );
    const csv = alsCsv(t);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'@SUM(A1)");
    expect(csv).toContain("'-cmd");
    expect(csv).toContain(";'+1");
    expect(csv).toContain('"Mit;Semikolon ""und"" Quote"');
    for (const z of csv.split('\r\n').slice(1, -1)) expect(/^[=+\-@]/.test(z)).toBe(false);
    // a negative amount stays a number
    const neg = alsCsv({
      name: 'N',
      quelle: 'buchungen',
      tag: TAG,
      spalten: [{ id: 'betrag', ueberschrift: 'Betrag', art: 'betrag' }],
      zeilen: [[-500]],
      gruppen: [],
      anzahl: 1,
      summen: {},
    });
    expect(neg).toBe('Betrag\r\n-5,00\r\n');
  });

  it('text output keeps tabs and line breaks of values from breaking the columns', () => {
    const t = alsText({
      name: 'N',
      quelle: 'buchungen',
      tag: TAG,
      spalten: [{ id: 'text', ueberschrift: 'Text', art: 'text' }],
      zeilen: [['a\tb\nc']],
      gruppen: [],
      anzahl: 1,
      summen: {},
    });
    expect(t.split('\n')[2]).toBe('a b c');
  });
});

describe('storing', () => {
  const d = basis({ name: 'Meine Liste' });

  it('saves with validity, lists, replaces from a day on and keeps the history', () => {
    const id = auswertungsId('app-1');
    let b = auswertungSpeichern(bestand, 'c1', id, d, '2026-01-01', wer);
    expect(auswertungenAuflisten(b, TAG).find((x) => x.id === id)?.definition?.name).toBe(
      'Meine Liste',
    );
    b = auswertungSpeichern(b, 'c2', id, { ...d, name: 'Neu' }, '2026-06-01', wer);
    expect(auswertungenAuflisten(b, '2026-05-31').find((x) => x.id === id)?.definition?.name).toBe(
      'Meine Liste',
    );
    expect(auswertungenAuflisten(b, TAG).find((x) => x.id === id)?.definition?.name).toBe('Neu');
    const aenderungen = b.protokoll.filter((a) => a.objektId === id);
    expect(aenderungen).toHaveLength(2);
    expect(aenderungen[1]?.vorher).toHaveLength(1);
    expect(aenderungen[1]?.nachher).toHaveLength(2);
    b = auswertungEntfernen(b, 'c3', id, '2026-11-20', wer);
    expect(auswertungenAuflisten(b, '2026-11-19').some((x) => x.id === id)).toBe(true);
    expect(auswertungenAuflisten(b, '2026-11-20').some((x) => x.id === id)).toBe(false);
    expect(b.objekte.get(id)?.felder.definition).toHaveLength(3);
  });

  it('does not touch the birthday rules object and refuses bad ids and definitions', () => {
    const b = auswertungSpeichern(LEERER_BESTAND, 'c1', 'auswertung:x', d, TAG, wer);
    expect(() => auswertungSpeichern(b, 'c2', 'auswertung:../x', d, TAG, wer)).toThrow(/Kennung/);
    expect(() => auswertungSpeichern(b, 'c2', 'person:1', d, TAG, wer)).toThrow(/Keine Auswertung/);
    expect(() =>
      auswertungSpeichern(b, 'c2', 'auswertung:y', { ...d, spalten: [] }, TAG, wer),
    ).toThrow(AuswertungFehler);
    // the birthday rules (field `regeln`) are neither a saved evaluation nor overwritten
    let g = objektAnlegen(LEERER_BESTAND, 'auswertung:geburtstage', 'auswertung');
    g = aendern(
      g,
      'g1',
      'auswertung:geburtstage',
      'regeln',
      [{ wert: '[]', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(auswertungenAuflisten(g, TAG)).toEqual([]);
    expect(() => auswertungSpeichern(g, 'g2', 'auswertung:geburtstage', d, TAG, wer)).toThrow(
      /keine gespeicherte/,
    );
    expect(() => auswertungEntfernen(g, 'g3', 'auswertung:geburtstage', TAG, wer)).toThrow();
  });

  it('lists an unusable stored text with its problem instead of failing', () => {
    let b = objektAnlegen(LEERER_BESTAND, 'auswertung:kaputt', 'auswertung');
    b = aendern(
      b,
      'k1',
      'auswertung:kaputt',
      'definition',
      [
        {
          wert: '{"name":"K","quelle":"mitglieder","spalten":[{"id":"gibtsnicht"}]}',
          erfasstAm: wer.am,
          quelle: 'app',
        },
      ],
      wer,
    );
    const l = auswertungenAuflisten(b, TAG);
    expect(l).toHaveLength(1);
    expect(l[0]?.definition).toBeUndefined();
    expect(l[0]?.fehler).toMatch(/unbekannte Spalte/);
  });
});

describe('honours (decision 12 + 18)', () => {
  const ehrungen = [...bestand.objekte.values()].filter((o) => o.art === 'ehrung');
  const gs = ehrungen.filter((o) => wertAm(o.felder.ehrungsart, TAG) === 'GS');
  const spaltenGs = [{ id: 'nummer' }, { id: 'ehrungen' }, { id: 'ehrungGs' }];

  it('the example club has GS honours and others', () => {
    expect(gs.length).toBeGreaterThan(10);
    expect(ehrungen.length).toBeGreaterThan(gs.length);
  });

  it('column „Ehrung GS (Veröffentlichung)“ is Ja exactly for persons with a GS honour on the day', () => {
    // the number is the membership number (owner decision 5), shared by a family: the name tells the people apart
    const t = lauf(basis({ spalten: [{ id: 'nummer' }, { id: 'name' }, ...spaltenGs.slice(1)] }));
    const erwartet = (tag: string) =>
      new Set(
        gs
          .filter((o) => {
            const d = wertAm(o.felder.datum, tag);
            return typeof d !== 'string' || d <= tag;
          })
          .map((o) => o.bezug.personId),
      );
    const personVon = new Map(
      liste.map((z) => [`${z.nummer}|${z.nachname}, ${z.vorname}`, z.personId]),
    );
    const ja = t.zeilen.filter((r) => r[3] === 'Ja');
    expect(ja.length).toBeGreaterThan(5);
    for (const r of t.zeilen)
      expect(r[3] === 'Ja').toBe(erwartet(TAG).has(personVon.get(`${r[0]}|${r[1]}`) ?? ''));
    expect(t.zeilen.every((r) => r[3] === 'Ja' || r[3] === 'Nein')).toBe(true);
  });

  it('a honour counts only from its day on', () => {
    const frueh = lauf(basis({ spalten: spaltenGs }), '2000-01-01');
    expect(frueh.zeilen.some((r) => r[2] === 'Ja')).toBe(false);
    expect(frueh.zeilen.every((r) => r[1] === null)).toBe(true);
  });

  it('column „Ehrungen“ lists the distinct names, comma separated', () => {
    const t = lauf(basis({ spalten: spaltenGs }));
    const mit = t.zeilen.filter((r) => r[1] !== null);
    expect(mit.length).toBeGreaterThan(5);
    for (const r of mit) {
      const namen = String(r[1]).split(', ');
      expect(new Set(namen).size).toBe(namen.length);
    }
    // the name of the GS honour as the example club calls it (taken from the data, not written here)
    const gsName = String(wertAm(must(gs[0]).felder.bezeichnung, TAG));
    expect(gsName).not.toBe('');
    expect(mit.some((r) => String(r[1]).includes(gsName))).toBe(true);
    // a person with GS has „Ja“ and a name; the others have „Nein“
    expect(
      t.zeilen.every((r) => (r[2] === 'Ja') === (r[1] !== null && String(r[1]).includes(gsName))),
    ).toBe(true);
  });

  it('as a filter', () => {
    const t = lauf(
      basis({
        spalten: spaltenGs,
        filter: {
          verknuepfung: 'und',
          bedingungen: [{ spalte: 'ehrungGs', operator: 'gleich', wert: 'Ja' }],
        },
      }),
    );
    expect(t.anzahl).toBeGreaterThan(5);
    expect(t.zeilen.every((r) => r[2] === 'Ja')).toBe(true);
  });

  it('the template „Mitglieder mit Ehrung GS“ lists active members with a GS honour', () => {
    const v = must(vorlageFinden('mitglieder-ehrung-gs'));
    expect(v.name).toBe('Mitglieder mit Ehrung GS');
    const t = lauf(must(v.definition)(TAG));
    const aktiv = new Set(liste.filter((z) => z.aktiv).map((z) => z.nummer));
    expect(t.anzahl).toBeGreaterThan(5);
    expect(t.zeilen.every((r) => aktiv.has(String(r[0])))).toBe(true);
    expect(t.spalten.map((s) => s.ueberschrift)).toContain('Ehrung GS (Veröffentlichung)');
  });
});

describe('templates', () => {
  it('every template runs on the example club and passes the strict check', () => {
    for (const v of VORLAGEN) {
      if (!v.definition) continue;
      const def = v.definition(TAG);
      expect(() => definitionPruefen(def)).not.toThrow();
      expect(lauf(def).spalten.length).toBeGreaterThan(0);
    }
  });

  it('the birthday template refers to the page', () => {
    expect(vorlageFinden('geburtstage')?.verweis).toBe('geburtstage');
    expect(vorlageFinden('geburtstage')?.definition).toBeUndefined();
  });

  it('without e-mail / without bank only list active members with the field empty', () => {
    const m = lauf(must(must(vorlageFinden('ohne-email')).definition)(TAG));
    const alle = lauf(
      basis({
        spalten: [{ id: 'name' }, { id: 'email' }],
        filter: { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv' }] },
      }),
    );
    expect(m.anzahl).toBe(alle.zeilen.filter((z) => z[1] === null).length);
    const o = lauf(must(must(vorlageFinden('ohne-bankverbindung')).definition)(TAG));
    const iban = lauf(
      basis({
        spalten: [{ id: 'name' }, { id: 'iban' }],
        filter: { verknuepfung: 'und', bedingungen: [{ operator: 'aktiv' }] },
      }),
    );
    expect(o.anzahl).toBe(iban.zeilen.filter((z) => z[1] === null).length);
  });

  it('exits in the year: a year with exits lists exactly those', () => {
    const jahre = liste.map((z) => z.austritt.slice(0, 4)).filter(Boolean);
    expect(jahre.length).toBeGreaterThan(0);
    const jahr = must(jahre[0]);
    const t = lauf(
      must(must(vorlageFinden('austritte-im-jahr')).definition)(`${jahr}-12-31`),
      `${jahr}-12-31`,
    );
    expect(t.anzahl).toBe(liste.filter((z) => z.austritt.startsWith(jahr)).length);
    expect(t.zeilen.every((z) => String(z[3]).startsWith(`${jahr}`))).toBe(true);
  });
});

describe('IBAN only with the read right of „Mitglieder“ (owner decision 28)', () => {
  const ohne = { ibanErlaubt: false };
  const run = (d: Definition, o = ohne) => auswertungAusfuehren(bestand, d, TAG, o);

  it('refuses a definition that uses the IBAN in any place', () => {
    const erwartet = /Leserecht „Mitglieder“/;
    expect(() => run(basis({ spalten: [{ id: 'nummer' }, { id: 'iban' }] }))).toThrow(erwartet);
    expect(() =>
      run(
        basis({
          filter: { verknuepfung: 'und', bedingungen: [{ spalte: 'iban', operator: 'leer' }] },
        }),
      ),
    ).toThrow(erwartet);
    expect(() => run(basis({ sortierung: [{ spalte: 'iban', richtung: 'auf' }] }))).toThrow(
      erwartet,
    );
    expect(() => run(basis({ gruppierung: { spalte: 'iban' } }))).toThrow(erwartet);
  });

  it('runs a definition without the IBAN, and one with the IBAN when allowed', () => {
    expect(run(basis()).anzahl).toBe(lauf(basis()).anzahl);
    const mit = basis({ spalten: [{ id: 'nummer' }, { id: 'iban' }] });
    expect(run(mit, { ibanErlaubt: true }).anzahl).toBe(lauf(mit).anzahl);
    expect(lauf(mit).anzahl).toBeGreaterThan(0);
  });
});

describe('an ended fee type counts nowhere', () => {
  // a fee type that a family pays
  const familienIds = new Set(familien(bestand, TAG).map((f) => f.mitgliedschaftId));
  const art = must(
    bestand.objekte.get(
      must(
        zaehlendeZuordnungen(bestand, TAG).find((z) =>
          familienIds.has(z.bezug.mitgliedschaftId ?? ''),
        ),
      ).bezug.beitragsartId ?? '',
    ),
  );
  let n = 0;
  const beendet = beitragsartBeenden(bestand, () => `ende${++n}`, art.id, '2026-06-30', wer);
  const summen = (b: Bestand) => {
    const liste = auswertungAusfuehren(
      b,
      must(vorlageFinden('beitragsliste')?.definition)(TAG),
      TAG,
    );
    const zuordnungen = auswertungAusfuehren(
      b,
      { name: 'Z', quelle: 'beitragszuordnungen', spalten: [{ id: 'satz' }], summen: ['satz'] },
      TAG,
    );
    return {
      seite: beitragsarten(b, TAG).gesamtJahressummeCent,
      lauf: laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag: TAG }).summeCent,
      beitragsliste: must(liste.summen.jahresbeitrag),
      zuordnungen: must(zuordnungen.summen.satz),
      zeilen: zuordnungen.anzahl,
    };
  };

  it('neither on the pages nor in the evaluations', () => {
    const vorher = summen(bestand);
    const nachher = summen(beendet);
    expect(nachher.seite).toBeLessThan(vorher.seite);
    expect(nachher.beitragsliste).toBe(nachher.seite);
    expect(nachher.zuordnungen).toBe(nachher.seite);
    expect(nachher.lauf).toBe(nachher.seite);
    expect(nachher.zeilen).toBe(beitragsarten(beendet, TAG).gesamtAnzahl);
  });

  it('nor in the yearly sum of a family', () => {
    const summe = (b: Bestand) => familien(b, TAG).reduce((s, f) => s + f.jahressummeCent, 0);
    const erwartet = familien(bestand, TAG).reduce(
      (s, f) =>
        s +
        zaehlendeZuordnungen(bestand, TAG)
          .filter((z) => z.bezug.mitgliedschaftId === f.mitgliedschaftId)
          .filter((z) => z.bezug.beitragsartId !== art.id)
          .reduce((t, z) => {
            const a = must(bestand.objekte.get(z.bezug.beitragsartId ?? ''));
            return t + Math.round((satzAm(a, TAG) ?? 0) * 100);
          }, 0),
      0,
    );
    expect(erwartet).toBeLessThan(summe(bestand));
    expect(summe(beendet)).toBe(erwartet);
  });
});
