// Help topics of the areas „Dokumente“, „Auswertung“ and „Übernahme“.
import type { Hilfethema } from '../../logic/hilfe/hilfe';
import { MAX_DATEI_BYTES } from '../../logic/dokumente/datei';

const maxMB = MAX_DATEI_BYTES / 1024 / 1024;

export const DOKUMENTE: readonly Hilfethema[] = [
  {
    id: 'ablegen',
    bereich: 'dokumente',
    titel: 'Dokument ablegen',
    orte: ['ablegen'],
    wozu: 'Die Seite „Ablegen“ speichert eine Datei (zum Beispiel ein Aufnahmeformular oder ein unterschriebenes Mandat) zu einer Person.',
    aufgaben: [
      {
        titel: 'Eine Datei ablegen',
        schritte: [
          `Bei „Datei“ die Datei wählen (höchstens ${maxMB} MB: PDF, Bild, Text, Office).`,
          'Bei „Person suchen“ Nummer, Name oder Ort tippen und die Person wählen; sie steht dann bei „Gewählt:“.',
          '„Art“ und „Datum des Dokuments“ wählen.',
          '„Speichern“ wählen.',
        ],
      },
    ],
    gutZuWissen: [
      'Die Datei wird geprüft und verschlüsselt auf diesem Gerät gespeichert, nicht im Vereinsbestand. Im Bestand steht nur der Eintrag (Name, Art, Datum, Person).',
      'Neue Dokumentarten legen Sie auf der Seite „Dokumente“ unter „Dokumentarten“ an.',
    ],
    nochNicht: [
      'Dateien gehen nicht über den Vereinsserver an andere Geräte. Auf einem anderen Gerät steht beim Dokument „liegt nicht auf diesem Gerät“.',
    ],
    verwandt: ['dokumente', 'sicherung'],
    stichwoerter: ['datei', 'hochladen', 'pdf', 'scan', 'formular', 'upload'],
  },
  {
    id: 'dokumente',
    bereich: 'dokumente',
    titel: 'Dokumente finden und verwalten',
    orte: ['dokumente'],
    wozu: 'Die Seite „Dokumente“ listet die abgelegten Dokumente, öffnet, benennt um und entfernt sie und zeigt, wie viel Platz sie auf diesem Gerät brauchen.',
    aufgaben: [
      {
        titel: 'Ein Dokument finden und öffnen',
        schritte: [
          'Mit „Suche im Namen“, „Person“ und „Art“ eingrenzen; „auch entfernte“ zeigt entfernte mit.',
          '„Öffnen“ wählen. Liegt die Datei nicht hier, heißt der Knopf „Holen und öffnen“.',
        ],
      },
      {
        titel: 'Umbenennen oder entfernen',
        schritte: [
          '„Umbenennen“, bei „Neuer Name“ eintragen, „Namen speichern“.',
          '„Entfernen“ und die Rückfrage bestätigen. Das Dokument verschwindet aus der Liste; der Eintrag bleibt im Verlauf.',
        ],
      },
      {
        titel: 'Dokumentarten pflegen',
        schritte: [
          'Unter „Dokumentarten“ bei „Neue Dokumentart“ einen Namen eintragen, „Art hinzufügen“.',
          '„nicht mehr anbieten“ blendet eine Art bei neuen Dokumenten aus; vorhandene behalten sie.',
        ],
      },
      {
        titel: 'Platz schaffen',
        schritte: [
          '„Von diesem Gerät löschen“ löscht nur die Kopie hier; der Eintrag bleibt im Bestand. Die einzige Kopie wird nie gelöscht.',
          '„Auf diesem Gerät behalten“ schützt ein Dokument vor dem Aufräumen.',
          '„Cache leeren“ löscht alle vom Server geholten Kopien, „Inhalt entfernter Dokumente löschen“ die Dateien entfernter Dokumente.',
          'Bei „Grenze des Zwischenspeichers“ legen Sie fest, wie viel Platz geholte Dokumente höchstens belegen.',
        ],
      },
    ],
    gutZuWissen: [
      'Bei Dokumenten aus der Übernahme steht „Inhalt nicht vorhanden (nur Name aus SPG)“: Die Datei selbst wurde nicht übernommen.',
      'Wird die Gesamtgröße groß, warnt die Seite oben.',
    ],
    nochNicht: [
      'Dateien gehen noch nicht an den Vereinsserver. „Holen und öffnen“ endet deshalb auf einem anderen Gerät mit „Der Server kennt dieses Dokument nicht“.',
      'Ein Dokument einer anderen Person zuordnen geht noch nicht.',
    ],
    verwandt: ['ablegen', 'datenschutz'],
    stichwoerter: ['datei', 'öffnen', 'umbenennen', 'löschen', 'speicherplatz', 'cache'],
  },
  {
    id: 'rechnung',
    bereich: 'dokumente',
    titel: 'E-Rechnung schreiben',
    orte: ['rechnung'],
    wozu: 'Die Seite „Rechnung“ schreibt eine E-Rechnung (Profil EN 16931 von ZUGFeRD / Factur-X), zum Beispiel für eine Saalmiete oder eine Anzeige, als XML-Datei und als PDF mit angehängter XML.',
    aufgaben: [
      {
        titel: 'Eine Rechnung erstellen',
        schritte: [
          'Unter „Rechnung“ „Rechnungsnummer“, „Rechnungsdatum“ und „Fällig am“ eintragen.',
          'Bei „Leistung“ wählen: „an einem Tag“ oder „in einem Zeitraum“, und das Datum eintragen.',
          '„Verkäufer (der Verein)“ prüfen; die Felder kommen aus den Vereinsdaten. „USt-IdNr.“ oder „Steuernummer“ ist Pflicht.',
          'Den „Käufer“ eintragen oder mit „Person suchen“ und „Käufer aus einer Person wählen“ vorbelegen.',
          'Unter „Positionen“ je Position Bezeichnung, „Menge“, „Einheit“, „Einzelpreis netto (EUR)“ und „Umsatzsteuer“ eintragen; „+ Position hinzufügen“ für weitere.',
          'Unter „Zahlung“ die „Zahlungsart“ wählen und die Bankangaben prüfen.',
          'Unter „Summen“ prüfen und „XML laden“ oder „PDF laden“ wählen. Fehlt noch etwas, steht es unter „Noch nicht vollständig“.',
        ],
      },
    ],
    gutZuWissen: [
      'Technische Erzeugung, keine steuerliche Beratung: Ob Steuersatz, Befreiung und Pflichtangaben im Einzelfall stimmen, entscheiden Sie oder Ihre Steuerberatung.',
      'Bei „steuerfrei / befreit (E)“ ist der „Befreiungsgrund“ Pflicht, zum Beispiel der Hinweis auf die Kleinunternehmerregelung.',
      'Die Rechnung wird nicht im Bestand gespeichert. Laden Sie XML und PDF, bevor Sie die Seite verlassen.',
      'Als „Mandatsreferenz“ wird nur ein nutzbares Mandat vorbelegt: nicht beendet, nicht mit Rücklastschrift markiert und nicht verfallen, bei mehreren das jüngste.',
      'Zeichen, die die Standardschrift des PDF nicht kennt, erscheinen im PDF als „?“; die XML enthält sie richtig.',
    ],
    nochNicht: [
      'Das PDF ist kein PDF/A-3.',
      'Preise und Mengen bitte ohne Tausenderpunkt eingeben (1000,50 statt 1.000,50): Steht ein Komma im Betrag, lässt die Seite jeden Punkt weg.',
    ],
    verwandt: ['vereinsdaten', 'grenzen'],
    stichwoerter: ['rechnung', 'zugferd', 'factur-x', 'xrechnung', 'umsatzsteuer', 'pdf'],
  },
];

