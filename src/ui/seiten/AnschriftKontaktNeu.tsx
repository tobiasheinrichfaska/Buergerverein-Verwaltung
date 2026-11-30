import { Schreibschutz } from '../Schreibschutz';
import { useState, type ComponentProps } from 'react';
import { KONTAKTART } from '../../logic/ansichten/mitgliedDetail';
import {
  anschriftAnlegen,
  kontaktAnlegen,
  KONTAKTARTEN,
  type AnschriftDaten,
  type Kontaktart,
} from '../../logic/modell/mitglied';
import type { Bestand } from '../../logic/modell/typen';
import { jetzt } from '../../logic/zeit';

const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;

const ANSCHRIFTFELDER: [keyof AnschriftDaten, string][] = [
  ['zusatz', 'Zusatz'],
  ['strasse', 'Straße'],
  ['hausnummer', 'Hausnummer'],
  ['plz', 'PLZ'],
  ['ort', 'Ort'],
  ['land', 'Land'],
];

/** Buttons „Anschrift hinzufügen“ and „Kontakt hinzufügen“ for a person: new objects of the stock. */
function AnschriftKontaktNeuInnen({
  b,
  personId,
  benutzer,
  geraet,
  onAendern,
}: {
  b: Bestand;
  personId: string;
  benutzer: string;
  geraet: string;
  onAendern: (bau: (neu: () => string) => Bestand) => Promise<void>;
}) {
  const [art, setArt] = useState<'anschrift' | 'kontakt'>();
  const [anschrift, setAnschrift] = useState<AnschriftDaten>({});
  const [anschriftsart, setAnschriftsart] = useState<'haupt' | 'post'>('haupt');
  const [kontaktart, setKontaktart] = useState<Kontaktart>('email');
  const [wert, setWert] = useState('');
  const [fehler, setFehler] = useState<string>();
  const wer = () => ({ am: jetzt(), von: benutzer, geraet });
  // the inputs are cleared only once the change is stored (NEU-E)
  const ausfuehren = async (bau: (neu: () => string) => Bestand) => {
    try {
      await onAendern(bau);
      setArt(undefined);
      setAnschrift({});
      setWert('');
      setFehler(undefined);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={knopf} onClick={() => setArt('anschrift')}>
          Anschrift hinzufügen
        </button>
        <button type="button" style={knopf} onClick={() => setArt('kontakt')}>
          Kontakt hinzufügen
        </button>
      </div>
      {art === 'anschrift' && (
        <fieldset style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}>
          <legend>Anschrift hinzufügen</legend>
          <label>
            Art{' '}
            <select
              style={eingabe}
              value={anschriftsart}
              onChange={(e) => setAnschriftsart(e.target.value === 'post' ? 'post' : 'haupt')}
            >
              <option value="haupt">Anschrift</option>
              <option value="post">Postanschrift</option>
            </select>
          </label>
          {ANSCHRIFTFELDER.map(([feld, name]) => (
            <label key={feld}>
              {name}{' '}
              <input
                style={eingabe}
                value={anschrift[feld] ?? ''}
                onChange={(e) => setAnschrift({ ...anschrift, [feld]: e.target.value })}
              />
            </label>
          ))}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              onClick={() =>
                ausfuehren(
                  (neu) =>
                    anschriftAnlegen(b, neu, personId, anschriftsart, anschrift, wer()).bestand,
                )
              }
            >
              Speichern
            </button>
            <button type="button" style={knopf} onClick={() => setArt(undefined)}>
              Abbrechen
            </button>
          </div>
        </fieldset>
      )}
      {art === 'kontakt' && (
        <fieldset style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}>
          <legend>Kontakt hinzufügen</legend>
          <label>
            Art{' '}
            <select
              style={eingabe}
              value={kontaktart}
              onChange={(e) => setKontaktart(e.target.value as Kontaktart)}
            >
              {KONTAKTARTEN.map((k) => (
                <option key={k} value={k}>
                  {KONTAKTART[k] ?? k}
                </option>
              ))}
            </select>
          </label>
          <label>
            Wert <input style={eingabe} value={wert} onChange={(e) => setWert(e.target.value)} />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              onClick={() =>
                ausfuehren(
                  (neu) => kontaktAnlegen(b, neu, personId, kontaktart, wert, wer()).bestand,
                )
              }
            >
              Speichern
            </button>
            <button type="button" style={knopf} onClick={() => setArt(undefined)}>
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

export function AnschriftKontaktNeu(props: ComponentProps<typeof AnschriftKontaktNeuInnen>) {
  return (
    <Schreibschutz>
      <AnschriftKontaktNeuInnen {...props} />
    </Schreibschutz>
  );
}
