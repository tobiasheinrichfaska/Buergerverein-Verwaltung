// Deletion concept after leaving: which people left so long ago that their personal data may go,
// and anonymising a person. Technical help for the club, not legal advice: tax and commercial retention
// periods (e.g. for the fee account and donation receipts) come first.
//
// Anonymising does NOT delete anything: personal fields get a new, empty entry from the day on. The change
// log still holds the old values (`vorher` of every earlier change) and so do the old entries inside the
// field lists.
import { eintragErsetzen, neuerWertAb } from '../modell/bearbeiten';
import { aendern, BestandFehler, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import type { Kennungen } from '../modell/familie';
import type { Bestand, Feld, Objekt, Tag, Wert } from '../modell/typen';
import { dokumentEntfernen, dokumentzeile } from '../dokumente/dokumente';
import { inKraftAm } from '../modell/beitraege';
import { mitgliederliste } from '../ansichten/mitgliederliste';
import { EINSTELLUNGEN_ID } from '../modell/einstellungen';

export const STANDARD_FRIST_JAHRE = 10;
const FELD_AUFBEWAHRUNG = 'aufbewahrungJahre';

/**
 * Retention period in whole years after leaving, from the setting `aufbewahrungJahre` (1–30) on a day.
 * Anything else that is stored (wrong type, not a whole number, out of range) gives the default 10.
 */
export function aufbewahrungJahre(b: Bestand, tag: Tag): number {
  const w = wertAm(b.objekte.get(EINSTELLUNGEN_ID)?.felder[FELD_AUFBEWAHRUNG], tag);
  return typeof w === 'number' && Number.isInteger(w) && w >= 1 && w <= 30
    ? w
    : STANDARD_FRIST_JAHRE;
}

export const ANONYM = 'Anonymisiert';
export const FELD_ANONYMISIERT = 'anonymisiertAm';

export const FRIST_HINWEIS =
  'Technische Hilfe, keine Rechtsberatung: Aufbewahrungsfristen (z. B. steuerrechtlich für Buchungen und ' +
  'Spendenbescheinigungen) gehen vor. Die Frist wird ab dem Austritt gezählt (bei einer in SPG gelöschten Mitgliedschaft ohne Austritt ab dem Tag der Übernahme); prüfen Sie vor dem ' +
  'Anonymisieren, ob für die Person noch etwas aufzubewahren ist.';

export interface Loeschkandidat {
  readonly personId: string;
  readonly name: string;
  /** Latest day any of the person's memberships ended. */
  readonly letzterAustritt: Tag;
}

/** `JJJJ-MM-TT` plus whole years (29 February → 28 February in a non-leap year). */
export function tagPlusJahre(tag: Tag, jahre: number): Tag {
  const j = Number(tag.slice(0, 4)) + jahre;
  const m = tag.slice(5, 7);
  let d = tag.slice(8, 10);
  if (m === '02' && d === '29') {
    const schalt = (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
    if (!schalt) d = '28';
  }
  return `${String(j).padStart(4, '0')}-${m}-${d}`;
}

const t = (w: Wert | undefined) => (w === null || w === undefined ? '' : String(w));

/** The day the deletion mark of a membership that applies on `tag` was recorded in the app (latest such entry). */
function geloeschtUebernommenAm(m: Objekt | undefined, tag: Tag): Tag | undefined {
  const tage = (m?.felder.geloescht ?? [])
    .filter(
      (e) =>
        t(e.wert) !== '' &&
        e.geschwaerzt !== true &&
        (e.gueltigAb === undefined || e.gueltigAb <= tag) &&
        (e.gueltigBis === undefined || e.gueltigBis >= tag),
    )
    .map((e) => e.erfasstAm.slice(0, 10))
    .filter(istTag)
    .sort();
  return tage.at(-1);
}

/** The day a person's participation ended: the membership's leaving day, else the end of their role. */
function endeDerTeilnahme(b: Bestand, teilnahme: Objekt, tag: Tag): Tag | undefined {
  const m = b.objekte.get(teilnahme.bezug.mitgliedschaftId ?? '');
  // only the leaving day that applies on `tag` counts (a withdrawn exit has ended)
  const gilt = t(wertAm(m?.felder.austritt ?? [], tag));
  if (istTag(gilt)) return gilt;
  // owner decision 7 (MIT-14): a membership deleted in SPG without a leaving day ends on the day the app took
  // the deletion over (the day it was recorded here)
  const uebernahme = geloeschtUebernommenAm(m, tag);
  if (uebernahme !== undefined) return uebernahme;
  const rolle = teilnahme.felder.rolle ?? [];
  if (rolle.length > 0 && rolle.every((e) => e.gueltigBis !== undefined))
    return rolle
      .map((e) => e.gueltigBis as Tag)
      .sort()
      .at(-1);
  return undefined;
}

const istAnonymisiert = (p: Objekt) => (p.felder[FELD_ANONYMISIERT] ?? []).length > 0;

/**
 * The running memberships (not left, not deleted on `tag`) a person pays for, today or from a later day,
 * with their numbers. Such a person is still needed for collections and letters.
 */
function zahltNoch(b: Bestand, personId: string, tag: Tag): string[] {
  const aus: string[] = [];
  for (const m of b.objekte.values()) {
    if (m.art !== 'mitgliedschaft') continue;
    const zahler = m.felder.zahlerPersonId ?? [];
    const zahlt =
      t(wertAm(zahler, tag)) === personId ||
      zahler.some((e) => (e.gueltigAb ?? '') > tag && e.wert === personId);
    if (!zahlt) continue;
    const austritt = t(wertAm(m.felder.austritt ?? [], tag));
    if (istTag(austritt) && austritt < tag) continue;
    if (geloeschtUebernommenAm(m, tag) !== undefined) continue;
    aus.push(t(wertAm(m.felder.mitgliedsnummer, tag)) || '(ohne Nummer)');
  }
  return aus;
}

/**
 * People who left more than `fristJahre` years before `tag` (every membership of theirs has ended and the
 * latest end + the period lies before `tag`). Not already anonymised, and not the payer of a running
 * membership. Sorted by name.
 */
export function loeschkandidaten(
  b: Bestand,
  tag: Tag,
  fristJahre: number = STANDARD_FRIST_JAHRE,
): Loeschkandidat[] {
  if (!istTag(tag)) throw new BestandFehler('Der Tag ist kein echter Tag');
  if (!Number.isInteger(fristJahre) || fristJahre < 0)
    throw new BestandFehler('Die Frist muss eine ganze Zahl von Jahren ab 0 sein');
  const enden = new Map<string, (Tag | undefined)[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'teilnahme' || !o.bezug.personId) continue;
    enden.set(o.bezug.personId, [
      ...(enden.get(o.bezug.personId) ?? []),
      endeDerTeilnahme(b, o, tag),
    ]);
  }
  const aus: Loeschkandidat[] = [];
  for (const [personId, liste] of enden) {
    const p = b.objekte.get(personId);
    if (p?.art !== 'person' || istAnonymisiert(p)) continue;
    if (liste.some((x) => x === undefined)) continue;
    if (zahltNoch(b, personId, tag).length > 0) continue;
    const letzter = (liste as Tag[]).sort().at(-1) as Tag;
    if (tagPlusJahre(letzter, fristJahre) >= tag) continue;
    const name = [t(wertAm(p.felder.vorname, tag)), t(wertAm(p.felder.nachname, tag))]
      .filter(Boolean)
      .join(' ');
    aus.push({
      personId,
      name: name || p.bezug.spgMitgliedId || personId,
      letzterAustritt: letzter,
    });
  }
  return aus.sort(
    (x, y) => x.name.localeCompare(y.name, 'de') || x.personId.localeCompare(y.personId),
  );
}

export interface PersonOhneTeilnahme {
  readonly personId: string;
  readonly name: string;
  /** Why the person is stored at all (German, for the page). */
  readonly gruende: readonly string[];
}

/**
 * People who never take part in a membership (only payer, account holder, a merged duplicate …): the
 * deletion candidates cannot count a period for them, so they are listed apart for a look by hand (MIT-14).
 * Not already anonymised. Sorted by name.
 */
export function personenOhneTeilnahme(b: Bestand, tag: Tag): PersonOhneTeilnahme[] {
  const mitTeilnahme = new Set<string>();
  const zahler = new Set<string>();
  const kontoinhaber = new Set<string>();
  for (const o of b.objekte.values()) {
    if (o.art === 'teilnahme' && o.bezug.personId) mitTeilnahme.add(o.bezug.personId);
    if (o.art === 'mitgliedschaft')
      for (const e of o.felder.zahlerPersonId ?? []) if (e.wert !== null) zahler.add(t(e.wert));
    if (o.art === 'bankverbindung' && o.bezug.personId) kontoinhaber.add(o.bezug.personId);
  }
  const aus: PersonOhneTeilnahme[] = [];
  for (const p of b.objekte.values()) {
    if (p.art !== 'person' || mitTeilnahme.has(p.id) || istAnonymisiert(p)) continue;
    const gruende: string[] = [];
    if (t(wertAm(p.felder.zusammengefuehrtMit, tag)) !== '') gruende.push('zusammengeführt');
    if (zahler.has(p.id)) gruende.push('Zahler einer Mitgliedschaft');
    if (kontoinhaber.has(p.id)) gruende.push('Kontoinhaber');
    if (gruende.length === 0) gruende.push('ohne Bezug zu einer Mitgliedschaft');
    const name = [t(wertAm(p.felder.vorname, tag)), t(wertAm(p.felder.nachname, tag))]
      .filter(Boolean)
      .join(' ');
    aus.push({ personId: p.id, name: name || p.bezug.spgMitgliedId || p.id, gruende });
  }
  return aus.sort(
    (x, y) => x.name.localeCompare(y.name, 'de') || x.personId.localeCompare(y.personId),
  );
}

export interface Anonymisiert {
  readonly bestand: Bestand;
  /** Number of fields that got a new entry. */
  readonly felder: number;
  readonly hinweise: readonly string[];
  /** Contents of ended documents: the page frees those no other document refers to. */
  readonly kennungenFreigeben: readonly string[];
}

/** Person fields that stay as they are (technical markers, no personal data). */
const BEHALTEN_PERSON = new Set([
  'art',
  'geloescht',
  'zusammengefuehrtMit',
  'keineDublette',
  FELD_ANONYMISIERT,
]);

/**
 * Anonymises a person who is no longer a member: last name becomes „Anonymisiert“; every other personal
 * field (first name, title, birth date, notes …), all addresses, contacts, bank accounts, document names and
 * consent notes get an empty entry from the day of `wer.am`. Mandates, memberships, fee account and honours
 * stay (retention). Everything goes through `aendern`; nothing is removed.
 */
export function personAnonymisieren(
  b: Bestand,
  neu: Kennungen,
  personId: string,
  wer: Wer,
): Anonymisiert {
  const p = b.objekte.get(personId);
  if (p?.art !== 'person') throw new BestandFehler('Keine Person');
  const tag = wer.am.slice(0, 10);
  if (!istTag(tag)) throw new BestandFehler('Der Tag ist kein echter Tag');
  if (istAnonymisiert(p)) throw new BestandFehler('Die Person ist schon anonymisiert');
  if (mitgliederliste(b, tag).some((z) => z.personId === personId && z.aktiv))
    throw new BestandFehler('Die Person ist noch Mitglied');
  const zahltFuer = zahltNoch(b, personId, tag);
  if (zahltFuer.length > 0)
    throw new BestandFehler(
      `Die Person ist noch Zahler der Mitgliedschaft Nr. ${zahltFuer.join(', ')}; erst einen neuen Zahler eintragen.`,
    );

  let r = b;
  let n = 0;
  const setzen = (o: Objekt, feld: string, wert: Wert) => {
    let alt = o.felder[feld] ?? [];
    const zukunft = (e: Feld[number]) => e.gueltigAb !== undefined && e.gueltigAb > tag;
    if (alt.length === 0) return;
    if (wertAm(alt, tag) === wert && !alt.some((e) => zukunft(e) && e.wert !== wert)) return;
    // entries starting after the day must not apply again later: give them the new value too
    alt.forEach((e, i) => {
      if (zukunft(e) && e.wert !== wert) alt = eintragErsetzen(alt, i, { wert }, wer);
    });
    r = aendern(r, `dsg-${neu()}`, o.id, feld, neuerWertAb(alt, wert, tag, wer), wer);
    n++;
  };
  for (const feld of Object.keys(p.felder))
    if (!BEHALTEN_PERSON.has(feld)) setzen(p, feld, feld === 'nachname' ? ANONYM : null);
  const von = (art: Objekt['art']) =>
    [...b.objekte.values()].filter((o) => o.art === art && o.bezug.personId === personId);
  for (const art of ['anschrift', 'kontakt', 'bankverbindung'] as const)
    for (const o of von(art)) for (const feld of Object.keys(o.felder)) setzen(o, feld, null);
  const freigeben: string[] = [];
  const gestern = new Date(`${tag}T00:00:00Z`);
  gestern.setUTCDate(gestern.getUTCDate() - 1);
  const bis = gestern.toISOString().slice(0, 10);
  // the documents assigned to the person on the day, also one moved to them later (MIT-16)
  const dokumente = [...b.objekte.values()].filter(
    (o) => o.art === 'dokument' && dokumentzeile(o, tag).personId === personId,
  );
  for (const o of dokumente) {
    setzen(o, 'name', null);
    // the document ends, so its stored content can be freed (it would still open otherwise)
    const k = o.bezug.kennung;
    if (k !== undefined && inKraftAm(o, bis)) {
      r = dokumentEntfernen(r, neu, o.id, bis, wer);
      freigeben.push(k);
    }
  }
  for (const o of von('einwilligung')) setzen(o, 'nachweis', null);
  r = aendern(
    r,
    `dsg-${neu()}`,
    personId,
    FELD_ANONYMISIERT,
    [
      {
        wert: tag,
        erfasstAm: wer.am,
        quelle: wer.quelle ?? 'app',
        ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
        ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
      },
    ],
    wer,
  );
  return {
    bestand: r,
    felder: n,
    kennungenFreigeben: freigeben,
    hinweise: [
      'Das Änderungsprotokoll und die früheren Einträge der Felder enthalten die alten Werte weiterhin.',
      'Mitgliedschaft, Beitragskonto, SEPA-Mandate und Ehrungen bleiben wegen Aufbewahrungspflichten stehen.',
    ],
  };
}
