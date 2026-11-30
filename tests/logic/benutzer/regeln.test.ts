import { describe, expect, it } from 'vitest';
import {
  LEERLAUF_MS,
  kennungPruefen,
  leerlaufErreicht,
  passphrasePruefen,
  passphraseWiederholtPruefen,
  sperreRestMs,
  wartezeitMs,
} from '../../../src/logic/benutzer/regeln';

describe('rules', () => {
  it('passphrase: at least 10 characters', () => {
    expect(passphrasePruefen('123456789')).toBeDefined();
    expect(passphrasePruefen('1234567890')).toBeUndefined();
    expect(passphrasePruefen('          ')).toBeDefined();
  });
  it('identifier', () => {
    expect(kennungPruefen('a')).toBeDefined();
    expect(kennungPruefen('mit leerzeichen')).toBeDefined();
    expect(kennungPruefen(' Anna.M ')).toBeUndefined();
  });
  it('waiting time: none for 4 failures, 30 s at 5, doubling, capped at one hour', () => {
    expect(wartezeitMs(0)).toBe(0);
    expect(wartezeitMs(4)).toBe(0);
    expect(wartezeitMs(5)).toBe(30_000);
    expect(wartezeitMs(6)).toBe(60_000);
    expect(wartezeitMs(7)).toBe(120_000);
    expect(wartezeitMs(100)).toBe(3_600_000);
  });
  it('remaining lock time from timestamps', () => {
    expect(sperreRestMs(5, 1000, 1000)).toBe(30_000);
    expect(sperreRestMs(5, 1000, 21_000)).toBe(10_000);
    expect(sperreRestMs(5, 1000, 31_000)).toBe(0);
    expect(sperreRestMs(3, 1000, 1000)).toBe(0);
  });
  it('idle logout after 15 minutes', () => {
    expect(LEERLAUF_MS).toBe(900_000);
    expect(leerlaufErreicht(0, LEERLAUF_MS - 1)).toBe(false);
    expect(leerlaufErreicht(0, LEERLAUF_MS)).toBe(true);
  });
  it('a clock set back does not shorten the lockout and counts as idle', () => {
    expect(sperreRestMs(5, 1_000_000, 500_000)).toBe(30_000);
    expect(leerlaufErreicht(1_000_000, 500_000)).toBe(true);
    expect(sperreRestMs(5, 1_000_000, 1_010_000)).toBe(20_000);
  });
});

// UI-9: the first passphrase and a new own one were set without a second entry; a slip locked the stock out
describe('a passphrase that is set is typed twice', () => {
  it('two equal entries pass, a slip is refused', () => {
    expect(passphraseWiederholtPruefen('lange-passphrase', 'lange-passphrase')).toBeUndefined();
    expect(passphraseWiederholtPruefen('lange-passphrase', 'lange-passphrasr')).toBe(
      'Die beiden Passphrasen sind nicht gleich.',
    );
  });
});
