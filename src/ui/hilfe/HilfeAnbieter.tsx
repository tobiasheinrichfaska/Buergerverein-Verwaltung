import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { themaFuerOrt } from '../../logic/hilfe/hilfe';
import type { HilfeOrt } from '../../logic/hilfe/orte';
import { HILFE_THEMEN } from '../../daten/hilfe';
import { HilfeKontext, type HilfeSteuerung, type HilfeZiel } from './hilfeKontext';
import { HilfeFenster } from './HilfeFenster';

interface Meldung {
  readonly ort: HilfeOrt;
  readonly marke: number;
}

/**
 * Holds the places reported by the pages and the help window. It wraps the whole app (also the login and
 * the lock pages), so help works before login, without rights and in read-only mode. The window lies over
 * the page: the page stays mounted, nothing typed there is lost.
 */
export function HilfeAnbieter({ children }: { children: ReactNode }) {
  const [orte, setOrte] = useState<Readonly<Record<number, Meldung>>>({});
  const [fenster, setFenster] = useState<{ thema: string | undefined; nr: number }>();
  const marken = useRef(0);
  const ebenen = Object.keys(orte).map(Number);
  const ort = ebenen.length > 0 ? orte[Math.max(...ebenen)]?.ort : undefined;
  const melden = useCallback((ebene: number, o: HilfeOrt) => {
    const marke = ++marken.current;
    setOrte((alt) => ({ ...alt, [ebene]: { ort: o, marke } }));
    return () =>
      setOrte((alt) => {
        if (alt[ebene]?.marke !== marke) return alt;
        return Object.fromEntries(Object.entries(alt).filter(([e]) => Number(e) !== ebene));
      });
  }, []);
  const oeffnen = useCallback(
    (ziel: HilfeZiel) => {
      const thema =
        ziel.art === 'thema'
          ? ziel.id
          : ziel.art === 'ort'
            ? themaFuerOrt(HILFE_THEMEN, ziel.ort ?? ort)?.id
            : undefined;
      setFenster((alt) => ({ thema, nr: (alt?.nr ?? 0) + 1 }));
    },
    [ort],
  );
  const wert = useMemo<HilfeSteuerung>(() => ({ ort, oeffnen, melden }), [ort, oeffnen, melden]);
  return (
    <HilfeKontext.Provider value={wert}>
      {children}
      {fenster && (
        <HilfeFenster
          key={fenster.nr}
          startThema={fenster.thema}
          onSchliessen={() => setFenster(undefined)}
        />
      )}
    </HilfeKontext.Provider>
  );
}
