import { Schreibschutz } from '../Schreibschutz';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { useEffect, useRef, useState } from 'react';
import {
  alsBearbeitung,
  bearbeitungAnwenden,
  vorschlagBefunde,
  vorschlagsListe,
  type VorschlagBearbeitung,
  type VorschlagZeile,
} from '../../logic/abgleich/vorschlaege';
import { istDatumsfeld } from '../../logic/ansichten/mitgliedDetail';
import {
  darf,
  vorschlagBestaetigen,
  vorschlagPruefen,
  vorschlagVerwerfen,
} from '../../logic/modell/bestand';
import type { Bestand, Eintrag, Feld, Wert } from '../../logic/modell/typen';
import { heute, jetzt } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { benutzerName } from '../benutzerName';
import { MeineAenderungen } from '../MeineAenderungen';
import { abgleichMaschine, aktionAusfuehren, laufNeuUebernehmen } from '../../io/abgleich/aktion';
import { ServerFehler } from '../../io/server/client';
import { empfaengerAus } from '../../io/abgleich/vorschlaege';
import { useAbgleich } from '../abgleichKontext';

const GERAET = 'dieses-geraet';
const datum = (t: string | undefined) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '';
const zeigen = (w: Wert) =>
  w === null ? '–' : typeof w === 'boolean' ? (w ? 'ja' : 'nein') : String(w);
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;

const gilt = (e: Eintrag) =>
  e.gueltigAb || e.gueltigBis
    ? `gilt ${e.gueltigAb ? `ab ${datum(e.gueltigAb)}` : ''}${e.gueltigAb && e.gueltigBis ? ' ' : ''}${e.gueltigBis ? `bis ${datum(e.gueltigBis)}` : ''}`
    : 'Gültigkeit unbekannt';

