import { useMemo, useState } from 'react';
import { auswertungAusfuehren, type Tabelle } from '../../logic/auswertung/ausfuehren';
import { QUELLEN_TEXT } from '../../logic/auswertung/katalog';
import { auswertungEntfernen, auswertungenAuflisten } from '../../logic/auswertung/speicher';
import { VORLAGEN } from '../../logic/auswertung/vorlagen';
import { darf } from '../../logic/modell/bestand';
import { heute, jetzt } from '../../logic/zeit';
import { AuswertungVorschau } from '../AuswertungVorschau';
import { eingabe, knopf } from '../stile';
import { benutzerName } from '../benutzerName';
import { darfMitgliedOeffnen } from '../../logic/rechte/mitgliedOeffnen';
import { useBestand } from '../bestandKontext';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const GERAET = 'dieses-geraet';

/** Page „Auswertungen“: the predefined and the saved evaluations; run on a day, preview, text / CSV. */
export function Auswertungen() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [tag, setTag] = useState(heute());
  const [gewaehlt, setGewaehlt] = useState<string>();
  const [ergebnis, setErgebnis] = useState<{ tabelle?: Tabelle; fehler?: string }>();
  const [meldung, setMeldung] = useState<Meldung>();
  const [entfernen, setEntfernen] = useState<string>();

  const b = stand?.abbildung.bestand;
  const gespeichert = useMemo(() => (b ? auswertungenAuflisten(b, heute()) : []), [b]);

  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand || !b) return <p>Lade …</p>;

  const ausfuehren = (id: string, definition: () => Parameters<typeof auswertungAusfuehren>[1]) => {
    setGewaehlt(id);
    setMeldung(undefined);
    try {
      setErgebnis({
        tabelle: auswertungAusfuehren(b, definition(), tag, {
          ibanErlaubt: darfMitgliedOeffnen(b, benutzerName(), heute()),
        }),
      });
    } catch (e) {
      setErgebnis({ fehler: e instanceof Error ? e.message : String(e) });
    }
  };

  const entferne = async (id: string) => {
    try {
      if (!darf(benutzerName(), 'auswertung.definieren', id)) throw new Error('Nicht erlaubt');
      const neu = auswertungEntfernen(b, `app-${crypto.randomUUID()}`, id, heute(), {
        am: jetzt(),
        von: benutzerName(),
        geraet: GERAET,
      });
      await bestandSchreiben(neu);
      setEntfernen(undefined);
      if (gewaehlt === id) {
        setGewaehlt(undefined);
        setErgebnis(undefined);
      }
      setMeldung(erfolg('Auswertung entfernt (der Verlauf bleibt erhalten).'));
    } catch (e) {
      setMeldung(fehlerAus(e));
    }
  };

  const zeile = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Auswertungen</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}
      <label>
        Stichtag{' '}
        <input type="date" value={tag} onChange={(e) => setTag(e.target.value)} style={eingabe} />
      </label>
      {meldung && (
        <p role={rolle(meldung)} style={{ margin: 0, color: farbe(meldung) }}>
          {meldung.text}
        </p>
      )}

      <h3 style={{ margin: '6px 0 0', fontSize: 16 }}>Vordefinierte Auswertungen</h3>
      <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
        {VORLAGEN.map((v) => (
          <li key={v.id} style={zeile}>
            <span style={{ flex: '1 1 260px' }}>
              <strong>{v.name}</strong> – {v.beschreibung}
            </span>
            {v.definition ? (
              <button
                type="button"
                style={knopf}
                aria-label={`${v.name} ausführen`}
                onClick={() => {
                  const f = v.definition;
                  if (f) ausfuehren(`vorlage:${v.id}`, () => f(tag));
                }}
              >
                Ausführen
              </button>
            ) : (
              <span style={{ color: '#57606a' }}>Seite „Geburtstage“ im Rad öffnen</span>
            )}
          </li>
        ))}
      </ul>

      <h3 style={{ margin: '6px 0 0', fontSize: 16 }}>Gespeicherte Auswertungen</h3>
      {gespeichert.length === 0 ? (
        <p style={{ margin: 0, color: '#57606a' }}>
          Noch keine. Auswertungen stellt die Seite „Konfigurator“ zusammen.
        </p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
          {gespeichert.map((g) => (
            <li key={g.id} style={zeile}>
              <span style={{ flex: '1 1 260px' }}>
                <strong>{g.definition?.name ?? g.id}</strong>
                {g.definition && ` – ${QUELLEN_TEXT[g.definition.quelle]}`}
                {g.fehler && (
                  <span role="alert" style={{ color: '#cf222e' }}>
                    {' '}
                    – nicht lesbar: {g.fehler}
                  </span>
                )}
              </span>
              {g.definition && (
                <button
                  type="button"
                  style={knopf}
                  aria-label={`${g.definition.name} ausführen`}
                  onClick={() => {
                    const d = g.definition;
                    if (d) ausfuehren(g.id, () => d);
                  }}
                >
                  Ausführen
                </button>
              )}
              <Schreibschutz>
                {entfernen === g.id ? (
                  <>
                    <button type="button" style={knopf} onClick={() => entferne(g.id)}>
                      Wirklich entfernen
                    </button>
                    <button type="button" style={knopf} onClick={() => setEntfernen(undefined)}>
                      Abbrechen
                    </button>
                  </>
                ) : (
                  <button type="button" style={knopf} onClick={() => setEntfernen(g.id)}>
                    Entfernen
                  </button>
                )}
              </Schreibschutz>
            </li>
          ))}
        </ul>
      )}

      {ergebnis?.fehler && <p role="alert">{ergebnis.fehler}</p>}
      {ergebnis?.tabelle && <AuswertungVorschau tabelle={ergebnis.tabelle} />}
    </section>
  );
}
