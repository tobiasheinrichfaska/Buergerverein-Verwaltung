import { describe, expect, it } from 'vitest';
import { bundEintragAlsText } from '../../../src/logic/speicher/bundText';
import { eintragErzeugen } from '../../../src/logic/speicher/zugangseintrag';
import {
  nutzlastBytes,
  nutzlastLesen,
  serverBundErzeugen,
  serverBundOeffnen,
} from '../../../src/logic/speicher/vereinsNutzlast';

const N = { verein: 'v-0123456789abcdef0123456789abcdef', schluessel: new Uint8Array(32).fill(7) };
const PASS = 'eine lange Passphrase';

describe('the club access the server keeps for a user', () => {
  it('bytes and back; anything else is refused', () => {
    expect(nutzlastLesen(nutzlastBytes(N))).toEqual(N);
    expect(nutzlastLesen(new Uint8Array(32))).toBeUndefined(); // a bare data key
    expect(nutzlastLesen(new TextEncoder().encode('{"f":"x"}'))).toBeUndefined();
    expect(() => nutzlastBytes({ ...N, schluessel: new Uint8Array(16) })).toThrow();
  });
  it('sealed text opens only with the passphrase and stays small', async () => {
    const text = await serverBundErzeugen('anna', PASS, N, 1000, 1000);
    expect(text.length).toBeLessThan(1024);
    expect(text).not.toContain(N.verein);
    expect(await serverBundOeffnen(text, PASS, 1000)).toEqual({ art: 'ok', nutzlast: N });
    expect(await serverBundOeffnen(text, 'eine andere Passphrase', 1000)).toEqual({
      art: 'falsch',
    });
  });
  it('an entry holding only a data key (no club access) is told apart', async () => {
    const text = bundEintragAlsText(
      await eintragErzeugen('anna', PASS, crypto.getRandomValues(new Uint8Array(32)), 1000, 1000),
    );
    expect(await serverBundOeffnen(text, PASS, 1000)).toEqual({ art: 'ohne-zugang' });
  });
});
