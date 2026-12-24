// The collection history in the stock: after a pain.008 file was submitted, the user notes
// the run as „eingezogen“. It is an object of kind `einzug` — bezug none; fields `ausfuehrungsdatum`,
// `mitgliedschaften` (JSON text: a list of `{m, mandat, cent, seq}`), `summeCent`, `dateiname` — created and
// changed only through `objektAnlegen` / `aendern`. `einzugAusBestand` and the mandate page read it as
// „already collected“ (follow-up instead of first-time direct debit) and as „last use“ of the mandate.
//
// A noted amount is „on its way“ and is not collected a second time (`offeneVermerke`):
// - owner decision 2026-11-28 („Einzug“): a payment that carries the item's end-to-end id (`e2e` in the
//   item, field `endeZuEndeId` on the booking, read from the bank statement) settles exactly that item. It
//   is the only sure match; a payment with the id of another (also released) item settles no other note;
// - a payment without a known id is matched by a rule that rather holds back than collects twice: only
//   payments dated from the execution day on (an earlier one cannot be this collection) settle notes, each
//   cent once, the oldest note first, and a payment first covers the claims that arose after the run's
//   cut-off day (`stichtag` of the note; older notes have none, then the execution day) and are in no
//   later note: a fee the member paid while the collection's money was on its way is not that money
//   (R3-3), and a later note takes its claims out of that pool on its own cut-off day (R3-2);
// - a reversed payment (returned debit, wrong booking) settles nothing: the amount is held again until
//   the user releases it; a returned debit booked as such (`ruecklastschrift.ts`, field `zurueck_<n>`)
//   ends the item: the money will not come, nothing is held, the mandate is marked;
// - the user releases it (`einzugFreigeben`, field `frei_<n>` on the note for its n-th item, counted from 0
//   in `mitgliedschaften`; who and when are in the entry) when the money will not come: file never
//   submitted, refused by the bank, debit returned. The membership id cannot be part of the field name:
//   it holds `:`, which the exchange file refuses.
//   A released or returned item counts as use of the mandate only when a payment that was not reversed
//   was booked for it (GLD-14, owner decision 11: only real direct debits count).
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import { SOLL, ZAHLUNG } from '../ansichten/mitgliedDetail';
import { tagPlus, tageZwischen } from '../modell/tage';
import type { Bestand, Eintrag, Tag, Wert } from '../modell/typen';
import type { EinzugErgebnis } from './einzug';
import { SEQUENZTYPEN, type Sequenztyp } from 'sepa-lastschrift';

export interface EinzugPosten {
  readonly mitgliedschaftId: string;
  readonly mandatId: string;
  readonly betragCent: number;
  readonly sequenz: Sequenztyp;
  /** End-to-end id of the item in the pain.008 file; notes made before 2026-11-28 have none. */
  readonly endeZuEndeId?: string;
}

/** Who released a noted amount, and when. */
export interface Freigabe {
  readonly am: string;
  readonly von?: string;
}

export interface EinzugEintrag {
  readonly id: string;
  readonly ausfuehrungsdatum: Tag;
  readonly dateiname: string;
  readonly summeCent: number;
  readonly posten: readonly EinzugPosten[];
  /** Membership id → release of its item. */
  readonly freigaben: ReadonlyMap<string, Freigabe>;
  /** Membership id → day of the returned debit booked for its item. */
  readonly ruecklastschriften: ReadonlyMap<string, Tag>;
  /** Cut-off day of the run (its balances); notes made before 2026-11-28 have none. */
  readonly stichtag?: Tag;
}

export interface EinzugAngaben {
  readonly ausfuehrungsdatum: Tag;
  readonly dateiname: string;
}

