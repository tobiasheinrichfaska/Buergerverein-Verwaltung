// This device's signing and key-agreement pairs for the exchange file's authenticity check, made once
// and kept in the store (IndexedDB `bv-ablage` in the browser, a map in tests) under keys of their own.
// The secret halves are not extractable: storing the CryptoKey objects (structured copy, as for the
// device key in `ablage.ts`) keeps them unreadable.
import {
  geraetecodeAus,
  schluesselErzeugen,
  type Geraetecode,
  type Schluesselpaare,
} from '../logic/echtheit/geraetecode';
import { signiererAus } from '../logic/echtheit/pruefen';
import type { Signierer } from '../logic/abgleich/austausch';
import type { Kasten } from './ablage';

export const PLATZ_ECHTHEIT_EIGEN = 'echtheit:eigen';

interface Eigen extends Schluesselpaare {
  readonly kennung: string;
}

const gueltig = (v: unknown): Eigen | undefined => {
  const e = v as Partial<Eigen> | undefined;
  return typeof e?.kennung === 'string' &&
    e.signieren?.privateKey instanceof CryptoKey &&
    e.signieren.publicKey instanceof CryptoKey &&
    e.tauschen?.privateKey instanceof CryptoKey &&
    e.tauschen.publicKey instanceof CryptoKey
    ? (e as Eigen)
    : undefined;
};

/** The device's id and key pairs; made on first use, stored in one step so two tabs agree. */
export async function eigeneSchluessel(k: Kasten): Promise<Eigen> {
  const da = gueltig(await k.get(PLATZ_ECHTHEIT_EIGEN));
  if (da) return da;
  const neu: Eigen = { kennung: `g-${crypto.randomUUID()}`, ...(await schluesselErzeugen()) };
  const gespeichert = gueltig(await k.holenOderAnlegen(PLATZ_ECHTHEIT_EIGEN, neu));
  if (!gespeichert) throw new Error('Geräteschlüssel für den Austausch nicht lesbar');
  return gespeichert;
}

/** This device's code under the name given (the name is not part of the fingerprint). */
export async function eigenerGeraetecode(k: Kasten, name: string): Promise<Geraetecode> {
  const e = await eigeneSchluessel(k);
  return geraetecodeAus(e.kennung, name, e);
}

/** A signer for an export under this device's key. */
export async function eigenerSignierer(k: Kasten, name: string): Promise<Signierer> {
  const e = await eigeneSchluessel(k);
  return signiererAus(await geraetecodeAus(e.kennung, name, e), e.signieren.privateKey);
}
