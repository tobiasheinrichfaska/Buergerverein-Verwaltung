import { Schreibschutz } from '../Schreibschutz';
import { useAbgleich } from '../abgleichKontext';
import { datenOrt } from '../zustandsTexte';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { idbKasten } from '../../io/ablage';
import { geraeteLaden, geraeteSpeichern, geraetekennung, letzterKontakt } from '../../io/geraet';
import { geraetUmbenennen, geraetenamePruefen } from '../../logic/geraete/eigenesGeraet';
import { jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBenutzer } from '../benutzerKontext';

const eingabe = { padding: 8, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const kasten = {
  padding: 10,
  border: '1px solid #d0d7de',
  borderRadius: 8,
  display: 'grid',
  gap: 6,
};
const zeit = (t: string) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}` : 'noch nie';

interface Eigen {
  readonly kennung: string;
  readonly name: string;
  readonly kontakt: string;
}

/** Page „Ich › Meine Daten“: the logged-in user and this device (name, id, last contact). */
function MeineDatenInnen() {
  const b = useBenutzer();
  const imVerein = useAbgleich().zustand?.phase === 'aktiv';
  const kasten_ = useMemo(() => idbKasten(), []);
  const [eigen, setEigen] = useState<Eigen>();
  const [name, setName] = useState('');
  const [fehler, setFehler] = useState<string>();
  const [meldung, setMeldung] = useState<string>();

  useEffect(() => {
    let weg = false;
    void (async () => {
      try {
        const kennung = await geraetekennung(kasten_);
        const liste = await geraeteLaden(kasten_);
        const k = await letzterKontakt(kasten_);
        const zeile = liste.find((g) => g.kennung === kennung);
        const e = {
          kennung,
          name: zeile?.geraetename ?? 'Dieses Gerät',
          kontakt: zeile?.letzterKontakt || (k === undefined ? '' : jetzt(new Date(k))),
        };
        if (!weg) {
          setEigen(e);
          setName(e.name);
        }
      } catch (x) {
        if (!weg) setFehler(x instanceof Error ? x.message : String(x));
      }
    })();
    return () => {
      weg = true;
    };
  }, [kasten_]);

  const umbenennen = (e: FormEvent) => {
    e.preventDefault();
    if (!eigen) return;
    setMeldung(undefined);
    const f = geraetenamePruefen(name);
    if (f) return setFehler(f);
    void (async () => {
      try {
        // read the list again: the page „Geräte“ may have changed it since
        const liste = await geraeteLaden(kasten_);
        const neu = geraetUmbenennen(liste, eigen.kennung, name, {
          benutzer: benutzerName() === 'lokal' ? '' : benutzerName(),
          angemeldetSeit: jetzt(),
          letzterKontakt: eigen.kontakt,
          gesperrt: false,
        });
        await geraeteSpeichern(kasten_, neu);
        setEigen({ ...eigen, name: name.trim() });
        setFehler(undefined);
        setMeldung('Gerätename gespeichert.');
      } catch (x) {
        setFehler(x instanceof Error ? x.message : String(x));
      }
    })();
  };

  return (
    <section style={{ display: 'grid', gap: 12, maxWidth: 560 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Meine Daten</h2>
      <div style={kasten}>
        <strong>Benutzer</strong>
        {b.benutzer === undefined ? (
          <span>Nicht angemeldet.</span>
        ) : (
          <span>
            {b.anzeigename} ({b.benutzer})
          </span>
        )}
        <small style={{ color: '#57606a' }}>
          Die Passphrase ändern Sie auf der Seite „Verein › Benutzer“.
        </small>
      </div>
      <form onSubmit={umbenennen} style={kasten}>
        <strong>Dieses Gerät</strong>
        {!eigen && !fehler && <span>Lade …</span>}
        {eigen && (
          <>
            <label style={{ display: 'grid', gap: 4 }}>
              Gerätename
              <input
                style={eingabe}
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button type="submit" style={{ ...eingabe, cursor: 'pointer', justifySelf: 'start' }}>
              Namen speichern
            </button>
            <span>
              Gerätekennung: <code>{eigen.kennung}</code>
            </span>
            <span>Letzter Kontakt zum Server des Vereins: {zeit(eigen.kontakt)}</span>
          </>
        )}
        {meldung && <span role="status">{meldung}</span>}
        {fehler && (
          <span role="alert" style={{ color: '#cf222e' }}>
            {fehler}
          </span>
        )}
      </form>
      <div style={kasten}>
        <strong>Wo Ihre Daten liegen</strong>
        <span>{datenOrt(imVerein)}</span>
      </div>
    </section>
  );
}

export function MeineDaten() {
  return (
    <Schreibschutz>
      <MeineDatenInnen />
    </Schreibschutz>
  );
}
