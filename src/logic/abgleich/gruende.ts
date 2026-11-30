// Plain German reasons for the two ways a transaction becomes a proposal without a field conflict: a
// uniqueness key that is taken and a read precondition that changed. The applying step (`anwenden.ts`) asks
// here; a key or object it does not know here keeps the technical text. Pure.
import type { Objektart } from '../modell/typen';

/** Prefix of the key that says „this person was taken into / split off to a membership at this point“. */
export const AUFNAHME_PRAEFIX = 'familie-aufnahme:';

/** Prefix of the key that says „a head of this membership was admitted at this point“. */
export const HAUPT_PRAEFIX = 'haupt:';

/** Prefix of the key that says „this membership is in its n-th noted collection“ (`<membership>:<n>`). */
export const EINZUG_POSTEN_PRAEFIX = 'einzug-posten:';

/** The reason when the key `schluessel` is taken by another transaction. */
export function schluesselGrund(schluessel: string): string {
  if (schluessel.startsWith(EINZUG_POSTEN_PRAEFIX))
    return 'Für diese Mitgliedschaft wurde inzwischen auf einem anderen Gerät ein Einzug vermerkt (Gefahr eines doppelten Einzugs: bei der Bank prüfen)';
  if (schluessel.startsWith(AUFNAHME_PRAEFIX))
    return 'Die Person wurde inzwischen auf einem anderen Gerät in eine Mitgliedschaft aufgenommen, umgehängt oder abgetrennt';
  if (schluessel.startsWith(HAUPT_PRAEFIX))
    return 'Die Mitgliedschaft hat inzwischen auf einem anderen Gerät ein neues Hauptmitglied bekommen';
  return `${schluessel} ist schon vergeben`;
}

const FELD_TEXT: Record<string, string> = {
  rolle: 'Die Rolle in der Familie',
  zahlerPersonId: 'Der Zahler',
  zahlerwechselVermerk: 'Der Vermerk zum Zahlerwechsel',
  art: 'Die Art der Mitgliedschaft',
};

/** The reason when the field `feld` of the object (of kind `art`, if known) differs from what was read. */
export function voraussetzungGrund(
  objektId: string,
  art: Objektart | undefined,
  feld: string,
): string {
  const text = FELD_TEXT[feld];
  if (text !== undefined && (art === 'teilnahme' || art === 'mitgliedschaft'))
    return `${text} hat sich inzwischen geändert`;
  return `${objektId}.${feld} hat sich inzwischen geändert`;
}
