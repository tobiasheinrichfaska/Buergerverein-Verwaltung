import { useMemo, useState } from 'react';
import { ersteN, SUCHE_EINGRENZEN } from '../abgeschnitten';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { mitgliederliste, suchen } from '../../logic/ansichten/mitgliederliste';
import { auskunftErstellen } from '../../logic/datenschutz/auskunft';
import {
  ZWECKE,
  einwilligungErteilen,
  einwilligungenVon,
  einwilligungWiderrufen,
} from '../../logic/datenschutz/einwilligungen';
import {
  FRIST_HINWEIS,
  aufbewahrungJahre,
  loeschkandidaten,
  personenOhneTeilnahme,
  personAnonymisieren,
} from '../../logic/datenschutz/loeschen';
import { idbKasten } from '../../io/ablage';
import { dateiLoeschen } from '../../io/dokumentablage';
import { abgleichMaschine } from '../../io/abgleich/aktion';
import { nachAnnahmeFreigeben } from '../../io/freigabeNachAnnahme';
import { verwaisteKennungen } from '../../logic/dokumente/dokumente';
import { darf } from '../../logic/modell/bestand';
import { heute, jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { SchwaerzenAbschnitt } from './SchwaerzenAbschnitt';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const GERAET = 'dieses-geraet';
/**
 * Frees the stored contents of documents that ended with an anonymisation. A failure leaves only an orphan
 * content (the page „Dokumente“ can free it later), but it is said (UI-20): the text, else `undefined`.
 */
async function dateienLoeschen(k: readonly string[]): Promise<string | undefined> {
  try {
    const kasten = idbKasten();
    for (const x of k) await dateiLoeschen(kasten, x);
    return undefined;
  } catch (e) {
    return `Anonymisiert, aber die Dokumentdateien auf diesem Gerät ließen sich nicht freigeben (${e instanceof Error ? e.message : String(e)}). Die Seite „Dokumente“ kann sie später aufräumen.`;
  }
}

/**
 * Without the sync the anonymised stock is stored once `bestandSchreiben` is through: free at once. With
 * the sync it is only pending: free once the club has accepted it (R5B-1); refused, the files stay.
 */
function dateienFreigeben(
  neuerBestand: Parameters<typeof verwaisteKennungen>[0],
  k: readonly string[],
  melden: (text: string) => void,
): void {
  if (k.length === 0) return;
  const m = abgleichMaschine();
  if (m) {
    nachAnnahmeFreigeben(m, k, heute, dateienLoeschen, melden);
    return;
  }
  void dateienLoeschen(verwaisteKennungen(neuerBestand, heute(), k)).then((f) => f && melden(f));
}
const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '–');
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const kasten = { margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 } as const;

