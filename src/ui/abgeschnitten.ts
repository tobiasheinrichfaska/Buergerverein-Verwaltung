// UI-21: long lists show only their first entries; the cut used to be silent, so a list looked complete.

export interface Abschnitt<T> {
  readonly zeigen: readonly T[];
  /** The line under the list when something was left out, else `undefined`. */
  readonly mehr: string | undefined;
}

/** The first `n` entries and, when there are more, a line saying how many are not shown. */
export function ersteN<T>(liste: readonly T[], n: number, zusatz = ''): Abschnitt<T> {
  const rest = liste.length - n;
  return {
    zeigen: liste.slice(0, n),
    mehr:
      rest > 0
        ? `${rest.toLocaleString('de-DE')} weitere nicht gezeigt (die ersten ${n.toLocaleString('de-DE')} von ${liste.length.toLocaleString('de-DE')}).${zusatz ? ` ${zusatz}` : ''}`
        : undefined,
  };
}

export const SUCHE_EINGRENZEN = 'Bitte die Suche eingrenzen.';
