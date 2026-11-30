import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seitenRechtUmschalten } from '../../../src/logic/rechte/rechte';

const VOLL = { lesen: true, schreiben: true };
const LESEN = { lesen: true, schreiben: false };
const NICHTS = { lesen: false, schreiben: false };

// browser finding 1: unticking only „schreiben“ also took „lesen“, i.e. the whole page
describe('one tick in the table of rights', () => {
  it('unticking „schreiben“ keeps „lesen“', () => {
    expect(seitenRechtUmschalten(VOLL, 'schreiben', false)).toEqual(LESEN);
  });

  it('ticking „schreiben“ also ticks „lesen“', () => {
    expect(seitenRechtUmschalten(undefined, 'schreiben', true)).toEqual(VOLL);
    expect(seitenRechtUmschalten(LESEN, 'schreiben', true)).toEqual(VOLL);
  });

  it('unticking „lesen“ also unticks „schreiben“; ticking it keeps „schreiben“ as it was', () => {
    expect(seitenRechtUmschalten(VOLL, 'lesen', false)).toEqual(NICHTS);
    expect(seitenRechtUmschalten(undefined, 'lesen', true)).toEqual(LESEN);
    expect(seitenRechtUmschalten(NICHTS, 'schreiben', false)).toEqual(NICHTS);
  });

  it('the page uses it for both columns', () => {
    const s = readFileSync('src/ui/seiten/Rechte.tsx', 'utf8');
    expect(s).toContain("umschalten(s, r, 'lesen', e.target.checked)");
    expect(s).toContain("umschalten(s, r, 'schreiben', e.target.checked)");
    expect(s).not.toContain('setzeSeite(s, e.target.checked, e.target.checked)');
  });
});
