// Editing a field's list of entries with validity: pure helpers that build the new
// list; `aendern` (bestand.ts) records it with the whole list before and after. Entries are never
// removed — a correction is a new list, a value that stops applying gets a `gueltigBis`.
import { EintragFehler, eintraegePruefen, istTag } from './eintraege';
import type { Eintrag, Feld, Quelle, Tag, Wert, Zeitpunkt } from './typen';

export interface Urheber {
  readonly am: Zeitpunkt;
  readonly von?: string;
  readonly geraet?: string;
  readonly quelle?: Quelle;
}

/** The day before a day (`JJJJ-MM-TT`). */
export function tagDavor(tag: Tag): Tag {
  if (!istTag(tag)) throw new EintragFehler(`Kein Tag: ${tag}`);
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const stempel = (u: Urheber) => ({
  erfasstAm: u.am,
  quelle: u.quelle ?? ('app' as Quelle),
  ...(u.von !== undefined ? { erfasstVon: u.von } : {}),
  ...(u.geraet !== undefined ? { geraet: u.geraet } : {}),
});

/**
 * A new value from a day on: entries still open at that day end the day before (an entry that starts
 * after that day is left alone; one starting exactly on that day is corrected in place); the new entry
 * is added otherwise.
 */
export function neuerWertAb(feld: Feld, wert: Wert, ab: Tag, von: Urheber): Feld {
  // a second change on the same day corrects the entry that began that day in place
  // (value and stamp are replaced, its start and end stay) instead of piling up
  const gleicherTag = feld.findIndex((e) => e.gueltigAb === ab);
  if (gleicherTag >= 0) {
    const alt = feld[gleicherTag] as Eintrag;
    const { erfasstVon: _v, geraet: _g, ...rest } = alt;
    void _v;
    void _g;
    const korrigiert: Eintrag = { ...rest, wert, ...stempel(von) };
    const nachher = feld.map((e, i) => (i === gleicherTag ? korrigiert : e));
    eintraegePruefen(nachher);
    return nachher;
  }
  const davor = tagDavor(ab);
  const bisher = feld.map((e) => {
    const beginntSpaeter = e.gueltigAb !== undefined && e.gueltigAb >= ab;
    const offenBei = e.gueltigBis === undefined || e.gueltigBis >= ab;
    return !beginntSpaeter && offenBei ? { ...e, gueltigBis: davor } : e;
  });
  // a later entry already scheduled keeps winning from its own start: end the new one just before it
  const naechster = feld
    .map((e) => e.gueltigAb)
    .filter((a): a is Tag => a !== undefined && a > ab)
    .sort()[0];
  const nachher = [
    ...bisher,
    {
      wert,
      gueltigAb: ab,
      ...(naechster !== undefined ? { gueltigBis: tagDavor(naechster) } : {}),
      ...stempel(von),
    },
  ];
  eintraegePruefen(nachher);
  return nachher;
}

export interface EintragAenderung {
  readonly wert?: Wert;
  /** `null` removes the bound (open). */
  readonly gueltigAb?: Tag | null;
  readonly gueltigBis?: Tag | null;
}

/** Corrects one entry (value or validity); who and when are those of the correction. */
export function eintragErsetzen(
  feld: Feld,
  index: number,
  aenderung: EintragAenderung,
  von: Urheber,
): Feld {
  const alt = feld[index];
  if (!alt) throw new EintragFehler(`Eintrag ${index} gibt es nicht`);
  const { gueltigAb: _ab, gueltigBis: _bis, ...rest } = alt;
  void _ab;
  void _bis;
  const ab = aenderung.gueltigAb === undefined ? alt.gueltigAb : (aenderung.gueltigAb ?? undefined);
  const bis =
    aenderung.gueltigBis === undefined ? alt.gueltigBis : (aenderung.gueltigBis ?? undefined);
  const neu: Eintrag = {
    ...rest,
    wert: aenderung.wert === undefined ? alt.wert : aenderung.wert,
    ...(ab !== undefined ? { gueltigAb: ab } : {}),
    ...(bis !== undefined ? { gueltigBis: bis } : {}),
    ...stempel(von),
  };
  const nachher = feld.map((e, i) => (i === index ? neu : e));
  eintraegePruefen(nachher);
  return nachher;
}

/** Entries of a list that overlap in validity (a hint for the editor, not an error). */
export function ueberschneidungen(feld: Feld): [number, number][] {
  const paare: [number, number][] = [];
  for (let i = 0; i < feld.length; i++) {
    for (let j = i + 1; j < feld.length; j++) {
      const a = feld[i] as Eintrag;
      const b = feld[j] as Eintrag;
      const beginnA = a.gueltigAb ?? '';
      const beginnB = b.gueltigAb ?? '';
      const endeA = a.gueltigBis ?? '9999-12-31';
      const endeB = b.gueltigBis ?? '9999-12-31';
      if (beginnA <= endeB && beginnB <= endeA) paare.push([i, j]);
    }
  }
  return paare;
}

/**
 * Splits a field at a day, for a value that moves to another object from `ab` on: `bis` keeps what applies
 * up to the day before (entries open past it end that day, entries starting on or after `ab` are left out),
 * `ab` what applies from that day (entries ended before it are left out, an earlier start becomes `ab`).
 * `aendern` logs the list before and after, so a left-out entry stays in the history.
 */
export function teilenAm(
  feld: Feld,
  ab: Tag,
  von: Urheber,
): { readonly bis: Feld; readonly ab: Feld; readonly bisGeaendert: boolean } {
  const davor = tagDavor(ab);
  let bisGeaendert = false;
  const bis: Eintrag[] = [];
  const danach: Eintrag[] = [];
  for (const e of feld) {
    if (e.gueltigAb !== undefined && e.gueltigAb >= ab) bisGeaendert = true;
    else if (e.gueltigBis === undefined || e.gueltigBis > davor) {
      bisGeaendert = true;
      bis.push({ ...e, gueltigBis: davor, ...stempel(von) });
    } else bis.push(e);
    if (e.gueltigBis !== undefined && e.gueltigBis < ab) continue;
    danach.push(
      e.gueltigAb === undefined || e.gueltigAb < ab ? { ...e, gueltigAb: ab, ...stempel(von) } : e,
    );
  }
  eintraegePruefen(bis);
  eintraegePruefen(danach);
  return { bis, ab: danach, bisGeaendert };
}

/**
 * Ends every entry that is still open after `bis` on that day. An entry that would only start after `bis`
 * never applies and is left out (the protocol keeps it, as with `teilenAm`). If nothing is left, one entry
 * without a value stays, ending that day: an empty field would read as „always“.
 */
export function endenAm(feld: Feld, bis: Tag, von: Urheber): Feld {
  if (!istTag(bis)) throw new EintragFehler(`Kein Tag: ${bis}`);
  let geaendert = false;
  const nachher: Eintrag[] = [];
  for (const e of feld) {
    if (e.gueltigBis !== undefined && e.gueltigBis <= bis) nachher.push(e);
    else {
      geaendert = true;
      if (e.gueltigAb === undefined || e.gueltigAb <= bis)
        nachher.push({ ...e, gueltigBis: bis, ...stempel(von) });
    }
  }
  if (!geaendert) throw new EintragFehler('Nichts zu beenden');
  if (nachher.length === 0) nachher.push({ wert: null, gueltigBis: bis, ...stempel(von) });
  eintraegePruefen(nachher);
  return nachher;
}
