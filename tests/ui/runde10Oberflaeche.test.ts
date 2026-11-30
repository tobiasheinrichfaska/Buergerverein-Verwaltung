import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Round 10 of the audit (2026-11-28): the pages have no rendering test environment, so the texts are
// checked in the source.
const lesen = (seite: string) => readFileSync(seite, 'utf8');

describe('DOK-1: „Dokumente“ does not claim a file lies on the server', () => {
  // No code path uploads a document file (`Dokumentquelle.lege` is never called), so a file that is not on
  // this device is not on the server either.
  it('status and tooltip name only this device', () => {
    const s = lesen('src/ui/seiten/Dokumente.tsx');
    expect(s).not.toContain('liegt auf dem Server');
    expect(s).not.toContain('bleibt im Bestand und auf dem Server');
    expect(s).toContain("'liegt nicht auf diesem Gerät'");
  });
});
