/** Why the stock provider refuses to replace or discard the stock (shown to the user). */
export const NUR_LESEN =
  'Die App ist in einem anderen Tab geöffnet – dieser Tab zeigt den Bestand nur zum Lesen.';
export const MIT_ABGLEICH =
  'Mit dem Abgleich zum Vereinsserver geht das nicht: der Bestand gehört dem Verein, nicht diesem Gerät.';
export const OHNE_SPERRE =
  'Du hast die Schreibsperre nicht – bitte oben „Schreiben“ wählen. Ohne sie ist die App nur zum Lesen.';

export interface Lage {
  readonly mitAbgleich: boolean;
  readonly nurLesen: boolean;
  readonly ohneSperre: boolean;
}

/** The reason why the whole stock must not be replaced now; `undefined` when it may. */
export function ersetzenVerweigert(l: Lage): string | undefined {
  if (l.mitAbgleich) return MIT_ABGLEICH;
  if (l.nurLesen) return NUR_LESEN;
  return l.ohneSperre ? OHNE_SPERRE : undefined;
}

/** What the page „Sicherung“ says after a refused restore. */
export const ablehnungsText = (grund: string): string =>
  `Die Sicherung wurde nicht eingespielt: ${grund.replace(/\.$/, '')}. Der Bestand bleibt unverändert.`;
