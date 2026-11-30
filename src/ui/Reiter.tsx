import type { ReactNode } from 'react';
import type { HilfeOrt } from '../logic/hilfe/orte';
import { useHilfeOrt } from './hilfe/hilfeKontext';

/**
 * A row of tabs inside one page of the wheel: pages that share one place in the tree. Every tab names its
 * help place, and the active one is reported, so „Hilfe zu dieser Seite“ opens the tab's topic.
 */
export function Reiter({
  reiter,
  aktiv,
  onWaehlen,
}: {
  reiter: readonly { readonly id: string; readonly name: string; readonly hilfe: HilfeOrt }[];
  aktiv: string;
  onWaehlen: (id: string) => void;
}): ReactNode {
  const gewaehlt = reiter.find((r) => r.id === aktiv) ?? reiter[0];
  useHilfeOrt(gewaehlt?.hilfe);
  return (
    <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
      {reiter.map((r) => (
        <button
          key={r.id}
          type="button"
          role="tab"
          aria-selected={r.id === aktiv}
          onClick={() => onWaehlen(r.id)}
          style={{
            padding: '6px 12px',
            font: 'inherit',
            borderRadius: 6,
            border: '1px solid #d0d7de',
            background: r.id === aktiv ? '#0969da' : '#f6f8fa',
            color: r.id === aktiv ? '#fff' : 'inherit',
            cursor: 'pointer',
          }}
        >
          {r.name}
        </button>
      ))}
    </div>
  );
}
