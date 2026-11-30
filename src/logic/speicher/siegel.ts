// Sealed pieces bound to a slot with a GIVEN key (AES-GCM, the slot name as additional data, so pieces cannot
// be swapped between slots). Used for what is sealed with the club key (full states, `logic/abgleich/vollstand`).
// What the device keeps at rest is NOT sealed here: that is the vault's job (`io/tresor`, local-vault).

const UMSCHLAG = 'bv-tresor:1';

export interface Stueck {
  readonly v: 1;
  readonly iv: Uint8Array;
  readonly ct: Uint8Array;
}

const zusatz = (platz: string) => new TextEncoder().encode(`${UMSCHLAG}|${platz}`);

/** Binary content (document files) sealed the same way. */
export async function verschliessenBytes(
  schluessel: CryptoKey,
  platz: string,
  klar: Uint8Array,
): Promise<Stueck> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: zusatz(platz) },
    schluessel,
    new Uint8Array(klar),
  );
  return { v: 1, iv, ct: new Uint8Array(ct) };
}

export function verschliessen(schluessel: CryptoKey, platz: string, klar: string): Promise<Stueck> {
  return verschliessenBytes(schluessel, platz, new TextEncoder().encode(klar));
}

/** Undefined when the key, the slot or the piece is another one or the piece was changed. */
export async function oeffnenBytes(
  schluessel: CryptoKey,
  platz: string,
  stueck: unknown,
): Promise<Uint8Array | undefined> {
  if (
    typeof stueck !== 'object' ||
    stueck === null ||
    (stueck as Stueck).v !== 1 ||
    !((stueck as Stueck).iv instanceof Uint8Array) ||
    !((stueck as Stueck).ct instanceof Uint8Array) ||
    (stueck as Stueck).iv.length !== 12
  )
    return undefined;
  const s = stueck as Stueck;
  try {
    const klar = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(s.iv), additionalData: zusatz(platz) },
      schluessel,
      new Uint8Array(s.ct),
    );
    return new Uint8Array(klar);
  } catch {
    return undefined;
  }
}

/** Undefined when the key, the slot or the piece is another one or the piece was changed. */
export async function oeffnen(
  schluessel: CryptoKey,
  platz: string,
  stueck: unknown,
): Promise<string | undefined> {
  const klar = await oeffnenBytes(schluessel, platz, stueck);
  if (klar === undefined) return undefined;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(klar);
  } catch {
    return undefined;
  }
}
