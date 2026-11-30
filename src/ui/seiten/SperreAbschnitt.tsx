import { useState } from 'react';
import {
  OFFLINE_DAUERN,
  OFFLINE_HINWEIS,
  OFFLINE_VORSCHLAG_TAGE,
  dauerText,
} from '../../logic/sperre/offline';
import { useSperre } from '../sperreKontext';
import { useSperreAufheben } from '../sperreAktionen';

const input = { padding: 8, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };

/**
 * Section „Offline-Sperre“ on the page „Geräte“: take it for a chosen time, give it back, see who has the lock
 * and lift it. Shows only while the club works with the write lock; the notice is the club's wording.
 */
export function SperreAbschnitt() {
  const { dienst, ansicht } = useSperre();
  const aufheben = useSperreAufheben();
  const [tage, setTage] = useState(OFFLINE_VORSCHLAG_TAGE);
  const o = ansicht.oberflaeche;
  if (!dienst || !o.aktiv) return null;
  const busy = ansicht.beschaeftigt !== undefined;
  const z = ansicht.zustand;
  const kannBeantragen = z.art === 'frei' || z.art === 'verloren' || z.art === 'aufgehoben';
  return (
    <section aria-labelledby="offline-sperre-titel" style={{ display: 'grid', gap: 8 }}>
      <h3 id="offline-sperre-titel" style={{ margin: '8px 0 0', fontSize: 16 }}>
        Offline-Sperre
      </h3>
      <p role="note" style={{ margin: 0, padding: 8, borderRadius: 6, background: '#fff8c5' }}>
        {OFFLINE_HINWEIS}
      </p>
      <p style={{ margin: 0 }}>
        <strong>Stand:</strong> {ansicht.beschaeftigt ?? o.text}
      </p>
      {kannBeantragen && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 4 }}>
            Dauer
            <select style={input} value={tage} onChange={(e) => setTage(Number(e.target.value))}>
              {[...OFFLINE_DAUERN]
                .sort((a, b) => a - b)
                .map((t) => (
                  <option key={t} value={t}>
                    {dauerText(t)}
                    {t === OFFLINE_VORSCHLAG_TAGE ? ' (vorgesehen)' : ''}
                  </option>
                ))}
            </select>
          </label>
          <button type="button" disabled={busy} onClick={() => void dienst.offlineBeantragen(tage)}>
            Offline-Sperre beantragen
          </button>
        </div>
      )}
      {z.art === 'meine-offline' && (
        <div>
          <button type="button" disabled={busy} onClick={() => void dienst.offlineZurueckgeben()}>
            Offline-Sperre zurückgeben
          </button>{' '}
          <small>
            Dazu braucht dieses Gerät eine Verbindung zum Server: die Änderungen werden hochgeladen,
            dann endet die Sperre.
          </small>
        </div>
      )}
      {o.knoepfe.aufheben && (
        <div>
          <button type="button" disabled={busy} onClick={() => void aufheben()}>
            Sperre aufheben
          </button>{' '}
          <small>Nur mit Schreibrecht am Server.</small>
        </div>
      )}
      {o.knoepfe.verstanden && (
        <div>
          <button type="button" disabled={busy} onClick={() => void dienst.verstanden()}>
            Verstanden
          </button>
        </div>
      )}
    </section>
  );
}
