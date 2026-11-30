// A returned direct debit (owner decisions 2026-11-28 „Einzug“, 8 and 9): the bank statement row carries the
// end-to-end id of the collection, and only that id finds what it returns — the noted item with this id
// and/or the payment booked with it. Without a sure match nothing is booked (the page says so). Booking it
// (`ruecklastschriftBuchen`, one action, all or nothing):
// - reverses the payment booked with this id (a counter booking, as `zahlungStornieren`), if there is one;
// - books the bank fee as a charge (`gebuehr`) on the fee account, when the amount is above 0 — taken from
//   the statement when the bank gives it, else typed by the user; never guessed;
// - ends the noted item (`zurueck_<n>` on the note = the day of the return): the money will not come, the
//   amount is no longer held back;
// - marks the mandate (`ruecklastschriftAm` = the day): the next run does not collect again, the member is
//   dunned instead (`einziehbarAm`); the page „Mandate“ lifts the mark or ends the mandate.
// Every booking it writes carries `ruecklastschriftVon` = the id, so the same return is booked once.
import { ZAHLUNG } from '../ansichten/mitgliedDetail';
import { istStorniert, zahlerVon, zahlungStornieren } from '../beitraege/zahlungen';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import type { Kennungen } from '../modell/familie';
import type { Bestand, Eintrag, Objekt, Tag, Wert } from '../modell/typen';
import { einzugsverlauf, zurueckFeld } from './verlauf';

const SPAET = '9999-12-31';

export interface RuecklastschriftTreffer {
  readonly endeZuEndeId: string;
  readonly mitgliedschaftId: string;
  /** The payment booked with this id that still stands: it is reversed. */
  readonly zahlungId?: string;
  readonly zahlungCent?: number;
  /** The noted item the return ends (note id, position in its list). */
  readonly einzugId?: string;
  readonly postenNr?: number;
  readonly betragCent?: number;
  /** The mandate that gets the mark. */
  readonly mandatId?: string;
}

export type RuecklastschriftSuche =
  | { readonly ok: true; readonly treffer: RuecklastschriftTreffer }
  | { readonly ok: false; readonly grund: string };

const text = (o: Objekt, feld: string): string => {
  const w = wertAm(o.felder[feld], SPAET);
  return w === null ? '' : String(w);
};

/** Has a return with this id been booked already (a booking of it, or its note item ended)? */
export function ruecklastschriftGebucht(b: Bestand, e2e: string): boolean {
  for (const o of b.objekte.values())
    if (o.art === 'kontobuchung' && text(o, 'ruecklastschriftVon') === e2e) return true;
  return einzugsverlauf(b).some((e) =>
    e.posten.some((p) => p.endeZuEndeId === e2e && e.ruecklastschriften.has(p.mitgliedschaftId)),
  );
}

