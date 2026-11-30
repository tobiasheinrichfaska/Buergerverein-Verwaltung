// The backup file: the whole stock (`bv-stand:1`) encrypted with a passphrase —
// PBKDF2-SHA-256 (many rounds, random salt) gives an AES-GCM key. The file is JSON text with the
// parameters in the clear and the encrypted stock as base64; the header is bound to the cipher as
// additional data, so a changed header fails like a wrong passphrase. Read strictly.
import {
  fuellstand,
  istKennung,
  kennungVon,
  MAX_DATEI_BYTES,
  megabyte,
  type Fuellstand,
} from '../dokumente/datei';
import { dokumentliste } from '../dokumente/dokumente';
import type { Tag } from '../modell/typen';
import { jetzt } from '../zeit';
import { standLesen, standText, StandFehler, type Vereinsstand } from './vereinsstand';

export const SICHERUNG_FORMAT = 'bv-sicherung:1';
/** Rounds used for new files (OWASP 2023: 600 000; never below 210 000). */
export const RUNDEN = 600_000;
export const RUNDEN_MIN = 210_000;
const RUNDEN_MAX = 10_000_000;
export const PASSPHRASE_MIN = 10;

export class SicherungFehler extends Error {}

/**
 * SPE-6: the document files a backup may carry in total. The file is one string of about 1.8 times their size,
 * and Chrome/Edge stop at about 536 million characters (around 290 MB of files); below that with a margin.
 */
export const SICHERUNG_DATEIEN_MAX_BYTES = 250 * 1024 * 1024;

/** The message when the files are too large for a backup with files; `undefined` when they fit. */
export function dateienZuGross(bytes: number): string | undefined {
  if (bytes <= SICHERUNG_DATEIEN_MAX_BYTES) return undefined;
  return `Die Dokumentdateien sind zusammen ${megabyte(bytes)} groß; mit Dateien geht eine Sicherung nur bis ${megabyte(SICHERUNG_DATEIEN_MAX_BYTES)} (eine größere Datei kann der Browser nicht schreiben oder nicht wieder lesen). Bitte ohne Dateien sichern.`;
}

export interface Sicherungsdatei {
  readonly format: typeof SICHERUNG_FORMAT;
  readonly kdf: 'PBKDF2-SHA-256';
  readonly runden: number;
  readonly salt: string;
  readonly iv: string;
  readonly ct: string;
}

/** A document file in a backup: its identifier (SHA-256 of the bytes) and the bytes. */
export interface SicherungsDatei {
  readonly kennung: string;
  readonly bytes: Uint8Array;
}

/** What a backup holds beside the stock. `meldungen` name files that were left out and why. */
export interface Sicherungsinhalt {
  readonly stand: Vereinsstand;
  readonly dateien: readonly SicherungsDatei[];
  readonly meldungen: readonly string[];
}

// Encrypted content with files: `{ inhalt: 'bv-sicherung-inhalt:1', stand: <stock text>, dateien }`.
// A file without it holds the stock text directly (older files, and new ones without files).
const INHALT = 'bv-sicherung-inhalt:1';

export interface Eckdaten {
  readonly datei: string;
  readonly sicherungAm: string;
  readonly uebernommenAm: string;
  readonly personen: number;
  readonly objekte: number;
}

const zusatz = (runden: number) =>
  new TextEncoder().encode(`${SICHERUNG_FORMAT}|PBKDF2-SHA-256|${runden}`);

function nachBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function vonBase64(t: string, wo: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t) || t.length % 4 !== 0)
    throw new SicherungFehler(`Sicherungsdatei beschädigt: ${wo} ist kein Base64`);
  const s = atob(t);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

async function schluessel(passphrase: string, salt: Uint8Array, runden: number) {
  const roh = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFKC')),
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

/** The stock as the text of a backup file. `runden` only differs from the default in tests. */
export async function sicherungVerschluesseln(
  stand: Vereinsstand,
  passphrase: string,
  runden = RUNDEN,
  dateien?: readonly SicherungsDatei[],
): Promise<string> {
  if (passphrase.length < PASSPHRASE_MIN)
    throw new SicherungFehler(`Passphrase zu kurz (mindestens ${PASSPHRASE_MIN} Zeichen)`);
  if (runden < RUNDEN_MIN) throw new SicherungFehler('Zu wenige Runden');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let klar = standText(stand);
  if (dateien !== undefined) {
    const liste: { kennung: string; daten: string }[] = [];
    // SPE-6: refused before any file is hashed or encoded
    const groessen = new Map(dateien.map((d) => [d.kennung, d.bytes.length]));
    const zuGross = dateienZuGross([...groessen.values()].reduce((a, b) => a + b, 0));
    if (zuGross !== undefined) throw new SicherungFehler(zuGross);
    const gesehen = new Set<string>();
    for (const d of dateien) {
      // only a content that matches its identifier goes in
      if (!istKennung(d.kennung) || (await kennungVon(d.bytes)) !== d.kennung)
        throw new SicherungFehler(
          `Dokumentdatei ${d.kennung.slice(0, 8)}: Inhalt passt nicht zur Kennung`,
        );
      if (gesehen.has(d.kennung)) continue;
      gesehen.add(d.kennung);
      liste.push({ kennung: d.kennung, daten: nachBase64(d.bytes) });
    }
    klar = JSON.stringify({ inhalt: INHALT, stand: klar, dateien: liste });
  }
  const key = await schluessel(passphrase, salt, runden);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: zusatz(runden) },
    key,
    new TextEncoder().encode(klar),
  );
  const datei: Sicherungsdatei = {
    format: SICHERUNG_FORMAT,
    kdf: 'PBKDF2-SHA-256',
    runden,
    salt: nachBase64(salt),
    iv: nachBase64(iv),
    ct: nachBase64(new Uint8Array(ct)),
  };
  return JSON.stringify(datei);
}

