// Storing evaluation definitions in the stock: object `auswertung:<id>`, field `definition` (JSON text with
// validity), written through `aendern` like every other change. Nothing is ever deleted: removing an
// evaluation stores an empty value from a day on.
import { neuerWertAb } from '../modell/bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Tag } from '../modell/typen';
import {
  AuswertungFehler,
  definitionAusText,
  definitionPruefen,
  type Definition,
} from './definition';

export const FELD = 'definition';
const PRAEFIX = 'auswertung:';

/** Ids `auswertung:<kennung>` where the kennung is letters, digits, `-` and `_` (`geburtstage` is the birthday rules). */
export const auswertungsId = (kennung: string): string => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(kennung)) throw new AuswertungFehler('Ungültige Kennung');
  return `${PRAEFIX}${kennung}`;
};

export interface GespeicherteAuswertung {
  readonly id: string;
  readonly definition?: Definition;
  /** The stored text cannot be used. */
  readonly fehler?: string;
}

/** Stored definitions valid on a day, by id (an unusable one is listed with its problem). */
export function auswertungenAuflisten(b: Bestand, tag: Tag): GespeicherteAuswertung[] {
  const aus: GespeicherteAuswertung[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'auswertung' || !o.id.startsWith(PRAEFIX) || !o.felder[FELD]) continue;
    const w = wertAm(o.felder[FELD], tag);
    if (w === null) continue;
    try {
      aus.push({ id: o.id, definition: definitionAusText(String(w)) });
    } catch (e) {
      aus.push({ id: o.id, fehler: e instanceof Error ? e.message : String(e) });
    }
  }
  return aus.sort((a, c) =>
    (a.definition?.name ?? a.id).localeCompare(c.definition?.name ?? c.id, 'de'),
  );
}

/** Saves a definition from a day on (a new object or a new entry; the open one ends the day before). */
export function auswertungSpeichern(
  b: Bestand,
  aenderungsId: string,
  id: string,
  definition: Definition,
  ab: Tag,
  wer: Wer,
): Bestand {
  if (!id.startsWith(PRAEFIX)) throw new BestandFehler('Keine Auswertung');
  auswertungsId(id.slice(PRAEFIX.length));
  const geprueft = definitionPruefen(definition);
  const bestehend = b.objekte.get(id);
  if (bestehend && (bestehend.art !== 'auswertung' || !bestehend.felder[FELD]))
    throw new BestandFehler(`${id} ist keine gespeicherte Auswertung`);
  const mitObjekt = bestehend ? b : objektAnlegen(b, id, 'auswertung');
  const alt = mitObjekt.objekte.get(id)?.felder[FELD] ?? [];
  return aendern(
    mitObjekt,
    aenderungsId,
    id,
    FELD,
    neuerWertAb(alt, JSON.stringify(geprueft), ab, wer),
    wer,
  );
}

/** Removes an evaluation from a day on (the history keeps it). */
export function auswertungEntfernen(
  b: Bestand,
  aenderungsId: string,
  id: string,
  ab: Tag,
  wer: Wer,
): Bestand {
  const o = b.objekte.get(id);
  if (!o || o.art !== 'auswertung' || !o.felder[FELD])
    throw new BestandFehler(`${id} ist keine gespeicherte Auswertung`);
  return aendern(b, aenderungsId, id, FELD, neuerWertAb(o.felder[FELD], null, ab, wer), wer);
}
