import { OhneZahlart } from './OhneZahlart';
import { SeiteKontext, useDarfLesen } from '../rechteKontext';
import { useMemo, useState } from 'react';
import {
  ausschlussGruppen,
  befundeAufbereiten,
  einzugDateiname,
  euroText,
  fehlendeVereinsdaten,
  hatFehler,
  ALT_HINWEIS,
  NACH_DEM_LADEN,
  verlaufAufbereiten,
  vorlaufLesen,
  zeilenAufbereiten,
} from '../../logic/ansichten/einzugAnsicht';
import {
  ausfuehrungVorschlag,
  einzugAusBestand,
  einzugTagOk,
  mitErstellzeit,
  type EinzugErgebnis,
} from '../../logic/lastschrift/einzug';
import {
  STANDARD_VERSION,
  STANDARD_VORLAUF,
  pain008Erzeugen,
  type Pain008Version,
} from 'sepa-lastschrift';
import {
  emailFuerZeile,
  vorabankuendigungenErzeugen,
} from '../../logic/lastschrift/vorabankuendigung';
import { einstellung } from '../../logic/modell/einstellungen';
import { wertAm } from '../../logic/modell/eintraege';
import { darf } from '../../logic/modell/bestand';
import {
  einzugFreigeben,
  einzugVermerken,
  freigebbarePosten,
  vermerkAlt,
} from '../../logic/lastschrift/verlauf';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import { heute, jetzt } from '../../logic/zeit';
import { textLaden } from '../../io/textLaden';
import { useBestand } from '../bestandKontext';
import { schreibMeldung } from '../aenderung';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { Schreibschutz } from '../Schreibschutz';
import { benutzerName } from '../benutzerName';

const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const zelle = { padding: '4px 8px', borderBottom: '1px solid #eaeef2', textAlign: 'left' } as const;
const rechts = { ...zelle, textAlign: 'right' } as const;
const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '');

/**
 * Page „SEPA › Einzug“: what is collected by direct debit, what is left out and why, the pain.008 download.
 * `onOeffnen` (only for users who may read „Mitglieder“) opens a member from „Zahlart nachtragen“.
 */
