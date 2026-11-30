// Which payments the page „Rückstände“ offers for reversal. Pure.
import { ZAHLUNG } from '../ansichten/mitgliedDetail';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';

/** How many payments the page shows without a membership number. */
export const NEUESTE = 10;

/** The membership with this number (as shown; leading zeros do not count), if exactly one. */
export function mitgliedschaftZuNummer(b: Bestand, nummer: string, tag: Tag): string | undefined {
  const n = nummer.trim();
  if (n === '') return undefined;
  const schluessel = (x: string) => (/^\d+$/.test(x) ? BigInt(x).toString() : x.toLowerCase());
  const treffer = [...b.objekte.values()].filter(
    (o) =>
      o.art === 'mitgliedschaft' &&
      schluessel(String(wertAm(o.felder.mitgliedsnummer, tag) ?? '')) === schluessel(n),
  );
  return treffer.length === 1 ? treffer[0]?.id : undefined;
}

/**
 * Newest first. Without a number: the newest payments entered in the app. With a membership number: every
 * payment of that membership (imported ones too), so that each one can be reversed.
 */
export function stornierbareZahlungen(b: Bestand, tag: Tag, mitgliedsnummer = ''): Objekt[] {
  const alle = mitgliedsnummer.trim() === '';
  const mid = mitgliedschaftZuNummer(b, mitgliedsnummer, tag);
  if (!alle && mid === undefined) return [];
  const buchungen = [...b.objekte.values()].filter((o) => o.art === 'kontobuchung');
  const storniert = new Set(buchungen.map((o) => o.bezug.stornoVon));
  const art = (o: Objekt) => String(wertAm(o.felder.art, tag) ?? '');
  const datum = (o: Objekt) => String(wertAm(o.felder.datum, tag) ?? '');
  const liste = buchungen
    .filter((o) =>
      alle
        ? o.id.startsWith('buchung:app:') && art(o) === 'zahlung'
        : o.bezug.mitgliedschaftId === mid && ZAHLUNG.has(art(o)) && art(o) !== 'stornoSoll',
    )
    .filter((o) => o.bezug.stornoVon === undefined && !storniert.has(o.id))
    .sort((x, y) => datum(y).localeCompare(datum(x)));
  return alle ? liste.slice(0, NEUESTE) : liste;
}
