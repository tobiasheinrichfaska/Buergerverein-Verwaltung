// The application state of the merge model (Z4) as data that can be stored
// and read back strictly: everything of `AnwendStand` except the stock itself (receipt number, chain,
// uniqueness keys, numbers per device, held-back transactions, outcomes, groups, notes) plus the own
// transactions that the server has not confirmed yet (`ausstehend`).
//
// Two views of the same data:
// - sections (`AnwendSektionen`): flat lists, cut into blocks by `segmente.ts` (local store, `bv-stand:2`)
//   and packed whole into a full state (`abgleich/vollstand.ts`);
// - the view (`sichtBerechnen`): confirmed state + pending own transactions on top, always recomputed
//   from the two, so a transaction is never counted twice.
// Pure logic: no clock, no store, no promises.
import {
  vorgangAnwenden,
  type AnwendKontext,
  type AnwendStand,
  type GeraetNummern,
  type Zurueckgestellt,
} from '../abgleich/anwenden';
import { sha256Hex } from '../abgleich/sha256';
import {
  AUSGANG_ARTEN,
  VorgangFehler,
  vorgangKennung,
  vorgangLesen,
  vorgangText,
  type Ausgang,
  type Vorgang,
} from '../abgleich/vorgang';
import { kanonisch } from '../modell/kanonisch';
import type { Bestand, Tag } from '../modell/typen';
import {
  StandFehler,
  fehler,
  istObjekt,
  nurFelder,
  type Roh,
  type Vereinsstand,
} from './vereinsstand';

export const ANWEND_FORMAT = 'bv-anwend:1';
/** Chain values kept in the local store (older ones are cut; they only serve the fork check). */
export const KETTEN_BEHALTEN = 1000;

// ---- shape --------------------------------------------------------------------------------------

/** What is stored of the application state besides the stock (plain data: Maps and Sets as lists). */
export interface AnwendZusatz {
  readonly eingang: number;
  readonly kette: string;
  readonly ketten: readonly string[];
  readonly kettenAb: number;
  readonly eindeutig: ReadonlyMap<string, string>;
  readonly geraete: ReadonlyMap<string, GeraetNummern>;
  readonly zurueck: ReadonlyMap<string, Zurueckgestellt>;
  readonly ausgaenge: ReadonlyMap<string, Ausgang>;
  readonly gruppen: ReadonlySet<string>;
  readonly meldungen: readonly string[];
  /** Own transactions not yet confirmed by the server (in the order of their numbers). */
  readonly ausstehend: readonly Vorgang[];
}

export interface ZurueckRoh {
  readonly vorgang: string;
  readonly kopfPruef: string;
  readonly eingang: number;
  readonly kontext: AnwendKontext;
}

export interface MetaRoh {
  readonly format: typeof ANWEND_FORMAT;
  readonly eingang: number;
  readonly kette: string;
  readonly kettenAb: number;
  readonly geraete: readonly (readonly [string, number, string | null])[];
  readonly gruppen: readonly string[];
  readonly meldungen: readonly string[];
}

/** The flat form: one list per kind of data, each in a fixed deterministic order. */
export interface AnwendSektionen {
  readonly meta: MetaRoh;
  readonly eindeutig: readonly (readonly [string, string])[];
  /** `[device, number, head check value]`, devices in the order of the map, numbers ascending. */
  readonly koepfe: readonly (readonly [string, number, string])[];
  readonly ausgaenge: readonly (readonly [string, Ausgang])[];
  readonly zurueck: readonly ZurueckRoh[];
  /** `ketten[kettenAb … eingang]`. */
  readonly ketten: readonly string[];
  /** Transactions as their texts. */
  readonly ausstehend: readonly string[];
}

/** An empty application part for a stock that never saw the server (migration: receipt 0). */
export function anwendZusatzLeer(eindeutig: readonly string[] = []): AnwendZusatz {
  return {
    eingang: 0,
    kette: '',
    ketten: [''],
    kettenAb: 0,
    eindeutig: new Map(eindeutig.map((k) => [k, 'start'])),
    geraete: new Map(),
    zurueck: new Map(),
    ausgaenge: new Map(),
    gruppen: new Set(),
    meldungen: [],
    ausstehend: [],
  };
}

