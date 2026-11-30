// Changing the stock: every change records the whole field before and after; proposals from offline
// work change nothing until a user confirms them one by one (and may edit them while doing so).
import { eintraegePruefen, gleich, istFeldname, wertAm } from './eintraege';
import type {
  Aenderung,
  Bestand,
  Feld,
  Objekt,
  Objektart,
  Quelle,
  Tag,
  Wert,
  Zeitpunkt,
} from './typen';

export class BestandFehler extends Error {}

export interface Wer {
  readonly am: Zeitpunkt;
  readonly von?: string;
  readonly geraet?: string;
  readonly quelle?: Quelle;
  readonly grund?: string;
}

/** A new object (without fields yet). */
export function objektAnlegen(
  b: Bestand,
  id: string,
  art: Objektart,
  bezug: Record<string, string> = {},
): Bestand {
  if (b.objekte.has(id)) throw new BestandFehler(`Objekt ${id} gibt es schon`);
  const objekte = new Map(b.objekte);
  objekte.set(id, { id, art, bezug, felder: {} });
  return { ...b, objekte };
}

function mitFeld(b: Bestand, objekt: Objekt, feld: string, nachher: Feld): Bestand {
  const objekte = new Map(b.objekte);
  objekte.set(objekt.id, { ...objekt, felder: { ...objekt.felder, [feld]: nachher } });
  return { ...b, objekte };
}

/** Every change carries its own id: the proposal flow finds changes by it. */
function idFrei(b: Bestand, id: string): void {
  if (b.protokoll.some((a) => a.id === id)) throw new BestandFehler(`Änderung ${id} gibt es schon`);
}

/** A name the exchange file would refuse must never get into the log (it would make every export unreadable). */
function feldnameZulaessig(feld: string): void {
  if (!istFeldname(feld)) throw new BestandFehler(`Feldname „${feld}“ ist nicht zulässig`);
}

function objektVon(b: Bestand, id: string): Objekt {
  const o = b.objekte.get(id);
  if (!o) throw new BestandFehler(`Objekt ${id} unbekannt`);
  return o;
}

const optional = (wer: Wer) => ({
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  ...(wer.grund !== undefined ? { grund: wer.grund } : {}),
});

/** Sets a field to a new list of entries and records the change (vorher = the field as it was). */
export function aendern(
  b: Bestand,
  id: string,
  objektId: string,
  feld: string,
  nachher: Feld,
  wer: Wer,
): Bestand {
  feldnameZulaessig(feld);
  eintraegePruefen(nachher);
  idFrei(b, id);
  const objekt = objektVon(b, objektId);
  const vorher = objekt.felder[feld] ?? [];
  const aenderung: Aenderung = {
    id,
    objektId,
    feld,
    vorher,
    nachher,
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    status: 'angewendet',
    ...optional(wer),
  };
  return { ...mitFeld(b, objekt, feld, nachher), protokoll: [...b.protokoll, aenderung] };
}

/** A proposal from offline work: recorded, nothing changes. `vorher` = what the device knew. */
export function vorschlagEinreichen(
  b: Bestand,
  id: string,
  objektId: string,
  feld: string,
  vorher: Feld,
  nachher: Feld,
  wer: Wer,
): Bestand {
  feldnameZulaessig(feld);
  eintraegePruefen(nachher);
  idFrei(b, id);
  objektVon(b, objektId);
  const vorschlag: Aenderung = {
    id,
    objektId,
    feld,
    vorher,
    nachher,
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    status: 'vorschlag',
    ...optional(wer),
  };
  return { ...b, protokoll: [...b.protokoll, vorschlag] };
}

export interface Pruefung {
  readonly vorschlag: Aenderung;
  /** As the device knew it. */
  readonly vorher: Feld;
  /** As it is in the stock now. */
  readonly jetzt: Feld;
  readonly vorgeschlagen: Feld;
  /** The field changed in the stock since the device read it. */
  readonly inzwischenGeaendert: boolean;
}

function offenerVorschlag(b: Bestand, id: string): Aenderung {
  const v = b.protokoll.find((a) => a.id === id);
  if (!v) throw new BestandFehler(`Vorschlag ${id} unbekannt`);
  if (v.status !== 'vorschlag') throw new BestandFehler(`Vorschlag ${id} ist schon entschieden`);
  return v;
}

