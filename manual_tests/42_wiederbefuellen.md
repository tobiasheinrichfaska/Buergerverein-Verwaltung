# Wiederbefüllen nach dem Löschen, Schlüssel auf dem Server, Vorschläge nach einer aufgehobenen Offline-Sperre

Stand 21.11.2026 (Weg F′, „Frist von 10 Tagen: löschen, nicht sperren“). Voraussetzung wie `34_abgleich.md`: ein gegründeter Verein am echten PHP-Server (`server/README.md`) mit zwei gekoppelten Geräten A (Verwalter) und B, nur erfundene Daten (Beispielverein). Fassung mit `VITE_SPERRE=an`. Die Zeiten werden von Hand gesetzt (Schlüssel `geraet:letzterKontakt` in der IndexedDB `bv-ablage`, siehe `31_sperre.md`).

## MT-42-01: Benutzer mit Schlüssel am Server anlegen

1. Auf A („Benutzer“, mit dem Recht „Benutzer und Rechte verwalten“) „Benutzer im Verein anlegen“: Kennung „berta“, Anzeigename „Berta“, Start-Passphrase mit mindestens 10 Zeichen, „Deine eigene Passphrase“ (die des angemeldeten Verwalters), „Darf am Vereinsserver schreiben“ angekreuzt, „Anlegen“. Erwartet: „Benutzer „berta“ ist im Verein angelegt. Auch am Vereinsserver angelegt (Anmeldung und Schlüssel hinterlegt).“
2. Dieselbe Kennung noch einmal anlegen. Erwartet: „Benutzer berta gibt es schon.“ (der Verein lehnt ab).
3. Start-Passphrase leer lassen und „carl“ anlegen. Erwartet: „… angelegt. Ohne Start-Passphrase gibt es keine Anmeldung am Vereinsserver; der Benutzer legt sie auf seinem Gerät fest.“
4. Den Server abschalten (oder das Netz trennen) und „dora“ mit Start-Passphrase (und der eigenen Passphrase) anlegen. Erwartet: „… ist im Verein angelegt. Am Vereinsserver nicht angelegt: Der Vereinsserver ist nicht erreichbar. Lokal ist alles in Ordnung; „Am Vereinsserver nachholen“ holt es später nach.“ Der Benutzer ist im Verein und auf diesem Gerät angelegt.
5. Server wieder erreichbar machen, unter „Am Vereinsserver nachholen“ „dora“ und die Start-Passphrase eingeben, „Nachholen“. Erwartet: „„dora“: Auch am Vereinsserver angelegt …“
6. Als Berta anmelden (Start-Passphrase), die Passphrase ändern (neue Passphrase zweimal). Erwartet: Die App öffnet sich, oben steht ein Kasten „Passphrase geändert. Auch am Vereinsserver geändert (Anmeldung und Schlüssel).“ mit dem Knopf „Verstanden“; er bleibt, bis „Verstanden“ gedrückt ist (UI-10). Ohne Server (nicht erreichbar): derselbe Kasten mit „Passphrase geändert. Am Vereinsserver nicht geändert: …“; lokal gilt die neue Passphrase, am Server noch die alte (bis zur nächsten Änderung mit Server).

## MT-42-02: Die Frist löscht, das Gerät füllt sich nach der Anmeldung neu

1. Auf B ein paar Mitglieder ansehen, sich merken, wie viele es sind. B abmelden. Den letzten Kontakt von B auf vor 10 Tagen setzen und B für den Server unerreichbar machen (Flugmodus), die App neu laden.
   - **Danach:** Seite „Daten gelöscht“ mit „Die Daten dieses Geräts wurden gelöscht, weil es zu lange keinen Kontakt zum Server hatte.“, „Bitte anmelden, dann holt es sich den Stand neu.“ und einer Anmeldung. Keine Sperrseite.
