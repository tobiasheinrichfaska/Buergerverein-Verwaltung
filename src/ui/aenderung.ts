import { aenderungAusfuehren } from '../io/abgleich/aktion';
import type { Maschine } from '../io/abgleich/maschine';
import type { Bestand } from '../logic/modell/typen';
import type { Vereinsstand } from '../logic/speicher/vereinsstand';
import { GESPEICHERT_WIRD, NICHT_UEBERNOMMEN, type Speicherzustand } from './bestandKontext';
import { OHNE_SPERRE } from './ersetzenVerweigert';

export interface AenderungsUmgebung {
  readonly aktuell: Vereinsstand | undefined;
  /** A discard is under way, or this tab only reads. */
  readonly zu: boolean;
  /** The club's write lock is not held. */
  readonly ohneSperre: boolean;
  readonly maschine: Maschine | undefined;
  readonly melden: (s: Speicherzustand) => void;
  /**
   * Without sync: shows the changed stock and stores it; resolves once it is stored. `vorher` is the stock
   * the change was made on (to go back to when storing fails, see `ablegenMitRuecknahme`).
   */
  /** `folgt`: `geaendert` was built on `vorher` (false for a stock a page built earlier, R5B-4). */
  readonly ablegen: (
    geaendert: Vereinsstand,
    vorher: Vereinsstand,
    folgt: boolean,
  ) => Promise<unknown>;
}

/** The stock in memory, as the provider holds it. */
export interface Anzeige {
  /**
   * Shows `s` in memory; returns the number of this operation. `folgt` is false when `s` was not built on
   * what memory held (it may lack an earlier change).
   */
  readonly zeigen: (s: Vereinsstand, folgt?: boolean) => number;
  /** No other operation came after `nr`. */
  readonly neueste: (nr: number) => boolean;
  /** Every operation after `nr` was built on the one before it, so the newest holds the stock of `nr`. */
  readonly enthalten: (nr: number) => boolean;
}

/** Appended to a failed write that stays in memory because another change came after it. */
export const SPAETER_GESPEICHERT =
  'Danach wurde schon weiter geändert: Die Änderung bleibt deshalb in der Anzeige und wird mit der nächsten Änderung mitgespeichert. Bitte nicht erneut eingeben – nach dem Neuladen der Seite steht da, was wirklich gespeichert ist.';

/** Appended to a failed write when a later change or a reload replaced it without it (R5B-4). */
export const SPAETER_ERSETZT =
  'Danach wurde ein Stand gespeichert oder geladen, der diese Änderung nicht enthält. Bitte die Seite neu laden und prüfen, ob die Änderung fehlt; nur dann erneut eingeben.';

/**
 * Whether `neu` was built on `alt`: it holds every change of `alt`'s log. A page that hands over a stock it
 * built before another change was shown (an `await` in between, a second click) does not.
 */
export function bautAuf(neu: Bestand, alt: Bestand): boolean {
  if (neu === alt) return true;
  if (neu.protokoll.length < alt.protokoll.length) return false;
  const ids = new Set(neu.protokoll.map((a) => a.id));
  return alt.protokoll.every((a) => ids.has(a.id));
}

/**
 * NEU-D: shows `geaendert` at once and stores it. When storing fails and nothing came after it, the stock in
 * memory goes back to `vorher`, so the page's „try again“ starts from what is stored and never makes the
 * change twice (a second member, a second payment). When another change came after it and was built on it,
 * that one's write holds this change too (every write is the whole stock): it stays, and the error says not
 * to repeat it. When a later stock does not hold it (R5B-4), the error says to reload and check.
 */
export async function ablegenMitRuecknahme(
  geaendert: Vereinsstand,
  vorher: Vereinsstand,
  anzeige: Anzeige,
  speichern: (s: Vereinsstand) => Promise<unknown>,
  folgt = true,
): Promise<void> {
  const nr = anzeige.zeigen(geaendert, folgt);
  try {
    await speichern(geaendert);
  } catch (e) {
    if (anzeige.neueste(nr)) {
      anzeige.zeigen(vorher);
      throw e;
    }
    const zusatz = anzeige.enthalten(nr) ? SPAETER_GESPEICHERT : SPAETER_ERSETZT;
    throw new Error(`${grund(e)}. ${zusatz}`, { cause: e });
  }
}

