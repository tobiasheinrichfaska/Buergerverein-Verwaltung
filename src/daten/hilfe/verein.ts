// Help topics of the areas „Verein“ and „Ich“: users, rights, club data, settings, data protection,
// redaction, backup, full state, own data, this help.
import type { Hilfethema } from '../../logic/hilfe/hilfe';
import { PASSPHRASE_MIN } from '../../logic/benutzer/regeln';
import { EINSTELLUNGSARTEN, STANDARD } from '../../logic/modell/einstellungen';
import { VORLAGEN } from '../../logic/rechte/vorlagen';
import { SICHERUNG_DATEIEN_MAX_BYTES } from '../../logic/speicher/sicherung';

const wirksam = Object.values(EINSTELLUNGSARTEN)
  .filter((e) => e.wirkt)
  .map((e) => `„${e.bezeichnung}“`)
  .join(', ');
const vorlagen = VORLAGEN.map((v) => `„${v.name}“`).join(', ');
const sicherungMB = SICHERUNG_DATEIEN_MAX_BYTES / 1024 / 1024;

export const VEREIN: readonly Hilfethema[] = [
  {
    id: 'benutzer',
    bereich: 'verein',
    titel: 'Benutzer anlegen, Passphrase ändern, abmelden',
    orte: ['benutzer'],
    wozu: 'Die Seite „Benutzer“ legt weitere Benutzer an, ändert Ihre eigene Passphrase und meldet Sie ab. Darunter stehen die „Rechte“. Die Seite steht jedem offen.',
    aufgaben: [
      {
        titel: 'Einen Benutzer anlegen',
        schritte: [
          'Unter „Benutzer anlegen“ (mit Vereinsserver: „Benutzer im Verein anlegen“) „Kennung“ und „Anzeigename“ eintragen.',
          `Eine Start-Passphrase (mindestens ${PASSPHRASE_MIN} Zeichen) ausdenken und eintragen.`,
          'Zur Bestätigung Ihre eigene Passphrase eingeben.',
          'Mit Vereinsserver: ankreuzen, ob er „Darf am Vereinsserver schreiben (sonst nur lesen)“.',
          '„Anlegen“ wählen. Die Start-Passphrase geben Sie der Person persönlich; sie ändert sie beim ersten Anmelden.',
          'Danach unter „Rechte“ festlegen, was die Person darf.',
        ],
      },
      {
        titel: 'Die eigene Passphrase ändern',
        schritte: [
          'Unter „Eigene Passphrase ändern“ „Alte Passphrase“, „Neue Passphrase“ und „Neue Passphrase wiederholen“ eintragen.',
          '„Ändern“ wählen. Die neue gilt ab der nächsten Anmeldung.',
        ],
      },
      {
        titel: 'Abmelden',
        schritte: ['„Abmelden“ wählen und die Rückfrage bestätigen.'],
      },
    ],
    gutZuWissen: [
      'Mit Vereinsserver darf die Start-Passphrase leer bleiben: Dann legt die Person ihre Passphrase auf dem eigenen Gerät fest, hat aber keine Anmeldung am Server. Ihr Gerät koppeln Sie danach auf der Seite „Geräte“.',
      'War der Server beim Anlegen oder beim Ändern der Passphrase nicht erreichbar, holen Sie es mit „Am Vereinsserver nachholen“ beziehungsweise „Neue Passphrase am Vereinsserver nachholen“ nach.',
      'In der Liste „Benutzer des Vereins“ sperrt „Sperren“ einen Benutzer auf allen Geräten des Vereins; „Entsperren“ hebt das auf.',
      'Benutzer anlegen und sperren darf nur, wer „Benutzer und Rechte verwalten“ darf.',
      'Sperren wird auch dann abgelehnt, wenn erst ab einem vorgemerkten späteren Tag niemand mehr die Rechte verwalten dürfte; die Meldung nennt den Tag.',
    ],
    verwandt: ['rechte', 'anmeldung', 'geraet-koppeln'],
    stichwoerter: ['benutzer', 'passphrase', 'passwort', 'abmelden', 'sperren', 'neuer benutzer'],
  },
  {
    id: 'rechte',
    bereich: 'verein',
    titel: 'Rechte vergeben',
    wozu: 'Im Abschnitt „Rechte“ auf der Seite „Benutzer“ legen Sie je Benutzer und Seite fest, ob er lesen und ob er schreiben darf. Wer schreiben darf, darf auch lesen.',
    aufgaben: [
      {
        titel: 'Rechte eines Benutzers festlegen',
        schritte: [
          'Bei „Benutzer“ den Benutzer wählen.',
          `Eine „Vorlage“ wählen (${vorlagen}) und „Vorlage anwenden“; danach einzelne Häkchen bei „Lesen“ und „Schreiben“ anpassen.`,
          '„Benutzer und Rechte verwalten“ nur ankreuzen, wenn die Person selbst Benutzer und Rechte pflegen soll.',
          'Bei „Gültig ab“ den Tag wählen und „Speichern“.',
        ],
      },
    ],
    gutZuWissen: [
      'Solange niemand Rechte vergeben hat, darf jeder angemeldete Benutzer alles. Wer zum ersten Mal speichert, bekommt selbst alle Rechte; alle anderen nur, was er ihnen gibt.',
      'Seiten ohne Leserecht verschwinden aus den Rädern; ohne Schreibrecht ist auf der Seite nichts änderbar.',
      'Wer Rechte wegnimmt, nimmt sie auch allen Änderungen weg, die ab einem späteren Tag gelten, auch den vorgemerkten; was diese eingeschränkt haben, bleibt eingeschränkt. Eine vorgemerkte Änderung, die nur etwas hinzugefügt hätte, entfällt dabei, und später zurückgegebene Rechte bleiben dann bestehen. Eine vorgemerkte Einschränkung bleibt: Wer danach Rechte zurückgibt, sollte sie auch für diesen Tag prüfen. Gespeichert wird nur, wenn an jedem späteren Tag noch jemand Benutzer und Rechte verwalten darf.',
      'Die Rechte für „Familien“, „Datenschutz“ und „Ohne Zahlart“ gelten für einen Reiter oder Abschnitt einer anderen Seite. Damit man ihn erreicht, braucht es auch das Leserecht für diese Seite („Mitglieder“, „Einstellungen“, „Einzug“).',
      'Das Leserecht ist eine Regel der App und keine Verschlüsselung: Wer die Daten dieses Geräts in der Hand hat, kann alles lesen.',
    ],
    nochNicht: [
      'Vergeben Sie die ersten Rechte mit „Gültig ab“ heute, nicht in der Zukunft: Rechte, die erst später gelten, sperren bis dahin alle aus.',
      'Manche Seiten zeigen Mitglieds- oder Bankdaten auch ohne das Recht „Mitglieder“, zum Beispiel „Auswertungen“, „Mandate“, „Einzug“ oder „Rückstände“. Vergeben Sie diese Seiten nur, wem Sie diese Daten zeigen wollen.',
    ],
    verwandt: ['benutzer', 'rechte-lesemodus'],
    stichwoerter: [
      'rechte',
      'berechtigung',
      'lesen',
      'schreiben',
      'vorlage',
      'vorstand',
      'kassenwart',
    ],
  },
  {
    id: 'vereinsdaten',
    bereich: 'verein',
    titel: 'Vereinsdaten pflegen',
    orte: ['vereinsdaten'],
    wozu: 'Die Seite „Vereinsdaten“ hält Name, Anschrift, Bankverbindung, Gläubiger-ID und Steuerangaben des Vereins. Sie stehen in der Rechnung (Verkäufer) und in der Lastschriftdatei.',
    aufgaben: [
      {
        titel: 'Einen Wert eintragen oder ändern',
        schritte: [
          'Beim Feld „Ändern / Verlauf“ wählen.',
          'Unter „Neuer Wert“ eintragen, „gilt ab“ wählen, „Speichern“.',
        ],
      },
    ],
    gutZuWissen: [
      'Jedes Feld hat einen Verlauf mit Gültigkeit, wie bei einem Mitglied.',
      'Die ersten neun Felder kommen aus der Übernahme, USt-IdNr., Steuernummer und Registernummer tragen Sie von Hand ein.',
      'Ein Wert ohne Hinweis ist nur in der Form plausibel; ob eine Nummer wirklich besteht, prüft die App nicht.',
    ],
    verwandt: ['werte-verlauf', 'einzug', 'rechnung'],
    stichwoerter: ['verein', 'gläubiger-id', 'iban', 'steuernummer', 'anschrift', 'bank'],
  },
  {
    id: 'einstellungen',
    bereich: 'verein',
    titel: 'Einstellungen',
    orte: ['einstellungen'],
    wozu: 'Die Seite „Einstellungen“ (Reiter „Einstellungen“) stellt ein, was die App an einigen Stellen tut. Daneben liegt der Reiter „Datenschutz“.',
    aufgaben: [
      {
        titel: 'Eine Einstellung ändern',
        schritte: [
          'Bei der Einstellung unter „Neuer Wert“ eintragen.',
          '„Speichern“ wählen. Die Änderung gilt ab heute.',
        ],
      },
    ],
    gutZuWissen: [
      `Wirksam sind: ${wirksam}. Die übrigen sind als „Platzhalter, ohne Wirkung“ markiert; sie zeigen, was vorgesehen ist.`,
      `Die Aufbewahrung nach dem Austritt ist zu Beginn ${STANDARD.aufbewahrungJahre} Jahre, die Vorabankündigung ${STANDARD.vorabankuendigungTage} Tage.`,
      'Die Einstellungen liegen im Bestand und werden mit der Sicherung gesichert.',
      'Unter „Feste Werte (nur Anzeige)“ stehen die Mindestlänge der Passphrase und die automatische Abmeldung; sie lassen sich bewusst nicht senken.',
    ],
    verwandt: ['datenschutz', 'vorabankuendigung', 'geburtstage'],
    stichwoerter: ['einstellung', 'frist', 'aufbewahrung', 'konfiguration', 'optionen'],
  },
  {
    id: 'datenschutz',
    bereich: 'verein',
    titel: 'Datenschutz: Einwilligung, Auskunft, Löschen',
    orte: ['datenschutz'],
    wozu: 'Der Reiter „Datenschutz“ auf der Seite „Einstellungen“ hilft bei den Pflichten nach der DSGVO: Einwilligungen festhalten, Auskunft geben, Daten nach der Frist löschen. Technische Hilfe, keine Rechtsberatung.',
    aufgaben: [
      {
        titel: 'Eine Einwilligung erfassen oder widerrufen',
        schritte: [
          'Bei „Person suchen“ die Person wählen.',
          'Unter „Einwilligungen“ „Zweck“, „erteilt am“ und „Nachweis“ eintragen, „Einwilligung erfassen“.',
          'Ein Widerruf: bei der Einwilligung „Widerrufen (ab heute)“.',
        ],
      },
      {
        titel: 'Auskunft geben (Art. 15 DSGVO)',
        schritte: [
          'Die Person wählen, unter „Auskunft (Art. 15 DSGVO)“ „Auskunft anzeigen“.',
          '„Als Text laden“ oder „Als JSON laden“ und der Person zukommen lassen.',
          'Ob die IBAN maskiert wird, wählen Sie mit „IBAN maskieren“; ohne Häkchen steht sie vollständig darin (die Auskunft geht an die Person selbst).',
        ],
      },
      {
        titel: 'Nach Ablauf der Frist anonymisieren',
        schritte: [
          'Unter „Löschkandidaten“ stehen alle, deren Austritt länger zurückliegt als die Frist. Wer noch für eine laufende Mitgliedschaft bezahlt, fehlt dort: erst muss dort ein neuer Zahler eingetragen sein.',
          '„Anonymisieren …“ wählen und mit „Ja, anonymisieren“ bestätigen. Name, Anschrift, Kontakte und Bankdaten werden geleert.',
        ],
      },
    ],
    gutZuWissen: [
      'Beim Anonymisieren behält das Änderungsprotokoll die alten Werte. Die Werte auch aus dem Protokoll zu entfernen ist das „Schwärzen (Art. 17)“, das es nur mit Vereinsserver gibt.',
      'Unter „Personen ohne Mitgliedschaft“ stehen Personen, für die keine Frist läuft. Prüfen Sie von Hand, ob ihre Daten noch gebraucht werden.',
    ],
    nochNicht: [
      'Für frühere Zahler und für Kinder enthält die Auskunft noch nicht genau die Daten ihres eigenen Zeitraums. Lesen Sie die Auskunft vor dem Versand durch.',
      'Eine im bisherigen Programm gelöschte Mitgliedschaft ohne Austrittstag wird nie Löschkandidat; prüfen Sie solche Personen von Hand.',
    ],
    verwandt: ['schwaerzen', 'einstellungen', 'austritt', 'daten-ort'],
    stichwoerter: ['dsgvo', 'einwilligung', 'auskunft', 'löschen', 'anonymisieren', 'art. 15'],
  },
  {
    id: 'schwaerzen',
    bereich: 'verein',
    titel: 'Schwärzen nach Art. 17 DSGVO',
    wozu: 'Schwärzen entfernt die Daten einer Person auch aus dem Protokoll, den früheren Änderungen und den Sicherungen auf dem Server. Es steht im Reiter „Datenschutz“, wenn eine Person gewählt ist, und nur auf einem Gerät, das zum Verein gehört.',
    aufgaben: [
      {
        titel: 'Eine Person schwärzen',
        schritte: [
          'Im Reiter „Datenschutz“ die Person wählen, zum Abschnitt „Schwärzen (Art. 17)“ gehen.',
          'Die Vorschau lesen: was entfernt wird und was bleibt (Mitgliedschaft, Beitragskonto, Mandate, Ehrungen bleiben zur Aufbewahrung).',
          'Den „Grund der Schwärzung“ eintragen, „Schwärzen …“ wählen.',
          '„Verstanden: Das lässt sich nicht rückgängig machen.“ ankreuzen und dann „Ja, endgültig schwärzen“ wählen. Warnung und Knopf nennen die Person; bei einem Wechsel der Person wird die Rückfrage verworfen.',
          'Nach dem Abgleich: „Löschauftrag senden“.',
          'Ein zweites Gerät eines anderen Benutzers mit dem Recht „Datenschutz“ bestätigt mit „Prüfen und bestätigen“; erst dann löscht der Server.',
        ],
      },
    ],
    gutZuWissen: [
      'Unumkehrbar. Die Werte verschwinden auf allen Geräten.',
      'Alte Austausch- und Sicherungsdateien außerhalb der App (zum Beispiel auf einem USB-Stick) bleiben unberührt; löschen Sie sie selbst.',
      '„Nachzügler prüfen“ sucht, ob nach dem Auftrag noch Pakete mit dem alten Inhalt auf dem Server liegen.',
    ],
    verwandt: ['datenschutz'],
    stichwoerter: ['schwärzen', 'löschen', 'art. 17', 'vergessen', 'löschauftrag'],
  },
];

