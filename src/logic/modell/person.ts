// Reading a person of the stock; used by memberships and families alike.
import { wertAm } from './eintraege';
import type { Bestand, Tag, Wert } from './typen';

const wertText = (w: Wert | undefined) => (w === null || w === undefined ? '' : String(w));

/** A person's name for a hint: first and last name on the day, the id if the person has no name. */
export function namePerson(b: Bestand, personId: string, tag: Tag): string {
  const p = b.objekte.get(personId);
  const namen = [
    wertText(wertAm(p?.felder.vorname, tag)),
    wertText(wertAm(p?.felder.nachname, tag)),
  ]
    .map((x) => x.trim())
    .filter((x) => x !== '');
  return namen.length > 0 ? namen.join(' ') : personId;
}
