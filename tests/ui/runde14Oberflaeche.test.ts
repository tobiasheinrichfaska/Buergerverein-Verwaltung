import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The pages have no rendering test environment: the wiring is checked in the source, the decisions sit in
// pure helpers that are tested on their own.
const lesen = (seite: string) => readFileSync(seite, 'utf8').replace(/\s+/g, ' ');

describe('a changed field „Austritt“ on the member page', () => {
  it('takes the family’s participations along, like the entry day does', () => {
    expect(lesen('src/ui/seiten/MitgliedDetail.tsx')).toContain(
      "feld === 'austritt' ? austrittNachziehen(b, r, neu, objektId, wer)",
    );
  });
});
