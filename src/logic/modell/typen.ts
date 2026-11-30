// The data model (docs/data-model.html): every field of an object is a list of entries with
// validity; a change keeps the whole list before and after; offline changes are proposals that do
// nothing until a user confirms them one by one.

/** A day as `JJJJ-MM-TT`. */
export type Tag = string;
/** A moment as ISO text (server time, else device time). */
export type Zeitpunkt = string;

export type Quelle = 'app' | 'spg-stand' | 'spg-protokoll' | 'werkseinstellung';

export type Wert = string | number | boolean | null;

export interface Eintrag {
  readonly wert: Wert;
  /** Valid from this day; none = unknown / always. */
  readonly gueltigAb?: Tag;
  /** Valid up to and including this day; none = open. */
  readonly gueltigBis?: Tag;
  readonly erfasstAm: Zeitpunkt;
  /** User id; none for SPG data (unknown). */
  readonly erfasstVon?: string;
  readonly geraet?: string;
  readonly quelle: Quelle;
  /**
   * Z6: the value was redacted (Art. 17): `wert` is `null`, the entry's dates and author stay. Set only by
   * applying a transaction of kind `schwaerzen` (and on the parts of earlier transactions it redacts).
   */
  readonly geschwaerzt?: true;
}

export type Feld = readonly Eintrag[];

export type Objektart =
  | 'person'
  | 'anschrift'
  | 'kontakt'
  | 'mitgliedschaft'
  | 'teilnahme'
  | 'beitragszuordnung'
  | 'abteilung'
  | 'beitragsart'
  | 'beitragssatz'
  | 'bankverbindung'
  | 'mandat'
  | 'ehrung'
  | 'kontobuchung'
  | 'dokument'
  | 'verein'
  | 'auswertung'
  | 'einwilligung'
  | 'mahnung'
  | 'einzug'
  | 'rechte'
  | 'benutzer'
  | 'geraet'
  /** Key epochs of the club key and their envelopes per device (`logic/abgleich/epochen.ts`). */
  | 'schluessel';

export interface Objekt {
  readonly id: string;
  readonly art: Objektart;
  /** Fixed references (ids of other objects) and other values without validity. */
  readonly bezug: Readonly<Record<string, string>>;
  /** The fields with validity. */
  readonly felder: Readonly<Record<string, Feld>>;
}

export type Aenderungsstatus = 'angewendet' | 'vorschlag' | 'uebernommen' | 'verworfen';

export interface Aenderung {
  readonly id: string;
  readonly objektId: string;
  readonly feld: string;
  /** The whole field before (as the writing device knew it). */
  readonly vorher: Feld;
  /** The whole field after. */
  readonly nachher: Feld;
  readonly erfasstAm: Zeitpunkt;
  readonly erfasstVon?: string;
  readonly geraet?: string;
  readonly grund?: string;
  readonly quelle: Quelle;
  /**
   * `angewendet`: in force. `vorschlag`: from offline work, not applicable until confirmed.
   * `uebernommen`: a proposal confirmed (a new change in force refers to it). `verworfen`: refused.
   */
  readonly status: Aenderungsstatus;
  readonly vorschlagId?: string;
  readonly entschiedenVon?: string;
  readonly entschiedenAm?: Zeitpunkt;
  /** Receipt number of the package this line arrived in (Weg D; set when a transaction is applied). */
  readonly eingang?: number;
  /** The transaction it came from: `<device>:<number>`. */
  readonly vorgang?: string;
  /** How applying the transaction ended for this line (the same words as `status`). */
  readonly ergebnis?: Aenderungsstatus;
}

export interface Bestand {
  readonly objekte: ReadonlyMap<string, Objekt>;
  /** Every change and proposal, oldest first; nothing is ever removed. */
  readonly protokoll: readonly Aenderung[];
}

export const LEERER_BESTAND: Bestand = { objekte: new Map(), protokoll: [] };
