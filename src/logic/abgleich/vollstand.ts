// The full state („Vollstand“): the canonical state of the merge model
// after receipt number N — stock, log with outcomes, open proposals, uniqueness keys, numbers per device,
// held-back transactions, outcomes, groups, notes, `kette(N)` — packed, sealed for the club with the data
// key (AES-GCM) and signed by the device that made it. A new or re-enabled device starts from it and only
// replays the protocol after N. It takes it only when the check value is confirmed by a mark of another
// device (`vollstandBestaetigung`); otherwise it takes an older confirmed one (`vollstandWaehlen`) and
// replays more.
//
// Block (bytes): `BVV1` · u32 head length · head (JSON) · u32 signature length · signature (base64url) ·
// iv (12) · ciphertext. The head names the SHA-256 of iv ‖ ciphertext, the signature covers the head, so
// head, content and signature belong together; the slot name bound into the encryption names club, number
// and device. Compression is injected (`Packer`), as are the key and the signer: nothing here touches a
// store, a clock or the network.
//
// Marks (`Pruefmarke`): a transaction of kind `vollstand-marke` without parts whose reason carries the
// receipt number and the check value of the stock after it. It travels with the other transactions
// (signed per transaction, numbered per device) and applies as „gleich“.
import { verschliessenBytes, oeffnenBytes } from '../speicher/siegel';
import { fromBase64url } from '../echtheit/base64url';
import { SIGNATUR_ALGO, oeffentlichImportieren } from '../echtheit/geraetecode';
import { kanonisch } from '../modell/kanonisch';
import {
  anwendStandAus,
  kettenKuerzen,
  zusatzAus,
  zusatzLesen,
  type AnwendSektionen,
  sektionenAus,
} from '../speicher/anwendstand';
import {
  StandFehler,
  aenderungLesen,
  fehler,
  istObjekt,
  nurFelder,
  objektLesen,
} from '../speicher/vereinsstand';
import {
  eingaengeAnwenden,
  standPruefwert,
  type AnwendKontext,
  type AnwendStand,
  type Eingangsvorgang,
  type VorgangErgebnis,
} from './anwenden';
import {
  VorgangFehler,
  vorgangErzeugen,
  vorgangKennung,
  vorgangPruefen,
  vorgangSignieren,
  type Vorgang,
  type VorgangSignierer,
  type Zufall,
} from './vorgang';
import { sha256Hex } from './sha256';
import type { Bestand, Objekt } from '../modell/typen';

export const VOLLSTAND_FORMAT = 'bv-vollstand:1';
const INHALT_FORMAT = 'bv-vollstand-inhalt:1';
export const VOLLSTAND_SIGNATUR_KOPF = 'bv-vollstand-signatur:1\n';
/** What a packed full state may unpack to (checked while unpacking, before memory is reserved). */
export const VOLLSTAND_MAX_ENTPACKT = 512 * 1024 * 1024;
/** After this many transactions or days since the last full state a device with the right makes one. */
export const VOLLSTAND_NACH_VORGAENGEN = 500;
export const VOLLSTAND_NACH_TAGEN = 30;

export class VollstandFehler extends Error {}

/** Compression, injected: the browser's `CompressionStream` in the app (`io/vollstand.ts`), zlib in tests. */
export interface Packer {
  packen(klar: Uint8Array): Promise<Uint8Array>;
  /** Unpacks; refuses to produce more than `hoechstens` bytes. */
  entpacken(gepackt: Uint8Array, hoechstens: number): Promise<Uint8Array>;
}

export interface VollstandKopf {
  readonly v: 1;
  readonly format: typeof VOLLSTAND_FORMAT;
  readonly verein: string;
  /** The device that made it (its signature is on the block). */
  readonly geraet: string;
  readonly eingang: number;
  /** `kette(N)`; empty for N = 0. */
  readonly kette: string;
  /** `standPruefwert` of the state after N. */
  readonly pruefwert: string;
  /** SHA-256 (hex) of iv ‖ ciphertext. */
  readonly inhalt: string;
  /** Display only (device time). */
  readonly erzeugtAm: string;
}

