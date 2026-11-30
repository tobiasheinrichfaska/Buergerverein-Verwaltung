// Document cache (Weg D): the documents live on the club's server; a device fetches one
// when it is needed and keeps it as temporary data. Pure rules, no storage: what may be accepted, how
// much the cache may hold, and which entries make room first. `io/dokumentcache` applies them.
//
// - Only a complete file whose SHA-256 equals the requested identifier is accepted (a half or a
//   foreign file never lands in the cache); at most 10 MB per file.
// - An entry is temporary or `fest` (pinned). Files stored by hand on this device (the page „Ablegen“)
//   have no cache entry and count as pinned: they are never evicted.
// - The limit (default 200 MB, adjustable) counts everything on the device. When a file does not fit,
//   the temporary entries that were used longest ago go first; entries in use (being read) and pinned
//   ones never go.
import { MAX_DATEI_BYTES, istKennung, kennungVon } from './datei';

export const STANDARD_GRENZE_BYTES = 200 * 1024 * 1024;
/** The limit may be set between one file's maximum and 5 GB. */
export const MIN_GRENZE_BYTES = MAX_DATEI_BYTES;
export const MAX_GRENZE_BYTES = 5 * 1024 * 1024 * 1024;

export class CacheFehler extends Error {}

export interface CacheEintrag {
  readonly kennung: string;
  readonly groesse: number;
  /** When the file was fetched from the server (ISO text). */
  readonly geholtAm: string;
  /** When it was last opened or fetched; the oldest temporary entry goes first. */
  readonly benutztAm: string;
  /** Pinned: kept until the user lets go of it. */
  readonly fest: boolean;
}

export type CacheIndex = Readonly<Record<string, CacheEintrag>>;

/** Accepts only a complete, non-empty file within the limit whose SHA-256 is `kennung`. */
export async function dateiAnnehmen(kennung: string, bytes: Uint8Array): Promise<void> {
  if (!istKennung(kennung)) throw new CacheFehler('Ungültige Dateikennung');
  if (bytes.length === 0) throw new CacheFehler('Der Server hat eine leere Datei geliefert');
  if (bytes.length > MAX_DATEI_BYTES)
    throw new CacheFehler('Die gelieferte Datei ist größer als die erlaubten 10 MB');
  if ((await kennungVon(bytes)) !== kennung)
    throw new CacheFehler(
      'Die gelieferte Datei ist unvollständig oder verändert (Prüfsumme stimmt nicht) – nicht übernommen',
    );
}

/** The limit as set by the user (in MB); anything outside the range or not whole bytes is refused. */
export function grenzeBytes(mb: number): number {
  const b = mb * 1024 * 1024;
  if (!Number.isInteger(b) || b < MIN_GRENZE_BYTES || b > MAX_GRENZE_BYTES)
    throw new CacheFehler('Die Grenze muss zwischen 10 MB und 5 000 MB liegen');
  return b;
}

export type Verdraengung =
  | { readonly ok: true; readonly weg: readonly string[] }
  | { readonly ok: false; readonly fehlt: number };

/**
 * What has to go so that `neueBytes` fit under `grenze`. `gesamtBytes` is everything stored now,
 * `eintraege` the cache entries, `gesperrt` the files being read at this moment (never evicted).
 * Oldest use first; ties by identifier, so the choice is deterministic.
 */
export function verdraengenWaehlen(
  eintraege: readonly CacheEintrag[],
  gesamtBytes: number,
  neueBytes: number,
  grenze: number,
  gesperrt: ReadonlySet<string> = new Set(),
): Verdraengung {
  let belegt = gesamtBytes;
  const weg: string[] = [];
  const kandidaten = eintraege
    .filter((e) => !e.fest && !gesperrt.has(e.kennung))
    .sort((a, b) =>
      a.benutztAm === b.benutztAm
        ? a.kennung.localeCompare(b.kennung)
        : a.benutztAm.localeCompare(b.benutztAm),
    );
  for (const e of kandidaten) {
    if (belegt + neueBytes <= grenze) break;
    weg.push(e.kennung);
    belegt -= e.groesse;
  }
  return belegt + neueBytes <= grenze
    ? { ok: true, weg }
    : { ok: false, fehlt: belegt + neueBytes - grenze };
}

export interface CacheUebersicht {
  readonly temporaer: { readonly anzahl: number; readonly bytes: number };
  /** Pinned entries and files stored by hand. */
  readonly fest: { readonly anzahl: number; readonly bytes: number };
  readonly gesamtBytes: number;
  readonly grenze: number;
  /** Space left under the limit (0 when over it). */
  readonly freiBytes: number;
}

/** `dateien` = identifier → size of every file stored on the device; `index` = the cache entries. */
export function uebersicht(
  dateien: Readonly<Record<string, number>>,
  index: CacheIndex,
  grenze: number,
): CacheUebersicht {
  let tAnz = 0;
  let tBytes = 0;
  let fAnz = 0;
  let fBytes = 0;
  for (const [kennung, groesse] of Object.entries(dateien)) {
    const e = index[kennung];
    if (e !== undefined && !e.fest) {
      tAnz++;
      tBytes += groesse;
    } else {
      fAnz++;
      fBytes += groesse;
    }
  }
  const gesamt = tBytes + fBytes;
  return {
    temporaer: { anzahl: tAnz, bytes: tBytes },
    fest: { anzahl: fAnz, bytes: fBytes },
    gesamtBytes: gesamt,
    grenze,
    freiBytes: Math.max(0, grenze - gesamt),
  };
}

const istText = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Reads the stored index strictly; entries that do not fit the shape are dropped (the file stays). */
export function indexLesen(roh: unknown): CacheIndex {
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh)) return {};
  const r: Record<string, CacheEintrag> = {};
  for (const [kennung, e] of Object.entries(roh)) {
    if (!istKennung(kennung) || typeof e !== 'object' || e === null) continue;
    const o = e as Record<string, unknown>;
    if (
      typeof o.groesse === 'number' &&
      Number.isInteger(o.groesse) &&
      o.groesse >= 0 &&
      istText(o.geholtAm) &&
      istText(o.benutztAm) &&
      typeof o.fest === 'boolean'
    )
      r[kennung] = {
        kennung,
        groesse: o.groesse,
        geholtAm: o.geholtAm,
        benutztAm: o.benutztAm,
        fest: o.fest,
      };
  }
  return r;
}
