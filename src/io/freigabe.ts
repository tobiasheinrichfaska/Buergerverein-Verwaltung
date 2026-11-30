// The signed releases on the device: what the service worker noted (the last release it took, a
// warning), the newest release on the server (checked with the compiled key) and the check of sw.js
// itself — the browser updates the worker without asking it, so the page compares sw.js on the server
// with the release and warns when no release names it.
import {
  FREIGABE_NAME,
  freigabeLesen,
  oeffentlicherSchluessel,
  pruefwert,
  urteil,
  type Freigabe,
} from '../logic/freigabe/freigabe';

/** The same names as in public/sw.js (tests/build/sw.test.ts). */
export const FREIGABE_CACHE = 'bv-freigabe';
export const FREIGABE_STATUS = 'bv-freigabe-status';

/** Releases and the worker exist only on a web address; a file opened from disk has none. */
export function freigabeMoeglich(): boolean {
  return typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
}

export interface FreigabeStand {
  readonly nummer?: number;
  readonly stand?: string;
  readonly um?: number;
  /** Why the last new file was refused (the device keeps its checked copy). */
  readonly warnung?: string;
}

/** What the worker noted; undefined without a worker or before the first release. */
export async function freigabeStand(): Promise<FreigabeStand | undefined> {
  if (typeof caches === 'undefined') return undefined;
  try {
    const cache = await caches.open(FREIGABE_CACHE);
    const hit = await cache.match(new URL(FREIGABE_STATUS, document.baseURI).href);
    return hit ? ((await hit.json()) as FreigabeStand) : undefined;
  } catch {
    return undefined;
  }
}

/** The release on the server when it is signed with the compiled key; else undefined (also offline). */
export async function neuesteFreigabe(
  holen: typeof fetch = fetch,
  schluessel?: CryptoKey,
): Promise<Freigabe | undefined> {
  if (holen === fetch && !freigabeMoeglich()) return undefined;
  try {
    const roh = await holen(`./${FREIGABE_NAME}`, { cache: 'no-store' });
    if (!roh.ok) return undefined;
    return await freigabeLesen(await roh.json(), schluessel ?? (await oeffentlicherSchluessel()));
  } catch {
    return undefined;
  }
}

/**
 * sw.js on the server against the release: the reason when no release names it; undefined when it
 * fits or cannot be read from here (offline).
 */
export async function swPruefen(
  holen: typeof fetch = fetch,
  /** Tests: another key than the compiled one. */
  schluessel?: CryptoKey,
): Promise<string | undefined> {
  if (holen === fetch && !freigabeMoeglich()) return undefined;
  try {
    const [sw, roh] = await Promise.all([
      holen('./sw.js', { cache: 'no-store' }),
      holen(`./${FREIGABE_NAME}`, { cache: 'no-store' }),
    ]);
    if (!sw.ok || !roh.ok) return undefined;
    const freigabe = await freigabeLesen(
      await roh.json(),
      schluessel ?? (await oeffentlicherSchluessel()),
    );
    return urteil(freigabe, 'sw.js', await pruefwert(new Uint8Array(await sw.arrayBuffer())));
  } catch {
    return undefined;
  }
}

/** Registers the worker of the live build (not in the test area, not in development). */
export function workerAnmelden(modus: string, produktiv: boolean): void {
  if (modus === 'testbereich' || !produktiv) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (!freigabeMoeglich()) return;
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}
