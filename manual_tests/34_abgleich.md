# Abgleich der Fachdaten mit dem Vereinsserver

Stand 21.11.2026. **Teil 1** ist die Maschine (`src/io/abgleich/`), **Teil 2** die Oberfläche (Seiten „Geräte“, „Benutzer“, „Vorschläge“ mit „Meine Änderungen“ und Prüfmarke, Statuszeile oben). MT-34-01 bis MT-34-03 sind Prüfanweisungen für Entwickler (die automatischen Tests); MT-34-04 bis MT-34-09 führt ein Mensch an zwei Geräten durch. Gründen, Koppeln und die Oberfläche selbst: `35_verein_oberflaeche.md`. Nur Erfundenes verwenden. Voraussetzung für die echten Tests: der Testserver (`server/`, PHP 8.2) nach `33_server.md`; für MT-34-01 und die automatischen Tests PHP 8.2 mit `pdo_sqlite`.

Zwei Geräte heißen **A** und **B**. Beide laufen in der die private Testumgebung (`/api` auf derselben Herkunft). Für „Gerät“ genügt ein zweiter Browser oder ein privates Fenster.

**Vorbereitung für MT-34-04 bis MT-34-08:**
1. An A den erfundenen Beispielverein übernehmen (Seite „Übernahme › Import“, die Datei `beispiel-a-standard.zip`, „In die App übernehmen“). Das geht nur in einer Fassung mit Importmodul; ohne Modul sagt die Seite „Import“ das, dann einen erfundenen Bestand unter „Ich › Sicherung“ einspielen.
2. An A und B die Seite „Geräte“ öffnen und nach `35_verein_oberflaeche.md` MT-35-01 vorgehen: A verbindet sich mit dem Einrichtungscode und gründet den Verein, B wird mit Kopplungstext und Einmalcode gekoppelt und von A aufgenommen.
3. Erwartet: in der Kopfzeile beider Geräte steht „Stand <n> · abgeglichen …“, auf der Seite „Geräte“ stehen beide Geräte in der Liste des Vereins.

## MT-34-01: Die Maschine gegen den echten PHP-Server (Entwickler)
1. Im Hauptordner `npx vitest run tests/io/abgleich --testTimeout=300000` ausführen.
2. Erwartet: alle Tests grün (`integration.test.ts` wird ohne PHP übersprungen und sagt das). In der Ausgabe steht eine Zeile „MESSWERT PHP 500: …“ mit den Zeiten für Gründung, Hochladen und Holen.

## MT-34-02: Zwei Geräte, ein gemeinsamer Stand (Entwickler)
1. Den Test „A founds with the example club; B is coupled with the one-time code …“ ansehen/ausführen.
2. Erwartet: B bekommt nach der Kopplung (Einmalcode) alle Personen des Beispielvereins; die Prüfwerte des Stands (`standPruefwert`) von A und B sind gleich; der Vereinsschlüssel steht auf beiden Geräten, nie auf dem Server.

## MT-34-03: Block fehlt, Abbruch beim Hochladen, doppelte Nummer, Sperre (Entwickler)
1. Den Test „500 members and a fee run …“ ausführen. Erwartet: ein Beitragslauf über 500 Mitgliedschaften geht in Blöcken von A nach B; B wartet an einem fehlenden Block (nichts angewendet) und holt ihn beim zweiten Abruf nach; zwei gleichzeitig angelegte Mitglieder mit derselben Nummer enden mit zwei verschiedenen Nummern (die spätere bekommt die nächste), der Urheber sieht „Nummer neu vergeben“.
2. Den Test „a break in the middle of uploading …“ ausführen. Erwartet: nach einem Abbruch mitten im Hochladen liegt kein Kopf auf dem Server; nach der Wiederaufnahme genau ein Paket; ein Gerät, das der Verwalter sperrt, löscht beim nächsten Abgleich seine Daten.

