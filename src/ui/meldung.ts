// NEU-F: a page's one message line held success and failure as the same plain text, shown as a neutral
// `role="status"`; a failure then looked like a notice. A message now says which it is.

export interface Meldung {
  readonly text: string;
  readonly fehler: boolean;
}

export const erfolg = (text: string): Meldung => ({ text, fehler: false });

export const fehlerAus = (e: unknown): Meldung => ({
  text: e instanceof Error ? e.message : String(e),
  fehler: true,
});

/** UI-20: a load that failed is shown with its reason instead of leaving the part out silently. */
export const ladefehler = (was: string, e: unknown): string =>
  `${was} ließ sich nicht lesen: ${e instanceof Error ? e.message : String(e)}`;

/** A failure is announced at once (`alert`), a success politely (`status`). */
export const rolle = (m: Meldung): 'alert' | 'status' => (m.fehler ? 'alert' : 'status');

/** The text colour of a message line: red for a failure, else the page's own. */
export const farbe = (m: Meldung): string | undefined => (m.fehler ? '#cf222e' : undefined);
