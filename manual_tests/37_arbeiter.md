# Großer Verein: Rechenarbeit im Hintergrund

Stand 21.11.2026. Das Gründen, das Einspielen der Pakete, der Vollstand und das Einlesen einer SPG-Sicherung rechnen in einem Web-Worker (`docs/ergebnisse/abgleich-verdrahtung.md`, Kapitel „Arbeiter“). Voraussetzung wie `33_server.md`: ein laufender Testserver mit Einrichtungscode, die gebaute Seite unter derselben Herkunft. Nur Erfundenes verwenden (Beispielverein). Ein neueres Gerät mit Chrome, Edge, Firefox oder Safari; für MT-37-04 zusätzlich einen Browser, in dem Web-Worker abgeschaltet sind (oder ältere Geräte).

## MT-37-01: Großen Verein gründen, die Oberfläche bleibt bedienbar
1. An Gerät A den Beispielverein übernehmen (Seite „Übernahme › Import“, „In die App übernehmen“; nur in einer Fassung mit Importmodul). Während des Einlesens die Seite ansehen. Erwartet: das Einlesen friert die Seite nicht ein (Scrollen und Tippen gehen).
2. Auf „Geräte“ mit dem Server verbinden (Einrichtungscode), Name „Gerät A“, Haken setzen, „Verein gründen“ anklicken.
3. Währenddessen die Seite scrollen, zwischen den Rädern wechseln, in ein Textfeld tippen. Erwartet: alles reagiert ohne spürbare Pause (kein Ruckeln über etwa eine Fünftelsekunde); die Eingaben erscheinen sofort.
4. Erwartet am Ende: „Der Verein ist gegründet …“, die Kopfzeile zeigt „Stand 1 · abgeglichen …“, die Mitgliederliste zeigt dieselben Mitglieder wie vor dem Gründen.

## MT-37-02: Fortschritt wird angezeigt
1. Beim Gründen (MT-37-01) unter dem Knopf „Verein gründen“ ansehen. Erwartet: eine Zeile „Gründen: Teil x von y“ mit einer kurzen Erklärung (z. B. „Vorgang bauen und prüfen“), sie zählt hoch und verschwindet am Ende.
2. Danach beim ersten Abgleich die Kopfzeile ansehen. Erwartet: statt „gleicht ab …“ zeitweise „Pakete öffnen: Teil x von y“ bzw. „Änderungen anwenden: Teil x von y“; danach wieder „Stand 1 · abgeglichen …“. Auf der Seite „Geräte“ steht dazu der Satz, dass das im Hintergrund läuft und die Seite bedienbar bleibt.
3. Ein zweites Gerät B koppeln (MT-35-01) und dort „Jetzt abgleichen“. Erwartet: B zeigt dieselben Fortschrittszeilen, die Seite bleibt bedienbar, am Ende zeigt B denselben Bestand und auf „Vorschläge“ denselben Prüfwert wie A.

## MT-37-03: Sperre und Abmelden während der Arbeit
1. Auf B „Jetzt abgleichen“ anklicken und **sofort** bei A das Gerät B sperren (Seite „Geräte“, „Sperren“) bzw. an B abmelden.
2. Erwartet bei Abmelden: die Anmeldeseite erscheint, keine Fehlerseite; nach dem erneuten Anmelden läuft der Abgleich normal weiter (nichts ist halb gespeichert; der Stand ist der letzte vollständige).
3. Erwartet bei der Sperre: B löscht seine Daten wie in `31_sperre.md`; in den Entwicklerwerkzeugen (Reiter „Quellen“/„Threads“) läuft kein Worker mehr. Es bleiben keine Reste der Rechenarbeit (kein Vereinsschlüssel im Speicher des Arbeiters: er wird nur für die Dauer einer Aufgabe übergeben und mit dem Abmelden beendet).

## MT-37-04: Ohne Worker (Rückfall)
1. Einen Browser verwenden, in dem Web-Worker nicht zur Verfügung stehen (oder in den Entwicklerwerkzeugen `window.Worker = undefined` vor dem Laden setzen), und MT-37-01 wiederholen.
2. Erwartet: alles funktioniert mit demselben Ergebnis (gleicher Stand, gleiche Mitgliederzahl, gleicher Prüfwert beim Vergleich mit einem zweiten Gerät). Die Seite reagiert in dieser Zeit nicht (Hinweis unter „Verein gründen“); es erscheint keine Fehlermeldung.

## MT-37-05: Sehr großer Verein
1. Einen Verein mit rund 500 Mitgliedern (erfundene Sicherung) gründen und einen Beitragslauf für alle buchen.
2. Erwartet: Gründen und Abgleichen laufen im Hintergrund wie oben. Der Beitragslauf selbst (Beitragslauf berechnen und buchen) braucht noch etwa 1,5 bis 2 Sekunden im Vordergrund; das ist bekannt (siehe „Grenzen“ im Kapitel „Arbeiter“).
