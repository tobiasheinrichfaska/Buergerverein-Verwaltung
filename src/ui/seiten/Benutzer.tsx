import { abmeldenNachRueckfrage } from '../schreibvorgaenge';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { Schreibschutz } from '../Schreibschutz';
import { useState, type FormEvent } from 'react';
import { darf } from '../../logic/modell/bestand';
import { useBenutzer } from '../benutzerKontext';
import { benutzerName } from '../benutzerName';
import { Rechte } from './Rechte';
import {
  benutzerAnlegenAktion,
  benutzerSperrenAktion,
  benutzerSperrenMeldung,
} from '../../io/abgleich/verwaltung';
import { vereinsBenutzer } from '../../logic/abgleich/betrieb';
import { benutzerAnlegenAblauf } from '../../logic/benutzer/anlegenAblauf';
import { heute } from '../../logic/zeit';
import { passphraseWiederholtPruefen } from '../../logic/benutzer/regeln';
import { benutzerBeimServerAnlegen, serverHinweis } from '../../io/serverBenutzer';
import { useAbgleich } from '../abgleichKontext';
import { useBestand } from '../bestandKontext';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const feld = { display: 'grid', gap: 4 } as const;

const STATUS = { aktiv: 'aktiv', gesperrt: 'gesperrt', unbekannt: 'unbekannt' } as const;

/**
 * The users of the club (objects `benutzer:<id>` in the shared stock): create, block, unblock — each a
 * signed transaction that applies on every device. The person's own passphrase is set on THEIR device (the
 * first set-up there, with this identifier); it is never part of the club's data.
 */
