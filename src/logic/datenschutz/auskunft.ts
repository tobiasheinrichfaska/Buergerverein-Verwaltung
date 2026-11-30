// Access request under Art. 15 GDPR: everything stored about one person, as readable
// text and as a JSON file. Technical help for the club, not legal advice. The IBAN is complete by default
// (the answer goes to the person themselves); `ibanMaskieren` hides all but the first and last four
// characters, also inside the history.
import { feldBezeichnung } from '../ansichten/mitgliedDetail';
import { dokumentzeile } from '../dokumente/dokumente';
import { BestandFehler } from '../modell/bestand';
import { wertAm } from '../modell/eintraege';
import type { Aenderung, Bestand, Eintrag, Objekt, Objektart, Tag, Wert } from '../modell/typen';
import { zweckText } from './einwilligungen';

export const AUSKUNFT_FORMAT = 'bv-auskunft:1';

export interface AuskunftFeld {
  readonly feld: string;
  readonly bezeichnung: string;
  /** The value on the day of the report. */
  readonly wert: Wert;
  /** Every entry stored, with validity and who entered it. */
  readonly eintraege: readonly Eintrag[];
}

export interface AuskunftObjekt {
  readonly id: string;
  readonly art: Objektart;
  readonly titel: string;
  readonly bezug: Readonly<Record<string, string>>;
  readonly felder: readonly AuskunftFeld[];
}

export interface AuskunftAenderung {
  readonly am: string;
  readonly von: string;
  readonly geraet: string;
  readonly quelle: string;
  readonly status: string;
  readonly objekt: string;
  readonly feld: string;
  readonly grund: string;
  readonly vorher: readonly Eintrag[];
  readonly nachher: readonly Eintrag[];
}

export interface AuskunftDaten {
  readonly format: typeof AUSKUNFT_FORMAT;
  readonly erstelltFuerTag: Tag;
  readonly ibanMaskiert: boolean;
  readonly person: AuskunftObjekt;
  readonly anschriften: readonly AuskunftObjekt[];
  readonly kontakte: readonly AuskunftObjekt[];
  readonly bankverbindungen: readonly AuskunftObjekt[];
  readonly mandate: readonly AuskunftObjekt[];
  readonly mitgliedschaften: readonly AuskunftObjekt[];
  readonly teilnahmen: readonly AuskunftObjekt[];
  readonly beitragszuordnungen: readonly AuskunftObjekt[];
  readonly kontobuchungen: readonly AuskunftObjekt[];
  /** Dunning records of the person's memberships. */
  readonly mahnungen: readonly AuskunftObjekt[];
  readonly ehrungen: readonly AuskunftObjekt[];
  /** Names of documents only (the files are not stored in the app). */
  readonly dokumente: readonly AuskunftObjekt[];
  readonly einwilligungen: readonly AuskunftObjekt[];
  readonly verlauf: readonly AuskunftAenderung[];
  /** Readable hints on what the report leaves out. */
  readonly hinweise: readonly string[];
}

export interface Auskunft {
  readonly daten: AuskunftDaten;
  readonly text: string;
  readonly json: string;
  readonly dateiname: string;
}

/** `DE89370400440532013000` → `DE89**************3000`. */
const IBAN_IM_TEXT = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;

export function ibanMaskieren(iban: string): string {
  const k = iban.replace(/\s+/g, '');
  if (k.length <= 8) return '*'.repeat(k.length);
  return `${k.slice(0, 4)}${'*'.repeat(k.length - 8)}${k.slice(-4)}`;
}

const t = (w: Wert | undefined) => (w === null || w === undefined ? '' : String(w));

