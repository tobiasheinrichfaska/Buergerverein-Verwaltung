// Checks for the club's own fields that the field table of `feld.ts` does not know: tax numbers and
// the register entry (needed for the e-invoice, § 14 UStG). The rules are those of the e-invoice
// writer, so the page „Vereinsdaten“ and the invoice form never disagree.
import { steuernummerGueltig, ustIdGueltig } from 'e-rechnung-schreiber';
import { auffaellig, fehler, gut, type Pruefergebnis } from './ergebnis';
import { feldPruefen } from './feld';
import { bicPasstZuIban, glaeubigerIdPruefen } from './pruefungen';

const ohneLeer = (s: string) => s.replace(/\s+/g, '');

/** Form of a VAT number: `DE` and nine digits, other countries two letters and 2–12 characters. Not the check digit. */
export function ustIdPruefen(wert: string): Pruefergebnis {
  const t = ohneLeer(wert).toUpperCase();
  if (t === '') return fehler('Die USt-IdNr. ist leer.');
  return ustIdGueltig(t)
    ? gut(t)
    : fehler(
        'Die USt-IdNr. hat in Deutschland die Form DE und neun Ziffern, zum Beispiel DE123456789.',
        t,
      );
}

/** 10 to 13 digits, slashes and blanks allowed (the form differs from state to state). */
export function steuernummerPruefen(wert: string): Pruefergebnis {
  const t = wert.trim();
  if (t === '') return fehler('Die Steuernummer ist leer.');
  return steuernummerGueltig(t)
    ? gut(t)
    : fehler('Die Steuernummer hat 10 bis 13 Ziffern, auch mit Schrägstrichen.', t);
}

/** The register number is free text; only an unusually long entry is pointed at. */
export function registernummerPruefen(wert: string): Pruefergebnis {
  const t = wert.trim();
  if (t === '') return fehler('Die Registernummer ist leer.');
  return t.length > 60 ? auffaellig('Die Registernummer ist ungewöhnlich lang.', t) : gut(t);
}

/** The other bank fields of the club, as stored (empty or missing = not known). */
export interface VereinBankKontext {
  readonly iban?: string;
  readonly bic?: string;
}

/**
 * The note for a value typed into a field of the `verein` object, or `undefined` (fine, empty, or no
 * check exists). For `bic` and `iban` the other one of the club is needed too: a BIC whose country
 * does not fit the IBAN is noted (the same rule as for a bank account). Never blocks saving.
 */
export function vereinFeldHinweis(
  feld: string,
  wert: string,
  kontext: VereinBankKontext = {},
): string | undefined {
  if (wert.trim() === '') return undefined;
  if (feld === 'bic' || feld === 'iban') {
    const e = feldPruefen('verein', feld, wert);
    if (e !== undefined && !e.ok) return e.meldung;
    const paar =
      feld === 'bic'
        ? bicPasstZuIban(kontext.iban ?? '', wert)
        : bicPasstZuIban(wert, kontext.bic ?? '');
    return paar.meldung;
  }
  const e =
    feld === 'glaeubigerId'
      ? glaeubigerIdPruefen(wert)
      : feld === 'ustId'
        ? ustIdPruefen(wert)
        : feld === 'steuernummer'
          ? steuernummerPruefen(wert)
          : feld === 'registernummer'
            ? registernummerPruefen(wert)
            : feldPruefen('verein', feld, wert);
  return e === undefined || (e.ok && e.meldung === undefined) ? undefined : e.meldung;
}