// ---- framing ------------------------------------------------------------------------------------

const MAGIE = new TextEncoder().encode('BVV1');
const u32 = (n: number) =>
  new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const leseU32 = (b: Uint8Array, at: number) =>
  ((b[at] ?? 0) * 0x1000000 +
    ((b[at + 1] ?? 0) << 16) +
    ((b[at + 2] ?? 0) << 8) +
    (b[at + 3] ?? 0)) >>>
  0;

function zusammen(...teile: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(teile.reduce((a, t) => a + t.length, 0));
  let at = 0;
  for (const t of teile) {
    out.set(t, at);
    at += t.length;
  }
  return out;
}

async function sha256Bytes(b: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b)));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const vollstandSignaturBytes = (k: VollstandKopf): Uint8Array =>
  new TextEncoder().encode(VOLLSTAND_SIGNATUR_KOPF + kanonisch(k));

const platzVon = (k: Pick<VollstandKopf, 'verein' | 'eingang' | 'geraet'>) =>
  `vollstand:${k.verein}:${k.eingang}:${k.geraet}`;

const SCHLUSS = /^[A-Za-z0-9._:-]{1,200}$/;
const HEX64 = /^[0-9a-f]{64}$/;

function kopfLesen(roh: unknown): VollstandKopf {
  if (!istObjekt(roh)) throw new VollstandFehler('Kopf: kein Objekt');
  try {
    nurFelder(
      roh,
      ['v', 'format', 'verein', 'geraet', 'eingang', 'kette', 'pruefwert', 'inhalt', 'erzeugtAm'],
      'Kopf',
    );
  } catch (e) {
    throw new VollstandFehler(e instanceof Error ? e.message : String(e));
  }
  if (roh.v !== 1 || roh.format !== VOLLSTAND_FORMAT)
    throw new VollstandFehler('Kopf: anderes Format');
  for (const k of ['verein', 'geraet'] as const)
    if (typeof roh[k] !== 'string' || !SCHLUSS.test(roh[k] as string))
      throw new VollstandFehler(`Kopf: „${k}“ ungültig`);
  if (!Number.isSafeInteger(roh.eingang) || (roh.eingang as number) < 0)
    throw new VollstandFehler('Kopf: Eingang ungültig');
  const kette = roh.kette;
  if (typeof kette !== 'string' || (roh.eingang === 0 ? kette !== '' : !HEX64.test(kette)))
    throw new VollstandFehler('Kopf: Kette ungültig');
  for (const k of ['pruefwert', 'inhalt'] as const)
    if (typeof roh[k] !== 'string' || !HEX64.test(roh[k] as string))
      throw new VollstandFehler(`Kopf: „${k}“ ungültig`);
  if (typeof roh.erzeugtAm !== 'string' || roh.erzeugtAm.length > 40)
    throw new VollstandFehler('Kopf: Zeit ungültig');
  return roh as unknown as VollstandKopf;
}

export interface Zerlegt {
  readonly kopf: VollstandKopf;
  readonly signatur: string;
  /** iv ‖ ciphertext */
  readonly inhalt: Uint8Array;
}

