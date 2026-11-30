// Small helper for the input fields: a note text for a value typed in, or nothing.
import type { Objektart } from '../logic/modell/typen';
import { feldPruefen, type Kontext } from '../logic/pruefung/feld';

/**
 * The text to show beside an input of `objektart.feld`: the message of a wrong value or a note,
 * `undefined` when the value is fine, empty or has no check. Never blocks saving — the user may
 * store what they typed (the data of a club is often odd).
 */
export function pruefHinweis(
  objektart: Objektart,
  feld: string,
  wert: string,
  kontext?: Kontext,
): string | undefined {
  const e = feldPruefen(objektart, feld, wert, kontext);
  if (!e || (e.ok && e.meldung === undefined)) return undefined;
  return e.meldung;
}
