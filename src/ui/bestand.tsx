import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  bestandLaden,
  bestandSpeichern,
  bestandVerwerfen,
  idbKasten,
  schreibsperreSetzen,
  type Kasten,
} from '../io/ablage';
import { abgleichVorSchreiben } from '../io/serverAbgleich';
import { abgleichBeobachten, abgleichMaschine } from '../io/abgleich/aktion';
import { beispielvereinLaden } from '../io/einlesen';
import type { Bestand } from '../logic/modell/typen';
import type { Vereinsstand } from '../logic/speicher/vereinsstand';
import { jetzt } from '../logic/zeit';
import { ablegenMitRuecknahme, aenderungStarten, speicherNachMeldung } from './aenderung';
import { GESPEICHERT_WIRD, Kontext, type Speicherzustand } from './bestandKontext';
import { MIT_ABGLEICH, NUR_LESEN, OHNE_SPERRE, ersetzenVerweigert } from './ersetzenVerweigert';
import { useSperre } from './sperreKontext';
import { schreibvorgang, verlassenWarnen } from './schreibvorgaenge';
import { dauerhaftAnfragen } from '../io/dauerhaft';

const meldung = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The club's stock for every page: what this device stored (encrypted, `io/ablage`), else the
 * example club. A takeover replaces it and is stored at once.
 */
