import { useEffect, useMemo, useState } from 'react';
import { ersteN } from '../abgeschnitten';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { mitgliederliste } from '../../logic/ansichten/mitgliederliste';
import { megabyte, WARNSCHWELLE_BYTES } from '../../logic/dokumente/datei';
import {
  artBeenden,
  artBezeichnung,
  artHinzufuegen,
  artenAm,
  dokumentEntfernen,
  dokumentUmbenennen,
  dokumentliste,
  aufraeumbareKennungen,
} from '../../logic/dokumente/dokumente';
import { darf } from '../../logic/modell/bestand';
import type { Bestand } from '../../logic/modell/typen';
import { tagDavor } from '../../logic/modell/bearbeiten';
import { heute, jetzt } from '../../logic/zeit';
import { GesperrtFehler, idbKasten } from '../../io/ablage';
import { abgleichBeobachten, abgleichMaschine } from '../../io/abgleich/aktion';
import type { Maschine } from '../../io/abgleich/maschine';
import {
  belegung,
  dateiAnbieten,
  dateiLoeschen,
  gespeicherteKennungen,
  type Belegung,
} from '../../io/dokumentablage';
import {
  cacheAnheften,
  cacheGrenzeSetzen,
  cacheLeeren,
  cacheLoeschen,
  cacheUebersicht,
  dokumentHolen,
} from '../../io/dokumentcache';
import { aktuelleQuelle } from '../../io/dokumentquelle';
import { grenzeBytes, type CacheUebersicht } from '../../logic/dokumente/cache';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';

const GERAET = 'dieses-geraet';
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '4px 10px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const datumDe = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '–');