/** Everything stored about a person on a day, as data, readable text and JSON. */
export function auskunftErstellen(
  b: Bestand,
  personId: string,
  tag: Tag,
  optionen: { readonly ibanMaskieren?: boolean } = {},
): Auskunft {
  const person = b.objekte.get(personId);
  if (person?.art !== 'person') throw new BestandFehler('Keine Person');
  const maske = optionen.ibanMaskieren === true;
  const alle = [...b.objekte.values()];
  const von = (art: Objektart, schluessel: string, id: string) =>
    alle.filter((o) => o.art === art && o.bezug[schluessel] === id);

  const maskiereEintraege = (feld: string, e: readonly Eintrag[]): readonly Eintrag[] =>
    maske && feld === 'iban'
      ? e.map((x) => (typeof x.wert === 'string' ? { ...x, wert: ibanMaskieren(x.wert) } : x))
      : e;

  const objekt = (o: Objekt, titel: string): AuskunftObjekt => ({
    id: o.id,
    art: o.art,
    titel,
    bezug: o.bezug,
    felder: Object.entries(o.felder)
      .filter(([, f]) => f.length > 0)
      .map(([feld, f]) => {
        const eintraege = maskiereEintraege(feld, f);
        return {
          feld,
          bezeichnung: feldBezeichnung(feld),
          wert: wertAm(eintraege, tag),
          eintraege,
        };
      }),
  });

  const anschriften = von('anschrift', 'personId', personId);
  const kontakte = von('kontakt', 'personId', personId);
  const banken = von('bankverbindung', 'personId', personId);
  const bankIds = new Set(banken.map((x) => x.id));
  const teilnahmen = von('teilnahme', 'personId', personId);
  // mandates: the person's own, those on one of their bank accounts, those of a membership they pay.
  // Interim until the owner decides the scope for payers (R5A-4): a membership counts as paid by the
  // person only if nobody else was ever its payer, so a former payer never gets the mandate, payments
  // or dunnings of the payer after them (the data cannot be split by period cleanly yet)
  const zahler = (m: Objekt) => {
    const eintraege = m.felder.zahlerPersonId ?? [];
    return (
      eintraege.some((e) => e.wert === personId) &&
      eintraege.every((e) => e.wert === personId || e.wert === null || e.wert === '')
    );
  };
  // memberships the person takes part in, and those they pay (or paid) without taking part (MIT-11)
  const mitgliedschaften = [
    ...new Map(
      [
        ...teilnahmen.map((x) => b.objekte.get(x.bezug.mitgliedschaftId ?? '')),
        ...alle.filter((o) => o.art === 'mitgliedschaft' && zahler(o)),
      ]
        .filter((m): m is Objekt => m !== undefined)
        .map((m) => [m.id, m]),
    ).values(),
  ];
  const mids = new Set(mitgliedschaften.map((m) => m.id));
  const zahlerMids = new Set(mitgliedschaften.filter(zahler).map((m) => m.id));
  const mandate = alle.filter(
    (o) =>
      o.art === 'mandat' &&
      (o.bezug.personId === personId ||
        bankIds.has(o.bezug.bankverbindungId ?? '') ||
        zahlerMids.has(o.bezug.mitgliedschaftId ?? '')),
  );
  const zuordnungen = alle.filter(
    (o) =>
      o.art === 'beitragszuordnung' &&
      mids.has(o.bezug.mitgliedschaftId ?? '') &&
      // another person's assignment (a dependant's) is not this person's data
      (o.bezug.personId === undefined || o.bezug.personId === personId),
  );
  const buchungen = alle.filter(
    (o) =>
      o.art === 'kontobuchung' &&
      mids.has(o.bezug.mitgliedschaftId ?? '') &&
      (o.bezug.personId === personId ||
        (o.bezug.personId === undefined && zahlerMids.has(o.bezug.mitgliedschaftId ?? ''))),
  );
  const mahnungen = alle.filter(
    (o) => o.art === 'mahnung' && mids.has(o.bezug.mitgliedschaftId ?? ''),
  );
  const ehrungen = von('ehrung', 'personId', personId);
  // a document belongs to the person it is assigned to on the day (MIT-16)
  const dokumente = alle.filter(
    (o) => o.art === 'dokument' && dokumentzeile(o, tag).personId === personId,
  );
  const einwilligungen = von('einwilligung', 'personId', personId);

  const titelVon = (o: Objekt, vorsatz: string, feld: string) => {
    const w = t(wertAm(o.felder[feld], tag));
    return w ? `${vorsatz}: ${w}` : vorsatz;
  };
  const anschriftTitel = (o: Objekt) => (o.bezug.art === 'post' ? 'Postanschrift' : 'Anschrift');
  const kontaktTitel = (o: Objekt) => `Kontakt (${o.bezug.art ?? ''})`.replace(' ()', '');

  const alleObjekte = [
    person,
    ...anschriften,
    ...kontakte,
    ...banken,
    ...mandate,
    ...mitgliedschaften,
    ...teilnahmen,
    ...zuordnungen,
    ...buchungen,
    // dunning records too, so that their history is part of the report (MIT-11)
    ...mahnungen,
    ...ehrungen,
    ...dokumente,
    ...einwilligungen,
  ];
  const titel = new Map<string, string>([[person.id, 'Person']]);
  const daten: AuskunftDaten = {
    format: AUSKUNFT_FORMAT,
    erstelltFuerTag: tag,
    ibanMaskiert: maske,
    person: objekt(person, 'Person'),
    anschriften: anschriften.map((o) => objekt(o, anschriftTitel(o))),
    kontakte: kontakte.map((o) => objekt(o, kontaktTitel(o))),
    bankverbindungen: banken.map((o) => objekt(o, 'Bankverbindung')),
    mandate: mandate.map((o) => objekt(o, 'SEPA-Mandat')),
    mitgliedschaften: mitgliedschaften.map((o) =>
      objekt(o, titelVon(o, 'Mitgliedschaft', 'mitgliedsnummer')),
    ),
    teilnahmen: teilnahmen.map((o) => objekt(o, 'Teilnahme an einer Mitgliedschaft')),
    beitragszuordnungen: zuordnungen.map((o) => {
      const art = b.objekte.get(o.bezug.beitragsartId ?? '');
      const bez = art ? t(wertAm(art.felder.bezeichnung, tag)) : '';
      return objekt(o, bez ? `Beitrag: ${bez}` : 'Beitrag');
    }),
    kontobuchungen: buchungen.map((o) => objekt(o, titelVon(o, 'Buchung', 'text'))),
    mahnungen: mahnungen.map((o) => objekt(o, titelVon(o, 'Mahnung', 'datum'))),
    ehrungen: ehrungen.map((o) => objekt(o, titelVon(o, 'Ehrung', 'bezeichnung'))),
    dokumente: dokumente.map((o) => objekt(o, titelVon(o, 'Dokument', 'name'))),
    einwilligungen: einwilligungen.map((o) =>
      objekt(o, `Einwilligung: ${zweckText(o.bezug.zweck ?? '')}`),
    ),
    verlauf: [],
    hinweise: [
      'Angaben zu anderen Personen derselben Mitgliedschaft (z. B. Familienangehörige) sind nicht enthalten.',
      'Dokumente sind nur mit ihrem Namen aufgeführt; die Dateien liegen nicht in der App.',
    ],
  };
  for (const o of alleObjekte) {
    const x = [...daten.anschriften, ...daten.kontakte].find((y) => y.id === o.id);
    titel.set(o.id, x?.titel ?? o.art);
  }
  for (const liste of [
    daten.mitgliedschaften,
    daten.teilnahmen,
    daten.beitragszuordnungen,
    daten.kontobuchungen,
    daten.mahnungen,
    daten.ehrungen,
    daten.dokumente,
    daten.einwilligungen,
    daten.bankverbindungen,
    daten.mandate,
  ])
    for (const x of liste) titel.set(x.id, x.titel);
  const ids = new Set(alleObjekte.map((o) => o.id));
  const verlauf = b.protokoll
    .filter((a) => ids.has(a.objektId))
    .map((a: Aenderung) => ({
      am: a.erfasstAm,
      von: a.erfasstVon ?? '',
      geraet: a.geraet ?? '',
      quelle: a.quelle,
      status: a.status,
      objekt: titel.get(a.objektId) ?? a.objektId,
      feld: a.feld,
      grund: maske
        ? (a.grund ?? '').replace(IBAN_IM_TEXT, (m) => ibanMaskieren(m))
        : (a.grund ?? ''),
      vorher: maskiereEintraege(a.feld, a.vorher),
      nachher: maskiereEintraege(a.feld, a.nachher),
    }))
    .sort((x, y) => x.am.localeCompare(y.am));
  const fertig: AuskunftDaten = { ...daten, verlauf };
  return {
    daten: fertig,
    text: auskunftAlsText(fertig),
    json: JSON.stringify(fertig, null, 2),
    dateiname: `auskunft-${tag}.json`,
  };
}

