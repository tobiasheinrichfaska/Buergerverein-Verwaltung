// One record on a data page (FixedVar format, SQL Server 2005 and later; no row compression):
//   status A (1) · status B (1) · end of the fixed part (2) · fixed columns ·
//   column count (2) · null bitmap (count / 8, if status A says so) ·
//   number of variable columns (2) · their end offsets (2 each; high bit = stored elsewhere) ·
//   variable data.

export const SATZART = {
  primaer: 0,
  weitergeleitet: 1,
  weiterleitung: 2,
  index: 3,
  blob: 4,
  geisterIndex: 5,
  geisterDaten: 6,
  geisterVersion: 7,
} as const;

export interface VariableSpalte {
  readonly daten: Uint8Array;
  /** The value lies elsewhere (row overflow or LOB): the bytes are a pointer. */
  readonly ausgelagert: boolean;
}

export interface Datensatz {
  readonly art: number;
  /** The whole record from its first byte (fixed offsets count from here). */
  readonly roh: Uint8Array;
  readonly spalten: number;
  /** Bit i set = column i+1 is NULL. Empty when the record has no bitmap. */
  readonly nullBits: Uint8Array;
  readonly variabel: readonly VariableSpalte[];
}

export class SatzFehler extends Error {}

/** Reads the record starting at `offset` of the page. */
export function satzLesen(seite: Uint8Array, offset: number): Datensatz {
  const u16 = (at: number) => {
    if (at + 2 > seite.length) throw new SatzFehler('Datensatz über das Seitenende');
    return (seite[at] ?? 0) | ((seite[at + 1] ?? 0) << 8);
  };
  const statusA = seite[offset] ?? 0;
  const art = (statusA >> 1) & 7;
  const mitNull = (statusA & 0x10) !== 0;
  const mitVariabel = (statusA & 0x20) !== 0;
  const festEnde = u16(offset + 2);
  if (festEnde < 4) throw new SatzFehler('Ende der festen Spalten vor dem Satzkopf');
  let at = offset + festEnde;
  const spalten = u16(at);
  at += 2;
  let nullBits: Uint8Array = new Uint8Array(0);
  if (mitNull) {
    const laenge = Math.ceil(spalten / 8);
    nullBits = seite.subarray(at, at + laenge);
    at += laenge;
  }
  const variabel: VariableSpalte[] = [];
  if (mitVariabel) {
    const anzahl = u16(at);
    at += 2;
    let start = at + 2 * anzahl - offset;
    for (let i = 0; i < anzahl; i++) {
      const roh = u16(at + 2 * i);
      const ende = roh & 0x7fff;
      if (ende < start) {
        // an empty trailing column can carry the previous end; anything less is broken
        throw new SatzFehler('Variable Spalte endet vor ihrem Anfang');
      }
      if (offset + ende > seite.length)
        throw new SatzFehler('Variable Spalte reicht über die Seite');
      variabel.push({
        daten: seite.subarray(offset + start, offset + ende),
        ausgelagert: (roh & 0x8000) !== 0,
      });
      start = ende;
    }
    at = offset + start;
  }
  return {
    art,
    roh: seite.subarray(offset, Math.max(at, offset + festEnde)),
    spalten,
    nullBits,
    variabel,
  };
}

/** Is column `nummer` (1-based, physical) NULL in this record? */
export function istNull(satz: Datensatz, nummer: number): boolean {
  if (nummer > satz.spalten) return true;
  const byte = satz.nullBits[(nummer - 1) >> 3];
  if (byte === undefined) return false;
  return (byte & (1 << ((nummer - 1) & 7))) !== 0;
}