function kopfLesen(textJson: string): Sicherungsdatei {
  let roh: unknown;
  try {
    roh = JSON.parse(textJson);
  } catch {
    throw new SicherungFehler('Das ist keine Sicherungsdatei (kein lesbarer Inhalt)');
  }
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh))
    throw new SicherungFehler('Das ist keine Sicherungsdatei');
  const o = roh as Record<string, unknown>;
  if (typeof o.format !== 'string' || !o.format.startsWith('bv-sicherung:'))
    throw new SicherungFehler('Das ist keine Sicherungsdatei');
  if (o.format !== SICHERUNG_FORMAT)
    throw new SicherungFehler(
      `Version der Sicherungsdatei unbekannt („${o.format}“) – diese App kennt nur ${SICHERUNG_FORMAT}`,
    );
  const erlaubt = ['format', 'kdf', 'runden', 'salt', 'iv', 'ct'];
  for (const k of Object.keys(o))
    if (!erlaubt.includes(k))
      throw new SicherungFehler(`Sicherungsdatei beschädigt: unbekanntes Feld „${k}“`);
  if (o.kdf !== 'PBKDF2-SHA-256')
    throw new SicherungFehler('Sicherungsdatei beschädigt: Schlüsselverfahren unbekannt');
  if (
    typeof o.runden !== 'number' ||
    !Number.isInteger(o.runden) ||
    o.runden < RUNDEN_MIN ||
    o.runden > RUNDEN_MAX
  )
    throw new SicherungFehler('Sicherungsdatei beschädigt: Rundenzahl ungültig');
  for (const k of ['salt', 'iv', 'ct'])
    if (typeof o[k] !== 'string')
      throw new SicherungFehler(`Sicherungsdatei beschädigt: „${k}“ fehlt`);
  return o as unknown as Sicherungsdatei;
}

/**
 * Decrypts and reads a backup file. Throws `SicherungFehler` (message ready to show) for a file of
 * another kind or version, a wrong passphrase or a changed file, and for contents that are not a
 * valid stock.
 */
export async function sicherungEntschluesseln(
  textJson: string,
  passphrase: string,
): Promise<Vereinsstand> {
  return (await sicherungInhaltLesen(textJson, passphrase)).stand;
}

/** Like `sicherungEntschluesseln`, plus the document files (only those whose bytes match their identifier). */
export async function sicherungInhaltLesen(
  textJson: string,
  passphrase: string,
): Promise<Sicherungsinhalt> {
  const d = kopfLesen(textJson);
  const salt = vonBase64(d.salt, 'Salt');
  const iv = vonBase64(d.iv, 'IV');
  const ct = vonBase64(d.ct, 'Inhalt');
  if (salt.length !== 16 || iv.length !== 12 || ct.length < 16)
    throw new SicherungFehler('Sicherungsdatei beschädigt: Längen passen nicht');
  let klar: string;
  try {
    const key = await schluessel(passphrase, salt, d.runden);
    const roh = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: zusatz(d.runden) },
      key,
      ct,
    );
    klar = new TextDecoder('utf-8', { fatal: true }).decode(roh);
  } catch {
    throw new SicherungFehler(
      'Entschlüsseln nicht möglich: falsche Passphrase oder die Datei wurde verändert',
    );
  }
  let standTextKlar = klar;
  let rohDateien: unknown[] = [];
  const umschlag = umschlagLesen(klar);
  if (umschlag) {
    standTextKlar = umschlag.stand;
    rohDateien = umschlag.dateien;
  }
  let stand: Vereinsstand;
  try {
    stand = standLesen(standTextKlar);
  } catch (e) {
    if (e instanceof StandFehler) throw new SicherungFehler(`Sicherung unlesbar: ${e.message}`);
    throw e;
  }
  const dateien: SicherungsDatei[] = [];
  const meldungen: string[] = [];
  const gesehen = new Set<string>();
  for (const r of rohDateien) {
    const o = typeof r === 'object' && r !== null ? (r as Record<string, unknown>) : {};
    const kennung = typeof o.kennung === 'string' ? o.kennung : '';
    const wo = `Dokumentdatei ${kennung.slice(0, 8) || '?'}`;
    try {
      if (!istKennung(kennung) || typeof o.daten !== 'string')
        throw new SicherungFehler('unlesbar');
      const bytes = vonBase64(o.daten, wo);
      if ((await kennungVon(bytes)) !== kennung)
        throw new SicherungFehler('Inhalt passt nicht zur Kennung');
      if (bytes.length === 0 || bytes.length > MAX_DATEI_BYTES)
        throw new SicherungFehler('Größe nicht zulässig');
      if (gesehen.has(kennung)) continue;
      gesehen.add(kennung);
      dateien.push({ kennung, bytes });
    } catch (e) {
      meldungen.push(`${wo} übersprungen: ${meldung(e)}`);
    }
  }
  return { stand, dateien, meldungen };
}

