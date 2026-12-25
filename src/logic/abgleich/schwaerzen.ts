// Z6 „Schwärzen“ (Art. 17): really removing a person's personal data
// from the club's stock, from the log and from every earlier transaction, while heads, signatures and the
// chain stay checkable. Pure logic:
//
//   schwaerzungsTeile(b, personId)  which objects and fields a redaction of the person covers (names only)
//   schwaerzungsVorschau(...)       what will be removed, in numbers, for the page
//   bestandSchwaerzen(b, ziel, …)   the effect on a stock: every entry of these fields gets `wert: null`
//                                   with the mark `geschwaerzt`; every log line of these fields likewise;
//                                   open proposals on them are refused
//   standSchwaerzen(s, eintrag)     the same on a whole application state (held-back transactions too);
//                                   the „Schwärzungsliste“ applies it again after a restore or a join
//   auftrag*                        the deletion order for the server (`bv-schwaerzung:1`): which packages
//                                   are replaced by redacted copies, which documents and full states go
//
// Applying a transaction of kind `schwaerzen` lives in `anwenden.ts` (it uses `bestandSchwaerzen`).
import { BestandFehler } from '../modell/bestand';
import { kanonisch } from '../modell/kanonisch';
import type { Aenderung, Bestand, Feld, Objekt } from '../modell/typen';
import type { AnwendStand } from './anwenden';
import type { Ausgang, Vorgang } from './vorgang';
import { darfSeiteSchreiben } from '../rechte/rechte';
import { benutzerGesperrt, geraetBenutzer, geraetStatus } from '../rechte/vertrauen';
import type { Tag } from '../modell/typen';
import { sha256Hex } from '../sha256';
import {
  VorgangFehler,
  feldSchwaerzen,
  vorgangSchwaerzenNach,
  type SchwaerzZiel,
  type TeilInhalt,
} from './vorgang';

/** The mark on the person that a redaction was applied (value: the server day). */
export const FELD_GESCHWAERZT = 'geschwaerztAm';
/** The page whose write right a redaction needs (decision 7 / 10: page „Datenschutz“). */
export const SCHWAERZEN_SEITE = 'datenschutz';

/**
 * The reason a transaction gets that wrote old content into redacted fields — the same words whether the
 * device judges the original (old `vorher`) or its redacted copy (skeleton after its redaction), so every
 * device ends with the same outcome.
 */
export const INHALT_ENTFERNT =
  'Inhalt entfernt (geschwärzt): nach der Schwärzung nicht mehr anwendbar';

/** Person fields that stay (technical markers, no personal data). */
const BEHALTEN_PERSON: ReadonlySet<string> = new Set([
  'art',
  'geloescht',
  'zusammengefuehrtMit',
  'keineDublette',
  'anonymisiertAm',
  FELD_GESCHWAERZT,
]);

/** Kinds of objects of the person whose fields are all personal (plan: addresses, contacts, bank accounts). */
const GANZ: ReadonlySet<Objekt['art']> = new Set(['anschrift', 'kontakt', 'bankverbindung']);
/** Single fields of other objects of the person: document names, consent notes. */
const EINZELN: Readonly<Partial<Record<Objekt['art'], readonly string[]>>> = {
  dokument: ['name'],
  einwilligung: ['nachweis'],
};

/** The covered fields as a lookup: object id → field names. */
export type SchwaerzZiele = ReadonlyMap<string, ReadonlySet<string>>;

export const zielVon =
  (z: SchwaerzZiele): SchwaerzZiel =>
  (objektId, feld) =>
    z.get(objektId)?.has(feld) === true;

/** The parts of a transaction of kind `schwaerzen` as a lookup. */
export function zieleAus(teile: readonly TeilInhalt[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const t of teile) {
    if (t.typ !== 'schwaerzen') continue;
    const s = m.get(t.objektId) ?? new Set<string>();
    for (const f of t.felder) s.add(f);
    m.set(t.objektId, s);
  }
  return m;
}

