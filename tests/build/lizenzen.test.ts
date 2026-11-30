import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { formatiereMd, formatiereTxt, sammeln } from '../../scripts/lizenzen.mjs';

const lesen = (pfad: string) => readFileSync(new URL(pfad, import.meta.url), 'utf8');

describe('Lizenzhinweise der Bibliotheken', () => {
  const text = lesen('../../src/daten/lizenzen.txt');
  const paket = JSON.parse(lesen('../../package.json')) as { dependencies: Record<string, string> };

  it('nennen jede Laufzeit-Abhängigkeit mit dem Lizenztext (npm run lizenzen, wenn sie sich ändert)', () => {
    for (const name of [...Object.keys(paket.dependencies), 'scheduler'])
      expect(text, name).toContain(`== ${name} `);
    expect(text).toContain('Permission is hereby granted');
  });

  it('das Skript findet das Projekt auch unter Windows (kein doppelter Laufwerksbuchstabe aus URL.pathname)', () => {
    expect(lesen('../../scripts/lizenzen.mjs')).not.toMatch(/import\.meta\.url\)\.pathname/);
  });

  it('stehen in der gebauten Seite (Hilfe)', () => {
    expect(lesen('../../src/ui/seiten/Hilfe.tsx')).toContain('lizenzen.txt?raw');
  });

  it('lizenzen.txt und THIRD-PARTY-NOTICES.md entsprechen den installierten Abhängigkeiten (npm run lizenzen)', () => {
    const gefunden: unknown = sammeln(fileURLToPath(new URL('../../', import.meta.url)));
    expect(text === formatiereTxt(gefunden), 'src/daten/lizenzen.txt veraltet').toBe(true);
    expect(
      lesen('../../THIRD-PARTY-NOTICES.md') === formatiereMd(gefunden),
      'THIRD-PARTY-NOTICES.md veraltet',
    ).toBe(true);
  });
});