2. Flugmodus aus. Benutzername „berta“ und eine **falsche** Passphrase, „Anmelden und Stand holen“.
   - **Danach:** „Benutzername oder Passphrase stimmt nicht.“; die Seite bleibt, es wird nichts weiter gelöscht, der Server hat das Gerät nicht gesperrt.
3. Benutzername „berta“ und die richtige Passphrase.
   - **Danach:** Die Anzeige nennt „Melde am Vereinsserver an …“, „Richte den Schlüsselbund ein …“, „Hole den Stand vom Server …“; danach erscheint die Anmeldung der App. Mit „berta“ und derselben Passphrase anmelden: die Mitglieder sind wieder da (gleiche Zahl wie vorher, plus was A inzwischen geändert hat). Auf der Seite „Geräte“ steht B weiter als aktives Gerät mit frischem Kontakt.
4. Ein Mitglied auf B ändern und abgleichen. Erwartet: die Änderung kommt bei A an (B schreibt wieder ganz normal; seine Nummern laufen weiter).
5. Die Uhr von B zurückstellen und neu laden (oder den Kontakt wieder auf vor 10 Tagen setzen). Erwartet: dieselbe Seite „Daten gelöscht“, bei der Uhr mit „… weil die Uhr des Geräts zurückgestellt wurde.“; Anmelden holt den Stand wieder.
6. A sperrt B in der Geräteübersicht, während B die Seite „Daten gelöscht“ zeigt; auf B anmelden. Erwartet: „Dieses Gerät ist vom Verein gesperrt.“ und nach dem Neuladen die Sperrseite „Dieses Gerät ist gesperrt“; es werden keine Daten geholt.

## MT-42-03: Anmeldung in Sonderfällen

1. Ein Benutzer, der am Server ohne Schlüssel angelegt wurde (z. B. „carl“ aus MT-42-01 Schritt 3): Anmelden auf dem gelöschten Gerät. Erwartet: „Benutzername oder Passphrase stimmt nicht.“ (der Server kennt „carl“ nicht).
2. Ein Benutzer, den der Server kennt, dessen Eintrag aber nur einen Datenschlüssel und keinen Vereinszugang enthält (Fassung vor der Hinterlegung): Erwartet: „… enthält keinen Vereinszugang. Ein Verwalter muss die Passphrase ändern lassen …“
3. Auf dem Server fehlen die ältesten Pakete und es gibt keinen von zwei Geräten bestätigten Vollstand. Der Server löscht seit 27.11.2026 keine Pakete mehr; der Fall entsteht nur noch mit einer eingespielten Teilsicherung der Datenbank und ist sonst nur durch `tests/io/wiederbefuellen.test.ts` abgedeckt. Erwartet: „Auf dem Server fehlt ein bestätigter Vollstand, und die ältesten Pakete sind gelöscht. Ein anderes Gerät muss zuerst einen Vollstand sichern.“ (A: „Sicherung“, B oder ein anderes Gerät: „Marke bestätigen“ auf „Vorschläge“.)
4. Ein weiterer Benutzer des gelöschten Geräts (nicht der, der sich angemeldet hat) kann sich danach auf diesem Gerät nicht anmelden; ein Verwalter legt ihn dort neu an (Seite „Benutzer“), sein Konto am Server bleibt bestehen.
5. Ein neues Gerät (nie Daten) braucht weiter die Einladung des Verwalters (Seite „Geräte“); erst danach kann es sich so anmelden.

## MT-42-04: Vorschläge nach dem Aufheben einer Offline-Sperre

Voraussetzung: die Offline-Sperre ist eingebaut (anderer Arbeitsstand); ohne sie nur durch `tests/io/vorschlaege.integration.test.ts` abgedeckt.

