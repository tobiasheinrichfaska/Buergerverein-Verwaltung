// The definition of an evaluation: plain data (stored as JSON text), checked strictly. Unknown keys,
// columns and operators are refused, never ignored.
import { betragParsen } from '../modell/betrag';
import { istTag } from '../modell/eintraege';
import {
  OPERATOREN,
  OPERATOREN_JE_ART,
  QUELLEN,
  spalteFinden,
  type Operator,
  type Quelle,
  type Spaltenart,
} from './katalog';

export class AuswertungFehler extends Error {}

export interface SpaltenWahl {
  readonly id: string;
  /** Own heading; the catalogue name when missing. */
  readonly ueberschrift?: string;
}

export interface Bedingung {
  /** Missing for `aktiv`. */
  readonly spalte?: string;
  readonly operator: Operator;
  /** Day (`JJJJ-MM-TT`), number or euro amount as typed (`12,50`); text for text columns. */
  readonly wert?: string;
  /** Upper end of `zwischen`. */
  readonly bis?: string;
}

export interface Filter {
  readonly verknuepfung: 'und' | 'oder';
  readonly bedingungen: readonly Bedingung[];
}

export interface Sortierschluessel {
  readonly spalte: string;
  readonly richtung: 'auf' | 'ab';
}

export interface Definition {
  readonly name: string;
  readonly quelle: Quelle;
  readonly spalten: readonly SpaltenWahl[];
  readonly filter?: Filter;
  readonly sortierung?: readonly Sortierschluessel[];
  /** One group per value of this column (with count and sums). */
  readonly gruppierung?: { readonly spalte: string };
  /** Number/amount columns summed in total and per group. */
  readonly summen?: readonly string[];
}

export const GRENZEN = {
  name: 100,
  ueberschrift: 80,
  spalten: 40,
  bedingungen: 20,
  sortierung: 5,
  wert: 200,
} as const;

const SCHLUESSEL_DEFINITION = new Set([
  'name',
  'quelle',
  'spalten',
  'filter',
  'sortierung',
  'gruppierung',
  'summen',
]);

function nurSchluessel(o: Record<string, unknown>, erlaubt: ReadonlySet<string>, wo: string): void {
  for (const k of Object.keys(o))
    if (!erlaubt.has(k)) throw new AuswertungFehler(`${wo}: unbekanntes Feld „${k}“`);
}

function objekt(x: unknown, wo: string): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x))
    throw new AuswertungFehler(`${wo}: ein Objekt erwartet`);
  return x as Record<string, unknown>;
}

function liste(x: unknown, wo: string): unknown[] {
  if (!Array.isArray(x)) throw new AuswertungFehler(`${wo}: eine Liste erwartet`);
  return x;
}

function text(x: unknown, wo: string, max: number, leerErlaubt = false): string {
  if (typeof x !== 'string') throw new AuswertungFehler(`${wo}: Text erwartet`);
  if (x.length > max) throw new AuswertungFehler(`${wo}: höchstens ${max} Zeichen`);
  if (!leerErlaubt && x.trim() === '') throw new AuswertungFehler(`${wo}: darf nicht leer sein`);
  return x;
}

/** Euro text (`12,5`, `12.50`, `1.000`, `-3`) to cent, or undefined: the app's one amount parser (R12-1). */
export const betragInCent = (s: string): number | undefined => betragParsen(s);

/** Whole number text, or undefined. */
export function ganzeZahl(s: string): number | undefined {
  return /^\s*-?\d{1,12}\s*$/.test(s) ? Number(s) : undefined;
}

/** A condition value as number (cent for amounts) or day; undefined when it does not fit the kind. */
export function wertLesen(art: Spaltenart, s: string): string | number | undefined {
  if (art === 'datum') return istTag(s.trim()) ? s.trim() : undefined;
  if (art === 'zahl') return ganzeZahl(s);
  if (art === 'betrag') return betragInCent(s);
  return s;
}

const ART_TEXT: Record<Spaltenart, string> = {
  text: 'Text',
  zahl: 'eine ganze Zahl',
  datum: 'ein Tag (JJJJ-MM-TT)',
  betrag: 'ein Betrag in Euro (z. B. 12,50)',
};

