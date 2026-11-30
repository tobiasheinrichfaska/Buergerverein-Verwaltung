// What the heavy work reports, for the status line: one value at a time (`undefined` = nothing runs).
// A tiny store (listeners), read by `io/abgleich/betrieb.ts`.
import type { AufgabeName } from '../../logic/abgleich/rechnen';

export interface Arbeit {
  readonly was: AufgabeName;
  readonly teil: number;
  readonly von: number;
  readonly text?: string;
}

let aktuell: Arbeit | undefined;
const hoerer = new Set<() => void>();

export const arbeitJetzt = (): Arbeit | undefined => aktuell;

export function arbeitSetzen(a: Arbeit | undefined): void {
  aktuell = a;
  for (const f of [...hoerer]) f();
}

export function arbeitBeobachten(f: () => void): () => void {
  hoerer.add(f);
  return () => void hoerer.delete(f);
}
