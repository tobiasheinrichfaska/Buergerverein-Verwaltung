import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// No React testing library in the repo: guard the source of the stock provider instead.
const bestand = readFileSync('src/ui/bestand.tsx', 'utf8');
const hinweis = readFileSync('src/ui/SpeicherHinweis.tsx', 'utf8');

describe('bestand.tsx / SpeicherHinweis.tsx', () => {
  it('shows a warning when Web Locks are missing', () => {
    expect(hinweis).toContain('navigator.locks');
    expect(hinweis).toContain(
      'Dieser Browser kann nicht verhindern, dass zwei Tabs gleichzeitig schreiben',
    );
  });
  it('reports a failed write regardless of a reload under way', () => {
    // the error branch must not be conditional on the load counter
    expect(bestand).not.toMatch(/meine === ladung\.current &&\s*setSpeicher/);
    expect(bestand).toMatch(/\(err: unknown\) => setSpeicher\(\{ art: 'nicht-gespeichert'/);
  });
  it('updates standRef synchronously in uebernehmen and bestandErsetzen', () => {
    expect(bestand.match(/standRef\.current = neu;/g)?.length).toBe(2);
  });
});