1. B beantragt die Offline-Sperre und arbeitet offline: Nachname und Vorname eines Mitglieds ändern (zwei Änderungen unter „Meine Änderungen“: „gesendet“, noch nicht übermittelt).
2. A (Schreibrecht) hebt die Sperre auf (Rückfrage mit Halter und Dauer).
3. B kommt wieder ins Netz. Erwartet: B gibt die Änderungen nicht als Pakete ab, sondern als Vorschläge; unter „Meine Änderungen“ stehen sie als „Vorschlag“ („Als Vorschlag abgegeben: die Offline-Sperre wurde aufgehoben.“); die Ansicht von B zeigt wieder den Stand des Vereins (die Änderungen sind dort noch nicht gültig).
4. Auf A die Seite „Vorschläge“ öffnen. Erwartet: „Vorschläge vom Server holen“ läuft einmal von selbst; Meldung „2 Vorschläge vom Server übernommen (sie stehen unten in der Liste).“ Unten zwei offene Vorschläge (Nachname, Vorname) mit Grund „Offline-Änderung einer aufgehobenen Sperre: von … (Gerät …), 2 Änderungen“.
5. Beim Nachnamen aufklappen. Erwartet: „vorher“, „jetzt“ und „vorgeschlagen“ nebeneinander; „Übernehmen“ ist möglich (nicht nur als Ganzes). Nachnamen übernehmen, Vornamen verwerfen. Erwartet: nach dem Abgleich zeigen A und B den neuen Nachnamen, den alten Vornamen; „offen“ steht auf 0.
6. „Vorschläge vom Server holen“ noch einmal. Erwartet: „Der Server hat keine neuen Vorschläge.“; nichts doppelt.
7. Auf B eine weitere Änderung machen und abgleichen. Erwartet: sie kommt bei A an (die Nummern von B laufen weiter, keine Lücke).
8. Ein Leser (nur Leserecht am Server, z. B. ohne Schreibrecht) öffnet „Vorschläge“. Erwartet: kein Knopf „Vorschläge vom Server holen“ oder eine ruhige Meldung; keine Fehlermeldung in Rot beim Öffnen.

## MT-42-05: Gerät lag zurück, der Server hat einen Vollstand angelegt (Pakete bleiben)

Voraussetzung: Testserver mit `benutzerrechte => true` (nur dann räumt er auf), A und B auf demselben Stand, nur erfundene Daten.

1. Auf B das Netz trennen.
2. Auf A ein neues Mitglied anlegen und abgleichen.
3. Auf A auf der Seite „Sicherung“ „Vollstand sichern“ anklicken.
   - **Danach:** Der Vollstand ist abgelegt. Der Server löscht dabei **keine** Pakete, auch nicht beim ersten Vollstand (er kann nicht wissen, ob B sie schon hat).
4. Auf B das Netz wieder anschließen und auf der Seite „Geräte“ „Jetzt abgleichen“ anklicken.
   - **Danach:** Kein „Abgleich gestört“. Das neue Mitglied von A ist auf B zu sehen.

Die Meldung „Dieses Gerät kann nicht weiter abgleichen. Der Vereinsserver hat Änderungen schon gelöscht, die diesem Gerät noch fehlen …“ erscheint nur noch, wenn am Server Pakete fehlen (eingespielte Teilsicherung); dafür gibt es `tests/io/abgleich/standFehlt.test.ts`.

## MT-42-06: Wiederbefüllen, wenn nicht alles ankommt

Voraussetzung: A hat den Vereinsschlüssel zweimal gewechselt (Seite „Geräte“, „Vereinsschlüssel jetzt wechseln“, jeweils abgleichen und danach ein Mitglied ändern und abgleichen). B wurde erst **danach** neu gekoppelt und hat abgeglichen. Auf B gelten die Daten als gelöscht (wie MT-42-02 Schritt 1).

1. Auf B Benutzername und richtige Passphrase, „Anmelden und Stand holen“.
   - **Danach:** Die Seite „Daten gelöscht“ bleibt und zeigt „Der Stand ist nicht vollständig angekommen, das Wiederbefüllen ist nicht gelungen. Ab Änderung … fehlt diesem Gerät der Vereinsschlüssel der Epoche 1. …“. Es erscheint **nicht** die Anmeldung der App. (Dass dieses Gerät den alten Schlüssel nicht bekommt, ist ein offener Punkt.)
