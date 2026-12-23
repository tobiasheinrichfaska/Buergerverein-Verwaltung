// Fee types, their rates with validity and the assignment of a fee type to a membership.
//
// Unit: `betragJahr` is the yearly amount in **euro as a decimal number** (e.g. `30` or `12.5`), exactly
// as the SPG import stores it (`import/spg/abbildung.ts`: SPG column `jahr`). Amounts must be finite,
// not negative and have at most two decimals. Sums are computed in whole cents (`inCent`) to avoid
// floating point drift.
//
// A fee type or assignment is "in force" on a day unless it has a field `gueltig` that has no value on
// that day. Imported objects have no such field (always in force); ending one adds `gueltig = true`
// (open from the start) and closes it. Nothing is ever deleted.
import { endenAm, neuerWertAb } from './bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from './bestand';
import { EintragFehler, istTag, wertAm } from './eintraege';
import type { Kennungen } from './familie';
import type { Bestand, Eintrag, Objekt, Tag, Wert } from './typen';

export const SATZ_FELD = 'betragJahr';

/** Is this a usable yearly amount (finite, not negative, at most two decimals)? */
export function betragGueltig(betrag: number): boolean {
  if (typeof betrag !== 'number' || !Number.isFinite(betrag) || betrag < 0) return false;
  const c = betrag * 100;
  return Math.abs(c - Math.round(c)) < 1e-6;
}

/** Euro (≤ 2 decimals) to whole cents. */
export const inCent = (euro: number) => Math.round(euro * 100);

function betragPruefen(betrag: number): void {
  if (!betragGueltig(betrag))
    throw new BestandFehler(
      'Der Betrag muss eine Zahl von 0 an sein, mit höchstens zwei Nachkommastellen',
    );
}

function tagPruefen(t: string, was: string): void {
  if (!istTag(t)) throw new BestandFehler(`${was}: kein gültiger Tag (${t})`);
}

function eintrag(wert: Wert, ab: Tag | undefined, wer: Wer): Eintrag {
  return {
    wert,
    ...(ab ? { gueltigAb: ab } : {}),
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  };
}

function objekt(b: Bestand, id: string, art: Objekt['art']): Objekt {
  const o = b.objekte.get(id);
  if (!o) throw new BestandFehler(`Objekt ${id} unbekannt`);
  if (o.art !== art) throw new BestandFehler(`${id} ist kein Objekt der Art ${art}`);
  return o;
}

/** Is the fee type / assignment in force on the day (no `gueltig` field = always)? */
export function inKraftAm(o: Objekt, tag: Tag): boolean {
  const f = o.felder.gueltig;
  return f === undefined || wertAm(f, tag) === true;
}

/** Has the fee type / assignment been ended before the day (last day in force passed)? */
export function beendetAm(o: Objekt, tag: Tag): boolean {
  return (
    !inKraftAm(o, tag) &&
    (o.felder.gueltig ?? []).some(
      (e) => e.wert !== false && e.gueltigBis !== undefined && e.gueltigBis < tag,
    )
  );
}

