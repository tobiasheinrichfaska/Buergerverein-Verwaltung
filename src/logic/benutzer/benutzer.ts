// The users of this device (until the server takes over): identifier, display name, passphrase hash,
// failed attempts. No plain passphrase is ever stored, returned or put into a message.
import { hashErzeugen, hashPruefen } from './hash';
import { kennungNormal, kennungPruefen, passphrasePruefen, sperreRestMs } from './regeln';

export interface Benutzer {
  readonly kennung: string;
  readonly anzeigename: string;
  readonly hash: string;
  /** Failed attempts in a row. */
  readonly fehlversuche: number;
  /** Time (ms since 1970) of the last failed attempt; 0 = none. */
  readonly letzterFehlversuch: number;
  /**
   * Set for a user created by someone else: the start passphrase must be changed at the first login
   * (Verein decision 2026-11-20). Absent = no.
   */
  readonly passphraseAendernNoetig?: boolean;
}

export type Benutzerliste = readonly Benutzer[];

export type Ergebnis<T> =
  | { readonly ok: true; readonly liste: Benutzerliste; readonly wert: T }
  | { readonly ok: false; readonly fehler: string; readonly liste?: Benutzerliste };

const nein = (fehler: string) => ({ ok: false as const, fehler });
const finde = (liste: Benutzerliste, kennung: string) =>
  liste.find((b) => b.kennung === kennungNormal(kennung));

function neuerBenutzer(
  liste: Benutzerliste,
  kennung: string,
  anzeigename: string,
  passphrase: string,
) {
  const k = kennungPruefen(kennung) ?? passphrasePruefen(passphrase);
  if (k) return k;
  if (anzeigename.trim() === '') return 'Der Anzeigename fehlt.';
  if (finde(liste, kennung)) return 'Diese Kennung gibt es schon.';
  return undefined;
}

/** Setup: creates the first user. Refused as soon as a user exists. */
export async function einrichten(
  liste: Benutzerliste,
  kennung: string,
  anzeigename: string,
  passphrase: string,
): Promise<Ergebnis<string>> {
  if (liste.length > 0)
    return nein('Es gibt schon einen Benutzer; Einrichtung nicht mehr möglich.');
  return hinzufuegen(liste, kennung, anzeigename, passphrase);
}

/** Further users are created by a logged-in user (`angemeldet` must be on the list). */
export async function anlegen(
  liste: Benutzerliste,
  angemeldet: string | undefined,
  kennung: string,
  anzeigename: string,
  passphrase: string,
): Promise<Ergebnis<string>> {
  if (angemeldet === undefined || !finde(liste, angemeldet))
    return nein('Nur ein angemeldeter Benutzer kann weitere Benutzer anlegen.');
  return hinzufuegen(liste, kennung, anzeigename, passphrase, true);
}

async function hinzufuegen(
  liste: Benutzerliste,
  kennung: string,
  anzeigename: string,
  passphrase: string,
  startPassphrase = false,
): Promise<Ergebnis<string>> {
  const f = neuerBenutzer(liste, kennung, anzeigename, passphrase);
  if (f) return nein(f);
  const b: Benutzer = {
    kennung: kennungNormal(kennung),
    anzeigename: anzeigename.trim(),
    hash: await hashErzeugen(passphrase),
    fehlversuche: 0,
    letzterFehlversuch: 0,
    ...(startPassphrase ? { passphraseAendernNoetig: true } : {}),
  };
  return { ok: true, liste: [...liste, b], wert: b.kennung };
}

export type Anmeldung =
  | { readonly art: 'ok'; readonly liste: Benutzerliste; readonly kennung: string }
  /** Wrong identifier or passphrase (not told apart on purpose). */
  | { readonly art: 'falsch'; readonly liste: Benutzerliste }
  | { readonly art: 'gesperrt'; readonly restMs: number };

export async function anmelden(
  liste: Benutzerliste,
  kennung: string,
  passphrase: string,
  jetztMs: number,
): Promise<Anmeldung> {
  const b = finde(liste, kennung);
  if (!b) {
    await hashErzeugen(passphrase); // similar effort as for a known user
    return { art: 'falsch', liste };
  }
  const rest = sperreRestMs(b.fehlversuche, b.letzterFehlversuch, jetztMs);
  if (rest > 0) return { art: 'gesperrt', restMs: rest };
  const setze = (neu: Benutzer) => liste.map((x) => (x.kennung === b.kennung ? neu : x));
  if (await hashPruefen(passphrase, b.hash))
    return {
      art: 'ok',
      kennung: b.kennung,
      liste: setze({ ...b, fehlversuche: 0, letzterFehlversuch: 0 }),
    };
  return {
    art: 'falsch',
    liste: setze({ ...b, fehlversuche: b.fehlversuche + 1, letzterFehlversuch: jetztMs }),
  };
}

/** A logged-in user changes their own passphrase; the old one must be given. */
export async function passphraseAendern(
  liste: Benutzerliste,
  kennung: string,
  alt: string,
  neu: string,
  jetztMs: number,
): Promise<Ergebnis<null>> {
  const b = finde(liste, kennung);
  if (!b) return nein('Benutzer unbekannt.');
  const f = passphrasePruefen(neu);
  if (f) return nein(f);
  if (b.passphraseAendernNoetig && neu === alt)
    return nein('Die neue Passphrase muss sich von der Start-Passphrase unterscheiden.');
  // the old passphrase is guessed against the same lockout as the login
  const rest = sperreRestMs(b.fehlversuche, b.letzterFehlversuch, jetztMs);
  if (rest > 0)
    return nein(`Zu viele Fehlversuche. Bitte ${Math.ceil(rest / 1000)} Sekunden warten.`);
  const setze = (x: Benutzer) => liste.map((y) => (y.kennung === b.kennung ? x : y));
  if (!(await hashPruefen(alt, b.hash)))
    return {
      ok: false,
      fehler: 'Die alte Passphrase stimmt nicht.',
      liste: setze({ ...b, fehlversuche: b.fehlversuche + 1, letzterFehlversuch: jetztMs }),
    };
  const hash = await hashErzeugen(neu);
  return {
    ok: true,
    wert: null,
    liste: setze({
      kennung: b.kennung,
      anzeigename: b.anzeigename,
      hash,
      fehlversuche: 0,
      letzterFehlversuch: 0,
    }),
  };
}
