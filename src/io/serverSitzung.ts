// The login at the club's server (F') for the user who is logged in here. Right after the local login the
// device derives the login secret from the passphrase (`logic/speicher/anmeldegeheimnis`, apart from the key that
// wraps the data key) and keeps it in memory only; the runner (`Betrieb`) uses it to log in at the server, at its
// start and whenever the user changes. The passphrase itself is not kept, and the secret cannot unwrap anything.
// Without it (no login here, or a user the server does not know) the app works as before.
import { kennungNormal } from '../logic/benutzer/regeln';
import { anmeldegeheimnis, LOGIN_RUNDEN } from '../logic/speicher/anmeldegeheimnis';

export interface ServerSitzungDaten {
  /** The user's identifier as the server knows it. */
  readonly name: string;
  readonly geheimnis: string;
}

let daten: Promise<ServerSitzungDaten | undefined> | undefined;

/** After the local login: derives the secret in the background (about a second); never throws. */
export function serverSitzungVorbereiten(
  kennung: string,
  passphrase: string,
  runden = LOGIN_RUNDEN,
): void {
  const name = kennungNormal(kennung);
  daten = anmeldegeheimnis(passphrase, name, runden).then(
    (geheimnis) => ({ name, geheimnis }),
    () => undefined,
  );
}

/** What the runner logs in with; undefined when nobody is logged in here. */
export const serverSitzungDaten = (): Promise<ServerSitzungDaten | undefined> =>
  daten ?? Promise.resolve(undefined);

/** At logout: the secret is gone. */
export function serverSitzungLoeschen(): void {
  daten = undefined;
}