const eintrag = (wert: Wert, wer: Wer): Eintrag => ({
  wert,
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

const FREI = /^frei_(0|[1-9]\d{0,5})$/;
const freiFeld = (n: number) => `frei_${n}`;
const ZURUECK = /^zurueck_(0|[1-9]\d{0,5})$/;
/** Field of a note that records the returned debit of its n-th item (value: the day of the return). */
export const zurueckFeld = (n: number) => `zurueck_${n}`;
/** Longest end-to-end id SEPA allows. */
const E2E_MAX = 35;
/**
 * A note still open this many days after its execution day is shown as old („alt, bitte prüfen“): the money
 * should have come long ago. It is not released by itself: whether the collection ran, only the bank knows.
 */
export const VERMERK_ALT_TAGE = 56;

/** Is a note executed on that day old on `heute` (more than `VERMERK_ALT_TAGE` days later)? */
export const vermerkAlt = (ausfuehrungsdatum: Tag, heute: Tag): boolean =>
  tageZwischen(ausfuehrungsdatum, heute) > VERMERK_ALT_TAGE;

/** Reads all entries, whatever their validity. */
const SPAETESTENS: Tag = '9999-12-31';

const istText = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Reads the list strictly: any deviation makes the whole entry unreadable (it is then ignored). */
function postenLesen(json: string): EinzugPosten[] | undefined {
  let roh: unknown;
  try {
    roh = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!Array.isArray(roh) || roh.length === 0) return undefined;
  const r: EinzugPosten[] = [];
  for (const p of roh as unknown[]) {
    if (typeof p !== 'object' || p === null) return undefined;
    const o = p as Record<string, unknown>;
    if (
      !istText(o.m) ||
      !istText(o.mandat) ||
      typeof o.cent !== 'number' ||
      !Number.isSafeInteger(o.cent) ||
      o.cent <= 0 ||
      typeof o.seq !== 'string' ||
      !(SEQUENZTYPEN as readonly string[]).includes(o.seq) ||
      (o.e2e !== undefined && (!istText(o.e2e) || o.e2e.length > E2E_MAX))
    )
      return undefined;
    r.push({
      mitgliedschaftId: o.m,
      mandatId: o.mandat,
      betragCent: o.cent,
      sequenz: o.seq as Sequenztyp,
      ...(o.e2e !== undefined ? { endeZuEndeId: o.e2e as string } : {}),
    });
  }
  return r;
}

/** All noted collections, newest execution day first; entries that cannot be read are left out. */
export function einzugsverlauf(b: Bestand): EinzugEintrag[] {
  const r: EinzugEintrag[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'einzug') continue;
    const tag = wertAm(o.felder.ausfuehrungsdatum, '9999-12-31');
    const json = wertAm(o.felder.mitgliedschaften, '9999-12-31');
    const summe = wertAm(o.felder.summeCent, '9999-12-31');
    const datei = wertAm(o.felder.dateiname, '9999-12-31');
    if (typeof tag !== 'string' || !istTag(tag) || typeof json !== 'string') continue;
    const posten = postenLesen(json);
    if (!posten || typeof summe !== 'number') continue;
    const freigaben = new Map<string, Freigabe>();
    const ruecklastschriften = new Map<string, Tag>();
    for (const [feld, f] of Object.entries(o.felder)) {
      const letzter = f.at(-1);
      const zurueck = posten[Number(ZURUECK.exec(feld)?.[1] ?? -1)];
      if (zurueck && typeof letzter?.wert === 'string' && istTag(letzter.wert))
        ruecklastschriften.set(zurueck.mitgliedschaftId, letzter.wert);
      const p = posten[Number(FREI.exec(feld)?.[1] ?? -1)];
      if (!p || letzter?.wert !== true) continue;
      freigaben.set(p.mitgliedschaftId, {
        am: letzter.erfasstAm,
        ...(letzter.erfasstVon !== undefined ? { von: letzter.erfasstVon } : {}),
      });
    }
    const stichtag = wertAm(o.felder.stichtag, '9999-12-31');
    r.push({
      freigaben,
      ruecklastschriften,
      ...(typeof stichtag === 'string' && istTag(stichtag) && stichtag <= tag ? { stichtag } : {}),
      id: o.id,
      ausfuehrungsdatum: tag,
      dateiname: typeof datei === 'string' ? datei : '',
      summeCent: summe,
      posten,
    });
  }
  return r.sort(
    (x, y) => y.ausfuehrungsdatum.localeCompare(x.ausfuehrungsdatum) || x.id.localeCompare(y.id),
  );
}

/** End-to-end ids with a booked return: a booking of it, or its note item ended. */
export function gebuchteRuecklastschriften(b: Bestand): ReadonlySet<string> {
  const s = new Set<string>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung') continue;
    const e2e = wertAm(o.felder.ruecklastschriftVon, SPAETESTENS);
    if (typeof e2e === 'string' && e2e !== '') s.add(e2e);
  }
  for (const e of einzugsverlauf(b))
    for (const p of e.posten)
      if (p.endeZuEndeId !== undefined && e.ruecklastschriften.has(p.mitgliedschaftId))
        s.add(p.endeZuEndeId);
  return s;
}

