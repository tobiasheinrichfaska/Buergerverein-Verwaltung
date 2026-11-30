// Predefined evaluations (templates). They are code-side proposals: not stored, shown beside the saved
// ones, and can be copied into the configurator. The birthday list is its own page and only referred to.
import type { Tag } from '../modell/typen';
import type { Definition } from './definition';

export interface Vorlage {
  readonly id: string;
  readonly name: string;
  readonly beschreibung: string;
  /** The definition for a day (some templates depend on its year); none for a reference. */
  readonly definition?: (stichtag: Tag) => Definition;
  /** Page of the app that does this evaluation itself. */
  readonly verweis?: 'geburtstage';
}

const NAME = [{ id: 'nummer' }, { id: 'name' }];
const nachName = [
  { spalte: 'nachname', richtung: 'auf' as const },
  { spalte: 'vorname', richtung: 'auf' as const },
];
const aktiv = { operator: 'aktiv' as const };

export const VORLAGEN: readonly Vorlage[] = [
  {
    id: 'mitgliederliste',
    name: 'Mitgliederliste',
    beschreibung: 'Alle am Stichtag aktiven Mitglieder mit Anschrift und Eintritt.',
    definition: () => ({
      name: 'Mitgliederliste',
      quelle: 'mitglieder',
      spalten: [...NAME, { id: 'strasse' }, { id: 'plz' }, { id: 'ort' }, { id: 'eintritt' }],
      filter: { verknuepfung: 'und', bedingungen: [aktiv] },
      sortierung: nachName,
    }),
  },
  {
    id: 'austritte-im-jahr',
    name: 'Austritte im Jahr',
    beschreibung: 'Mitglieder mit Austrittsdatum im Jahr des Stichtags.',
    definition: (tag) => ({
      name: `Austritte ${tag.slice(0, 4)}`,
      quelle: 'mitglieder',
      spalten: [...NAME, { id: 'eintritt' }, { id: 'austritt' }, { id: 'beitragsart' }],
      filter: {
        verknuepfung: 'und',
        bedingungen: [
          {
            spalte: 'austritt',
            operator: 'zwischen',
            wert: `${tag.slice(0, 4)}-01-01`,
            bis: `${tag.slice(0, 4)}-12-31`,
          },
        ],
      },
      sortierung: [{ spalte: 'austritt', richtung: 'auf' }, ...nachName],
    }),
  },
  {
    id: 'beitragsliste',
    name: 'Beitragsliste',
    beschreibung:
      'Aktive Mitglieder mit Beitragsart und Jahresbeitrag, gruppiert nach Beitragsart mit Summen.',
    definition: () => ({
      name: 'Beitragsliste',
      quelle: 'mitglieder',
      spalten: [...NAME, { id: 'beitragsart' }, { id: 'jahresbeitrag' }],
      filter: { verknuepfung: 'und', bedingungen: [aktiv] },
      sortierung: nachName,
      gruppierung: { spalte: 'beitragsart' },
      summen: ['jahresbeitrag'],
    }),
  },
  {
    id: 'ohne-email',
    name: 'Mitglieder ohne E-Mail',
    beschreibung: 'Aktive Mitglieder ohne E-Mail-Adresse (zum Nachfragen).',
    definition: () => ({
      name: 'Mitglieder ohne E-Mail',
      quelle: 'mitglieder',
      spalten: [...NAME, { id: 'strasse' }, { id: 'plz' }, { id: 'ort' }, { id: 'telefon' }],
      filter: {
        verknuepfung: 'und',
        bedingungen: [aktiv, { spalte: 'email', operator: 'leer' }],
      },
      sortierung: nachName,
    }),
  },
  {
    id: 'ohne-bankverbindung',
    name: 'Mitglieder ohne Bankverbindung',
    beschreibung:
      'Aktive Mitglieder, bei denen weder sie noch der Zahler eine IBAN hinterlegt haben.',
    definition: () => ({
      name: 'Mitglieder ohne Bankverbindung',
      quelle: 'mitglieder',
      spalten: [...NAME, { id: 'beitragsart' }, { id: 'jahresbeitrag' }],
      filter: {
        verknuepfung: 'und',
        bedingungen: [aktiv, { spalte: 'iban', operator: 'leer' }],
      },
      sortierung: nachName,
    }),
  },
  {
    id: 'mitglieder-ehrung-gs',
    name: 'Mitglieder mit Ehrung GS',
    beschreibung:
      'Aktive Mitglieder, bei denen am Stichtag eine Ehrung mit Kürzel GS besteht (für Veröffentlichungen; Bedeutung von GS noch zu klären).',
    definition: () => ({
      name: 'Mitglieder mit Ehrung GS',
      quelle: 'mitglieder',
      spalten: [...NAME, { id: 'ehrungen' }, { id: 'ehrungGs' }],
      filter: {
        verknuepfung: 'und',
        bedingungen: [aktiv, { spalte: 'ehrungGs', operator: 'gleich', wert: 'Ja' }],
      },
      sortierung: nachName,
    }),
  },
  {
    id: 'geburtstage',
    name: 'Geburtstage',
    beschreibung: 'Eigene Seite „Geburtstage“ mit Regeln je Altersgruppe.',
    verweis: 'geburtstage',
  },
];

export const vorlageFinden = (id: string): Vorlage | undefined => VORLAGEN.find((v) => v.id === id);
