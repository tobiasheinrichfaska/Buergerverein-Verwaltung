// Coupling (`koppeln.ts`): the text is sealed with a one-time code, the club key is not in it in plain form,
// a wrong code and a changed text do not open it, the answer of the new device is read strictly.
import { describe, expect, it } from 'vitest';
import { base64url } from '../../../src/logic/echtheit/base64url';
import {
  KoppelnFehler,
  antwortLesen,
  antwortText,
  kopplungsPruefcode,
  pruefcodeAnzeige,
  pruefcodeBestaetigt,
  type AntwortDaten,
  istKopplungscode,
  kopplungOeffnen as kopplungOeffnenEcht,
  kopplungVerschluesseln as kopplungVerschluesselnEcht,
  kopplungscodeErzeugen,
  kopplungscodeNormal,
  type Kopplung,
} from '../../../src/logic/abgleich/koppeln';
import { epochePruefwert } from '../../../src/logic/abgleich/epochen';
import { geraetBauen } from './vollstandHilfen';

// tests seal and open with few rounds: the lower limit is injected, the default stays strict
const oeffnen = (t: string, c: string) => kopplungOeffnenEcht(t, c, 1_000);
const verschluesseln = (k: Kopplung, c: string, r?: number) =>
  kopplungVerschluesselnEcht(k, c, r, 1_000);

const schluesselText = base64url(new Uint8Array(32).fill(9));
const kopplung: Kopplung = {
  verein: 'v-abc123',
  adresse: 'https://verein.example/api',
  einladung: 'a'.repeat(32),
  vereinsschluessel: schluesselText,
  erzeugtAm: '2026-11-21T10:00:00',
};

describe('the one-time code', () => {
  it('has 20 characters in five groups; typing it any way works', () => {
    const c = kopplungscodeErzeugen();
    expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
    expect(istKopplungscode(c)).toBe(true);
    expect(kopplungscodeNormal(c.toLowerCase().replace(/-/g, ' '))).toBe(c.replace(/-/g, ''));
    expect(kopplungscodeNormal('O0Il1')).toBe('00111');
    expect(istKopplungscode('zu kurz')).toBe(false);
    expect(new Set(Array.from({ length: 20 }, kopplungscodeErzeugen)).size).toBe(20);
  });
});

describe('rounds read from the text', () => {
  it('refuses fewer than 200000 rounds by default, when sealing and when opening', async () => {
    const code = kopplungscodeErzeugen();
    await expect(kopplungVerschluesselnEcht(kopplung, code, 1_000)).rejects.toThrow(KoppelnFehler);
    const text = await verschluesseln(kopplung, code, 1_000);
    await expect(kopplungOeffnenEcht(text, code)).rejects.toThrow(KoppelnFehler);
    expect(await oeffnen(text, code)).toEqual(kopplung);
  });
});

