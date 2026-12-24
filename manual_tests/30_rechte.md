# Manuelle Tests: Rechte je Seite (Abschnitt „Rechte“ auf der Seite „Benutzer“)

Voraussetzung: Test-Instanz oder lokale App, frisch eingerichtet (erfundene Daten), angemeldet als erster Benutzer „anna“. Beschluss des Vereins vom 20.11.2026: Lese- und Schreibrecht je Seite, Rollen nur als Vorlagen, „Benutzer und Rechte verwalten“ ist ein eigenes Recht, selbst Rechte nehmen ja, selbst geben nein.

## MT-30-01: Ohne Rechte darf jeder alles

1. Bereich „Verein“, Seite „Benutzer“ öffnen. Unter „Rechte“ steht der Hinweis „Noch keine Rechte vergeben: jeder angemeldete Benutzer darf alles.“
2. Benutzer „bert“ (Anzeigename „Bert“, Start-Passphrase „Starthilfe 2026!“) anlegen; im Feld „Deine eigene Passphrase“ die Passphrase des angemeldeten Benutzers eintragen (der Tresor öffnet den Datenschlüssel damit für den neuen Benutzer; eine falsche meldet „Die Passphrase stimmt nicht.“ und legt nichts an). Die Meldung „Benutzer angelegt“ erscheint.
3. Abmelden, als „bert“ mit der Start-Passphrase anmelden (siehe MT-30-02), dann alle Bereiche öffnen: es sind alle neun Bereiche da und Änderungen sind möglich.

## MT-30-02: Start-Passphrase beim ersten Anmelden ändern

1. Als „bert“ mit „Starthilfe 2026!“ anmelden. Statt der App erscheint „Neue Passphrase festlegen“.
2. Dieselbe Passphrase als neue eintragen: Meldung, dass sie sich unterscheiden muss.
3. Zwei verschiedene neue Passphrasen (zweimal eingeben) eintragen: Meldung, dass sie nicht gleich sind.
4. Eine falsche Start-Passphrase eintragen: Meldung „Die alte Passphrase stimmt nicht.“
5. Mit richtiger Start-Passphrase und neuer Passphrase (mindestens 10 Zeichen, zweimal gleich) bestätigen: die App öffnet sich.
6. Abmelden und mit der neuen Passphrase anmelden: es geht ohne weitere Abfrage. Die Start-Passphrase funktioniert nicht mehr.
7. Anna, der erste eingerichtete Benutzer, wurde nie nach einer neuen Passphrase gefragt.

## MT-30-03: Rechte vergeben mit Vorlage

1. Als „anna“ anmelden, „Benutzer“ öffnen, unter „Rechte“ den Benutzer „bert“ wählen.
2. Vorlage „Kassenwart“ wählen, „Vorlage anwenden“ klicken. In der Tabelle sind Beitragsarten, Beiträge, Rückstände, Mandate, Einzug, Läufe und „Ohne Zahlart“ mit Lesen und Schreiben angehakt, „Mitglieder“ nur mit Lesen.
3. Ein Häkchen bei „Dubletten“ unter „Lesen“ setzen (einzelne Anpassung nach der Vorlage ist möglich), dann „Speichern“. Meldung „Rechte von „bert“ gespeichert“.
4. Hinweis lesen: Das Leserecht ist nur eine Regel der App (keine Verschlüsselung).

## MT-30-04: Seiten ohne Leserecht verschwinden

1. Als „bert“ anmelden. Die Räder zeigen nur Seiten, für die „bert“ lesen darf: Beitragsarten, Beiträge, Rückstände, Mandate, Einzug, Läufe, Mitglieder, Dubletten; dazu immer „Benutzer“, „Meine Daten“ und „Hilfe“.
2. Bereiche ohne erlaubte Seite (zum Beispiel „Übernahme“) fehlen ganz.
3. Seite „Mitglieder“ öffnen: oben steht „Schreibgeschützt wegen Rechten: Du darfst diese Seite nur lesen.“ Die Liste ist lesbar, im Detail eines Mitglieds sind alle Felder und Knöpfe zum Ändern gesperrt. Der Reiter „Familien“ fehlt (kein Leserecht).
4. Seite „Beiträge“ öffnen: kein Hinweis, Änderungen sind möglich. Seite „Einzug“: der Abschnitt „Zahlart nachtragen“ ist da und bedienbar.

## MT-30-05: Selbst Rechte nur nehmen

