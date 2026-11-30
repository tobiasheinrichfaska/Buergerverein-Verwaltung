import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { erfolg, farbe, fehlerAus, rolle } from '../../src/ui/meldung';

// NEU-F: failures were shown as a neutral `role="status"` line, looking like a notice
describe('a message says whether it is a failure (NEU-F)', () => {
  it('a failure is an alert in red, a success a polite status', () => {
    const f = fehlerAus(new Error('Speicher voll'));
    expect(f).toEqual({ text: 'Speicher voll', fehler: true });
    expect(rolle(f)).toBe('alert');
    expect(farbe(f)).toBe('#cf222e');
    expect(rolle(erfolg('Gespeichert.'))).toBe('status');
    expect(farbe(erfolg('Gespeichert.'))).toBeUndefined();
    expect(fehlerAus('Kopieren nicht möglich').text).toBe('Kopieren nicht möglich');
  });

  it.each([
    ['Datenschutz', 'meldung'],
    ['Dubletten', 'meldung'],
    ['Konfigurator', 'meldung'],
    ['Geburtstage', 'meldung'],
    ['Auswertungen', 'meldung'],
    ['SchwaerzenAbschnitt', 'meldung'],
    ['Abgleich', 'exportMeldung'],
    ['Benutzer', 'meldungAnlegen'],
    ['Benutzer', 'meldungAendern'],
  ])('%s shows %s with its kind', (seite, name) => {
    const s = readFileSync(`src/ui/seiten/${seite}.tsx`, 'utf8');
    expect(s).toContain(`role={rolle(${name})}`);
    expect(s).toContain(`useState<Meldung>()`);
  });

  it('blocking a device that the server did not block is not shown as success', () => {
    const s = readFileSync('src/ui/seiten/VereinAbschnitt.tsx', 'utf8');
    expect(s).toContain('setMeldung(geraetSperrenMeldung(name, await geraetSperrenAktion(');
  });
});
