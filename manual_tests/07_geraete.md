# Gerätesperre und Geräteübersicht

Stand 19.11.2026. Getestet wird die gebaute Datei `dist/index.html`. Ohne Vereinsserver gibt es nur das
eigene Gerät und von Hand eingetragene Geräte; die Sperre nach 10 Tagen und das Löschen
stehen in `31_sperre.md`.

## MT-07-01: Seite „Geräte“

1. Die Seite „Geräte“ öffnen.

**Erwartet:** Hinweis „Ohne Vereinsserver zeigt die Liste nur dieses Gerät …“; eine Zeile „Dieses Gerät“
mit „(dieses Gerät)“, Kontakt „noch nie“.

## MT-07-02: Gerät von Hand eintragen, Sortierung, Hervorhebung

1. Zwei Geräte eintragen: Letzter Kontakt vor 8 Tagen und vor 11 Tagen.

**Erwartet:** oben „noch nie“, dann 11 Tage (rot, „Frist abgelaufen“), dann 8 Tage (gelb, „Warnung“).

## MT-07-03: Sperren und Entsperren

1. Ohne Namen: Knöpfe „Sperren“ sind gesperrt. Eigenen Namen eintragen, bei einem Gerät „Sperren“, dann „Entsperren“.
2. Seite neu laden.

**Erwartet:** Stand wechselt; im Sperrprotokoll zwei Einträge mit Name und Zeit; nach dem Neuladen noch da.

## MT-07-04: Ohne Vereinsserver wird nichts gesperrt

1. Die App starten, eine Minute warten, den Tab in den Hintergrund und zurück holen.

**Erwartet:** Keine Sperrseite, keine gelbe Warnleiste (die Sperre ist in der Standardfassung aus, siehe `VITE_SPERRE`;
in der Testfassung immer aus).

## MT-07-05: Sperre mit Löschen (verschoben)

1. Die Datei `31_sperre.md` öffnen (MT-31-01 bis MT-31-05).

**Erwartet:** Dort stehen die Warnung ab Tag 7, die Löschung nach Tag 10, bei zurückgestellter Uhr und bei
Serversperre. Die frühere Maske „Die App ist gesperrt“ gibt es nicht mehr: Ein gesperrtes Gerät löscht seine
Daten (Beschluss 20.11.2026).
