import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { textLaden } from '../../io/textLaden';
import {
  datumDe,
  euro,
  kandidatenAlsCsv,
  mahnkandidaten,
  mahnungen,
} from '../../logic/mahnwesen/kandidaten';
import { mahnlaeufe, mahnlaufBuchen, mahnlaufRueckgaengig } from '../../logic/mahnwesen/lauf';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import {
  alsText,
  mahnschreibenFuer,
  schreibenAlsText,
  uebersprungenText,
} from '../../logic/mahnwesen/schreiben';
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
const zeile = {
  display: 'flex',
  gap: 8,
  alignItems: 'flex-start',
  flexWrap: 'wrap',
  padding: '6px 0',
  borderBottom: '1px solid #eaeef2',
} as const;
const fehlerStil = {
  margin: 0,
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid #ff8182',
  background: '#ffebe9',
  color: '#82071e',
} as const;
const erfolgStil = { margin: 0, padding: '6px 10px' } as const;
const dialogStil = {
  display: 'grid',
  gap: 6,
  padding: 8,
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#ffffff',
} as const;
const verborgen = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

interface Meldung {
  text: string;
  fehler: boolean;
}

/**
 * Asks before a write: the first button gets the focus when it opens, Escape closes it without
 * doing anything.
 */
function Rueckfrage({
  jaText,
  onJa,
  onAbbrechen,
  label,
  children,
}: {
  jaText: string;
  onJa: () => void;
  onAbbrechen: () => void;
  label: string;
  children: ReactNode;
}) {
  const ja = useRef<HTMLButtonElement>(null);
  const frageId = useId();
  useEffect(() => {
    ja.current?.focus();
  }, []);
  return (
    <div
      role="alertdialog"
      aria-labelledby={frageId}
      aria-label={label}
      style={dialogStil}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onAbbrechen();
        }
      }}
    >
      <p id={frageId} style={{ margin: 0 }}>
        {children}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button ref={ja} type="button" style={knopf} onClick={onJa}>
          {jaText}
        </button>
        <button type="button" style={knopf} onClick={onAbbrechen}>
          Abbrechen
        </button>
      </div>
    </div>
  );
}