1. Als „anna“ unter „Rechte“ „anna“ wählen. Das Schreibrecht bei „Einzug“ abhaken, „Speichern“: es klappt.
2. Das Schreibrecht bei „Einzug“ wieder anhaken, „Speichern“: Meldung „Du kannst dir selbst keine Rechte geben, nur nehmen.“ Das Recht bleibt weg.
3. Für „bert“ das Schreibrecht bei „Einzug“ anhaken und speichern: das geht, denn Anna darf anderen geben.
4. Im Verein (mit Schreibsperre) dieselben Regelverstöße aus Schritt 2 und aus MT-30-07 versuchen: es erscheint „Die Rechte wurden nicht gespeichert: …“ mit dem Grund, nie die Erfolgsmeldung. Die Erfolgsmeldung kommt erst, wenn die Änderung wirklich übernommen ist.

## MT-30-06: Nur wer verwalten darf, ändert Rechte

1. Als „bert“ (ohne das Recht „Benutzer und Rechte verwalten“) „Benutzer“ öffnen: Der Abschnitt „Benutzer anlegen“ und die Auswahl unter „Rechte“ sind gesperrt, mit dem Hinweis „Du darfst Benutzer und Rechte nicht verwalten“. Die eigene Passphrase ändern und Abmelden gehen weiter.
   Auch im Lesemodus (im Verein ohne Schreibsperre) bleiben „Eigene Passphrase ändern“ und „Abmelden“ bedienbar, während Anlegen und Rechte gesperrt sind. In einem zweiten Tab geht „Abmelden“ ebenfalls.
2. Als „anna“ bei „bert“ „Benutzer und Rechte verwalten“ anhaken und speichern. Als „bert“ neu anmelden: die Auswahl ist jetzt bedienbar.

## MT-30-07: Der letzte Verwalter bleibt

1. Als „anna“ bei „bert“ das Recht „Benutzer und Rechte verwalten“ abhaken und speichern (sie bleibt allein Verwalterin).
2. Bei „anna“ selbst das Recht „Benutzer und Rechte verwalten“ abhaken und speichern: Meldung „Mindestens ein Benutzer muss Benutzer und Rechte verwalten dürfen.“

3. „bert“ das Recht wieder geben und „anna“ es mit „Gültig ab“ im nächsten Monat nehmen. Dann „bert“ sperren.
   **Erwartet:** rote Meldung „Mindestens ein Benutzer … Am … gäbe es keinen.“; „bert“ bleibt nicht gesperrt.

## MT-30-08: Gültig ab

1. Für „bert“ unter „Rechte“ das Lesen von „Auswertungen“ anhaken, „Gültig ab“ auf morgen stellen, speichern.
2. Als „bert“ anmelden: „Auswertungen“ fehlt heute. Nach dem Datumswechsel (oder mit einer Systemuhr einen Tag weiter) erscheint die Seite.

## MT-30-09: Vorlagen im Überblick

1. Unter „Rechte“ nacheinander für einen Testbenutzer „Vorstand“ (alles, auch Verwalten), „Mitgliederverwalter“ (Neues Mitglied, Mitglieder, Familien, Dubletten, Ablegen, Dokumente, Auswertungen, Konfigurator), „Schriftführer“ (Mitglieder und Auswertungen nur lesen, Geburtstage und Dokumente schreiben) und „Lesezugriff“ (alle Seiten nur lesen) anwenden und die Tabelle prüfen. Die Beschreibung unter der Auswahl passt jeweils.
2. Mit „Lesezugriff“ für einen Testbenutzer anmelden: alle Seiten sichtbar, überall der Hinweis „Schreibgeschützt wegen Rechten“, nirgends lässt sich etwas eintragen oder speichern.

## MT-30-10: „Ohne Zahlart“ erlaubt nur die Zahlart

Die Regel ist automatisch getestet (`tests/logic/rechte/aktionen.test.ts`, `tests/logic/abgleich/anwenden.test.ts`,
MIT-4). Hier nur die Anzeige.

Voraussetzung: Rechte sind vergeben. Testbenutzer „bert“ hat Schreibrecht nur für „Ohne Zahlart“ und Leserecht für „Mitglieder“.

1. Als „bert“ anmelden und die Seite „Ohne Zahlart“ öffnen.
   Bei einer Mitgliedschaft lässt sich die Zahlart eintragen und speichern.
2. Die Seite „Mitglieder“ öffnen und dieselbe Mitgliedschaft aufrufen.
   Bei „Eintritt“, „Austritt“ und „Art“ gibt es kein „Ändern / Verlauf“ zum Speichern.

## MT-30-11: Nur „Schreiben“ abwählen behält „Lesen“

Die Regel ist automatisch getestet (`tests/logic/rechte/umschalten.test.ts`). Hier nur die Anzeige.

