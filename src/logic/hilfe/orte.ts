// The places help can be asked for: every page of the tree, the tabs that carry a right of their own, and
// the sub-pages without a place in the tree (a member opened from a list, a tab without a right, the
// login before the app). A new page or tab must be added here, and the help needs a topic for it
// (`hilfeMaengel`, checked by a test).
import {
  BAUM,
  SEITEN,
  knotenMitSeite,
  wegZu,
  type Knoten,
  type SeitenId,
} from '../navigation/baum';
import { RECHTE_SEITEN, type ZusatzSeitenId } from '../rechte/seiten';

/** Sub-pages that are neither a page of the tree nor a tab with a right of its own. */
export const UNTERSEITEN = ['mitglied', 'mahnvorlagen', 'anmeldung'] as const;
export type UnterseitenId = (typeof UNTERSEITEN)[number];

export type HilfeOrt = SeitenId | ZusatzSeitenId | UnterseitenId;

const zusatz = RECHTE_SEITEN.filter((s): s is ZusatzSeitenId => !(s in SEITEN));

/** Every place, in the order of the tree's table, then the tabs with a right, then the sub-pages. */
export const HILFE_ORTE: readonly HilfeOrt[] = [
  ...(Object.keys(SEITEN) as SeitenId[]),
  ...zusatz,
  ...UNTERSEITEN,
];

export const istHilfeOrt = (s: string): s is HilfeOrt =>
  (HILFE_ORTE as readonly string[]).includes(s);

/** Where a place without its own node lives: the page around it and how to get there from that page. */
export const UNTERORTE: Readonly<
  Record<ZusatzSeitenId | UnterseitenId, { readonly in?: SeitenId; readonly weg: string }>
> = {
  familien: { in: 'mitglieder', weg: 'Reiter „Familien“' },
  datenschutz: { in: 'einstellungen', weg: 'Reiter „Datenschutz“' },
  'ohne-zahlart': { in: 'einzug', weg: 'Abschnitt „Zahlart nachtragen“' },
  mitglied: { in: 'mitglieder', weg: 'eine Zeile der Liste öffnen' },
  mahnvorlagen: { in: 'laeufe', weg: 'Reiter „Vorlagen“' },
  anmeldung: { weg: 'vor der Anmeldung, beim Start der App' },
};

const namen = (weg: readonly Knoten[]) => weg.slice(1).map((k) => k.name);

/**
 * How to reach a place in the wheels, as names („Mitglieder › Mitglieder › Reiter „Familien““). A page in
 * several areas gives one way per area; the login gives its description alone.
 */
export function wegeZu(ort: HilfeOrt, baum: Knoten = BAUM): string[] {
  const unter = (UNTERORTE as Readonly<Record<string, { in?: SeitenId; weg: string }>>)[ort];
  const seite = unter ? unter.in : (ort as SeitenId);
  if (seite === undefined) return unter ? [unter.weg] : [];
  const wege = knotenMitSeite(baum, seite).map((k) => namen(wegZu(baum, k.id)));
  return wege.map((w) => [...w, ...(unter ? [unter.weg] : [])].join(' › '));
}
