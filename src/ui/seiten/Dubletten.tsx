import { Schreibschutz } from '../Schreibschutz';
import { useMemo, useState } from 'react';
import { dublettenFinden, type Fund } from '../../logic/ansichten/dubletten';
import { FELD_KEINE_DUBLETTE } from '../../logic/modell/zusammenfuehren';
import { aendern } from '../../logic/modell/bestand';
import { wertAm } from '../../logic/modell/eintraege';
import { personenZusammenfuehren } from '../../logic/modell/zusammenfuehren';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import type { Bestand } from '../../logic/modell/typen';
import { heute, jetzt } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { benutzerName } from '../benutzerName';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const GERAET = 'dieses-geraet';
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '–');
const text = (w: unknown) => (w === null || w === undefined ? '' : String(w));

function personAnsicht(b: Bestand, id: string, tag: string) {
  const p = b.objekte.get(id);
  const anschrift = [...b.objekte.values()].find(
    (o) => o.art === 'anschrift' && o.bezug.personId === id && wertAm(o.felder.ort, tag) !== null,
  );
  const name = [text(wertAm(p?.felder.nachname, tag)), text(wertAm(p?.felder.vorname, tag))]
    .filter(Boolean)
    .join(', ');
  return {
    nummer: p?.bezug.spgMitgliedId ?? '',
    name: name || '(ohne Namen)',
    geburtsdatum: text(wertAm(p?.felder.geburtsdatum, tag)),
    ort: text(wertAm(anschrift?.felder.ort, tag)),
  };
}

function Seite({ b, id, titel }: { b: Bestand; id: string; titel: string }) {
  const p = personAnsicht(b, id, heute());
  return (
    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
      <div style={{ fontSize: 12, color: '#57606a' }}>{titel}</div>
      <div style={{ fontWeight: 600 }}>{p.name}</div>
      <div style={{ fontSize: 13 }}>Nr. {p.nummer || '–'}</div>
      <div style={{ fontSize: 13 }}>geboren {datum(p.geburtsdatum)}</div>
      <div style={{ fontSize: 13 }}>{p.ort || 'Ort unbekannt'}</div>
    </div>
  );
}

/** Page „Mitglieder › Dubletten“: similar persons side by side; merge or mark „kein Duplikat“. */
function DublettenInnen() {
  const { stand, bestandSchreiben, beispiel, fehler } = useBestand();
  const [frage, setFrage] = useState<{ fund: Fund; behalte: 'a' | 'b' }>();
  const [meldung, setMeldung] = useState<Meldung>();
  const [infos, setInfos] = useState<readonly string[]>([]);
  const b = stand?.abbildung.bestand;
  const funde = useMemo(() => (b ? dublettenFinden(b, heute()) : []), [b]);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });

  const zusammenfuehren = async (f: Fund, behalte: 'a' | 'b') => {
    const behalten = behalte === 'a' ? f.a : f.b;
    const entfallend = behalte === 'a' ? f.b : f.a;
    try {
      const m = abgleichMaschine();
      let r: ReturnType<typeof personenZusammenfuehren>;
      if (m) {
        // with the sync: all or nothing, with read preconditions: two merges at once leave the second a proposal
        r = (
          await aktionAusfuehren(m, 'personen-zusammenfuehren', {
            behaltenId: behalten,
            entfallendId: entfallend,
          })
        ).ergebnis;
      } else {
        r = personenZusammenfuehren(b, () => crypto.randomUUID(), behalten, entfallend, wer());
        await bestandSchreiben(r.bestand);
      }
      const teile = [
        `Zusammengeführt: ${r.kopien.length} Einträge unter der behaltenen Person angelegt.`,
      ];
      if (r.konflikte.length > 0)
        teile.push(
          `Abweichende Werte (nicht übernommen): ${r.konflikte
            .map(
              (k) => `${k.feld}: behalten „${text(k.behalten)}“, entfallen „${text(k.entfallend)}“`,
            )
            .join('; ')}.`,
        );
      teile.push(...r.hinweise);
      setMeldung(erfolg(teile.join(' ')));
      setInfos(r.infos);
    } catch (e) {
      setInfos([]);
      setMeldung(fehlerAus(e));
    }
    setFrage(undefined);
  };

  const keineDublette = async (f: Fund) => {
    const alt = b.objekte.get(f.a)?.felder[FELD_KEINE_DUBLETTE] ?? [];
    const w = wer();
    const nachher = [
      ...alt,
      { wert: f.b, erfasstAm: w.am, erfasstVon: w.von, geraet: w.geraet, quelle: 'app' as const },
    ];
    setInfos([]);
    try {
      await bestandSchreiben(
        aendern(b, `app-${crypto.randomUUID()}`, f.a, FELD_KEINE_DUBLETTE, nachher, {
          ...w,
          grund: 'Kein Duplikat',
        }),
      );
      setMeldung(erfolg('Als „kein Duplikat“ gemerkt.'));
    } catch (e) {
      setMeldung(fehlerAus(e));
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Dubletten</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – Änderungen gelten nur, bis die Seite neu geladen wird.
        </p>
      )}
      {meldung && (
        <p
          role={rolle(meldung)}
          style={{
            margin: 0,
            padding: 8,
            background: '#ddf4ff',
            borderRadius: 6,
            color: farbe(meldung),
          }}
        >
          {meldung.text}
          {infos.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {infos.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a' }}>
        {funde.length === 0
          ? 'Keine ähnlichen Personen gefunden.'
          : `${funde.length} mögliche Dubletten. Beim Zusammenführen geht nichts verloren: Einträge der entfallenden Person werden unter der behaltenen angelegt, die entfallende bleibt markiert im Bestand.`}
      </p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
        {funde.map((f) => (
          <li
            key={`${f.a}|${f.b}`}
            style={{
              border: '1px solid #d0d7de',
              borderRadius: 8,
              padding: 10,
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 13, color: '#57606a' }}>
              {f.punkte} Punkte: {f.gruende.map((g) => g.text).join(', ')}
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <Seite b={b} id={f.a} titel="Links" />
              <Seite b={b} id={f.b} titel="Rechts" />
            </div>
            {frage?.fund === f ? (
              <div role="alertdialog" style={{ display: 'grid', gap: 6 }}>
                <p style={{ margin: 0 }}>
                  Wirklich zusammenführen und{' '}
                  <strong>
                    {personAnsicht(b, frage.behalte === 'a' ? f.a : f.b, heute()).name}
                  </strong>{' '}
                  ({frage.behalte === 'a' ? 'links' : 'rechts'}) behalten? Die andere Person bleibt
                  markiert im Bestand.
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    style={knopf}
                    onClick={() => zusammenfuehren(f, frage.behalte)}
                  >
                    Ja, zusammenführen
                  </button>
                  <button type="button" style={knopf} onClick={() => setFrage(undefined)}>
                    Abbrechen
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  style={knopf}
                  onClick={() => setFrage({ fund: f, behalte: 'a' })}
                >
                  Zusammenführen: behalte links
                </button>
                <button
                  type="button"
                  style={knopf}
                  onClick={() => setFrage({ fund: f, behalte: 'b' })}
                >
                  Zusammenführen: behalte rechts
                </button>
                <button type="button" style={knopf} onClick={() => keineDublette(f)}>
                  Kein Duplikat
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Dubletten() {
  return (
    <Schreibschutz>
      <DublettenInnen />
    </Schreibschutz>
  );
}
