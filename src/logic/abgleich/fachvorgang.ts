// Domain actions as transactions (Z5). For every action the app can
// do on the stock there is a helper that runs the existing domain function on the stock (so the local
// result is exactly what the app shows today), records what it wrote (`vorgangAufzeichnen`) and builds the
// unsigned transaction with the right switches: `atomar`, the uniqueness keys (`EINDEUTIG.*` of
// `anwenden.ts`) and the read preconditions (`voraussetzungPruef`).
//
// Result: `{ vorgang, bestand, ergebnis }` — `bestand` is the new local view (the same a direct call of the
// domain function gives), `vorgang` is what goes out (signing: `vorgangSignieren`). Applying the transaction
// to another stock (`vorgangAnwenden`) gives the same objects; that is what the equivalence tests check.
// Pure: no clock, no randomness except the injected `zufall` for the salts; ids come from `neu`.
import {
  laufVorschau,
  laufBuchen,
  laufRueckgaengig,
  type LaufEinstellung,
} from '../beitraege/lauf';
import type { Zeitraum } from '../beitraege/lauf';
import { auszugEindeutig } from '../beitraege/auszugsschluessel';
import { zahlungErfassen, zahlungStornieren, type NeueZahlung } from '../beitraege/zahlungen';
import { SATZ_FELD } from '../modell/beitraege';
import {
  BestandFehler,
  vorschlagBestaetigen,
  vorschlagVerwerfen,
  type Wer,
} from '../modell/bestand';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  hauptmitgliedAustreten,
  hauptmitgliedWechseln,
  teilnahmenAm,
  umhaengen,
  type Kennungen,
} from '../modell/familie';
import type { ZahlerwechselVermerk } from '../modell/kontoinhaber';
import { wertAm } from '../modell/eintraege';
import {
  mandatAnlegen,
  mandatBeenden,
  ruecklastschriftMarkeAufheben,
  type NeuesMandat,
} from '../modell/mandat';
import { ruecklastschriftBuchen, type NeueRuecklastschrift } from '../lastschrift/ruecklastschrift';
import {
  austrittErfassen,
  austrittZuruecknehmen,
  mitgliedAnlegen,
  type Austritt,
  type NeuesMitglied,
} from '../modell/mitglied';
import { personenZusammenfuehren } from '../modell/zusammenfuehren';
import type { Bestand, Feld, Tag } from '../modell/typen';
import {
  einzugFreigeben,
  einzugsverlauf,
  einzugVermerken,
  type EinzugAngaben,
} from '../lastschrift/verlauf';
import type { EinzugErgebnis } from '../lastschrift/einzug';
import { FELD_KEINE_DUBLETTE, FELD_ZUSAMMENGEFUEHRT } from '../ansichten/dubletten';
import { mahnlaufBuchen, mahnlaufRueckgaengig } from '../mahnwesen/lauf';
import { mahnungen, type Mahnkandidat } from '../mahnwesen/kandidaten';
import { EINDEUTIG, voraussetzungPruef } from './anwenden';
import { AUFNAHME_PRAEFIX, EINZUG_POSTEN_PRAEFIX, HAUPT_PRAEFIX } from './gruende';
import { vorgangAufzeichnen, type Aufzeichnung } from './aufzeichnen';
import { sha256Hex } from './sha256';
import { SCHWAERZEN_SEITE, bestandSchwaerzen, schwaerzungsTeile, zieleAus } from './schwaerzen';
import {
  VorgangFehler,
  vorgangErzeugen,
  vorgangKennung,
  type Vorgang,
  type VorgangArt,
  type VorgangKopf,
  type Voraussetzung,
  type Zufall,
} from './vorgang';

/** Who writes, with which device and numbers (the device layer fills this in). */
export interface VorgangKontext {
  readonly verein: string;
  readonly geraet: string;
  /** The device's next gapless number. */
  readonly nr: number;
  /** The highest receipt number the device applied, and its chain value. */
  readonly basis: number;
  readonly basisKette: string;
  readonly benutzer: string;
  /** Display time of the device (`JJJJ-MM-TTThh:mm:ss`); it also stamps the entries. */
  readonly geraetezeit: string;
  readonly zufall?: Zufall;
}

