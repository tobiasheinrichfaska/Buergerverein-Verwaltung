// The list of trusted devices (pure part). It lives on the device, outside the stock, so that no
// exchange file can change it. After the the original app's `bekannte Geräte` (`krypto/bekanntschaft.ts`).
import { fingerabdruck, namePasst, istPunkt, type Geraetecode } from './geraetecode';

export interface VertrautesGeraet extends Geraetecode {
  /** The day it was trusted (YYYY-MM-DD). */
  readonly seit: string;
}

export class VertrauteFehler extends Error {}

/** Adds a device after the user compared its fingerprint. Refuses a wrong confirmation and a clash. */
export async function vertrauenAufnehmen(
  liste: readonly VertrautesGeraet[],
  code: Geraetecode,
  bestaetigterPruefcode: string,
  seit: string,
  eigeneKennung?: string,
): Promise<VertrautesGeraet[]> {
  const soll = await fingerabdruck(code);
  if (bestaetigterPruefcode.replace(/\s+/g, '').toLowerCase() !== soll.replace(/ /g, ''))
    throw new VertrauteFehler('Der bestätigte Prüfcode passt nicht zu diesem Gerätecode.');
  if (code.kennung === eigeneKennung)
    throw new VertrauteFehler('Das ist der Code dieses Geräts selbst.');
  const da = liste.find((g) => g.kennung === code.kennung);
  if (da) {
    if (
      da.signaturSchluessel === code.signaturSchluessel &&
      da.tauschSchluessel === code.tauschSchluessel
    )
      return [...liste];
    throw new VertrauteFehler(
      `Unter der Kennung ${code.kennung} ist schon ein anderes Gerät vertraut – erst entfernen, wenn das neu eingerichtet wurde.`,
    );
  }
  const gleicherSchluessel = liste.find((g) => g.signaturSchluessel === code.signaturSchluessel);
  if (gleicherSchluessel)
    throw new VertrauteFehler(`Dieser Schlüssel ist schon vertraut (${gleicherSchluessel.name}).`);
  return [...liste, { ...code, seit }];
}

export const vertrauenEntfernen = (liste: readonly VertrautesGeraet[], kennung: string) =>
  liste.filter((g) => g.kennung !== kennung);

export function vertrauteUmbenennen(
  liste: readonly VertrautesGeraet[],
  kennung: string,
  name: string,
): VertrautesGeraet[] {
  if (!namePasst(name)) throw new VertrauteFehler('Name ungültig (1–64 Zeichen)');
  if (!liste.some((g) => g.kennung === kennung))
    throw new VertrauteFehler('Gerät nicht in der Liste');
  return liste.map((g) => (g.kennung === kennung ? { ...g, name } : g));
}

/** Reads the stored list strictly: anything else than exactly this shape is an error. */
export function vertrauteLesen(roh: unknown): VertrautesGeraet[] {
  if (!Array.isArray(roh)) throw new VertrauteFehler('Liste der vertrauten Geräte unlesbar');
  const kennungen = new Set<string>();
  return roh.map((g: unknown) => {
    const o = g as Partial<Record<keyof VertrautesGeraet, unknown>> | null;
    if (
      typeof o !== 'object' ||
      o === null ||
      typeof o.kennung !== 'string' ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(o.kennung) ||
      !namePasst(o.name) ||
      !istPunkt(o.signaturSchluessel) ||
      !istPunkt(o.tauschSchluessel) ||
      typeof o.seit !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(o.seit) ||
      kennungen.has(o.kennung)
    )
      throw new VertrauteFehler('Liste der vertrauten Geräte unlesbar');
    kennungen.add(o.kennung);
    return {
      kennung: o.kennung,
      name: o.name,
      signaturSchluessel: o.signaturSchluessel,
      tauschSchluessel: o.tauschSchluessel,
      seit: o.seit,
    };
  });
}
