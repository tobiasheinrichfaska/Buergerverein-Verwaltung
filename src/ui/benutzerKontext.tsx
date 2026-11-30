import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { idbKasten, tresorVon, type Kasten } from '../io/ablage';
import { TresorFehler } from '../io/tresor';
import { fremdeAenderungAbonnieren, type FremdHinweis } from '../io/fremdaenderung';
import { benutzerLaden, benutzerSpeichern } from '../io/benutzerspeicher';
import { serverSitzungLoeschen, serverSitzungVorbereiten } from '../io/serverSitzung';
import { hashErzeugen, hashPruefen } from '../logic/benutzer/hash';
import {
  anlegen as anlegenLogik,
  anmelden as anmeldenLogik,
  einrichten,
  passphraseAendern as aendernLogik,
  type Benutzerliste,
} from '../logic/benutzer/benutzer';
import { LEERLAUF_MS, kennungNormal, leerlaufErreicht } from '../logic/benutzer/regeln';
import {
  benutzerBeimServerAnlegen,
  passphraseAmServerNachholen,
  passphraseBeimServerAendern,
  serverHinweis,
} from '../io/serverBenutzer';
import { benutzerNameSetzen } from './benutzerName';

/** `hinweis`: something to say besides success (e.g. what the club's server did or could not do). */
export type Antwort =
  | { readonly ok: true; readonly hinweis?: string }
  | { readonly ok: false; readonly fehler: string };

export interface BenutzerZugang {
  /** Identifier of the logged-in user, `undefined` when nobody is logged in. */
  readonly benutzer: string | undefined;
  readonly anzeigename: string | undefined;
  /** Users on this device (identifier and display name only — never a hash). */
  readonly benutzerliste: readonly { kennung: string; anzeigename: string }[];
  /** The logged-in user still has the start passphrase and must change it first. */
  readonly passphraseAendernNoetig: boolean;
  /** `false` while the stored list is still being read. */
  readonly geladen: boolean;
  /** Set when the stored list cannot be read. */
  readonly ladefehler: string | undefined;
  /** No user yet: the first one is set up. */
  readonly einrichtungNoetig: boolean;
  readonly anmelden: (kennung: string, passphrase: string) => Promise<Antwort>;
  readonly abmelden: () => void;
  /** Sets up the first user (nobody logged in) or creates a further one (a user is logged in). */
  readonly anlegen: (
    kennung: string,
    anzeigename: string,
    passphrase: string,
    /** Right to write at the club's server for the user created there (default yes). */
    schreibrecht?: boolean,
    /** The logged-in user's own passphrase (a further user: the vault wraps its key with it, it is not kept). */
    eigenePassphrase?: string,
  ) => Promise<Antwort>;
  readonly passphraseAendern: (alt: string, neu: string) => Promise<Antwort>;
  /** SRV-11: the server still has the old passphrase (changed here while it was not reachable). */
  readonly passphraseAmServerNachholen: (alt: string, jetzige: string) => Promise<Antwort>;
}

const Kontext = createContext<BenutzerZugang | undefined>(undefined);

// the hook lives next to its provider on purpose (one import for the pages)
// eslint-disable-next-line react-refresh/only-export-components
export function useBenutzer(): BenutzerZugang {
  const k = useContext(Kontext);
  if (!k) throw new Error('useBenutzer ohne BenutzerAnbieter');
  return k;
}