/** The `Wer` the domain functions get: the device time, the user and the device of the context. */
export const werAus = (c: VorgangKontext, grund?: string): Wer => ({
  am: c.geraetezeit,
  von: c.benutzer,
  geraet: c.geraet,
  ...(grund !== undefined ? { grund } : {}),
});

export interface FachErgebnis<R> {
  readonly vorgang: Vorgang;
  /** The stock after the action (the local view). */
  readonly bestand: Bestand;
  /** What the domain function returned (ids, counts, hints). */
  readonly ergebnis: R;
}

export interface AktionsOptionen<R> {
  /** The page of the action (display; the right is judged per object). */
  readonly seite: string;
  readonly atomar?: boolean;
  readonly grund?: string;
  readonly art?: Extract<VorgangArt, 'aendern' | 'entscheidung'>;
  readonly eindeutig?: (auf: Aufzeichnung, ergebnis: R, vorher: Bestand) => readonly string[];
  readonly voraussetzungen?: (vorher: Bestand, auf: Aufzeichnung) => readonly Voraussetzung[];
}

/**
 * The general helper: runs `aktion` on the stock, records the parts and builds the transaction. Throws
 * what the action throws (nothing is created then) and a `VorgangFehler` when the result is too large for
 * one transaction.
 */
export async function vorgangAusAktion<R extends Bestand | { readonly bestand: Bestand }>(
  ctx: VorgangKontext,
  b: Bestand,
  aktion: (b: Bestand, wer: Wer) => R,
  o: AktionsOptionen<R>,
): Promise<FachErgebnis<R>> {
  const wer = werAus(ctx, o.grund);
  const auf = vorgangAufzeichnen(b, (x) => aktion(x, wer));
  const bezug = auf.bezugVorschlag ?? auf.entscheidungen[0]?.vorschlagId;
  const eingabe = {
    verein: ctx.verein,
    geraet: ctx.geraet,
    nr: ctx.nr,
    basis: ctx.basis,
    basisKette: ctx.basisKette,
    benutzer: ctx.benutzer,
    seite: o.seite,
    art: o.art ?? 'aendern',
    atomar: o.atomar ?? false,
    geraetezeit: ctx.geraetezeit,
    ...(o.grund !== undefined ? { grund: o.grund } : {}),
    eindeutig: o.eindeutig ? [...o.eindeutig(auf, auf.ergebnis, b)] : [],
    voraussetzungen: o.voraussetzungen ? [...o.voraussetzungen(b, auf)] : [],
    ...((o.art ?? 'aendern') === 'entscheidung' && bezug !== undefined
      ? { bezugVorschlag: bezug }
      : {}),
    teile: auf.teile,
  };
  let vorgang: Vorgang;
  try {
    vorgang = await vorgangErzeugen(eingabe, ctx.zufall);
  } catch (e) {
    if (e instanceof VorgangFehler)
      throw new VorgangFehler(
        `Die Handlung ist für einen Vorgang zu groß (${auf.teile.length} Teile): ${e.message}`,
      );
    throw e;
  }
  return { vorgang, bestand: auf.bestand, ergebnis: auf.ergebnis };
}

// ---- helpers: what a transaction read ----------------------------------------------------------------

/** A read precondition: the field `feld` of the object as it is on `b` (an absent field counts as empty). */
export function leseVoraussetzung(b: Bestand, objektId: string, feld: string): Voraussetzung {
  const f: Feld = b.objekte.get(objektId)?.felder[feld] ?? [];
  return { objektId, feld, pruef: voraussetzungPruef(f) };
}

const eindeutigVoraussetzungen = (
  b: Bestand,
  paare: readonly (readonly [string, string])[],
): Voraussetzung[] => paare.map(([id, feld]) => leseVoraussetzung(b, id, feld));

const neueObjekte = (auf: Aufzeichnung) =>
  auf.teile.filter((t) => t.typ === 'anlegen' && t.objektart === 'kontobuchung');

// ---- member ------------------------------------------------------------------------------------------

/**
 * New member. Not atomic with respect to the number: person, membership and the rest stand, only the
 * field `mitgliedsnummer` becomes a proposal when someone else took the number meanwhile (§ 2.4); in the
 * server order the later one gets the next free number (decision 3). The number is the uniqueness key.
 */
export function mitgliedAnlegenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  daten: NeuesMitglied,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => mitgliedAnlegen(x, neu, daten, wer), {
    seite: 'mitglieder',
    eindeutig: (_a, r) => [EINDEUTIG.mitgliedsnummer(r.mitgliedsnummer)],
  });
}

