import { useEffect, useState, type FormEvent } from 'react';
import { idbKasten, type Kasten } from '../io/ablage';
import type { LoeschMarke } from '../io/geraet';
import { serverAnmeldung } from '../io/server/zugang';
import { geraetNeuBefuellen, WiederbefuellenFehler } from '../io/wiederbefuellen';

const feld = { display: 'grid', gap: 4 } as const;

/** Why the data were deleted, in words (the grace period is the usual reason). */
function grundText(anlass: LoeschMarke['anlass']): string {
  if (anlass === 'uhr')
    return 'Die Daten dieses Geräts wurden gelöscht, weil die Uhr des Geräts zurückgestellt wurde.';
  if (anlass === 'nie')
    return 'Dieses Gerät hat noch keine Daten: Es hatte noch keinen Kontakt zum Server.';
  return 'Die Daten dieses Geräts wurden gelöscht, weil es zu lange keinen Kontakt zum Server hatte.';
}

/**
 * Shown after the data were deleted because of the grace period (not blocked by the club): the user logs in
 * with name and passphrase and the device fetches the stock from the server again (`io/wiederbefuellen.ts`).
 * A wrong login deletes nothing more. `onFertig` is called when the stock is back.
 */
export function WiederbefuellenSeite({
  marke,
  kasten,
  onFertig,
}: {
  marke: LoeschMarke;
  kasten?: Kasten;
  onFertig: () => void;
}) {
  const [k] = useState(() => kasten ?? idbKasten());
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fortschritt, setFortschritt] = useState('');
  const [fehler, setFehler] = useState<string>();
  /** `undefined` while looked up; `false`: not enrolled at a server, so there is nothing to log in to. */
  const [amServer, setAmServer] = useState<boolean>();
  useEffect(() => {
    let weg = false;
    serverAnmeldung(k).then(
      (a) => !weg && setAmServer(a !== undefined),
      () => !weg && setAmServer(true),
    );
    return () => {
      weg = true;
    };
  }, [k]);
  const senden = (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    setFehler(undefined);
    void geraetNeuBefuellen({
      kasten: k,
      benutzer: name,
      passphrase: pass,
      fortschritt: setFortschritt,
    }).then(
      () => {
        setPass('');
        setLaeuft(false);
        onFertig();
      },
      (x: unknown) => {
        setPass('');
        setLaeuft(false);
        setFortschritt('');
        // a block by the club found on the way locks the device: the page shows the lock then
        if (x instanceof WiederbefuellenFehler && x.art === 'gesperrt') onFertig();
        setFehler(x instanceof Error ? x.message : String(x));
      },
    );
  };
  return (
    <main
      role="alertdialog"
      aria-label="Daten gelöscht, Anmeldung nötig"
      style={{ display: 'grid', gap: 12, padding: 24, maxWidth: 480, margin: '0 auto' }}
    >
      <h1 style={{ margin: 0, fontSize: 22 }}>Daten gelöscht</h1>
      <p style={{ margin: 0 }}>{grundText(marke.anlass)}</p>
      {amServer === false ? (
        <p role="alert" style={{ margin: 0 }}>
          Dieses Gerät ist am Vereinsserver nicht angemeldet. Neue Einladung nötig.
        </p>
      ) : (
        <form onSubmit={senden} style={{ display: 'grid', gap: 10 }}>
          <p style={{ margin: 0 }}>
            Bitte anmelden, dann holt es sich den Stand neu. Das kann einen Moment dauern.
          </p>
          <label style={feld}>
            Benutzername
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="username"
              disabled={laeuft}
            />
          </label>
          <label style={feld}>
            Passphrase
            <input
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              autoComplete="current-password"
              disabled={laeuft}
            />
          </label>
          {fehler && (
            <p role="alert" style={{ margin: 0, color: '#b00020' }}>
              {fehler}
            </p>
          )}
          <button
            type="submit"
            disabled={laeuft || name.trim() === '' || pass === ''}
            aria-busy={laeuft}
          >
            {laeuft ? 'Hole den Stand …' : 'Anmelden und Stand holen'}
          </button>
          <p role="status" style={{ margin: 0, color: '#57606a', fontSize: 13 }}>
            {laeuft ? fortschritt : ''}
          </p>
        </form>
      )}
      <p style={{ margin: 0, fontSize: 13 }}>
        Gelöscht am {new Date(marke.zeit).toLocaleString('de-DE')}. Nicht abgeglichene Änderungen
        sind verloren.
      </p>
    </main>
  );
}
