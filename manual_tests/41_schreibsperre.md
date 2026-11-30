# Schreibsperre: nur einer schreibt, alle anderen lesen

Stand 21.11.2026 (Beschluss „F′“, `server/README.md` Abschnitt „F′“). Voraussetzung: ein gegründeter Verein (Beispielverein, nur Erfundenes) mit drei Geräten A, B, C an einem Vereinsserver, auf dem die Benutzerrechte **eingeschaltet** sind (`benutzerrechte` in `config.php`). Benutzer **anna** und **bob** mit Schreibrecht, **lena** nur mit Leserecht; A gehört anna, B gehört bob, C gehört lena. Jedes Gerät ist am Server als Benutzer angemeldet. Ohne diese Anmeldung am Server (oder ohne Server) bleibt die App wie bisher: keine Leiste, kein Lesemodus (MT-41-01).

## MT-41-01: Ohne Server und ohne Benutzerrechte bleibt alles wie bisher
1. Ein Gerät ohne Serververbindung (oder gegen einen Server mit ausgeschalteten Benutzerrechten) öffnen. Erwartet: oben keine Leiste „Schreibsperre“, alle Felder sind bearbeitbar, die Seite „Geräte“ zeigt keinen Abschnitt „Offline-Sperre“.

## MT-41-02: Lesemodus und „Schreiben“
1. An A nach dem Anmelden warten, bis oben die Leiste erscheint. Erwartet: „Lesemodus – gerade schreibt niemand. Mit „Schreiben“ kannst Du Änderungen vornehmen.“ Alle Felder und Knöpfe, die etwas ändern, sind gesperrt (Mitglied öffnen: Felder grau); Suchen, Ansehen, Auswertungen gehen.
2. „Schreiben“ wählen. Erwartet: kurz „Die Schreibsperre wird geholt …“, dann „Du schreibst seit …“ und der Knopf „Fertig“; die Felder sind bearbeitbar.
3. Eine Änderung machen (z. B. Telefonnummer eines Mitglieds). Erwartet: sie wird gespeichert und gleich zum Server gesendet („Meine Änderungen“ zeigt „übernommen“).

## MT-41-03: Die anderen lesen
1. Während A schreibt, an B (anna schreibt, bob liest). Erwartet nach höchstens 30 Sekunden: „Lesemodus – anna schreibt gerade seit 14:05.“ (mit der echten Uhrzeit), Felder gesperrt, Knöpfe „Sperre aufheben“, kein „Schreiben“. Die Änderung von A erscheint an B.
2. Oben in der Zeile des Rads steht an B „Lesemodus · anna schreibt“.
3. An B „Schreiben“ versuchen (falls der Knopf nach einer Aktualisierung erscheint). Erwartet: „Die Schreibsperre hat inzwischen jemand anderes.“
4. An C (lena, nur Leserecht) „Schreiben“ wählen, sobald frei. Erwartet: „Du hast am Server kein Schreibrecht.“

## MT-41-04: „Fertig“ gibt zurück
1. An A „Fertig“. Erwartet: „Die Änderungen werden gesendet …“, dann „Die Schreibsperre ist zurückgegeben.“ Leiste wieder „Lesemodus – gerade schreibt niemand“.
2. An B nach höchstens 30 Sekunden: gleiche Leiste mit „Schreiben“. An B „Schreiben“. Erwartet: B holt zuerst alles nach (die Änderung von A ist da), dann „Du schreibst seit …“.
3. Auf dem Server (Verwalter) unter den Vollständen nachsehen: nach dem ersten „Fertig“ des Tages liegt ein Vollstand mit dem heutigen Datum (bei weiteren „Fertig“ am selben Tag erst nach etwa 200 neuen Paketen).

