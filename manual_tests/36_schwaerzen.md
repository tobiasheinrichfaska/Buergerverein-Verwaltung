# Schwärzen (Art. 17) im Verein

Stand 21.11.2026. Z6: eine Person wird im ganzen Verein geschwärzt – im Bestand, im Protokoll, in allen früheren Änderungen und (nach der Bestätigung durch ein zweites Gerät) auf dem Server. Voraussetzung wie `35_verein_oberflaeche.md`: ein laufender Testserver, ein gegründeter Verein mit dem **Beispielverein** (erfundene Daten) und zwei gekoppelte Geräte **A** (Benutzer „anna“, Verwalter-Gerät) und **B** (Benutzer „berta“). Beide Benutzer haben das Schreibrecht der Seite „Datenschutz“. Nur Erfundenes verwenden.

## MT-36-01: Vorschau und Warnung
1. An A auf „Datenschutz“ eine Person des Beispielvereins wählen (sie muss eine Anschrift und eine Bankverbindung haben).
2. Erwartet: der Abschnitt „Schwärzen (Art. 17)“ nennt, was entfernt wird: Zahl der Felder, Objekte, Einträge und Protokollzeilen, dazu die Arten („Person 1, Anschriften 1, Bankverbindungen 1 …“) und den Satz „Mitgliedschaft, Beitragskonto, Mandate und Ehrungen bleiben (Aufbewahrung).“
3. „Schwärzen …“ ist gesperrt, bis ein Grund eingetragen ist. Grund „Test Art. 17“ eintragen, „Schwärzen …“.
4. Erwartet: eine rote Warnung „Unumkehrbar. Die Werte von <Vorname Nachname> …“ mit dem Hinweis, dass der Server erst nach der Bestätigung durch ein zweites Gerät eines anderen Benutzers löscht und dass **alte Austausch- und Sicherungsdateien außerhalb der App** (z. B. auf einem USB-Stick) unberührt bleiben. „Ja, endgültig schwärzen: <Vorname Nachname>“ ist gesperrt, bis „Verstanden: Das lässt sich nicht rückgängig machen.“ angekreuzt ist. „Abbrechen“ ändert nichts; nach erneutem „Schwärzen …“ ist das Kästchen wieder leer.
5. Bei offener Rückfrage mit angekreuztem Kästchen oben eine **andere** Person wählen. Erwartet: die Rückfrage ist weg, der Grund leer; nichts wird für die neue Person vorausgewählt.

## MT-36-02: Schwärzen und Löschauftrag (zwei Geräte)
1. An A ankreuzen und „Ja, endgültig schwärzen: <Name>“. Erwartet: „Geschwärzt (… Objekte). Nach dem Abgleich: Löschauftrag an den Server senden.“; die Person zeigt keinen Namen, keine Anschrift, keine IBAN mehr (Mitgliederliste und Mitglied-Detail: leere Werte); im Verlauf der Felder stehen die Einträge mit ihren Daten, aber ohne Wert.
2. Abgleichen (Kopfzeile „Stand …“). Unter „Löschaufträge auf dem Server“ erscheint die Schwärzung mit „noch kein Löschauftrag“ und dem Knopf „Löschauftrag senden“. Anklicken. Erwartet: „Löschauftrag gesendet – wartet auf zweites Gerät.“ und in der Zeile „wartet auf zweites Gerät“.
3. An B abgleichen und „Datenschutz“ öffnen. Erwartet: dieselbe Person ist auch an B geschwärzt; die Zeile des Auftrags zeigt „wartet auf Bestätigung“ und „Prüfen und bestätigen“.
4. An B „Prüfen und bestätigen“. Erwartet: „Bestätigt und auf dem Server gelöscht; ein neuer Vollstand liegt dort.“ und in der Zeile „ausgeführt am … (n Pakete, n Dokumente, n Vollstände)“.
5. An A „Datenschutz“ erneut öffnen (oder abgleichen). Erwartet: „ausgeführt am …“ auch an A.
6. Auf dem Server (Verwalter: Geräte-Übersicht `GET /geraete`) steht im Protokoll „schwaerzung-auftrag“, zwei „schwaerzung-signatur“ und „schwaerzung-ausgefuehrt“.

## MT-36-03: Ein neues Gerät findet nichts mehr
1. Ein drittes Gerät **C** nach MT-35-01 koppeln und abgleichen.
2. Erwartet: C hat denselben Stand und denselben Prüfwert wie A und B (Seite „Vorschläge“, Prüfmarke); die geschwärzte Person ist auch an C ohne Namen, Anschrift und IBAN. In „Auskunft (Art. 15)“ für diese Person stehen keine alten Werte (nur leere Einträge).

## MT-36-04: Späte Änderung mit dem alten Namen
1. B offline nehmen. An B den Nachnamen einer zweiten Person ändern (noch nicht senden).
2. An A diese zweite Person schwärzen und abgleichen.
3. B wieder online nehmen und abgleichen.
4. Erwartet: unter „Vorschläge → Meine Änderungen“ an B ist die Änderung „abgelehnt: Inhalt entfernt (geschwärzt): nach der Schwärzung nicht mehr anwendbar“ – **kein Vorschlag**; der alte Name taucht nirgends wieder auf.

## MT-36-05: Ohne Recht, gleicher Benutzer, ohne Verein
1. Berta das Schreibrecht „Datenschutz“ nehmen (Seite „Rechte“ an A), abgleichen. An B ist „Schwärzen …“ gesperrt („Ohne Schreibrecht für „Datenschutz“.“). Ein Löschauftrag von A kann B nicht bestätigen: Meldung „Dieses Gerät ist am Server nicht für den Datenschutz eingetragen …“.
2. Ein zweites Gerät von **anna** bestätigt einen Auftrag von A: Erwartet „Bestätigt – der Server wartet noch auf ein Gerät eines anderen Benutzers.“ (zwei Geräte desselben Benutzers genügen nicht).
3. Ein Gerät, das nicht zum Verein gehört (kein Server): Erwartet im Abschnitt „Schwärzen (Art. 17)“ nur der Hinweis, dass Schwärzen nur im Verein geht; „Anonymisieren“ unter „Löschkandidaten“ bleibt wie bisher (MT-17-03).

## MT-36-06: Nachzügler – weiterer Löschauftrag
1. Ein drittes Gerät **C** koppeln (MT-35-01), abgleichen, dann C offline nehmen. An C den Nachnamen einer Person ändern (noch nicht senden).
2. An A diese Person schwärzen, Löschauftrag senden, an B „Prüfen und bestätigen“ (Auftrag ausgeführt).
3. An A im Abschnitt „Löschaufträge auf dem Server“ „Nachzügler prüfen“ drücken. Erwartet: „Nichts nachzutragen: kein Paket mit altem Inhalt.“
4. C wieder online nehmen und abgleichen (sein Paket mit dem alten Namen kommt erst jetzt auf den Server und wird überall abgelehnt).
5. An A erneut „Nachzügler prüfen“. Erwartet: „Weiterer Löschauftrag gesendet – wartet auf zweites Gerät.“; an B erscheint „Prüfen und bestätigen“; danach „ausgeführt“. Noch einmal „Nachzügler prüfen“: „Nichts nachzutragen …“.
