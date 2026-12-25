// The member list (page „Mitglieder“): one row per person taking part in a membership, as it stands
// on a day. Pure logic over the stock.
import { standAm } from '../modell/bestand';
import { FELD_ZUSAMMENGEFUEHRT } from '../modell/zusammenfuehren';
import { hauptanschriftenAm } from './hauptanschrift';
import { nimmtTeil } from './mitgliedDetail';
import type { Bestand, Tag, Wert } from '../modell/typen';

export interface Mitgliedszeile {
  readonly personId: string;
  readonly mitgliedschaftId: string;
  readonly nummer: string;
  readonly nachname: string;
  readonly vorname: string;
  readonly ort: string;
  /** einzel | familie */
  readonly art: string;
  /** haupt | partner | … */
  readonly rolle: string;
  readonly eintritt: string;
  readonly austritt: string;
  /** Day the membership (or person) was deleted in SPG, `unbekannt`, or '' (not deleted). */
  readonly geloescht: string;
  /** Member on that day: entered (or unknown), not left and not deleted. */
  readonly aktiv: boolean;
}

const t = (w: Wert | undefined) => (w === null || w === undefined ? '' : String(w));

export function mitgliederliste(b: Bestand, tag: Tag): Mitgliedszeile[] {
  const stand = standAm(b, tag);
  const zeilen: Mitgliedszeile[] = [];
  // main address valid on the day (the same rule as the evaluations, MIT-5)
  const hauptAnschrift = hauptanschriftenAm(b, tag);
  for (const [tid, o] of stand) {
    if (o.art !== 'teilnahme') continue;
    const personId = o.bezug.personId ?? '';
    const mitgliedschaftId = o.bezug.mitgliedschaftId ?? '';
    const p = stand.get(personId)?.werte ?? {};
    // a person merged into another one is shown there only (its participations were copied)
    if (t(p[FELD_ZUSAMMENGEFUEHRT]) !== '') continue;
    const m = stand.get(mitgliedschaftId)?.werte ?? {};
    const spgId = b.objekte.get(personId)?.bezug.spgMitgliedId ?? '';
    const anschrift = stand.get(hauptAnschrift.get(personId)?.id ?? '')?.werte ?? {};
    const eintritt = t(m.eintritt);
    const austritt = t(m.austritt);
    const geloescht = t(m.geloescht) || t(p.geloescht);
    zeilen.push({
      personId,
      mitgliedschaftId,
      // owner decision 5 (MIT-10): the membership number first, the SPG number when there is none
      nummer: t(m.mitgliedsnummer) || spgId,
      nachname: t(p.nachname),
      vorname: t(p.vorname),
      ort: t(anschrift.ort),
      art: t(m.art),
      rolle: t(o.werte.rolle),
      eintritt,
      austritt,
      geloescht,
      aktiv:
        geloescht === '' &&
        nimmtTeil(
          b.objekte.get(tid) ?? { id: tid, art: 'teilnahme', bezug: {}, felder: {} },
          tag,
        ) &&
        (eintritt === '' || eintritt <= tag) &&
        (austritt === '' || austritt >= tag),
    });
  }
  return zeilen.sort(
    (a, b) =>
      a.nachname.localeCompare(b.nachname, 'de') ||
      a.vorname.localeCompare(b.vorname, 'de') ||
      a.nummer.localeCompare(b.nummer),
  );
}

/** Rows matching a search in number, names and place (case and umlauts ignored). */
export function suchen(zeilen: readonly Mitgliedszeile[], suche: string): Mitgliedszeile[] {
  // two spellings of umlauts: stripped (Müller → muller) and spelled out (Müller → mueller); a search
  // word matches when either form of it is in either form of the text („Mueller“ finds „Müller“)
  const ohneZeichen = (s: string) =>
    s.toLocaleLowerCase('de').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');
  const ausgeschrieben = (s: string) =>
    ohneZeichen(
      s.toLocaleLowerCase('de').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'),
    );
  const teile = suche.split(/[\s,;]+/).filter(Boolean);
  if (teile.length === 0) return [...zeilen];
  return zeilen.filter((z) => {
    const roh = `${z.nummer} ${z.nachname} ${z.vorname} ${z.ort}`;
    const texte = [ohneZeichen(roh), ausgeschrieben(roh)];
    return teile.every((x) =>
      [ohneZeichen(x), ausgeschrieben(x)].some((f) => texte.some((t) => t.includes(f))),
    );
  });
}

/**
 * The hits of the family search: for taking somebody in, each other person once; as the target of
 * re-hanging, each other running membership once, with its head named where the head is among the hits.
 */
export function familienTreffer(
  zeilen: readonly Mitgliedszeile[],
  art: 'aufnehmen' | 'umhaengen',
  eigen: { readonly personId: string; readonly mitgliedschaftId: string },
): Mitgliedszeile[] {
  if (art === 'aufnehmen')
    return [...new Map(zeilen.map((z) => [z.personId, z])).values()].filter(
      (z) => z.personId !== eigen.personId,
    );
  const je = new Map<string, Mitgliedszeile>();
  for (const z of zeilen) {
    if (!z.aktiv || z.mitgliedschaftId === eigen.mitgliedschaftId) continue;
    if (!je.has(z.mitgliedschaftId) || z.rolle === 'haupt') je.set(z.mitgliedschaftId, z);
  }
  return [...je.values()];
}
