import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// UI-17: „Mitglied öffnen“ during the statement assignment replaced the list and lost the file and the
// assignments. The list must stay mounted (hidden) while the member is open; since UI-2 the shell
// `MitgliedOeffnenHuelle` does that for every page that opens members.
describe('the page „Rückstände“ with a member open', () => {
  it('keeps the list mounted, only hidden', () => {
    const r = readFileSync('src/ui/seiten/RueckstaendeReiter.tsx', 'utf8');
    expect(r).toContain('<MitgliedOeffnenHuelle liste={(o) => <Rueckstaende onOeffnen={o} />} />');
    const s = readFileSync('src/ui/seiten/MitgliedOeffnenHuelle.tsx', 'utf8');
    expect(s).not.toMatch(/if \(offen\)\s*return/);
    expect(s).toMatch(
      /<div hidden=\{offen !== undefined\}>\{liste\(darf \? setOffen : undefined\)\}<\/div>/,
    );
  });
});