const meldung = (e: unknown) => (e instanceof Error ? e.message : String(e));

function umschlagLesen(klar: string): { stand: string; dateien: unknown[] } | undefined {
  let roh: unknown;
  try {
    roh = JSON.parse(klar);
  } catch {
    return undefined; // standLesen reports it
  }
  if (typeof roh !== 'object' || roh === null) return undefined;
  const o = roh as Record<string, unknown>;
  if (o.inhalt !== INHALT) return undefined;
  if (typeof o.stand !== 'string' || !Array.isArray(o.dateien))
    throw new SicherungFehler('Sicherung unlesbar: Inhalt beschädigt');
  for (const k of Object.keys(o))
    if (!['inhalt', 'stand', 'dateien'].includes(k))
      throw new SicherungFehler(`Sicherung unlesbar: unbekanntes Feld „${k}“`);
  return { stand: o.stand, dateien: o.dateien as unknown[] };
}

/** Identifiers of the document contents the stock names (documents imported from SPG have none). */
export function dokumentKennungen(s: Vereinsstand): string[] {
  const r = new Set<string>();
  for (const o of s.abbildung.bestand.objekte.values()) {
    const k = o.art === 'dokument' ? o.bezug.kennung : undefined;
    if (k !== undefined && istKennung(k)) r.add(k);
  }
  return [...r];
}

/**
 * R5B-2: the contents still needed on a day (documents in force). A removed or anonymised document's file
 * was freed on purpose, so it missing on the device is no gap in the backup.
 */
export function gebrauchteDokumentKennungen(s: Vereinsstand, tag: Tag): Set<string> {
  const r = new Set<string>();
  for (const z of dokumentliste(s.abbildung.bestand, tag))
    if (z.kennung !== undefined) r.add(z.kennung);
  return r;
}

/** Total size of the files; `warnung` from 500 MB (the backup is about a third larger as text). */
export function dateienGroesse(d: readonly SicherungsDatei[]): {
  bytes: number;
  stand: Fuellstand;
} {
  const bytes = d.reduce((a, x) => a + x.bytes.length, 0);
  return { bytes, stand: fuellstand(bytes) };
}

/** What to show before a backup replaces the stock. */
export function sicherungEckdaten(s: Vereinsstand): Eckdaten {
  let personen = 0;
  for (const o of s.abbildung.bestand.objekte.values()) if (o.art === 'person') personen++;
  return {
    datei: s.datei,
    sicherungAm: s.sicherungAm,
    uebernommenAm: s.uebernommenAm,
    personen,
    objekte: s.abbildung.bestand.objekte.size,
  };
}

/** `bv-sicherung-JJJJ-MM-TT.json` (local day). */
export function sicherungsDateiname(t = jetzt()): string {
  return `bv-sicherung-${t.slice(0, 10)}.json`;
}

export type Staerke = { readonly stufe: 0 | 1 | 2 | 3; readonly text: string };

/** A rough hint only (length and variety); no promise. */
export function passphraseStaerke(p: string): Staerke {
  if (p.length < PASSPHRASE_MIN)
    return { stufe: 0, text: `Zu kurz – mindestens ${PASSPHRASE_MIN} Zeichen` };
  const klassen = [/[a-zäöüß]/, /[A-ZÄÖÜ]/, /\d/, /[^A-Za-z0-9äöüÄÖÜß]/].filter((r) =>
    r.test(p),
  ).length;
  const vielfalt = new Set(p).size;
  if (vielfalt < 5) return { stufe: 0, text: 'Zu eintönig – sehr schwach' };
  if (p.length >= 20 || (p.length >= 14 && klassen >= 3)) return { stufe: 3, text: 'Stark' };
  if (p.length >= 14 || klassen >= 3) return { stufe: 2, text: 'Mittel – länger ist besser' };
  return { stufe: 1, text: 'Schwach – besser ein langer Satz aus mehreren Wörtern' };
}
