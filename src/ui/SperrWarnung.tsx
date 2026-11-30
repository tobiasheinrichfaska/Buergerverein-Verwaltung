import type { FristStand } from '../logic/geraete/frist';

/** Warning bar from day 7 without contact, with the button to reach the server now; nothing otherwise. */
export function SperrWarnung({
  stand,
  onAbgleichen,
  beschaeftigt = false,
  fehler,
}: {
  stand: FristStand;
  onAbgleichen?: () => void;
  beschaeftigt?: boolean;
  fehler?: string | undefined;
}) {
  if (stand.art !== 'warnung') return null;
  return (
    <p
      role="alert"
      style={{
        margin: 0,
        padding: 8,
        background: '#fff8c5',
        borderRadius: 6,
        display: 'flex',
        gap: 8,
        flexWrap: 'wrap',
        alignItems: 'center',
      }}
    >
      <span>{stand.grund}</span>
      {fehler && <span>{fehler}</span>}
      {onAbgleichen && (
        <button type="button" onClick={onAbgleichen} disabled={beschaeftigt}>
          {beschaeftigt ? 'Gleiche ab …' : 'Jetzt abgleichen'}
        </button>
      )}
    </p>
  );
}