export function Einzug({
  onOeffnen,
}: { onOeffnen?: ((personId: string) => void) | undefined } = {}) {
  const { stand, beispiel, fehler, bestandSchreiben } = useBestand();
  const zahlartLesen = useDarfLesen('ohne-zahlart');
  const [stichtag, setStichtag] = useState(heute());
  const [vorlaufText, setVorlaufText] = useState(String(STANDARD_VORLAUF));
  const [ausfuehrungText, setAusfuehrungText] = useState('');
  const [version, setVersion] = useState<Pain008Version>(STANDARD_VERSION);
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean }>();
  // the run of the file last loaded: the note must carry its end-to-end ids, not a recomputed run's
  const [geladen, setGeladen] = useState<{ lauf: EinzugErgebnis; ausfuehrung: string }>();
  const b = stand?.abbildung.bestand;

  const vorlauf = vorlaufLesen(vorlaufText);
  // NEU-A: typing the day passes „0002-…“, which the bank calendar cannot take: never computed while rendering
  const stichtagOk = einzugTagOk(stichtag);
  const vorschlag = ausfuehrungVorschlag(stichtag, vorlauf);
  const ausfuehrung = ausfuehrungText !== '' ? ausfuehrungText : vorschlag;
  const eingabeFehler = !stichtagOk
    ? 'Der Stichtag ist kein gültiger Tag.'
    : vorlauf === undefined
      ? 'Der Vorlauf ist eine ganze Zahl von 0 bis 10 Bankarbeitstagen.'
      : !einzugTagOk(ausfuehrung)
        ? 'Das Ausführungsdatum ist kein gültiger Tag.'
        : undefined;

  const lauf = useMemo<{ e?: EinzugErgebnis; fehler?: string }>(() => {
    if (!b || eingabeFehler || vorlauf === undefined) return {};
    try {
      return {
        e: einzugAusBestand(b, stichtag, {
          einreichungAm: stichtag,
          ausfuehrungsdatum: ausfuehrung,
          vorlaufBankarbeitstage: vorlauf,
        }),
      };
    } catch (ex) {
      return { fehler: ex instanceof Error ? ex.message : String(ex) };
    }
  }, [b, stichtag, ausfuehrung, vorlauf, eingabeFehler]);

  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const e = lauf.e;
  const tabelle = e ? zeilenAufbereiten(e.zeilen) : undefined;
  const gruppen = e ? ausschlussGruppen(e.ausgeschlossen) : [];
  const befunde = e ? befundeAufbereiten(e.befunde) : [];
  const fehlt = fehlendeVereinsdaten(b, stichtag);
  const erlaubt = darf(benutzerName(), 'lastschrift-erzeugen');
  const vorab = e
    ? vorabankuendigungenErzeugen(e, {
        heute: heute(),
        vorlaufTage: einstellung(b, 'vorabankuendigungTage', stichtag),
        ausfuehrung,
        vereinsname: String(wertAm(b.objekte.get('verein')?.felder['name'], stichtag) ?? ''),
        emailVon: (z) => emailFuerZeile(b, z, stichtag),
      })
    : undefined;
  const kannLaden = !!e?.einzug && !hatFehler(e.befunde) && erlaubt;
  const kannVermerken = kannLaden && darf(benutzerName(), 'einzug-vermerken');
  const verlauf = verlaufAufbereiten(b, stichtagOk ? stichtag : heute(), heute());
  const darfFreigeben = darf(benutzerName(), 'einzug-freigeben');
  // the same state the release checks: an item paid after the cut-off day gets no button
  const frei = freigebbarePosten(b);
  const zurueck = e?.zurueckgehalten ?? [];

  const laden = () => {
    try {
      if (!erlaubt) throw new Error('Nicht erlaubt');
      if (!e?.einzug) throw new Error('Es ist nichts einziehbar.');
      // own MsgId/PmtInfId per loaded file: a corrected file of the same day is no duplicate for the bank
      const xml = pain008Erzeugen(mitErstellzeit(e.einzug, jetzt()), version);
      textLaden(einzugDateiname(ausfuehrung), xml, 'application/xml');
      setGeladen({ lauf: e, ausfuehrung });
      setMeldung({
        text: `Die Datei ist geladen. ${NACH_DEM_LADEN}`,
        fehler: false,
      });
    } catch (ex) {
      setMeldung({ text: ex instanceof Error ? ex.message : String(ex), fehler: true });
    }
  };
  const kopieren = async (inhalt: string, was: string) => {
    try {
      await navigator.clipboard.writeText(inhalt);
      setMeldung({ text: `${was} in die Zwischenablage kopiert.`, fehler: false });
    } catch {
      setMeldung({ text: 'Kopieren nicht möglich.', fehler: true });
    }
  };
  const vermerken = () => {
    try {
      if (!darf(benutzerName(), 'einzug-vermerken')) throw new Error('Nicht erlaubt');
      // the file at the bank is the one loaded last (same execution day): its ids are noted
      const lauf = geladen?.ausfuehrung === ausfuehrung ? geladen.lauf : e;
      if (!lauf) throw new Error('Es ist nichts einziehbar.');
      const dateiname = einzugDateiname(ausfuehrung);
      const t = zeilenAufbereiten(lauf.zeilen);
      const frage = `Den Einzug mit Ausführungsdatum ${datum(ausfuehrung)} (${t.anzahl} Posten, Summe ${t.summe}) als eingezogen vermerken?\n\nDanach gelten diese Mandate als schon eingezogen (Folgelastschrift), und die Beträge werden nicht erneut eingezogen, bis die Zahlung mit der Referenz der Lastschrift gebucht oder der Posten wieder freigegeben ist. Nur vermerken, wenn die Datei wirklich bei der Bank eingereicht wurde.`;
      if (!window.confirm(frage)) return;
      const angaben = { ausfuehrungsdatum: ausfuehrung, dateiname };
      const m = abgleichMaschine();
      if (m) {
        // with the sync: one transaction whose key is the run (day and mandates): a second device that
        // notes the same run gets a proposal instead of a second note
        void aktionAusfuehren(m, 'einzug-vermerken', { lauf, angaben }).then(
          () => setMeldung({ text: 'Der Einzug ist als eingezogen vermerkt.', fehler: false }),
          (ex: unknown) =>
            setMeldung({ text: ex instanceof Error ? ex.message : String(ex), fehler: true }),
        );
        return;
      }
      const r = einzugVermerken(b, () => crypto.randomUUID(), lauf, angaben, {
        am: jetzt(),
        von: benutzerName(),
        geraet: 'dieses-geraet',
      });
      // success only once the note is stored on this device
      void schreibMeldung(
        bestandSchreiben(r.bestand),
        'Der Einzug ist als eingezogen vermerkt.',
        'Der Vermerk ist nicht gespeichert und fehlt nach dem Neuladen',
      ).then((m2) => setMeldung({ text: m2.text, fehler: !m2.ok }));
    } catch (ex) {
      setMeldung({ text: ex instanceof Error ? ex.message : String(ex), fehler: true });
    }
  };
  /** Releases noted amounts after a question; `was` names them in the question. */
  const freigeben = (einzugId: string, mitgliedschaftIds: string[], was: string) => {
    try {
      if (!darf(benutzerName(), 'einzug-freigeben')) throw new Error('Nicht erlaubt');
      const frage = `${was} wieder freigeben?\n\nNur freigeben, wenn dieses Geld nicht mehr von der Bank kommt (Datei nie eingereicht, von der Bank abgelehnt, Rücklastschrift). Sonst wird doppelt eingezogen. Der nächste Einzug enthält den Betrag wieder, soweit er auf dem Beitragskonto offen ist. Gebucht wird dabei nichts.`;
      if (!window.confirm(frage)) return;
      const erfolg = 'Wieder freigegeben.';
      const m = abgleichMaschine();
      if (m) {
        void aktionAusfuehren(m, 'einzug-freigeben', { einzugId, mitgliedschaftIds }).then(
          () => setMeldung({ text: erfolg, fehler: false }),
          (ex: unknown) =>
            setMeldung({ text: ex instanceof Error ? ex.message : String(ex), fehler: true }),
        );
        return;
      }
      const r = einzugFreigeben(b, () => crypto.randomUUID(), einzugId, mitgliedschaftIds, {
        am: jetzt(),
        von: benutzerName(),
        geraet: 'dieses-geraet',
      });
      void schreibMeldung(
        bestandSchreiben(r.bestand),
        erfolg,
        'Die Freigabe ist nicht gespeichert und fehlt nach dem Neuladen',
      ).then((m2) => setMeldung({ text: m2.text, fehler: !m2.ok }));
    } catch (ex) {
      setMeldung({ text: ex instanceof Error ? ex.message : String(ex), fehler: true });
    }
  };
  const freigabeKnopf = (
    einzugId: string,
    mitgliedschaftIds: string[],
    was: string,
    beschriftung: string,
  ) => (
    <Schreibschutz>
      <button
        type="button"
        style={{ ...knopf, padding: '2px 8px' }}
        disabled={!darfFreigeben}
        onClick={() => freigeben(einzugId, mitgliedschaftIds, was)}
      >
        {beschriftung}
      </button>
    </Schreibschutz>
  );
  const aendern = (setze: () => void) => {
    setze();
    setMeldung(undefined);
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Einzug (SEPA-Lastschrift)</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – die Vereinsdaten sind erfunden, die Datei ist nur zum Ausprobieren.
        </p>
      )}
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
      {fehlt.length > 0 && (
        <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          In den Vereinsdaten fehlt: {fehlt.join(', ')}. Bitte unter „Vereinsdaten“ eintragen, sonst
          kann keine Datei erzeugt werden.
        </p>
      )}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 2 }}>
          Stichtag / Einreichungstag
          <input
            type="date"
            style={eingabe}
            value={stichtag}
            onChange={(ev) => aendern(() => setStichtag(ev.target.value))}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          Vorlauf (Bankarbeitstage)
          <input
            style={{ ...eingabe, width: 80 }}
            inputMode="numeric"
            value={vorlaufText}
            onChange={(ev) => aendern(() => setVorlaufText(ev.target.value))}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          Ausführungsdatum
          <input
            type="date"
            style={eingabe}
            value={ausfuehrung}
            onChange={(ev) => aendern(() => setAusfuehrungText(ev.target.value))}
          />
        </label>
        <button
          type="button"
          style={knopf}
          disabled={ausfuehrungText === ''}
          onClick={() => aendern(() => setAusfuehrungText(''))}
        >
          Vorschlag übernehmen{vorschlag ? ` (${datum(vorschlag)})` : ''}
        </button>
        <label style={{ display: 'grid', gap: 2 }}>
          Dateiversion
          <select
            style={eingabe}
            value={version}
            onChange={(ev) => aendern(() => setVersion(ev.target.value as Pain008Version))}
          >
            <option value="pain.008.001.08">pain.008.001.08 (Standard)</option>
            <option value="pain.008.001.02">pain.008.001.02</option>
          </select>
        </label>
      </div>
      <p style={{ margin: 0, fontSize: 12, color: '#57606a' }}>
        Das Ausführungsdatum ist der früheste Bankarbeitstag nach dem Einreichungstag. Manche Banken
        verlangen mehr Vorlauf: dann den Vorlauf erhöhen.
      </p>
      {(eingabeFehler ?? lauf.fehler) && (
        <p role="alert" style={{ margin: 0, color: '#82071e' }}>
          {eingabeFehler ?? lauf.fehler}
        </p>
      )}

      {tabelle && (
        <>
          <h3 style={{ margin: 0, fontSize: 16 }}>
            Einziehbar: {tabelle.anzahl} · Summe {tabelle.summe}
          </h3>
          {tabelle.anzahl === 0 ? (
            <p style={{ margin: 0 }}>Es ist nichts einziehbar.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                <caption style={{ textAlign: 'left', fontSize: 12, color: '#57606a' }}>
                  Einziehbare Mitgliedschaften
                </caption>
                <thead>
                  <tr>
                    <th style={zelle}>Nummer</th>
                    <th style={zelle}>Name</th>
                    <th style={rechts}>Betrag</th>
                    <th style={zelle}>Sequenz</th>
                    <th style={zelle}>Mandatsreferenz</th>
                    <th style={zelle}>IBAN</th>
                  </tr>
                </thead>
                <tbody>
                  {tabelle.zeilen.map((z) => (
                    <tr key={`${z.mitgliedsnummer}|${z.mandatsreferenz}`}>
                      <td style={zelle}>{z.mitgliedsnummer}</td>
                      <td style={zelle}>{z.name}</td>
                      <td style={rechts}>{z.betrag}</td>
                      <td style={zelle}>{z.sequenztyp}</td>
                      <td style={zelle}>{z.mandatsreferenz}</td>
                      <td style={zelle}>{z.iban}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th style={zelle} colSpan={2}>
                      Summe ({tabelle.anzahl})
                    </th>
                    <th style={rechts}>{tabelle.summe}</th>
                    <td style={zelle} colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <h3 style={{ margin: 0, fontSize: 16 }}>Befunde der Prüfung</h3>
          {befunde.length === 0 ? (
            <p style={{ margin: 0 }}>Keine Befunde.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
              {befunde.map((f, i) => (
                <li key={`${f.code}|${f.ort}|${i}`}>
                  <strong>{f.ebene === 'fehler' ? 'Fehler' : 'Hinweis'}:</strong> {f.text}
                  <div style={{ fontSize: 12, color: '#57606a' }}>{f.erklaerung}</div>
                </li>
              ))}
            </ul>
          )}

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" style={knopf} disabled={!kannLaden} onClick={laden}>
              XML-Datei laden ({einzugDateiname(ausfuehrung)})
            </button>
            {!kannLaden && (
              <span style={{ fontSize: 12, color: '#57606a' }}>
                {!erlaubt
                  ? 'Dazu fehlt die Berechtigung.'
                  : !e?.einzug
                    ? 'Nichts einziehbar.'
                    : 'Solange Fehler offen sind, gibt es keine Datei.'}
              </span>
            )}
          </div>
          <p style={{ margin: 0, fontSize: 12, color: '#57606a' }}>
            {NACH_DEM_LADEN} Das Laden ändert den Bestand nicht.
          </p>

          {vorab && vorab.eintraege.length > 0 && (
            <>
              <h3 style={{ margin: 0, fontSize: 16 }}>Vorabankündigung</h3>
              <p style={{ margin: 0 }}>
                Spätester Versandtag: <strong>{datum(vorab.frist ?? '')}</strong> (
                {einstellung(b, 'vorabankuendigungTage', stichtag)} Tage vor dem Ausführungsdatum).
                E-Mail: {vorab.anzahlEmail} · Brief: {vorab.anzahlBrief}
              </p>
              {vorab.warnungen.map((w) => (
                <p
                  key={w}
                  role="alert"
                  style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}
                >
                  {w}
                </p>
              ))}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  style={knopf}
                  onClick={() =>
                    void kopieren(
                      vorab.eintraege
                        .map((x) => `${x.name} <${x.email ?? 'Brief'}>\n\n${x.text}`)
                        .join('\n\n----------\n\n'),
                      `${vorab.eintraege.length} Texte`,
                    )
                  }
                >
                  Texte kopieren
                </button>
                <button
                  type="button"
                  style={knopf}
                  disabled={vorab.anzahlEmail === 0}
                  onClick={() =>
                    void kopieren(
                      vorab.eintraege.flatMap((x) => (x.email ? [x.email] : [])).join('; '),
                      `${vorab.anzahlEmail} E-Mail-Adressen`,
                    )
                  }
                >
                  E-Mail-Adressen kopieren
                </button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                  <caption style={{ textAlign: 'left', fontSize: 12, color: '#57606a' }}>
                    Ankündigung je Mitglied
                  </caption>
                  <thead>
                    <tr>
                      <th style={zelle}>Nummer</th>
                      <th style={zelle}>Name</th>
                      <th style={zelle}>Weg</th>
                      <th style={zelle}>E-Mail-Adresse</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vorab.eintraege.map((x) => (
                      <tr key={`${x.mitgliedsnummer}|${x.name}`}>
                        <td style={zelle}>{x.mitgliedsnummer}</td>
                        <td style={zelle}>{x.name}</td>
                        <td style={zelle}>{x.kanal === 'email' ? 'E-Mail' : 'Brief'}</td>
                        <td style={zelle}>{x.email ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: '#57606a' }}>
                Die Frist von 14 Tagen ist nach Vereinbarung kürzbar (Beitragsordnung, Satzung oder
                Mandatstext); die Tage stehen unter „Einstellungen“. Bei gleichbleibendem Beitrag
                genügt eine einmalige Ankündigung des Rhythmus. Die App versendet nichts: Texte
                kopieren und aus dem eigenen Postfach senden. Ob die Sparkasse die Ankündigung auf
                dem Kontoauszug unterstützt, ist nicht belegt – der Verein klärt das.
              </p>
            </>
          )}

          {zurueck.length > 0 && (
            <>
              <h3 style={{ margin: 0, fontSize: 16 }}>
                Wegen vermerkter Einzüge zurückgehalten ({zurueck.length})
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: '#57606a' }}>
                Als eingezogen vermerkt, Zahlung noch nicht gebucht. Bei der Bank prüfen, ob der
                Einzug gelaufen ist; ist er nicht gelaufen (Datei nie eingereicht, abgelehnt,
                Rücklastschrift), mit „Wieder freigeben“ freigeben.
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
                {zurueck.map((z) => (
                  <li key={z.mitgliedschaftId}>
                    Nr. {z.mitgliedsnummer}: {euroText(z.zurueckCent)} zurückgehalten,{' '}
                    {z.einzugCent > 0
                      ? `eingezogen wird nur der Rest von ${euroText(z.einzugCent)}`
                      : 'jetzt nichts einzuziehen'}
                    {z.storniert ? ' (eine Zahlung wurde storniert)' : ''}
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {z.vermerke.map((v) => (
                        <li key={v.einzugId}>
                          Einzug vom {datum(v.ausfuehrungsdatum)}: {euroText(v.offenCent)}
                          {vermerkAlt(v.ausfuehrungsdatum, heute()) ? ` – ${ALT_HINWEIS}` : ''}{' '}
                          {frei.has(`${v.einzugId}|${z.mitgliedschaftId}`)
                            ? freigabeKnopf(
                                v.einzugId,
                                [z.mitgliedschaftId],
                                `Nr. ${z.mitgliedsnummer}: ${euroText(v.offenCent)} aus dem Einzug vom ${datum(v.ausfuehrungsdatum)}`,
                                'Wieder freigeben',
                              )
                            : '(nach dem Stichtag bezahlt oder freigegeben)'}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 style={{ margin: 0, fontSize: 16 }}>Nicht eingezogen</h3>
          {gruppen.length === 0 ? (
            <p style={{ margin: 0 }}>Nichts ausgeschlossen.</p>
          ) : (
            gruppen.map((g) => (
              <details key={g.grund} open={g.stufe !== 'hinweis'}>
                <summary style={{ cursor: 'pointer' }}>
                  {g.stufe === 'fehler' ? 'Fehler: ' : g.stufe === 'warnung' ? 'Warnung: ' : ''}
                  {g.titel} ({g.eintraege.length})
                </summary>
                <p style={{ margin: '4px 0', fontSize: 12, color: '#57606a' }}>{g.erklaerung}</p>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {g.eintraege.map((a, i) => (
                    <li key={`${a.mandatId ?? a.mitgliedschaftId ?? ''}|${i}`}>
                      {a.mitgliedsnummer !== '' ? `Nr. ${a.mitgliedsnummer}: ` : ''}
                      {a.text}
                    </li>
                  ))}
                </ul>
              </details>
            ))
          )}
        </>
      )}

      {zahlartLesen && (
        <details>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            Zahlart nachtragen (Mitgliedschaften ohne Zahlart)
          </summary>
          <SeiteKontext.Provider value="ohne-zahlart">
            <OhneZahlart onOeffnen={onOeffnen} />
          </SeiteKontext.Provider>
        </details>
      )}

      <h3 style={{ margin: 0, fontSize: 16 }}>Einzugsverlauf</h3>
      {verlauf.length === 0 ? (
        <p style={{ margin: 0 }}>Noch kein Einzug als eingezogen vermerkt.</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {verlauf.map((v) => {
            const offen = v.posten.filter((p) => p.freigebbar);
            return (
              <li key={v.id}>
                <details>
                  <summary style={{ cursor: 'pointer' }}>{v.titel}</summary>
                  {offen.length > 0 &&
                    freigabeKnopf(
                      v.id,
                      offen.map((p) => p.mitgliedschaftId),
                      `Alle ${offen.length} offenen Posten (${euroText(v.offenCent)}) aus dem Einzug vom ${datum(v.ausfuehrungsdatum)}`,
                      'Alle offenen Posten wieder freigeben',
                    )}
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {v.posten.map((p) => (
                      <li key={p.mitgliedschaftId}>
                        Nr. {p.mitgliedsnummer}: {p.betrag}, {p.status}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      <Schreibschutz>
        <div>
          <button type="button" style={knopf} disabled={!kannVermerken} onClick={vermerken}>
            Als eingezogen vermerken
          </button>
        </div>
      </Schreibschutz>
      <p style={{ margin: 0, fontSize: 12, color: '#57606a' }}>
        Erst vermerken, wenn die Datei bei der Bank eingereicht ist. Die Mandate gelten dann als
        schon eingezogen: der nächste Einzug nutzt die Folgelastschrift (RCUR). Die vermerkten
        Beträge werden nicht erneut eingezogen, bis die Zahlung gebucht oder der Posten wieder
        freigegeben ist.
      </p>
    </section>
  );
}
