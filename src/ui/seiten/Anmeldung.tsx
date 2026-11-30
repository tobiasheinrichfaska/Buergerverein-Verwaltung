import { HilfeLeiste } from '../hilfe/HilfeKnopf';
import { abmeldenNachRueckfrage } from '../schreibvorgaenge';
import { useState, type FormEvent, type ReactNode } from 'react';
import { passphraseWiederholtPruefen } from '../../logic/benutzer/regeln';
import { useBenutzer } from '../benutzerKontext';
import { hinweisFuer, type BenutzerHinweis } from '../zustandsTexte';

const feld = { display: 'grid', gap: 4 } as const;

function Formular({
  titel,
  knopf,
  mitName,
  onSenden,
  hinweis,
}: {
  titel: string;
  knopf: string;
  mitName: boolean;
  onSenden: (kennung: string, name: string, passphrase: string) => Promise<string | undefined>;
  hinweis?: string;
}) {
  const [kennung, setKennung] = useState('');
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [wiederholt, setWiederholt] = useState('');
  const [fehler, setFehler] = useState<string>();
  const [laeuft, setLaeuft] = useState(false);
  const senden = (e: FormEvent) => {
    e.preventDefault();
    // UI-9: the first passphrase is typed twice, a slip would lock the stock out
    const ungleich = mitName ? passphraseWiederholtPruefen(pass, wiederholt) : undefined;
    if (ungleich) return setFehler(ungleich);
    setLaeuft(true);
    void onSenden(kennung, name, pass)
      .then((f) => setFehler(f))
      .catch((x: unknown) => setFehler(x instanceof Error ? x.message : String(x)))
      .finally(() => {
        setPass('');
        setWiederholt('');
        setLaeuft(false);
      });
  };
  return (
    <form onSubmit={senden} style={{ display: 'grid', gap: 10, maxWidth: 360 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>{titel}</h2>
      {hinweis && <p style={{ margin: 0 }}>{hinweis}</p>}
      <label style={feld}>
        Kennung
        <input
          value={kennung}
          onChange={(e) => setKennung(e.target.value)}
          autoComplete="username"
        />
      </label>
      {mitName && (
        <label style={feld}>
          Anzeigename
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <label style={feld}>
        Passphrase{mitName ? ' (mindestens 10 Zeichen)' : ''}
        <input
          type="password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          autoComplete={mitName ? 'new-password' : 'current-password'}
        />
      </label>
      {mitName && (
        <label style={feld}>
          Passphrase wiederholen
          <input
            type="password"
            value={wiederholt}
            onChange={(e) => setWiederholt(e.target.value)}
            autoComplete="new-password"
          />
        </label>
      )}
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#b00020' }}>
          {fehler}
        </p>
      )}
      <button type="submit" disabled={laeuft} aria-busy={laeuft}>
        {laeuft ? 'Anmeldung läuft …' : knopf}
      </button>
      <span
        role="status"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
        }}
      >
        {laeuft ? 'Anmeldung läuft …' : ''}
      </span>
    </form>
  );
}

/** Login screen: setup of the first user, login, and (when logged in) logout. */
export function Anmeldung() {
  const b = useBenutzer();
  if (!b.geladen) return <p>Lade …</p>;
  if (b.ladefehler)
    return (
      <p role="alert">Benutzerliste nicht lesbar: {b.ladefehler} Es wird nichts überschrieben.</p>
    );
  if (b.benutzer !== undefined)
    return (
      <section style={{ display: 'grid', gap: 10 }}>
        <p style={{ margin: 0 }}>
          Angemeldet als <strong>{b.anzeigename}</strong> ({b.benutzer}). Nach 15 Minuten ohne
          Eingabe wird automatisch abgemeldet.
        </p>
        <button
          type="button"
          onClick={() => abmeldenNachRueckfrage(b.abmelden)}
          style={{ justifySelf: 'start' }}
        >
          Abmelden
        </button>
      </section>
    );
  if (b.einrichtungNoetig)
    return (
      <Formular
        titel="Einrichtung: ersten Benutzer anlegen"
        knopf="Anlegen und anmelden"
        mitName
        hinweis="Auf diesem Gerät gibt es noch keinen Benutzer. Jeder meldet sich persönlich an; es gibt keinen gemeinsamen Zugang."
        onSenden={async (k, n, p) => {
          const r = await b.anlegen(k, n, p);
          return r.ok ? undefined : r.fehler;
        }}
      />
    );
  return (
    <Formular
      titel="Anmelden"
      knopf="Anmelden"
      mitName={false}
      onSenden={async (k, _n, p) => {
        const r = await b.anmelden(k, p);
        return r.ok ? undefined : r.fehler;
      }}
    />
  );
}

