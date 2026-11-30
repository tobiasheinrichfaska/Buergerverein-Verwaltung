// The interface of an import module: what the app needs from the code that reads one source program's
// backup. The public app ships without a module (`modulLeer.ts`); a module for a source
// program is built in by the build (`vite.config.ts`: alias `bv-import-modul`, `bv-import-seite`).
import type { Sicherung } from './bak/leser';
import type { Abbildung } from './typen';

export interface ImportEin {
  /** The unpacked database backup. */
  readonly daten: Uint8Array;
  /** The names in the picked ZIP (documents are known by their names). */
  readonly namen: readonly string[];
  /** The source program's info file about the backup (the time of the backup), if there was one. */
  readonly info?: string;
  /** The time of the backup when `info` has none (the file's date). */
  readonly sicherungAmErsatz: string;
}

export interface ImportAus {
  readonly sicherung: Sicherung;
  readonly abbildung: Abbildung;
  readonly sicherungAm: string;
}

export interface ImportModul {
  /** Reads the backup tables and maps them to the data model (the heavy part, runs in the worker). */
  einlesen(
    e: ImportEin,
    fortschritt: (schritt: number, von: number, text: string) => void,
  ): ImportAus;
}
