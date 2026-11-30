# Nachträge der Prüfrunde 5

Stand 28.11.2026. Nur erfundene Daten (Beispielverein). Wo der Abgleich gebraucht wird, Voraussetzung wie
`42_wiederbefuellen.md`: ein gegründeter Verein am Testserver mit den Geräten A (Verwalter, anna) und B (berta).

Automatisch getestet und hier nicht wiederholt: das Abtrennen mit einer beendeten oder schon geänderten
Mandatsreferenz und ein Abtrennen in der Zukunft ohne doppelte Referenz (R5A-1 bis R5A-3,
`tests/logic/modell/familie-runde4.test.ts`), die Auskunft eines früheren Zahlers ohne Daten des späteren Zahlers
(R5A-4, `tests/logic/datenschutz/runde4.test.ts`), der Verlauf im Mitglied mit nur einem Hinweis auf ältere
Einträge (R5A-6, `tests/ui/runde5Oberflaeche.test.ts`), die Meldung nach einem gescheiterten Speichern, wenn eine
spätere Änderung sie nicht enthält (R5B-4, `tests/ui/aenderungRuecknahme.test.ts`), ein Speichern, bei dem nur das
Aufräumen alter Blöcke scheitert (R5B-5, `tests/io/ablage-segmente.test.ts`).

## MT-45-01: Anonymisieren mit Abgleich gibt die Dateien erst nach der Annahme frei (R5B-1)

1. Auf A einer erfundenen Person mit Austritt vor der Frist ein Dokument mit Datei ablegen und abgleichen.
   Auf „Dokumente“ lässt sich die Datei auf A öffnen.
2. A vom Netz trennen. Auf „Datenschutz“ bei der Person „Anonymisieren …“, dann „Ja, anonymisieren“.
   Grün: „Anonymisiert (…)“. Die Statuszeile zeigt eine ausstehende Änderung.
3. Auf „Dokumente“ „Mit entfernten“ zeigen und die Datei des Dokuments öffnen.
   **Die Datei öffnet sich noch**: Solange der Verein die Änderung nicht angenommen hat, bleibt sie auf dem Gerät.
4. A wieder ans Netz und abgleichen lassen, bis „Meine Änderungen“ die Anonymisierung als übernommen zeigt.
   Die Datei lässt sich danach nicht mehr öffnen (sie ist freigegeben).
5. Gegenprobe: Schritt 1 bis 2 mit einer zweiten Person wiederholen, vor dem Abgleich aber auf B dieselbe Person
   ändern und abgleichen, dann A abgleichen.
   Die Anonymisierung wird abgelehnt oder zum Vorschlag; die Person steht wieder da und **ihre Datei öffnet sich
   weiter**.

## MT-45-02: Keine falsche Meldung über fehlende Dateien nach dem Aufräumen (R5B-2)

1. Auf einem Gerät ohne Abgleich ein Dokument mit Datei ablegen, es dann auf „Dokumente“ entfernen und dort
   aufräumen (Inhalt entfernter Dokumente löschen).
2. „Ich › Sicherung“, Passphrase zweimal, „Dokumentdateien mitsichern“ angehakt, „Sicherung speichern (Datei)“.
   Gespeichert, **ohne** die gelbe Zeile „… haben ihre Datei nicht auf diesem Gerät: sie fehlen in der Sicherung.“
   Fehlt die Datei eines Dokuments, das noch gilt (MT-44-06 Schritt 1), erscheint die Zeile weiterhin.

## MT-45-03: Der Hinweis zur Start-Passphrase gilt nur für seinen Benutzer (R5A-5)

1. Auf A (mit Server) einen Benutzer carl mit Start-Passphrase anlegen. Das Netz trennen, als carl anmelden und die
   Start-Passphrase ändern.
   Oben steht „Passphrase geändert. … nicht geändert …“ mit dem Knopf „Verstanden“.
2. Ohne „Verstanden“ anzuklicken abmelden und als anna anmelden.
   Der Hinweis erscheint bei anna **nicht**.
3. Abmelden und wieder als carl anmelden.
   Der Hinweis erscheint wieder, denn er gilt carl, bis er „Verstanden“ anklickt (nach einem Neuladen der Seite ist
   er weg; „Neue Passphrase am Vereinsserver nachholen“ auf „Benutzer“ bleibt der Weg).

## MT-45-04: Ein abgebrochenes Wiederbefüllen wird nach der Frist wieder gelöscht (R5B-3)

Fassung mit `VITE_SPERRE=an`. Die Uhr des Geräts wird verstellt; danach zurückstellen.

1. B wie in MT-42-02 Schritt 1 löschen lassen, dann „Anmelden und Stand holen“ anklicken und den Tab schließen,
   sobald „Hole den Stand vom Server …“ erscheint.
   Beim nächsten Öffnen erscheint wieder die Seite „Daten gelöscht“.
2. B vom Netz trennen und die Uhr 11 Tage vorstellen, die App öffnen und eine Minute warten.
   Die Seite „Daten gelöscht“ bleibt; in den Entwicklerwerkzeugen (Anwendung › IndexedDB) liegen keine
   verschlüsselten Bestandsblöcke mehr. **Ohne diese Korrektur blieben die Vereinsdaten unbegrenzt liegen.**
3. Uhr zurückstellen, B ans Netz, „Anmelden und Stand holen“ bis zum Ende.
   Das Gerät füllt sich neu.