function BenutzerImVerein() {
  const { betrieb } = useAbgleich();
  const { stand } = useBestand();
  const lokal = useBenutzer();
  const [kennung, setKennung] = useState('');
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [eigene, setEigene] = useState('');
  const [schreiben, setSchreiben] = useState(true);
  const [nachKennung, setNachKennung] = useState('');
  const [nachPass, setNachPass] = useState('');
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string }>();
  const [laeuft, setLaeuft] = useState(false);
  if (!betrieb || !stand) return null;
  const liste = vereinsBenutzer(stand.abbildung.bestand, heute());
  const verwalten = darf(benutzerName(), 'benutzer-anlegen');
  const los = async <R,>(tun: () => Promise<R>, ok: string | ((r: R) => string)) => {
    setLaeuft(true);
    setMeldung(undefined);
    try {
      const r = await tun();
      setMeldung({ art: 'ok', text: typeof ok === 'function' ? ok(r) : ok });
    } catch (e) {
      setMeldung({ art: 'fehler', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLaeuft(false);
    }
  };
  const anlegen = (e: FormEvent) => {
    e.preventDefault();
    const k = kennung.trim().toLowerCase();
    setLaeuft(true);
    setMeldung(undefined);
    // the start passphrase: the login on this device and — when the club uses the server — the key hand-over
    // (login secret and the club access sealed by the passphrase); UI-8: a failure there is an error
    benutzerAnlegenAblauf({
      kennung,
      schonImVerein: liste.some((u) => u.kennung === k),
      startPassphrase: pass,
      imVereinAnlegen: () => benutzerAnlegenAktion(betrieb, kennung, name),
      aufDiesemGeraet: () => lokal.anlegen(kennung, name, pass, schreiben, eigene),
    })
      .then(
        (r) => {
          setMeldung({ art: r.art, text: r.text });
          if (!r.leeren) return;
          setKennung('');
          setName('');
          setPass('');
          setEigene('');
        },
        (e: unknown) =>
          setMeldung({ art: 'fehler', text: e instanceof Error ? e.message : String(e) }),
      )
      .finally(() => setLaeuft(false));
  };
  const nachholen = (e: FormEvent) => {
    e.preventDefault();
    const k = nachKennung.trim().toLowerCase();
    let text = '';
    void los(
      async () => {
        const s = await benutzerBeimServerAnlegen({
          kasten: betrieb.kasten,
          kennung: nachKennung,
          passphrase: nachPass,
          schreiben,
        });
        text = serverHinweis(s, 'angelegt') ?? 'Dieses Gerät benutzt den Vereinsserver nicht.';
        if (s.art === 'fehler') throw new Error(text);
        setNachPass('');
        setNachKennung('');
      },
      () => `„${k}“: ${text}`,
    );
  };
  return (
    <>
      <table
        style={{ borderCollapse: 'collapse', width: '100%' }}
        aria-label="Benutzer des Vereins"
      >
        <thead>
          <tr style={{ textAlign: 'left' }}>
            {['Benutzer', 'Geräte', 'Rechte verwalten', 'Stand', ''].map((h) => (
              <th key={h} style={{ padding: 6 }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {liste.map((u) => (
            <tr
              key={u.kennung}
              style={{ background: u.status === 'gesperrt' ? '#ffebe9' : 'transparent' }}
            >
              <td style={{ padding: 6 }}>
                {u.name} ({u.kennung}){u.kennung === benutzerName() ? ' – angemeldet' : ''}
              </td>
              <td style={{ padding: 6 }}>{u.geraete}</td>
              <td style={{ padding: 6 }}>{u.verwalter ? 'ja' : 'nein'}</td>
              <td style={{ padding: 6 }}>{STATUS[u.status]}</td>
              <td style={{ padding: 6 }}>
                {u.kennung !== benutzerName() && (
                  <button
                    type="button"
                    disabled={
                      laeuft ||
                      !darf(
                        benutzerName(),
                        u.status === 'gesperrt' ? 'benutzer-entsperren' : 'benutzer-sperren',
                      )
                    }
                    onClick={() =>
                      (u.status === 'gesperrt' ||
                        bestaetigt(RUECKFRAGE.benutzerSperren(u.name, u.kennung))) &&
                      void los(
                        () => benutzerSperrenAktion(betrieb, u.kennung, u.status !== 'gesperrt'),
                        (r) => benutzerSperrenMeldung(u.kennung, u.status !== 'gesperrt', r),
                      )
                    }
                  >
                    {u.status === 'gesperrt' ? 'Entsperren' : 'Sperren'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form onSubmit={anlegen} style={{ display: 'grid', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Benutzer im Verein anlegen</h3>
        {!verwalten && (
          <p role="note" style={{ margin: 0 }}>
            Du darfst Benutzer und Rechte nicht verwalten.
          </p>
        )}
        <fieldset
          disabled={!verwalten || laeuft}
          style={{ border: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}
        >
          <label style={feld}>
            Kennung
            <input value={kennung} onChange={(e) => setKennung(e.target.value)} />
          </label>
          <label style={feld}>
            Anzeigename
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label style={feld}>
            Start-Passphrase (mindestens 10 Zeichen, kann leer bleiben)
            <input
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              autoComplete="new-password"
            />
          </label>
          <label style={feld}>
            Deine eigene Passphrase (zur Bestätigung; der Schlüsselbund dieses Geräts wird damit für
            den neuen Benutzer geöffnet)
            <input
              type="password"
              value={eigene}
              onChange={(e) => setEigene(e.target.value)}
              autoComplete="current-password"
            />
          </label>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={schreiben}
              onChange={(e) => setSchreiben(e.target.checked)}
            />
            Darf am Vereinsserver schreiben (sonst nur lesen)
          </label>
          <p style={{ margin: 0 }}>
            Mit Start-Passphrase gibst Du sie dem neuen Benutzer weiter; er ändert sie beim ersten
            Anmelden. Sie gehört nie zu den Daten des Vereins. Benutzt der Verein den Server, wird
            der Benutzer dort mit angelegt (Anmeldung und Schlüssel, damit sich ein Gerät nach dem
            Löschen wieder füllen kann); der Server sieht die Passphrase nicht. Ohne
            Start-Passphrase legt der Benutzer sie auf seinem eigenen Gerät fest (erste Einrichtung
            dort mit dieser Kennung) und hat keine Anmeldung am Server. Sein Gerät koppelst Du
            danach auf der Seite „Geräte“; seine Rechte legst Du unten unter „Rechte“ fest.
          </p>
          <button type="submit">Anlegen</button>
        </fieldset>
      </form>
      <details>
        <summary>Am Vereinsserver nachholen</summary>
        <form onSubmit={nachholen} style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <p style={{ margin: 0 }}>
            Falls der Server beim Anlegen nicht erreichbar war: Kennung und Start-Passphrase des
            Benutzers noch einmal eingeben, dann wird er dort angelegt (mit dem Schreibrecht oben).
          </p>
          <label style={feld}>
            Benutzer, der nachgeholt wird
            <input value={nachKennung} onChange={(e) => setNachKennung(e.target.value)} />
          </label>
          <label style={feld}>
            Start-Passphrase dieses Benutzers
            <input
              type="password"
              value={nachPass}
              onChange={(e) => setNachPass(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button type="submit" disabled={!verwalten || laeuft}>
            Nachholen
          </button>
        </form>
      </details>
      {meldung && (
        <p role={meldung.art === 'fehler' ? 'alert' : 'status'} style={{ margin: 0 }}>
          {meldung.text}
        </p>
      )}
    </>
  );
}

/** Page „Benutzer“: the users of this device, create a user, change own passphrase. */
function BenutzerInnen() {
  const { zustand, betrieb } = useAbgleich();
  const imVerein = zustand?.phase === 'aktiv';
  const b = useBenutzer();
  const [kennung, setKennung] = useState('');
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [eigene, setEigene] = useState('');
  const [alt, setAlt] = useState('');
  const [neu, setNeu] = useState('');
  const [wiederholt, setWiederholt] = useState('');
  const [meldungAnlegen, setMeldungAnlegen] = useState<Meldung>();
  const [meldungAendern, setMeldungAendern] = useState<Meldung>();
  const [serverAlt, setServerAlt] = useState('');
  const [serverJetzt, setServerJetzt] = useState('');
  const [meldungServer, setMeldungServer] = useState<Meldung>();
  const [serverLaeuft, setServerLaeuft] = useState(false);

  if (b.benutzer === undefined) return <p>Bitte zuerst anmelden.</p>;
  const verwalten = b.benutzerliste.length === 0 || darf(benutzerName(), 'benutzer-anlegen');

  const anlegen = (e: FormEvent) => {
    e.preventDefault();
    if (!verwalten) return;
    void b.anlegen(kennung, name, pass, undefined, eigene).then((r) => {
      setPass('');
      setEigene('');
      if (r.ok) {
        setMeldungAnlegen(
          erfolg(
            `Benutzer „${kennung.trim().toLowerCase()}“ angelegt.${r.hinweis ? ` ${r.hinweis}` : ''}`,
          ),
        );
        setKennung('');
        setName('');
      } else setMeldungAnlegen(fehlerAus(r.fehler));
    });
  };
  const aendern = (e: FormEvent) => {
    e.preventDefault();
    const ungleich = passphraseWiederholtPruefen(neu, wiederholt);
    if (ungleich) return setMeldungAendern(fehlerAus(ungleich));
    void b.passphraseAendern(alt, neu).then((r) => {
      setAlt('');
      setNeu('');
      setWiederholt('');
      setMeldungAendern(
        r.ok
          ? erfolg(`Passphrase geändert.${r.hinweis ? ` ${r.hinweis}` : ''}`)
          : fehlerAus(r.fehler),
      );
    });
  };
  // SRV-11: the passphrase was changed here while the server was not reachable; the server learns it now
  const amServerNachholen = (e: FormEvent) => {
    e.preventDefault();
    setServerLaeuft(true);
    setMeldungServer(undefined);
    void b
      .passphraseAmServerNachholen(serverAlt, serverJetzt)
      .then(async (r) => {
        if (!r.ok) return setMeldungServer(fehlerAus(r.fehler));
        setServerAlt('');
        setServerJetzt('');
        await betrieb?.serverAnmelden();
        setMeldungServer(erfolg(r.hinweis || 'Am Vereinsserver geändert.'));
      })
      .finally(() => setServerLaeuft(false));
  };

  return (
    <section style={{ display: 'grid', gap: 16, maxWidth: 560 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Benutzer</h2>
      {/* only managing users is a change of the stock: passphrase and log-out stay usable in read mode */}
      <Schreibschutz>
        {imVerein ? (
          <BenutzerImVerein />
        ) : (
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {b.benutzerliste.map((u) => (
              <li key={u.kennung}>
                {u.anzeigename} ({u.kennung}){u.kennung === b.benutzer ? ' – angemeldet' : ''}
              </li>
            ))}
          </ul>
        )}
        {!imVerein && (
          <form onSubmit={anlegen} style={{ display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Benutzer anlegen</h3>
            {!verwalten && (
              <p role="note" style={{ margin: 0 }}>
                Du darfst Benutzer und Rechte nicht verwalten.
              </p>
            )}
            <fieldset
              disabled={!verwalten}
              style={{ border: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}
            >
              <label style={feld}>
                Kennung
                <input value={kennung} onChange={(e) => setKennung(e.target.value)} />
              </label>
              <label style={feld}>
                Anzeigename
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label style={feld}>
                Start-Passphrase (mindestens 10 Zeichen)
                <input
                  type="password"
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                  autoComplete="new-password"
                />
              </label>
              {b.benutzerliste.length > 0 && (
                <label style={feld}>
                  Deine eigene Passphrase (zur Bestätigung)
                  <input
                    type="password"
                    value={eigene}
                    onChange={(e) => setEigene(e.target.value)}
                    autoComplete="current-password"
                  />
                </label>
              )}
              <p style={{ margin: 0 }}>
                Der neue Benutzer muss die Start-Passphrase beim ersten Anmelden ändern. Seine
                Rechte legst du danach unten unter „Rechte“ fest (Vorlagen helfen dabei).
              </p>
              <button type="submit">Anlegen</button>
            </fieldset>
            {meldungAnlegen && (
              <p role={rolle(meldungAnlegen)} style={{ margin: 0, color: farbe(meldungAnlegen) }}>
                {meldungAnlegen.text}
              </p>
            )}
          </form>
        )}
        <Rechte />
      </Schreibschutz>
      <form onSubmit={aendern} style={{ display: 'grid', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Eigene Passphrase ändern</h3>
        <label style={feld}>
          Alte Passphrase
          <input
            type="password"
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        <label style={feld}>
          Neue Passphrase (mindestens 10 Zeichen)
          <input
            type="password"
            value={neu}
            onChange={(e) => setNeu(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <label style={feld}>
          Neue Passphrase wiederholen
          <input
            type="password"
            value={wiederholt}
            onChange={(e) => setWiederholt(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <button type="submit">Ändern</button>
        {meldungAendern && (
          <p role={rolle(meldungAendern)} style={{ margin: 0, color: farbe(meldungAendern) }}>
            {meldungAendern.text}
          </p>
        )}
      </form>
      {imVerein && (
        <details>
          <summary>Neue Passphrase am Vereinsserver nachholen</summary>
          <form onSubmit={amServerNachholen} style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <p style={{ margin: 0 }}>
              Falls der Server beim Ändern der Passphrase nicht erreichbar war, gilt dort noch die
              alte. Gib die alte und Deine jetzige Passphrase ein, dann wird sie am Server
              nachgetragen.
            </p>
            <label style={feld}>
              Alte Passphrase (die am Server noch gilt)
              <input
                type="password"
                value={serverAlt}
                onChange={(e) => setServerAlt(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label style={feld}>
              Jetzige Passphrase (mit der Du Dich hier anmeldest)
              <input
                type="password"
                value={serverJetzt}
                onChange={(e) => setServerJetzt(e.target.value)}
                autoComplete="current-password"
              />
            </label>
            <button type="submit" disabled={serverLaeuft}>
              Am Server nachholen
            </button>
            {meldungServer && (
              <p role={rolle(meldungServer)} style={{ margin: 0, color: farbe(meldungServer) }}>
                {meldungServer.text}
              </p>
            )}
          </form>
        </details>
      )}
      <button
        type="button"
        onClick={() => abmeldenNachRueckfrage(b.abmelden)}
        style={{ justifySelf: 'start' }}
      >
        Abmelden
      </button>
    </section>
  );
}

export function Benutzer() {
  return <BenutzerInnen />;
}
