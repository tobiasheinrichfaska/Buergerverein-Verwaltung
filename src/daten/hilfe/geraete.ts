// Help topics of the area „Geräte“: change files, device codes, proposals, server, founding, coupling,
// write lock and offline lock.
import type { Hilfethema } from '../../logic/hilfe/hilfe';
import { PASSPHRASE_MIN } from '../../logic/benutzer/regeln';
import { HOECHSTDAUER_MS, RUECKFRAGE_MS } from '../../logic/sperre/zeiten';

export const GERAETE: readonly Hilfethema[] = [
  {
    id: 'mehrere-geraete',
    bereich: 'geraete',
    titel: 'Überblick: mit mehreren Geräten arbeiten',
    wozu: 'Arbeiten mehrere Personen an eigenen Geräten, müssen die Änderungen zusammenkommen. Dafür gibt es zwei Wege.',
    gutZuWissen: [
      'Mit Vereinsserver (empfohlen): Ein Gerät gründet den Verein, die anderen werden gekoppelt. Danach gleichen sich alle über den Server ab; geschrieben wird mit der Schreibsperre, damit nicht zwei gleichzeitig ändern. Seite „Geräte“.',
      'Ohne Server: Zwei Geräte tauschen ihre Änderungen über eine Datei aus. Eingelesenes wird nur Vorschlag und gilt erst, wenn es jemand übernimmt. Seiten „Abgleich“ und „Vorschläge“.',
      'Der Server sieht keine Mitgliederdaten: Alles geht verschlüsselt und unterschrieben hin und her.',
    ],
    verwandt: ['server', 'verein-gruenden', 'geraet-koppeln', 'abgleich', 'schreibsperre'],
    stichwoerter: ['server', 'synchronisieren', 'sync', 'zusammenarbeit', 'zwei geräte'],
  },
  {
    id: 'geraete',
    bereich: 'geraete',
    titel: 'Geräte des Vereins',
    orte: ['geraete'],
    wozu: 'Die Seite „Geräte“ verbindet dieses Gerät mit dem Vereinsserver, gründet den Verein oder verbindet ein neues Gerät, zeigt die Geräte des Vereins und sperrt verlorene Geräte.',
    aufgaben: [
      {
        titel: 'Abgleichen',
        schritte: [
          'Unter „Abgleich mit dem Verein“ steht der letzte Kontakt dieses Geräts zum Server.',
          '„Jetzt abgleichen“ holt sofort, was andere geändert haben, und schickt Ihre Änderungen.',
        ],
      },
      {
        titel: 'Ein verlorenes Gerät sperren',
        schritte: [
          'In der Liste „Geräte des Vereins“ beim Gerät „Sperren“ wählen und die Rückfrage bestätigen.',
          'Das Gerät löscht beim nächsten Kontakt zum Server seine Daten. Freigeschaltet wird es nicht wieder; ein Ersatz wird als neues Gerät gekoppelt.',
          'Danach wechselt der Vereinsschlüssel, damit das gesperrte Gerät neue Änderungen nicht mehr lesen kann.',
        ],
      },
    ],
    gutZuWissen: [
      'Ohne Verein zeigt die Seite dieses Gerät und von Hand eingetragene Geräte („Gerät von Hand eintragen“); „Sperren“ wirkt dort erst, wenn die Gerätesperre eingeschaltet ist und das Gerät den Server erreicht.',
      'Die Liste lässt sich auch ohne Schreibrecht lesen; Sperren und Koppeln brauchen das Recht.',
      'Ganz unten steht die „Offline-Sperre“.',
    ],
    verwandt: [
      'server',
      'verein-gruenden',
      'geraet-koppeln',
      'vereinsschluessel',
      'offline-sperre',
    ],
    stichwoerter: ['gerät', 'sperren', 'verloren', 'abgleichen', 'liste'],
  },
  {
    id: 'server',
    bereich: 'geraete',
    titel: 'Mit dem Vereinsserver verbinden',
    wozu: 'Der Abschnitt „Server“ auf der Seite „Geräte“ verbindet dieses Gerät mit dem Server des Vereins. Die Adresse und den Code gibt der Verein.',
    aufgaben: [
      {
        titel: 'Verbinden',
        schritte: [
          '„Adresse des Servers“ eintragen.',
          'Den „Einladungs- oder Einrichtungscode“ eintragen.',
          '„Mit dem Server verbinden“ wählen.',
          'Den Prüfcode dieses Geräts nennen Sie dem Verwalter; er vergleicht ihn in der Geräteliste des Servers.',
        ],
      },
    ],
    gutZuWissen: [
      '„Jetzt Kontakt aufnehmen“ prüft, ob der Server antwortet.',
      '„Vom Server trennen“ gibt es nur, solange das Gerät noch nicht zum Verein gehört. Danach trennt es nur Sperren oder Zurücksetzen.',
    ],
    verwandt: ['verein-gruenden', 'geraet-koppeln', 'geraete'],
    stichwoerter: ['server', 'adresse', 'einrichtungscode', 'einladungscode', 'verbinden'],
  },
  {
    id: 'verein-gruenden',
    bereich: 'geraete',
    titel: 'Den Verein gründen (erstes Gerät)',
    wozu: 'Das erste Gerät gründet den Verein: Sein Bestand wird der gemeinsame Bestand und geht verschlüsselt über den Server an jedes weitere Gerät. Das geschieht nur einmal.',
    aufgaben: [
      {
        titel: 'Gründen',
        schritte: [
          'Zuerst dieses Gerät mit dem Server verbinden (Abschnitt „Server“, mit dem Einrichtungscode des Vereins).',
          'Den Bestand bereitstellen: übernehmen (Seite „Import“) oder eine Sicherung einspielen. Offene Vorschläge vorher entscheiden; sie gehen nicht mit.',
          'Unter „Verein gründen“ den „Name dieses Geräts“ eintragen.',
          '„Ich habe verstanden: der Verein wird nur einmal gegründet.“ ankreuzen.',
          '„Verein gründen“ wählen.',
        ],
      },
    ],
    gutZuWissen: [
      'Sie werden der erste Benutzer mit allen Rechten, dieses Gerät das erste Gerät.',
      'Ist nur der Beispielverein geladen, bietet die Seite „Mit leerem Verein beginnen“ an.',
      'Bei einem großen Bestand dauern Gründen und erstes Abgleichen etwa eine Minute; die Seite zeigt den Fortschritt.',
    ],
    nochNicht: [
      'Ohne Server und ohne Importmodul lässt sich kein eigener, leerer Verein beginnen.',
    ],
    verwandt: ['server', 'geraet-koppeln', 'import', 'sicherung'],
    stichwoerter: ['gründen', 'gründung', 'erstes gerät', 'leerer verein', 'start'],
  },
  {
    id: 'geraet-koppeln',
    bereich: 'geraete',
    titel: 'Ein weiteres Gerät koppeln',
    wozu: 'Ein neues Gerät kommt mit einer Einladung in den Verein. Dazu braucht man beide Geräte und eine Person mit dem Recht „Benutzer und Rechte verwalten“.',
    aufgaben: [
      {
        titel: 'Auf dem einladenden Gerät',
        schritte: [
          'Unter „Weiteres Gerät koppeln“ „Für den Benutzer“ wählen; soll es ein gesperrtes Gerät ersetzen, dieses auswählen.',
          '„Einladung erstellen“ wählen. Es entstehen ein Kopplungstext und ein Einmalcode.',
          'Den Text dem neuen Gerät geben und getrennt davon (mündlich, auf Papier) den „Einmalcode“. Die Einladung gilt 7 Tage und einmal.',
        ],
      },
      {
        titel: 'Auf dem neuen Gerät',
        schritte: [
          'Mit der Kennung anmelden, für die die Einladung gedacht ist.',
          'Unter „Mit Verein verbinden (neues Gerät)“ „Kopplungstext“, „Einmalcode“ und „Name dieses Geräts“ eintragen.',
          '„Mit Verein verbinden“ wählen. Das Gerät zeigt eine Antwort und einen Prüfcode.',
          'Die Antwort an das einladende Gerät geben.',
        ],
      },
      {
        titel: 'Zurück auf dem einladenden Gerät',
        schritte: [
          'Die Antwort bei „Antwort des neuen Geräts“ einfügen, „Antwort prüfen“.',
          'Den Prüfcode mit dem des neuen Geräts vergleichen, alle Gruppen.',
          'Nur wenn jede Gruppe gleich ist: „Stimmt, Gerät aufnehmen“. Sonst „Stimmt nicht“ und eine neue Einladung auf einem anderen Weg.',
        ],
      },
    ],
    gutZuWissen: [
      'Der Prüfcode schützt davor, dass jemand die Antwort unterwegs austauscht. Der Schutz wirkt nur, wenn Sie wirklich alle Gruppen vergleichen.',
      'Beide Geräte brauchen dieselbe Version der App.',
      'Nach dem Aufnehmen holt das neue Gerät den Stand beim Abgleich; das kann einen Moment dauern.',
    ],
    nochNicht: [
      'Ein Gerät, das nach einem Wechsel des Vereinsschlüssels gekoppelt wurde, kann sich nach dem Löschen wegen der Frist nicht vollständig neu füllen.',
    ],
    verwandt: ['verein-gruenden', 'geraete', 'benutzer', 'vereinsschluessel'],
    stichwoerter: ['koppeln', 'einladung', 'einmalcode', 'prüfcode', 'neues gerät', 'handy'],
  },
  {
    id: 'vereinsschluessel',
    bereich: 'geraete',
    titel: 'Vereinsschlüssel',
    wozu: 'Alles, was über den Server geht, ist mit dem Vereinsschlüssel verschlüsselt. Der Abschnitt „Vereinsschlüssel“ auf der Seite „Geräte“ zeigt seinen Stand.',
    aufgaben: [
      {
        titel: 'Den Schlüssel wechseln',
        schritte: [
          '„Vereinsschlüssel jetzt wechseln“ wählen und bestätigen.',
          'Jedes zugelassene Gerät bekommt den neuen Schlüssel beim nächsten Abgleich, gesperrte nicht.',
        ],
      },
    ],
    gutZuWissen: [
      'Nach jeder Sperre eines Geräts oder Benutzers wechselt der Schlüssel von selbst. Ein gesperrtes Gerät kann neue Änderungen dann nicht mehr lesen, auch nicht mit einer Kopie der Serverdaten.',
    ],
    verwandt: ['geraete', 'geraet-koppeln'],
    stichwoerter: ['schlüssel', 'verschlüsselung', 'epoche', 'wechseln'],
  },
  {
    id: 'schreibsperre',
    bereich: 'geraete',
    titel: 'Schreiben und Fertig: die Schreibsperre',
    wozu: 'Mit dem Vereinsserver darf immer nur eine Person zur Zeit ändern. Die Leiste oben zeigt, wer gerade schreibt; alle anderen sind im Lesemodus.',
    aufgaben: [
      {
        titel: 'Etwas ändern',
        schritte: [
          'In der Leiste oben „Schreiben“ wählen. Ist niemand am Schreiben, bekommen Sie die Sperre.',
          'Die Änderungen machen.',
          '„Fertig“ wählen. Ihre Änderungen gehen zum Server, andere können wieder schreiben.',
        ],
      },
    ],
    gutZuWissen: [
      `Nach ${HOECHSTDAUER_MS / 60_000} Minuten fragt die App „Weiterschreiben?“; ohne Antwort endet die Sperre nach ${RUECKFRAGE_MS / 60_000} Minuten.`,
      'Schreibt jemand anderes, nennt die Leiste den Namen und seit wann. Eine vergessene Sperre lässt sich mit „Sperre aufheben“ lösen (nur mit Schreibrecht am Server); die Rückfrage nennt Person und Dauer.',
      'Geht die Sperre verloren, bleiben Ihre Eingaben als Entwurf auf diesem Gerät und gehen hoch, sobald Sie wieder schreiben dürfen.',
      'Ohne Verbindung zum Server sind Sie im Lesemodus. Wer ohne Netz arbeiten will, nimmt vorher die Offline-Sperre. Ohne Vereinsserver gibt es keine Schreibsperre.',
    ],
    verwandt: ['offline-sperre', 'rechte-lesemodus', 'meine-aenderungen'],
    stichwoerter: ['sperre', 'lesemodus', 'schreiben', 'fertig', 'gleichzeitig'],
  },
  {
    id: 'offline-sperre',
    bereich: 'geraete',
    titel: 'Ohne Netz arbeiten: die Offline-Sperre',
    wozu: 'Wer ohne Verbindung arbeiten will (zum Beispiel bei einer Versammlung ohne Netz), nimmt vorher die Offline-Sperre. Solange schreibt nur dieses Gerät.',
    aufgaben: [
      {
        titel: 'Offline arbeiten',
        schritte: [
          'Vorher, mit Verbindung: auf der Seite „Geräte“ unten bei „Offline-Sperre“ die „Dauer“ wählen und „Offline-Sperre beantragen“.',
          'Ohne Netz arbeiten.',
          'Danach, wieder mit Verbindung: „Offline-Sperre zurückgeben“. Die Änderungen werden hochgeladen, dann endet die Sperre.',
        ],
      },
    ],
    gutZuWissen: [
      'Geben Sie die Sperre pünktlich zurück; bis dahin kann sonst niemand schreiben.',
      'Wer am Server schreiben darf, kann eine Offline-Sperre mit „Sperre aufheben“ beenden. Die Änderungen des gesperrten Geräts gehen dann nicht verloren, werden aber nicht einfach übernommen: Sie erscheinen auf der Seite „Vorschläge“ („Vorschläge vom Server holen“), und jemand mit Schreibrecht entscheidet.',
    ],
    verwandt: ['schreibsperre', 'vorschlaege'],
    stichwoerter: ['offline', 'ohne netz', 'unterwegs', 'versammlung', 'sperre'],
  },
  {
    id: 'abgleich',
    bereich: 'geraete',
    titel: 'Abgleich über eine Datei (ohne Server)',
    orte: ['abgleich'],
    wozu: 'Ohne Vereinsserver tauschen zwei Geräte ihre Änderungen über eine Datei aus, zum Beispiel per USB-Stick. Jede Datei ist mit dem Schlüssel des Geräts unterschrieben.',
    aufgaben: [
      {
        titel: 'Änderungen weitergeben',
        schritte: [
          'Unter „Änderungen exportieren (Datei)“ den „Name dieses Geräts“ eintragen.',
          `Eine Passphrase (mindestens ${PASSPHRASE_MIN} Zeichen) eintragen; leer bleibt die Datei unverschlüsselt, die App fragt dann nach.`,
          '„nur Änderungen seit dem letzten Export“ ankreuzen, wenn der Empfänger die letzte Datei bekommen hat.',
          '„Änderungen exportieren (Datei)“ wählen. Die Datei landet im Download-Ordner; die Passphrase getrennt weitergeben.',
        ],
      },
      {
        titel: 'Änderungen einlesen',
        schritte: [
          'Unter „Datei einlesen“ die „Passphrase (falls verschlüsselt)“ eintragen.',
          '„Datei einlesen …“ wählen und die Datei wählen.',
          'Kennt dieses Gerät den Absender noch nicht, erscheint „Absender prüfen“: Den Prüfcode am anderen Gerät ablesen, eintippen, „Vertrauen und einspielen“.',
          'Die Änderungen stehen jetzt auf der Seite „Vorschläge“ und gelten erst, wenn sie dort übernommen sind.',
        ],
      },
    ],
    gutZuWissen: [
      'Die Marke „seit dem letzten Export“ gilt für alle Empfänger gemeinsam. Wer die letzte Datei nicht bekommen hat, braucht einen Export ohne Häkchen. „Marke zurücksetzen“ nimmt beim nächsten Export alles.',
      'Eine veränderte oder gefälschte Datei lehnt die App ab, und nichts wird eingespielt.',
      'Einlesen und Vertrauen brauchen das Schreibrecht für „Abgleich“.',
      'Unten auf der Seite stehen der Gerätecode dieses Geräts und die vertrauten Geräte.',
    ],
    nochNicht: [
      'Für das Exportieren gibt es kein eigenes Recht: Wer die Seite lesen darf, kann exportieren.',
    ],
    verwandt: ['vorschlaege', 'geraetecode', 'mehrere-geraete'],
    stichwoerter: ['export', 'datei', 'usb', 'austausch', 'einlesen', 'offline'],
  },
  {
    id: 'geraetecode',
    bereich: 'geraete',
    titel: 'Gerätecode und vertraute Geräte',
    wozu: 'Damit ein Gerät weiß, dass eine Austauschdatei wirklich von einem bestimmten anderen Gerät kommt, kennt es dessen Gerätecode. Den Code tauschen Sie einmal aus (Abschnitt „Dieses Gerät“ auf der Seite „Abgleich“).',
    aufgaben: [
      {
        titel: 'Ein Gerät als vertraut eintragen',
        schritte: [
          'Am einen Gerät „Code kopieren“ oder „Code als Datei laden“ und weitergeben.',
          'Am anderen Gerät bei „Code eines anderen Geräts“ einfügen (oder „Code-Datei wählen …“) und „Code prüfen“.',
          'Den Prüfcode am ersten Gerät ablesen (Abschnitt „Dieses Gerät“), eintippen und „Stimmt – vertrauen“.',
        ],
      },
    ],
    gutZuWissen: [
      'Unter „Vertraute Geräte“ können Sie Geräte umbenennen oder entfernen.',
      'Vergleichen Sie den Prüfcode am Telefon oder vor Ort, nicht über denselben Weg wie die Datei.',
    ],
    verwandt: ['abgleich'],
    stichwoerter: ['gerätecode', 'prüfcode', 'vertrauen', 'signatur', 'unterschrift'],
  },
  {
    id: 'vorschlaege',
    bereich: 'geraete',
    titel: 'Vorschläge prüfen und übernehmen',
    orte: ['vorschlaege'],
    wozu: 'Änderungen anderer Geräte, die nicht sofort gelten dürfen, stehen auf der Seite „Vorschläge“: aus einer Austauschdatei, von einem Gerät, dessen Offline-Sperre aufgehoben wurde, oder wenn dasselbe inzwischen anderswo geändert wurde.',
    aufgaben: [
      {
        titel: 'Einen Vorschlag entscheiden',
        schritte: [
          'Beim Vorschlag „Prüfen“ wählen.',
          'Vergleichen: „Vorher (wie das Gerät es kannte)“, „Jetzt (hier)“ und „Vorgeschlagen (bearbeitbar)“.',
          'Den vorgeschlagenen Wert wenn nötig noch anpassen.',
          '„Übernehmen“ setzt ihn in Kraft, „Verwerfen“ lehnt ihn ab.',
        ],
      },
      {
        titel: 'Vorschläge vom Server',
        schritte: ['„Vorschläge vom Server holen“ wählen; die neuen stehen unten in der Liste.'],
      },
    ],
    gutZuWissen: [
      'Jeder Vorschlag wird einzeln entschieden. Gehört er zu einem Vorgang mit mehreren Änderungen (zum Beispiel ein Familienwechsel), geht es nur als Ganzes: „Neu berechnen und übernehmen“ oder „Verwerfen“.',
      'Meldet die Prüfung einen Fehler, ist „Übernehmen“ gesperrt, bis Sie den Wert korrigieren oder bewusst ankreuzen, dass Sie ihn trotzdem übernehmen; das wird im Grund vermerkt.',
      '„inzwischen geändert“ heißt: Seit das andere Gerät den Wert kannte, hat ihn jemand geändert. Dann genau prüfen.',
      'Darunter steht die Liste „Meine Änderungen“.',
    ],
    verwandt: ['abgleich', 'meine-aenderungen', 'offline-sperre'],
    stichwoerter: ['vorschlag', 'übernehmen', 'verwerfen', 'konflikt'],
  },
  {
    id: 'meine-aenderungen',
    bereich: 'geraete',
    titel: 'Meine Änderungen und Prüfmarke',
    wozu: 'Mit dem Vereinsserver zeigt die Liste „Meine Änderungen“ (auf der Seite „Vorschläge“) jede Änderung dieses Geräts und wie sie beim Verein ausgegangen ist.',
    gutZuWissen: [
      'Gilt eine Änderung noch nicht, weil dasselbe inzwischen anderswo geändert wurde, entscheiden Sie als Urheber in der Liste „Vorschläge“, ob sie übernommen wird.',
      'Die „Prüfmarke dieses Geräts“ vergleicht den Stand mit anderen Geräten. Melden zwei Geräte für denselben Eingang einen anderen Prüfwert, zeigt die App eine Gabelung; repariert wird nichts automatisch, bitte den Verwalter fragen.',
    ],
    verwandt: ['vorschlaege', 'schreibsperre'],
    stichwoerter: ['änderungen', 'ausgang', 'prüfmarke', 'gabelung', 'status'],
  },
];