function bedingungPruefen(x: unknown, quelle: Quelle, wo: string): Bedingung {
  const o = objekt(x, wo);
  nurSchluessel(o, new Set(['spalte', 'operator', 'wert', 'bis']), wo);
  const operator = o.operator;
  if (typeof operator !== 'string' || !OPERATOREN.includes(operator as Operator))
    throw new AuswertungFehler(`${wo}: unbekannter Operator`);
  const op = operator as Operator;
  if (op === 'aktiv') {
    if (quelle !== 'mitglieder')
      throw new AuswertungFehler(
        `${wo}: „Mitglied am Stichtag“ gibt es nur bei der Quelle Mitglieder`,
      );
    if (o.spalte !== undefined || o.bis !== undefined)
      throw new AuswertungFehler(`${wo}: „Mitglied am Stichtag“ hat keine Spalte und kein „bis“`);
    if (o.wert !== undefined) {
      const w = text(o.wert, `${wo} Wert`, GRENZEN.wert);
      if (!istTag(w)) throw new AuswertungFehler(`${wo}: Tag erwartet (JJJJ-MM-TT)`);
      return { operator: op, wert: w };
    }
    return { operator: op };
  }
  if (typeof o.spalte !== 'string') throw new AuswertungFehler(`${wo}: Spalte fehlt`);
  const sp = spalteFinden(quelle, o.spalte);
  if (!sp) throw new AuswertungFehler(`${wo}: unbekannte Spalte „${o.spalte}“`);
  if (!OPERATOREN_JE_ART[sp.art].includes(op))
    throw new AuswertungFehler(`${wo}: „${op}“ passt nicht zur Spalte „${sp.name}“`);
  if (op === 'leer' || op === 'nichtLeer') {
    if (o.wert !== undefined || o.bis !== undefined) throw new AuswertungFehler(`${wo}: ohne Wert`);
    return { spalte: sp.id, operator: op };
  }
  if (o.wert === undefined) throw new AuswertungFehler(`${wo}: Wert fehlt`);
  const wert = text(o.wert, `${wo} Wert`, GRENZEN.wert, op === 'gleich' || op === 'ungleich');
  if (wertLesen(sp.art, wert) === undefined)
    throw new AuswertungFehler(`${wo}: Wert muss ${ART_TEXT[sp.art]} sein`);
  if (op === 'zwischen') {
    if (o.bis === undefined) throw new AuswertungFehler(`${wo}: „bis“ fehlt`);
    const bis = text(o.bis, `${wo} bis`, GRENZEN.wert);
    const a = wertLesen(sp.art, wert);
    const c = wertLesen(sp.art, bis);
    if (c === undefined) throw new AuswertungFehler(`${wo}: „bis“ muss ${ART_TEXT[sp.art]} sein`);
    if (a !== undefined && a > c) throw new AuswertungFehler(`${wo}: „von“ liegt nach „bis“`);
    return { spalte: sp.id, operator: op, wert, bis };
  }
  if (o.bis !== undefined) throw new AuswertungFehler(`${wo}: „bis“ gibt es nur bei „zwischen“`);
  return { spalte: sp.id, operator: op, wert };
}

