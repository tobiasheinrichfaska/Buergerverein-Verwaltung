import { Schreibschutz } from '../Schreibschutz';
import { useMemo, useState } from 'react';
import {
  AKTIONEN,
  STANDARDREGELN,
  GeburtstageFehler,
  aktionText,
  alsCsv,
  alsText,
  auswahl,
  geburtstageImZeitraum,
  nachMonat,
  regelnLesen,
  regelnSpeichern,
  type Aktion,
  type Regel,
} from '../../logic/ansichten/geburtstage';
import { darf } from '../../logic/modell/bestand';
import { einstellung } from '../../logic/modell/einstellungen';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const GERAET = 'dieses-geraet';
const datum = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
const MONATE = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;

function tagPlus(tag: string, tage: number): string {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/** An editable rule row (all numbers as text while typing). */
interface Zeile {
  ab: string;
  bis: string;
  bezeichnung: string;
  aktion: Aktion;
  alter: string;
  jahrestakt: string;
}
const zuZeile = (r: Regel): Zeile => ({
  ab: String(r.ab),
  bis: r.bis === undefined ? '' : String(r.bis),
  bezeichnung: r.bezeichnung,
  aktion: r.aktion,
  alter: r.alter?.join(', ') ?? '',
  jahrestakt: r.jahrestakt === undefined ? '' : String(r.jahrestakt),
});
const zahl = (s: string) => (s.trim() === '' ? undefined : Number(s.trim()));
function zuRegel(z: Zeile): Regel {
  const alter = z.alter
    .split(/[,;\s]+/)
    .filter(Boolean)
    .map(Number);
  const bis = zahl(z.bis);
  const takt = zahl(z.jahrestakt);
  return {
    ab: Number(z.ab.trim() === '' ? NaN : z.ab),
    ...(bis !== undefined ? { bis } : {}),
    bezeichnung: z.bezeichnung,
    aktion: z.aktion,
    ...(alter.length > 0 ? { alter } : {}),
    ...(takt !== undefined ? { jahrestakt: takt } : {}),
  };
}

function csvLaden(inhalt: string) {
  // UTF-8 with BOM so that Excel reads the umlauts
  const blob = new Blob(['﻿', inhalt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `geburtstage-${heute()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Page „Auswertungen › Geburtstage“: birthdays in a period with the rules per age group. */
export function Geburtstage() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [von, setVon] = useState(heute());
  // until chosen, the end follows the setting „Vorschau der Geburtstagsliste“ (page Einstellungen)
  const [bisGewaehlt, setBis] = useState<string>();
  const [auchKeine, setAuchKeine] = useState(false);
  const [meldung, setMeldung] = useState<Meldung>();
  const [zeilen, setZeilen] = useState<Zeile[]>();

  const b = stand?.abbildung.bestand;
  const bis =
    bisGewaehlt ?? tagPlus(heute(), b ? einstellung(b, 'geburtstageVorschauTage', heute()) : 30);
  const gelesen = useMemo(() => {
    if (!b) return undefined;
    try {
      return { regeln: regelnLesen(b, heute()), fehler: undefined };
    } catch (e) {
      return {
        regeln: STANDARDREGELN,
        fehler: e instanceof Error ? e.message : String(e),
      };
    }
  }, [b]);
  const ergebnis = useMemo(() => {
    if (!b || !gelesen) return undefined;
    try {
      return { erg: geburtstageImZeitraum(b, von, bis, gelesen.regeln), fehler: undefined };
    } catch (e) {
      return { erg: undefined, fehler: e instanceof Error ? e.message : String(e) };
    }
  }, [b, gelesen, von, bis]);

  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand || !b || !gelesen) return <p>Lade …</p>;

  const { gezeigt, ausgabe } = auswahl(ergebnis?.erg?.eintraege ?? [], auchKeine);
  const ohneEinwilligung = gezeigt.filter((e) => e.ohneEinwilligung).length;

  const kopieren = async () => {
    try {
      await navigator.clipboard.writeText(alsText(ausgabe));
      setMeldung(erfolg(`${ausgabe.length} Zeilen in die Zwischenablage kopiert.`));
    } catch {
      setMeldung(fehlerAus('Kopieren nicht möglich – bitte „CSV laden“ benutzen.'));
    }
  };

  const speichern = async () => {
    if (!zeilen) return;
    try {
      if (!darf(benutzerName(), 'auswertung.definieren', 'auswertung:geburtstage'))
        throw new GeburtstageFehler('Nicht erlaubt');
      const regeln = zeilen.map(zuRegel);
      const neu = regelnSpeichern(b, `app-${crypto.randomUUID()}`, regeln, heute(), {
        am: jetzt(),
        von: benutzerName(),
        geraet: GERAET,
      });
      await bestandSchreiben(neu);
      setZeilen(undefined);
      setMeldung(erfolg('Regeln gespeichert (gelten ab heute).'));
    } catch (e) {
      setMeldung(fehlerAus(e));
    }
  };

  const aendere = (i: number, teil: Partial<Zeile>) =>
    setZeilen((z) => z?.map((x, j) => (j === i ? { ...x, ...teil } : x)));

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Geburtstage</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label>
          von{' '}
          <input type="date" value={von} onChange={(e) => setVon(e.target.value)} style={eingabe} />
        </label>
        <label>
          bis{' '}
          <input type="date" value={bis} onChange={(e) => setBis(e.target.value)} style={eingabe} />
        </label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={auchKeine}
            onChange={(e) => setAuchKeine(e.target.checked)}
          />
          auch Geburtstage ohne Aktion
        </label>
      </div>
      {gelesen.fehler && (
        <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          {gelesen.fehler} – es gelten vorläufig die Standardregeln.
        </p>
      )}
      {ergebnis?.fehler && <p role="alert">{ergebnis.fehler}</p>}
      {ergebnis?.erg && ergebnis.erg.ohneGeburtsdatum > 0 && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          {ergebnis.erg.ohneGeburtsdatum} aktive Mitglieder ohne Geburtsdatum – sie fehlen in der
          Liste.
        </p>
      )}
      {ohneEinwilligung > 0 && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          {ohneEinwilligung} {ohneEinwilligung === 1 ? 'Geburtstag' : 'Geburtstage'} nicht fürs
          Vereinsheft: Es fehlt eine gültige Einwilligung „Veröffentlichung des Geburtstags“ (Seite
          „Datenschutz“).
          {!auchKeine && ' Text und CSV enthalten sie nicht.'}
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={knopf} onClick={() => void kopieren()}>
          Als Text kopieren
        </button>
        <button type="button" style={knopf} onClick={() => csvLaden(alsCsv(ausgabe))}>
          CSV laden
        </button>
      </div>
      {meldung && (
        <p role={rolle(meldung)} style={{ margin: 0, color: farbe(meldung) }}>
          {meldung.text}
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a' }}>{gezeigt.length} Geburtstage</p>
      {nachMonat(gezeigt).map((m) => (
        <div key={m.monat}>
          <h3 style={{ margin: '6px 0', fontSize: 16 }}>
            {MONATE[Number(m.monat.slice(5, 7)) - 1]} {m.monat.slice(0, 4)}
          </h3>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th>Datum</th>
                <th>Name</th>
                <th>Alter</th>
                <th>Aktion</th>
              </tr>
            </thead>
            <tbody>
              {m.eintraege.map((e) => (
                <tr key={`${e.personId}|${e.datum}`} style={{ borderTop: '1px solid #d0d7de' }}>
                  <td>{datum(e.datum)}</td>
                  <td>
                    {e.nachname}
                    {e.vorname ? `, ${e.vorname}` : ''}
                  </td>
                  <td>{e.alter}</td>
                  <td title={e.regel}>
                    {e.ohneEinwilligung ? 'keine (Einwilligung fehlt)' : aktionText(e.aktion)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <Schreibschutz>
        <details onToggle={(e) => e.currentTarget.open || setZeilen(undefined)}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Regeln je Altersgruppe</summary>
          <p style={{ color: '#57606a' }}>
            Die erste passende Regel (von oben) gilt. „Alter“: nur diese Alter (Komma getrennt);
            „Takt“: jedes n-te Jahr ab „ab“; beides leer: jedes Alter der Gruppe. Kein Treffer:
            keine Aktion.
          </p>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th>Ab</th>
                <th>Bis</th>
                <th>Bezeichnung</th>
                <th>Aktion</th>
                <th>Alter</th>
                <th>Takt</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(zeilen ?? gelesen.regeln.map(zuZeile)).map((z, i) => (
                <tr key={i} style={{ borderTop: '1px solid #d0d7de' }}>
                  {zeilen ? (
                    <>
                      <td>
                        <input
                          aria-label={`Regel ${i + 1} ab`}
                          size={3}
                          style={eingabe}
                          value={z.ab}
                          onChange={(e) => aendere(i, { ab: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Regel ${i + 1} bis`}
                          size={3}
                          style={eingabe}
                          value={z.bis}
                          onChange={(e) => aendere(i, { bis: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Regel ${i + 1} Bezeichnung`}
                          style={eingabe}
                          value={z.bezeichnung}
                          onChange={(e) => aendere(i, { bezeichnung: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Regel ${i + 1} Aktion`}
                          style={eingabe}
                          value={z.aktion}
                          onChange={(e) => aendere(i, { aktion: e.target.value as Aktion })}
                        >
                          {AKTIONEN.map((a) => (
                            <option key={a} value={a}>
                              {aktionText(a)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={`Regel ${i + 1} Alter`}
                          size={14}
                          style={eingabe}
                          value={z.alter}
                          onChange={(e) => aendere(i, { alter: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Regel ${i + 1} Takt`}
                          size={3}
                          style={eingabe}
                          value={z.jahrestakt}
                          onChange={(e) => aendere(i, { jahrestakt: e.target.value })}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          style={knopf}
                          onClick={() => setZeilen(zeilen.filter((_, j) => j !== i))}
                        >
                          Entfernen
                        </button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>{z.ab}</td>
                      <td>{z.bis || '–'}</td>
                      <td>{z.bezeichnung}</td>
                      <td>{aktionText(z.aktion)}</td>
                      <td>{z.alter || 'alle'}</td>
                      <td>{z.jahrestakt || '–'}</td>
                      <td />
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {zeilen ? (
              <>
                <button
                  type="button"
                  style={knopf}
                  onClick={() =>
                    setZeilen([
                      ...zeilen,
                      {
                        ab: '0',
                        bis: '',
                        bezeichnung: '',
                        aktion: 'keine',
                        alter: '',
                        jahrestakt: '',
                      },
                    ])
                  }
                >
                  Regel hinzufügen
                </button>
                <button
                  type="button"
                  style={knopf}
                  onClick={() => setZeilen(STANDARDREGELN.map(zuZeile))}
                >
                  Standardregeln einsetzen
                </button>
                <button type="button" style={knopf} onClick={speichern}>
                  Speichern
                </button>
                <button type="button" style={knopf} onClick={() => setZeilen(undefined)}>
                  Abbrechen
                </button>
              </>
            ) : (
              <button
                type="button"
                style={knopf}
                onClick={() => setZeilen(gelesen.regeln.map(zuZeile))}
              >
                Bearbeiten
              </button>
            )}
          </div>
        </details>
      </Schreibschutz>
    </section>
  );
}
