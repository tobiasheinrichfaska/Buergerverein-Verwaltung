import { describe, expect, it } from 'vitest';
import { TAG_MS } from '../../../src/logic/geraete/frist';
import {
  benutzerSperren,
  entsperren,
  geraeteZeilen,
  sperren,
  type Geraet,
} from '../../../src/logic/geraete/uebersicht';

const jetztMs = new Date('2026-11-19T12:00:00').getTime();
const vor = (tage: number) => iso(jetztMs - tage * TAG_MS);
function iso(ms: number) {
  const d = new Date(ms);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}
const g = (kennung: string, tage: number | undefined, extra: Partial<Geraet> = {}): Geraet => ({
  kennung,
  geraetename: kennung,
  benutzer: 'anna',
  angemeldetSeit: '2026-01-01T08:00:00',
  letzterKontakt: tage === undefined ? '' : vor(tage),
  gesperrt: false,
  ...extra,
});

describe('geraeteZeilen', () => {
  it('sorts longest offline first, never-in-contact on top', () => {
    const z = geraeteZeilen([g('b', 2), g('a', 8), g('c', undefined), g('d', 11)], jetztMs);
    expect(z.map((x) => x.kennung)).toEqual(['c', 'd', 'a', 'b']);
  });
  it('days offline and highlighting at 7 and 10', () => {
    const z = geraeteZeilen([g('a', 6), g('b', 7), g('c', 9), g('d', 10)], jetztMs);
    const h = Object.fromEntries(z.map((x) => [x.kennung, [x.tageOffline, x.hervorhebung]]));
    expect(h).toEqual({
      a: [6, 'keine'],
      b: [7, 'warnung'],
      c: [9, 'warnung'],
      d: [10, 'gesperrt'],
    });
  });
  it('a blocked device is highlighted as locked whatever its days', () => {
    expect(geraeteZeilen([g('a', 0, { gesperrt: true })], jetztMs)[0]?.hervorhebung).toBe(
      'gesperrt',
    );
  });
  it('ties sort by name', () => {
    const z = geraeteZeilen([g('b', 3), g('a', 3)], jetztMs);
    expect(z.map((x) => x.kennung)).toEqual(['a', 'b']);
  });
});

describe('lock log', () => {
  const s0 = { geraete: [g('a', 1), g('b', 1, { benutzer: 'bert' })], ereignisse: [] };
  it('locking and unlocking are logged with user and time', () => {
    const s1 = sperren(s0, 'a', 'chef', '2026-11-19T12:00:00');
    expect(s1.geraete[0]?.gesperrt).toBe(true);
    const s2 = entsperren(s1, 'a', 'chef2', '2026-11-20T09:00:00');
    expect(s2.geraete[0]?.gesperrt).toBe(false);
    expect(s2.ereignisse).toEqual([
      { art: 'gesperrt', kennung: 'a', benutzer: 'chef', zeit: '2026-11-19T12:00:00' },
      { art: 'entsperrt', kennung: 'a', benutzer: 'chef2', zeit: '2026-11-20T09:00:00' },
    ]);
    expect(s0.ereignisse).toEqual([]); // input untouched
  });
  it('errors: unknown device, wrong state, no user', () => {
    expect(() => sperren(s0, 'x', 'chef', 't')).toThrow('Unbekanntes Gerät');
    expect(() => entsperren(s0, 'a', 'chef', 't')).toThrow('nicht gesperrt');
    expect(() => sperren(sperren(s0, 'a', 'c', 't'), 'a', 'c', 't')).toThrow('schon gesperrt');
    expect(() => sperren(s0, 'a', ' ', 't')).toThrow('Benutzer');
  });
  it('locks all devices of a user', () => {
    const s = benutzerSperren({ ...s0, geraete: [...s0.geraete, g('c', 1)] }, 'anna', 'chef', 't');
    expect(s.geraete.map((x) => x.gesperrt)).toEqual([true, false, true]);
    expect(s.ereignisse).toHaveLength(2);
  });
});
