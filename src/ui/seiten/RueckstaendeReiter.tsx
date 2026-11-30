import { MitgliedOeffnenHuelle } from './MitgliedOeffnenHuelle';
import { Rueckstaende } from './Rueckstaende';

/** Page „Rückstände“: opens a member from the list and comes back to it (rights and UI-17 in the shell). */
export function RueckstaendeReiter() {
  return <MitgliedOeffnenHuelle liste={(o) => <Rueckstaende onOeffnen={o} />} />;
}
