// The example club A as a stock to store, read once per test file. It is the finished mapping of the invented
// backup (`src/daten/beispielverein.stand.json.gz`), so the tests need no source program's file.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Abbildung } from '../../../src/logic/import/typen';
import { standLesen, type Vereinsstand } from '../../../src/logic/speicher/vereinsstand';

let gelesen: Vereinsstand | undefined;

/** The whole stock, documents included (as the app shows the example club). */
export function beispielstandMitDokumenten(): Vereinsstand {
  if (gelesen) return gelesen;
  const stand = standLesen(
    gunzipSync(
      readFileSync(new URL('../../../src/daten/beispielverein.stand.json.gz', import.meta.url)),
    ).toString('utf8'),
  );
  gelesen = { ...stand, datei: 'Beispielverein (erfunden)', uebernommenAm: '2026-11-19T10:00:00' };
  return gelesen;
}

/** Without the documents the mapping gets from the names in the ZIP file (the tests that read no file names). */
export function ohneDokumente(a: Abbildung): Abbildung {
  const objekte = new Map([...a.bestand.objekte].filter(([, o]) => o.art !== 'dokument'));
  const vergleich = { ...a.vergleich, dokumente: 0, lastschriftdateien: 0 };
  return {
    ...a,
    bestand: {
      ...a.bestand,
      objekte,
      protokoll: a.bestand.protokoll.filter((e) => !e.objektId.startsWith('dokument:')),
    },
    pruefprotokoll: a.pruefprotokoll.filter((e) => e.text !== 'Dokumentordner ohne Mitglied'),
    vergleich,
  };
}

/** The mapping of example A, with or without the documents (default: without, as `spgAbbilden(sicherung, tag)`). */
export function beispielAbbildung(opt: { readonly dokumente?: boolean } = {}): Abbildung {
  return (opt.dokumente ? beispielstandMitDokumenten() : beispielstand()).abbildung;
}

let ohne: Vereinsstand | undefined;

/** The stock as the tests used to get it from `spgAbbilden(sicherung, tag)`: without the documents. */
export function beispielstand(): Vereinsstand {
  ohne ??= {
    ...beispielstandMitDokumenten(),
    abbildung: ohneDokumente(beispielstandMitDokumenten().abbildung),
  };
  return ohne;
}
