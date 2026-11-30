// The transaction („Vorgang“) of the merge model for Weg D:
// everything one user action writes is one signed unit. The signed head names the device, its gapless
// number, the base it knew, user, page, kind, atomicity, uniqueness keys and read preconditions, and holds
// one SALTED check value per part (SHA-256 over a 16-byte random salt and the canonical part). The parts'
// content and salt travel beside the head and can be removed later (redaction) while the signature stays
// checkable. Pure logic: the signing key is injected (`VorgangSignierer`), nothing here reads a clock or
// a store. Applying a transaction to a stock is the next step (Z2).
import { kanonisch } from '../modell/kanonisch';
import { istObjektart } from '../modell/objektarten';
import type { Aenderung, Feld, Objektart, Quelle } from '../modell/typen';
import { base64url, fromBase64url } from '../echtheit/base64url';
import { SIGNATUR_ALGO, oeffentlichImportieren } from '../echtheit/geraetecode';
import { feldLesen } from './austausch';
import { sha256Bytes, sha256Hex } from './sha256';

export const VORGANG_FORMAT = 'bv-vorgang:1';
export const BLOCK_FORMAT = 'bv-vorgang-block:1';
export const VORGANG_SIGNATUR_KOPF = 'bv-vorgang-signatur:1\n';

/**
 * Limits of reading and creating (size limits of a transaction). A small transaction is embedded (head and
 * parts in one text, at most `eingebettet` parts, keys and preconditions each, and `bytes` of text). A larger
 * one keeps a small signed head (`kopfBytes`) and puts the content of the parts — and long lists of
 * uniqueness keys and read preconditions — into content blocks of at most `blockBytes`; all of it together
 * stays below `gesamtBytes`. Every block fits one package of the server (256 KB).
 */
export const VORGANG_GRENZEN = {
  /** Parts in all (embedded or in blocks). */
  teile: 20000,
  /** Parts, keys and preconditions of an embedded transaction, each. */
  eingebettet: 500,
  /** Text of an embedded transaction. */
  bytes: 200 * 1024,
  /** Text of the head of a transaction with blocks. */
  kopfBytes: 64 * 1024,
  /** Text of one content block. */
  blockBytes: 200 * 1024,
  /** All blocks together. */
  gesamtBytes: 8 * 1024 * 1024,
  /** Blocks of one transaction. */
  bloecke: 64,
  eintraege: 200,
  /** Uniqueness keys / read preconditions in all. */
  eindeutig: 20000,
  voraussetzungen: 20000,
  bezugEintraege: 50,
  /** Log lines of one history part (`typ: 'verlauf'`). */
  verlaufZeilen: 25,
  /** Fields named by one redaction part (`typ: 'schwaerzen'`). */
  schwaerzenFelder: 200,
} as const;

/** The size one block is filled to when splitting (the rest of the 200 KB is room for the frame). */
const BLOCK_ZIEL = 160 * 1024;

export class VorgangFehler extends Error {}

export const VORGANG_ARTEN = [
  'aendern',
  'entscheidung',
  'schwaerzen',
  'genesis',
  'vollstand-marke',
  'regelstand',
  /**
   * Proposals taken in by a device with write right from what a device handed in after its offline lock was
   * lifted (`io/abgleich/vorschlaege.ts`): applied as proposals only, nothing changes until a user decides.
   */
  'vorschlag',
] as const;
export type VorgangArt = (typeof VORGANG_ARTEN)[number];

/** A read precondition: a field the transaction read but did not write, with the check value it had. */
export interface Voraussetzung {
  readonly objektId: string;
  readonly feld: string;
  readonly pruef: string;
}

/**
 * The head's entry for one content block: its index, how many parts it holds and its check value
 * (SHA-256 over the index, the parts' salted check values and the check values of the lists in it; stays
 * valid when parts are redacted).
 */
export interface BlockKopf {
  readonly i: number;
  readonly n: number;
  readonly pruef: string;
}

/** The head's entry for one part: its index and the salted check value (hex SHA-256). */
export interface TeilKopf {
  readonly i: number;
  readonly pruef: string;
}

/** The content of one part. */
export type TeilInhalt =
  | {
      readonly typ: 'anlegen';
      readonly objektId: string;
      readonly objektart: Objektart;
      readonly bezug: Readonly<Record<string, string>>;
    }
  | {
      readonly typ: 'feld';
      readonly objektId: string;
      readonly feld: string;
      /** The whole list as the writing device knew it. */
      readonly vorher: Feld;
      readonly nachher: Feld;
    }
  | {
      /**
       * Log lines of one object that came with a take-over (e.g. the old program's history, source
       * `spg-protokoll`): appended to the log, no effect on any field. Only for the founding.
       */
      readonly typ: 'verlauf';
      readonly objektId: string;
      readonly zeilen: readonly VerlaufZeile[];
    }
  | {
      /**
       * Z6, only in a transaction of kind `schwaerzen`: the fields of one object whose content is removed
       * (names only, no values — the part itself carries no personal data).
       */
      readonly typ: 'schwaerzen';
      readonly objektId: string;
      readonly felder: readonly string[];
    };

/** One log line of a history part: a line of the log without its object (the part names it) and without receipt data. */
export type VerlaufZeile = Omit<
  Aenderung,
  'objektId' | 'eingang' | 'vorgang' | 'ergebnis' | 'status'
> & {
  readonly status: 'angewendet' | 'uebernommen' | 'verworfen';
};

/** Content and salt of one part: unsigned, removable (redaction). */
export interface TeilDaten {
  /** 16 random bytes, base64url; `''` for a redacted part (`geschwaerzt`). */
  readonly salz: string;
  readonly inhalt: TeilInhalt;
  /**
   * Z6: the part was redacted by the transaction of kind `schwaerzen` named here (`<device>:<number>`):
   * salt gone (its check value can no longer be checked), `inhalt` is the skeleton — the same part with
   * the values of the redacted fields replaced by `null` (`feldSchwaerzen`), everything else as it was.
   */
  readonly geschwaerzt?: string;
}

/** One part inside a block: its salted check value and, until redacted, its content. */
export interface BlockTeil {
  readonly pruef: string;
  readonly daten: TeilDaten | null;
}

/** A content block: parts and, in transactions with blocks, a share of the keys and preconditions. */
export interface VorgangBlock {
  readonly teile: readonly BlockTeil[];
  readonly eindeutig?: readonly string[];
  readonly voraussetzungen?: readonly Voraussetzung[];
}

