import { wertAm } from '../../logic/modell/eintraege';
import { aendern, darf } from '../../logic/modell/bestand';
import { vereinObjekt } from '../../logic/modell/verein';
import { vereinSicherstellen, vereinsfelderZeigen } from '../../logic/ansichten/vereinsdaten';
import { vereinFeldHinweis } from '../../logic/pruefung/verein';
import type { Feld } from '../../logic/modell/typen';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { FeldEditor } from '../FeldEditor';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';

const GERAET = 'dieses-geraet';

/** Page „Verein › Vereinsdaten“: the club's own data (object `verein`), every field with validity. */
export function Vereinsdaten() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  const objekt = vereinObjekt(b);

  const speichern = (feld: string, nachher: Feld, grund: string) => {
    const id = vereinSicherstellen(b).id;
    if (!darf(benutzerName(), 'feld-aendern', id)) throw new Error('Nicht erlaubt');
    return bestandSchreiben((alt) => {
      const { bestand, id: objektId } = vereinSicherstellen(alt);
      return aendern(bestand, `app-${crypto.randomUUID()}`, objektId, feld, nachher, {
        am: jetzt(),
        von: benutzerName(),
        geraet: GERAET,
        ...(grund ? { grund } : {}),
      });
    });
  };

  // the club's bank fields, for the check of BIC against IBAN
  const text = (feld: string): string => {
    const w = wertAm(objekt?.felder[feld], heute());
    return w === null ? '' : String(w);
  };
  const bank = { iban: text('iban'), bic: text('bic') };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Vereinsdaten</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a' }}>
        Diese Angaben nutzen die Rechnung (Verkäufer) und später der SEPA-Einzug. Jedes Feld hat
        einen Verlauf mit Gültigkeit. Die ersten neun Felder kommen aus dem SPG-Import, die letzten
        drei (USt-IdNr., Steuernummer, Registernummer) werden von Hand eingetragen. Hinweise zu
        einem Wert sperren das Speichern nicht.
      </p>
      {!objekt && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Es sind noch keine Vereinsdaten im Bestand. Mit dem ersten gespeicherten Wert werden sie
          angelegt.
        </p>
      )}
      <Schreibschutz>
        <div style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
          {vereinsfelderZeigen(objekt).map((f) => (
            <FeldEditor
              key={f.feld}
              feld={f.feld}
              bezeichnung={f.bezeichnung}
              eintraege={objekt?.felder[f.feld] ?? []}
              hinweis={(w) => vereinFeldHinweis(f.feld, w, bank)}
              onSpeichern={(nachher, grund) => speichern(f.feld, nachher, grund)}
            />
          ))}
        </div>
      </Schreibschutz>
      <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
        Ein Wert ohne Hinweis ist nur in der Form plausibel; ob eine Nummer wirklich besteht, prüft
        die App nicht.
      </p>
    </section>
  );
}
