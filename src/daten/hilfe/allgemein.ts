// Help topics: first steps (login, wheels, keyboard, rights) and the general topics at the end.
import type { Hilfethema } from '../../logic/hilfe/hilfe';
import {
  FEHLVERSUCHE_FREI,
  LEERLAUF_MS,
  PASSPHRASE_MIN,
  SPERRE_MAX_MS,
  SPERRE_START_MS,
} from '../../logic/benutzer/regeln';
import { SPERRE_AB_TAGEN, WARNUNG_AB_TAGEN } from '../../logic/geraete/frist';

const minuten = LEERLAUF_MS / 60_000;

export const ERSTE_SCHRITTE: readonly Hilfethema[] = [
  {
    id: 'anmeldung',
    bereich: 'start',
    titel: 'Anmelden und abmelden',
    orte: ['anmeldung'],
    wozu: 'Jede Person meldet sich persönlich mit Kennung und Passphrase an; einen gemeinsamen Zugang gibt es nicht. Was Sie danach sehen und ändern dürfen, hängt von Ihren Rechten ab.',
    aufgaben: [
      {
        titel: 'Das erste Mal auf einem neuen Gerät',
        schritte: [
          'Die App zeigt „Einrichtung: ersten Benutzer anlegen“.',
          'Eine „Kennung“ (Ihr Anmeldename) und einen „Anzeigename“ eintragen.',
          `Eine „Passphrase“ mit mindestens ${PASSPHRASE_MIN} Zeichen ausdenken, bei „Passphrase wiederholen“ noch einmal eingeben.`,
          '„Anlegen und anmelden“ wählen.',
        ],
      },
      {
        titel: 'Anmelden',
        schritte: ['„Kennung“ und „Passphrase“ eingeben.', '„Anmelden“ wählen.'],
      },
      {
        titel: 'Mit einer Start-Passphrase anmelden',
        schritte: [
          'Hat Ihnen jemand im Verein einen Benutzer angelegt, bekommen Sie eine Start-Passphrase. Melden Sie sich damit an.',
          'Die App zeigt „Neue Passphrase festlegen“ und sonst nichts.',
          'Die „Start-Passphrase“ und zweimal Ihre neue Passphrase eingeben, dann „Passphrase ändern“.',
        ],
      },
      {
        titel: 'Abmelden',
        schritte: [
          'Im Rad „Verein“ die Seite „Benutzer“ öffnen.',
          '„Abmelden“ wählen und die Rückfrage bestätigen.',
        ],
      },
    ],
    gutZuWissen: [
      `Nach ${minuten} Minuten ohne Eingabe meldet die App von selbst ab; eine Minute vorher erscheint eine Warnung. Was Sie bis dahin nicht gespeichert haben, ist dann weg.`,
      `Nach ${FEHLVERSUCHE_FREI} falschen Eingaben in Folge müssen Sie warten: zuerst ${SPERRE_START_MS / 1000} Sekunden, nach jedem weiteren Fehler doppelt so lange, höchstens ${SPERRE_MAX_MS / 3_600_000} Stunde.`,
      'Eine vergessene Passphrase lässt sich nicht zurücksetzen. Halten Sie sie fest. Wer Benutzer verwalten darf, kann Ihnen einen neuen Benutzer anlegen.',
      'Die Hilfe können Sie auch vor der Anmeldung öffnen.',
    ],
    verwandt: ['benutzer', 'rechte-lesemodus', 'sperre'],
    stichwoerter: ['passwort', 'login', 'kennung', 'abmelden', 'leerlauf', 'start-passphrase'],
  },
  {
    id: 'bedienung',
    bereich: 'start',
    titel: 'Die Räder und die Seiten',
    wozu: 'Die App ordnet ihre Seiten in zwei Rädern. Das untere Rad zeigt die Bereiche (zum Beispiel „Mitglieder“, „Beiträge“, „SEPA“), das obere die Seiten des gewählten Bereichs.',
    aufgaben: [
      {
        titel: 'Eine Seite öffnen',
        schritte: [
          'Das untere Rad drehen oder auf einen Bereich tippen.',
          'Im oberen Rad auf die Seite tippen.',
          'Zurück zu den Rädern kommen Sie über das kleine Rad unten auf der Seite oder über den Weg oben.',
        ],
      },
      {
        titel: 'Hilfe holen',
        schritte: [
          'Auf jeder Seite steht oben rechts „Hilfe zu dieser Seite“: Das öffnet das passende Thema neben der Seite. Ihre Eingaben auf der Seite bleiben dabei stehen.',
          'In der Mitte des unteren Rades steht „Hilfe“: Das öffnet das Inhaltsverzeichnis.',
          'Die ganze Hilfe mit Suche und den Lizenzen steht auch als Seite „Hilfe“ im Bereich „Ich“.',
          'Die Hilfe schließen Sie mit „Schließen“ oder der Escape-Taste.',
        ],
      },
    ],
    gutZuWissen: [
      'Sie sehen nur die Seiten, für die Sie ein Leserecht haben. Die Seiten „Benutzer“, „Meine Daten“ und „Hilfe“ sieht jeder.',
      'Wischen nach links oder rechts auf einer Seite führt zur Nachbarseite im selben Bereich.',
      'Eine Seite mit „(geplant)“ gibt es noch nicht.',
    ],
    nochNicht: [
      'Eingaben, die Sie noch nicht gespeichert haben, gehen beim Wechsel auf eine andere Seite verloren; nur die Seite „Rückstände“ behält einen begonnenen Kontoauszug, solange ein Mitglied offen ist. Speichern Sie, bevor Sie die Seite wechseln.',
    ],
    verwandt: ['tastatur', 'hilfe', 'rechte-lesemodus'],
    stichwoerter: ['navigation', 'rad', 'räder', 'menü', 'wischen', 'hilfe'],
  },
  {
    id: 'tastatur',
    bereich: 'start',
    titel: 'Mit der Tastatur bedienen',
    wozu: 'Alles lässt sich ohne Maus bedienen.',
    aufgaben: [
      {
        titel: 'Tasten',
        schritte: [
          'Mit der Tabulatortaste springen Sie von Bedienelement zu Bedienelement, mit Umschalt und Tabulator zurück.',
          'Die Stücke der Räder, die Mittelknöpfe und die Zeilen der Mitgliederliste lösen Sie mit der Eingabetaste oder der Leertaste aus.',
          'Die Hilfe schließt die Escape-Taste; danach steht der Fokus wieder dort, wo Sie die Hilfe geöffnet haben.',
          'Rückfragen (zum Beispiel vor dem Buchen) schließt die Escape-Taste ebenfalls, ohne etwas zu tun.',
        ],
      },
    ],
    gutZuWissen: [
      'Nach dem Speichern eines Feldes springt der Fokus zurück auf den Knopf „Ändern / Verlauf“ dieses Feldes.',
    ],
    verwandt: ['bedienung'],
    stichwoerter: ['tab', 'eingabetaste', 'leertaste', 'escape', 'barrierefrei'],
  },
  {
    id: 'rechte-lesemodus',
    bereich: 'start',
    titel: 'Schreibgeschützt, Lesemodus, Beispielverein',
    wozu: 'Manchmal lässt sich auf einer Seite nichts ändern. Die gelbe Zeile oben auf der Seite sagt, warum.',
    aufgaben: [
      {
        titel: 'Die Hinweise verstehen',
        schritte: [
          '„Schreibgeschützt wegen Rechten“: Sie dürfen diese Seite nur lesen. Das Schreibrecht vergibt, wer „Benutzer und Rechte verwalten“ darf (Seite „Benutzer“, Abschnitt „Rechte“).',
          '„Lesemodus“: Der Verein arbeitet mit dem Vereinsserver, und gerade schreibt jemand anderes oder niemand hat die Schreibsperre. Mit „Schreiben“ in der Leiste oben holen Sie sich die Sperre.',
          '„Beispielverein“: Es ist noch kein eigener Bestand geladen, die App zeigt erfundene Daten. Änderungen gelten nur, bis die Seite neu geladen wird.',
        ],
      },
    ],
    gutZuWissen: [
      'Die Hilfe, die Seite „Meine Daten“ und die Seite „Benutzer“ (eigene Passphrase, Abmelden) funktionieren immer, auch ohne Rechte und im Lesemodus.',
    ],
    verwandt: ['rechte', 'schreibsperre', 'sicherung'],
    stichwoerter: ['gesperrt', 'nur lesen', 'grau', 'nicht änderbar', 'beispiel'],
  },
];