/** Leaving of a membership (cancellation, reason, leaving day; a family's participations end that day). */
export function austrittErfassenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  austritt: Austritt,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => austrittErfassen(x, neu, mitgliedschaftId, austritt, wer),
    { seite: 'mitglieder', atomar: true },
  );
}

/** Takes a recorded leaving back (correcting entry). */
export function austrittZuruecknehmenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => austrittZuruecknehmen(x, neu, mitgliedschaftId, wer),
    { seite: 'mitglieder', atomar: true },
  );
}

/** Re-hangs a dependant to another membership (ends one participation, starts the other, moves fees). */
export function umhaengenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  teilnahmeId: string,
  zielMitgliedschaftId: string,
  ab: Tag,
  rolle?: string,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => umhaengen(x, neu, teilnahmeId, zielMitgliedschaftId, ab, rolle, wer),
    {
      seite: 'mitglieder',
      atomar: true,
      // the person joins another membership: the same point as a „take in“ on another device
      eindeutig: (_a, _r, vorher) => [
        aufnahmeSchluessel(vorher, vorher.objekte.get(teilnahmeId)?.bezug.personId ?? ''),
      ],
    },
  );
}

// ---- mandate -----------------------------------------------------------------------------------------

/** New mandate; the reference is the uniqueness key (a later duplicate gets the next running number). */
export function mandatAnlegenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  daten: NeuesMandat,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => mandatAnlegen(x, neu, daten, wer), {
    seite: 'mandate',
    eindeutig: () => [EINDEUTIG.mandatsreferenz(daten.referenz.trim())],
  });
}

/** Ends a mandate from a day on (decision 8); its field `beendetAm` is the conflict point. */
export function mandatBeendenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  mandatId: string,
  ab: Tag,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => mandatBeenden(x, neu, mandatId, ab, wer), {
    seite: 'mandate',
  });
}

/** Lifts the mark of a returned debit (decision 9). */
export function ruecklastschriftMarkeAufhebenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  mandatId: string,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => ruecklastschriftMarkeAufheben(x, neu, mandatId, wer),
    {
      seite: 'mandate',
    },
  );
}

// ---- fee run, payments, reversals ----------------------------------------------------------------------

/** The text the run puts into the reason of its transaction; `laufEinstellungAusGrund` reads it back. */
export const laufGrund = (e: LaufEinstellung) =>
  `Beitragslauf ${e.jahr} ${e.zeitraum} Stichtag ${e.stichtag}`;

/** The settings of a run from the reason of its transaction (for recalculating); `undefined` if it is none. */
export function laufEinstellungAusGrund(grund: string | undefined): LaufEinstellung | undefined {
  const m = /^Beitragslauf (\d{4}) (\S+) Stichtag (\d{4}-\d{2}-\d{2})$/.exec(grund ?? '');
  if (!m) return undefined;
  return { jahr: Number(m[1]), zeitraum: (m[2] ?? '') as Zeitraum, stichtag: m[3] ?? '' };
}

/**
 * The key of one booking: `soll:<assignment>:<period>`. A period that was booked and reversed before may
 * be booked again: the key then carries the number of earlier bookings (`…#1`), so a second device that
 * rebooks the same period collides with the first.
 */
function sollSchluessel(vorher: Bestand, zuordnungId: string, periode: string): string {
  const frueher = [...vorher.objekte.values()].filter(
    (o) =>
      o.art === 'kontobuchung' &&
      o.bezug.zuordnungId === zuordnungId &&
      o.bezug.periode === periode &&
      o.bezug.storniertId === undefined &&
      o.bezug.laufId !== undefined,
  ).length;
  return EINDEUTIG.soll(zuordnungId, frueher === 0 ? periode : `${periode}#${frueher}`);
}

/**
 * Fee run: all or nothing. Every debit registers `soll:<assignment>:<period>`; the read preconditions are
 * the rates of the fee types used and the assignments' payment mode, validity and status: a rate changed
 * meanwhile makes the whole run a proposal („neu berechnen“, `laufUebernehmen`).
 */
