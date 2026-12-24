// Family memberships (the owner 19.11.2026): dependants belong to the head's membership and have
// no SEPA mandate of their own — one fee, one payer. A dependant can **split off**: the participation
// ends, an own membership begins (own fee, own bank account and mandate). Everything runs through
// `aendern`, so every step is in the log with the field before and after.
import { endenAm, neuerWertAb, teilenAm } from './bearbeiten';
import { beitragszuordnungBeenden, inKraftAm } from './beitraege';
import { naechsteMitgliedsnummer } from './mitglied';
import { aendern, BestandFehler, objektAnlegen, type Wer } from './bestand';
import { eintragAm, wertAm } from './eintraege';
import {
  ZAHLERWECHSEL_VERMERKE,
  type Bestaetigung,
  type ZahlerwechselVermerk,
} from './kontoinhaber';
import type { Bestand, Eintrag, Feld, Objekt, Tag, Wert } from './typen';

/** Gives every new change and object a fresh id (`crypto.randomUUID` in the app, a counter in tests). */
export type Kennungen = () => string;

const wertText = (w: Wert | undefined) => (w === null || w === undefined ? '' : String(w));

/** A person's name for a hint: first and last name on the day, the id if the person has no name. */
export function namePerson(b: Bestand, personId: string, tag: Tag): string {
  const p = b.objekte.get(personId);
  const namen = [
    wertText(wertAm(p?.felder.vorname, tag)),
    wertText(wertAm(p?.felder.nachname, tag)),
  ]
    .map((x) => x.trim())
    .filter((x) => x !== '');
  return namen.length > 0 ? namen.join(' ') : personId;
}

function eintrag(wert: Wert, ab: Tag | undefined, wer: Wer): Eintrag {
  return {
    wert,
    ...(ab ? { gueltigAb: ab } : {}),
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  };
}

function setzen(
  b: Bestand,
  neu: Kennungen,
  objektId: string,
  feld: string,
  wert: Wert,
  ab: Tag | undefined,
  wer: Wer,
): Bestand {
  return aendern(b, `fam-${neu()}`, objektId, feld, [eintrag(wert, ab, wer)], wer);
}

function objekt(b: Bestand, id: string): Objekt {
  const o = b.objekte.get(id);
  if (!o) throw new BestandFehler(`Objekt ${id} unbekannt`);
  return o;
}

