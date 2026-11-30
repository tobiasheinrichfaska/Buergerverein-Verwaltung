import { useMemo, useState } from 'react';
import {
  MANDAT_STATUS,
  mandateFiltern,
  mandateListe,
  mandateWarnungen,
  mandateZaehler,
  type MandatStatus,
  type MandatZeile,
} from '../../logic/ansichten/mandate';
import { csvZeilen, csvZelle } from '../../logic/ansichten/csv';
import { darf } from '../../logic/modell/bestand';
import { mandatBeenden, ruecklastschriftMarkeAufheben } from '../../logic/modell/mandat';
import { heute, jetzt } from '../../logic/zeit';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import { useBestand } from '../bestandKontext';
import { benutzerName } from '../benutzerName';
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
const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '–');

function csvLaden(zeilen: readonly MandatZeile[]) {
  const kopf = [
    'Mitgliedsnummer',
    'Zahler',
    'Mandatsreferenz',
    'Mandatsdatum',
    'IBAN',
    'Sequenz',
    'Letzte Nutzung',
    'Status',
  ];
  const inhalt = csvZeilen([
    kopf.map(csvZelle),
    ...zeilen.map((z) =>
      [
        z.mitgliedsnummer,
        z.zahlerName,
        z.referenz,
        datum(z.datum),
        z.iban,
        z.sequenz === 'folge' ? 'Folge' : 'Erst',
        datum(z.letzteNutzung),
        MANDAT_STATUS[z.status],
      ].map(csvZelle),
    ),
  ]);
  // UTF-8 with BOM so that Excel reads the umlauts
  const blob = new Blob(['﻿', inhalt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mandate-${heute()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Page „SEPA › Mandate“: every mandate with its state, search and filter, CSV, and the warnings about the
 * payment method; „Mandat beenden“ (decision 8) and lifting the mark of a returned debit (decision 9) are
 * the only changes. `onOeffnen(personId)` opens a member; the host decides how.
 */
export function Mandate({ onOeffnen }: { onOeffnen?: ((personId: string) => void) | undefined }) {
  const { stand, beispiel, fehler, bestandSchreiben } = useBestand();
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean }>();
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [suche, setSuche] = useState('');
  const [filter, setFilter] = useState<MandatStatus | ''>('');
  const [maskiert, setMaskiert] = useState(false);
  const b = stand?.abbildung.bestand;
  const tag = heute();
  const liste = useMemo(
    () => (b ? mandateListe(b, tag, { ibanMaskiert: maskiert }) : []),
    [b, tag, maskiert],
  );
  const warnungen = useMemo(
    () => (b ? mandateWarnungen(b, tag) : { ohneMandat: [], mandatNichtGenutzt: [] }),
    [b, tag],
  );
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const bestand = b;
  /** One change: with the sync a transaction, else written on this device; success only after saving. */
  const aendern = async (
    frage: string,
    recht: 'mandat-beenden' | 'mandat-markierung-aufheben',
    mandatId: string,
    erfolg: string,
  ) => {
    if (beschaeftigt) return;
    if (!darf(benutzerName(), recht)) return setMeldung({ text: 'Nicht erlaubt', fehler: true });
    if (!window.confirm(frage)) return;
    setBeschaeftigt(true);
    try {
      const m = abgleichMaschine();
      const wer = { am: jetzt(), von: benutzerName(), geraet: 'dieses-geraet' };
      if (recht === 'mandat-beenden') {
        if (m) await aktionAusfuehren(m, 'mandat-beenden', { mandatId, ab: tag });
        else
          await bestandSchreiben(
            mandatBeenden(bestand, () => crypto.randomUUID(), mandatId, tag, wer).bestand,
          );
      } else if (m) await aktionAusfuehren(m, 'mandat-markierung-aufheben', { mandatId });
      else
        await bestandSchreiben(
          ruecklastschriftMarkeAufheben(bestand, () => crypto.randomUUID(), mandatId, wer).bestand,
        );
      setMeldung({ text: erfolg, fehler: false });
    } catch (e) {
      setMeldung({ text: e instanceof Error ? e.message : String(e), fehler: true });
    } finally {
      setBeschaeftigt(false);
    }
  };

  const zaehler = mandateZaehler(liste);
  const gezeigt = mandateFiltern(liste, suche, filter === '' ? undefined : filter);
  const arten = Object.keys(MANDAT_STATUS) as MandatStatus[];

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Mandate</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}
      <div style={{ fontSize: 13, color: '#57606a' }}>
        <strong>Aktiv:</strong> wird beim Einzug verwendet. <strong>Rücklastschrift:</strong> eine
        Lastschrift kam zurück; es wird nicht erneut eingezogen, der Betrag kommt in den Mahnlauf.
        Nach Klärung mit dem Mitglied „Markierung aufheben“. <strong>Beendet:</strong> wird nicht
        mehr eingezogen. <strong>Ruht:</strong> Mandat einer angehörigen Person ohne eigene
        Mitgliedschaft, es wird nie eingezogen. <strong>Verfallen:</strong> seit 36 Monaten nicht
        genutzt, ein neues Mandat muss eingeholt werden. <strong>Ohne IBAN:</strong> die
        Bankverbindung hat keine IBAN. <strong>Ohne Mitgliedschaft:</strong> das Mandat gehört zu
        keiner Mitgliedschaft.
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {arten.map((a) => (
          <span
            key={a}
            style={{ border: '1px solid #d0d7de', borderRadius: 6, padding: '2px 8px' }}
          >
            {MANDAT_STATUS[a].split(' (')[0]}: {zaehler[a]}
          </span>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label>
          Suche:{' '}
          <input
            type="search"
            value={suche}
            onChange={(e) => setSuche(e.target.value)}
            placeholder="Nummer, Name, Referenz, IBAN"
            style={{ font: 'inherit' }}
          />
        </label>
        <label>
          Status:{' '}
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as MandatStatus | '')}
            style={{ font: 'inherit' }}
          >
            <option value="">Alle ({liste.length})</option>
            {arten.map((a) => (
              <option key={a} value={a}>
                {MANDAT_STATUS[a].split(' (')[0]} ({zaehler[a]})
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={maskiert}
            onChange={(e) => setMaskiert(e.target.checked)}
          />{' '}
          IBAN maskieren
        </label>
        <button type="button" style={knopf} onClick={() => csvLaden(gezeigt)}>
          CSV herunterladen
        </button>
      </div>

      {meldung && (
        <p
          role={meldung.fehler ? 'alert' : 'status'}
          style={{
            margin: 0,
            padding: 8,
            borderRadius: 6,
            background: meldung.fehler ? '#ffebe9' : '#ddf4ff',
          }}
        >
          {meldung.text}
        </p>
      )}
      {gezeigt.length === 0 && <p style={{ margin: 0, color: '#57606a' }}>Keine Mandate.</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {gezeigt.map((z) => (
          <li
            key={z.mandatId}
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
            <span style={{ flex: '1 1 300px', minWidth: 0 }}>
              <strong>{z.mitgliedsnummer || '–'}</strong> · {z.zahlerName || '(ohne Name)'} ·{' '}
              {z.referenz || '(ohne Referenz)'} vom {datum(z.datum)}
              <br />
              <span style={{ fontSize: 13, color: '#57606a' }}>
                IBAN {z.iban || '–'} · {z.sequenz === 'folge' ? 'Folge' : 'Erst'} · zuletzt genutzt{' '}
                {datum(z.letzteNutzung)} · {MANDAT_STATUS[z.status]}
                {z.ruecklastschriftAm && ` · Rücklastschrift am ${datum(z.ruecklastschriftAm)}`}
                {z.beendetAm && ` · beendet ab ${datum(z.beendetAm)}`}
              </span>
            </span>
            <Schreibschutz>
              {z.ruecklastschriftAm && z.status !== 'beendet' && (
                <button
                  type="button"
                  style={knopf}
                  disabled={beschaeftigt}
                  aria-label={`Rücklastschrift-Markierung des Mandats ${z.referenz} aufheben`}
                  onClick={() =>
                    void aendern(
                      `Die Markierung der Rücklastschrift vom ${datum(z.ruecklastschriftAm ?? '')} aufheben?

Nur nach Klärung mit dem Mitglied: Danach wird über dieses Mandat wieder eingezogen.`,
                      'mandat-markierung-aufheben',
                      z.mandatId,
                      'Markierung aufgehoben: das Mandat wird wieder eingezogen.',
                    )
                  }
                >
                  Markierung aufheben
                </button>
              )}
              {z.beendetAm === undefined &&
                z.status !== 'ruht' &&
                z.status !== 'ohneMitgliedschaft' && (
                  <button
                    type="button"
                    style={knopf}
                    disabled={beschaeftigt}
                    aria-label={`Mandat ${z.referenz} beenden`}
                    onClick={() =>
                      void aendern(
                        `Das Mandat ${z.referenz} ab heute (${datum(tag)}) beenden?

Es wird danach nicht mehr eingezogen; ohne ein anderes gültiges Mandat erscheinen offene Beträge im Mahnlauf. Das lässt sich nicht zurücknehmen: für einen neuen Einzug ist ein neues Mandat nötig.`,
                        'mandat-beenden',
                        z.mandatId,
                        `Mandat ${z.referenz} beendet.`,
                      )
                    }
                  >
                    Mandat beenden
                  </button>
                )}
            </Schreibschutz>
            {z.personId !== undefined && onOeffnen && (
              <button type="button" style={knopf} onClick={() => onOeffnen(z.personId ?? '')}>
                Mitglied öffnen
              </button>
            )}
          </li>
        ))}
      </ul>

      <Warnliste
        titel="Mitglieder mit Zahlart „s“ ohne Mandat"
        leer="Keine."
        liste={warnungen.ohneMandat}
        onOeffnen={onOeffnen}
      />
      <Warnliste
        titel="Mandate bei Zahlart ungleich „s“ (werden nicht eingezogen)"
        leer="Keine."
        liste={warnungen.mandatNichtGenutzt}
        onOeffnen={onOeffnen}
      />
    </section>
  );
}

function Warnliste({
  titel,
  leer,
  liste,
  onOeffnen,
}: {
  titel: string;
  leer: string;
  liste: ReturnType<typeof mandateWarnungen>['ohneMandat'];
  onOeffnen?: ((personId: string) => void) | undefined;
}) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>
        {titel} ({liste.length})
      </h3>
      {liste.length === 0 && <p style={{ margin: 0, color: '#57606a' }}>{leer}</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {liste.map((w) => (
          <li
            key={w.mitgliedschaftId}
            style={{
              border: '1px solid #d0d7de',
              borderRadius: 8,
              padding: 8,
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ flex: '1 1 260px', color: '#9a6700' }}>
              {w.mitgliedsnummer || '–'} · {w.name || '(ohne Zahler)'} · Zahlart „
              {w.zahlart === '' ? 'leer' : w.zahlart}“
            </span>
            {w.personId !== undefined && onOeffnen && (
              <button type="button" style={knopf} onClick={() => onOeffnen(w.personId ?? '')}>
                Mitglied öffnen
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