describe('sealing the coupling', () => {
  it('opens with the code (typed loosely) and shows nothing in plain text', async () => {
    const code = kopplungscodeErzeugen();
    const text = await verschluesseln(kopplung, code, 1_000);
    expect(text).not.toContain(schluesselText);
    expect(text).not.toContain('verein.example');
    expect(text).not.toContain(kopplung.einladung);
    expect(await oeffnen(text, code.toLowerCase().replace(/-/g, ' '))).toEqual(kopplung);
  });

  it('carries the user, the replaced device and the keys of the devices (all optional, checked strictly)', async () => {
    const code = kopplungscodeErzeugen();
    const g = await geraetBauen('X');
    const punkt = base64url(
      new Uint8Array(await crypto.subtle.exportKey('raw', g.paare.signieren.publicKey)),
    );
    const mit: Kopplung = {
      ...kopplung,
      benutzer: 'berta',
      ersetzt: 'alt-1',
      geraete: [{ kennung: 'g-1', signaturSchluessel: punkt }],
    };
    const text = await verschluesseln(mit, code, 1_000);
    expect(text).not.toContain('berta');
    expect(await oeffnen(text, code)).toEqual(mit);
    // without them as before
    expect(await oeffnen(await verschluesseln(kopplung, code, 1_000), code)).toEqual(kopplung);
    await expect(verschluesseln({ ...mit, benutzer: '' }, code, 1_000)).rejects.toThrow(/Benutzer/);
    await expect(verschluesseln({ ...mit, ersetzt: 'a b' }, code, 1_000)).rejects.toThrow(
      /ersetzte/,
    );
    await expect(
      verschluesseln(
        { ...mit, geraete: [{ kennung: 'g-1', signaturSchluessel: 'kein-punkt' }] },
        code,
        1_000,
      ),
    ).rejects.toThrow(/Geräteliste/);
    await expect(
      verschluesseln(
        {
          ...mit,
          geraete: Array.from({ length: 201 }, (_, i) => ({
            kennung: `g-${i}`,
            signaturSchluessel: punkt,
          })),
        },
        code,
        1_000,
      ),
    ).rejects.toThrow(/Geräteliste/);
  });

  it('a wrong code, a changed text and something else are refused', async () => {
    const code = kopplungscodeErzeugen();
    const text = await verschluesseln(kopplung, code, 1_000);
    expect(await oeffnen(text, kopplungscodeErzeugen())).toBeUndefined();
    expect(await oeffnen(text, 'zu kurz')).toBeUndefined();
    const o = JSON.parse(text) as { ct: string };
    o.ct = (o.ct.startsWith('A') ? 'B' : 'A') + o.ct.slice(1);
    expect(await oeffnen(JSON.stringify(o), code)).toBeUndefined();
    await expect(oeffnen('kein json', code)).rejects.toThrow(KoppelnFehler);
    await expect(oeffnen('{"format":"anders"}', code)).rejects.toThrow(KoppelnFehler);
    // far too many rounds would only be a way to keep the device busy
    const viele = JSON.parse(text) as Record<string, unknown>;
    viele.runden = 99_000_000;
    await expect(oeffnen(JSON.stringify(viele), code)).rejects.toThrow(KoppelnFehler);
  });

  it('refuses to seal nonsense', async () => {
    const code = kopplungscodeErzeugen();
    await expect(verschluesseln({ ...kopplung, einladung: 'x' }, code, 1_000)).rejects.toThrow(
      /Einladung/,
    );
    await expect(
      verschluesseln({ ...kopplung, vereinsschluessel: 'AAAA' }, code, 1_000),
    ).rejects.toThrow(/Vereinsschlüssel/);
    await expect(
      verschluesseln({ ...kopplung, adresse: 'javascript:1' }, code, 1_000),
    ).rejects.toThrow(/Serveradresse/);
    await expect(verschluesseln(kopplung, 'falsch', 1_000)).rejects.toThrow(/Kopplungscode/);
    await expect(verschluesseln(kopplung, code, 10)).rejects.toThrow(/Runden/);
  });
});

describe('the keys of later epochs (key change after a block)', () => {
  it('travel sealed with the founding key and are checked against their check value', async () => {
    const roh = new Uint8Array(32).fill(7);
    const epochen = [
      {
        epoche: 1,
        schluessel: base64url(roh),
        pruefwert: epochePruefwert(kopplung.verein, 1, roh),
      },
    ];
    const code = kopplungscodeErzeugen();
    const text = await verschluesseln({ ...kopplung, epochen }, code, 1_000);
    expect(text).not.toContain(base64url(roh));
    expect((await oeffnen(text, code))?.epochen).toEqual(epochen);
    // an old text without epochs still opens (the field is optional)
    const alt = await verschluesseln(kopplung, code, 1_000);
    expect((await oeffnen(alt, code))?.epochen).toBeUndefined();
    await expect(
      verschluesseln(
        {
          ...kopplung,
          epochen: [{ ...(epochen[0] as (typeof epochen)[number]), pruefwert: 'f'.repeat(64) }],
        },
        code,
        1_000,
      ),
    ).rejects.toThrow(/Schlüsselepochen/);
    await expect(
      verschluesseln(
        { ...kopplung, epochen: [{ ...(epochen[0] as (typeof epochen)[number]), epoche: 0 }] },
        code,
        1_000,
      ),
    ).rejects.toThrow(/Schlüsselepochen/);
  });
});

