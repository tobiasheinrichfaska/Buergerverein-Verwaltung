// Device code and fingerprint of the exchange file's authenticity check. The procedure is taken over
// from the the original app (same author, same licence): `src/logic/krypto/{schluessel,bekanntschaft}.ts`
// there — per device an ECDSA P-256 signing pair and an ECDH P-256 key-agreement pair, devices get to
// know each other through a code (id, name, both public keys) and compare a check code. Here the code
// is text/file (`bv-geraet:1`), not a QR code.
import { base64url, fromBase64url } from './base64url';

export const GERAETECODE_FORMAT = 'bv-geraet:1';
export const SIGNATUR_ALGO = { name: 'ECDSA', namedCurve: 'P-256' } as const;
export const TAUSCH_ALGO = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** What a device shows another one: id, name and the public halves of both keys. */
export interface Geraetecode {
  readonly kennung: string;
  readonly name: string;
  /** ECDSA P-256 public key as an uncompressed point (65 bytes), base64url. */
  readonly signaturSchluessel: string;
  /** ECDH P-256 public key as an uncompressed point (65 bytes), base64url. */
  readonly tauschSchluessel: string;
}

export class GeraetecodeFehler extends Error {}

const KENNUNG = /^[A-Za-z0-9_-]{1,64}$/;

export const namePasst = (n: unknown): n is string =>
  typeof n === 'string' && n.trim() === n && n.length >= 1 && n.length <= 64 && !/\p{Cc}/u.test(n);

/** A P-256 point as it travels: 65 bytes, uncompressed (first byte 4). */
export function istPunkt(t: unknown): t is string {
  if (typeof t !== 'string' || t.length !== 87) return false;
  try {
    const b = fromBase64url(t);
    // canonical spelling only: one key, one string (fingerprints and comparisons are on strings)
    return b.length === 65 && b[0] === 4 && base64url(b) === t;
  } catch {
    return false;
  }
}

/** Imports a public key; `undefined` when the point is not on the curve. */
export async function oeffentlichImportieren(
  punkt: string,
  art: 'signatur' | 'tausch',
): Promise<CryptoKey | undefined> {
  if (!istPunkt(punkt)) return undefined;
  try {
    return await crypto.subtle.importKey(
      'raw',
      fromBase64url(punkt),
      art === 'signatur' ? SIGNATUR_ALGO : TAUSCH_ALGO,
      true,
      art === 'signatur' ? ['verify'] : [],
    );
  } catch {
    return undefined;
  }
}

export interface Schluesselpaare {
  readonly signieren: CryptoKeyPair;
  readonly tauschen: CryptoKeyPair;
}

/** Makes a device's two key pairs; the secret halves are not extractable. */
export async function schluesselErzeugen(): Promise<Schluesselpaare> {
  const signieren = await crypto.subtle.generateKey(SIGNATUR_ALGO, false, ['sign', 'verify']);
  const tauschen = await crypto.subtle.generateKey(TAUSCH_ALGO, false, ['deriveBits']);
  return { signieren, tauschen };
}

const punktVon = async (k: CryptoKey) =>
  base64url(new Uint8Array(await crypto.subtle.exportKey('raw', k)));

/** The device code from keys made here. */
export async function geraetecodeAus(
  kennung: string,
  name: string,
  paare: Schluesselpaare,
): Promise<Geraetecode> {
  if (!KENNUNG.test(kennung)) throw new GeraetecodeFehler('Gerätekennung ungültig');
  if (!namePasst(name)) throw new GeraetecodeFehler('Gerätename ungültig (1–64 Zeichen)');
  return {
    kennung,
    name,
    signaturSchluessel: await punktVon(paare.signieren.publicKey),
    tauschSchluessel: await punktVon(paare.tauschen.publicKey),
  };
}

export const geraetecodeText = (c: Geraetecode): string =>
  JSON.stringify({
    m: GERAETECODE_FORMAT,
    kennung: c.kennung,
    name: c.name,
    sig: c.signaturSchluessel,
    dh: c.tauschSchluessel,
  });

/** Reads a pasted or loaded device code strictly (both keys must be points on the curve). */
export async function geraetecodeLesen(text: string): Promise<Geraetecode> {
  let roh: unknown;
  try {
    roh = JSON.parse(text.trim());
  } catch {
    throw new GeraetecodeFehler('Gerätecode unlesbar: kein JSON');
  }
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh))
    throw new GeraetecodeFehler('Gerätecode unlesbar: kein Objekt');
  const o = roh as Record<string, unknown>;
  for (const k of Object.keys(o))
    if (!['m', 'kennung', 'name', 'sig', 'dh'].includes(k))
      throw new GeraetecodeFehler(`Gerätecode unlesbar: unbekanntes Feld „${k}“`);
  if (o.m !== GERAETECODE_FORMAT) throw new GeraetecodeFehler('Das ist kein Gerätecode (Format)');
  const { kennung, name, sig, dh } = o;
  if (typeof kennung !== 'string' || !KENNUNG.test(kennung))
    throw new GeraetecodeFehler('Gerätecode unlesbar: Kennung ungültig');
  if (!namePasst(name)) throw new GeraetecodeFehler('Gerätecode unlesbar: Name ungültig');
  if (!istPunkt(sig) || !istPunkt(dh) || sig === dh)
    throw new GeraetecodeFehler('Gerätecode unlesbar: Schlüssel ungültig');
  if (
    !(await oeffentlichImportieren(sig, 'signatur')) ||
    !(await oeffentlichImportieren(dh, 'tausch'))
  )
    throw new GeraetecodeFehler('Gerätecode unlesbar: Schlüssel ist kein Punkt der Kurve');
  return { kennung, name, signaturSchluessel: sig, tauschSchluessel: dh };
}

/**
 * The check code: SHA-256 over id and both public keys (not the name, which may be renamed), the
 * first 16 bytes in eight groups of four hex characters — compared aloud or on two screens.
 */
export async function fingerabdruck(
  c: Pick<Geraetecode, 'kennung' | 'signaturSchluessel' | 'tauschSchluessel'>,
): Promise<string> {
  const daten = new TextEncoder().encode(
    `${GERAETECODE_FORMAT}|${c.kennung}|${c.signaturSchluessel}|${c.tauschSchluessel}`,
  );
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
  const hex = [...hash.subarray(0, 16)].map((x) => x.toString(16).padStart(2, '0')).join('');
  return hex.replace(/(.{4})(?=.)/g, '$1 ');
}
