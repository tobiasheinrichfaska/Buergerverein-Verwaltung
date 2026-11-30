import { useState } from 'react';
import { Reiter } from '../Reiter';
import { SeiteKontext, useDarfLesen } from '../rechteKontext';
import { Familien } from './Familien';
import { MitgliedDetailSeite } from './MitgliedDetail';
import { Mitglieder } from './Mitglieder';

/** Page „Mitglieder“: the list and the family overview share one place in the wheel. */
export function MitgliederReiter() {
  const [reiter, setReiter] = useState('liste');
  const [offen, setOffen] = useState<string>();
  const familienLesen = useDarfLesen('familien');
  if (offen)
    return (
      <MitgliedDetailSeite
        key={offen}
        personId={offen}
        onZurueck={() => setOffen(undefined)}
        onOeffnen={setOffen}
      />
    );
  return (
    <>
      <Reiter
        reiter={[
          { id: 'liste', name: 'Liste', hilfe: 'mitglieder' },
          ...(familienLesen
            ? [{ id: 'familien', name: 'Familien', hilfe: 'familien' } as const]
            : []),
        ]}
        aktiv={reiter}
        onWaehlen={setReiter}
      />
      {reiter === 'liste' || !familienLesen ? (
        <Mitglieder offen={offen} onOffen={setOffen} />
      ) : (
        <SeiteKontext.Provider value="familien">
          <Familien onOeffnen={setOffen} />
        </SeiteKontext.Provider>
      )}
    </>
  );
}