/** The day after (a real day `JJJJ-MM-TT`). */
function folgetag(t: Tag): Tag {
  const d = new Date(`${t}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The days on which whether an assignment counts can change: starts, day after ends, `seit`. */
function grenztage(o: Objekt): Tag[] {
  const tage: Tag[] = [];
  for (const e of o.felder.gueltig ?? []) {
    if (e.gueltigAb !== undefined) tage.push(e.gueltigAb);
    if (e.gueltigBis !== undefined && istTag(e.gueltigBis)) tage.push(folgetag(e.gueltigBis));
  }
  for (const e of o.felder.seit ?? []) {
    if (typeof e.wert === 'string' && istTag(e.wert)) tage.push(e.wert);
    if (e.gueltigAb !== undefined) tage.push(e.gueltigAb);
  }
  return tage;
}

/** Does an assignment count on the day: in force and its `seit` reached (as the fee run reads it)? */
export function zuordnungZaehltAm(o: Objekt, tag: Tag): boolean {
  if (!inKraftAm(o, tag)) return false;
  const seit = wertAm(o.felder.seit, tag);
  return !(typeof seit === 'string' && seit > tag);
}

/** The first day from `tag` on on which the assignment counts; `undefined` = never again (R7A-1). */
export function zuordnungZaehltAb(o: Objekt, tag: Tag): Tag | undefined {
  return [tag, ...grenztage(o).filter((d) => d > tag)].sort().find((d) => zuordnungZaehltAm(o, d));
}

/** Do two assignments count on a common day? */
export function zuordnungenUeberschneiden(x: Objekt, y: Objekt): boolean {
  return ['0001-01-01', ...grenztage(x), ...grenztage(y)].some(
    (d) => zuordnungZaehltAm(x, d) && zuordnungZaehltAm(y, d),
  );
}

const gleicheZuordnung = (
  o: Objekt,
  p: { mitgliedschaftId?: string; beitragsartId?: string; personId?: string },
) =>
  o.art === 'beitragszuordnung' &&
  o.bezug.mitgliedschaftId === p.mitgliedschaftId &&
  o.bezug.beitragsartId === p.beitragsartId &&
  o.bezug.personId === p.personId;

/** The first day after `tag` from which none of the assignments counts any more; `undefined` = none. */
function ersterFreierTag(zuordnungen: readonly Objekt[], tag: Tag): Tag | undefined {
  return zuordnungen
    .flatMap(grenztage)
    .filter((d) => d > tag)
    .sort()
    .find((d) => zuordnungen.every((o) => zuordnungZaehltAb(o, d) === undefined));
}

/**
 * The assignments of a membership that overlap another one of the same fee type and person (from an
 * import, or made on two devices offline): the fee run books only one of them and reports the others.
 */
export function doppelteZuordnungen(b: Bestand, mitgliedschaftId: string): Set<string> {
  const alle = [...b.objekte.values()].filter(
    (o) => o.art === 'beitragszuordnung' && o.bezug.mitgliedschaftId === mitgliedschaftId,
  );
  const doppelt = new Set<string>();
  for (const [i, x] of alle.entries())
    for (const y of alle.slice(i + 1))
      if (gleicheZuordnung(y, x.bezug) && zuordnungenUeberschneiden(x, y)) {
        doppelt.add(x.id);
        doppelt.add(y.id);
      }
  return doppelt;
}

export interface NeueBeitragsart {
  readonly code: string;
  readonly bezeichnung: string;
  /** Family fee type (flag). */
  readonly familie: boolean;
  readonly betrag: number;
  readonly ab: Tag;
}

/** A new fee type with its first rate from a day on. The code must be unused. */
export function beitragsartAnlegen(
  b: Bestand,
  neu: Kennungen,
  p: NeueBeitragsart,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  const code = p.code.trim();
  const bezeichnung = p.bezeichnung.trim();
  if (!code) throw new BestandFehler('Der Code fehlt');
  if (!bezeichnung) throw new BestandFehler('Die Bezeichnung fehlt');
  betragPruefen(p.betrag);
  tagPruefen(p.ab, 'Gültig ab');
  const gleicherCode = [...b.objekte.values()].some(
    (o) => o.art === 'beitragsart' && (o.bezug.code ?? '').toLowerCase() === code.toLowerCase(),
  );
  if (gleicherCode) throw new BestandFehler(`Den Code ${code} gibt es schon`);
  const id = `beitragsart:app-${neu()}`;
  let r = objektAnlegen(b, id, 'beitragsart', { code });
  const setzen = (feld: string, wert: Wert) => {
    r = aendern(r, `bei-${neu()}`, id, feld, [eintrag(wert, p.ab, wer)], wer);
  };
  setzen('bezeichnung', bezeichnung);
  setzen('familie', p.familie);
  setzen(SATZ_FELD, p.betrag);
  setzen('gueltig', true);
  return { bestand: r, id };
}

/** A new rate (yearly amount in euro) from a day on; the rate before ends the day before. */
export function satzAendern(
  b: Bestand,
  neu: Kennungen,
  beitragsartId: string,
  betrag: number,
  ab: Tag,
  wer: Wer,
): Bestand {
  const o = objekt(b, beitragsartId, 'beitragsart');
  betragPruefen(betrag);
  tagPruefen(ab, 'Gültig ab');
  let nachher;
  try {
    nachher = neuerWertAb(o.felder[SATZ_FELD] ?? [], betrag, ab, wer);
  } catch (e) {
    if (e instanceof EintragFehler) throw new BestandFehler(e.message);
    throw e;
  }
  return aendern(b, `bei-${neu()}`, beitragsartId, SATZ_FELD, nachher, wer);
}

const deutsch = (t: Tag) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

/** The first day an object is in force (the earliest start of a `gueltig = true` entry); none = always. */
function beginn(o: Objekt): Tag | undefined {
  const tage = (o.felder.gueltig ?? [])
    .filter((e) => e.wert === true && e.gueltigAb !== undefined)
    .map((e) => e.gueltigAb as Tag)
    .sort();
  return (o.felder.gueltig ?? []).some((e) => e.wert === true && e.gueltigAb === undefined)
    ? undefined
    : tage[0];
}

/** The planned last day of an object in force on `tag` (an end already entered), else `undefined`. */
export function geplantesEnde(o: Objekt, tag: Tag): Tag | undefined {
  if (!inKraftAm(o, tag)) return undefined;
  const e = (o.felder.gueltig ?? []).find(
    (x) =>
      x.wert === true &&
      (x.gueltigAb === undefined || x.gueltigAb <= tag) &&
      (x.gueltigBis === undefined || x.gueltigBis >= tag),
  );
  return e?.gueltigBis;
}

/** Ends `gueltig` of an object on a day (last day in force); creates the field for imported objects. */
function beenden(b: Bestand, neu: Kennungen, o: Objekt, bis: Tag, wer: Wer): Bestand {
  tagPruefen(bis, 'Letzter Tag');
  if (!inKraftAm(o, bis)) {
    // browser finding 4: an end before the start said „schon beendet“
    const ab = beginn(o);
    if (ab !== undefined && bis < ab)
      throw new BestandFehler(
        `Der letzte Tag (${deutsch(bis)}) liegt vor dem Beginn am ${deutsch(ab)}`,
      );
    throw new BestandFehler(`Ist am ${deutsch(bis)} schon beendet`);
  }
  let r = b;
  let feld = o.felder.gueltig;
  if (feld === undefined) {
    feld = [eintrag(true, undefined, wer)];
    r = aendern(r, `bei-${neu()}`, o.id, 'gueltig', feld, wer);
  }
  try {
    return aendern(r, `bei-${neu()}`, o.id, 'gueltig', endenAm(feld, bis, wer), wer);
  } catch (e) {
    if (e instanceof EintragFehler) throw new BestandFehler(e.message);
    throw e;
  }
}

/** Ends a fee type: last day in force. Rates and assignments stay in the history. */
export function beitragsartBeenden(
  b: Bestand,
  neu: Kennungen,
  beitragsartId: string,
  bis: Tag,
  wer: Wer,
): Bestand {
  return beenden(b, neu, objekt(b, beitragsartId, 'beitragsart'), bis, wer);
}

export interface NeueZuordnung {
  readonly mitgliedschaftId: string;
  readonly beitragsartId: string;
  /** Set for a dependant's own fee inside a family membership. */
  readonly personId?: string;
  readonly zahlweise: string;
  readonly status: string;
  readonly seit: Tag;
}

/**
 * Payment modes offered for new assignments: yearly (j), half-yearly (h), quarterly (v), monthly (m)
 * (club decision 2026-11-20: half-yearly stays). The other SPG codes are not offered; existing
 * assignments with them stay readable (the fee run in `beitraege/lauf.ts` reports them as not assignable).
 */
export const ZAHLWEISEN_WAEHLBAR = ['j', 'h', 'v', 'm'] as const;

/** Assigns a fee type to a membership from a day on (payment mode, status, since). */
export function beitragszuordnungAnlegen(
  b: Bestand,
  neu: Kennungen,
  p: NeueZuordnung,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  objekt(b, p.mitgliedschaftId, 'mitgliedschaft');
  const art = objekt(b, p.beitragsartId, 'beitragsart');
  if (p.personId !== undefined) objekt(b, p.personId, 'person');
  const zahlweise = p.zahlweise.trim();
  const status = p.status.trim();
  if (!zahlweise) throw new BestandFehler('Die Zahlweise fehlt');
  if (!(ZAHLWEISEN_WAEHLBAR as readonly string[]).includes(zahlweise))
    throw new BestandFehler(
      `Zahlweise nicht mehr wählbar: „${zahlweise}“ (erlaubt: jährlich, halbjährlich, vierteljährlich, monatlich)`,
    );
  if (!status) throw new BestandFehler('Der Status fehlt');
  tagPruefen(p.seit, 'Seit');
  if (!inKraftAm(art, p.seit)) throw new BestandFehler('Die Beitragsart ist an diesem Tag beendet');
  // R7A-1: the new one counts from `seit` on without end, so any same assignment counting on `seit` or
  // later overlaps it — also one that only starts later
  const gleiche = [...b.objekte.values()].filter((o) => gleicheZuordnung(o, p));
  for (const o of gleiche) {
    const ab = zuordnungZaehltAb(o, p.seit);
    if (ab === undefined) continue;
    if (ab <= p.seit) throw new BestandFehler('Diese Beitragsart ist hier schon zugeordnet');
    // R8-2: a later day helps only when every such assignment has a planned end; name the first one
    const frei = ersterFreierTag(gleiche, p.seit);
    throw new BestandFehler(
      `Diese Beitragsart ist hier schon zugeordnet, ab ${deutsch(ab)}: bitte jene Zuordnung zurücknehmen` +
        (frei !== undefined ? ` oder als „Seit“ frühestens den ${deutsch(frei)} wählen` : ''),
    );
  }
  const id = `beitragszuordnung:app-${neu()}`;
  let r = objektAnlegen(b, id, 'beitragszuordnung', {
    mitgliedschaftId: p.mitgliedschaftId,
    beitragsartId: p.beitragsartId,
    ...(p.personId !== undefined ? { personId: p.personId } : {}),
  });
  const setzen = (feld: string, wert: Wert) => {
    r = aendern(r, `bei-${neu()}`, id, feld, [eintrag(wert, p.seit, wer)], wer);
  };
  setzen('zahlweise', zahlweise);
  setzen('status', status);
  setzen('seit', p.seit);
  setzen('gueltig', true);
  return { bestand: r, id };
}

/**
 * Takes back an assignment that has not begun yet (R7A-1: e.g. one entered by mistake for a later day): it
 * never counts. One that already counts is ended instead (`beitragszuordnungBeenden`).
 */
export function beitragszuordnungZuruecknehmen(
  b: Bestand,
  neu: Kennungen,
  zuordnungId: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  tagPruefen(tag, 'Tag');
  const o = objekt(b, zuordnungId, 'beitragszuordnung');
  const ab = zuordnungZaehltAb(o, tag);
  if (ab === undefined) throw new BestandFehler('Die Zuordnung gilt ab heute nicht mehr');
  if (ab <= tag)
    throw new BestandFehler('Die Zuordnung gilt schon: bitte mit einem letzten Tag beenden');
  return aendern(b, `bei-${neu()}`, o.id, 'gueltig', [eintrag(false, undefined, wer)], wer);
}

/** Ends an assignment: last day in force. */
export function beitragszuordnungBeenden(
  b: Bestand,
  neu: Kennungen,
  zuordnungId: string,
  bis: Tag,
  wer: Wer,
): Bestand {
  return beenden(b, neu, objekt(b, zuordnungId, 'beitragszuordnung'), bis, wer);
}
