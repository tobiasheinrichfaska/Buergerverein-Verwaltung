// A reusable editor for one field with validity: the value today, the entries with their
// validity and source, a new value from a day on (`neuerWertAb`) and the correction of one entry
// (`eintragErsetzen`). It builds the new list of entries only; the caller stores it with `aendern`.
import { useRef, useState } from 'react';
import { eintragErsetzen, neuerWertAb, ueberschneidungen } from '../logic/modell/bearbeiten';
import { zahlfeldLesen } from '../logic/modell/betrag';
import { wertAm } from '../logic/modell/eintraege';
import type { Eintrag, Feld, Wert } from '../logic/modell/typen';
import { heute, jetzt } from '../logic/zeit';
import { benutzerName } from './benutzerName';
import { useBestand } from './bestandKontext';

const datum = (t: string | undefined) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '';
const zeigen = (w: Wert) =>
  w === null ? '–' : typeof w === 'boolean' ? (w ? 'ja' : 'nein') : String(w);
const QUELLE: Record<string, string> = {
  app: 'App',
  'spg-stand': 'SPG-Stand',
  'spg-protokoll': 'SPG-Protokoll',
  werkseinstellung: 'Werkseinstellung',
};
const gilt = (e: Eintrag) =>
  e.gueltigAb || e.gueltigBis
    ? `gilt ${e.gueltigAb ? `ab ${datum(e.gueltigAb)}` : ''}${e.gueltigAb && e.gueltigBis ? ' ' : ''}${e.gueltigBis ? `bis ${datum(e.gueltigBis)}` : ''}`
    : 'Gültigkeit unbekannt';
const eintragText = (e: Eintrag) =>
  `${gilt(e)} · eingetragen ${datum(e.erfasstAm.slice(0, 10))}${e.erfasstVon ? ` von ${e.erfasstVon}` : ''} · ${QUELLE[e.quelle] ?? e.quelle}`;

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

export interface FeldEditorProps {
  readonly bezeichnung: string;
  /** The stored field name; picks how a typed number is read (cent, yearly rate, plain). */
  readonly feld?: string;
  readonly eintraege: Feld;
  /** Day for which the value is shown (default today). */
  readonly tag?: string;
  /** A note for the typed value, or nothing; never blocks saving. */
  readonly hinweis?: (wert: string) => string | undefined;
  /** Gets the new list of entries and the reason; throws to show an error text. */
  readonly onSpeichern: (nachher: Feld, grund: string) => Promise<void>;
  /** Without it the field is shown but cannot be changed. */
  readonly aenderbar?: boolean;
}

