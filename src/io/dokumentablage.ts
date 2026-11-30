// The files of the documents on this device: each content is a blob of the vault (`io/tresor`) under
// `datei:<kennung>` (kennung = SHA-256 of the content), encrypted and cut into blocks by the vault. The stock
// holds only the identifiers; the contents live apart. „How much is stored“ is read from the vault's list
// (names and sizes, no file is read). Same content is stored once.
import {
  MAX_DATEI_BYTES,
  fuellstand,
  istKennung,
  kennungVon,
  type Fuellstand,
} from '../logic/dokumente/datei';
import { GesperrtFehler, UnlesbarFehler } from './tresor';
import { tresorVon, type Kasten } from './ablage';

const VORSILBE = 'datei:';
const platz = (kennung: string) => `${VORSILBE}${kennung}`;

export class AblageFehler extends Error {}

type Index = Readonly<Record<string, number>>;

/** Identifier → size of every file in the vault (the vault knows its names and sizes; no plain index). */
async function indexLesen(k: Kasten): Promise<Index> {
  const r: Record<string, number> = {};
  for (const { name, size } of await tresorVon(k).groessen(VORSILBE)) {
    const kennung = name.slice(VORSILBE.length);
    if (istKennung(kennung)) r[kennung] = size;
  }
  return r;
}

/** Stores a file; returns its identifier. Throws when it is empty or over the limit of 10 MB. */
export function dateiSpeichern(k: Kasten, inhalt: Uint8Array): Promise<string> {
  if (inhalt.length === 0) throw new AblageFehler('Die Datei ist leer');
  if (inhalt.length > MAX_DATEI_BYTES) throw new AblageFehler('Die Datei ist zu groß');
  return (async () => {
    const kennung = await kennungVon(inhalt);
    // only a piece that opens counts as stored; a damaged one is written again
    if ((await dateiLesen(k, kennung)) !== undefined) return kennung;
    await tresorVon(k).schreiben(platz(kennung), inhalt);
    return kennung;
  })();
}

/** The content, or `undefined` when it is not stored or cannot be opened with this device's key. */
export async function dateiLesen(k: Kasten, kennung: string): Promise<Uint8Array | undefined> {
  if (!istKennung(kennung)) return undefined;
  let klar: Uint8Array | undefined;
  try {
    klar = await tresorVon(k).lesen(platz(kennung));
  } catch (e) {
    if (e instanceof UnlesbarFehler || e instanceof GesperrtFehler) return undefined;
    throw e;
  }
  // the identifier is the content's hash: a piece that does not match is damaged
  if (klar === undefined || (await kennungVon(klar)) !== kennung) return undefined;
  return klar;
}

/** Deletes a stored content (the document record in the stock stays). */
export async function dateiLoeschen(k: Kasten, kennung: string): Promise<void> {
  if (!istKennung(kennung)) return;
  await tresorVon(k).entfernen(platz(kennung));
}

/** Identifier → size of every file stored on this device. */
export function dateiGroessen(k: Kasten): Promise<Index> {
  return indexLesen(k);
}

export async function gespeicherteKennungen(k: Kasten): Promise<string[]> {
  return Object.keys(await indexLesen(k));
}

export interface Belegung {
  readonly anzahl: number;
  readonly bytes: number;
  readonly stand: Fuellstand;
}

/** How much the files take on this device; `warnung` from 500 MB. */
export async function belegung(k: Kasten): Promise<Belegung> {
  const werte = Object.values(await indexLesen(k));
  const bytes = werte.reduce((a, b) => a + b, 0);
  return { anzahl: werte.length, bytes, stand: fuellstand(bytes) };
}

/** Offers a file as a download (a blob address, released again a second later). */
export function dateiAnbieten(name: string, inhalt: Uint8Array, medientyp: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(inhalt)], { type: medientyp }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** SPE-8: the note for documents whose content is not on this device (so not in the backup). */
export const fehlendeDateienText = (n: number): string =>
  n === 1
    ? '1 Dokument hat seine Datei nicht auf diesem Gerät: sie fehlt in der Sicherung.'
    : `${n.toLocaleString('de-DE')} Dokumente haben ihre Datei nicht auf diesem Gerät: sie fehlen in der Sicherung.`;

/** SPE-6: how large the stored files of `kennungen` are together (stored size), before reading any of them. */
export async function dateienGroesseVorab(
  k: Kasten,
  kennungen: readonly string[],
): Promise<number> {
  const index = await indexLesen(k);
  return [...new Set(kennungen)].reduce((a, kennung) => a + (index[kennung] ?? 0), 0);
}

/**
 * The stored contents of `kennungen` for a backup; `meldungen` name those that cannot be read. A missing
 * content is counted only when `gebraucht` names it (R5B-2: a freed file of a removed document is no gap);
 * without `gebraucht` every missing one counts.
 */
export async function dateienFuerSicherung(
  k: Kasten,
  kennungen: readonly string[],
  gebraucht?: ReadonlySet<string>,
): Promise<{ dateien: { kennung: string; bytes: Uint8Array }[]; meldungen: string[] }> {
  const dateien: { kennung: string; bytes: Uint8Array }[] = [];
  const meldungen: string[] = [];
  const vorhanden = new Set(await gespeicherteKennungen(k));
  let fehlen = 0;
  for (const kennung of kennungen) {
    // content not on this device (another device's): cannot be backed up, but it is said
    if (!vorhanden.has(kennung)) {
      if (gebraucht === undefined || gebraucht.has(kennung)) fehlen++;
      continue;
    }
    const bytes = await dateiLesen(k, kennung);
    if (bytes === undefined)
      meldungen.push(`Dokumentdatei ${kennung.slice(0, 8)} nicht lesbar – nicht gesichert`);
    else dateien.push({ kennung, bytes });
  }
  // SPE-8
  if (fehlen > 0) meldungen.push(fehlendeDateienText(fehlen));
  return { dateien, meldungen };
}

/**
 * Stores restored files, but only those a document of the restored stock names (`erlaubt`); an
 * error on one file is reported and the rest goes on.
 */
export async function dateienEinspielen(
  k: Kasten,
  dateien: readonly { kennung: string; bytes: Uint8Array }[],
  erlaubt: readonly string[],
): Promise<{ eingespielt: number; meldungen: string[] }> {
  const ok = new Set(erlaubt);
  const meldungen: string[] = [];
  let eingespielt = 0;
  for (const d of dateien) {
    if (!ok.has(d.kennung)) continue;
    try {
      await dateiSpeichern(k, d.bytes);
      eingespielt++;
    } catch (e) {
      meldungen.push(
        `Dokumentdatei ${d.kennung.slice(0, 8)} nicht abgelegt: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  return { eingespielt, meldungen };
}