function MahnlaufInnen() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [stichtag, setStichtag] = useState(heute());
  const [rueck, setRueck] = useState<string>();
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [frage, setFrage] = useState(false);
  const [meldung, setMeldung] = useState<Meldung>();
  const keineId = useId();
  const b = stand?.abbildung.bestand;
  // a run for a day after today would be dunned again on every earlier day and its letters would differ
  const gueltig = istTag(stichtag) && stichtag <= heute();
  const liste = useMemo(
    () => (b && gueltig ? mahnkandidaten(b, stichtag) : []),
    [b, stichtag, gueltig],
  );
  const laeufe = useMemo(() => (b ? mahnlaeufe(b) : []), [b]);
  // focus goes back to the button that opened a question, once the render has put it back
  const buchenRef = useRef<HTMLButtonElement>(null);
  const rueckRefs = useRef(new Map<string, HTMLButtonElement>());
  const fokusWunsch = useRef<string | null>(null);
  useEffect(() => {
    const ziel = fokusWunsch.current;
    if (ziel === null) return;
    fokusWunsch.current = null;
    const el = ziel === 'buchen' ? buchenRef.current : rueckRefs.current.get(ziel);
    if (el) requestAnimationFrame(() => el.focus());
  });
  if (fehler)
    return (
      <p role="alert" style={fehlerStil}>
        Bestand nicht lesbar: {fehler}
      </p>
    );
  if (!b) return <p>Lade …</p>;

  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const neu = () => crypto.randomUUID();
  const mahnbar = liste.filter((k) => k.art === 'mahnen');
  const ausgewaehlt = mahnbar.filter((k) => gewaehlt.has(k.mitgliedschaftId));
  const summe = ausgewaehlt.reduce((s, k) => s + k.saldoCent, 0);
  const fehlerMelden = (text: string) => setMeldung({ text, fehler: true });
  const erfolgMelden = (text: string) => setMeldung({ text, fehler: false });

  const fangen = (f: () => void) => {
    try {
      f();
    } catch (e) {
      fehlerMelden(e instanceof Error ? e.message : String(e));
    }
  };

  const gebucht = (n: number) => {
    setGewaehlt(new Set());
    setFrage(false);
    erfolgMelden(
      `Mahnlauf gebucht: ${n} Mahnung(en). Die Schreiben stehen unter „Läufe“ zum Laden bereit. Es wurde nichts auf dem Beitragskonto gebucht.`,
    );
  };
  const buchen = () => {
    const m = abgleichMaschine();
    if (m) {
      // with the sync: one transaction, every dunned membership at its stage is a uniqueness key
      void aktionAusfuehren(m, 'mahnlauf-buchen', { kandidaten: ausgewaehlt, tag: stichtag }).then(
        (g) => gebucht(g.ergebnis.mahnungIds.length),
        (e: unknown) => fehlerMelden(e instanceof Error ? e.message : String(e)),
      );
      return;
    }
    fangen(() => {
      const r = mahnlaufBuchen(b, neu, ausgewaehlt, stichtag, wer());
      // success only once the stock is stored (NEU-E)
      void bestandSchreiben(r.bestand).then(
        () => gebucht(r.mahnungIds.length),
        (e: unknown) => fehlerMelden(e instanceof Error ? e.message : String(e)),
      );
    });
  };

  const rueckgaengig = (laufId: string) => {
    const m = abgleichMaschine();
    if (m) {
      void aktionAusfuehren(m, 'mahnlauf-rueckgaengig', { laufId, tag: heute() }).then(
        () => erfolgMelden('Der Lauf wurde zurückgenommen.'),
        (e: unknown) => fehlerMelden(e instanceof Error ? e.message : String(e)),
      );
      return;
    }
    fangen(() => {
      const r = mahnlaufRueckgaengig(b, neu, laufId, heute(), wer());
      void bestandSchreiben(r).then(
        () => erfolgMelden('Der Lauf wurde zurückgenommen.'),
        (e: unknown) => fehlerMelden(e instanceof Error ? e.message : String(e)),
      );
    });
  };

  const schreiben = (laufId: string) => {
    const ids = mahnungen(b)
      .filter((m) => m.laufId === laufId && m.aktiv)
      .map((m) => m.id);
    return mahnschreibenFuer(b, ids, heute());
  };
  const sammeldatei = (laufId: string, datum: string) =>
    fangen(() => {
      const { briefe, uebersprungen } = schreiben(laufId);
      if (briefe.length > 0) textLaden(`Mahnlauf-${datum}.txt`, alsText(briefe));
      const ohne = uebersprungenText(uebersprungen);
      if (briefe.length === 0) fehlerMelden(`Es gibt kein Schreiben mehr. ${ohne}`);
      else if (ohne !== '') erfolgMelden(`${briefe.length} Schreiben in der Datei. ${ohne}`);
    });
  const einzeldateien = (laufId: string) =>
    fangen(() => {
      const { briefe, uebersprungen } = schreiben(laufId);
      for (const s of briefe) textLaden(s.dateiname, schreibenAlsText(s));
      const ohne = uebersprungenText(uebersprungen);
      if (briefe.length === 0) {
        fehlerMelden(`Es gibt kein Schreiben mehr. ${ohne}`);
        return;
      }
      erfolgMelden(
        `${briefe.length} Dateien angeboten – der Browser fragt eventuell nach Erlaubnis für mehrere Downloads${ohne !== '' ? `. ${ohne}` : ''}`,
      );
    });

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Mahnlauf</h2>
      <SpeicherHinweis />
      {beispiel && <p style={{ margin: 0 }}>Beispielverein – erfundene Daten.</p>}
      <p style={{ margin: 0, color: '#57606a' }}>
        Zeigt, wer nach den Mahnstufen zu erinnern ist. Das Mahnwesen führt keine Buchhaltung: ein
        Mahnlauf merkt sich nur die Mahnung und erzeugt die Schreiben. Zahlungen werden dem ältesten
        offenen Posten zuerst zugeordnet.
      </p>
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
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        Stichtag
        <input
          type="date"
          max={heute()}
          style={eingabe}
          value={stichtag}
          onChange={(e) => {
            setStichtag(e.target.value);
            setGewaehlt(new Set());
            setFrage(false);
          }}
        />
      </label>
      {!gueltig && (
        <p role="alert" style={fehlerStil}>
          Bitte einen echten Tag als Stichtag wählen (nicht nach heute).
        </p>
      )}

      <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>
        Fällig am {datumDe(stichtag)} ({liste.length})
      </h3>
      {liste.length > 0 && (
        <div>
          <button
            type="button"
            style={knopf}
            onClick={() =>
              textLaden(`mahnkandidaten-${stichtag}.csv`, kandidatenAlsCsv(liste), 'text/csv', true)
            }
          >
            Liste als CSV laden
          </button>
        </div>
      )}
      {liste.length === 0 && gueltig && <p>Nichts fällig.</p>}
      <Schreibschutz>
        <div>
          {liste.map((k) => (
            <div key={k.mitgliedschaftId} style={zeile}>
              <input
                type="checkbox"
                aria-label={`Mitglied ${k.mitgliedsnummer} auswählen`}
                disabled={k.art !== 'mahnen'}
                checked={gewaehlt.has(k.mitgliedschaftId)}
                onChange={(e) => {
                  const n = new Set(gewaehlt);
                  if (e.target.checked) n.add(k.mitgliedschaftId);
                  else n.delete(k.mitgliedschaftId);
                  setGewaehlt(n);
                  setFrage(false);
                }}
              />
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <strong>
                  {k.mitgliedsnummer} · {k.name}
                </strong>
                <div style={{ fontSize: 13, color: '#57606a' }}>
                  {euro(k.saldoCent)} offen, älteste Fälligkeit {datumDe(k.aeltesteFaelligkeit)}
                  {k.aeltesteFaelligkeit ? ` (${k.alterTage} Tage)` : ''}
                </div>
              </div>
              <div style={{ flex: '1 1 200px', fontSize: 13 }}>
                {k.art === 'mahnen' ? (
                  <>
                    {k.stufenBezeichnung}, Frist bis {datumDe(k.frist)}
                    {k.gebuehrCent > 0 ? `, Gebühr ${euro(k.gebuehrCent)}` : ''}
                  </>
                ) : (
                  <span role="note">Hinweis: {k.hinweis}</span>
                )}
              </div>
            </div>
          ))}
        </div>
        {mahnbar.length > 0 && (
          <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                style={knopf}
                onClick={() => setGewaehlt(new Set(mahnbar.map((k) => k.mitgliedschaftId)))}
              >
                Alle wählen
              </button>
              <button type="button" style={knopf} onClick={() => setGewaehlt(new Set())}>
                Keine
              </button>
              <button
                ref={buchenRef}
                type="button"
                style={knopf}
                disabled={ausgewaehlt.length === 0}
                aria-describedby={ausgewaehlt.length === 0 ? keineId : undefined}
                onClick={() => setFrage(true)}
              >
                Mahnlauf buchen ({ausgewaehlt.length})
              </button>
              {ausgewaehlt.length === 0 && (
                <span id={keineId} style={{ fontSize: 13, color: '#57606a' }}>
                  Keine Mahnung gewählt – zum Buchen zuerst Mitglieder ankreuzen.
                </span>
              )}
            </div>
            {frage && ausgewaehlt.length > 0 && (
              <Rueckfrage
                label="Mahnlauf buchen?"
                jaText="Ja, Mahnlauf buchen"
                onJa={() => {
                  fokusWunsch.current = 'buchen';
                  buchen();
                }}
                onAbbrechen={() => {
                  fokusWunsch.current = 'buchen';
                  setFrage(false);
                }}
              >
                {ausgewaehlt.length} Mahnung(en) über zusammen {euro(summe)} zum Stichtag{' '}
                {datumDe(stichtag)} buchen? Danach lassen sich die Schreiben laden; der Lauf kann
                zurückgenommen werden.
              </Rueckfrage>
            )}
          </div>
        )}
      </Schreibschutz>

      <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Läufe</h3>
      {laeufe.length === 0 && <p>Noch kein Mahnlauf.</p>}
      {laeufe.map((l) => (
        <div key={l.laufId} style={zeile}>
          <div style={{ flex: '1 1 220px' }}>
            <strong>{datumDe(l.datum)}</strong>
            <div style={{ fontSize: 13, color: '#57606a' }}>
              {l.aktiv === 0
                ? `zurückgenommen (${l.anzahl} Mahnungen)`
                : `${l.aktiv} von ${l.anzahl} Mahnungen, ${euro(l.summeCent)}`}
            </div>
          </div>
          {l.aktiv > 0 && (
            <>
              <button type="button" style={knopf} onClick={() => sammeldatei(l.laufId, l.datum)}>
                Schreiben als eine Datei
              </button>
              <button type="button" style={knopf} onClick={() => einzeldateien(l.laufId)}>
                Je Mitglied eine Datei
              </button>
              <Schreibschutz>
                {rueck === l.laufId ? (
                  <div style={{ flex: '1 1 100%' }}>
                    <Rueckfrage
                      label="Lauf zurücknehmen?"
                      jaText="Ja, zurücknehmen"
                      onJa={() => {
                        setRueck(undefined);
                        rueckgaengig(l.laufId);
                      }}
                      onAbbrechen={() => {
                        fokusWunsch.current = `rueck:${l.laufId}`;
                        setRueck(undefined);
                      }}
                    >
                      Den Lauf wirklich zurücknehmen?
                    </Rueckfrage>
                  </div>
                ) : (
                  <button
                    type="button"
                    style={knopf}
                    aria-describedby={`lauf-rueck-${l.laufId}`}
                    ref={(el) => {
                      const schluessel = `rueck:${l.laufId}`;
                      if (el) rueckRefs.current.set(schluessel, el);
                      else rueckRefs.current.delete(schluessel);
                    }}
                    onClick={() => setRueck(l.laufId)}
                  >
                    Rückgängig
                  </button>
                )}
              </Schreibschutz>
              <span id={`lauf-rueck-${l.laufId}`} style={verborgen}>
                Lauf vom {datumDe(l.datum)} zurücknehmen
              </span>
            </>
          )}
        </div>
      ))}
    </section>
  );
}

export function Mahnlauf() {
  return <MahnlaufInnen />;
}
