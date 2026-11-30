// Which check belongs to which field of the data model, and the check of the whole stock.
import { betragEingabeLesen } from '../modell/betrag';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Objektart, Tag } from '../modell/typen';
import { heute } from '../zeit';
import { feldBezeichnung } from '../ansichten/mitgliedDetail';
import { LAUTET_AUF } from '../modell/kontoinhaber';
import { fehler, gut, meldenswert, type Pruefergebnis } from './ergebnis';
import {
  bicPasstZuIban,
  bicPruefen,
  datumPruefen,
  emailPruefen,
  geburtsdatumPruefen,
  glaeubigerIdPruefen,
  ibanPruefen,
  mandatsreferenzPruefen,
  pflichtPruefen,
  plzPruefen,
  telefonPruefen,
  zahlPruefen,
} from './pruefungen';

/** What a check may need to know besides the value. */
export interface Kontext {
  /** Kind of a contact (`bezug.art` of `kontakt`): `email`, `telefon`, `mobil`, … */
  readonly kontaktart?: string;
  /** Country of an address (for the postcode). */
  readonly land?: string | null;
  /** Today (default the local day). */
  readonly tag?: Tag;
}

const TELEFONARTEN = new Set(['telefon', 'telefonDienst', 'mobil', 'fax']);

/**
 * Check one value of one field. `undefined` = no check exists for this field (free text, ids, …).
 * `wert` is the text as typed or stored; an empty text is "not entered" and never a finding here
 * (required fields are checked by `bestandPruefen`).
 */
export function feldPruefen(
  objektart: Objektart,
  feld: string,
  wert: string,
  kontext: Kontext = {},
): Pruefergebnis | undefined {
  const tag = kontext.tag ?? heute();
  if (wert.trim() === '') return undefined;
  switch (`${objektart}.${feld}`) {
    case 'bankverbindung.iban':
    case 'verein.iban':
      return ibanPruefen(wert);
    case 'bankverbindung.bic':
    case 'verein.bic':
      return bicPruefen(wert);
    case 'bankverbindung.lautetAuf':
      return (LAUTET_AUF as readonly string[]).includes(wert.trim())
        ? gut(wert.trim())
        : fehler(`Erlaubt: ${LAUTET_AUF.join(', ')}.`);
    case 'anschrift.plz':
    case 'verein.plz':
      return plzPruefen(wert, kontext.land);
    case 'verein.email':
      return emailPruefen(wert);
    case 'kontakt.wert':
      if (kontext.kontaktart === 'email') return emailPruefen(wert);
      if (kontext.kontaktart !== undefined && TELEFONARTEN.has(kontext.kontaktart)) {
        return telefonPruefen(wert);
      }
      return undefined;
    case 'person.geburtsdatum':
      return geburtsdatumPruefen(wert, tag);
    case 'mitgliedschaft.eintritt':
      return datumPruefen(wert, { tag, zukunft: 'hinweis' });
    case 'mitgliedschaft.austritt':
    case 'mitgliedschaft.kuendigungAm':
    case 'beitragszuordnung.seit':
    case 'ehrung.datum':
    case 'kontobuchung.datum':
      return datumPruefen(wert, { tag });
    case 'mandat.datum':
      return datumPruefen(wert, { tag, zukunft: 'fehler' });
    case 'mandat.referenz':
      return mandatsreferenzPruefen(wert);
    case 'verein.glaeubigerId':
      return glaeubigerIdPruefen(wert);
    case 'kontobuchung.betragCent':
      // whole cent only, as storing it (`zahlfeldLesen`): `1,000` or `1.000` is no cent amount
      return /^[+-]?\d+$/.test(wert.trim())
        ? zahlPruefen(wert, { ganz: true })
        : fehler('Bitte einen ganzen Betrag in Cent eingeben (z. B. 2400).');
    case 'beitragsart.betragJahr': {
      // the same reading as storing it (R12-1): `1.000` is 1000 €, `1,000` is refused
      const r = betragEingabeLesen(wert);
      if ('fehler' in r) return fehler(r.fehler);
      return zahlPruefen(r.cent / 100, { min: 0, warnAb: 1000 });
    }
    default:
      return undefined;
  }
}

/** A finding of the stock check, for the page „Prüfprotokoll“. */
export interface Fund {
  readonly objektId: string;
  readonly objektart: Objektart;
  readonly feld: string;
  readonly meldung: string;
  readonly art: 'fehler' | 'hinweis';
}

/** Fields that must have a value on the day (as the SPG data and the SEPA file need them). */
const PFLICHT: Readonly<Record<string, Readonly<Record<string, Fund['art']>>>> = {
  bankverbindung: { iban: 'fehler' },
  mandat: { referenz: 'fehler', datum: 'fehler' },
  // old members often have no known entry day in SPG: a note only
  mitgliedschaft: { mitgliedsnummer: 'fehler', eintritt: 'hinweis' },
};

