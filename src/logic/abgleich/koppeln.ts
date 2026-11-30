// Coupling a further device (#20a): a device that already belongs to the club hands the new one what it
// needs to join — the club's id, the server address, an invitation for the server's device list and the
// CLUB KEY. The key never goes to the server: the text `bv-koppeln-verschluesselt:1` is sealed with a
// one-time code (20 characters, 100 bits, shown on the inviting device and typed or read out to the new
// one; PBKDF2-SHA-256 → AES-GCM) and travels by any means (file, QR, messenger) — whoever sees only the text
// cannot read it, and the server sees neither. The new device answers with `bv-koppeln-antwort:2`: its id and
// public keys (no secret), which the inviting device enters into the club's stock as a device object
// (`geraetAnlegen`). The answer travels unprotected, so its check code is never taken from it: both devices
// compute `kopplungsPruefcode` over every field of the answer, the inviting device shows its own result
// BEFORE admitting and admits only the code the person confirmed (R7B-1).
import { base64url, fromBase64url } from '../echtheit/base64url';
import { istPunkt } from '../echtheit/geraetecode';
import { epochePruefwert } from './epochen';

export const KOPPELN_FORMAT = 'bv-koppeln:1';
export const KOPPELN_VERSCHLUESSELT = 'bv-koppeln-verschluesselt:1';
export const KOPPELN_ANTWORT = 'bv-koppeln-antwort:2';
const KOPPELN_ANTWORT_ALT = 'bv-koppeln-antwort:1';
const PRUEFCODE_ZWECK = 'bv-koppeln-pruefcode:2';
export const KOPPELN_RUNDEN = 200_000;
/** Fewest PBKDF2 rounds accepted when reading (and written); tests may inject a lower value. */
export const RUNDEN_MIN = 200_000;
/** Crockford's base32: no I, L, O, U. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export class KoppelnFehler extends Error {}

export interface Kopplung {
  readonly verein: string;
  /** The server address (`https://…` or a path like `/api`). */
  readonly adresse: string;
  /** The server's invitation code (32 hex), valid 7 days, once. */
  readonly einladung: string;
  /** The club key, raw, base64url. */
  readonly vereinsschluessel: string;
  /** Device time of the invitation (display). */
  readonly erzeugtAm: string;
  /** The user the new device is for (the identifier it logs in with); the new device checks it. */
  readonly benutzer?: string;
  /** The blocked device the new one replaces („unblocking“ = a new device id). */
  readonly ersetzt?: string;
  /**
   * The signing keys of the devices the inviting device knows: the new device checks full states and
   * marks with them before it has any stock of its own (sealed by the one-time code like the rest).
   */
  readonly geraete?: readonly { readonly kennung: string; readonly signaturSchluessel: string }[];
  /**
   * The keys of the later key epochs the inviting device holds (key change after a block), raw base64url
   * with their check values; `vereinsschluessel` stays the founding key (epoch 0).
   */
  readonly epochen?: readonly {
    readonly epoche: number;
    readonly schluessel: string;
    readonly pruefwert: string;
  }[];
}

export const KOPPELN_MAX_GERAETE = 200;

/** A fresh one-time code: five groups of four characters, `XXXX-XXXX-XXXX-XXXX-XXXX`. */
export function kopplungscodeErzeugen(): string {
  const z = crypto.getRandomValues(new Uint8Array(20));
  const zeichen = [...z].map((b) => ALPHABET[b & 31]);
  const gruppen: string[] = [];
  for (let i = 0; i < 20; i += 4) gruppen.push(zeichen.slice(i, i + 4).join(''));
  return gruppen.join('-');
}

