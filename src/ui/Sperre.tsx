import { HilfeKnopf } from './hilfe/HilfeKnopf';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { SPERRE_AKTIV, istSperrAnlass, type LoeschMarke } from '../io/geraet';
import { idbKasten } from '../io/ablage';
import {
  fakeServer,
  keinServer,
  kontaktWaehlen,
  sperrePruefen,
  type Pruefung,
  type Serverkontakt,
} from '../io/serverKontakt';
import { SperrWarnung } from './SperrWarnung';
import { waechterAnzeige } from './waechterAnzeige';
import { WiederbefuellenSeite } from './Wiederbefuellen';

/** Shown after the data were deleted because the club blocked the device. Nothing else is shown. */
export function GeloeschtSeite({ marke }: { marke: LoeschMarke }) {
  return (
    <main
      role="alertdialog"
      aria-label="Gerät gesperrt"
      style={{ display: 'grid', gap: 12, padding: 24, maxWidth: 480, margin: '0 auto' }}
    >
      <h1 style={{ margin: 0, fontSize: 22 }}>Dieses Gerät ist gesperrt</h1>
      <p style={{ margin: 0 }}>
        Dieses Gerät ist gesperrt, die Daten wurden gelöscht. Neue Einladung nötig.
      </p>
      <p style={{ margin: 0, fontSize: 13 }}>
        Gelöscht am {new Date(marke.zeit).toLocaleString('de-DE')}.
      </p>
    </main>
  );
}

/** Shown when the device store cannot be read at start: nothing is deleted, the app is not mounted. */
function SpeicherFehlerSeite({ grund, onErneut }: { grund: string; onErneut: () => void }) {
  return (
    <main
      role="alert"
      style={{ display: 'grid', gap: 12, padding: 24, maxWidth: 480, margin: '0 auto' }}
    >
      <h1 style={{ margin: 0, fontSize: 22 }}>Der Speicher dieses Geräts ist nicht lesbar</h1>
      <p style={{ margin: 0 }}>Grund: {grund}</p>
      <p style={{ margin: 0 }}>
        Es wurde nichts gelöscht. Prüfe, ob der Browser Websitedaten zulässt (kein privates
        Fenster), schließe andere Tabs der App und versuche es erneut.
      </p>
      <button type="button" onClick={onErneut} style={{ justifySelf: 'start' }}>
        Erneut versuchen
      </button>
    </main>
  );
}

const TAKT_MS = 60_000;

/**
 * The server contact of the build: the fake one for `VITE_SPERRE=fake`; else the real server as soon as
 * this device is enrolled there, until then the stand-in „no server yet“.
 */
function standardKontakt(kasten = idbKasten()): Serverkontakt {
  return import.meta.env.VITE_SPERRE === 'fake' ? fakeServer() : kontaktWaehlen(kasten, keinServer);
}

/**
 * Judges the lock at start, every minute (only while visible) and when the app returns to the front;
 * each time it asks the server for a sign of life first. Blocked by the club: the data are deleted and only
 * `GeloeschtSeite` shows. Grace period over or clock set back: the data are deleted too, but the device is
 * not locked: `WiederbefuellenSeite` asks for a login and fetches the stock anew. In both cases the
 * children (login, stock) are not mounted. Warning from day 7: the bar above the app with „Jetzt abgleichen“. With the lock off
 * (`VITE_SPERRE`, default off, never in the test area) nothing is asked and nothing shows.
 */
export function SperrWaechter({
  children,
  kontakt,
  aktiv = SPERRE_AKTIV,
}: {
  children: ReactNode;
  kontakt?: Serverkontakt;
  aktiv?: boolean;
}) {
  const dienst = useRef<Serverkontakt>(kontakt ?? standardKontakt());
  const [ergebnis, setErgebnis] = useState<Pruefung>();
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [fehler, setFehler] = useState<string>();
  const pruefen = useCallback(
    async (manuell: boolean) => {
      setBeschaeftigt(manuell);
      try {
        const p = await sperrePruefen(idbKasten(), dienst.current, Date.now(), aktiv);
        setErgebnis(p);
        setFehler(
          manuell && p.art !== 'geloescht' && !p.erreicht
            ? 'Der Vereinsserver ist nicht erreichbar.'
            : undefined,
        );
      } catch (e) {
        // a store that cannot be read must not delete anything: keep the last stand
        setFehler(e instanceof Error ? e.message : String(e));
      } finally {
        setBeschaeftigt(false);
      }
    },
    [aktiv],
  );
  useEffect(() => {
    // not called directly: the first judgement runs right after the effect
    const erst = setTimeout(() => void pruefen(false), 0);
    const takt = setInterval(() => {
      if (document.visibilityState === 'visible') void pruefen(false);
    }, TAKT_MS);
    const zurueck = () => {
      if (document.visibilityState === 'visible') void pruefen(false);
    };
    document.addEventListener('visibilitychange', zurueck);
    return () => {
      clearTimeout(erst);
      clearInterval(takt);
      document.removeEventListener('visibilitychange', zurueck);
    };
  }, [pruefen]);
  if (ergebnis === undefined)
    return waechterAnzeige(false, fehler) === 'speicherfehler' ? (
      <SpeicherFehlerSeite grund={fehler ?? ''} onErneut={() => void pruefen(false)} />
    ) : null;
  // the club's block: nothing but the lock. Grace period over: not locked — log in, the device fills itself anew
  if (ergebnis.art === 'geloescht')
    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 8px' }}>
          <HilfeKnopf thema="sperre" text="Hilfe" />
        </div>
        {istSperrAnlass(ergebnis.marke.anlass) ? (
          <GeloeschtSeite marke={ergebnis.marke} />
        ) : (
          <WiederbefuellenSeite marke={ergebnis.marke} onFertig={() => void pruefen(false)} />
        )}
      </>
    );
  return (
    <>
      <SperrWarnung
        stand={ergebnis.stand}
        onAbgleichen={() => void pruefen(true)}
        beschaeftigt={beschaeftigt}
        fehler={fehler}
      />
      {children}
    </>
  );
}
