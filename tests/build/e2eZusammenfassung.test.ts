import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { UEBERSPRUNGEN, zusammenfassen } = require('../e2e/zusammenfassung.cjs') as {
  UEBERSPRUNGEN: number;
  zusammenfassen: (l: [string, number | null][]) => {
    zeilen: string[];
    summe: string;
    exitCode: number;
  };
};

// The run script counted scenarios that skip themselves without php (16, 17) as passed
describe('the summary of the browser scenarios', () => {
  it('reports skipped scenarios as skipped, not as passed, and they do not fail the run', () => {
    const z = zusammenfassen([
      ['01-anmeldung.cjs', 0],
      ['16-schluesselwechsel.cjs', UEBERSPRUNGEN],
      ['17-schwaerzen.cjs', UEBERSPRUNGEN],
    ]);
    expect(z.summe).toBe(
      '3 Szenarien: 1 bestanden, 0 fehlgeschlagen, 2 übersprungen, 0 nicht lauffähig',
    );
    expect(z.zeilen[1]).toMatch(/^ {2}übersprungen +16-schluesselwechsel\.cjs$/);
    expect(z.exitCode).toBe(0);
  });

  it('a failure or a scenario that cannot run fails the run', () => {
    expect(zusammenfassen([['08-barrierefreiheit.cjs', 1]]).exitCode).toBe(1);
    expect(zusammenfassen([['01-anmeldung.cjs', 2]]).exitCode).toBe(1);
    expect(zusammenfassen([['01-anmeldung.cjs', null]]).summe).toContain('1 fehlgeschlagen');
  });

  it('the php scenarios exit with the skip code and the run script uses the summary', () => {
    for (const f of ['16-schluesselwechsel.cjs', '17-schwaerzen.cjs']) {
      const s = readFileSync(`tests/e2e/${f}`, 'utf8');
      expect(s, f).toContain('process.exit(UEBERSPRUNGEN)');
      expect(s, f).not.toMatch(/ist nicht vorhanden',\s*\);\s*process\.exit\(0\)/);
    }
    expect(readFileSync('tests/e2e/alle.cjs', 'utf8')).toContain('zusammenfassen(laeufe)');
  });

  it('scenario 08 expects the title of the page „Import“ of this build', () => {
    const s = readFileSync('tests/e2e/08-barrierefreiheit.cjs', 'utf8');
    expect(s).not.toContain("'SPG-Sicherung einlesen'");
    expect(s).toContain("['Import · Übernahme', 'Import']");
    expect(readFileSync('src/ui/seiten/ImportLeer.tsx', 'utf8')).toContain('<h2>Import</h2>');
  });
});
