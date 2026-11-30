// The one rule for opening a member (owner decision 2026-11-28, audit UI-2/UI-18): the member detail with
// all its data (bank, fee account, history) belongs to the page „Mitglieder“. Whoever may not read that
// page must not open a member from anywhere — not from „Rückstände“, „Mandate“, „Zahlart nachtragen“ nor
// from a member a page still remembers as open. Every page builds the detail only through `mitgliedOeffnen`.
import { mitgliedDetail, type MitgliedDetail } from '../ansichten/mitgliedDetail';
import type { Bestand, Tag } from '../modell/typen';
import { darfSeiteLesen } from './rechte';
import type { RechteSeitenId } from './seiten';

/** The page whose rights apply to the member detail, wherever it is opened from. */
export const MITGLIED_SEITE: RechteSeitenId = 'mitglieder';

/** May the user open a member's detail on the day? */
export function darfMitgliedOeffnen(b: Bestand, benutzer: string, tag: Tag): boolean {
  return darfSeiteLesen(b, benutzer, MITGLIED_SEITE, tag);
}

export type MitgliedOeffnen =
  | { readonly art: 'kein-recht' }
  | { readonly art: 'nicht-gefunden' }
  | { readonly art: 'ok'; readonly detail: MitgliedDetail };

/**
 * The member detail for the user, or why there is none. The right is checked first, so a refused user
 * learns nothing about the person (not even whether the id exists).
 */
export function mitgliedOeffnen(
  b: Bestand,
  benutzer: string,
  personId: string,
  tag: Tag,
): MitgliedOeffnen {
  if (!darfMitgliedOeffnen(b, benutzer, tag)) return { art: 'kein-recht' };
  const detail = mitgliedDetail(b, personId, tag);
  return detail ? { art: 'ok', detail } : { art: 'nicht-gefunden' };
}

/** The member a page remembers as open, dropped when the user may not (or no longer) open members. */
export function offenesMitglied(
  b: Bestand,
  benutzer: string,
  tag: Tag,
  personId: string | undefined,
): string | undefined {
  return personId !== undefined && darfMitgliedOeffnen(b, benutzer, tag) ? personId : undefined;
}