const EREIGNISSE = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
const meldung = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Personal logins on this device; logs out after 15 minutes without input. */
export function BenutzerAnbieter({
  children,
  kasten,
  bundRunden,
}: {
  children: ReactNode;
  kasten?: Kasten;
  /** PBKDF2 rounds of the key ring (tests use fewer, with a vault that allows it; default 600 000). */
  bundRunden?: number;
}) {
  const k = useRef<Kasten>(kasten);
  k.current ??= idbKasten();
  const [liste, setListe] = useState<Benutzerliste>([]);
  const listeRef = useRef<Benutzerliste>([]);
  const [geladen, setGeladen] = useState(false);
  const [ladefehler, setLadefehler] = useState<string>();
  const [benutzer, setBenutzer] = useState<string>();
  const letzteEingabe = useRef(0);
  const [leerlaufWarnung, setLeerlaufWarnung] = useState(false);
  // another window gave up this device's data or changed the users: what this window says about it
  const [fremd, setFremd] = useState<FremdHinweis>();
  // attempts and changes of the list run one after the other (the counter must not lose updates)
  const reihe = useRef<Promise<unknown>>(Promise.resolve());
  const seriell = <T,>(f: () => Promise<T>): Promise<T> => {
    const p = reihe.current.then(f, f);
    reihe.current = p.catch(() => undefined);
    return p;
  };
  // another tab may have changed the list since: read it again before every change
  const frischLaden = async () => {
    if (k.current) listeRef.current = await benutzerLaden(k.current);
  };

  const uebernehmen = async (neu: Benutzerliste) => {
    if (!k.current) return;
    await benutzerSpeichern(k.current, neu);
    listeRef.current = neu;
    setListe(neu);
  };

  useEffect(() => {
    if (!k.current) return;
    benutzerLaden(k.current).then(
      (l) => {
        listeRef.current = l;
        setListe(l);
        setGeladen(true);
      },
      (e: unknown) => {
        setLadefehler(meldung(e));
        setGeladen(true);
      },
    );
  }, []);

  useEffect(() => {
    benutzerNameSetzen(benutzer);
  }, [benutzer]);

  // Another window (same browser) wiped the device or changed the users: this window's vault is closed by
  // `fremdeAenderungAbonnieren` first; here the session ends and the screen says so. After a wipe nothing
  // else is shown but the notice with „Neu laden“ (the data of this window are gone: no silent working).
  useEffect(() => {
    if (!k.current) return;
    return fremdeAenderungAbonnieren(tresorVon(k.current), (h) => {
      serverSitzungLoeschen();
      benutzerNameSetzen(undefined);
      setBenutzer(undefined);
      setLeerlaufWarnung(false);
      setFremd(h);
    });
  }, []);

  useEffect(() => {
    if (benutzer === undefined) return;
    letzteEingabe.current = Date.now();
    const rege = () => (letzteEingabe.current = Date.now());
    for (const e of EREIGNISSE) window.addEventListener(e, rege, { passive: true });
    const takt = setInterval(() => {
      const jetzt = Date.now();
      if (leerlaufErreicht(letzteEingabe.current, jetzt)) {
        serverSitzungLoeschen();
        if (k.current) void tresorVon(k.current).schliessen();
        benutzerNameSetzen(undefined);
        setBenutzer(undefined);
        setLeerlaufWarnung(false);
        return;
      }
      // the last minute before the log-out: say so (half-filled forms are lost with it)
      setLeerlaufWarnung(jetzt - letzteEingabe.current >= LEERLAUF_MS - 60_000);
    }, 5000);
    return () => {
      setLeerlaufWarnung(false);
      for (const e of EREIGNISSE) window.removeEventListener(e, rege);
      clearInterval(takt);
    };
  }, [benutzer]);

  const fehler = (f: string): Antwort => ({ ok: false, fehler: f });
  const mitSpeicherfehler = async (f: () => Promise<Antwort>): Promise<Antwort> => {
    try {
      return await f();
    } catch (e) {
      if (e instanceof TresorFehler) return fehler(e.message);
      return fehler(`Speichern nicht möglich: ${meldung(e)}`);
    }
  };

  const wert: BenutzerZugang = {
    benutzer,
    anzeigename: liste.find((b) => b.kennung === benutzer)?.anzeigename,
    benutzerliste: liste.map((b) => ({ kennung: b.kennung, anzeigename: b.anzeigename })),
    passphraseAendernNoetig:
      benutzer !== undefined &&
      liste.find((b) => b.kennung === benutzer)?.passphraseAendernNoetig === true,
    geladen,
    ladefehler,
    einrichtungNoetig: geladen && !ladefehler && liste.length === 0,
    anmelden: (kennung, passphrase) =>
      mitSpeicherfehler(() =>
        seriell(async () => {
          if (ladefehler) return fehler(ladefehler);
          await frischLaden();
          const a = await anmeldenLogik(listeRef.current, kennung, passphrase, Date.now());
          if (a.art === 'gesperrt')
            return fehler(
              `Zu viele Fehlversuche. Bitte ${Math.ceil(a.restMs / 1000)} Sekunden warten.`,
            );
          let liste = a.art === 'ok' ? a.liste : undefined;
          if (a.art === 'falsch') {
            // an interrupted passphrase change can leave the key ring with the new passphrase and the
            // list with the old hash: the ring decides (it cannot be forged), so repair the hash
            const ring =
              k.current && (await tresorVon(k.current).hatRing())
                ? await tresorVon(k.current).anmelden(kennungNormal(kennung), passphrase)
                : 'falsch';
            if (ring !== 'ok') {
              await uebernehmen(a.liste);
              return fehler('Kennung oder Passphrase stimmt nicht.');
            }
            const k0 = kennungNormal(kennung);
            const hash = await hashErzeugen(passphrase);
            liste = listeRef.current.map((x) =>
              x.kennung === k0 ? { ...x, hash, fehlversuche: 0, letzterFehlversuch: 0 } : x,
            );
            await uebernehmen(liste);
            benutzerNameSetzen(k0);
            serverSitzungVorbereiten(k0, passphrase);
            setBenutzer(k0);
            return { ok: true };
          }
          const kennungOk = a.art === 'ok' ? a.kennung : '';
          // the passphrase is also the key: the vault is opened with it — without it nobody is logged in
          if (!k.current) return fehler('Kein Speicher.');
          const tresor = tresorVon(k.current);
          if (!(await tresor.hatRing()))
            return fehler(
              'Auf diesem Gerät gibt es keinen Schlüsselbund (Daten gelöscht?). Bitte das Gerät zurücksetzen oder den Benutzer neu einrichten.',
            );
          const r = await tresor.anmelden(kennungOk, passphrase);
          if (r === 'kein-eintrag')
            return fehler(
              'Für diese Kennung gibt es auf diesem Gerät keinen Schlüssel. Bitte das Gerät zurücksetzen oder den Benutzer neu einrichten.',
            );
          if (r === 'falsch') return fehler('Kennung oder Passphrase stimmt nicht.');
          await uebernehmen(liste ?? a.liste);
          benutzerNameSetzen(kennungOk);
          // the login at the club's server (F') uses a secret derived from the passphrase; the runner picks it up
          serverSitzungVorbereiten(kennungOk, passphrase);
          setBenutzer(kennungOk);
          return { ok: true };
        }),
      ),
    abmelden: () => {
      serverSitzungLoeschen();
      if (k.current) void tresorVon(k.current).schliessen();
      benutzerNameSetzen(undefined);
      setBenutzer(undefined);
    },
    anlegen: (kennung, anzeigename, passphrase, schreibrecht, eigenePassphrase) =>
      mitSpeicherfehler(() =>
        seriell(async () => {
          if (ladefehler) return fehler(ladefehler);
          await frischLaden();
          const erster = listeRef.current.length === 0;
          const r = erster
            ? await einrichten(listeRef.current, kennung, anzeigename, passphrase)
            : await anlegenLogik(listeRef.current, benutzer, kennung, anzeigename, passphrase);
          if (!r.ok) return fehler(r.fehler);
          if (!k.current) return fehler('Kein Speicher.');
          // the key ring first: a user without an entry could not log in
          const tresor = tresorVon(k.current);
          if (erster) {
            // a ring without a user list (the list write failed after the ring was set up): adopt it
            if (!(await tresor.hatRing())) await tresor.einrichten(r.wert, passphrase, bundRunden);
            else if ((await tresor.anmelden(r.wert, passphrase)) !== 'ok')
              return fehler(
                'Auf diesem Gerät gibt es schon einen Schlüsselbund: bitte Kennung und Passphrase des ersten Benutzers verwenden.',
              );
          } else {
            // the vault wraps its data key for the new user with the logged-in user's passphrase (asked again,
            // never kept)
            if (eigenePassphrase === undefined || eigenePassphrase === '')
              return fehler('Bitte Deine eigene Passphrase zur Bestätigung eingeben.');
            await tresor.benutzerHinzufuegen(
              r.wert,
              passphrase,
              { kennung: benutzer ?? '', passphrase: eigenePassphrase },
              bundRunden,
            );
          }
          await uebernehmen(r.liste);
          if (erster) {
            benutzerNameSetzen(r.wert);
            setBenutzer(r.wert);
            return { ok: true };
          }
          // key hand-over (F', „Weg A“): when the club uses the server, the user also gets his account there with
          // the login secret and the club access sealed by the passphrase. A server that cannot be reached
          // leaves everything local as it is; the page says so and the step can be repeated later.
          const hinweis = serverHinweis(
            await benutzerBeimServerAnlegen({
              kasten: k.current,
              kennung: r.wert,
              passphrase,
              ...(schreibrecht !== undefined ? { schreiben: schreibrecht } : {}),
              ...(bundRunden !== undefined ? { loginRunden: bundRunden, bundRunden } : {}),
            }),
            'angelegt',
          );
          return { ok: true, ...(hinweis !== undefined ? { hinweis } : {}) };
        }),
      ),
    passphraseAendern: (alt, neu) =>
      mitSpeicherfehler(() =>
        seriell(async () => {
          if (benutzer === undefined) return fehler('Nicht angemeldet.');
          await frischLaden();
          const r = await aendernLogik(listeRef.current, benutzer, alt, neu, Date.now());
          if (!r.ok) {
            if (r.liste) await uebernehmen(r.liste);
            return fehler(r.fehler);
          }
          if (
            k.current &&
            !(await tresorVon(k.current).passphraseAendern(benutzer, alt, neu, bundRunden))
          )
            return fehler('Die alte Passphrase stimmt nicht.');
          await uebernehmen(r.liste);
          // the new passphrase also replaces the login secret and the sealed club access at the server
          const hinweis = k.current
            ? serverHinweis(
                await passphraseBeimServerAendern({
                  kasten: k.current,
                  kennung: benutzer,
                  alt,
                  neu,
                  ...(bundRunden !== undefined ? { loginRunden: bundRunden, bundRunden } : {}),
                }),
                'geaendert',
              )
            : undefined;
          return { ok: true, ...(hinweis !== undefined ? { hinweis } : {}) };
        }),
      ),
    passphraseAmServerNachholen: (alt, jetzige) =>
      mitSpeicherfehler(() =>
        seriell(async () => {
          if (benutzer === undefined) return fehler('Nicht angemeldet.');
          if (!k.current) return fehler('Kein Speicher.');
          await frischLaden();
          const eintrag = listeRef.current.find((x) => x.kennung === benutzer);
          const s = await passphraseAmServerNachholen({
            kasten: k.current,
            kennung: benutzer,
            alt,
            jetzige,
            jetzigeStimmt: async (p) =>
              eintrag !== undefined && (await hashPruefen(p, eintrag.hash)),
            ...(bundRunden !== undefined ? { loginRunden: bundRunden, bundRunden } : {}),
          });
          if (s.art === 'kein-server')
            return fehler('Dieses Gerät benutzt den Vereinsserver nicht.');
          if (s.art !== 'ok') return fehler(serverHinweis(s, 'geaendert') ?? 'Nicht geändert.');
          // the runner logs in with the secret of the passphrase the server knows now
          serverSitzungVorbereiten(benutzer, jetzige);
          return { ok: true, hinweis: serverHinweis(s, 'geaendert') ?? '' };
        }),
      ),
  };
  // the data of this window are gone (wiped in another window): nothing but the notice
  if (fremd?.neuLaden)
    return (
      <main
        role="alertdialog"
        aria-label="Daten gelöscht"
        style={{ display: 'grid', gap: 12, padding: 24, maxWidth: 480, margin: '0 auto' }}
      >
        <h1 style={{ margin: 0, fontSize: 22 }}>Daten dieses Geräts gelöscht</h1>
        <p style={{ margin: 0 }}>{fremd.text}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{ justifySelf: 'start' }}
        >
          Neu laden
        </button>
      </main>
    );
  return (
    <Kontext.Provider value={wert}>
      {fremd && benutzer === undefined && (
        <div role="alert" style={{ padding: 10, background: '#fff8c5', textAlign: 'center' }}>
          {fremd.text}{' '}
          <button type="button" onClick={() => setFremd(undefined)}>
            Schließen
          </button>
        </div>
      )}
      {leerlaufWarnung && benutzer !== undefined && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 1000,
            padding: 10,
            background: '#fff8c5',
            textAlign: 'center',
          }}
        >
          Ohne Eingabe wirst Du in weniger als einer Minute abgemeldet – ungespeicherte Eingaben
          gehen verloren. Eine Taste drücken oder tippen, um weiterzuarbeiten.
        </div>
      )}
      {children}
    </Kontext.Provider>
  );
}