export function beitragslaufVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  e: LaufEinstellung,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => laufBuchen(x, neu, laufVorschau(x, e), wer), {
    seite: 'beitraege',
    atomar: true,
    grund: laufGrund(e),
    eindeutig: (auf) => {
      const schluessel = new Set<string>();
      for (const t of neueObjekte(auf)) {
        if (t.typ !== 'anlegen' || t.bezug.storniertId !== undefined) continue;
        schluessel.add(sollSchluessel(b, t.bezug.zuordnungId ?? '', t.bezug.periode ?? ''));
      }
      return [...schluessel];
    },
    voraussetzungen: (vorher, auf) => {
      const arten = new Set<string>();
      const zuordnungen = new Set<string>();
      for (const t of neueObjekte(auf)) {
        if (t.typ !== 'anlegen') continue;
        if (t.bezug.beitragsartId) arten.add(t.bezug.beitragsartId);
        if (t.bezug.zuordnungId) zuordnungen.add(t.bezug.zuordnungId);
      }
      return eindeutigVoraussetzungen(vorher, [
        ...[...arten].sort().flatMap(
          (id) =>
            [
              [id, SATZ_FELD],
              [id, 'gueltig'],
            ] as const,
        ),
        ...[...zuordnungen].sort().flatMap(
          (id) =>
            [
              [id, 'zahlweise'],
              [id, 'gueltig'],
              [id, 'status'],
            ] as const,
        ),
      ]);
    },
  });
}

/** Payment booked. */
export function zahlungErfassenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  z: NeueZahlung,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => zahlungErfassen(x, neu, z, wer), {
    seite: 'rueckstaende',
    // a statement row is booked once club-wide (after a reversal: `<key>#<k>`); by hand: no key
    eindeutig: (_a, _r, vorher) =>
      z.auszug !== undefined ? [auszugEindeutig(vorher, z.auszug)] : [],
  });
}

const stornoSchluessel = (auf: Aufzeichnung): string[] =>
  neueObjekte(auf).flatMap((t) => {
    if (t.typ !== 'anlegen') return [];
    const ziel = t.bezug.stornoVon ?? t.bezug.storniertId;
    return ziel === undefined ? [] : [EINDEUTIG.storno(ziel)];
  });

/** Reversal of a payment by a counter booking; once per booking (`storno:<booking>`). */
export function zahlungStornierenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  buchungId: string,
  datum: Tag,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => zahlungStornieren(x, neu, buchungId, datum, wer), {
    seite: 'rueckstaende',
    atomar: true,
    eindeutig: (a) => stornoSchluessel(a),
  });
}

/**
 * A returned direct debit (`ruecklastschriftBuchen`): reversal, bank fee, end of the noted item and the
 * mandate's mark — all or nothing. Key `ruecklastschrift:<end-to-end id>`: booked once club-wide, and the
 * reversal also takes `storno:<payment>`, so a hand reversal of the same payment elsewhere collides.
 */
export function ruecklastschriftBuchenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  r: NeueRuecklastschrift,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => ruecklastschriftBuchen(x, neu, r, wer), {
    seite: 'rueckstaende',
    atomar: true,
    eindeutig: (a) => [`ruecklastschrift:${r.endeZuEndeId.trim()}`, ...stornoSchluessel(a)],
  });
}

/** Reversal of a whole run: all or nothing, one `storno:<booking>` key per counter booking. */
export function laufRueckgaengigVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  laufId: string,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => laufRueckgaengig(x, neu, laufId, wer), {
    seite: 'beitraege',
    atomar: true,
    eindeutig: (a) => stornoSchluessel(a),
  });
}

/**
 * Notes a collection run as collected (`einzug`): the same run (day and mandates) only once. Noted again
 * after a release, the key carries the number of earlier notes of that run (`…#1`), as with `soll:…`.
 * Every collected membership also gets `einzug-posten:<membership>:<n>`, n = its earlier notes (released
 * ones too): two devices that collect the same member without knowing each other's note collide even with
 * different days or mandate sets, while a device that knows the earlier note (and its release) counts on.
 */
