// The trust anchors on the device (`logic/abgleich/anker.ts`), under `geraet:vertrauensanker`: public keys only,
// so the deletion after the 10-day period leaves them (the keys under `geraet:*` stay).
import { ankerLesen, type Anker } from '../../logic/abgleich/anker';
import type { Kasten } from '../ablage';

export const K_ANKER = 'geraet:vertrauensanker';

export async function ankerLaden(k: Kasten): Promise<Anker[]> {
  return ankerLesen(await k.get(K_ANKER)) ?? [];
}

/** Writes the list when it changed. */
export async function ankerMerken(k: Kasten, liste: readonly Anker[]): Promise<void> {
  if (liste.length === 0) return;
  const alt = ankerLesen(await k.get(K_ANKER));
  if (alt !== undefined && JSON.stringify(alt) === JSON.stringify(liste)) return;
  await k.put(
    K_ANKER,
    liste.map((a) => ({ ...a })),
  );
}