const KONTAKTART: Readonly<Record<string, string>> = {
  telefon: 'Telefon',
  telefonDienst: 'Telefon dienstlich',
  mobil: 'Mobil',
  fax: 'Fax',
  email: 'E-Mail',
};

const bezeichnung = (o: Objekt, feld: string) =>
  o.art === 'kontakt' && feld === 'wert'
    ? (KONTAKTART[o.bezug.art ?? ''] ?? 'Kontakt')
    : feldBezeichnung(feld);

const text = (o: Objekt, feld: string, tag: Tag): string => {
  const w = wertAm(o.felder[feld], tag);
  return w === null ? '' : String(w);
};

/**
 * A mandate outside the span of its reference (before the first entry begins or after the last one ends)
 * is not in force on that day: a split-off copy before the split, the original after it (MIT-15, R5A-3).
 * Its required fields are not missing then. A mandate without any reference entry is always checked.
 */
function ausserhalbGeltung(o: Objekt, tag: Tag): boolean {
  if (o.art !== 'mandat') return false;
  const feld = o.felder.referenz ?? [];
  if (feld.length === 0) return false;
  const beginn = feld.every((e) => e.gueltigAb !== undefined)
    ? feld.map((e) => e.gueltigAb as Tag).sort()[0]
    : undefined;
  const ende = feld.every((e) => e.gueltigBis !== undefined)
    ? feld
        .map((e) => e.gueltigBis as Tag)
        .sort()
        .at(-1)
    : undefined;
  return (beginn !== undefined && tag < beginn) || (ende !== undefined && tag > ende);
}

/**
 * Check the whole stock on a day: the value of every field that applies on that day against its
 * check, plus a few rules across fields: BIC against IBAN country, mandate reference unique,
 * required fields present, exit not before entry. Nothing is changed. Oldest object first as
 * stored; findings in that order.
 */
export function bestandPruefen(b: Bestand, tag: Tag = heute()): Fund[] {
  const funde: Fund[] = [];
  const melde = (o: Objekt, feld: string, meldung: string, art: Fund['art']) =>
    funde.push({ objektId: o.id, objektart: o.art, feld, meldung, art });
  const referenzen = new Map<string, string[]>();

  for (const o of b.objekte.values()) {
    const kontext: Kontext = {
      tag,
      ...(o.bezug.art !== undefined ? { kontaktart: o.bezug.art } : {}),
      land: text(o, 'land', tag),
    };
    for (const feld of Object.keys(o.felder)) {
      const w = text(o, feld, tag);
      const e = feldPruefen(o.art, feld, w, kontext);
      if (e && meldenswert(e) && e.meldung !== undefined) {
        melde(o, feld, `${bezeichnung(o, feld)}: ${e.meldung}`, e.ok ? 'hinweis' : e.art);
      }
    }
    for (const [feld, art] of Object.entries(
      ausserhalbGeltung(o, tag) ? {} : (PFLICHT[o.art] ?? {}),
    )) {
      const e = pflichtPruefen(wertAm(o.felder[feld], tag));
      if (!e.ok && e.meldung !== undefined) {
        melde(o, feld, `${bezeichnung(o, feld)}: ${e.meldung}`, art);
      }
    }
    if (o.art === 'person' && text(o, 'art', tag) === 'natuerlich') {
      if (!text(o, 'nachname', tag).trim())
        melde(o, 'nachname', 'Nachname: Diese Angabe fehlt.', 'fehler');
    }
    if (o.art === 'bankverbindung' || o.art === 'verein') {
      const e = bicPasstZuIban(text(o, 'iban', tag), text(o, 'bic', tag));
      if (e.meldung !== undefined) melde(o, 'bic', `BIC: ${e.meldung}`, 'hinweis');
    }
    if (o.art === 'mitgliedschaft') {
      const [ein, aus] = [text(o, 'eintritt', tag), text(o, 'austritt', tag)];
      if (ein !== '' && aus !== '' && aus < ein) {
        melde(o, 'austritt', 'Austritt: Der Austritt liegt vor dem Eintritt.', 'fehler');
      }
    }
    if (o.art === 'mandat') {
      const r = text(o, 'referenz', tag).trim();
      if (r !== '') referenzen.set(r, [...(referenzen.get(r) ?? []), o.id]);
    }
  }
  for (const [r, ids] of referenzen) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const o = b.objekte.get(id);
      if (o)
        melde(
          o,
          'referenz',
          `Mandatsreferenz: „${r}“ kommt ${ids.length}-mal vor; sie muss eindeutig sein.`,
          'fehler',
        );
    }
  }
  return funde;
}