export const AUSWERTUNG: readonly Hilfethema[] = [
  {
    id: 'geburtstage',
    bereich: 'auswertung',
    titel: 'Geburtstagsliste',
    orte: ['geburtstage'],
    wozu: 'Die Seite „Geburtstage“ listet die Geburtstage eines Zeitraums und sagt nach Regeln je Altersgruppe, was zu tun ist (zum Beispiel Karte oder Besuch).',
    aufgaben: [
      {
        titel: 'Die Liste holen',
        schritte: [
          'Den Zeitraum mit „von“ und „bis“ wählen.',
          '„auch Geburtstage ohne Aktion“ ankreuzen, wenn Sie alle sehen wollen.',
          '„Als Text kopieren“ oder „CSV laden“.',
        ],
      },
      {
        titel: 'Die Regeln ändern',
        schritte: [
          'Unter „Regeln je Altersgruppe“ „Bearbeiten“ wählen.',
          'Je Regel „Ab“, „Bis“, „Bezeichnung“, „Aktion“ und entweder „Alter“ (nur diese Alter, mit Komma getrennt) oder „Takt“ (jedes n-te Jahr) eintragen.',
          '„Regel hinzufügen“ für weitere, „Entfernen“ zum Löschen, „Standardregeln einsetzen“ für den Anfang.',
          '„Speichern“ wählen. Die Regeln gelten ab heute.',
        ],
      },
    ],
    gutZuWissen: [
      'Die erste passende Regel von oben gilt; passt keine, gibt es keine Aktion.',
      'Fürs Vereinsheft schlägt die Liste nur Personen mit gültiger Einwilligung „Veröffentlichung des Geburtstags“ vor (Seite „Datenschutz“). Sie muss am Geburtstag gelten und darf seither nicht widerrufen sein. Die anderen stehen mit „Einwilligung fehlt“ in der Liste, aber nicht im Text und in der CSV; nur mit „auch Geburtstage ohne Aktion“ kommen sie dort mit „keine“ vor.',
      'Aktive Mitglieder ohne Geburtsdatum fehlen in der Liste; die Seite nennt ihre Zahl.',
      'Wie viele Tage die Liste beim Öffnen zeigt, stellen Sie unter „Einstellungen“ ein.',
    ],
    verwandt: ['auswertungen', 'einstellungen', 'datenschutz'],
    stichwoerter: ['vereinsheft', 'einwilligung', 'geburtstag', 'jubiläum', 'gratulation', 'alter'],
  },
  {
    id: 'auswertungen',
    bereich: 'auswertung',
    titel: 'Auswertungen ausführen',
    orte: ['auswertungen'],
    wozu: 'Die Seite „Auswertungen“ führt fertige Listen aus (zum Beispiel „Mitgliederliste“, „Austritte im Jahr“, „Beitragsliste“, „Mitglieder ohne E-Mail“) und die im „Konfigurator“ gespeicherten.',
    aufgaben: [
      {
        titel: 'Eine Auswertung ausführen',
        schritte: [
          'Den „Stichtag“ wählen.',
          'Unter „Vordefinierte Auswertungen“ oder „Gespeicherte Auswertungen“ „Ausführen“ wählen.',
          'Das Ergebnis „Als Text kopieren“ oder mit „CSV laden“ speichern.',
        ],
      },
      {
        titel: 'Eine gespeicherte Auswertung entfernen',
        schritte: ['„Entfernen“, dann „Wirklich entfernen“. Der Verlauf bleibt erhalten.'],
      },
    ],
    gutZuWissen: [
      'Die Vorschau zeigt nur die ersten Zeilen; Text und CSV enthalten alle.',
      'Bei der Quelle „Mitglieder“ steht der Saldo einer Familie nur in der Zeile des Hauptmitglieds. Nach dem Austritt ist das, wer am Austrittstag Hauptmitglied war. Stehen an einem Stichtag vor einer Zusammenführung noch beide Einträge in der Liste, steht er in der Zeile des behaltenen.',
      'Listen mit IBAN oder Anschrift sind Mitgliederdaten: nur verschlüsselt weitergeben.',
      'Die Spalte „IBAN“ gibt es nur mit dem Leserecht auf „Mitglieder“. Es zählt das heutige Recht, auch bei einem früheren Stichtag.',
    ],
    verwandt: ['konfigurator', 'geburtstage'],
    stichwoerter: ['liste', 'bericht', 'export', 'csv', 'statistik'],
  },
  {
    id: 'konfigurator',
    bereich: 'auswertung',
    titel: 'Eigene Auswertung zusammenstellen',
    orte: ['konfigurator'],
    wozu: 'Der „Konfigurator“ stellt eine eigene Liste zusammen: welche Daten, welche Spalten, welche Bedingungen, wie sortiert und gruppiert.',
    aufgaben: [
      {
        titel: 'Eine Auswertung bauen',
        schritte: [
          'Bei „Ausgangspunkt“ „Neue Auswertung“, eine gespeicherte („Gespeichert (ändern)“) oder eine „Vorlage (als Kopie)“ wählen.',
          '„Name“ und „Quelle“ wählen.',
          'Unter „Spalten“ mit „Spalte hinzufügen“ Spalten wählen, Überschrift ändern, mit „Nach oben“ und „Nach unten“ ordnen.',
          'Unter „Filter“ mit „Bedingung hinzufügen“ eingrenzen; wählen, ob alle Bedingungen oder mindestens eine zutreffen muss.',
          'Unter „Sortierung“ und „Gruppierung und Summen“ festlegen.',
          'Die „Vorschau“ prüfen, dann „Speichern“. Sie finden die Auswertung danach unter „Auswertungen“.',
        ],
      },
    ],
    gutZuWissen: [
      'Wechselt die Quelle, beginnen Spalten, Filter, Sortierung und Gruppierung neu.',
      'Beträge in Bedingungen in Euro (zum Beispiel 12,50), Tage als Datum. Ohne Bedingung kommen alle Zeilen.',
      'Summen gibt es für Zahlen- und Betragsspalten, sobald eine als Spalte gewählt ist.',
    ],
    verwandt: ['auswertungen'],
    stichwoerter: ['filter', 'spalten', 'gruppieren', 'summe', 'sortieren', 'eigene liste'],
  },
];

