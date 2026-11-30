import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NICHT_DAUERHAFT, dauerhaftAnfragen } from '../../src/io/dauerhaft';

// SPE-7: the browser was never asked to keep the data (without a server the only copy)
describe('asking the browser to keep the data', () => {
  it('no notice when the browser agrees', async () => {
    let gefragt = 0;
    const nav = { storage: { persist: async () => (gefragt++, true) } };
    expect(await dauerhaftAnfragen(nav)).toBeUndefined();
    expect(gefragt).toBe(1);
  });

  it('the notice when it refuses, cannot say, or throws', async () => {
    expect(await dauerhaftAnfragen({ storage: { persist: async () => false } })).toBe(
      NICHT_DAUERHAFT,
    );
    expect(await dauerhaftAnfragen({})).toBe(NICHT_DAUERHAFT);
    expect(
      await dauerhaftAnfragen({ storage: { persist: () => Promise.reject(new Error('x')) } }),
    ).toBe(NICHT_DAUERHAFT);
  });

  it('the stock provider asks once a real stock is on the device and shows a refusal', () => {
    const s = readFileSync('src/ui/bestand.tsx', 'utf8');
    expect(s).toMatch(/if \(beispiel\) return;\s*let weg = false;\s*void dauerhaftAnfragen\(\)/);
    expect(s).toContain('{nichtDauerhaft}');
  });
});
