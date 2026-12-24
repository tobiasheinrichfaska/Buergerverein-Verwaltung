import { Schreibschutz } from '../Schreibschutz';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { useMemo, useState } from 'react';
import { auswertungAusfuehren, type Tabelle } from '../../logic/auswertung/ausfuehren';
import { definitionPruefen } from '../../logic/auswertung/definition';
import {
  entwurfAusDefinition,
  entwurfGeaendert,
  entwurfZuDefinition,
  leererEntwurf,
  verschieben,
  type Entwurf,
  type EntwurfBedingung,
} from '../../logic/auswertung/entwurf';
import {
  OPERATOR_TEXT,
  OPERATOREN_JE_ART,
  QUELLEN,
  QUELLEN_TEXT,
  spalteFinden,
  spaltenDerQuelle,
  type Operator,
  type Quelle,
} from '../../logic/auswertung/katalog';
import {
  auswertungSpeichern,
  auswertungenAuflisten,
  auswertungsId,
} from '../../logic/auswertung/speicher';
import { VORLAGEN } from '../../logic/auswertung/vorlagen';
import { darf } from '../../logic/modell/bestand';
import { heute, jetzt } from '../../logic/zeit';
import { AuswertungVorschau } from '../AuswertungVorschau';
import { eingabe, knopf } from '../stile';
import { benutzerName } from '../benutzerName';
import { darfMitgliedOeffnen } from '../../logic/rechte/mitgliedOeffnen';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const GERAET = 'dieses-geraet';
const feldgruppe = {
  border: '1px solid #d0d7de',
  borderRadius: 6,
  padding: 10,
  margin: 0,
} as const;
const zeile = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;

