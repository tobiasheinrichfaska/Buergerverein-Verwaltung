import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// No React testing library in the repo: guard the wiring in the sources.
const main = readFileSync('src/main.tsx', 'utf8');
const sperre = readFileSync('src/ui/Sperre.tsx', 'utf8');
const befuellen = readFileSync('src/ui/Wiederbefuellen.tsx', 'utf8');

describe('lock wiring', () => {
  it('the guard wraps login and app, so a locked device shows neither', () => {
    expect(main).toMatch(/<SperrWaechter>\s*<BenutzerAnbieter>/);
  });
  it('judges at start, every minute and on return to the front', () => {
    expect(sperre).toContain('60_000');
    expect(sperre).toContain('visibilitychange');
    expect(sperre).toContain('sperrePruefen');
  });
  it('shows the warning bar above the app and the lock instead of it', () => {
    expect(sperre).toContain('<SperrWarnung');
    expect(sperre).toContain('GeloeschtSeite');
  });
  it('the lock screen explains and deletes nothing itself', () => {
    expect(sperre).toContain('Neue Einladung nötig');
    expect(sperre).not.toContain('datenBeiSperreLoeschen');
  });
  it("the grace period shows the login and refill page, only the club's block shows the lock", () => {
    expect(sperre).toContain('istSperrAnlass(ergebnis.marke.anlass)');
    expect(sperre).toContain('<WiederbefuellenSeite');
    expect(befuellen).toContain('geraetNeuBefuellen');
    expect(befuellen).toContain(
      'Die Daten dieses Geräts wurden gelöscht, weil es zu lange keinen Kontakt zum Server hatte.',
    );
    expect(befuellen).toContain('Bitte anmelden, dann holt es sich den Stand neu.');
  });
});
