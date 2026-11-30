import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hinweisFuer } from '../../src/ui/zustandsTexte';

// Round 5 of the audit (2026-11-28), part A: the pages have no rendering test environment, so the wiring
// is checked in the source and the decision sits in a pure helper.
const lesen = (seite: string) => readFileSync(seite, 'utf8');

describe('R5A-5: the hint on the start passphrase is shown only to its user', () => {
  it('the hint kept for X is not shown to Y, nor after logging out', () => {
    const h = { kennung: 'x', text: 'Am Server wurde sie nicht geändert.' };
    expect(hinweisFuer(h, 'x')).toBe(h.text);
    expect(hinweisFuer(h, 'y')).toBeUndefined();
    expect(hinweisFuer(h, undefined)).toBeUndefined();
    expect(hinweisFuer(undefined, 'x')).toBeUndefined();
  });
  it('the frame keeps the hint with the user and shows it through the helper', () => {
    const s = lesen('src/ui/seiten/Anmeldung.tsx');
    expect(s).toContain('setGemerkt({ kennung, text })');
    expect(s).toContain('const hinweis = hinweisFuer(gemerkt, b.benutzer);');
    expect(s).not.toContain('const [hinweis, setHinweis] = useState<string>();');
  });
});

describe('R5A-6: the history in the member detail says once that entries are left out', () => {
  it('only the line of `ersteN` is left', () => {
    const s = lesen('src/ui/seiten/MitgliedDetail.tsx');
    expect(s).toContain('ersteN(d.verlauf, 100).mehr');
    expect(s).not.toContain('ältere</div>');
    expect(s).not.toContain('d.verlauf.length - 100');
  });
});