export const ICH: readonly Hilfethema[] = [
  {
    id: 'sicherung',
    bereich: 'ich',
    titel: 'Sicherung speichern und einspielen',
    orte: ['sicherung'],
    wozu: 'Die Seite „Sicherung“ speichert den ganzen Bestand als eine verschlüsselte Datei und spielt eine solche Datei wieder ein. Ohne Vereinsserver liegt der Bestand nur auf diesem Gerät: Sichern Sie regelmäßig.',
    aufgaben: [
      {
        titel: 'Eine Sicherung speichern',
        schritte: [
          `„Passphrase“ (mindestens ${PASSPHRASE_MIN} Zeichen) und „Passphrase wiederholen“ eintragen.`,
          '„Dokumentdateien mitsichern“ angekreuzt lassen, wenn die abgelegten Dateien mit sollen.',
          '„Sicherung speichern (Datei)“ wählen. Die Datei landet im Download-Ordner Ihres Browsers.',
          'Die Datei an einen sicheren Ort kopieren, die Passphrase getrennt davon aufbewahren.',
        ],
      },
      {
        titel: 'Eine Sicherung einspielen',
        schritte: [
          'Unter „Sicherung einspielen“ „Sicherungsdatei wählen …“.',
          'Die „Passphrase der Sicherung“ eintragen, „Datei öffnen und prüfen“.',
          'Die Eckdaten unter „Inhalt der Sicherung“ prüfen (Stand, Personen, Dokumente).',
          '„Ja, Bestand ersetzen“ wählen. Der ganze Bestand auf diesem Gerät wird ersetzt.',
          'Die Sicherung bringt ihre eigenen Rechte mit. Hätte die angemeldete Kennung darin keine, wird nicht eingespielt; dürfte sie weniger als heute auf diesem Gerät, steht vorher eine Warnung. Beide nennen die Kennungen, die die Rechte verwalten: Richten Sie das Gerät mit einer davon ein.',
        ],
      },
    ],
    gutZuWissen: [
      'Ohne die Passphrase lässt sich die Datei nicht öffnen und nicht wiederherstellen.',
      `Mit Dokumentdateien geht eine Sicherung bis ${sicherungMB} MB Dateien; darüber bleibt nur „Ohne Dateien sichern“. Ohne Dateien hat ein Gerät nach dem Einspielen die Einträge der Dokumente, aber nicht die Dateien.`,
      'Gehört das Gerät zum Verein, kann das Einspielen abgelehnt werden; die Seite nennt dann den Grund. Neue Geräte des Vereins starten vom „Vollstand“ auf dem Server.',
    ],
    nochNicht: [
      'Für das Speichern einer Sicherung gibt es kein eigenes Recht: Wer die Seite lesen darf, kann sichern.',
    ],
    verwandt: ['vollstand', 'daten-ort', 'speicher-voll'],
    stichwoerter: ['backup', 'datei', 'passphrase', 'wiederherstellen', 'einspielen', 'restore'],
  },
  {
    id: 'vollstand',
    bereich: 'ich',
    titel: 'Vollstand am Server sichern',
    wozu: 'Mit Vereinsserver legt „Vollstand sichern“ (auf der Seite „Sicherung“) den ganzen Stand verschlüsselt auf dem Server ab. Ein neues Gerät startet davon und holt nur noch, was seither dazukam.',
    aufgaben: [
      {
        titel: 'Vollstand ablegen',
        schritte: ['Unter „Vollstand sichern (Server)“ „Vollstand sichern“ wählen.'],
      },
    ],
    gutZuWissen: [
      'Der Server kann den Vollstand nicht lesen.',
      'Er ersetzt die eigene Sicherungsdatei nicht: Sichern Sie trotzdem regelmäßig in eine Datei.',
    ],
    verwandt: ['sicherung', 'geraet-koppeln'],
    stichwoerter: ['vollstand', 'server', 'neues gerät', 'schnappschuss'],
  },
  {
    id: 'meine-daten',
    bereich: 'ich',
    titel: 'Meine Daten und dieses Gerät',
    orte: ['meine-daten'],
    wozu: 'Die Seite „Meine Daten“ zeigt, wer angemeldet ist, wie dieses Gerät heißt, wann es zuletzt Kontakt zum Server hatte und wo Ihre Daten liegen.',
    aufgaben: [
      {
        titel: 'Den Gerätenamen ändern',
        schritte: ['Bei „Gerätename“ einen Namen eintragen, „Namen speichern“.'],
      },
    ],
    gutZuWissen: [
      'Ein guter Gerätename (zum Beispiel Laptop Kasse) hilft in Austauschdateien und in der Geräteliste.',
      'Die Passphrase ändern Sie auf der Seite „Benutzer“.',
    ],
    verwandt: ['benutzer', 'daten-ort'],
    stichwoerter: ['gerät', 'name', 'kennung', 'kontakt'],
  },
  {
    id: 'hilfe',
    bereich: 'ich',
    titel: 'Diese Hilfe',
    orte: ['hilfe'],
    wozu: 'Die Seite „Hilfe“ enthält das Inhaltsverzeichnis aller Themen, die Suche und die Lizenzen der verwendeten Bibliotheken.',
    aufgaben: [
      {
        titel: 'Etwas finden',
        schritte: [
          'In „Hilfe durchsuchen“ ein Wort tippen, zum Beispiel Passphrase, Familie oder Lastschrift. Groß- und Kleinschreibung und Umlaute spielen keine Rolle.',
          'Oder im Inhaltsverzeichnis einen Bereich und ein Thema wählen.',
          'Unter „Siehe auch“ stehen verwandte Themen.',
        ],
      },
    ],
    gutZuWissen: [
      'Auf jeder Seite öffnet „Hilfe zu dieser Seite“ das passende Thema, ohne die Seite zu verlassen.',
      'Die Lizenzen stehen ganz unten unter „Lizenzen der verwendeten Bibliotheken“; darüber steht der Link zum Quelltext des Programms (AGPL).',
    ],
    verwandt: ['bedienung'],
    stichwoerter: ['hilfe', 'suche', 'lizenz', 'handbuch', 'anleitung'],
  },
];
