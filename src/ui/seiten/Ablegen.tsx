import { Schreibschutz } from '../Schreibschutz';
import { ersteN, SUCHE_EINGRENZEN } from '../abgeschnitten';
import { useMemo, useState } from 'react';
import { mitgliederliste, suchen } from '../../logic/ansichten/mitgliederliste';
import { dateikopfPasst, dateiPruefen, kennungVon, megabyte } from '../../logic/dokumente/datei';
import { artBezeichnung, artenAm, dokumentAblegen } from '../../logic/dokumente/dokumente';
import { darf } from '../../logic/modell/bestand';
import { dateiSpeichern } from '../../io/dokumentablage';
import { idbKasten } from '../../io/ablage';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { schreibenMit } from '../aenderung';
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

/** Page „Dokumente › Ablegen“: choose a file, find the person, type and date, store. */
function AblegenInnen() {
  const { stand, bestandSchreiben, fehler } = useBestand();
  const kasten = useMemo(() => idbKasten(), []);
  const [datei, setDatei] = useState<File>();
  // R11-1: a new key remounts the file field, so it shows nothing and the same file can be chosen again
  const [dateiFeld, setDateiFeld] = useState(0);
  const [suche, setSuche] = useState('');
  const [personId, setPersonId] = useState('');
  const [art, setArt] = useState('');
  const [datum, setDatum] = useState(heute());
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean }>();
  const [arbeitet, setArbeitet] = useState(false);
  const b = stand?.abbildung.bestand;
  const zeilen = useMemo(() => (b ? mitgliederliste(b, heute()) : []), [b]);
  const gefunden = useMemo(
    () => ersteN(suchen(zeilen, suche), 15, SUCHE_EINGRENZEN),
    [zeilen, suche],
  );
  const treffer = gefunden.zeigen;
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;
  const arten = artenAm(b, heute());
  // the type shown and stored: the chosen one while it is still offered, else the first offered one
  const artWahl = arten.includes(art) ? art : (arten[0] ?? '');
  const person = zeilen.find((z) => z.personId === personId);

  const speichern = async () => {
    setMeldung(undefined);
    if (!datei) return setMeldung({ text: 'Bitte eine Datei wählen.', fehler: true });
    if (!personId) return setMeldung({ text: 'Bitte eine Person wählen.', fehler: true });
    setArbeitet(true);
    try {
      if (!darf(benutzerName(), 'dokument-ablegen', personId)) throw new Error('Nicht erlaubt');
      const geprueft = dateiPruefen({
        name: datei.name,
        groesse: datei.size,
        medientyp: datei.type,
      });
      const inhalt = new Uint8Array(await datei.arrayBuffer());
      const kopfMeldung = dateikopfPasst(geprueft.name, inhalt);
      if (kopfMeldung) throw new Error(kopfMeldung);
      const kennung = await kennungVon(inhalt);
      // content first (idempotent by hash): a failure leaves an orphan content, never a record without one
      await dateiSpeichern(kasten, inhalt);
      const mitgliedschaftId = person?.mitgliedschaftId;
      // NEU-C: with the sync the builder runs inside the transaction, so its result is read after the write
      await schreibenMit(bestandSchreiben, (alt) =>
        dokumentAblegen(
          alt,
          () => crypto.randomUUID(),
          {
            name: geprueft.name,
            art: artWahl,
            datum,
            personId,
            ...(mitgliedschaftId ? { mitgliedschaftId } : {}),
            kennung,
            groesse: inhalt.length,
            medientyp: geprueft.medientyp,
          },
          { am: jetzt(), von: benutzerName(), geraet: GERAET },
        ),
      );
      setMeldung({
        text: `„${geprueft.name}“ abgelegt (${megabyte(inhalt.length)}).`,
        fehler: false,
      });
      setDatei(undefined);
      setDateiFeld((n) => n + 1);
    } catch (e) {
      setMeldung({ text: e instanceof Error ? e.message : String(e), fehler: true });
    } finally {
      setArbeitet(false);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Dokument ablegen</h2>
      <SpeicherHinweis />
      <label>
        Datei (höchstens 10 MB: PDF, Bild, Text, Office){' '}
        <input
          key={dateiFeld}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.bmp,.tif,.tiff,.txt,.csv,.rtf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp"
          onChange={(e) => setDatei(e.target.files?.[0])}
        />
      </label>
      <div style={{ display: 'grid', gap: 6 }}>
        <label>
          Person suchen{' '}
          <input
            style={eingabe}
            value={suche}
            placeholder="Nummer, Name oder Ort"
            onChange={(e) => setSuche(e.target.value)}
          />
        </label>
        {person && (
          <p style={{ margin: 0 }}>
            Gewählt:{' '}
            <strong>
              {person.nachname}, {person.vorname}
            </strong>{' '}
            (Nr. {person.nummer})
          </p>
        )}
        {suche.trim() !== '' && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
            {treffer.map((z) => (
              <li key={`${z.personId}-${z.mitgliedschaftId}`}>
                <button
                  type="button"
                  style={{ ...knopf, width: '100%', textAlign: 'left' }}
                  onClick={() => {
                    setPersonId(z.personId);
                    setSuche('');
                  }}
                >
                  {z.nachname}, {z.vorname} · Nr. {z.nummer} · {z.ort}
                </button>
              </li>
            ))}
            {treffer.length === 0 && <li>Keine Person gefunden.</li>}
            {gefunden.mehr && <li style={{ fontSize: 13, color: '#57606a' }}>{gefunden.mehr}</li>}
          </ul>
        )}
      </div>
      <label>
        Art{' '}
        <select style={eingabe} value={artWahl} onChange={(e) => setArt(e.target.value)}>
          {arten.map((a) => (
            <option key={a} value={a}>
              {artBezeichnung(a)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Datum des Dokuments{' '}
        <input
          type="date"
          style={eingabe}
          value={datum}
          onChange={(e) => setDatum(e.target.value)}
        />
      </label>
      {meldung && (
        <p
          role={meldung.fehler ? 'alert' : 'status'}
          style={{ margin: 0, color: meldung.fehler ? '#cf222e' : '#1a7f37' }}
        >
          {meldung.text}
        </p>
      )}
      <button
        type="button"
        style={{ ...knopf, justifySelf: 'start' }}
        disabled={arbeitet}
        onClick={() => void speichern()}
      >
        {arbeitet ? 'Speichert …' : 'Speichern'}
      </button>
      <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
        Die Datei wird verschlüsselt auf diesem Gerät gespeichert, nicht im Vereinsbestand.
      </p>
    </section>
  );
}

export function Ablegen() {
  return (
    <Schreibschutz>
      <AblegenInnen />
    </Schreibschutz>
  );
}