/** Every field name of an object: those it has and those its log lines name (a field may be empty now). */
function feldnamen(o: Objekt, zeilen: readonly Aenderung[]): string[] {
  const n = new Set(Object.keys(o.felder));
  for (const a of zeilen) n.add(a.feld);
  return [...n].sort();
}

/**
 * Which objects and fields a redaction of the person covers: every personal field of the person (not the
 * technical marks), every field of their addresses, contacts and bank accounts, the names of their
 * documents and the notes of their consents — the fields they have now and those their log names. Sorted
 * (the same on every device). Memberships, mandates, the fee account and honours stay (retention).
 */
export function schwaerzungsTeile(b: Bestand, personId: string): TeilInhalt[] {
  const p = b.objekte.get(personId);
  if (p?.art !== 'person') throw new BestandFehler('Keine Person');
  const zeilen = new Map<string, Aenderung[]>();
  for (const a of b.protokoll) zeilen.set(a.objektId, [...(zeilen.get(a.objektId) ?? []), a]);
  const teile: TeilInhalt[] = [
    {
      typ: 'schwaerzen',
      objektId: personId,
      felder: feldnamen(p, zeilen.get(personId) ?? []).filter((f) => !BEHALTEN_PERSON.has(f)),
    },
  ];
  const andere = [...b.objekte.values()]
    .filter((o) => o.bezug.personId === personId && o.id !== personId)
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  for (const o of andere) {
    const alle = feldnamen(o, zeilen.get(o.id) ?? []);
    const felder = GANZ.has(o.art) ? alle : alle.filter((f) => (EINZELN[o.art] ?? []).includes(f));
    if (felder.length > 0) teile.push({ typ: 'schwaerzen', objektId: o.id, felder });
  }
  return teile;
}

export interface Schwaerzungsvorschau {
  /** Objects with fields to redact (the person included). */
  readonly objekte: number;
  /** Fields in all. */
  readonly felder: number;
  /** Entries whose value goes (in the fields now). */
  readonly eintraege: number;
  /** Lines of the log whose values go (also proposals and the history of the take-over). */
  readonly protokollzeilen: number;
  /** Open proposals that are refused. */
  readonly vorschlaege: number;
  /** Per kind of object: how many. */
  readonly arten: Readonly<Record<string, number>>;
}

/** What a redaction of the person would remove, in numbers (for the page, before it is confirmed). */
export function schwaerzungsVorschau(
  b: Bestand,
  teile: readonly TeilInhalt[],
): Schwaerzungsvorschau {
  const ziele = zieleAus(teile);
  const ziel = zielVon(ziele);
  let felder = 0;
  let eintraege = 0;
  const arten: Record<string, number> = {};
  for (const [id, f] of ziele) {
    const o = b.objekte.get(id);
    if (!o) continue;
    arten[o.art] = (arten[o.art] ?? 0) + 1;
    felder += f.size;
    for (const name of f)
      eintraege += (o.felder[name] ?? []).filter((e) => e.geschwaerzt !== true).length;
  }
  let protokollzeilen = 0;
  let vorschlaege = 0;
  for (const a of b.protokoll) {
    if (!ziel(a.objektId, a.feld)) continue;
    protokollzeilen++;
    if (a.status === 'vorschlag') vorschlaege++;
  }
  return { objekte: ziele.size, felder, eintraege, protokollzeilen, vorschlaege, arten };
}

/** Who refuses the open proposals on the redacted fields (the redaction's author, its device time). */
export interface Schwaerzer {
  readonly benutzer: string;
  readonly am: string;
}

const zeileSchwaerzen = (a: Aenderung, wer: Schwaerzer): Aenderung => ({
  ...a,
  vorher: feldSchwaerzen(a.vorher),
  nachher: feldSchwaerzen(a.nachher),
  ...(a.status === 'vorschlag'
    ? {
        status: 'verworfen' as const,
        entschiedenVon: wer.benutzer,
        entschiedenAm: wer.am,
        grund: 'geschwärzt',
      }
    : {}),
});

