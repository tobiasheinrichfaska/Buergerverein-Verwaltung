// What the user has entered per row of a read bank statement (choice, other number, „trotzdem“, booked).
// Pure; the page holds the value and renders it.
import type { Zuordnung } from './zahlungen';

export interface Zeileneingabe {
  /** Chosen membership; without it the proposal of the row counts. */
  readonly gewaehlt?: string;
  /** „andere Mitgliedsnr.“ as typed. */
  readonly nummer: string;
  readonly trotzdem: boolean;
  readonly gebucht: boolean;
  /** Bank fee of a returned debit as typed (`undefined` = not typed: the statement's amount, if any). */
  readonly gebuehr?: string;
}

export type Eingaben = ReadonlyMap<string, Zeileneingabe>;

const LEER: Zeileneingabe = { nummer: '', trotzdem: false, gebucht: false };

/**
 * The identity of a row on the page: its statement key. Not the line number of the file: all
 * transactions of one camt entry share it, a camt file without line breaks has only line 1.
 */
export const zeilenKennung = (z: Zuordnung): string => z.schluessel;

export const eingabeFuer = (e: Eingaben, z: Zuordnung): Zeileneingabe =>
  e.get(zeilenKennung(z)) ?? LEER;

export const eingabeSetzen = (e: Eingaben, z: Zuordnung, teil: Partial<Zeileneingabe>): Eingaben =>
  new Map(e).set(zeilenKennung(z), { ...eingabeFuer(e, z), ...teil });
