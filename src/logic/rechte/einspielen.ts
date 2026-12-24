// Restoring a backup replaces the stock including its rights: what that means for the logged-in user, asked
// before the stock is replaced.
import { kennungNormal } from '../benutzer/regeln';
import { LEERER_BESTAND, type Bestand, type Tag } from '../modell/typen';
import { aktiveVerwalter, alleRechte, nurWeniger, rechteAktiv, rechteVon } from './rechte';
import { benutzerGesperrt } from './vertrauen';

export interface EinspielFolge {
  /** `true`: the user could not open anything any more, so the backup is not restored. */
  readonly gesperrt: boolean;
  readonly meldung: string;
}

/**
 * `undefined` when the backup gives the user everything they may do in the present stock of the device (or
 * the backup has no rights at all); else what they are to be told. A backup without any right for them is
 * always refused.
 */
export function einspielenRechte(
  sicherung: Bestand,
  benutzer: string,
  tag: Tag,
  jetzt: Bestand = LEERER_BESTAND,
): EinspielFolge | undefined {
  if (!rechteAktiv(sicherung)) return undefined;
  const kennung = kennungNormal(benutzer);
  const verwalter = aktiveVerwalter(sicherung, tag);
  const dort = rechteVon(sicherung, kennung, tag);
  const heute = rechteAktiv(jetzt) ? rechteVon(jetzt, kennung, tag) : alleRechte();
  // a blocked user manages nothing, whatever their rights say
  const verwalten =
    heute.rechteVerwalten && !benutzerGesperrt(jetzt, kennung) && !verwalter.includes(kennung);
  const gesperrt = Object.keys(dort.seiten).length === 0 && !dort.rechteVerwalten;
  if (!gesperrt && !verwalten && nurWeniger(dort, heute)) return undefined;
  const namen = verwalter.length ? verwalter.map((k) => `„${k}“`).join(', ') : 'niemand';
  const sichern = heute.seiten.sicherung !== undefined && dort.seiten.sicherung === undefined;
  const fehlt = [
    ...(verwalten ? ['Benutzer und Rechte verwalten geht danach nicht.'] : []),
    ...(sichern ? ['Die Seite „Sicherung“ lässt sich danach nicht öffnen.'] : []),
  ];
  const folge = gesperrt
    ? `In dieser Sicherung hat die Kennung „${kennung}“ keine Rechte: Nach dem Einspielen ließe sich hier nichts mehr öffnen, deshalb wird sie nicht eingespielt.`
    : `Achtung: In dieser Sicherung darf die Kennung „${kennung}“ weniger als heute. ${fehlt.join(' ') || 'Auf anderen Seiten fehlen danach Rechte.'}`;
  return {
    gesperrt,
    meldung: `${folge} Benutzer und Rechte verwalten darf dort: ${namen}. Richten Sie das Gerät mit einer dieser Kennungen ein.`,
  };
}
