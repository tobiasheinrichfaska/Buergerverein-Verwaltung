// The passphrase-sealed entry (format `bv-bund:1`, the hand-over to the club's server): opens with the right
// passphrase only, bound to the user id, read strictly. (The device's own key ring is the vault's.)
import { describe, expect, it } from 'vitest';
import {
  BundFehler,
  eintragErzeugen,
  eintragOeffnen,
  eintragPruefen,
} from '../../../src/logic/speicher/zugangseintrag';

describe('sealed entry', () => {
  it('opens with the right passphrase only, bound to the user id', async () => {
    const roh = new Uint8Array(32).fill(7);
    const e = await eintragErzeugen('anna', 'richtig richtig', roh, 1000, 1);
    expect(await eintragOeffnen(e, 'richtig richtig', 1)).toEqual(roh);
    expect(await eintragOeffnen(e, 'falsch falsch', 1)).toBeUndefined();
    expect(await eintragOeffnen({ ...e, kennung: 'bea' }, 'richtig richtig', 1)).toBeUndefined();
  });
  it('refuses a too short passphrase (counts characters, not UTF-16 units) and too few rounds', async () => {
    const roh = new Uint8Array(32);
    await expect(eintragErzeugen('anna', 'kurz', roh, 1000, 1)).rejects.toThrow(BundFehler);
    await expect(eintragErzeugen('anna', '😀😀😀😀😀', roh, 1000, 1)).rejects.toThrow(BundFehler);
    await expect(eintragErzeugen('anna', 'lange passphrase', roh, 10, 1000)).rejects.toThrow(
      BundFehler,
    );
  });
  it('reads strictly', async () => {
    expect(() => eintragPruefen({ kennung: 'x' })).toThrow();
    expect(() => eintragPruefen(null)).toThrow();
    const e = await eintragErzeugen('anna', 'richtig richtig', new Uint8Array(32), 1000, 1);
    expect(eintragPruefen(e, 1)).toEqual(e);
    // by default fewer than 200000 rounds are refused when reading
    expect(() => eintragPruefen(e)).toThrow(BundFehler);
    expect(await eintragOeffnen(e, 'richtig richtig')).toBeUndefined();
    await expect(
      eintragErzeugen('anna', 'richtig richtig', new Uint8Array(32), 1000),
    ).rejects.toThrow(BundFehler);
    expect(() => eintragPruefen({ ...e, salt: new Uint8Array(3) }, 1)).toThrow();
    expect(() => eintragPruefen({ ...e, runden: 5 })).toThrow();
  });
});
