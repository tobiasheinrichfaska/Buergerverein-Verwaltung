// Memberships without a payment method (page „Ohne Zahlart“, club decision 2026-11-20 no. 6): the active
// memberships on a day whose field `zahlart` has no value, so that a user can enter it by hand. Until it is
// entered such a membership blocks the direct debit file (`einzug.ts`, reason `ZAHLART_FEHLT`).
// Pure logic over the stock; the page writes through `zahlartNachtragen` (which uses `aendern`).
import { eintrittAm } from '../modell/mitglied';
import { aendern } from '../modell/bestand';
import { neuerWertAb, type Urheber } from '../modell/bearbeiten';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { normalisieren } from './dubletten';
import { nimmtTeil } from './mitgliedDetail';

/** The codes of SPG's `tbl_Zahlarten` (SPG); only `s` is collected by direct debit. */
export const ZAHLARTEN: readonly { readonly kennung: string; readonly bezeichnung: string }[] = [
  { kennung: 's', bezeichnung: 'SEPA-Lastschrift' },
  { kennung: 'b', bezeichnung: 'Barzahler' },
  { kennung: 'r', bezeichnung: 'Rechnung' },
  { kennung: 'l', bezeichnung: 'Lastschrifteinzug (alt, vor SEPA)' },
];

export interface OhneZahlartZeile {
  readonly mitgliedschaftId: string;
  readonly mitgliedsnummer: string;
  /** Name of the head (role `haupt`), else of the payer; `Vorname Nachname`. */
  readonly name: string;
  /** Person to open, if known. */
  readonly personId?: string;
  /** The membership has at least one SEPA mandate. */
  readonly hatMandat: boolean;
}

const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null || w === undefined ? '' : String(w).trim();
};

const personName = (p: Objekt | undefined, tag: Tag): string =>
  [text(p, 'vorname', tag), text(p, 'nachname', tag)].filter(Boolean).join(' ');

/** Active memberships on the day without a Zahlart, sorted by member number (numeric). */
export function ohneZahlartListe(b: Bestand, tag: Tag): OhneZahlartZeile[] {
  const alle = [...b.objekte.values()];
  const mitMandat = new Set(
    alle.filter((o) => o.art === 'mandat').map((o) => o.bezug.mitgliedschaftId ?? ''),
  );
  const zeilen: OhneZahlartZeile[] = [];
  for (const m of alle) {
    if (m.art !== 'mitgliedschaft') continue;
    const eintritt = eintrittAm(m, tag);
    const austritt = text(m, 'austritt', tag);
    if (
      text(m, 'geloescht', tag) !== '' ||
      (eintritt !== '' && eintritt > tag) ||
      (austritt !== '' && austritt < tag)
    )
      continue;
    if (text(m, 'zahlart', tag) !== '') continue;
    const haupt = alle.find(
      (t) =>
        t.art === 'teilnahme' &&
        t.bezug.mitgliedschaftId === m.id &&
        text(t, 'rolle', tag) === 'haupt' &&
        nimmtTeil(t, tag),
    );
    const person =
      b.objekte.get(haupt?.bezug.personId ?? '') ?? b.objekte.get(text(m, 'zahlerPersonId', tag));
    zeilen.push({
      mitgliedschaftId: m.id,
      mitgliedsnummer: text(m, 'mitgliedsnummer', tag),
      name: personName(person, tag),
      ...(person ? { personId: person.id } : {}),
      hatMandat: mitMandat.has(m.id),
    });
  }
  return zeilen.sort((x, y) =>
    x.mitgliedsnummer.localeCompare(y.mitgliedsnummer, 'de', { numeric: true }),
  );
}

/** Rows matching a search in number and name (case and umlauts ignored). */
export function ohneZahlartSuchen(
  zeilen: readonly OhneZahlartZeile[],
  suche: string,
): OhneZahlartZeile[] {
  const q = normalisieren(suche);
  if (q === '') return [...zeilen];
  return zeilen.filter((z) => normalisieren(`${z.mitgliedsnummer} ${z.name}`).includes(q));
}

/**
 * Enters the Zahlart of a membership from a day on (`neuerWertAb`, recorded with the whole field before and
 * after by `aendern`). Throws for an unknown code or an object that is no membership.
 */
export function zahlartNachtragen(
  b: Bestand,
  mitgliedschaftId: string,
  kennung: string,
  ab: Tag,
  wer: Urheber & { readonly id: string },
): Bestand {
  if (!ZAHLARTEN.some((z) => z.kennung === kennung)) {
    throw new Error(`Unbekannte Zahlart „${kennung}“.`);
  }
  const m = b.objekte.get(mitgliedschaftId);
  if (m?.art !== 'mitgliedschaft') throw new Error('Das ist keine Mitgliedschaft.');
  const { id, ...urheber } = wer;
  const nachher = neuerWertAb(m.felder.zahlart ?? [], kennung, ab, urheber);
  return aendern(b, id, mitgliedschaftId, 'zahlart', nachher, {
    am: wer.am,
    ...(wer.von !== undefined ? { von: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  });
}
