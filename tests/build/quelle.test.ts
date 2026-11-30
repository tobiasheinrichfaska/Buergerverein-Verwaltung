import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { QUELLTEXT_URL } from '../../src/daten/quelle';

describe('Quelltext-Link (AGPL §13)', () => {
  it('ist eine https-URL', () => {
    expect(QUELLTEXT_URL).toMatch(/^https:\/\/[^\s]+$/);
  });

  it('die Seite Hilfe zeigt ihn als einfachen Link', () => {
    const seite = readFileSync(new URL('../../src/ui/seiten/Hilfe.tsx', import.meta.url), 'utf8');
    expect(seite).toContain('QUELLTEXT_URL');
    expect(seite).toContain('rel="noopener noreferrer"');
  });
});
