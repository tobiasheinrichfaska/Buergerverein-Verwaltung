// Full states on the exchange server (Z4): a device with the right „Sicherung“ makes
// one and lays it on the server; a new or re-enabled device fetches the newest confirmed one, checks it and
// loads it. The server is only a store of opaque blocks (snapshot slot = a calendar day); the transport is
// injected (`VollstandServer`, a `ServerClient` fits), as are key, signer and compression, so the whole
// round trip is tested against a fake. Nothing here judges business rules.
import {
  VollstandFehler,
  vollstandFaellig,
  vollstandLaden,
  vollstandPruefen,
  vollstandWaehlen,
  vollstandZerlegen,
  vollstandErzeugen,
  type Kandidat,
  type Marke,
  type Packer,
  type VollstandKopf,
  type VollstandOptionen,
} from '../logic/abgleich/vollstand';
import type { AnwendStand } from '../logic/abgleich/anwenden';
import type { VorgangSignierer } from '../logic/abgleich/vorgang';
import type { VollstandAblage, VollstandEintrag } from '../logic/server/protokoll';
import type { Kasten } from './ablage';

/** What this module needs from the exchange server (`ServerClient` has exactly these). */
export interface VollstandServer {
  /** `bisNr` and `marke` only under the write lock regime (F′): the head the full state covers, the lock's mark. */
  vollstandLegen(
    id: string,
    bytes: Uint8Array<ArrayBuffer>,
    bisNr?: number,
    marke?: string,
  ): Promise<VollstandAblage>;
  vollstandListe(): Promise<readonly VollstandEintrag[]>;
  vollstandHolen(id: string): Promise<Uint8Array<ArrayBuffer>>;
}

// ---- compression ------------------------------------------------------------------------------------

async function strom(
  daten: Uint8Array,
  s: CompressionStream | DecompressionStream,
  hoechstens: number,
): Promise<Uint8Array> {
  const w = s.writable.getWriter();
  const schreiben = w.write(new Uint8Array(daten)).then(() => w.close());
  schreiben.catch(() => undefined);
  const stuecke: Uint8Array[] = [];
  let summe = 0;
  const leser = s.readable.getReader();
  try {
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      summe += value.length;
      if (summe > hoechstens) throw new Error(`mehr als ${hoechstens} Byte entpackt`);
      stuecke.push(value);
    }
    await schreiben;
  } catch (e) {
    await leser.cancel().catch(() => undefined);
    throw e;
  }
  const aus = new Uint8Array(summe);
  let at = 0;
  for (const c of stuecke) {
    aus.set(c, at);
    at += c.length;
  }
  return aus;
}

/** The browser's own deflate (also in Node, so the tests run the real thing). */
export const browserPacker: Packer = {
  packen: (klar) => strom(klar, new CompressionStream('deflate-raw'), Number.MAX_SAFE_INTEGER),
  entpacken: (gepackt, hoechstens) =>
    strom(gepackt, new DecompressionStream('deflate-raw'), hoechstens),
};

// ---- laying one on the server -------------------------------------------------------------------------

/** The snapshot slot of a day: the server keeps one per calendar day (UTC). */
export const vollstandId = (jetzt: Date): string => jetzt.toISOString().slice(0, 10);

export class VollstandAblegenFehler extends Error {}

const K_LETZTER = 'vollstand:letzter';
export interface LetzterVollstand {
  readonly eingang: number;
  readonly zeitMs: number;
}
export async function letzterVollstand(k: Kasten): Promise<LetzterVollstand | undefined> {
  const l = (await k.get(K_LETZTER)) as Partial<LetzterVollstand> | undefined;
  return typeof l?.eingang === 'number' && typeof l.zeitMs === 'number'
    ? { eingang: l.eingang, zeitMs: l.zeitMs }
    : undefined;
}

export interface AblegenOptionen {
  readonly server: VollstandServer;
  readonly stand: AnwendStand;
  readonly verein: string;
  readonly geraet: string;
  /** The club's data key. */
  readonly schluessel: CryptoKey;
  readonly signierer: VorgangSignierer;
  readonly packer?: Packer;
  readonly jetzt?: Date;
  /** Makes the block (default `vollstandErzeugen` here; the machine hands it to the worker). */
  readonly erzeugen?: (
    stand: AnwendStand,
    o: VollstandOptionen,
  ) => Promise<{ block: Uint8Array; kopf: VollstandKopf }>;
  /** Where the number of the last full state is noted (so the next one is due after 500 transactions). */
  readonly kasten?: Kasten;
  /**
   * Under the write lock regime (F′): the full state goes with the head it covers and, when this device holds the
   * lock, its mark (without it only while another device's offline lock stands). The server keeps the newest
   * one per day, so a full state of another device from today does not stop this one.
   */
  readonly sperre?: { readonly marke?: string | undefined };
}

export interface Abgelegt {
  readonly id: string;
  readonly kopf: VollstandKopf;
  readonly bytes: number;
  /** Milliseconds it took to make (packing and sealing). */
  readonly erzeugenMs: number;
}

/**
 * Makes the full state of `stand` and lays it on the server. The server keeps one per day: a full state of
 * another device lying there for today is not overwritten (the user is told); the own one is replaced.
 */
