// Defaults of the app as data: object `einstellungen` of kind `auswertung`, one field per
// value, every field a list of entries with validity. `einstellung` reads a value on a day and falls
// back to the default; only values that something really reads (`wirkt`) can be changed. The others
// are documented placeholders: they are listed with their default but have no switch.
import { aendern, objektAnlegen, type Wer } from './bestand';
import { neuerWertAb } from './bearbeiten';
import { wertAm } from './eintraege';
import type { Bestand, Tag } from './typen';

export const EINSTELLUNGEN_ID = 'einstellungen';

/** Value types of the settings by name. */
export interface Einstellungswerte {
  /** Days the birthday list looks ahead by default. READ by the page „Geburtstage“. */
  geburtstageVorschauTage: number;
  /** Which day „today“ means in lists. Placeholder: every page uses today. */
  stichtagVerhalten: string;
  /** Largest file per document in MB. Placeholder: documents are not stored yet. */
  dokumentMaxMB: number;
  /** Warning when all documents together pass this size in MB. Placeholder, see above. */
  dokumentWarnungMB: number;
  /** Years a member's data is kept after leaving before it becomes a deletion candidate. Placeholder: not read yet. */
  aufbewahrungJahre: number;
  /** Days before the due day that the direct debit is announced to the member. READ by the page „Einzug“. */
  vorabankuendigungTage: number;
  /** May a mandate be given online without a signature. Placeholder: not read yet. */
  onlineMandatErlaubt: boolean;
  /** Is the club liable for VAT and do invoices show it. Placeholder: not read yet. */
  steuerpflichtig: boolean;
}
export type Einstellungsname = keyof Einstellungswerte;

export interface Einstellungsart {
  readonly bezeichnung: string;
  readonly einheit?: string;
  readonly min?: number;
  readonly max?: number;
  /** Is the value read anywhere? Only then can it be changed. */
  readonly wirkt: boolean;
  readonly hinweis: string;
}

export const STANDARD: Readonly<Einstellungswerte> = {
  geburtstageVorschauTage: 30,
  stichtagVerhalten: 'heute',
  dokumentMaxMB: 10,
  dokumentWarnungMB: 500,
  aufbewahrungJahre: 10,
  vorabankuendigungTage: 14,
  onlineMandatErlaubt: false,
  steuerpflichtig: false,
};

export const EINSTELLUNGSARTEN: Readonly<Record<Einstellungsname, Einstellungsart>> = {
  geburtstageVorschauTage: {
    bezeichnung: 'Vorschau der Geburtstagsliste',
    einheit: 'Tage',
    min: 1,
    max: 366,
    wirkt: true,
    hinweis: 'So viele Tage ab heute zeigt die Seite „Geburtstage“, wenn sie geöffnet wird.',
  },
  stichtagVerhalten: {
    bezeichnung: 'Stichtag in Listen',
    wirkt: false,
    hinweis: 'Platzhalter: Die Listen rechnen immer mit dem heutigen Tag.',
  },
  dokumentMaxMB: {
    bezeichnung: 'Größte Datei je Dokument',
    einheit: 'MB',
    min: 1,
    max: 1000,
    wirkt: false,
    hinweis:
      'Platzhalter: Dokumente werden noch nicht gespeichert (nur ihre Namen aus SPG sind bekannt).',
  },
  dokumentWarnungMB: {
    bezeichnung: 'Warnung ab Gesamtgröße der Dokumente',
    einheit: 'MB',
    min: 1,
    max: 100000,
    wirkt: false,
    hinweis: 'Platzhalter: wie oben.',
  },
  aufbewahrungJahre: {
    bezeichnung: 'Aufbewahrung nach dem Austritt (Jahre)',
    einheit: 'Jahre',
    min: 1,
    max: 30,
    wirkt: true,
    hinweis:
      'Wie lange Daten nach dem Austritt bleiben, bevor sie zur Löschung vorgeschlagen werden (Seite Datenschutz).',
  },
  vorabankuendigungTage: {
    bezeichnung: 'Vorabankündigung des Einzugs',
    einheit: 'Tage',
    min: 1,
    max: 14,
    wirkt: true,
    hinweis:
      'So viele Tage vor dem Ausführungsdatum muss die Ankündigung beim Mitglied sein (Standard 14; kürzer nur nach Vereinbarung, z. B. in der Beitragsordnung oder im Mandatstext). Seite „Einzug“.',
  },
  onlineMandatErlaubt: {
    bezeichnung: 'Online-Mandat ohne Unterschrift erlaubt',
    wirkt: false,
    hinweis:
      'Platzhalter: Ob ein SEPA-Mandat online ohne Unterschrift erteilt werden darf. Noch ohne Wirkung.',
  },
  steuerpflichtig: {
    bezeichnung: 'Der Verein ist umsatzsteuerpflichtig',
    wirkt: false,
    hinweis:
      'Platzhalter: Ob der Verein umsatzsteuerpflichtig ist und Rechnungen Steuer ausweisen. Noch ohne Wirkung.',
  },
};