/** Page „Dokumente“: list and search, open, rename, remove, document types, space used. */
export function Dokumente() {
  const { stand, bestandSchreiben, fehler, beispiel, unlesbar } = useBestand();
  const kasten = useMemo(() => idbKasten(), []);
  const [suche, setSuche] = useState('');
  const [personId, setPersonId] = useState('');
  const [art, setArt] = useState('');
  const [mitEntfernten, setMitEntfernten] = useState(false);
  const [belegt, setBelegt] = useState<Belegung>();
  const [vorhanden, setVorhanden] = useState<ReadonlySet<string>>(new Set());
  const [cache, setCache] = useState<CacheUebersicht>();
  const [geholt, setGeholt] = useState<ReadonlySet<string>>(new Set()); // being fetched now
  const [umbenennen, setUmbenennen] = useState<{ id: string; name: string }>();
  const [neueArt, setNeueArt] = useState('');
  const [meldung, setMeldung] = useState<string>();
  const b = stand?.abbildung.bestand;
  const tag = heute();

  const [nochmal, setNochmal] = useState(0);
  const neuLesen = () => setNochmal((n) => n + 1);
  // R6-1: with the sync, the stock the club confirmed (without the own pending changes); read again when
  // the machine reports a change or the sync is switched
  const [bestaetigtStand, setBestaetigtStand] = useState<{ bestaetigt: Bestand | undefined }>();
  useEffect(() => {
    let weg = false;
    let ab: (() => void) | undefined;
    const lesen = () => {
      const m = abgleichMaschine();
      ab?.();
      ab = undefined;
      if (!m) return setBestaetigtStand(undefined);
      setBestaetigtStand({ bestaetigt: undefined });
      ab = m.beobachten(() => void holen(m));
      void holen(m);
    };
    const holen = async (m: Maschine) => {
      try {
        const { bestand } = await m.bestaetigt();
        if (!weg && abgleichMaschine() === m) setBestaetigtStand({ bestaetigt: bestand });
      } catch {
        if (!weg) setBestaetigtStand({ bestaetigt: undefined }); // not known: nothing is offered
      }
    };
    const aus = abgleichBeobachten(lesen);
    lesen();
    return () => {
      weg = true;
      aus();
      ab?.();
    };
  }, []);
  useEffect(() => {
    let weg = false;
    void (async () => {
      try {
        const bel = await belegung(kasten);
        const ks = await gespeicherteKennungen(kasten);
        const cu = await cacheUebersicht(kasten);
        if (weg) return;
        setCache(cu);
        setBelegt(bel);
        setVorhanden(new Set(ks));
      } catch (e) {
        if (!weg) setMeldung(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      weg = true;
    };
  }, [kasten, nochmal]);

  const personen = useMemo(() => {
    if (!b) return [];
    const m = new Map<string, string>();
    for (const z of mitgliederliste(b, tag)) m.set(z.personId, `${z.nachname}, ${z.vorname}`);
    return [...m].sort((x, y) => x[1].localeCompare(y[1], 'de'));
  }, [b, tag]);
  const namen = useMemo(() => new Map(personen), [personen]);
  const zeilen = useMemo(
    () =>
      b
        ? dokumentliste(b, tag, {
            suche,
            mitEntfernten,
            ...(personId ? { personId } : {}),
            ...(art ? { art } : {}),
          })
        : [],
    [b, tag, suche, mitEntfernten, personId, art],
  );
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const neu = () => crypto.randomUUID();
  const ausfuehren = async (
    aktion: string,
    bau: (alt: Bestand) => Bestand,
    danach?: () => void,
  ) => {
    try {
      if (!darf(benutzerName(), aktion)) throw new Error('Nicht erlaubt');
      await bestandSchreiben(bau);
      setMeldung(undefined);
      danach?.();
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : String(e));
    }
  };
  const fehlerText = (e: unknown) => (e instanceof Error ? e.message : String(e));
  // the content comes from this device when it is there and unchanged, else from the server
  const oeffnen = async (kennung: string, name: string, typ: string) => {
    setGeholt((g) => new Set(g).add(kennung));
    try {
      const inhalt = await dokumentHolen(kasten, aktuelleQuelle(), kennung);
      dateiAnbieten(name, inhalt, typ);
      setMeldung(undefined);
    } catch (e) {
      setMeldung(
        e instanceof GesperrtFehler
          ? 'Der Inhalt kann nicht gelesen werden (gesperrt – bitte neu anmelden).'
          : `Das Dokument konnte nicht geholt werden: ${fehlerText(e)}`,
      );
    } finally {
      setGeholt((g) => {
        const n = new Set(g);
        n.delete(kennung);
        return n;
      });
      neuLesen();
    }
  };
  // only the copy on this device; the document stays in the stock and on the server
  const vonGeraetLoeschen = async (kennung: string) => {
    try {
      await cacheLoeschen(kasten, kennung, { quelle: aktuelleQuelle() });
      setMeldung(undefined);
    } catch (e) {
      setMeldung(`Nicht gelöscht: ${fehlerText(e)}`);
    } finally {
      neuLesen();
    }
  };
  const cacheLeerenKlick = async () => {
    if (!window.confirm('Alle zwischengespeicherten Dokumente von diesem Gerät löschen?')) return;
    try {
      const n = await cacheLeeren(kasten);
      setMeldung(`${n} Dokumente von diesem Gerät gelöscht.`);
    } catch (e) {
      setMeldung(`Nicht gelöscht: ${fehlerText(e)}`);
    } finally {
      neuLesen();
    }
  };
  const grenzeAendern = async (mb: number) => {
    try {
      await cacheGrenzeSetzen(kasten, grenzeBytes(mb));
      setMeldung(undefined);
    } catch (e) {
      setMeldung(fehlerText(e));
    } finally {
      neuLesen();
    }
  };
  const anheften = async (kennung: string, fest: boolean) => {
    try {
      await cacheAnheften(kasten, kennung, fest);
    } catch (e) {
      setMeldung(fehlerText(e));
    } finally {
      neuLesen();
    }
  };
  const arten = artenAm(b, tag);
  const verwaist = aufraeumbareKennungen(b, tag, vorhanden, {
    beispiel,
    unlesbar,
    abgleich: bestaetigtStand,
  });
  const inhaltLoeschen = async () => {
    if (
      !window.confirm(
        `Inhalt von ${verwaist.length} entfernten Dokumenten auf diesem Gerät löschen? Die Einträge im Verlauf bleiben.`,
      )
    )
      return;
    try {
      if (!darf(benutzerName(), 'dokument-inhalt-loeschen')) throw new Error('Nicht erlaubt');
      // decided again right before deleting: the club may have answered since the page was drawn
      const m = abgleichMaschine();
      const frei = aufraeumbareKennungen(b, tag, verwaist, {
        beispiel,
        unlesbar,
        abgleich: m ? { bestaetigt: (await m.bestaetigt()).bestand } : undefined,
      });
      for (const k of frei) await dateiLoeschen(kasten, k);
      setMeldung(
        frei.length < verwaist.length
          ? `${verwaist.length - frei.length} Dateien bleiben: Der Verein hat das Entfernen ihrer Dokumente noch nicht bestätigt.`
          : undefined,
      );
    } catch (e) {
      setMeldung(
        e instanceof GesperrtFehler
          ? e.message
          : `Der Inhalt konnte nicht gelöscht werden: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      neuLesen();
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Dokumente</h2>
      <SpeicherHinweis />
      {belegt && (
        <p
          role={belegt.stand === 'warnung' ? 'alert' : undefined}
          style={{
            margin: 0,
            padding: 8,
            borderRadius: 6,
            background: belegt.stand === 'warnung' ? '#fff8c5' : '#f6f8fa',
          }}
        >
          Auf diesem Gerät: {belegt.anzahl} Dateien, zusammen {megabyte(belegt.bytes)}.
          {belegt.stand === 'warnung' &&
            ` Das ist ab ${megabyte(WARNSCHWELLE_BYTES)} viel – bitte Altes aufräumen oder den Speicherplatz des Geräts prüfen.`}
        </p>
      )}
      {cache && (
        <div
          style={{ padding: 8, borderRadius: 6, background: '#f6f8fa', display: 'grid', gap: 6 }}
        >
          <span>
            Zwischenspeicher: {cache.temporaer.anzahl} vom Server geholte Dokumente (
            {megabyte(cache.temporaer.bytes)}), dazu {cache.fest.anzahl} fest auf diesem Gerät (
            {megabyte(cache.fest.bytes)}). Grenze {megabyte(cache.grenze)}, frei{' '}
            {megabyte(cache.freiBytes)}.
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label>
              Grenze{' '}
              <select
                style={eingabe}
                aria-label="Grenze des Zwischenspeichers"
                value={String(Math.round(cache.grenze / (1024 * 1024)))}
                onChange={(e) => void grenzeAendern(Number(e.target.value))}
              >
                {[...new Set([50, 100, 200, 500, 1000, Math.round(cache.grenze / (1024 * 1024))])]
                  .sort((x, y) => x - y)
                  .map((mb) => (
                    <option key={mb} value={mb}>
                      {mb} MB
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              style={knopf}
              disabled={cache.temporaer.anzahl === 0}
              onClick={() => void cacheLeerenKlick()}
            >
              Cache leeren
            </button>
          </div>
        </div>
      )}
      {belegt && verwaist.length > 0 && (
        <Schreibschutz>
          <div>
            <button type="button" style={knopf} onClick={() => void inhaltLoeschen()}>
              Inhalt entfernter Dokumente löschen ({verwaist.length})
            </button>
          </div>
        </Schreibschutz>
      )}
      {meldung && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {meldung}
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          style={eingabe}
          placeholder="Suche im Namen"
          aria-label="Suche im Namen"
          value={suche}
          onChange={(e) => setSuche(e.target.value)}
        />
        <select
          style={eingabe}
          aria-label="Person"
          value={personId}
          onChange={(e) => setPersonId(e.target.value)}
        >
          <option value="">Alle Personen</option>
          {personen.map(([id, n]) => (
            <option key={id} value={id}>
              {n}
            </option>
          ))}
        </select>
        <select
          style={eingabe}
          aria-label="Art"
          value={art}
          onChange={(e) => setArt(e.target.value)}
        >
          <option value="">Alle Arten</option>
          {[...new Set([...arten, ...zeilen.map((z) => z.art)])].map((a) => (
            <option key={a} value={a}>
              {artBezeichnung(a)}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={mitEntfernten}
            onChange={(e) => setMitEntfernten(e.target.checked)}
          />{' '}
          auch entfernte
        </label>
      </div>
      <p style={{ margin: 0 }}>{zeilen.length} Dokumente</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {ersteN(zeilen, 300).zeigen.map((z) => {
          const kennung = z.kennung;
          const da = kennung !== undefined && vorhanden.has(kennung);
          return (
            <li
              key={z.id}
              style={{
                border: '1px solid #d0d7de',
                borderRadius: 8,
                padding: '8px 10px',
                opacity: z.entfernt ? 0.6 : 1,
              }}
            >
              <div style={{ fontWeight: 600 }}>
                {umbenennen?.id === z.id ? (
                  <input
                    style={eingabe}
                    aria-label="Neuer Name"
                    value={umbenennen.name}
                    onChange={(e) => setUmbenennen({ id: z.id, name: e.target.value })}
                  />
                ) : (
                  z.name
                )}
                {z.entfernt ? ' (entfernt)' : ''}
              </div>
              <div style={{ fontSize: 13, color: '#57606a' }}>
                {z.artText} · {datumDe(z.datum)} ·{' '}
                {namen.get(z.personId) ?? 'Person nicht in der Liste'}
                {z.groesse !== undefined ? ` · ${megabyte(z.groesse)}` : ''}
                {!z.inhaltVorgesehen && ' · Inhalt nicht vorhanden (nur Name aus SPG)'}
                {z.inhaltVorgesehen &&
                  ` · ${kennung !== undefined && geholt.has(kennung) ? 'wird geholt …' : da ? 'liegt hier' : 'liegt nicht auf diesem Gerät'}`}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {kennung !== undefined && (
                  <button
                    type="button"
                    style={knopf}
                    disabled={geholt.has(kennung)}
                    onClick={() =>
                      void oeffnen(kennung, z.name, z.medientyp ?? 'application/octet-stream')
                    }
                  >
                    {da ? 'Öffnen' : 'Holen und öffnen'}
                  </button>
                )}
                {kennung !== undefined && da && (
                  <button
                    type="button"
                    style={knopf}
                    title="Löscht nur die Kopie auf diesem Gerät; der Eintrag bleibt im Bestand"
                    onClick={() => void vonGeraetLoeschen(kennung)}
                  >
                    Von diesem Gerät löschen
                  </button>
                )}
                {kennung !== undefined && da && (
                  <button
                    type="button"
                    style={knopf}
                    onClick={() => void anheften(kennung, true)}
                    title="Beim Aufräumen des Zwischenspeichers nicht entfernen"
                  >
                    Auf diesem Gerät behalten
                  </button>
                )}
                <Schreibschutz>
                  {!z.entfernt &&
                    (umbenennen?.id === z.id ? (
                      <>
                        <button
                          type="button"
                          style={knopf}
                          onClick={() =>
                            ausfuehren(
                              'dokument-aendern',
                              (alt) => dokumentUmbenennen(alt, neu, z.id, umbenennen.name, wer()),
                              () => setUmbenennen(undefined),
                            )
                          }
                        >
                          Namen speichern
                        </button>
                        <button
                          type="button"
                          style={knopf}
                          onClick={() => setUmbenennen(undefined)}
                        >
                          Abbrechen
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        style={knopf}
                        onClick={() => setUmbenennen({ id: z.id, name: z.name })}
                      >
                        Umbenennen
                      </button>
                    ))}
                  {!z.entfernt && (
                    <button
                      type="button"
                      style={knopf}
                      title="Das Dokument verschwindet aus der Liste; der Eintrag bleibt im Verlauf"
                      onClick={() => {
                        if (window.confirm(`„${z.name}“ entfernen?`))
                          ausfuehren('dokument-entfernen', (alt) =>
                            dokumentEntfernen(alt, neu, z.id, tagDavor(tag), wer()),
                          );
                      }}
                    >
                      Entfernen
                    </button>
                  )}
                </Schreibschutz>
              </div>
            </li>
          );
        })}
      </ul>
      {ersteN(zeilen, 300, 'Bitte mit der Suche oder den Filtern eingrenzen.').mehr && (
        <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
          {ersteN(zeilen, 300, 'Bitte mit der Suche oder den Filtern eingrenzen.').mehr}
        </p>
      )}
      <div
        style={{
          padding: 8,
          border: '1px solid #d0d7de',
          borderRadius: 8,
          display: 'grid',
          gap: 6,
        }}
      >
        <strong>Dokumentarten</strong>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {arten.map((a) => (
            <li key={a}>
              {artBezeichnung(a)}{' '}
              <Schreibschutz>
                <button
                  type="button"
                  style={knopf}
                  onClick={() =>
                    bestaetigt(RUECKFRAGE.dokumentartBeenden(artBezeichnung(a), tagDavor(tag))) &&
                    ausfuehren('dokumentart-aendern', (alt) =>
                      artBeenden(alt, neu, a, tagDavor(tag), wer()),
                    )
                  }
                >
                  nicht mehr anbieten
                </button>
              </Schreibschutz>
            </li>
          ))}
        </ul>
        <Schreibschutz>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              style={eingabe}
              aria-label="Neue Dokumentart"
              placeholder="Neue Art, z. B. Protokoll"
              value={neueArt}
              onChange={(e) => setNeueArt(e.target.value)}
            />
            <button
              type="button"
              style={knopf}
              onClick={() =>
                ausfuehren(
                  'dokumentart-aendern',
                  (alt) => artHinzufuegen(alt, neu, neueArt, tag, wer()),
                  () => setNeueArt(''),
                )
              }
            >
              Art hinzufügen
            </button>
          </div>
        </Schreibschutz>
      </div>
    </section>
  );
}
