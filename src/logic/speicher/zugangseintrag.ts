// A passphrase-sealed entry (a user's key ring entry in the format of `bv-bund:1`): `eintragErzeugen` seals
// 32 bytes (here: the club access, `vereinsNutzlast`) with a key derived from the passphrase (PBKDF2-SHA-256
// → AES-GCM, the user's identifier as additional data); `eintragOeffnen` opens it. This is the format of the
// hand-over to the club's server (`bv-verein-zugang:1`, `bundText`, `vereinsNutzlast`); the LOCAL key ring
// of the device is the vault's (`io/tresor`, local-vault in users mode). Pure logic, no storage here.

import { PASSPHRASE_MIN } from '../benutzer/regeln';

export const BUND_RUNDEN = 600_000;
/** Fewest PBKDF2 rounds accepted from files and packets (and written); tests may inject a lower value. */
export const MIN_RUNDEN = 200_000;

export interface BundEintrag {
  readonly kennung: string;
  readonly runden: number;
  readonly salt: Uint8Array;
  readonly iv: Uint8Array;
  /** The sealed bytes, sealed by the passphrase key; the user's identifier is additional data. */
  readonly ct: Uint8Array;
}

export class BundFehler extends Error {}

const zusatz = (kennung: string) => new TextEncoder().encode(`bv-bund:1|${kennung}`);

async function ableiten(passphrase: string, salt: Uint8Array, runden: number): Promise<CryptoKey> {
  const roh = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt), iterations: runden },
    roh,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Seals the 32 bytes `roh` for one user. */
export async function eintragErzeugen(
  kennung: string,
  passphrase: string,
  roh: Uint8Array,
  runden = BUND_RUNDEN,
  minRunden = MIN_RUNDEN,
): Promise<BundEintrag> {
  if (!Number.isInteger(runden) || runden < minRunden) throw new BundFehler('Zu wenige Runden');
  if ([...passphrase].length < PASSPHRASE_MIN)
    throw new BundFehler(`Die Passphrase braucht mindestens ${PASSPHRASE_MIN} Zeichen.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const schluessel = await ableiten(passphrase, salt, runden);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: zusatz(kennung) },
    schluessel,
    new Uint8Array(roh),
  );
  return { kennung, runden, salt, iv, ct: new Uint8Array(ct) };
}

/** The sealed bytes, or `undefined` for a wrong passphrase (or a changed entry). */
export async function eintragOeffnen(
  e: BundEintrag,
  passphrase: string,
  minRunden = MIN_RUNDEN,
): Promise<Uint8Array | undefined> {
  if (!Number.isInteger(e.runden) || e.runden < minRunden) return undefined;
  try {
    const schluessel = await ableiten(passphrase, e.salt, e.runden);
    const klar = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(e.iv), additionalData: zusatz(e.kennung) },
      schluessel,
      new Uint8Array(e.ct),
    );
    return new Uint8Array(klar);
  } catch {
    return undefined;
  }
}

/** Strict check of one entry (as read from text); anything else than exactly this shape throws. */
export function eintragPruefen(x: unknown, minRunden = MIN_RUNDEN): BundEintrag {
  const e = x as Partial<Record<keyof BundEintrag, unknown>> | null;
  if (
    typeof e !== 'object' ||
    e === null ||
    typeof e.kennung !== 'string' ||
    e.kennung === '' ||
    !Number.isInteger(e.runden) ||
    (e.runden as number) < minRunden ||
    !(e.salt instanceof Uint8Array) ||
    e.salt.length !== 16 ||
    !(e.iv instanceof Uint8Array) ||
    e.iv.length !== 12 ||
    !(e.ct instanceof Uint8Array) ||
    e.ct.length < 17
  )
    throw new BundFehler('Der Schlüsseleintrag ist nicht lesbar.');
  return { kennung: e.kennung, runden: e.runden as number, salt: e.salt, iv: e.iv, ct: e.ct };
}
