// Documents on demand (Weg D): a document's content is looked up on this device first
// (checked against its SHA-256); only when it is not there (or damaged) it is fetched from the
// `Dokumentquelle`, checked, stored and handed out. The rules (what is accepted, what is evicted) are
// in `logic/dokumente/cache`. The files themselves are the ones of `io/dokumentablage`; the cache
// entries (`dokumentcache-index`) only say which of them are temporary.
import {
  CacheFehler,
  STANDARD_GRENZE_BYTES,
  dateiAnnehmen,
  indexLesen,
  uebersicht,
  verdraengenWaehlen,
  type CacheIndex,
  type CacheUebersicht,
} from '../logic/dokumente/cache';
import { istKennung } from '../logic/dokumente/datei';
import { jetzt } from '../logic/zeit';
import type { Kasten } from './ablage';
import { dateiGroessen, dateiLesen, dateiLoeschen, dateiSpeichern } from './dokumentablage';
import type { Dokumentquelle } from './dokumentquelle';
import { NurLesenFehler } from './schreibsperre';

const INDEX = 'dokumentcache-index';
const GRENZE = 'dokumentcache-grenze';

/** Per store: calls in flight (one fetch per identifier), files being read, the write queue. */
interface Zustand {
  readonly laufend: Map<string, Promise<Uint8Array>>;
  readonly lesend: Map<string, number>;
  reihe: Promise<unknown>;
}
const zustaende = new WeakMap<Kasten, Zustand>();
function zustand(k: Kasten): Zustand {
  let z = zustaende.get(k);
  if (!z) {
    z = { laufend: new Map(), lesend: new Map(), reihe: Promise.resolve() };
    zustaende.set(k, z);
  }
  return z;
}

// index changes and evictions run one after the other, so two fetches never both count the same space
function nacheinander<T>(k: Kasten, f: () => Promise<T>): Promise<T> {
  const z = zustand(k);
  const p = z.reihe.then(f, f);
  z.reihe = p.catch(() => undefined);
  return p;
}

const indexHolen = async (k: Kasten): Promise<CacheIndex> => indexLesen(await k.get(INDEX));

/** The limit set on this device (default 200 MB). */
export async function cacheGrenze(k: Kasten): Promise<number> {
  const g = await k.get(GRENZE);
  return typeof g === 'number' && Number.isInteger(g) && g > 0 ? g : STANDARD_GRENZE_BYTES;
}

export async function cacheGrenzeSetzen(k: Kasten, bytes: number): Promise<void> {
  if (!Number.isInteger(bytes) || bytes <= 0) throw new CacheFehler('Ungültige Grenze');
  await k.put(GRENZE, bytes);
}

function lesendMerken(z: Zustand, kennung: string, delta: 1 | -1): void {
  const n = (z.lesend.get(kennung) ?? 0) + delta;
  if (n <= 0) z.lesend.delete(kennung);
  else z.lesend.set(kennung, n);
}

async function benutztVermerken(k: Kasten, kennung: string): Promise<void> {
  await nacheinander(k, async () => {
    const index = await indexHolen(k);
    const e = index[kennung];
    if (e) await k.put(INDEX, { ...index, [kennung]: { ...e, benutztAm: jetzt() } });
  });
}

async function holenUndSpeichern(
  k: Kasten,
  quelle: Dokumentquelle,
  kennung: string,
  fest: boolean,
): Promise<Uint8Array> {
  const bytes = await quelle.hole(kennung);
  await dateiAnnehmen(kennung, bytes); // complete and equal to the identifier, or nothing is kept
  await nacheinander(k, async () => {
    const z = zustand(k);
    const [index, groessen, grenze] = await Promise.all([
      indexHolen(k),
      dateiGroessen(k),
      cacheGrenze(k),
    ]);
    const gesamt = Object.values(groessen).reduce((a, b) => a + b, 0);
    const gesperrt = new Set([...z.lesend.keys(), ...z.laufend.keys()]);
    const v = verdraengenWaehlen(Object.values(index), gesamt, bytes.length, grenze, gesperrt);
    if (!v.ok)
      throw new CacheFehler(
        'Auf diesem Gerät ist kein Platz mehr für das Dokument (Grenze des Zwischenspeichers erreicht). ' +
          'Bitte Dokumente von diesem Gerät löschen oder die Grenze erhöhen.',
      );
    const neu = new Map(Object.entries(index));
    for (const weg of v.weg) {
      await dateiLoeschen(k, weg);
      neu.delete(weg);
    }
    await dateiSpeichern(k, bytes);
    const t = jetzt();
    neu.set(kennung, { kennung, groesse: bytes.length, geholtAm: t, benutztAm: t, fest });
    await k.put(INDEX, Object.fromEntries(neu));
  });
  return bytes;
}