/** Splits a block into head, signature and sealed content (no key needed: a head can be judged first). */
export function vollstandZerlegen(block: Uint8Array): Zerlegt {
  if (block.length < 4 + 4 + 4 + 12 + 16) throw new VollstandFehler('Vollstand: zu kurz');
  for (const [i, b] of MAGIE.entries())
    if (block[i] !== b) throw new VollstandFehler('Vollstand: kein Vollstand (Kennung)');
  const kl = leseU32(block, 4);
  if (kl > 4096 || 8 + kl + 4 > block.length) throw new VollstandFehler('Vollstand: Kopf unlesbar');
  let kopf: VollstandKopf;
  try {
    kopf = kopfLesen(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(block.subarray(8, 8 + kl))),
    );
  } catch (e) {
    if (e instanceof VollstandFehler) throw e;
    throw new VollstandFehler('Vollstand: Kopf kein JSON');
  }
  const sl = leseU32(block, 8 + kl);
  const ab = 12 + kl;
  if (sl < 1 || sl > 200 || ab + sl + 12 + 16 > block.length)
    throw new VollstandFehler('Vollstand: Signatur unlesbar');
  const signatur = new TextDecoder().decode(block.subarray(ab, ab + sl));
  if (!/^[A-Za-z0-9_-]+$/.test(signatur)) throw new VollstandFehler('Vollstand: Signatur unlesbar');
  return { kopf, signatur, inhalt: block.slice(ab + sl) };
}

// ---- creating -----------------------------------------------------------------------------------

/** The plain content of a full state (exported for the redaction tests: no old value may be in it). */
export function inhaltText(stand: AnwendStand): { text: string; stand: AnwendStand } {
  const kurz = kettenKuerzen(stand, 1); // only kette(N) is kept: older chain values are cut
  const z = zusatzAus(kurz, []);
  const objekte = [...kurz.bestand.objekte.values()].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  return {
    text: JSON.stringify({
      format: INHALT_FORMAT,
      objekte,
      protokoll: kurz.bestand.protokoll,
      sektionen: sektionenAus(z),
    }),
    stand: kurz,
  };
}

export interface VollstandOptionen {
  readonly verein: string;
  readonly geraet: string;
  /** The data key of the club (`schreibschluessel`). */
  readonly schluessel: CryptoKey;
  readonly signierer: VorgangSignierer;
  readonly packer: Packer;
  /** Device time, display only. */
  readonly jetzt: string;
}

/** Makes the full state after `stand.eingang`: packed, sealed, signed. */
export async function vollstandErzeugen(
  stand: AnwendStand,
  o: VollstandOptionen,
): Promise<{ block: Uint8Array; kopf: VollstandKopf }> {
  const { text } = inhaltText(stand);
  const gepackt = await o.packer.packen(new TextEncoder().encode(text));
  const kopfOhne = {
    v: 1 as const,
    format: VOLLSTAND_FORMAT as typeof VOLLSTAND_FORMAT,
    verein: o.verein,
    geraet: o.geraet,
    eingang: stand.eingang,
    kette: stand.kette,
  };
  const stueck = await verschliessenBytes(o.schluessel, platzVon(kopfOhne), gepackt);
  const inhalt = zusammen(stueck.iv, stueck.ct);
  const kopf: VollstandKopf = {
    ...kopfOhne,
    pruefwert: standPruefwert(stand),
    inhalt: await sha256Bytes(inhalt),
    erzeugtAm: o.jetzt,
  };
  const signatur = await o.signierer.signieren(vollstandSignaturBytes(kopf));
  const kopfBytes = new TextEncoder().encode(JSON.stringify(kopf));
  const sigBytes = new TextEncoder().encode(signatur);
  return {
    block: zusammen(
      MAGIE,
      u32(kopfBytes.length),
      kopfBytes,
      u32(sigBytes.length),
      sigBytes,
      inhalt,
    ),
    kopf,
  };
}

// ---- checking and loading ---------------------------------------------------------------------------

export interface VollstandPruefung {
  readonly ok: boolean;
  readonly fehler: readonly string[];
  readonly kopf: VollstandKopf;
}