export async function vollstandAblegen(o: AblegenOptionen): Promise<Abgelegt> {
  const jetzt = o.jetzt ?? new Date();
  const id = vollstandId(jetzt);
  const liste = await o.server.vollstandListe();
  const da = liste.find((e) => e.id === id);
  if (o.sperre === undefined && da !== undefined && da.geraet !== o.geraet)
    throw new VollstandAblegenFehler(
      'Heute liegt schon ein Vollstand eines anderen Geräts auf dem Server. Morgen noch einmal versuchen.',
    );
  const t0 = performance.now();
  const { block, kopf } = await (o.erzeugen ?? vollstandErzeugen)(o.stand, {
    verein: o.verein,
    geraet: o.geraet,
    schluessel: o.schluessel,
    signierer: o.signierer,
    packer: o.packer ?? browserPacker,
    jetzt: jetzt.toISOString(),
  });
  const erzeugenMs = performance.now() - t0;
  const bytes = new Uint8Array(block);
  const r = o.sperre
    ? await o.server.vollstandLegen(id, bytes, kopf.eingang, o.sperre.marke)
    : await o.server.vollstandLegen(id, bytes);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (r.sha256 !== hex || r.groesse !== bytes.length)
    throw new VollstandAblegenFehler(
      'Der Server meldet einen anderen Inhalt zurück – nicht abgelegt.',
    );
  if (o.kasten) await o.kasten.put(K_LETZTER, { eingang: kopf.eingang, zeitMs: jetzt.getTime() });
  return { id, kopf, bytes: bytes.length, erzeugenMs };
}

/** Due after 500 transactions or 30 days since the last one this device knows (`vollstandFaellig`). */
export async function vollstandWennFaellig(
  o: AblegenOptionen & { readonly hatRecht: boolean },
): Promise<Abgelegt | undefined> {
  if (!o.hatRecht) return undefined;
  const jetzt = o.jetzt ?? new Date();
  let letzter = o.kasten ? await letzterVollstand(o.kasten) : undefined;
  if (letzter === undefined) {
    const neu = (await o.server.vollstandListe())[0];
    if (neu !== undefined) letzter = { eingang: 0, zeitMs: neu.zeit * 1000 };
  }
  if (!vollstandFaellig(letzter, o.stand.eingang, jetzt.getTime())) return undefined;
  return vollstandAblegen(o);
}

// ---- fetching and loading one ---------------------------------------------------------------------------

export interface HolenOptionen {
  readonly server: VollstandServer;
  readonly verein: string;
  readonly schluessel: CryptoKey;
  /** The keys of further epochs of the club key. */
  readonly weitere?: readonly CryptoKey[];
  readonly packer?: Packer;
  /** A device's ECDSA signing key (from the stock's device objects). */
  readonly schluesselVon: (geraet: string) => Promise<string | undefined> | string | undefined;
  /** The valid marks seen in the protocol (`markenPruefen`). */
  readonly marken: readonly Marke[];
  /** This device's id: its own mark never confirms. */
  readonly eigenesGeraet?: string;
  /** Do not take one beyond the newest receipt number known to exist. */
  readonly hoechstens?: number;
  readonly eigeneKette?: (eingang: number) => string | undefined;
  /** How many of the newest to look at (default 10). */
  readonly anzahl?: number;
}

export type Geholt =
  | {
      readonly art: 'geladen';
      readonly stand: AnwendStand;
      readonly kopf: VollstandKopf;
      /** Newer full states passed over because no other device confirmed them yet. */
      readonly uebersprungen: readonly number[];
      readonly gefunden: number;
    }
  | {
      readonly art: 'keiner';
      /** Why none was usable (empty = the server holds none): replay from the beginning. */
      readonly gruende: readonly string[];
    };

/**
 * Newest confirmed full state of the server, checked and loaded. Falls back to an older confirmed one when
 * the newest is not confirmed by a mark of another device yet; `keiner` means to replay the whole protocol.
 */
export async function vollstandHolenUndLaden(o: HolenOptionen): Promise<Geholt> {
  const packer = o.packer ?? browserPacker;
  const liste = [...(await o.server.vollstandListe())].slice(0, o.anzahl ?? 10);
  const gruende: string[] = [];
  const kandidaten: (Kandidat & { block: Uint8Array })[] = [];
  for (const e of liste) {
    try {
      const block = await o.server.vollstandHolen(e.id);
      const z = vollstandZerlegen(block);
      const key = await o.schluesselVon(z.kopf.geraet);
      if (key === undefined) {
        gruende.push(`${e.id}: das Gerät ${z.kopf.geraet} ist hier nicht bekannt`);
        continue;
      }
      const p = await vollstandPruefen(block, { signaturSchluessel: key, verein: o.verein });
      if (!p.ok) {
        gruende.push(`${e.id}: ${p.fehler.join('; ')}`);
        continue;
      }
      kandidaten.push({ kopf: p.kopf, block });
    } catch (err) {
      if (err instanceof VollstandFehler) gruende.push(`${e.id}: ${err.message}`);
      else throw err;
    }
  }
  const w = vollstandWaehlen(kandidaten, o.marken, {
    ...(o.hoechstens !== undefined ? { hoechstens: o.hoechstens } : {}),
    ...(o.eigenesGeraet !== undefined ? { eigenesGeraet: o.eigenesGeraet } : {}),
  });
  for (const u of w.unbestaetigt)
    gruende.push(`Eingang ${u.kopf.eingang}: noch von keinem zweiten Gerät bestätigt`);
  const g = w.gewaehlt;
  if (g === undefined) return { art: 'keiner', gruende };
  const key = await o.schluesselVon(g.kopf.geraet);
  if (key === undefined) return { art: 'keiner', gruende };
  const stand = await vollstandLaden(g.block, {
    schluessel: o.schluessel,
    ...(o.weitere ? { weitere: o.weitere } : {}),
    packer,
    signaturSchluessel: key,
    verein: o.verein,
    ...(o.eigeneKette ? { eigeneKette: o.eigeneKette } : {}),
  });
  return {
    art: 'geladen',
    stand,
    kopf: g.kopf,
    uebersprungen: w.unbestaetigt.map((u) => u.kopf.eingang),
    gefunden: kandidaten.length,
  };
}
