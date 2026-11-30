// The online help (German): task areas and topics. Every name of a button or field in quotes („…“) is
// checked against the source by a test, every place of the app needs a topic (`hilfeMaengel`). Topics
// describe what the app does today; when a page changes, its topic changes in the same commit.
import type { HilfeBereich, Hilfethema } from '../../logic/hilfe/hilfe';
import { ALLGEMEIN, ERSTE_SCHRITTE } from './allgemein';
import { MITGLIEDER } from './mitglieder';
import { BEITRAEGE, SEPA } from './geld';
import { AUSWERTUNG, DOKUMENTE, UEBERNAHME } from './dokumente';
import { GERAETE } from './geraete';
import { ICH, VEREIN } from './verein';

/** The areas in the order of the table of contents: by task, roughly in the order of the wheels. */
export const HILFE_BEREICHE: readonly HilfeBereich[] = [
  {
    id: 'start',
    titel: 'Erste Schritte',
    beschreibung: 'Anmelden, sich in den Rädern zurechtfinden, Rechte und Lesemodus verstehen.',
  },
  {
    id: 'mitglieder',
    titel: 'Mitglieder pflegen',
    beschreibung: 'Mitglieder suchen, anlegen und ändern, Familien und Dubletten.',
  },
  {
    id: 'beitraege',
    titel: 'Beiträge und Zahlungen',
    beschreibung: 'Beitragsarten, Beitragslauf, Rückstände, Zahlungen und Kontoauszug.',
  },
  {
    id: 'sepa',
    titel: 'Lastschrift und Mahnen',
    beschreibung: 'Mandate, Lastschriftdatei, Vorabankündigung, Mahnlauf und Mahnvorlagen.',
  },
  {
    id: 'dokumente',
    titel: 'Dokumente und Rechnungen',
    beschreibung: 'Dokumente ablegen und wiederfinden, E-Rechnungen schreiben.',
  },
  {
    id: 'auswertung',
    titel: 'Auswerten',
    beschreibung: 'Geburtstagsliste, fertige und eigene Auswertungen.',
  },
  {
    id: 'uebernahme',
    titel: 'Daten übernehmen und prüfen',
    beschreibung: 'Bestand eines bisherigen Programms einlesen und gegenprüfen.',
  },
  {
    id: 'geraete',
    titel: 'Mehrere Geräte',
    beschreibung:
      'Vereinsserver, Geräte koppeln, Abgleich, Vorschläge, Schreib- und Offline-Sperre.',
  },
  {
    id: 'verein',
    titel: 'Verein verwalten',
    beschreibung: 'Benutzer und Rechte, Vereinsdaten, Einstellungen und Datenschutz.',
  },
  {
    id: 'ich',
    titel: 'Eigene Daten und Sicherung',
    beschreibung: 'Sicherung, Gerätename und diese Hilfe.',
  },
  {
    id: 'allgemein',
    titel: 'Gut zu wissen',
    beschreibung: 'Was die App nicht tut, wo die Daten liegen, was bei Problemen hilft.',
  },
];

export const HILFE_THEMEN: readonly Hilfethema[] = [
  ...ERSTE_SCHRITTE,
  ...MITGLIEDER,
  ...BEITRAEGE,
  ...SEPA,
  ...DOKUMENTE,
  ...AUSWERTUNG,
  ...UEBERNAHME,
  ...GERAETE,
  ...VEREIN,
  ...ICH,
  ...ALLGEMEIN,
];