Voraussetzung: Unter „Benutzer › Rechte“ ist ein Testbenutzer gewählt, „Mitglieder“ hat „Lesen“ und „Schreiben“.

1. In der Zeile „Mitglieder“ das Häkchen „Schreiben“ entfernen.
   „Lesen“ bleibt angehakt.
2. In derselben Zeile „Schreiben“ wieder anhaken.
   Beide Häkchen sind gesetzt.
3. In derselben Zeile „Lesen“ entfernen.
   Auch „Schreiben“ ist nun leer.

## MT-30-12: Mitglied öffnen nur mit Leserecht „Mitglieder“

Die Regel ist automatisch getestet (`tests/logic/rechte/mitgliedOeffnen.test.ts`,
`tests/ui/mitgliedOeffnenRechte.test.ts`, UI-2 und UI-18). Hier nur, was man am Bildschirm sieht.

Voraussetzung: Rechte sind vergeben. Testbenutzer „carl“ hat Lesen und Schreiben für „Rückstände“, „Mandate“,
„Einzug“ und „Ohne Zahlart“, aber kein Recht für „Mitglieder“. Testbenutzer „bert“ hat die Vorlage „Kassenwart“.

1. Als „carl“ anmelden und die Seite „Rückstände“ öffnen.
   Die Liste ist da, aber in keiner Zeile steht „Mitglied öffnen“.
2. Die Seite „Mandate“ öffnen.
   Weder in der Liste noch bei „Mitglieder mit Zahlart ‚s‘ ohne Mandat“ steht „Mitglied öffnen“.
3. Die Seite „Einzug“ öffnen und „Zahlart nachtragen“ aufklappen.
   Auch dort steht kein „Mitglied öffnen“; die Zahlart lässt sich weiter eintragen.
4. Abmelden und als „bert“ anmelden. Die Seite „Mandate“ öffnen.
   Jetzt steht bei einem Mandat „Mitglied öffnen“.
5. Bei einem Mandat auf „Mitglied öffnen“ klicken.
   Das Mitglied erscheint mit Name und Bankverbindung. Alle Felder und Knöpfe zum Ändern sind grau, wie auf der
   Seite „Mitglieder“ (Bert darf „Mitglieder“ nur lesen, auch wenn er „Mandate“ schreiben darf).
6. Auf „← Zurück“ klicken.
   Die Liste der Mandate ist wieder da, mit der Suche von vorher.
7. Die Seite „Einzug“ öffnen, „Zahlart nachtragen“ aufklappen und bei einer Zeile „Mitglied öffnen“ klicken.
   Das Mitglied erscheint oben auf der Seite, die übrige Seite „Einzug“ ist ausgeblendet.
8. Auf „← Zurück“ klicken.
   Die Seite „Einzug“ ist wieder da; ein schon gewählter Stichtag ist erhalten.
9. Die Seite „Rückstände“ öffnen und bei einer Zeile „Mitglied öffnen“ klicken.
   Das Mitglied erscheint; „Austritt erfassen …“, „Anschrift hinzufügen“ und „Kontakt hinzufügen“ sind grau.

## Rechte mit späteren und früheren Tagen

1. Als Verwalterin „Bert“ das Recht „Benutzer und Rechte verwalten“ geben und es ihm mit „Gültig ab“ im nächsten Monat wieder nehmen.
2. Sich selbst das Recht ab heute nehmen wollen.
   **Erwartet:** rote Meldung „Mindestens ein Benutzer … Am … gäbe es keinen.“; nichts geändert.
3. Sich ab heute ein Seitenrecht nehmen, danach ein weiteres mit „Gültig ab“ vor einem Monat.
   **Erwartet:** beide Seitenrechte fehlen heute; das zuerst genommene kommt nicht zurück.
4. „Bert“ alle Rechte geben und mit „Gültig ab“ im nächsten Monat eine Seite wegnehmen. Danach ab heute eine andere Seite
   wegnehmen.
   **Erwartet:** ab heute fehlt die zweite Seite, ab dem nächsten Monat fehlen beide; die vorgemerkte Einschränkung
   bleibt.
5. „Bert“ nur „Mitglieder“ geben, mit „Gültig ab“ morgen zusätzlich „Einzug“. Danach ab heute alle Seiten wegnehmen
   und gleich darauf ab heute „Mitglieder“ wiedergeben. Am nächsten Tag (oder mit vorgestelltem Gerätedatum) als „Bert“
   anmelden. **Erwartet:** „Bert“ hat „Mitglieder“; „Einzug“ ist nicht zurückgekommen.
