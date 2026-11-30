import { Schreibschutz } from '../Schreibschutz';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { useState, type ComponentProps } from 'react';
import type { MitgliedschaftAnsicht } from '../../logic/ansichten/mitgliedDetail';
import { austrittErfassen, austrittZuruecknehmen } from '../../logic/modell/mitglied';
import type { Bestand } from '../../logic/modell/typen';
import { heute, jetzt } from '../../logic/zeit';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';

const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const datum = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

/** Section „Austritt erfassen“ of one membership: cancellation, leaving day, reason; or take it back. */
function AustrittErfassenInnen({
  b,
  m,
  benutzer,
  geraet,
  onAendern,
}: {
  b: Bestand;
  m: MitgliedschaftAnsicht;
  benutzer: string;
  geraet: string;
  onAendern: (bau: (neu: () => string) => Bestand) => Promise<void>;
}) {
  const [offen, setOffen] = useState(false);
  const [austritt, setAustritt] = useState(heute());
  const [kuendigung, setKuendigung] = useState('');
  const [grund, setGrund] = useState('');
  const [fehler, setFehler] = useState<string>();
  const feld = (name: string) => m.objekt.felder.find((f) => f.feld === name);
  const aktuell = feld('austritt')?.wert;
  const hatAustritt = typeof aktuell === 'string' && aktuell !== '';
  const wer = () => ({ am: jetzt(), von: benutzer, geraet });
  // the inputs are cleared only once the change is stored (NEU-E)
  const ausfuehren = async (bau: (neu: () => string) => Bestand) => {
    try {
      await onAendern(bau);
      setOffen(false);
      setFehler(undefined);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  const id = m.objekt.id;
  // with the sync the leaving is one transaction (all or nothing, the family's participations included)
  const alsAktion = (tun: () => Promise<unknown>) => {
    tun().then(
      () => {
        setOffen(false);
        setFehler(undefined);
      },
      (e: unknown) => setFehler(e instanceof Error ? e.message : String(e)),
    );
  };
  return (
    <div
      style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8, display: 'grid', gap: 6 }}
    >
      <div style={{ fontWeight: 600 }}>Austritt</div>
      <div>{hatAustritt ? `Ausgetreten zum ${datum(aktuell)}.` : 'Kein Austritt erfasst.'}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={knopf} onClick={() => setOffen(!offen)} aria-expanded={offen}>
          {hatAustritt ? 'Austritt ändern …' : 'Austritt erfassen …'}
        </button>
        {hatAustritt && (
          <button
            type="button"
            style={knopf}
            onClick={() => {
              const namen = m.teilnehmer.map((t) => t.name).join(', ');
              if (!bestaetigt(RUECKFRAGE.austrittZuruecknehmen(namen, aktuell))) return;
              const maschine = abgleichMaschine();
              if (maschine)
                return alsAktion(() =>
                  aktionAusfuehren(maschine, 'austritt-zuruecknehmen', { mitgliedschaftId: id }),
                );
              ausfuehren((neu) => austrittZuruecknehmen(b, neu, id, wer()));
            }}
          >
            Austritt zurücknehmen
          </button>
        )}
      </div>
      {offen && (
        <fieldset style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}>
          <legend>Austritt erfassen</legend>
          <label>
            Kündigung am (optional){' '}
            <input
              type="date"
              style={eingabe}
              value={kuendigung}
              onChange={(e) => setKuendigung(e.target.value)}
            />
          </label>
          <label>
            Austritt zum{' '}
            <input
              type="date"
              style={eingabe}
              value={austritt}
              onChange={(e) => setAustritt(e.target.value)}
            />
          </label>
          <label>
            Grund (optional){' '}
            <input style={eingabe} value={grund} onChange={(e) => setGrund(e.target.value)} />
          </label>
          {m.teilnehmer.length > 1 && (
            <p style={{ margin: 0, fontSize: 13 }}>
              Familie: Alle Teilnehmer scheiden am Austrittstag mit aus.
            </p>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              disabled={austritt === ''}
              onClick={() => {
                const angaben = {
                  austritt,
                  ...(kuendigung ? { kuendigungAm: kuendigung } : {}),
                  ...(grund.trim() ? { grund } : {}),
                };
                const maschine = abgleichMaschine();
                if (maschine)
                  return alsAktion(() =>
                    aktionAusfuehren(maschine, 'austritt-erfassen', {
                      mitgliedschaftId: id,
                      austritt: angaben,
                    }),
                  );
                ausfuehren((neu) => austrittErfassen(b, neu, id, angaben, wer()));
              }}
            >
              Speichern
            </button>
            <button type="button" style={knopf} onClick={() => setOffen(false)}>
              Abbrechen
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
  );
}

export function AustrittErfassen(props: ComponentProps<typeof AustrittErfassenInnen>) {
  return (
    <Schreibschutz>
      <AustrittErfassenInnen {...props} />
    </Schreibschutz>
  );
}
