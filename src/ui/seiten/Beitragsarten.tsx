import { Schreibschutz } from '../Schreibschutz';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { useMemo, useState } from 'react';
import { beitragsarten } from '../../logic/ansichten/beitragsarten';
import { beitragsartAnlegen, beitragsartBeenden, satzAendern } from '../../logic/modell/beitraege';
import { jahresbetragLesen } from '../../logic/modell/betrag';
import { darf } from '../../logic/modell/bestand';
import type { Bestand } from '../../logic/modell/typen';
import { heute, jetzt } from '../../logic/zeit';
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
const datum = (t: string | undefined) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '';
const euro = (e: number | null) => (e === null ? '–' : `${e.toFixed(2).replace('.', ',')} €`);
const euroCent = (c: number) => euro(c / 100);

/** Page „Beiträge › Beitragsarten“: fee types with rates (valid from), new rate, new fee type. */
function BeitragsartenInnen() {
  const { stand, bestandSchreiben, fehler } = useBestand();
  const [tag, setTag] = useState(heute());
  const [offen, setOffen] = useState<string>();
  const [satzBetrag, setSatzBetrag] = useState('');
  const [satzAb, setSatzAb] = useState(heute());
  const [neuOffen, setNeuOffen] = useState(false);
  const [code, setCode] = useState('');
  const [bez, setBez] = useState('');
  const [familie, setFamilie] = useState(false);
  const [betrag, setBetrag] = useState('');
  const [ab, setAb] = useState(heute());
  const [meldung, setMeldung] = useState<string>();
  const [erledigt, setErledigt] = useState<string>();
  const b = stand?.abbildung.bestand;
  const ansicht = useMemo(() => (b ? beitragsarten(b, tag) : undefined), [b, tag]);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b || !ansicht) return <p>Lade …</p>;
  const neu = () => `app-${crypto.randomUUID()}`;
  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const ausfuehren = async (bau: () => Bestand, danach: () => void) => {
    try {
      if (!darf(benutzerName(), 'beitrag-aendern')) throw new Error('Nicht erlaubt');
      await bestandSchreiben(bau());
      setMeldung(undefined);
      setErledigt(undefined);
      danach();
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Beitragsarten</h2>
      <SpeicherHinweis />
      <label>
        Stichtag{' '}
        <input
          type="date"
          style={eingabe}
          value={tag}
          onChange={(e) => e.target.value && setTag(e.target.value)}
        />
      </label>
      {meldung && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {meldung}
        </p>
      )}
      {erledigt && (
        <p role="status" style={{ margin: 0, color: '#1a7f37' }}>
          {erledigt}
        </p>
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {ansicht.zeilen.map((z) => (
          <li
            key={z.id}
            style={{
              border: '1px solid #d0d7de',
              borderRadius: 8,
              padding: '8px 10px',
              opacity: z.inKraft ? 1 : 0.6,
            }}
          >
            <div style={{ fontWeight: 600 }}>
              {z.code} · {z.bezeichnung}
              {z.familie ? ' · Familie' : ''}
              {z.inKraft ? '' : ' (beendet)'}
              {z.endetAm ? ` (letzter Tag ${datum(z.endetAm)})` : ''}
            </div>
            <div style={{ fontSize: 13, color: '#57606a' }}>
              Satz am {datum(tag)}: {z.satz === null ? 'keiner' : `${euro(z.satz)}/Jahr`} ·{' '}
              {z.anzahl} Zuordnungen · Soll {euroCent(z.jahressummeCent)}/Jahr
            </div>
            <button
              type="button"
              style={{ ...knopf, marginTop: 6 }}
              onClick={() => setOffen(offen === z.id ? undefined : z.id)}
            >
              {offen === z.id ? 'Zuklappen' : 'Satzverlauf'}
            </button>
            {offen === z.id && (
              <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                  {z.satzverlauf.map((s, i) => (
                    <li key={i}>
                      {euro(s.betrag)}/Jahr ·{' '}
                      {s.ab || s.bis
                        ? `gilt ${s.ab ? `ab ${datum(s.ab)}` : ''}${s.ab && s.bis ? ' ' : ''}${s.bis ? `bis ${datum(s.bis)}` : ''}`
                        : 'Gültigkeit unbekannt'}{' '}
                      · eingetragen {datum(s.erfasstAm.slice(0, 10))}
                    </li>
                  ))}
                  {z.satzverlauf.length === 0 && <li>Noch kein Satz.</li>}
                </ul>
                {/* UI-24: only the changes are locked; the day and the rate history stay readable */}
                <Schreibschutz>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13 }}>Neuer Satz ab …</strong>
                    <input
                      type="date"
                      style={eingabe}
                      value={satzAb}
                      onChange={(e) => setSatzAb(e.target.value)}
                    />
                    <input
                      style={{ ...eingabe, width: 90 }}
                      inputMode="decimal"
                      placeholder="Euro/Jahr"
                      aria-label="Neuer Jahresbetrag in Euro"
                      value={satzBetrag}
                      onChange={(e) => setSatzBetrag(e.target.value)}
                    />
                    <button
                      type="button"
                      style={knopf}
                      onClick={() =>
                        ausfuehren(
                          () =>
                            satzAendern(b, neu, z.id, jahresbetragLesen(satzBetrag), satzAb, wer()),
                          () => setSatzBetrag(''),
                        )
                      }
                    >
                      Speichern
                    </button>
                    {z.inKraft && (
                      <button
                        type="button"
                        style={knopf}
                        title="Letzter Tag in Kraft ist der oben gewählte Stichtag"
                        onClick={() =>
                          bestaetigt(RUECKFRAGE.beitragsartBeenden(z.code, z.bezeichnung, tag)) &&
                          ausfuehren(
                            () => beitragsartBeenden(b, neu, z.id, tag, wer()),
                            () =>
                              setErledigt(
                                `Beitragsart ${z.code} gilt bis einschließlich ${datum(tag)}; danach wird sie nicht mehr berechnet und nicht mehr angeboten.`,
                              ),
                          )
                        }
                      >
                        {z.endetAm ? 'Früher beenden' : 'Beitragsart beenden'}
                      </button>
                    )}
                  </div>
                </Schreibschutz>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p style={{ margin: 0, fontWeight: 600 }}>
        Zusammen: {ansicht.gesamtAnzahl} Zuordnungen · Soll{' '}
        {euroCent(ansicht.gesamtJahressummeCent)}/Jahr
      </p>
      <Schreibschutz>
        {!neuOffen ? (
          <button
            type="button"
            style={{ ...knopf, justifySelf: 'start' }}
            onClick={() => setNeuOffen(true)}
          >
            Beitragsart anlegen
          </button>
        ) : (
          <div
            style={{
              display: 'grid',
              gap: 6,
              padding: 8,
              border: '1px solid #d0d7de',
              borderRadius: 8,
            }}
          >
            <strong>Beitragsart anlegen</strong>
            <label>
              Code <input style={eingabe} value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <label>
              Bezeichnung{' '}
              <input style={eingabe} value={bez} onChange={(e) => setBez(e.target.value)} />
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={familie}
                onChange={(e) => setFamilie(e.target.checked)}
              />
              Familienbeitrag
            </label>
            <label>
              Jahresbetrag in Euro{' '}
              <input
                style={eingabe}
                inputMode="decimal"
                value={betrag}
                onChange={(e) => setBetrag(e.target.value)}
              />
            </label>
            <label>
              Gültig ab{' '}
              <input
                type="date"
                style={eingabe}
                value={ab}
                onChange={(e) => setAb(e.target.value)}
              />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                style={knopf}
                onClick={() =>
                  ausfuehren(
                    () =>
                      beitragsartAnlegen(
                        b,
                        neu,
                        { code, bezeichnung: bez, familie, betrag: jahresbetragLesen(betrag), ab },
                        wer(),
                      ).bestand,
                    () => {
                      setNeuOffen(false);
                      setCode('');
                      setBez('');
                      setBetrag('');
                    },
                  )
                }
              >
                Anlegen
              </button>
              <button type="button" style={knopf} onClick={() => setNeuOffen(false)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </Schreibschutz>
    </section>
  );
}

export function Beitragsarten() {
  return <BeitragsartenInnen />;
}
