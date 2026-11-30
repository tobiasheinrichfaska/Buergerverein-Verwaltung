import { describe, expect, it } from 'vitest';
import {
  ZAHLARTEN,
  ohneZahlartListe,
  ohneZahlartSuchen,
  zahlartNachtragen,
} from '../../../src/logic/ansichten/ohneZahlart';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Bestand, Feld, Objekt } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
const eintrag = (wert: string | null): Feld => [
  { wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' },
];
const mit = (b: Bestand, id: string, felder: Record<string, Feld>): Bestand => {
  const o = b.objekte.get(id) as Objekt;
  return {
    ...b,
    objekte: new Map(b.objekte).set(id, { ...o, felder: { ...o.felder, ...felder } }),
  };
};
const wer = { id: 'aend-1', am: '2026-11-20T10:00:00', von: 'test', geraet: 'g' };

// an active membership with Zahlart s and a mandate: blank its Zahlart for the tests
const ziel = [...bestand.objekte.values()].find(
  (m) =>
    m.art === 'mitgliedschaft' &&
    wertAm(m.felder.zahlart, tag) === 's' &&
    wertAm(m.felder.austritt, tag) === null &&
    wertAm(m.felder.geloescht, tag) === null &&
    [...bestand.objekte.values()].some(
      (x) => x.art === 'mandat' && x.bezug.mitgliedschaftId === m.id,
    ),
) as Objekt;
const leer = mit(bestand, ziel.id, { zahlart: eintrag(null) });
const drin = (b: Bestand) => ohneZahlartListe(b, tag).some((x) => x.mitgliedschaftId === ziel.id);

describe('ohneZahlartListe', () => {
  it('lists an active membership without Zahlart with number, name and mandate flag', () => {
    const z = ohneZahlartListe(leer, tag).find((x) => x.mitgliedschaftId === ziel.id);
    expect(z).toBeDefined();
    expect(z?.mitgliedsnummer).toBe(String(wertAm(ziel.felder.mitgliedsnummer, tag)));
    expect(z?.name).not.toBe('');
    expect(z?.hatMandat).toBe(true);
    expect(drin(bestand)).toBe(false);
  });

  it('leaves out memberships that are not active (left, deleted, not yet entered)', () => {
    expect(drin(mit(leer, ziel.id, { austritt: eintrag('2026-01-01') }))).toBe(false);
    expect(drin(mit(leer, ziel.id, { geloescht: eintrag('2026-01-01') }))).toBe(false);
    expect(drin(mit(leer, ziel.id, { eintritt: eintrag('2027-01-01') }))).toBe(false);
  });

  it('a field with no entry at all counts as missing; b, r, l and s do not', () => {
    expect(drin(mit(bestand, ziel.id, { zahlart: [] }))).toBe(true);
    for (const k of ['b', 'r', 'l', 's']) {
      expect(drin(mit(bestand, ziel.id, { zahlart: eintrag(k) }))).toBe(false);
    }
  });

  it('is sorted by member number (numeric)', () => {
    const nummern = ohneZahlartListe(leer, tag).map((z) => z.mitgliedsnummer);
    const sortiert = [...nummern].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    expect(nummern).toEqual(sortiert);
  });
});

describe('ohneZahlartSuchen', () => {
  it('searches number and name ignoring case; empty search keeps all', () => {
    const liste = ohneZahlartListe(leer, tag);
    expect(ohneZahlartSuchen(liste, '')).toHaveLength(liste.length);
    const z = liste.find((x) => x.mitgliedschaftId === ziel.id);
    if (!z) throw new Error('keine Zeile');
    expect(ohneZahlartSuchen(liste, z.mitgliedsnummer).map((x) => x.mitgliedschaftId)).toContain(
      ziel.id,
    );
    expect(ohneZahlartSuchen(liste, z.name.toUpperCase()).map((x) => x.mitgliedschaftId)).toContain(
      ziel.id,
    );
    expect(ohneZahlartSuchen(liste, 'zzzzqq')).toEqual([]);
  });
});

describe('zahlartNachtragen', () => {
  it('sets the Zahlart from the day on, keeps the history, the row leaves the list', () => {
    const neu = zahlartNachtragen(leer, ziel.id, 's', tag, wer);
    const m = neu.objekte.get(ziel.id) as Objekt;
    expect(wertAm(m.felder.zahlart, tag)).toBe('s');
    expect(m.felder.zahlart?.length).toBeGreaterThan(1); // old (empty) entry kept
    expect(neu.protokoll.at(-1)).toMatchObject({ objektId: ziel.id, feld: 'zahlart' });
    expect(drin(neu)).toBe(false);
  });

  it('works on a field without any entry', () => {
    const neu = zahlartNachtragen(mit(bestand, ziel.id, { zahlart: [] }), ziel.id, 'b', tag, wer);
    expect(wertAm((neu.objekte.get(ziel.id) as Objekt).felder.zahlart, tag)).toBe('b');
  });

  it('refuses an unknown code and an unknown or foreign object', () => {
    expect(() => zahlartNachtragen(leer, ziel.id, 'x', tag, wer)).toThrow();
    expect(() => zahlartNachtragen(leer, ziel.id, '', tag, wer)).toThrow();
    expect(() => zahlartNachtragen(leer, 'gibt-es-nicht', 's', tag, wer)).toThrow();
    const person = [...bestand.objekte.values()].find((o) => o.art === 'person') as Objekt;
    expect(() => zahlartNachtragen(leer, person.id, 's', tag, wer)).toThrow();
  });

  it('offers exactly s, b, r and l', () => {
    expect(ZAHLARTEN.map((z) => z.kennung).sort()).toEqual(['b', 'l', 'r', 's']);
  });
});