export function einzugVermerkenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  lauf: EinzugErgebnis,
  angaben: EinzugAngaben,
) {
  const liste = (ids: readonly string[]) => [...ids].sort().join('|');
  const mandate = liste(lauf.zeilen.map((z) => z.mandatId));
  const frueher = einzugsverlauf(b).filter(
    (e) =>
      e.ausfuehrungsdatum === angaben.ausfuehrungsdatum &&
      liste(e.posten.map((p) => p.mandatId)) === mandate,
  ).length;
  const basis = `einzug:${angaben.ausfuehrungsdatum}:${sha256Hex(mandate).slice(0, 16)}`;
  const verlauf = einzugsverlauf(b);
  const posten = [...new Set(lauf.zeilen.map((z) => z.mitgliedschaftId))].sort().map((mid) => {
    const n = verlauf.filter((e) => e.posten.some((p) => p.mitgliedschaftId === mid)).length;
    return `${EINZUG_POSTEN_PRAEFIX}${mid}:${n}`;
  });
  return vorgangAusAktion(ctx, b, (x, wer) => einzugVermerken(x, neu, lauf, angaben, wer), {
    seite: 'einzug',
    atomar: true,
    eindeutig: () => [frueher === 0 ? basis : `${basis}#${frueher}`, ...posten],
  });
}

/**
 * Releases noted amounts (`einzugFreigeben`). Not atomic and without a key: every membership is its own
 * field, so releases of different devices add up.
 */
export function einzugFreigebenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  einzugId: string,
  mitgliedschaftIds: readonly string[],
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => einzugFreigeben(x, neu, einzugId, mitgliedschaftIds, wer),
    { seite: 'einzug' },
  );
}

// ---- dunning runs ---------------------------------------------------------------------------------------------

/**
 * The key of one dunning: `mahnung:<membership>:<stage>`. The same stage comes again (after a run was taken
 * back, or for a later claim): the key then carries the number of earlier dunnings, taken back ones too
 * (`…#1`), as with `soll:…`.
 */
function mahnSchluessel(vorher: Bestand, k: Mahnkandidat): string {
  const frueher = mahnungen(vorher).filter(
    (m) => m.mitgliedschaftId === k.mitgliedschaftId && m.stufe === k.stufe,
  ).length;
  const basis = `mahnung:${k.mitgliedschaftId}:${k.stufe}`;
  return frueher === 0 ? basis : `${basis}#${frueher}`;
}

/**
 * A dunning run for the chosen candidates: all or nothing; every dunned membership at its stage is a
 * uniqueness key (`mahnSchluessel`), so a second device that dunned the same one at the same time gets a
 * proposal instead of a second letter.
 */
export function mahnlaufBuchenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  kandidaten: readonly Mahnkandidat[],
  tag: Tag,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => mahnlaufBuchen(x, neu, kandidaten, tag, wer), {
    seite: 'laeufe',
    atomar: true,
    eindeutig: () => kandidaten.map((k) => mahnSchluessel(b, k)),
  });
}

/** Takes a dunning run back (the letters are marked inactive, nothing is deleted); once per run. */
export function mahnlaufRueckgaengigVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  laufId: string,
  tag: Tag,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => mahnlaufRueckgaengig(x, neu, laufId, tag, wer), {
    seite: 'laeufe',
    atomar: true,
    eindeutig: () => [`mahnlauf-zurueck:${laufId}`],
  });
}

// ---- merge persons --------------------------------------------------------------------------------------

/**
 * Merges two persons: all or nothing. Read preconditions: `zusammengefuehrtMit` and `keineDublette` of both
 * persons — two merges at once (P1→P2 and P2→P1) leave the second one as a whole proposal.
 */
export function personenZusammenfuehrenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  behaltenId: string,
  entfallendId: string,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => personenZusammenfuehren(x, neu, behaltenId, entfallendId, wer),
    {
      seite: 'dubletten',
      atomar: true,
      voraussetzungen: (vorher) =>
        eindeutigVoraussetzungen(
          vorher,
          [behaltenId, entfallendId].flatMap(
            (id) =>
              [
                [id, FELD_ZUSAMMENGEFUEHRT],
                [id, FELD_KEINE_DUBLETTE],
              ] as const,
          ),
        ),
    },
  );
}

// ---- decisions on proposals -----------------------------------------------------------------------------

/**
 * Takes a proposal (as proposed or edited): a transaction of kind `entscheidung` with one field change.
 * A proposal of a grouped (atomic) transaction cannot be decided field by field: the applying step refuses
 * it, use `laufUebernehmen` / the whole-group decision instead.
 */