/** The signed head. */
export interface VorgangKopf {
  readonly v: 1;
  /** The club's id (against packages of another club). */
  readonly verein: string;
  readonly geraet: string;
  /** 1, 2, 3 … per device, gapless. */
  readonly nr: number;
  /** The highest receipt number the device had applied when writing. */
  readonly basis: number;
  /** Chain value up to `basis` (empty before the first package). */
  readonly basisKette: string;
  readonly benutzer: string;
  readonly seite: string;
  readonly art: VorgangArt;
  /** All or nothing (run, reversal, merge). */
  readonly atomar: boolean;
  /** Display only. */
  readonly geraetezeit: string;
  readonly grund?: string;
  /** Embedded transactions: one entry per part. Empty when the content lies in blocks. */
  readonly teile: readonly TeilKopf[];
  /** Registered uniqueness keys, e.g. `mitgliedsnummer:0123` (empty when in blocks). */
  readonly eindeutig: readonly string[];
  /** Empty when in blocks. */
  readonly voraussetzungen: readonly Voraussetzung[];
  /** Only for `entscheidung`. */
  readonly bezugVorschlag?: string;
  /** Large transactions: the content blocks (then `teile`, `eindeutig` and `voraussetzungen` are empty). */
  readonly blocks?: readonly BlockKopf[];
}

export interface Vorgang {
  readonly kopf: VorgangKopf;
  /** ECDSA P-256 (IEEE P1363), base64url; absent until signed. */
  readonly signatur?: string;
  /** Embedded: parallel to `kopf.teile`; `null` = redacted (content and salt removed). `[]` with blocks. */
  readonly teile: readonly (TeilDaten | null)[];
  /**
   * With `kopf.blocks`: parallel to it; `undefined` = not here yet (the transaction counts only when all are
   * here), `null` = redacted whole (replaced by the check value in the head).
   */
  readonly bloecke?: readonly (VorgangBlock | null | undefined)[];
}

/** What a caller gives to `vorgangErzeugen` (head fields and the parts' content). */
export interface VorgangEingabe {
  readonly verein: string;
  readonly geraet: string;
  readonly nr: number;
  readonly basis: number;
  readonly basisKette: string;
  readonly benutzer: string;
  readonly seite: string;
  readonly art: VorgangArt;
  readonly atomar?: boolean;
  readonly geraetezeit: string;
  readonly grund?: string;
  readonly eindeutig?: readonly string[];
  readonly voraussetzungen?: readonly Voraussetzung[];
  readonly bezugVorschlag?: string;
  readonly teile: readonly TeilInhalt[];
}

/** Signs bytes under the device's key (ECDSA P-256, IEEE P1363, base64url); injected. */
export interface VorgangSignierer {
  readonly signieren: (bytes: Uint8Array) => Promise<string>;
}

/** Random bytes; injectable for reproducible tests. */
export type Zufall = (laenge: number) => Uint8Array;
const echterZufall: Zufall = (n) => crypto.getRandomValues(new Uint8Array(n));

/**
 * How a transaction ended, as shown to its author. Computed by
 * `vorgangAnwenden` (`anwenden.ts`); `ausgangText` words it.
 */
export type Ausgang =
  | { readonly art: 'gesendet'; readonly eingang?: number }
  | { readonly art: 'uebernommen' }
  | { readonly art: 'gleich' }
  | { readonly art: 'vorschlag'; readonly grund?: string }
  | { readonly art: 'abgelehnt'; readonly grund: string }
  | { readonly art: 'nummer-neu'; readonly alt: string; readonly neu: string };
export const AUSGANG_ARTEN = [
  'gesendet',
  'uebernommen',
  'gleich',
  'vorschlag',
  'abgelehnt',
  'nummer-neu',
] as const satisfies readonly Ausgang['art'][];

/** The outcome in words for the author (German, for the display). */
export function ausgangText(a: Ausgang): string {
  switch (a.art) {
    case 'gesendet':
      return a.eingang === undefined ? 'gesendet' : `gesendet (Eingang ${a.eingang})`;
    case 'uebernommen':
      return 'übernommen';
    case 'gleich':
      return 'schon so vorhanden – nichts zu tun';
    case 'vorschlag':
      return a.grund
        ? `nur noch ein Vorschlag – bitte prüfen (${a.grund})`
        : 'nur noch ein Vorschlag – bitte prüfen';
    case 'abgelehnt':
      return `abgelehnt: ${a.grund}`;
    case 'nummer-neu':
      return `Nummer neu vergeben: ${a.neu} (deine Nummer ${a.alt} war schon vergeben)`;
  }
}

export const vorgangKennung = (k: Pick<VorgangKopf, 'geraet' | 'nr'>) => `${k.geraet}:${k.nr}`;

// ---- check values and signature ---------------------------------------------------------------