/** What a return with this end-to-end id would book, or why nothing can be matched surely. */
export function ruecklastschriftFinden(b: Bestand, endeZuEndeId: string): RuecklastschriftSuche {
  const e2e = endeZuEndeId.trim();
  const nein = (grund: string): RuecklastschriftSuche => ({ ok: false, grund });
  if (e2e === '')
    return nein('Die Zeile trägt keine End-to-End-Referenz: bitte von Hand prüfen und buchen.');
  if (ruecklastschriftGebucht(b, e2e)) return nein('Diese Rücklastschrift ist schon gebucht.');
  // the noted items with this id; one still waiting (not released) comes first
  const alle = einzugsverlauf(b).flatMap((e) =>
    e.posten.flatMap((p, n) => (p.endeZuEndeId === e2e ? [{ e, p, n }] : [])),
  );
  const wartend = alle.filter((x) => !x.e.freigaben.has(x.p.mitgliedschaftId));
  const posten = wartend.length > 0 ? wartend : alle;
  if (posten.length > 1)
    return nein('Mehrere vermerkte Einzüge tragen diese Referenz: bitte von Hand prüfen.');
  const zahlungen = [...b.objekte.values()].filter(
    (o) =>
      o.art === 'kontobuchung' &&
      ZAHLUNG.has(text(o, 'art')) &&
      text(o, 'art') !== 'stornoSoll' &&
      o.bezug.stornoVon === undefined &&
      text(o, 'endeZuEndeId') === e2e &&
      !istStorniert(b, o.id),
  );
  if (zahlungen.length > 1)
    return nein('Mehrere Zahlungen tragen diese Referenz: bitte von Hand prüfen.');
  const item = posten[0];
  const zahlung = zahlungen[0];
  const mid = item?.p.mitgliedschaftId ?? zahlung?.bezug.mitgliedschaftId;
  if (mid === undefined)
    return nein(
      'Zu dieser Referenz gibt es weder einen vermerkten Einzug noch eine gebuchte Zahlung: bitte von Hand prüfen.',
    );
  if (item && zahlung && zahlung.bezug.mitgliedschaftId !== mid)
    return nein('Einzug und Zahlung dieser Referenz gehören zu verschiedenen Mitgliedschaften.');
  const mandat =
    item?.p.mandatId ??
    [...b.objekte.values()]
      .filter((o) => o.art === 'mandat' && o.bezug.mitgliedschaftId === mid)
      .sort((x, y) => text(y, 'datum').localeCompare(text(x, 'datum')))[0]?.id;
  const cent = zahlung ? wertAm(zahlung.felder.betragCent, SPAET) : null;
  return {
    ok: true,
    treffer: {
      endeZuEndeId: e2e,
      mitgliedschaftId: mid,
      ...(zahlung ? { zahlungId: zahlung.id } : {}),
      ...(typeof cent === 'number' ? { zahlungCent: cent } : {}),
      ...(item ? { einzugId: item.e.id, postenNr: item.n, betragCent: item.p.betragCent } : {}),
      ...(mandat !== undefined && b.objekte.get(mandat)?.art === 'mandat'
        ? { mandatId: mandat }
        : {}),
    },
  };
}

export interface NeueRuecklastschrift {
  readonly endeZuEndeId: string;
  /** Booking day of the return (statement). */
  readonly datum: Tag;
  /** Bank fee in cent (0 = none); from the statement or typed, never guessed. */
  readonly gebuehrCent: number;
  /** Reason code of the bank, if any (shown in the booking text). */
  readonly grund?: string;
}

/** What a statement row reads of a returned debit (camt rows carry all of it, CSV rows the id at most). */
export interface RueckZeile {
  readonly datum: Tag;
  readonly betragCent: number;
  readonly endToEndId?: string;
  readonly ruecklastschrift?: boolean;
  readonly rueckgrund?: string;
  readonly gebuehrCent?: number;
}

export interface RueckAnsicht {
  readonly endeZuEndeId: string;
  readonly suche: RuecklastschriftSuche;
  /** The fee the statement states (prefilled; the user may type another, never guessed). */
  readonly gebuehrCent?: number;
  /** What booking it does, in German (for the page). */
  readonly text: string;
}

const euro = (cent: number) => `${(cent / 100).toFixed(2).replace('.', ',')} €`;
const deutsch = (t: Tag) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

/**
 * For an outgoing statement row: is it a returned debit of ours, and what would booking it do? A row
 * marked as a return, or any outgoing row whose end-to-end id a noted item or payment carries. `undefined`
 * for incoming rows and for outgoing rows that are no return.
 */
