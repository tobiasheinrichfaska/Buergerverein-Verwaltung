// The main address of a person on a day, shared by the member list and the evaluations (MIT-5): only an
// address with at least one value valid on that day counts, so an ended one never wins.
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';

const giltAm = (o: Objekt, tag: Tag) =>
  Object.values(o.felder).some((f) => {
    const w = wertAm(f, tag);
    return w !== null && String(w).trim() !== '';
  });

/** Latest start of a value valid on the day (a newer address wins over an older one still open). */
const beginn = (o: Objekt, tag: Tag) =>
  Object.values(o.felder)
    .flatMap((f) => f.filter((e) => (e.gueltigAb ?? '') <= tag).map((e) => e.gueltigAb ?? ''))
    .sort()
    .at(-1) ?? '';

/**
 * Main address by person on the day. The SPG address (`anschrift:haupt:<SPG number>`) wins while it is
 * valid; otherwise the valid one that began last.
 */
export function hauptanschriftenAm(b: Bestand, tag: Tag): Map<string, Objekt> {
  const ergebnis = new Map<string, Objekt>();
  for (const o of b.objekte.values()) {
    const pid = o.bezug.personId;
    if (o.art !== 'anschrift' || o.bezug.art !== 'haupt' || !pid || !giltAm(o, tag)) continue;
    const bisher = ergebnis.get(pid);
    const spg = b.objekte.get(pid)?.bezug.spgMitgliedId;
    const istSpg = (x: Objekt) => spg !== undefined && x.id === `anschrift:haupt:${spg}`;
    if (!bisher || (!istSpg(bisher) && (istSpg(o) || beginn(o, tag) > beginn(bisher, tag))))
      ergebnis.set(pid, o);
  }
  return ergebnis;
}

/** The main address of one person on the day, if any is valid then. */
export function hauptanschriftAm(b: Bestand, personId: string, tag: Tag): Objekt | undefined {
  return hauptanschriftenAm(b, tag).get(personId);
}