export function FeldEditor({
  bezeichnung,
  feld,
  eintraege,
  tag = heute(),
  hinweis,
  onSpeichern,
  aenderbar = true,
}: FeldEditorProps) {
  const { nurLesen } = useBestand();
  const [offen, setOffen] = useState(false);
  const umschalter = useRef<HTMLButtonElement>(null);
  const [wert, setWert] = useState('');
  const [ab, setAb] = useState(heute());
  const [grund, setGrund] = useState('');
  const [fehler, setFehler] = useState<string>();
  const [korrektur, setKorrektur] = useState<{
    i: number;
    wert: string;
    ab: string;
    bis: string;
  }>();
  const urheber = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const aktuell = wertAm(eintraege, tag);
  const zahl = typeof eintraege.at(-1)?.wert === 'number';
  // a number field never takes a guess (`1.000`) or a text (R12-1)
  const nachTyp = (s: string): Wert => (zahl ? zahlfeldLesen(feld ?? '', s) : s);
  // the editor closes only once the change is stored (NEU-E)
  const versuch = async (bau: () => Feld) => {
    try {
      await onSpeichern(bau(), grund.trim());
      setOffen(false);
      setKorrektur(undefined);
      setWert('');
      setGrund('');
      setFehler(undefined);
      // the editor (with the focused button) is gone: keyboard focus goes back to its toggle
      requestAnimationFrame(() => umschalter.current?.focus());
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  const konflikte = ueberschneidungen(eintraege);
  const notiz = (s: string) => (s === '' || !hinweis ? undefined : hinweis(s));
  return (
    <div style={{ padding: '6px 0', borderTop: '1px solid #eaeef2' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ color: '#57606a', minWidth: 190 }}>{bezeichnung}</span>
        <span style={{ fontWeight: 600, whiteSpace: 'pre-wrap' }}>{zeigen(aktuell)}</span>
        {aenderbar && (
          <button
            ref={umschalter}
            type="button"
            style={{ ...knopf, marginLeft: 'auto' }}
            onClick={() => setOffen(!offen)}
            aria-expanded={offen}
            aria-label={`${bezeichnung}: ${offen ? 'Schließen' : 'Ändern / Verlauf'}`}
          >
            {offen ? 'Schließen' : 'Ändern / Verlauf'}
          </button>
        )}
      </div>
      {offen && (
        <div style={{ display: 'grid', gap: 8, padding: '8px 0 4px 12px' }}>
          <ul style={{ margin: 0, paddingLeft: 16 }}>
            {eintraege.length === 0 && <li>Noch kein Eintrag.</li>}
            {eintraege.map((e, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                <strong>{zeigen(e.wert)}</strong>
                <div style={{ fontSize: 12, color: '#57606a' }}>
                  {eintragText(e)}{' '}
                  <button
                    type="button"
                    style={{ ...knopf, padding: '1px 6px', fontSize: 12 }}
                    disabled={nurLesen}
                    onClick={() =>
                      setKorrektur({
                        i,
                        wert: e.wert === null ? '' : String(e.wert),
                        ab: e.gueltigAb ?? '',
                        bis: e.gueltigBis ?? '',
                      })
                    }
                  >
                    korrigieren
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {konflikte.length > 0 && (
            <p style={{ margin: 0, color: '#9a6700' }}>
              Hinweis: {konflikte.length} Einträge überschneiden sich in der Gültigkeit.
            </p>
          )}
          {korrektur ? (
            <fieldset
              disabled={nurLesen}
              style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}
            >
              <legend>Eintrag {korrektur.i + 1} korrigieren</legend>
              <label>
                Wert{' '}
                <input
                  style={eingabe}
                  value={korrektur.wert}
                  onChange={(e) => setKorrektur({ ...korrektur, wert: e.target.value })}
                />
                {notiz(korrektur.wert) && (
                  <span role="status" style={{ display: 'block', color: '#9a6700', fontSize: 13 }}>
                    Hinweis: {notiz(korrektur.wert)}
                  </span>
                )}
              </label>
              <label>
                gilt ab{' '}
                <input
                  type="date"
                  style={eingabe}
                  value={korrektur.ab}
                  onChange={(e) => setKorrektur({ ...korrektur, ab: e.target.value })}
                />
              </label>
              <label>
                gilt bis{' '}
                <input
                  type="date"
                  style={eingabe}
                  value={korrektur.bis}
                  onChange={(e) => setKorrektur({ ...korrektur, bis: e.target.value })}
                />
              </label>
              <label>
                Grund (optional){' '}
                <input style={eingabe} value={grund} onChange={(e) => setGrund(e.target.value)} />
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  style={knopf}
                  onClick={() =>
                    versuch(() =>
                      eintragErsetzen(
                        eintraege,
                        korrektur.i,
                        {
                          wert: nachTyp(korrektur.wert),
                          gueltigAb: korrektur.ab || null,
                          gueltigBis: korrektur.bis || null,
                        },
                        urheber(),
                      ),
                    )
                  }
                >
                  Korrektur speichern
                </button>
                <button type="button" style={knopf} onClick={() => setKorrektur(undefined)}>
                  Abbrechen
                </button>
              </div>
            </fieldset>
          ) : (
            <fieldset
              disabled={nurLesen}
              style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}
            >
              <legend>Neuer Wert</legend>
              <label>
                Wert{' '}
                <input style={eingabe} value={wert} onChange={(e) => setWert(e.target.value)} />
                {notiz(wert) && (
                  <span role="status" style={{ display: 'block', color: '#9a6700', fontSize: 13 }}>
                    Hinweis: {notiz(wert)}
                  </span>
                )}
              </label>
              <label>
                gilt ab{' '}
                <input
                  type="date"
                  style={eingabe}
                  value={ab}
                  onChange={(e) => setAb(e.target.value)}
                />
              </label>
              <label>
                Grund (optional){' '}
                <input style={eingabe} value={grund} onChange={(e) => setGrund(e.target.value)} />
              </label>
              <div>
                <button
                  type="button"
                  style={knopf}
                  disabled={ab === ''}
                  onClick={() =>
                    versuch(() => neuerWertAb(eintraege, nachTyp(wert), ab, urheber()))
                  }
                >
                  Speichern
                </button>
              </div>
            </fieldset>
          )}
          {fehler && (
            <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
              {fehler}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
