// The online help as data: topics in task areas, each for one or more places of the app. This module
// finds the topic of a place, orders the table of contents, searches and checks the data; the texts
// themselves live in `src/daten/hilfe/`, the screens in `src/ui/hilfe/`.
import type { HilfeOrt } from './orte';

/** Lower case, without accents, ß → ss. */
export const sucheNormal = (s: string): string =>
  s.toLocaleLowerCase('de').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');

/** A task area of the table of contents. */
export interface HilfeBereich {
  readonly id: string;
  readonly titel: string;
  readonly beschreibung: string;
}

/** A typical task, step by step. */
export interface HilfeAufgabe {
  readonly titel: string;
  readonly schritte: readonly string[];
}

export interface Hilfethema {
  readonly id: string;
  readonly bereich: string;
  readonly titel: string;
  /** The places whose „Hilfe zu dieser Seite“ opens this topic (each place has exactly one). */
  readonly orte?: readonly HilfeOrt[];
  /** What the page or function is for. */
  readonly wozu: string;
  readonly aufgaben?: readonly HilfeAufgabe[];
  /** What is not obvious. */
  readonly gutZuWissen?: readonly string[];
  /** What the app does not do (yet). */
  readonly nochNicht?: readonly string[];
  /** Ids of related topics. */
  readonly verwandt?: readonly string[];
  readonly stichwoerter?: readonly string[];
}

export interface Inhaltsgruppe {
  readonly bereich: HilfeBereich;
  readonly themen: readonly Hilfethema[];
}

/** The table of contents: the areas in their order, each with its topics in the order of the data. */
export function inhaltsverzeichnis(
  bereiche: readonly HilfeBereich[],
  themen: readonly Hilfethema[],
): Inhaltsgruppe[] {
  return bereiche
    .map((bereich) => ({ bereich, themen: themen.filter((t) => t.bereich === bereich.id) }))
    .filter((g) => g.themen.length > 0);
}

export function themaMitId(themen: readonly Hilfethema[], id: string): Hilfethema | undefined {
  return themen.find((t) => t.id === id);
}

/** The topic „Hilfe zu dieser Seite“ opens for a place (undefined if none). */
export function themaFuerOrt(
  themen: readonly Hilfethema[],
  ort: HilfeOrt | undefined,
): Hilfethema | undefined {
  if (ort === undefined) return undefined;
  return themen.find((t) => t.orte?.includes(ort));
}

/** The related topics that exist, in the order given. */
export function verwandteThemen(themen: readonly Hilfethema[], thema: Hilfethema): Hilfethema[] {
  return (thema.verwandt ?? [])
    .map((id) => themaMitId(themen, id))
    .filter((t): t is Hilfethema => t !== undefined);
}

/** Topics that name this one as related but are not named by it (shown as „Siehe auch“ too). */
export function verweisendeThemen(themen: readonly Hilfethema[], thema: Hilfethema): Hilfethema[] {
  return themen.filter(
    (t) => t.id !== thema.id && t.verwandt?.includes(thema.id) && !thema.verwandt?.includes(t.id),
  );
}

/** Every text of a topic, for the search and for checks. */
export function themaTexte(t: Hilfethema): string[] {
  return [
    t.titel,
    t.wozu,
    ...(t.aufgaben ?? []).flatMap((a) => [a.titel, ...a.schritte]),
    ...(t.gutZuWissen ?? []),
    ...(t.nochNicht ?? []),
  ];
}

/** Same as `sucheNormal`, with umlauts written out too („Mueller“ meets „Müller“). */
const ausgeschrieben = (s: string): string =>
  sucheNormal(
    s.toLocaleLowerCase('de').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'),
  );
const formen = (s: string) => [sucheNormal(s), ausgeschrieben(s)];
const enthaelt = (text: string, wort: string) => {
  const t = formen(text);
  return formen(wort).some((w) => t.some((x) => x.includes(w)));
};

/**
 * Search: every word typed must occur in the topic (title, area, key words or any text); case, umlauts
 * and ß are ignored. Topics whose title or key words hold every word come first, the rest keep the order
 * of the data. An empty search finds nothing (the table of contents is shown instead).
 */
export function hilfeThemenSuchen(
  themen: readonly Hilfethema[],
  bereiche: readonly HilfeBereich[],
  frage: string,
): Hilfethema[] {
  const woerter = frage.split(/\s+/).filter(Boolean);
  if (woerter.length === 0) return [];
  const bereichTitel = new Map(bereiche.map((b) => [b.id, b.titel]));
  const treffer = themen
    .map((t, i) => {
      const kopf = [t.titel, ...(t.stichwoerter ?? [])].join('\n');
      const alles = [bereichTitel.get(t.bereich) ?? '', kopf, ...themaTexte(t)].join('\n');
      if (!woerter.every((w) => enthaelt(alles, w))) return undefined;
      return { t, i, vorn: woerter.every((w) => enthaelt(kopf, w)) };
    })
    .filter((x) => x !== undefined);
  return treffer.sort((a, b) => Number(b.vorn) - Number(a.vorn) || a.i - b.i).map((x) => x.t);
}

/** The quoted names („…“) a text uses, for the check that every named button or field exists. */
export function zitierteNamen(text: string): string[] {
  return [...text.matchAll(/„([^“„]+)“/g)].map((m) => m[1] ?? '').filter(Boolean);
}

/**
 * What is wrong with the help data: duplicate or unknown ids, empty texts, a place without topic or with
 * two. Empty means all is well.
 */
export function hilfeMaengel(
  bereiche: readonly HilfeBereich[],
  themen: readonly Hilfethema[],
  orte: readonly HilfeOrt[],
): string[] {
  const maengel: string[] = [];
  const doppelt = (ids: readonly string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);
  for (const id of doppelt(bereiche.map((b) => b.id))) maengel.push(`Bereich ${id} doppelt`);
  for (const id of doppelt(themen.map((t) => t.id))) maengel.push(`Thema ${id} doppelt`);
  const bereichIds = new Set(bereiche.map((b) => b.id));
  const themaIds = new Set(themen.map((t) => t.id));
  for (const b of bereiche)
    if (!themen.some((t) => t.bereich === b.id)) maengel.push(`Bereich ${b.id} ohne Thema`);
  for (const t of themen) {
    if (!bereichIds.has(t.bereich)) maengel.push(`Thema ${t.id}: Bereich ${t.bereich} unbekannt`);
    for (const v of t.verwandt ?? []) {
      if (!themaIds.has(v)) maengel.push(`Thema ${t.id}: verwandtes Thema ${v} unbekannt`);
      if (v === t.id) maengel.push(`Thema ${t.id} verweist auf sich selbst`);
    }
    for (const text of themaTexte(t))
      if (text.trim() === '') maengel.push(`Thema ${t.id}: leerer Text`);
    for (const a of t.aufgaben ?? [])
      if (a.schritte.length === 0) maengel.push(`Thema ${t.id}: Aufgabe ohne Schritte`);
    for (const o of t.orte ?? [])
      if (!orte.includes(o)) maengel.push(`Thema ${t.id}: Ort ${o} unbekannt`);
  }
  for (const o of orte) {
    const n = themen.filter((t) => t.orte?.includes(o)).length;
    if (n === 0) maengel.push(`Ort ${o} ohne Thema`);
    if (n > 1) maengel.push(`Ort ${o} hat ${n} Themen`);
  }
  return maengel;
}
