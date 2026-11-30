// What the sync machine needs from the write lock (decision F′): whether the lock regime is on, the mark of
// the lock this device holds, and a way to say that the server refused a package for want of the lock. Kept
// apart so the machine does not depend on the lock service.
import type { FehlerArt } from '../../logic/server/protokoll';

export interface SperrZugang {
  /** Is the regime on (club server, rights on)? Off: packages go without a mark, as before. */
  aktiv(): boolean;
  /** The mark of the lock held now; `undefined` = none (then nothing may be sent while the regime is on). */
  marke(): string | undefined;
  /** The server refused a package or a full state for want of the lock (`sperre`, `sperre-verloren`, `keine-sitzung`). */
  abgelehnt(art: FehlerArt): void;
}
