// A loud note when the server holds an app file no signed release names: the device keeps its checked
// copy — the user should tell the club and not reinstall or open the app elsewhere.
import { useState } from 'react';

export function FreigabeWarnung({ warnung }: { warnung: string | undefined }) {
  const [zu, setZu] = useState(false);
  if (!warnung || zu) return null;
  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
        background: '#b42318',
        color: '#fff',
        padding: '10px 14px',
        fontSize: 15,
        lineHeight: 1.35,
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
      }}
    >
      <strong>⚠ Nicht freigegebene Fassung auf dem Server</strong> ({warnung}). Dieses Gerät bleibt
      auf der zuletzt geprüften Fassung. Bitte den Vorstand informieren und die App nicht neu
      installieren.{' '}
      <button
        type="button"
        onClick={() => setZu(true)}
        style={{
          background: 'none',
          border: '1px solid #fff',
          color: '#fff',
          borderRadius: 6,
          padding: '2px 8px',
          marginLeft: 6,
          font: 'inherit',
        }}
      >
        Ausblenden
      </button>
    </div>
  );
}
