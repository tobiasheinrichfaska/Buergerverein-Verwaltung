import { useState } from 'react';
import { HilfeInhalt } from '../hilfe/HilfeInhalt';
import { QUELLTEXT_URL } from '../../daten/quelle';
import lizenzen from '../../daten/lizenzen.txt?raw';

/**
 * Page „Ich › Hilfe“: the whole help without context — table of contents by task area, search, every
 * topic — and the licence texts of the libraries used.
 */
export function Hilfe() {
  const [thema, setThema] = useState<string>();
  const [suche, setSuche] = useState('');
  return (
    <section style={{ display: 'grid', gap: 10, maxWidth: 720 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 20, flex: 1 }}>Hilfe</h2>
        {thema !== undefined && (
          <button
            type="button"
            onClick={() => setThema(undefined)}
            style={{
              padding: '6px 12px',
              font: 'inherit',
              borderRadius: 6,
              border: '1px solid #d0d7de',
              background: '#f6f8fa',
              cursor: 'pointer',
            }}
          >
            Inhalt
          </button>
        )}
      </div>
      <HilfeInhalt themaId={thema} onThema={setThema} suche={suche} onSuche={setSuche} />
      <p style={{ margin: 0, fontSize: 14 }}>
        Dieses Programm steht unter der GNU Affero General Public License v3. Den Quelltext finden
        Sie unter{' '}
        <a href={QUELLTEXT_URL} target="_blank" rel="noopener noreferrer">
          {QUELLTEXT_URL}
        </a>
      </p>
      <details style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
        <summary style={{ fontWeight: 600, cursor: 'pointer' }}>
          Lizenzen der verwendeten Bibliotheken
        </summary>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: '8px 0 0' }}>{lizenzen}</pre>
      </details>
    </section>
  );
}
