import { useState } from 'react';
import { useBestand } from '../bestandKontext';
import { VERGLEICH } from '../vergleichBeschriftung';

/**
 * Page „Übernahme › Vergleich“: the counts of the taken-over stock to compare with SPG, as a table
 * and as text to copy.
 */
export function Vergleich() {
  const { stand } = useBestand();
  const [kopiert, setKopiert] = useState(false);
  const [kopierFehler, setKopierFehler] = useState(false);
  if (!stand) return <p>Der Bestand wird geladen …</p>;
  const zeilen = Object.entries(stand.abbildung.vergleich).map(
    ([k, n]) => [VERGLEICH[k] ?? k, n.toLocaleString('de-DE')] as const,
  );
  const text = [`Vergleich – ${stand.datei}`, ...zeilen.map(([k, n]) => `${k}: ${n}`)].join('\n');
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Vergleich mit SPG</h2>
      <p style={{ margin: 0 }}>Zahlen aus {stand.datei} – zum Gegenprüfen mit SPG-Verein 4.</p>
      <button
        type="button"
        style={{
          padding: '10px 14px',
          borderRadius: 8,
          border: '1px solid #d0d7de',
          background: '#f6f8fa',
          font: 'inherit',
          width: 'fit-content',
        }}
        onClick={() => {
          setKopiert(false);
          setKopierFehler(false);
          const zwischenablage = navigator.clipboard as Clipboard | undefined;
          if (!zwischenablage) return setKopierFehler(true);
          zwischenablage.writeText(text).then(
            () => setKopiert(true),
            () => setKopierFehler(true),
          );
        }}
      >
        {kopiert ? 'Kopiert ✓' : 'Als Text kopieren'}
      </button>
      {kopierFehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          Kopieren nicht möglich (Zwischenablage gesperrt oder nicht verfügbar).
        </p>
      )}
      {zeilen.length === 0 ? (
        <p style={{ margin: 0 }}>Keine Vergleichszahlen vorhanden.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 14 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #d0d7de', padding: 4 }}>
                  Angabe
                </th>
                <th style={{ textAlign: 'right', borderBottom: '1px solid #d0d7de', padding: 4 }}>
                  Anzahl
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map(([k, n]) => (
                <tr key={k}>
                  <td style={{ padding: 4 }}>{k}</td>
                  <td style={{ padding: 4, textAlign: 'right' }}>{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
