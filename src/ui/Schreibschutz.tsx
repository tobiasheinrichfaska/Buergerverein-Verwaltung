import type { ReactNode } from 'react';
import { useBestand } from './bestandKontext';
import { useSeitenRecht } from './rechteKontext';

/**
 * Wraps what changes the stock (forms, editors, buttons that write): in a tab that only reads, or on a
 * page the user has no write right for (rights per page), every field and button inside is disabled,
 * so nothing can even be typed (owner decision 2026-11-20) — the change is not refused at saving, it cannot be
 * started. Reading (lists, search, history, downloads) stays outside of it.
 */
export function Schreibschutz({ children }: { children: ReactNode }) {
  const { nurLesen } = useBestand();
  const recht = useSeitenRecht();
  return (
    <fieldset
      disabled={nurLesen || !recht.schreiben}
      style={{ border: 'none', margin: 0, padding: 0, minWidth: 0, display: 'contents' }}
    >
      {children}
    </fieldset>
  );
}
