# 13 – Dokumentablage

Voraussetzung: angemeldet, Beispielverein oder übernommene Sicherung. Seiten „Ablegen“ und „Dokumente“ sind im Bereich „Dokumente“ (sobald in den Baum eingehängt).

## MT-18-01: Dokument ablegen und öffnen
1. Seite „Ablegen“: eine kleine PDF-Datei wählen, im Suchfeld einen Namen eingeben, die Person anklicken, Art „Beitritt“, Datum lassen, „Speichern“.
2. Erwartet: grüne Meldung „… abgelegt“.
3. Seite „Dokumente“: das Dokument steht in der Liste mit Art, Datum, Person und Größe. „Öffnen“ lädt die Datei herunter; der Inhalt ist identisch.

## MT-18-02: Abgelehnte Dateien
1. „Ablegen“: eine Datei über 10 MB wählen → Meldung „zu groß“.
2. Eine `.exe`- oder `.html`-Datei wählen → Meldung „nicht erlaubt“. Nichts wird gespeichert.

## MT-18-03: Umbenennen, Entfernen
1. „Dokumente“: „Umbenennen“, neuen Namen eingeben, „Namen speichern“ → neuer Name in der Liste.
2. „Entfernen“, bestätigen → das Dokument verschwindet; mit Haken „auch entfernte“ erscheint es wieder (grau, „entfernt“).
3. Beim Mitglied (Detail › Verlauf) bzw. im Verlauf bleiben die Änderungen sichtbar.

## MT-18-04: Dokumentarten
1. „Dokumente“ unten: „Protokoll“ eingeben, „Art hinzufügen“ → auf „Ablegen“ im Auswahlfeld „Art“ vorhanden.
2. Dieselbe Art noch einmal (auch klein geschrieben) → Meldung „gibt es schon“.
3. „nicht mehr anbieten“ → die Art fehlt bei „Ablegen“; bestehende Dokumente behalten sie.

## MT-18-05: Importierte SPG-Dokumente
1. Nach dem Einlesen einer SPG-Sicherung: Dokumente aus dem ZIP stehen mit „Inhalt nicht vorhanden (nur Name aus SPG)“ in der Liste, ohne „Öffnen“.

## MT-18-06: Speicherplatz
1. Die Zeile oben auf „Dokumente“ nennt Anzahl und Gesamtgröße der Dateien auf dem Gerät. Ab 500 MB erscheint ein gelber Warnhinweis.
2. Nur mit eigenem Bestand (übernommene Sicherung oder Verein): nach „Entfernen“ erscheint „Inhalt entfernter Dokumente löschen“; nach Bestätigung sinkt die Gesamtgröße, die Einträge im Verlauf bleiben.
3. Beim Beispielverein – auch wenn er erscheint, weil der gespeicherte Bestand nicht lesbar ist – wird der Knopf nie angeboten: die gespeicherten Dateien bleiben unangetastet.

## MT-18-07: Heute angelegte Dokumentart zurückziehen

Die Regel ist automatisch getestet (`tests/logic/dokumente/dokumente.test.ts`). Hier nur die Anzeige.

1. Unter „Dokumentarten“ in das Feld „Neue Dokumentart“ `Nachtart` eintragen und hinzufügen.
   „Nachtart“ steht in der Liste.
2. Bei „Nachtart“ auf „nicht mehr anbieten“ klicken.
   „Nachtart“ verschwindet aus der Liste. Es erscheint **keine** Meldung „gibt es nicht“.
3. `Nachtart` erneut hinzufügen.
   „Nachtart“ steht wieder in der Liste.

## MT-18-08: Ablegen im Verein meldet Erfolg

Nur auf einem Gerät, das zum Verein gehört (Seite „Geräte“, Vereinsserver erreichbar), mit Schreibrecht und Schreibsperre. Automatisch getestet ist, dass das Ergebnis erst nach dem Speichern gelesen wird (`tests/ui/aenderung.test.ts`).

1. Auf der Seite „Dokument ablegen“ eine kleine PDF-Datei wählen.
   Der Dateiname steht neben dem Knopf.
2. Eine Person wählen.
   Die Person ist ausgewählt.
3. Auf „Speichern“ klicken.
   Es erscheint „„…“ abgelegt (… MB).“, **keine** rote Meldung „Die Änderung wurde nicht übernommen …“.
4. Unter „Dokumente“ nach dem Dateinamen suchen.
   Das Dokument steht **einmal** in der Liste.

## MT-18-09: Dieselbe Datei für eine zweite Person ablegen

Automatisch geprüft ist nur, dass das Dateifeld nach dem Speichern neu aufgebaut wird (`tests/ui/runde11Oberflaeche.test.ts`). Hier, dass der Browser das auch so zeigt.

1. Auf der Seite „Dokument ablegen“ eine kleine PDF-Datei wählen, eine Person wählen, „Speichern“.
   Es erscheint „„…“ abgelegt (… MB).“. Das Dateifeld ist danach **leer** („Keine Datei ausgewählt“).
2. Dieselbe PDF-Datei noch einmal wählen.
   Der Dateiname steht wieder neben dem Knopf.
3. Eine andere Person wählen, „Speichern“.
   Es erscheint wieder „… abgelegt …“, **nicht** „Bitte eine Datei wählen.“. Unter „Dokumente“ steht die Datei bei beiden Personen.
