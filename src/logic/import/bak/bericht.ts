// The report of a read backup without any value (the admin PC compares row counts of
// the real backup with LocalDB; only counts and problems may leave the device).
import type { Sicherung } from './leser';

export interface Ueberblick {
  readonly tabellen: number;
  readonly mitDaten: number;
  readonly zeilen: number;
  readonly mitProblemen: number;
}

export function ueberblick(s: Sicherung): Ueberblick {
  return {
    tabellen: s.tabellen.length,
    mitDaten: s.tabellen.filter((t) => t.zeilen.length > 0).length,
    zeilen: s.tabellen.reduce((n, t) => n + t.zeilen.length, 0),
    mitProblemen: s.tabellen.filter((t) => t.probleme.length > 0).length,
  };
}

/** Plain text, one line per table: name, rows, columns, problems. No values. */
export function berichtText(s: Sicherung, datei: string): string {
  const u = ueberblick(s);
  return [
    `SPG-Sicherung gelesen: ${datei}`,
    `Datenbank ${s.datenbank}, Version ${s.version}, Sicherungssätze ${s.backupSaetze}`,
    `${u.tabellen} Tabellen, ${u.mitDaten} mit Daten, ${u.zeilen} Zeilen, ${u.mitProblemen} mit Problemen`,
    '',
    ...s.tabellen.map((t) =>
      [
        `${t.name}\t${t.zeilen.length} Zeilen\t${t.spalten.length} Spalten`,
        ...t.probleme.map((p) => `\t! ${p}`),
      ].join('\n'),
    ),
  ].join('\n');
}
