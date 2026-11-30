// From a picked file (or the bundled example) to the stock: unpack, read the backup, map it.
import type { Sicherung } from '../logic/import/bak/leser';
import type { Abbildung } from '../logic/import/typen';
import { standardRechner } from './arbeiter/rechner';
import beispielverein from '../daten/beispielverein.stand.json.gz?inline';
import { standLesen, type Vereinsstand } from '../logic/speicher/vereinsstand';
import { sicherungAusDatei } from './sicherungsdatei';
import { jetzt } from '../logic/zeit';

export interface Eingelesen {
  readonly datei: string;
  readonly sicherung: Sicherung;
  readonly abbildung: Abbildung;
  /** The time of the backup (from BackUpDatum.txt, else the file's date). */
  readonly sicherungAm: string;
  readonly ms: number;
}

export async function einlesen(
  datei: Blob & { readonly name: string; readonly lastModified?: number },
): Promise<Eingelesen> {
  const start = performance.now();
  const { daten, inhalt, info } = await sicherungAusDatei(datei);
  // reading the tables and mapping run in the worker (on the main thread where there is none)
  const { sicherung, abbildung, sicherungAm } = await standardRechner().ausfuehren(
    'importEinlesen',
    {
      daten,
      namen: inhalt.map((e) => e.name),
      ...(info !== undefined ? { info } : {}),
      sicherungAmErsatz: jetzt(new Date(datei.lastModified ?? Date.now())),
    },
  );
  return { datei: datei.name, sicherung, abbildung, sicherungAm, ms: performance.now() - start };
}

/** The invented example club (factory default, docs/data-model.html § 5), built into the app as a finished stock. */
export async function beispielvereinLaden(): Promise<Vereinsstand> {
  const base64 = beispielverein.slice(beispielverein.indexOf(',') + 1);
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const strom = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const stand = standLesen(await new Response(strom).text());
  return { ...stand, datei: 'Beispielverein (erfunden)' };
}