/** Salted check value of a part (hex SHA-256 over salt and canonical content); synchronous and pure. */
function pruefwert(salz: string, inhalt: TeilInhalt): string {
  const s = fromBase64url(salz);
  const t = new TextEncoder().encode(kanonisch(inhalt));
  const alles = new Uint8Array(s.length + t.length);
  alles.set(s, 0);
  alles.set(t, s.length);
  return [...sha256Bytes(alles)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Check value of a content block: index, the salted check values of its parts and the check values of the
 * lists in it. It does not depend on the content of the parts, so it stays valid when parts are redacted.
 */
function blockPruef(i: number, b: VorgangBlock): string {
  return sha256Hex(
    [
      'bv-block:1',
      String(i),
      String(b.teile.length),
      ...b.teile.map((t) => t.pruef),
      sha256Hex(kanonisch(b.eindeutig ?? [])),
      sha256Hex(kanonisch(b.voraussetzungen ?? [])),
    ].join('\n'),
  );
}

/** The bytes a signature covers: a version line and the canonical head. */
export const vorgangSignaturBytes = (kopf: VorgangKopf): Uint8Array =>
  new TextEncoder().encode(VORGANG_SIGNATUR_KOPF + kanonisch(kopf));

const byteLaenge = (t: string) => new TextEncoder().encode(t).length;

function eintraegeBegrenzen(t: TeilInhalt, wo: string): void {
  if (t.typ === 'verlauf') {
    if (t.zeilen.length > VORGANG_GRENZEN.verlaufZeilen)
      throw new VorgangFehler(`${wo}: mehr als ${VORGANG_GRENZEN.verlaufZeilen} Verlaufszeilen`);
    for (const z of t.zeilen)
      for (const f of [z.vorher, z.nachher])
        if (f.length > VORGANG_GRENZEN.eintraege)
          throw new VorgangFehler(
            `${wo}: eine Verlaufszeile hat mehr als ${VORGANG_GRENZEN.eintraege} Einträge`,
          );
    return;
  }
  if (t.typ === 'schwaerzen') {
    if (t.felder.length > VORGANG_GRENZEN.schwaerzenFelder)
      throw new VorgangFehler(`${wo}: mehr als ${VORGANG_GRENZEN.schwaerzenFelder} Felder`);
    return;
  }
  if (t.typ !== 'feld') return;
  for (const [name, f] of [
    ['vorher', t.vorher],
    ['nachher', t.nachher],
  ] as const)
    if (f.length > VORGANG_GRENZEN.eintraege)
      throw new VorgangFehler(
        `${wo}: „${name}“ hat mehr als ${VORGANG_GRENZEN.eintraege} Einträge`,
      );
}

// ---- views: parts, keys, preconditions, missing blocks ------------------------------------------

/** The parts in order, for both forms; a part of a block that is redacted (or a redacted block) is `null`. */
export function vorgangTeile(v: Vorgang): (TeilDaten | null)[] {
  if (v.kopf.blocks === undefined) return [...v.teile];
  const aus: (TeilDaten | null)[] = [];
  for (const [i, bk] of v.kopf.blocks.entries()) {
    const b = v.bloecke?.[i];
    if (b === undefined) continue; // not here yet: the check of completeness reports it
    if (b === null) for (let j = 0; j < bk.n; j++) aus.push(null);
    else for (const t of b.teile) aus.push(t.daten);
  }
  return aus;
}

/** The registered uniqueness keys (the head's, or those in the blocks). */
export function vorgangEindeutig(v: Vorgang): string[] {
  if (v.kopf.blocks === undefined) return [...v.kopf.eindeutig];
  return (v.bloecke ?? []).flatMap((b) => b?.eindeutig ?? []);
}

/** The read preconditions (the head's, or those in the blocks). */
export function vorgangVoraussetzungen(v: Vorgang): Voraussetzung[] {
  if (v.kopf.blocks === undefined) return [...v.kopf.voraussetzungen];
  return (v.bloecke ?? []).flatMap((b) => b?.voraussetzungen ?? []);
}

/** Indices of the blocks that are not here yet (empty for an embedded or complete transaction). */
export function vorgangFehlendeBloecke(v: Vorgang): number[] {
  const aus: number[] = [];
  for (let i = 0; i < (v.kopf.blocks?.length ?? 0); i++)
    if (v.bloecke?.[i] === undefined) aus.push(i);
  return aus;
}

// ---- text forms -------------------------------------------------------------------------------

const teilZuJson = (t: BlockTeil) =>
  t.daten === null
    ? { pruef: t.pruef }
    : t.daten.geschwaerzt !== undefined
      ? { pruef: t.pruef, geschwaerzt: t.daten.geschwaerzt, inhalt: t.daten.inhalt }
      : { pruef: t.pruef, salz: t.daten.salz, inhalt: t.daten.inhalt };

/** One embedded part as JSON: `null` (removed), the skeleton of a redacted part, or salt and content. */
const teilDatenZuJson = (d: TeilDaten | null) =>
  d === null
    ? null
    : d.geschwaerzt !== undefined
      ? { geschwaerzt: d.geschwaerzt, inhalt: d.inhalt }
      : { salz: d.salz, inhalt: d.inhalt };

const blockZuJson = (b: VorgangBlock) => ({
  teile: b.teile.map(teilZuJson),
  ...(b.eindeutig !== undefined && b.eindeutig.length > 0 ? { eindeutig: b.eindeutig } : {}),
  ...(b.voraussetzungen !== undefined && b.voraussetzungen.length > 0
    ? { voraussetzungen: b.voraussetzungen }
    : {}),
});

/**
 * The whole transaction as text (stored form): embedded as it always was, with blocks including them all
 * (`bloecke`). Refuses a transaction that lacks blocks: only a complete one is stored.
 */
export function vorgangText(v: Vorgang): string {
  if (v.kopf.blocks === undefined)
    // the keys in the order of `v` (the sealing is deterministic over this text)
    return JSON.stringify({ format: VORGANG_FORMAT, ...v, teile: v.teile.map(teilDatenZuJson) });
  const fehlt = vorgangFehlendeBloecke(v);
  if (fehlt.length > 0)
    throw new VorgangFehler(
      `Vorgang unvollständig: Block ${fehlt.map((i) => i + 1).join(', ')} fehlt`,
    );
  return JSON.stringify({
    format: VORGANG_FORMAT,
    kopf: v.kopf,
    ...(v.signatur !== undefined ? { signatur: v.signatur } : {}),
    teile: [],
    bloecke: (v.bloecke ?? []).map((b) => (b ? blockZuJson(b) : null)),
  });
}

/**
 * What is sent first: the head (signed). An embedded transaction is sent whole (it has no blocks); with
 * blocks the head alone, small.
 */
export function vorgangKopfText(v: Vorgang): string {
  if (v.kopf.blocks === undefined) return vorgangText(v);
  return JSON.stringify({
    format: VORGANG_FORMAT,
    kopf: v.kopf,
    ...(v.signatur !== undefined ? { signatur: v.signatur } : {}),
    teile: [],
  });
}

/** One content block as its own text (a package of its own: at most 200 KB, a marker when redacted whole). */
export function vorgangBlockText(v: Vorgang, i: number): string {
  const bk = v.kopf.blocks?.[i];
  if (bk === undefined) throw new VorgangFehler(`Block ${i} gibt es nicht`);
  const b = v.bloecke?.[i];
  if (b === undefined) throw new VorgangFehler(`Block ${i + 1} fehlt`);
  return JSON.stringify({
    format: BLOCK_FORMAT,
    vorgang: vorgangKennung(v.kopf),
    i,
    pruef: bk.pruef,
    block: b === null ? null : blockZuJson(b),
  });
}

// ---- creating ----------------------------------------------------------------------------------

/** Builds a transaction with salted check values (unsigned). Refuses what reading would refuse. */
export async function vorgangErzeugen(
  e: VorgangEingabe,
  zufall: Zufall = echterZufall,
): Promise<Vorgang> {
  if (e.teile.length > VORGANG_GRENZEN.teile)
    throw new VorgangFehler(`Mehr als ${VORGANG_GRENZEN.teile} Teile`);
  const eindeutig = e.eindeutig ?? [];
  const voraussetzungen = e.voraussetzungen ?? [];
  if (eindeutig.length > VORGANG_GRENZEN.eindeutig)
    throw new VorgangFehler(`Mehr als ${VORGANG_GRENZEN.eindeutig} Eindeutigkeitsschlüssel`);
  if (voraussetzungen.length > VORGANG_GRENZEN.voraussetzungen)
    throw new VorgangFehler(`Mehr als ${VORGANG_GRENZEN.voraussetzungen} Voraussetzungen`);
  const daten: TeilDaten[] = [];
  const pruefwerte: string[] = [];
  for (const [i, inhalt] of e.teile.entries()) {
    eintraegeBegrenzen(inhalt, `Teil ${i + 1}`);
    const salz = base64url(zufall(16));
    daten.push({ salz, inhalt });
    pruefwerte.push(pruefwert(salz, inhalt));
  }
  const grundkopf = {
    v: 1 as const,
    verein: e.verein,
    geraet: e.geraet,
    nr: e.nr,
    basis: e.basis,
    basisKette: e.basisKette,
    benutzer: e.benutzer,
    seite: e.seite,
    art: e.art,
    atomar: e.atomar ?? false,
    geraetezeit: e.geraetezeit,
    ...(e.grund !== undefined ? { grund: e.grund } : {}),
  };
  const bezug = e.bezugVorschlag !== undefined ? { bezugVorschlag: e.bezugVorschlag } : {};

  // small: embedded, as it always was
  const klein =
    e.teile.length <= VORGANG_GRENZEN.eingebettet &&
    eindeutig.length <= VORGANG_GRENZEN.eingebettet &&
    voraussetzungen.length <= VORGANG_GRENZEN.eingebettet;
  if (klein) {
    const eingebettet: Vorgang = {
      kopf: {
        ...grundkopf,
        teile: pruefwerte.map((pruef, i) => ({ i, pruef })),
        eindeutig,
        voraussetzungen,
        ...bezug,
      },
      teile: daten,
    };
    if (byteLaenge(vorgangText(eingebettet)) <= VORGANG_GRENZEN.bytes) {
      // what cannot be read back is not created (the same checks as reading, on the finished text)
      vorgangLesen(vorgangText(eingebettet));
      return eingebettet;
    }
  }

  // large: content blocks, filled in order (keys, preconditions, parts)
  type Posten =
    { art: 'e'; wert: string } | { art: 'v'; wert: Voraussetzung } | { art: 't'; wert: BlockTeil };
  const posten: Posten[] = [
    ...eindeutig.map((wert): Posten => ({ art: 'e', wert })),
    ...voraussetzungen.map((wert): Posten => ({ art: 'v', wert })),
    ...daten.map((d, i): Posten => ({ art: 't', wert: { pruef: pruefwerte[i] ?? '', daten: d } })),
  ];
  const bloecke: VorgangBlock[] = [];
  let teile: BlockTeil[] = [];
  let keys: string[] = [];
  let vors: Voraussetzung[] = [];
  let groesse = 0;
  const abschliessen = () => {
    if (teile.length + keys.length + vors.length === 0) return;
    bloecke.push({
      teile,
      ...(keys.length > 0 ? { eindeutig: keys } : {}),
      ...(vors.length > 0 ? { voraussetzungen: vors } : {}),
    });
    teile = [];
    keys = [];
    vors = [];
    groesse = 0;
  };
  for (const p of posten) {
    const text = p.art === 't' ? JSON.stringify(teilZuJson(p.wert)) : JSON.stringify(p.wert);
    const n = byteLaenge(text) + 1;
    if (n > VORGANG_GRENZEN.blockBytes - 1024)
      throw new VorgangFehler(
        `Ein Teil ist größer als ein Inhaltsblock (${VORGANG_GRENZEN.blockBytes / 1024} KB)`,
      );
    if (groesse > 0 && groesse + n > BLOCK_ZIEL) abschliessen();
    groesse += n;
    if (p.art === 't') teile.push(p.wert);
    else if (p.art === 'e') keys.push(p.wert);
    else vors.push(p.wert);
  }
  abschliessen();
  if (bloecke.length > VORGANG_GRENZEN.bloecke)
    throw new VorgangFehler(`Mehr als ${VORGANG_GRENZEN.bloecke} Inhaltsblöcke`);
  const v: Vorgang = {
    kopf: {
      ...grundkopf,
      teile: [],
      eindeutig: [],
      voraussetzungen: [],
      ...bezug,
      blocks: bloecke.map((b, i) => ({ i, n: b.teile.length, pruef: blockPruef(i, b) })),
    },
    teile: [],
    bloecke,
  };
  let gesamt = 0;
  for (const i of bloecke.keys()) {
    const n = byteLaenge(vorgangBlockText(v, i));
    if (n > VORGANG_GRENZEN.blockBytes)
      throw new VorgangFehler(
        `Inhaltsblock ${i + 1} ist größer als ${VORGANG_GRENZEN.blockBytes / 1024} KB`,
      );
    gesamt += n;
  }
  if (gesamt > VORGANG_GRENZEN.gesamtBytes)
    throw new VorgangFehler(
      `Der Vorgang ist größer als ${VORGANG_GRENZEN.gesamtBytes / 1024 / 1024} MB`,
    );
  if (byteLaenge(vorgangKopfText(v)) > VORGANG_GRENZEN.kopfBytes)
    throw new VorgangFehler(`Der Kopf ist größer als ${VORGANG_GRENZEN.kopfBytes / 1024} KB`);
  vorgangLesen(vorgangText(v));
  return v;
}

/** Signs the head (replaces an earlier signature). */
export async function vorgangSignieren(v: Vorgang, s: VorgangSignierer): Promise<Vorgang> {
  return { ...v, signatur: await s.signieren(vorgangSignaturBytes(v.kopf)) };
}

// ---- redaction ----------------------------------------------------------------------------------

/**
 * Redaction preparation: removes content and salt of the given parts (numbered through the whole
 * transaction); head and signature stay. A block whose parts are all redacted (and that holds no lists)
 * becomes the marker.
 */
export function vorgangSchwaerzen(v: Vorgang, indizes: readonly number[]): Vorgang {
  const gesamt =
    v.kopf.blocks === undefined ? v.teile.length : v.kopf.blocks.reduce((s, b) => s + b.n, 0);
  for (const i of indizes)
    if (!Number.isInteger(i) || i < 0 || i >= gesamt)
      throw new VorgangFehler(`Teil ${i} gibt es nicht`);
  const weg = new Set(indizes);
  if (v.kopf.blocks === undefined)
    return { ...v, teile: v.teile.map((t, i) => (weg.has(i) ? null : t)) };
  let ab = 0;
  const bloecke = (v.bloecke ?? []).map((b, bi) => {
    const start = ab;
    ab += v.kopf.blocks?.[bi]?.n ?? 0;
    if (!b) return b;
    const neu: VorgangBlock = {
      ...b,
      teile: b.teile.map((t, j) => (weg.has(start + j) ? { pruef: t.pruef, daten: null } : t)),
    };
    const leer =
      neu.teile.length > 0 &&
      neu.teile.every((t) => t.daten === null) &&
      (neu.eindeutig?.length ?? 0) === 0 &&
      (neu.voraussetzungen?.length ?? 0) === 0;
    return leer ? null : neu;
  });
  return { ...v, bloecke };
}

/** Redacts whole blocks: each becomes the marker (its check value stays in the head). */
export function vorgangBlockSchwaerzen(v: Vorgang, blockIndizes: readonly number[]): Vorgang {
  const n = v.kopf.blocks?.length ?? 0;
  for (const i of blockIndizes)
    if (!Number.isInteger(i) || i < 0 || i >= n)
      throw new VorgangFehler(`Block ${i} gibt es nicht`);
  const weg = new Set(blockIndizes);
  return { ...v, bloecke: (v.bloecke ?? []).map((b, i) => (weg.has(i) ? null : b)) };
}

/** Z6: the redacted form of a field: every entry keeps its dates, author and source, its value is gone. */
export function feldSchwaerzen(f: Feld): Feld {
  return f.map((e) => (e.geschwaerzt === true ? e : { ...e, wert: null, geschwaerzt: true }));
}

/** Which fields a redaction covers: `ziel(objektId, feld)`. */
export type SchwaerzZiel = (objektId: string, feld: string) => boolean;

/** The skeleton of a part that touches the redacted fields, `undefined` when it touches none. */
export function teilSkelett(t: TeilInhalt, ziel: SchwaerzZiel): TeilInhalt | undefined {
  if (t.typ === 'feld')
    return ziel(t.objektId, t.feld)
      ? { ...t, vorher: feldSchwaerzen(t.vorher), nachher: feldSchwaerzen(t.nachher) }
      : undefined;
  if (t.typ === 'verlauf') {
    if (!t.zeilen.some((z) => ziel(t.objektId, z.feld))) return undefined;
    return {
      ...t,
      zeilen: t.zeilen.map((z) =>
        ziel(t.objektId, z.feld)
          ? { ...z, vorher: feldSchwaerzen(z.vorher), nachher: feldSchwaerzen(z.nachher) }
          : z,
      ),
    };
  }
  return undefined;
}

function datenSchwaerzen(
  d: TeilDaten | null,
  ziel: SchwaerzZiel,
  kennung: string,
): TeilDaten | null | undefined {
  if (d === null) return undefined;
  const skelett = teilSkelett(d.inhalt, ziel);
  if (skelett === undefined) return undefined;
  if (d.geschwaerzt !== undefined && kanonisch(skelett) === kanonisch(d.inhalt)) return undefined;
  return { salz: '', inhalt: skelett, geschwaerzt: d.geschwaerzt ?? kennung };
}

/**
 * Z6: redacts every part of `v` that touches the fields `ziel` covers (embedded and in blocks): the part
 * keeps its check value in the head (the signature stays checkable), loses its salt and its content becomes
 * the skeleton (`teilSkelett`), marked with the redaction `kennung` (`<device>:<number>` of the
 * transaction of kind `schwaerzen`). A part redacted before keeps the earlier redaction's id. Returns
 * `undefined` when no part touches the fields (nothing to do).
 */
export function vorgangSchwaerzenNach(
  v: Vorgang,
  ziel: SchwaerzZiel,
  kennung: string,
): Vorgang | undefined {
  let geaendert = false;
  if (v.kopf.blocks === undefined) {
    const teile = v.teile.map((d) => {
      const n = datenSchwaerzen(d, ziel, kennung);
      if (n === undefined) return d;
      geaendert = true;
      return n;
    });
    return geaendert ? { ...v, teile } : undefined;
  }
  const bloecke = (v.bloecke ?? []).map((b) => {
    if (!b) return b;
    let hier = false;
    const teile = b.teile.map((t) => {
      const n = datenSchwaerzen(t.daten, ziel, kennung);
      if (n === undefined) return t;
      hier = true;
      return { pruef: t.pruef, daten: n };
    });
    if (!hier) return b;
    geaendert = true;
    return { ...b, teile };
  });
  return geaendert ? { ...v, bloecke } : undefined;
}

// ---- checking -----------------------------------------------------------------------------------

export type TeilStatus = 'ok' | 'geschwaerzt' | 'falsch';

export interface Pruefergebnis {
  readonly ok: boolean;
  /** Reasons in words; empty when `ok`. */
  readonly fehler: readonly string[];
  /** Per part through the whole transaction. */
  readonly teile: readonly TeilStatus[];
}

export interface PruefOptionen {
  /** The device's ECDSA public key (uncompressed point, base64url). */
  readonly signaturSchluessel: string;
  /** The device the transaction must come from. */
  readonly geraet?: string;
  /** The highest number of this device applied so far; the transaction must be the next one. */
  readonly letzteNr?: number;
}

/**
 * Checks signature, gapless number, device, every block's check value and every part's salted check value
 * against its content. Redacted parts and blocks count as „geschwaerzt“ (checked earlier, content gone); they
 * do not make it fail. A block that is not here yet makes it fail.
 */
export async function vorgangPruefen(v: Vorgang, opt: PruefOptionen): Promise<Pruefergebnis> {
  const fehler: string[] = [];
  const k = v.kopf;
  if (opt.geraet !== undefined && k.geraet !== opt.geraet)
    fehler.push(`Das Gerät im Vorgang (${k.geraet}) ist nicht das erwartete (${opt.geraet})`);
  if (opt.letzteNr !== undefined && k.nr !== opt.letzteNr + 1)
    fehler.push(`Nummer ${k.nr} folgt nicht auf ${opt.letzteNr} (lückenlos je Gerät)`);
  if (k.blocks === undefined && v.teile.length !== k.teile.length)
    fehler.push('Kopf und Teile haben verschiedene Längen');
  if (v.signatur === undefined) fehler.push('Signatur fehlt');
  else {
    const key = await oeffentlichImportieren(opt.signaturSchluessel, 'signatur');
    const gueltig = key
      ? await crypto.subtle
          .verify(
            { name: SIGNATUR_ALGO.name, hash: 'SHA-256' },
            key,
            fromBase64url(v.signatur),
            vorgangSignaturBytes(k) as BufferSource,
          )
          .catch(() => false)
      : false;
    if (!gueltig) fehler.push('Signatur stimmt nicht');
  }
  const teile: TeilStatus[] = [];
  if (k.blocks === undefined) {
    for (const [i, kt] of k.teile.entries()) {
      const t = v.teile[i];
      if (t === undefined) {
        teile.push('falsch');
        continue;
      }
      if (t === null || t.geschwaerzt !== undefined) {
        teile.push('geschwaerzt');
        continue;
      }
      const gut = kt.i === i && pruefwert(t.salz, t.inhalt) === kt.pruef;
      if (!gut) fehler.push(`Teil ${i + 1}: Prüfwert stimmt nicht`);
      teile.push(gut ? 'ok' : 'falsch');
    }
  } else {
    let nr = 0;
    for (const [bi, bk] of k.blocks.entries()) {
      const b = v.bloecke?.[bi];
      if (b === undefined) {
        fehler.push(`Block ${bi + 1} fehlt`);
        for (let j = 0; j < bk.n; j++) teile.push('falsch');
        nr += bk.n;
        continue;
      }
      if (b === null) {
        for (let j = 0; j < bk.n; j++) teile.push('geschwaerzt');
        nr += bk.n;
        continue;
      }
      if (b.teile.length !== bk.n || blockPruef(bi, b) !== bk.pruef)
        fehler.push(`Block ${bi + 1}: Prüfwert stimmt nicht`);
      for (const t of b.teile) {
        nr++;
        if (t.daten === null || t.daten.geschwaerzt !== undefined) {
          teile.push('geschwaerzt');
          continue;
        }
        const gut = pruefwert(t.daten.salz, t.daten.inhalt) === t.pruef;
        if (!gut) fehler.push(`Teil ${nr}: Prüfwert stimmt nicht`);
        teile.push(gut ? 'ok' : 'falsch');
      }
    }
  }
  return { ok: fehler.length === 0, fehler, teile };
}

// ---- strict reading ---------------------------------------------------------------------------

type Roh = Record<string, unknown>;
const istObj = (v: unknown): v is Roh => typeof v === 'object' && v !== null && !Array.isArray(v);

function fehl(wo: string, was: string): never {
  throw new VorgangFehler(`Vorgang unlesbar: ${wo} – ${was}`);
}
function nurFelder(o: Roh, erlaubt: readonly string[], wo: string) {
  for (const k of Object.keys(o))
    if (!erlaubt.includes(k)) fehl(wo, `unbekannter Schlüssel „${k}“`);
}
function str(o: Roh, k: string, wo: string, muster: RegExp, max = 200): string {
  const v = o[k];
  if (typeof v !== 'string' || v.length > max || !muster.test(v)) fehl(wo, `„${k}“ ungültig`);
  return v;
}
const KENNUNG = /^[A-Za-z0-9_-]{1,64}$/;
const SEITE = /^[A-Za-z0-9:_-]{1,64}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const KETTE = /^([0-9a-f]{64})?$/;
const SALZ = /^[A-Za-z0-9_-]{22}$/;
const SIGNATUR = /^[A-Za-z0-9_-]{86}$/;
const TEXT = /^[^\p{Cc}]*$/u;

function liste(v: unknown, wo: string, max: number): unknown[] {
  if (!Array.isArray(v)) fehl(wo, 'keine Liste');
  if (v.length > max) fehl(wo, `mehr als ${max} Einträge`);
  return v;
}
function ganzzahl(o: Roh, k: string, wo: string, min: number): number {
  const v = o[k];
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) fehl(wo, `„${k}“ ungültig`);
  return v;
}

function teilInhaltLesen(v: unknown, wo: string): TeilInhalt {
  if (!istObj(v)) fehl(wo, 'Inhalt ist kein Objekt');
  const objektId = str(v, 'objektId', wo, /^.+$/s, 200);
  if (v.typ === 'anlegen') {
    nurFelder(v, ['typ', 'objektId', 'objektart', 'bezug'], wo);
    const art = v.objektart;
    if (!istObjektart(art)) fehl(wo, 'Objektart unbekannt');
    if (!istObj(v.bezug)) fehl(wo, 'Bezug ist kein Objekt');
    const eintraege = Object.entries(v.bezug);
    if (eintraege.length > VORGANG_GRENZEN.bezugEintraege) fehl(wo, 'zu viele Bezüge');
    for (const [, w] of eintraege) if (typeof w !== 'string') fehl(wo, 'Bezug ist kein Text');
    return {
      typ: 'anlegen',
      objektId,
      objektart: art as Objektart,
      bezug: v.bezug as Record<string, string>,
    };
  }
  if (v.typ === 'feld') {
    nurFelder(v, ['typ', 'objektId', 'feld', 'vorher', 'nachher'], wo);
    const feld = str(v, 'feld', wo, /^.+$/s, 200);
    const lesen = (k: 'vorher' | 'nachher'): Feld => {
      liste(v[k], `${wo} ${k}`, VORGANG_GRENZEN.eintraege);
      try {
        return feldLesen(v[k], `${wo} ${k}`);
      } catch (e) {
        return fehl(wo, e instanceof Error ? e.message : String(e));
      }
    };
    return { typ: 'feld', objektId, feld, vorher: lesen('vorher'), nachher: lesen('nachher') };
  }
  if (v.typ === 'verlauf') {
    nurFelder(v, ['typ', 'objektId', 'zeilen'], wo);
    const roh = liste(v.zeilen, `${wo} zeilen`, VORGANG_GRENZEN.verlaufZeilen);
    return {
      typ: 'verlauf',
      objektId,
      zeilen: roh.map((z, i) => verlaufZeileLesen(z, `${wo} Zeile ${i + 1}`)),
    };
  }
  if (v.typ === 'schwaerzen') {
    nurFelder(v, ['typ', 'objektId', 'felder'], wo);
    const felder = liste(v.felder, `${wo} felder`, VORGANG_GRENZEN.schwaerzenFelder).map((f) => {
      if (typeof f !== 'string' || f.length === 0 || f.length > 200) fehl(wo, 'Feldname ungültig');
      return f;
    });
    if (new Set(felder).size !== felder.length) fehl(wo, 'Feld doppelt');
    return { typ: 'schwaerzen', objektId, felder };
  }
  return fehl(wo, 'Teil-Typ unbekannt');
}

const VERLAUF_QUELLEN: ReadonlySet<string> = new Set<Quelle>([
  'app',
  'spg-stand',
  'spg-protokoll',
  'werkseinstellung',
]);
const VERLAUF_STATUS: ReadonlySet<string> = new Set(['angewendet', 'uebernommen', 'verworfen']);

function verlaufZeileLesen(v: unknown, wo: string): VerlaufZeile {
  if (!istObj(v)) fehl(wo, 'keine Zeile');
  nurFelder(
    v,
    [
      'id',
      'feld',
      'vorher',
      'nachher',
      'erfasstAm',
      'erfasstVon',
      'geraet',
      'grund',
      'quelle',
      'status',
      'vorschlagId',
      'entschiedenVon',
      'entschiedenAm',
    ],
    wo,
  );
  for (const k of ['id', 'feld']) str(v, k, wo, /^.+$/s, 200);
  str(v, 'erfasstAm', wo, /^.{1,40}$/s, 40);
  for (const k of ['erfasstVon', 'geraet', 'vorschlagId', 'entschiedenVon'])
    if (v[k] !== undefined) str(v, k, wo, /^.+$/s, 200);
  if (v.grund !== undefined) str(v, 'grund', wo, /^.*$/s, 2000);
  if (v.entschiedenAm !== undefined) str(v, 'entschiedenAm', wo, /^.{1,40}$/s, 40);
  if (!VERLAUF_QUELLEN.has(String(v.quelle))) fehl(wo, 'Quelle unbekannt');
  if (!VERLAUF_STATUS.has(String(v.status))) fehl(wo, 'Status ungültig');
  for (const k of ['vorher', 'nachher'] as const) {
    liste(v[k], `${wo} ${k}`, VORGANG_GRENZEN.eintraege);
    try {
      feldLesen(v[k], `${wo} ${k}`);
    } catch (e) {
      fehl(wo, e instanceof Error ? e.message : String(e));
    }
  }
  return v as unknown as VerlaufZeile;
}

function eindeutigLesen(v: unknown, wo: string, max: number): string[] {
  return liste(v, wo, max).map((s) => {
    if (typeof s !== 'string' || s.length === 0 || s.length > 200)
      fehl(wo, 'Eindeutigkeitsschlüssel ungültig');
    return s;
  });
}

function voraussetzungenLesen(v: unknown, wo: string, max: number): Voraussetzung[] {
  return liste(v, wo, max).map((x, i) => {
    const w = `Voraussetzung ${i + 1}`;
    if (!istObj(x)) fehl(w, 'kein Objekt');
    nurFelder(x, ['objektId', 'feld', 'pruef'], w);
    return {
      objektId: str(x, 'objektId', w, /^.+$/s),
      feld: str(x, 'feld', w, /^.+$/s),
      pruef: str(x, 'pruef', w, HEX64, 64),
    };
  });
}

function kopfLesen(v: unknown): VorgangKopf {
  const wo = 'Kopf';
  if (!istObj(v)) fehl(wo, 'kein Objekt');
  nurFelder(
    v,
    [
      'v',
      'verein',
      'geraet',
      'nr',
      'basis',
      'basisKette',
      'benutzer',
      'seite',
      'art',
      'atomar',
      'geraetezeit',
      'grund',
      'teile',
      'eindeutig',
      'voraussetzungen',
      'bezugVorschlag',
      'blocks',
    ],
    wo,
  );
  if (v.v !== 1) fehl(wo, 'Version unbekannt');
  const art = v.art;
  if (!VORGANG_ARTEN.includes(art as VorgangArt)) fehl(wo, 'Art unbekannt');
  if (typeof v.atomar !== 'boolean') fehl(wo, '„atomar“ ist kein Ja/Nein');
  const mitBloecken = v.blocks !== undefined;
  // with blocks everything lies in the blocks: parts, keys and preconditions of the head stay empty
  const grenze = mitBloecken ? 0 : VORGANG_GRENZEN.eingebettet;
  const teile = liste(v.teile, `${wo}: Teile`, grenze).map((t, i) => {
    const w = `Teil ${i + 1}`;
    if (!istObj(t)) fehl(w, 'kein Objekt');
    nurFelder(t, ['i', 'pruef'], w);
    if (ganzzahl(t, 'i', w, 0) !== i) fehl(w, 'Index stimmt nicht');
    return { i, pruef: str(t, 'pruef', w, HEX64, 64) };
  });
  const eindeutig = eindeutigLesen(v.eindeutig, `${wo} eindeutig`, grenze);
  const voraussetzungen = voraussetzungenLesen(v.voraussetzungen, `${wo} voraussetzungen`, grenze);
  let blocks: BlockKopf[] | undefined;
  if (mitBloecken) {
    const roh = liste(v.blocks, `${wo}: Blöcke`, VORGANG_GRENZEN.bloecke);
    if (roh.length === 0) fehl(wo, 'Blöcke leer');
    let summe = 0;
    blocks = roh.map((b, i) => {
      const w = `Block ${i + 1}`;
      if (!istObj(b)) fehl(w, 'kein Objekt');
      nurFelder(b, ['i', 'n', 'pruef'], w);
      if (ganzzahl(b, 'i', w, 0) !== i) fehl(w, 'Index stimmt nicht');
      const n = ganzzahl(b, 'n', w, 0);
      summe += n;
      if (summe > VORGANG_GRENZEN.teile) fehl(wo, `mehr als ${VORGANG_GRENZEN.teile} Teile`);
      return { i, n, pruef: str(b, 'pruef', w, HEX64, 64) };
    });
  }
  return {
    v: 1,
    verein: str(v, 'verein', wo, KENNUNG, 64),
    geraet: str(v, 'geraet', wo, KENNUNG, 64),
    nr: ganzzahl(v, 'nr', wo, 1),
    basis: ganzzahl(v, 'basis', wo, 0),
    basisKette: str(v, 'basisKette', wo, KETTE, 64),
    benutzer: str(v, 'benutzer', wo, /^[^\p{Cc}]+$/u, 128),
    seite: str(v, 'seite', wo, SEITE, 64),
    art: art as VorgangArt,
    atomar: v.atomar,
    geraetezeit: str(v, 'geraetezeit', wo, TEXT, 40),
    ...(v.grund !== undefined ? { grund: str(v, 'grund', wo, TEXT, 500) } : {}),
    teile,
    eindeutig,
    voraussetzungen,
    ...(v.bezugVorschlag !== undefined
      ? { bezugVorschlag: str(v, 'bezugVorschlag', wo, /^.+$/s, 200) }
      : {}),
    ...(blocks !== undefined ? { blocks } : {}),
  };
}

const VORGANG_KENNUNG = /^[A-Za-z0-9_-]{1,64}:[0-9]{1,16}$/;

function teilDatenLesen(t: unknown, w: string): TeilDaten | null {
  if (t === null) return null;
  if (!istObj(t)) return fehl(w, 'kein Objekt');
  if (t.geschwaerzt !== undefined) {
    nurFelder(t, ['geschwaerzt', 'inhalt'], w);
    const inhalt = teilInhaltLesen(t.inhalt, w);
    if (inhalt.typ !== 'feld' && inhalt.typ !== 'verlauf')
      fehl(w, 'nur Feld- und Verlaufsteile werden geschwärzt');
    return {
      salz: '',
      inhalt,
      geschwaerzt: str(t, 'geschwaerzt', w, VORGANG_KENNUNG, 90),
    };
  }
  nurFelder(t, ['salz', 'inhalt'], w);
  return { salz: str(t, 'salz', w, SALZ, 22), inhalt: teilInhaltLesen(t.inhalt, w) };
}

function blockAusJson(roh: unknown, wo: string): VorgangBlock {
  if (!istObj(roh)) return fehl(wo, 'kein Objekt');
  nurFelder(roh, ['teile', 'eindeutig', 'voraussetzungen'], wo);
  const teile = liste(roh.teile, `${wo} Teile`, VORGANG_GRENZEN.teile).map((t, i): BlockTeil => {
    const w = `${wo} Teil ${i + 1}`;
    if (!istObj(t)) return fehl(w, 'kein Objekt');
    nurFelder(t, ['pruef', 'salz', 'inhalt', 'geschwaerzt'], w);
    const pruef = str(t, 'pruef', w, HEX64, 64);
    if (t.salz === undefined && t.inhalt === undefined) return { pruef, daten: null };
    if (t.geschwaerzt !== undefined) {
      if (t.salz !== undefined) return fehl(w, 'ein geschwärzter Teil hat kein Salz');
      return { pruef, daten: teilDatenLesen({ geschwaerzt: t.geschwaerzt, inhalt: t.inhalt }, w) };
    }
    if (t.salz === undefined || t.inhalt === undefined)
      return fehl(w, 'Salz und Inhalt gehören zusammen');
    return { pruef, daten: teilDatenLesen({ salz: t.salz, inhalt: t.inhalt }, w) };
  });
  const eindeutig =
    roh.eindeutig === undefined
      ? undefined
      : eindeutigLesen(roh.eindeutig, `${wo} eindeutig`, VORGANG_GRENZEN.eindeutig);
  const voraussetzungen =
    roh.voraussetzungen === undefined
      ? undefined
      : voraussetzungenLesen(
          roh.voraussetzungen,
          `${wo} voraussetzungen`,
          VORGANG_GRENZEN.voraussetzungen,
        );
  return {
    teile,
    ...(eindeutig !== undefined ? { eindeutig } : {}),
    ...(voraussetzungen !== undefined ? { voraussetzungen } : {}),
  };
}

/** The part check values of a block must be the ones the content gives (not for redacted parts). */
function blockInhaltPasst(b: VorgangBlock): boolean {
  return b.teile.every(
    (t) =>
      t.daten === null ||
      t.daten.geschwaerzt !== undefined ||
      pruefwert(t.daten.salz, t.daten.inhalt) === t.pruef,
  );
}

/**
 * Reads a transaction strictly: unknown keys, wrong types and kinds, and breaches of the limits are
 * refused. Embedded, with blocks (`bloecke`: the stored form of a complete one) or the head of a
 * transaction with blocks alone (blocks are put in with `vorgangBlockEinsetzen`).
 */
export function vorgangLesen(text: string): Vorgang {
  if (byteLaenge(text) > VORGANG_GRENZEN.gesamtBytes + VORGANG_GRENZEN.kopfBytes)
    throw new VorgangFehler(`Vorgang größer als ${VORGANG_GRENZEN.gesamtBytes / 1024 / 1024} MB`);
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    return fehl('Text', 'kein JSON');
  }
  if (!istObj(roh)) return fehl('Text', 'kein Objekt');
  nurFelder(roh, ['format', 'kopf', 'signatur', 'teile', 'bloecke'], 'Vorgang');
  if (roh.format !== VORGANG_FORMAT) fehl('Vorgang', 'Format unbekannt');
  const kopf = kopfLesen(roh.kopf);
  const signatur =
    roh.signatur !== undefined ? { signatur: str(roh, 'signatur', 'Vorgang', SIGNATUR, 86) } : {};
  if (kopf.blocks === undefined) {
    if (byteLaenge(text) > VORGANG_GRENZEN.bytes)
      throw new VorgangFehler(`Vorgang größer als ${VORGANG_GRENZEN.bytes / 1024} KB`);
    if (roh.bloecke !== undefined) fehl('Vorgang', 'Blöcke ohne Blöcke im Kopf');
    const teileRoh = liste(roh.teile, 'Teile', VORGANG_GRENZEN.eingebettet);
    if (teileRoh.length !== kopf.teile.length) fehl('Teile', 'Länge passt nicht zum Kopf');
    return {
      kopf,
      ...signatur,
      teile: teileRoh.map((t, i) => teilDatenLesen(t, `Teil ${i + 1}`)),
    };
  }
  if (byteLaenge(JSON.stringify(roh.kopf)) > VORGANG_GRENZEN.kopfBytes)
    throw new VorgangFehler(`Kopf größer als ${VORGANG_GRENZEN.kopfBytes / 1024} KB`);
  if (liste(roh.teile, 'Teile', 0).length !== 0)
    fehl('Teile', 'mit Blöcken im Kopf muss die Liste leer sein');
  if (roh.bloecke === undefined) return { kopf, ...signatur, teile: [] };
  const blocks = kopf.blocks;
  const bloeckeRoh = liste(roh.bloecke, 'Blöcke', blocks.length);
  if (bloeckeRoh.length !== blocks.length) fehl('Blöcke', 'Länge passt nicht zum Kopf');
  const bloecke = bloeckeRoh.map((b, i): VorgangBlock | null => {
    if (b === null) return null;
    const w = `Block ${i + 1}`;
    const blk = blockAusJson(b, w);
    const bk = blocks[i];
    if (blk.teile.length !== bk?.n || blockPruef(i, blk) !== bk.pruef)
      fehl(w, 'passt nicht zum Prüfwert im Kopf');
    if (!blockInhaltPasst(blk)) fehl(w, 'Inhalt passt nicht zu den Prüfwerten');
    return blk;
  });
  return { kopf, ...signatur, teile: [], bloecke };
}

