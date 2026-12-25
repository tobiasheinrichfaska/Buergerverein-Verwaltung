// The package of the exchange server (#20a, `docs/ergebnisse/abgleich-verdrahtung.md`): what a device hands
// to `POST /pakete` for one transaction and what it puts on `PUT /dokumente/<id>` for its content blocks.
//
// * The club key (`Vereinsschluessel`) is a random 256-bit key that never reaches the server; two keys are
//   derived from it (HKDF): one for AES-GCM, one for HMAC.
// * The package is the envelope `{f, kopf, bloecke}` (the signed head of the transaction as text, a small
//   transaction whole, and the ids of the block documents), packed and sealed. The blocks are documents:
//   each content block is packed, sealed and laid on the server under the SHA-256 of its ciphertext; the
//   server checks that id itself. The ids of the blocks stand only in the sealed envelope, so the server
//   learns neither which document belongs to which transaction nor what is in them.
// * Sealing is deterministic (SIV style: the IV is an HMAC of the place and the content): the same
//   transaction gives byte-identical packages and documents. A repeated upload after a break therefore
//   meets the server's „same block, same number“ rule and never makes a second package. Equal content
//   gives equal ciphertext, nothing else is revealed; every part of a transaction carries a random salt.
// * The package signature is made by the sending device over the SHA-256 of the sealed bytes; it is stored
//   unchanged by the server and checked by the receiving devices against the sending device's key.
// Pure functions over WebCrypto; compression and the signer are injected.
import { fromBase64url } from '../echtheit/base64url';
import { SIGNATUR_ALGO, oeffentlichImportieren } from '../echtheit/geraetecode';
import { SERVER_GRENZEN } from '../server/protokoll';
import { sha256Bytes } from '../sha256';
import type { Packer } from './vollstand';
import {
  VorgangFehler,
  vorgangBlockLesen,
  vorgangBlockText,
  vorgangKopfText,
  type GelesenerBlock,
  type Vorgang,
  type VorgangSignierer,
} from './vorgang';

export const PAKET_FORMAT = 'bv-paket:1';
const SIGNATUR_KOPF = 'bv-paket-signatur:1\n';
/** What an envelope or a block may unpack to (checked while unpacking). */
const PAKET_MAX_ENTPACKT = 4 * 1024 * 1024;
const BLOCK_MAX_ENTPACKT = 2 * 1024 * 1024;

export class PaketFehler extends Error {}

const UTF8 = new TextEncoder();
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const HEX64 = /^[0-9a-f]{64}$/;

/** SHA-256 as lower-case hex, the id of a document on the server. */
export const dokumentKennung = (bytes: Uint8Array): string => hex(sha256Bytes(bytes));

// ---- the club key --------------------------------------------------------------------------------

export interface Vereinsschluessel {
  readonly aes: CryptoKey;
  readonly mac: CryptoKey;
}

/** A new random club key as raw bytes (32). */
export const vereinsschluesselRoh = (): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(32)) as Uint8Array;

/** Derives the usable keys from the raw bytes (non-extractable). */
export async function vereinsschluesselAus(roh: Uint8Array): Promise<Vereinsschluessel> {
  if (roh.length !== 32) throw new PaketFehler('Der Vereinsschlüssel hat nicht 32 Byte.');
  const basis = await crypto.subtle.importKey('raw', new Uint8Array(roh), 'HKDF', false, [
    'deriveKey',
  ]);
  const ab = (info: string, algo: AesKeyGenParams | HmacKeyGenParams, nutzen: KeyUsage[]) =>
    crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: UTF8.encode(info) },
      basis,
      algo,
      false,
      nutzen,
    );
  return {
    aes: await ab('bv-verein:1:aes', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
    mac: await ab('bv-verein:1:mac', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']),
  };
}

// ---- deterministic sealing -----------------------------------------------------------------------

const zusatz = (verein: string, art: 'paket' | 'block') =>
  UTF8.encode(`${PAKET_FORMAT}|${verein}|${art}`);

async function verschliessen(
  k: Vereinsschluessel,
  verein: string,
  art: 'paket' | 'block',
  klar: Uint8Array,
): Promise<Uint8Array> {
  const z = zusatz(verein, art);
  const eingabe = new Uint8Array(z.length + 1 + klar.length);
  eingabe.set(z, 0);
  eingabe.set(klar, z.length + 1);
  const iv = new Uint8Array(await crypto.subtle.sign('HMAC', k.mac, eingabe)).slice(0, 12);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: z },
      k.aes,
      klar as BufferSource,
    ),
  );
  const aus = new Uint8Array(12 + ct.length);
  aus.set(iv, 0);
  aus.set(ct, 12);
  return aus;
}

async function oeffnen(
  k: Vereinsschluessel,
  verein: string,
  art: 'paket' | 'block',
  stueck: Uint8Array,
): Promise<Uint8Array> {
  if (stueck.length < 12 + 16) throw new PaketFehler('Zu kurz');
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: stueck.slice(0, 12), additionalData: zusatz(verein, art) },
        k.aes,
        stueck.slice(12),
      ),
    );
  } catch {
    throw new PaketFehler('Nicht zu entschlüsseln (anderer Schlüssel oder verändert)');
  }
}

// ---- making a package -----------------------------------------------------------------------------