/** The `AnwendStand` of a confirmed stock and its application part. */
export function anwendStandAus(bestand: Bestand, z: AnwendZusatz): AnwendStand {
  const voll = [...Array<string>(z.kettenAb).fill(''), ...z.ketten];
  return {
    bestand,
    eingang: z.eingang,
    kette: z.kette,
    ketten: voll,
    ...(z.kettenAb > 0 ? { kettenAb: z.kettenAb } : {}),
    eindeutig: z.eindeutig,
    geraete: z.geraete,
    zurueck: z.zurueck,
    ausgaenge: z.ausgaenge,
    gruppen: z.gruppen,
    meldungen: z.meldungen,
  };
}

/** The application part of a state (the stock goes its own way), with the given pending transactions. */
export function zusatzAus(s: AnwendStand, ausstehend: readonly Vorgang[] = []): AnwendZusatz {
  const ab = s.kettenAb ?? 0;
  return {
    eingang: s.eingang,
    kette: s.kette,
    ketten: s.ketten.slice(ab),
    kettenAb: ab,
    eindeutig: s.eindeutig,
    geraete: s.geraete,
    zurueck: s.zurueck,
    ausgaenge: s.ausgaenge,
    gruppen: s.gruppen,
    meldungen: s.meldungen,
    ausstehend,
  };
}

/**
 * Cuts the chain values to the last `k` (the state's check value does not contain them). Transactions that
 * name an older `basis` are no longer checked for a fork.
 */
export function kettenKuerzen(s: AnwendStand, k: number = KETTEN_BEHALTEN): AnwendStand {
  const ab = Math.max(s.kettenAb ?? 0, s.eingang - k + 1, 0);
  if (ab <= (s.kettenAb ?? 0)) return s;
  return {
    ...s,
    kettenAb: ab,
    ketten: s.ketten.map((w, i) => (i < ab ? '' : w)),
  };
}

// ---- flat form ----------------------------------------------------------------------------------

export function sektionenAus(z: AnwendZusatz): AnwendSektionen {
  const geraete = [...z.geraete.entries()];
  const koepfe: [string, number, string][] = [];
  for (const [g, n] of geraete)
    for (const nr of [...n.koepfe.keys()].sort((a, b) => a - b))
      koepfe.push([g, nr, n.koepfe.get(nr) ?? '']);
  return {
    meta: {
      format: ANWEND_FORMAT,
      eingang: z.eingang,
      kette: z.kette,
      kettenAb: z.kettenAb,
      geraete: geraete.map(([g, n]) => [g, n.letzteNr, n.verdaechtig ?? null] as const),
      gruppen: [...z.gruppen],
      meldungen: [...z.meldungen],
    },
    eindeutig: [...z.eindeutig.entries()],
    koepfe,
    ausgaenge: [...z.ausgaenge.entries()],
    zurueck: [...z.zurueck.values()].map((x) => ({
      vorgang: vorgangText(x.vorgang),
      kopfPruef: x.kopfPruef,
      eingang: x.eingang,
      kontext: x.kontext,
    })),
    ketten: z.ketten,
    ausstehend: z.ausstehend.map(vorgangText),
  };
}

const nat = (v: unknown, wo: string): number => {
  if (!Number.isSafeInteger(v) || (v as number) < 0) fehler(wo, 'keine natürliche Zahl');
  return v as number;
};
const txt = (v: unknown, wo: string): string => {
  if (typeof v !== 'string') fehler(wo, 'kein Text');
  return v;
};
const hex = (v: unknown, wo: string): string => {
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) fehler(wo, 'keine Prüfsumme');
  return v;
};
const liste = (v: unknown, wo: string): unknown[] => {
  if (!Array.isArray(v)) fehler(wo, 'keine Liste');
  return v;
};
const tupel = (v: unknown, n: number, wo: string): unknown[] => {
  const l = liste(v, wo);
  if (l.length !== n) fehler(wo, `nicht ${n} Teile`);
  return l;
};

