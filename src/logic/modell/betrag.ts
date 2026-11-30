// Reading amounts and numbers that a person typed or a file carried (R12-1). One strict parser for all
// euro amounts: German forms (`1.000`, `1.000,50`, `12,5`), the dot-decimal form of bank files (`12.50`,
// `1,234.56`), a sign and `€`/`EUR` at either end. Anything that could mean two different amounts
// (`1,000`, `1.00.0`) is refused instead of guessed.
import { EintragFehler } from './eintraege';
import type { Wert } from './typen';

// `\s` also covers the no-break spaces of copied amounts (U+00A0, U+202F)
const LEERZEICHEN = /\s+/g;

/**
 * Amount text → cent, by string parsing only (no floating point). Accepts `1.234,56`, `1234,56`,
 * `1234.56`, `1,234.56`, `1.234`, `1 234,56`, `12`, a leading `+`/`-` or a trailing `-`, and `€`/`EUR`
 * before or after the number. More than two decimals, unclear separators (`1,000`, `1.00.0`), spaces
 * inside digit groups other than thousands, and other characters give `undefined`.
 */
export function betragParsen(s: string): number | undefined {
  let t = s
    .replace(LEERZEICHEN, ' ')
    .trim()
    .replace(/^(?:€|eur)\s*/i, '')
    .replace(/\s*(?:€|eur)$/i, '');
  let minus = false;
  const vorne = /^[+-]/.test(t);
  if (vorne) {
    minus = t[0] === '-';
    t = t.slice(1).trimStart();
  }
  if (t.endsWith('-')) {
    if (vorne) return undefined;
    minus = true;
    t = t.slice(0, -1).trimEnd();
  }
  if (t.includes(' ')) {
    // spaces only as thousands groups: 1 234 or 1 234,56
    if (!/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(t)) return undefined;
    t = t.replace(/ /g, '');
  }
  if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return undefined;
  const punkt = t.lastIndexOf('.');
  const komma = t.lastIndexOf(',');
  let ganz: string;
  let bruch = '';
  if (punkt >= 0 && komma >= 0) {
    const dez = Math.max(punkt, komma);
    const sep = t[dez] === ',' ? '.' : ',';
    const vor = t.slice(0, dez);
    if (vor.split(t[dez] as string).length > 1) return undefined;
    if (!vor.split(sep).every((g, i) => (i === 0 ? /^\d{1,3}$/.test(g) : /^\d{3}$/.test(g))))
      return undefined;
    ganz = vor.split(sep).join('');
    bruch = t.slice(dez + 1);
  } else if (punkt >= 0 || komma >= 0) {
    const zeichen = punkt >= 0 ? '.' : ',';
    const teile = t.split(zeichen);
    if (
      teile.length === 2 &&
      /^\d{1,2}$/.test(teile[1] as string) &&
      /^\d+$/.test(teile[0] as string)
    ) {
      ganz = teile[0] as string;
      bruch = teile[1] as string;
    } else if (zeichen === '.' && /^\d{1,3}(?:\.\d{3})+$/.test(t)) {
      // 1.234 / 1.234.567: thousands in the German way
      ganz = teile.join('');
    } else return undefined;
  } else ganz = t;
  if (!/^\d+$/.test(ganz) || (bruch !== '' && !/^\d{1,2}$/.test(bruch))) return undefined;
  if (ganz.length > 12) return undefined;
  const cent = Number(ganz) * 100 + Number(bruch.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(cent)) return undefined;
  return minus ? -cent : cent;
}

export type Untergrenze = 'keine' | 'nichtNegativ' | 'positiv';

/**
 * A typed amount in cent, or a German message why it cannot be taken. The message names the likely
 * slip (a comma before three digits, too many decimals) so the user can correct it.
 */
export function betragEingabeLesen(
  s: string,
  untergrenze: Untergrenze = 'keine',
): { readonly cent: number } | { readonly fehler: string } {
  const t = s.trim();
  if (t === '') return { fehler: 'Bitte einen Betrag eingeben.' };
  const cent = betragParsen(t);
  if (cent === undefined) {
    if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?-?(?:\s*(?:€|eur))?$/i.test(t))
      return {
        fehler: `„${t}“ ist nicht eindeutig. Tausender bitte mit Punkt, Cent mit Komma schreiben (z. B. 1.000 oder 1.000,50).`,
      };
    if (/[.,]\d{3,}(?:\s*(?:€|eur))?-?$/i.test(t))
      return { fehler: `„${t}“ hat mehr als zwei Nachkommastellen.` };
    return { fehler: `„${t}“ ist kein Betrag (z. B. 12,50 oder 1.000,00).` };
  }
  if (untergrenze !== 'keine' && cent < 0) return { fehler: 'Der Betrag darf nicht negativ sein.' };
  if (untergrenze === 'positiv' && cent === 0)
    return { fehler: 'Der Betrag muss größer als 0 sein.' };
  return { cent };
}

/**
 * A typed yearly rate of a fee type in euro (the unit of `betragJahr`), from 0 on. Throws `EintragFehler`
 * with a German message for an empty, negative or unclear text (`1.000` is 1000 €, never 1 €).
 */
export function jahresbetragLesen(s: string): number {
  const r = betragEingabeLesen(s, 'nichtNegativ');
  if ('fehler' in r) throw new EintragFehler(r.fehler);
  return r.cent / 100;
}

/**
 * A typed plain number (not an amount): `12`, `-3`, `12,5`, or `12.5` as a stored number comes back for
 * editing. A dot before exactly three digits (`1.000`) could be a thousands dot and is refused, as are
 * both separators together; `undefined` for anything else.
 */
export function zahlParsen(s: string): number | undefined {
  const t = s.trim();
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  if (/^[+-]?\d+,\d+$/.test(t)) return Number(t.replace(',', '.'));
  if (/^[+-]?\d+\.\d+$/.test(t) && !/\.\d{3}$/.test(t)) return Number(t);
  return undefined;
}

/**
 * The typed text of a field that holds a number, as the value to store. Fields in cent take whole
 * numbers only, the yearly rate of a fee type is an amount in euro; an empty text stays empty. Throws
 * `EintragFehler` with a German message instead of storing a guess or a text in a number field.
 */
export function zahlfeldLesen(feld: string, s: string): Wert {
  const t = s.trim();
  if (t === '') return s;
  if (feld.endsWith('Cent')) {
    if (/^[+-]?\d{1,15}$/.test(t)) return Number(t);
    throw new EintragFehler(`„${t}“: bitte einen ganzen Betrag in Cent eingeben (z. B. 2400).`);
  }
  if (feld === 'betragJahr') return jahresbetragLesen(t);
  const n = zahlParsen(t);
  if (n === undefined)
    throw new EintragFehler(
      `„${t}“ ist keine eindeutige Zahl. Bitte ohne Tausenderpunkt und mit Komma schreiben (z. B. 1000 oder 12,5).`,
    );
  return n;
}
