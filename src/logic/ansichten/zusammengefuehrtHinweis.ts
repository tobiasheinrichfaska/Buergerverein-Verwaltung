// The note „Änderung an zusammengeführter Person – auf die Kopie übertragen?“ (merge case Z-16): a change that was written to the dropped person (or to an object that belongs to it) AFTER the
// merge — typically from a device that did not know of the merge yet — stays where it was written; the copy
// under the kept person does not have it. This view is derived from the stock (nothing is stored, no
// transaction): it lists every such field whose value still differs from the copy's. Pure.
import { FELD_KEINE_DUBLETTE, FELD_ZUSAMMENGEFUEHRT } from './dubletten';
import { feldBezeichnung } from './mitgliedDetail';
import { gleich, wertAm } from '../modell/eintraege';
import { kanonisch } from '../modell/kanonisch';
import type { Aenderung, Bestand, Objekt, Tag } from '../modell/typen';

export interface ZusammenfuehrungsHinweis {
  /** The change that came after the merge (last one per object and field). */
  readonly aenderungId: string;
  /** The dropped person or its object that was changed. */
  readonly quelleId: string;
  /** Where the value would go: the kept person or the copy of the object under it. */
  readonly zielId: string;
  readonly feld: string;
  readonly text: string;
}

const TECHNISCH = new Set([FELD_ZUSAMMENGEFUEHRT, FELD_KEINE_DUBLETTE, 'geloescht']);

const text = (o: Objekt | undefined, feld: string, tag: Tag) => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w);
};

const personName = (o: Objekt | undefined, tag: Tag) =>
  [text(o, 'vorname', tag), text(o, 'nachname', tag)].filter(Boolean).join(' ') || '(ohne Namen)';

/** The notes on `tag`, in the order of the log. */
export function zusammengefuehrtHinweise(b: Bestand, tag: Tag): ZusammenfuehrungsHinweis[] {
  const r: ZusammenfuehrungsHinweis[] = [];
  for (const p of b.objekte.values()) {
    if (p.art !== 'person') continue;
    const ziel = text(p, FELD_ZUSAMMENGEFUEHRT, '9999-12-31');
    const behalten = ziel === '' ? undefined : b.objekte.get(ziel);
    if (!behalten) continue;
    // the place in the log where the merge marked this person
    let merge = -1;
    b.protokoll.forEach((a, i) => {
      if (a.objektId === p.id && a.feld === FELD_ZUSAMMENGEFUEHRT && a.status === 'angewendet')
        merge = i;
    });
    if (merge < 0) continue;
    const zugehoerig = (a: Aenderung): Objekt | undefined => {
      const o = b.objekte.get(a.objektId);
      return o && (o.id === p.id || o.bezug.personId === p.id) ? o : undefined;
    };
    // the last change per object and field after the merge
    const letzte = new Map<string, Aenderung>();
    for (const a of b.protokoll.slice(merge + 1)) {
      if (a.status !== 'angewendet' || TECHNISCH.has(a.feld) || !zugehoerig(a)) continue;
      letzte.set(`${a.objektId}\u0000${a.feld}`, a);
    }
    for (const a of letzte.values()) {
      const quelle = zugehoerig(a);
      if (!quelle) continue;
      const kopie =
        quelle.id === p.id
          ? behalten
          : [...b.objekte.values()].find(
              (o) => o.bezug.kopiertVon === quelle.id && o.bezug.personId === behalten.id,
            );
      if (!kopie) continue;
      const bereitsGleich =
        quelle.id === p.id
          ? kanonisch(wertAm(quelle.felder[a.feld], tag)) ===
            kanonisch(wertAm(kopie.felder[a.feld], tag))
          : gleich(quelle.felder[a.feld] ?? [], kopie.felder[a.feld] ?? []);
      if (bereitsGleich) continue;
      r.push({
        aenderungId: a.id,
        quelleId: quelle.id,
        zielId: kopie.id,
        feld: a.feld,
        text: `Änderung an zusammengeführter Person (${personName(p, tag)} → ${personName(behalten, tag)}): „${feldBezeichnung(a.feld)}“ wurde nach der Zusammenführung geändert – auf die Kopie übertragen?`,
      });
    }
  }
  return r;
}
