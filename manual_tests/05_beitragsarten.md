# Beitragsarten und Beitragssätze

Stand 19.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein.
Beträge sind Jahresbeträge in Euro (höchstens zwei Nachkommastellen).

## MT-05-01: Beitragsarten ansehen

1. Seite „Beiträge › Beitragsarten“ öffnen (sobald sie im Rad eingehängt ist).
2. Bei einer Beitragsart „Satzverlauf“ antippen.

**Erwartet:** je Beitragsart Code, Bezeichnung, Satz am Stichtag, Anzahl der Zuordnungen und
Soll je Jahr; unten die Summe. Der Satzverlauf zeigt die Beträge mit Gültigkeit.

## MT-05-02: Neuer Satz ab …

1. Im Satzverlauf „Neuer Satz ab …“: Datum in der Zukunft, Betrag `36,50`, „Speichern“.
2. Stichtag oben auf das neue Datum und auf einen Tag davor stellen.
3. Betrag `-5` und `12,345` versuchen.

**Erwartet:** 2. am Stichtag davor der alte Satz, ab dem neuen Datum 36,50 €; Soll ändert sich
entsprechend. 3. rote Meldung, nichts wird gespeichert.

## MT-05-03: Beitragsart anlegen, beenden

1. „Beitragsart anlegen“: Code `T1`, Bezeichnung `Test`, Betrag `10`, „Anlegen“.
2. Denselben Code `t1` noch einmal versuchen.
3. Bei `T1` „Satzverlauf“ › „Beitragsart beenden“; Stichtag danach stellen.

**Erwartet:** 1. neue Zeile. 2. Meldung „Den Code … gibt es schon“. 3. „(beendet)“, der Satz bleibt sichtbar.

4. Eine Beitragsart mit Zuordnungen beenden, Stichtag danach: die Auswertungen „Beitragsliste“ und eine mit der Quelle
   „Beitragszuordnungen“ ausführen und die Seite „Familien“ ansehen. **Erwartet:** Die beendete Beitragsart fehlt; die
   Summen passen zu „Zusammen“ auf der Seite „Beitragsarten“.

## MT-05-04: Beitrag zuordnen

1. Ein Mitglied öffnen, bei der Mitgliedschaft „Beitrag zuordnen“, Beitragsart wählen, „Zuordnen“.
2. Bei „Zuordnung beenden“ den letzten Tag setzen und „… beenden“ antippen.

**Erwartet:** 1. neue Zuordnung in der Liste; auf „Beitragsarten“ steigt die Anzahl. 2. nach dem letzten
Tag zählt sie nicht mehr.

## MT-05-05: Beitragsart mit heutigem Stichtag beenden

Die Regel ist automatisch getestet (`tests/logic/modell/beitraegeEnde.test.ts`). Hier nur die Anzeige.

1. Auf „Beitragsarten“ den Stichtag auf heute lassen und bei einer Beitragsart „Satzverlauf“ öffnen.
   Der Knopf „Beitragsart beenden“ ist da.
2. „Beitragsart beenden“ klicken.
   Eine Rückfrage nennt Code, Bezeichnung und den Tag: „Beitragsart … mit dem <heute> beenden? …“ (UI-12).
3. Die Rückfrage mit „Abbrechen“ schließen.
   Nichts ändert sich; der Knopf heißt weiter „Beitragsart beenden“.
4. Noch einmal „Beitragsart beenden“ klicken und die Rückfrage mit „OK“ bestätigen.
   Grün erscheint „Beitragsart … gilt bis einschließlich <heute>; danach wird sie nicht mehr berechnet und nicht mehr angeboten.“ Die Überschrift der Beitragsart zeigt „(letzter Tag <heute>)“, der Knopf heißt jetzt „Früher beenden“.
5. Den Stichtag auf morgen stellen.
   Die Beitragsart ist blass und zeigt „(beendet)“.
6. Die Vorschau des Beitragslaufs für das Folgejahr ansehen (Seite „Läufe“ › „Beitragslauf“).
   Für diese Beitragsart wird nichts berechnet; unter „Nicht zuordenbar“ steht je Zuordnung „Beitragsart … ist am
   Fälligkeitstag beendet: nicht berechnet, bitte Zuordnung prüfen“.

## MT-05-06: Beitragszuordnung beenden

1. Ein Mitglied öffnen, bei der Mitgliedschaft unter „Zuordnung beenden, letzter Tag“ den 31.12. dieses Jahres eintragen und auf „<Code> beenden“ klicken.
   Eine Rückfrage nennt den Code und den 31.12. (UI-12).
2. Die Rückfrage mit „OK“ bestätigen.
   Grün erscheint „Zuordnung <Code> endet mit dem 31.12.… (letzter Tag).“
