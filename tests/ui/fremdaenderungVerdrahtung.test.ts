import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// No React testing library in the repo: guard the wiring in the sources (the behaviour is tested in
// tests/io/fremdaenderung.test.ts and, with two real windows, in tests/e2e/18-zwei-fenster.cjs).
const kontext = readFileSync('src/ui/benutzerKontext.tsx', 'utf8');

describe('changes by another window: wiring', () => {
  it('the login provider listens and ends the session on a notice', () => {
    expect(kontext).toContain('fremdeAenderungAbonnieren(tresorVon(k.current)');
    expect(kontext).toMatch(
      /serverSitzungLoeschen\(\);\s*benutzerNameSetzen\(undefined\);\s*setBenutzer\(undefined\);/,
    );
  });
  it('after a wipe elsewhere only the notice with „Neu laden“ shows (no silent working)', () => {
    expect(kontext).toContain('if (fremd?.neuLaden)');
    expect(kontext).toContain('window.location.reload()');
  });
  it('after a change of the users the notice shows above the login, never above a logged-in user', () => {
    expect(kontext).toContain('fremd && benutzer === undefined');
  });
  it('logout and idle close the vault without waiting for it (callers are synchronous)', () => {
    expect(kontext.match(/void tresorVon\(k\.current\)\.schliessen\(\)/g)).toHaveLength(2);
  });
});
