// The trusted devices, on this device only and NOT in the stock — so that no exchange file or
// takeover can change them. Plain public data under the key `echtheit:vertraute`.
import {
  vertrauenAufnehmen,
  vertrauenEntfernen,
  vertrauteLesen,
  vertrauteUmbenennen,
  type VertrautesGeraet,
} from '../logic/echtheit/vertraute';
import type { Geraetecode } from '../logic/echtheit/geraetecode';
import type { Kasten } from './ablage';
import { eigeneSchluessel } from './geraeteschluessel';

export const PLATZ_VERTRAUTE = 'echtheit:vertraute';

/** The list; nothing stored = empty; a stored list that cannot be read throws (never silently emptied). */
export async function vertrauteLaden(k: Kasten): Promise<VertrautesGeraet[]> {
  const roh = await k.get(PLATZ_VERTRAUTE);
  return roh === undefined ? [] : vertrauteLesen(roh);
}

const speichern = (k: Kasten, l: readonly VertrautesGeraet[]) => k.put(PLATZ_VERTRAUTE, [...l]);

/** Trusts a device after the user confirmed its fingerprint (`bestaetigterPruefcode`). */
export async function vertrauenHinzufuegen(
  k: Kasten,
  code: Geraetecode,
  bestaetigterPruefcode: string,
  tag: string,
): Promise<VertrautesGeraet[]> {
  const eigen = await eigeneSchluessel(k);
  const neu = await vertrauenAufnehmen(
    await vertrauteLaden(k),
    code,
    bestaetigterPruefcode,
    tag,
    eigen.kennung,
  );
  await speichern(k, neu);
  return neu;
}

export async function vertrauenEntziehen(k: Kasten, kennung: string): Promise<VertrautesGeraet[]> {
  const neu = vertrauenEntfernen(await vertrauteLaden(k), kennung);
  await speichern(k, neu);
  return neu;
}

export async function vertrautesUmbenennen(
  k: Kasten,
  kennung: string,
  name: string,
): Promise<VertrautesGeraet[]> {
  const neu = vertrauteUmbenennen(await vertrauteLaden(k), kennung, name);
  await speichern(k, neu);
  return neu;
}