function Liste({ titel, feld, hinweis }: { titel: string; feld: Feld; hinweis?: string }) {
  return (
    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
      <div style={{ fontWeight: 600 }}>{titel}</div>
      {hinweis && <div style={{ color: '#9a6700', fontSize: 13 }}>{hinweis}</div>}
      {feld.length === 0 ? (
        <div style={{ color: '#57606a' }}>(noch kein Eintrag)</div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {feld.map((e, i) => (
            <li key={i}>
              <strong>{zeigen(e.wert)}</strong>
              <div style={{ fontSize: 12, color: '#57606a' }}>{gilt(e)}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** With the sync a decision is a transaction of its own (kind „entscheidung“): the author of the proposal decides it. */
type Entscheidung =
  | { art: 'bestaetigen'; vorschlagId: string; bearbeitet: Feld; grund?: string }
  | { art: 'verwerfen'; vorschlagId: string; gruppe: boolean }
  | { art: 'neu-berechnen'; vorgang: string; laufGrund: string };
type Entscheiden = (e: Entscheidung) => Promise<void>;

type Bearbeitung = VorschlagBearbeitung;

/**
 * A proposal of a transaction whose objects were not created (a whole fee run that became a proposal): one
 * row per transaction with the reason; it can only be refused here (taking it over means calculating anew).
 */
function VorgangsZeile({
  b,
  z,
  onAendern,
  onEntscheiden,
}: {
  b: Bestand;
  z: VorschlagZeile;
  onAendern: (neu: Bestand) => Promise<void>;
  onEntscheiden: Entscheiden | undefined;
}) {
  const [fehler, setFehler] = useState<string>();
  const verwerfen = async () => {
    if (!bestaetigt(RUECKFRAGE.vorgangVerwerfen(z.vorgang))) return;
    if (onEntscheiden) {
      onEntscheiden({ art: 'verwerfen', vorschlagId: z.id, gruppe: true }).then(
        () => setFehler(undefined),
        (e: unknown) => setFehler(e instanceof Error ? e.message : String(e)),
      );
      return;
    }
    try {
      let neu = b;
      for (const a of b.protokoll)
        if (a.status === 'vorschlag' && a.vorgang === z.vorgang)
          neu = vorschlagVerwerfen(neu, a.id, { am: jetzt(), von: benutzerName(), geraet: GERAET });
      await onAendern(neu);
      setFehler(undefined);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <li style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8, listStyle: 'none' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <strong>Vorgang {z.vorgang}</strong>
        <span>
          · {z.gruppeAnzahl} Änderung{z.gruppeAnzahl === 1 ? '' : 'en'}, nur als Ganzes
        </span>
        <span style={{ color: '#57606a' }}>
          · von {z.wer}
          {z.geraet ? ` (${z.geraet})` : ''}, {datum(z.am.slice(0, 10))} {z.am.slice(11, 16)}
        </span>
        {z.konfliktGrund !== '' && (
          <span style={{ color: '#9a6700', fontSize: 13 }}>· Grund: {z.konfliktGrund}</span>
        )}
        {onEntscheiden && z.laufGrund !== undefined && (
          <button
            type="button"
            style={{ ...knopf, marginLeft: 'auto' }}
            aria-label={`Neu berechnen und übernehmen: Vorgang ${z.vorgang}`}
            onClick={() =>
              onEntscheiden({
                art: 'neu-berechnen',
                vorgang: z.vorgang,
                laufGrund: z.laufGrund ?? '',
              }).then(
                () => setFehler(undefined),
                (e: unknown) => setFehler(e instanceof Error ? e.message : String(e)),
              )
            }
          >
            Neu berechnen und übernehmen
          </button>
        )}
        <button
          type="button"
          style={{ ...knopf, marginLeft: z.laufGrund !== undefined && onEntscheiden ? 0 : 'auto' }}
          aria-label={`Verwerfen: Vorgang ${z.vorgang}`}
          onClick={verwerfen}
        >
          Verwerfen
        </button>
      </div>
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
    </li>
  );
}

/** One proposal: before / now / proposed, the proposed list editable, then take or refuse. */
function VorschlagMitObjekt({
  b,
  z,
  onAendern,
  onEntscheiden,
}: {
  b: Bestand;
  z: VorschlagZeile;
  onAendern: (neu: Bestand) => Promise<void>;
  onEntscheiden: Entscheiden | undefined;
}) {
  const [offen, setOffen] = useState(false);
  const [trotzdem, setTrotzdem] = useState(false);
  const p = vorschlagPruefen(b, z.id);
  const [werte, setWerte] = useState<Bearbeitung[]>(() => alsBearbeitung(p.vorgeschlagen));
  const [fehler, setFehler] = useState<string>();
  const datumsfeld = istDatumsfeld(z.feld);

  // UI-11: a half-typed date must not throw while rendering; it locks „Übernehmen“ and is shown instead
  const bearbeitung = bearbeitungAnwenden(
    p.vorgeschlagen,
    werte,
    { am: jetzt(), von: benutzerName(), geraet: GERAET },
    z.feld,
  );
  const eingabeFehler = 'fehler' in bearbeitung ? bearbeitung.fehler : undefined;
  const bearbeitetesFeld = (): Feld => ('feld' in bearbeitung ? bearbeitung.feld : p.vorgeschlagen);
  const versuch = async (tu: () => Bestand) => {
    try {
      await onAendern(tu());
      setFehler(undefined);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  // with the sync the decision goes through the machine (a transaction), else directly on the stock
  const entscheide = (e: Entscheidung, direkt: () => Bestand) => {
    if (!onEntscheiden) return versuch(direkt);
    onEntscheiden(e).then(
      () => setFehler(undefined),
      (x: unknown) => setFehler(x instanceof Error ? x.message : String(x)),
    );
  };
  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  // the checks of single values, as for a typed value: a device's signature does not make a content right
  const befunde =
    offen && eingabeFehler === undefined
      ? vorschlagBefunde(b, z.id, heute(), bearbeitetesFeld())
      : [];
  const fehlerBefunde = befunde.filter((x) => x.art === 'fehler');
  const sperrt = fehlerBefunde.length > 0 && !trotzdem;

  return (
    <li style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8, listStyle: 'none' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <strong>{z.objektName}</strong>
        <span>· {z.feldName}</span>
        <span style={{ color: '#57606a' }}>
          ·{' '}
          {z.absenderGeprueft
            ? 'Gerät bestätigt, laut Datei von'
            : 'laut Datei, nicht geprüft, von'}{' '}
          {z.wer}
          {z.geraet ? ` (${z.geraet})` : ''}, {datum(z.am.slice(0, 10))} {z.am.slice(11, 16)}
        </span>
        <span style={{ color: z.absenderGeprueft ? '#1a7f37' : '#9a6700', fontSize: 13 }}>
          · {z.echtheit}
        </span>
        {z.inzwischenGeaendert && <span style={{ color: '#9a6700' }}>· inzwischen geändert</span>}
        {z.konfliktGrund !== '' && (
          <span style={{ color: '#9a6700', fontSize: 13 }}>· Grund: {z.konfliktGrund}</span>
        )}
        {z.gruppe && (
          <span style={{ color: '#9a6700', fontSize: 13 }}>
            · gehört zu einem Vorgang mit {z.gruppeAnzahl} Änderungen, wird nur als Ganzes
            entschieden
          </span>
        )}
        <button
          type="button"
          style={{ ...knopf, marginLeft: 'auto' }}
          aria-expanded={offen}
          aria-label={`${offen ? 'Schließen' : 'Prüfen'}: ${z.objektName}, ${z.feldName}`}
          onClick={() => setOffen(!offen)}
        >
          {offen ? 'Schließen' : 'Prüfen'}
        </button>
      </div>
      {offen && (
        <div style={{ display: 'grid', gap: 10, paddingTop: 8 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Liste titel="Vorher (wie das Gerät es kannte)" feld={p.vorher} />
            <Liste
              titel="Jetzt (hier)"
              feld={p.jetzt}
              {...(p.inzwischenGeaendert
                ? { hinweis: 'Inzwischen geändert – bitte genau prüfen.' }
                : {})}
            />
          </div>
          <fieldset
            style={{ border: '1px solid #d0d7de', borderRadius: 8, display: 'grid', gap: 6 }}
          >
            <legend>Vorgeschlagen (bearbeitbar)</legend>
            {werte.length === 0 && <span style={{ color: '#57606a' }}>(leere Liste)</span>}
            {werte.map((w, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <label>
                  Wert{' '}
                  <input
                    type={datumsfeld ? 'date' : 'text'}
                    style={eingabe}
                    value={w.wert}
                    onChange={(e) =>
                      setWerte(werte.map((x, j) => (j === i ? { ...x, wert: e.target.value } : x)))
                    }
                  />
                </label>
                <label>
                  gilt ab{' '}
                  <input
                    type="date"
                    style={eingabe}
                    value={w.ab}
                    onChange={(e) =>
                      setWerte(werte.map((x, j) => (j === i ? { ...x, ab: e.target.value } : x)))
                    }
                  />
                </label>
                <label>
                  gilt bis{' '}
                  <input
                    type="date"
                    style={eingabe}
                    value={w.bis}
                    onChange={(e) =>
                      setWerte(werte.map((x, j) => (j === i ? { ...x, bis: e.target.value } : x)))
                    }
                  />
                </label>
              </div>
            ))}
          </fieldset>
          {befunde.length > 0 && (
            <ul role="status" style={{ margin: 0, paddingLeft: 18 }}>
              {befunde.map((x, i) => (
                <li
                  key={`${x.wert}-${i}`}
                  style={{ color: x.art === 'fehler' ? '#cf222e' : '#9a6700' }}
                >
                  {x.art === 'fehler' ? 'Fehler' : 'Hinweis'}: „{x.wert}“: {x.meldung}
                </li>
              ))}
            </ul>
          )}
          {fehlerBefunde.length > 0 && (
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={trotzdem}
                onChange={(e) => setTrotzdem(e.target.checked)}
              />
              Der Wert ist laut Prüfung falsch – trotzdem übernehmen (wird im Grund vermerkt)
            </label>
          )}
          {fehler && (
            <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
              {fehler}
            </p>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              disabled={sperrt || z.gruppe || eingabeFehler !== undefined}
              aria-label={`Übernehmen: ${z.objektName}, ${z.feldName}`}
              aria-describedby={sperrt ? `sperre-${z.id}` : undefined}
              onClick={() =>
                entscheide(
                  {
                    art: 'bestaetigen',
                    vorschlagId: z.id,
                    bearbeitet: bearbeitetesFeld(),
                    ...(fehlerBefunde.length > 0
                      ? {
                          grund: `Prüfwarnung bewusst übernommen: ${fehlerBefunde.map((x) => `${x.wert} (${x.meldung})`).join('; ')}`,
                        }
                      : {}),
                  },
                  () =>
                    vorschlagBestaetigen(
                      b,
                      z.id,
                      `app-${crypto.randomUUID()}`,
                      {
                        ...wer(),
                        ...(fehlerBefunde.length > 0
                          ? {
                              grund: `Prüfwarnung bewusst übernommen: ${fehlerBefunde.map((x) => `${x.wert} (${x.meldung})`).join('; ')}`,
                            }
                          : {}),
                      },
                      bearbeitetesFeld(),
                    ),
                )
              }
            >
              Übernehmen
            </button>
            <button
              type="button"
              style={knopf}
              aria-label={`Verwerfen: ${z.objektName}, ${z.feldName}`}
              onClick={() =>
                bestaetigt(RUECKFRAGE.vorschlagVerwerfen(z.objektName, z.feldName)) &&
                entscheide({ art: 'verwerfen', vorschlagId: z.id, gruppe: z.gruppe }, () =>
                  vorschlagVerwerfen(b, z.id, wer()),
                )
              }
            >
              Verwerfen
            </button>
          </div>
          {eingabeFehler !== undefined && (
            <p role="alert" style={{ margin: 0, color: '#cf222e', fontSize: 13 }}>
              {eingabeFehler} „Übernehmen“ ist gesperrt, bis die Eingabe stimmt.
            </p>
          )}
          {sperrt && (
            <p id={`sperre-${z.id}`} style={{ margin: 0, color: '#9a6700', fontSize: 13 }}>
              „Übernehmen“ ist gesperrt, weil die Prüfung einen Fehler meldet und die Prüfwarnung
              nicht bestätigt ist. Wert korrigieren oder das Kästchen oben ankreuzen.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function Vorschlag(p: {
  b: Bestand;
  z: VorschlagZeile;
  onAendern: (neu: Bestand) => Promise<void>;
  onEntscheiden: Entscheiden | undefined;
}) {
  return p.z.objektFehlt ? <VorgangsZeile {...p} /> : <VorschlagMitObjekt {...p} />;
}

/**
 * Proposals the server holds for the club: what a device did offline under a lock that was lifted meanwhile
 * (F', `io/abgleich/vorschlaege.ts`). A device with write right takes them in (once when the page opens and on
 * the button); they then show in the list below like every other proposal — before, now, proposed; take over or
 * refuse one by one — and are deleted at the server as soon as their transactions are uploaded.
 */
function ServerVorschlaege() {
  const { betrieb, zustand } = useAbgleich();
  const [text, setText] = useState<string>();
  const [fehler, setFehler] = useState<string>();
  const [laeuft, setLaeuft] = useState(false);
  const gestartet = useRef(false);
  const m = abgleichMaschine();
  const server = empfaengerAus(betrieb?.server());
  const kannSchreiben = darf(benutzerName(), 'vorschlag-entscheiden');
  const holen = async (still: boolean) => {
    if (!m || !server || !betrieb) return;
    setLaeuft(true);
    setFehler(undefined);
    try {
      const r = await m.vorschlaegeAufnehmen(server);
      void betrieb.anstossen();
      const teile = [
        r.aufgenommen > 0
          ? `${r.aufgenommen} ${r.aufgenommen === 1 ? 'Vorschlag' : 'Vorschläge'} vom Server übernommen (sie stehen unten in der Liste).`
          : still
            ? ''
            : 'Der Server hat keine neuen Vorschläge.',
        ...r.meldungen,
      ].filter(Boolean);
      setText(teile.length > 0 ? teile.join(' ') : undefined);
    } catch (e) {
      // a reader (no write right) is refused by the server: nothing to show; a missing network is said
      if (still && e instanceof ServerFehler && (e.art === 'verboten' || e.art === 'netz')) return;
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setLaeuft(false);
    }
  };
  const bereit =
    m !== undefined && server !== undefined && zustand?.phase === 'aktiv' && kannSchreiben;
  useEffect(() => {
    if (!bereit || gestartet.current) return;
    gestartet.current = true;
    // not called directly: the page is drawn first
    const t = setTimeout(() => void holen(true), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bereit]);
  if (!bereit) return null;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={knopf} disabled={laeuft} onClick={() => void holen(false)}>
          {laeuft ? 'Hole …' : 'Vorschläge vom Server holen'}
        </button>
        <span style={{ color: '#57606a', fontSize: 13 }}>
          Änderungen eines Geräts, dessen Offline-Sperre aufgehoben wurde.
        </span>
      </div>
      {text && (
        <p role="status" style={{ margin: 0 }}>
          {text}
        </p>
      )}
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
    </div>
  );
}

/** Page „Vorschläge“: the open proposals from other devices, confirmed or refused one by one. */
function VorschlaegeInnen() {
  const { stand, bestandSchreiben, fehler } = useBestand();
  const [meldung, setMeldung] = useState<string>();
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  const alle = vorschlagsListe(b, heute(), stand.anwend?.gruppen);
  const gesehen = new Set<string>();
  // a transaction without objects shows once (with its count), not once per line
  const liste = alle.filter((z) => {
    if (!z.objektFehlt) return true;
    if (gesehen.has(z.vorgang)) return false;
    gesehen.add(z.vorgang);
    return true;
  });
  const m = abgleichMaschine();
  const entscheiden: Entscheiden | undefined = m
    ? async (e) => {
        if (!darf(benutzerName(), 'vorschlag-entscheiden')) throw new Error('Nicht erlaubt');
        if (e.art === 'neu-berechnen') {
          const i = e.vorgang.lastIndexOf(':');
          const nr = Number(e.vorgang.slice(i + 1));
          await laufNeuUebernehmen(m, { geraet: e.vorgang.slice(0, i), nr, grund: e.laufGrund });
        } else if (e.art === 'bestaetigen')
          await aktionAusfuehren(m, 'vorschlag-bestaetigen', {
            vorschlagId: e.vorschlagId,
            bearbeitet: e.bearbeitet,
            ...(e.grund !== undefined ? { grund: e.grund } : {}),
          });
        else
          await aktionAusfuehren(m, 'vorschlag-verwerfen', {
            vorschlagId: e.vorschlagId,
            gruppe: e.gruppe,
          });
        setMeldung(undefined);
      }
    : undefined;
  const aendern = async (neu: Bestand) => {
    if (!darf(benutzerName(), 'vorschlag-entscheiden')) throw new Error('Nicht erlaubt');
    await bestandSchreiben(neu);
    setMeldung(undefined);
  };
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Vorschläge</h2>
      <SpeicherHinweis />
      <p style={{ margin: 0 }}>
        Änderungen anderer Geräte gelten erst, wenn sie hier einzeln übernommen werden. Die
        vorgeschlagene Liste darf vor dem Übernehmen noch bearbeitet werden.
      </p>
      <ServerVorschlaege />
      {meldung && <p role="status">{meldung}</p>}
      <p style={{ margin: 0, color: '#57606a' }}>{liste.length} offen</p>
      <ul style={{ margin: 0, padding: 0, display: 'grid', gap: 8 }}>
        {liste.map((z) => (
          <Vorschlag key={z.id} b={b} z={z} onAendern={aendern} onEntscheiden={entscheiden} />
        ))}
      </ul>
      <MeineAenderungen />
    </section>
  );
}

export function Vorschlaege() {
  return (
    <Schreibschutz>
      <VorschlaegeInnen />
    </Schreibschutz>
  );
}