## MT-34-04: Mit Server arbeiten
1. Auf A ein neues Mitglied anlegen (Seite „Neues Mitglied“, nur Nachname und Eintritt).
2. Erwartet: es erscheint sofort in der Liste von A; in der Kopfzeile steht kurz „1 ausstehend“; auf der Seite „Vorschläge“ unter „Meine Änderungen“ steht „Neues Mitglied – gesendet“, nach wenigen Sekunden (der Abgleich läuft von selbst) „übernommen“.
3. Auf B bei „Geräte“ „Jetzt abgleichen“ anklicken. Erwartet: das Mitglied ist in der Liste von B (Seite „Mitglieder“).
4. An B das Netz trennen und ein Mitglied anlegen, die Seite neu laden. Erwartet: das Mitglied ist noch da; die Kopfzeile sagt „offline“ und „1 ausstehend“, auf „Geräte“ steht, dass die Änderungen auf dem Gerät bleiben und später gesendet werden.
5. Das Netz wieder anschließen. Erwartet: innerhalb einer Minute (oder mit „Jetzt abgleichen“) „abgeglichen“, nichts mehr ausstehend; „Meine Änderungen“ zeigt „übernommen“.

## MT-34-05: Dieselbe Mitgliedsnummer zweimal
1. A und B trennen (Netz aus), an beiden ein neues Mitglied mit derselben Mitgliedsnummer anlegen. Erst A, dann B wieder anschließen und je auf „Jetzt abgleichen“ gehen.
2. Erwartet: an B steht bei diesem Vorgang unter „Meine Änderungen“ „Nummer neu vergeben: <nächste Nummer> (deine Nummer … war schon vergeben)“ und die Zeile ist gelb hervorgehoben; beide Geräte zeigen dieselben zwei Mitglieder.

## MT-34-06: Beitragslauf
1. Auf A einen Beitragslauf für „Ganzes Jahr“ buchen (Seite „Beiträge“), dann abgleichen.
2. Erwartet: B bekommt nach dem Abgleich alle Sollbuchungen; auf B zeigt die Vorschau „0 Sollbuchungen zu buchen“ und „schon gebucht“.
3. Mit getrennten Geräten dieselbe Buchung auf A und B (vor dem Abgleich), dann beide abgleichen. Erwartet: an dem Gerät, das später kommt, steht der Lauf unter „Meine Änderungen“ als „Vorschlag“ mit Begründung; unter „Vorschläge“ erscheint er als eine Zeile „nur als Ganzes“, die dort verworfen werden kann; nichts ist doppelt gebucht.

## MT-34-07: Gerät sperren und ersetzen
1. Auf A bei „Geräte“ in der Zeile von B „Sperren“ anklicken und die Rückfrage bestätigen.
2. Erwartet: „B ist gesperrt, auch am Server“; B steht in der Liste als „gesperrt“.
3. Auf B „Jetzt abgleichen“ anklicken (oder bis zu einer Minute warten). Erwartet: die Seite „Dieses Gerät ist gesperrt“ („die Daten wurden gelöscht“); nach dem Neuladen derselbe Hinweis; die Daten und der Vereinsschlüssel sind weg. A arbeitet weiter.
4. „Entsperren“ gibt es nicht: ein neues Gerät ersetzt das gesperrte. Auf A unter „Weiteres Gerät koppeln“ denselben Benutzer wählen, bei „Ersetzt das gesperrte Gerät“ das gesperrte wählen, Einladung erstellen und das neue Gerät nach MT-35-01 koppeln. Erwartet: das neue Gerät steht als „ersetzt ein gesperrtes Gerät“ in der Liste, das alte als „ersetzt“.

## MT-34-08: Schalter aus (ohne Server)
1. Ein Gerät, das nie mit einem Server verbunden wurde (Abschnitt „Server“ auf „Geräte“ zeigt „noch nicht mit dem Vereinsserver verbunden“), wie bisher benutzen: Mitglied anlegen, Beitragslauf, Zahlung, Austritt.
2. Erwartet: alles wie vor dem Abgleich; in der Kopfzeile steht keine Abgleichzeile; „Verwerfen“ und „Sicherung einspielen“ gehen; die Seite „Benutzer“ legt Benutzer auf diesem Gerät an.

## MT-34-09: Mit Abgleich geht „Sicherung einspielen“ nicht
1. Auf einem Gerät, das zum Verein gehört und die Schreibsperre hält, auf der Seite „Sicherung“ unter „Sicherung einspielen“ eine Sicherungsdatei wählen, öffnen und „Ja, Bestand ersetzen“ wählen.
2. Erwartet: direkt auf der Seite eine rote Meldung „Die Sicherung wurde nicht eingespielt: Mit dem Abgleich zum Vereinsserver geht das nicht: der Bestand gehört dem Verein, nicht diesem Gerät. Der Bestand bleibt unverändert.“; der Bestand ist unverändert.
