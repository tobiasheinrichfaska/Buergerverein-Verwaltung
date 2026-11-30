# Manuelle Tests: Vorabankündigung (Abschnitt auf der Seite „Einzug“)

Voraussetzung: App mit dem Beispielverein (oder einem übernommenen Bestand), angemeldet. Die App versendet nichts: sie schreibt die Texte und zeigt den Weg (E-Mail oder Brief).

## MT-26-01: Frist und Liste

1. Bereich „SEPA“, Seite „Einzug“ öffnen. Unter der Tabelle der einziehbaren Mitgliedschaften steht der Abschnitt „Vorabankündigung“.
2. Er nennt den spätesten Versandtag: 14 Tage vor dem Ausführungsdatum (Standard). Ein anderes Ausführungsdatum eintragen: der Versandtag wandert mit.
3. Die Zahlen „E-Mail: n · Brief: m“ ergeben zusammen die Zahl der einziehbaren Mitgliedschaften. Die Liste zeigt je Mitglied den Weg und, wenn vorhanden, die E-Mail-Adresse. Mitglieder ohne gültige Adresse stehen als „Brief“.

## MT-26-01a: Eine eingetragene E-Mail-Adresse wird gefunden

Voraussetzung: Ein einziehbares Mitglied, bei dem Kontoinhaber und Zahler keine E-Mail-Adresse haben.

1. Auf der Seite „Einzug“ in der Tabelle „Ankündigung je Mitglied“ die Zeile des Mitglieds suchen.
   Der Weg ist „Brief“.
2. Beim Mitglied (Kontoinhaber) einen Kontakt der Art „E-Mail“ mit einer gültigen Adresse anlegen.
   Der Kontakt steht beim Mitglied.
3. Zurück zur Seite „Einzug“.
   Die Zeile des Mitglieds zeigt jetzt den Weg „E-Mail“ und die Adresse, „E-Mail-Adressen kopieren“ ist aktiv.

## MT-26-02: Frist überschritten

1. Das Ausführungsdatum auf einen Tag in den nächsten 10 Tagen stellen.
2. Eine rote Warnung sagt, dass der späteste Versandtag schon vorbei ist (Ausführungsdatum später wählen oder eine kürzere Frist vereinbart haben).
3. Ein Ausführungsdatum mindestens 14 Tage in der Zukunft wählen: die Warnung verschwindet.

## MT-26-03: Frist einstellen

1. Seite „Einstellungen“: „Vorabankündigung des Einzugs“ auf 5 stellen (erlaubt sind 1 bis 14; 0 und 15 werden mit einer Meldung abgelehnt).
2. Zurück zu „Einzug“: der Abschnitt nennt „5 Tage“, der Versandtag liegt 5 Tage vor der Ausführung, die Warnung aus MT-26-02 entfällt für nahe Termine.

## MT-26-04: Kopieren

1. „Texte kopieren“ klicken, in einen Editor einfügen: je Mitglied steht eine Zeile „Name <E-Mail oder Brief>“ und der Text, getrennt durch eine Linie. Der Text beginnt mit „Guten Tag <Name>“ und nennt Betrag, Ausführungsdatum, Mandatsreferenz, Gläubiger-ID, die IBAN nur maskiert (Anfang und Ende) und den Verwendungszweck „Mitgliedsbeitrag <Nummer>“.
2. „E-Mail-Adressen kopieren“ klicken, einfügen: nur die Adressen, durch „; “ getrennt, keine Briefe. Gibt es keine Adresse, ist der Knopf deaktiviert.
3. Der Bestand ändert sich durch das Kopieren nicht.

## MT-26-05: Hinweise

1. Der Abschnitt weist darauf hin, dass die 14 Tage nach Vereinbarung kürzbar sind, dass bei gleichbleibendem Beitrag eine einmalige Ankündigung des Rhythmus genügt und dass nicht belegt ist, ob die Sparkasse die Ankündigung auf dem Kontoauszug unterstützt (der Verein klärt das).
