import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { waechterAnzeige } from '../../src/ui/waechterAnzeige';

describe('what the lock guard shows', () => {
  // a store that cannot be read once left a white page for good: no judgement, only an error
  it('never shows nothing once the first judgement failed', () => {
    expect(waechterAnzeige(false, 'IndexedDB blockiert')).toBe('speicherfehler');
  });
  it('waits only while the first judgement runs', () => {
    expect(waechterAnzeige(false, undefined)).toBe('warten');
  });
  it('keeps the last judgement when a later check fails', () => {
    expect(waechterAnzeige(true, 'IndexedDB blockiert')).toBe('urteil');
  });
  it('the guard uses it and offers to try again', () => {
    const sperre = readFileSync('src/ui/Sperre.tsx', 'utf8');
    expect(sperre).toContain('waechterAnzeige(');
    expect(sperre).toContain('<SpeicherFehlerSeite');
    expect(sperre).toContain('Erneut versuchen');
    expect(sperre).not.toContain('if (ergebnis === undefined) return null;');
  });
});