export function BestandAnbieter({ children }: { children: ReactNode }) {
  const kasten = useRef<Kasten>(undefined);
  kasten.current ??= idbKasten();
  const [stand, setStand] = useState<Vereinsstand>();
  // the latest stock, also between two renders (an async page must not write from an old snapshot)
  const standRef = useRef<Vereinsstand>(undefined);
  useEffect(() => {
    standRef.current = stand;
  }, [stand]);
  // The sync machine (`io/abgleich`): while one is registered, the pages show the confirmed stock with the
  // pending own transactions on top, and every change goes through it as a transaction. Without one (the
  // default) nothing below differs from the direct way.
  const maschine = useSyncExternalStore(abgleichBeobachten, abgleichMaschine);
  const [beispiel, setBeispiel] = useState(true);
  const [fehler, setFehler] = useState<string>();
  const [unlesbar, setUnlesbar] = useState<string>();
  const [speicher, setSpeicher] = useState<Speicherzustand>({ art: 'beispiel' });
  // a load still under way must never replace a takeover made meanwhile
  const ladung = useRef(0);
  // R5B-4: the last operation that put a stock into memory not built on the one before (a load, a takeover,
  // a stock a page built earlier); a failed write before it is not carried by the writes after it
  const bruch = useRef(0);
  const neueLadung = (folgt = false) => {
    const nr = ++ladung.current;
    if (!folgt) bruch.current = nr;
    return nr;
  };
  // writes run one after the other, so an older stock never lands after a newer one
  const schreiben = useRef<Promise<unknown>>(Promise.resolve());
  const verwirft = useRef(false);
  const reihe = <T,>(f: () => Promise<T>): Promise<T> => {
    const p = schreibvorgang(schreiben.current.then(f, f));
    schreiben.current = p.catch(() => undefined);
    return p;
  };
  // SPE-7: a real stock on this device: ask the browser to keep it, say so when it refuses
  const [nichtDauerhaft, setNichtDauerhaft] = useState<string>();
  useEffect(() => {
    if (beispiel) return;
    let weg = false;
    void dauerhaftAnfragen().then((t) => !weg && setNichtDauerhaft(t));
    return () => {
      weg = true;
    };
  }, [beispiel]);
  // SPE-5: closing the tab while a write is open warns (the old stock would stay, silently)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeunload', verlassenWarnen);
    return () => window.removeEventListener('beforeunload', verlassenWarnen);
  }, []);

  // a failed write is always shown, even when a reload started meanwhile (`ladung` moved on); a
  // successful one only clears the notice while it is still the latest operation
  const schreibenMelden = (meine: number, p: Promise<unknown>, auchUnlesbar: boolean) => {
    void p.then(
      () => {
        kanal.current?.postMessage('geaendert');
        if (meine !== ladung.current) return;
        setSpeicher({ art: 'gespeichert' });
        if (auchUnlesbar) setUnlesbar(undefined);
      },
      (err: unknown) => setSpeicher({ art: 'nicht-gespeichert', grund: meldung(err) }),
    );
  };

  const beispielLaden = (meine: number) =>
    beispielvereinLaden().then(
      (e) => {
        if (meine !== ladung.current) return;
        setStand({ ...e, uebernommenAm: e.sicherungAm });
        setBeispiel(true);
        setSpeicher({ art: 'beispiel' });
        setFehler(undefined);
      },
      (e: unknown) => meine === ladung.current && setFehler(meldung(e)),
    );

  useEffect(() => {
    const meine = neueLadung();
    const k = kasten.current;
    if (!k) return;
    bestandLaden(k).then(
      (g) => {
        if (meine !== ladung.current) return;
        if (g.art === 'da') {
          setStand(g.stand);
          setBeispiel(false);
          setSpeicher({ art: 'gespeichert' });
          return;
        }
        if (g.art === 'unlesbar') setUnlesbar(g.grund);
        void beispielLaden(meine);
      },
      (e: unknown) => {
        if (meine !== ladung.current) return;
        setUnlesbar(`Speicher nicht erreichbar: ${meldung(e)}`);
        void beispielLaden(meine);
      },
    );
  }, []);

  // reads what is stored (another tab wrote it, or this tab just became the writing one)
  const nachladen = (): Promise<void> => {
    const meine = neueLadung();
    const k = kasten.current;
    if (!k) return Promise.resolve();
    if (maschine)
      return maschine.anzeige().then((rec) => {
        if (meine !== ladung.current) return;
        standRef.current = rec;
        setStand(rec);
        setBeispiel(false);
      });
    return reihe(() => bestandLaden(k)).then(
      (g) => {
        if (meine !== ladung.current) return;
        if (g.art === 'da') {
          setStand(g.stand);
          setBeispiel(false);
          setSpeicher({ art: 'gespeichert' });
        } else if (g.art === 'leer') void beispielLaden(meine);
        else throw new Error(`Der gespeicherte Bestand ist nicht lesbar: ${g.grund}`);
      },
      // a read that failed must not look like success: a tab taking over the write role would otherwise
      // write its old in-memory stock over what the other tab stored last
      (e: unknown) => {
        if (meine === ladung.current) throw e instanceof Error ? e : new Error(meldung(e));
      },
    );
  };
  const nachladenRef = useRef(nachladen);
  useEffect(() => {
    nachladenRef.current = nachladen;
  });

  // one tab writes, every other one only reads (owner decision 2026-11-20): the first tab holds a Web Lock for
  // as long as it lives; a second tab finds it taken, shows the stock read-only and follows the writer's
  // changes; when the writing tab closes, a waiting tab takes over and reads what was stored
  const [nurLesen, setNurLesen] = useState(false);
  // the club's write lock (F′): without it the pages only read, exactly like a second tab; the stock still
  // takes what the sync downloads (only changes the user starts are refused)
  const sperreNurLesen = useSperre().ansicht.oberflaeche.nurLesen;
  const sperreRef = useRef(false);
  useEffect(() => {
    sperreRef.current = sperreNurLesen;
  }, [sperreNurLesen]);
  // while a takeover waits for the server sync: 'laeuft', or the error text of a failed one
  const [abgleich, setAbgleich] = useState<string>();
  const nurLesenRef = useRef(false);
  useEffect(() => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return; // no Web Locks (old browser, tests): this tab writes, as before
    let freigeben: () => void = () => undefined;
    const halten = new Promise<void>((r) => {
      freigeben = r;
    });
    const abbruch = new AbortController();
    const lesen = (an: boolean) => {
      schreibsperreSetzen(an);
      nurLesenRef.current = an;
      setNurLesen(an);
    };
    void locks
      .request('bv-schreiber', { ifAvailable: true }, async (lock) => {
        if (lock) {
          // SPE-4: the read-only switch is module-wide and outlives a logout of a reading tab: reset it
          lesen(false);
          await halten; // hold until this tab ends
          return;
        }
        lesen(true);
        // wait for the writing tab to end, then take over
        await locks.request('bv-schreiber', { signal: abbruch.signal }, async () => {
          // the lock is ours, but writing waits: first read what the other tab stored, then bring the
          // stock up to date with the server; any failure keeps this tab read-only and says why
          setAbgleich('laeuft');
          try {
            await nachladenRef.current();
            await abgleichVorSchreiben();
            setAbgleich(undefined);
            lesen(false);
          } catch (e) {
            setAbgleich(meldung(e));
          }
          await halten;
        });
      })
      .catch(() => undefined);
    return () => {
      abbruch.abort();
      freigeben();
    };
  }, []);

  // another tab of this app stored or discarded the stock: read it again instead of overwriting it later
  const kanal = useRef<BroadcastChannel>(undefined);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel('bv-bestand');
    kanal.current = c;
    c.onmessage = () => void nachladenRef.current().catch(() => undefined);
    return () => {
      c.close();
      kanal.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (!maschine) return;
    let weg = false;
    const zeigen = () =>
      maschine.anzeige().then(
        (rec) => {
          if (weg) return;
          standRef.current = rec;
          setStand(rec);
          setBeispiel(false);
          setFehler(undefined);
          setSpeicher(speicherNachMeldung);
          kanal.current?.postMessage('geaendert');
        },
        (e: unknown) => !weg && setFehler(meldung(e)),
      );
    void zeigen();
    const ab = maschine.beobachten(() => void zeigen());
    return () => {
      weg = true;
      ab();
    };
  }, [maschine]);

  const aendernStarten = (neu: Bestand | ((alt: Bestand) => Bestand)) =>
    aenderungStarten(neu, {
      aktuell: standRef.current,
      zu: verwirft.current || nurLesenRef.current,
      ohneSperre: sperreRef.current,
      maschine,
      melden: setSpeicher,
      ablegen: (geaendert, vorher, folgt) => {
        const zeigen = (s: Vereinsstand, f = true) => {
          const nr = neueLadung(f);
          standRef.current = s;
          setStand(s);
          return nr;
        };
        const k = kasten.current;
        // the example club is never stored: edits to it live in memory only
        if (beispiel || !k) {
          zeigen(geaendert, folgt);
          return Promise.resolve();
        }
        setSpeicher({ art: 'nicht-gespeichert', grund: GESPEICHERT_WIRD });
        // NEU-D: a failed write takes the change back out of memory, so trying again does not repeat it
        return ablegenMitRuecknahme(
          geaendert,
          vorher,
          {
            zeigen,
            neueste: (nr) => nr === ladung.current,
            enthalten: (nr) => bruch.current <= nr,
          },
          (s) => {
            const p = reihe(() => bestandSpeichern(k, s));
            schreibenMelden(ladung.current, p, false);
            return p;
          },
          folgt,
        );
      },
    });

  return (
    <Kontext.Provider
      value={{
        stand,
        beispiel,
        fehler,
        unlesbar,
        speicher,
        nurLesen: nurLesen || sperreNurLesen,
        uebernehmen: (e) => {
          if (maschine) return setSpeicher({ art: 'nicht-gespeichert', grund: MIT_ABGLEICH });
          if (nurLesenRef.current)
            return setSpeicher({ art: 'nicht-gespeichert', grund: NUR_LESEN });
          if (sperreRef.current)
            return setSpeicher({ art: 'nicht-gespeichert', grund: OHNE_SPERRE });
          const meine = neueLadung();
          const neu: Vereinsstand = {
            datei: e.datei,
            sicherungAm: e.sicherungAm,
            uebernommenAm: jetzt(),
            abbildung: e.abbildung,
          };
          standRef.current = neu;
          setStand(neu);
          setBeispiel(false);
          setFehler(undefined);
          setSpeicher({ art: 'nicht-gespeichert', grund: GESPEICHERT_WIRD });
          const k = kasten.current;
          if (!k) return;
          schreibenMelden(
            meine,
            reihe(() => bestandSpeichern(k, neu)),
            true,
          );
        },
        bestandErsetzen: (neu: Vereinsstand) => {
          const verweigert = ersetzenVerweigert({
            mitAbgleich: maschine !== undefined,
            nurLesen: nurLesenRef.current,
            ohneSperre: sperreRef.current,
          });
          if (verweigert !== undefined) {
            setSpeicher({ art: 'nicht-gespeichert', grund: verweigert });
            return verweigert;
          }
          const meine = neueLadung();
          standRef.current = neu;
          setStand(neu);
          setBeispiel(false);
          setFehler(undefined);
          setSpeicher({ art: 'nicht-gespeichert', grund: GESPEICHERT_WIRD });
          const k = kasten.current;
          if (!k) return undefined;
          schreibenMelden(
            meine,
            reihe(() => bestandSpeichern(k, neu)),
            true,
          );
          return undefined;
        },
        bestandSchreiben: async (neu) => aendernStarten(neu).fertig,
        verwerfen: () => {
          if (maschine) return setSpeicher({ art: 'nicht-gespeichert', grund: MIT_ABGLEICH });
          if (nurLesenRef.current)
            return setSpeicher({ art: 'nicht-gespeichert', grund: NUR_LESEN });
          if (sperreRef.current)
            return setSpeicher({ art: 'nicht-gespeichert', grund: OHNE_SPERRE });
          const meine = neueLadung();
          const k = kasten.current;
          if (!k) return;
          verwirft.current = true;
          reihe(() => bestandVerwerfen(k))
            .then(
              () => {
                kanal.current?.postMessage('geaendert');
                if (meine !== ladung.current) return;
                setUnlesbar(undefined);
                void beispielLaden(meine);
              },
              (err: unknown) => meine === ladung.current && setFehler(meldung(err)),
            )
            .finally(() => {
              verwirft.current = false;
            });
        },
      }}
    >
      {nurLesen && (
        <div
          role="status"
          style={{ padding: 8, background: '#fff8c5', textAlign: 'center', fontSize: 14 }}
        >
          {abgleich === 'laeuft'
            ? 'Der andere Tab ist geschlossen – der Bestand wird abgeglichen, danach kannst Du hier schreiben …'
            : abgleich !== undefined
              ? `Der Abgleich ist fehlgeschlagen (${abgleich}) – dieser Tab bleibt nur zum Lesen. Bitte die App neu laden.`
              : 'Die App ist in einem anderen Tab geöffnet – dieser Tab zeigt den Bestand nur zum Lesen und folgt den Änderungen dort. Schließe den anderen Tab, um hier weiterzuarbeiten.'}
        </div>
      )}
      {nichtDauerhaft && (
        <div
          role="status"
          style={{ padding: 8, background: '#fff8c5', textAlign: 'center', fontSize: 14 }}
        >
          {nichtDauerhaft}{' '}
          <button type="button" onClick={() => setNichtDauerhaft(undefined)}>
            Verstanden
          </button>
        </div>
      )}
      {children}
    </Kontext.Provider>
  );
}
