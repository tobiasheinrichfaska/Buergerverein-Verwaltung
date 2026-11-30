// Signed releases of the live build: only a release signed with the compiled key counts, it names
// each file by its check value; an older one than the last taken is refused.
import { describe, expect, it } from 'vitest';
import {
  FREIGABE_DATEIEN,
  FREIGABE_MARKE,
  aktualitaet,
  freigabeLesen,
  freigabeUnterschreiben,
  oeffentlicherSchluessel,
  pruefwert,
  urteil,
  type Freigabe,
} from '../../../src/logic/freigabe/freigabe';
import { FREIGABE_SCHLUESSEL } from '../../../src/logic/freigabe/schluessel';

const paar = () =>
  crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
const text = (t: string) => new TextEncoder().encode(t);

async function freigabe(nummer = 1000): Promise<Freigabe> {
  return {
    nummer,
    stand: 'abc1234',
    dateien: { 'index.html': await pruefwert(text('Seite')), 'sw.js': await pruefwert(text('SW')) },
  };
}

describe('a signed release', () => {
  it('has the mark of this project', () => {
    expect(FREIGABE_MARKE).toBe('bv-freigabe:1');
  });

  it('reads back exactly what was signed', async () => {
    const k = await paar();
    const f = await freigabe();
    const datei = await freigabeUnterschreiben(f, k.privateKey);
    expect(await freigabeLesen(JSON.parse(JSON.stringify(datei)), k.publicKey)).toEqual(f);
  });

  it('refuses a changed text, another key, another mark and a bad signature', async () => {
    const k = await paar();
    const datei = await freigabeUnterschreiben(await freigabe(), k.privateKey);
    const anders = datei.inhalt.replace('abc1234', 'evil999');
    expect(await freigabeLesen({ ...datei, inhalt: anders }, k.publicKey)).toBeUndefined();
    expect(await freigabeLesen(datei, (await paar()).publicKey)).toBeUndefined();
    expect(await freigabeLesen({ ...datei, m: 'tkd-freigabe:1' }, k.publicKey)).toBeUndefined();
    expect(await freigabeLesen({ ...datei, sig: 'nicht+base64' }, k.publicKey)).toBeUndefined();
    expect(await freigabeLesen('freigabe', k.publicKey)).toBeUndefined();
  });

  it('refuses a release that names a file by something that is no check value', async () => {
    const k = await paar();
    const datei = await freigabeUnterschreiben(
      { nummer: 1, stand: 'x', dateien: { 'index.html': 'kurz' } },
      k.privateKey,
    );
    expect(await freigabeLesen(datei, k.publicKey)).toBeUndefined();
  });
});

describe('the verdict on a file', () => {
  it('takes only the bytes the release names, from a release not older than the last', async () => {
    const f = await freigabe(1000);
    expect(urteil(f, 'index.html', await pruefwert(text('Seite')))).toBeUndefined();
    expect(urteil(f, 'index.html', await pruefwert(text('Seite!')))).toBe(
      'index.html ist nicht freigegeben',
    );
    expect(urteil(f, 'manifest.json', await pruefwert(text('x')))).toBe(
      'manifest.json ist nicht freigegeben',
    );
    expect(urteil(undefined, 'index.html', 'x')).toBe('keine gültige Freigabe auf dem Server');
    expect(urteil(f, 'index.html', await pruefwert(text('Seite')), 2000)).toBe(
      'eine ältere Freigabe als die zuletzt angenommene',
    );
    expect(urteil(f, 'index.html', await pruefwert(text('Seite')), 1000)).toBeUndefined();
  });

  it('check values are SHA-256 in base64url', async () => {
    expect(await pruefwert(text('abc'))).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
  });
});

describe('„aktuell“', () => {
  it('is current only when the running Stand is the newest checked release', () => {
    expect(aktualitaet('abc1234', 'abc1234')).toBe('aktuell');
    expect(aktualitaet('abc1234', 'def5678')).toBe('nicht-aktuell');
  });

  it('is never current for an unknown or changed build, or without a checked release', () => {
    expect(aktualitaet('abc1234+geändert', 'abc1234')).toBe('unbekannt');
    expect(aktualitaet('unbekannt', 'unbekannt')).toBe('unbekannt');
    expect(aktualitaet('abc1234', undefined)).toBe('unbekannt');
  });
});

describe('the compiled key', () => {
  it('is a public P-256 key without a private part, and a release names the live files', async () => {
    expect(FREIGABE_SCHLUESSEL).not.toHaveProperty('d');
    await expect(oeffentlicherSchluessel()).resolves.toBeDefined();
    expect(FREIGABE_DATEIEN).toEqual(['index.html', 'sw.js', 'manifest.json']);
  });
});
