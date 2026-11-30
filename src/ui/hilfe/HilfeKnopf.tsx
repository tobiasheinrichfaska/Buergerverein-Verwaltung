import type { HilfeOrt } from '../../logic/hilfe/orte';
import { useHilfe } from './hilfeKontext';

const stil = {
  padding: '4px 10px',
  font: 'inherit',
  fontSize: 14,
  borderRadius: 999,
  border: '1px solid #0969da',
  background: '#ddf4ff',
  color: '#0550ae',
  cursor: 'pointer',
} as const;

/**
 * „Hilfe zu dieser Seite“: opens the topic of the place given, of a topic, or else of the place the
 * page reports. Works without rights and in read-only mode (it changes nothing).
 */
export function HilfeKnopf({
  ort,
  thema,
  text = 'Hilfe zu dieser Seite',
}: {
  ort?: HilfeOrt;
  thema?: string;
  text?: string;
}) {
  const { oeffnen } = useHilfe();
  return (
    <button
      type="button"
      style={stil}
      aria-haspopup="dialog"
      onClick={() =>
        oeffnen(
          thema !== undefined
            ? { art: 'thema', id: thema }
            : { art: 'ort', ...(ort !== undefined ? { ort } : {}) },
        )
      }
    >
      <span aria-hidden="true">? </span>
      {text}
    </button>
  );
}

/** The row on top of a page with the help button on the right. */
export function HilfeLeiste({ ort }: { ort?: HilfeOrt }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 8px' }}>
      <HilfeKnopf {...(ort !== undefined ? { ort } : {})} />
    </div>
  );
}