/** A content block read from its text (not yet put into a transaction). */
export interface GelesenerBlock {
  /** `<device>:<number>` of the transaction it belongs to. */
  readonly vorgang: string;
  readonly i: number;
  /** The check value the sender names (compared with the head when the block is put in). */
  readonly pruef: string;
  /** `null` = the marker of a block redacted whole. */
  readonly block: VorgangBlock | null;
}

/** Reads the text of one content block strictly (at most 200 KB). */
export function vorgangBlockLesen(text: string): GelesenerBlock {
  if (byteLaenge(text) > VORGANG_GRENZEN.blockBytes)
    throw new VorgangFehler(`Block größer als ${VORGANG_GRENZEN.blockBytes / 1024} KB`);
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    return fehl('Block', 'kein JSON');
  }
  if (!istObj(roh)) return fehl('Block', 'kein Objekt');
  nurFelder(roh, ['format', 'vorgang', 'i', 'pruef', 'block'], 'Block');
  if (roh.format !== BLOCK_FORMAT) fehl('Block', 'Format unbekannt');
  const vorgang = str(roh, 'vorgang', 'Block', /^[A-Za-z0-9_-]{1,64}:[0-9]{1,16}$/, 90);
  const i = ganzzahl(roh, 'i', 'Block', 0);
  if (i >= VORGANG_GRENZEN.bloecke) fehl('Block', 'Nummer zu groß');
  const pruef = str(roh, 'pruef', 'Block', HEX64, 64);
  if (roh.block === undefined) fehl('Block', 'Inhalt fehlt');
  return { vorgang, i, pruef, block: roh.block === null ? null : blockAusJson(roh.block, 'Block') };
}

