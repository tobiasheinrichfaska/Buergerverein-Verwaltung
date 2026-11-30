// Creating a SEPA mandate in the app (until now mandates only came from the SPG import). The reference is
// checked with `mandatsreferenzPruefen` and must not be taken yet on this stock (ignoring case); in the
// merge model the reference is also registered as the uniqueness key `mandatsreferenz:` of the transaction.
import { mandatsreferenzPruefen } from '../pruefung/pruefungen';
import { aendern, BestandFehler, objektAnlegen, type Wer } from './bestand';
import { istTag } from './eintraege';
import type { Kennungen } from './familie';
import type { Bestand, Eintrag, Tag, Wert } from './typen';

export interface NeuesMandat {
  readonly mitgliedschaftId: string;
  readonly bankverbindungId?: string;
  readonly referenz: string;
  /** Day of the signature. */
  readonly datum: Tag;
  readonly folge?: 'erst' | 'folge';
}

const eintrag = (wert: Wert, wer: Wer): Eintrag => ({
  wert,
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

/** A new mandate object with reference, day and (optional) sequence; nothing changes when it throws. */
export function mandatAnlegen(
  b: Bestand,
  neu: Kennungen,
  p: NeuesMandat,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  const m = b.objekte.get(p.mitgliedschaftId);
  if (!m || m.art !== 'mitgliedschaft') throw new BestandFehler('Die Mitgliedschaft gibt es nicht');
  if (p.bankverbindungId !== undefined) {
    const bank = b.objekte.get(p.bankverbindungId);
    if (!bank || bank.art !== 'bankverbindung')
      throw new BestandFehler('Die Bankverbindung gibt es nicht');
  }
  const referenz = p.referenz.trim();
  const urteil = mandatsreferenzPruefen(referenz);
  if (!urteil.ok) throw new BestandFehler(urteil.meldung ?? 'Die Mandatsreferenz ist ungültig');
  if (!istTag(p.datum)) throw new BestandFehler('Das Datum ist kein echter Tag');
  for (const o of b.objekte.values()) {
    if (o.art !== 'mandat') continue;
    const alt = o.felder.referenz?.at(-1)?.wert;
    if (typeof alt === 'string' && alt.toLowerCase() === referenz.toLowerCase())
      throw new BestandFehler(`Die Mandatsreferenz ${referenz} ist schon vergeben`);
  }
  const id = `mandat:app-${neu()}`;
  let r = objektAnlegen(b, id, 'mandat', {
    mitgliedschaftId: p.mitgliedschaftId,
    ...(p.bankverbindungId !== undefined ? { bankverbindungId: p.bankverbindungId } : {}),
  });
  const setzen = (feld: string, wert: Wert) => {
    r = aendern(r, `mand-${neu()}`, id, feld, [eintrag(wert, wer)], wer);
  };
  setzen('referenz', referenz);
  setzen('datum', p.datum);
  if (p.folge !== undefined) setzen('folge', p.folge);
  return { bestand: r, id };
}

const mandatVon = (b: Bestand, id: string) => {
  const m = b.objekte.get(id);
  if (!m || m.art !== 'mandat') throw new BestandFehler('Das Mandat gibt es nicht');
  return m;
};

const zuletzt = (b: Bestand, id: string, feld: string): Wert =>
  b.objekte.get(id)?.felder[feld]?.at(-1)?.wert ?? null;

/** Appends one entry to a field of the mandate (the history stays). */
const anhaengen = (b: Bestand, neu: Kennungen, id: string, feld: string, wert: Wert, wer: Wer) =>
  aendern(
    b,
    `mand-${neu()}`,
    id,
    feld,
    [...(b.objekte.get(id)?.felder[feld] ?? []), eintrag(wert, wer)],
    wer,
  );

/**
 * Ends a mandate from a day on (owner decision 8, GLD-5): field `beendetAm`. No collection with an execution
 * day from then on uses it; without another valid mandate the membership is dunned. Refuses an ended one.
 */
export function mandatBeenden(
  b: Bestand,
  neu: Kennungen,
  mandatId: string,
  ab: Tag,
  wer: Wer,
): { readonly bestand: Bestand } {
  mandatVon(b, mandatId);
  if (!istTag(ab)) throw new BestandFehler('Das Datum ist kein echter Tag');
  const alt = zuletzt(b, mandatId, 'beendetAm');
  if (typeof alt === 'string' && istTag(alt))
    throw new BestandFehler('Das Mandat ist schon beendet');
  return { bestand: anhaengen(b, neu, mandatId, 'beendetAm', ab, wer) };
}

/**
 * Lifts the mark a returned debit set (`ruecklastschriftAm`, decision 9), after the club cleared it with
 * the member: the mandate is collected again. The day of the return stays in the field's history.
 */
export function ruecklastschriftMarkeAufheben(
  b: Bestand,
  neu: Kennungen,
  mandatId: string,
  wer: Wer,
): { readonly bestand: Bestand } {
  mandatVon(b, mandatId);
  const alt = zuletzt(b, mandatId, 'ruecklastschriftAm');
  if (!(typeof alt === 'string' && istTag(alt)))
    throw new BestandFehler('Das Mandat ist nicht wegen einer Rücklastschrift markiert');
  return { bestand: anhaengen(b, neu, mandatId, 'ruecklastschriftAm', '', wer) };
}
