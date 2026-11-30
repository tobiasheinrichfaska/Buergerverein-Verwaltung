// Values stored outside their record (LOB data, row overflow). In the record stands a pointer:
// - a complex column (var offset with the high bit): a header of 12 bytes, then links of 12 bytes —
//   size or end offset (4) and a row id: page (4), file (2), slot (2);
// - a legacy text pointer (text/ntext/image): 16 bytes, the last 8 a row id.
// The row ids lead to blob records on text pages: status (2), length (2), blob id (8), type (2),
// then by type: DATA (3) the bytes; SMALL_ROOT (0) length (2), 4 unused, the bytes; INTERNAL (2) and
// LARGE_ROOT (5) max links (2), cur links (2), level (2), 4 unused, links of 12 bytes as above.
//
// NOT YET CHECKED against a backup with values stored outside (the public sample has none); every
// step is checked strictly, and whatever does not fit gives `undefined` — the import then names the
// column as unreadable instead of guessing. To be confirmed with the admin PC's sample databases.

import { SEITENTYP, slotOffset, zeigerText, type Seite } from './seiten';

const BLOB = {
  kleineWurzel: 0,
  intern: 2,
  daten: 3,
  grosseWurzel: 5,
} as const;

interface Verweis {
  readonly seite: string;
  readonly slot: number;
}

const MAX_TIEFE = 8;
const MAX_BYTES = 64 * 1024 * 1024;

function verweisLesen(b: Uint8Array, at: number): Verweis | undefined {
  if (at + 8 > b.length) return undefined;
  const dv = new DataView(b.buffer, b.byteOffset + at, 8);
  return {
    seite: zeigerText({ seite: dv.getUint32(0, true), datei: dv.getUint16(4, true) }),
    slot: dv.getUint16(6, true),
  };
}

/** The blob record a row id names, or undefined. */
function blobSatz(v: Verweis, seiten: ReadonlyMap<string, Seite>): Uint8Array | undefined {
  const s = seiten.get(v.seite);
  if (!s || (s.kopf.typ !== SEITENTYP.textMix && s.kopf.typ !== SEITENTYP.textBaum))
    return undefined;
  if (v.slot >= s.kopf.slots) return undefined;
  const offset = slotOffset(s.daten, v.slot);
  if (offset === 0) return undefined;
  const art = ((s.daten[offset] ?? 0) >> 1) & 7;
  if (art !== 4) return undefined; // not a blob fragment
  const laenge = (s.daten[offset + 2] ?? 0) | ((s.daten[offset + 3] ?? 0) << 8);
  if (laenge < 14 || offset + laenge > s.daten.length) return undefined;
  return s.daten.subarray(offset, offset + laenge);
}

/** `anzahl` links of `breite` bytes from `ab`, each with its row id at `+zeile`. */
function linksLesen(
  b: Uint8Array,
  ab: number,
  anzahl: number,
  breite = 12,
  zeile = 4,
): Verweis[] | undefined {
  const links: Verweis[] = [];
  for (let i = 0; i < anzahl; i++) {
    const v = verweisLesen(b, ab + breite * i + zeile);
    if (!v) return undefined;
    links.push(v);
  }
  return links;
}

/** What one value may cost: nodes visited and bytes collected (links may point at the same child many times). */
interface Grenze {
  knoten: number;
  bytes: number;
}
const MAX_KNOTEN = 50_000;

function blobInhalt(
  v: Verweis,
  seiten: ReadonlyMap<string, Seite>,
  tiefe: number,
  grenze: Grenze,
): Uint8Array[] | undefined {
  if (tiefe > MAX_TIEFE || ++grenze.knoten > MAX_KNOTEN) return undefined;
  const satz = blobSatz(v, seiten);
  if (!satz) return undefined;
  const typ = (satz[12] ?? 0) | ((satz[13] ?? 0) << 8);
  switch (typ) {
    case BLOB.daten:
      grenze.bytes += satz.length - 14;
      return grenze.bytes > MAX_BYTES ? undefined : [satz.subarray(14)];
    case BLOB.kleineWurzel: {
      const n = (satz[14] ?? 0) | ((satz[15] ?? 0) << 8);
      if (20 + n > satz.length) return undefined;
      grenze.bytes += n;
      return grenze.bytes > MAX_BYTES ? undefined : [satz.subarray(20, 20 + n)];
    }
    case BLOB.intern:
    case BLOB.grosseWurzel: {
      // INTERNAL (seen in SQL Server 2022): max links (2) at 14, current links (2) at 16, level (2)
      // at 18, then links of 16 bytes from 20 — offset (8) and row id (8)
      const aktuell = (satz[16] ?? 0) | ((satz[17] ?? 0) << 8);
      const links =
        typ === BLOB.intern
          ? linksLesen(satz, 20, aktuell, 16, 8)
          : linksLesen(satz, 24, aktuell, 12, 4);
      if (!links) return undefined;
      const teile: Uint8Array[] = [];
      for (const l of links) {
        const t = blobInhalt(l, seiten, tiefe + 1, grenze);
        if (!t) return undefined;
        for (const x of t) teile.push(x);
      }
      return teile;
    }
    default:
      return undefined;
  }
}

function zusammen(teile: readonly Uint8Array[]): Uint8Array | undefined {
  const n = teile.reduce((s, t) => s + t.length, 0);
  if (n > MAX_BYTES) return undefined;
  const out = new Uint8Array(n);
  let at = 0;
  for (const t of teile) {
    out.set(t, at);
    at += t.length;
  }
  return out;
}

/**
 * Reads a value stored outside its record. `komplex` = a complex column (max types, row overflow);
 * else a legacy text pointer.
 */
export function lobLesen(
  zeiger: Uint8Array,
  komplex: boolean,
  seiten: ReadonlyMap<string, Seite>,
): Uint8Array | undefined {
  if (!komplex) {
    if (zeiger.length !== 16) return undefined;
    const v = verweisLesen(zeiger, 8);
    const teile = v && blobInhalt(v, seiten, 0, { knoten: 0, bytes: 0 });
    return teile && zusammen(teile);
  }
  if (zeiger.length < 24 || (zeiger.length - 12) % 12 !== 0) return undefined;
  const links = linksLesen(zeiger, 12, (zeiger.length - 12) / 12);
  if (!links) return undefined;
  const teile: Uint8Array[] = [];
  const grenze: Grenze = { knoten: 0, bytes: 0 };
  for (const l of links) {
    const t = blobInhalt(l, seiten, 0, grenze);
    if (!t) return undefined;
    for (const x of t) teile.push(x);
  }
  return zusammen(teile);
}
