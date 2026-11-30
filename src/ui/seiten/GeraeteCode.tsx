import { Schreibschutz } from '../Schreibschutz';
import { darf } from '../../logic/modell/bestand';
import { benutzerName } from '../benutzerName';
import { NICHT_VERTRAUEN } from '../abgleichRechte';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { useEffect, useState, type ComponentProps } from 'react';
import {
  fingerabdruck,
  geraetecodeLesen,
  geraetecodeText,
  type Geraetecode,
} from '../../logic/echtheit';
import type { VertrautesGeraet } from '../../logic/echtheit';
import type { Kasten } from '../../io/ablage';
import { eigenerGeraetecode } from '../../io/geraeteschluessel';
import {
  vertrauenEntziehen,
  vertrauenHinzufuegen,
  vertrauteLaden,
  vertrautesUmbenennen,
} from '../../io/vertraute';
import { textLesen, textSpeichern } from '../../io/austauschdatei';
import { heute } from '../../logic/zeit';

const eingabe = { padding: 8, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 8,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const meldungen = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * „Dieses Gerät“: show this device's code, take another device's code, compare the check code, and
 * keep the list of trusted devices. The list lives on this device (not in the stock).
 */
function GeraeteCodeInnen({ kasten, name }: { kasten: Kasten; name: string }) {
  const [eigen, setEigen] = useState<{ code: Geraetecode; pruefcode: string }>();
  const [vertraute, setVertraute] = useState<VertrautesGeraet[]>([]);
  const [fremdText, setFremdText] = useState('');
  const [tippt, setTippt] = useState('');
  const [fremd, setFremd] = useState<{ code: Geraetecode; pruefcode: string }>();
  const [meldung, setMeldung] = useState<string>();
  const [fehler, setFehler] = useState<string>();
  const [umbenennen, setUmbenennen] = useState<{ kennung: string; name: string }>();

  useEffect(() => {
    let aktuell = true;
    void (async () => {
      try {
        const l = await vertrauteLaden(kasten);
        if (aktuell) setVertraute(l);
      } catch (e) {
        if (aktuell) setFehler(meldungen(e));
      }
    })();
    return () => {
      aktuell = false;
    };
  }, [kasten]);
  useEffect(() => {
    if (name === '') return;
    let aktuell = true;
    void (async () => {
      try {
        const code = await eigenerGeraetecode(kasten, name);
        const pruefcode = await fingerabdruck(code);
        if (aktuell) setEigen({ code, pruefcode });
      } catch (e) {
        if (aktuell) setFehler(meldungen(e));
      }
    })();
    return () => {
      aktuell = false;
    };
  }, [kasten, name]);

  const fremdPruefen = async (text: string) => {
    setFehler(undefined);
    setMeldung(undefined);
    setFremd(undefined);
    setTippt('');
    try {
      const code = await geraetecodeLesen(text);
      setFremd({ code, pruefcode: await fingerabdruck(code) });
    } catch (e) {
      setFehler(meldungen(e));
    }
  };
  /** `true` once stored: only then may the caller clear its inputs (NEU-E). */
  const tun = async (f: () => Promise<VertrautesGeraet[]>, ok: string): Promise<boolean> => {
    setFehler(undefined);
    // UI-14: adding, renaming and removing a trusted device need the write right of „Abgleich“
    if (!darf(benutzerName(), 'geraet-vertrauen')) {
      setFehler(NICHT_VERTRAUEN);
      return false;
    }
    try {
      setVertraute(await f());
      setMeldung(ok);
      return true;
    } catch (e) {
      setFehler(meldungen(e));
      return false;
    }
  };

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>Dieses Gerät</h3>
      <p style={{ margin: 0 }}>
        Jede Austauschdatei wird mit dem Schlüssel dieses Geräts unterschrieben. Ein anderes Gerät
        erkennt daran, von wem sie kommt und ob sie verändert wurde – aber nur, wenn es Ihren
        Gerätecode kennt. Geben Sie den Code einmal weiter (Datei oder Text) und vergleichen Sie den
        Prüfcode am Telefon oder vor Ort.
      </p>
      {eigen && (
        <div style={{ display: 'grid', gap: 6 }}>
          <div>
            Ihr Prüfcode: <strong style={{ fontFamily: 'monospace' }}>{eigen.pruefcode}</strong>
          </div>
          <textarea
            readOnly
            aria-label="Gerätecode dieses Geräts"
            rows={3}
            style={{ ...eingabe, fontFamily: 'monospace', fontSize: 12 }}
            value={geraetecodeText(eigen.code)}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              style={knopf}
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(geraetecodeText(eigen.code))
                  .then(() => setMeldung('Gerätecode kopiert.'))
                  .catch(() => setFehler('Kopieren nicht möglich – bitte den Text markieren.'));
              }}
            >
              Code kopieren
            </button>
            <button
              type="button"
              style={knopf}
              onClick={() =>
                textSpeichern(`geraetecode-${eigen.code.name}.json`, geraetecodeText(eigen.code))
              }
            >
              Code als Datei laden
            </button>
          </div>
        </div>
      )}
      <h4 style={{ margin: '8px 0 0', fontSize: 15 }}>Code eines anderen Geräts</h4>
      <textarea
        aria-label="Gerätecode eines anderen Geräts"
        rows={3}
        style={{ ...eingabe, fontFamily: 'monospace', fontSize: 12 }}
        placeholder="Gerätecode hier einfügen …"
        value={fremdText}
        onChange={(e) => setFremdText(e.target.value)}
      />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={knopf}
          disabled={fremdText.trim() === ''}
          onClick={() => void fremdPruefen(fremdText)}
        >
          Code prüfen
        </button>
        <label style={{ ...knopf, display: 'inline-block' }}>
          Code-Datei wählen …
          <input
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const d = e.target.files?.[0];
              e.target.value = '';
              if (d)
                void textLesen(d).then(
                  (t) => {
                    setFremdText(t);
                    return fremdPruefen(t);
                  },
                  (x: unknown) => setFehler(meldungen(x)),
                );
            }}
          />
        </label>
      </div>
      {fremd && (
        <div
          style={{
            border: '1px solid #d0d7de',
            borderRadius: 8,
            padding: 10,
            display: 'grid',
            gap: 6,
          }}
        >
          <div>
            Gerät <strong>{fremd.code.name}</strong>. Lesen Sie den Prüfcode am anderen Gerät ab
            (Abschnitt „Dieses Gerät“ dort) und tippen Sie ihn hier ein:
          </div>
          <input
            style={{ ...eingabe, fontFamily: 'monospace' }}
            aria-label="Prüfcode, wie ihn das andere Gerät zeigt"
            placeholder="xxxx xxxx xxxx xxxx xxxx xxxx xxxx xxxx"
            value={tippt}
            onChange={(e) => setTippt(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              disabled={tippt.trim() === ''}
              onClick={() =>
                void tun(
                  () => vertrauenHinzufuegen(kasten, fremd.code, tippt, heute()),
                  `„${fremd.code.name}“ wird jetzt als vertrauenswürdig behandelt.`,
                ).then((gespeichert) => {
                  if (!gespeichert) return;
                  setFremd(undefined);
                  setFremdText('');
                  setTippt('');
                })
              }
            >
              Stimmt – vertrauen
            </button>
            <button type="button" style={knopf} onClick={() => setFremd(undefined)}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
      {meldung && (
        <p role="status" style={{ margin: 0 }}>
          {meldung}
        </p>
      )}
      <h4 style={{ margin: '8px 0 0', fontSize: 15 }}>Vertraute Geräte</h4>
      {vertraute.length === 0 ? (
        <p style={{ margin: 0, color: '#57606a' }}>Noch keine.</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
          {vertraute.map((g) => (
            <li key={g.kennung}>
              {umbenennen?.kennung === g.kennung ? (
                <span style={{ display: 'inline-flex', gap: 6 }}>
                  <input
                    aria-label="Neuer Name"
                    style={eingabe}
                    value={umbenennen.name}
                    onChange={(e) => setUmbenennen({ kennung: g.kennung, name: e.target.value })}
                  />
                  <button
                    type="button"
                    style={knopf}
                    onClick={() =>
                      void tun(
                        () => vertrautesUmbenennen(kasten, g.kennung, umbenennen.name),
                        'Umbenannt.',
                      ).then((gespeichert) => gespeichert && setUmbenennen(undefined))
                    }
                  >
                    Speichern
                  </button>
                </span>
              ) : (
                <>
                  <strong>{g.name}</strong> · seit {g.seit.slice(8, 10)}.{g.seit.slice(5, 7)}.
                  {g.seit.slice(0, 4)}{' '}
                  <button
                    type="button"
                    style={knopf}
                    onClick={() => setUmbenennen({ kennung: g.kennung, name: g.name })}
                  >
                    umbenennen
                  </button>{' '}
                  <button
                    type="button"
                    style={knopf}
                    onClick={() =>
                      bestaetigt(RUECKFRAGE.vertrauenEntziehen(g.name)) &&
                      void tun(
                        () => vertrauenEntziehen(kasten, g.kennung),
                        `„${g.name}“ wird nicht mehr vertraut.`,
                      )
                    }
                  >
                    entfernen
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function GeraeteCode(props: ComponentProps<typeof GeraeteCodeInnen>) {
  return (
    <Schreibschutz>
      <GeraeteCodeInnen {...props} />
    </Schreibschutz>
  );
}
