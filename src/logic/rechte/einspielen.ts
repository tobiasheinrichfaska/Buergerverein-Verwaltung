// Restoring a backup replaces the stock including its rights: what that means for the logged-in user, asked
// before the stock is replaced.
import { kennungNormal } from '../benutzer/regeln';
import type { Bestand, Tag } from '../modell/typen';
import { aktiveVerwalter, darfSeiteLesen, rechteAktiv, rechteVon } from './rechte';

export interface EinspielFolge {
  /** `true`: the user could not open anything any more, so the backup is not restored. */
  readonly gesperrt: boolean;
  readonly meldung: string;
}

/**
 * `undefined` when the user still manages users and rights in the stock of the backup and may open the page
 * „Sicherung“ (or the backup has no rights at all); else what they are to be told.
 */
export function einspielenRechte(
  sicherung: Bestand,
  benutzer: string,
  tag: Tag,
): EinspielFolge | undefined {
  if (!rechteAktiv(sicherung)) return undefined;
  const kennung = kennungNormal(benutzer);
  const verwalter = aktiveVerwalter(sicherung, tag);
  if (verwalter.includes(kennung) && darfSeiteLesen(sicherung, kennung, 'sicherung', tag))
    return undefined;
  const namen = verwalter.length ? verwalter.map((k) => `„${k}“`).join(', ') : 'niemand';
  const rechte = rechteVon(sicherung, kennung, tag);
  const gesperrt = Object.keys(rechte.seiten).length === 0 && !rechte.rechteVerwalten;
  const folge = gesperrt
    ? `In dieser Sicherung hat die Kennung „${kennung}“ keine Rechte: Nach dem Einspielen ließe sich hier nichts mehr öffnen, deshalb wird sie nicht eingespielt.`
    : `Achtung: In dieser Sicherung darf die Kennung „${kennung}“ weniger: Benutzer und Rechte verwalten oder die Seite „Sicherung“ öffnen geht danach nicht.`;
  return {
    gesperrt,
    meldung: `${folge} Benutzer und Rechte verwalten darf dort: ${namen}. Richten Sie das Gerät mit einer dieser Kennungen ein.`,
  };
}