/**
 * The effect of a redaction on a stock: every entry of the covered fields gets `wert: null` with the mark
 * `geschwaerzt` (dates, author and source stay), every log line of these fields likewise (`vorher` and
 * `nachher`), and an open proposal on them is refused (its values are gone). Pure and idempotent: the same
 * stock and redaction give the same result everywhere, a second time changes nothing.
 */
export function bestandSchwaerzen(b: Bestand, ziele: SchwaerzZiele, wer: Schwaerzer): Bestand {
  const ziel = zielVon(ziele);
  const objekte = new Map(b.objekte);
  for (const [id, f] of ziele) {
    const o = objekte.get(id);
    if (!o) continue;
    const felder: Record<string, Feld> = { ...o.felder };
    for (const name of f)
      if (felder[name] !== undefined) felder[name] = feldSchwaerzen(felder[name]);
    objekte.set(id, { ...o, felder });
  }
  const protokoll = b.protokoll.map((a) =>
    ziel(a.objektId, a.feld) ? zeileSchwaerzen(a, wer) : a,
  );
  return { objekte, protokoll };
}

// ---- the list of redactions („Schwärzungsliste“) ------------------------------------------------------

/**
 * One entry of the list: the head data of an applied redaction without any content (ids and field names
 * only). Applied again on a state loaded from an older full state or backup (`standSchwaerzen`), so data
 * that the club redacted never shows again; the transaction itself redacts it once more at its place.
 */
export interface Schwaerzungseintrag {
  /** `<device>:<number>` of the transaction of kind `schwaerzen`. */
  readonly kennung: string;
  readonly eingang: number;
  readonly benutzer: string;
  readonly am: string;
  /** Object id → field names. */
  readonly ziele: readonly (readonly [string, readonly string[]])[];
}

export const zieleVonEintrag = (e: Schwaerzungseintrag): SchwaerzZiele =>
  new Map(e.ziele.map(([id, f]) => [id, new Set(f)]));

/**
 * Applies a redaction to a whole application state: the stock (`bestandSchwaerzen`) and the held-back
 * transactions (their parts become skeletons). Receipt number, chain, outcomes stay: this is the
 * re-application of the list, not the transaction.
 */
export function standSchwaerzen(s: AnwendStand, e: Schwaerzungseintrag): AnwendStand {
  const ziele = zieleVonEintrag(e);
  const ziel = zielVon(ziele);
  const zurueck = new Map(s.zurueck);
  for (const [key, z] of s.zurueck) {
    const v = vorgangSchwaerzenNach(z.vorgang, ziel, e.kennung);
    if (v) zurueck.set(key, { ...z, vorgang: v });
  }
  return {
    ...s,
    bestand: bestandSchwaerzen(s.bestand, ziele, { benutzer: e.benutzer, am: e.am }),
    zurueck,
  };
}

/** Strict reading of a stored list entry (`undefined` = not an entry). */
export function schwaerzungseintragLesen(x: unknown): Schwaerzungseintrag | undefined {
  if (typeof x !== 'object' || x === null) return undefined;
  const o = x as Record<string, unknown>;
  if (
    typeof o.kennung !== 'string' ||
    !/^[A-Za-z0-9_-]{1,64}:[0-9]{1,16}$/.test(o.kennung) ||
    typeof o.eingang !== 'number' ||
    !Number.isSafeInteger(o.eingang) ||
    typeof o.benutzer !== 'string' ||
    typeof o.am !== 'string' ||
    !Array.isArray(o.ziele) ||
    o.ziele.length > 500
  )
    return undefined;
  const ziele: [string, string[]][] = [];
  for (const z of o.ziele) {
    if (!Array.isArray(z) || z.length !== 2 || typeof z[0] !== 'string' || !Array.isArray(z[1]))
      return undefined;
    if (!(z[1] as unknown[]).every((f) => typeof f === 'string')) return undefined;
    ziele.push([z[0], z[1] as string[]]);
  }
  return {
    kennung: o.kennung,
    eingang: o.eingang,
    benutzer: o.benutzer,
    am: o.am,
    ziele,
  };
}

