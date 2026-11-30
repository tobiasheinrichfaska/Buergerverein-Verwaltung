// The write lock for the pages (decision F′): one `SperreDienst` per login, mounted inside the sync
// (`AbgleichAnbieter`). Outside the provider (tests of single pages) the lock regime is simply off, so
// every page works as before. The hook lives next to its provider on purpose (one import for the pages).
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { SperreDienst, type SperreAnsicht, type SperreServer } from '../io/sperre';
import { istUngesendet } from '../logic/abgleich/betrieb';
import { oberflaeche } from '../logic/sperre/oberflaeche';
import { useAbgleich } from './abgleichKontext';
import { useBenutzer } from './benutzerKontext';

const AUS: SperreAnsicht = {
  zustand: { art: 'inaktiv' },
  oberflaeche: oberflaeche({ art: 'inaktiv' }, 0),
  rueckfrage: false,
  jetzt: 0,
};

export interface SperreZugang {
  /** `undefined` outside the provider or without a sync. */
  readonly dienst: SperreDienst | undefined;
  readonly ansicht: SperreAnsicht;
}

// exported for the tests of the bar, which render it without a service
// eslint-disable-next-line react-refresh/only-export-components
export const SperreKontext = createContext<SperreZugang>({ dienst: undefined, ansicht: AUS });

// eslint-disable-next-line react-refresh/only-export-components
export const useSperre = (): SperreZugang => useContext(SperreKontext);

const EREIGNISSE = ['keydown', 'pointerdown', 'input', 'wheel', 'touchstart'] as const;

export function SperreAnbieter({
  children,
  dienst: gegeben,
}: {
  children: ReactNode;
  /** Tests hand in their own service. */
  dienst?: SperreDienst;
}) {
  const { betrieb } = useAbgleich();
  const { benutzer } = useBenutzer();
  const dienst = useMemo(() => {
    if (gegeben) return gegeben;
    if (!betrieb) return undefined;
    return new SperreDienst({
      kasten: betrieb.kasten,
      server: () => {
        const s = betrieb.server();
        return s && typeof s.sperreStatus === 'function' ? (s as SperreServer) : undefined;
      },
      stand: async () => (await betrieb.maschine()?.status())?.eingang ?? 0,
      abgleichen: async () => {
        await betrieb.anstossen();
        const z = betrieb.zustand();
        if (z.phase !== 'aktiv') return 'dieses Gerät gehört noch nicht zum Verein';
        if (z.offline) return 'keine Verbindung zum Server';
        return z.fehler;
      },
      // R4-1: what the server holds but this device has not fetched back yet is at the club: the lock may go
      ungespeichert: () => istUngesendet(betrieb.zustand()),
      vollstand: async () => void (await betrieb.maschine()?.vollstandSichern()),
      sichtbar: () => document.visibilityState !== 'hidden',
    });
  }, [betrieb, gegeben]);
  useEffect(() => {
    dienst?.benutzerSetzen(benutzer);
  }, [dienst, benutzer]);
  useEffect(() => {
    if (!dienst) return;
    // before the first round of the sync (the parent's effect runs after this one)
    betrieb?.sperreSetzen(dienst);
    void dienst.starten();
    const aktiv = () => dienst.aktivitaet();
    for (const e of EREIGNISSE) window.addEventListener(e, aktiv, { passive: true, capture: true });
    const sichtbar = () => {
      if (document.visibilityState === 'visible') void dienst.aktualisieren();
    };
    document.addEventListener('visibilitychange', sichtbar);
    return () => {
      for (const e of EREIGNISSE) window.removeEventListener(e, aktiv, { capture: true });
      document.removeEventListener('visibilitychange', sichtbar);
      dienst.beenden();
      betrieb?.sperreSetzen(undefined);
    };
  }, [dienst, betrieb]);
  const ansicht = useSyncExternalStore(
    (f) => dienst?.abonnieren(f) ?? (() => undefined),
    () => dienst?.ansicht() ?? AUS,
  );
  return <SperreKontext.Provider value={{ dienst, ansicht }}>{children}</SperreKontext.Provider>;
}
