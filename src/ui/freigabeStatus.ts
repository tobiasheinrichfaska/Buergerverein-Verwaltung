// What the device knows of the releases, for the red bar and the „Stand · aktuell“ line: the worker's
// note of a refused file, else sw.js on the server not matching the release; the newest checked
// release (from the server, else what the worker took last) against the running Stand.
import { useEffect, useState } from 'react';
import { freigabeMoeglich, freigabeStand, neuesteFreigabe, swPruefen } from '../io/freigabe';
import { aktualitaet, type Aktualitaet } from '../logic/freigabe/freigabe';

const ALLE_MS = 10 * 60_000;

export interface FreigabeAnzeige {
  readonly warnung: string | undefined;
  readonly aktuell: Aktualitaet;
}

export function useFreigabeAnzeige(laufend: string): FreigabeAnzeige {
  const [anzeige, setAnzeige] = useState<FreigabeAnzeige>({
    warnung: undefined,
    aktuell: 'unbekannt',
  });
  useEffect(() => {
    if (!freigabeMoeglich()) return undefined;
    let weg = false;
    const pruefen = () =>
      Promise.all([freigabeStand(), swPruefen(), neuesteFreigabe()])
        .then(([stand, sw, neu]) => {
          if (weg) return;
          setAnzeige({
            warnung: stand?.warnung ?? (sw ? `Service Worker: ${sw}` : undefined),
            aktuell: aktualitaet(laufend, neu?.stand ?? stand?.stand),
          });
        })
        .catch(() => undefined);
    void pruefen();
    const uhr = window.setInterval(() => void pruefen(), ALLE_MS);
    // the browser found a new sw.js: check it before it takes over at the next start
    let reg: ServiceWorkerRegistration | undefined;
    void navigator.serviceWorker?.getRegistration().then((r) => {
      reg = r;
      r?.addEventListener('updatefound', pruefen);
    });
    return () => {
      weg = true;
      window.clearInterval(uhr);
      reg?.removeEventListener('updatefound', pruefen);
    };
  }, [laufend]);
  return anzeige;
}

/** The line in the top bar: „Stand abc1234 · aktuell“. */
export function standText(laufend: string, a: Aktualitaet): string {
  const wort =
    a === 'aktuell'
      ? 'aktuell'
      : a === 'nicht-aktuell'
        ? 'nicht aktuell'
        : 'Freigabe nicht geprüft';
  return `Stand ${laufend} · ${wort}`;
}
