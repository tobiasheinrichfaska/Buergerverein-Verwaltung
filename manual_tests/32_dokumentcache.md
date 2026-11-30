# 32 – Dokumente bei Bedarf holen (Zwischenspeicher)

Voraussetzung: angemeldet; Seite „Dokumente“. Die App lädt Dokumentdateien noch nicht auf den Server hoch (Stand 28.11.2026, DOK-1): Ein Dokument, das auf einem anderen Gerät abgelegt wurde, zeigt hier „liegt nicht auf diesem Gerät“, und „Holen und öffnen“ endet mit „Der Server kennt dieses Dokument nicht“. Deshalb prüft heute nur MT-32-01 den Zustand; MT-32-02 bis MT-32-06 gelten erst, wenn das Hochladen gebaut ist.

## MT-32-01: Ohne Server
1. Ein Dokument über „Ablegen“ speichern, dann „Dokumente“ öffnen.
2. Erwartet: Das Dokument zeigt „liegt hier“. Oben steht der Zwischenspeicher mit Anzahl, Größe, Grenze (Standard 200 MB) und freiem Platz.
3. „Von diesem Gerät löschen“ anklicken. Erwartet: Meldung „Nicht gelöscht: … nur auf diesem Gerät, nicht auf dem Server“; das Dokument bleibt.
4. Bei einem aus SPG übernommenen Dokument mit Inhalt auf dem Server: „Holen und öffnen“. Erwartet: verständliche Fehlermeldung („Es ist noch kein Server eingerichtet“ bzw. „Server nicht erreichbar“), nichts wird gespeichert.

## MT-32-02: Dokument holen
1. Ein Dokument, das nur auf dem Server liegt, zeigt „liegt nicht auf diesem Gerät“.
2. „Holen und öffnen“. Erwartet: kurz „wird geholt …“, dann „liegt hier“, die Datei wird heruntergeladen und ist identisch mit dem Original.
3. Noch einmal „Öffnen“. Erwartet: sofort, ohne erneutes Holen (im Netzwerkprotokoll des Servers keine zweite Anfrage).

## MT-32-03: Löschen von diesem Gerät
1. Bei einem geholten Dokument „Von diesem Gerät löschen“.
2. Erwartet: Status wieder „liegt nicht auf diesem Gerät“; der Eintrag und der Verlauf im Bestand bleiben; die Cache-Größe sinkt.

## MT-32-04: Cache leeren und behalten
1. Zwei Dokumente holen; bei einem „Auf diesem Gerät behalten“ anklicken.
2. „Cache leeren“, bestätigen. Erwartet: das nicht behaltene verschwindet vom Gerät, das behaltene und von Hand abgelegte Dateien bleiben.

## MT-32-05: Grenze und Verdrängen
1. Grenze auf 50 MB stellen und Dokumente holen, bis zusammen mehr als 50 MB nötig wären.
2. Erwartet: die am längsten nicht benutzten, nicht behaltenen Dokumente verschwinden vom Gerät, das gerade geholte bleibt. Sind alle Dokumente behalten, kommt „Kein Platz mehr …“ und nichts wird verändert.

## MT-32-06: Server nicht erreichbar
1. Netzwerk des Geräts trennen, ein nicht vorhandenes Dokument holen.
2. Erwartet: Klartext „Der Server ist nicht erreichbar“; bereits vorhandene Dokumente lassen sich weiter öffnen.
