import { describe, expect, it } from 'vitest';
import { alsText } from '../../../src/logic/auswertung/ausgabe';
import type { Tabelle } from '../../../src/logic/auswertung/ausfuehren';

const TAG = '2026-11-19';

/** A small table by hand: `Betrag` (cent) and `Art` (text). */
const handTabelle = (zusatz: Partial<Tabelle> = {}): Tabelle => ({
  name: 'N',
  quelle: 'buchungen',
  tag: TAG,
  spalten: [
    { id: 'betrag', ueberschrift: 'Betrag', art: 'betrag' },
    { id: 'art', ueberschrift: 'Art', art: 'text' },
  ],
  zeilen: [
    [500, 'Miete'],
    [-200, 'Strom'],
  ],
  gruppen: [],
  anzahl: 2,
  summen: { betrag: 300 },
  ...zusatz,
});

describe('text output keeps sums under their column (R9-1)', () => {
  it('a sum in the first column replaces the label; the column count matches the heading', () => {
    const zeilen = alsText(handTabelle()).split('\n');
    expect(zeilen[1]).toBe('Betrag\tArt');
    expect(zeilen[zeilen.length - 1]).toBe('3,00\t');
    expect(zeilen[zeilen.length - 1]?.split('\t')).toHaveLength(2);
  });
});

describe('text output protects formulas like the CSV', () => {
  it('a text cell starting with = + - @ gets an apostrophe; numbers do not', () => {
    const t = handTabelle({
      spalten: [
        { id: 'art', ueberschrift: 'Art', art: 'text' },
        { id: 'betrag', ueberschrift: 'Betrag', art: 'betrag' },
      ],
      zeilen: [
        ['=1+1', -200],
        ['-cmd', 500],
        ['@SUM(A1)', 0],
        ['Müller', 1],
      ],
      anzahl: 4,
      summen: {},
    });
    const text = alsText(t);
    expect(text).toContain("'=1+1\t-2,00");
    expect(text).toContain("'-cmd\t5,00");
    expect(text).toContain("'@SUM(A1)\t0,00");
    expect(text).toContain('Müller\t0,01');
    expect(text).not.toContain("\t'-2,00");
  });
});
