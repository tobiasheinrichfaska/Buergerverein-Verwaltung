# Manuelle Tests: Mahnlauf (Seite „Läufe“ im Bereich SEPA)

Voraussetzung: App mit dem Beispielverein (oder einem übernommenen Bestand), angemeldet.

## MT-16-01: Fällige Mahnungen sehen

1. Bereich „SEPA“, Seite „Läufe“ öffnen, Reiter „Mahnlauf“.
2. Der Stichtag steht auf heute. Die Liste „Fällig am …“ zeigt je Mitgliedschaft Nummer, Name, offenen Betrag, älteste Fälligkeit mit Alter in Tagen und die fällige Stufe mit Frist.
3. Mitglieder, die der Einzug wirklich einzieht (Zahlart „s“ und ein gültiges Mandat), und Ausgetretene haben statt
   der Stufe einen Hinweis und kein anklickbares Kästchen. Nicht offensichtlich: Ein Mitglied mit Mandat, aber anderer
   Zahlart, mit verfallenem oder beendetem Mandat oder nach einer Rücklastschrift wird normal gemahnt (GLD-5,
   Entscheidung 8; siehe MT-27-12).
4. Stichtag um 14 Tage nach vorn und zurück stellen: Die Stufe wechselt bei 14, 28 und 42 Tagen Alter.
5. „Liste als CSV laden“: Datei öffnet in Excel mit Umlauten, ein Name, der mit „=“ beginnt, wird nicht als Formel ausgeführt.

## MT-16-02: Mahnlauf buchen und Schreiben laden

1. Mitglieder wählen („Alle wählen“ oder einzeln), „Mahnlauf buchen“ anklicken.
2. Die Bestätigung nennt Anzahl, Summe und Stichtag. „Ja, Mahnlauf buchen“ bestätigen.
3. Die Meldung sagt, dass nichts auf dem Beitragskonto gebucht wurde. Die Mitglieder erscheinen nicht mehr in der Liste (gleiche Stufe wird nicht doppelt gemahnt).
4. Unter „Läufe“ erscheint der Lauf. „Schreiben als eine Datei“ lädt eine Textdatei mit allen Schreiben; „Je Mitglied eine Datei“ lädt eine Datei je Mitglied.
5. Ein Schreiben enthält Anrede, offenen Betrag, die offenen Posten als Liste, die Frist und die Bankverbindung des Vereins.

## MT-16-03: Rückgängig

1. Beim Lauf „Rückgängig“ anklicken.
2. Der Lauf steht als „zurückgenommen“ da (er bleibt sichtbar, nichts wird gelöscht), die Mitglieder erscheinen wieder in der Liste.
3. Dieselben Mitglieder erneut wählen und „Mahnlauf buchen“ (auch auf einem Gerät mit Verbindung zum Vereinsserver): Der Lauf wird gebucht, er landet nicht unter den Vorschlägen („ist schon vergeben“ erscheint nicht).

## MT-16-04: Vorlagen und Stufen

1. Reiter „Vorlagen“: Mindestbetrag, je Stufe Bezeichnung, Tage, Frist, Mahngebühr, Betreff und Text ändern, „Gültig ab“ wählen, „Speichern“.
2. Einen unbekannten Platzhalter einsetzen (z. B. `{{vorname}}`): Speichern wird mit Fehlermeldung abgelehnt.
3. Mahngebühr 2,50 € für Stufe 2 eintragen, Lauf buchen, Schreiben laden: im Schreiben steht „Mahngebühr: 2,50 €“. Auf dem Beitragskonto des Mitglieds ändert sich nichts.
4. Mindestbetrag 10,00 € mit „Gültig ab“ 01.01. des nächsten Jahres speichern. Die Seite neu öffnen: die Felder zeigen
   den heutigen Stand. „Gültig ab“ auf den 01.01. stellen: der Mindestbetrag zeigt 10,00 €. Nur einen Betreff ändern
   und speichern. **Erwartet:** Ab 01.01. gelten weiter 10,00 € und zusätzlich der neue Betreff.

## MT-16-05: Nur lesen

1. App in einem zweiten Tab öffnen.
2. Im Tab, der nur liest, Kästchen, Knöpfe „Mahnlauf buchen“, „Rückgängig“ und die Felder der Vorlagen ansehen.

**Erwartet:** Sie sind gesperrt; Listen und Datei-Downloads gehen weiter.

## MT-16-06: Ein Mitglied hat nach dem Lauf bezahlt

Voraussetzung: Ein gebuchter Mahnlauf mit mindestens zwei Mitgliedern. Die Regel selbst ist automatisch getestet
(`tests/logic/mahnwesen/mahnwesen.test.ts`, GLD-8); hier geht es nur um die Meldung.

1. Unter „Rückstände“ für ein Mitglied des Laufs „Zahlung erfassen“ über den ganzen offenen Betrag buchen.
   Das Beitragskonto steht auf 0,00 €.
2. Zurück zum Reiter „Mahnlauf“, beim Lauf „Schreiben als eine Datei“ anklicken.
   Die Datei wird geladen, die Meldung nennt die Zahl der Schreiben und „Ohne Schreiben: Nr. … (inzwischen bezahlt, keine Posten mehr offen)“.
3. „Je Mitglied eine Datei“ anklicken.
   Für das bezahlte Mitglied kommt keine Datei, die Meldung nennt es wie in Schritt 2.
