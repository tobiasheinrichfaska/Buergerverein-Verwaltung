// The club's own data (object `verein`): which fields the page shows and how a missing object is made.
// The SPG import fills the first nine fields; the last three are needed for the e-invoice and are
// entered by hand. Every field is a list of entries with validity like all others.
import { ARTEN_FELD } from '../dokumente/dokumente';
import { objektAnlegen } from '../modell/bestand';
import { KENNUNG_FELD } from '../rechte/vertrauen';
import type { Bestand, Objekt } from '../modell/typen';

export const VEREIN_ID = 'verein';

export interface Vereinsfeld {
  readonly feld: string;
  readonly bezeichnung: string;
  /** `true`: the SPG import fills it; `false`: entered by hand only. */
  readonly ausSpg: boolean;
}

export const VEREINSFELDER: readonly Vereinsfeld[] = [
  { feld: 'name', bezeichnung: 'Name des Vereins', ausSpg: true },
  { feld: 'strasse', bezeichnung: 'Straße und Hausnummer', ausSpg: true },
  { feld: 'plz', bezeichnung: 'PLZ', ausSpg: true },
  { feld: 'ort', bezeichnung: 'Ort', ausSpg: true },
  { feld: 'email', bezeichnung: 'E-Mail', ausSpg: true },
  { feld: 'glaeubigerId', bezeichnung: 'Gläubiger-ID', ausSpg: true },
  { feld: 'iban', bezeichnung: 'IBAN', ausSpg: true },
  { feld: 'bic', bezeichnung: 'BIC', ausSpg: true },
  { feld: 'mandatsreferenzKennung', bezeichnung: 'Kennung der Mandatsreferenz', ausSpg: true },
  { feld: 'ustId', bezeichnung: 'USt-IdNr.', ausSpg: false },
  { feld: 'steuernummer', bezeichnung: 'Steuernummer', ausSpg: false },
  { feld: 'registernummer', bezeichnung: 'Registernummer (Vereinsregister)', ausSpg: false },
];

export const vereinsfeldBezeichnung = (feld: string): string =>
  VEREINSFELDER.find((f) => f.feld === feld)?.bezeichnung ?? feld;

/** The club's object, if the stock has one. */
export const vereinObjekt = (b: Bestand): Objekt | undefined =>
  [...b.objekte.values()].find((o) => o.art === 'verein');

/** The stock with a `verein` object (made without fields when missing); the id of the object. */
export function vereinSicherstellen(b: Bestand): { bestand: Bestand; id: string } {
  const da = vereinObjekt(b);
  if (da) return { bestand: b, id: da.id };
  return { bestand: objektAnlegen(b, VEREIN_ID, 'verein'), id: VEREIN_ID };
}

/** Fields of the club object that other parts of the app keep there: never typed in by hand. */
const INTERNE_FELDER: readonly string[] = [KENNUNG_FELD, ARTEN_FELD];

/**
 * The fields to show: the known ones first (empty ones included, so a first value can be entered),
 * then any other field the object has (a field a later version added must not disappear).
 */
export function vereinsfelderZeigen(
  o: Objekt | undefined,
): { feld: string; bezeichnung: string }[] {
  const bekannt = VEREINSFELDER.map((f) => f.feld);
  const weitere = Object.keys(o?.felder ?? {}).filter(
    (f) => !bekannt.includes(f) && !INTERNE_FELDER.includes(f),
  );
  return [...bekannt, ...weitere].map((feld) => ({
    feld,
    bezeichnung: vereinsfeldBezeichnung(feld),
  }));
}
