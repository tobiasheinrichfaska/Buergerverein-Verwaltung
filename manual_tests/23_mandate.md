# 23 – Mandate

Voraussetzung: Beispielverein (Werkseinstellung) oder ein übernommener Bestand. Die Seite „Mandate“ ändert nur zwei
Dinge: „Mandat beenden“ und „Markierung aufheben“ (MT-23-04). Nicht offensichtlich: Seit 28.11.2026 zählen nur echte
Lastschriften als Nutzung (Entscheidung 11, GLD-14). Der Beispielverein bringt aus dem SPG-Lauf-Archiv je Mandat
die letzte Lastschrift mit (Spalte „Letzte Nutzung“); am 19.11.2026 zeigen die Zähler 63 „Aktiv“, 7 „Ruht“ und 27
„Verfallen“ (davon nur 8 bei Mitgliedschaften, die gerade eingezogen würden; die übrigen gehören zu ausgetretenen
Mitgliedern oder Mitgliedschaften ohne offenen Betrag).

## MT-23-01: – Liste, Zähler und Suche

1. Seite „Mandate“ öffnen.
2. Erwartet: je Mandat eine Zeile mit Mitgliedsnummer, Zahler, Referenz, Datum, IBAN, Erst/Folge, letzter Nutzung
   und Status; darüber die Zähler je Status (Summe = Zahl der Zeilen bei „Alle“).
3. Im Feld „Suche“ eine Referenz in anderer Groß-/Kleinschreibung eintippen: nur die Treffer bleiben. Einen Namen
   mit Umlaut ohne Umlaut (ae statt ä) eintippen: er wird gefunden.
4. „IBAN maskieren“ anhaken: nur die ersten und letzten vier Zeichen der IBAN sind sichtbar.

## MT-23-02: – Status und Filter

1. Unter „Status“ nacheinander „Ruht“, „Verfallen“, „Ohne IBAN“ wählen.
2. Erwartet: nur Mandate dieses Status; die Zahl in der Auswahl stimmt mit der Zahl der Zeilen überein.
3. Der Hinweistext oben erklärt jeden Status in einfachen Worten; ein „verfallenes“ Mandat ist seit 36 Monaten ungenutzt.
4. „Mitglied öffnen“ öffnet das Mitglied des Zahlers; „← Zurück“ führt zur Liste mit derselben Suche und demselben
   Filter. Den Knopf gibt es nur, wenn der angemeldete Benutzer „Mitglieder“ lesen darf (MT-30-12).

## MT-23-03: – Warnungen und CSV

1. Unten die beiden Listen prüfen: „Mitglieder mit Zahlart ‚s‘ ohne Mandat“ und „Mandate bei Zahlart ungleich ‚s‘“.
   Erwartet: jede Zeile nennt Nummer, Zahler und die Zahlart; nichts wird eingezogen oder geändert.
2. „CSV herunterladen“: die Datei `mandate-JJJJ-MM-TT.csv` enthält die gerade gezeigten Zeilen (Suche und Filter
   gelten), Trennzeichen Semikolon, in Excel erscheinen Umlaute richtig.

## MT-23-04: Mandat beenden und Markierung aufheben

Die Regeln sind automatisch getestet (`tests/logic/lastschrift/mandatsnutzung.test.ts`). Hier nur die Bedienung.

1. Bei einem aktiven Mandat „Mandat beenden“ drücken, in der Rückfrage „Abbrechen“.
   Nichts ändert sich.
2. Erneut drücken und bestätigen.
   Meldung „Mandat … beendet.“; die Zeile zeigt den Status „Beendet“ und „beendet ab <heute>“; der Knopf ist weg.
3. Seite „Einzug“ öffnen.
   Die Mitgliedschaft steht unter „Nicht eingezogen“ › „Mandat beendet“ (oder wird über ein älteres gültiges Mandat
   eingezogen, dann mit dem Hinweis „das ältere Mandat wird genommen“).
4. Nach MT-27-12 (Rücklastschrift gebucht) die Seite „Mandate“ öffnen.
   Das Mandat zeigt „Rücklastschrift (markiert, wird nicht eingezogen)“ und „Rücklastschrift am …“ mit dem Knopf
   „Markierung aufheben“.
5. „Markierung aufheben“ drücken und bestätigen.
   Meldung „Markierung aufgehoben: das Mandat wird wieder eingezogen.“; Status wieder „Aktiv“ (oder „Verfallen“).
6. Mit einem Benutzer ohne Schreibrecht für „Mandate“ oder in einem nur lesenden zweiten Reiter öffnen.
   Die beiden Knöpfe sind nicht bedienbar.
