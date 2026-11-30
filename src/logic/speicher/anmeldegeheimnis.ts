// The login secret for the club's server (F', key hand-over „Weg A“): derived from the passphrase and the user's
// name, apart from the key that wraps the data key (that one has its own random salt, `schluesselbund.ts`).
// The server keeps only a hash of this secret and hands out the user's wrapped data key to a correct login; it
// never sees the passphrase and cannot unwrap the data key with what it knows.
import { base64url } from '../echtheit/base64url';

export const LOGIN_RUNDEN = 600_000;

const utf8 = (t: string) => new TextEncoder().encode(t);

/** 256 bits as 43 base64url characters (what `POST /benutzer/anmelden` takes as `auth`). */
export async function anmeldegeheimnis(
  passphrase: string,
  benutzer: string,
  runden = LOGIN_RUNDEN,
): Promise<string> {
  if (!Number.isInteger(runden) || runden < 1_000) throw new RangeError('Zu wenige Runden');
  const roh = await crypto.subtle.importKey(
    'raw',
    utf8(passphrase.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: utf8(`bv-login:1|${benutzer.normalize('NFC')}`),
      iterations: runden,
    },
    roh,
    256,
  );
  return base64url(new Uint8Array(bits));
}
