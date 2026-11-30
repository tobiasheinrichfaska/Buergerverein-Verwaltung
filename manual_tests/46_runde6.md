# Nachträge der Prüfrunde 6

Stand 28.11.2026. Nur erfundene Daten (Beispielverein). Voraussetzung wie `42_wiederbefuellen.md`: ein gegründeter
Verein am Testserver mit den Geräten A (Verwalter, anna) und B (berta).

Automatisch getestet und hier nicht wiederholt: welche Dateien „Dokumente“ mit Abgleich zum Löschen anbietet
(nur was auch der vom Verein bestätigte Stand nicht mehr braucht; nichts, solange dieser Stand nicht gelesen ist),
`tests/logic/dokumente/dokumente.test.ts`; nach einem Anonymisieren mit Abgleich bleibt eine Datei, die eine
spätere, noch ausstehende eigene Änderung erneut ablegt (R6-2, `tests/io/freigabeNachAnnahme.test.ts`).

## MT-46-01: „Dokumente“ löscht die Datei eines entfernten Dokuments erst nach der Annahme (R6-1)

1. Auf A einer erfundenen Person ein Dokument mit Datei ablegen und abgleichen lassen.
   Das Dokument steht auf „Dokumente“; die Datei lässt sich öffnen.
2. A vom Netz trennen. Beim Dokument „Entfernen“ anklicken.
   Das Dokument verschwindet aus der Liste; die Statuszeile zeigt eine ausstehende Änderung.
3. Auf „Dokumente“ nach dem Knopf „Inhalt entfernter Dokumente löschen (…)“ sehen.
   **Der Knopf fehlt** (oder zählt dieses Dokument nicht mit): Der Verein hat das Entfernen noch nicht bestätigt.
4. A wieder ans Netz und abgleichen lassen, bis „Meine Änderungen“ das Entfernen als übernommen zeigt.
   Der Knopf „Inhalt entfernter Dokumente löschen (1)“ erscheint (eventuell erst nach einem Wechsel der Seite).
   Anklicken und die Rückfrage bestätigen: „auch entfernte“ ankreuzen, die Datei lässt sich nicht mehr öffnen.
5. Gegenprobe: Schritt 1 bis 2 mit einem zweiten Dokument wiederholen; bevor A wieder ans Netz geht, dasselbe
   Dokument auf B ändern (zum Beispiel umbenennen) und abgleichen, dann A abgleichen.
   Wird das Entfernen abgelehnt oder zum Vorschlag, steht das Dokument wieder in der Liste, **seine Datei lässt sich
   weiter öffnen**, und der Knopf bietet sie nicht an. (Nimmt der Verein das Entfernen trotzdem an, gilt Schritt 4.)
