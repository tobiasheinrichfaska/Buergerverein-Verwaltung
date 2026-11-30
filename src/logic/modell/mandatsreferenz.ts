// Suggested SEPA mandate reference for a NEW mandate: `<Kennung>-<Mitgliedsnummer>-<laufende Nummer>`.
// Existing references are never changed; this only proposes one. The rules of the check
// `mandatsreferenzPruefen` (pruefung/pruefungen.ts) hold for every result: at most 35 characters
// of letters, digits and + ? / - : ( ) . , ' — nothing else.
import { wertAm } from './eintraege';
import { vereinObjekt } from '../ansichten/vereinsdaten';
import type { Bestand } from './typen';

const HOECHSTLAENGE = 35;
const STANDARD_KENNUNG = 'BV';
const MAX_KENNUNG_LAENGE = 10;
/** The day on which the current value of a field counts (as in the other "now" reads). */
const OFFEN_BIS = '9999-12-31';

/** Characters the check accepts; every other character of the member number becomes "-". */
const ERLAUBT = /[A-Za-z0-9'+?/:().,-]/;

/** Replace the characters the check does not accept by "-", collapse runs of "-", trim its ends. */
function bereinigen(text: string): string {
  let out = '';
  for (const ch of text) out += ERLAUBT.test(ch) ? ch : '-';
  return out.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * The Kennung of the club's mandate references (field `mandatsreferenzKennung` of object `verein`);
 * "BV" when it is missing or empty. Cleaned like the member number and at most 10 characters, so
 * that a running number always fits.
 */
export function vereinsKennzeichen(b: Bestand): string {
  const o = vereinObjekt(b);
  const wert = o ? wertAm(o.felder.mandatsreferenzKennung, OFFEN_BIS) : null;
  const kennung = wert === null ? '' : bereinigen(String(wert)).slice(0, MAX_KENNUNG_LAENGE);
  return kennung === '' ? STANDARD_KENNUNG : kennung;
}

/** The references of all mandates now (lower case, for the comparison ignoring case). */
function vorhandene(b: Bestand): Set<string> {
  const menge = new Set<string>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'mandat') continue;
    const wert = wertAm(o.felder.referenz, OFFEN_BIS);
    if (wert !== null) menge.add(String(wert).toLowerCase());
  }
  return menge;
}

/**
 * Suggests a reference for a new mandate: `<kennzeichen>-<Mitgliedsnummer>-<n>`, where `n` is the
 * smallest number ≥ 1 that no mandate of the stock carries yet (compared ignoring case). The member
 * number is cleaned and shortened so that the whole reference stays within 35 characters; the
 * running number is never cut. Without a usable member number the reference is `<kennzeichen>-<n>`.
 */
export function mandatsreferenzVorschlag(
  b: Bestand,
  mitgliedsnummer: string,
  kennzeichen: string,
): string {
  const kz = bereinigen(kennzeichen).slice(0, MAX_KENNUNG_LAENGE) || STANDARD_KENNUNG;
  const mn = bereinigen(mitgliedsnummer);
  const belegt = vorhandene(b);
  for (let n = 1; ; n++) {
    const ziffern = String(n).length;
    // room for the member part: total − Kennung − "-" − "-" − running number
    const platz = HOECHSTLAENGE - kz.length - 2 - ziffern;
    const teil = mn.slice(0, Math.max(0, platz)).replace(/-+$/, '');
    const vorschlag = teil === '' ? `${kz}-${n}` : `${kz}-${teil}-${n}`;
    if (!belegt.has(vorschlag.toLowerCase())) return vorschlag;
  }
}
