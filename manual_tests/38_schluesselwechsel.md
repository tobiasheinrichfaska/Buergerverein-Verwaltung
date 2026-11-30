# Schlüsselwechsel nach einer Sperre

Stand 21.11.2026. Nach der Sperre eines Geräts (oder eines Benutzers) bekommt der Verein einen neuen Vereinsschlüssel (eine neue **Epoche**). Jedes noch zugelassene Gerät erhält ihn in einem eigenen Umschlag, das gesperrte Gerät nie. Neue Änderungen werden nur noch mit dem neuen Schlüssel verschlüsselt; ältere bleiben für die zugelassenen Geräte lesbar. Voraussetzung wie `35_verein_oberflaeche.md`: ein laufender Testserver, ein gegründeter Verein mit dem **Beispielverein** (erfundene Daten) und drei gekoppelte Geräte **A** (Benutzer „anna“, Verwalter-Gerät), **B** (Benutzer „berta“) und **C** (Benutzer „anna“). Nur Erfundenes verwenden.

## MT-38-01: Vor der ersten Sperre
1. An A „Geräte“ öffnen.
2. Erwartet: der Abschnitt „Vereinsschlüssel“ zeigt „Schlüssel der Gründung (Epoche 0), noch nie gewechselt.“ und keine Warnung. „Vereinsschlüssel jetzt wechseln“ ist bedienbar (A darf auf „Geräte“ schreiben).

## MT-38-02: Sperre mit Schlüsselwechsel
1. An A in der Geräteliste bei C „Sperren“, die Rückfrage bestätigen.
2. Erwartet: „„C“ ist gesperrt, auch am Server: … Der Vereinsschlüssel wird gewechselt; das gesperrte Gerät bekommt den neuen nicht.“
3. An A zweimal „Jetzt abgleichen“.
4. Erwartet: „Vereinsschlüssel“ zeigt „Epoche 1 · dieses Gerät verschlüsselt damit.“, keine rote Warnung. Unter „Vorschläge → Meine Änderungen“ steht „Vereinsschlüssel gewechselt (nach einer Sperre)“ als übernommen.
5. An B zweimal abgleichen. Erwartet: an B ebenfalls „Epoche 1 · dieses Gerät verschlüsselt damit.“

## MT-38-03: Neue Änderungen nach dem Wechsel
1. An A ein neues Mitglied „Nora Nachsperre“ anlegen, abgleichen.
2. An B abgleichen. Erwartet: das Mitglied ist an B da; auf „Vorschläge“ zeigen A und B denselben Prüfwert.
3. An C (gesperrt) „Jetzt abgleichen“. Erwartet: „Dieses Gerät ist gesperrt“, die Daten sind gelöscht; „Nora Nachsperre“ war an C nie zu sehen.

## MT-38-04: Ein neues Gerät nach dem Wechsel
1. Ein Gerät **D** für „anna“ nach MT-35-01 koppeln (oder als Ersatz für C: „Ersetzt das gesperrte Gerät“), aufnehmen, an A und D abgleichen.
2. Erwartet: D hat denselben Stand und denselben Prüfwert wie A; D zeigt „Epoche 1 · dieses Gerät verschlüsselt damit.“ (die Kopplung brachte den Schlüssel mit); „Nora Nachsperre“ und die Mitglieder aus der Zeit vor der Sperre sind an D lesbar.

## MT-38-05: Einen Benutzer sperren
1. An A auf „Benutzer“ den Benutzer „berta“ sperren, zweimal abgleichen.
2. Erwartet: an A zeigt „Vereinsschlüssel“ „Epoche 2 …“; B (das Gerät von berta) bekommt den neuen Schlüssel nicht (an B: „dieses Gerät hat erst Epoche 1“, falls B noch abgleichen kann; Änderungen von A nach diesem Zeitpunkt erscheinen an B nicht).

## MT-38-05a: Benutzer entsperren und wieder sperren
Voraussetzung: MT-38-05 ist durchgelaufen (berta gesperrt, Epoche 2).
1. An A auf „Benutzer“ „berta“ entsperren, an A und B je zweimal abgleichen.
2. Erwartet: an A zeigt „Vereinsschlüssel“ weiter „Epoche 2 …“ (Entsperren wechselt nicht); B zeigt danach ebenfalls „Epoche 2 · dieses Gerät verschlüsselt damit.“ (der Umschlag wurde nachgereicht).
3. An A „berta“ wieder sperren, zweimal abgleichen.
4. Erwartet: an A zeigt „Vereinsschlüssel“ jetzt „Epoche 3 …“. **Nicht offensichtlich:** berta stand schon in der Liste der Ausgeschlossenen von Epoche 2; der Wechsel kommt trotzdem, weil B inzwischen den Schlüssel der Epoche 2 bekommen hatte. B erhält Epoche 3 nicht.

## MT-38-06: Ohne Recht, von Hand
1. An einem Gerät eines Benutzers ohne Schreibrecht „Geräte“ die Seite „Geräte“ öffnen. Erwartet: „Vereinsschlüssel jetzt wechseln“ ist gesperrt.
2. An A „Vereinsschlüssel jetzt wechseln“, Rückfrage bestätigen. Erwartet: „Neuer Vereinsschlüssel (Epoche n) angelegt; er gilt, sobald der Abgleich ihn bestätigt.“; nach dem Abgleich an A und an den übrigen zugelassenen Geräten die neue Epoche.