const tagDavor = (t: Tag) => {
  const d = new Date(`${t}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

const nummernSchluessel = (n: string) => (/^\d+$/.test(n) ? BigInt(n).toString() : n);

/** Does a membership carry this number (any entry, or as its SPG number; leading zeros ignored)? */
function mitgliedsnummerVergeben(b: Bestand, nummer: string): boolean {
  const k = nummernSchluessel(nummer.trim());
  for (const o of b.objekte.values()) {
    if (o.art !== 'mitgliedschaft') continue;
    if (o.bezug.spgMitgliedId && nummernSchluessel(o.bezug.spgMitgliedId.trim()) === k) return true;
    for (const e of o.felder.mitgliedsnummer ?? [])
      if (e.wert !== null && nummernSchluessel(String(e.wert).trim()) === k) return true;
  }
  return false;
}

/**
 * A new role from a day on that keeps a planned end of the role valid on that day (MIT-12: a removal
 * already noted for 31.12. is not lifted by a head change before it).
 */
function rolleAb(feld: Feld, rolle: string, ab: Tag, wer: Wer): Feld {
  const ende = eintragAm(feld, ab)?.gueltigBis;
  const nachher = neuerWertAb(feld, rolle, ab, wer);
  if (ende === undefined) return nachher;
  return nachher.map((e) =>
    e.gueltigAb === ab && (e.gueltigBis === undefined || e.gueltigBis > ende)
      ? { ...e, gueltigBis: ende }
      : e,
  );
}

/** The participations of a membership that apply on the day. */
export function teilnahmenAm(b: Bestand, mitgliedschaftId: string, tag: Tag): Objekt[] {
  return [...b.objekte.values()].filter(
    (o) =>
      o.art === 'teilnahme' &&
      o.bezug.mitgliedschaftId === mitgliedschaftId &&
      wertAm(o.felder.rolle, tag) !== null,
  );
}

/** Is a participation still open after this day (so that ending it on that day changes something)? */
const offenNach = (t: Objekt, tag: Tag) =>
  (t.felder.rolle ?? []).some((e) => e.gueltigBis === undefined || e.gueltigBis > tag);

/** The fee assignments that are the person's own inside a membership and in force on the day. */
function eigeneZuordnungen(b: Bestand, mitgliedschaftId: string, personId: string, tag: Tag) {
  return [...b.objekte.values()].filter(
    (o) =>
      o.art === 'beitragszuordnung' &&
      o.bezug.mitgliedschaftId === mitgliedschaftId &&
      o.bezug.personId === personId &&
      inKraftAm(o, tag),
  );
}

/** Ends those fee assignments on a day (last day in force); the history stays. */
function zuordnungenBeenden(
  b: Bestand,
  neu: Kennungen,
  zuordnungen: readonly Objekt[],
  bis: Tag,
  wer: Wer,
): Bestand {
  let r = b;
  for (const z of zuordnungen) r = beitragszuordnungBeenden(r, neu, z.id, bis, wer);
  return r;
}

/** The last day in force of an assignment as planned on `tag`; `undefined` when no end is planned. */
function geplantesEnde(z: Objekt, tag: Tag): Tag | undefined {
  return z.felder.gueltig ? eintragAm(z.felder.gueltig, tag)?.gueltigBis : undefined;
}

/**
 * Moves fee assignments (in force the day before `ab`) to another membership or person (`bezug` replaces
 * parts of the reference): a copy applies from `ab` on and keeps a planned end; the original ends the day
 * before, so nobody is charged twice (the history stays). The copy names its original
 * (`bezug.uebernommenVon`), so the fee run sees what was booked for it. An assignment that ends anyway
 * before `ab` is left as it is.
 */
export function zuordnungenMitnehmen(
  b: Bestand,
  neu: Kennungen,
  zuordnungen: readonly Objekt[],
  bezug: { readonly mitgliedschaftId?: string; readonly personId?: string },
  ab: Tag,
  wer: Wer,
): Bestand {
  const davor = tagDavor(ab);
  let r = b;
  for (const z of zuordnungen) {
    const ende = geplantesEnde(z, davor);
    if (ende !== undefined && ende < ab) continue;
    const id = `beitragszuordnung:${neu()}`;
    r = objektAnlegen(r, id, 'beitragszuordnung', { ...z.bezug, ...bezug, uebernommenVon: z.id });
    r = kopieren(r, neu, z, id, wer, ['gueltig']);
    const gueltig: Eintrag = { ...eintrag(true, ab, wer), ...(ende ? { gueltigBis: ende } : {}) };
    r = aendern(r, `fam-${neu()}`, id, 'gueltig', [gueltig], wer);
    r = beitragszuordnungBeenden(r, neu, z.id, davor, wer);
  }
  return r;
}

/** Takes a person into a membership from a day on; an individual membership becomes a family. */
export function angehoerigenAufnehmen(
  b: Bestand,
  neu: Kennungen,
  p: { mitgliedschaftId: string; personId: string; rolle: string; ab: Tag },
  wer: Wer,
): Bestand {
  const m = objekt(b, p.mitgliedschaftId);
  if (m.art !== 'mitgliedschaft') throw new BestandFehler('Keine Mitgliedschaft');
  if (objekt(b, p.personId).art !== 'person') throw new BestandFehler('Keine Person');
  if (!p.rolle) throw new BestandFehler('Rolle fehlt');
  if (
    p.rolle === 'haupt' &&
    teilnahmenAm(b, p.mitgliedschaftId, p.ab).some((x) => wertAm(x.felder.rolle, p.ab) === 'haupt')
  )
    throw new BestandFehler('Die Mitgliedschaft hat schon ein Hauptmitglied – erst wechseln');
  const schon = teilnahmenAm(b, p.mitgliedschaftId, p.ab).some(
    (t) => t.bezug.personId === p.personId,
  );
  if (schon) throw new BestandFehler('Die Person gehört schon zu dieser Mitgliedschaft');
  const id = `teilnahme:${neu()}`;
  let r = objektAnlegen(b, id, 'teilnahme', {
    mitgliedschaftId: p.mitgliedschaftId,
    personId: p.personId,
  });
  r = setzen(r, neu, id, 'rolle', p.rolle, p.ab, wer);
  if (wertAm(m.felder.art, p.ab) !== 'familie') {
    const alt = m.felder.art ?? [];
    // an entry that begins exactly on that day (a membership just created) is corrected, not split
    const gleichTag = alt.some((e) => e.gueltigAb === p.ab);
    const bisher = alt.map((e) =>
      e.gueltigAb === p.ab
        ? { ...e, wert: 'familie', erfasstAm: wer.am }
        : e.gueltigAb !== undefined && e.gueltigAb > p.ab
          ? e
          : e.gueltigBis === undefined || e.gueltigBis >= p.ab
            ? { ...e, gueltigBis: tagDavor(p.ab) }
            : e,
    );
    r = aendern(
      r,
      `fam-${neu()}`,
      p.mitgliedschaftId,
      'art',
      gleichTag ? bisher : [...bisher, eintrag('familie', p.ab, wer)],
      wer,
    );
  }
  return r;
}

/**
 * A participation must not end before a planned head period of the person: ending leaves out what starts
 * later, so the family would have no head from that day, while the payer still names the person. Nor may
 * somebody else become head before it: the planned entry would stay, so the family would have two heads.
 */
function keinWechselVorgemerkt(b: Bestand, t: Objekt, letzterTag: Tag): void {
  const ab = (t.felder.rolle ?? [])
    .map((e) => (e.wert === 'haupt' ? (e.gueltigAb ?? '') : ''))
    .filter((x) => x > letzterTag)
    .sort()[0];
  if (ab === undefined) return;
  const tag = ab.split('-').reverse().join('.');
  throw new BestandFehler(
    `${namePerson(b, t.bezug.personId ?? '', ab)} ist ab dem ${tag} als Hauptmitglied vorgemerkt. Erst mit „Hauptmitglied wechseln …“ zum ${tag} ein anderes Hauptmitglied bestimmen.`,
  );
}

/** A dependant leaves the family on a day (last day of the participation); the head cannot be removed. */
export function angehoerigenEntfernen(
  b: Bestand,
  neu: Kennungen,
  teilnahmeId: string,
  bis: Tag,
  wer: Wer,
): Bestand {
  const t = objekt(b, teilnahmeId);
  if (t.art !== 'teilnahme') throw new BestandFehler('Keine Teilnahme');
  if (wertText(wertAm(t.felder.rolle, bis)) === 'haupt')
    throw new BestandFehler('Das Hauptmitglied bleibt in seiner Mitgliedschaft');
  if (!offenNach(t, bis)) throw new BestandFehler('Die Teilnahme ist an diesem Tag schon beendet');
  keinWechselVorgemerkt(b, t, bis);
  const nachher = endenAm(t.felder.rolle ?? [], bis, wer);
  const r = aendern(b, `fam-${neu()}`, teilnahmeId, 'rolle', nachher, wer);
  // the person's own fee assignments in the family end with the participation
  return zuordnungenBeenden(
    r,
    neu,
    eigeneZuordnungen(r, t.bezug.mitgliedschaftId ?? '', t.bezug.personId ?? '', bis),
    bis,
    wer,
  );
}

/** Fields copied (entries as they are) from one object to a new one, each as its own logged change. */
function kopieren(
  b: Bestand,
  neu: Kennungen,
  von: Objekt,
  nach: string,
  wer: Wer,
  ausser: readonly string[] = [],
): Bestand {
  let r = b;
  for (const [feld, eintraege] of Object.entries(von.felder)) {
    if (ausser.includes(feld)) continue;
    r = aendern(r, `fam-${neu()}`, nach, feld, eintraege, wer);
  }
  return r;
}

export interface Abtrennung {
  readonly mitgliedschaftId: string;
  readonly teilnahmeId: string;
}

/**
 * A dependant splits off from the family membership on a day: the participation ends the day before, an
 * own membership (the person's own number, entry on that day, the person as payer) begins. The
 * dependant's own bank account stays; its SEPA mandate and fee assignments are carried over to the new
 * membership as copies (the originals stay in the history).
 */
export function abtrennen(
  b: Bestand,
  neu: Kennungen,
  teilnahmeId: string,
  ab: Tag,
  wer: Wer,
): { readonly bestand: Bestand; readonly neu: Abtrennung } {
  const t = objekt(b, teilnahmeId);
  if (t.art !== 'teilnahme') throw new BestandFehler('Keine Teilnahme');
  const personId = t.bezug.personId ?? '';
  const alt = t.bezug.mitgliedschaftId ?? '';
  const davor = tagDavor(ab);
  const rolle = wertText(wertAm(t.felder.rolle, davor));
  if (rolle === '') throw new BestandFehler('Die Person gehört an diesem Tag nicht zur Familie');
  if (rolle === 'haupt') throw new BestandFehler('Das Hauptmitglied kann sich nicht abtrennen');
  if (!offenNach(t, davor))
    throw new BestandFehler('Die Teilnahme ist an diesem Tag schon beendet');
  keinWechselVorgemerkt(b, t, davor);
  const person = objekt(b, personId);

  let r = aendern(
    b,
    `fam-${neu()}`,
    teilnahmeId,
    'rolle',
    endenAm(t.felder.rolle ?? [], davor, wer),
    wer,
  );
  // the person keeps the SPG number unless a membership carries it already (a second split, or the
  // family's number equals the former head's, MIT-10); otherwise the next free number
  const frei = (n: string) => n !== '' && !mitgliedsnummerVergeben(r, n);
  const spgNummer = frei(person.bezug.spgMitgliedId ?? '')
    ? (person.bezug.spgMitgliedId ?? '')
    : '';
  const nummer = spgNummer || naechsteMitgliedsnummer(r);
  const mid = `mitgliedschaft:abgetrennt:${neu()}`;
  r = objektAnlegen(r, mid, 'mitgliedschaft', spgNummer ? { spgMitgliedId: spgNummer } : {});
  r = setzen(r, neu, mid, 'mitgliedsnummer', nummer, undefined, wer);
  r = setzen(r, neu, mid, 'art', 'einzel', ab, wer);
  r = setzen(r, neu, mid, 'eintritt', ab, ab, wer);
  r = setzen(r, neu, mid, 'zahlerPersonId', personId, ab, wer);
  const tid = `teilnahme:${neu()}`;
  r = objektAnlegen(r, tid, 'teilnahme', { mitgliedschaftId: mid, personId });
  r = setzen(r, neu, tid, 'rolle', 'haupt', ab, wer);

  const alle = [...b.objekte.values()];
  // the dependant's own mandates (they hang on their bank account, not on the family): only those with a
  // reference valid the day before move; the original's reference ends that day, so the reference stays
  // unique (MIT-15) and a second split copies only the current mandate. The reference is split at `ab`:
  // the copy carries it only from that day (a split recorded ahead never shows it twice, R5A-3), a
  // change already scheduled after the split goes with the copy (R5A-2), and a reference that already
  // ends the day before is left as it is and not copied (R5A-1)
  for (const m of alle.filter((o) => o.art === 'mandat' && o.bezug.personId === personId)) {
    if (wertText(wertAm(m.felder.referenz, davor)).trim() === '') continue;
    const teile = teilenAm(m.felder.referenz ?? [], ab, wer);
    if (teile.ab.length === 0) continue;
    const id = `mandat:${neu()}`;
    r = objektAnlegen(r, id, 'mandat', { ...m.bezug, mitgliedschaftId: mid });
    r = kopieren(r, neu, m, id, wer, ['referenz']);
    r = aendern(r, `fam-${neu()}`, id, 'referenz', teile.ab, wer);
    if (teile.bisGeaendert) r = aendern(r, `fam-${neu()}`, m.id, 'referenz', teile.bis, wer);
  }
  // fee assignments that were the dependant's own inside the family
  r = zuordnungenMitnehmen(
    r,
    neu,
    eigeneZuordnungen(r, alt, personId, davor),
    { mitgliedschaftId: mid },
    ab,
    wer,
  );
  return { bestand: r, neu: { mitgliedschaftId: mid, teilnahmeId: tid } };
}

/**
 * Re-hangs a dependant from one membership to another (e.g. the children to the separated wife): the
 * participation in the old membership ends the day before `ab`, a new one begins in the target on `ab`
 * (role kept unless `rolle` is given; the target becomes a family). The head cannot be re-hung — change
 * the head first (`hauptmitgliedWechseln`).
 */
export function umhaengen(
  b: Bestand,
  neu: Kennungen,
  teilnahmeId: string,
  zielMitgliedschaftId: string,
  ab: Tag,
  rolle: string | undefined,
  wer: Wer,
): { readonly bestand: Bestand; readonly teilnahmeId: string } {
  const t = objekt(b, teilnahmeId);
  if (t.art !== 'teilnahme') throw new BestandFehler('Keine Teilnahme');
  const quelle = t.bezug.mitgliedschaftId ?? '';
  const personId = t.bezug.personId ?? '';
  if (quelle === zielMitgliedschaftId)
    throw new BestandFehler('Die Person gehört schon zu dieser Mitgliedschaft');
  const davor = tagDavor(ab);
  const alteRolle = wertText(wertAm(t.felder.rolle, davor));
  if (alteRolle === '')
    throw new BestandFehler('Die Person gehört an diesem Tag nicht zur Familie');
  if (alteRolle === 'haupt')
    throw new BestandFehler('Das Hauptmitglied kann nicht umgehängt werden – erst wechseln');
  if (rolle === 'haupt') throw new BestandFehler('Die Rolle „haupt“ kann nicht vergeben werden');
  const ziel = objekt(b, zielMitgliedschaftId);
  if (ziel.art !== 'mitgliedschaft') throw new BestandFehler('Keine Mitgliedschaft');
  // the leaving and the deletion as recorded today
  const heute = wer.am.slice(0, 10);
  const austritt = wertText(wertAm(ziel.felder.austritt, heute));
  if ((austritt !== '' && austritt < ab) || wertText(wertAm(ziel.felder.geloescht, heute)) !== '')
    throw new BestandFehler('Die Zielmitgliedschaft ist an diesem Tag beendet');
  if (
    !teilnahmenAm(b, zielMitgliedschaftId, ab).some((x) => wertAm(x.felder.rolle, ab) === 'haupt')
  )
    throw new BestandFehler('Die Zielmitgliedschaft hat an diesem Tag kein Hauptmitglied');
  if (!offenNach(t, davor))
    throw new BestandFehler('Die Teilnahme ist an diesem Tag schon beendet');
  keinWechselVorgemerkt(b, t, davor);
  const nachher = endenAm(t.felder.rolle ?? [], davor, wer);
  let r = aendern(b, `fam-${neu()}`, teilnahmeId, 'rolle', nachher, wer);
  // the person's own fee assignments move with them
  r = zuordnungenMitnehmen(
    r,
    neu,
    eigeneZuordnungen(r, quelle, personId, davor),
    { mitgliedschaftId: zielMitgliedschaftId },
    ab,
    wer,
  );
  const vorher = new Set(r.objekte.keys());
  const fertig = angehoerigenAufnehmen(
    r,
    neu,
    { mitgliedschaftId: zielMitgliedschaftId, personId, rolle: rolle || alteRolle, ab },
    wer,
  );
  const neueId = [...fertig.objekte.keys()].find((k) => !vorher.has(k)) ?? '';
  return { bestand: fertig, teilnahmeId: neueId };
}

/**
 * Does a payer change to `neuePersonId` on `ab` need the user's confirmation? Yes when the payer really
 * changes and the membership has a mandate (it belongs to the old payer's account).
 */
export function zahlerwechselAbfrage(
  b: Bestand,
  mitgliedschaftId: string,
  neuePersonId: string,
  ab: Tag,
): Bestaetigung | undefined {
  const m = objekt(b, mitgliedschaftId);
  const zahlerAlt =
    wertText(wertAm(m.felder.zahlerPersonId, ab)) ||
    (teilnahmenAm(b, mitgliedschaftId, ab).find((x) => wertAm(x.felder.rolle, ab) === 'haupt')
      ?.bezug.personId ??
      '');
  if (zahlerAlt === neuePersonId) return undefined;
  const hatMandat = [...b.objekte.values()].some(
    (o) => o.art === 'mandat' && o.bezug.mitgliedschaftId === mitgliedschaftId,
  );
  if (!hatMandat) return undefined;
  const a = namePerson(b, zahlerAlt, ab);
  const n = namePerson(b, neuePersonId, ab);
  return {
    text: `Das Konto lautet auf ${a}. Bestätigen: Konto lautet auch auf ${n} / neues Mandat wird eingeholt`,
    optionen: [...ZAHLERWECHSEL_VERMERKE],
  };
}

/**
 * The head of a membership changes on a day: the new person (must be a participant) becomes `haupt`, the
 * former head gets `rolle` (default `partner`), and the payer (`zahlerPersonId`) changes with them. Bank
 * account and mandate stay at the membership; the mandate belongs to the old payer, hence the hints.
 */
export function hauptmitgliedWechseln(
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  neuePersonId: string,
  ab: Tag,
  wer: Wer,
  alteRolle = 'partner',
  vermerk?: ZahlerwechselVermerk,
): {
  readonly bestand: Bestand;
  readonly hinweise: string[];
  /** Set while the user has not confirmed (no `vermerk` given): the UI asks before the change. */
  readonly bestaetigungNoetig?: Bestaetigung;
} {
  const m = objekt(b, mitgliedschaftId);
  if (m.art !== 'mitgliedschaft') throw new BestandFehler('Keine Mitgliedschaft');
  if (alteRolle === 'haupt' || alteRolle === '')
    throw new BestandFehler('Ungültige Rolle für das bisherige Hauptmitglied');
  const alle = teilnahmenAm(b, mitgliedschaftId, ab);
  const alt = alle.find((x) => wertAm(x.felder.rolle, ab) === 'haupt');
  const neuT = alle.find((x) => x.bezug.personId === neuePersonId);
  if (!neuT)
    throw new BestandFehler('Die Person gehört an diesem Tag nicht zu dieser Mitgliedschaft');
  if (!alt) throw new BestandFehler('Die Mitgliedschaft hat an diesem Tag kein Hauptmitglied');
  if (alt.id === neuT.id) throw new BestandFehler('Die Person ist schon Hauptmitglied');
  // a change planned on `ab` itself is redirected; one for a later day has to be settled first
  for (const t of b.objekte.values())
    if (
      t.art === 'teilnahme' &&
      t.bezug.mitgliedschaftId === mitgliedschaftId &&
      t.bezug.personId !== neuePersonId
    )
      keinWechselVorgemerkt(b, t, ab);
  let r = aendern(
    b,
    `fam-${neu()}`,
    neuT.id,
    'rolle',
    rolleAb(neuT.felder.rolle ?? [], 'haupt', ab, wer),
    wer,
  );
  r = aendern(
    r,
    `fam-${neu()}`,
    alt.id,
    'rolle',
    rolleAb(alt.felder.rolle ?? [], alteRolle, ab, wer),
    wer,
  );
  const hinweise: string[] = [];
  const endeHinweise: string[] = [];
  const endeNeu = eintragAm(neuT.felder.rolle ?? [], ab)?.gueltigBis;
  if (endeNeu !== undefined)
    endeHinweise.push(
      `${namePerson(b, neuePersonId, ab)} scheidet am ${endeNeu.slice(8, 10)}.${endeNeu.slice(5, 7)}.${endeNeu.slice(0, 4)} aus der Mitgliedschaft aus (schon vorgemerkt). Danach hat sie kein Hauptmitglied; bitte rechtzeitig wechseln.`,
    );
  const abfrage = zahlerwechselAbfrage(b, mitgliedschaftId, neuePersonId, ab);
  const altePerson = alt.bezug.personId ?? '';
  const zahlerAlt = wertText(wertAm(m.felder.zahlerPersonId, ab));
  if (zahlerAlt !== neuePersonId) {
    r = aendern(
      r,
      `fam-${neu()}`,
      mitgliedschaftId,
      'zahlerPersonId',
      neuerWertAb(m.felder.zahlerPersonId ?? [], neuePersonId, ab, wer),
      wer,
    );
    // the mandate belongs to the old payer's account: a hint only when the membership has one
    const hatMandat = [...b.objekte.values()].some(
      (o) => o.art === 'mandat' && o.bezug.mitgliedschaftId === mitgliedschaftId,
    );
    if (hatMandat) {
      const von = zahlerAlt || altePerson;
      const a = namePerson(b, von, ab);
      hinweise.push(
        `Der Zahler wechselt von ${a} zu ${namePerson(b, neuePersonId, ab)}. Das SEPA-Mandat gehört zum Konto von ${a}. Bitte prüfen, ob das Konto auf beide lautet; sonst ein neues Mandat einholen.`,
      );
    }
  }
  if (abfrage && vermerk !== undefined) {
    // confirmed: the note replaces the hint
    r = aendern(
      r,
      `fam-${neu()}`,
      mitgliedschaftId,
      'zahlerwechselVermerk',
      neuerWertAb(objekt(r, mitgliedschaftId).felder.zahlerwechselVermerk ?? [], vermerk, ab, wer),
      wer,
    );
    return { bestand: r, hinweise: endeHinweise };
  }
  const gesamt = [...endeHinweise, ...hinweise];
  return abfrage
    ? { bestand: r, hinweise: gesamt, bestaetigungNoetig: abfrage }
    : { bestand: r, hinweise: gesamt };
}

/**
 * The head leaves (or dissolves the family) on a day: first the head changes to `neuesHauptId` on that
 * day, then the former head's participation ends (that day is its last, like `angehoerigenEntfernen`).
 */
export function hauptmitgliedAustreten(
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  neuesHauptId: string,
  austritt: Tag,
  wer: Wer,
  vermerk?: ZahlerwechselVermerk,
): ReturnType<typeof hauptmitgliedWechseln> {
  const alt = teilnahmenAm(b, mitgliedschaftId, austritt).find(
    (x) => wertAm(x.felder.rolle, austritt) === 'haupt',
  );
  if (!alt) throw new BestandFehler('Die Mitgliedschaft hat an diesem Tag kein Hauptmitglied');
  keinWechselVorgemerkt(b, alt, austritt);
  const w = hauptmitgliedWechseln(
    b,
    neu,
    mitgliedschaftId,
    neuesHauptId,
    austritt,
    wer,
    'partner',
    vermerk,
  );
  const altNeu = objekt(w.bestand, alt.id);
  const r = aendern(
    w.bestand,
    `fam-${neu()}`,
    alt.id,
    'rolle',
    endenAm(altNeu.felder.rolle ?? [], austritt, wer),
    wer,
  );
  return { ...w, bestand: r };
}

export type { Feld };
