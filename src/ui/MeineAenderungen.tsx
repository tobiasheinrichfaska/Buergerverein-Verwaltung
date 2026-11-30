// „Meine Änderungen“ (#20b): what this device sent and how every change ended (taken, a proposal, refused,
import { ersteN } from './abgeschnitten';
// number renewed — with the reason), and the check mark of this device next to those of the others, so two
// devices can compare their state (a full state needs a second device's mark).
import { useEffect, useState } from 'react';
import { ausgangAnzeigen } from '../io/ausgang';
import {
  markenAnsicht,
  pruefwertKurz,
  type GesehenerMarke,
  vereinsGeraete,
  type MarkenAnsicht,
} from '../logic/abgleich/betrieb';
import type { AusgangZeile } from '../logic/abgleich/ausgangsliste';
import { heute } from '../logic/zeit';
import { useAbgleich } from './abgleichKontext';
import { useBestand } from './bestandKontext';
import { knopf } from './stile';
import { KeinBestand } from '../io/abgleich/maschine';
import { ladefehler } from './meldung';

const FEHLERZEILE = { margin: 0, color: '#cf222e' } as const;

const FARBE: Record<AusgangZeile['art'], string> = {
  gesendet: '#57606a',
  uebernommen: '#1a7f37',
  gleich: '#57606a',
  vorschlag: '#9a6700',
  abgelehnt: '#cf222e',
  'nummer-neu': '#9a6700',
};