/** The code as typed: case, spaces and dashes do not matter; O reads as 0, I and L as 1. */
export function kopplungscodeNormal(eingabe: string): string {
  return eingabe.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

export const istKopplungscode = (eingabe: string): boolean =>
  /^[0-9A-HJKMNP-TV-Z]{20}$/.test(kopplungscodeNormal(eingabe));

async function schluessel(code: string, salt: Uint8Array, runden: number): Promise<CryptoKey> {
  const roh = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(kopplungscodeNormal(code)),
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

const ADRESSE = /^(\/[A-Za-z0-9._~/-]*|https?:\/\/[^\s]+)$/;
const einladungOk = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);

function kopplungPruefen(k: Kopplung): void {
  if (typeof k.verein !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(k.verein))
    throw new KoppelnFehler('Die Vereinskennung ist ungültig.');
  if (typeof k.adresse !== 'string' || !ADRESSE.test(k.adresse))
    throw new KoppelnFehler('Die Serveradresse ist ungültig.');
  if (!einladungOk(k.einladung)) throw new KoppelnFehler('Die Einladung ist ungültig.');
  let n: number;
  try {
    n = fromBase64url(k.vereinsschluessel).length;
  } catch {
    n = -1;
  }
  if (n !== 32) throw new KoppelnFehler('Der Vereinsschlüssel ist ungültig.');
  if (k.benutzer !== undefined && !/^[^\p{Cc}]{1,64}$/u.test(k.benutzer))
    throw new KoppelnFehler('Der Benutzer der Kopplung ist ungültig.');
  if (k.ersetzt !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(k.ersetzt))
    throw new KoppelnFehler('Das ersetzte Gerät der Kopplung ist ungültig.');
  if (k.geraete !== undefined) {
    if (!Array.isArray(k.geraete) || k.geraete.length > KOPPELN_MAX_GERAETE)
      throw new KoppelnFehler('Die Geräteliste der Kopplung ist ungültig.');
    for (const g of k.geraete)
      if (
        typeof g !== 'object' ||
        g === null ||
        typeof g.kennung !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(g.kennung) ||
        !istPunkt(g.signaturSchluessel)
      )
        throw new KoppelnFehler('Die Geräteliste der Kopplung ist ungültig.');
  }
  if (k.epochen !== undefined) {
    if (!Array.isArray(k.epochen) || k.epochen.length > 10_000)
      throw new KoppelnFehler('Die Schlüsselepochen der Kopplung sind ungültig.');
    for (const e of k.epochen) {
      let laenge = -1;
      try {
        laenge = fromBase64url(e.schluessel).length;
      } catch {
        /* not base64url */
      }
      if (
        typeof e !== 'object' ||
        e === null ||
        !Number.isInteger(e.epoche) ||
        e.epoche < 1 ||
        laenge !== 32 ||
        typeof e.pruefwert !== 'string' ||
        e.pruefwert !== epochePruefwert(k.verein, e.epoche, fromBase64url(e.schluessel))
      )
        throw new KoppelnFehler('Die Schlüsselepochen der Kopplung sind ungültig.');
    }
  }
}

/** Seals the coupling for the one-time code; the result is the text to hand over. */
export async function kopplungVerschluesseln(
  k: Kopplung,
  code: string,
  runden = KOPPELN_RUNDEN,
  minRunden = RUNDEN_MIN,
): Promise<string> {
  kopplungPruefen(k);
  if (!istKopplungscode(code)) throw new KoppelnFehler('Der Kopplungscode ist ungültig.');
  if (!Number.isInteger(runden) || runden < minRunden) throw new KoppelnFehler('Zu wenige Runden');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const klar = new TextEncoder().encode(JSON.stringify({ format: KOPPELN_FORMAT, ...k }));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(KOPPELN_VERSCHLUESSELT) },
      await schluessel(code, salt, runden),
      klar,
    ),
  );
  return JSON.stringify({
    format: KOPPELN_VERSCHLUESSELT,
    runden,
    salt: base64url(salt),
    iv: base64url(iv),
    ct: base64url(ct),
  });
}

/** Opens the text with the code; a wrong code and a changed text are told apart from nothing: `undefined`. */
export async function kopplungOeffnen(
  text: string,
  code: string,
  minRunden = RUNDEN_MIN,
): Promise<Kopplung | undefined> {
  let roh: unknown;
  try {
    roh = JSON.parse(text.trim());
  } catch {
    throw new KoppelnFehler('Das ist keine Kopplung.');
  }
  const o = roh as Record<string, unknown> | null;
  if (
    typeof o !== 'object' ||
    o === null ||
    o.format !== KOPPELN_VERSCHLUESSELT ||
    !Number.isInteger(o.runden) ||
    (o.runden as number) < minRunden ||
    (o.runden as number) > 5_000_000 ||
    typeof o.salt !== 'string' ||
    typeof o.iv !== 'string' ||
    typeof o.ct !== 'string'
  )
    throw new KoppelnFehler('Das ist keine Kopplung.');
  if (!istKopplungscode(code)) return undefined;
  try {
    const klar = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64url(o.iv),
        additionalData: new TextEncoder().encode(KOPPELN_VERSCHLUESSELT),
      },
      await schluessel(code, fromBase64url(o.salt), o.runden as number),
      fromBase64url(o.ct),
    );
    const k = JSON.parse(new TextDecoder().decode(klar)) as Record<string, unknown>;
    if (k.format !== KOPPELN_FORMAT) return undefined;
    const aus: Kopplung = {
      verein: k.verein as string,
      adresse: k.adresse as string,
      einladung: k.einladung as string,
      vereinsschluessel: k.vereinsschluessel as string,
      erzeugtAm: k.erzeugtAm as string,
      ...(k.benutzer !== undefined ? { benutzer: k.benutzer as string } : {}),
      ...(k.ersetzt !== undefined ? { ersetzt: k.ersetzt as string } : {}),
      ...(k.geraete !== undefined
        ? { geraete: k.geraete as NonNullable<Kopplung['geraete']> }
        : {}),
      ...(k.epochen !== undefined
        ? { epochen: k.epochen as NonNullable<Kopplung['epochen']> }
        : {}),
    };
    kopplungPruefen(aus);
    return aus;
  } catch {
    return undefined;
  }
}

// ---- the new device's answer ---------------------------------------------------------------------

