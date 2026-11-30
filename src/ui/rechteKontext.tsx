import { createContext, useContext } from 'react';
import { darfSeiteLesen, darfSeiteSchreiben } from '../logic/rechte/rechte';
import type { RechteSeitenId } from '../logic/rechte/seiten';
import { heute } from '../logic/zeit';
import { benutzerName } from './benutzerName';
import { useBestand } from './bestandKontext';

/** The page a part of the app belongs to (set by `App` per page and by tabs with a right of their own). */
export const SeiteKontext = createContext<RechteSeitenId | undefined>(undefined);

export interface SeitenRecht {
  readonly lesen: boolean;
  readonly schreiben: boolean;
  /** Writing is refused because of rights (not because the tab only reads). */
  readonly wegenRechten: boolean;
}

/** Rights of the logged-in user for the surrounding page; everything allowed outside a page. */
export function useSeitenRecht(): SeitenRecht {
  const seite = useContext(SeiteKontext);
  const { stand } = useBestand();
  if (seite === undefined || !stand) return { lesen: true, schreiben: true, wegenRechten: false };
  const b = stand.abbildung.bestand;
  const lesen = darfSeiteLesen(b, benutzerName(), seite, heute());
  const schreiben = darfSeiteSchreiben(b, benutzerName(), seite, heute());
  return { lesen, schreiben, wegenRechten: !schreiben };
}

/** May the user read a (sub-)page? Used to hide tabs that carry a right of their own. */
export function useDarfLesen(seite: RechteSeitenId): boolean {
  const { stand } = useBestand();
  if (!stand) return true;
  return darfSeiteLesen(stand.abbildung.bestand, benutzerName(), seite, heute());
}
