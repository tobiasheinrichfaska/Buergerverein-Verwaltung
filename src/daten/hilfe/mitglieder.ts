// Help topics of the area „Mitglieder“: list, member detail, values with history, new member, leaving,
// families, duplicates.
import type { Hilfethema } from '../../logic/hilfe/hilfe';

export const MITGLIEDER: readonly Hilfethema[] = [
  {
    id: 'mitglieder',
    bereich: 'mitglieder',
    titel: 'Mitgliederliste',
    orte: ['mitglieder'],
    wozu: 'Die Seite „Mitglieder“ zeigt die aktiven Mitglieder. Von hier öffnen Sie ein Mitglied, um es anzusehen oder zu ändern. Der Reiter „Familien“ daneben zeigt die Familienmitgliedschaften.',
    aufgaben: [
      {
        titel: 'Ein Mitglied finden und öffnen',
        schritte: [
          'In das Suchfeld („Suchen: Name, Nummer, Ort“) einen Teil des Namens, die Nummer oder den Ort tippen. Groß- und Kleinschreibung und Umlaute spielen keine Rolle.',
          'Auf die Zeile tippen (oder sie mit der Tabulatortaste anwählen und die Eingabetaste drücken).',
          'Mit „← Zurück“ kommen Sie wieder zur Liste.',
        ],
      },
      {
        titel: 'Auch frühere Mitglieder sehen',
        schritte: ['„auch ausgetretene und gelöschte“ ankreuzen.'],
      },
    ],
    gutZuWissen: [
      'Hinter dem Namen steht, ob jemand in einer Familie ist, seit wann und ob er ausgetreten oder im bisherigen Programm gelöscht ist.',
    ],
    nochNicht: [
      'Die Liste zeigt bei übernommenen Mitgliedern die Nummer aus dem bisherigen Programm vor der Mitgliedsnummer; eine später geänderte Mitgliedsnummer sehen Sie erst im Mitglied.',
    ],
    verwandt: ['mitglied', 'mitglied-neu', 'familien'],
    stichwoerter: ['suchen', 'liste', 'finden', 'ausgetreten'],
  },
  {
    id: 'mitglied',
    bereich: 'mitglieder',
    titel: 'Ein Mitglied ansehen und ändern',
    orte: ['mitglied'],
    wozu: 'Die Ansicht eines Mitglieds zeigt alles zu dieser Person: Personendaten, Anschriften, Kontakte, Bankverbindungen, Mitgliedschaften mit Teilnehmern, Beitragszuordnungen, Mandate, das Beitragskonto, Ehrungen und den Verlauf aller Änderungen.',
    aufgaben: [
      {
        titel: 'Einen Wert ändern (zum Beispiel einen Namen nach Heirat)',
        schritte: [
          'Beim Feld „Ändern / Verlauf“ wählen.',
          'Unter „Neuer Wert“ den Wert eintragen und bei „gilt ab“ den Tag wählen, ab dem er gilt.',
          'Wenn Sie wollen, einen „Grund (optional)“ eintragen.',
          '„Speichern“ wählen.',
        ],
      },
      {
        titel: 'Anschrift oder Kontakt hinzufügen',
        schritte: [
          '„Anschrift hinzufügen“ oder „Kontakt hinzufügen“ wählen.',
          'Art und Felder ausfüllen, „Speichern“.',
        ],
      },
      {
        titel: 'Austritt, Familie, Beitrag',
        schritte: [
          'Bei der Mitgliedschaft stehen die Kästen „Austritt“, „Familie“ und „Beitrag zuordnen“; dazu gibt es eigene Hilfethemen.',
        ],
      },
    ],
    gutZuWissen: [
      'Teilnehmer der Mitgliedschaft sind verlinkt: ein Klick öffnet diese Person.',
      'Das Beitragskonto zeigt „offen“, „Guthaben“ oder „ausgeglichen“ und die letzten 20 Buchungen.',
      'Der „Verlauf“ unten nennt jede Änderung mit Datum, vorher und nachher, Herkunft und wer sie erfasst hat.',
      'Wird „Eintritt“ auf einen früheren Tag berichtigt, gelten die Art der Mitgliedschaft, der Zahler und die Rollen aller, die damals mit eingetreten sind, ebenfalls ab diesem Tag. Wer am neuen Tag oder danach noch zu einer anderen Mitgliedschaft gehörte (abgetrennt, umgehängt oder später dazugekommen), behält seinen Beginn und zählt so nicht doppelt.',
    ],
    nochNicht: [
      'Bankverbindung und SEPA-Mandat lassen sich noch nicht neu erfassen, nur die übernommenen ändern.',
      'Der Status einer Beitragszuordnung aus dem bisherigen Programm wird so gezeigt, wie er gespeichert ist (zum Beispiel „a“ oder „p“).',
      'Dokumente stehen hier nur mit ihrem Namen; abgelegte Dateien finden Sie auf der Seite „Dokumente“.',
    ],
    verwandt: ['werte-verlauf', 'austritt', 'familie', 'beitrag-zuordnen', 'mitglieder'],
    stichwoerter: ['detail', 'person', 'anschrift', 'kontakt', 'telefon', 'e-mail', 'konto'],
  },
  {
    id: 'werte-verlauf',
    bereich: 'mitglieder',
    titel: 'Werte mit Verlauf: „Ändern / Verlauf“',
    wozu: 'Jeder Wert in der App hat eine Gültigkeit (ab wann, bis wann). Es wird nie etwas überschrieben: Der alte Wert bleibt mit seinem Zeitraum im Verlauf. So funktionieren die Felder eines Mitglieds, die Vereinsdaten und andere Stammdaten.',
    aufgaben: [
      {
        titel: 'Ab einem Tag einen neuen Wert eintragen',
        schritte: [
          '„Ändern / Verlauf“ wählen. Alle bisherigen Einträge erscheinen mit Gültigkeit, Herkunft und Erfasser.',
          'Unter „Neuer Wert“ eintragen, bei „gilt ab“ den ersten Tag wählen, „Speichern“.',
          'Der bisherige Eintrag endet am Tag davor.',
        ],
      },
      {
        titel: 'Einen falschen Eintrag berichtigen',
        schritte: [
          'Beim Eintrag „korrigieren“ wählen.',
          '„Wert“, „gilt ab“, „gilt bis“ und „Grund (optional)“ anpassen.',
          '„Korrektur speichern“ wählen.',
        ],
      },
    ],
    gutZuWissen: [
      'Ein neuer Wert ist für eine echte Änderung (Umzug ab dem 1. des Monats). Eine Korrektur ist für einen Tippfehler: Sie ändert den Eintrag selbst, die alte Fassung steht trotzdem im Verlauf.',
      'Der Hinweis „Einträge überschneiden sich in der Gültigkeit.“ heißt: Zwei Einträge gelten an denselben Tagen. Korrigieren Sie dann „gilt bis“ des älteren.',
      'Hinweise zu einem Wert (zum Beispiel eine auffällige IBAN oder Postleitzahl) sperren das Speichern nicht.',
    ],
    verwandt: ['mitglied', 'vereinsdaten'],
    stichwoerter: ['ändern', 'korrigieren', 'historie', 'gültig', 'gültigkeit', 'umzug'],
  },
  {
    id: 'mitglied-neu',
    bereich: 'mitglieder',
    titel: 'Neues Mitglied anlegen',
    orte: ['personen'],
    wozu: 'Die Seite „Neu“ im Bereich „Mitglieder“ legt eine Person mit Anschrift, Kontakten und einer Einzelmitgliedschaft an.',
    aufgaben: [
      {
        titel: 'Ein Mitglied anlegen',
        schritte: [
          'Bei „Art“ wählen: „Person“ oder „Firma / Verein“.',
          'Die Felder ausfüllen; Pflicht sind „Nachname (Pflicht)“ (bei einer Firma „Name (Pflicht)“) und „Eintritt (Pflicht)“.',
          'Kontakte: „Kontaktart“ wählen, „Kontaktwert“ eintragen, „Kontakt übernehmen“. Für weitere Kontakte wiederholen; ein eingetragener, aber nicht übernommener Kontakt wird beim Anlegen trotzdem mitgenommen.',
          'Die „Mitgliedsnummer“ leer lassen, dann vergibt die App die nächste freie.',
          '„Mitglied anlegen“ wählen. Die Zeile oben nennt die vergebene Mitgliedsnummer.',
        ],
      },
    ],
    gutZuWissen: [
      'Das neue Mitglied hat noch keinen Beitrag und keine Zahlart. Ordnen Sie den Beitrag im Mitglied mit „Beitrag zuordnen“ zu und tragen Sie die Zahlart auf der Seite „Einzug“ unter „Zahlart nachtragen“ nach.',
      'Arbeitet der Verein mit dem Server und hat ein anderes Gerät gleichzeitig dieselbe Nummer vergeben, bekommt Ihres die nächste freie Nummer (Seite „Vorschläge“, Liste „Meine Änderungen“).',
      'Ein Familienmitglied legen Sie zuerst als eigenes Mitglied an und nehmen es dann im Hauptmitglied mit „Person aufnehmen …“ in die Familie auf.',
    ],
    nochNicht: ['Bankverbindung und SEPA-Mandat können hier noch nicht eingegeben werden.'],
    verwandt: ['beitrag-zuordnen', 'ohne-zahlart', 'familie', 'dubletten'],
    stichwoerter: ['neu', 'anlegen', 'eintritt', 'aufnahme', 'beitritt', 'mitgliedsnummer'],
  },
  {
    id: 'austritt',
    bereich: 'mitglieder',
    titel: 'Austritt erfassen, ändern oder zurücknehmen',
    wozu: 'Der Kasten „Austritt“ bei einer Mitgliedschaft hält fest, zu welchem Tag jemand austritt. Gelöscht wird dabei nichts.',
    aufgaben: [
      {
        titel: 'Einen Austritt erfassen',
        schritte: [
          'Das Mitglied öffnen, bei der Mitgliedschaft „Austritt erfassen …“ wählen.',
          '„Kündigung am (optional)“, „Austritt zum“ und „Grund (optional)“ eintragen.',
          '„Speichern“ wählen.',
        ],
      },
      {
        titel: 'Ändern oder zurücknehmen',
        schritte: [
          '„Austritt ändern …“ ändert den Tag; bei einer Familie gehen die Teilnehmer auf den neuen Tag mit.',
          '„Austritt zurücknehmen“ macht den Austritt ungeschehen; bei einer Familie sind danach alle wieder so dabei wie vor dem Erfassen.',
          'Lehnt die App das bei einer Familie ab, ändert sie nichts und nennt, was im Weg steht: was seit dem Erfassen geändert wurde oder schon für später vorgemerkt war (siehe „Gut zu wissen“).',
        ],
      },
      {
        titel: 'Wenn die App das Zurücknehmen oder Verschieben ablehnt',
        schritte: [
          'Bietet die Meldung an, etwas zurückzuändern: Mit „Hauptmitglied wechseln …“ zum selben Tag wieder das bisherige Hauptmitglied bestimmen (das ändert auch den Zahler zurück) oder im Feld „Zahler (Person)“ zum selben Tag wieder den bisherigen Wert eintragen. Dann noch einmal versuchen.',
          'Sonst den Austritt stehen lassen und die Familie ab dem Tag nach dem Austritt neu anlegen: auf der Seite „Neu“ (Bereich „Mitglieder“) das Hauptmitglied mit seinem Namen und diesem Tag als Eintritt.',
          'Wenn dieser Tag da ist, auf der Seite „Dubletten“ den neuen Eintrag mit dem bisherigen zusammenführen und den bisherigen behalten. Fehlt das Paar dort, stimmen die Namen nicht überein.',
          'Das Hauptmitglied öffnen. In der neuen Mitgliedschaft im Feld „Zahler (Person)“ über „Ändern / Verlauf“ und „korrigieren“ den Wert eintragen, der in der alten Mitgliedschaft in diesem Feld steht.',
          'Im Kasten „Familie“ der neuen Mitgliedschaft die anderen mit „Person aufnehmen …“ ab demselben Tag aufnehmen und den Beitrag zuordnen. Die neue Mitgliedschaft hat eine neue Nummer.',
        ],
      },
    ],
    gutZuWissen: [
      'Bei einer Familienmitgliedschaft scheiden alle Teilnehmer am Austrittstag mit aus. Soll nur das Hauptmitglied gehen, nutzen Sie „Hauptmitglied tritt aus …“ im Kasten „Familie“.',
      'Zurücknehmen und Verschieben gehen bei einer Familie nur, wenn eindeutig ist, was danach gilt. Abgelehnt wird es, wenn seit dem Erfassen das Hauptmitglied, eine Rolle, der Zahler oder die Personen der Familie geändert wurden (auch durch Entfernen, Abtrennen, Aufnehmen, Umhängen, Zusammenführen von Dubletten oder einen früheren Eintritt), oder wenn beim Erfassen schon etwas davon für nach dem Austrittstag vorgemerkt war. Den Austrittstag selbst dürfen Sie mehrmals verschieben.',
      'Ist auch das Zurückändern nicht möglich, lässt sich der Austritt einer Familie nicht auf einen früheren Tag legen; der erfasste Tag bleibt.',
      'Auch eine Korrektur im Feld „Austritt“ der Mitgliedschaft über „Ändern / Verlauf“ nimmt bei einer Familie die Teilnehmer mit und wird aus denselben Gründen abgelehnt. Ein Austrittstag, der erst an einem späteren Tag gelten soll („gilt ab“ oder „gilt bis“ in der Zukunft), wird bei einer Familie abgelehnt.',
      'Nach dem Austritt läuft die Aufbewahrungsfrist; danach schlägt die Seite „Datenschutz“ die Person als Löschkandidat vor.',
    ],
    verwandt: ['mitglied', 'familie', 'datenschutz'],
    stichwoerter: ['kündigung', 'austreten', 'ende', 'ausscheiden'],
  },
  {
    id: 'familie',
    bereich: 'mitglieder',
    titel: 'Familie bearbeiten',
    wozu: 'Eine Familienmitgliedschaft hat ein Hauptmitglied und Angehörige. Der Kasten „Familie“ im Mitglied ändert, wer dazugehört.',
    aufgaben: [
      {
        titel: 'Jemanden in die Familie aufnehmen',
        schritte: [
          'Das Hauptmitglied öffnen, im Kasten „Familie“ „Person aufnehmen …“ wählen.',
          'Bei „Person suchen“ den Namen tippen und die Person anklicken.',
          'Die „Rolle“ wählen („Partner/in“ oder „Kind“) und bei „Ab“ den Tag.',
          '„Ausführen“ wählen.',
        ],
      },
      {
        titel: 'Weitere Aktionen',
        schritte: [
          '„Aus der Familie entfernen …“ (bei einem Angehörigen): mit dem „Letzter Tag in der Familie“.',
          '„Eigene Mitgliedschaft abtrennen …“: Die Person bekommt ab dem Tag eine eigene Mitgliedschaft mit eigener Nummer und eigenem Beitrag; ihr eigenes SEPA-Mandat und ihre Bankverbindung gehen mit.',
          '„Umhängen …“: Einen Angehörigen in eine andere Familie bringen („Wer wird umgehängt“, dann „Ziel-Mitgliedschaft (Person) suchen“). Zur Wahl stehen nur Mitgliedschaften, die am gewählten Tag laufen, jede einmal.',
          '„Hauptmitglied wechseln …“: Einen Angehörigen zum Hauptmitglied machen.',
          '„Hauptmitglied tritt aus …“: Das Hauptmitglied geht, ein Angehöriger übernimmt die Familie.',
        ],
      },
    ],
    gutZuWissen: [
      'Ändert sich dabei, wer bezahlt, fragt die App vor „Ausführen“ nach, wie der Zahlerwechsel vermerkt werden soll; eine der Möglichkeiten ankreuzen.',
      'Ist ein Angehöriger schon für später als Hauptmitglied vorgemerkt, lässt er sich nicht für einen Tag davor entfernen, abtrennen oder umhängen. Dasselbe gilt für „Hauptmitglied tritt aus …“, wenn das bisherige Hauptmitglied für später wieder vorgemerkt ist. Erst mit „Hauptmitglied wechseln …“ zum vorgemerkten Tag ein anderes Hauptmitglied bestimmen.',
      '„Hauptmitglied wechseln …“ und „Hauptmitglied tritt aus …“ werden auch abgelehnt, wenn für einen späteren Tag schon eine andere Person als Hauptmitglied vorgemerkt ist: Sonst gäbe es ab diesem Tag zwei. Erst den vorgemerkten Wechsel an seinem Tag mit „Hauptmitglied wechseln …“ ändern.',
      'Angehörige haben kein eigenes SEPA-Mandat. Hat eine Aktion weitere Daten mitbewegt (zum Beispiel Beitragszuordnungen), nennt die Seite das in einem Hinweis.',
    ],
    verwandt: ['familien', 'mitglied', 'austritt'],
    stichwoerter: ['angehörige', 'hauptmitglied', 'abtrennen', 'umhängen', 'partner', 'kind'],
  },
  {
    id: 'familien',
    bereich: 'mitglieder',
    titel: 'Familienübersicht',
    orte: ['familien'],
    wozu: 'Der Reiter „Familien“ auf der Seite „Mitglieder“ listet alle Familienmitgliedschaften mit Hauptmitglied, Personen, Beitrag, Mandat und Zahler, dazu Hinweise auf Auffälligkeiten.',
    aufgaben: [
      {
        titel: 'Auffälligkeiten prüfen',
        schritte: [
          'Oben stehen die „Hinweise“; mit „Art:“ filtern Sie nach einer Art von Hinweis.',
          'Bei einem Hinweis „Mitglied öffnen“ wählen und dort im Kasten „Familie“ berichtigen.',
        ],
      },
      {
        titel: 'Eine Familie suchen',
        schritte: ['Bei „Suche:“ Nummer oder Namen tippen, die Familie aufklappen.'],
      },
    ],
    gutZuWissen: [
      'Den Reiter sieht nur, wer das Leserecht „Familien“ hat (und die Seite „Mitglieder“ lesen darf).',
    ],
    verwandt: ['familie', 'mitglieder'],
    stichwoerter: ['familienmitgliedschaft', 'hinweise', 'übersicht'],
  },
  {
    id: 'dubletten',
    bereich: 'mitglieder',
    titel: 'Dubletten zusammenführen',
    orte: ['dubletten'],
    wozu: 'Die Seite „Dubletten“ sucht Personen, die wahrscheinlich doppelt im Bestand sind (gleicher oder ähnlicher Name, Geburtsdatum, IBAN, E-Mail, Anschrift), und stellt je zwei nebeneinander, mit Punkten und Gründen.',
    aufgaben: [
      {
        titel: 'Zwei Einträge zusammenführen',
        schritte: [
          'Die beiden Spalten „Links“ und „Rechts“ vergleichen.',
          '„Zusammenführen: behalte links“ oder „Zusammenführen: behalte rechts“ wählen.',
          'Die Rückfrage mit „Ja, zusammenführen“ bestätigen.',
        ],
      },
      {
        titel: 'Zwei verschiedene Personen',
        schritte: ['„Kein Duplikat“ wählen. Die App merkt sich das und zeigt das Paar nicht mehr.'],
      },
    ],
    gutZuWissen: [
      'Beim Zusammenführen geht nichts verloren: Die Einträge der entfallenden Person werden unter der behaltenen angelegt, die entfallende bleibt markiert im Bestand. Abweichende Werte nennt die Meldung danach.',
    ],
    nochNicht: [
      'Einwilligungen und Widerrufe gehen beim Zusammenführen nicht mit, und Auskunft und Anonymisieren auf der Seite „Datenschutz“ erfassen nur die behaltene Person, nicht die entfallende. Tragen Sie Einwilligungen vorher bei der behaltenen Person nach.',
    ],
    verwandt: ['mitglied', 'datenschutz'],
    stichwoerter: ['doppelt', 'duplikat', 'zusammenführen', 'gleich'],
  },
];
