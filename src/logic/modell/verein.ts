// The club's own object in the stock. It lives in the model because rights, views and the model itself
// read it; what the page shows of it is `ansichten/vereinsdaten.ts`.
import type { Bestand, Objekt } from './typen';

export const VEREIN_OBJEKT = 'verein';
/** Field with the club's id, written once by the genesis. */
export const KENNUNG_FELD = 'vereinskennung';

/** The club's object, if the stock has one. */
export const vereinObjekt = (b: Bestand): Objekt | undefined =>
  [...b.objekte.values()].find((o) => o.art === 'verein');
