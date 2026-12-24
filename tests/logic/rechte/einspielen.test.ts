// Restoring a backup replaces the rights, too: the logged-in user must be told before, and may not lock the
// device for themselves.
import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { einspielenRechte } from '../../../src/logic/rechte/einspielen';
import { rechteSetzen } from '../../../src/logic/rechte/rechte';

const tag = '2026-11-20';
const wer = { am: `${tag}T10:00:00`, von: 'vorstand' };
const nur = (...seiten: ('mitglieder' | 'sicherung')[]) => ({
  seiten: Object.fromEntries(seiten.map((s) => [s, { lesen: true, schreiben: false }])),
  rechteVerwalten: false,
});
// the first grant gives the one who grants all rights
const sicherung = rechteSetzen(
  rechteSetzen(LEERER_BESTAND, 'r1', 'vorstand', 'kasse', nur('mitglieder'), tag, wer),
  'r2',
  'vorstand',
  'pruefer',
  nur('sicherung'),
  tag,
  wer,
);

describe('the rights a restored backup leaves the logged-in user', () => {
  it('says nothing to who manages rights, nor for a backup without rights', () => {
    expect(einspielenRechte(sicherung, 'Vorstand', tag)).toBeUndefined();
    expect(einspielenRechte(LEERER_BESTAND, 'gast', tag)).toBeUndefined();
  });

  it('refuses when the user would have no right at all, and names who manages the rights', () => {
    const r = einspielenRechte(sicherung, 'gast', tag);
    expect(r?.gesperrt).toBe(true);
    expect(r?.meldung).toContain('„gast“ keine Rechte');
    expect(r?.meldung).toContain('„vorstand“');
  });

  it('warns a user who keeps some pages but may not manage rights', () => {
    for (const k of ['kasse', 'pruefer']) {
      const r = einspielenRechte(sicherung, k, tag);
      expect(r?.gesperrt).toBe(false);
      expect(r?.meldung).toContain('„vorstand“');
    }
  });

  it('warns a manager who cannot open the page „Sicherung“ any more', () => {
    const ohne = rechteSetzen(
      sicherung,
      'r3',
      'vorstand',
      'zweite',
      { seiten: {}, rechteVerwalten: true },
      tag,
      wer,
    );
    expect(einspielenRechte(ohne, 'zweite', tag)?.gesperrt).toBe(false);
  });

  it('says nothing to who loses nothing, although they do not manage rights today either', () => {
    for (const k of ['kasse', 'pruefer'])
      expect(einspielenRechte(sicherung, k, tag, sicherung)).toBeUndefined();
  });

  it('warns about what the user has today and the backup does not give', () => {
    const mehr = rechteSetzen(
      sicherung,
      'r4',
      'vorstand',
      'kasse',
      nur('mitglieder', 'sicherung'),
      tag,
      wer,
    );
    const r = einspielenRechte(sicherung, 'kasse', tag, mehr);
    expect(r?.gesperrt).toBe(false);
    expect(r?.meldung).toContain('Die Seite „Sicherung“');
    expect(r?.meldung).not.toContain('verwalten geht danach nicht');
  });

  it('still refuses who would have no right at all, whatever they have today', () => {
    expect(einspielenRechte(sicherung, 'gast', tag, sicherung)?.gesperrt).toBe(true);
  });
});
