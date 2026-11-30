# Persönliche Anmeldung

Stand 19.11.2026. Getestet wird die gebaute Datei `dist/index.html`. Voraussetzung: die Integration
(siehe `docs/ergebnisse/anmeldung.md`) ist eingebaut.

## MT-04-01: Einrichtung des ersten Benutzers

1. App in einem frischen Browserprofil öffnen.
2. Kennung `anna`, Anzeigename `Anna Muster`, Passphrase mit 9 Zeichen in beide Felder („Passphrase“ und
   „Passphrase wiederholen“) eingeben, „Anlegen und anmelden“.
3. Passphrase mit 10 Zeichen eingeben, unter „Passphrase wiederholen“ ein Zeichen anders, „Anlegen und anmelden“.
4. Beide Felder gleich mit 10 Zeichen, „Anlegen und anmelden“.

**Erwartet:** 2. Meldung „mindestens 10 Zeichen“, es wird nichts angelegt. 3. Rot „Die beiden Passphrasen sind
nicht gleich.“, es wird nichts angelegt (UI-9). 4. Anmeldung gelingt, die App öffnet sich.

## MT-04-02: Anmelden, falsche Passphrase, Sperre

1. „Abmelden“ (Seite „Benutzer“). Mit falscher Passphrase fünfmal anmelden.
2. Sofort mit der richtigen Passphrase versuchen.
3. 30 Sekunden warten, mit der richtigen Passphrase anmelden.

**Erwartet:** 1. „Kennung oder Passphrase stimmt nicht.“ 2. „Zu viele Fehlversuche. Bitte … Sekunden
warten.“ 3. Anmeldung gelingt.

## MT-04-03: Weitere Benutzer, Passphrase ändern

1. Seite „Benutzer“: Benutzer `bert` anlegen (Start-Passphrase und „Deine eigene Passphrase“, die des angemeldeten Benutzers; mit falscher eigener Passphrase wird nichts angelegt). Abmelden, als `bert` anmelden.
2. Eigene Passphrase mit falscher alter Passphrase ändern, dann richtig. Die neue Passphrase steht in „Neue
   Passphrase“ und „Neue Passphrase wiederholen“.
3. Noch einmal ändern, unter „Neue Passphrase wiederholen“ ein Zeichen anders.

**Erwartet:** `bert` steht in der Liste; falsche alte Passphrase wird abgelehnt; danach gilt die neue. 3. Rot
„Die beiden Passphrasen sind nicht gleich.“; die Passphrase bleibt die bisherige.

## MT-04-04: Abmeldung nach Leerlauf

1. Anmelden, 15 Minuten nichts anklicken oder tippen.

**Erwartet:** Der Anmeldebildschirm erscheint (Prüfung alle 5 Sekunden, also bis zu 15:05 Minuten).

## MT-04-05: Alles Verschlüsselte liegt im Tresor (local-vault)

Voraussetzung: ein übernommener Bestand und ein Dokument (Seite „Ablegen“). Chrome/Edge, Entwicklerwerkzeuge →
Anwendung → IndexedDB.

1. Die Datenbank `bvv-vault` öffnen: Objektspeicher `blobs` zeigt `bestand`, `bestand:b:…`, `datei:…`, jeweils mit
   `~…#…#0`-Blöcken; der Objektspeicher `vault` enthält unter `bundle` die Schlüsselbund-Einträge (Kennung im Klartext,
   Rest verschlüsselt).
2. In `bv-ablage` gibt es keinen Eintrag `bestand`, `bund`, `datei:…`, `ausgang:liste`, `abgleich:verein`, keinen
   `geraeteschluessel` mehr.
3. Abmelden und neu laden: Die Anmeldemaske erscheint; mit falscher Passphrase bleibt alles zu.

**Erwartet:** Kein Name aus dem Bestand ist als Klartext in `bvv-vault` zu finden; ohne Anmeldung öffnet sich nichts.

## MT-04-06: Zwei Fenster – fremde Änderung am Gerät

Voraussetzung: Chrome/Edge (oder Firefox), ein Benutzer `anna` ist eingerichtet. Zwei Fenster (nicht privat) derselben App-Adresse.

1. In beiden Fenstern als `anna` anmelden.
2. In Fenster 1: Seite „Benutzer“, eigene Passphrase ändern.
3. Fenster 2 ansehen, danach dort mit der alten, dann mit der neuen Passphrase anmelden.
4. In Fenster 1 weiterarbeiten.
5. Gerät in einem Fenster löschen lassen (z. B. Gerätesperre durch den Verein auslösen, siehe `31_sperre.md`, MT-31-05; beide Fenster angemeldet lassen) und das andere Fenster ansehen.

**Erwartet:** 3. Fenster 2 zeigt „Benutzer wurden in einem anderen Fenster geändert – bitte neu anmelden.“ und die Anmeldung; die alte Passphrase wird abgelehnt, die neue gilt. 4. Fenster 1 bleibt angemeldet. 5. Das andere Fenster zeigt entweder „Die Daten dieses Geräts wurden in einem anderen Fenster gelöscht – bitte neu laden.“ mit „Neu laden“ oder (beim Taktprüfen der Sperre) die Sperrseite; es arbeitet nie still mit alten Daten weiter und lädt nicht von selbst in einer Schleife neu.
