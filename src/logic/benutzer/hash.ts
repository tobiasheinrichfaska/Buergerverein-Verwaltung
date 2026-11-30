// Passphrase hashing: PBKDF2-SHA-256 (Web Crypto), random salt, constant-time comparison.
// The stored form is `pbkdf2-sha256$<rounds>$<salt base64>$<hash base64>`; the rounds are part of it,
// so they can be raised later without invalidating old hashes.

export const RUNDEN = 210_000;
const KENNUNG = 'pbkdf2-sha256';
const SALZ_BYTES = 16;
const HASH_BYTES = 32;

const nachBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const vonBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function ableiten(passphrase: string, salz: Uint8Array, runden: number, bytes: number) {
  const schluessel = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salz as BufferSource, iterations: runden },
    schluessel,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

/** Compares in time that depends on the length only, never on where the bytes differ. */
export function gleichInKonstanterZeit(a: Uint8Array, b: Uint8Array): boolean {
  let unterschied = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) unterschied |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return unterschied === 0;
}

/** Upper bound for the rounds of a stored hash (a larger value would only hang the login). */
const MAX_RUNDEN = 10_000_000;

export async function hashErzeugen(passphrase: string): Promise<string> {
  const salz = crypto.getRandomValues(new Uint8Array(SALZ_BYTES));
  const hash = await ableiten(passphrase, salz, RUNDEN, HASH_BYTES);
  return `${KENNUNG}$${RUNDEN}$${nachBase64(salz)}$${nachBase64(hash)}`;
}

/** `false` for a wrong passphrase and for a stored value that is not a hash of this kind. */
export async function hashPruefen(passphrase: string, gespeichert: string): Promise<boolean> {
  const teile = gespeichert.split('$');
  if (teile.length !== 4 || teile[0] !== KENNUNG) return false;
  const runden = Number(teile[1]);
  if (!Number.isInteger(runden) || runden < 1 || runden > MAX_RUNDEN) return false;
  try {
    const salz = vonBase64(teile[2] ?? '');
    const soll = vonBase64(teile[3] ?? '');
    // the shape of what hashErzeugen makes: nothing shorter is accepted as a stored hash
    if (salz.length !== SALZ_BYTES || soll.length !== HASH_BYTES) return false;
    const ist = await ableiten(passphrase, salz, runden, soll.length);
    return gleichInKonstanterZeit(ist, soll);
  } catch {
    return false;
  }
}

/** Whether a stored value has the shape of a hash made here (for loading the user list). */
export function istHash(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const t = s.split('$');
  const runden = Number(t[1]);
  return (
    t.length === 4 &&
    t[0] === KENNUNG &&
    Number.isInteger(runden) &&
    runden >= 1 &&
    runden <= MAX_RUNDEN &&
    (t[3] ?? '') !== ''
  );
}