/** What the new device tells the inviting one: who it is, with public keys only. */
export interface Antwort {
  /** The id the server knows the device by (32 hex); it is also the device id in the club's transactions. */
  readonly geraetId: string;
  readonly name: string;
  readonly signaturSchluessel: string;
  readonly tauschSchluessel: string;
  /** `kopplungsPruefcode` of the other fields; a reader recomputes it and never trusts it. */
  readonly pruefcode: string;
  readonly verein: string;
}

export type AntwortDaten = Omit<Antwort, 'pruefcode'>;

/**
 * The check code both people compare: SHA-256 over every field of the answer (club, server id, name, both
 * public keys), the first 16 bytes as 32 hex characters (128 bits). Changing any field changes the code.
 */
export async function kopplungsPruefcode(a: AntwortDaten): Promise<string> {
  const daten = new TextEncoder().encode(
    JSON.stringify([
      PRUEFCODE_ZWECK,
      a.verein,
      a.geraetId,
      a.name,
      a.signaturSchluessel,
      a.tauschSchluessel,
    ]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
  return [...hash.subarray(0, 16)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** The code as people read it: eight groups of four. */
export const pruefcodeAnzeige = (code: string): string =>
  code.replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ');

const pruefcodeNormal = (code: string): string => code.replace(/[\s-]/g, '').toLowerCase();

/** The answer text; its check code is computed here, never passed in. */
export async function antwortText(a: AntwortDaten): Promise<string> {
  const d: AntwortDaten = {
    geraetId: a.geraetId,
    name: a.name,
    signaturSchluessel: a.signaturSchluessel,
    tauschSchluessel: a.tauschSchluessel,
    verein: a.verein,
  };
  return JSON.stringify({ format: KOPPELN_ANTWORT, ...d, pruefcode: await kopplungsPruefcode(d) });
}

/**
 * Reads an answer strictly and recomputes its check code; an answer whose code does not fit its keys and
 * ids is refused (changed on the way). The returned `pruefcode` is always the computed one.
 */
export async function antwortLesen(text: string): Promise<Antwort> {
  let roh: unknown;
  try {
    roh = JSON.parse(text.trim());
  } catch {
    throw new KoppelnFehler('Das ist keine Antwort eines neuen Geräts.');
  }
  const o = roh as Record<string, unknown> | null;
  if (typeof o === 'object' && o !== null && o.format === KOPPELN_ANTWORT_ALT)
    throw new KoppelnFehler(
      'Diese Antwort stammt von einer älteren Version. Bitte beide Geräte auf die neue Version bringen und neu koppeln.',
    );
  if (typeof o !== 'object' || o === null || o.format !== KOPPELN_ANTWORT)
    throw new KoppelnFehler('Das ist keine Antwort eines neuen Geräts.');
  const erlaubt = [
    'format',
    'geraetId',
    'name',
    'signaturSchluessel',
    'tauschSchluessel',
    'pruefcode',
    'verein',
  ];
  if (Object.keys(o).some((k) => !erlaubt.includes(k)))
    throw new KoppelnFehler('Die Antwort enthält unbekannte Angaben.');
  if (typeof o.geraetId !== 'string' || !/^[0-9a-f]{32}$/.test(o.geraetId))
    throw new KoppelnFehler('Die Gerätekennung der Antwort ist ungültig.');
  if (typeof o.name !== 'string' || o.name.trim() === '' || o.name.length > 64)
    throw new KoppelnFehler('Der Gerätename der Antwort ist ungültig.');
  if (
    !istPunkt(o.signaturSchluessel) ||
    !istPunkt(o.tauschSchluessel) ||
    o.signaturSchluessel === o.tauschSchluessel
  )
    throw new KoppelnFehler('Die Schlüssel der Antwort sind ungültig.');
  if (typeof o.pruefcode !== 'string' || !/^[0-9a-f]{32}$/.test(o.pruefcode))
    throw new KoppelnFehler('Der Prüfcode der Antwort ist ungültig.');
  if (typeof o.verein !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(o.verein))
    throw new KoppelnFehler('Die Vereinskennung der Antwort ist ungültig.');
  const d: AntwortDaten = {
    geraetId: o.geraetId,
    name: o.name,
    signaturSchluessel: o.signaturSchluessel,
    tauschSchluessel: o.tauschSchluessel,
    verein: o.verein,
  };
  const pruefcode = await kopplungsPruefcode(d);
  if (pruefcode !== o.pruefcode)
    throw new KoppelnFehler(
      'Der Prüfcode passt nicht zu den Schlüsseln der Antwort: Sie wurde unterwegs verändert. Das Gerät wird nicht aufgenommen.',
    );
  return { ...d, pruefcode };
}

/**
 * Admitting needs the code the person compared with the new device's screen: `true` only when the
 * confirmed code is the one computed from the answer.
 */
export function pruefcodeBestaetigt(a: Antwort, bestaetigt: string): boolean {
  return pruefcodeNormal(bestaetigt) === a.pruefcode;
}
