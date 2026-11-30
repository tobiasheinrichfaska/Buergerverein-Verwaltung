// The sync with the club's server for the pages (#20b): one `Betrieb` per login. It looks at what this device
// is (not enrolled, enrolled without a club, part of the club), switches the pages over to the machine once
// the club exists and runs the rounds. Mounted inside the login (`NurAngemeldet`): when the user logs out or
// is logged out for idleness, the runner ends and the pages work on the stock directly again.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { idbKasten, schreibsperreSetzen, type Kasten } from '../io/ablage';
import { abgleichVorSchreibenSetzen } from '../io/serverAbgleich';
import { Betrieb, type BetriebZustand } from '../io/abgleich/betrieb';
import { useBenutzer } from './benutzerKontext';
import { abmeldenNachRueckfrage } from './schreibvorgaenge';

interface AbgleichZugang {
  /** `undefined` outside the provider (tests of single pages). */
  readonly betrieb: Betrieb | undefined;
  readonly zustand: BetriebZustand | undefined;
}

const Kontext = createContext<AbgleichZugang>({ betrieb: undefined, zustand: undefined });

// the hook lives next to its provider on purpose (one import for the pages)
// eslint-disable-next-line react-refresh/only-export-components
export const useAbgleich = (): AbgleichZugang => useContext(Kontext);

/** The line for the top bar: empty while there is no sync. */
// eslint-disable-next-line react-refresh/only-export-components
export function statusKurz(z: BetriebZustand | undefined): string {
  if (!z || z.phase !== 'aktiv') return '';
  return z.zeile.stufe === 'ok' ? z.zeile.kurz : `⚠ ${z.zeile.kurz}`;
}

const kasten0 = { padding: 12, borderRadius: 8, background: '#fff8c5' } as const;

/** The device belongs to another user of the club: only the owner works here. */
function FremdesGeraet({ besitzer, abmelden }: { besitzer: string; abmelden: () => void }) {
  return (
    <main
      role="alertdialog"
      aria-label="Fremdes Gerät"
      style={{ display: 'grid', gap: 12, padding: 24, maxWidth: 520, margin: '0 auto' }}
    >
      <h1 style={{ margin: 0, fontSize: 22 }}>Dieses Gerät gehört einem anderen Benutzer</h1>
      <p style={{ margin: 0 }}>
        Im Verein arbeitet jedes Gerät nur für seinen Benutzer („{besitzer}“): so bleibt jede
        Änderung eindeutig zuzuordnen. Bitte melde Dich als „{besitzer}“ an, oder koppele ein
        eigenes Gerät.
      </p>
      <button type="button" onClick={abmelden} style={{ justifySelf: 'start' }}>
        Abmelden
      </button>
    </main>
  );
}

export function AbgleichAnbieter({
  children,
  kasten,
  betrieb: gegeben,
}: {
  children: ReactNode;
  kasten?: Kasten;
  /** Tests hand in their own runner. */
  betrieb?: Betrieb;
}) {
  const b = useBenutzer();
  // one runner for the life of the login
  const betrieb = useMemo(
    () => gegeben ?? new Betrieb({ kasten: kasten ?? idbKasten() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gegeben],
  );
  // before the effect below: the first round needs the user
  useEffect(() => {
    betrieb.benutzerSetzen(b.benutzer);
  }, [betrieb, b.benutzer]);
  const [bereit, setBereit] = useState(false);
  const [fehler, setFehler] = useState<string>();
  useEffect(() => {
    let weg = false;
    // the pages start only once it is known whether they work through the machine (else a first edit
    // could go to the stock directly)
    betrieb.neuPruefen().then(
      () => !weg && setBereit(true),
      (e: unknown) => {
        if (weg) return;
        setFehler(e instanceof Error ? e.message : String(e));
        setBereit(true);
      },
    );
    // a tab that takes over writing first brings the stock up to date with the club (`ui/bestand.tsx`)
    abgleichVorSchreibenSetzen(async () => {
      if (betrieb.zustand().phase !== 'aktiv') return;
      // this tab holds the lock already: the round may write although the flag is lifted only afterwards
      schreibsperreSetzen(false);
      try {
        await betrieb.vorSchreiben();
      } catch (e) {
        schreibsperreSetzen(true);
        throw e;
      }
    });
    // the words „vor 2 Min.“ move on with the clock
    const takt = setInterval(() => betrieb.auffrischen(), 30_000);
    return () => {
      weg = true;
      clearInterval(takt);
      abgleichVorSchreibenSetzen(undefined);
      betrieb.beenden();
    };
  }, [betrieb]);
  const zustand = useSyncExternalStore(
    (f) => betrieb.abonnieren(f),
    () => betrieb.zustand(),
  );
  if (!bereit) return <p style={{ padding: 16 }}>Lade …</p>;
  if (
    zustand.phase === 'aktiv' &&
    !betrieb.istBesitzer(b.benutzer) &&
    zustand.besitzer !== undefined
  )
    return (
      <FremdesGeraet
        besitzer={zustand.besitzer}
        abmelden={() => abmeldenNachRueckfrage(b.abmelden)}
      />
    );
  return (
    <Kontext.Provider value={{ betrieb, zustand }}>
      {fehler && (
        <p role="alert" style={{ ...kasten0, margin: 0, background: '#ffebe9' }}>
          Der Abgleich konnte nicht gestartet werden: {fehler}
        </p>
      )}
      {zustand.phase === 'aktiv' && !zustand.aufgenommen && (
        <p role="status" style={{ ...kasten0, margin: 0 }}>
          Dieses Gerät ist noch nicht in den Verein aufgenommen: das einladende Gerät muss die
          Antwort dieses Geräts einlesen (Seite „Geräte“). Bis dahin werden Änderungen von hier
          abgelehnt.
        </p>
      )}
      {children}
    </Kontext.Provider>
  );
}
