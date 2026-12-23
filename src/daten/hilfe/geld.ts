// Help topics of the areas „Beiträge“ and „SEPA“: fee types, assignment, fee run, arrears, payments,
// bank statements, mandates, direct debit, pre-notification, payment type, dunning.
import type { Hilfethema } from '../../logic/hilfe/hilfe';
import { STANDARD } from '../../logic/modell/einstellungen';

export const BEITRAEGE: readonly Hilfethema[] = [
  {
    id: 'beitragsarten',
    bereich: 'beitraege',
    titel: 'Beitragsarten pflegen',
    orte: ['beitragsarten'],
    wozu: 'Die Seite „Beitragsarten“ listet die Beitragsarten mit dem Satz am gewählten „Stichtag“ (Euro je Jahr), der Zahl der Zuordnungen und dem Soll je Jahr.',
    aufgaben: [
      {
        titel: 'Eine Beitragsart anlegen',
        schritte: [
          '„Beitragsart anlegen“ wählen.',
          '„Code“, „Bezeichnung“, „Jahresbetrag in Euro“ und „Gültig ab“ eintragen; „Familienbeitrag“ ankreuzen, wenn sie für Familien gilt.',
          '„Anlegen“ wählen.',
        ],
      },
      {
        titel: 'Den Beitrag ab einem Tag erhöhen',
        schritte: [
          'Bei der Beitragsart „Neuer Satz ab …“ wählen.',
          'Den Tag und unter „Euro/Jahr“ den neuen Jahresbetrag eintragen, „Speichern“.',
          'Mit „Satzverlauf“ sehen Sie alle Sätze mit ihrer Gültigkeit.',
        ],
      },
      {
        titel: 'Eine Beitragsart beenden',
        schritte: [
          'Oben den „Stichtag“ auf den letzten Tag stellen, an dem sie gelten soll.',
          '„Beitragsart beenden“ wählen. Danach wird sie nicht mehr berechnet und nicht mehr angeboten; auch Auswertungen und die Jahressumme einer Familie zählen sie nicht mehr.',
        ],
      },
    ],
    gutZuWissen: [
      'Ein neuer Satz ändert keine schon gebuchten Beiträge; er wirkt im nächsten Beitragslauf.',
    ],
    verwandt: ['beitrag-zuordnen', 'beitraege'],
    stichwoerter: ['satz', 'jahresbeitrag', 'beitragshöhe', 'erhöhung', 'familienbeitrag'],
  },
  {
    id: 'beitrag-zuordnen',
    bereich: 'beitraege',
    titel: 'Einem Mitglied einen Beitrag zuordnen',
    wozu: 'Erst eine Zuordnung sagt, welche Beitragsart eine Mitgliedschaft zahlt und wie oft. Sie steht im Mitglied bei der Mitgliedschaft.',
    aufgaben: [
      {
        titel: 'Beitrag zuordnen',
        schritte: [
          'Das Mitglied öffnen, bei der Mitgliedschaft „Beitrag zuordnen“ wählen.',
          'Die „Beitragsart“ wählen, die „Zahlweise“ (jährlich, halbjährlich, vierteljährlich), den „Status“ und „Seit“.',
          '„Zuordnen“ wählen.',
        ],
      },
      {
        titel: 'Eine Zuordnung beenden',
        schritte: [
          'Bei „Zuordnung beenden, letzter Tag“ den Tag wählen.',
          'Den Knopf mit dem Code der Zuordnung und „beenden“ wählen und die Rückfrage bestätigen.',
          'Eine Zuordnung, die erst in der Zukunft beginnt, nehmen Sie mit ihrem Knopf, der auf „zurücknehmen“ endet, ganz zurück.',
        ],
      },
    ],
    gutZuWissen: [
      'Dieselbe Beitragsart zweimal zur gleichen Zeit lehnt die App ab. Steht trotzdem „doppelt zugeordnet:“ dabei (aus der Übernahme oder von zwei Geräten), bucht der Beitragslauf sie nur einmal; beenden Sie eine der beiden von Hand.',
    ],
    verwandt: ['beitragsarten', 'mitglied', 'beitraege'],
    stichwoerter: ['zuordnung', 'zahlweise', 'beitragsart', 'halbjährlich'],
  },
  {
    id: 'beitraege',
    bereich: 'beitraege',
    titel: 'Beitragslauf buchen',
    orte: ['beitraege'],
    wozu: 'Die Seite „Beiträge“ bucht die Beiträge eines Zeitraums als Soll auf die Beitragskonten der Mitglieder. Daraus entstehen die Rückstände, der Einzug und die Mahnungen.',
    aufgaben: [
      {
        titel: 'Einen Beitragslauf buchen',
        schritte: [
          '„Jahr“ und „Zeitraum“ wählen („Ganzes Jahr“, ein Halbjahr oder ein Quartal).',
          'Jede Rate wird an ihrem Fälligkeitstag beurteilt: Mitgliedschaft, Zuordnung, Zahlweise und Satz an diesem Tag.',
          'Die „Vorschau“ prüfen: Wer wird mit welchem Betrag gebucht, was ist schon gebucht, was ist „Nicht zuordenbar“?',
          '„Buchen“ wählen und die Rückfrage mit „Ja, buchen“ bestätigen.',
        ],
      },
      {
        titel: 'Einen Lauf rückgängig machen',
        schritte: [
          'Unter „Läufe“ beim Lauf „Rückgängig“ wählen.',
          'Mit „Ja, rückgängig“ bestätigen. Es entstehen Gegenbuchungen; gelöscht wird nichts.',
        ],
      },
    ],
    gutZuWissen: [
      'Nichts wird doppelt gebucht: Was für den Zeitraum schon gebucht ist, lässt ein zweiter Lauf aus.',
      '„Achtung:“ erscheint, wenn es für das Jahr schon Sollbuchungen aus der Übernahme gibt. Ein Lauf würde sie noch einmal belasten; im Zweifel das Folgejahr wählen.',
      'Zuordnungen unter „Nicht zuordenbar“ werden nicht gebucht; meist passt die Zahlweise nicht zum Zeitraum oder ein Satz fehlt.',
    ],
    nochNicht: [
      'Bricht eine Zuordnung mitten in einer Rate ab, meldet der Lauf das, rechnet aber nicht anteilig.',
    ],
    verwandt: ['beitragsarten', 'rueckstaende', 'einzug'],
    stichwoerter: ['soll', 'sollbuchung', 'jahresbeitrag', 'buchen', 'lauf', 'stornieren'],
  },
  {
    id: 'rueckstaende',
    bereich: 'beitraege',
    titel: 'Rückstände ansehen',
    orte: ['rueckstaende'],
    wozu: 'Die Seite „Rückstände“ zeigt, wer wie viel offen hat, und ist der Ort für Zahlungen: von Hand erfassen, stornieren und Kontoauszüge einlesen.',
    aufgaben: [
      {
        titel: 'Die Liste eingrenzen',
        schritte: [
          '„nur aktive Mitglieder“, „ab Betrag (€)“ und „älter als (Tage)“ setzen.',
          'Bei „Sortierung“ nach „Betrag“, „Alter“, „Nummer“ oder „Name“ ordnen.',
          '„CSV laden“ speichert die Liste als Datei, zum Beispiel für eine Tabellenkalkulation.',
          '„Mitglied öffnen“ öffnet das Mitglied; mit „← Zurück“ sind Sie wieder in der Liste, ein begonnener Kontoauszug bleibt erhalten.',
        ],
      },
    ],
    verwandt: ['zahlungen', 'kontoauszug', 'mahnlauf'],
    stichwoerter: ['offen', 'schulden', 'saldo', 'außenstände', 'csv'],
  },
  {
    id: 'zahlungen',
    bereich: 'beitraege',
    titel: 'Zahlung erfassen oder stornieren',
    wozu: 'Eine Zahlung, die nicht über den Kontoauszug kommt (bar, einzeln überwiesen), erfassen Sie auf der Seite „Rückstände“ von Hand.',
    aufgaben: [
      {
        titel: 'Eine Zahlung erfassen',
        schritte: [
          'Im Abschnitt „Zahlung erfassen“ „Mitgliedsnummer“, „Datum“, „Betrag (€)“ und „Text“ eintragen.',
          '„Buchen“ wählen.',
        ],
      },
      {
        titel: 'Eine Zahlung stornieren',
        schritte: [
          'Unter „Zahlungen zur Mitgliedsnummer“ die Nummer eingeben.',
          'Bei der Zahlung „Stornieren“ wählen und mit „Ja, stornieren“ bestätigen. Es entsteht eine Gegenbuchung; gelöscht wird nichts.',
        ],
      },
    ],
    gutZuWissen: [
      'Ohne Nummer zeigt die Liste die neuesten in der App erfassten Zahlungen; ältere und übernommene finden Sie über die Mitgliedsnummer.',
      'Eine Zahlung wird dem ältesten offenen Posten zuerst zugeordnet.',
    ],
    verwandt: ['rueckstaende', 'kontoauszug'],
    stichwoerter: ['bar', 'überweisung', 'storno', 'stornieren', 'eingang'],
  },
  {
    id: 'kontoauszug',
    bereich: 'beitraege',
    titel: 'Kontoauszug einlesen',
    wozu: 'Statt jede Zahlung einzutippen, lesen Sie den Kontoauszug der Bank ein (Abschnitt „Kontoauszug einlesen“ auf der Seite „Rückstände“) und bestätigen jede Zeile einzeln.',
    aufgaben: [
      {
        titel: 'Einen Auszug buchen',
        schritte: [
          'Bei der Bank den Auszug als CSV-Datei (Spalten Buchungstag, Betrag, Verwendungszweck, Name, IBAN) oder im Format camt.053 (XML) herunterladen.',
          'Die Datei bei „Kontoauszug-Datei (CSV oder camt.053)“ wählen.',
          'Je Zeile die Mitgliedschaft prüfen; die App schlägt eine vor, wenn sie Nummer, Mandatsreferenz, IBAN oder Name erkennt. Passt keine, „andere Mitgliedsnr.“ eintragen.',
          '„Als Zahlung buchen“ wählen. Die Zeile zeigt danach „Gebucht.“',
        ],
      },
    ],
    gutZuWissen: [
      'Es wird nichts automatisch gebucht, und jede Zeile lässt sich nur einmal buchen. Ist eine gleiche Zahlung (Mitgliedschaft, Tag, Betrag) schon gebucht, warnt die App und bietet „Trotzdem noch einmal buchen“ an. Ebenso, wenn zur End-to-End-Referenz der Zeile schon eine Rücklastschrift gebucht ist: Das Geld ging zurück, die Gutschrift gehört dann nicht noch einmal auf das Beitragskonto.',
      'Rücklastschriften sind markiert und werden nicht als Zahlung gebucht. Trägt die Zeile die End-to-End-Referenz einer vermerkten Lastschrift, ordnet die App sie sicher zu: Tragen Sie die Bankgebühr ein (0, wenn keine berechnet wurde, sonst steht sie schon da) und wählen Sie „Rücklastschrift buchen“. Das bucht eine vorhandene Zahlung zurück, bucht die Bankgebühr, beendet den vermerkten Posten und markiert das Mandat; die nächste Lastschrift zieht es nicht noch einmal ein, das Mitglied kommt in den Mahnlauf. Ohne sichere Zuordnung steht „Keine sichere Zuordnung“ da und es wird nichts gebucht.',
      'Kommt eine Zahlung des Vereins zurück (Eingang mit Rückgabegrund der Bank oder als Stornobuchung gekennzeichnet), ist das keine Rücklastschrift. Die Zeile sagt „Rückgabe“; „Als Zahlung buchen“ geht erst, wenn „Trotzdem als Zahlung buchen“ angehakt ist.',
      'Ist ein Einzug als eingezogen vermerkt, lesen Sie die Zahlungen nach der Gutschrift aus dem Auszug ein; eine Zahlung mit einem Datum vor dem Ausführungstag gilt nicht für den vermerkten Einzug.',
    ],
    nochNicht: [
      'Eine Zeile ohne End-to-End-Referenz (oder mit einer unbekannten) bucht die App nie von selbst als Rücklastschrift; dann bitte von Hand prüfen und buchen.',
    ],
    verwandt: ['zahlungen', 'rueckstaende', 'einzug'],
    stichwoerter: ['bank', 'csv', 'camt', 'xml', 'rücklastschrift', 'auszug', 'import'],
  },
];

