// Creating, blocking and re-enabling devices and users as changes of the stock (Z3): `aendern` and
// `objektAnlegen` on the objects `geraet:<id>` / `benutzer:<id>` (`vertrauen.ts`), so a caller records them
// as one transaction (`aufzeichnen`) and every device applies them at their place in the server order.
// The rights needed are the ones `seiteVon` names (`abgleich/seiten.ts`): creating devices and users,
// assigning a device and blocking users need „Benutzer und Rechte verwalten“, blocking a device the
// page „Geräte“. A blocked device is never switched on again (decision 8): `geraetNeuFreischalten` makes a
// new device id for the same user; applying refuses „gesperrt → aktiv“ on the same id.
// Nothing here changes the stock when it throws (the stock is immutable).
import { kennungNormal, kennungPruefen } from '../benutzer/regeln';
import { aendern, objektAnlegen, type Wer } from '../modell/bestand';
import type { Bestand, Eintrag, Tag, Wert } from '../modell/typen';
import { darfAktion } from './aktionen';
import { aktiveVerwalter, keinenAm, rechteAktiv, tagOhneVerwalter } from './rechte';
import {
  STATUS_AKTIV,
  STATUS_GESPERRT,
  benutzerObjektId,
  benutzerStatus,
  geraetBenutzer,
  geraetObjektId,
  geraetStatus,
} from './vertrauen';

export class VertrauenFehler extends Error {}

export const LETZTER_VERWALTER =
  'Mindestens ein Benutzer muss Benutzer und Rechte verwalten dürfen: der letzte kann nicht gesperrt werden.';

/** Is this user the only one (not blocked) who may manage users and rights? */
export function letzterVerwalter(b: Bestand, kennung: string, tag: Tag): boolean {
  if (!rechteAktiv(b)) return false;
  const v = aktiveVerwalter(b, tag);
  return v.length === 1 && v[0] === kennungNormal(kennung);
}

export interface GeraeteDaten {
  /** The device id (letters, digits, `_`, `-`, up to 64). */
  readonly kennung: string;
  readonly name: string;
  readonly signaturSchluessel: string;
  readonly tauschSchluessel?: string;
  /** The check code compared when coupling (`kopplungsPruefcode`, computed by the admitting device). */
  readonly pruefcode?: string;
}

export const GERAET_KENNUNG = /^[A-Za-z0-9_-]{1,64}$/;

/** The one-entry list of a field of this file (the history is in the log, not in the list). */
function eintrag(wert: Wert, wer: Wer): Eintrag {
  return {
    wert,
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  };
}

function setzen(
  b: Bestand,
  id: string,
  objekt: string,
  feld: string,
  wert: Wert,
  wer: Wer,
): Bestand {
  return aendern(b, id, objekt, feld, [eintrag(wert, wer)], wer);
}

function erlauben(b: Bestand, akteur: string, aktion: string, tag: Tag, objekt?: string): void {
  if (!darfAktion(b, akteur, aktion, tag, objekt))
    throw new VertrauenFehler('Dafür fehlt das Recht.');
}

/** The change set of a new user (object, name, status): used by the genesis and `benutzerAnlegen`. */
export function benutzerEintragen(
  b: Bestand,
  aenderungsId: string,
  kennung: string,
  name: string,
  wer: Wer,
): Bestand {
  const fehler = kennungPruefen(kennung);
  if (fehler !== undefined) throw new VertrauenFehler(fehler);
  const id = benutzerObjektId(kennung);
  if (b.objekte.has(id)) throw new VertrauenFehler(`Benutzer ${kennung} gibt es schon.`);
  let x = objektAnlegen(b, id, 'benutzer');
  x = setzen(x, `${aenderungsId}.name`, id, 'name', name, wer);
  return setzen(x, `${aenderungsId}.status`, id, 'status', STATUS_AKTIV, wer);
}

/** The change set of a new device (object with its keys, owner, name, status `aktiv`). */
export function geraetEintragen(
  b: Bestand,
  aenderungsId: string,
  daten: GeraeteDaten,
  benutzer: string,
  wer: Wer,
  ersetzt?: string,
): Bestand {
  if (!GERAET_KENNUNG.test(daten.kennung))
    throw new VertrauenFehler(
      'Die Gerätekennung hat 1 bis 64 Zeichen: Buchstaben, Ziffern, _ und -.',
    );
  const id = geraetObjektId(daten.kennung);
  if (b.objekte.has(id)) throw new VertrauenFehler(`Gerät ${daten.kennung} gibt es schon.`);
  const bezug: Record<string, string> = {
    signaturSchluessel: daten.signaturSchluessel,
    ...(daten.tauschSchluessel !== undefined ? { tauschSchluessel: daten.tauschSchluessel } : {}),
    ...(daten.pruefcode !== undefined ? { pruefcode: daten.pruefcode } : {}),
    ...(ersetzt !== undefined ? { ersetzt } : {}),
  };
  let x = objektAnlegen(b, id, 'geraet', bezug);
  x = setzen(x, `${aenderungsId}.name`, id, 'name', daten.name, wer);
  x = setzen(x, `${aenderungsId}.benutzer`, id, 'benutzer', kennungNormal(benutzer), wer);
  return setzen(x, `${aenderungsId}.status`, id, 'status', STATUS_AKTIV, wer);
}