/** Checks a definition (e.g. parsed JSON); throws `AuswertungFehler` naming the first problem. */
export function definitionPruefen(x: unknown): Definition {
  const o = objekt(x, 'Auswertung');
  nurSchluessel(o, SCHLUESSEL_DEFINITION, 'Auswertung');
  const name = text(o.name, 'Name', GRENZEN.name).trim();
  if (typeof o.quelle !== 'string' || !QUELLEN.includes(o.quelle as Quelle))
    throw new AuswertungFehler('Quelle unbekannt');
  const quelle = o.quelle as Quelle;

  const rohSpalten = liste(o.spalten, 'Spalten');
  if (rohSpalten.length === 0) throw new AuswertungFehler('Spalten: mindestens eine Spalte');
  if (rohSpalten.length > GRENZEN.spalten)
    throw new AuswertungFehler(`Spalten: höchstens ${GRENZEN.spalten}`);
  const gesehen = new Set<string>();
  const spalten = rohSpalten.map((s, i): { id: string; ueberschrift?: string } => {
    const wo = `Spalte ${i + 1}`;
    const so = objekt(s, wo);
    nurSchluessel(so, new Set(['id', 'ueberschrift']), wo);
    if (typeof so.id !== 'string' || !spalteFinden(quelle, so.id))
      throw new AuswertungFehler(`${wo}: unbekannte Spalte „${String(so.id)}“`);
    if (gesehen.has(so.id)) throw new AuswertungFehler(`${wo}: „${so.id}“ kommt doppelt vor`);
    gesehen.add(so.id);
    if (so.ueberschrift === undefined) return { id: so.id };
    const u = text(so.ueberschrift, `${wo} Überschrift`, GRENZEN.ueberschrift);
    return { id: so.id, ueberschrift: u };
  });

  let filter: Filter | undefined;
  if (o.filter !== undefined) {
    const f = objekt(o.filter, 'Filter');
    nurSchluessel(f, new Set(['verknuepfung', 'bedingungen']), 'Filter');
    if (f.verknuepfung !== 'und' && f.verknuepfung !== 'oder')
      throw new AuswertungFehler('Filter: Verknüpfung muss „und“ oder „oder“ sein');
    const b = liste(f.bedingungen, 'Filter Bedingungen');
    if (b.length > GRENZEN.bedingungen)
      throw new AuswertungFehler(`Filter: höchstens ${GRENZEN.bedingungen} Bedingungen`);
    filter = {
      verknuepfung: f.verknuepfung,
      bedingungen: b.map((c, i) => bedingungPruefen(c, quelle, `Bedingung ${i + 1}`)),
    };
  }

  let sortierung: Sortierschluessel[] | undefined;
  if (o.sortierung !== undefined) {
    const s = liste(o.sortierung, 'Sortierung');
    if (s.length > GRENZEN.sortierung)
      throw new AuswertungFehler(`Sortierung: höchstens ${GRENZEN.sortierung} Schlüssel`);
    const schon = new Set<string>();
    sortierung = s.map((k, i) => {
      const wo = `Sortierschlüssel ${i + 1}`;
      const ko = objekt(k, wo);
      nurSchluessel(ko, new Set(['spalte', 'richtung']), wo);
      if (typeof ko.spalte !== 'string' || !spalteFinden(quelle, ko.spalte))
        throw new AuswertungFehler(`${wo}: unbekannte Spalte „${String(ko.spalte)}“`);
      if (ko.richtung !== 'auf' && ko.richtung !== 'ab')
        throw new AuswertungFehler(`${wo}: Richtung muss „auf“ oder „ab“ sein`);
      if (schon.has(ko.spalte)) throw new AuswertungFehler(`${wo}: Spalte doppelt`);
      schon.add(ko.spalte);
      return { spalte: ko.spalte, richtung: ko.richtung };
    });
  }

  let gruppierung: { spalte: string } | undefined;
  if (o.gruppierung !== undefined) {
    const g = objekt(o.gruppierung, 'Gruppierung');
    nurSchluessel(g, new Set(['spalte']), 'Gruppierung');
    if (typeof g.spalte !== 'string' || !spalteFinden(quelle, g.spalte))
      throw new AuswertungFehler(`Gruppierung: unbekannte Spalte „${String(g.spalte)}“`);
    gruppierung = { spalte: g.spalte };
  }

  let summen: string[] | undefined;
  if (o.summen !== undefined) {
    const s = liste(o.summen, 'Summen');
    const schon = new Set<string>();
    summen = s.map((id, i) => {
      const sp = typeof id === 'string' ? spalteFinden(quelle, id) : undefined;
      if (!sp) throw new AuswertungFehler(`Summe ${i + 1}: unbekannte Spalte`);
      if (sp.art !== 'zahl' && sp.art !== 'betrag')
        throw new AuswertungFehler(`Summe ${i + 1}: „${sp.name}“ ist keine Zahlenspalte`);
      if (!gesehen.has(sp.id))
        throw new AuswertungFehler(
          `Summe ${i + 1}: „${sp.name}“ muss auch als Spalte gewählt sein`,
        );
      if (schon.has(sp.id)) throw new AuswertungFehler(`Summe ${i + 1}: Spalte doppelt`);
      schon.add(sp.id);
      return sp.id;
    });
  }

  return {
    name,
    quelle,
    spalten,
    ...(filter ? { filter } : {}),
    ...(sortierung ? { sortierung } : {}),
    ...(gruppierung ? { gruppierung } : {}),
    ...(summen ? { summen } : {}),
  };
}

/** Parses stored JSON text and checks it. */
export function definitionAusText(json: string): Definition {
  let roh: unknown;
  try {
    roh = JSON.parse(json);
  } catch {
    throw new AuswertungFehler('Die Definition ist kein gültiger JSON-Text');
  }
  return definitionPruefen(roh);
}
