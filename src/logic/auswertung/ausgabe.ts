// Output of an evaluation table: plain text (tab-separated, for pasting) and CSV.
import { csvZahl, csvZelle, csvZeilen } from '../ansichten/csv';
import { betragText, zelleText, type Tabelle, type TabellenSpalte, type Zelle } from './ausfuehren';

const datumDe = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

const summenZelle = (sp: TabellenSpalte, summen: Readonly<Record<string, number>>): string => {
  const s = summen[sp.id];
  if (s === undefined) return '';
  return sp.art === 'betrag' ? betragText(s) : String(s);
};

/** Tab characters and line breaks inside a value would break the columns: they become spaces. */
const einzeilig = (s: string) => s.replace(/[\t\r\n]+/g, ' ');

/**
 * Plain text: a title line, the heading line, then the rows tab-separated; with grouping a line per group
 * and its subtotal; with sums a line `Gesamt`. Sum lines have one cell per column ("Summe" in the first).
 */
export function alsText(t: Tabelle): string {
  // Text cells that could run as a formula get an apostrophe, as in the CSV; numbers are left alone.
  const zeile = (z: readonly Zelle[]) =>
    z
      .map((w, i) => {
        const art = t.spalten[i]?.art ?? 'text';
        const s = zelleText(art, w);
        const sicher = art === 'betrag' || art === 'zahl' || !/^[=+\-@\t\r]/.test(s) ? s : `'${s}`;
        return einzeilig(sicher);
      })
      .join('\t');
  // One cell per column, as in the CSV: the label goes into the first column unless a sum stands there.
  const summen = (s: Readonly<Record<string, number>>) =>
    t.spalten
      .map((sp, i) => {
        const x = summenZelle(sp, s);
        return i === 0 && x === '' ? 'Summe' : x;
      })
      .join('\t');
  const hatSummen = Object.keys(t.summen).length > 0;
  const aus = [
    `${t.name} – Stichtag ${datumDe(t.tag)}`,
    t.spalten.map((s) => einzeilig(s.ueberschrift)).join('\t'),
  ];
  if (t.gruppen.length > 0) {
    for (const g of t.gruppen) {
      aus.push(`${t.gruppenSpalte ?? 'Gruppe'}: ${einzeilig(g.schluessel)} (${g.anzahl})`);
      for (const z of g.zeilen) aus.push(zeile(z));
      if (hatSummen) aus.push(summen(g.summen));
    }
  } else {
    for (const z of t.zeilen) aus.push(zeile(z));
  }
  aus.push(`Gesamt: ${t.anzahl}`);
  if (hatSummen) aus.push(summen(t.summen));
  return aus.join('\n');
}

/**
 * CSV, semicolon-separated, German dates and amounts, header line; the caller adds the BOM when saving.
 * Text cells that could run as a formula get an apostrophe; plain numbers are left alone. With grouping or
 * sums, subtotal and total rows follow (label in the first column, sums in their own columns).
 */
export function alsCsv(t: Tabelle): string {
  const zelle = (sp: TabellenSpalte | undefined, w: Zelle): string => {
    const s = zelleText(sp?.art ?? 'text', w);
    return sp?.art === 'betrag' || sp?.art === 'zahl' ? csvZahl(s) : csvZelle(s);
  };
  const daten = (z: readonly Zelle[]) => z.map((w, i) => zelle(t.spalten[i], w));
  const hatSummen = Object.keys(t.summen).length > 0;
  const summenZeile = (label: string, s: Readonly<Record<string, number>>) =>
    t.spalten.map((sp, i) => {
      const x = summenZelle(sp, s);
      return i === 0 && x === '' ? csvZelle(label) : csvZahl(x);
    });
  const zeilen: string[][] = [t.spalten.map((s) => csvZelle(s.ueberschrift))];
  if (t.gruppen.length > 0) {
    for (const g of t.gruppen) {
      for (const z of g.zeilen) zeilen.push(daten(z));
      zeilen.push(summenZeile(`Summe ${g.schluessel} (${g.anzahl})`, g.summen));
    }
  } else {
    for (const z of t.zeilen) zeilen.push(daten(z));
  }
  if (hatSummen || t.gruppen.length > 0) zeilen.push(summenZeile(`Gesamt (${t.anzahl})`, t.summen));
  return csvZeilen(zeilen);
}
