# Abgleich, Server und Speicher: Nachträge der Prüfrunde 4

Stand 28.11.2026. Nur erfundene Daten (Beispielverein). Voraussetzung wie `42_wiederbefuellen.md`: ein gegründeter
Verein am Testserver mit den Geräten A (Verwalter, anna) und B (berta), wo nötig mit `benutzerrechte` an.

Automatisch getestet und hier nicht wiederholt: ein geschwärzter Feldteil mit Werten wird abgelehnt (ABG-7,
`tests/logic/abgleich/schwaerzen.test.ts`), eine eigene Änderung, unter deren Nummer der Server etwas anderes hat,
steht unter „Meine Änderungen“ als „abgelehnt“ (ABG-10, `tests/logic/abgleich/fachvorgang.test.ts`), ein Gerät ohne
den Schlüssel einer Epoche stellt keinen Löschauftrag (ABG-11, `tests/io/abgleich/schwaerzen.test.ts`), eine Sicherung
mit Dateien über 250 MB wird abgelehnt (SPE-6, `tests/logic/speicher/sicherung-dateien.test.ts`).

## MT-44-01: Neue Passphrase am Vereinsserver nachholen (SRV-11)

1. Auf B als berta angemeldet: das Netz trennen.
   Die Statuszeile zeigt „offline“.
2. Auf „Benutzer“ unter „Eigene Passphrase ändern“ die alte und zweimal eine neue Passphrase eingeben, „Ändern“.
   Oben steht „Passphrase geändert. Am Vereinsserver nicht geändert: Der Vereinsserver ist nicht erreichbar. Lokal
   gilt die neue Passphrase; „Neue Passphrase am Vereinsserver nachholen“ (Seite „Benutzer“) holt es später nach.“
3. Das Netz wieder anschließen.
   Die Statuszeile zeigt nach höchstens einer Minute wieder „abgeglichen“.
4. Auf „Benutzer“ „Neue Passphrase am Vereinsserver nachholen“ aufklappen.
   Zwei Felder: „Alte Passphrase (die am Server noch gilt)“ und „Jetzige Passphrase (mit der Du Dich hier anmeldest)“.
5. Die alte Passphrase und unter „Jetzige Passphrase“ eine falsche eingeben, „Am Server nachholen“.
   Rot: „Am Vereinsserver nicht geändert: Die jetzige Passphrase stimmt nicht …“. Am Server ändert sich nichts.
6. Die alte und die richtige jetzige Passphrase eingeben, „Am Server nachholen“.
   Grün: „Auch am Vereinsserver geändert (Anmeldung und Schlüssel).“ Die Felder sind leer.
7. Abmelden und auf einem gelöschten Gerät (MT-42-02) mit berta und der **neuen** Passphrase anmelden.
   Das Gerät füllt sich neu; mit der alten Passphrase geht es nicht mehr.

## MT-44-02: Anmeldung am Server nach einem Netzfehler (SRV-4)

1. Auf A (anna, mit Schreibrecht, `benutzerrechte` an) das Netz trennen und die App neu laden, dann anmelden.
   Oben steht keine Leiste „Schreibsperre“ (ohne Anmeldung am Server gibt es keine).
2. Das Netz wieder anschließen und höchstens zwei Minuten warten.
   Die Leiste „Schreibsperre“ erscheint mit „Schreiben“; ohne Neuladen.
3. Abmelden, mit einem Benutzer anmelden, den der Server nicht kennt (z. B. carl aus MT-42-01), und zwei Minuten
   warten.
   Die Leiste erscheint nicht; die App versucht die Anmeldung am Server nicht wieder und wieder.

## MT-44-03: Dokument vom Server laden, wenn Benutzerrechte an sind (SRV-13)

1. Auf A ein Dokument zu einer Person ablegen und abgleichen.
   Auf B kommt der Dokumentdatensatz an, die Datei liegt noch nicht auf B.
2. Auf B auf „Dokumente“ beim Dokument „Herunterladen“ anklicken.
   Die Datei wird geladen und ist dieselbe wie auf A; keine Meldung „Bitte am Server anmelden“.

## MT-44-04: Gekoppelt, aber noch nicht aufgenommen (ABG-9)

1. Ein neues Gerät C mit einer Einladung koppeln, A die Antwort von C aber noch **nicht** aufnehmen lassen.
   C zeigt, dass es auf die Aufnahme wartet.
2. Auf C ein Mitglied ändern und „Speichern“ anklicken.
   Rot: „Dieses Gerät ist im Verein noch nicht aufgenommen. Bitte warten, bis das einladende Gerät es aufgenommen
   hat, dann erneut versuchen.“ Unter „Meine Änderungen“ steht nichts Neues.
3. Auf A die Antwort von C aufnehmen und abgleichen, dann auf C abgleichen.
   C ist aufgenommen.
4. Auf C dieselbe Änderung noch einmal speichern.
   Sie wird gespeichert und kommt bei A an.

## MT-44-05: Wiederbefüllen, das länger als eine Minute dauert (SPE-2)

Fassung mit `VITE_SPERRE=an`, ein großer Testbestand (oder ein langsames Netz, in den Entwicklerwerkzeugen gedrosselt).

1. B wie in MT-42-02 Schritt 1 löschen lassen.
   Die Seite „Daten gelöscht“ erscheint.
2. Anmelden und „Anmelden und Stand holen“ anklicken, die Seite sichtbar lassen und mehr als eine Minute warten.
   Das Holen läuft weiter bis zum Ende; es beginnt nicht von vorn, und danach erscheint die Anmeldung der App.
3. Mit berta anmelden.
   Die Mitglieder sind da.

## MT-44-06: Sicherung bei fehlenden und zu großen Dateien (SPE-6, SPE-8)

1. Auf B (die Datei eines Dokuments liegt nur auf A, siehe MT-44-03 Schritt 1) „Ich › Sicherung“, Passphrase
   zweimal, „Dokumentdateien mitsichern“ angehakt, „Sicherung speichern (Datei)“.
   Gespeichert; gelb darunter: „1 Dokument hat seine Datei nicht auf diesem Gerät: sie fehlt in der Sicherung.“
2. Auf einem Gerät mit mehr als 250 MB Dokumentdateien (viele Testdateien bis 10 MB) dasselbe tun.
   Rot: „Die Dokumentdateien sind zusammen … MB groß; mit Dateien geht eine Sicherung nur bis 250,0 MB …“, darunter
   der Knopf „Ohne Dateien sichern“. Es wird keine Datei heruntergeladen.
3. „Ohne Dateien sichern“ anklicken.
   Die Sicherung wird heruntergeladen (ohne Dateien).

## MT-44-07: Zweiter Tab, der nur liest (SPE-10, SPE-11)

1. Auf A ein Dokument öffnen (es liegt damit im Zwischenspeicher), dann die App in einem zweiten Tab öffnen.
   Der zweite Tab ist nur zum Lesen.
2. Im zweiten Tab auf „Dokumente“ dasselbe Dokument öffnen.
   Es öffnet sich; keine Meldung „Nicht gespeichert: dieser Tab ist nur zum Lesen …“.
3. Fassung mit `VITE_SPERRE=an`: den ersten Tab in den Hintergrund legen, im zweiten Tab bleiben; auf B das Gerät A
   in der Geräteübersicht sperren und eine Minute warten.
   Der zweite Tab zeigt „Dieses Gerät ist gesperrt“; die Daten sind gelöscht, auch ohne dass der erste Tab nach
   vorn kommt.
