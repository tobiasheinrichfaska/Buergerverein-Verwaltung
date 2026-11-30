import { HilfeKnopf } from '../hilfe/HilfeKnopf';
import { useMemo, useState } from 'react';
import {
  ZAHLARTEN,
  ohneZahlartListe,
  ohneZahlartSuchen,
  zahlartNachtragen,
} from '../../logic/ansichten/ohneZahlart';
import { darf } from '../../logic/modell/bestand';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';

const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const GERAET = 'dieses-geraet';

/**
 * Page „Ohne Zahlart“: the active memberships without a payment method, each with a choice to enter it.
 * Until it is entered the direct debit file stays blocked (page „Einzug“). `onOeffnen(personId)` opens a
 * member; the host decides how.
 */
export function OhneZahlart({
  onOeffnen,
}: {
  onOeffnen?: ((personId: string) => void) | undefined;
}) {
  const { stand, beispiel, fehler, bestandSchreiben } = useBestand();
  const [suche, setSuche] = useState('');
  const [wahl, setWahl] = useState<Record<string, string>>({});
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean }>();
  const b = stand?.abbildung.bestand;
  const tag = heute();
  const liste = useMemo(() => (b ? ohneZahlartListe(b, tag) : []), [b, tag]);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const gezeigt = ohneZahlartSuchen(liste, suche);
  const erlaubt = (id: string) => darf(benutzerName(), 'zahlart-nachtragen', id);

  const speichern = async (mitgliedschaftId: string, nummer: string) => {
    const kennung = wahl[mitgliedschaftId] ?? '';
    try {
      if (!erlaubt(mitgliedschaftId)) throw new Error('Nicht erlaubt');
      if (kennung === '') throw new Error('Bitte erst eine Zahlart wählen.');
      const neu = zahlartNachtragen(b, mitgliedschaftId, kennung, tag, {
        id: `app-${crypto.randomUUID()}`,
        am: jetzt(),
        von: benutzerName(),
        geraet: GERAET,
      });
      await bestandSchreiben(neu);
      setMeldung({ text: `Zahlart für Nummer ${nummer} eingetragen.`, fehler: false });
    } catch (ex) {
      setMeldung({ text: ex instanceof Error ? ex.message : String(ex), fehler: true });
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 20, flex: 1 }}>Ohne Zahlart</h2>
        <HilfeKnopf ort="ohne-zahlart" text="Hilfe zu diesem Abschnitt" />
      </div>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}
      <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
        Aktive Mitgliedschaften, bei denen keine Zahlart eingetragen ist. Solange eine fehlt, wird
        keine Lastschriftdatei erzeugt (Seite „Einzug“). Die gewählte Zahlart gilt ab heute; die
        alte Angabe bleibt im Verlauf.
      </p>
      {meldung && (
        <p
          role={meldung.fehler ? 'alert' : 'status'}
          style={{
            margin: 0,
            padding: 8,
            background: meldung.fehler ? '#ffebe9' : '#ddf4ff',
            color: meldung.fehler ? '#82071e' : undefined,
            borderRadius: 6,
          }}
        >
          {meldung.text}
        </p>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 2 }}>
          Suche
          <input
            style={eingabe}
            value={suche}
            placeholder="Nummer oder Name"
            onChange={(ev) => setSuche(ev.target.value)}
          />
        </label>
        <strong>
          Ohne Zahlart: {liste.length}
          {gezeigt.length !== liste.length ? ` · gezeigt: ${gezeigt.length}` : ''}
        </strong>
      </div>

      {liste.length === 0 && (
        <p style={{ margin: 0 }}>Alle aktiven Mitgliedschaften haben eine Zahlart.</p>
      )}
      {liste.length > 0 && gezeigt.length === 0 && <p style={{ margin: 0 }}>Keine Treffer.</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {gezeigt.map((z) => (
          <li
            key={z.mitgliedschaftId}
            style={{
              border: '1px solid #d0d7de',
              borderRadius: 8,
              padding: 8,
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
              alignItems: 'center',
            }}
          >
            <span style={{ flex: '1 1 240px', minWidth: 0 }}>
              <strong>{z.mitgliedsnummer || '–'}</strong> · {z.name || '(ohne Name)'}
              <br />
              <span style={{ fontSize: 13, color: '#57606a' }}>
                {z.hatMandat ? 'hat ein Mandat' : 'ohne Mandat'}
              </span>
            </span>
            {z.personId !== undefined && onOeffnen && (
              <button type="button" style={knopf} onClick={() => onOeffnen(z.personId ?? '')}>
                Mitglied öffnen
              </button>
            )}
            <Schreibschutz>
              <select
                style={eingabe}
                aria-label={`Zahlart für Nummer ${z.mitgliedsnummer}`}
                value={wahl[z.mitgliedschaftId] ?? ''}
                disabled={!erlaubt(z.mitgliedschaftId)}
                onChange={(ev) => {
                  setWahl({ ...wahl, [z.mitgliedschaftId]: ev.target.value });
                  setMeldung(undefined);
                }}
              >
                <option value="">Zahlart wählen …</option>
                {ZAHLARTEN.map((a) => (
                  <option key={a.kennung} value={a.kennung}>
                    {a.bezeichnung} ({a.kennung})
                  </option>
                ))}
              </select>
              <button
                type="button"
                style={knopf}
                disabled={!erlaubt(z.mitgliedschaftId) || (wahl[z.mitgliedschaftId] ?? '') === ''}
                onClick={() => speichern(z.mitgliedschaftId, z.mitgliedsnummer)}
              >
                Eintragen
              </button>
            </Schreibschutz>
          </li>
        ))}
      </ul>
    </section>
  );
}