export const EINSTELLUNGSNAMEN = Object.keys(STANDARD) as Einstellungsname[];

export class EinstellungFehler extends Error {}

/** Is a stored value usable for the setting (type and range)? */
function brauchbar(name: Einstellungsname, wert: unknown): boolean {
  const art = EINSTELLUNGSARTEN[name];
  if (typeof STANDARD[name] === 'string') return typeof wert === 'string' && wert.trim() !== '';
  if (typeof STANDARD[name] === 'boolean') return typeof wert === 'boolean';
  return (
    typeof wert === 'number' &&
    Number.isInteger(wert) &&
    wert >= (art.min ?? Number.MIN_SAFE_INTEGER) &&
    wert <= (art.max ?? Number.MAX_SAFE_INTEGER)
  );
}

/** The value of a setting on a day; the default when nothing (usable) is stored. Never throws. */
export function einstellung<N extends Einstellungsname>(
  b: Bestand,
  name: N,
  tag: Tag,
): Einstellungswerte[N] {
  const w = wertAm(b.objekte.get(EINSTELLUNGEN_ID)?.felder[name], tag);
  return brauchbar(name, w) ? (w as Einstellungswerte[N]) : STANDARD[name];
}

/** Turns typed text into the value of a setting, or throws `EinstellungFehler` with a German message. */
export function einstellungLesen(name: Einstellungsname, text: string): number | string | boolean {
  const art = EINSTELLUNGSARTEN[name];
  const t = text.trim();
  if (typeof STANDARD[name] === 'string') {
    if (t === '') throw new EinstellungFehler(`${art.bezeichnung}: bitte einen Wert eingeben.`);
    return t;
  }
  if (typeof STANDARD[name] === 'boolean') {
    if (t === 'ja') return true;
    if (t === 'nein') return false;
    throw new EinstellungFehler(`${art.bezeichnung}: bitte „ja“ oder „nein“ eingeben.`);
  }
  if (!/^\d+$/.test(t))
    throw new EinstellungFehler(`${art.bezeichnung}: bitte eine ganze Zahl eingeben.`);
  const n = Number(t);
  if (art.min !== undefined && n < art.min)
    throw new EinstellungFehler(`${art.bezeichnung}: mindestens ${art.min}.`);
  if (art.max !== undefined && n > art.max)
    throw new EinstellungFehler(`${art.bezeichnung}: höchstens ${art.max}.`);
  return n;
}

/** Stores a setting from a day on (new entry, the open one ends the day before) via `aendern`. */
export function einstellungSetzen(
  b: Bestand,
  aenderungsId: string,
  name: Einstellungsname,
  text: string,
  ab: Tag,
  wer: Wer,
): Bestand {
  if (!EINSTELLUNGSARTEN[name].wirkt)
    throw new EinstellungFehler(
      `${EINSTELLUNGSARTEN[name].bezeichnung} wird noch nirgends gelesen und lässt sich nicht ändern.`,
    );
  const wert = einstellungLesen(name, text);
  const mitObjekt = b.objekte.has(EINSTELLUNGEN_ID)
    ? b
    : objektAnlegen(b, EINSTELLUNGEN_ID, 'auswertung');
  const alt = mitObjekt.objekte.get(EINSTELLUNGEN_ID)?.felder[name] ?? [];
  return aendern(
    mitObjekt,
    aenderungsId,
    EINSTELLUNGEN_ID,
    name,
    neuerWertAb(alt, wert, ab, wer),
    wer,
  );
}

export interface Einstellungszeile {
  readonly name: Einstellungsname;
  readonly art: Einstellungsart;
  readonly wert: number | string | boolean;
  readonly standard: number | string | boolean;
  /** An entry applies on the day (else the default is in force). */
  readonly gespeichert: boolean;
  /** A value is stored but unusable, so the default applies. */
  readonly unbrauchbar: boolean;
}

export function einstellungenAnsicht(b: Bestand, tag: Tag): Einstellungszeile[] {
  return EINSTELLUNGSNAMEN.map((name) => {
    const roh = wertAm(b.objekte.get(EINSTELLUNGEN_ID)?.felder[name], tag);
    const ok = brauchbar(name, roh);
    return {
      name,
      art: EINSTELLUNGSARTEN[name],
      wert: einstellung(b, name, tag),
      standard: STANDARD[name],
      gespeichert: ok,
      unbrauchbar: roh !== null && !ok,
    };
  });
}
