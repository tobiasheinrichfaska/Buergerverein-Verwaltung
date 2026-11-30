// The messages between the main thread and the worker (`docs/ergebnisse/abgleich-verdrahtung.md`, chapter
// „Arbeiter“). Everything that crosses is structured clonable plain data: no functions, no CryptoKeys (the
// device key and the signing key stay on the main thread; the worker asks for a signature instead).
import type { AufgabeName } from '../../logic/abgleich/rechnen';
import { PaketFehler } from '../../logic/abgleich/paket';
import { VorgangFehler } from '../../logic/abgleich/vorgang';
import { VollstandFehler } from '../../logic/abgleich/vollstand';
import { BestandFehler } from '../../logic/modell/bestand';
import { StandFehler } from '../../logic/speicher/vereinsstand';

/** What a task may ask of the main thread. */
export type RueckrufName = 'signieren' | 'block';

export type AnArbeiter =
  | {
      readonly t: 'aufgabe';
      readonly id: number;
      readonly name: AufgabeName;
      readonly ein: unknown;
    }
  | { readonly t: 'abbruch'; readonly id: number }
  | {
      readonly t: 'antwort';
      readonly id: number;
      readonly rid: number;
      readonly ok: boolean;
      readonly wert?: unknown;
      readonly fehler?: string;
    };

export type VonArbeiter =
  | { readonly t: 'bereit' }
  | {
      readonly t: 'fortschritt';
      readonly id: number;
      readonly teil: number;
      readonly von: number;
      readonly text?: string;
    }
  | {
      readonly t: 'rueckruf';
      readonly id: number;
      readonly rid: number;
      readonly name: RueckrufName;
      readonly arg: unknown;
    }
  | { readonly t: 'fertig'; readonly id: number; readonly aus: unknown }
  | {
      readonly t: 'fehler';
      readonly id: number;
      readonly name: string;
      readonly meldung: string;
      /** The task failed because a call to the main thread failed (the client holds the original error). */
      readonly rueckruf?: true;
    };

/** A side of the line: sends messages and hears the other's. */
export interface Kanal<Aus, Ein> {
  post(nachricht: Aus): void;
  hoeren(f: (nachricht: Ein) => void): void;
}

/** The line as the main thread sees it: also ends the worker and hears of its failure. */
export interface ArbeiterKanal extends Kanal<AnArbeiter, VonArbeiter> {
  beenden(): void;
  beiFehler(f: (meldung: string) => void): void;
}

/** The cancelled task (a cancel signal or the end of the worker). */
export class ArbeitAbgebrochen extends Error {
  constructor(m = 'Die Berechnung wurde abgebrochen.') {
    super(m);
    this.name = 'ArbeitAbgebrochen';
  }
}

/** The worker cannot be used (not available, blocked by the policy, crashed on start): compute directly. */
export class ArbeiterNichtVerfuegbar extends Error {
  constructor(m = 'Kein Arbeiter verfügbar.') {
    super(m);
    this.name = 'ArbeiterNichtVerfuegbar';
  }
}

const BEKANNT: Record<string, new (m: string) => Error> = {
  PaketFehler,
  VorgangFehler,
  VollstandFehler,
  BestandFehler,
  StandFehler,
  ArbeitAbgebrochen,
};

/** The class name of an error, so it can be built again on the other side. */
export const fehlerName = (e: unknown): string =>
  e instanceof Error ? (BEKANNT[e.constructor.name] ? e.constructor.name : 'Error') : 'Error';
export const fehlerText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** An error of the worker as the main thread throws it: the known class again, else a plain `Error`. */
export function fehlerBauen(name: string, meldung: string): Error {
  const K = BEKANNT[name];
  return K ? new K(meldung) : new Error(meldung);
}
