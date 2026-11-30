// Checks of single values: pure, no UI, no IO.
//
// The SEPA values (IBAN, BIC, Mandatsreferenz, Gläubiger-ID) live in the module `sepa-lastschrift`
// (module/sepa/) and are re-exported below, so the app has one place to import checks from.
// Country tables: see ./laender.ts.
// The algorithms were re-derived and re-tested here; deviations are named at the function.
import { heute } from '../zeit';
import { zahlParsen } from '../modell/betrag';
import { istTag } from '../modell/eintraege';
import { auffaellig, fehler, gut, type Pruefergebnis } from './ergebnis';
import { PLZ_FORMATE } from './laender';

export {
  bicAusIban,
  bicPasstZuIban,
  bicPruefen,
  glaeubigerIdPruefen,
  ibanPruefen,
  ibanTeile,
  mandatsreferenzPruefen,
} from 'sepa-lastschrift';

const ohneLeerraum = (s: string) => s.replace(/[\s\u00a0]/g, '');

// ------------------------------------------------- address and contact

/** Is the country entry empty or Germany? (`land` is free text in SPG.) */
export function landIstDeutschland(land: string | null | undefined): boolean {
  const l = (land ?? '').trim().toUpperCase().replace(/\./g, '');
  return ['', 'D', 'DE', 'DEU', 'DEUTSCHLAND', 'GERMANY'].includes(l);
}

/**
 * Postcode. Germany: 5 digits, none starts with 00 (an optional `D-` is dropped). Abroad: if the
 * country sign is in the table of the Meldeverfahren its format is checked, otherwise only
 * "short and plausible" (2 to 10 letters, digits, blank, hyphen).
 */
export function plzPruefen(wert: string, land?: string | null): Pruefergebnis {
  const text = wert.trim();
  if (text === '') return fehler('Die Postleitzahl ist leer.');
  if (landIstDeutschland(land)) {
    const kompakt = ohneLeerraum(text).replace(/^D-?/i, '');
    return /^(?!00)\d{5}$/.test(kompakt)
      ? gut(kompakt)
      : fehler('Bitte eine deutsche Postleitzahl mit 5 Ziffern eingeben.', kompakt);
  }
  const zeichen = (land ?? '').trim().toUpperCase().replace(/\./g, '');
  const format = PLZ_FORMATE[zeichen];
  const gross = text.toUpperCase().replace(/\s+/g, ' ');
  if (format !== undefined) {
    const muster = new RegExp(`^${format.replace(/N/g, '\\d').replace(/A/g, '[A-Z]')}$`);
    return muster.test(gross)
      ? gut(gross)
      : fehler(`Die Postleitzahl passt nicht zum Format für ${zeichen} (${format}).`, gross);
  }
  return /^[A-Z0-9][A-Z0-9 -]{1,9}$/.test(gross)
    ? gut(gross, 'Die Postleitzahl im Ausland wurde nur grob geprüft.')
    : fehler(
        'Die Postleitzahl im Ausland hat 2 bis 10 Zeichen (Buchstaben, Ziffern, Leerzeichen, Bindestrich).',
        gross,
      );
}

/**
 * E-mail address: one `@`, a local part without blanks and brackets, a domain with at least one dot
 * and a top-level domain of letters; the domain is normalised to small letters. Deviation: letters
 * beyond ASCII in the local part are accepted but noted (some mail servers refuse them).
 */
