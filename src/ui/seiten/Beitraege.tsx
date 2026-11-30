import { useEffect, useMemo, useRef, useState } from 'react';
import {
  laeufe,
  laufBuchen,
  laufRueckgaengig,
  laufVorschau,
  monateVon,
  zeitraumName,
  type LaufVorschau,
  type Zeitraum,
  stichtagVorschlag,
} from '../../logic/beitraege/lauf';
import { darf } from '../../logic/modell/bestand';
import { heute, jetzt } from '../../logic/zeit';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import { Schreibschutz } from '../Schreibschutz';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { benutzerName } from '../benutzerName';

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
const zelle = { padding: '4px 8px', borderBottom: '1px solid #eaeef2', textAlign: 'left' } as const;
const rechts = { ...zelle, textAlign: 'right' } as const;
const euro = (c: number) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '');

const ZEITRAEUME: readonly string[] = [
  'jahr',
  'halbjahr1',
  'halbjahr2',
  'quartal1',
  'quartal2',
  'quartal3',
  'quartal4',
  ...Array.from({ length: 12 }, (_, i) => `monat:${i + 1}`),
];

/** Page „Beiträge › Beiträge“: Beitragslauf (Sollstellung) for a period, with preview and reversal. */
function BeitraegeInnen() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [jahr, setJahr] = useState(String(Number(heute().slice(0, 4)) + 1));
  const [zeitraum, setZeitraum] = useState('jahr');
  // GLD-6: every instalment is judged on its due day; the first day of the period is only recorded
  const stichtag = stichtagVorschlag(jahr, zeitraum);
  const [frage, setFrage] = useState<{ art: 'buchen' } | { art: 'zurueck'; laufId: string }>();
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean }>();
  const fragKnopf = useRef<HTMLButtonElement>(null);
  const buchenKnopf = useRef<HTMLButtonElement>(null);
  const zurueckKnoepfe = useRef<Map<string, HTMLButtonElement>>(new Map());
  const b = stand?.abbildung.bestand;
  // The first button of a shown Rückfrage takes the keyboard focus.
  useEffect(() => {
    if (frage) fragKnopf.current?.focus();
  }, [frage]);

  const vorschau = useMemo<{ v?: LaufVorschau; fehler?: string }>(() => {
    if (!b) return {};
    try {
      return {
        v: laufVorschau(b, { jahr: Number(jahr), zeitraum: zeitraum as Zeitraum, stichtag }),
      };
    } catch (e) {
      return { fehler: e instanceof Error ? e.message : String(e) };
    }
  }, [b, jahr, zeitraum, stichtag]);
  const lauefe = useMemo(() => (b ? laeufe(b) : []), [b]);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const neu = () => `app-${crypto.randomUUID()}`;
  // Closing the Rückfrage returns the keyboard focus to the button that opened it.
  const schliessen = () => {
    const oeffner = frage?.art === 'buchen' ? 'buchen' : frage?.laufId;
    setFrage(undefined);
    requestAnimationFrame(() => {
      const el =
        oeffner === 'buchen'
          ? buchenKnopf.current
          : oeffner
            ? zurueckKnoepfe.current.get(oeffner)
            : undefined;
      el?.focus();
    });
  };
  // `bestand` is missing when the sync machine took the action (it stores the transaction itself)
  const ausfuehren = async (
    bau: () =>
      | { bestand?: Parameters<typeof bestandSchreiben>[0]; ok: string }
      | Promise<{ bestand?: Parameters<typeof bestandSchreiben>[0]; ok: string }>,
  ) => {
    try {
      if (!darf(benutzerName(), 'beitrag-aendern')) throw new Error('Nicht erlaubt');
      const r = await bau();
      // success only once the stock is stored (NEU-E)
      if (r.bestand !== undefined) await bestandSchreiben(r.bestand);
      setMeldung({ text: r.ok, fehler: false });
    } catch (e) {
      setMeldung({ text: e instanceof Error ? e.message : String(e), fehler: true });
    }
    schliessen();
  };
  const buchen = (v: LaufVorschau) =>
    ausfuehren(async () => {
      const m = abgleichMaschine();
      if (m) {
        // as a transaction: every debit is a uniqueness key, so a second device that books the same
        // period at once gets a proposal instead of double bookings
        const g = await aktionAusfuehren(m, 'beitragslauf', {
          jahr: Number(jahr),
          zeitraum: zeitraum as Zeitraum,
          stichtag,
        });
        return {
          ok: `${g.ergebnis.gebucht} Sollbuchungen gebucht (${g.ergebnis.schonGebucht} waren schon gebucht).`,
        };
      }
      const r = laufBuchen(b, neu, v, wer());
      return {
        bestand: r.bestand,
        ok: `${r.gebucht} Sollbuchungen gebucht (${r.schonGebucht} waren schon gebucht).`,
      };
    });
  const zurueck = (laufId: string) =>
    ausfuehren(async () => {
      const ok = 'Der Lauf ist rückgängig gemacht (Gegenbuchungen, nichts gelöscht).';
      const m = abgleichMaschine();
      if (m) {
        await aktionAusfuehren(m, 'lauf-rueckgaengig', { laufId });
        return { ok };
      }
      return { bestand: laufRueckgaengig(b, neu, laufId, wer()), ok };
    });

  const v = vorschau.v;
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Beiträge</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – Änderungen gelten nur, bis die Seite neu geladen wird.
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
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 2 }}>
          Jahr
          <input
            style={{ ...eingabe, width: 80 }}
            inputMode="numeric"
            value={jahr}
            onChange={(ev) => {
              setJahr(ev.target.value);
              setMeldung(undefined);
            }}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          Zeitraum
          <select
            style={eingabe}
            value={zeitraum}
            onChange={(ev) => {
              setZeitraum(ev.target.value);
              setMeldung(undefined);
            }}
          >
            {ZEITRAEUME.filter((z) => monateVon(z)).map((z) => (
              <option key={z} value={z}>
                {zeitraumName(z)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p style={{ margin: 0, color: '#57606a', fontSize: 13 }}>
        Jede Rate wird an ihrem Fälligkeitstag beurteilt (Mitgliedschaft, Zuordnung, Zahlweise und
        Satz an diesem Tag). Monate ohne Rate (Eintritt oder Wechsel der Zahlweise im Jahr) werden
        unter „Nicht zuordenbar“ gemeldet, nicht anteilig berechnet.
      </p>
      {vorschau.fehler && <p role="alert">{vorschau.fehler}</p>}
      {v && (
        <>
          <p style={{ margin: 0, color: '#57606a' }}>
            Vorschau {zeitraumName(v.zeitraum)} {v.jahr}: {v.anzahlNeu} Sollbuchungen zu buchen,
            zusammen {euro(v.summeCent)}
            {v.anzahlSchonGebucht > 0 &&
              `; ${v.anzahlSchonGebucht} schon gebucht (${euro(v.schonGebuchtCent)})`}
            .
          </p>
          {v.mitFremdenSollbuchungen > 0 && (
            <div role="alert" style={{ padding: 8, background: '#ffebe9', borderRadius: 6 }}>
              Achtung: {v.mitFremdenSollbuchungen} Mitgliedschaften haben für {v.jahr} schon
              Sollbuchungen (z. B. aus dem SPG-Import). Ein Lauf für dieses Jahr würde sie noch
              einmal belasten. Im Zweifel das Folgejahr wählen.
            </div>
          )}
          {v.nichtZuordenbar.length > 0 && (
            <div role="note" style={{ padding: 8, background: '#fff8c5', borderRadius: 6 }}>
              Nicht zuordenbar ({v.nichtZuordenbar.length}), wird nicht gebucht:
              <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
                {v.nichtZuordenbar.map((n) => (
                  <li key={n.zuordnungId}>
                    Mitgliedschaft{' '}
                    {b.objekte.get(n.mitgliedschaftId)?.bezug.spgMitgliedId || 'ohne Nummer'}:{' '}
                    {n.grund}
                  </li>
                ))}
              </ul>
              <p style={{ margin: '4px 0 0' }}>
                Diese Zuordnungen werden nicht gebucht – bitte Zahlweise/Satz prüfen.
              </p>
            </div>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 14 }}>
              <thead>
                <tr>
                  <th style={zelle} scope="col">
                    Nr.
                  </th>
                  <th style={zelle} scope="col">
                    Name
                  </th>
                  <th style={zelle} scope="col">
                    Positionen
                  </th>
                  <th style={rechts} scope="col">
                    Zu buchen
                  </th>
                </tr>
              </thead>
              <tbody>
                {v.zeilen.map((z) => (
                  <tr key={z.mitgliedschaftId}>
                    <td style={zelle}>{z.nummer}</td>
                    <td style={zelle}>{z.name}</td>
                    <td style={zelle}>
                      {z.positionen.map((p) => (
                        <div key={`${p.zuordnungId}|${p.periode}`}>
                          {datum(p.datum)} · {p.text} · {euro(p.betragCent)}
                          {p.schonGebucht && ' (schon gebucht)'}
                        </div>
                      ))}
                    </td>
                    <td style={rechts}>{euro(z.summeCent)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" style={zelle} colSpan={3}>
                    Summe
                  </th>
                  <th style={rechts}>{euro(v.summeCent)}</th>
                </tr>
              </tfoot>
            </table>
          </div>
          {/* UI-24: only booking is locked; year, period, day and the preview stay usable */}
          <Schreibschutz>
            {frage?.art === 'buchen' ? (
              <div
                role="alertdialog"
                aria-label="Rückfrage: Beitragslauf buchen"
                onKeyDown={(ev) => {
                  if (ev.key === 'Escape') schliessen();
                }}
                style={{ display: 'grid', gap: 6 }}
              >
                <p style={{ margin: 0 }}>
                  Wirklich {v.anzahlNeu} Sollbuchungen über {euro(v.summeCent)} buchen?
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button ref={fragKnopf} type="button" style={knopf} onClick={() => buchen(v)}>
                    Ja, buchen
                  </button>
                  <button type="button" style={knopf} onClick={schliessen}>
                    Abbrechen
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <button
                  ref={buchenKnopf}
                  type="button"
                  style={knopf}
                  disabled={v.anzahlNeu === 0}
                  onClick={() => setFrage({ art: 'buchen' })}
                >
                  Buchen
                </button>
              </div>
            )}
          </Schreibschutz>
        </>
      )}
      <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Läufe</h3>
      {lauefe.length === 0 ? (
        <p style={{ margin: 0, color: '#57606a' }}>Noch kein Lauf in der App gebucht.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
          {lauefe.map((l) => (
            <li
              key={l.laufId}
              style={{
                border: '1px solid #d0d7de',
                borderRadius: 8,
                padding: 8,
                display: 'grid',
                gap: 6,
              }}
            >
              <div>
                {zeitraumName(l.zeitraum)} {l.jahr} · {l.anzahl} Buchungen · {euro(l.summeCent)}
                {l.rueckgaengig ? ' · rückgängig gemacht' : ''}
              </div>
              <div style={{ fontSize: 12, color: '#57606a' }}>
                gebucht {l.erfasstAm.replace('T', ' ')} von {l.erfasstVon || 'unbekannt'}
              </div>
              <Schreibschutz>
                {!l.rueckgaengig &&
                  (frage?.art === 'zurueck' && frage.laufId === l.laufId ? (
                    <div
                      role="alertdialog"
                      aria-label="Rückfrage: Lauf rückgängig machen"
                      onKeyDown={(ev) => {
                        if (ev.key === 'Escape') schliessen();
                      }}
                      style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
                    >
                      <span>Den Lauf wirklich rückgängig machen?</span>
                      <button
                        ref={fragKnopf}
                        type="button"
                        style={knopf}
                        onClick={() => zurueck(l.laufId)}
                      >
                        Ja, rückgängig
                      </button>
                      <button type="button" style={knopf} onClick={schliessen}>
                        Abbrechen
                      </button>
                    </div>
                  ) : (
                    <div>
                      <button
                        ref={(el) => {
                          if (el) zurueckKnoepfe.current.set(l.laufId, el);
                          else zurueckKnoepfe.current.delete(l.laufId);
                        }}
                        type="button"
                        style={knopf}
                        onClick={() => setFrage({ art: 'zurueck', laufId: l.laufId })}
                      >
                        Rückgängig
                      </button>
                    </div>
                  ))}
              </Schreibschutz>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Beitraege() {
  return <BeitraegeInnen />;
}
