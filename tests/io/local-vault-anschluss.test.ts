import { describe, expect, it } from 'vitest';
import { createVault, memoryEnvironment } from 'local-vault';

// Smoke test of the connection only (git dependency pinned in package.json, ESM import, users mode, blobs).
describe('local-vault as a dependency', () => {
  it('users mode: set up, add, login, blobs', async () => {
    const v = createVault(
      { prefix: 'bv', slots: ['x'], mode: 'users', minRounds: 1000 } as never,
      memoryEnvironment(),
    );
    expect(await v.startVault()).toMatchObject({ kind: expect.any(String) });
    const r = await v.setupFirstUser('anna', 'passphrase-1', 1000);
    expect(r.kind).toBe('open');
    await v.putBytes('doc', new Uint8Array([1, 2, 3]));
    expect([...((await v.getBytes('doc')) ?? [])]).toEqual([1, 2, 3]);
    // the vault hands out no key: encryption of the app's own pieces would have to go through its blobs
    expect('dataKey' in v).toBe(false);
  });
});