/** Signature of the creator, content check value, club. Needs no data key: it does not open the content. */
export async function vollstandPruefen(
  block: Uint8Array,
  opt: { signaturSchluessel: string; verein?: string },
): Promise<VollstandPruefung> {
  const z = vollstandZerlegen(block);
  const fehlerListe: string[] = [];
  if (opt.verein !== undefined && z.kopf.verein !== opt.verein)
    fehlerListe.push('Vollstand eines anderen Vereins');
  if ((await sha256Bytes(z.inhalt)) !== z.kopf.inhalt)
    fehlerListe.push('Der Inhalt passt nicht zum Kopf (Prüfsumme)');
  const key = await oeffentlichImportieren(opt.signaturSchluessel, 'signatur');
  const gueltig = key
    ? await crypto.subtle
        .verify(
          { name: SIGNATUR_ALGO.name, hash: 'SHA-256' },
          key,
          fromBase64url(z.signatur),
          vollstandSignaturBytes(z.kopf) as BufferSource,
        )
        .catch(() => false)
    : false;
  if (!gueltig) fehlerListe.push('Die Signatur des Vollstands stimmt nicht');
  return { ok: fehlerListe.length === 0, fehler: fehlerListe, kopf: z.kopf };
}

function inhaltLesen(text: string): AnwendStand {
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    fehler('Vollstand', 'kein JSON');
  }
  if (!istObjekt(roh)) fehler('Vollstand', 'kein Objekt');
  nurFelder(roh, ['format', 'objekte', 'protokoll', 'sektionen'], 'Vollstand');
  if (roh.format !== INHALT_FORMAT) fehler('Vollstand', 'anderes Format');
  if (!Array.isArray(roh.objekte)) fehler('Vollstand', '„objekte“ ist keine Liste');
  if (!Array.isArray(roh.protokoll)) fehler('Vollstand', '„protokoll“ ist keine Liste');
  const objekte = new Map<string, Objekt>();
  roh.objekte.forEach((v, i) => {
    const o = objektLesen(v, i);
    if (objekte.has(o.id)) fehler(`Objekt ${i + 1}`, 'Kennung doppelt');
    objekte.set(o.id, o);
  });
  const ids = new Set<string>();
  const protokoll = roh.protokoll.map((v, i) => {
    const a = aenderungLesen(v, i);
    if (ids.has(a.id)) fehler(`Änderung ${i + 1}`, 'Kennung doppelt');
    ids.add(a.id);
    return a;
  });
  const s = roh.sektionen;
  if (!istObjekt(s)) fehler('Vollstand', '„sektionen“ kein Objekt');
  nurFelder(
    s,
    ['meta', 'eindeutig', 'koepfe', 'ausgaenge', 'zurueck', 'ketten', 'ausstehend'],
    'Sektionen',
  );
  for (const k of ['eindeutig', 'koepfe', 'ausgaenge', 'zurueck', 'ketten', 'ausstehend'])
    if (!Array.isArray(s[k])) fehler('Sektionen', `„${k}“ ist keine Liste`);
  const zusatz = zusatzLesen(s as unknown as AnwendSektionen);
  if (zusatz.ausstehend.length > 0) fehler('Vollstand', 'enthält ausstehende Vorgänge');
  const bestand: Bestand = { objekte, protokoll };
  return anwendStandAus(bestand, zusatz);
}

export interface LadeOptionen {
  /** The club's data key. */
  readonly schluessel: CryptoKey;
  /** The keys of further epochs of the club key (key change after a block); the first that opens it counts. */
  readonly weitere?: readonly CryptoKey[];
  readonly packer: Packer;
  /** The creator's ECDSA public key (uncompressed point, base64url). */
  readonly signaturSchluessel: string;
  readonly verein?: string;
  /** This device's own chain value at a receipt number, if it knows one: a different one is a fork. */
  readonly eigeneKette?: (eingang: number) => string | undefined;
}

/**
 * Checks (signature, content check value, club, the check value of the state, the chain) and loads a full
 * state: the result replaces the state of the device. Throws `VollstandFehler` on anything wrong.
 */
