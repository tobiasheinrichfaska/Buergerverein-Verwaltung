import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Round 11 of the audit (2026-11-28): the pages have no rendering test environment, so the wiring is
// checked in the source.
const lesen = (seite: string) => readFileSync(seite, 'utf8');

describe('R11-1: „Ablegen“ empties the file field after storing', () => {
  // After „Speichern“ the page forgot the file but the field still showed its name; choosing the same file
  // again fires no change event, so filing it for a second person ended with „Bitte eine Datei wählen.“
  it('the file input is remounted by a key that changes after a successful store', () => {
    const s = lesen('src/ui/seiten/Ablegen.tsx');
    expect(s).toMatch(/key=\{dateiFeld\}\s+type="file"/);
    const erfolg = s.slice(s.indexOf('abgelegt ('), s.indexOf('} catch (e)'));
    expect(erfolg).toContain('setDatei(undefined)');
    expect(erfolg).toContain('setDateiFeld(');
  });
});