3. Im Abschnitt der Beitragszuordnung die Zeile „Gültig“ ansehen.
   Sie zeigt „ja (bis 31.12.…)“. Der Knopf heißt jetzt „<Code> früher beenden (bisher bis 31.12.…)“.
4. Bei einer Zuordnung, die erst später beginnt, als letzten Tag einen Tag vor ihrem Beginn eintragen, auf „… beenden“ klicken und die Rückfrage bestätigen.
   Rot erscheint „Der letzte Tag (…) liegt vor dem Beginn am …“, nicht „schon beendet“.

## MT-05-07: Künftige Zuordnung sehen und zurücknehmen (R7A-1)

Automatisch getestet ist: dieselbe Beitragsart wird nicht ein zweites Mal zugeordnet, wenn schon eine spätere Zuordnung besteht, und ein Beitragslauf berechnet eine doppelte Zuordnung (Import, zwei Geräte offline) nur einmal und meldet die zweite unter „nicht zuordenbar“ (`tests/logic/beitraege/doppelteZuordnung.test.ts`). Hier nur die Anzeige.

1. Ein Mitglied öffnen, „Beitrag zuordnen“, eine Beitragsart wählen, „Seit“ auf den 01.01. des nächsten Jahres, „Zuordnen“.
   Unter „Zuordnung beenden, letzter Tag“ steht „<Code> (ab 01.01.…) beenden“ und daneben „<Code> ab 01.01.… zurücknehmen“.
2. Noch einmal „Beitrag zuordnen“, dieselbe Beitragsart, „Seit“ auf heute, „Zuordnen“.
   Rot erscheint „Diese Beitragsart ist hier schon zugeordnet, ab 01.01.…: bitte jene Zuordnung zurücknehmen“. Es kommt keine zweite Zuordnung dazu. (Hat jene Zuordnung ein geplantes Ende, nennt die Meldung zusätzlich den ersten möglichen Tag: „… oder als „Seit“ frühestens den … wählen“, R8-2.)
3. Auf „<Code> ab 01.01.… zurücknehmen“ klicken.
   Eine Rückfrage nennt Code und Tag („… zurücknehmen? Sie hat noch nicht begonnen und wird nie berechnet.“).
4. Mit „OK“ bestätigen.
   Grün erscheint „Zuordnung <Code> ab 01.01.… ist zurückgenommen.“; die Knöpfe dieser Zuordnung verschwinden.
5. Schritt 2 wiederholen.
   Jetzt wird die Zuordnung angelegt.
6. Gibt es an einer Mitgliedschaft zwei sich überschneidende Zuordnungen derselben Beitragsart (z. B. aus dem Import), steht vor ihren Knöpfen gelb „doppelt zugeordnet:“.
   Im Beitragslauf erscheint die zweite unter „nicht zuordenbar“ mit „doppelt zugeordnet … bitte eine der Zuordnungen unter „Beitrag zuordnen“ beenden oder zurücknehmen“; berechnet wird nur einmal.

## MT-05-08: Betrag mit Tausenderpunkt (R12-1)

Automatisch getestet ist, wie jeder eingetippte Betrag gelesen wird – „1.000“ ist 1.000 €; „1.000,50“, „12,5“ und „12.50“ gehen; „1,000“, „1.00.0“ und mehr als zwei Nachkommastellen werden mit Grund abgelehnt (`tests/logic/modell/betrag.test.ts`) – und dass die Seiten diesen Leser verwenden (`tests/ui/runde12Oberflaeche.test.ts`). Hier nur die Anzeige.

1. Auf „Beitragsarten“ bei einer Beitragsart „Satzverlauf“ öffnen, bei „Neuer Satz ab …“ den Betrag „1.000“ eintragen und „Speichern“ klicken.
   Im Satzverlauf steht der neue Satz mit „1000,00 €/Jahr“, nicht mit „1,00 €/Jahr“.
2. Einen weiteren neuen Satz mit „1,000“ eingeben und „Speichern“ klicken.
   Rot erscheint „„1,000“ ist nicht eindeutig. Tausender bitte mit Punkt, Cent mit Komma schreiben (z. B. 1.000 oder 1.000,50).“ Gespeichert wird nichts.
3. Auf „Rückstände“ im Filter „ab Betrag (€)“ „1,000“ eintragen.
   Unter den Filtern erscheint rot „„ab Betrag“ wird nicht angewandt: „1,000“ ist nicht eindeutig. …“; die Liste bleibt ungefiltert.
4. Im Beispielverein die Seite neu laden (der Satz aus Schritt 1 ist dann wieder weg).