export function ruecklastschriftZeile(b: Bestand, z: RueckZeile): RueckAnsicht | undefined {
  if (z.betragCent > 0) return undefined;
  const e2e = (z.endToEndId ?? '').trim();
  const suche = ruecklastschriftFinden(b, e2e);
  if (!z.ruecklastschrift && !suche.ok) return undefined;
  const teile: string[] = [];
  if (suche.ok) {
    const t = suche.treffer;
    if (t.zahlungId !== undefined)
      teile.push(
        `die Zahlung${t.zahlungCent !== undefined ? ` über ${euro(t.zahlungCent)}` : ''} wird storniert`,
      );
    if (t.einzugId !== undefined) {
      const e = einzugsverlauf(b).find((x) => x.id === t.einzugId);
      teile.push(
        `der vermerkte Einzug${e ? ` vom ${deutsch(e.ausfuehrungsdatum)}` : ''} wird nicht mehr zurückgehalten`,
      );
    }
    teile.push('die Bankgebühr wird dem Beitragskonto belastet (0 = keine)');
    if (t.mandatId !== undefined)
      teile.push('das Mandat wird markiert (kein erneuter Einzug, stattdessen Mahnung)');
  }
  return {
    endeZuEndeId: e2e,
    suche,
    ...(z.gebuehrCent !== undefined ? { gebuehrCent: z.gebuehrCent } : {}),
    text: suche.ok ? `Beim Buchen: ${teile.join('; ')}.` : suche.grund,
  };
}

const eintrag = (wert: Wert, wer: Wer): Eintrag => ({
  wert,
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

/** Books a returned debit as described at the top; nothing changes when it throws. */
export function ruecklastschriftBuchen(
  b: Bestand,
  neu: Kennungen,
  r: NeueRuecklastschrift,
  wer: Wer,
): { readonly bestand: Bestand; readonly treffer: RuecklastschriftTreffer } {
  if (!istTag(r.datum)) throw new BestandFehler('Das Datum ist kein echter Tag');
  if (!Number.isSafeInteger(r.gebuehrCent) || r.gebuehrCent < 0)
    throw new BestandFehler('Die Bankgebühr muss 0 oder mehr sein (ganze Cent)');
  const suche = ruecklastschriftFinden(b, r.endeZuEndeId);
  if (!suche.ok) throw new BestandFehler(suche.grund);
  const t = suche.treffer;
  const grund = (r.grund ?? '').trim();
  const titel = `Rücklastschrift ${t.endeZuEndeId}${grund !== '' ? ` (Grund ${grund})` : ''}`;
  const setzen = (x: Bestand, id: string, feld: string, wert: Wert) =>
    aendern(x, `rueck-${neu()}`, id, feld, [eintrag(wert, wer)], wer);
  let x = b;
  if (t.zahlungId !== undefined) {
    const storno = zahlungStornieren(x, neu, t.zahlungId, r.datum, wer);
    x = setzen(storno.bestand, storno.id, 'text', titel);
    x = setzen(x, storno.id, 'ruecklastschriftVon', t.endeZuEndeId);
  }
  if (r.gebuehrCent > 0) {
    const zahler = zahlerVon(x, t.mitgliedschaftId, r.datum);
    const id = `buchung:app:${neu()}`;
    x = objektAnlegen(x, id, 'kontobuchung', {
      mitgliedschaftId: t.mitgliedschaftId,
      ...(zahler ? { personId: zahler } : {}),
    });
    x = setzen(x, id, 'datum', r.datum);
    x = setzen(x, id, 'art', 'gebuehr');
    x = setzen(x, id, 'betragCent', r.gebuehrCent);
    x = setzen(x, id, 'text', `Bankgebühr ${titel}`);
    x = setzen(x, id, 'ruecklastschriftVon', t.endeZuEndeId);
  }
  if (t.einzugId !== undefined && t.postenNr !== undefined)
    x = setzen(x, t.einzugId, zurueckFeld(t.postenNr), r.datum);
  if (t.mandatId !== undefined) {
    const alt = x.objekte.get(t.mandatId)?.felder.ruecklastschriftAm ?? [];
    x = aendern(
      x,
      `rueck-${neu()}`,
      t.mandatId,
      'ruecklastschriftAm',
      [...alt, eintrag(r.datum, wer)],
      wer,
    );
  }
  return { bestand: x, treffer: t };
}