interface Bewegung {
  readonly datum: Tag;
  /** `zahlung`: money arrived; `soll`: a new claim; `minderung`: a claim lowered (`stornoSoll`). */
  readonly art: 'zahlung' | 'soll' | 'minderung';
  readonly cent: number;
  /** A payment that was reversed (returned debit, wrong booking). */
  readonly storniert: boolean;
  /** End-to-end id the payment carries (from the bank statement), if any. */
  readonly e2e?: string;
}

/** Membership id → the movements of its fee account up to the day, in date order. */
function bewegungenVon(b: Bestand, tag: Tag): Map<string, Bewegung[]> {
  const buchungen = [...b.objekte.values()].filter((o) => o.art === 'kontobuchung');
  // only reversals booked up to the day count: on a past day the payment was still valid
  const storniert = new Set(
    buchungen
      .filter((o) => {
        const d = wertAm(o.felder.datum, tag);
        return typeof d === 'string' && d !== '' && d <= tag;
      })
      .map((o) => o.bezug.stornoVon),
  );
  const r = new Map<string, Bewegung[]>();
  for (const o of buchungen) {
    const mid = o.bezug.mitgliedschaftId;
    const art = wertAm(o.felder.art, tag);
    const datum = wertAm(o.felder.datum, tag);
    const cent = wertAm(o.felder.betragCent, tag);
    if (mid === undefined || typeof art !== 'string') continue;
    if (typeof datum !== 'string' || datum === '' || datum > tag || typeof cent !== 'number')
      continue;
    // the counter booking of a fee run lowers the claim, but no money arrived; the counter booking of a
    // reversed payment (kind `soll`) is no new claim: the payment it cancels is marked `storniert`
    const was: Bewegung['art'] | undefined =
      art === 'stornoSoll'
        ? 'minderung'
        : ZAHLUNG.has(art)
          ? 'zahlung'
          : SOLL.has(art) && o.bezug.stornoVon === undefined
            ? 'soll'
            : undefined;
    if (!was) continue;
    const liste = r.get(mid) ?? [];
    const e2e = wertAm(o.felder.endeZuEndeId, tag);
    liste.push({
      datum,
      art: was,
      cent,
      storniert: storniert.has(o.id),
      ...(was === 'zahlung' && typeof e2e === 'string' && e2e !== '' ? { e2e } : {}),
    });
    r.set(mid, liste);
  }
  // on one day claims come before payments: a payment never settles a note at a new claim's cost
  const rang = { soll: 0, minderung: 1, zahlung: 2 } as const;
  for (const liste of r.values())
    liste.sort((x, y) => x.datum.localeCompare(y.datum) || rang[x.art] - rang[y.art]);
  return r;
}

interface OffenerPosten {
  readonly einzug: EinzugEintrag;
  readonly posten: EinzugPosten;
  offen: number;
  storniert: boolean;
}

/** The first day whose claims and payments a note's run did not see: the day after its cut-off day. */
const abTag = (e: EinzugEintrag): Tag =>
  e.stichtag !== undefined ? tagPlus(e.stichtag, 1) : e.ausfuehrungsdatum;

/**
 * Settles the open items of one membership (oldest note first) by its movements. First the sure matches:
 * a payment with an item's end-to-end id settles that item (`ids` = every id of every note, released and
 * returned items too: a payment with such an id is never another note's money). Then the rest of the
 * payments by the cautious rule: `frei` holds the claims that arose after the oldest note's run and are in
 * no note yet; a payment covers them first.
 */
