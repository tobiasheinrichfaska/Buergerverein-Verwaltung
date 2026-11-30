import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HilfeInhalt } from './HilfeInhalt';

const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;

const FOKUSSIERBAR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The help as a panel over the app (full width on a phone). The app below stays as it is: it is only made
 * inert while the panel is open, so nothing typed there is lost. Escape or „Schließen“ closes the panel
 * and gives the focus back to where it was; Tab stays inside the panel.
 */
export function HilfeFenster({
  startThema,
  onSchliessen,
}: {
  startThema: string | undefined;
  onSchliessen: () => void;
}) {
  const [verlauf, setVerlauf] = useState<(string | undefined)[]>([startThema]);
  const [suche, setSuche] = useState('');
  const tafel = useRef<HTMLDivElement>(null);
  const titel = useRef<HTMLHeadingElement>(null);
  const thema = verlauf.at(-1);
  const zeigen = (id: string | undefined) => {
    setSuche('');
    setVerlauf((v) => (v.at(-1) === id ? v : [...v, id]));
  };

  useEffect(() => {
    const vorher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const app = document.getElementById('root');
    app?.setAttribute('inert', '');
    if (startThema === undefined) titel.current?.focus();
    return () => {
      app?.removeAttribute('inert');
      if (vorher?.isConnected) vorher.focus();
    };
    // runs once: a new start makes a new window (key), so `startThema` never changes in one
  }, [startThema]);

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSchliessen();
        return;
      }
      if (e.key !== 'Tab' || !tafel.current) return;
      const ziele = [...tafel.current.querySelectorAll<HTMLElement>(FOKUSSIERBAR)];
      const erstes = ziele[0];
      const letztes = ziele.at(-1);
      if (!erstes || !letztes) return;
      const drin = tafel.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === erstes || !drin)) {
        e.preventDefault();
        letztes.focus();
      } else if (!e.shiftKey && (document.activeElement === letztes || !drin)) {
        e.preventDefault();
        erstes.focus();
      }
    };
    document.addEventListener('keydown', taste);
    return () => document.removeEventListener('keydown', taste);
  }, [onSchliessen]);

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(0, 0, 0, 0.35)',
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSchliessen();
      }}
    >
      <div
        ref={tafel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hilfe-fenster-titel"
        style={{
          width: 'min(560px, 100%)',
          height: '100%',
          boxSizing: 'border-box',
          overflowY: 'auto',
          background: '#fff',
          color: '#1d232a',
          colorScheme: 'light',
          padding: '12px 16px 32px',
          boxShadow: '-4px 0 16px rgba(0, 0, 0, 0.2)',
          display: 'grid',
          alignContent: 'start',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <h2
            id="hilfe-fenster-titel"
            ref={titel}
            tabIndex={-1}
            style={{ margin: 0, fontSize: 20, flex: 1, outline: 'none' }}
          >
            Hilfe
          </h2>
          {verlauf.length > 1 && (
            <button type="button" style={knopf} onClick={() => setVerlauf((v) => v.slice(0, -1))}>
              ← Zurück
            </button>
          )}
          {thema !== undefined && (
            <button type="button" style={knopf} onClick={() => zeigen(undefined)}>
              Inhalt
            </button>
          )}
          <button type="button" style={knopf} onClick={onSchliessen}>
            Schließen
          </button>
        </div>
        <HilfeInhalt themaId={thema} onThema={zeigen} suche={suche} onSuche={setSuche} />
      </div>
    </div>,
    document.body,
  );
}
