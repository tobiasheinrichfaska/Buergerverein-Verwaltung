import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// browser finding 6: with a failing storage the page „Neues Mitglied“ showed the storage warning and, next to
// it, „Mitglied … angelegt, Mitgliedsnummer …“. Success may only follow the stored write.
describe('the page „Neues Mitglied“ reports success only once the member is stored', () => {
  const s = readFileSync('src/ui/seiten/MitgliedNeu.tsx', 'utf8');

  it('waits for the write instead of only handing it over', () => {
    expect(s).not.toContain('bestandAendern(');
    expect(s).toMatch(
      /await bestandSchreiben\(x\.bestand\)[\s\S]{0,300}r = x;[\s\S]{0,200}setErfolg\(\{/,
    );
  });

  it('clears an earlier success before each attempt', () => {
    expect(s).toMatch(/const speichern = async \(\) => \{[\s\S]{0,200}setErfolg\(undefined\);/);
  });
});