export function vorschlagBestaetigenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  vorschlagId: string,
  bearbeitet?: Feld,
  /** A note on the decision (e.g. „Prüfwarnung bewusst übernommen“), kept with the change. */
  grund?: string,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => vorschlagBestaetigen(x, vorschlagId, `entsch-${neu()}`, wer, bearbeitet),
    { seite: 'vorschlaege', art: 'entscheidung', ...(grund !== undefined ? { grund } : {}) },
  );
}

/**
 * Refuses a proposal. `gruppe`: the proposal belongs to a grouped (atomic) transaction, so every open line
 * of that transaction is refused (the applying step does the same).
 */
export function vorschlagVerwerfenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  vorschlagId: string,
  gruppe = false,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => {
      const v = x.protokoll.find((a) => a.id === vorschlagId);
      const ziele =
        gruppe && v?.vorgang !== undefined
          ? x.protokoll.filter((a) => a.status === 'vorschlag' && a.vorgang === v.vorgang)
          : [];
      let r = vorschlagVerwerfen(x, vorschlagId, wer);
      for (const z of ziele) if (z.id !== vorschlagId) r = vorschlagVerwerfen(r, z.id, wer);
      return r;
    },
    { seite: 'vorschlaege', art: 'entscheidung' },
  );
}

/** The first open proposal line of a transaction (`<device>:<number>`), or `undefined`. */
export const offenerVorschlagVon = (b: Bestand, vorgangKennungText: string) =>
  b.protokoll.find((a) => a.status === 'vorschlag' && a.vorgang === vorgangKennungText);

/**
 * „Übernehmen“ of a fee run that became a proposal: the old numbers are not taken, the run is calculated
 * anew on the stock as it is now and written as a NEW transaction; then the old group is refused (a second
 * transaction, the next number). `kopf` is the head of the transaction that became the proposal.
 * Returns the two transactions in the order they must be sent; `neuerLauf` is `undefined` when there is
 * nothing left to book (everything booked meanwhile) — the old group is then only refused.
 */
export async function laufUebernehmen(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  kopf: Pick<VorgangKopf, 'geraet' | 'nr' | 'grund'>,
): Promise<{
  readonly neuerLauf?: FachErgebnis<{ readonly laufId: string; readonly gebucht: number }>;
  readonly verwerfen: FachErgebnis<Bestand>;
  readonly bestand: Bestand;
}> {
  const e = laufEinstellungAusGrund(kopf.grund);
  if (!e) throw new BestandFehler('Das ist kein Beitragslauf: nichts neu zu berechnen');
  const vorschlag = offenerVorschlagVon(b, vorgangKennung(kopf));
  if (!vorschlag) throw new BestandFehler('Der Vorschlag ist schon entschieden');
  let aktuell = b;
  let nr = ctx.nr;
  let neuerLauf: FachErgebnis<{ readonly laufId: string; readonly gebucht: number }> | undefined;
  try {
    neuerLauf = await beitragslaufVorgang({ ...ctx, nr }, aktuell, neu, e);
    aktuell = neuerLauf.bestand;
    nr += 1;
  } catch (err) {
    // nothing left to book: only refuse the old group
    if (!(err instanceof BestandFehler && /Schon gebucht/.test(err.message))) throw err;
  }
  const verwerfen = await vorschlagVerwerfenVorgang({ ...ctx, nr }, aktuell, vorschlag.id, true);
  return {
    ...(neuerLauf ? { neuerLauf } : {}),
    verwerfen,
    bestand: verwerfen.bestand,
  };
}

/**
 * Z6: the redaction of a person (Art. 17) as a transaction of kind `schwaerzen`: atomic, page
 * „Datenschutz“, the parts name the person's objects and fields (`schwaerzungsTeile`, no values). `bestand`
 * is the local view after it (the same `vorgangAnwenden` gives everywhere, without the mark that needs the
 * server day). Throws `BestandFehler` for an unknown person and when there is nothing to redact.
 */
