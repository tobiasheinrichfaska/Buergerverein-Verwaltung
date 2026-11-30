import { useState } from 'react';
import { Reiter } from '../Reiter';
import { SeiteKontext, useDarfLesen } from '../rechteKontext';
import { Datenschutz } from './Datenschutz';
import { Einstellungen } from './Einstellungen';

/** Page „Einstellungen“: the settings and the data protection tools share one place in the wheel. */
export function EinstellungenReiter() {
  const [reiter, setReiter] = useState('einstellungen');
  const datenschutzLesen = useDarfLesen('datenschutz');
  return (
    <>
      <Reiter
        reiter={[
          { id: 'einstellungen', name: 'Einstellungen', hilfe: 'einstellungen' },
          ...(datenschutzLesen
            ? [{ id: 'datenschutz', name: 'Datenschutz', hilfe: 'datenschutz' } as const]
            : []),
        ]}
        aktiv={reiter}
        onWaehlen={setReiter}
      />
      {reiter === 'einstellungen' || !datenschutzLesen ? (
        <Einstellungen />
      ) : (
        <SeiteKontext.Provider value="datenschutz">
          <Datenschutz />
        </SeiteKontext.Provider>
      )}
    </>
  );
}
