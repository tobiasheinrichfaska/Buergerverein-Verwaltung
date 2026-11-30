// The name of the logged-in user for the pages that write changes. The login (`BenutzerAnbieter`) sets
// it; until someone is logged in (tests, the example club without login) the name is `lokal`.
let name = 'lokal';

/** The user a change is attributed to (`erfasstVon`). */
export const benutzerName = (): string => name;

/** Called by the login when the user changes. */
export function benutzerNameSetzen(neu: string | undefined): void {
  name = neu && neu !== '' ? neu : 'lokal';
}
