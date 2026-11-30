import { describe, expect, it } from 'vitest';
import {
  RUNDEN,
  gleichInKonstanterZeit,
  hashErzeugen,
  hashPruefen,
  istHash,
} from '../../../src/logic/benutzer/hash';

describe('passphrase hash', () => {
  it('round trip, with at least 210000 rounds and no plain text', async () => {
    const h = await hashErzeugen('Sommerwiese 2026');
    expect(RUNDEN).toBeGreaterThanOrEqual(210_000);
    expect(h.startsWith(`pbkdf2-sha256$${RUNDEN}$`)).toBe(true);
    expect(h).not.toContain('Sommerwiese');
    expect(istHash(h)).toBe(true);
    expect(await hashPruefen('Sommerwiese 2026', h)).toBe(true);
  });
  it('wrong passphrase is refused', async () => {
    const h = await hashErzeugen('Sommerwiese 2026');
    expect(await hashPruefen('Sommerwiese 2027', h)).toBe(false);
    expect(await hashPruefen('', h)).toBe(false);
  });
  it('random salt: same passphrase, different hashes', async () => {
    expect(await hashErzeugen('gleiche Passphrase')).not.toBe(
      await hashErzeugen('gleiche Passphrase'),
    );
  });
  it('garbage as stored value is refused, not thrown', async () => {
    expect(await hashPruefen('x', 'kein-hash')).toBe(false);
    expect(await hashPruefen('x', 'pbkdf2-sha256$abc$@@$@@')).toBe(false);
    expect(istHash(5)).toBe(false);
  });
  it('constant-time comparison', () => {
    expect(gleichInKonstanterZeit(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(gleichInKonstanterZeit(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(gleichInKonstanterZeit(new Uint8Array([1]), new Uint8Array([1, 0]))).toBe(false);
  });
  it('stored hashes are checked for their shape: empty or short parts never match', async () => {
    const trenner = '$';
    const salz = 'A'.repeat(22) + '==';
    const bau = (runden: string, hash: string) =>
      ['pbkdf2-sha256', runden, salz, hash].join(trenner);
    expect(await hashPruefen('x', bau('210000', ''))).toBe(false);
    expect(await hashPruefen('x', bau('210000', 'AAAA'))).toBe(false);
    expect(await hashPruefen('x', bau('99999999999', 'AAAA'))).toBe(false);
    expect(istHash(bau('210000', ''))).toBe(false);
    expect(istHash(bau('-5', 'AAAA'))).toBe(false);
  });
});