describe('the answer of the new device', () => {
  const punkt = async (k: CryptoKey) =>
    base64url(new Uint8Array(await crypto.subtle.exportKey('raw', k)));
  async function daten(n = 'B'): Promise<AntwortDaten> {
    const g = await geraetBauen(n);
    return {
      geraetId: 'b'.repeat(32),
      name: `Gerät ${n}`,
      signaturSchluessel: await punkt(g.paare.signieren.publicKey),
      tauschSchluessel: await punkt(g.paare.tauschen.publicKey),
      verein: 'v-abc123',
    };
  }

  it('round trip, strict reading; the code read back is the computed one', async () => {
    const a = await daten();
    const code = await kopplungsPruefcode(a);
    expect(code).toMatch(/^[0-9a-f]{32}$/);
    const text = await antwortText(a);
    expect(await antwortLesen(text)).toEqual({ ...a, pruefcode: code });
    const roh = JSON.parse(text) as Record<string, unknown>;
    expect(roh.format).toBe('bv-koppeln-antwort:2');
    for (const kaputt of [
      { ...roh, geraetId: 'x' },
      { ...roh, name: '' },
      { ...roh, signaturSchluessel: 'abc' },
      { ...roh, tauschSchluessel: a.signaturSchluessel.slice(1) },
      { ...roh, tauschSchluessel: a.signaturSchluessel },
      { ...roh, pruefcode: '!' },
      { ...roh, verein: 'a b' },
      { ...roh, extra: 1 },
    ])
      await expect(antwortLesen(JSON.stringify(kaputt))).rejects.toThrow(KoppelnFehler);
    await expect(antwortLesen('{}')).rejects.toThrow(KoppelnFehler);
    await expect(antwortLesen('kein json')).rejects.toThrow(KoppelnFehler);
    await expect(
      antwortLesen(JSON.stringify({ ...roh, format: 'bv-koppeln-antwort:1' })),
    ).rejects.toThrow(/älteren Version/);
  });

  it('the code covers every field: changing one changes the code', async () => {
    const a = await daten();
    const b = await daten('C');
    const code = await kopplungsPruefcode(a);
    for (const anders of [
      { ...a, geraetId: 'c'.repeat(32) },
      { ...a, name: 'Gerät X' },
      { ...a, signaturSchluessel: b.signaturSchluessel },
      { ...a, tauschSchluessel: b.tauschSchluessel },
      { ...a, verein: 'v-anders' },
    ])
      expect(await kopplungsPruefcode(anders)).not.toBe(code);
    // the encoding is unambiguous: moving a separator between two fields changes the code
    expect(await kopplungsPruefcode({ ...a, verein: 'v|x', name: 'y' })).not.toBe(
      await kopplungsPruefcode({ ...a, verein: 'v', name: 'x|y' }),
    );
  });

  // R7B-1: whoever handles the answer on the way swaps the keys for their own and leaves the code
  it('attack: swapped keys with the old code are refused', async () => {
    const a = await daten();
    const fremd = await daten('Angreifer');
    const echt = JSON.parse(await antwortText(a)) as Record<string, unknown>;
    for (const getauscht of [
      { ...echt, signaturSchluessel: fremd.signaturSchluessel },
      { ...echt, tauschSchluessel: fremd.tauschSchluessel },
      {
        ...echt,
        signaturSchluessel: fremd.signaturSchluessel,
        tauschSchluessel: fremd.tauschSchluessel,
      },
      { ...echt, geraetId: 'f'.repeat(32) },
    ])
      await expect(antwortLesen(JSON.stringify(getauscht))).rejects.toThrow(
        /Prüfcode passt nicht zu den Schlüsseln/,
      );
  });

  it('attack: swapped keys with a recomputed code read, but the code differs from the real one', async () => {
    const a = await daten();
    const fremd = await daten('Angreifer');
    const echterCode = await kopplungsPruefcode(a);
    const gefaelscht = await antwortLesen(
      await antwortText({
        ...a,
        signaturSchluessel: fremd.signaturSchluessel,
        tauschSchluessel: fremd.tauschSchluessel,
      }),
    );
    expect(gefaelscht.pruefcode).not.toBe(echterCode);
    // the person confirms the code the real device shows: that is not this answer's
    expect(pruefcodeBestaetigt(gefaelscht, pruefcodeAnzeige(echterCode))).toBe(false);
    expect(pruefcodeBestaetigt(gefaelscht, pruefcodeAnzeige(gefaelscht.pruefcode))).toBe(true);
    expect(pruefcodeBestaetigt(gefaelscht, '')).toBe(false);
  });

  it('the code as shown: eight groups of four, any spacing and case confirm it', async () => {
    const d = await daten();
    const zeige = pruefcodeAnzeige(await kopplungsPruefcode(d));
    expect(zeige).toMatch(/^[0-9a-f]{4}( [0-9a-f]{4}){7}$/);
    const a = await antwortLesen(await antwortText(d));
    expect(pruefcodeBestaetigt(a, zeige.toUpperCase().replace(/ /g, '-'))).toBe(true);
  });
});
