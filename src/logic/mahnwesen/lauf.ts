// A dunning run: one `mahnung` object per candidate, all or nothing, with a common `laufId`. Fixed
// reference (`bezug`): `mitgliedschaftId`, `laufId`. Fields: `stufe`, `datum`, `betragCent`, `gebuehrCent`
// (only recorded, never booked), `frist`, `aeltesteFaelligkeit`, and `gebucht` (true; undoing a run ends it
// the day before — nothing is deleted).
import { endenAm, tagDavor } from '../modell/bearbeiten';
import { aendern, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag } from '../modell/eintraege';
import type { Bestand, Eintrag, Tag, Wert } from '../modell/typen';
import { mahnkandidaten, mahnungen, type Mahnkandidat } from './kandidaten';
import { MahnFehler } from './konfiguration';

const eintrag = (wert: Wert, wer: Wer): Eintrag => ({
  wert,
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

export interface Mahnlauf {
  readonly bestand: Bestand;
  readonly laufId: string;
  readonly mahnungIds: readonly string[];
}

/**
 * Books a run for the chosen candidates. Every candidate must be bookable (`art` `mahnen`) and still be
 * one on `tag` in the stock (so a stale list cannot dun twice); otherwise `MahnFehler` and nothing changes.
 */
export function mahnlaufBuchen(
  b: Bestand,
  neu: () => string,
  kandidaten: readonly Mahnkandidat[],
  tag: Tag,
  wer: Wer,
): Mahnlauf {
  if (!istTag(tag)) throw new MahnFehler('Der Stichtag ist kein echter Tag.');
  if (kandidaten.length === 0) throw new MahnFehler('Es ist nichts zum Mahnen ausgewählt.');
  const aktuell = new Map(
    mahnkandidaten(b, tag)
      .filter((k) => k.art === 'mahnen')
      .map((k) => [k.mitgliedschaftId, k]),
  );
  const gesehen = new Set<string>();
  for (const k of kandidaten) {
    if (gesehen.has(k.mitgliedschaftId))
      throw new MahnFehler(`Mitgliedschaft ${k.mitgliedsnummer} ist doppelt ausgewählt.`);
    gesehen.add(k.mitgliedschaftId);
    if (k.art !== 'mahnen')
      throw new MahnFehler(
        `Mitgliedschaft ${k.mitgliedsnummer}: ${k.hinweis ?? 'nicht zu mahnen'}`,
      );
    const a = aktuell.get(k.mitgliedschaftId);
    if (!a || a.stufe !== k.stufe || a.saldoCent !== k.saldoCent)
      throw new MahnFehler(
        `Mitgliedschaft ${k.mitgliedsnummer}: die Liste ist veraltet (inzwischen gemahnt oder bezahlt). Bitte neu berechnen.`,
      );
  }
  const laufId = `lauf:${neu()}`;
  let r = b;
  const ids: string[] = [];
  for (const k of kandidaten) {
    const id = `mahnung:${neu()}`;
    r = objektAnlegen(r, id, 'mahnung', { mitgliedschaftId: k.mitgliedschaftId, laufId });
    const felder: [string, Wert][] = [
      ['stufe', k.stufe],
      ['datum', tag],
      ['betragCent', k.saldoCent],
      ['gebuehrCent', k.gebuehrCent],
      ['frist', k.frist],
      ['aeltesteFaelligkeit', k.aeltesteFaelligkeit],
      ['gebucht', true],
    ];
    for (const [feld, wert] of felder)
      r = aendern(r, `mahn-${neu()}`, id, feld, [eintrag(wert, wer)], wer);
    ids.push(id);
  }
  return { bestand: r, laufId, mahnungIds: ids };
}

/** Undoes a whole run: every dunning of it still active ends the day before `tag`. Throws when none is. */
export function mahnlaufRueckgaengig(
  b: Bestand,
  neu: () => string,
  laufId: string,
  tag: Tag,
  wer: Wer,
): Bestand {
  const aktive = mahnungen(b).filter((m) => m.laufId === laufId && m.aktiv);
  if (aktive.length === 0) throw new MahnFehler('In diesem Lauf ist nichts mehr zurückzunehmen.');
  let r = b;
  for (const m of aktive) {
    const alt = r.objekte.get(m.id)?.felder.gebucht ?? [];
    r = aendern(r, `mahn-${neu()}`, m.id, 'gebucht', endenAm(alt, tagDavor(tag), wer), wer);
  }
  return r;
}

export interface LaufUebersicht {
  readonly laufId: string;
  readonly datum: Tag;
  readonly anzahl: number;
  readonly aktiv: number;
  /** Sum of the open amounts of the active dunnings (cent). */
  readonly summeCent: number;
}

/** The runs on record, newest first. */
export function mahnlaeufe(b: Bestand): LaufUebersicht[] {
  const nach = new Map<string, LaufUebersicht>();
  for (const m of mahnungen(b)) {
    const alt = nach.get(m.laufId);
    nach.set(m.laufId, {
      laufId: m.laufId,
      datum: alt?.datum ?? m.datum,
      anzahl: (alt?.anzahl ?? 0) + 1,
      aktiv: (alt?.aktiv ?? 0) + (m.aktiv ? 1 : 0),
      summeCent: (alt?.summeCent ?? 0) + (m.aktiv ? m.betragCent : 0),
    });
  }
  return [...nach.values()].sort(
    (x, y) => y.datum.localeCompare(x.datum) || y.laufId.localeCompare(x.laufId),
  );
}