export interface PaketOptionen {
  readonly verein: string;
  readonly schluessel: Vereinsschluessel;
  readonly packer: Packer;
  readonly signierer: VorgangSignierer;
}

export interface PaketAusgang {
  /** The package block for `POST /pakete`. */
  readonly bytes: Uint8Array;
  /** Signature of the sending device over the package (base64url, raw r‖s). */
  readonly signatur: string;
  /** The content blocks as documents (empty for a small transaction); upload these FIRST. */
  readonly bloecke: readonly { readonly kennung: string; readonly bytes: Uint8Array }[];
}

/** Packs and seals a complete, signed transaction: envelope as package, content blocks as documents. */
export async function paketErzeugen(v: Vorgang, o: PaketOptionen): Promise<PaketAusgang> {
  if (v.signatur === undefined) throw new PaketFehler('Der Vorgang ist nicht unterschrieben.');
  const bloecke: { kennung: string; bytes: Uint8Array }[] = [];
  for (let i = 0; i < (v.kopf.blocks?.length ?? 0); i++) {
    let text: string;
    try {
      text = vorgangBlockText(v, i);
    } catch (e) {
      throw new PaketFehler(e instanceof VorgangFehler ? e.message : String(e));
    }
    const gepackt = await o.packer.packen(UTF8.encode(text));
    const bytes = await verschliessen(o.schluessel, o.verein, 'block', gepackt);
    if (bytes.length > SERVER_GRENZEN.dokumentBytes)
      throw new PaketFehler(`Block ${i + 1} ist für ein Dokument des Servers zu groß`);
    bloecke.push({ kennung: dokumentKennung(bytes), bytes });
  }
  const umschlag = JSON.stringify({
    f: PAKET_FORMAT,
    kopf: vorgangKopfText(v),
    bloecke: bloecke.map((b) => b.kennung),
  });
  const gepackt = await o.packer.packen(UTF8.encode(umschlag));
  const bytes = await verschliessen(o.schluessel, o.verein, 'paket', gepackt);
  if (bytes.length > SERVER_GRENZEN.paketBytes)
    throw new PaketFehler(
      `Das Paket ist mit ${bytes.length} Byte größer als die ${SERVER_GRENZEN.paketBytes} Byte des Servers`,
    );
  const signatur = await o.signierer.signieren(signaturBytes(bytes));
  return { bytes, signatur, bloecke };
}

const signaturBytes = (paket: Uint8Array) => UTF8.encode(SIGNATUR_KOPF + dokumentKennung(paket));

// ---- reading a package ---------------------------------------------------------------------------

export interface PaketInhalt {
  /** The signed head (a small transaction: the whole transaction) as text, for `vorgangLesen`. */
  readonly kopfText: string;
  /** The ids of the block documents, in the order of the head's blocks. */
  readonly bloecke: readonly string[];
}

/** Opens a package block; throws `PaketFehler` for anything that is not exactly an envelope of this club. */
export async function paketOeffnen(
  bytes: Uint8Array,
  o: Omit<PaketOptionen, 'signierer'>,
): Promise<PaketInhalt> {
  const gepackt = await oeffnen(o.schluessel, o.verein, 'paket', bytes);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      await o.packer.entpacken(gepackt, PAKET_MAX_ENTPACKT),
    );
  } catch {
    throw new PaketFehler('Das Paket lässt sich nicht entpacken');
  }
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    throw new PaketFehler('Das Paket ist kein JSON');
  }
  const r = roh as { f?: unknown; kopf?: unknown; bloecke?: unknown } | null;
  if (
    typeof r !== 'object' ||
    r === null ||
    Object.keys(r).length !== 3 ||
    r.f !== PAKET_FORMAT ||
    typeof r.kopf !== 'string' ||
    !Array.isArray(r.bloecke) ||
    r.bloecke.length > 64 ||
    !r.bloecke.every((x) => typeof x === 'string' && HEX64.test(x))
  )
    throw new PaketFehler('Das Paket hat nicht die erwartete Form');
  return { kopfText: r.kopf, bloecke: r.bloecke as string[] };
}

/** Opens a block document: its id must be the SHA-256 of its bytes (the server checks it, a device again). */
export async function blockOeffnen(
  bytes: Uint8Array,
  kennung: string,
  o: Omit<PaketOptionen, 'signierer'>,
): Promise<GelesenerBlock> {
  if (dokumentKennung(bytes) !== kennung)
    throw new PaketFehler('Der Block passt nicht zu seiner Kennung');
  const gepackt = await oeffnen(o.schluessel, o.verein, 'block', bytes);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      await o.packer.entpacken(gepackt, BLOCK_MAX_ENTPACKT),
    );
  } catch {
    throw new PaketFehler('Der Block lässt sich nicht entpacken');
  }
  try {
    return vorgangBlockLesen(text);
  } catch (e) {
    throw new PaketFehler(`Block nicht lesbar: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Does the package signature fit the sending device's public key (base64url point)? */
export async function paketSignaturPruefen(
  bytes: Uint8Array,
  signatur: string,
  punkt: string,
): Promise<boolean> {
  const key = await oeffentlichImportieren(punkt, 'signatur');
  if (key === undefined) return false;
  try {
    return await crypto.subtle.verify(
      { name: SIGNATUR_ALGO.name, hash: 'SHA-256' },
      key,
      fromBase64url(signatur),
      signaturBytes(bytes) as BufferSource,
    );
  } catch {
    return false;
  }
}