function abrechnen(
  items: readonly OffenerPosten[],
  bewegungen: readonly Bewegung[],
  ids: ReadonlySet<string>,
): void {
  if (items.length === 0) return;
  const rest = new Map<Bewegung, number>();
  for (const m of bewegungen) {
    if (m.art !== 'zahlung' || m.e2e === undefined || !ids.has(m.e2e)) continue;
    const passend = items.filter((it) => it.posten.endeZuEndeId === m.e2e);
    if (m.storniert) {
      for (const it of passend) it.storniert = true;
      rest.set(m, 0);
      continue;
    }
    let r = passend.length === 0 ? 0 : m.cent;
    for (const it of passend) {
      const anteil = Math.min(it.offen, r);
      it.offen -= anteil;
      r -= anteil;
    }
    rest.set(m, r);
  }
  const erster = items.map((it) => abTag(it.einzug)).sort()[0] as Tag;
  let frei = 0;
  const notiert = new Set<OffenerPosten>();
  const notierenBis = (datum: Tag) => {
    // a note made of the claims since an older note collected them: they are no longer free
    for (const it of items) {
      if (notiert.has(it) || abTag(it.einzug) > datum) continue;
      notiert.add(it);
      if (it.einzug !== items[0]?.einzug) frei = Math.max(0, frei - it.posten.betragCent);
    }
  };
  for (const m of bewegungen) {
    if (m.datum < erster) continue;
    notierenBis(m.datum);
    if (m.art === 'soll') frei += m.cent;
    else if (m.art === 'minderung') frei = Math.max(0, frei - m.cent);
    else {
      const betrag = rest.get(m) ?? m.cent;
      if (betrag === 0) continue;
      const faellig = items.filter((it) => it.einzug.ausfuehrungsdatum <= m.datum);
      if (m.storniert) {
        for (const it of faellig) it.storniert = true;
        continue;
      }
      let uebrig = betrag;
      const fuerNeue = Math.min(uebrig, frei);
      frei -= fuerNeue;
      uebrig -= fuerNeue;
      for (const it of faellig) {
        const anteil = Math.min(it.offen, uebrig);
        it.offen -= anteil;
        uebrig -= anteil;
      }
    }
  }
}

/** Every end-to-end id of every noted item (released and returned ones too). */
function alleIds(verlauf: readonly EinzugEintrag[]): Set<string> {
  const s = new Set<string>();
  for (const e of verlauf)
    for (const p of e.posten) if (p.endeZuEndeId !== undefined) s.add(p.endeZuEndeId);
  return s;
}

export interface PostenStand extends EinzugPosten {
  /** Settled by booked payments. */
  readonly bezahltCent: number;
  /** Still held back from the next run (0 when released, returned or settled). */
  readonly offenCent: number;
  readonly freigabe?: Freigabe;
  /** Day of the returned debit booked for this item (up to the day asked for). */
  readonly ruecklastschrift?: Tag;
  /** Open, and a payment from the execution day on was reversed (returned debit). */
  readonly zahlungStorniert: boolean;
}

export interface EinzugStand extends Omit<EinzugEintrag, 'posten'> {
  readonly posten: readonly PostenStand[];
}

/** Every note with the state of its items on the day, newest execution day first. */
export function einzugStaende(b: Bestand, tag: Tag): EinzugStand[] {
  const bewegungen = bewegungenVon(b, tag);
  const aeltesteZuerst = einzugsverlauf(b).reverse();
  const ids = alleIds(aeltesteZuerst);
  const jeMitglied = new Map<string, OffenerPosten[]>();
  const offene = new Map<EinzugPosten, OffenerPosten>();
  const zurueckAm = (e: EinzugEintrag, p: EinzugPosten) => {
    const t = e.ruecklastschriften.get(p.mitgliedschaftId);
    return t !== undefined && t <= tag ? t : undefined;
  };
  for (const e of aeltesteZuerst)
    for (const p of e.posten) {
      if (e.freigaben.has(p.mitgliedschaftId) || zurueckAm(e, p) !== undefined) continue;
      const it: OffenerPosten = { einzug: e, posten: p, offen: p.betragCent, storniert: false };
      offene.set(p, it);
      jeMitglied.set(p.mitgliedschaftId, [...(jeMitglied.get(p.mitgliedschaftId) ?? []), it]);
    }
  for (const [mid, items] of jeMitglied) abrechnen(items, bewegungen.get(mid) ?? [], ids);
  const staende = aeltesteZuerst.map((e): EinzugStand => {
    const posten = e.posten.map((p): PostenStand => {
      const freigabe = e.freigaben.get(p.mitgliedschaftId);
      const zurueck = zurueckAm(e, p);
      const it = offene.get(p);
      if (freigabe || zurueck !== undefined || !it)
        return {
          ...p,
          bezahltCent: 0,
          offenCent: 0,
          ...(freigabe ? { freigabe } : {}),
          ...(zurueck !== undefined ? { ruecklastschrift: zurueck } : {}),
          zahlungStorniert: false,
        };
      return {
        ...p,
        bezahltCent: p.betragCent - it.offen,
        offenCent: it.offen,
        zahlungStorniert: it.offen > 0 && it.storniert,
      };
    });
    return { ...e, posten };
  });
  return staende.reverse();
}

