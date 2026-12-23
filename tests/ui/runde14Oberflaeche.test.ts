import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The pages have no rendering test environment: the wiring is checked in the source, the decisions sit in
// pure helpers that are tested on their own.
const lesen = (seite: string) => readFileSync(seite, 'utf8').replace(/\s+/g, ' ');

describe('a changed field „Austritt“ on the member page', () => {
  it('takes the family’s participations along, like the entry day does', () => {
    expect(lesen('src/ui/seiten/MitgliedDetail.tsx')).toContain(
      "feld === 'austritt' ? austrittNachziehen(b, r, neu, objektId, wer)",
    );
  });
});

describe('restoring a backup on the page „Sicherung“', () => {
  it('judges the rights of the backup first and locks the button when the user would have none', () => {
    const seite = lesen('src/ui/seiten/Sicherung.tsx');
    expect(seite).toContain(
      'einspielenRechte( gelesen.inhalt.stand.abbildung.bestand, benutzerName(), heute(), b.stand?.abbildung.bestand, )',
    );
    expect(seite).toContain('disabled={rechteFolge?.gesperrt === true}');
  });
});

describe('the right to the IBAN in evaluations', () => {
  it('is judged today, not on the day the evaluation shows', () => {
    for (const s of ['Auswertungen', 'Konfigurator']) {
      const seite = lesen(`src/ui/seiten/${s}.tsx`);
      const rufe = seite.match(/darfMitgliedOeffnen\(b, [^,]+, [^)]+\)+/g) ?? [];
      expect(rufe.length).toBeGreaterThan(0);
      for (const r of rufe) expect(r).toContain('benutzerName(), heute())');
    }
  });
});
