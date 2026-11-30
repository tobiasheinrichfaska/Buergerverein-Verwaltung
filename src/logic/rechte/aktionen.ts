// Maps the named actions of `darf(benutzer, aktion, objekt)` to the pages whose write right they need
//. An action listed with several pages is allowed with the write right of any of
// them. Once rights exist, an action that is not in the table is refused (fails closed); a test keeps
// the table equal to the actions the pages really use.
import type { Bestand, Tag } from '../modell/typen';
import { benutzerGesperrt } from './vertrauen';
import { darfRechteVerwalten, darfSeiteSchreiben, rechteAktiv } from './rechte';
import type { RechteSeitenId } from './seiten';

export const AKTION_SEITE: Readonly<Record<string, readonly RechteSeitenId[]>> = {
  'auswertung.definieren': ['auswertungen', 'konfigurator'],
  'geraet-sperren': ['geraete'],
  'geraet-entsperren': ['geraete'],
  'beitrag-aendern': ['beitragsarten', 'beitraege'],
  'beitrag-zuordnen': ['mitglieder'],
  'feld-aendern': ['mitglieder'],
  // only the Zahlart of a membership (page „Ohne Zahlart“, also inside „Einzug“)
  'zahlart-nachtragen': ['einzug', 'ohne-zahlart'],
  'dokument-ablegen': ['ablegen', 'dokumente'],
  'dokument-aendern': ['dokumente'],
  'dokument-entfernen': ['dokumente'],
  'dokumentart-aendern': ['dokumente'],
  'dokument-inhalt-loeschen': ['dokumente'],
  'lastschrift-erzeugen': ['einzug'],
  'einzug-vermerken': ['einzug'],
  'einzug-freigeben': ['einzug'],
  'vorschlag-entscheiden': ['vorschlaege'],
  // UI-14: reading a file in (proposals) and trusting a sender's device need the write right of „Abgleich“
  'abgleich-einlesen': ['abgleich'],
  'geraet-vertrauen': ['abgleich'],
  'zahlung-buchen': ['rueckstaende'],
  'zahlung-stornieren': ['rueckstaende'],
  // a returned debit reverses the payment, books the fee and marks the mandate (decision 9)
  'ruecklastschrift-buchen': ['rueckstaende'],
  'mandat-beenden': ['mandate'],
  'mandat-markierung-aufheben': ['mandate'],
  'einstellung-aendern': ['einstellungen'],
  'einwilligung.erteilen': ['datenschutz'],
  'einwilligung.widerrufen': ['datenschutz'],
  'person.anonymisieren': ['datenschutz'],
  'person.schwaerzen': ['datenschutz'],
};

/** Actions that need the special right „manage users and rights“. */
export const AKTIONEN_RECHTE = [
  'benutzer-anlegen',
  'rechte-setzen',
  'benutzer-sperren',
  'benutzer-entsperren',
  'geraet-anlegen',
] as const;

/** The pages whose write right allows the action on the object; empty = unknown action. */
export function aktionSeiten(b: Bestand, aktion: string, objekt?: string): RechteSeitenId[] {
  if (aktion === 'auswertung.definieren' && objekt === 'auswertung:geburtstage')
    return ['geburtstage'];
  if (aktion === 'feld-aendern') {
    const art = objekt === undefined ? undefined : b.objekte.get(objekt)?.art;
    if (objekt === 'verein' || art === 'verein') return ['vereinsdaten'];
    return ['mitglieder'];
  }
  return [...(AKTION_SEITE[aktion] ?? [])];
}

/** The one check behind `darf`: may the user do the action (on the object) on the day? */
export function darfAktion(
  b: Bestand,
  benutzer: string,
  aktion: string,
  tag: Tag,
  objekt?: string,
): boolean {
  if (benutzerGesperrt(b, benutzer)) return false;
  if (!rechteAktiv(b)) return true;
  if ((AKTIONEN_RECHTE as readonly string[]).includes(aktion))
    return darfRechteVerwalten(b, benutzer, tag);
  return aktionSeiten(b, aktion, objekt).some((s) => darfSeiteSchreiben(b, benutzer, s, tag));
}