/**
 * Puts a block into a transaction: it must be the one the head names (transaction, place, check value of
 * the parts and lists, every unredacted part's salted check value), else `VorgangFehler`. Putting the same
 * block in again changes nothing.
 */
export function vorgangBlockEinsetzen(v: Vorgang, g: GelesenerBlock): Vorgang {
  const bloecke = v.kopf.blocks;
  if (bloecke === undefined) throw new VorgangFehler('Der Vorgang hat keine Inhaltsblöcke');
  if (g.vorgang !== vorgangKennung(v.kopf))
    throw new VorgangFehler(`Block gehört zu ${g.vorgang}, nicht zu ${vorgangKennung(v.kopf)}`);
  const bk = bloecke[g.i];
  if (bk === undefined) throw new VorgangFehler(`Block ${g.i + 1} gibt es im Vorgang nicht`);
  if (g.pruef !== bk.pruef) throw new VorgangFehler(`Block ${g.i + 1}: nicht der Block des Kopfes`);
  if (g.block !== null) {
    if (g.block.teile.length !== bk.n || blockPruef(g.i, g.block) !== bk.pruef)
      throw new VorgangFehler(`Block ${g.i + 1}: Prüfwert stimmt nicht`);
    if (!blockInhaltPasst(g.block))
      throw new VorgangFehler(`Block ${g.i + 1}: Inhalt passt nicht zu den Prüfwerten`);
  }
  const neu = bloecke.map((_, j) => (j === g.i ? g.block : v.bloecke?.[j]));
  return { ...v, bloecke: neu };
}

/** Head text and block texts together (any order, repeats; a wrong block throws): the transaction, perhaps incomplete. */
export function vorgangMitBloecken(kopfText: string, blockTexte: readonly string[]): Vorgang {
  let v = vorgangLesen(kopfText);
  for (const t of blockTexte) v = vorgangBlockEinsetzen(v, vorgangBlockLesen(t));
  return v;
}