/** Before, now and proposed side by side. */
export function vorschlagPruefen(b: Bestand, id: string): Pruefung {
  const v = offenerVorschlag(b, id);
  const jetzt = objektVon(b, v.objektId).felder[v.feld] ?? [];
  return {
    vorschlag: v,
    vorher: v.vorher,
    jetzt,
    vorgeschlagen: v.nachher,
    inzwischenGeaendert: !gleich(v.vorher, jetzt),
  };
}

function entschieden(b: Bestand, v: Aenderung, status: Aenderung['status'], wer: Wer): Aenderung[] {
  return b.protokoll.map((a) =>
    a.id === v.id
      ? {
          ...a,
          status,
          entschiedenAm: wer.am,
          ...(wer.von !== undefined ? { entschiedenVon: wer.von } : {}),
        }
      : a,
  );
}

/**
 * Takes a proposal — as proposed, or as edited by the confirming user — as a new change: vorher =
 * the stock now, nachher = the confirmed list; it refers to the proposal and keeps its author.
 */
export function vorschlagBestaetigen(
  b: Bestand,
  vorschlagId: string,
  aenderungId: string,
  wer: Wer,
  bearbeitet?: Feld,
): Bestand {
  const v = offenerVorschlag(b, vorschlagId);
  const nachher = bearbeitet ?? v.nachher;
  eintraegePruefen(nachher);
  idFrei(b, aenderungId);
  const objekt = objektVon(b, v.objektId);
  const aenderung: Aenderung = {
    id: aenderungId,
    objektId: v.objektId,
    feld: v.feld,
    vorher: objekt.felder[v.feld] ?? [],
    nachher,
    erfasstAm: wer.am,
    quelle: v.quelle,
    status: 'angewendet',
    vorschlagId: v.id,
    ...(wer.von !== undefined ? { entschiedenVon: wer.von } : {}),
    ...(v.erfasstVon !== undefined ? { erfasstVon: v.erfasstVon } : {}),
    ...(v.geraet !== undefined ? { geraet: v.geraet } : {}),
    ...(wer.grund !== undefined ? { grund: wer.grund } : {}),
  };
  return {
    objekte: mitFeld(b, objekt, v.feld, nachher).objekte,
    protokoll: [...entschieden(b, v, 'uebernommen', wer), aenderung],
  };
}

/** Refuses a proposal; it stays in the log. */
export function vorschlagVerwerfen(b: Bestand, vorschlagId: string, wer: Wer): Bestand {
  const v = offenerVorschlag(b, vorschlagId);
  return { ...b, protokoll: entschieden(b, v, 'verworfen', wer) };
}

/** The open proposals, oldest first. */
export const offeneVorschlaege = (b: Bestand) =>
  b.protokoll.filter((a) => a.status === 'vorschlag');

/** Every object with the value of each field on a day. */
export function standAm(
  b: Bestand,
  tag: Tag,
): Map<
  string,
  { art: Objektart; bezug: Readonly<Record<string, string>>; werte: Record<string, Wert> }
> {
  const stand = new Map<
    string,
    { art: Objektart; bezug: Readonly<Record<string, string>>; werte: Record<string, Wert> }
  >();
  for (const o of b.objekte.values()) {
    const werte: Record<string, Wert> = {};
    for (const [name, feld] of Object.entries(o.felder)) werte[name] = wertAm(feld, tag);
    stand.set(o.id, { art: o.art, bezug: o.bezug, werte });
  }
  return stand;
}

/** The rule behind `darf`, set by the app once it knows the stock (`logic/rechte`). */
export type DarfPruefer = (benutzer: string, aktion: string, objekt?: string) => boolean;
let pruefer: DarfPruefer | undefined;

/** Installs (or, with `undefined`, removes) the rights rule; without one everything is allowed. */
export function darfPrueferSetzen(p: DarfPruefer | undefined): void {
  pruefer = p;
}

/**
 * The central permission check: yes unless rights exist in the stock and the rule set by
 * `darfPrueferSetzen` (actions mapped to pages, `rechte/aktionen.ts`) says no.
 */
export function darf(benutzer: string, aktion: string, objekt?: string): boolean {
  return pruefer ? pruefer(benutzer, aktion, objekt) : true;
}
