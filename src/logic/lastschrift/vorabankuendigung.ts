// Pre-notification of a SEPA direct debit (Vereinsentscheidung Nr. 16: „Vorabankündigung per E-Mail,
// wo möglich“). The member must be told before the collection: amount, due day, mandate reference and
// creditor id. Default 14 calendar days before the due day; shorter by agreement (fee rules, statutes or
// the mandate text); with an unchanged fee one announcement of the rhythm is enough — the club decides.
// Pure logic: it writes texts and names the channel (e-mail where an address exists, else letter).
// Nothing is sent and nothing is stored.
import { ibanMaskieren, euroText } from '../ansichten/einzugAnsicht';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { emailPruefen } from '../pruefung/pruefungen';
import { tagePlus, type Einzug } from 'sepa-lastschrift';
import type { EinzugZeile } from './einzug';

export const STANDARD_VORLAUF_TAGE = 14;

export type Kanal = 'email' | 'brief';

export interface Vorabankuendigung {
  readonly mitgliedsnummer: string;
  readonly name: string;
  readonly kanal: Kanal;
  /** Only for the channel `email`. */
  readonly email?: string;
  readonly betragCent: number;
  readonly ausfuehrung: Tag;
  readonly text: string;
}

export interface VorabOptionen {
  /** Today (the logic reads no clock). */
  readonly heute: Tag;
  /** Days of notice agreed with the members (1–14, default 14). */
  readonly vorlaufTage?: number;
  /** Default: the first batch's execution day of the run. */
  readonly ausfuehrung?: Tag;
  /** Signature line of the text. */
  readonly vereinsname?: string;
  /** E-mail address of a row, if known (see `emailFuerZeile`). */
  readonly emailVon?: (zeile: EinzugZeile) => string | undefined;
}

export interface VorabErgebnis {
  readonly eintraege: readonly Vorabankuendigung[];
  readonly anzahlEmail: number;
  readonly anzahlBrief: number;
  readonly ausfuehrung?: Tag;
  /** Latest day to send. */
  readonly frist?: Tag;
  /** The latest day has passed already. */
  readonly versaeumt: boolean;
  readonly warnungen: readonly string[];
}

/** Latest day to send the announcement: `vorlaufTage` calendar days before the execution day. */
export function ankuendigungsFrist(ausfuehrung: Tag, vorlaufTage: number): Tag {
  return tagePlus(ausfuehrung, -vorlaufTage);
}

const datum = (t: Tag): string => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

function text(
  z: EinzugZeile,
  ausfuehrung: Tag,
  glaeubigerId: string,
  vereinsname: string | undefined,
): string {
  const p = z.posten;
  return [
    `Guten Tag ${p.schuldnerName},`,
    '',
    `wir kündigen Ihnen an: Wir ziehen Ihren Mitgliedsbeitrag in Höhe von ${euroText(p.betragCent)} am ${datum(ausfuehrung)} per SEPA-Lastschrift von Ihrem Konto ein.`,
    '',
    `Mandatsreferenz: ${p.mandatsreferenz}`,
    `Gläubiger-Identifikationsnummer: ${glaeubigerId}`,
    `Ihre IBAN: ${ibanMaskieren(p.schuldnerIban)}`,
    `Verwendungszweck: ${p.verwendungszweck}`,
    '',
    'Bitte sorgen Sie für ausreichende Deckung auf Ihrem Konto.',
    '',
    'Mit freundlichen Grüßen',
    vereinsname ?? '',
  ]
    .join('\n')
    .trimEnd();
}

/** One announcement per collectable row, in the order of the rows. */
export function vorabankuendigungenErzeugen(
  ergebnis: { readonly einzug?: Einzug | undefined; readonly zeilen: readonly EinzugZeile[] },
  opt: VorabOptionen,
): VorabErgebnis {
  const vorlauf = opt.vorlaufTage ?? STANDARD_VORLAUF_TAGE;
  const ausfuehrung = opt.ausfuehrung ?? ergebnis.einzug?.sammler[0]?.ausfuehrungsdatum;
  if (ausfuehrung === undefined || ergebnis.zeilen.length === 0) {
    return { eintraege: [], anzahlEmail: 0, anzahlBrief: 0, versaeumt: false, warnungen: [] };
  }
  const glaeubigerId = ergebnis.einzug?.glaeubiger.glaeubigerId ?? '';
  const eintraege = ergebnis.zeilen.map<Vorabankuendigung>((z) => {
    const roh = opt.emailVon?.(z)?.trim();
    const email = roh && emailPruefen(roh).ok ? roh : undefined;
    return {
      mitgliedsnummer: z.mitgliedsnummer,
      name: z.posten.schuldnerName,
      kanal: email ? 'email' : 'brief',
      ...(email ? { email } : {}),
      betragCent: z.posten.betragCent,
      ausfuehrung,
      text: text(z, ausfuehrung, glaeubigerId, opt.vereinsname),
    };
  });
  const frist = ankuendigungsFrist(ausfuehrung, vorlauf);
  const versaeumt = frist < opt.heute;
  return {
    eintraege,
    anzahlEmail: eintraege.filter((e) => e.kanal === 'email').length,
    anzahlBrief: eintraege.filter((e) => e.kanal === 'brief').length,
    ausfuehrung,
    frist,
    versaeumt,
    warnungen: versaeumt
      ? [
          `Der späteste Versandtag (${datum(frist)}, ${vorlauf} Tage vor dem Ausführungsdatum) ist schon vorbei: das Ausführungsdatum später wählen oder eine kürzere Frist mit den Mitgliedern vereinbart haben.`,
        ]
      : [],
  };
}

const feldText = (o: Objekt | undefined, f: string, tag: Tag) => {
  const w = o ? wertAm(o.felder[f], tag) : null;
  return w === null ? '' : String(w);
};

/**
 * The e-mail address for a row: first an e-mail contact of the account holder (person of the mandate's
 * bank account), then of the payer of the membership. Only addresses that pass the check count.
 */
export function emailFuerZeile(b: Bestand, z: EinzugZeile, tag: Tag): string | undefined {
  const mandat = b.objekte.get(z.mandatId);
  const mitgliedschaft = b.objekte.get(z.mitgliedschaftId);
  const halter = b.objekte.get(mandat?.bezug.bankverbindungId ?? '')?.bezug.personId;
  const zahler = mitgliedschaft ? feldText(mitgliedschaft, 'zahlerPersonId', tag) : '';
  const personen = [halter, zahler].filter((x): x is string => !!x);
  for (const pid of personen) {
    for (const o of b.objekte.values()) {
      if (o.art !== 'kontakt' || o.bezug.personId !== pid) continue;
      // the kind is part of the reference, not a field (`kontaktAnlegen`)
      if (o.bezug.art !== 'email') continue;
      const adresse = feldText(o, 'wert', tag).trim();
      if (adresse !== '' && emailPruefen(adresse).ok) return adresse;
    }
  }
  return undefined;
}