const datumDe = (d: string) =>
  /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d;
const wertText = (w: Wert) =>
  w === null ? '(leer)' : typeof w === 'boolean' ? (w ? 'ja' : 'nein') : String(w);

function eintragText(e: Eintrag): string {
  const g = [
    e.gueltigAb ? `ab ${datumDe(e.gueltigAb)}` : '',
    e.gueltigBis ? `bis ${datumDe(e.gueltigBis)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const wer = [
    `erfasst ${e.erfasstAm.replace('T', ' ')}`,
    e.erfasstVon ? `von ${e.erfasstVon}` : '',
    `Quelle ${e.quelle}`,
  ]
    .filter(Boolean)
    .join(', ');
  return `${wertText(e.wert)}${g ? ` (${g})` : ''} [${wer}]`;
}

function objektText(o: AuskunftObjekt): string[] {
  const zeilen = [`${o.titel}`];
  if (o.felder.length === 0) zeilen.push('  (keine Angaben)');
  for (const f of o.felder) {
    zeilen.push(`  ${f.bezeichnung}: ${wertText(f.wert)}`);
    if (f.eintraege.length > 1 || f.wert === null)
      for (const e of f.eintraege) zeilen.push(`    - ${eintragText(e)}`);
  }
  return zeilen;
}

/** The report as readable German text. */
export function auskunftAlsText(d: AuskunftDaten): string {
  const z: string[] = [
    'Auskunft nach Art. 15 DSGVO – gespeicherte Daten',
    'Technische Hilfe des Programms, keine Rechtsberatung.',
    `Stichtag: ${datumDe(d.erstelltFuerTag)}`,
    d.ibanMaskiert ? 'IBAN: gekürzt (maskiert).' : 'IBAN: vollständig.',
    '',
  ];
  const abschnitt = (name: string, liste: readonly AuskunftObjekt[]) => {
    z.push(`== ${name} ==`);
    if (liste.length === 0) z.push('(nichts gespeichert)');
    for (const o of liste) z.push(...objektText(o), '');
    if (liste.length === 0) z.push('');
  };
  abschnitt('Person', [d.person]);
  abschnitt('Anschriften', d.anschriften);
  abschnitt('Kontakte', d.kontakte);
  abschnitt('Bankverbindungen', d.bankverbindungen);
  abschnitt('SEPA-Mandate', d.mandate);
  abschnitt('Mitgliedschaften', d.mitgliedschaften);
  abschnitt('Teilnahmen', d.teilnahmen);
  abschnitt('Beitragszuordnungen', d.beitragszuordnungen);
  abschnitt('Beitragskonto (Buchungen)', d.kontobuchungen);
  abschnitt('Mahnungen', d.mahnungen);
  abschnitt('Ehrungen', d.ehrungen);
  abschnitt('Dokumente (nur Namen)', d.dokumente);
  abschnitt('Einwilligungen', d.einwilligungen);
  z.push('== Änderungsverlauf ==');
  if (d.verlauf.length === 0) z.push('(keine Änderungen)');
  for (const a of d.verlauf) {
    const vor = a.vorher.map((e) => wertText(e.wert)).join(' | ') || '(leer)';
    const nach = a.nachher.map((e) => wertText(e.wert)).join(' | ') || '(leer)';
    z.push(
      `${a.am.replace('T', ' ')}  ${a.objekt} / ${feldBezeichnung(a.feld)}: ${vor} -> ${nach}` +
        `${a.von ? ` (von ${a.von})` : ''}${a.status !== 'angewendet' ? ` [${a.status}]` : ''}`,
    );
  }
  z.push('', '== Hinweise ==', ...d.hinweise.map((h) => `- ${h}`));
  return z.join('\n') + '\n';
}
