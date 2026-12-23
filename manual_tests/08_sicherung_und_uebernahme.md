# Sicherung, Prüfprotokoll und Vergleich

Getestet wird nur mit dem Beispielverein (erfundene Daten).

## MT-08-01: Sicherung speichern

1. Seite „Ich › Sicherung“ öffnen.
2. Passphrase mit weniger als 10 Zeichen eingeben: Hinweis „Zu kurz“, Knopf „Sicherung speichern (Datei)“ bleibt gesperrt.
3. Eine lange Passphrase eingeben, eine abweichende Wiederholung: Meldung „stimmen nicht überein“, Knopf gesperrt.
4. Wiederholung korrigieren, Knopf drücken. Erwartung: Eine Datei `bv-sicherung-JJJJ-MM-TT.json` wird geladen, Meldung „Gespeichert“.

## MT-08-02: Sicherung einspielen

1. „Sicherungsdatei wählen …“, die Datei aus MT-08-01 wählen.
2. Eine falsche Passphrase eingeben, „Datei öffnen und prüfen“. Erwartung: Meldung „falsche Passphrase oder die Datei wurde verändert“.
3. Richtige Passphrase eingeben. Erwartung: Datei, Stand und Anzahl Personen werden gezeigt, der Bestand ist noch unverändert.
4. „Abbrechen“: nichts ändert sich. Erneut öffnen und „Ja, Bestand ersetzen“: Meldung „Sicherung eingespielt“; die Mitgliederliste zeigt den Stand der Datei.
5. Eine beliebige andere Datei (z. B. ein Foto) wählen: verständliche Fehlermeldung.

## MT-08-03: Prüfprotokoll und Vergleich

1. „Übernahme › Prüfprotokoll“: Knöpfe je Art mit Zähler; Art wählen filtert die Liste; Suche nach einer Mitgliedsnummer oder einem Wort verengt sie weiter.
2. „Übernahme › Vergleich“: Tabelle mit Beschriftungen und Zahlen; „Als Text kopieren“ meldet „Kopiert“ (oder bei gesperrter Zwischenablage eine Fehlermeldung); eingefügt erscheinen dieselben Zeilen.

## MT-08-04: Sicherung mit Dokumentdateien

1. Auf „Ablegen“ ein Dokument zu einer Person ablegen (kleine Testdatei).
2. „Ich › Sicherung“: Das Häkchen „Dokumentdateien mitsichern“ ist standardmäßig gesetzt, darunter steht der Hinweis auf die Dateigröße. Sicherung speichern. Erwartung: „Gespeichert als … (1 Dokumentdateien gesichert)“.
3. Auf einem leeren Gerät (oder nach „Gerät zurücksetzen“) die Sicherung einspielen. Erwartung: Der Hinweis nennt 1 Dokumentdatei; nach „Ja, Bestand ersetzen“ steht „1 Dokumentdateien eingespielt“; auf „Dokumente“ lässt sich die Datei herunterladen und ist identisch.
4. Häkchen entfernen, erneut sichern und einspielen: Die Datensätze sind da, die Datei fehlt (Hinweis, dass Dateien nicht in der Sicherung sind).
5. Eine ältere Sicherung (ohne Dateien) lässt sich weiterhin einspielen.

## MT-08-05: Haken erst, wenn alles gespeichert ist

Die Anzeige ist automatisch getestet (`tests/ui/schreibvorgaenge.test.ts`). Hier, was nur am Bildschirm sichtbar ist.

Voraussetzung: Eine Sicherungsdatei mit Dokumentdateien liegt bereit (MT-08-04).

1. Unter „Sicherung“ die Datei wählen, die Passphrase eingeben und „Ja, Bestand ersetzen“ klicken.
   Zuerst steht in Braun „Sicherung wird eingespielt … Bitte die Seite nicht schließen und nicht abmelden …“.
2. Warten, bis die Meldung wechselt.
   Grün steht „Sicherung eingespielt ✓ (… Dokumentdateien eingespielt)“.
3. Den Fall noch einmal einspielen und, solange die braune Meldung steht, „Abmelden“ klicken.
   Eine Rückfrage „Es wird noch gespeichert …“ erscheint; „Abbrechen“ lässt Dich angemeldet.
4. Den Fall noch einmal einspielen und, solange die braune Meldung steht, den Tab schließen.
   Der Browser fragt, ob die Seite verlassen werden soll.

## MT-08-06: Hinweis, wenn der Browser die Daten nicht dauerhaft zusagt

1. Mit eigenem Bestand (nicht dem Beispielverein) die App öffnen und anmelden.
   Sagt der Browser die dauerhafte Speicherung nicht zu, steht oben gelb „Hinweis: Der Browser hat nicht zugesagt, die Vereinsdaten auf diesem Gerät dauerhaft aufzubewahren …“. Im Beispielverein erscheint der Hinweis nie.
2. Auf „Verstanden“ klicken.
   Der Hinweis verschwindet bis zum nächsten Laden.

## MT-08-07: Sicherung mit fremden Rechten

1. In einem Stand mit Rechten eine Sicherung speichern. Auf einem zweiten Gerät (oder in einem zweiten Browserprofil)
   mit einer Kennung anmelden, die in der Sicherung keine Rechte hat, und die Sicherung öffnen.
   Rot steht „… hat die Kennung „…“ keine Rechte …“ mit den Kennungen, die die Rechte verwalten; „Ja, Bestand
   ersetzen“ ist gesperrt.
2. Dasselbe mit einer Kennung, die darin nur einzelne Seiten hat. Rot steht „Achtung: … darf die Kennung … weniger“;
   „Ja, Bestand ersetzen“ ist möglich.
3. Mit einer Kennung, die die Rechte verwaltet: keine Meldung.
4. Auf dem Gerät, auf dem die Sicherung gespeichert wurde, mit einer Kennung ohne Verwaltungsrecht, die „Sicherung“
   öffnen darf, dieselbe Sicherung öffnen (die Rechte sind seither unverändert): keine Meldung.
