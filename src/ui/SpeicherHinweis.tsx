import { GESPEICHERT_WIRD, useBestand } from './bestandKontext';

/** Text shown when the browser has no Web Locks: nothing stops two tabs from writing at once. */
export const OHNE_WEB_LOCKS =
  'Dieser Browser kann nicht verhindern, dass zwei Tabs gleichzeitig schreiben – bitte nur einen Tab offen halten.';

const ohneWebLocks = () => typeof navigator !== 'undefined' && !navigator.locks;

/** Says so on every page when the last write to the device failed (the change lives in memory only). */
export function SpeicherHinweis() {
  const { speicher } = useBestand();
  const warnung = ohneWebLocks() && (
    <p role="status" style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
      {OHNE_WEB_LOCKS}
    </p>
  );
  if (speicher.art !== 'nicht-gespeichert' || speicher.grund === GESPEICHERT_WIRD)
    return warnung || null;
  return (
    <>
      {warnung}
      <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
        Nicht auf diesem Gerät gespeichert: {speicher.grund}. Änderungen gehen beim Neuladen
        verloren.
      </p>
    </>
  );
}
