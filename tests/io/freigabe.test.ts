// The page's check of sw.js and of the newest release: the browser updates the worker on its own, so
// the page compares sw.js on the server with the signed release and names the reason when they differ.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { neuesteFreigabe, swPruefen, workerAnmelden } from '../../src/io/freigabe';
import { freigabeUnterschreiben, pruefwert } from '../../src/logic/freigabe/freigabe';

let k: CryptoKeyPair;
beforeAll(async () => {
  k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ]);
});

const text = (t: string) => new TextEncoder().encode(t);

async function server(sw: string, freigabeFuer: string | undefined, swStatus = 200) {
  const freigabe = freigabeFuer
    ? JSON.stringify(
        await freigabeUnterschreiben(
          { nummer: 1, stand: 's1', dateien: { 'sw.js': await pruefwert(text(freigabeFuer)) } },
          k.privateKey,
        ),
      )
    : '{}';
  return ((url: string) =>
    Promise.resolve(
      url.endsWith('sw.js')
        ? new Response(sw, { status: swStatus })
        : new Response(freigabe, { status: 200 }),
    )) as unknown as typeof fetch;
}

describe('checking sw.js against the release', () => {
  it('the released one: nothing to say', async () => {
    expect(await swPruefen(await server('SW 1', 'SW 1'), k.publicKey)).toBeUndefined();
  });

  it('another one on the server: says so', async () => {
    expect(await swPruefen(await server('SW böse', 'SW 1'), k.publicKey)).toBe(
      'sw.js ist nicht freigegeben',
    );
    expect(await swPruefen(await server('SW 1', undefined), k.publicKey)).toBe(
      'keine gültige Freigabe auf dem Server',
    );
  });

  it('not reachable from here (offline): no false alarm', async () => {
    expect(await swPruefen(await server('', 'SW 1', 503), k.publicKey)).toBeUndefined();
  });
});

describe('the newest release', () => {
  it('is read only when signed with the key', async () => {
    const f = await neuesteFreigabe(await server('x', 'SW 1'), k.publicKey);
    expect(f?.stand).toBe('s1');
    const fremd = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'sign',
      'verify',
    ]);
    expect(await neuesteFreigabe(await server('x', 'SW 1'), fremd.publicKey)).toBeUndefined();
    expect(await neuesteFreigabe(await server('x', undefined), k.publicKey)).toBeUndefined();
  });
});

describe('registering the worker', () => {
  const mitNavigator = (register: () => Promise<unknown>) =>
    vi.stubGlobal('navigator', { serviceWorker: { register } });

  it('registers ./sw.js in the live build', () => {
    const register = vi.fn(() => Promise.resolve({}));
    mitNavigator(register);
    vi.stubGlobal('location', { protocol: 'https:' });
    workerAnmelden('production', true);
    expect(register).toHaveBeenCalledWith('./sw.js');
    vi.unstubAllGlobals();
  });

  it('registers nothing for a page opened from disk (file:)', () => {
    const register = vi.fn(() => Promise.resolve({}));
    mitNavigator(register);
    vi.stubGlobal('location', { protocol: 'file:' });
    workerAnmelden('production', true);
    expect(register).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('registers nothing in the test area or in development', () => {
    const register = vi.fn(() => Promise.resolve({}));
    mitNavigator(register);
    workerAnmelden('testbereich', true);
    workerAnmelden('development', false);
    expect(register).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
