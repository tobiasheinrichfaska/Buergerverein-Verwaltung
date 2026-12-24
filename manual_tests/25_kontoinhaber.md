# 25 Kontoinhaber und Zahlerwechsel

Voraussetzung: Beispielverein, angemeldet. Nur erfundene Daten.

## MT-25-01: Kontoinhaber erfassen

1. Ein Mitglied mit Bankverbindung öffnen (Mitglieder, Name antippen).
2. Bei der Bankverbindung stehen die Felder „Konto lautet auf“ und „Name des Kontoinhabers“, beide leer (der SPG-Import füllt sie nicht).
3. „Konto lautet auf“: „Ändern / Verlauf“, neuen Wert „Mitglied und Partner“ ab heute speichern. Erwartet: Wert erscheint, im Verlauf steht die Änderung.
4. Den Wert „Nachbar“ eingeben. Erwartet: Hinweis, dass nur „Mitglied“, „Mitglied und Partner“, „Partner“, „anderer“ erlaubt sind.
5. „anderer“ speichern und bei „Name des Kontoinhabers“ einen Namen eintragen.

## MT-25-01a: Anderer Kontoinhaber im Einzug

Voraussetzung: MT-25-01 ist gemacht (Konto lautet auf „anderer“, Name des Kontoinhabers eingetragen), das Mitglied
hat Zahlart „s“, ein gültiges Mandat und einen offenen Betrag.

1. Bereich „SEPA“, Seite „Einzug“ öffnen.
   In der Tabelle „Einziehbare Mitgliedschaften“ steht beim Mitglied der eingetragene Kontoinhaber als Name, nicht das Mitglied.
2. In „Ankündigung je Mitglied“ auf „Texte kopieren“ klicken und in einen Editor einfügen.
   Der Text des Mitglieds beginnt mit „Guten Tag <Kontoinhaber>“.
3. Beim Mitglied den „Name des Kontoinhabers“ wieder leeren und zur Seite „Einzug“ zurück.
   Das Mitglied steht unter „Nicht eingezogen“ › „Name des Kontoinhabers fehlt“ mit dem Grund „Das Konto lautet auf einen anderen, sein Name fehlt …“.
4. Reiter „Mahnlauf“ der Seite „Läufe“ öffnen (das Mitglied hat einen offenen Betrag).
   Beim Mitglied steht nicht „bitte den Einzug abwarten“; es lässt sich zum Mahnen auswählen.

## MT-25-01b: Partnerkonto im Einzug

Voraussetzung: wie MT-25-01a.

1. „Konto lautet auf“ auf „Partner“ ändern und als „Name des Kontoinhabers“ „Paul Partner“ eintragen, Seite „Einzug“.
   Der Name in der Tabelle und in der Ankündigung ist „Paul Partner“ (Entscheidung 10, GLD-12).
2. Den Namen des Kontoinhabers leeren.
   Das Mitglied steht unter „Name des Kontoinhabers fehlt“ mit „Das Konto lautet auf den Partner, sein Name fehlt …“.
3. „Konto lautet auf“ auf „Mitglied und Partner“ ändern, Name leer lassen.
   Eingezogen wird mit dem Namen des Mitglieds; mit eingetragenem Namen steht dieser in der Tabelle.

## MT-25-02: Zahlerwechsel mit Bestätigung

1. Eine Familie mit Mandat öffnen, beim Hauptmitglied „Familie“ > „Hauptmitglied wechseln …“.
2. Neues Hauptmitglied wählen. Erwartet: Text „Das Konto lautet auf <A>. Bestätigen: Konto lautet auch auf <B> / neues Mandat wird eingeholt“ mit zwei Auswahlpunkten; „Ausführen“ ist gesperrt, bis einer gewählt ist.
3. „Neues Mandat wird eingeholt“ wählen, „Ausführen“. Erwartet: Wechsel erfolgt; bei der Mitgliedschaft steht „Vermerk zum Zahlerwechsel“ mit dem Wert ab dem gewählten Tag.
4. Dasselbe mit „Hauptmitglied tritt aus …“ wiederholen. Erwartet: gleiche Abfrage und gleicher Vermerk.
5. Familie ohne Mandat: keine Abfrage, kein Vermerk.
