import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Round 12 of the audit (2026-11-28): the pages have no rendering test environment, so the wiring is
// checked in the source.
const lesen = (seite: string) => readFileSync(seite, 'utf8');
const seiten = [
  ...readdirSync('src/ui/seiten').map((f) => `src/ui/seiten/${f}`),
  ...readdirSync('src/ui')
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `src/ui/${f}`),
];

describe('R12-1: every typed amount goes through the one parser in the logic layer', () => {
  // „Beitragsarten“ had its own reader that took a dot as decimal separator: „1.000“ became 1,00 €/Jahr.
  it('„Beitragsarten“ reads the yearly rate with jahresbetragLesen', () => {
    const s = lesen('src/ui/seiten/Beitragsarten.tsx');
    expect(s).not.toMatch(/const betragLesen/);
    expect(s).toContain('satzAendern(b, neu, z.id, jahresbetragLesen(satzBetrag)');
    expect(s).toContain('betrag: jahresbetragLesen(betrag)');
  });

  it('„Mahnvorlagen“, „Zahlung erfassen“ and the „ab Betrag“ filter use betragEingabeLesen', () => {
    const m = lesen('src/ui/seiten/Mahnvorlagen.tsx');
    expect(m).not.toContain('centLesen');
    expect(m).toContain("betragEingabeLesen(s.gebuehr, 'nichtNegativ')");
    expect(m).toContain("betragEingabeLesen(e.mindest, 'nichtNegativ')");
    const r = lesen('src/ui/seiten/Rueckstaende.tsx');
    expect(r).toContain("betragEingabeLesen(betrag, 'positiv')");
    expect(r).toContain("betragEingabeLesen(abBetrag, 'nichtNegativ')");
    expect(r).toContain('„ab Betrag“ wird nicht angewandt');
  });

  it('the field editors read number fields with zahlfeldLesen, never with Number()', () => {
    expect(lesen('src/ui/FeldEditor.tsx')).toContain("zahlfeldLesen(feld ?? '', s)");
    expect(lesen('src/ui/seiten/Vereinsdaten.tsx')).toContain('feld={f.feld}');
    expect(lesen('src/ui/seiten/MitgliedDetail.tsx')).toContain('zahlfeldLesen(f.feld, s)');
  });

  it('no page parses a number with Number(), parseFloat or a comma-to-dot replace', () => {
    for (const p of seiten) {
      const s = lesen(p);
      expect(s, p).not.toMatch(/parseFloat\(/);
      expect(s, p).not.toMatch(/\.replace\(\s*',',\s*'\.'\s*\)/);
      expect(s, p).not.toMatch(/Number\(\s*s\s*\)/);
    }
  });
});
