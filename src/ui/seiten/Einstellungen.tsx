import { Schreibschutz } from '../Schreibschutz';
import { useState } from 'react';
import { LEERLAUF_MS, PASSPHRASE_MIN } from '../../logic/benutzer/regeln';
import { darf } from '../../logic/modell/bestand';
import {
  einstellungSetzen,
  einstellungenAnsicht,
  type Einstellungsname,
} from '../../logic/modell/einstellungen';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';

const GERAET = 'dieses-geraet';
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const kasten = {
  padding: 8,
  border: '1px solid #d0d7de',
  borderRadius: 8,
  display: 'grid',
  gap: 6,
};

/** Shows a setting's value in words („ja“/„nein“ for yes/no settings). */
function anzeige(wert: number | string | boolean): string {
  if (typeof wert === 'boolean') return wert ? 'ja' : 'nein';
  return String(wert);
}

/** Page „Verein › Einstellungen“: defaults of the app as data (object `einstellungen`, with validity). */
function EinstellungenInnen() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [eingaben, setEingaben] = useState<Partial<Record<Einstellungsname, string>>>({});
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string }>();
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  const zeilen = einstellungenAnsicht(b, heute());

  const speichern = async (name: Einstellungsname) => {
    try {
      if (!darf(benutzerName(), 'einstellung-aendern', 'einstellungen'))
        throw new Error('Nicht erlaubt');
      await bestandSchreiben((alt) =>
        einstellungSetzen(alt, `app-${crypto.randomUUID()}`, name, eingaben[name] ?? '', heute(), {
          am: jetzt(),
          von: benutzerName(),
          geraet: GERAET,
        }),
      );
      setEingaben((e) => ({ ...e, [name]: undefined }));
      setMeldung({ ok: true, text: 'Gespeichert (gilt ab heute).' });
    } catch (e) {
      setMeldung({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Einstellungen</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a' }}>
        Die Einstellungen liegen als Daten im Bestand (mit Gültigkeit, wie alles andere) und werden
        mit der Sicherung gesichert. Ändern lässt sich nur, was die App wirklich liest; die übrigen
        Werte sind Platzhalter und stehen hier nur, damit man weiß, was vorgesehen ist.
      </p>
      {meldung && (
        <p
          role={meldung.ok ? 'status' : 'alert'}
          style={{ margin: 0, color: meldung.ok ? undefined : '#cf222e' }}
        >
          {meldung.text}
        </p>
      )}
      {zeilen.map((z) => (
        <div key={z.name} style={kasten}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <strong>{z.art.bezeichnung}</strong>
            <span>
              {anzeige(z.wert)}
              {z.art.einheit ? ` ${z.art.einheit}` : ''}
            </span>
            <small style={{ color: '#57606a' }}>
              {z.gespeichert ? `(Standard: ${anzeige(z.standard)})` : '(Standardwert)'}
              {z.art.wirkt ? '' : ' · Platzhalter, ohne Wirkung'}
            </small>
          </div>
          <small style={{ color: '#57606a' }}>{z.art.hinweis}</small>
          {z.unbrauchbar && (
            <small role="alert" style={{ color: '#9a6700' }}>
              Der gespeicherte Wert ist nicht brauchbar, es gilt der Standardwert.
            </small>
          )}
          {z.art.wirkt && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label>
                Neuer Wert{' '}
                <input
                  style={eingabe}
                  inputMode="numeric"
                  size={6}
                  value={eingaben[z.name] ?? ''}
                  onChange={(e) => setEingaben({ ...eingaben, [z.name]: e.target.value })}
                />
              </label>
              <button
                type="button"
                style={knopf}
                disabled={(eingaben[z.name] ?? '').trim() === ''}
                onClick={() => speichern(z.name)}
              >
                Speichern
              </button>
            </div>
          )}
        </div>
      ))}
      <div style={kasten}>
        <strong>Feste Werte (nur Anzeige)</strong>
        <span>Mindestlänge der Passphrase: {PASSPHRASE_MIN} Zeichen</span>
        <span>Automatische Abmeldung ohne Eingabe: nach {LEERLAUF_MS / 60_000} Minuten</span>
        <small style={{ color: '#57606a' }}>
          Diese Werte schützen die Anmeldung und lassen sich hier bewusst nicht senken.
        </small>
      </div>
    </section>
  );
}

export function Einstellungen() {
  return (
    <Schreibschutz>
      <EinstellungenInnen />
    </Schreibschutz>
  );
}
