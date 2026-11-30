// The help's control: which place of the app is shown (pages report themselves, sub-pages on a higher
// level), and opening the help window for that place, for a topic or for the table of contents.
import { createContext, useContext, useEffect } from 'react';
import type { HilfeOrt } from '../../logic/hilfe/orte';

/** The topic of a place (the one reported now when none is given), a topic, or the table of contents. */
export type HilfeZiel =
  | { readonly art: 'ort'; readonly ort?: HilfeOrt }
  | { readonly art: 'thema'; readonly id: string }
  | { readonly art: 'inhalt' };

export interface HilfeSteuerung {
  /** The deepest place reported now (a tab or an opened member over its page). */
  readonly ort: HilfeOrt | undefined;
  readonly oeffnen: (ziel: HilfeZiel) => void;
  /** Reports a place on a level (0 = page, 1 = sub-page); the returned function withdraws it. */
  readonly melden: (ebene: number, ort: HilfeOrt) => () => void;
}

export const HilfeKontext = createContext<HilfeSteuerung>({
  ort: undefined,
  oeffnen: () => undefined,
  melden: () => () => undefined,
});

export const useHilfe = (): HilfeSteuerung => useContext(HilfeKontext);

/** Reports this part of the app as the place „Hilfe zu dieser Seite“ is for, while it is shown. */
export function useHilfeOrt(ort: HilfeOrt | undefined, ebene = 1): void {
  const { melden } = useHilfe();
  useEffect(() => (ort === undefined ? undefined : melden(ebene, ort)), [melden, ebene, ort]);
}
