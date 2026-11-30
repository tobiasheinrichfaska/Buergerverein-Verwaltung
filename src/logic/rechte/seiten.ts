// The pages rights are given for (Verein decision 2026-11-20: read and write right per page). The list
// comes from the tree's page ids (`SEITEN`); pages that are only tabs inside another page of the wheel
// but are told apart for rights are added here. Three pages everybody may always use are left out.
import { SEITEN, type SeitenId } from '../navigation/baum';

/** Tabs of other pages that carry a right of their own. */
export type ZusatzSeitenId = 'familien' | 'datenschutz' | 'ohne-zahlart';

export type RechteSeitenId = SeitenId | ZusatzSeitenId;

const ZUSATZ: Readonly<Record<ZusatzSeitenId, string>> = {
  familien: 'Familien',
  datenschutz: 'Datenschutz',
  'ohne-zahlart': 'Ohne Zahlart',
};

/** Pages without a right: own data, help and the user page (own passphrase, log-out) are always open. */
export const IMMER_OFFEN: readonly SeitenId[] = ['benutzer', 'hilfe', 'meine-daten'];

/** The pages a right can be given for, in the order of the tree's table, then the extra tabs. */
export const RECHTE_SEITEN: readonly RechteSeitenId[] = [
  ...(Object.keys(SEITEN) as SeitenId[]).filter((s) => !IMMER_OFFEN.includes(s)),
  ...(Object.keys(ZUSATZ) as ZusatzSeitenId[]),
];

const BEKANNT = new Set<string>([...Object.keys(SEITEN), ...Object.keys(ZUSATZ)]);

export const istRechteSeite = (s: string): s is RechteSeitenId => BEKANNT.has(s);
export const istImmerOffen = (s: string): boolean => (IMMER_OFFEN as readonly string[]).includes(s);

/** The name shown for a page („Neu“ of the tree is the new member). */
export function seitenName(s: RechteSeitenId): string {
  if (s === 'personen') return 'Neues Mitglied';
  return s in ZUSATZ ? ZUSATZ[s as ZusatzSeitenId] : SEITEN[s as SeitenId].name;
}
