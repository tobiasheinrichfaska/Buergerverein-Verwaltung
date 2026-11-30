// Where the machine reads and writes the club's stock record (confirmed stock, application state and
// pending own transactions together, `logic/speicher/anwendstand`). In the app the stock provider can hand
// in its in-memory copy; by default the device store is used (`ablage.ts`). Writes run one after the other.
import { bestandLaden, bestandSpeichern, type BlockLeser, type Kasten } from '../ablage';
import type { Vereinsstand } from '../../logic/speicher/vereinsstand';

export interface StandQuelle {
  /** The record, or `undefined` while the device holds none yet. A stored record that cannot be read throws. */
  lesen(): Promise<Vereinsstand | undefined>;
  schreiben(stand: Vereinsstand): Promise<void>;
}

/** `leser`: where the blocks are turned into the stock (the machine passes the worker). */
export function kastenQuelle(k: Kasten, leser?: BlockLeser): StandQuelle {
  return {
    async lesen() {
      const g = await bestandLaden(k, leser);
      if (g.art === 'da') return g.stand;
      if (g.art === 'unlesbar')
        throw new Error(`Der gespeicherte Bestand ist nicht lesbar: ${g.grund}`);
      return undefined;
    },
    schreiben: (s) => bestandSpeichern(k, s),
  };
}
