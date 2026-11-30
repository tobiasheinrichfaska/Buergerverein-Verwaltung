// What the club's server keeps for a user besides the login secret (F', key hand-over „Weg A“): the club's access
// (club id and the founding club key), sealed with the user's passphrase like a key ring entry
// (`bundText.ts`). With it a device that deleted its data (10 days without contact) or a new device can read the
// protocol again after a login. The server sees only the sealed text. Later key epochs are not in it: a device
// gets them from its envelope in the stock. Pure logic; strict reader.
import { base64url, fromBase64url } from '../echtheit/base64url';
import { BUND_BYTES } from '../server/protokoll';
import { bundEintragAlsText, bundEintragAusText } from './bundText';
import { BundFehler, eintragErzeugen, eintragOeffnen } from './zugangseintrag';

const FORMAT = 'bv-verein-zugang:1';

export interface VereinsNutzlast {
  readonly verein: string;
  /** The founding club key, raw 32 bytes. */
  readonly schluessel: Uint8Array;
}

const utf8 = new TextEncoder();

export function nutzlastBytes(n: VereinsNutzlast): Uint8Array {
  if (n.schluessel.length !== 32) throw new BundFehler('Der Vereinsschlüssel hat nicht 32 Bytes.');
  return utf8.encode(
    JSON.stringify({ f: FORMAT, verein: n.verein, schluessel: base64url(n.schluessel) }),
  );
}

/** `undefined` when the bytes are not exactly this shape (e.g. a bare data key from another version). */
export function nutzlastLesen(bytes: Uint8Array): VereinsNutzlast | undefined {
  try {
    const o: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (typeof o !== 'object' || o === null) return undefined;
    const x = o as Record<string, unknown>;
    if (x.f !== FORMAT || typeof x.verein !== 'string' || typeof x.schluessel !== 'string')
      return undefined;
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(x.verein)) return undefined;
    const schluessel = fromBase64url(x.schluessel);
    return schluessel.length === 32 ? { verein: x.verein, schluessel } : undefined;
  } catch {
    return undefined;
  }
}

/** The text the server stores as the user's `bund`: the club's access sealed with the passphrase. */
export async function serverBundErzeugen(
  kennung: string,
  passphrase: string,
  n: VereinsNutzlast,
  runden?: number,
  minRunden?: number,
): Promise<string> {
  const e = await eintragErzeugen(kennung, passphrase, nutzlastBytes(n), runden, minRunden);
  const text = bundEintragAlsText(e);
  if (text.length > BUND_BYTES)
    throw new BundFehler('Der Schlüsseleintrag ist für den Server zu groß.');
  return text;
}

export type BundOeffnen =
  | { readonly art: 'ok'; readonly nutzlast: VereinsNutzlast }
  | { readonly art: 'falsch' }
  | { readonly art: 'ohne-zugang' };

/** Opens the text from the server with the passphrase. */
export async function serverBundOeffnen(
  text: string,
  passphrase: string,
  minRunden?: number,
): Promise<BundOeffnen> {
  const e = bundEintragAusText(text, minRunden);
  const klar = await eintragOeffnen(e, passphrase, minRunden);
  if (!klar) return { art: 'falsch' };
  const n = nutzlastLesen(klar);
  return n ? { art: 'ok', nutzlast: n } : { art: 'ohne-zugang' };
}
