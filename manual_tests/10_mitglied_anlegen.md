# Mitglied anlegen, Austritt, leere Felder

Beispielverein genügt (Änderungen gelten dann nur bis zum Neuladen).

## MT-10-01: Neues Mitglied anlegen

1. Seite „Neues Mitglied“ öffnen. Nachnamen leer lassen, „Mitglied anlegen“ antippen.
2. Nachnamen, Vornamen, Anschrift (Ort) und eine E-Mail („Kontakt übernehmen“) eintragen, Eintritt auf einen
   Tag in der Zukunft setzen, „Mitglied anlegen“.
3. Mitgliedsnummer „1“ eintragen (eine vorhandene Nummer), „Mitglied anlegen“.
4. In der Mitgliederliste das neue Mitglied suchen und öffnen.

**Erwartet:** 1. Fehlermeldung „Der Nachname fehlt“. 2. grüner Hinweis mit der Mitgliedsnummer (höchste
vorhandene Nummer + 1; hat der Verein Nummern mit führenden Nullen, dasselbe Format). 3. Fehlermeldung „schon
vergeben“. 4. Das Mitglied zeigt Anschrift und E-Mail; „Verlauf“ nennt jede Eintragung; bis zum Eintrittstag
ist es in der Liste nur mit „Ehemalige“ sichtbar.

5. Mit einem Eintritt im März des Folgejahres anlegen, „Beitrag zuordnen“ (jährlich), dann die Vorschau des
   Beitragslaufs für dieses Folgejahr und die Seite „Einzug“. **Erwartet:** Vor dem Eintrittstag wird nichts berechnet
   (der Januar liegt vor dem Eintritt), und die fehlende Zahlart dieses Mitglieds sperrt den Einzug nicht.

## MT-10-02: Austritt erfassen und zurücknehmen

1. Ein Einzelmitglied öffnen, im Abschnitt „Austritt“ „Austritt erfassen …“: Kündigung, Austrittsdatum, Grund,
   „Speichern“.
2. Dasselbe mit einer Familie (Hauptmitglied): Austrittsdatum in der Zukunft.
3. „Austritt zurücknehmen“ und die Rückfrage (sie nennt die Namen und den Austrittstag, UI-12) mit „OK“ bestätigen.

**Erwartet:** 1. „Ausgetreten zum …“; die Felder „Kündigung am“, „Kündigungsgrund“, „Austritt“ zeigen die
Werte, im Verlauf stehen sie. 2. Alle Teilnehmer der Familie enden am Austrittstag. 3. Der Austritt ist wieder
offen, die Teilnehmer sind wieder dabei; der alte Eintrag bleibt in „Ändern / Verlauf“ sichtbar.

4. Bei der Familie erneut einen Austritt zum 31.12. erfassen, dann „Austritt ändern …“ auf den 31.12. des
   Folgejahres. **Erwartet:** Alle Teilnehmer bleiben bis zum neuen Tag in der Liste der Aktiven; „Austritt
   zurücknehmen“ macht alle wieder unbefristet aktiv.
5. Bei einer Familie einen Angehörigen mit „Aus der Familie entfernen …“ zum 31.12. entfernen, danach den Austritt der
   Familie zum 31.12. erfassen und auf den 31.12. des Folgejahres ändern. **Erwartet:** Der entfernte Angehörige bleibt
   zum 31.12. entfernt, auch nach „Austritt zurücknehmen“.
6. Bei einer Familie einen Angehörigen mit „Eigene Mitgliedschaft abtrennen …“ zum 01.01. des Folgejahres abtrennen,
   danach den Austritt der Familie zum 30.11. erfassen und zurücknehmen. **Erwartet:** rote Meldung „… lässt sich nicht
   zurücknehmen …“ mit „Beim Erfassen schon für später vorgemerkt“, dem Namen und dem Tag; nichts geändert.