export async function vollstandLaden(block: Uint8Array, o: LadeOptionen): Promise<AnwendStand> {
  const p = await vollstandPruefen(block, {
    signaturSchluessel: o.signaturSchluessel,
    ...(o.verein !== undefined ? { verein: o.verein } : {}),
  });
  if (!p.ok) throw new VollstandFehler(p.fehler.join('; '));
  const z = vollstandZerlegen(block);
  const k = z.kopf;
  let klar: Uint8Array | undefined;
  for (const key of [o.schluessel, ...(o.weitere ?? [])]) {
    klar = await oeffnenBytes(key, platzVon(k), {
      v: 1,
      iv: z.inhalt.slice(0, 12),
      ct: z.inhalt.slice(12),
    });
    if (klar !== undefined) break;
  }
  if (klar === undefined)
    throw new VollstandFehler(
      'Der Vollstand lässt sich mit dem Schlüssel des Vereins nicht öffnen',
    );
  let text: string;
  try {
    const entpackt = await o.packer.entpacken(klar, VOLLSTAND_MAX_ENTPACKT);
    text = new TextDecoder('utf-8', { fatal: true }).decode(entpackt);
  } catch (e) {
    throw new VollstandFehler(
      `Der Vollstand lässt sich nicht entpacken: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  let stand: AnwendStand;
  try {
    stand = inhaltLesen(text);
  } catch (e) {
    if (e instanceof StandFehler || e instanceof VorgangFehler)
      throw new VollstandFehler(e.message);
    throw e;
  }
  if (stand.eingang !== k.eingang || stand.kette !== k.kette)
    throw new VollstandFehler('Eingang oder Kette im Inhalt passen nicht zum Kopf');
  if (standPruefwert(stand) !== k.pruefwert)
    throw new VollstandFehler(
      'Der Prüfwert des Stands stimmt nicht – der Vollstand ist nicht echt',
    );
  const eigene = o.eigeneKette?.(k.eingang);
  if (eigene !== undefined && eigene !== k.kette)
    throw new VollstandFehler(
      `Gabelung: Die Kette des Vollstands bei Eingang ${k.eingang} weicht von der eigenen ab`,
    );
  return stand;
}

// ---- marks --------------------------------------------------------------------------------------------

const MARKE = /^vollstand-marke:(\d{1,15}):([0-9a-f]{64})$/;
export const markeGrund = (eingang: number, pruefwert: string) =>
  `vollstand-marke:${eingang}:${pruefwert}`;

export interface Marke {
  readonly geraet: string;
  readonly eingang: number;
  readonly pruefwert: string;
  readonly kennung: string;
}

/** Reads a mark out of a transaction of kind `vollstand-marke` (`undefined` for anything else). */
export function markeLesen(v: Vorgang): Marke | undefined {
  if (v.kopf.art !== 'vollstand-marke' || v.kopf.teile.length > 0 || v.kopf.grund === undefined)
    return undefined;
  const m = MARKE.exec(v.kopf.grund);
  if (!m) return undefined;
  return {
    geraet: v.kopf.geraet,
    eingang: Number(m[1]),
    pruefwert: m[2] ?? '',
    kennung: vorgangKennung(v.kopf),
  };
}

export interface MarkeEingabe {
  readonly verein: string;
  readonly geraet: string;
  /** The next number of this device. */
  readonly nr: number;
  readonly benutzer: string;
  readonly seite: string;
  readonly geraetezeit: string;
  readonly signierer: VorgangSignierer;
  readonly zufall?: Zufall;
}

/** The signed mark of this device for the state it holds now (receipt number and check value). */
export async function markeErzeugen(stand: AnwendStand, e: MarkeEingabe): Promise<Vorgang> {
  const v = await vorgangErzeugen(
    {
      verein: e.verein,
      geraet: e.geraet,
      nr: e.nr,
      basis: stand.eingang,
      basisKette: stand.kette,
      benutzer: e.benutzer,
      seite: e.seite,
      art: 'vollstand-marke',
      geraetezeit: e.geraetezeit,
      grund: markeGrund(stand.eingang, standPruefwert(stand)),
      teile: [],
    },
    e.zufall,
  );
  return vorgangSignieren(v, e.signierer);
}

/**
 * The marks among the given transactions whose signature is valid for the device they name; others are
 * dropped. `schluesselVon` gives a device's signing key (from the stock's device objects).
 */
export async function markenPruefen(
  vorgaenge: readonly Vorgang[],
  schluesselVon: (geraet: string) => Promise<string | undefined> | string | undefined,
): Promise<Marke[]> {
  const aus: Marke[] = [];
  for (const v of vorgaenge) {
    const m = markeLesen(v);
    if (!m) continue;
    const key = await schluesselVon(m.geraet);
    if (key === undefined) continue;
    const r = await vorgangPruefen(v, { signaturSchluessel: key, geraet: m.geraet });
    if (r.ok) aus.push(m);
  }
  return aus;
}

export interface Bestaetigung {
  readonly bestaetigt: boolean;
  /** The other devices whose mark agrees. */
  readonly durch: readonly string[];
  /** Marks for the same receipt number with another value (a fork or a faulty device). */
  readonly widerspruch: readonly Marke[];
}

/**
 * Decision 6: a full state counts for a new device once the mark of at least ONE OTHER device (not its
 * creator, not the one asking) has the same receipt number and check value. A device that marked two
 * different values for this number counts for nothing. Any mark with another value for this number (a
 * fork or a faulty device) withholds the confirmation: the device then takes an older full state.
 */
export function vollstandBestaetigung(
  kopf: Pick<VollstandKopf, 'eingang' | 'pruefwert' | 'geraet'>,
  marken: readonly Marke[],
  eigenesGeraet?: string,
): Bestaetigung {
  const zuN = marken.filter((m) => m.eingang === kopf.eingang);
  const werteJeGeraet = new Map<string, Set<string>>();
  for (const m of zuN) {
    const s = werteJeGeraet.get(m.geraet) ?? new Set<string>();
    s.add(m.pruefwert);
    werteJeGeraet.set(m.geraet, s);
  }
  const durch = [...werteJeGeraet.entries()]
    .filter(
      ([g, w]) => g !== kopf.geraet && g !== eigenesGeraet && w.size === 1 && w.has(kopf.pruefwert),
    )
    .map(([g]) => g)
    .sort();
  return {
    bestaetigt: durch.length > 0 && zuN.every((m) => m.pruefwert === kopf.pruefwert),
    durch,
    widerspruch: zuN.filter((m) => m.pruefwert !== kopf.pruefwert),
  };
}

export interface Kandidat {
  readonly kopf: VollstandKopf;
}

/**
 * The newest full state a new device may take: the one with the highest receipt number (at most
 * `hoechstens`) that is confirmed by another device's mark. None = replay from the beginning.
 */
export function vollstandWaehlen<T extends Kandidat>(
  kandidaten: readonly T[],
  marken: readonly Marke[],
  opt: { hoechstens?: number; eigenesGeraet?: string } = {},
): { gewaehlt?: T; unbestaetigt: readonly T[] } {
  const passend = kandidaten
    .filter((k) => opt.hoechstens === undefined || k.kopf.eingang <= opt.hoechstens)
    .sort((a, b) => b.kopf.eingang - a.kopf.eingang);
  const unbestaetigt: T[] = [];
  for (const k of passend) {
    if (vollstandBestaetigung(k.kopf, marken, opt.eigenesGeraet).bestaetigt) {
      return { gewaehlt: k, unbestaetigt };
    }
    unbestaetigt.push(k);
  }
  return { unbestaetigt };
}

/** Notes where marks disagree with this device's own state or with each other; nothing is repaired. */
export function markenAbweichungen(stand: AnwendStand, marken: readonly Marke[]): string[] {
  const aus: string[] = [];
  const nachN = new Map<number, Map<string, string[]>>();
  for (const m of marken) {
    const w = nachN.get(m.eingang) ?? new Map<string, string[]>();
    w.set(m.pruefwert, [...(w.get(m.pruefwert) ?? []), m.geraet]);
    nachN.set(m.eingang, w);
  }
  for (const [n, w] of [...nachN.entries()].sort((a, b) => a[0] - b[0])) {
    if (w.size > 1)
      aus.push(
        `Gabelung: Zu Eingang ${n} melden die Geräte unterschiedliche Stände (${[...w.values()].map((g) => [...new Set(g)].sort().join('/')).join(' gegen ')}) – der Server zeigt verschiedenen Geräten Verschiedenes`,
      );
    else if (n === stand.eingang && !w.has(standPruefwert(stand)))
      aus.push(
        `Gabelung: Zu Eingang ${n} weicht der Stand dieses Geräts von dem der Geräte ${[...new Set([...w.values()].flat())].sort().join(', ')} ab`,
      );
  }
  return aus;
}

// ---- recomputing from a full state --------------------------------------------------------------------

/**
 * Recomputes from a full state (forgery suspicion): applies the packages after
 * the full state again; where a device signed two different transactions with one number, BOTH — and every
 * later one of that device — are rejected from the start, so the first of them is not left applied.
 * Packages may come in any order and with repeats (`eingaengeAnwenden`).
 */
export function neuAbVollstand(
  vollstand: AnwendStand,
  eingaenge: readonly Eingangsvorgang[],
  kontextFuer: (e: Eingangsvorgang) => AnwendKontext,
): {
  stand: AnwendStand;
  ergebnisse: readonly VorgangErgebnis[];
  wartend: readonly Eingangsvorgang[];
  /** Devices found with two different transactions under one number, and the lowest such number. */
  verdaechtig: ReadonlyMap<string, number>;
} {
  const koepfe = new Map<string, Set<string>>();
  for (const e of eingaenge) {
    const k = vorgangKennung(e.vorgang.kopf);
    const h = sha256Hex(kanonisch(e.vorgang.kopf));
    koepfe.set(k, (koepfe.get(k) ?? new Set<string>()).add(h));
  }
  const verdaechtig = new Map<string, number>();
  for (const [k, hs] of koepfe) {
    if (hs.size < 2) continue;
    const i = k.lastIndexOf(':');
    const g = k.slice(0, i);
    const nr = Number(k.slice(i + 1));
    verdaechtig.set(g, Math.min(nr, verdaechtig.get(g) ?? nr));
  }
  const r = eingaengeAnwenden(vollstand, eingaenge, (e) => {
    const k = e.vorgang.kopf;
    const ab = verdaechtig.get(k.geraet);
    const kontext = kontextFuer(e);
    if (ab !== undefined && k.nr >= ab)
      return {
        ...kontext,
        echtheit: `Das Gerät ${k.geraet} hat zwei verschiedene Vorgänge mit Nummer ${ab} signiert (Neuberechnung)`,
      };
    return kontext;
  });
  return { ...r, verdaechtig };
}

// ---- when to make one -----------------------------------------------------------------------------------

/**
 * A device with the right „Sicherung“ makes a full state once 500 transactions or 30 days have passed since
 * the last one (and something new has come), and on demand. `letzter` = receipt number and server time (epoch
 * milliseconds) of the last one known; none known = due as soon as there is anything.
 */
export function vollstandFaellig(
  letzter: { readonly eingang: number; readonly zeitMs: number } | undefined,
  eingang: number,
  jetztMs: number,
): boolean {
  if (eingang <= 0) return false;
  if (letzter === undefined) return true;
  if (eingang <= letzter.eingang) return false;
  return (
    eingang - letzter.eingang >= VOLLSTAND_NACH_VORGAENGEN ||
    jetztMs - letzter.zeitMs >= VOLLSTAND_NACH_TAGEN * 86_400_000
  );
}
