import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  beimServer,
  ungesendetZahl,
  type AusgangEintrag,
} from '../../../src/logic/abgleich/ausgangsliste';
import { istUngesendet } from '../../../src/logic/abgleich/betrieb';
import type { Ausgang, Vorgang } from '../../../src/logic/abgleich/vorgang';

const eintrag = (kennung: string, ausgang: Ausgang): AusgangEintrag => ({
  kennung,
  nr: 1,
  seite: 'vorschlaege',
  beschreibung: 'Vorschlag aufgenommen',
  am: '2026-11-27T10:00:00',
  ausgang,
});

// ABG-6: proposals were deleted at the server although the upload of the taking-in transaction had stopped
describe('has the server taken a transaction?', () => {
  it('only with a receipt number or a later outcome', () => {
    const liste = [
      eintrag('g:1', { art: 'gesendet' }),
      eintrag('g:2', { art: 'gesendet', eingang: 7 }),
      eintrag('g:3', { art: 'uebernommen' }),
    ];
    expect(beimServer(liste, 'g:1')).toBe(false);
    expect(beimServer(liste, 'g:2')).toBe(true);
    expect(beimServer(liste, 'g:3')).toBe(true);
    expect(beimServer(liste, 'g:4')).toBe(false);
  });

  // R4-1: „Fertig“ and giving the lock back after the quiet time were refused („das Senden wurde abgebrochen“)
  // while the own packages had their receipt numbers, only because a package of another device ahead of them
  // waited for a content block, or because the round's key change was uploaded after fetching
  it('counts as unsent only pending transactions without a receipt number', () => {
    const v = (nr: number) => ({ kopf: { geraet: 'g', nr } }) as unknown as Vorgang;
    const liste = [
      eintrag('g:1', { art: 'gesendet' }),
      eintrag('g:2', { art: 'gesendet', eingang: 7 }),
    ];
    expect(ungesendetZahl([v(2)], liste)).toBe(0);
    expect(ungesendetZahl([v(1), v(2)], liste)).toBe(1);
    // not in the list (its note failed): on the safe side
    expect(ungesendetZahl([v(3)], liste)).toBe(1);
  });

  it('the lock asks for unsent changes, not for pending ones', () => {
    expect(istUngesendet({ ausstehend: 2, ungesendet: 0 })).toBe(false);
    expect(istUngesendet({ ausstehend: 2, ungesendet: 1 })).toBe(true);
    // before a round has counted: every pending one counts
    expect(istUngesendet({ ausstehend: 1 })).toBe(true);
    const s = readFileSync('src/ui/sperreKontext.tsx', 'utf8');
    expect(s).toContain('ungespeichert: () => istUngesendet(betrieb.zustand())');
    expect(readFileSync('src/io/abgleich/betrieb.ts', 'utf8')).toContain(
      'ungesendet: s.ungesendet',
    );
  });

  it('the machine deletes a proposal only when its transaction is at the server', () => {
    const s = readFileSync('src/io/abgleich/maschine.ts', 'utf8');
    expect(s).toMatch(
      /await this\.hochladen\(\);[\s\S]{0,200}const ausgang = await ausgangLaden\(this\.kasten\);[\s\S]{0,200}beimServer\(ausgang, k\)[\s\S]{0,80}for \(const x of warten\)/,
    );
  });
});