/** Page „Konfigurator“: builds an evaluation (source, columns, filter, sort, grouping), previews and saves it. */
function KonfiguratorInnen() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [entwurf, setEntwurfRoh] = useState<Entwurf>(() => leererEntwurf('mitglieder'));
  /** The working copy as last loaded or saved: switching away from changes beyond it asks first. */
  const [basis, setBasis] = useState<Entwurf>(entwurf);
  /** Id of the saved evaluation being changed; none = a new one. */
  const [id, setId] = useState<string>();
  const [start, setStart] = useState('');
  const [tag, setTag] = useState(heute());
  const [vorschau, setVorschau] = useState<{ tabelle?: Tabelle; fehler?: string }>();
  const [meldung, setMeldung] = useState<Meldung>();

  const b = stand?.abbildung.bestand;
  const gespeichert = useMemo(() => (b ? auswertungenAuflisten(b, heute()) : []), [b]);
  const pruefung = useMemo(() => {
    try {
      return { definition: definitionPruefen(entwurfZuDefinition(entwurf)), fehler: undefined };
    } catch (e) {
      return { definition: undefined, fehler: e instanceof Error ? e.message : String(e) };
    }
  }, [entwurf]);

  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand || !b) return <p>Lade …</p>;

  // owner decision 28: the IBAN is offered only to who may read „Mitglieder“
  const ibanErlaubt = darfMitgliedOeffnen(b, benutzerName(), heute());
  const katalog = spaltenDerQuelle(entwurf.quelle).filter((s) => ibanErlaubt || s.id !== 'iban');
  const aendere = (teil: Partial<Entwurf>) => {
    setEntwurfRoh((e) => ({ ...e, ...teil }));
    setVorschau(undefined);
    setMeldung(undefined);
  };

  /** Replaces the working copy (a fresh start, a template, a saved one): asks before unsaved changes go. */
  const setEntwurf = (e: Entwurf) => {
    setEntwurfRoh(e);
    setBasis(e);
  };
  const verwerfenErlaubt = () =>
    !entwurfGeaendert(entwurf, basis) || bestaetigt(RUECKFRAGE.entwurfVerwerfen());

  const laden = (wahl: string) => {
    if (!verwerfenErlaubt()) return;
    setStart(wahl);
    setVorschau(undefined);
    setMeldung(undefined);
    if (wahl === '') {
      setId(undefined);
      setEntwurf(leererEntwurf(entwurf.quelle));
    } else if (wahl.startsWith('vorlage:')) {
      const v = VORLAGEN.find((x) => `vorlage:${x.id}` === wahl);
      const d = v?.definition?.(tag);
      if (d) {
        setId(undefined);
        setEntwurf(entwurfAusDefinition({ ...d, name: `${d.name} (Kopie)` }));
      }
    } else {
      const g = gespeichert.find((x) => x.id === wahl);
      if (g?.definition) {
        setId(g.id);
        setEntwurf(entwurfAusDefinition(g.definition));
      }
    }
  };

  const quelleWechseln = (q: Quelle) => {
    if (!verwerfenErlaubt()) return;
    setId(undefined);
    setStart('');
    setEntwurf({ ...leererEntwurf(q), name: entwurf.name });
    setVorschau(undefined);
    setMeldung(
      erfolg('Quelle gewechselt: Spalten, Filter, Sortierung und Gruppierung beginnen neu.'),
    );
  };

  const vorschauZeigen = () => {
    if (!pruefung.definition) return;
    try {
      setVorschau({
        tabelle: auswertungAusfuehren(b, pruefung.definition, tag, {
          ibanErlaubt: darfMitgliedOeffnen(b, benutzerName(), heute()),
        }),
      });
    } catch (e) {
      setVorschau({ fehler: e instanceof Error ? e.message : String(e) });
    }
  };

  const speichern = async () => {
    const d = pruefung.definition;
    if (!d) return;
    try {
      const ziel = id ?? auswertungsId(`app-${crypto.randomUUID()}`);
      if (!darf(benutzerName(), 'auswertung.definieren', ziel)) throw new Error('Nicht erlaubt');
      const neu = auswertungSpeichern(b, `app-${crypto.randomUUID()}`, ziel, d, heute(), {
        am: jetzt(),
        von: benutzerName(),
        geraet: GERAET,
      });
      await bestandSchreiben(neu);
      setBasis(entwurf);
      setId(ziel);
      setStart(ziel);
      setMeldung(
        erfolg(`„${d.name}“ gespeichert (gilt ab heute). Zu finden unter „Auswertungen“.`),
      );
    } catch (e) {
      setMeldung(fehlerAus(e));
    }
  };

  const gewaehlteIds = new Set(entwurf.spalten.map((s) => s.id));
  const frei = katalog.filter((s) => !gewaehlteIds.has(s.id));
  const zahlen = entwurf.spalten.filter((s) => {
    const a = spalteFinden(entwurf.quelle, s.id)?.art;
    return a === 'zahl' || a === 'betrag';
  });
  const nameVon = (sid: string) => spalteFinden(entwurf.quelle, sid)?.name ?? sid;

  const bedingungAendern = (i: number, teil: Partial<EntwurfBedingung>) =>
    aendere({ bedingungen: entwurf.bedingungen.map((c, j) => (j === i ? { ...c, ...teil } : c)) });

  const neueBedingung = (): EntwurfBedingung => {
    const erste = katalog[0];
    return { spalte: erste?.id ?? '', operator: 'gleich', wert: '', bis: '' };
  };

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Konfigurator</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}

      {/* Only what writes sits behind Schreibschutz; the preview below only reads and stays usable. */}
      <Schreibschutz>
        <div style={zeile}>
          <label>
            Ausgangspunkt{' '}
            <select style={eingabe} value={start} onChange={(e) => laden(e.target.value)}>
              <option value="">Neue Auswertung</option>
              <optgroup label="Gespeichert (ändern)">
                {gespeichert
                  .filter((g) => g.definition)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.definition?.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Vorlage (als Kopie)">
                {VORLAGEN.filter((v) => v.definition).map((v) => (
                  <option key={v.id} value={`vorlage:${v.id}`}>
                    {v.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>

        <div style={zeile}>
          <label>
            Name{' '}
            <input
              style={{ ...eingabe, minWidth: 220 }}
              value={entwurf.name}
              onChange={(e) => aendere({ name: e.target.value })}
            />
          </label>
          <label>
            Quelle{' '}
            <select
              style={eingabe}
              value={entwurf.quelle}
              onChange={(e) => quelleWechseln(e.target.value as Quelle)}
            >
              {QUELLEN.map((q) => (
                <option key={q} value={q}>
                  {QUELLEN_TEXT[q]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset style={feldgruppe}>
          <legend>Spalten</legend>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
            {entwurf.spalten.map((s, i) => (
              <li key={s.id}>
                <span style={zeile}>
                  <strong style={{ minWidth: 120 }}>{nameVon(s.id)}</strong>
                  <label>
                    Überschrift{' '}
                    <input
                      style={eingabe}
                      placeholder={nameVon(s.id)}
                      value={s.ueberschrift}
                      onChange={(e) =>
                        aendere({
                          spalten: entwurf.spalten.map((x, j) =>
                            j === i ? { ...x, ueberschrift: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    style={knopf}
                    disabled={i === 0}
                    aria-label={`${nameVon(s.id)} nach oben`}
                    onClick={() => aendere({ spalten: verschieben(entwurf.spalten, i, -1) })}
                  >
                    Nach oben
                  </button>
                  <button
                    type="button"
                    style={knopf}
                    disabled={i === entwurf.spalten.length - 1}
                    aria-label={`${nameVon(s.id)} nach unten`}
                    onClick={() => aendere({ spalten: verschieben(entwurf.spalten, i, 1) })}
                  >
                    Nach unten
                  </button>
                  <button
                    type="button"
                    style={knopf}
                    aria-label={`${nameVon(s.id)} entfernen`}
                    onClick={() => aendere({ spalten: entwurf.spalten.filter((_, j) => j !== i) })}
                  >
                    Entfernen
                  </button>
                </span>
              </li>
            ))}
          </ol>
          {frei.length > 0 && (
            <div style={{ ...zeile, marginTop: 8 }}>
              <label>
                Spalte hinzufügen{' '}
                <select
                  style={eingabe}
                  value=""
                  onChange={(e) => {
                    if (e.target.value)
                      aendere({
                        spalten: [...entwurf.spalten, { id: e.target.value, ueberschrift: '' }],
                      });
                  }}
                >
                  <option value="">– wählen –</option>
                  {frei.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </fieldset>

        <fieldset style={feldgruppe}>
          <legend>Filter</legend>
          {entwurf.bedingungen.length > 1 && (
            <label>
              Es müssen{' '}
              <select
                style={eingabe}
                value={entwurf.verknuepfung}
                onChange={(e) => aendere({ verknuepfung: e.target.value as 'und' | 'oder' })}
              >
                <option value="und">alle Bedingungen</option>
                <option value="oder">mindestens eine Bedingung</option>
              </select>{' '}
              zutreffen.
            </label>
          )}
          <ol style={{ margin: '6px 0', paddingLeft: 20, display: 'grid', gap: 6 }}>
            {entwurf.bedingungen.map((c, i) => {
              const sp = spalteFinden(entwurf.quelle, c.spalte);
              const operatoren: readonly Operator[] =
                c.operator === 'aktiv' ? ['aktiv'] : OPERATOREN_JE_ART[sp?.art ?? 'text'];
              const typ = sp?.art === 'datum' ? 'date' : 'text';
              const wo = `Bedingung ${i + 1}`;
              return (
                <li key={i}>
                  <span style={zeile}>
                    {entwurf.quelle === 'mitglieder' && (
                      <select
                        style={eingabe}
                        aria-label={`${wo} Spalte`}
                        value={c.operator === 'aktiv' ? '' : c.spalte}
                        onChange={(e) =>
                          e.target.value === ''
                            ? bedingungAendern(i, {
                                spalte: '',
                                operator: 'aktiv',
                                wert: '',
                                bis: '',
                              })
                            : bedingungAendern(i, {
                                spalte: e.target.value,
                                operator: 'gleich',
                                wert: '',
                                bis: '',
                              })
                        }
                      >
                        <option value="">Mitglied am Stichtag</option>
                        {katalog.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {entwurf.quelle !== 'mitglieder' && (
                      <select
                        style={eingabe}
                        aria-label={`${wo} Spalte`}
                        value={c.spalte}
                        onChange={(e) =>
                          bedingungAendern(i, {
                            spalte: e.target.value,
                            operator: 'gleich',
                            wert: '',
                            bis: '',
                          })
                        }
                      >
                        {katalog.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {c.operator !== 'aktiv' && (
                      <select
                        style={eingabe}
                        aria-label={`${wo} Vergleich`}
                        value={c.operator}
                        onChange={(e) =>
                          bedingungAendern(i, { operator: e.target.value as Operator })
                        }
                      >
                        {operatoren.map((o) => (
                          <option key={o} value={o}>
                            {OPERATOR_TEXT[o]}
                          </option>
                        ))}
                      </select>
                    )}
                    {c.operator === 'aktiv' && (
                      <label>
                        am Tag{' '}
                        <input
                          type="date"
                          style={eingabe}
                          aria-label={`${wo} Tag (leer = Stichtag)`}
                          value={c.wert}
                          onChange={(e) => bedingungAendern(i, { wert: e.target.value })}
                        />
                      </label>
                    )}
                    {c.operator !== 'aktiv' &&
                      c.operator !== 'leer' &&
                      c.operator !== 'nichtLeer' && (
                        <input
                          type={typ}
                          style={eingabe}
                          aria-label={`${wo} Wert`}
                          value={c.wert}
                          onChange={(e) => bedingungAendern(i, { wert: e.target.value })}
                        />
                      )}
                    {c.operator === 'zwischen' && (
                      <label>
                        bis{' '}
                        <input
                          type={typ}
                          style={eingabe}
                          aria-label={`${wo} bis`}
                          value={c.bis}
                          onChange={(e) => bedingungAendern(i, { bis: e.target.value })}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      style={knopf}
                      aria-label={`${wo} entfernen`}
                      onClick={() =>
                        aendere({ bedingungen: entwurf.bedingungen.filter((_, j) => j !== i) })
                      }
                    >
                      Entfernen
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            style={knopf}
            onClick={() => aendere({ bedingungen: [...entwurf.bedingungen, neueBedingung()] })}
          >
            Bedingung hinzufügen
          </button>
          <p style={{ margin: '6px 0 0', color: '#57606a' }}>
            Beträge in Euro (z. B. 12,50), Tage als Datum. Ohne Bedingung kommen alle Zeilen.
          </p>
        </fieldset>

        <fieldset style={feldgruppe}>
          <legend>Sortierung</legend>
          <ol style={{ margin: '0 0 6px', paddingLeft: 20, display: 'grid', gap: 6 }}>
            {entwurf.sortierung.map((k, i) => (
              <li key={i}>
                <span style={zeile}>
                  <select
                    style={eingabe}
                    aria-label={`Sortierschlüssel ${i + 1} Spalte`}
                    value={k.spalte}
                    onChange={(e) =>
                      aendere({
                        sortierung: entwurf.sortierung.map((x, j) =>
                          j === i ? { ...x, spalte: e.target.value } : x,
                        ),
                      })
                    }
                  >
                    {katalog.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    style={eingabe}
                    aria-label={`Sortierschlüssel ${i + 1} Richtung`}
                    value={k.richtung}
                    onChange={(e) =>
                      aendere({
                        sortierung: entwurf.sortierung.map((x, j) =>
                          j === i ? { ...x, richtung: e.target.value as 'auf' | 'ab' } : x,
                        ),
                      })
                    }
                  >
                    <option value="auf">aufsteigend</option>
                    <option value="ab">absteigend</option>
                  </select>
                  <button
                    type="button"
                    style={knopf}
                    disabled={i === 0}
                    aria-label={`Sortierschlüssel ${i + 1} nach oben`}
                    onClick={() => aendere({ sortierung: verschieben(entwurf.sortierung, i, -1) })}
                  >
                    Nach oben
                  </button>
                  <button
                    type="button"
                    style={knopf}
                    disabled={i === entwurf.sortierung.length - 1}
                    aria-label={`Sortierschlüssel ${i + 1} nach unten`}
                    onClick={() => aendere({ sortierung: verschieben(entwurf.sortierung, i, 1) })}
                  >
                    Nach unten
                  </button>
                  <button
                    type="button"
                    style={knopf}
                    aria-label={`Sortierschlüssel ${i + 1} entfernen`}
                    onClick={() =>
                      aendere({ sortierung: entwurf.sortierung.filter((_, j) => j !== i) })
                    }
                  >
                    Entfernen
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <button
            type="button"
            style={knopf}
            onClick={() => {
              const unbenutzt = katalog.find(
                (s) => !entwurf.sortierung.some((k) => k.spalte === s.id),
              );
              if (unbenutzt)
                aendere({
                  sortierung: [...entwurf.sortierung, { spalte: unbenutzt.id, richtung: 'auf' }],
                });
            }}
            disabled={entwurf.sortierung.length >= 5 || entwurf.sortierung.length >= katalog.length}
          >
            Sortierschlüssel hinzufügen
          </button>
        </fieldset>

        <fieldset style={feldgruppe}>
          <legend>Gruppierung und Summen</legend>
          <div style={zeile}>
            <label>
              Gruppieren nach{' '}
              <select
                style={eingabe}
                value={entwurf.gruppe}
                onChange={(e) => aendere({ gruppe: e.target.value })}
              >
                <option value="">keine Gruppierung</option>
                {katalog.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {zahlen.length > 0 ? (
            <div role="group" aria-label="Summen bilden über" style={{ ...zeile, marginTop: 8 }}>
              <span>Summen bilden über:</span>
              {zahlen.map((s) => (
                <label key={s.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={entwurf.summen.includes(s.id)}
                    onChange={(e) =>
                      aendere({
                        summen: e.target.checked
                          ? [...entwurf.summen, s.id]
                          : entwurf.summen.filter((x) => x !== s.id),
                      })
                    }
                  />
                  {nameVon(s.id)}
                </label>
              ))}
            </div>
          ) : (
            <p style={{ margin: '6px 0 0', color: '#57606a' }}>
              Summen gibt es für Zahlen- und Betragsspalten, sobald eine als Spalte gewählt ist.
            </p>
          )}
        </fieldset>

        {pruefung.fehler && (
          <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
            {pruefung.fehler}
          </p>
        )}
        <div style={zeile}>
          <label>
            Stichtag für die Vorschau{' '}
            <input
              type="date"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              style={eingabe}
            />
          </label>
          <button
            type="button"
            style={knopf}
            disabled={!pruefung.definition}
            onClick={vorschauZeigen}
          >
            Vorschau
          </button>
          <button type="button" style={knopf} disabled={!pruefung.definition} onClick={speichern}>
            {id ? 'Änderungen speichern' : 'Speichern'}
          </button>
        </div>
        {meldung && (
          <p role={rolle(meldung)} style={{ margin: 0, color: farbe(meldung) }}>
            {meldung.text}
          </p>
        )}
      </Schreibschutz>
      {vorschau?.fehler && <p role="alert">{vorschau.fehler}</p>}
      {vorschau?.tabelle && <AuswertungVorschau tabelle={vorschau.tabelle} />}
    </section>
  );
}

export function Konfigurator() {
  return <KonfiguratorInnen />;
}
