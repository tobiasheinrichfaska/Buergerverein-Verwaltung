# Übersicht der Familien

Stand 20.11.2026. Getestet wird `dist/index.html` mit dem Beispielverein (erfundene Daten). Die Seite
„Familien“ ist erst nach der Registrierung durch die Integration erreichbar.

## MT-20-01: Liste und Suche

1. Seite „Familien“ öffnen.
2. Eine Zeile antippen (aufklappen), dann erneut (zuklappen).
3. In „Suche“ eine Mitgliedsnummer, dann einen Nachnamen eingeben.

**Erwartet:** je Familie eine Zeile mit Nummer, Hauptmitglied, Personenzahl, Jahresbeitrag und „Mandat: ja/nein“.
Aufgeklappt stehen Zahler, Beitrag und jede Person mit Rolle und Alter. Die Suche ignoriert Groß-/Kleinschreibung
und Umlaute.

## MT-20-02: Hinweise

1. Oben die Hinweisliste ansehen, die Art im Filter wählen.

**Erwartet:** im Beispielverein erscheinen Hinweise „Nur eine Person“ (Familien mit nur einer Person). Der Zähler
„Hinweise (n)“ und die Zahlen im Filter stimmen mit der Liste überein.

## MT-20-03: Kind wird volljährig

Nur mit der Verdrahtung der Seite:

1. Zu einer Familie ein Kind (Rolle „kind“) aufnehmen, das in den nächsten 90 Tagen 18 wird.

**Erwartet:** Hinweis „Kind wird volljährig“ mit dem Datum des 18. Geburtstags und „Abtrennen prüfen“; ab dem
Geburtstag „Kind volljährig“. „Mitglied öffnen“ öffnet das Mitglied (sobald die Integration es verdrahtet hat).
