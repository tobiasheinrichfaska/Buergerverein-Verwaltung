# Kontoauszug im Verein: jede Zeile höchstens einmal buchen

Stand 21.11.2026 (`docs/ergebnisse/abgleich-verdrahtung.md`, Kapitel 18). Voraussetzung wie `34_abgleich.md`: ein gegründeter Verein mit zwei gekoppelten Geräten A und B (Beispielverein, nur Erfundenes). Eine erfundene Kontoauszug-CSV mit den Spalten Buchungstag, Betrag, Verwendungszweck, Name, IBAN und mindestens einer Eingangszeile, deren Verwendungszweck die Mitgliedsnummer eines Mitglieds enthält. Dieselbe Datei liegt auf beiden Geräten.

## MT-40-01: Dieselbe Zeile an zwei Geräten
1. Beide Geräte offline schalten (Flugmodus). An A und B auf „Rückstände“ die Datei einlesen. Erwartet: beide zeigen die Zeile mit Vorschlag.
2. An A und B dieselbe Zeile „Als Zahlung buchen“. Erwartet: beide zeigen „Zeile … gebucht“.
3. A online schalten und abgleichen, danach B. Erwartet: A „übernommen“; B unter „Meine Änderungen“ „abgelehnt: Diese Auszugszeile wurde bereits gebucht von … am …“. Das Beitragskonto des Mitglieds zeigt nur **eine** Zahlung, auch an B.

## MT-40-02: Datei noch einmal einlesen
1. An A die Datei erneut einlesen. Erwartet: die gebuchte Zeile trägt den roten Satz „Diese Auszugszeile wurde bereits gebucht von … am … Sie lässt sich nicht noch einmal buchen“, der Knopf „Als Zahlung buchen“ ist gesperrt, es gibt kein „Trotzdem“. Die anderen Zeilen lassen sich buchen.
2. Dasselbe an B nach dem Abgleich. Erwartet: gleich.

## MT-40-03: Storno gibt die Zeile frei
1. An A die Zahlung aus MT-40-01 stornieren (Abschnitt „Letzte Zahlungen“). Datei erneut einlesen. Erwartet: die Zeile ist wieder buchbar (kein roter Satz).
2. Auf die richtige Mitgliedschaft buchen. Erwartet: gebucht, nach dem Abgleich bei B sichtbar; ein erneuter Einlesevorgang zeigt sie wieder als gebucht.

## MT-40-04: Zwei gleiche Zeilen im selben Auszug
1. In der CSV zwei völlig gleiche Eingangszeilen (gleicher Tag, Betrag, Zweck, Name, IBAN) anlegen und einlesen. Erwartet: beide tragen den gelben Hinweis, dass die Zeile mehrfach gleich vorkommt.
2. Die erste buchen. Erwartet: die zweite bleibt buchbar, die erste ist als gebucht gesperrt. Nach dem Buchen der zweiten sind beide gesperrt.

## MT-40-05: Anderer Ausschnitt desselben Auszugs
1. Nur Nr. 2 der beiden gleichen Zeilen buchen (erste auslassen). Dann eine Datei einlesen, die die Zeile nur einmal enthält. Erwartet: gelber Hinweis „… anderer Ausschnitt …“ und „Achtung“ mit „Trotzdem noch einmal buchen“ (nicht still buchbar).

## MT-40-06: Zahlung von Hand und ohne Verein
1. Eine Zahlung von Hand (Formular „Zahlung buchen“) zweimal mit gleichen Angaben erfassen. Erwartet: beide gehen (kein Schlüssel).
2. Ohne gekoppelten Verein (lokaler Betrieb) dieselbe Auszugszeile zweimal buchen. Erwartet: die zweite Buchung wird mit „Diese Auszugszeile wurde bereits gebucht …“ abgewiesen.
