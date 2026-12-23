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
   danach den Austritt der Familie zum 30.11. erfassen und zurücknehmen. **Erwartet:** Der Angehörige gehört bis 31.12.
   zur Familie und ab 01.01. nur zur eigenen Mitgliedschaft, er steht nirgends doppelt. Dasselbe, wenn der Austritt
   statt dessen auf den 31.03. des Folgejahres geändert wird.
7. Bei einer Familie „Hauptmitglied wechseln …“ zum 01.01. des Folgejahres ausführen, danach den Austritt der Familie
   zum 31.12. erfassen und zurücknehmen. **Erwartet:** Ab 01.01. ist wieder das neue Hauptmitglied eingetragen, Zahler
   und Hauptmitglied sind dieselbe Person.
8. Bei einer Familie einen Austritt zum 31.12. erfassen, dann bei der Mitgliedschaft das Feld „Austritt“ mit „Ändern /
   Verlauf“ und „korrigieren“ auf den 31.03. des Folgejahres setzen. **Erwartet:** Alle Teilnehmer bleiben bis 31.03. in
   der Liste der Aktiven. Wird das Feld geleert, sind alle wieder unbefristet dabei. Wird statt dessen unter „Neuer Wert“ ein
   „gilt ab“ ab morgen gewählt, lehnt die App ab („… nicht erst an einem späteren Tag ändern …“).
9. Einen Angehörigen zum 30.06. aus einer Familie entfernen und zum 01.10. in eine Mitgliedschaft aufnehmen, die an
   diesem Tag beginnt. Deren „Eintritt“ auf den 01.04. korrigieren. **Erwartet:** Der Angehörige gehört dort weiter erst
   ab 01.10. dazu; er steht an keinem Tag in beiden Mitgliedschaften.
10. Wie in Schritt 7, aber nach dem Erfassen des Austritts mit „Hauptmitglied wechseln …“ eine dritte Person zum 01.12. zum
   Hauptmitglied machen und den Austritt dann zurücknehmen. **Erwartet:** Nur diese Person ist Hauptmitglied und Zahler,
   auch ab dem 01.01.; der früher vorgemerkte Wechsel kommt nicht zurück.
11. Bei einer Familie „Hauptmitglied tritt aus …“ zum 31.12. ausführen, den Austritt der Familie zum 30.11. erfassen, das
   vorgemerkte neue Hauptmitglied zum 31.10. aus der Familie entfernen und den Austritt zurücknehmen. **Erwartet:** Das
   bisherige Hauptmitglied ist wieder unbefristet Hauptmitglied und Zahler, auch ab dem 01.01. Dasselbe, wenn vor dem
   Zurücknehmen der Austritt auf den 30.06. des Folgejahres geändert und danach „Hauptmitglied wechseln …“ zum 01.03.
   für einen weiteren Angehörigen ausgeführt wird: Bis Ende Februar ist es das bisherige Hauptmitglied, ab dem 01.03. das
   neu gewählte.
12. Bei einer Familie einen Austritt zum 31.03. des Folgejahres erfassen, „Hauptmitglied wechseln …“ zum 01.12. ausführen,
   den Austritt auf den 30.09. ändern und dann zurücknehmen. **Erwartet:** Ab 01.12. ist das neue Hauptmitglied
   eingetragen und Zahler; der Wechsel geht nicht verloren. Wird statt dessen das neue Hauptmitglied nach dem Ändern
   zum 31.08. aus der Familie entfernt und der Austritt dann zurückgenommen, bleibt das bisherige Hauptmitglied
   unbefristet Hauptmitglied und Zahler.
13. Bei einer Familie einen Austritt zum 31.12. erfassen, das Hauptmitglied auf der Seite „Dubletten“ mit einem zweiten
   Eintrag derselben Person zusammenführen (der zweite bleibt), den Austritt auf den 30.11. ändern und dann
   zurücknehmen. **Erwartet:** Die behaltene Person ist unbefristet Hauptmitglied, auch ab dem 01.01.
14. Bei einer Familie „Hauptmitglied wechseln …“ zum 01.01. des Folgejahres ausführen, den Austritt der Familie zum 01.12.
   erfassen, mit „Hauptmitglied wechseln …“ eine dritte Person zum 01.11. zum Hauptmitglied machen, die zuerst vorgemerkte
   zum 31.08. aus der Familie entfernen und den Austritt zurücknehmen. **Erwartet:** Die dritte Person ist Hauptmitglied
   und Zahler, auch ab dem 01.01.; die entfernte Person ist nirgends mehr Zahler.
15. Bei einer Familie „Hauptmitglied wechseln …“ zum 01.04. des Folgejahres ausführen, den Austritt der Familie zum 31.03.
   erfassen, „Hauptmitglied tritt aus …“ zum 31.12. mit einer dritten Person ausführen, diese auf der Seite „Dubletten“ mit
   einem zweiten Eintrag zusammenführen (der zweite bleibt) und den Austritt auf den 01.12., dann auf den 01.01. ändern.
   **Erwartet:** Ab 31.12. ist die behaltene Person Hauptmitglied; der Zahler fällt nicht auf das bisherige Hauptmitglied
   zurück.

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
