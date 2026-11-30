// Rules for passphrases, user names, lockout after failed attempts and the idle logout.
// All times are milliseconds since 1970 passed in by the caller, so everything is testable.

export const PASSPHRASE_MIN = 10;
export const FEHLVERSUCHE_FREI = 5;
export const SPERRE_START_MS = 30_000;
export const SPERRE_MAX_MS = 60 * 60_000;
export const LEERLAUF_MS = 15 * 60_000;

/** An error text (German, for the screen), or `undefined` if the passphrase is acceptable. */
export function passphrasePruefen(passphrase: string): string | undefined {
  if ([...passphrase].length < PASSPHRASE_MIN)
    return `Die Passphrase braucht mindestens ${PASSPHRASE_MIN} Zeichen.`;
  if (passphrase.trim() === '') return 'Die Passphrase darf nicht nur aus Leerzeichen bestehen.';
  return undefined;
}

/** UI-9: a passphrase that is set (first user, own new one) is typed twice; a slip would lock the stock out. */
export function passphraseWiederholtPruefen(neu: string, wiederholt: string): string | undefined {
  return neu === wiederholt ? undefined : 'Die beiden Passphrasen sind nicht gleich.';
}

export const kennungNormal = (k: string) => k.trim().toLowerCase();

/** An error text, or `undefined`: 2–32 characters, letters, digits, `.`, `_`, `-`. */
export function kennungPruefen(kennung: string): string | undefined {
  if (!/^[a-z0-9._-]{2,32}$/.test(kennungNormal(kennung)))
    return 'Die Kennung hat 2 bis 32 Zeichen: Buchstaben, Ziffern, Punkt, Unterstrich, Bindestrich.';
  return undefined;
}

/** Waiting time after the given number of failed attempts in a row: none for the first 5, then
 *  30 s, doubling with every further failure, at most one hour. */
export function wartezeitMs(fehlversuche: number): number {
  if (fehlversuche < FEHLVERSUCHE_FREI) return 0;
  const stufe = fehlversuche - FEHLVERSUCHE_FREI;
  return Math.min(SPERRE_MAX_MS, SPERRE_START_MS * 2 ** Math.min(stufe, 20));
}

/** Milliseconds still to wait before the next attempt (0 = allowed now). */
export function sperreRestMs(fehlversuche: number, letzterFehlversuchMs: number, jetztMs: number) {
  const warte = wartezeitMs(fehlversuche);
  // a clock set back must not shorten the lockout: then the whole waiting time counts
  if (warte > 0 && jetztMs < letzterFehlversuchMs) return warte;
  return Math.max(0, letzterFehlversuchMs + warte - jetztMs);
}

/** True when the last input is 15 minutes or more ago. */
export function leerlaufErreicht(letzteEingabeMs: number, jetztMs: number): boolean {
  // a clock set back counts as idle (the log-out must not wait for the old time to return)
  return jetztMs < letzteEingabeMs || jetztMs - letzteEingabeMs >= LEERLAUF_MS;
}
