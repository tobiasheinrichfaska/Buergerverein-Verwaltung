// Wire protocol of the club's exchange server (`server/`, PHP; Weg D). Pure: what a device
// signs, the shapes of the answers and strict readers for them. The server reads no content and checks
// no business rules; this file only knows envelopes. Must agree with `server/src/Pruefer.php` and
// `server/src/App.php` (an integration test runs the real server against it).
import { base64url } from '../echtheit/base64url';

export const ANFRAGE_FORMAT = 'bv-anfrage:1';

/** The limits the server enforces (App::STANDARD_GRENZEN); the client refuses early, the server decides. */
export const SERVER_GRENZEN = {
  paketBytes: 262144,
  dokumentBytes: 10485760,
  vollstandBytes: 67108864,
  paketeJeAbrufStandard: 100,
  paketeHoechstens: 500,
} as const;

const GERAET_ID = /^[0-9a-f]{32}$/;
const EINMALWERT = /^[A-Za-z0-9_-]{8,64}$/;

export const istGeraeteId = (s: unknown): s is string => typeof s === 'string' && GERAET_ID.test(s);
export const istEinladungscode = (s: unknown): s is string =>
  typeof s === 'string' && GERAET_ID.test(s);
export const istDokumentKennung = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
/** A snapshot id is a real calendar day, `jjjj-mm-tt`. */
export function istVollstandId(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * The text a device signs: one line each, LF, no trailing newline. `pfadMitAbfrage` is the route path
 * without the `/api` prefix, with `?query` as sent; `koerperSha256` is the lower-case hex SHA-256 of the
 * body bytes (of nothing for an empty body).
 */
export function signaturText(
  methode: string,
  pfadMitAbfrage: string,
  koerperSha256: string,
  zaehler: number,
  einmalwert: string,
): string {
  if (!/^[A-Z]+$/.test(methode)) throw new RangeError('Methode ungültig');
  if (!pfadMitAbfrage.startsWith('/') || /[\r\n]/.test(pfadMitAbfrage))
    throw new RangeError('Pfad ungültig');
  if (!/^[0-9a-f]{64}$/.test(koerperSha256)) throw new RangeError('Prüfsumme ungültig');
  if (!Number.isSafeInteger(zaehler) || zaehler < 1 || String(zaehler).length > 16)
    throw new RangeError('Zähler ungültig');
  if (!EINMALWERT.test(einmalwert)) throw new RangeError('Einmalwert ungültig');
  return [ANFRAGE_FORMAT, methode, pfadMitAbfrage, koerperSha256, String(zaehler), einmalwert].join(
    '\n',
  );
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A fresh one-time value: 128 random bits, 22 characters. */
export function neuerEinmalwert(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(16)));
}

/** A fresh device id on the server: 128 random bits as 32 lower-case hex characters. */
export function neueGeraeteId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export class ProtokollFehler extends Error {}

