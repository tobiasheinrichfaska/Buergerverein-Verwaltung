// The step that must run before a tab may write again (owner decision 2026-11-20): when the writing tab has
// closed and a waiting tab takes over, the stock is first brought up to date with the club's server.
// There is no server yet, so the default does nothing; the server client sets the real step here and
// the tab then stays read-only until it has finished (an error keeps the tab read-only and is shown).
export type AbgleichVorSchreiben = () => Promise<void>;

let schritt: AbgleichVorSchreiben = () => Promise.resolve();

/** The server client registers its sync step (default: none). */
export function abgleichVorSchreibenSetzen(neu: AbgleichVorSchreiben | undefined): void {
  schritt = neu ?? (() => Promise.resolve());
}

export const abgleichVorSchreiben = (): Promise<void> => schritt();
