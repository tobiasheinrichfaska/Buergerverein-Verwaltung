# Manuelle Tests: Einzug (Seite „Einzug“ im Bereich SEPA)

Voraussetzung: App mit dem Beispielverein (oder einem übernommenen Bestand), angemeldet.
Hinweis: Die Vereins-IBAN des Beispielvereins (`DE97999999990000012345`) ist erfunden, besteht aber die Prüfziffer. Im Beispielverein fehlt bei einigen Mitgliedschaften die Zahlart; solange das so ist, gibt es keine Datei (gewollt, siehe MT-22-03). Nicht offensichtlich: Seit Entscheidung 11 (28.11.2026) zählen nur echte Lastschriften als Nutzung eines Mandats; der Beispielverein bringt aus dem SPG-Lauf-Archiv je Mandat die letzte Lastschrift mit, deshalb sind am 19.11.2026 22 Mitgliedschaften einziehbar und nur 8 Mandate stehen unter „Mandat gesperrt: seit 36 Monaten nicht genutzt“.

## MT-22-01: Einzug ansehen

1. Bereich „SEPA“, Seite „Einzug“ öffnen.
2. Stichtag steht auf heute, Vorlauf auf 1, das Ausführungsdatum ist der nächste Bankarbeitstag (Wochenende und Feiertage werden übersprungen).
3. Die Tabelle zeigt je Mitgliedschaft Nummer, Name, Betrag, Sequenz (FRST/RCUR), Mandatsreferenz und eine maskierte IBAN (nur Anfang und Ende sichtbar). Darunter stehen Anzahl und Summe.
4. Vorlauf auf 3 stellen: das Ausführungsdatum rückt weiter. Ein eigenes Datum eintragen, dann „Vorschlag übernehmen“ klicken: der Vorschlag kehrt zurück. Vorlauf „x“ eingeben: eine Fehlermeldung erscheint, nichts bricht ab.
5. Mit der Tab-Taste lassen sich alle Felder und Knöpfe erreichen.

## MT-22-02: Ausgeschlossene verstehen

1. Unter „Nicht eingezogen“ stehen Gruppen mit Anzahl: Warnungen zuerst (Zahlart nicht Lastschrift, Mandat seit 36 Monaten nicht genutzt: neu einholen), dann „Kein offener Betrag“, „Mitgliedschaft nicht aktiv“ und „Ruhende Mandate von Angehörigen“.
2. Eine Gruppe aufklappen: je Eintrag Nummer und Grund in Klartext. Die Summe aller Zahlen plus „Einziehbar“ ergibt die Zahl aller Mandate (nichts fällt still weg).

## MT-22-03: Prüfung und Datei

1. Im Beispielverein nennen die Befunde **keinen** Fehler zur Gläubiger-IBAN, aber „Zahlart fehlt – Datei gesperrt“; „XML-Datei laden“ ist deaktiviert und sagt warum.
2. Unter „Zahlart nachtragen“ für alle genannten Mitgliedschaften eine Zahlart eintragen, zurück zu „Einzug“: die Fehler sind weg, der Knopf ist aktiv.
3. Gegenprobe: Unter „Vereinsdaten“ die IBAN auf `DE02999999990000012345` ändern (falsche Prüfziffer), zurück zu „Einzug“: ein Fehler zur Gläubiger-IBAN erscheint, der Knopf ist wieder deaktiviert. Danach die IBAN auf `DE97999999990000012345` zurückstellen.
4. „XML-Datei laden“: eine Datei `einzug-<Ausführungsdatum>.xml` wird geladen, die Meldung nennt: „Die Datei bei der Sparkasse einreichen und hier ‚Als eingezogen vermerken‘. Die Zahlungen erst nach der Gutschrift aus dem Kontoauszug unter ‚Rückstände‘ einlesen, nicht vorab von Hand buchen.“ Derselbe Text steht fest unter dem Knopf.
5. Die Datei in einem Editor öffnen: Umlaute sind als ae/oe/ue umgeschrieben, die Summe stimmt mit der Seite überein. Dateiversion auf pain.008.001.02 stellen und erneut laden: der Namensraum in der ersten Zeile ändert sich.
6. Eine Minute warten und die Datei noch einmal laden, beide Dateien im Editor vergleichen: `<MsgId>` und `<PmtInfId>` sind verschieden (sie tragen die Uhrzeit des Ladens), Posten und Summe sind gleich. So weist die Bank eine berichtigte Datei desselben Tags nicht als Doppel ab.

## MT-22-04: Der Bestand bleibt unverändert

1. Nach dem Laden die Seite „Rückstände“ öffnen: die Salden sind unverändert (der Download bucht nichts).
2. In einem Fenster, das nur liest (zweiter Reiter), lässt sich die Datei trotzdem laden.

## MT-22-05: Vermerk, der nicht gespeichert werden kann

Nur mit eigenem Bestand ohne Vereinsserver; auslösbar z. B. mit stark begrenztem Speicherkontingent (Entwicklerwerkzeuge).

1. „Als eingezogen vermerken“ wählen und bestätigen, während das Speichern scheitert.
2. Erwartet: rote Meldung „Der Vermerk ist nicht gespeichert und fehlt nach dem Neuladen: …“ und der Hinweis „Nicht auf diesem Gerät gespeichert“, nie „Der Einzug ist als eingezogen vermerkt.“.

## MT-22-06: Stichtag Ziffer für Ziffer tippen

Die Regel ist automatisch getestet (`tests/logic/lastschrift/ausfuehrungVorschlag.test.ts`). Hier nur, wie sich das Datumsfeld des Browsers beim Tippen verhält.

1. Auf „Einzug“ in das Feld „Stichtag / Einreichungstag“ klicken und den Tag `01`, den Monat `01` tippen.
   Die Seite bleibt stehen.
2. Beim Jahr nur die Ziffer `2` tippen.
   Die Seite bleibt stehen (keine leere Seite, kein Fehlerbildschirm). Es erscheint „Der Stichtag ist kein gültiger Tag.“, das Ausführungsdatum ist leer.
3. Die Ziffern `026` dazu tippen, sodass das Jahr `2026` heißt.
   Die Meldung verschwindet, das Ausführungsdatum wird wieder vorgeschlagen und die Liste erscheint.
