import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GESPEICHERT_WIRD } from '../../src/ui/bestandKontext';
import { speicherNachMeldung } from '../../src/ui/aenderung';

// NEU-E (class of browser finding 6): `bestandAendern` returned `true` once a change had *started*; a page that
// reported success or cleared its inputs right after it showed „gebucht“/„gespeichert“ although storing failed
// or the club refused the transaction. It is gone: every page waits for `bestandSchreiben`, which rejects with
// the reason.
const quellen = (ordner: string): string[] =>
  readdirSync(ordner, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? quellen(`${ordner}/${e.name}`)
      : /\.tsx?$/.test(e.name)
        ? [`${ordner}/${e.name}`]
        : [],
  );
const lesen = (p: string) => readFileSync(p, 'utf8');

describe('pages report success only once the change is stored (NEU-E)', () => {
  it('no source changes the stock without waiting for the write', () => {
    const mit = quellen('src').filter((p) => lesen(p).includes('bestandAendern'));
    expect(mit).toEqual([]);
  });

  it.each([
    'Rueckstaende',
    'Beitraege',
    'Mahnlauf',
    'Einstellungen',
    'Dokumente',
    'Vereinsdaten',
    'MitgliedDetail',
    'Mahnvorlagen',
    'Geburtstage',
    'Konfigurator',
    'OhneZahlart',
    'BeitragZuordnen',
    'Beitragsarten',
    'Datenschutz',
    'Dubletten',
    'Auswertungen',
    'Vorschlaege',
  ])('%s waits for the write', (seite) => {
    expect(lesen(`src/ui/seiten/${seite}.tsx`)).toContain('bestandSchreiben(');
  });

  it('editors and actions that clear their inputs wait for the callback', () => {
    for (const [datei, aufruf] of [
      ['src/ui/FeldEditor.tsx', 'await onSpeichern('],
      ['src/ui/seiten/MitgliedDetail.tsx', 'await onSpeichern('],
      ['src/ui/seiten/MitgliedDetail.tsx', 'await onAendern(bau)'],
      ['src/ui/seiten/AnschriftKontaktNeu.tsx', 'await onAendern(bau)'],
      ['src/ui/seiten/AustrittErfassen.tsx', 'await onAendern(bau)'],
      ['src/ui/seiten/Vorschlaege.tsx', 'await onAendern('],
    ] as const)
      expect(lesen(datei), datei).toContain(aufruf);
  });

  it('device lists clear their inputs only after storing', () => {
    expect(lesen('src/ui/seiten/Geraete.tsx')).toMatch(
      /\.then\(\(gespeichert\) => \{[\s\S]{0,120}if \(gespeichert\) setNeu\(/,
    );
    const code = lesen('src/ui/seiten/GeraeteCode.tsx');
    expect(code).toContain('if (!gespeichert) return;');
    expect(code).toContain('gespeichert && setUmbenennen(undefined)');
  });

  // NEU-B: anonymising freed the document files right after handing the change over; a failed write or a
  // refused transaction brought the person back after a reload, without her files
  it('anonymising frees the files only after the anonymised stock is stored', () => {
    expect(lesen('src/ui/seiten/Datenschutz.tsx')).toMatch(
      /await uebernehmen\(\s*r\.bestand,[\s\S]{0,160}\);\s*dateienFreigeben\(r\.bestand/,
    );
  });
  // R5B-1: with the sync the stock is only pending after `uebernehmen`; the files wait for the club
  it('with the sync the files wait until the club has accepted the change', () => {
    const s = lesen('src/ui/seiten/Datenschutz.tsx');
    expect(s).toMatch(
      /const m = abgleichMaschine\(\);\s*if \(m\) \{\s*nachAnnahmeFreigeben\(m, k, heute, dateienLoeschen, melden\);\s*return;/,
    );
  });
});

// bestand.tsx: every report of the sync machine set „gespeichert“, so the only hint that the club had refused
// a change vanished with the next download
describe('the notice after a report of the sync machine', () => {
  it('keeps the reason of a refused change', () => {
    const abgelehnt = { art: 'nicht-gespeichert', grund: 'ohne Schreibrecht' } as const;
    expect(speicherNachMeldung(abgelehnt)).toBe(abgelehnt);
  });
  it('a write under way or a stored state becomes „gespeichert“', () => {
    expect(speicherNachMeldung({ art: 'nicht-gespeichert', grund: GESPEICHERT_WIRD })).toEqual({
      art: 'gespeichert',
    });
    expect(speicherNachMeldung({ art: 'gespeichert' })).toEqual({ art: 'gespeichert' });
  });
  it('the provider uses it', () => {
    expect(lesen('src/ui/bestand.tsx')).toContain('setSpeicher(speicherNachMeldung)');
  });
});