export const ALLGEMEIN: readonly Hilfethema[] = [
  {
    id: 'grenzen',
    bereich: 'allgemein',
    titel: 'Was die App nicht tut',
    wozu: 'Die App verwaltet Mitglieder und ihre Beiträge. Manches gehört nicht dazu.',
    gutZuWissen: [
      'Die App ist keine Buchführung. Sie verwaltet Mitglieder, Familien, Beiträge, Mandate und das Beitragskonto der Mitglieder, aber keine Kassenbuchung und keine Bilanz.',
      'Die App versendet nichts: keine E-Mails, keine Briefe, keine Lastschrift an die Bank. Sie erzeugt Dateien und Texte, die Sie selbst weitergeben.',
      'Die Rechnung (E-Rechnung) erzeugt eine XML-Datei und ein PDF mit angehängter XML; das PDF ist kein PDF/A-3.',
    ],
    nochNicht: [
      'Bankverbindung und SEPA-Mandat lassen sich noch nicht in der App erfassen; sie kommen bisher nur aus der Übernahme.',
      'Spendenquittungen und Serienbriefe gibt es nicht.',
    ],
    verwandt: ['daten-ort', 'einzug', 'rechnung'],
    stichwoerter: ['buchführung', 'buchhaltung', 'mailing', 'spendenquittung', 'serienbrief'],
  },
  {
    id: 'daten-ort',
    bereich: 'allgemein',
    titel: 'Wo die Daten liegen',
    wozu: 'Die Mitgliederdaten liegen verschlüsselt auf Ihrem Gerät, nicht in einer Cloud.',
    gutZuWissen: [
      'Der Bestand liegt verschlüsselt im Speicher des Browsers auf diesem Gerät; der Schlüssel ist je Benutzer mit dessen Passphrase gesichert. Die Seite baut keine Netzverbindung auf, außer zum Vereinsserver, wenn der Verein ihn benutzt: Dorthin gehen nur verschlüsselte, signierte Pakete, die der Server nicht lesen kann.',
      'Eine Sicherung des bisherigen Programms wird im Browser gelesen und verlässt das Gerät nicht. Passwörter und Schlüssel daraus werden nicht übernommen.',
      'Die Anmeldung schützt vor Neugier, nicht vor jemandem, der das entsperrte Gerät samt Browserdaten in der Hand hat. Sperren Sie das Gerät, wenn Sie es verlassen.',
      'Sicherungs- und Austauschdateien enthalten Mitgliederdaten. Geben Sie sie nur verschlüsselt weiter.',
    ],
    verwandt: ['sicherung', 'meine-daten', 'grenzen'],
    stichwoerter: ['verschlüsselung', 'netz', 'server', 'speicher', 'gerät', 'cloud', 'dsgvo'],
  },
  {
    id: 'speicher-voll',
    bereich: 'allgemein',
    titel: 'Speicher voll oder „Nicht auf diesem Gerät gespeichert“',
    wozu: 'Was zu tun ist, wenn die App eine Änderung nicht speichern kann.',
    aufgaben: [
      {
        titel: 'Wenn ein roter Hinweis erscheint',
        schritte: [
          'Oben auf der Seite steht „Nicht auf diesem Gerät gespeichert“ mit dem Grund. Die Änderung lebt dann nur im Arbeitsspeicher und geht beim Neuladen verloren.',
          'Platz auf dem Gerät schaffen.',
          'Sofort eine Sicherung erstellen (Seite „Sicherung“).',
        ],
      },
    ],
    gutZuWissen: [
      'In einem privaten Fenster oder nach dem Löschen der Websitedaten ist der Bestand nicht mehr da; Safari kann Daten von Seiten löschen, die lange nicht benutzt wurden. Arbeiten Sie deshalb nicht in privaten Fenstern.',
      'Ist ein gespeicherter Bestand nicht lesbar, bleibt er unverändert erhalten, und die Seite „Mitglieder“ nennt den Grund; bis dahin zeigt die App den Beispielverein. Haben Sie eine Sicherung, spielen Sie sie auf der Seite „Sicherung“ ein.',
    ],
    nochNicht: ['Einen unlesbaren Bestand verwerfen kann man in der App noch nicht.'],
    verwandt: ['sicherung', 'tab-doppelt'],
    stichwoerter: ['speichern', 'fehler', 'verloren', 'privates fenster', 'safari'],
  },
  {
    id: 'tab-doppelt',
    bereich: 'allgemein',
    titel: 'Die App ist doppelt geöffnet',
    wozu: 'Die App ist für einen einzigen Tab je Gerät gedacht.',
    gutZuWissen: [
      'In zwei Tabs derselben App auf einem Gerät können sich Änderungen in einem kleinen Zeitfenster gegenseitig überschreiben. Ändert ein Tab den Bestand, lesen die anderen ihn neu ein (sofern der Browser das kann).',
      'Schließen Sie überzählige Tabs, bevor Sie weiterarbeiten. Kann der Browser zwei Tabs nicht auseinanderhalten, steht das als Hinweis auf der Seite.',
    ],
    verwandt: ['speicher-voll'],
    stichwoerter: ['tab', 'fenster', 'überschreiben', 'doppelt'],
  },
  {
    id: 'sperre',
    bereich: 'allgemein',
    titel: 'Gerät gesperrt oder Daten gelöscht',
    wozu: 'Mit dem Vereinsserver schützt eine Frist die Daten auf Geräten, die lange keinen Kontakt hatten oder verloren gingen.',
    aufgaben: [
      {
        titel: 'Wenn „Daten gelöscht“ erscheint',
        schritte: [
          'Bei „Benutzername“ und „Passphrase“ Ihre Anmeldedaten eingeben.',
          '„Anmelden und Stand holen“ wählen. Das Gerät holt den Stand des Vereins neu; das kann einen Moment dauern.',
        ],
      },
    ],
    gutZuWissen: [
      `Nach ${WARNUNG_AB_TAGEN} Tagen ohne Kontakt zum Vereinsserver erscheint eine Warnung mit „Jetzt abgleichen“. Nach ${SPERRE_AB_TAGEN} Tagen löscht das Gerät beim Start seine Daten. Nicht abgeglichene Änderungen gehen dabei verloren.`,
      'Gelöscht heißt nicht gesperrt: Nach der Anmeldung füllt sich das Gerät wieder. Gesperrt wird ein Gerät nur vom Verein (verlorenes Gerät, ausgeschiedene Person); dann zeigt es „Dieses Gerät ist gesperrt“, und es braucht eine neue Einladung.',
      'Die Frist gilt nur in einer Fassung mit Vereinsserver.',
    ],
    verwandt: ['geraete', 'anmeldung', 'server'],
    stichwoerter: ['gesperrt', 'offline', 'gerätesperre', 'frist', 'gelöscht'],
  },
];