export function ausgangLesen(v: unknown, wo: string): Ausgang {
  if (!istObjekt(v)) fehler(wo, 'kein Objekt');
  const art = v.art;
  if (!AUSGANG_ARTEN.includes(art as Ausgang['art'])) fehler(wo, 'Art unbekannt');
  switch (art as Ausgang['art']) {
    case 'gesendet':
      nurFelder(v, ['art', 'eingang'], wo);
      return v.eingang === undefined
        ? { art: 'gesendet' }
        : { art: 'gesendet', eingang: nat(v.eingang, wo) };
    case 'uebernommen':
    case 'gleich':
      nurFelder(v, ['art'], wo);
      return { art: art as 'uebernommen' | 'gleich' };
    case 'vorschlag':
      nurFelder(v, ['art', 'grund'], wo);
      return v.grund === undefined
        ? { art: 'vorschlag' }
        : { art: 'vorschlag', grund: txt(v.grund, wo) };
    case 'abgelehnt':
      nurFelder(v, ['art', 'grund'], wo);
      return { art: 'abgelehnt', grund: txt(v.grund, wo) };
    case 'nummer-neu':
      nurFelder(v, ['art', 'alt', 'neu'], wo);
      return { art: 'nummer-neu', alt: txt(v.alt, wo), neu: txt(v.neu, wo) };
  }
}

function kontextLesen(v: unknown, wo: string): AnwendKontext {
  if (!istObjekt(v)) fehler(wo, 'kein Objekt');
  nurFelder(v, ['tag', 'echtheit', 'geraet', 'verein'], wo);
  const t = txt(v.tag, wo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) fehler(wo, 'Tag ungültig');
  return {
    tag: t as Tag,
    ...(v.echtheit !== undefined ? { echtheit: txt(v.echtheit, wo) } : {}),
    ...(v.geraet !== undefined ? { geraet: txt(v.geraet, wo) } : {}),
    ...(v.verein !== undefined ? { verein: txt(v.verein, wo) } : {}),
  };
}

function vorgangAusText(t: unknown, wo: string): Vorgang {
  try {
    return vorgangLesen(txt(t, wo));
  } catch (e) {
    if (e instanceof VorgangFehler) fehler(wo, e.message);
    throw e;
  }
}