function dateiLaden(name: string, inhalt: string, typ: string) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: `${typ};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Page „Datenschutz“: consents of a person, access request (Art. 15), redaction (Art. 17), deletion candidates. */
export function Datenschutz() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [suche, setSuche] = useState('');
  const [personId, setPersonId] = useState<string>();
  const [meldung, setMeldung] = useState<Meldung>();
  const [zweck, setZweck] = useState<string>(ZWECKE[0].code);
  const [ab, setAb] = useState(heute());
  const [nachweis, setNachweis] = useState('');
  const [maskieren, setMaskieren] = useState(false);
  const [vorschau, setVorschau] = useState<string>();
  const [bestaetigen, setBestaetigen] = useState<string>();

  const b = stand?.abbildung.bestand;
  const tag = heute();
  const personen = useMemo(() => {
    if (!b) return [];
    const gesehen = new Set<string>();
    return suchen(mitgliederliste(b, tag), suche).filter(
      (z) => !gesehen.has(z.personId) && gesehen.add(z.personId),
    );
  }, [b, suche, tag]);
  const gezeigt = ersteN(personen, 20, SUCHE_EINGRENZEN);
  const frist = b ? aufbewahrungJahre(b, tag) : undefined;
  const kandidaten = useMemo(() => {
    if (!b || frist === undefined) return { liste: [], fehler: undefined as string | undefined };
    try {
      return { liste: loeschkandidaten(b, tag, frist), fehler: undefined };
    } catch (e) {
      return { liste: [], fehler: e instanceof Error ? e.message : String(e) };
    }
  }, [b, tag, frist]);

  const ohneTeilnahme = useMemo(() => (b ? personenOhneTeilnahme(b, tag) : []), [b, tag]);

  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand || !b) return <p>Lade …</p>;

  const urheber = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const neu = () => `app-${crypto.randomUUID()}`;
  const ausfuehren = async (aktion: string, objekt: string, f: () => Promise<void>) => {
    try {
      if (!darf(benutzerName(), aktion, objekt)) throw new Error('Nicht erlaubt');
      await f();
    } catch (e) {
      setMeldung(fehlerAus(e));
    }
  };
  // success only once the change is stored (NEU-E)
  const uebernehmen = async (neuerBestand: typeof b, text: string) => {
    await bestandSchreiben(neuerBestand);
    setMeldung(erfolg(text));
  };

  const einwilligungen = personId ? einwilligungenVon(b, personId, tag) : [];
  const auskunft = () => {
    if (!personId) return undefined;
    try {
      return auskunftErstellen(b, personId, tag, { ibanMaskieren: maskieren });
    } catch (e) {
      setMeldung(fehlerAus(e));
      return undefined;
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Datenschutz</h2>
      <SpeicherHinweis />
      {beispiel && <p style={kasten}>Beispielverein – erfundene Daten.</p>}
      <p style={{ margin: 0, color: '#57606a' }}>
        Technische Hilfe, keine Rechtsberatung. Was im Einzelfall zu tun ist, klärt der Vorstand
        (gegebenenfalls mit einer Beratung).
      </p>
      {meldung && (
        <p role={rolle(meldung)} style={{ margin: 0, color: farbe(meldung) }}>
          {meldung.text}
        </p>
      )}

      <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Person wählen</h3>
      <input
        aria-label="Person suchen"
        placeholder="Name, Nummer oder Ort"
        style={eingabe}
        value={suche}
        onChange={(e) => setSuche(e.target.value)}
      />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {gezeigt.zeigen.map((z) => (
          <button
            key={z.personId}
            type="button"
            style={{ ...knopf, fontWeight: z.personId === personId ? 700 : 400 }}
            onClick={() => {
              setPersonId(z.personId);
              setVorschau(undefined);
            }}
          >
            {z.nachname}
            {z.vorname ? `, ${z.vorname}` : ''} ({z.nummer})
          </button>
        ))}
      </div>
      {gezeigt.mehr && <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>{gezeigt.mehr}</p>}

      {personId && (
        <>
          <Schreibschutz>
            <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Einwilligungen</h3>
            {einwilligungen.length === 0 ? (
              <p style={{ margin: 0 }}>Keine Einwilligung erfasst.</p>
            ) : (
              <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                <thead>
                  <tr style={{ textAlign: 'left' }}>
                    <th>Zweck</th>
                    <th>Erteilt</th>
                    <th>Widerrufen</th>
                    <th>Nachweis</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {einwilligungen.map((x) => (
                    <tr key={x.id} style={{ borderTop: '1px solid #d0d7de' }}>
                      <td>
                        {x.bezeichnung} {x.gilt ? '(gilt)' : '(gilt nicht)'}
                      </td>
                      <td>{datum(x.erteiltAm)}</td>
                      <td>{datum(x.widerrufenAm)}</td>
                      <td>{x.nachweis}</td>
                      <td>
                        {x.gilt && (
                          <button
                            type="button"
                            style={knopf}
                            onClick={() =>
                              bestaetigt(
                                RUECKFRAGE.einwilligungWiderrufen(x.bezeichnung, heute()),
                              ) &&
                              ausfuehren('einwilligung.widerrufen', x.id, async () => {
                                await uebernehmen(
                                  einwilligungWiderrufen(b, neu, x.id, heute(), urheber()),
                                  'Widerruf erfasst (gilt ab heute).',
                                );
                              })
                            }
                          >
                            Widerrufen (ab heute)
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                aria-label="Zweck"
                style={eingabe}
                value={zweck}
                onChange={(e) => setZweck(e.target.value)}
              >
                {ZWECKE.map((z) => (
                  <option key={z.code} value={z.code}>
                    {z.bezeichnung}
                  </option>
                ))}
              </select>
              <label>
                erteilt am{' '}
                <input
                  type="date"
                  style={eingabe}
                  value={ab}
                  onChange={(e) => setAb(e.target.value)}
                />
              </label>
              <input
                aria-label="Nachweis"
                placeholder="Nachweis (z. B. Formular vom …)"
                style={eingabe}
                value={nachweis}
                onChange={(e) => setNachweis(e.target.value)}
              />
              <button
                type="button"
                style={knopf}
                onClick={() =>
                  ausfuehren('einwilligung.erteilen', personId, async () => {
                    await uebernehmen(
                      einwilligungErteilen(b, neu, personId, zweck, ab, urheber(), nachweis)
                        .bestand,
                      'Einwilligung erfasst.',
                    );
                    setNachweis('');
                  })
                }
              >
                Einwilligung erfassen
              </button>
            </div>
          </Schreibschutz>

          <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Auskunft (Art. 15 DSGVO)</h3>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={maskieren}
              onChange={(e) => setMaskieren(e.target.checked)}
            />
            IBAN maskieren (sonst vollständig – die Auskunft geht an die Person selbst)
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={knopf} onClick={() => setVorschau(auskunft()?.text)}>
              Auskunft anzeigen
            </button>
            <button
              type="button"
              style={knopf}
              onClick={() => {
                const a = auskunft();
                if (a) dateiLaden(a.dateiname.replace(/\.json$/, '.txt'), a.text, 'text/plain');
              }}
            >
              Als Text laden
            </button>
            <button
              type="button"
              style={knopf}
              onClick={() => {
                const a = auskunft();
                if (a) dateiLaden(a.dateiname, a.json, 'application/json');
              }}
            >
              Als JSON laden
            </button>
          </div>
          {vorschau && (
            <pre
              style={{
                margin: 0,
                padding: 8,
                background: '#f6f8fa',
                overflow: 'auto',
                maxHeight: 400,
              }}
            >
              {vorschau}
            </pre>
          )}
        </>
      )}

      <Schreibschutz>
        {/* a new person starts the section anew: an open confirmation must not move to somebody else */}
        <SchwaerzenAbschnitt
          key={personId ?? 'keine'}
          b={b}
          {...(personId !== undefined ? { personId } : {})}
        />
      </Schreibschutz>

      <Schreibschutz>
        <h3 style={{ margin: '12px 0 0', fontSize: 16 }}>Löschkandidaten</h3>
        <p style={kasten}>{FRIST_HINWEIS}</p>
        <p style={{ margin: 0 }}>
          Frist: {frist} Jahre nach dem Austritt (einstellbar unter Einstellungen)
        </p>
        {kandidaten.fehler && <p role="alert">{kandidaten.fehler}</p>}
        <p style={{ margin: 0, color: '#57606a' }}>{kandidaten.liste.length} Personen</p>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <tbody>
            {kandidaten.liste.map((k) => (
              <tr key={k.personId} style={{ borderTop: '1px solid #d0d7de' }}>
                <td>{k.name}</td>
                <td>Austritt {datum(k.letzterAustritt)}</td>
                <td>
                  {bestaetigen === k.personId ? (
                    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                      <strong>
                        Wirklich anonymisieren? Name, Anschrift, Kontakte und Bankdaten werden
                        geleert; das Änderungsprotokoll behält die alten Werte.
                      </strong>
                      <button
                        type="button"
                        style={knopf}
                        onClick={() =>
                          ausfuehren('person.anonymisieren', k.personId, async () => {
                            const r = personAnonymisieren(b, neu, k.personId, urheber());
                            setBestaetigen(undefined);
                            if (personId === k.personId) setVorschau(undefined);
                            // NEU-B, R5B-1: the files go only once the anonymised stock is stored and,
                            // with the sync, accepted by the club (a failed write or a refused
                            // transaction brings the person back, with her files)
                            await uebernehmen(
                              r.bestand,
                              `Anonymisiert (${r.felder} Felder). ${r.hinweise.join(' ')}`,
                            );
                            dateienFreigeben(r.bestand, r.kennungenFreigeben, (f) =>
                              setMeldung(fehlerAus(f)),
                            );
                          })
                        }
                      >
                        Ja, anonymisieren
                      </button>
                      <button type="button" style={knopf} onClick={() => setBestaetigen(undefined)}>
                        Abbrechen
                      </button>
                    </span>
                  ) : (
                    <button type="button" style={knopf} onClick={() => setBestaetigen(k.personId)}>
                      Anonymisieren …
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Schreibschutz>

      <h3 style={{ margin: '12px 0 0', fontSize: 16 }}>Personen ohne Mitgliedschaft</h3>
      <p style={{ margin: 0, color: '#57606a' }}>
        Diese Personen nehmen an keiner Mitgliedschaft teil. Für sie läuft keine Frist, sie werden
        nie Löschkandidat. Bitte von Hand prüfen, ob ihre Daten noch gebraucht werden.
      </p>
      <p style={{ margin: 0, color: '#57606a' }}>{ohneTeilnahme.length} Personen</p>
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <tbody>
          {ohneTeilnahme.map((p) => (
            <tr key={p.personId} style={{ borderTop: '1px solid #d0d7de' }}>
              <td>{p.name}</td>
              <td>{p.gruende.join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
