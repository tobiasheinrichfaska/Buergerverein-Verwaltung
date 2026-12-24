// Notes a collection of one mandate in the stock, the way the app knows about earlier direct debits.
import type { EinzugErgebnis } from '../../../src/logic/lastschrift/einzug';
import { einzugVermerken } from '../../../src/logic/lastschrift/verlauf';
import type { Bestand, Tag } from '../../../src/logic/modell/typen';

/**
 * The stock with a run noted for the mandate on `ausfuehrung`. The note is one cent (taken from an item of
 * `lauf`), so the rest of an open balance is still collected afterwards.
 */
export function mitEinzug(
  b: Bestand,
  lauf: EinzugErgebnis,
  mandatId: string,
  ausfuehrung: Tag,
): Bestand {
  const zeile = lauf.zeilen.find((z) => z.mandatId === mandatId) ?? lauf.zeilen[0];
  const mitgliedschaftId = b.objekte.get(mandatId)?.bezug.mitgliedschaftId;
  if (!zeile || mitgliedschaftId === undefined) throw new Error('kein Posten zu vermerken');
  let n = 0;
  return einzugVermerken(
    b,
    () => `vermerk-${++n}`,
    {
      ...lauf,
      zeilen: [
        {
          ...zeile,
          mandatId,
          mitgliedschaftId,
          posten: { ...zeile.posten, betragCent: 1 },
        },
      ],
    },
    { ausfuehrungsdatum: ausfuehrung, dateiname: 'einzug.xml' },
    { am: '2026-11-19T10:00:00', von: 'tester' },
  ).bestand;
}
