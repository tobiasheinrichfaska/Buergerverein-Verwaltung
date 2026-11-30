// Recording what a user action wrote, as parts of a transaction (the „Vorgangs-
// Sammler“, i.e. the collector of a transaction). The stock functions (`aendern`, `objektAnlegen`, `vorschlag*`, and everything built on them)
// stay as they are; the collector only DESCRIBES the difference between the stock before and after, so
// the transaction is an additional description that the applying step (Z2) can replay. Pure functions,
// no global state.
import type { Aenderung, Bestand } from '../modell/typen';
import { VorgangFehler, type TeilInhalt } from './vorgang';

export interface Aufzeichnung {
  /** Object creations first (in the order they were made), then one part per change in force. */
  readonly teile: readonly TeilInhalt[];
  /** Ids of proposals written meanwhile: they are no parts (proposals arise when applying). */
  readonly vorschlaege: readonly string[];
  /** Proposals decided meanwhile (confirmed, refused). */
  readonly entscheidungen: readonly {
    readonly vorschlagId: string;
    readonly status: Aenderung['status'];
  }[];
  /** The proposal a new change in force refers to (a decision with a field change). */
  readonly bezugVorschlag?: string;
}

/** The difference between two stocks; `b1` must continue `b0` (nothing removed, log only appended). */
export function aufzeichnungVon(b0: Bestand, b1: Bestand): Aufzeichnung {
  const n0 = b0.protokoll.length;
  if (b1.protokoll.length < n0 || (n0 > 0 && b1.protokoll[n0 - 1]?.id !== b0.protokoll[n0 - 1]?.id))
    throw new VorgangFehler('Der Bestand danach setzt den Bestand davor nicht fort');
  const teile: TeilInhalt[] = [];
  for (const [id, o] of b1.objekte) {
    if (b0.objekte.has(id)) continue;
    teile.push({ typ: 'anlegen', objektId: id, objektart: o.art, bezug: o.bezug });
  }
  if ([...b0.objekte.keys()].some((id) => !b1.objekte.has(id)))
    throw new VorgangFehler('Der Bestand danach setzt den Bestand davor nicht fort');
  const vorschlaege: string[] = [];
  let bezugVorschlag: string | undefined;
  for (const a of b1.protokoll.slice(n0)) {
    if (a.status === 'vorschlag') {
      vorschlaege.push(a.id);
      continue;
    }
    teile.push({
      typ: 'feld',
      objektId: a.objektId,
      feld: a.feld,
      vorher: a.vorher,
      nachher: a.nachher,
    });
    if (a.vorschlagId !== undefined) bezugVorschlag = a.vorschlagId;
  }
  const entscheidungen: { vorschlagId: string; status: Aenderung['status'] }[] = [];
  for (let i = 0; i < n0; i++) {
    const alt = b0.protokoll[i];
    const neu = b1.protokoll[i];
    if (alt && neu && alt.status !== neu.status)
      entscheidungen.push({ vorschlagId: neu.id, status: neu.status });
  }
  return {
    teile,
    vorschlaege,
    entscheidungen,
    ...(bezugVorschlag !== undefined ? { bezugVorschlag } : {}),
  };
}

/** The parts only. */
export const aufzeichnen = (b0: Bestand, b1: Bestand): readonly TeilInhalt[] =>
  aufzeichnungVon(b0, b1).teile;

const istBestand = (x: unknown): x is Bestand =>
  typeof x === 'object' && x !== null && 'objekte' in x && 'protokoll' in x;

/**
 * Runs a stock action (any function that returns the new stock, or an object holding it as `bestand`
 * like `mitgliedAnlegen`) and records what it wrote.
 */
export function vorgangAufzeichnen<R extends Bestand | { readonly bestand: Bestand }>(
  b: Bestand,
  aktion: (b: Bestand) => R,
): Aufzeichnung & {
  readonly ergebnis: R;
  readonly bestand: Bestand;
} {
  const ergebnis = aktion(b);
  const danach = istBestand(ergebnis) ? ergebnis : (ergebnis as { bestand: Bestand }).bestand;
  return { ...aufzeichnungVon(b, danach), ergebnis, bestand: danach };
}