## MT-41-05: Lebenszeichen nur bei Bearbeitung, Ruhe gibt frei
1. An A „Schreiben“, dann nichts tun (nichts tippen, nicht klicken). Erwartet: nach etwa 3 Minuten gibt A die Sperre selbst zurück: „Die Schreibsperre wurde nach einer Weile ohne Eingabe zurückgegeben.“ B sieht „gerade schreibt niemand“.
2. An A erneut „Schreiben“ und regelmäßig tippen (alle halbe Minute etwas eingeben). Erwartet: die Sperre bleibt bei A, B sieht durchgehend „anna schreibt“.
3. Eine Stunde lang weiterarbeiten (oder die Uhr des Servers vorstellen). Erwartet: nach 60 Minuten die Frage „Du schreibst seit über einer Stunde. Möchtest Du weiterschreiben?“ mit „Weiterschreiben“ und „Fertig“. „Weiterschreiben“ lässt die Sperre bei A (die Frage kommt nach einer weiteren Stunde wieder). Bleibt die Frage 3 Minuten unbeantwortet, gibt A die Sperre zurück.

## MT-41-06: Verlorene Sperre – nichts geht verloren
1. An A „Schreiben“ und eine Änderung eingeben, **bevor** sie gesendet ist (A kurz in den Flugmodus, Änderung machen). Den Flugmodus bis über 5 Minuten anlassen. An B „Schreiben“ wählen und B etwas ändern lassen.
2. A wieder online schalten. Erwartet: A zeigt „Die Schreibsperre ist verloren: bob schreibt jetzt. Deine Eingaben sind nicht verloren: sie bleiben als Entwurf auf diesem Gerät …“, Felder gesperrt. Unter „Meine Änderungen“ steht die Eingabe von A weiter als wartend.
3. „Verstanden“. Erwartet: die Meldung verschwindet, die Leiste zeigt „Lesemodus – bob schreibt gerade …“. Nach dem „Fertig“ von B an A „Schreiben“. Erwartet: A holt nach, die wartende Eingabe geht jetzt zum Server (oder erscheint als „braucht Beachtung“, falls sie mit der Änderung von B zusammenstößt) — sie ist nicht verschwunden.

## MT-41-07: Offline-Sperre beantragen
1. An A Seite „Geräte“. Erwartet: ganz unten der Abschnitt „Offline-Sperre“ mit dem Satz „Für eine Offline-Bearbeitung sind 2 Tage vorgesehen. Ab 7 Tagen wird es ein Problem (alle anderen können so lange nicht schreiben). Nach 10 Tagen ohne Verbindung löscht dieses Gerät seine Daten, und Ihre Änderungen sind verloren.“ (genau dieser Wortlaut) und einer Auswahl „Dauer“ (1 bis 7 Tage, „2 Tage (vorgesehen)“ vorausgewählt, mehr als 7 gibt es nicht). Der Abschnitt ist auch im Lesemodus bedienbar.
2. „Offline-Sperre beantragen“ mit 2 Tagen. Erwartet: „Du hast die Offline-Sperre. Du kannst jetzt auch ohne Verbindung arbeiten.“ Stand: „Du arbeitest offline (Offline-Sperre seit …, geplant bis …). Deine Änderungen gehen erst bei „Offline-Sperre zurückgeben“ an den Verein.“ Die Felder sind bearbeitbar.
3. An B und C. Erwartet: „Lesemodus – anna arbeitet offline seit … bis ….“ (Datum und Uhrzeit), Knopf „Sperre aufheben“ nur an B (lena darf nicht: „Dazu brauchst Du das Schreibrecht am Server.“).

## MT-41-08: Offline arbeiten und zurückgeben
1. An A Flugmodus, einige Änderungen machen (Mitglied ändern, neues Mitglied). Erwartet: alles geht, keine Fehlermeldung wegen fehlender Sperre; es wird nichts gesendet (an B ändert sich nichts).
2. A wieder online, auf „Geräte“ „Offline-Sperre zurückgeben“. Erwartet: „Die Änderungen werden hochgeladen …“, dann „Die Offline-Sperre ist zurückgegeben, Deine Änderungen sind beim Verein.“ B sieht die Änderungen und „gerade schreibt niemand“.
3. Ohne Verbindung „Offline-Sperre zurückgeben“ versuchen. Erwartet: „Die Änderungen konnten nicht hochgeladen werden (…). Die Offline-Sperre bleibt, nichts geht verloren.“

