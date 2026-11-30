import { Schreibschutz } from '../Schreibschutz';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { useState, type ComponentProps } from 'react';
import { beitragsarten } from '../../logic/ansichten/beitragsarten';
import {
  beitragszuordnungAnlegen,
  beitragszuordnungBeenden,
  beitragszuordnungZuruecknehmen,
  doppelteZuordnungen,
  geplantesEnde,
  zuordnungZaehltAb,
} from '../../logic/modell/beitraege';
import { tagDeutsch as datum } from '../../logic/ansichten/mitgliedDetail';
import { darf } from '../../logic/modell/bestand';
import { heute, jetzt } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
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
const ZAHLWEISEN: readonly { readonly kennung: string; readonly name: string }[] = [
  { kennung: 'j', name: 'jährlich' },
  { kennung: 'h', name: 'halbjährlich' },
  { kennung: 'v', name: 'vierteljährlich' },
  { kennung: 'm', name: 'monatlich' },
];

/** „Beitrag zuordnen“ at a membership: assign a fee type (payment mode, status, since) or end an assignment. */
function BeitragZuordnenInnen({ mitgliedschaftId }: { mitgliedschaftId: string }) {
  const { stand, bestandSchreiben } = useBestand();
  const [offen, setOffen] = useState(false);
  const [art, setArt] = useState('');
  const [zahlweise, setZahlweise] = useState<string>(ZAHLWEISEN[0]?.kennung ?? 'j');
  const [status, setStatus] = useState('aktiv');
  const [seit, setSeit] = useState(heute());
  const [bis, setBis] = useState(heute());
  const [fehler, setFehler] = useState<string>();
  const [erledigt, setErledigt] = useState<string>();
  if (!stand || !darf(benutzerName(), 'beitrag-zuordnen', mitgliedschaftId)) return null;
  const b = stand.abbildung.bestand;
  const tag = heute();
  const arten = beitragsarten(b, tag).zeilen.filter((z) => z.inKraft);
  // R7A-1: also the assignments that only start later, so a duplicate can be seen and taken back
  const aktive = [...b.objekte.values()]
    .filter((o) => o.art === 'beitragszuordnung' && o.bezug.mitgliedschaftId === mitgliedschaftId)
    .map((o) => ({ o, ab: zuordnungZaehltAb(o, tag) }))
    .filter((x): x is { o: (typeof x)['o']; ab: string } => x.ab !== undefined);
  const doppelt = doppelteZuordnungen(b, mitgliedschaftId);
  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const ausfuehren = async (
    bau: () => ReturnType<typeof beitragszuordnungBeenden>,
    ok?: string,
  ) => {
    try {
      await bestandSchreiben(bau());
      setFehler(undefined);
      setErledigt(ok);
      setOffen(false);
    } catch (e) {
      setErledigt(undefined);
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  const code = (o: (typeof aktive)[number]['o']) =>
    b.objekte.get(o.bezug.beitragsartId ?? '')?.bezug.code ?? o.id;
  const neu = () => `app-${crypto.randomUUID()}`;
  return (
    <div
      style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8, display: 'grid', gap: 6 }}
    >
      {!offen ? (
        <button
          type="button"
          style={{ ...knopf, justifySelf: 'start' }}
          onClick={() => setOffen(true)}
        >
          Beitrag zuordnen
        </button>
      ) : (
        <>
          <div style={{ fontWeight: 600 }}>Beitrag zuordnen</div>
          <label>
            Beitragsart{' '}
            <select style={eingabe} value={art} onChange={(e) => setArt(e.target.value)}>
              <option value="">– wählen –</option>
              {arten.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.code} {z.bezeichnung}
                  {z.satz === null ? '' : ` (${z.satz.toFixed(2).replace('.', ',')} €/Jahr)`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Zahlweise{' '}
            <select
              style={eingabe}
              value={zahlweise}
              onChange={(e) => setZahlweise(e.target.value)}
            >
              {ZAHLWEISEN.map((z) => (
                <option key={z.kennung} value={z.kennung}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status{' '}
            <input style={eingabe} value={status} onChange={(e) => setStatus(e.target.value)} />
          </label>
          <label>
            Seit{' '}
            <input
              type="date"
              style={eingabe}
              value={seit}
              onChange={(e) => setSeit(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              disabled={!art}
              onClick={() =>
                ausfuehren(
                  () =>
                    beitragszuordnungAnlegen(
                      b,
                      neu,
                      { mitgliedschaftId, beitragsartId: art, zahlweise, status, seit },
                      wer(),
                    ).bestand,
                )
              }
            >
              Zuordnen
            </button>
            <button type="button" style={knopf} onClick={() => setOffen(false)}>
              Abbrechen
            </button>
          </div>
        </>
      )}
      {aktive.length > 0 && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13 }}>Zuordnung beenden, letzter Tag</span>
          <input
            type="date"
            aria-label="Zuordnung beenden, letzter Tag"
            style={eingabe}
            value={bis}
            onChange={(e) => setBis(e.target.value)}
          />
          {aktive.map(({ o, ab }) => {
            // browser finding 4: an end already entered is shown, the button then ends earlier
            const ende = geplantesEnde(o, ab);
            const kuenftig = ab > tag;
            return (
              <span key={o.id} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                {doppelt.has(o.id) && (
                  <span role="note" style={{ fontSize: 13, color: '#9a6700' }}>
                    doppelt zugeordnet:
                  </span>
                )}
                {kuenftig && (
                  <button
                    type="button"
                    style={knopf}
                    onClick={() =>
                      bestaetigt(RUECKFRAGE.zuordnungZuruecknehmen(code(o), ab)) &&
                      ausfuehren(
                        () => beitragszuordnungZuruecknehmen(b, neu, o.id, tag, wer()),
                        `Zuordnung ${code(o)} ab ${datum(ab)} ist zurückgenommen.`,
                      )
                    }
                  >
                    {code(o)} ab {datum(ab)} zurücknehmen
                  </button>
                )}
                <button
                  type="button"
                  style={knopf}
                  onClick={() =>
                    bestaetigt(RUECKFRAGE.zuordnungBeenden(code(o), bis)) &&
                    ausfuehren(
                      () => beitragszuordnungBeenden(b, neu, o.id, bis, wer()),
                      `Zuordnung ${code(o)} endet mit dem ${datum(bis)} (letzter Tag).`,
                    )
                  }
                >
                  {code(o)}
                  {kuenftig ? ` (ab ${datum(ab)})` : ''}{' '}
                  {ende ? `früher beenden (bisher bis ${datum(ende)})` : 'beenden'}
                </button>
              </span>
            );
          })}
        </div>
      )}
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
      {erledigt && (
        <p role="status" style={{ margin: 0, color: '#1a7f37' }}>
          {erledigt}
        </p>
      )}
    </div>
  );
}

export function BeitragZuordnen(props: ComponentProps<typeof BeitragZuordnenInnen>) {
  return (
    <Schreibschutz>
      <BeitragZuordnenInnen {...props} />
    </Schreibschutz>
  );
}
