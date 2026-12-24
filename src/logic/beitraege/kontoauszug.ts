// One entry point for bank statement files: by the file name (and, without a known ending, by the
// content) the text goes to the camt.053 reader or to the CSV reader. Pure; never throws. A returned
// direct debit is only marked here: nothing is matched or booked from it.
import { camtLesen, type CamtZeile } from './camt';
import { kontoauszugLesen, type Auszugsfehler, type Auszugszeile } from './zahlungen';

export type AuszugArt = 'camt' | 'csv';

/** A statement row; camt rows carry the extra fields, CSV rows do not. */
export type AuszugZeile = Auszugszeile & Partial<Omit<CamtZeile, keyof Auszugszeile>>;

export interface Auszug {
  readonly art: AuszugArt;
  readonly zeilen: readonly AuszugZeile[];
  /** Every problem with its line; the statement is only usable when this is empty. */
  readonly fehler: readonly Auszugsfehler[];
}

/** XML when the ending says so; CSV for `.csv`/`.txt`; else by the first character after BOM and blanks. */
function artVon(name: string, text: string): AuszugArt {
  const n = name.trim().toLowerCase();
  if (n.endsWith('.xml')) return 'camt';
  if (n.endsWith('.csv') || n.endsWith('.txt')) return 'csv';
  return text
    .replace(/^\uFEFF/, '')
    .trimStart()
    .startsWith('<')
    ? 'camt'
    : 'csv';
}

/** Reads a statement file given by its name and text. Errors carry the line, as in both readers. */
export function auszugLesen(name: string, text: string): Auszug {
  const art = artVon(name, text);
  try {
    if (art === 'camt') return { art, ...camtLesen(text) };
    const r = kontoauszugLesen(text);
    if (r.zeilen.length === 0 && r.fehler.length === 0 && text.trim() === '')
      return { art, zeilen: [], fehler: [{ zeile: 1, text: 'Die Datei ist leer.' }] };
    return { art, ...r };
  } catch (e) {
    return {
      art,
      zeilen: [],
      fehler: [{ zeile: 1, text: e instanceof Error ? e.message : String(e) }],
    };
  }
}

/**
 * The text of a statement file: strict UTF-8 first (a BOM is dropped), else Windows-1252, which many German
 * banks still use for CSV. Never throws; umlauts are not lost silently either way.
 */
export function auszugText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const mitGrund = (titel: string, z: AuszugZeile): string =>
  z.rueckgrund !== undefined && z.rueckgrund !== '' ? `${titel} – Grund: ${z.rueckgrund}` : titel;

/**
 * Text for a returned direct debit of the club (with the reason when the bank gave one), else `undefined`.
 * Money coming in is never one.
 */
export function ruecklastschriftText(z: AuszugZeile): string | undefined {
  if (z.ruecklastschrift !== true || z.betragCent > 0) return undefined;
  return mitGrund('Rücklastschrift', z);
}

/**
 * Text for money coming in as a reversal or with return information (a payment of the club came back), else
 * `undefined`.
 */
export function rueckgabeText(z: AuszugZeile): string | undefined {
  if ((z.ruecklastschrift !== true && z.storno !== true) || z.betragCent <= 0) return undefined;
  return mitGrund('Rückgabe', z);
}

/** How many rows are returned direct debits. */
export const ruecklaeufer = (a: { readonly zeilen: readonly AuszugZeile[] }): number =>
  a.zeilen.filter((z) => ruecklastschriftText(z) !== undefined).length;
