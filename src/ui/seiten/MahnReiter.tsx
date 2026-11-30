import { useState } from 'react';
import { Reiter } from '../Reiter';
import { Mahnlauf } from './Mahnlauf';
import { Mahnvorlagen } from './Mahnvorlagen';

/** Page „Läufe“: the dunning run and its templates share one place in the wheel. */
export function MahnReiter() {
  const [reiter, setReiter] = useState('lauf');
  return (
    <>
      <Reiter
        reiter={[
          { id: 'lauf', name: 'Mahnlauf', hilfe: 'laeufe' },
          { id: 'vorlagen', name: 'Vorlagen', hilfe: 'mahnvorlagen' },
        ]}
        aktiv={reiter}
        onWaehlen={setReiter}
      />
      {reiter === 'lauf' ? <Mahnlauf /> : <Mahnvorlagen />}
    </>
  );
}
