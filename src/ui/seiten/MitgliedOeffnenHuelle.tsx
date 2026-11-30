import { useState, type ReactNode } from 'react';
import { darfMitgliedOeffnen, offenesMitglied } from '../../logic/rechte/mitgliedOeffnen';
import { heute } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { MitgliedDetailSeite } from './MitgliedDetail';

/**
 * A page that can open members („Rückstände“, „Mandate“, „Einzug“ with „Zahlart nachtragen“): the list gets
 * `onOeffnen` only when the user may read „Mitglieder“ (UI-18), so „Mitglied öffnen“ is hidden otherwise
 * (UI-2). The remembered member is dropped when the right is gone. UI-17: the list stays mounted (only
 * hidden) while a member is open, so a statement being assigned keeps its file and assignments.
 */
export function MitgliedOeffnenHuelle({
  liste,
}: {
  liste: (onOeffnen: ((personId: string) => void) | undefined) => ReactNode;
}) {
  const { stand } = useBestand();
  const [gemerkt, setOffen] = useState<string>();
  const b = stand?.abbildung.bestand;
  const darf = b !== undefined && darfMitgliedOeffnen(b, benutzerName(), heute());
  const offen = b ? offenesMitglied(b, benutzerName(), heute(), gemerkt) : undefined;
  return (
    <>
      {offen && (
        <MitgliedDetailSeite
          key={offen}
          personId={offen}
          onZurueck={() => setOffen(undefined)}
          onOeffnen={setOffen}
        />
      )}
      <div hidden={offen !== undefined}>{liste(darf ? setOffen : undefined)}</div>
    </>
  );
}