export async function schwaerzenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  personId: string,
  grund: string,
): Promise<FachErgebnis<{ readonly teile: number }>> {
  const teile = schwaerzungsTeile(b, personId);
  if (teile.every((t) => t.typ === 'schwaerzen' && t.felder.length === 0))
    throw new BestandFehler('Bei dieser Person gibt es nichts zu schwärzen');
  const g = grund.trim();
  if (g.length === 0) throw new BestandFehler('Bitte einen Grund angeben');
  if (g.length > 300 || /\p{Cc}/u.test(g))
    throw new BestandFehler('Der Grund ist zu lang oder enthält Steuerzeichen');
  const vorgang = await vorgangErzeugen(
    {
      verein: ctx.verein,
      geraet: ctx.geraet,
      nr: ctx.nr,
      basis: ctx.basis,
      basisKette: ctx.basisKette,
      benutzer: ctx.benutzer,
      seite: SCHWAERZEN_SEITE,
      art: 'schwaerzen',
      atomar: true,
      geraetezeit: ctx.geraetezeit,
      grund: g,
      teile,
    },
    ctx.zufall,
  );
  const bestand = bestandSchwaerzen(b, zieleAus(teile), {
    benutzer: ctx.benutzer,
    am: ctx.geraetezeit,
  });
  return { vorgang, bestand, ergebnis: { teile: teile.length } };
}

// ---- family actions (Z5, familie) -----------------------------------------------------------------------

/**
 * The key of „this person gets a participation in a membership“ at its current point: the number of
 * participations the person has had so far. Two devices that put the same person into a membership (taking
 * in, re-hanging, splitting off) from the same state build the same key, so the later one in the server
 * order becomes a proposal; once the first is applied, the next one builds the next key — a person who left a
 * family may join another later.
 */
export function aufnahmeSchluessel(b: Bestand, personId: string): string {
  let n = 0;
  for (const o of b.objekte.values())
    if (o.art === 'teilnahme' && o.bezug.personId === personId) n++;
  return `${AUFNAHME_PRAEFIX}${personId}:${n}`;
}

/**
 * Key for admitting a second head: `haupt:<membership>:<n>`, n = participations of the membership that were
 * ever head. Two devices admitting a „haupt“ at once build the same key; the later one becomes a proposal.
 */
export function hauptSchluessel(b: Bestand, mitgliedschaftId: string): string {
  let n = 0;
  for (const o of b.objekte.values())
    if (
      o.art === 'teilnahme' &&
      o.bezug.mitgliedschaftId === mitgliedschaftId &&
      (o.felder.rolle ?? []).some((e) => e.wert === 'haupt')
    )
      n++;
  return `${HAUPT_PRAEFIX}${mitgliedschaftId}:${n}`;
}

/** Reads of the `rolle` of every participation the person has (so a move on another device is noticed). */
const teilnahmenVon = (b: Bestand, personId: string): Voraussetzung[] =>
  [...b.objekte.values()]
    .filter((o) => o.art === 'teilnahme' && o.bezug.personId === personId)
    .map((o) => o.id)
    .sort()
    .map((id) => leseVoraussetzung(b, id, 'rolle'));

/** Reads of every field present on the objects (their entries are copied or moved by the action). */
const alleFelder = (b: Bestand, ids: Iterable<string>): Voraussetzung[] =>
  [...new Set(ids)].sort().flatMap((id) =>
    Object.keys(b.objekte.get(id)?.felder ?? {})
      .sort()
      .map((f) => leseVoraussetzung(b, id, f)),
  );

/**
 * Takes a person into a family membership (an individual one becomes a family): all or nothing. Key: the
 * person's participation count (`aufnahmeSchluessel`) — two devices that take the same person into
 * different families (or the same one) at once leave the later one as a whole proposal. Reads: the
 * membership's kind and the `rolle` of every participation of the person.
 */
export function familieAufnehmenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  p: { mitgliedschaftId: string; personId: string; rolle: string; ab: Tag },
) {
  return vorgangAusAktion(ctx, b, (x, wer) => angehoerigenAufnehmen(x, neu, p, wer), {
    seite: 'mitglieder',
    atomar: true,
    eindeutig: (_a, _r, vorher) => [
      aufnahmeSchluessel(vorher, p.personId),
      ...(p.rolle === 'haupt' ? [hauptSchluessel(vorher, p.mitgliedschaftId)] : []),
    ],
    voraussetzungen: (vorher) => [
      leseVoraussetzung(vorher, p.mitgliedschaftId, 'art'),
      ...teilnahmenVon(vorher, p.personId),
    ],
  });
}

/**
 * A dependant leaves the family (the participation and the person's own fee assignments end): all or
 * nothing. Read: the participation's `rolle` — a move, a split-off, a head change or a leaving of the family
 * on another device makes this a proposal.
 */