7. Bei einer Familie „Hauptmitglied wechseln …“ zum 01.01. des Folgejahres ausführen, danach den Austritt der Familie
   zum 31.12. erfassen und zurücknehmen. **Erwartet:** dieselbe Meldung mit beiden Personen und dem Zahler; nichts geändert.
   Ebenso mit „Austritt ändern …“ auf einen früheren und einen späteren Tag.
8. Bei einer Familie einen Austritt zum 31.12. erfassen, dann bei der Mitgliedschaft das Feld „Austritt“ mit „Ändern /
   Verlauf“ und „korrigieren“ auf den 31.03. des Folgejahres setzen. **Erwartet:** Alle Teilnehmer bleiben bis 31.03. in
   der Liste der Aktiven. Wird das Feld geleert, sind alle wieder unbefristet dabei. Wird statt dessen unter „Neuer Wert“ ein
   „gilt ab“ ab morgen gewählt, lehnt die App ab („… nicht erst an einem späteren Tag ändern …“).
9. Einen Angehörigen zum 30.06. aus einer Familie entfernen und zum 01.10. in eine Mitgliedschaft aufnehmen, die an
   diesem Tag beginnt. Deren „Eintritt“ auf den 01.04. korrigieren. **Erwartet:** Der Angehörige gehört dort weiter erst
   ab 01.10. dazu; er steht an keinem Tag in beiden Mitgliedschaften.
10. Bei einer Familie einen Austritt zum 31.12. erfassen, dann mit „Hauptmitglied wechseln …“ die Partnerin zum 01.12. zum
   Hauptmitglied machen und den Austritt zurücknehmen. **Erwartet:** rote Meldung mit „Seit dem Erfassen geändert“, den
   Namen, dem Zahler und dem 01.12.; nichts geändert. Mit „Hauptmitglied wechseln …“ zum 01.12. wieder das bisherige
   Hauptmitglied bestimmen und den Austritt noch einmal zurücknehmen. **Erwartet:** Jetzt geht es, alle sind wieder
   unbefristet dabei wie vor dem Austritt.
11. Einen Austritt der Familie zum 31.12. erfassen und danach jeweils eines davon tun: einen Angehörigen zum 30.11.
   entfernen, zum 01.12. abtrennen oder umhängen, eine Person zum 01.12. aufnehmen, das Hauptmitglied auf der Seite
   „Dubletten“ mit einem zweiten Eintrag zusammenführen, im Feld „Zahler (Person)“ einen neuen Wert eintragen. Dann den
   Austritt zurücknehmen, auf einen früheren und auf einen späteren Tag ändern, im Kasten „Austritt“ und im Feld „Austritt“
   mit „Ändern / Verlauf“. **Erwartet:** jedes Mal eine rote Meldung, die nennt, was geändert wurde und ab wann; nichts
   geändert, der eingetragene Zahler bleibt.
12. Der Weg von Hand: Bei einer Familie, deren Austritt in der Vergangenheit liegt und sich nicht zurücknehmen lässt, die
   Schritte aus der Hilfe („Wenn die App das Zurücknehmen oder Verschieben ablehnt“) ausführen. **Erwartet:** Das
   Hauptmitglied und die Aufgenommenen stehen ab dem Tag nach dem Austritt in der Liste der Aktiven, in einer neuen
   Mitgliedschaft mit neuer Nummer; Zahler ist das Hauptmitglied.
13. Bei einer Familie einen Austritt zum 31.12. erfassen, eine Person ab 01.01. des Folgejahres aufnehmen, dann mit
   „Austritt ändern …“ denselben Tag speichern und dabei „Kündigung am (optional)“ und „Grund (optional)“ nachtragen.
   **Erwartet:** Die Aufnahme bleibt. „Austritt zurücknehmen“ wird danach mit „Aufnahme von …“ abgelehnt.

## MT-10-03: Leere Felder und fehlende Anschrift/Kontakte

