// The kinds of objects as one list, written as a complete record over the `Objektart` union: adding a
// kind to the union without adding it here does not compile. The exchange file and the signed
// transactions read their kinds from here (before, each kept its own, incomplete copy).
import type { Objektart } from './typen';

const ALLE: Readonly<Record<Objektart, true>> = {
  person: true,
  anschrift: true,
  kontakt: true,
  mitgliedschaft: true,
  teilnahme: true,
  beitragszuordnung: true,
  abteilung: true,
  beitragsart: true,
  beitragssatz: true,
  bankverbindung: true,
  mandat: true,
  ehrung: true,
  kontobuchung: true,
  dokument: true,
  verein: true,
  auswertung: true,
  einwilligung: true,
  mahnung: true,
  einzug: true,
  rechte: true,
  benutzer: true,
  geraet: true,
  schluessel: true,
};

export const OBJEKTARTEN: readonly Objektart[] = Object.keys(ALLE) as Objektart[];

export const istObjektart = (a: unknown): a is Objektart =>
  typeof a === 'string' && Object.hasOwn(ALLE, a);