export function emailPruefen(wert: string): Pruefergebnis {
  const kompakt = ohneLeerraum(wert);
  if (kompakt === '') return fehler('Die E-Mail-Adresse ist leer.');
  const at = kompakt.lastIndexOf('@');
  const lokal = kompakt.slice(0, at);
  const domain = kompakt.slice(at + 1).toLocaleLowerCase('de-DE');
  const lokalOk = /^[^\s@"(),:;<>[\]\\]+$/.test(lokal) && !/^\.|\.$|\.\./.test(lokal);
  const domainOk =
    /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+(?:\p{L}{2,63}|xn--[a-z0-9-]{2,59})$/u.test(
      domain,
    );
  if (at <= 0 || !lokalOk || !domainOk || kompakt.length > 254) {
    return fehler('Bitte eine E-Mail-Adresse wie name@beispiel.de eingeben.', kompakt);
  }
  // eslint-disable-next-line no-control-regex
  const nurAscii = (s: string) => /^[\u0000-\u007f]*$/.test(s);
  const hinweise = [
    nurAscii(lokal)
      ? undefined
      : 'Der Teil vor dem @ enthält Umlaute oder Sonderzeichen; manche Mailserver nehmen solche Adressen nicht an.',
    nurAscii(domain)
      ? undefined
      : 'Die Domain enthält Sonderzeichen – für den Versand ist die Punycode-Schreibweise (xn--…) nötig.',
  ].filter((h): h is string => h !== undefined);
  return hinweise.length === 0
    ? gut(`${lokal}@${domain}`)
    : gut(`${lokal}@${domain}`, hinweise.join(' '));
}

/**
 * Phone number, generous: digits and the usual separators (blank ( ) / . -), an optional leading
 * `+`, 5 to 15 digits (E.164 allows 15). A number that starts neither with 0 nor with + is accepted
 * with a note (area code missing?). Stored as written, blanks trimmed and folded.
 */
export function telefonPruefen(wert: string): Pruefergebnis {
  const text = wert.trim().replace(/\s+/g, ' ');
  if (text === '') return fehler('Die Telefonnummer ist leer.');
  if (!/^\+?[\d ()/.-]+$/.test(text) || /\+.*\+/.test(text)) {
    return fehler(
      'Eine Telefonnummer besteht aus Ziffern; erlaubt sind Leerzeichen, ( ) / . - und ein + am Anfang.',
      text,
    );
  }
  const ziffern = text.replace(/\D/g, '').length;
  if (ziffern < 5 || ziffern > 15) {
    return fehler('Eine Telefonnummer hat 5 bis 15 Ziffern.', text);
  }
  return /^(?:\+|\(?0)/.test(text)
    ? gut(text)
    : gut(text, 'Die Nummer beginnt nicht mit 0 oder +; fehlt die Vorwahl?');
}

// ------------------------------------------------------------------- days

export interface DatumOptionen {
  /** Earliest allowed day (default 1900-01-01). */
  readonly ab?: string;
  /** Today; default the local day. */
  readonly tag?: string;
  /** `fehler`: a day after today is wrong; `hinweis`: only noted; `erlaubt` (default): fine. */
  readonly zukunft?: 'fehler' | 'hinweis' | 'erlaubt';
}

/** A written day: `JJJJ-MM-TT` or the German `T.M.JJJJ` → ISO, `undefined` when not readable. */
export function datumLesen(wert: string): string | undefined {
  const text = wert.trim();
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  const iso = de
    ? `${de[3] ?? ''}-${(de[2] ?? '').padStart(2, '0')}-${(de[1] ?? '').padStart(2, '0')}`
    : text;
  return istTag(iso) ? iso : undefined;
}

/** A real calendar day, not before `ab` (1900), a day after today as configured. */
export function datumPruefen(wert: string, optionen: DatumOptionen = {}): Pruefergebnis {
  if (wert.trim() === '') return fehler('Das Datum ist leer.');
  const tag = datumLesen(wert);
  if (tag === undefined) {
    return fehler('Bitte einen echten Kalendertag eingeben, zum Beispiel 31.12.1990.');
  }
  const ab = optionen.ab ?? '1900-01-01';
  if (tag < ab) return fehler(`Das Datum liegt vor dem ${deutsch(ab)}.`, tag);
  const heut = optionen.tag ?? heute();
  const zukunft = optionen.zukunft ?? 'erlaubt';
  if (tag > heut && zukunft === 'fehler') return fehler('Das Datum liegt in der Zukunft.', tag);
  if (tag > heut && zukunft === 'hinweis') return gut(tag, 'Das Datum liegt in der Zukunft.');
  return gut(tag);
}

const deutsch = (tag: string) => `${tag.slice(8)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`;

/** Leap year by the Gregorian rule. */
const schaltjahr = (jahr: number) => (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;

/** The birthday of a year: 29 February counts on 28 February in a non-leap year (as `geburtstagImJahr` in ansichten/familien.ts; copied, the check layer does not import views). */
const geburtstagIn = (geburt: string, jahr: number): string => {
  const md = geburt.slice(5) === '02-29' && !schaltjahr(jahr) ? '02-28' : geburt.slice(5);
  return `${String(jahr).padStart(4, '0')}-${md}`;
};

/** Date of birth: a real day, not before 1900, not in the future; older than 110 years is noted. */
export function geburtsdatumPruefen(wert: string, tag: string = heute()): Pruefergebnis {
  const e = datumPruefen(wert, { tag, zukunft: 'fehler' });
  if (!e.ok || e.normalisiert === undefined) return e;
  // full years: one less while the birthday of this year is still ahead
  const jahr = Number(tag.slice(0, 4));
  const alter =
    jahr - Number(e.normalisiert.slice(0, 4)) - (tag < geburtstagIn(e.normalisiert, jahr) ? 1 : 0);
  return alter > 110
    ? auffaellig('Die Person wäre älter als 110 Jahre. Stimmt das Geburtsjahr?', e.normalisiert)
    : e;
}

// ------------------------------------------------- tax and social insurance

/** Steuerliche Identifikationsnummer (§ 139b AO): 11 digits, digit pattern, ISO 7064 MOD 11,10. */
export function steuerIdPruefen(wert: string): Pruefergebnis {
  const id = ohneLeerraum(wert);
  if (!/^\d{11}$/.test(id))
    return fehler('Die Steuer-Identifikationsnummer hat genau 11 Ziffern.', id);
  if (id.startsWith('0')) return fehler('Eine Steuer-Identifikationsnummer beginnt nie mit 0.', id);
  const rumpf = id.slice(0, 10);
  const zaehler = new Map<string, number>();
  for (const z of rumpf) zaehler.set(z, (zaehler.get(z) ?? 0) + 1);
  const mehrfach = [...zaehler.values()].filter((n) => n > 1);
  const musterOk =
    mehrfach.length === 1 && (mehrfach[0] === 2 || (mehrfach[0] === 3 && !/(\d)\1\1/.test(rumpf)));
  if (!musterOk)
    return fehler('Diese Ziffernfolge ist als Steuer-Identifikationsnummer nicht möglich.', id);
  let produkt = 10;
  for (const z of rumpf) {
    const summe = (Number(z) + produkt) % 10 || 10;
    produkt = (summe * 2) % 11;
  }
  const pruef = 11 - produkt === 10 ? 0 : 11 - produkt;
  return pruef === Number(id[10])
    ? gut(id)
    : fehler('Die Steuer-Identifikationsnummer stimmt nicht (Prüfziffer).', id);
}

const SV_GEWICHTE = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1] as const;

/**
 * Versicherungsnummer der Rentenversicherung (§ 147 SGB VI): 8 digits, a letter, 3 digits, the last
 * is the check digit (the letter counts as its two-digit alphabet position). The birth-date part is
 * not checked.
 */
export function svNummerPruefen(wert: string): Pruefergebnis {
  const nr = ohneLeerraum(wert).toUpperCase();
  if (!/^\d{8}[A-Z]\d{3}$/.test(nr)) {
    return fehler(
      'Die Versicherungsnummer hat 12 Stellen: 8 Ziffern, einen Buchstaben und 3 Ziffern.',
      nr,
    );
  }
  const ziffern = nr.slice(0, 8) + String(nr.charCodeAt(8) - 64).padStart(2, '0') + nr.slice(9, 11);
  let summe = 0;
  SV_GEWICHTE.forEach((g, i) => {
    const p = Number(ziffern[i]) * g;
    summe += Math.floor(p / 10) + (p % 10);
  });
  return summe % 10 === Number(nr.slice(11))
    ? gut(nr)
    : fehler('Die Versicherungsnummer stimmt nicht (Prüfziffer).', nr);
}

// ------------------------------------------------------------------ values

export interface ZahlOptionen {
  readonly min?: number;
  readonly max?: number;
  readonly ganz?: boolean;
  /** Above this a note (`ok: true`). */
  readonly warnAb?: number;
}

/** A number in a range (the Fragebogen's `min`/`max`/`warnAbove` of number fields). */
export function zahlPruefen(wert: string | number, o: ZahlOptionen = {}): Pruefergebnis {
  // a dot before three digits (`1.000`) or a text is not a number here (R12-1), never Number()'s guess
  const n = typeof wert === 'number' ? wert : (zahlParsen(wert) ?? Number.NaN);
  if (!Number.isFinite(n))
    return fehler('Bitte eine eindeutige Zahl eingeben (z. B. 1000 oder 12,5).');
  const text = String(n);
  if (o.ganz && !Number.isInteger(n)) return fehler('Bitte eine ganze Zahl eingeben.', text);
  if (o.min !== undefined && n < o.min)
    return fehler(`Der Wert darf nicht unter ${o.min} liegen.`, text);
  if (o.max !== undefined && n > o.max)
    return fehler(`Der Wert darf nicht über ${o.max} liegen.`, text);
  return o.warnAb !== undefined && n > o.warnAb
    ? gut(text, 'Der Wert ist ungewöhnlich hoch.')
    : gut(text);
}

/** A required value is missing when it is empty or blank. */
export function pflichtPruefen(wert: unknown): Pruefergebnis {
  return wert === null || wert === undefined || (typeof wert === 'string' && wert.trim() === '')
    ? fehler('Diese Angabe fehlt.')
    : gut(String(wert));
}