/** Standard base64 with padding (the server decodes packages strictly). */
export function base64Standard(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64StandardLesen(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0)
    throw new ProtokollFehler('Base64 ungültig');
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

// ------------------------------------------------------------------ errors

export type FehlerArt =
  | 'netz' // not reachable
  | 'unangemeldet' // 401: unknown device or wrong signature
  | 'gesperrt' // 403 {"gesperrt":true}
  | 'verboten' // other 403 (set-up closed, wrong code, not a verwalter, foreign origin)
  | 'wiederholung' // 409
  | 'keine-sitzung' // 401 sitzung-fehlt: the device is known, but nobody is logged in (or the login ran out)
  | 'anmeldung-falsch' // 401 anmeldung-falsch: wrong user or secret
  | 'sperre-verloren' // 409 sperre-verloren: somebody else has the write lock now
  | 'nicht-aktuell' // 409 nicht-aktuell: the device is not up to date with the head
  | 'sperre' // 423: the write lock is held by somebody else, or the call carried no valid mark
  | 'zu-gross' // 413
  | 'ungueltig' // 400, 415, 422 and the like
  | 'nicht-gefunden' // 404
  | 'zu-viele-anfragen' // 429
  | 'server' // 5xx
  | 'antwort'; // the answer could not be read

const TEXTE: Readonly<Record<string, string>> = {
  'einrichtungscode-ungueltig': 'Der Einrichtungscode stimmt nicht.',
  'einrichtung-abgeschlossen':
    'Die Einrichtung ist abgeschlossen. Eine Einladung eines Verwalter-Geräts ist nötig.',
  'einladung-ungueltig': 'Die Einladung ist ungültig, abgelaufen oder schon benutzt.',
  'geraet-existiert': 'Dieses Gerät ist am Server schon angemeldet.',
  'anmeldung-fehlt': 'Die Anmeldung am Server fehlt.',
  'anmeldung-ungueltig':
    'Der Server kennt dieses Gerät nicht (mehr) oder die Signatur stimmt nicht.',
  wiederholung: 'Der Server hat die Anfrage als Wiederholung abgelehnt.',
  'zu-gross': 'Die Datei ist für den Server zu groß.',
  'zu-viele-anfragen': 'Zu viele Anfragen – bitte in einer Minute noch einmal versuchen.',
  'nicht-gefunden': 'Der Server kennt das nicht.',
  'pruefsumme-falsch': 'Die Prüfsumme der Datei stimmt nicht mit der Kennung überein.',
  'herkunft-nicht-erlaubt': 'Der Server nimmt nur Anfragen von seiner eigenen Adresse an.',
  'nicht-erlaubt': 'Dieses Gerät darf das nicht (nur Verwalter-Geräte).',
  'ungueltige-anfrage': 'Der Server hat die Anfrage nicht verstanden.',
  intern: 'Auf dem Server ist ein Fehler aufgetreten.',
  'speicher-voll': 'Auf dem Server ist kein Speicherplatz frei: Die Datei wurde nicht gespeichert.',
  'nicht-berechtigt':
    'Dieses Gerät ist am Server nicht für den Datenschutz eingetragen (Rechteauszug eines Verwalter-Geräts fehlt).',
  'signatur-falsch': 'Die Signatur des Löschauftrags stimmt nicht.',
  'auftrag-ungueltig': 'Der Löschauftrag ist ungültig.',
  'kopie-fehlt': 'Eine geschwärzte Kopie fehlt auf dem Server – bitte noch einmal senden.',
  'paket-anders': 'Ein Paket auf dem Server ist nicht mehr das im Auftrag genannte.',
  'paket-unbekannt': 'Ein Paket des Auftrags gibt es auf dem Server nicht.',
  'sitzung-fehlt': 'Bitte am Server anmelden (die Anmeldung fehlt oder ist abgelaufen).',
  'anmeldung-falsch': 'Benutzer oder Passphrase stimmen nicht.',
  'sperre-verloren': 'Die Schreibsperre hat inzwischen jemand anderes.',
  'nicht-aktuell': 'Dieses Gerät ist nicht auf dem aktuellen Stand – bitte erst abgleichen.',
  'gesperrt-durch-anderen': 'Jemand anderes schreibt gerade.',
  'sperre-fehlt': 'Ohne Schreibsperre darf nichts geschrieben werden.',
  'keine-sperre': 'Es gibt keine Schreibsperre.',
  'benutzer-existiert': 'Diesen Benutzer gibt es am Server schon.',
  'bis-nr-ungueltig': 'Die Paketnummer des Vollstands passt nicht zum Stand des Servers.',
};

export interface FehlerBefund {
  readonly art: FehlerArt;
  readonly code: string;
  readonly meldung: string;
  /** Seconds, from `Retry-After` of a 429. */
  readonly wartenS?: number;
}

/** What an error answer means; never throws, whatever the server (or whoever is in between) sent. */
export function fehlerBefund(
  status: number,
  rumpf: unknown,
  retryAfter?: string | null,
): FehlerBefund {
  const o = typeof rumpf === 'object' && rumpf !== null ? (rumpf as Record<string, unknown>) : {};
  if (status === 403 && o.gesperrt === true)
    return { art: 'gesperrt', code: 'gesperrt', meldung: 'Dieses Gerät ist vom Verein gesperrt.' };
  const code = typeof o.fehler === 'string' && /^[a-z0-9-]{1,64}$/.test(o.fehler) ? o.fehler : '';
  const text = (standard: string) => TEXTE[code] ?? standard;
  const wartenS =
    retryAfter && /^\d{1,5}$/.test(retryAfter) ? Number.parseInt(retryAfter, 10) : undefined;
  if (status === 401 && code === 'sitzung-fehlt')
    return { art: 'keine-sitzung', code, meldung: text('') };
  if (status === 401 && code === 'anmeldung-falsch')
    return { art: 'anmeldung-falsch', code, meldung: text('') };
  if (status === 401)
    return { art: 'unangemeldet', code, meldung: text(TEXTE['anmeldung-ungueltig'] ?? '') };
  if (status === 423) return { art: 'sperre', code, meldung: text('Die Schreibsperre fehlt.') };
  if (status === 403)
    return { art: 'verboten', code, meldung: text('Der Server hat die Anfrage abgelehnt.') };
  if (status === 404)
    return { art: 'nicht-gefunden', code, meldung: text(TEXTE['nicht-gefunden'] ?? '') };
  if (status === 409 && code === 'sperre-verloren')
    return { art: 'sperre-verloren', code, meldung: text('') };
  if (status === 409 && code === 'nicht-aktuell')
    return { art: 'nicht-aktuell', code, meldung: text('') };
  if (status === 409) return { art: 'wiederholung', code, meldung: text(TEXTE.wiederholung ?? '') };
  if (status === 413) return { art: 'zu-gross', code, meldung: text(TEXTE['zu-gross'] ?? '') };
  if (status === 429)
    return {
      art: 'zu-viele-anfragen',
      code,
      meldung: text(TEXTE['zu-viele-anfragen'] ?? ''),
      ...(wartenS === undefined ? {} : { wartenS }),
    };
  if (status >= 500) return { art: 'server', code, meldung: text(TEXTE.intern ?? '') };
  return {
    art: 'ungueltig',
    code,
    meldung: text(`Der Server hat die Anfrage abgelehnt (${status}).`),
  };
}

// ----------------------------------------------------------------- readers

const objekt = (v: unknown, was: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    throw new ProtokollFehler(`${was}: kein Objekt`);
  return v as Record<string, unknown>;
};
const zahl = (o: Record<string, unknown>, f: string, was: string): number => {
  const w = o[f];
  if (typeof w !== 'number' || !Number.isSafeInteger(w) || w < 0)
    throw new ProtokollFehler(`${was}: Feld „${f}“ ist keine ganze Zahl`);
  return w;
};
const text = (o: Record<string, unknown>, f: string, was: string, muster?: RegExp): string => {
  const w = o[f];
  if (typeof w !== 'string' || (muster && !muster.test(w)))
    throw new ProtokollFehler(`${was}: Feld „${f}“ ungültig`);
  return w;
};
const wahrheit = (o: Record<string, unknown>, f: string, was: string): boolean => {
  const w = o[f];
  if (typeof w !== 'boolean') throw new ProtokollFehler(`${was}: Feld „${f}“ ist kein Ja/Nein`);
  return w;
};

export interface Einladung {
  readonly einladungscode: string;
  /** Server time, epoch seconds. */
  readonly gueltigBis: number;
  readonly verwalter: boolean;
}
export function leseEinladung(v: unknown): Einladung {
  const o = objekt(v, 'Einladung');
  return {
    einladungscode: text(o, 'einladungscode', 'Einladung', GERAET_ID),
    gueltigBis: zahl(o, 'gueltigBis', 'Einladung'),
    verwalter: wahrheit(o, 'verwalter', 'Einladung'),
  };
}

export interface Anmeldung {
  readonly geraetId: string;
  readonly verwalter: boolean;
  /** Server time, epoch seconds. */
  readonly serverzeit: number;
}
export function leseAnmeldung(v: unknown): Anmeldung {
  const o = objekt(v, 'Anmeldung');
  return {
    geraetId: text(o, 'geraetId', 'Anmeldung', GERAET_ID),
    verwalter: wahrheit(o, 'verwalter', 'Anmeldung'),
    serverzeit: zahl(o, 'serverzeit', 'Anmeldung'),
  };
}

export interface LebenszeichenAntwort {
  /** Server time, epoch seconds. */
  readonly serverzeit: number;
}
export function leseLebenszeichen(v: unknown): LebenszeichenAntwort {
  const o = objekt(v, 'Lebenszeichen');
  if (o.ok !== true) throw new ProtokollFehler('Lebenszeichen: nicht „ok“');
  return { serverzeit: zahl(o, 'serverzeit', 'Lebenszeichen') };
}

export interface PaketAblage {
  readonly nr: number;
  readonly kennung: string;
  /** false: the same block was stored before (the same number comes back). */
  readonly neu: boolean;
}
export function lesePaketAblage(v: unknown): PaketAblage {
  const o = objekt(v, 'Paket');
  const nr = zahl(o, 'nr', 'Paket');
  if (nr < 1) throw new ProtokollFehler('Paket: Nummer ungültig');
  return {
    nr,
    kennung: text(o, 'kennung', 'Paket', /^[0-9a-f]{64}$/),
    neu: wahrheit(o, 'neu', 'Paket'),
  };
}

export interface PaketEintrag {
  readonly nr: number;
  readonly kennung: string;
  readonly geraet: string;
  /** The opaque block, as the sending device made it. */
  readonly block: Uint8Array;
  /** The sending device's signature, unchanged (the receiving devices check it). */
  readonly signatur: string;
  /** Server time, epoch seconds. */
  readonly zeit: number;
}
export interface PaketListe {
  readonly pakete: readonly PaketEintrag[];
  readonly letzte: number;
  readonly hoechste: number;
  /** The lowest number the server still holds (0 for none): older ones may be gone, a device before it takes a full state. */
  readonly aelteste?: number | undefined;
  readonly mehr: boolean;
  readonly serverzeit: number;
}
export function lesePaketListe(v: unknown): PaketListe {
  const o = objekt(v, 'Paketliste');
  if (!Array.isArray(o.pakete)) throw new ProtokollFehler('Paketliste: „pakete“ ist keine Liste');
  let vorher = 0;
  const pakete = o.pakete.map((p: unknown): PaketEintrag => {
    const e = objekt(p, 'Paket');
    const nr = zahl(e, 'nr', 'Paket');
    if (nr < 1) throw new ProtokollFehler('Paket: Nummer ungültig');
    if (vorher !== 0 && nr !== vorher + 1)
      throw new ProtokollFehler('Paketliste: Nummern nicht lückenlos aufsteigend');
    vorher = nr;
    return {
      nr,
      kennung: text(e, 'kennung', 'Paket', /^[0-9a-f]{64}$/),
      geraet: text(e, 'geraet', 'Paket', GERAET_ID),
      block: base64StandardLesen(text(e, 'block', 'Paket')),
      signatur: text(e, 'signatur', 'Paket', /^[A-Za-z0-9+/_=-]{1,1024}$/),
      zeit: zahl(e, 'zeit', 'Paket'),
    };
  });
  return {
    pakete,
    letzte: zahl(o, 'letzte', 'Paketliste'),
    hoechste: zahl(o, 'hoechste', 'Paketliste'),
    ...(o.aelteste === undefined ? {} : { aelteste: zahl(o, 'aelteste', 'Paketliste') }),
    mehr: wahrheit(o, 'mehr', 'Paketliste'),
    serverzeit: zahl(o, 'serverzeit', 'Paketliste'),
  };
}

export interface DokumentAblage {
  readonly kennung: string;
  readonly groesse: number;
}
export function leseDokumentAblage(v: unknown): DokumentAblage {
  const o = objekt(v, 'Dokument');
  return {
    kennung: text(o, 'kennung', 'Dokument', /^[0-9a-f]{64}$/),
    groesse: zahl(o, 'groesse', 'Dokument'),
  };
}

export interface VollstandAblage {
  readonly id: string;
  readonly groesse: number;
  readonly sha256: string;
}
export function leseVollstandAblage(v: unknown): VollstandAblage {
  const o = objekt(v, 'Vollstand');
  return {
    id: text(o, 'id', 'Vollstand', /^\d{4}-\d{2}-\d{2}$/),
    groesse: zahl(o, 'groesse', 'Vollstand'),
    sha256: text(o, 'sha256', 'Vollstand', /^[0-9a-f]{64}$/),
  };
}

export interface VollstandEintrag extends VollstandAblage {
  readonly geraet: string;
  /** Server time, epoch seconds. */
  readonly zeit: number;
}
export function leseVollstandListe(v: unknown): readonly VollstandEintrag[] {
  const o = objekt(v, 'Vollstandliste');
  if (!Array.isArray(o.vollstaende))
    throw new ProtokollFehler('Vollstandliste: „vollstaende“ ist keine Liste');
  return o.vollstaende.map((x: unknown): VollstandEintrag => {
    const e = objekt(x, 'Vollstand');
    return {
      ...leseVollstandAblage(e),
      geraet: text(e, 'geraet', 'Vollstand', GERAET_ID),
      zeit: zahl(e, 'zeit', 'Vollstand'),
    };
  });
}

export interface Sperrmarke {
  readonly geraetId: string;
  readonly gesperrt: boolean;
}
export function leseSperrmarke(v: unknown): Sperrmarke {
  const o = objekt(v, 'Sperre');
  if (o.ok !== true) throw new ProtokollFehler('Sperre: nicht „ok“');
  return {
    geraetId: text(o, 'geraetId', 'Sperre', GERAET_ID),
    gesperrt: wahrheit(o, 'gesperrt', 'Sperre'),
  };
}

// ---- Z6: redaction ------------------------------------------------------------------------------------

/** One line of the rights extract (from the club's stock, sent by a verwalter device). */
export interface RechteauszugEintrag {
  readonly geraetId: string;
  readonly benutzer: string;
  readonly datenschutz: boolean;
}

export interface SchwaerzungSignatur {
  readonly geraet: string;
  readonly benutzer: string;
  /** Server time, epoch seconds. */
  readonly am: number;
}

/** A deletion order as the server holds it. */
export interface SchwaerzungAuftrag {
  /** SHA-256 (hex) of the order text. */
  readonly id: string;
  readonly auftrag: string;
  readonly erstellt: number;
  readonly vonGeraet: string;
  /** Server time it was carried out, `null` while it waits for the second device. */
  readonly ausgefuehrt: number | null;
  readonly ergebnis: { readonly pakete: number; readonly dokumente: number; readonly vollstaende: number } | null;
  readonly signaturen: readonly SchwaerzungSignatur[];
}

export function leseSchwaerzung(v: unknown): SchwaerzungAuftrag {
  const o = objekt(v, 'Schwärzung');
  const wo = 'Schwärzung';
  if (!Array.isArray(o.signaturen)) throw new ProtokollFehler(`${wo}: Signaturen keine Liste`);
  const erg = o.ergebnis;
  let ergebnis: SchwaerzungAuftrag['ergebnis'] = null;
  if (erg !== null) {
    const e = objekt(erg, wo);
    ergebnis = {
      pakete: zahl(e, 'pakete', wo),
      dokumente: zahl(e, 'dokumente', wo),
      vollstaende: zahl(e, 'vollstaende', wo),
    };
  }
  return {
    id: text(o, 'id', wo, /^[0-9a-f]{64}$/),
    auftrag: text(o, 'auftrag', wo),
    erstellt: zahl(o, 'erstellt', wo),
    vonGeraet: text(o, 'vonGeraet', wo, GERAET_ID),
    ausgefuehrt: o.ausgefuehrt === null ? null : zahl(o, 'ausgefuehrt', wo),
    ergebnis,
    signaturen: o.signaturen.map((s: unknown): SchwaerzungSignatur => {
      const e = objekt(s, wo);
      return {
        geraet: text(e, 'geraet', wo, GERAET_ID),
        benutzer: text(e, 'benutzer', wo),
        am: zahl(e, 'am', wo),
      };
    }),
  };
}

export function leseSchwaerzungen(v: unknown): readonly SchwaerzungAuftrag[] {
  const o = objekt(v, 'Schwärzungen');
  if (!Array.isArray(o.schwaerzungen))
    throw new ProtokollFehler('Schwärzungen: keine Liste');
  return o.schwaerzungen.map(leseSchwaerzung);
}

export function leseRechteauszug(v: unknown): number {
  const o = objekt(v, 'Rechteauszug');
  if (o.ok !== true) throw new ProtokollFehler('Rechteauszug: nicht „ok“');
  return zahl(o, 'geraete', 'Rechteauszug');
}

// ---- device list (verwalter devices) ---------------------------------------------------------------

/** What the page „Geräte“ needs from the server's device list: when each device last made contact. */
export interface GeraeteKontakt {
  readonly geraetId: string;
  readonly gesperrt: boolean;
  /** Server time of the last contact, epoch seconds. */
  readonly letzterKontakt: number;
}

export function leseGeraeteListe(v: unknown): readonly GeraeteKontakt[] {
  const o = objekt(v, 'Geräteliste');
  if (!Array.isArray(o.geraete)) throw new ProtokollFehler('Geräteliste: keine Liste');
  return o.geraete.map((e: unknown) => {
    const z = objekt(e, 'Gerät');
    return {
      geraetId: text(z, 'geraetId', 'Gerät', GERAET_ID),
      gesperrt: wahrheit(z, 'gesperrt', 'Gerät'),
      letzterKontakt: zahl(z, 'letzterKontakt', 'Gerät'),
    };
  });
}

// ------------------------------------------------- F': users, write lock, proposals

export const BUND_BYTES = 4096;
export const istSperrmarke = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
/** Longest planned offline lock the server takes (App `offline_hoechstens_sekunden`). */
export const OFFLINE_HOECHSTENS_S = 691200;

export interface BenutzerAnmeldung {
  /** The session token for the calls that follow (this device only; ends after a day). */
  readonly sitzung: string;
  /** Server time, epoch seconds. */
  readonly gueltigBis: number;
  readonly benutzer: string;
  readonly lesen: boolean;
  readonly schreiben: boolean;
  /** The user's wrapped data key as the device stored it (`logic/speicher/bundText`), empty for none. */
  readonly bund: string;
  readonly serverzeit: number;
}
export function leseBenutzerAnmeldung(v: unknown): BenutzerAnmeldung {
  const o = objekt(v, 'Anmeldung');
  return {
    sitzung: text(o, 'sitzung', 'Anmeldung', /^[0-9a-f]{48}$/),
    gueltigBis: zahl(o, 'gueltigBis', 'Anmeldung'),
    benutzer: text(o, 'benutzer', 'Anmeldung'),
    lesen: wahrheit(o, 'lesen', 'Anmeldung'),
    schreiben: wahrheit(o, 'schreiben', 'Anmeldung'),
    bund: text(o, 'bund', 'Anmeldung'),
    serverzeit: zahl(o, 'serverzeit', 'Anmeldung'),
  };
}

export interface BenutzerEintrag {
  readonly name: string;
  readonly lesen: boolean;
  readonly schreiben: boolean;
  /** Server time, epoch seconds. */
  readonly angelegt: number;
  readonly letzteAnmeldung: number | null;
}
export function leseBenutzerListe(v: unknown): readonly BenutzerEintrag[] {
  const o = objekt(v, 'Benutzerliste');
  if (!Array.isArray(o.benutzer)) throw new ProtokollFehler('Benutzerliste: keine Liste');
  return o.benutzer.map((b: unknown): BenutzerEintrag => {
    const e = objekt(b, 'Benutzer');
    return {
      name: text(e, 'name', 'Benutzer'),
      lesen: wahrheit(e, 'lesen', 'Benutzer'),
      schreiben: wahrheit(e, 'schreiben', 'Benutzer'),
      angelegt: zahl(e, 'angelegt', 'Benutzer'),
      letzteAnmeldung: e.letzteAnmeldung === null ? null : zahl(e, 'letzteAnmeldung', 'Benutzer'),
    };
  });
}

/** `ok: true` and nothing else the caller needs. */
export function leseOk(v: unknown): true {
  if (objekt(v, 'Antwort').ok !== true) throw new ProtokollFehler('Antwort: nicht „ok“');
  return true;
}

/** The answer to giving the lock back: `war` is `false` when the server no longer held it (SRV-7). */
export function leseFreigegeben(v: unknown): boolean {
  leseOk(v);
  return (v as { war?: unknown }).war !== false;
}

export type SperreArt = 'online' | 'offline';
export type SperreStand =
  | { readonly frei: true }
  | {
      readonly frei: false;
      readonly art: SperreArt;
      readonly benutzer: string;
      /** Server time, epoch seconds. */
      readonly seit: number;
      readonly sekundenSeitKontakt: number;
      /** Planned end of an offline lock, server time in seconds. */
      readonly bis: number | null;
      readonly basisNr: number;
    };
function leseSperreStand(v: unknown): SperreStand {
  const o = objekt(v, 'Sperre');
  if (wahrheit(o, 'frei', 'Sperre')) return { frei: true };
  const art = o.art;
  if (art !== 'online' && art !== 'offline') throw new ProtokollFehler('Sperre: Art ungültig');
  return {
    frei: false,
    art,
    benutzer: text(o, 'benutzer', 'Sperre'),
    seit: zahl(o, 'seit', 'Sperre'),
    sekundenSeitKontakt: zahl(o, 'sekundenSeitKontakt', 'Sperre'),
    bis: o.bis === null ? null : zahl(o, 'bis', 'Sperre'),
    basisNr: zahl(o, 'basisNr', 'Sperre'),
  };
}

export interface SperreAbfrage {
  readonly sperre: SperreStand;
  /** The head: the highest package number the server has given. */
  readonly kopf: number;
  readonly serverzeit: number;
  /** Only when the call carried a mark: is it still the lock's, or was that lock lifted? */
  readonly meine?: { readonly gueltig: boolean; readonly aufgehoben: boolean };
}
export function leseSperreAbfrage(v: unknown): SperreAbfrage {
  const o = objekt(v, 'Sperre');
  const m = o.meine === undefined ? undefined : objekt(o.meine, 'Sperre');
  return {
    sperre: leseSperreStand(o.sperre),
    kopf: zahl(o, 'kopf', 'Sperre'),
    serverzeit: zahl(o, 'serverzeit', 'Sperre'),
    ...(m ? { meine: { gueltig: wahrheit(m, 'gueltig', 'Sperre'), aufgehoben: wahrheit(m, 'aufgehoben', 'Sperre') } } : {}),
  };
}

export interface SperreGenommen {
  readonly marke: string;
  readonly epoche: number;
  readonly art: SperreArt;
  readonly basisNr: number;
  readonly bis: number | null;
  readonly serverzeit: number;
}
export function leseSperreGenommen(v: unknown): SperreGenommen {
  const o = objekt(v, 'Sperre');
  const art = o.art;
  if (art !== 'online' && art !== 'offline') throw new ProtokollFehler('Sperre: Art ungültig');
  return {
    marke: text(o, 'marke', 'Sperre', /^[0-9a-f]{32}$/),
    epoche: zahl(o, 'epoche', 'Sperre'),
    art,
    basisNr: zahl(o, 'basisNr', 'Sperre'),
    bis: o.bis === null ? null : zahl(o, 'bis', 'Sperre'),
    serverzeit: zahl(o, 'serverzeit', 'Sperre'),
  };
}

export interface SperreAufgehoben {
  readonly benutzer: string;
  readonly art: SperreArt;
  readonly seit: number;
}
export function leseSperreAufgehoben(v: unknown): SperreAufgehoben {
  const a = objekt(objekt(v, 'Antwort').aufgehoben, 'Aufgehoben');
  const art = a.art;
  if (art !== 'online' && art !== 'offline') throw new ProtokollFehler('Aufgehoben: Art ungültig');
  return { benutzer: text(a, 'benutzer', 'Aufgehoben'), art, seit: zahl(a, 'seit', 'Aufgehoben') };
}

export interface VorschlagEintrag {
  readonly nr: number;
  readonly kennung: string;
  readonly benutzer: string;
  readonly geraet: string;
  readonly epoche: number;
  /** The head when the lifted lock was taken: what the proposal builds on. */
  readonly basisNr: number;
  readonly block: Uint8Array;
  readonly signatur: string;
  readonly zeit: number;
}
export function leseVorschlagListe(v: unknown): readonly VorschlagEintrag[] {
  const o = objekt(v, 'Vorschlagsliste');
  if (!Array.isArray(o.vorschlaege)) throw new ProtokollFehler('Vorschlagsliste: keine Liste');
  return o.vorschlaege.map((p: unknown): VorschlagEintrag => {
    const e = objekt(p, 'Vorschlag');
    return {
      nr: zahl(e, 'nr', 'Vorschlag'),
      kennung: text(e, 'kennung', 'Vorschlag', /^[0-9a-f]{64}$/),
      benutzer: text(e, 'benutzer', 'Vorschlag'),
      geraet: text(e, 'geraet', 'Vorschlag', GERAET_ID),
      epoche: zahl(e, 'epoche', 'Vorschlag'),
      basisNr: zahl(e, 'basisNr', 'Vorschlag'),
      block: base64StandardLesen(text(e, 'block', 'Vorschlag')),
      signatur: text(e, 'signatur', 'Vorschlag', /^[A-Za-z0-9+/_=-]{1,1024}$/),
      zeit: zahl(e, 'zeit', 'Vorschlag'),
    };
  });
}
