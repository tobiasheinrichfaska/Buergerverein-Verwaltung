import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { benutzerAnlegenAblauf } from '../../../src/logic/benutzer/anlegenAblauf';

function ablauf(o: { schonImVerein?: boolean; pass?: string; geraetOk?: boolean }) {
  const aufrufe: string[] = [];
  const p = benutzerAnlegenAblauf({
    kennung: ' Berta ',
    schonImVerein: o.schonImVerein ?? false,
    startPassphrase: o.pass ?? 'eine lange Startpassphrase',
    imVereinAnlegen: async () => void aufrufe.push('verein'),
    aufDiesemGeraet: async () => {
      aufrufe.push('geraet');
      return o.geraetOk === false
        ? { ok: false, fehler: 'Speicher voll.' }
        : { ok: true, hinweis: 'Anmeldung eingerichtet.' };
    },
  });
  return { p, aufrufe };
}

// UI-8: a failed set-up on this device was reported green and the inputs were cleared
describe('creating a user of the club', () => {
  it('both parts through: success, inputs cleared', async () => {
    const { p, aufrufe } = ablauf({});
    expect(await p).toEqual({
      art: 'ok',
      text: 'Benutzer „berta“ ist im Verein angelegt. Anmeldung eingerichtet.',
      leeren: true,
    });
    expect(aufrufe).toEqual(['verein', 'geraet']);
  });

  it('the device part fails: an error, the inputs stay', async () => {
    const { p } = ablauf({ geraetOk: false });
    const r = await p;
    expect(r.art).toBe('fehler');
    expect(r.leeren).toBe(false);
    expect(r.text).toContain('Speicher voll.');
    expect(r.text).toContain('noch einmal „Anlegen“');
  });

  it('a second attempt repeats only the missing part', async () => {
    const { p, aufrufe } = ablauf({ schonImVerein: true });
    expect((await p).art).toBe('ok');
    expect(aufrufe).toEqual(['geraet']);
  });

  it('without a start passphrase: club only; a duplicate is refused', async () => {
    const ohne = ablauf({ pass: '' });
    expect(await ohne.p).toMatchObject({ art: 'ok', leeren: true });
    expect(ohne.aufrufe).toEqual(['verein']);
    const doppelt = ablauf({ pass: '', schonImVerein: true });
    expect(await doppelt.p).toMatchObject({ art: 'fehler', leeren: false });
    expect(doppelt.aufrufe).toEqual([]);
  });

  it('the page uses it', () => {
    const s = readFileSync('src/ui/seiten/Benutzer.tsx', 'utf8');
    expect(s).toContain('benutzerAnlegenAblauf({');
    expect(s).toMatch(/if \(!r\.leeren\) return;/);
  });
});
