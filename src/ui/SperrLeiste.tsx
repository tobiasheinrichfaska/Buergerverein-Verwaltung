// The bar of the write lock above the wheels (decision F′): who writes, „Schreiben“, „Fertig“, the question
// after 60 minutes, the notice about a lost lock. Nothing shows without the lock regime.
import type { Stufe } from '../logic/sperre/oberflaeche';
import { useSperre } from './sperreKontext';
import { useSperreAufheben } from './sperreAktionen';

const FARBE: Record<Stufe, string> = {
  ok: '#dafbe1',
  hinweis: '#fff8c5',
  warnung: '#ffe8b0',
  fehler: '#ffebe9',
};

export function SperrLeiste() {
  const { dienst, ansicht } = useSperre();
  const aufheben = useSperreAufheben();
  const o = ansicht.oberflaeche;
  if (!dienst || !o.aktiv) return null;
  const busy = ansicht.beschaeftigt !== undefined;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div
        role="status"
        aria-label="Schreibsperre"
        style={{
          padding: 8,
          background: FARBE[o.stufe],
          fontSize: 14,
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        <span>{ansicht.beschaeftigt ?? o.text}</span>
        {o.knoepfe.schreiben && (
          <button type="button" disabled={busy} onClick={() => void dienst.schreiben()}>
            Schreiben
          </button>
        )}
        {o.knoepfe.fertig && (
          <button type="button" disabled={busy} onClick={() => void dienst.fertig()}>
            Fertig
          </button>
        )}
        {o.knoepfe.aufheben && (
          <button type="button" disabled={busy} onClick={() => void aufheben()}>
            Sperre aufheben
          </button>
        )}
        {o.knoepfe.verstanden && (
          <button type="button" disabled={busy} onClick={() => void dienst.verstanden()}>
            Verstanden
          </button>
        )}
      </div>
      {ansicht.rueckfrage && (
        <div
          role="alertdialog"
          aria-label="Weiterschreiben?"
          style={{
            padding: 8,
            background: '#fff8c5',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <span>Du schreibst seit über einer Stunde. Möchtest Du weiterschreiben?</span>
          <button type="button" onClick={() => void dienst.rueckfrageBeantworten(true)}>
            Weiterschreiben
          </button>
          <button type="button" onClick={() => void dienst.rueckfrageBeantworten(false)}>
            Fertig
          </button>
        </div>
      )}
      {ansicht.meldung && (
        <p
          role={ansicht.meldung.art === 'fehler' ? 'alert' : 'status'}
          style={{
            margin: 0,
            padding: 6,
            textAlign: 'center',
            fontSize: 14,
            background:
              ansicht.meldung.art === 'fehler'
                ? '#ffebe9'
                : ansicht.meldung.art === 'ok'
                  ? '#dafbe1'
                  : '#fff8c5',
          }}
        >
          {ansicht.meldung.text}{' '}
          <button type="button" onClick={() => dienst.meldungLoeschen()}>
            Schließen
          </button>
        </p>
      )}
    </div>
  );
}