/** Reads the sections strictly (shape, internal consistency); throws `StandFehler`. */
export function zusatzLesen(roh: AnwendSektionen): AnwendZusatz {
  const m: unknown = roh.meta;
  if (!istObjekt(m)) fehler('Anwendungsstand', 'Meta kein Objekt');
  nurFelder(
    m as Roh,
    ['format', 'eingang', 'kette', 'kettenAb', 'geraete', 'gruppen', 'meldungen'],
    'Meta',
  );
  if (m.format !== ANWEND_FORMAT) fehler('Meta', 'anderes Format');
  const eingang = nat(m.eingang, 'Eingang');
  const kette = txt(m.kette, 'Kette');
  if (eingang > 0) hex(kette, 'Kette');
  else if (kette !== '') fehler('Kette', 'vor dem ersten Eingang nicht leer');
  const kettenAb = nat(m.kettenAb, 'Ketten ab');
  if (kettenAb > eingang) fehler('Ketten', 'beginnen nach dem Eingang');
  const ketten = liste(roh.ketten, 'Ketten').map((w, i) =>
    kettenAb + i === 0 ? txt(w, 'Kette 0') : hex(w, `Kette ${kettenAb + i}`),
  );
  if (ketten.length !== eingang - kettenAb + 1) fehler('Ketten', 'Anzahl passt nicht zum Eingang');
  if (ketten[ketten.length - 1] !== kette) fehler('Ketten', 'letzter Wert ist nicht die Kette');
  if (kettenAb === 0 && ketten[0] !== '') fehler('Kette 0', 'nicht leer');

  const eindeutig = new Map<string, string>();
  for (const [i, e] of roh.eindeutig.entries()) {
    const [k, h] = tupel(e, 2, `Schlüssel ${i + 1}`);
    if (eindeutig.has(txt(k, 'Schlüssel'))) fehler(`Schlüssel ${i + 1}`, 'doppelt');
    eindeutig.set(txt(k, 'Schlüssel'), txt(h, 'Halter'));
  }

  const koepfe = new Map<string, Map<number, string>>();
  for (const [i, e] of roh.koepfe.entries()) {
    const [g, nr, h] = tupel(e, 3, `Kopf ${i + 1}`);
    const dev = txt(g, 'Gerät');
    const d = koepfe.get(dev) ?? new Map<number, string>();
    const n = nat(nr, 'Nummer');
    if (d.has(n)) fehler(`Kopf ${i + 1}`, 'doppelt');
    d.set(n, hex(h, 'Kopfprüfwert'));
    koepfe.set(dev, d);
  }
  const geraete = new Map<string, GeraetNummern>();
  for (const [i, e] of liste(m.geraete, 'Geräte').entries()) {
    const [g, letzte, verdacht] = tupel(e, 3, `Gerät ${i + 1}`);
    const dev = txt(g, 'Gerät');
    if (geraete.has(dev)) fehler(`Gerät ${i + 1}`, 'doppelt');
    const letzteNr = nat(letzte, 'letzte Nummer');
    const k = koepfe.get(dev) ?? new Map<number, string>();
    if (k.size !== letzteNr) fehler(`Gerät ${dev}`, 'Köpfe passen nicht zur letzten Nummer');
    for (let n = 1; n <= letzteNr; n++) if (!k.has(n)) fehler(`Gerät ${dev}`, `Kopf ${n} fehlt`);
    geraete.set(dev, {
      letzteNr,
      koepfe: k,
      ...(verdacht !== null ? { verdaechtig: txt(verdacht, 'Verdacht') } : {}),
    });
    koepfe.delete(dev);
  }
  if (koepfe.size > 0) fehler('Köpfe', 'für ein unbekanntes Gerät');

  const ausgaenge = new Map<string, Ausgang>();
  for (const [i, e] of roh.ausgaenge.entries()) {
    const [k, a] = tupel(e, 2, `Ausgang ${i + 1}`);
    if (ausgaenge.has(txt(k, 'Vorgang'))) fehler(`Ausgang ${i + 1}`, 'doppelt');
    ausgaenge.set(txt(k, 'Vorgang'), ausgangLesen(a, `Ausgang ${i + 1}`));
  }

  const zurueck = new Map<string, Zurueckgestellt>();
  for (const [i, z] of roh.zurueck.entries()) {
    const wo = `Zurückgestellt ${i + 1}`;
    if (!istObjekt(z)) fehler(wo, 'kein Objekt');
    nurFelder(z, ['vorgang', 'kopfPruef', 'eingang', 'kontext'], wo);
    const v = vorgangAusText(z.vorgang, wo);
    const key = vorgangKennung(v.kopf);
    if (zurueck.has(key)) fehler(wo, 'doppelt');
    const kopfPruef = hex(z.kopfPruef, wo);
    if (sha256Hex(kanonisch(v.kopf)) !== kopfPruef) fehler(wo, 'Prüfwert passt nicht zum Kopf');
    zurueck.set(key, {
      vorgang: v,
      kopfPruef,
      eingang: nat(z.eingang, wo),
      kontext: kontextLesen(z.kontext, wo),
    });
  }

  const gruppen = new Set(liste(m.gruppen, 'Gruppen').map((g) => txt(g, 'Gruppe')));
  const meldungen = liste(m.meldungen, 'Meldungen').map((g) => txt(g, 'Meldung'));
  const ausstehend = roh.ausstehend.map((t, i) => vorgangAusText(t, `Ausstehend ${i + 1}`));
  return {
    eingang,
    kette,
    ketten: ketten as string[],
    kettenAb,
    eindeutig,
    geraete,
    zurueck,
    ausgaenge,
    gruppen,
    meldungen,
    ausstehend,
  };
}

export { StandFehler };

// ---- migration ----------------------------------------------------------------------------------

/** The uniqueness keys an existing stock already holds (member numbers, mandate references). */
export function eindeutigAusBestand(b: Bestand): string[] {
  const aus = new Set<string>();
  for (const o of b.objekte.values()) {
    const feld =
      o.art === 'mitgliedschaft' ? 'mitgliedsnummer' : o.art === 'mandat' ? 'referenz' : undefined;
    if (feld === undefined) continue;
    const praefix = feld === 'referenz' ? 'mandatsreferenz' : 'mitgliedsnummer';
    for (const e of o.felder[feld] ?? [])
      if (typeof e.wert === 'string' || typeof e.wert === 'number') {
        const w = String(e.wert).trim();
        if (w !== '') aus.add(`${praefix}:${w}`);
      }
  }
  return [...aus].sort();
}

// ---- pending transactions and the view ------------------------------------------------------------

const kopfPruefwert = (v: Vorgang) => sha256Hex(kanonisch(v.kopf));

export interface Bereinigt {
  readonly ausstehend: readonly Vorgang[];
  /** Pending ones the server has confirmed (dropped). */
  readonly bestaetigt: readonly string[];
  /** Pending ones whose number the server holds with another content (dropped; a note for the user). */
  readonly abweichend: readonly string[];
}