/** First login with a start passphrase: nothing else is shown until a new one is set. */
function StartPassphraseAendern({ beiHinweis }: { beiHinweis: (hinweis: string) => void }) {
  const b = useBenutzer();
  const [alt, setAlt] = useState('');
  const [neu, setNeu] = useState('');
  const [wiederholt, setWiederholt] = useState('');
  const [fehler, setFehler] = useState<string>();
  const senden = (e: FormEvent) => {
    e.preventDefault();
    const ungleich = passphraseWiederholtPruefen(neu, wiederholt);
    if (ungleich) return setFehler(ungleich);
    void b.passphraseAendern(alt, neu).then((r) => {
      setAlt('');
      setNeu('');
      setWiederholt('');
      setFehler(r.ok ? undefined : r.fehler);
      // UI-10: on success this form is gone at once; what the server did (or did not) must stay visible
      if (r.ok && r.hinweis) beiHinweis(r.hinweis);
    });
  };
  return (
    <form onSubmit={senden} style={{ display: 'grid', gap: 10, maxWidth: 360 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Neue Passphrase festlegen</h2>
      <p style={{ margin: 0 }}>
        Du hast dich mit der Start-Passphrase angemeldet, die dir jemand mitgeteilt hat. Bitte lege
        jetzt deine eigene fest; danach geht es weiter.
      </p>
      <label style={feld}>
        Start-Passphrase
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
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#b00020' }}>
          {fehler}
        </p>
      )}
      <button type="submit">Passphrase ändern</button>
      <button
        type="button"
        onClick={() => abmeldenNachRueckfrage(b.abmelden)}
        style={{ justifySelf: 'start' }}
      >
        Abmelden
      </button>
    </form>
  );
}

/** Shows the children only when a user is logged in, else the login screen. */
export function NurAngemeldet({ children }: { children: ReactNode }) {
  const b = useBenutzer();
  // kept with the user it is for: a hint not yet dismissed is never shown to the next user (R5A-5)
  const [gemerkt, setGemerkt] = useState<BenutzerHinweis>();
  if (b.benutzer === undefined)
    return (
      <>
        <HilfeLeiste ort="anmeldung" />
        <Anmeldung />
      </>
    );
  const kennung = b.benutzer;
  if (b.passphraseAendernNoetig)
    return (
      <>
        <HilfeLeiste ort="anmeldung" />
        <StartPassphraseAendern beiHinweis={(text) => setGemerkt({ kennung, text })} />
      </>
    );
  const hinweis = hinweisFuer(gemerkt, b.benutzer);
  return (
    <>
      {hinweis && (
        <div
          role={/nicht geändert/.test(hinweis) ? 'alert' : 'status'}
          style={{
            display: 'grid',
            gap: 6,
            padding: 10,
            marginBottom: 10,
            border: '1px solid #b26a00',
            background: '#fff4e5',
          }}
        >
          <p style={{ margin: 0 }}>Passphrase geändert. {hinweis}</p>
          <button
            type="button"
            onClick={() => setGemerkt(undefined)}
            style={{ justifySelf: 'start' }}
          >
            Verstanden
          </button>
        </div>
      )}
      {children}
    </>
  );
}