export const SEPA: readonly Hilfethema[] = [
  {
    id: 'mandate',
    bereich: 'sepa',
    titel: 'Mandate ansehen',
    orte: ['mandate'],
    wozu: 'Die Seite „Mandate“ listet alle SEPA-Mandate mit Mitgliedsnummer, Zahler, Mandatsreferenz, Datum, IBAN, Sequenz, letzter Nutzung und Status.',
    aufgaben: [
      {
        titel: 'Mandate prüfen',
        schritte: [
          'Bei „Suche:“ Nummer, Name, Referenz oder IBAN tippen, bei „Status:“ filtern.',
          '„IBAN maskieren“ ankreuzen, bevor Sie den Bildschirm zeigen oder die Liste weitergeben.',
          '„CSV herunterladen“ speichert die Liste.',
          'Unten stehen zwei Prüflisten: Mitglieder mit Zahlart „s“ ohne Mandat und Mandate bei einer anderen Zahlart; mit „Mitglied öffnen“ berichtigen.',
        ],
      },
    ],
    gutZuWissen: [
      '„Aktiv:“ wird beim Einzug verwendet. „Ruht:“ gehört einer angehörigen Person ohne eigene Mitgliedschaft und wird nie eingezogen. „Verfallen:“ wurde 36 Monate nicht genutzt; ein neues Mandat muss eingeholt werden.',
      'Zahlart „s“ ist die Lastschrift. Nur sie wird eingezogen.',
      '„Rücklastschrift:“ Eine Lastschrift kam zurück; das Mandat wird nicht erneut eingezogen, der Betrag kommt in den Mahnlauf. Nach der Klärung mit dem Mitglied „Markierung aufheben“ wählen, oder „Mandat beenden“, wenn es nicht mehr eingezogen werden soll. „Beendet:“ wird nicht mehr eingezogen.',
    ],
    nochNicht: ['Neue Mandate und Bankverbindungen lassen sich noch nicht in der App erfassen.'],
    verwandt: ['einzug', 'ohne-zahlart'],
    stichwoerter: ['sepa', 'lastschrift', 'mandatsreferenz', 'iban', 'verfallen'],
  },
  {
    id: 'einzug',
    bereich: 'sepa',
    titel: 'Lastschriftdatei erzeugen und vermerken',
    orte: ['einzug'],
    wozu: 'Die Seite „Einzug“ erzeugt aus den offenen Beiträgen die SEPA-Lastschriftdatei (pain.008) für das Online-Banking und merkt sich, was eingezogen wurde, damit nichts doppelt eingezogen wird.',
    aufgaben: [
      {
        titel: 'Einen Einzug vorbereiten',
        schritte: [
          'Zuerst den Beitragslauf buchen (Seite „Beiträge“).',
          '„Stichtag / Einreichungstag“ und „Vorlauf (Bankarbeitstage)“ prüfen; mit „Vorschlag übernehmen“ setzt die App das früheste „Ausführungsdatum“.',
          'Die „Dateiversion“ lassen, wenn die Bank nichts anderes verlangt.',
          'Die Liste „Einziehbare Mitgliedschaften“ und die „Befunde der Prüfung“ ansehen. Solange Fehler offen sind, gibt es keine Datei.',
          '„XML-Datei laden“ wählen. Das Laden ändert den Bestand nicht.',
        ],
      },
      {
        titel: 'Nach dem Einreichen bei der Bank',
        schritte: [
          'Die Datei im Online-Banking einreichen.',
          'Erst dann „Als eingezogen vermerken“ wählen und die Rückfrage bestätigen.',
          'Der Einzug steht danach im „Einzugsverlauf“. Die Mandate gelten als schon genutzt (Folgelastschrift), und die vermerkten Beträge werden nicht noch einmal eingezogen.',
        ],
      },
      {
        titel: 'Wenn ein Einzug nicht gelaufen ist',
        schritte: [
          'Bei der Bank prüfen, ob das Geld kommt.',
          'Kam es nicht (Datei nie eingereicht, abgelehnt, Rücklastschrift): im Abschnitt „Wegen vermerkter Einzüge zurückgehalten“ beim Posten „Wieder freigeben“ wählen, oder im „Einzugsverlauf“ „Alle offenen Posten wieder freigeben“.',
          'Der nächste Einzug enthält den Betrag dann wieder, soweit er offen ist.',
        ],
      },
    ],
    gutZuWissen: [
      'Fehlen Angaben in den Vereinsdaten (zum Beispiel Gläubiger-ID oder IBAN des Vereins), nennt die Seite sie oben; dann entsteht keine Datei.',
      'Unter „Nicht eingezogen“ stehen die Mitgliedschaften, die nicht in der Datei sind, mit Grund (zum Beispiel kein Mandat oder keine Zahlart).',
      'Ein vermerkter Posten läuft nicht von selbst ab. Ist er 8 Wochen nach dem Ausführungstag noch offen, steht „alt, bitte prüfen“ dabei.',
      'Vor dem nächsten Einzug alle Geräte des Vereins auf die neue Version bringen: Ein Gerät mit einer älteren Fassung kennt die vermerkten Einzüge nicht.',
    ],
    nochNicht: [
      'Die App reicht nichts bei der Bank ein; das tun Sie im Online-Banking.',
      'Eine Rücklastschrift beendet das Mandat nicht von selbst, sondern markiert es nur; beenden Sie es auf der Seite „Mandate“ mit „Mandat beenden“.',
    ],
    verwandt: ['vorabankuendigung', 'ohne-zahlart', 'mandate', 'kontoauszug', 'vereinsdaten'],
    stichwoerter: ['lastschrift', 'pain.008', 'xml', 'bank', 'einreichen', 'freigeben', 'sepa'],
  },
  {
    id: 'vorabankuendigung',
    bereich: 'sepa',
    titel: 'Vorabankündigung des Einzugs',
    wozu: 'Vor jeder Lastschrift muss das Mitglied wissen, wann wie viel abgebucht wird. Der Abschnitt „Vorabankündigung“ auf der Seite „Einzug“ bereitet die Texte vor.',
    aufgaben: [
      {
        titel: 'Ankündigen',
        schritte: [
          'Den „Spätester Versandtag:“ beachten.',
          '„Texte kopieren“ und in Ihr E-Mail-Programm oder einen Brief einfügen.',
          'Mit „E-Mail-Adressen kopieren“ holen Sie die Empfänger. Wer keine E-Mail-Adresse hat, steht unter „Ankündigung je Mitglied“ mit dem Weg „Brief“.',
        ],
      },
    ],
    gutZuWissen: [
      `Die Frist ist ${STANDARD.vorabankuendigungTage} Tage vor dem Ausführungsdatum. Kürzer geht nur nach Vereinbarung (Beitragsordnung, Satzung oder Mandatstext); die Tage stellen Sie unter „Einstellungen“ ein.`,
      'Bei gleichbleibendem Beitrag genügt eine einmalige Ankündigung des Rhythmus.',
    ],
    nochNicht: ['Die App versendet nichts; Sie senden aus Ihrem eigenen Postfach.'],
    verwandt: ['einzug', 'einstellungen'],
    stichwoerter: ['ankündigung', 'pre-notification', 'frist', 'e-mail', 'brief'],
  },
  {
    id: 'ohne-zahlart',
    bereich: 'sepa',
    titel: 'Zahlart nachtragen',
    orte: ['ohne-zahlart'],
    wozu: 'Der Abschnitt „Zahlart nachtragen (Mitgliedschaften ohne Zahlart)“ auf der Seite „Einzug“ listet aktive Mitgliedschaften ohne Zahlart. Solange eine fehlt, entsteht keine Lastschriftdatei.',
    aufgaben: [
      {
        titel: 'Eine Zahlart eintragen',
        schritte: [
          'Bei „Suche“ Nummer oder Namen eingrenzen.',
          'Bei der Mitgliedschaft „Zahlart wählen …“ öffnen und die Zahlart wählen.',
          '„Eintragen“ wählen. Die Zahlart gilt ab heute; die alte Angabe bleibt im Verlauf.',
        ],
      },
    ],
    gutZuWissen: [
      'Dafür gibt es ein eigenes Recht „Ohne Zahlart“. Wer es nicht hat, sieht den Abschnitt nicht.',
      'Hinter jeder Zeile steht, ob die Mitgliedschaft ein Mandat hat. Lastschrift ohne Mandat geht nicht.',
    ],
    verwandt: ['einzug', 'mandate', 'mitglied-neu'],
    stichwoerter: ['zahlart', 'fehlt', 'lastschrift', 'überweisung'],
  },
  {
    id: 'mahnlauf',
    bereich: 'sepa',
    titel: 'Mahnlauf',
    orte: ['laeufe'],
    wozu: 'Die Seite „Läufe“ (Reiter „Mahnlauf“) zeigt, wer nach den Mahnstufen zu erinnern ist, merkt sich die Mahnungen und erzeugt die Schreiben. Eine Buchhaltung ist das nicht: Auf dem Beitragskonto wird nichts gebucht.',
    aufgaben: [
      {
        titel: 'Mahnen',
        schritte: [
          'Den „Stichtag“ wählen (nicht nach heute).',
          'Die Liste prüfen: offener Betrag, älteste Fälligkeit, Stufe, Frist und Gebühr. „Liste als CSV laden“ speichert sie.',
          'Die Mitglieder ankreuzen, die gemahnt werden sollen („Alle wählen“ oder „Keine“).',
          '„Mahnlauf buchen“ wählen und mit „Ja, Mahnlauf buchen“ bestätigen.',
          'Unter „Läufe“ die Schreiben laden: „Schreiben als eine Datei“ oder „Je Mitglied eine Datei“.',
        ],
      },
      {
        titel: 'Einen Mahnlauf zurücknehmen',
        schritte: ['Unter „Läufe“ „Rückgängig“ wählen und mit „Ja, zurücknehmen“ bestätigen.'],
      },
    ],
    gutZuWissen: [
      'Zahlungen werden dem ältesten offenen Posten zuerst zugeordnet.',
      'Ausgetretene werden nicht automatisch gemahnt; sie stehen mit einem Hinweis in der Liste, bitte persönlich klären.',
      'Bei „Je Mitglied eine Datei“ fragt der Browser vielleicht, ob mehrere Downloads erlaubt sind.',
      'Wer ein einziehbares SEPA-Mandat hat, wird nicht gemahnt, sondern nur mit dem Hinweis „Wird per SEPA-Lastschrift eingezogen: bitte den Einzug abwarten.“ gezeigt. Ein Mandat mit Rücklastschrift-Markierung, ein beendetes oder verfallenes Mandat zählt dabei nicht, ebenso keines, bei dem der Name des Kontoinhabers fehlt: Das Mitglied wird dann gemahnt.',
    ],
    verwandt: ['mahnvorlagen', 'rueckstaende'],
    stichwoerter: ['mahnung', 'erinnerung', 'mahnstufe', 'schreiben', 'brief'],
  },
  {
    id: 'mahnvorlagen',
    bereich: 'sepa',
    titel: 'Mahnstufen und Vorlagen',
    orte: ['mahnvorlagen'],
    wozu: 'Der Reiter „Vorlagen“ auf der Seite „Läufe“ legt fest, ab welchem Betrag gemahnt wird, nach wie vielen Tagen welche Stufe kommt und wie das Schreiben lautet.',
    aufgaben: [
      {
        titel: 'Vorlagen ändern',
        schritte: [
          '„Mindestbetrag (€), darüber wird gemahnt“ setzen.',
          'Je „Stufe“: „Bezeichnung“, „nach Tagen“, „Frist (Tage)“, „Mahngebühr (€)“, „Betreff“ und „Text“.',
          'Bei „Gültig ab“ den Tag wählen. Die Felder zeigen dann den Stand, der an diesem Tag gilt, auch einen vorgemerkten; was Sie selbst geändert haben, bleibt stehen.',
          '„Speichern“. „Änderungen verwerfen“ holt den gespeicherten Stand zurück.',
        ],
      },
    ],
    gutZuWissen: [
      'Im Text sind Platzhalter wie {{anrede}}, {{name}}, {{betrag}} oder {{frist}} erlaubt; die Liste unter dem Formular nennt alle. Unbekannte Platzhalter lehnt die App beim Speichern ab.',
      'Mahngebühren werden nur im Schreiben genannt, nicht gebucht.',
    ],
    verwandt: ['mahnlauf'],
    stichwoerter: ['platzhalter', 'mahngebühr', 'stufe', 'text', 'vorlage'],
  },
];