/** Creates a user (needs „Benutzer und Rechte verwalten“). Rights are given with `rechteSetzen`. */
export function benutzerAnlegen(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  kennung: string,
  name: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  erlauben(b, akteur, 'benutzer-anlegen', tag);
  return benutzerEintragen(b, aenderungsId, kennung, name, wer);
}

function benutzerStatusSetzen(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  kennung: string,
  neu: string,
  aktion: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  erlauben(b, akteur, aktion, tag);
  if (benutzerStatus(b, kennung) === 'unbekannt')
    throw new VertrauenFehler(`Benutzer ${kennung} gibt es nicht.`);
  if (neu === STATUS_GESPERRT && kennungNormal(akteur) === kennungNormal(kennung))
    throw new VertrauenFehler('Du kannst dich nicht selbst sperren.');
  if (neu === STATUS_GESPERRT && letzterVerwalter(b, kennung, tag))
    throw new VertrauenFehler(LETZTER_VERWALTER);
  const danach = setzen(b, aenderungsId, benutzerObjektId(kennung), 'status', neu, wer);
  // blocking holds for planned days, too: somebody has to manage the rights then
  const ohne = neu === STATUS_GESPERRT ? tagOhneVerwalter(b, danach, tag) : undefined;
  if (ohne !== undefined) throw new VertrauenFehler(`${LETZTER_VERWALTER} ${keinenAm(ohne)}`);
  return danach;
}

export function benutzerSperren(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  kennung: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  return benutzerStatusSetzen(
    b,
    aenderungsId,
    akteur,
    kennung,
    STATUS_GESPERRT,
    'benutzer-sperren',
    tag,
    wer,
  );
}

export function benutzerEntsperren(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  kennung: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  return benutzerStatusSetzen(
    b,
    aenderungsId,
    akteur,
    kennung,
    STATUS_AKTIV,
    'benutzer-entsperren',
    tag,
    wer,
  );
}

/** Registers a new device of a user (needs „Benutzer und Rechte verwalten“). */
export function geraetAnlegen(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  daten: GeraeteDaten,
  benutzer: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  erlauben(b, akteur, 'geraet-anlegen', tag);
  if (benutzerStatus(b, benutzer) === 'unbekannt')
    throw new VertrauenFehler(`Benutzer ${benutzer} gibt es nicht.`);
  return geraetEintragen(b, aenderungsId, daten, benutzer, wer);
}

/** Blocks a device from this place of the server order on (needs the page „Geräte“). */
export function geraetSperren(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  kennung: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  erlauben(b, akteur, 'geraet-sperren', tag);
  if (geraetStatus(b, kennung) === 'unbekannt')
    throw new VertrauenFehler(`Gerät ${kennung} gibt es nicht.`);
  return setzen(b, aenderungsId, geraetObjektId(kennung), 'status', STATUS_GESPERRT, wer);
}

/**
 * „Unblocking“ (decision 8): the blocked device stays blocked for good; the user gets a NEW device with
 * a new id and new keys (the old, never delivered numbers must not clash, and old signed transactions of
 * a copied device must not count afterwards). Blocks the old one first when it is not blocked yet.
 */
export function geraetNeuFreischalten(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  alt: string,
  neu: GeraeteDaten,
  tag: Tag,
  wer: Wer,
): Bestand {
  erlauben(b, akteur, 'geraet-entsperren', tag);
  erlauben(b, akteur, 'geraet-anlegen', tag);
  const benutzer = geraetBenutzer(b, alt);
  if (benutzer === undefined) throw new VertrauenFehler(`Gerät ${alt} gibt es nicht.`);
  if (neu.kennung === alt)
    throw new VertrauenFehler('Ein wieder freigeschaltetes Gerät bekommt eine neue Gerätekennung.');
  let x = b;
  if (geraetStatus(x, alt) !== 'gesperrt')
    x = setzen(x, `${aenderungsId}.alt`, geraetObjektId(alt), 'status', STATUS_GESPERRT, wer);
  return geraetEintragen(x, `${aenderungsId}.neu`, neu, benutzer, wer, alt);
}