1. Ein Mitglied ohne E-Mail öffnen: „Kontakt hinzufügen“, Art „E-Mail“, Wert, „Speichern“.
2. „Anschrift hinzufügen“ (Postanschrift) mit Ort, „Speichern“.
3. Bei der Person das Feld „Titel“ (ohne Wert, „–“) mit „Ändern / Verlauf“ öffnen, einen Titel eintragen.

**Erwartet:** neue Karten „E-Mail“ bzw. „Postanschrift“; leere Felder erscheinen mit „–“ und lassen sich füllen.

## MT-10-04: Getippter, nicht übernommener Kontakt

Die Regel ist automatisch getestet (`tests/logic/modell/kontakteMitOffenem.test.ts`). Hier nur die Anzeige.

1. Auf „Neues Mitglied“ Nachname `Kontaktprobe` eintragen, bei „Kontakte“ die Art „E-Mail“ wählen und `probe@beispiel.invalid` tippen, **nicht** auf „Kontakt übernehmen“ klicken.
   Die Adresse steht nur im Eingabefeld, nicht in der Liste darüber.
2. Auf „Mitglied anlegen“ klicken.
   Grün erscheint „Mitglied Kontaktprobe angelegt, Mitgliedsnummer …“.
3. Das neue Mitglied unter „Mitglieder“ öffnen.
   Der Kontakt „E-Mail“ mit `probe@beispiel.invalid` ist da.

## MT-10-05: Keine Erfolgsmeldung, wenn das Speichern scheitert

Nur mit eigenem (gespeichertem) Bestand; auslösbar mit stark begrenztem Speicherkontingent (Entwicklerwerkzeuge).

1. Nachname `Speichertest` eintragen und auf „Mitglied anlegen“ klicken, während das Speichern scheitert.
   Rot erscheint „Mitglied nicht gespeichert: …“ und oben „Nicht auf diesem Gerät gespeichert“. Die grüne Meldung „… angelegt, Mitgliedsnummer …“ erscheint **nicht**, auch keine ältere von vorher. Die Eingaben bleiben stehen.
2. Das Speicherkontingent wieder aufheben.
   Nichts ändert sich auf der Seite.
3. Noch einmal auf „Mitglied anlegen“ klicken.
   Grün erscheint „Mitglied Speichertest angelegt, Mitgliedsnummer …“.
4. „Mitglieder“ öffnen und nach `Speichertest` suchen.
   Es gibt **genau ein** Mitglied „Speichertest“ (der gescheiterte erste Versuch hat kein zweites angelegt; automatisch getestet in `tests/ui/aenderungRuecknahme.test.ts`).

## MT-10-06: Mitglieddetail in Klartext

Die Texte sind automatisch getestet (`tests/logic/ansichten/mitgliedDetailTexte.test.ts`). Hier nur die Anzeige.

1. Unter „Mitglieder“ ein Mitglied mit Geburtsdatum und Beitrag öffnen.
   „Art“ zeigt „Person“ (nicht „natuerlich“), das Geburtsdatum steht als TT.MM.JJJJ, die Zahlweise als „jährlich“ (nicht „j“), der Beitrag mit Komma („15,00 €/Jahr“).
2. Bei „Gültig“ der Beitragszuordnung „Ändern / Verlauf“ öffnen.
   Der Eintrag zeigt „ja“.

**Eintritt berichtigen:** Beim neu angelegten Mitglied das Feld „Eintritt“ („Ändern / Verlauf“, „korrigieren“) auf einen früheren Tag setzen.
**Erwartet:** Ab diesem Tag ist die Person Hauptmitglied der Mitgliedschaft (Art und Zahler gelten mit); wer später in die Familie kam, behält
den eigenen Beginn. Ein späterer Eintrittstag ändert nur das Feld selbst.
Wurde die Mitgliedschaft mit „Eigene Mitgliedschaft abtrennen …“ angelegt, bleibt der Beginn der Person am Tag der Abtrennung; an früheren
Tagen steht sie nur in der alten Familie in der Liste der Aktiven.
