import { createContext, useContext } from 'react';
import type { Eingelesen } from '../io/einlesen';
import type { Bestand } from '../logic/modell/typen';
import type { Vereinsstand } from '../logic/speicher/vereinsstand';

/** The reason shown while a write is still under way (not a failure). */
export const GESPEICHERT_WIRD = 'wird gespeichert …';

/** Why a change was not taken: a discard is under way, or this tab only reads (another tab writes). */
export const NICHT_UEBERNOMMEN =
  'Die Änderung wurde nicht übernommen: der Bestand wird gerade verworfen, oder diese Ansicht ist nur zum Lesen (die App ist in einem anderen Tab geöffnet).';

export type Speicherzustand =
  | { readonly art: 'gespeichert' }
  | { readonly art: 'nicht-gespeichert'; readonly grund: string }
  /** The example club: never stored. */
  | { readonly art: 'beispiel' };

export interface Vereinsbestand {
  readonly stand: Vereinsstand | undefined;
  /** The example club (factory default) or a real import. */
  readonly beispiel: boolean;
  readonly fehler: string | undefined;
  /** A stored stock this device cannot read: kept until „Verwerfen“ or a new takeover. */
  readonly unlesbar: string | undefined;
  readonly speicher: Speicherzustand;
  /** Another tab of the app writes: this one only reads (changes are refused). */
  readonly nurLesen: boolean;
  readonly uebernehmen: (e: Eingelesen) => void;
  /** Replaces the whole stock with a restored backup and stores it. */
  /** Returns the reason when the stock was not replaced (a club, a reading tab), else `undefined`. */
  readonly bestandErsetzen: (stand: Vereinsstand) => string | undefined;
  /**
   * Changes the stock (the example club only in memory) and stores it, with the sync as a transaction.
   * Resolves only once the change is through and rejects with the reason (rules, write lock, storage, a
   * discard under way). The only way to change the stock (NEU-E): a page reports success, clears its
   * inputs or frees files only after it resolved.
   */
  readonly bestandSchreiben: (neu: Bestand | ((alt: Bestand) => Bestand)) => Promise<void>;
  /** Removes the stored stock and loads the example club. */
  readonly verwerfen: () => void;
}

export const Kontext = createContext<Vereinsbestand | undefined>(undefined);

export function useBestand(): Vereinsbestand {
  const k = useContext(Kontext);
  if (!k) throw new Error('useBestand ohne BestandAnbieter');
  return k;
}
