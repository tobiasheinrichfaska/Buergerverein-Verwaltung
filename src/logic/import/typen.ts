// What every import module maps its source to: the data model's stock plus the check report and the counts
// to compare with the source. The module for one source program lives apart (`modul.ts`).
import type { Bestand } from '../modell/typen';

export interface Pruefeintrag {
  readonly art: 'gelesen' | 'abgewiesen' | 'familie' | 'hinweis' | 'vereinheitlicht';
  readonly mitglied?: string;
  readonly text: string;
}

export interface Abbildung {
  readonly bestand: Bestand;
  readonly pruefprotokoll: readonly Pruefeintrag[];
  /** Counts to compare with the source program („Vergleichsliste“). */
  readonly vergleich: Readonly<Record<string, number>>;
}
