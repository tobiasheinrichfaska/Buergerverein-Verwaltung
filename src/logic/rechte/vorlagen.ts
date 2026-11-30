// Role templates as data (Verein decision 2026-11-20): roles exist only as templates when creating a
// user; afterwards every right can be changed individually. The templates are a proposal of the club.
import type { Wer } from '../modell/bestand';
import type { Bestand, Tag } from '../modell/typen';
import {
  RechteFehler,
  alleRechte,
  rechteNormalisieren,
  rechteSetzen,
  type Rechte,
  type SeitenRecht,
} from './rechte';
import { RECHTE_SEITEN, type RechteSeitenId } from './seiten';

export interface Vorlage {
  readonly id: string;
  readonly name: string;
  readonly beschreibung: string;
  /** Pages the user may read and write. */
  readonly schreiben: readonly RechteSeitenId[];
  /** Pages the user may only read. */
  readonly lesen: readonly RechteSeitenId[];
  /** `true` = every page read and write (the template „all“). */
  readonly alles?: true;
  /** `true` = every page, read only. */
  readonly allesLesen?: true;
  readonly rechteVerwalten: boolean;
}

export const VORLAGEN: readonly Vorlage[] = [
  {
    id: 'vorstand',
    name: 'Vorstand',
    beschreibung: 'Alles, auch Benutzer und Rechte verwalten.',
    alles: true,
    schreiben: [],
    lesen: [],
    rechteVerwalten: true,
  },
  {
    id: 'kassenwart',
    name: 'Kassenwart',
    beschreibung: 'Beiträge, Einzug, Mandate, Rückstände, Läufe; Mitglieder nur lesen.',
    schreiben: [
      'beitragsarten',
      'beitraege',
      'rueckstaende',
      'mandate',
      'einzug',
      'laeufe',
      'ohne-zahlart',
    ],
    lesen: ['mitglieder'],
    rechteVerwalten: false,
  },
  {
    id: 'mitgliederverwalter',
    name: 'Mitgliederverwalter',
    beschreibung: 'Mitglieder (auch neu anlegen), Familien, Dubletten, Dokumente, Auswertungen.',
    schreiben: [
      'personen',
      'mitglieder',
      'familien',
      'dubletten',
      'ablegen',
      'dokumente',
      'auswertungen',
      'konfigurator',
    ],
    lesen: [],
    rechteVerwalten: false,
  },
  {
    id: 'schriftfuehrer',
    name: 'Schriftführer',
    beschreibung: 'Mitglieder und Auswertungen lesen, Geburtstage, Dokumente.',
    schreiben: ['geburtstage', 'ablegen', 'dokumente'],
    lesen: ['mitglieder', 'auswertungen'],
    rechteVerwalten: false,
  },
  {
    id: 'lesezugriff',
    name: 'Lesezugriff',
    beschreibung: 'Alle Seiten, nur lesen.',
    allesLesen: true,
    schreiben: [],
    lesen: [],
    rechteVerwalten: false,
  },
];

export const vorlageVon = (id: string): Vorlage | undefined => VORLAGEN.find((v) => v.id === id);

/** The rights a template stands for. */
export function vorlageAlsRechte(v: Vorlage): Rechte {
  if (v.alles) return alleRechte();
  const seiten: Partial<Record<RechteSeitenId, SeitenRecht>> = {};
  if (v.allesLesen) for (const s of RECHTE_SEITEN) seiten[s] = { lesen: true, schreiben: false };
  for (const s of v.lesen) seiten[s] = { lesen: true, schreiben: false };
  for (const s of v.schreiben) seiten[s] = { lesen: true, schreiben: true };
  return rechteNormalisieren({ seiten, rechteVerwalten: v.rechteVerwalten });
}

/** Applies a template to a user (same rules as `rechteSetzen`: replaces the user's rights). */
export function vorlageAnwenden(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  ziel: string,
  vorlageId: string,
  ab: Tag,
  wer: Wer,
  heute?: Tag,
): Bestand {
  const v = vorlageVon(vorlageId);
  if (!v) throw new RechteFehler(`Vorlage „${vorlageId}“ gibt es nicht.`);
  return rechteSetzen(b, aenderungsId, akteur, ziel, vorlageAlsRechte(v), ab, wer, heute);
}