export interface Aenderung {
  /** `false` when the change was not even started. */
  readonly genommen: boolean;
  /** Resolves once the change is through; rejects with the reason (rules, lock, storage). */
  readonly fertig: Promise<void>;
}

const grund = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ergebnis(genommen: boolean, p: Promise<unknown>): Aenderung {
  const fertig = p.then(() => undefined);
  // a caller that does not wait must not leave an unhandled rejection: the stock's notice shows it
  fertig.catch(() => undefined);
  return { genommen, fertig };
}

/**
 * One change of the stock. A rule violation of the direct way throws here; with the sync it happens
 * inside the transaction and only `fertig` carries it.
 */
export function aenderungStarten(
  neu: Bestand | ((alt: Bestand) => Bestand),
  u: AenderungsUmgebung,
): Aenderung {
  const { aktuell, maschine } = u;
  if (!aktuell || u.zu) return ergebnis(false, Promise.reject(new Error(NICHT_UEBERNOMMEN)));
  if (u.ohneSperre) {
    u.melden({ art: 'nicht-gespeichert', grund: OHNE_SPERRE });
    return ergebnis(false, Promise.reject(new Error(OHNE_SPERRE)));
  }
  if (maschine) {
    // with the sync: the change becomes a signed transaction, noted as pending and shown at once
    const f = typeof neu === 'function' ? neu : () => neu;
    u.melden({ art: 'nicht-gespeichert', grund: GESPEICHERT_WIRD });
    const gestellt = aenderungAusfuehren(maschine, 'allgemein', f);
    void gestellt.then(
      () => u.melden({ art: 'gespeichert' }),
      (err: unknown) => u.melden({ art: 'nicht-gespeichert', grund: grund(err) }),
    );
    return ergebnis(true, gestellt);
  }
  const bestandNeu = typeof neu === 'function' ? neu(aktuell.abbildung.bestand) : neu;
  // nothing changed: nothing to store
  if (bestandNeu === aktuell.abbildung.bestand) return ergebnis(true, Promise.resolve());
  const geaendert: Vereinsstand = {
    ...aktuell,
    abbildung: { ...aktuell.abbildung, bestand: bestandNeu },
  };
  const folgt = typeof neu === 'function' || bautAuf(bestandNeu, aktuell.abbildung.bestand);
  return ergebnis(true, u.ablegen(geaendert, aktuell, folgt));
}

/**
 * NEU-C: a change whose builder also computes a result (the new document, the numbers of an import). With the
 * sync the builder runs later, inside the transaction: the result is only there once the write is through.
 * Resolves with the result of the builder's last run (the one that was written).
 */
export async function schreibenMit<T extends { readonly bestand: Bestand }>(
  schreiben: (f: (alt: Bestand) => Bestand) => Promise<void>,
  bau: (alt: Bestand) => T,
): Promise<T> {
  let r: T | undefined;
  await schreiben((alt) => {
    r = bau(alt);
    return r.bestand;
  });
  if (r === undefined) throw new Error(NICHT_UEBERNOMMEN);
  return r;
}

/**
 * The notice after the sync machine reported a new state (a download, a sent transaction): a refused change
 * keeps its reason (it was the only hint left once the page moved on), everything else is stored.
 */
export function speicherNachMeldung(alt: Speicherzustand): Speicherzustand {
  return alt.art === 'nicht-gespeichert' && alt.grund !== GESPEICHERT_WIRD
    ? alt
    : { art: 'gespeichert' };
}

/** What a page says after a write: success only once it is through. */
export function schreibMeldung(
  schreiben: Promise<unknown>,
  erfolg: string,
  fehlschlag: string,
): Promise<{ readonly ok: boolean; readonly text: string }> {
  return schreiben.then(
    () => ({ ok: true, text: erfolg }),
    (e: unknown) => ({ ok: false, text: `${fehlschlag}: ${grund(e)}` }),
  );
}
