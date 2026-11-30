import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// SPE-4: the read-only switch (`schreibsperreSetzen`) is module-wide. A reading tab that logs out and in
// again while the other tab has closed got the lock, but the switch stayed on: every write was refused.
describe('the stock provider and the read-only switch', () => {
  it('turns the switch off when this tab gets the write lock at once', () => {
    const s = readFileSync('src/ui/bestand.tsx', 'utf8');
    expect(s).toMatch(/if \(lock\) \{[^}]*?lesen\(false\);[^}]*?await halten;/);
  });
});