export function familieEntfernenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  teilnahmeId: string,
  bis: Tag,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) => angehoerigenEntfernen(x, neu, teilnahmeId, bis, wer),
    {
      seite: 'mitglieder',
      atomar: true,
      voraussetzungen: (vorher) => [leseVoraussetzung(vorher, teilnahmeId, 'rolle')],
    },
  );
}

/**
 * A dependant splits off: the participation ends, an own membership with its own number begins, mandate and
 * fee assignments are copied: all or nothing. Keys: the new membership number (a later one in the server
 * order gets the next free number, „nummer-neu“) and the person's participation count. Reads: the
 * participation's `rolle` and every field of the mandates and fee assignments that are copied.
 */
export function familieAbtrennenVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  teilnahmeId: string,
  ab: Tag,
) {
  return vorgangAusAktion(ctx, b, (x, wer) => abtrennen(x, neu, teilnahmeId, ab, wer), {
    seite: 'mitglieder',
    atomar: true,
    eindeutig: (_a, r, vorher) => {
      const nummer = wertAm(
        r.bestand.objekte.get(r.neu.mitgliedschaftId)?.felder.mitgliedsnummer,
        ab,
      );
      return [
        ...(nummer === null ? [] : [EINDEUTIG.mitgliedsnummer(String(nummer))]),
        aufnahmeSchluessel(vorher, vorher.objekte.get(teilnahmeId)?.bezug.personId ?? ''),
      ];
    },
    voraussetzungen: (vorher, auf) => {
      const personId = vorher.objekte.get(teilnahmeId)?.bezug.personId ?? '';
      // copied: the person's mandates and the fee assignments the action ends (they are named by field parts)
      const geaendert = new Set(auf.teile.flatMap((t) => (t.typ === 'feld' ? [t.objektId] : [])));
      const quellen = [...vorher.objekte.values()]
        .filter(
          (o) =>
            (o.art === 'mandat' && o.bezug.personId === personId) ||
            (o.art === 'beitragszuordnung' && geaendert.has(o.id)),
        )
        .map((o) => o.id);
      return [leseVoraussetzung(vorher, teilnahmeId, 'rolle'), ...alleFelder(vorher, quellen)];
    },
  });
}

/** What the head change takes. `austreten`: the former head also leaves the membership on that day. */
export interface HauptmitgliedWechsel {
  readonly mitgliedschaftId: string;
  readonly neuePersonId: string;
  readonly ab: Tag;
  readonly alteRolle?: string;
  readonly vermerk?: ZahlerwechselVermerk;
  readonly austreten?: boolean;
}

/**
 * The head of a membership changes (or leaves, `austreten`): all or nothing. Reads: the `rolle` of the
 * former and of the new head, the payer and the payer note of the membership — so two head changes at once
 * never give two heads: the later one sees the former head changed and becomes a proposal. The result
 * carries the hints about the payer and the mandate (`hinweise`).
 */
export function hauptmitgliedWechselnVorgang(
  ctx: VorgangKontext,
  b: Bestand,
  neu: Kennungen,
  p: HauptmitgliedWechsel,
) {
  return vorgangAusAktion(
    ctx,
    b,
    (x, wer) =>
      p.austreten
        ? hauptmitgliedAustreten(x, neu, p.mitgliedschaftId, p.neuePersonId, p.ab, wer, p.vermerk)
        : hauptmitgliedWechseln(
            x,
            neu,
            p.mitgliedschaftId,
            p.neuePersonId,
            p.ab,
            wer,
            p.alteRolle,
            p.vermerk,
          ),
    {
      seite: 'mitglieder',
      atomar: true,
      voraussetzungen: (vorher) => {
        const alle = teilnahmenAm(vorher, p.mitgliedschaftId, p.ab);
        const ids = [
          alle.find((t) => wertAm(t.felder.rolle, p.ab) === 'haupt')?.id,
          alle.find((t) => t.bezug.personId === p.neuePersonId)?.id,
        ].filter((id): id is string => id !== undefined);
        return [
          ...[...new Set(ids)].sort().map((id) => leseVoraussetzung(vorher, id, 'rolle')),
          leseVoraussetzung(vorher, p.mitgliedschaftId, 'zahlerPersonId'),
          leseVoraussetzung(vorher, p.mitgliedschaftId, 'zahlerwechselVermerk'),
        ];
      },
    },
  );
}