/**
 * Drops from the pending list what the confirmed state has taken over: a transaction whose device number
 * is already applied. The same head = confirmed; another head under the same number = the server holds
 * something else under it (never counted twice, reported).
 */
export function ausstehendBereinigen(s: AnwendStand, ausstehend: readonly Vorgang[]): Bereinigt {
  const bleibt: Vorgang[] = [];
  const bestaetigt: string[] = [];
  const abweichend: string[] = [];
  for (const v of ausstehend) {
    const g = s.geraete.get(v.kopf.geraet);
    if (g !== undefined && v.kopf.nr <= g.letzteNr) {
      const kennung = vorgangKennung(v.kopf);
      if (g.koepfe.get(v.kopf.nr) === kopfPruefwert(v)) bestaetigt.push(kennung);
      else abweichend.push(kennung);
    } else bleibt.push(v);
  }
  return { ausstehend: bleibt, bestaetigt, abweichend };
}

export interface Sicht {
  /** Confirmed stock with the pending transactions applied on top. */
  readonly bestand: Bestand;
  /** The outcome each pending transaction would have now (by `<device>:<number>`). */
  readonly voraussichtlich: ReadonlyMap<string, Ausgang>;
  /** Pending ones the confirmed state already holds (not applied twice). */
  readonly bestaetigt: readonly string[];
  readonly abweichend: readonly string[];
}

/**
 * The view: the confirmed state with the pending own transactions applied in the order of their numbers,
 * recomputed every time (a „rebase“). Lines the pending ones wrote carry receipt numbers above
 * `stand.eingang` — that is what the display marks „noch nicht beim Server“. The confirmed state is
 * not changed.
 */
export function sichtBerechnen(
  stand: AnwendStand,
  ausstehend: readonly Vorgang[],
  tag: Tag,
): Sicht {
  const b = ausstehendBereinigen(stand, ausstehend);
  let s = stand;
  const voraussichtlich = new Map<string, Ausgang>();
  const geordnet = [...b.ausstehend].sort((x, y) => x.kopf.nr - y.kopf.nr);
  for (const v of geordnet) {
    const kennung = vorgangKennung(v.kopf);
    if (s.zurueck.has(kennung)) continue; // arrived early at the server: held back there, not applied twice
    const r = vorgangAnwenden(s, v, s.eingang + 1, { tag });
    s = r.stand;
    for (const e of r.ergebnisse)
      if (e.kennung === kennung) voraussichtlich.set(kennung, e.ausgang);
  }
  return {
    bestand: s.bestand,
    voraussichtlich,
    bestaetigt: b.bestaetigt,
    abweichend: b.abweichend,
  };
}

// ---- the stock record and the state --------------------------------------------------------------

/** The confirmed `AnwendStand` of a stored stock; one that never saw the server starts at receipt 0. */
export function anwendStandVon(s: Vereinsstand): AnwendStand {
  const bestand = s.abbildung.bestand;
  return anwendStandAus(bestand, s.anwend ?? anwendZusatzLeer(eindeutigAusBestand(bestand)));
}

/** The pending own transactions of a stored stock. */
export const ausstehendVon = (s: Vereinsstand): readonly Vorgang[] => s.anwend?.ausstehend ?? [];

/** The stock record with a new confirmed state and pending list (chain values cut to the last ones). */
export function standMitAnwend(
  s: Vereinsstand,
  a: AnwendStand,
  ausstehend: readonly Vorgang[] = ausstehendVon(s),
): Vereinsstand {
  const gekuerzt = kettenKuerzen(a);
  return {
    ...s,
    abbildung: { ...s.abbildung, bestand: gekuerzt.bestand },
    anwend: zusatzAus(gekuerzt, ausstehendBereinigen(gekuerzt, ausstehend).ausstehend),
  };
}

/** A new own transaction goes onto the pending list (it is applied in the view, not in the confirmed state). */
export function ausstehendHinzufuegen(s: Vereinsstand, v: Vorgang): Vereinsstand {
  const a = anwendStandVon(s);
  const bisher = ausstehendVon(s);
  const kennung = vorgangKennung(v.kopf);
  if (bisher.some((x) => vorgangKennung(x.kopf) === kennung))
    throw new VorgangFehler(`Vorgang ${kennung} ist schon vorgemerkt`);
  return standMitAnwend(s, a, [...bisher, v]);
}