/**
 * Which redacted copy the server gets for a transaction at receipt `eingang` (the deletion order): every
 * transaction before the redaction that touches the fields, and those after it that were rejected for old
 * content (`INHALT_ENTFERNT`); a change written after the redaction that applied is new data and stays.
 * `undefined` = the package stays as it is.
 */
export function kopieFuerAuftrag(
  v: Vorgang,
  eingang: number,
  schwaerzung: {
    readonly kennung: string;
    readonly eingang: number;
    readonly ziele: SchwaerzZiele;
  },
  ausgang: Ausgang | undefined,
): Vorgang | undefined {
  if (eingang === schwaerzung.eingang) return undefined;
  if (
    eingang > schwaerzung.eingang &&
    !(ausgang?.art === 'abgelehnt' && ausgang.grund === INHALT_ENTFERNT)
  )
    return undefined;
  return vorgangSchwaerzenNach(v, zielVon(schwaerzung.ziele), schwaerzung.kennung);
}

// ---- the deletion order for the server ------------------------------------------------------------------

export const AUFTRAG_FORMAT = 'bv-schwaerzung:1';
/** The text a device signs for an order (like the server's request text: a prefix line, then the hash). */
export const AUFTRAG_SIGNATUR_KOPF = 'bv-schwaerzung-signatur:1\n';

/** One package the server replaces by its redacted copy (the copy lies on the server as a document first). */
export interface AuftragPaket {
  readonly nr: number;
  /** SHA-256 (hex) of the package's bytes now. */
  readonly alt: string;
  /** SHA-256 (hex) of the redacted copy = id of the document that holds it. */
  readonly neu: string;
  /** Signature of the ordering device over the copy (the package signature, `bv-paket-signatur:1`). */
  readonly signatur: string;
}

/** The deletion order (decision 7): what the server removes once two entitled devices signed it. */
export interface Loeschauftrag {
  readonly f: typeof AUFTRAG_FORMAT;
  readonly verein: string;
  /** `<device>:<number>` of the transaction of kind `schwaerzen` the order follows. */
  readonly schwaerzung: string;
  /** The receipt number of that transaction. */
  readonly eingang: number;
  readonly pakete: readonly AuftragPaket[];
  /** Documents (block documents of redacted transactions, files of the person) the server deletes. */
  readonly dokumente: readonly string[];
  /** Full states the server deletes (all older ones; a new one follows). */
  readonly vollstaende: readonly string[];
}

const HEX64 = /^[0-9a-f]{64}$/;
const SIG = /^[A-Za-z0-9_-]{1,200}$/;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
export const AUFTRAG_GRENZEN = { pakete: 2000, dokumente: 5000, vollstaende: 400 } as const;

/** The order as text (canonical: the same order gives the same text, the second device compares it). */
export function auftragText(a: Loeschauftrag): string {
  return kanonisch({
    ...a,
    pakete: [...a.pakete].sort((x, y) => x.nr - y.nr),
    dokumente: [...new Set(a.dokumente)].sort(),
    vollstaende: [...new Set(a.vollstaende)].sort(),
  });
}

/** The order's id: SHA-256 of its text (hex). */
export const auftragKennung = (text: string): string => sha256Hex(text);

/** The bytes a device signs for an order. */
export const auftragSignaturBytes = (text: string): Uint8Array =>
  new TextEncoder().encode(AUFTRAG_SIGNATUR_KOPF + auftragKennung(text));