/**
 * The content of a document: from this device when it is stored there and unchanged, else fetched
 * from `quelle` (once, however many calls overlap), checked and stored as temporary data.
 */
export function dokumentHolen(
  k: Kasten,
  quelle: Dokumentquelle,
  kennung: string,
  opt: { readonly fest?: boolean } = {},
): Promise<Uint8Array> {
  if (!istKennung(kennung)) return Promise.reject(new CacheFehler('Ungültige Dateikennung'));
  const z = zustand(k);
  const laeuft = z.laufend.get(kennung);
  if (laeuft) return laeuft;
  const p = (async () => {
    // while this call needs the file it may not be evicted by a concurrent fetch
    const da = await (async () => {
      lesendMerken(z, kennung, 1);
      try {
        return await dateiLesen(k, kennung); // checks the SHA-256
      } finally {
        lesendMerken(z, kennung, -1);
      }
    })();
    if (da !== undefined) {
      // SPE-11: noting „last used“ is bookkeeping for the eviction; a tab that only reads cannot write it,
      // and the content is here and checked anyway
      await benutztVermerken(k, kennung).catch((e: unknown) => {
        if (!(e instanceof NurLesenFehler)) throw e;
      });
      return da;
    }
    return holenUndSpeichern(k, quelle, kennung, opt.fest ?? false);
  })();
  z.laufend.set(kennung, p);
  const frei = () => {
    if (z.laufend.get(kennung) === p) z.laufend.delete(kennung);
  };
  p.then(frei, frei);
  return p;
}

/** Whether a fetch of this document is under way on this device. */
export const wirdGeholt = (k: Kasten, kennung: string): boolean => zustand(k).laufend.has(kennung);

/**
 * Deletes the content from this device (the document stays in the stock). With `quelle` it is
 * deleted only when the server holds the content — else it would be lost for good.
 */
export async function cacheLoeschen(
  k: Kasten,
  kennung: string,
  opt: { readonly quelle?: Dokumentquelle } = {},
): Promise<void> {
  if (opt.quelle && !(await opt.quelle.hat(kennung)))
    throw new CacheFehler(
      'Das Dokument liegt nur auf diesem Gerät, nicht auf dem Server – Löschen würde es endgültig entfernen.',
    );
  if (zustand(k).lesend.has(kennung) || wirdGeholt(k, kennung))
    throw new CacheFehler('Das Dokument wird gerade gelesen – bitte gleich noch einmal versuchen.');
  await nacheinander(k, async () => {
    await dateiLoeschen(k, kennung);
    const { [kennung]: _weg, ...rest } = await indexHolen(k);
    void _weg;
    await k.put(INDEX, rest);
  });
}

/** Deletes every temporary entry (pinned ones and files stored by hand stay); returns how many went. */
export async function cacheLeeren(k: Kasten): Promise<number> {
  const z = zustand(k);
  return nacheinander(k, async () => {
    const index = await indexHolen(k);
    const neu = new Map(Object.entries(index));
    let n = 0;
    for (const e of Object.values(index)) {
      if (e.fest || z.lesend.has(e.kennung) || z.laufend.has(e.kennung)) continue;
      await dateiLoeschen(k, e.kennung);
      neu.delete(e.kennung);
      n++;
    }
    await k.put(INDEX, Object.fromEntries(neu));
    return n;
  });
}

/** Pins a cached file (kept until unpinned) or lets it go again. */
export function cacheAnheften(k: Kasten, kennung: string, fest: boolean): Promise<void> {
  return nacheinander(k, async () => {
    const index = await indexHolen(k);
    const e = index[kennung];
    if (!e) return;
    await k.put(INDEX, { ...index, [kennung]: { ...e, fest } });
  });
}

/** Temporary and pinned data, the limit and the space left. */
export async function cacheUebersicht(k: Kasten): Promise<CacheUebersicht> {
  return uebersicht(await dateiGroessen(k), await indexHolen(k), await cacheGrenze(k));
}

/** Whether the file is stored here and a temporary cache entry (for the page's status). */
export async function cacheEintragVon(
  k: Kasten,
  kennung: string,
): Promise<{ readonly fest: boolean } | undefined> {
  const e = (await indexHolen(k))[kennung];
  return e ? { fest: e.fest } : undefined;
}
