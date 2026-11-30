// Common result of every check: defined in the module `sepa-lastschrift` (its value checks return it),
// shared here so the app's checks and the module's speak the same type.
import type { Pruefergebnis } from 'sepa-lastschrift';

export { auffaellig, fehler, gut, type Pruefergebnis } from 'sepa-lastschrift';

/** Does the result call for the user's attention (a wrong value or a note)? */
export const meldenswert = (e: Pruefergebnis): boolean => !e.ok || e.meldung !== undefined;