/** Reads an order strictly (the text must be its canonical form). */
export function auftragLesen(text: string): Loeschauftrag {
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    throw new VorgangFehler('Löschauftrag: kein JSON');
  }
  const o = roh as Record<string, unknown>;
  const fehl = (was: string): never => {
    throw new VorgangFehler(`Löschauftrag: ${was}`);
  };
  if (typeof o !== 'object' || o === null || Array.isArray(o)) fehl('kein Objekt');
  const schluessel = Object.keys(o).sort().join(',');
  if (schluessel !== 'dokumente,eingang,f,pakete,schwaerzung,verein,vollstaende')
    fehl('unerwartete Schlüssel');
  if (o.f !== AUFTRAG_FORMAT) fehl('Format unbekannt');
  if (typeof o.verein !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(o.verein)) fehl('Verein');
  if (typeof o.schwaerzung !== 'string' || !/^[A-Za-z0-9_-]{1,64}:[0-9]{1,16}$/.test(o.schwaerzung))
    fehl('Schwärzung');
  if (typeof o.eingang !== 'number' || !Number.isSafeInteger(o.eingang) || o.eingang < 1)
    fehl('Eingang');
  const pakete = o.pakete;
  if (!Array.isArray(pakete) || pakete.length > AUFTRAG_GRENZEN.pakete) fehl('Pakete');
  const p = (pakete as unknown[]).map((x): AuftragPaket => {
    const e = x as Record<string, unknown>;
    if (
      typeof e !== 'object' ||
      e === null ||
      Object.keys(e).sort().join(',') !== 'alt,neu,nr,signatur' ||
      typeof e.nr !== 'number' ||
      !Number.isSafeInteger(e.nr) ||
      e.nr < 1 ||
      typeof e.alt !== 'string' ||
      !HEX64.test(e.alt) ||
      typeof e.neu !== 'string' ||
      !HEX64.test(e.neu) ||
      typeof e.signatur !== 'string' ||
      !SIG.test(e.signatur)
    )
      return fehl('Paket ungültig');
    return { nr: e.nr, alt: e.alt, neu: e.neu, signatur: e.signatur };
  });
  if (new Set(p.map((x) => x.nr)).size !== p.length) fehl('Paket doppelt');
  const liste = (v: unknown, muster: RegExp, max: number, was: string): string[] => {
    if (!Array.isArray(v) || v.length > max) fehl(was);
    for (const x of v as unknown[]) if (typeof x !== 'string' || !muster.test(x)) fehl(was);
    return v as string[];
  };
  const a: Loeschauftrag = {
    f: AUFTRAG_FORMAT,
    verein: o.verein as string,
    schwaerzung: o.schwaerzung as string,
    eingang: o.eingang as number,
    pakete: p,
    dokumente: liste(o.dokumente, HEX64, AUFTRAG_GRENZEN.dokumente, 'Dokumente'),
    vollstaende: liste(o.vollstaende, DATUM, AUFTRAG_GRENZEN.vollstaende, 'Vollstände'),
  };
  if (auftragText(a) !== text) fehl('nicht in kanonischer Form');
  return a;
}

// ---- the rights extract for the server ------------------------------------------------------------------

/** One line of the rights extract: a device, the user it belongs to, may the user write „Datenschutz“? */
export interface AuszugZeile {
  readonly geraetId: string;
  readonly benutzer: string;
  readonly datenschutz: boolean;
}

/**
 * The rights extract a verwalter device sends to the server (decision 7: the server checks the two
 * signatures of a deletion order against it): every active device of the stock with its user and whether
 * that user, not blocked, may write the page „Datenschutz“ on the day. Sorted by device.
 */
export function rechteauszugAus(b: Bestand, tag: Tag): AuszugZeile[] {
  const aus: AuszugZeile[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'geraet' || !o.id.startsWith('geraet:')) continue;
    const geraetId = o.id.slice('geraet:'.length);
    if (!/^[0-9a-f]{32}$/.test(geraetId) || geraetStatus(b, geraetId) !== 'aktiv') continue;
    const benutzer = geraetBenutzer(b, geraetId);
    if (benutzer === undefined) continue;
    aus.push({
      geraetId,
      benutzer,
      datenschutz:
        !benutzerGesperrt(b, benutzer) && darfSeiteSchreiben(b, benutzer, SCHWAERZEN_SEITE, tag),
    });
  }
  return aus.sort((x, y) => (x.geraetId < y.geraetId ? -1 : x.geraetId > y.geraetId ? 1 : 0));
}
