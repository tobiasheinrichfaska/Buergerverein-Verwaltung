import type { Tag } from '../../logic/modell/typen';
import { anwendStandVon, ausstehendVon, sichtBerechnen } from '../../logic/speicher/anwendstand';
import type { Vereinsstand } from '../../logic/speicher/vereinsstand';

/** The record for the pages: the confirmed stock with the pending own transactions applied on top. */
export function anzeigeStand(record: Vereinsstand, tag: Tag): Vereinsstand {
  const pend = ausstehendVon(record);
  if (pend.length === 0) return record;
  const sicht = sichtBerechnen(anwendStandVon(record), pend, tag);
  return { ...record, abbildung: { ...record.abbildung, bestand: sicht.bestand } };
}
