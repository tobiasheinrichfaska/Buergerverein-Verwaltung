import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Round 13 of the audit: the pages have no rendering test environment, so the wiring is checked in the
// source (as in round 12).
const lesen = (seite: string) => readFileSync(seite, 'utf8');

describe('the confirmation of „Schwärzen“ belongs to the person it was opened for', () => {
  it('a change of the chosen person starts the section anew (question and tick are gone)', () => {
    const s = lesen('src/ui/seiten/Datenschutz.tsx');
    expect(s).toMatch(/<SchwaerzenAbschnitt\s+key=\{personId \?\? 'keine'\}/);
  });

  it('warning and button name the person; „Abbrechen“ takes the tick back', () => {
    const s = lesen('src/ui/seiten/SchwaerzenAbschnitt.tsx');
    expect(s).toContain('Die Werte von {name} verschwinden');
    expect(s).toContain('Ja, endgültig schwärzen: {name}');
    expect(s).toMatch(/setFrage\(false\);\s*setVerstanden\(false\);\s*\}\}\s*>\s*Abbrechen/);
  });
});

describe('saving the entry day in the member detail', () => {
  it('takes along what began on the old entry day', () => {
    const s = lesen('src/ui/seiten/MitgliedDetail.tsx');
    expect(s).toContain("feld === 'eintritt' ? eintrittNachziehen(b, r, neu, objektId, wer) : r");
  });
});