const zeit = (t: string) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}` : '';

const HINWEIS: Partial<Record<AusgangZeile['art'], string>> = {
  vorschlag:
    'Deine Änderung gilt noch nicht: inzwischen wurde dasselbe anderswo geändert. Du entscheidest als Urheber in der Liste „Vorschläge“, ob sie übernommen wird.',
  abgelehnt: 'Diese Änderung wurde nicht angewendet; sie steht nur noch hier.',
  'nummer-neu': 'Die Nummer war schon vergeben: Du hast die nächste freie bekommen.',
};

function Marken() {
  const { betrieb, zustand } = useAbgleich();
  const { stand } = useBestand();
  const [daten, setDaten] = useState<{
    eigen: { eingang: number; pruefwert: string };
    marken: readonly GesehenerMarke[];
  }>();
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string }>();
  const [ladeFehler, setLadeFehler] = useState<string>();
  const m = betrieb?.maschine();
  useEffect(() => {
    if (!m) return;
    let weg = false;
    void (async () => {
      try {
        const eigen = await m.pruefmarke();
        const marken = await m.marken();
        if (!weg) {
          setDaten({ eigen, marken });
          setLadeFehler(undefined);
        }
      } catch (e) {
        // no stock yet: nothing to show; any other failure is said
        if (!weg && !(e instanceof KeinBestand))
          setLadeFehler(ladefehler('Die Prüfmarke dieses Geräts', e));
      }
    })();
    return () => {
      weg = true;
    };
  }, [m, zustand?.eingang, zustand?.letzterErfolg]);
  if (ladeFehler && !daten)
    return (
      <p role="alert" style={FEHLERZEILE}>
        {ladeFehler}
      </p>
    );
  if (!m || !zustand || !daten) return null;
  const namen = new Map(
    stand
      ? vereinsGeraete(stand.abbildung.bestand, zustand.geraet, heute()).map((g) => [
          g.kennung,
          g.name,
        ])
      : [],
  );
  const a: MarkenAnsicht = markenAnsicht(daten.eigen, daten.marken, zustand.geraet ?? '', namen);
  const setzen = async () => {
    setLaeuft(true);
    setMeldung(undefined);
    try {
      const r = await m.markeSetzen();
      void betrieb?.anstossen();
      setMeldung({
        art: 'ok',
        text: `Prüfmarke für Eingang ${r.eingang} wird an den Server gesendet.`,
      });
    } catch (e) {
      setMeldung({ art: 'fehler', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <div
      style={{ display: 'grid', gap: 6, padding: 12, border: '1px solid #d0d7de', borderRadius: 8 }}
    >
      <h4 style={{ margin: 0 }}>Prüfmarke dieses Geräts</h4>
      <p style={{ margin: 0 }}>
        Stand nach Eingang <strong>{daten.eigen.eingang}</strong>, Prüfwert{' '}
        <code data-testid="pruefwert">{pruefwertKurz(daten.eigen.pruefwert)}</code>. Zwei Geräte mit
        gleichem Eingang müssen denselben Prüfwert haben; stimmt er nicht, meldet die App eine
        Gabelung.
      </p>
      {a.widerspruch && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          Ein anderes Gerät meldet für denselben Eingang einen anderen Prüfwert (Gabelung oder
          fehlerhaftes Gerät). Nichts wird automatisch repariert: bitte den Verwalter fragen.
        </p>
      )}
      {a.zeilen.length > 0 ? (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {a.zeilen.map((z) => (
            <li key={z.geraet}>
              {z.name}: Eingang {z.eingang},{' '}
              {z.vergleich === 'gleich'
                ? 'derselbe Prüfwert ✓'
                : z.vergleich === 'abweichend'
                  ? 'ANDERER Prüfwert'
                  : 'anderer Eingang (nicht vergleichbar)'}
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ margin: 0, color: '#57606a' }}>
          Noch keine Marke eines anderen Geräts gesehen.
        </p>
      )}
      <p style={{ margin: 0, color: a.bestaetigt ? '#1a7f37' : '#57606a' }}>
        {a.bestaetigt
          ? 'Ein anderes Gerät bestätigt diesen Stand.'
          : 'Kein anderes Gerät bestätigt diesen Stand bisher.'}
      </p>
      <div>
        <button
          type="button"
          style={knopf}
          disabled={laeuft || daten.eigen.eingang === 0}
          onClick={() => void setzen()}
        >
          Marke bestätigen (an den Server senden)
        </button>
      </div>
      {meldung && (
        <p role={meldung.art === 'fehler' ? 'alert' : 'status'} style={{ margin: 0 }}>
          {meldung.text}
        </p>
      )}
    </div>
  );
}

/** The list of own changes and the check marks; nothing without a sync. */
export function MeineAenderungen() {
  const { betrieb, zustand } = useAbgleich();
  const [zeilen, setZeilen] = useState<readonly AusgangZeile[]>();
  const [ladeFehler, setLadeFehler] = useState<string>();
  const m = betrieb?.maschine();
  useEffect(() => {
    if (!betrieb || !m) return;
    let weg = false;
    const laden = () =>
      ausgangAnzeigen(betrieb.kasten).then(
        (z) => {
          if (weg) return;
          setZeilen(z);
          setLadeFehler(undefined);
        },
        (e: unknown) => !weg && setLadeFehler(ladefehler('Die Liste „Meine Änderungen“', e)),
      );
    void laden();
    const ab = m.beobachten(() => void laden());
    return () => {
      weg = true;
      ab();
    };
  }, [betrieb, m, zustand?.letzterErfolg, zustand?.ausstehend]);
  if (zustand?.phase === 'aktiv' && ladeFehler && !zeilen)
    return (
      <p role="alert" style={FEHLERZEILE}>
        {ladeFehler}
      </p>
    );
  if (zustand?.phase !== 'aktiv' || !zeilen) return null;
  return (
    <section style={{ display: 'grid', gap: 8 }} aria-labelledby="meine-titel">
      <h3 id="meine-titel" style={{ margin: '8px 0 0', fontSize: 17 }}>
        Meine Änderungen
      </h3>
      <p style={{ margin: 0, color: '#57606a' }}>
        Jede Änderung von diesem Gerät, und wie sie beim Verein ausgegangen ist.
        {zustand.blockWartet
          ? ' Eine Änderung eines anderen Geräts wartet noch auf Inhalte vom Server.'
          : ''}
      </p>
      {zeilen.length === 0 ? (
        <p style={{ margin: 0 }}>Noch keine Änderungen.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, display: 'grid', gap: 6, listStyle: 'none' }}>
          {ersteN(zeilen, 50).zeigen.map((z) => (
            <li
              key={z.kennung}
              data-art={z.art}
              style={{
                padding: 8,
                border: `1px solid ${z.beachten ? '#d4a72c' : '#d0d7de'}`,
                borderRadius: 8,
              }}
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <strong>{z.beschreibung}</strong>
                <span style={{ color: '#57606a', fontSize: 13 }}>{zeit(z.am)}</span>
                <span style={{ color: FARBE[z.art] }}>{z.text}</span>
              </div>
              {HINWEIS[z.art] && (
                <div style={{ fontSize: 13, color: FARBE[z.art] }}>{HINWEIS[z.art]}</div>
              )}
            </li>
          ))}
        </ul>
      )}
      {ersteN(zeilen, 50, 'Die neuesten stehen oben.').mehr && (
        <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
          {ersteN(zeilen, 50, 'Die neuesten stehen oben.').mehr}
        </p>
      )}
      <Marken />
    </section>
  );
}
