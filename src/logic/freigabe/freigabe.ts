// Signed releases of the live build. The admin PC signs every upload: the check value
// (SHA-256) of each published app file, the Stand (git commit) and a number that only grows. The app
// takes a new file only when a release signed with the compiled key names exactly it and is not older
// than the last one it took — a file swapped on the server, or an older release brought back, is
// refused and the last checked copy stays. Shared by the app, the tests and the PC scripts (Node loads
// this file directly — hence the .ts endings).
import { FREIGABE_SCHLUESSEL } from './schluessel.ts';

export const FREIGABE_MARKE = 'bv-freigabe:1';
/** Where the release lies next to the app files. */
export const FREIGABE_NAME = 'freigabe.json';
/** The files a release names; `manifest.json` only when the build has one. */
export const FREIGABE_DATEIEN: readonly string[] = ['index.html', 'sw.js', 'manifest.json'];

export interface Freigabe {
  /** Grows with every release (ms since 1970 when it was signed). */
  readonly nummer: number;
  /** The git Stand it was built from. */
  readonly stand: string;
  /** Published name → check value of its bytes. */
  readonly dateien: Readonly<Record<string, string>>;
}

/** As it lies on the server: the signed text and its signature. */
export interface FreigabeDatei {
  readonly m: typeof FREIGABE_MARKE;
  readonly inhalt: string;
  readonly sig: string;
}

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGNATUR = { name: 'ECDSA', hash: 'SHA-256' } as const;
const PRUEF = /^[A-Za-z0-9_-]{43}$/;

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function ausBase64url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('kein base64url');
  const b = atob(
    text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4),
  );
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** The check value of a file as a release names it. */
export async function pruefwert(bytes: Uint8Array): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))));
}

export function oeffentlicherSchluessel(jwk: JsonWebKey = FREIGABE_SCHLUESSEL): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, ECDSA, false, ['verify']);
}

export function privaterSchluessel(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, ECDSA, false, ['sign']);
}

/** Signs a release (on the admin PC). */
export async function freigabeUnterschreiben(
  freigabe: Freigabe,
  privat: CryptoKey,
): Promise<FreigabeDatei> {
  const inhalt = JSON.stringify({
    nummer: freigabe.nummer,
    stand: freigabe.stand,
    dateien: freigabe.dateien,
  });
  const sig = await crypto.subtle.sign(SIGNATUR, privat, new TextEncoder().encode(inhalt));
  return { m: FREIGABE_MARKE, inhalt, sig: base64url(new Uint8Array(sig)) };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A release as it came from the server: only when signed with `schluessel` and well formed. */
export async function freigabeLesen(
  raw: unknown,
  schluessel: CryptoKey,
): Promise<Freigabe | undefined> {
  if (!isObject(raw) || raw.m !== FREIGABE_MARKE) return undefined;
  const { inhalt, sig } = raw;
  if (typeof inhalt !== 'string' || typeof sig !== 'string' || inhalt.length > 4000) {
    return undefined;
  }
  try {
    const echt = await crypto.subtle.verify(
      SIGNATUR,
      schluessel,
      new Uint8Array(ausBase64url(sig)),
      new TextEncoder().encode(inhalt),
    );
    if (!echt) return undefined;
    const f: unknown = JSON.parse(inhalt);
    if (!isObject(f) || !Number.isSafeInteger(f.nummer) || typeof f.stand !== 'string') {
      return undefined;
    }
    if (!isObject(f.dateien)) return undefined;
    const dateien = Object.entries(f.dateien);
    if (!dateien.every(([, w]) => typeof w === 'string' && PRUEF.test(w))) return undefined;
    return {
      nummer: f.nummer as number,
      stand: f.stand,
      dateien: Object.fromEntries(dateien) as Record<string, string>,
    };
  } catch {
    return undefined;
  }
}

/**
 * Why a file may not be taken (undefined = it may): no valid release, a release older than the last
 * one taken, or bytes the release does not name.
 */
export function urteil(
  freigabe: Freigabe | undefined,
  datei: string,
  wert: string,
  zuletzt?: number,
): string | undefined {
  if (!freigabe) return 'keine gültige Freigabe auf dem Server';
  if (zuletzt !== undefined && freigabe.nummer < zuletzt) {
    return 'eine ältere Freigabe als die zuletzt angenommene';
  }
  if (freigabe.dateien[datei] !== wert) return `${datei} ist nicht freigegeben`;
  return undefined;
}

export type Aktualitaet = 'aktuell' | 'nicht-aktuell' | 'unbekannt';

/**
 * The running build against the newest checked release: current when its Stand is the release's.
 * A build from uncommitted changes, without git, or without any checked release is „unbekannt“ —
 * never „aktuell“.
 */
export function aktualitaet(laufend: string, neuesterStand: string | undefined): Aktualitaet {
  if (!neuesterStand || !/^[0-9a-f]{7,40}$/.test(laufend)) return 'unbekannt';
  return laufend === neuesterStand ? 'aktuell' : 'nicht-aktuell';
}
