# Echtheit der Austauschdatei

Stand 20.11.2026. Getestet wird `dist/index.html` mit zwei Browserprofilen „A“ und „B“ (Beispielverein).

## MT-19-01: Codes austauschen

1. In A und B Seite „Abgleich“, Abschnitt „Dieses Gerät“: Prüfcode und Gerätecode erscheinen.
2. Code von B kopieren (oder als Datei laden), in A bei „Code eines anderen Geräts“ einfügen, „Code prüfen“.

**Erwartet:** Name und Prüfcode von B erscheinen; der Prüfcode ist derselbe wie in B. „Stimmt – vertrauen“
trägt B unter „Vertraute Geräte“ ein; „entfernen“ nimmt es wieder heraus.

## MT-19-02: Datei eines vertrauten Geräts

1. In B eine Änderung machen und exportieren. In A „Datei einlesen“.

**Erwartet:** Ohne Rückfrage eingespielt; unter „Vorschläge“ steht „Echtheit: Gerät bestätigt: B (…) – Inhalt bitte prüfen“.

## MT-19-03: Unbekanntes Gerät, Fälschung, alte Datei

1. A hat B nicht in der Liste: Datei von B einlesen. **Erwartet:** Dialog mit Namen und Prüfcode; „Abbrechen“
   spielt nichts ein; „Vertrauen und einspielen“ nimmt B in die Liste auf und spielt ein.
2. Die Datei (unverschlüsselt) im Texteditor ändern, z. B. ein Wort in `grund`. **Erwartet:** abgelehnt
   (Prüfsumme). Dasselbe mit angepasster Prüfsumme: „Datei abgelehnt: Fälschung erkannt“.
3. Eine ältere Datei ohne Signatur einlesen. **Erwartet:** Warnung „Absender nicht prüfbar“, einspielen nur
   nach „Trotzdem einspielen“; die Vorschläge zeigen „laut Datei, nicht geprüft“.

## MT-19-04: Verschlüsselte Datei

1. In B mit Passphrase exportieren, in A mit der Passphrase einlesen. **Erwartet:** wie MT-19-02 / 13.3.
