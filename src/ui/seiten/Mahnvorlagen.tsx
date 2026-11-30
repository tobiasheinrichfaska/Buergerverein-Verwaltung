import { useState } from 'react';
import {
  MahnFehler,
  mahnkonfiguration,
  mahnkonfigurationSetzen,
  PLATZHALTER,
  vorlageFuer,
  type Mahnstufe,
} from '../../logic/mahnwesen/konfiguration';
import { betragEingabeLesen } from '../../logic/modell/betrag';
import { istTag } from '../../logic/modell/eintraege';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';

const GERAET = 'dieses-geraet';
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const fehlerStil = {
  margin: 0,
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid #ff8182',
  background: '#ffebe9',
  color: '#82071e',
} as const;
const erfolgStil = { margin: 0, padding: '6px 10px' } as const;

interface Meldung {
  text: string;
  fehler: boolean;
}

const eurosText = (cent: number) => (cent / 100).toFixed(2).replace('.', ',');

interface Entwurf {
  stufen: { bezeichnung: string; nachTagen: string; fristTage: string; gebuehr: string }[];
  mindest: string;
  vorlagen: { betreff: string; text: string }[];
}

function MahnvorlagenInnen() {
  const { stand, bestandSchreiben, fehler } = useBestand();
  const b = stand?.abbildung.bestand;
  const [ab, setAb] = useState(heute());
  const [meldung, setMeldung] = useState<Meldung>();
  const [entwurf, setEntwurf] = useState<Entwurf>();
  if (fehler)
    return (
      <p role="alert" style={fehlerStil}>
        Bestand nicht lesbar: {fehler}
      </p>
    );
  if (!b) return <p>Lade …</p>;

  const aktuell = mahnkonfiguration(b, heute());
  const e: Entwurf = entwurf ?? {
    stufen: aktuell.stufen.map((s) => ({
      bezeichnung: s.bezeichnung,
      nachTagen: String(s.nachTagen),
      fristTage: String(s.fristTage),
      gebuehr: eurosText(s.gebuehrCent),
    })),
    mindest: eurosText(aktuell.mindestbetragCent),
    vorlagen: aktuell.stufen.map((s) => ({ ...vorlageFuer(aktuell, s.stufe) })),
  };
  // an input clears the message: an error stays visible until the next change
  const aendern = (f: (x: Entwurf) => Entwurf) => {
    setMeldung(undefined);
    setEntwurf(f(structuredClone(e)));
  };
  const abAendern = (wert: string) => {
    setMeldung(undefined);
    setAb(wert);
  };
  const fehlerMelden = (text: string) => setMeldung({ text, fehler: true });

  const speichern = async () => {
    try {
      if (!istTag(ab)) throw new MahnFehler('Bitte einen echten Tag für „gültig ab“ wählen.');
      const stufen: Mahnstufe[] = e.stufen.map((s, i) => {
        const gebuehr = betragEingabeLesen(s.gebuehr, 'nichtNegativ');
        if ('fehler' in gebuehr) throw new MahnFehler(`Stufe ${i + 1}, Gebühr: ${gebuehr.fehler}`);
        return {
          stufe: i + 1,
          bezeichnung: s.bezeichnung.trim(),
          nachTagen: Number(s.nachTagen.trim() === '' ? NaN : s.nachTagen),
          fristTage: Number(s.fristTage.trim() === '' ? NaN : s.fristTage),
          gebuehrCent: gebuehr.cent,
        };
      });
      const mindest = betragEingabeLesen(e.mindest, 'nichtNegativ');
      if ('fehler' in mindest) throw new MahnFehler(`Mindestbetrag: ${mindest.fehler}`);
      const vorlagen = Object.fromEntries(e.vorlagen.map((v, i) => [i + 1, v]));
      const neu = mahnkonfigurationSetzen(
        b,
        () => crypto.randomUUID(),
        { stufen, mindestbetragCent: mindest.cent, vorlagen },
        ab,
        { am: jetzt(), von: benutzerName(), geraet: GERAET },
      );
      await bestandSchreiben(neu);
      setEntwurf(undefined);
      setMeldung({ text: `Gespeichert, gültig ab ${ab}.`, fehler: false });
    } catch (x) {
      fehlerMelden(x instanceof Error ? x.message : String(x));
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Mahnvorlagen</h2>
      <SpeicherHinweis />
      {meldung &&
        (meldung.fehler ? (
          <p role="alert" style={fehlerStil}>
            {meldung.text}
          </p>
        ) : (
          <p role="status" style={erfolgStil}>
            {meldung.text}
          </p>
        ))}
      <Schreibschutz>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          Mindestbetrag (€), darüber wird gemahnt
          <input
            style={{ ...eingabe, width: 90 }}
            value={e.mindest}
            onChange={(x) => aendern((d) => ({ ...d, mindest: x.target.value }))}
          />
        </label>
        {e.stufen.map((s, i) => (
          <fieldset key={i} style={{ border: '1px solid #d0d7de', borderRadius: 6, padding: 8 }}>
            <legend>Stufe {i + 1}</legend>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label>
                Bezeichnung{' '}
                <input
                  style={eingabe}
                  value={s.bezeichnung}
                  onChange={(x) =>
                    aendern((d) => {
                      const z = d.stufen[i];
                      if (z) z.bezeichnung = x.target.value;
                      return d;
                    })
                  }
                />
              </label>
              <label>
                nach Tagen{' '}
                <input
                  style={{ ...eingabe, width: 70 }}
                  inputMode="numeric"
                  value={s.nachTagen}
                  onChange={(x) =>
                    aendern((d) => {
                      const z = d.stufen[i];
                      if (z) z.nachTagen = x.target.value;
                      return d;
                    })
                  }
                />
              </label>
              <label>
                Frist (Tage){' '}
                <input
                  style={{ ...eingabe, width: 70 }}
                  inputMode="numeric"
                  value={s.fristTage}
                  onChange={(x) =>
                    aendern((d) => {
                      const z = d.stufen[i];
                      if (z) z.fristTage = x.target.value;
                      return d;
                    })
                  }
                />
              </label>
              <label>
                Mahngebühr (€){' '}
                <input
                  style={{ ...eingabe, width: 80 }}
                  value={s.gebuehr}
                  onChange={(x) =>
                    aendern((d) => {
                      const z = d.stufen[i];
                      if (z) z.gebuehr = x.target.value;
                      return d;
                    })
                  }
                />
              </label>
            </div>
            <label style={{ display: 'grid', gap: 4, marginTop: 8 }}>
              Betreff
              <input
                style={eingabe}
                value={e.vorlagen[i]?.betreff ?? ''}
                onChange={(x) =>
                  aendern((d) => {
                    const z = d.vorlagen[i];
                    if (z) z.betreff = x.target.value;
                    return d;
                  })
                }
              />
            </label>
            <label style={{ display: 'grid', gap: 4, marginTop: 8 }}>
              Text
              <textarea
                rows={12}
                style={eingabe}
                value={e.vorlagen[i]?.text ?? ''}
                onChange={(x) =>
                  aendern((d) => {
                    const z = d.vorlagen[i];
                    if (z) z.text = x.target.value;
                    return d;
                  })
                }
              />
            </label>
          </fieldset>
        ))}
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          Gültig ab
          <input
            type="date"
            style={eingabe}
            value={ab}
            onChange={(x) => abAendern(x.target.value)}
          />
        </label>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={knopf} onClick={speichern}>
            Speichern
          </button>
          <button
            type="button"
            style={knopf}
            onClick={() => {
              setMeldung(undefined);
              setEntwurf(undefined);
            }}
          >
            Änderungen verwerfen
          </button>
        </div>
      </Schreibschutz>
      <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
        Mahngebühren werden nur im Schreiben genannt, nicht gebucht. Im Text sind diese Platzhalter
        erlaubt; unbekannte werden beim Speichern abgelehnt:
      </p>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
        {PLATZHALTER.map((p) => (
          <li key={p.name}>
            <code>{`{{${p.name}}}`}</code> – {p.hinweis}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Mahnvorlagen() {
  return <MahnvorlagenInnen />;
}
