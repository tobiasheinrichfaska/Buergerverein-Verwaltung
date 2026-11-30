import { useState } from 'react';
import { abgleichMaschine } from '../io/abgleich/aktion';
import { Schreibschutz } from './Schreibschutz';
import { useBestand } from './bestandKontext';

const knopf = {
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  font: 'inherit',
} as const;

/**
 * „Vollstand sichern“: the state of the stock after the last receipt number, packed, sealed with the club
 * key and signed by this device, laid on the club's server. A new or re-enabled device starts from it.
 */
export function VollstandSichern() {
  const { stand, beispiel } = useBestand();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string>();
  const [fertig, setFertig] = useState<string>();

  const los = async () => {
    if (!stand) return;
    setFehler(undefined);
    setFertig(undefined);
    setLaeuft(true);
    try {
      const m = abgleichMaschine();
      // part of the club: the confirmed stock, sealed with the CLUB key (every device can open it)
      if (!m)
        throw new Error(
          'Dieses Gerät gehört noch zu keinem Verein am Server (Seite „Geräte“: Verein gründen oder koppeln).',
        );
      const r = await m.vollstandSichern();
      setFertig(
        `Vollstand vom ${r.id} abgelegt (nach Eingang ${r.kopf.eingang}, ${Math.max(1, Math.round(r.bytes / 1024)).toLocaleString('de-DE')} KB).`,
      );
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div
      style={{
        display: 'grid',
        gap: 10,
        padding: 12,
        border: '1px solid #d0d7de',
        borderRadius: 8,
      }}
    >
      <h3 style={{ margin: 0, fontSize: 17 }}>Vollstand sichern (Server)</h3>
      <p style={{ margin: 0 }}>
        Legt den ganzen Stand verschlüsselt auf dem Server des Vereins ab. Ein neues Gerät startet
        davon und holt nur noch, was seither dazukam. Der Server kann ihn nicht lesen.
      </p>
      {beispiel && (
        <p style={{ margin: 0, color: '#9a6700' }}>
          Es ist nur der Beispielverein geladen (erfundene Daten).
        </p>
      )}
      <Schreibschutz>
        <button
          type="button"
          style={{ ...knopf, width: 'fit-content' }}
          disabled={!stand || laeuft}
          onClick={() => void los()}
        >
          {laeuft ? 'Lege ab …' : 'Vollstand sichern'}
        </button>
      </Schreibschutz>
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
      {fertig && (
        <p role="status" style={{ margin: 0, color: '#1a7f37' }}>
          {fertig} ✓
        </p>
      )}
    </div>
  );
}