export const UEBERNAHME: readonly Hilfethema[] = [
  {
    id: 'import',
    bereich: 'uebernahme',
    titel: 'Bestand eines bisherigen Programms übernehmen',
    orte: ['import'],
    wozu: 'Die Seite „Import“ liest die Sicherung eines bisherigen Mitgliederprogramms und überträgt sie in die App. Dafür braucht die Fassung der App ein eingebautes Importmodul.',
    aufgaben: [
      {
        titel: 'Übernehmen',
        schritte: [
          'Die Seite „Import“ öffnen. Ist kein Modul eingebaut, sagt die Seite das; dann ist hier nichts zu tun.',
          'Mit Modul: die Sicherungsdatei wählen. Die App zeigt zuerst eine Probe; erst Ihre Bestätigung ersetzt den Bestand auf diesem Gerät.',
          'Danach die Zahlen auf der Seite „Vergleich“ mit dem bisherigen Programm vergleichen und das „Prüfprotokoll“ lesen.',
        ],
      },
    ],
    gutZuWissen: [
      'Die Datei wird im Browser gelesen und verlässt das Gerät nicht.',
      'Arbeitet der Verein schon mit dem Vereinsserver, übernehmen Sie nur einmal, auf dem Gerät, das den Verein gründet.',
    ],
    verwandt: ['vergleich', 'pruefprotokoll', 'verein-gruenden'],
    stichwoerter: ['spg', 'übernahme', 'altdaten', 'migration', 'einlesen', 'bak', 'zip'],
  },
  {
    id: 'pruefprotokoll',
    bereich: 'uebernahme',
    titel: 'Prüfprotokoll',
    orte: ['pruefprotokoll'],
    wozu: 'Das „Prüfprotokoll“ sagt, was bei der Übernahme gelesen, vereinheitlicht oder abgewiesen wurde, und prüft die Felder im Bestand (IBAN, BIC, PLZ, E-Mail, Telefon, Datumsangaben, Pflichtfelder).',
    aufgaben: [
      {
        titel: 'Auffälligkeiten finden',
        schritte: [
          'Oben nach Art filtern („Abgewiesen“, „Hinweis“, „Familie“, „Vereinheitlicht“, „Gelesen“).',
          'Bei „Suchen (Text oder Mitgliedsnummer)“ eingrenzen.',
          'Das Mitglied über die Seite „Mitglieder“ öffnen und den Wert berichtigen.',
        ],
      },
    ],
    gutZuWissen: [
      'Das Protokoll enthält nur Zählungen und Hinweise, keine Inhalte.',
      'Die Feldprüfungen sind Hinweise, keine Sperren.',
    ],
    verwandt: ['import', 'vergleich', 'werte-verlauf'],
    stichwoerter: ['fehler', 'prüfung', 'iban', 'plz', 'protokoll'],
  },
  {
    id: 'vergleich',
    bereich: 'uebernahme',
    titel: 'Vergleich mit dem bisherigen Programm',
    orte: ['vergleich'],
    wozu: 'Die Seite „Vergleich“ zeigt Zahlen des übernommenen Bestands (zum Beispiel wie viele Mitglieder, Familien, Mandate), um sie mit dem bisherigen Programm gegenzuprüfen.',
    aufgaben: [
      {
        titel: 'Gegenprüfen',
        schritte: [
          'Die Zahlen mit den Zahlen im bisherigen Programm vergleichen.',
          '„Als Text kopieren“, um sie zum Beispiel in eine E-Mail an den Vorstand einzufügen.',
        ],
      },
    ],
    gutZuWissen: ['Stehen keine Zahlen da, wurde auf diesem Gerät noch nichts übernommen.'],
    verwandt: ['import', 'pruefprotokoll'],
    stichwoerter: ['zahlen', 'anzahl', 'gegenprüfen', 'kontrolle'],
  },
];
