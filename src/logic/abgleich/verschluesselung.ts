// Encrypting the exchange file with a passphrase: PBKDF2 (SHA-256) → AES-GCM 256, Web Crypto only.
// The wrapper is JSON `bv-austausch-verschluesselt:1`; a wrong passphrase and a damaged file are
// indistinguishable by design (AES-GCM authenticates), so both give one clear message.
import { AustauschFehler } from './austausch';

export const VERSCHLUESSELT_FORMAT = 'bv-austausch-verschluesselt:1';
const ITERATIONEN = 250_000;
const ITERATIONEN_MIN = 100_000;
const ITERATIONEN_MAX = 2_000_000;

const alsBase64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
function vonBase64(s: string, wo: string): Uint8Array<ArrayBuffer> {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    throw new AustauschFehler(`Verschlüsselte Datei unlesbar: ${wo} ist kein Base64`);
  }
}

async function schluessel(pass: string, salz: Uint8Array<ArrayBuffer>, iterationen: number) {
  const roh = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pass),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salz, iterations: iterationen },
    roh,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Is this text an encrypted exchange file? (Only looks at the format mark.) */
export function istVerschluesselt(text: string): boolean {
  try {
    const o: unknown = JSON.parse(text);
    return (
      typeof o === 'object' &&
      o !== null &&
      (o as Record<string, unknown>).format === VERSCHLUESSELT_FORMAT
    );
  } catch {
    return false;
  }
}

/** A file that leaves the device must not hang on a short passphrase (same minimum as the backup). */
export const PASSPHRASE_MIN = 10;

export async function austauschVerschluesseln(
  klartext: string,
  passphrase: string,
): Promise<string> {
  if (passphrase === '') throw new AustauschFehler('Passphrase fehlt');
  if ([...passphrase].length < PASSPHRASE_MIN)
    throw new AustauschFehler(`Die Passphrase braucht mindestens ${PASSPHRASE_MIN} Zeichen`);
  const salz = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await schluessel(passphrase, salz, ITERATIONEN);
  const daten = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(klartext)),
  );
  return JSON.stringify({
    format: VERSCHLUESSELT_FORMAT,
    iterationen: ITERATIONEN,
    salz: alsBase64(salz),
    iv: alsBase64(iv),
    daten: alsBase64(daten),
  });
}

export async function austauschEntschluesseln(text: string, passphrase: string): Promise<string> {
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    throw new AustauschFehler('Verschlüsselte Datei unlesbar: kein JSON');
  }
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh))
    throw new AustauschFehler('Verschlüsselte Datei unlesbar: kein Objekt');
  const o = roh as Record<string, unknown>;
  for (const k of Object.keys(o))
    if (!['format', 'iterationen', 'salz', 'iv', 'daten'].includes(k))
      throw new AustauschFehler(`Verschlüsselte Datei unlesbar: unbekanntes Feld „${k}“`);
  if (o.format !== VERSCHLUESSELT_FORMAT)
    throw new AustauschFehler('Verschlüsselte Datei unlesbar: anderes Format');
  const it = o.iterationen;
  if (
    typeof it !== 'number' ||
    !Number.isInteger(it) ||
    it < ITERATIONEN_MIN ||
    it > ITERATIONEN_MAX
  )
    throw new AustauschFehler('Verschlüsselte Datei unlesbar: Iterationszahl ungültig');
  for (const k of ['salz', 'iv', 'daten'])
    if (typeof o[k] !== 'string')
      throw new AustauschFehler(`Verschlüsselte Datei unlesbar: „${k}“ ist kein Text`);
  const salz = vonBase64(o.salz as string, 'salz');
  const iv = vonBase64(o.iv as string, 'iv');
  const daten = vonBase64(o.daten as string, 'daten');
  if (salz.length !== 16 || iv.length !== 12)
    throw new AustauschFehler('Verschlüsselte Datei unlesbar: Salz oder IV hat falsche Länge');
  if (passphrase === '') throw new AustauschFehler('Passphrase fehlt');
  try {
    const key = await schluessel(passphrase, salz, it);
    const klar = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, daten);
    return new TextDecoder().decode(klar);
  } catch {
    throw new AustauschFehler(
      'Entschlüsseln fehlgeschlagen: falsche Passphrase oder beschädigte Datei',
    );
  }
}
