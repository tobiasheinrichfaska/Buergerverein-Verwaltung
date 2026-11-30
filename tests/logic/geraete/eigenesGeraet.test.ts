import { testTresor } from '../../io/tresorHilfe';
import { describe, expect, it } from 'vitest';
import {
  NAME_MAX,
  geraetUmbenennen,
  geraetenamePruefen,
} from '../../../src/logic/geraete/eigenesGeraet';
import type { Geraet } from '../../../src/logic/geraete/uebersicht';
import { geraeteLaden } from '../../../src/io/geraet';
import type { Kasten } from '../../../src/io/ablage';

const g = (kennung: string, name: string): Geraet => ({
  kennung,
  geraetename: name,
  benutzer: 'anna',
  angemeldetSeit: '2026-11-01T08:00:00',
  letzterKontakt: '',
  gesperrt: false,
});
const neu = {
  benutzer: '',
  angemeldetSeit: '2026-11-20T08:00:00',
  letzterKontakt: '',
  gesperrt: false,
};

describe('own device name', () => {
  it('checks the name', () => {
    expect(geraetenamePruefen('Büro-PC')).toBeUndefined();
    expect(geraetenamePruefen('   ')).toBeDefined();
    expect(geraetenamePruefen('x'.repeat(NAME_MAX))).toBeUndefined();
    expect(geraetenamePruefen('x'.repeat(NAME_MAX + 1))).toBeDefined();
    expect(geraetenamePruefen('a\u0000b')).toBeDefined();
  });
  it('renames only this device and trims', () => {
    const liste = [g('k1', 'Alt'), g('k2', 'Anderes')];
    const n = geraetUmbenennen(liste, 'k1', '  Laptop  ', neu);
    expect(n.map((x) => x.geraetename)).toEqual(['Laptop', 'Anderes']);
    expect(n[0]?.benutzer).toBe('anna');
  });
  it('adds a device that is not in the list yet', () => {
    const n = geraetUmbenennen([g('k2', 'Anderes')], 'k1', 'Laptop', neu);
    expect(n).toHaveLength(2);
    expect(n[1]).toMatchObject({ kennung: 'k1', geraetename: 'Laptop', gesperrt: false });
  });
  it('refuses an invalid name', () => {
    expect(() => geraetUmbenennen([], 'k1', '', neu)).toThrow(/Namen/);
  });
  it('refuses format characters (zero-width space, right-to-left override)', () => {
    expect(geraetenamePruefen('Büro\u200BPC')).toBeDefined();
    expect(geraetenamePruefen('\u202EPC')).toBeDefined();
    expect(geraetenamePruefen('Lap\uFEFFtop')).toBeDefined();
  });
  it('refuses line and paragraph separators inside the name', () => {
    expect(geraetenamePruefen('Büro\u2028PC')).toBeDefined();
    expect(geraetenamePruefen('Büro\u2029PC')).toBeDefined();
  });
  it('refuses a name that is empty after trimming', () => {
    expect(geraetenamePruefen('\u00A0\t ')).toBeDefined();
  });
});

function kasten(werte: Record<string, unknown>): Kasten {
  const daten = new Map<string, unknown>(Object.entries(werte));
  return {
    tresor: testTresor(),
    get: async (k) => daten.get(k),
    put: async (k, v) => void daten.set(k, v),
    del: async (k) => void daten.delete(k),
    holenOderAnlegen: async (k, neu) => {
      if (!daten.has(k)) daten.set(k, neu);
      return daten.get(k);
    },
  };
}

const gespeichert = (kennung: string, geraetename: string) => ({
  kennung,
  geraetename,
  benutzer: 'anna',
  angemeldetSeit: '2026-11-01T08:00:00',
  letzterKontakt: '',
  gesperrt: false,
});

describe('reading the stored device list', () => {
  it('cuts a stored name longer than the limit instead of dropping it', async () => {
    const lang = 'y'.repeat(NAME_MAX + 25);
    const [g] = await geraeteLaden(kasten({ 'geraet:liste': [gespeichert('k1', lang)] }));
    expect(g?.geraetename).toBe('y'.repeat(NAME_MAX));
    expect(g?.kennung).toBe('k1');
  });
  it('replaces a stored name with format characters by the device id', async () => {
    const [g] = await geraeteLaden(kasten({ 'geraet:liste': [gespeichert('k1', 'Büro\u202EPC')] }));
    expect(g?.geraetename).toBe('Gerät k1');
  });
  it('replaces a stored name that is empty after trimming by the device id', async () => {
    const [g] = await geraeteLaden(kasten({ 'geraet:liste': [gespeichert('k2', '  \u200B ')] }));
    expect(g?.geraetename).toBe('Gerät k2');
  });
  it('keeps a valid stored name as it is', async () => {
    const [g] = await geraeteLaden(kasten({ 'geraet:liste': [gespeichert('k3', 'Büro-PC')] }));
    expect(g?.geraetename).toBe('Büro-PC');
  });
});