## MT-41-09: Erinnerungen während der Offline-Sperre (die Uhr des Servers vorstellen oder den Test mit angepasstem Beginn durchführen)
1. Nach 2 Tagen: „Deine Offline-Sperre dauert länger als vorgesehen (…). Bitte bald zurückgeben.“
2. Nach 7 Tagen: „Seit 7 Tagen offline: Es wird ein Problem – alle anderen können so lange nicht schreiben. …“ (gelb/orange).
3. Nach 8 Tagen: „Achtung: In 2 Tagen löscht sich dieses Gerät, wenn es keine Verbindung zum Server bekommt – nicht übertragene Änderungen sind dann verloren. Bitte sofort verbinden.“ (rot); nach 9 Tagen „In 1 Tag“.
4. Nach 10 Tagen: „Seit 10 Tagen ohne Verbindung: Dieses Gerät löscht seine Daten, nicht übertragene Änderungen sind verloren.“ (Die Löschung selbst ist die Frist des Geräts.)
5. Für die anderen: ist das geplante Ende überschritten, steht „… arbeitet offline seit … bis … – überfällig.“ (orange).

## MT-41-10: Sperre eines anderen aufheben
1. An B bei der Offline-Sperre von A „Sperre aufheben“. Erwartet: eine Rückfrage mit dem Halter, der Dauer und dem geplanten Ende („anna arbeitet offline seit … bis …. Die Sperre besteht schon … Jetzt aufheben? Die Änderungen von anna gehen nicht verloren, kommen aber nur als Vorschläge an …“). „Abbrechen“ ändert nichts.
2. Bestätigen. Erwartet: „Die Sperre von anna ist aufgehoben …“; B kann „Schreiben“.
3. An A nach höchstens 30 Sekunden: „bob hat Deine Offline-Sperre aufgehoben.“ (steht gerade niemand als Halter da: „Jemand hat …“) „Deine Änderungen sind nicht verloren: sie bleiben als Entwurf auf diesem Gerät.“ Felder gesperrt, keine Sendung. „Verstanden“ schließt die Meldung. (Dass der frühere Halter seine Arbeit als Vorschlag einreicht, ist noch nicht in der App: offener Punkt.)
4. Dasselbe bei einer Online-Sperre (A „Schreiben“, B „Sperre aufheben“): die Rückfrage nennt „anna schreibt seit … (… Minuten)“.

## MT-41-11: Vollstand bei fremder Offline-Sperre
1. Solange A die Offline-Sperre hält und seit dem letzten Vollstand neue Pakete da sind (oder ein Tag vergangen ist), legt B (mit Schreibrecht) von selbst einen Vollstand ab, ohne eigene Sperre; auf dem Server erscheint er mit dem Datum des Tages. Es gibt dafür keine Meldung. Höchstens alle 6 Stunden ein Versuch.

## MT-41-12: Tastatur
1. Mit der Tabulatortaste durch die Leiste und den Abschnitt „Offline-Sperre“: alle Knöpfe und die Auswahl „Dauer“ sind erreichbar und mit Eingabetaste/Leertaste bedienbar; Meldungen werden vom Screenreader vorgelesen („Schreibsperre“, Fehler als Hinweis mit Warnrolle).

## MT-41-13: „Fertig“, wenn das Hochladen abgebrochen ist

Die Regel ist automatisch getestet (`tests/io/sperre.test.ts`, SRV-7). Nur mit Server und zwei Benutzern.

1. Benutzer A hat die Schreibsperre und ändert etwas; Benutzer B hebt die Sperre von A auf, bevor A hochlädt.
   A sieht, dass die Sperre verloren ist.
2. A klickt „Fertig“.
   A sieht **nicht** „Die Schreibsperre ist zurückgegeben“ oder „Deine Änderungen sind beim Verein“, sondern dass die Änderungen noch auf diesem Gerät sind.