export interface OffenerVermerk {
  readonly einzugId: string;
  readonly ausfuehrungsdatum: Tag;
  readonly offenCent: number;
  readonly zahlungStorniert: boolean;
}

/** Membership id → the noted amounts still held back on the day, oldest first. */
export function offeneVermerke(b: Bestand, tag: Tag): Map<string, OffenerVermerk[]> {
  const r = new Map<string, OffenerVermerk[]>();
  for (const e of einzugStaende(b, tag).reverse())
    for (const p of e.posten) {
      if (p.offenCent <= 0) continue;
      const liste = r.get(p.mitgliedschaftId) ?? [];
      liste.push({
        einzugId: e.id,
        ausfuehrungsdatum: e.ausfuehrungsdatum,
        offenCent: p.offenCent,
        zahlungStorniert: p.zahlungStorniert,
      });
      r.set(p.mitgliedschaftId, liste);
    }
  return r;
}

/**
 * The items a release accepts now, as `einzugId|mitgliedschaftId`: still open with every payment known
 * (not only those up to a cut-off day). The page offers the button only for these.
 */
export function freigebbarePosten(b: Bestand): ReadonlySet<string> {
  const s = new Set<string>();
  for (const e of einzugStaende(b, SPAETESTENS))
    for (const p of e.posten) if (p.offenCent > 0) s.add(`${e.id}|${p.mitgliedschaftId}`);
  return s;
}

/**
 * Releases the noted amounts of these memberships from one note: they are collected again as far as the
 * fee account shows them open. Books nothing.
 */
export function einzugFreigeben(
  b: Bestand,
  neu: () => string,
  einzugId: string,
  mitgliedschaftIds: readonly string[],
  wer: Wer,
): { readonly bestand: Bestand } {
  const e = einzugStaende(b, SPAETESTENS).find((x) => x.id === einzugId);
  if (!e) throw new BestandFehler('Diesen vermerkten Einzug gibt es nicht.');
  if (mitgliedschaftIds.length === 0) throw new BestandFehler('Es gibt nichts freizugeben.');
  let r = b;
  for (const mid of new Set(mitgliedschaftIds)) {
    if (!e.posten.some((p) => p.mitgliedschaftId === mid && p.offenCent > 0))
      throw new BestandFehler(
        'Der Posten ist in diesem Einzug nicht mehr offen (bezahlt, schon freigegeben oder nicht enthalten).',
      );
    e.posten.forEach((p, n) => {
      if (p.mitgliedschaftId === mid)
        r = aendern(r, `einzug-${neu()}`, einzugId, freiFeld(n), [eintrag(true, wer)], wer);
    });
  }
  return { bestand: r };
}

/**
 * Mandate id → day of its last real direct debit (GLD-14, owner decision 11; 29): a noted item counts unless it
 * was released without a payment for it that stands (not reversed). A returned item still counts: the debit
 * was presented, so the mandate was used (owner decision 29). For an item with an
 * end-to-end id only a payment with that id counts; for an older item without one, any payment of the
 * membership from the execution day on.
 */
export function bisherEingezogen(b: Bestand): Map<string, Tag> {
  const m = new Map<string, Tag>();
  const bewegungen = bewegungenVon(b, SPAETESTENS);
  const bezahlt = (e: EinzugEintrag, p: EinzugPosten) =>
    (bewegungen.get(p.mitgliedschaftId) ?? []).some(
      (z) =>
        z.art === 'zahlung' &&
        !z.storniert &&
        (p.endeZuEndeId !== undefined ? z.e2e === p.endeZuEndeId : z.datum >= e.ausfuehrungsdatum),
    );
  for (const e of einzugsverlauf(b))
    for (const p of e.posten) {
      if (e.freigaben.has(p.mitgliedschaftId) && !bezahlt(e, p)) continue;
      const alt = m.get(p.mandatId);
      if (alt === undefined || e.ausfuehrungsdatum > alt) m.set(p.mandatId, e.ausfuehrungsdatum);
    }
  return m;
}

