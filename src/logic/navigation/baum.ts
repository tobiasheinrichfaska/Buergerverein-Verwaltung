// The app's pages as a tree for the Reibräder (taken over from the the original app).
// Nine areas of three pages, the most used page in the middle of its area (it stands at the contact
// with the area wheel). A page needed in several areas may stand in several; its node id then names
// the area. First proposal of the tree (to be agreed with the owner).

export type SeitenId =
  | 'personen'
  | 'mitglieder'
  | 'dubletten'
  | 'rechnung'
  | 'beitragsarten'
  | 'beitraege'
  | 'rueckstaende'
  | 'mandate'
  | 'einzug'
  | 'laeufe'
  | 'ablegen'
  | 'dokumente'
  | 'geburtstage'
  | 'auswertungen'
  | 'konfigurator'
  | 'import'
  | 'pruefprotokoll'
  | 'vergleich'
  | 'geraete'
  | 'abgleich'
  | 'vorschlaege'
  | 'vereinsdaten'
  | 'benutzer'
  | 'einstellungen'
  | 'meine-daten'
  | 'sicherung'
  | 'hilfe';

export interface Seite {
  readonly name: string;
  /** Where the page lives until it is built (shown on its placeholder). */
  readonly heuteIn?: string;
  readonly geplant?: true;
}

export const SEITEN: Readonly<Record<SeitenId, Seite>> = {
  personen: { name: 'Neu' },
  mitglieder: { name: 'Mitglieder' },
  dubletten: { name: 'Dubletten' },
  rechnung: { name: 'Rechnung' },
  beitragsarten: { name: 'Beitragsarten' },
  beitraege: { name: 'Beiträge' },
  rueckstaende: { name: 'Rückstände' },
  mandate: { name: 'Mandate' },
  einzug: { name: 'Einzug' },
  laeufe: { name: 'Läufe' },
  ablegen: { name: 'Ablegen' },
  dokumente: { name: 'Dokumente' },
  geburtstage: { name: 'Geburtstage' },
  auswertungen: { name: 'Auswertungen' },
  konfigurator: { name: 'Konfigurator' },
  import: { name: 'Import' },
  pruefprotokoll: { name: 'Prüfprotokoll' },
  vergleich: { name: 'Vergleich' },
  geraete: { name: 'Geräte' },
  abgleich: { name: 'Abgleich' },
  vorschlaege: { name: 'Vorschläge' },
  vereinsdaten: { name: 'Vereinsdaten' },
  benutzer: { name: 'Benutzer' },
  einstellungen: { name: 'Einstellungen' },
  'meine-daten': { name: 'Meine Daten' },
  sicherung: { name: 'Sicherung' },
  hilfe: { name: 'Hilfe' },
};

/** What the test overview behind the upper middle lists (until the test phase ends). */
export const TEST_REITER = ['SPG-Sicherung lesen (Probe)', 'Beispielverein'] as const;

/** A distributing page (`kinder`) or a page (`seite`). Ids are unique in the tree. */
export interface Knoten {
  readonly id: string;
  readonly name: string;
  readonly kinder?: readonly Knoten[];
  readonly seite?: SeitenId;
  readonly geplant?: true;
}

const verteiler = (id: string, name: string, kinder: readonly Knoten[]): Knoten => ({
  id,
  name,
  kinder,
  ...(kinder.every((k) => k.geplant) ? { geplant: true as const } : {}),
});
/** An area of three pages; a page standing in several areas gets the area in its node id. */
const bereich = (id: string, name: string, seiten: readonly [SeitenId, SeitenId, SeitenId]) =>
  verteiler(
    id,
    name,
    seiten.map((seite) => ({
      id: `${id}/${seite}`,
      name: SEITEN[seite].name,
      seite,
      ...(SEITEN[seite].geplant ? { geplant: true as const } : {}),
    })),
  );

export type BereichId =
  | 'mitglieder'
  | 'beitraege'
  | 'sepa'
  | 'dokumente'
  | 'auswertung'
  | 'uebernahme'
  | 'geraete'
  | 'verein'
  | 'ich';

/** Clockwise from the top. Area names fit the wheel (at most 10 letters). */
export const BAUM: Knoten = verteiler('start', 'Start', [
  bereich('mitglieder', 'Mitglieder', ['personen', 'mitglieder', 'dubletten']),
  bereich('beitraege', 'Beiträge', ['beitragsarten', 'beitraege', 'rueckstaende']),
  bereich('sepa', 'SEPA', ['mandate', 'einzug', 'laeufe']),
  bereich('dokumente', 'Dokumente', ['ablegen', 'dokumente', 'rechnung']),
  bereich('auswertung', 'Auswertung', ['geburtstage', 'auswertungen', 'konfigurator']),
  bereich('uebernahme', 'Übernahme', ['pruefprotokoll', 'import', 'vergleich']),
  bereich('geraete', 'Geräte', ['abgleich', 'geraete', 'vorschlaege']),
  bereich('verein', 'Verein', ['benutzer', 'vereinsdaten', 'einstellungen']),
  bereich('ich', 'Ich', ['sicherung', 'meine-daten', 'hilfe']),
]);

/** The pages at the ends of a tree, in order (a page standing in several areas once each). */
export function seitenIn(baum: Knoten): SeitenId[] {
  if (baum.seite) return [baum.seite];
  return (baum.kinder ?? []).flatMap(seitenIn);
}

/** Every node that shows this page (one per area it stands in). */
export function knotenMitSeite(baum: Knoten, seite: SeitenId): Knoten[] {
  return [
    ...(baum.seite === seite ? [baum] : []),
    ...(baum.kinder ?? []).flatMap((k) => knotenMitSeite(k, seite)),
  ];
}

/** The nodes from the root to the node with this id (empty if absent). */
export function wegZu(baum: Knoten, id: string): Knoten[] {
  if (baum.id === id) return [baum];
  for (const kind of baum.kinder ?? []) {
    const weg = wegZu(kind, id);
    if (weg.length > 0) return [baum, ...weg];
  }
  return [];
}

/** The root child a node belongs to (its area), the root itself for the root. */
export function bereichVon(baum: Knoten, id: string): Knoten {
  return wegZu(baum, id)[1] ?? baum;
}
