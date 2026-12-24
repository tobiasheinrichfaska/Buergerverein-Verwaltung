// Pre-filling the invoice form from the club's stock: the seller from the `verein` object, the
// buyer from a person (name, main address, bank account, mandate reference). Pure logic over the stock;
// the adapter between the app's data model and the `e-rechnung-schreiber` module (`module/erechnung/`).
import { mitgliederliste } from '../ansichten/mitgliederliste';
import { mandatNutzbar } from '../lastschrift/einzug';
import { bisherEingezogenMit } from '../lastschrift/verlauf';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import type { Kaeufervorschlag, Vereinsdaten } from 'e-rechnung-schreiber';

const feld = (o: Objekt | undefined, name: string, tag: Tag): string => {
  const w = wertAm(o?.felder[name], tag);
  return w === null || w === undefined ? '' : String(w).trim();
};

/** The club's data on a day; `undefined` when the stock has no club object. */
export function vereinsdaten(b: Bestand, tag: Tag): Vereinsdaten | undefined {
  const v = [...b.objekte.values()].find((o) => o.art === 'verein');
  if (!v) return undefined;
  return {
    name: feld(v, 'name', tag),
    strasse: feld(v, 'strasse', tag),
    plz: feld(v, 'plz', tag),
    ort: feld(v, 'ort', tag),
    email: feld(v, 'email', tag),
    iban: feld(v, 'iban', tag),
    bic: feld(v, 'bic', tag),
    glaeubigerId: feld(v, 'glaeubigerId', tag),
  };
}

export interface Personenauswahl {
  readonly personId: string;
  /** `Nachname, Vorname (Nr. …)` */
  readonly anzeige: string;
}

/** The people to choose a buyer from: active members first, then the others, by name. */
export function personenZurAuswahl(b: Bestand, tag: Tag): Personenauswahl[] {
  const gesehen = new Set<string>();
  return mitgliederliste(b, tag)
    .filter((z) => {
      if (gesehen.has(z.personId)) return false;
      gesehen.add(z.personId);
      return z.nachname !== '' || z.vorname !== '';
    })
    .sort(
      (x, y) =>
        Number(y.aktiv) - Number(x.aktiv) ||
        x.nachname.localeCompare(y.nachname, 'de') ||
        x.vorname.localeCompare(y.vorname, 'de'),
    )
    .map((z) => ({
      personId: z.personId,
      anzeige: `${[z.nachname, z.vorname].filter(Boolean).join(', ')}${z.nummer ? ` (Nr. ${z.nummer})` : ''}${z.aktiv ? '' : ' – nicht aktiv'}`,
    }));
}

/** Buyer data of a person; `undefined` when the person is unknown. Empty strings where nothing is stored. */
export function kaeufervorschlag(
  b: Bestand,
  personId: string,
  tag: Tag,
): Kaeufervorschlag | undefined {
  const p = b.objekte.get(personId);
  if (p?.art !== 'person') return undefined;
  const alle = [...b.objekte.values()];
  const zurPerson = (art: Objekt['art']) =>
    alle.filter((o) => o.art === art && o.bezug.personId === personId);
  const anschriften = zurPerson('anschrift');
  // the main address first, else the first one that has a town
  const anschrift =
    anschriften.find((o) => o.bezug.art === 'haupt' && feld(o, 'ort', tag)) ??
    anschriften.find((o) => feld(o, 'ort', tag));
  const banken = zurPerson('bankverbindung').filter((o) => feld(o, 'iban', tag) !== '');
  const bank = banken[0];
  // the youngest usable mandate of the account whose IBAN is taken — never one of another account
  const bisher = bisherEingezogenMit(b);
  const mandat = alle
    .filter(
      (o) =>
        o.art === 'mandat' &&
        bank !== undefined &&
        o.bezug.bankverbindungId === bank.id &&
        feld(o, 'referenz', tag) !== '' &&
        mandatNutzbar(o, bisher, tag),
    )
    .sort((x, y) => feld(y, 'datum', tag).localeCompare(feld(x, 'datum', tag)))[0];
  const kontakt = zurPerson('kontakt').find(
    (o) => o.bezug.art === 'email' && feld(o, 'wert', tag) !== '',
  );
  const strasse = [feld(anschrift, 'strasse', tag), feld(anschrift, 'hausnummer', tag)]
    .filter(Boolean)
    .join(' ');
  const land = feld(anschrift, 'land', tag).toUpperCase();
  return {
    personId,
    name: [feld(p, 'vorname', tag), feld(p, 'nachname', tag)].filter(Boolean).join(' '),
    strasse,
    plz: feld(anschrift, 'plz', tag),
    ort: feld(anschrift, 'ort', tag),
    land: /^[A-Z]{2}$/.test(land) ? land : 'DE',
    email: feld(kontakt, 'wert', tag),
    iban: feld(bank, 'iban', tag).replace(/\s+/g, ''),
    bic: feld(bank, 'bic', tag),
    mandatsreferenz: feld(mandat, 'referenz', tag),
  };
}