/** The stock's history merged with a map the caller passes (the later day wins per mandate). */
export function bisherEingezogenMit(
  b: Bestand,
  gegeben?: ReadonlyMap<string, Tag>,
): ReadonlyMap<string, Tag> {
  const m = bisherEingezogen(b);
  if (gegeben) for (const [k, v] of gegeben) if ((m.get(k) ?? '') < v) m.set(k, v);
  return m;
}

/**
 * Notes a run as collected: a new object `einzug:<neu>`. Refuses a run without items, a day that is not
 * real, and the same run (same execution day, mandates and amounts) twice unless all of it was released.
 */
export function einzugVermerken(
  b: Bestand,
  neu: () => string,
  lauf: EinzugErgebnis,
  angaben: EinzugAngaben,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  if (!lauf.einzug || lauf.zeilen.length === 0)
    throw new BestandFehler('Es ist nichts eingezogen worden, das man vermerken könnte.');
  if (!istTag(angaben.ausfuehrungsdatum))
    throw new BestandFehler('Das Ausführungsdatum ist kein echter Tag.');
  const posten = lauf.zeilen.map((z) => ({
    m: z.mitgliedschaftId,
    mandat: z.mandatId,
    cent: z.posten.betragCent,
    seq: z.sequenztyp,
    ...(z.posten.endeZuEndeId !== undefined && z.posten.endeZuEndeId !== ''
      ? { e2e: z.posten.endeZuEndeId }
      : {}),
  }));
  const schluessel = (l: readonly (readonly [string, number])[]) =>
    l
      .map(([mandat, cent]) => `${mandat}=${cent}`)
      .sort()
      .join('|');
  const neuerSchluessel = schluessel(posten.map((p) => [p.mandat, p.cent]));
  for (const e of einzugsverlauf(b))
    if (
      e.ausfuehrungsdatum === angaben.ausfuehrungsdatum &&
      schluessel(e.posten.map((p) => [p.mandatId, p.betragCent])) === neuerSchluessel &&
      e.posten.some(
        (p) =>
          !e.freigaben.has(p.mitgliedschaftId) && !e.ruecklastschriften.has(p.mitgliedschaftId),
      )
    )
      throw new BestandFehler('Dieser Einzug ist schon vermerkt.');
  // an end-to-end id names one collection: a payment with it must find exactly one item that waits
  const e2e = posten.flatMap((p) => (p.e2e === undefined ? [] : [p.e2e]));
  if (new Set(e2e).size !== e2e.length)
    throw new BestandFehler('Zwei Posten des Einzugs haben dieselbe End-to-End-Referenz.');
  const vergeben = new Set(
    einzugsverlauf(b).flatMap((e) =>
      e.posten
        .filter(
          (p) =>
            !e.freigaben.has(p.mitgliedschaftId) && !e.ruecklastschriften.has(p.mitgliedschaftId),
        )
        .flatMap((p) => (p.endeZuEndeId === undefined ? [] : [p.endeZuEndeId])),
    ),
  );
  if (e2e.some((x) => vergeben.has(x)))
    throw new BestandFehler(
      'Eine End-to-End-Referenz dieses Einzugs gehört schon zu einem vermerkten Einzug: bitte den Einzug neu berechnen.',
    );
  const summe = posten.reduce((s, p) => s + p.cent, 0);
  const id = `einzug:${neu()}`;
  let r = objektAnlegen(b, id, 'einzug');
  const felder: [string, Wert][] = [
    ['ausfuehrungsdatum', angaben.ausfuehrungsdatum],
    ['dateiname', angaben.dateiname],
    ['summeCent', summe],
    ['mitgliedschaften', JSON.stringify(posten)],
    ...(lauf.stichtag !== undefined && istTag(lauf.stichtag)
      ? ([['stichtag', lauf.stichtag]] as [string, Wert][])
      : []),
  ];
  for (const [feld, wert] of felder)
    r = aendern(r, `einzug-${neu()}`, id, feld, [eintrag(wert, wer)], wer);
  return { bestand: r, id };
}
