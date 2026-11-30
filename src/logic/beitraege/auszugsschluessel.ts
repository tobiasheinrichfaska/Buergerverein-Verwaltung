// The key of one bank statement row: the same row gets the same key on every device, so a club can book
// it at most once (`zahlung:kontoauszug:<hash>:<n>`, registered as a uniqueness key of the transaction).
// Pure; imports nothing but the hash and the model. See docs/ergebnisse/abgleich-verdrahtung.md § 17.
//
//  - camt.053 row with a bank reference: hash over account IBAN, reference, booking day, amount and the
//    position inside the entry (the reference is stable even if the bank words the purpose differently);
//  - every other row (CSV, camt without reference): hash over day, amount in cent, counterpart IBAN,
//    purpose and name, each in a fixed spelling (NOT the line number: the same row stands elsewhere in
//    another export);
//  - `<n>`: the n-th row of the same hash inside one statement (two identical transfers on one day are two
//    rows); the order of the rows does not matter, identical rows are interchangeable.
// The hash is SHA-256 cut to 128 bits: the key holds no IBAN, no name and no purpose in plain text.
import { sha256Hex } from '../abgleich/sha256';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';

/** What the key reads of a row; the camt extras are optional (CSV rows have none). */
export interface SchluesselZeile {
  readonly datum: Tag;
  readonly betragCent: number;
  readonly verwendungszweck: string;
  readonly name: string;
  readonly iban: string;
  readonly bankReferenz?: string;
  readonly kontoIban?: string;
  readonly teil?: number;
}

export const AUSZUG_PRAEFIX = 'zahlung:kontoauszug:';
const MUSTER = /^zahlung:kontoauszug:[0-9a-f]{32}:[1-9]\d{0,5}$/;

/** Is this text a key as `auszugsschluessel` makes it? */
export const istAuszugsschluessel = (s: string): boolean => MUSTER.test(s);

const text = (s: string): string =>
  s.normalize('NFC').toLocaleLowerCase('de').replace(/\s+/g, ' ').trim();
const iban = (s: string): string => s.replace(/\s+/g, '').toUpperCase();

/** The basis text of one row (hashed); a version letter first, so a later spelling cannot collide. */
function basis(z: SchluesselZeile): string {
  const ref = (z.bankReferenz ?? '').trim();
  if (ref !== '')
    return ['r1', iban(z.kontoIban ?? ''), ref, z.datum, z.betragCent, z.teil ?? 0].join('|');
  return ['i1', z.datum, z.betragCent, iban(z.iban), text(z.verwendungszweck), text(z.name)].join(
    '|',
  );
}

/** The key of every row of one statement, in the order of the rows. */
export function auszugsschluessel(zeilen: readonly SchluesselZeile[]): string[] {
  const gezaehlt = new Map<string, number>();
  return zeilen.map((z) => {
    const hash = sha256Hex(basis(z)).slice(0, 32);
    const n = (gezaehlt.get(hash) ?? 0) + 1;
    gezaehlt.set(hash, n);
    return `${AUSZUG_PRAEFIX}${hash}:${n}`;
  });
}

/** The key without its running number: all rows of one hash (`zahlung:kontoauszug:<hash>`). */
export const auszugsklasse = (schluessel: string): string =>
  schluessel.slice(0, schluessel.lastIndexOf(':'));

/** The running number of a key. */
export const auszugsnummer = (schluessel: string): number =>
  Number(schluessel.slice(schluessel.lastIndexOf(':') + 1));

// ---------------------------------------------------------------------------------------------
// What the stock knows

/** Bookings that carry a statement key, by key; reversals (`stornoVon`) are not bookings of the row. */
export interface AuszugIndex {
  /** Key → its bookings in stock order, with whether each is reversed. */
  readonly nachSchluessel: ReadonlyMap<string, readonly { o: Objekt; storniert: boolean }[]>;
  /** Hash class → the numbers booked and not reversed. */
  readonly aktivJeKlasse: ReadonlyMap<string, readonly number[]>;
}

export function auszugIndex(b: Bestand): AuszugIndex {
  const storniert = new Set<string>();
  for (const o of b.objekte.values())
    if (o.art === 'kontobuchung' && o.bezug.stornoVon !== undefined)
      storniert.add(o.bezug.stornoVon);
  const nachSchluessel = new Map<string, { o: Objekt; storniert: boolean }[]>();
  const aktivJeKlasse = new Map<string, number[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung' || o.bezug.stornoVon !== undefined) continue;
    const k = o.bezug.auszug;
    if (k === undefined || !istAuszugsschluessel(k)) continue;
    const st = storniert.has(o.id);
    nachSchluessel.set(k, [...(nachSchluessel.get(k) ?? []), { o, storniert: st }]);
    if (!st) {
      const kl = auszugsklasse(k);
      aktivJeKlasse.set(kl, [...(aktivJeKlasse.get(kl) ?? []), auszugsnummer(k)]);
    }
  }
  return { nachSchluessel, aktivJeKlasse };
}

const tagText = (zeit: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(zeit);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : zeit;
};

/** „Diese Auszugszeile wurde bereits gebucht von … am …“ (the live booking, else the latest one). */
export function auszugGebuchtText(idx: AuszugIndex, schluessel: string): string {
  const basisKey = schluessel.split('#')[0] ?? schluessel;
  const liste = idx.nachSchluessel.get(basisKey) ?? [];
  const o = (liste.find((x) => !x.storniert) ?? liste[liste.length - 1])?.o;
  if (!o) return 'Diese Auszugszeile wurde bereits gebucht.';
  const e = o.felder.betragCent?.[0] ?? o.felder.datum?.[0];
  const von = e?.erfasstVon ? ` von ${e.erfasstVon}` : '';
  const am = e?.erfasstAm ? ` am ${tagText(e.erfasstAm)}` : '';
  return `Diese Auszugszeile wurde bereits gebucht${von}${am}.`;
}

/** The live (not reversed) booking of a row key, if there is one. */
export const aktiveAuszugBuchung = (idx: AuszugIndex, schluessel: string): Objekt | undefined =>
  idx.nachSchluessel.get(schluessel)?.find((x) => !x.storniert)?.o;

/**
 * The uniqueness key a booking registers: the row key, and after a reversal `<key>#<k>` with k = the number
 * of earlier bookings of the row. The row is free again after a reversal, and a second device that books the
 * same row again collides with the first (both see k bookings), as with `soll:…`.
 */
export function auszugEindeutig(b: Bestand, schluessel: string): string {
  const frueher = auszugIndex(b).nachSchluessel.get(schluessel)?.length ?? 0;
  return frueher === 0 ? schluessel : `${schluessel}#${frueher}`;
}

/** Day of the booking's first entry; used by tests and the page to name a booking. */
export const buchungsTag = (o: Objekt, tag: Tag): string =>
  String(wertAm(o.felder.datum, tag) ?? '');
