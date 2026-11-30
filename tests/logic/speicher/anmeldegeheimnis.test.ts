import { describe, expect, it } from 'vitest';
import { anmeldegeheimnis } from '../../../src/logic/speicher/anmeldegeheimnis';
import { bundEintragAlsText, bundEintragAusText } from '../../../src/logic/speicher/bundText';
import {
  BundFehler,
  eintragErzeugen,
  eintragOeffnen,
} from '../../../src/logic/speicher/zugangseintrag';

const RUNDEN = 1000;

describe('Anmeldegeheimnis', () => {
  it('has the form the server takes and is the same every time', async () => {
    const a = await anmeldegeheimnis('Eine lange Passphrase', 'anna', RUNDEN);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await anmeldegeheimnis('Eine lange Passphrase', 'anna', RUNDEN)).toBe(a);
  });

  it('depends on the passphrase and on the user (NFC-normalised)', async () => {
    const a = await anmeldegeheimnis('Eine lange Passphrase', 'anna', RUNDEN);
    expect(await anmeldegeheimnis('Eine lange Passphrasf', 'anna', RUNDEN)).not.toBe(a);
    expect(await anmeldegeheimnis('Eine lange Passphrase', 'anne', RUNDEN)).not.toBe(a);
    expect(await anmeldegeheimnis('Pässwort-lang-genug', 'Zoë', RUNDEN)).toBe(
      await anmeldegeheimnis(
        'Pässwort-lang-genug'.replace('Pä', 'Pä'),
        'Zoë'.normalize('NFD'),
        RUNDEN,
      ),
    );
  });

  it('refuses too few rounds', async () => {
    await expect(anmeldegeheimnis('x', 'anna', 10)).rejects.toThrow(RangeError);
  });

  it('is not the key that wraps the data key (the server cannot open the entry with it)', async () => {
    const roh = crypto.getRandomValues(new Uint8Array(32));
    const e = await eintragErzeugen('anna', 'Eine lange Passphrase', roh, RUNDEN, RUNDEN);
    const geheimnis = await anmeldegeheimnis('Eine lange Passphrase', 'anna', RUNDEN);
    // what the server knows: the secret. Used as a passphrase it opens nothing.
    expect(await eintragOeffnen(e, geheimnis, RUNDEN)).toBeUndefined();
    expect(await eintragOeffnen(e, 'Eine lange Passphrase', RUNDEN)).toEqual(roh);
  });
});

describe('Schlüsseleintrag als Text', () => {
  it('goes to the server and back unchanged and still opens', async () => {
    const roh = crypto.getRandomValues(new Uint8Array(32));
    const e = await eintragErzeugen('anna', 'Eine lange Passphrase', roh, RUNDEN, RUNDEN);
    const text = bundEintragAlsText(e);
    expect(text.length).toBeLessThan(4096);
    const zurueck = bundEintragAusText(text, RUNDEN);
    expect(zurueck.kennung).toBe('anna');
    expect(await eintragOeffnen(zurueck, 'Eine lange Passphrase', RUNDEN)).toEqual(roh);
    expect(await eintragOeffnen(zurueck, 'falsch falsch falsch', RUNDEN)).toBeUndefined();
  });

  it('reads strictly', async () => {
    const e = await eintragErzeugen(
      'anna',
      'Eine lange Passphrase',
      crypto.getRandomValues(new Uint8Array(32)),
      RUNDEN,
      RUNDEN,
    );
    const ok = JSON.parse(bundEintragAlsText(e)) as Record<string, unknown>;
    const falsch: unknown[] = [
      'kein json',
      '[]',
      '{}',
      JSON.stringify({ ...ok, f: 'anderes' }),
      JSON.stringify({ ...ok, runden: 10 }),
      JSON.stringify({ ...ok, salt: 'AAAA' }),
      JSON.stringify({ ...ok, iv: 'AAAA' }),
      JSON.stringify({ ...ok, ct: 'AAAA' }),
      JSON.stringify({ ...ok, kennung: '' }),
      JSON.stringify({ ...ok, ct: '***' }),
      JSON.stringify({ ...ok, salt: 5 }),
    ];
    for (const t of falsch)
      expect(() => bundEintragAusText(t as string, RUNDEN), String(t)).toThrow(BundFehler);
  });
});
