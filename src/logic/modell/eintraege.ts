import { kanonisch } from './kanonisch';
import type { Eintrag, Feld, Tag, Wert } from './typen';

/** Does the entry apply on this day? Open ends apply. */
export function giltAm(e: Eintrag, tag: Tag): boolean {
  return (
    (e.gueltigAb === undefined || e.gueltigAb <= tag) &&
    (e.gueltigBis === undefined || tag <= e.gueltigBis)
  );
}

/**
 * The entry that applies on a day: of those whose validity covers it, the one with the latest
 * `gueltigAb` (a known start beats an unknown one); on a tie the one further back in the list (entered
 * later), independent of the device clock.
 */
export function eintragAm(feld: Feld, tag: Tag): Eintrag | undefined {
  let bester: Eintrag | undefined;
  for (const e of feld) {
    if (!giltAm(e, tag)) continue;
    if (!bester) {
      bester = e;
      continue;
    }
    const a = e.gueltigAb ?? '';
    const b = bester.gueltigAb ?? '';
    // on a tie the entry further back in the list wins, NOT the later `erfasstAm`: the device clock is
    // display only, a wrong clock must not decide which value applies
    if (a >= b) bester = e;
  }
  return bester;
}

/** The value of a field on a day (`null` when no entry applies). */
export function wertAm(feld: Feld | undefined, tag: Tag): Wert {
  return feld ? (eintragAm(feld, tag)?.wert ?? null) : null;
}

/** Are two fields the same list of entries (order of the list matters, key order does not)? */
export function gleich(a: Feld, b: Feld): boolean {
  return kanonisch(a) === kanonisch(b);
}

export class EintragFehler extends Error {}

/**
 * Is this a field name every way of syncing accepts: a plain identifier (the exchange file refuses anything
 * else) and never one of the prototype chain (`__proto__`, `constructor` …)?
 */
export function istFeldname(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) && !(name in Object.prototype);
}

/** Is this a real calendar day written `JJJJ-MM-TT`? */
export function istTag(t: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

/** Checks a list of entries: real days, from not after to, finite numbers. */
export function eintraegePruefen(feld: Feld): void {
  for (const e of feld) {
    for (const d of [e.gueltigAb, e.gueltigBis]) {
      if (d !== undefined && !istTag(d)) throw new EintragFehler(`Kein Tag: ${d}`);
    }
    if (e.gueltigAb && e.gueltigBis && e.gueltigAb > e.gueltigBis) {
      throw new EintragFehler(`gilt ab ${e.gueltigAb} nach gilt bis ${e.gueltigBis}`);
    }
    if (typeof e.wert === 'number' && !Number.isFinite(e.wert)) {
      throw new EintragFehler('Zahl ist nicht endlich');
    }
  }
}
