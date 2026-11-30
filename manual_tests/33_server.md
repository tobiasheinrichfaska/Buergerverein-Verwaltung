# Verbindung zum Vereinsserver

Stand 20.11.2026. Voraussetzung: ein laufender Austauschserver (`server/`, PHP) der Testinstanz, eingerichtet nach `server/README.md`, mit einem Einrichtungscode (`php server/bin/einrichtungscode.php`). Die App spricht den Server unter derselben Adresse wie die Seite an (`/api`); Server und Seite müssen dieselbe Herkunft haben. Nur Erfundenes verwenden. In diesem Schritt wird **kein Fachbestand abgeglichen**: es geht nur um Anmeldung, Lebenszeichen und Sperre. Die Seite „Geräte“ (Bereich Verein) hat unten den Abschnitt „Server“.

## MT-33-01: Das erste Gerät mit dem Einrichtungscode verbinden
1. Als angemeldeter Benutzer die Seite „Geräte“ öffnen und zum Abschnitt „Server“ blättern.
2. Erwartet: „Dieses Gerät ist noch nicht mit dem Vereinsserver verbunden“, die Adresse steht auf „/api“, darunter ein Prüfcode dieses Geräts (acht Vierergruppen).
3. Einen falschen Code eingeben, „Mit dem Server verbinden“ anklicken. Erwartet: rote Meldung „Der Einrichtungscode stimmt nicht.“; das Gerät bleibt unverbunden.
4. Den richtigen Einrichtungscode eingeben, „Mit dem Server verbinden“ anklicken.
5. Erwartet: grüne Meldung „Mit dem Server verbunden (Verwalter-Gerät).“, der Abschnitt zeigt „Verbunden mit /api (Verwalter-Gerät). Letzter Kontakt: <jetzt>“.
6. Die Seite neu laden. Erwartet: der Abschnitt zeigt weiter „Verbunden“, der letzte Kontakt bleibt erhalten.

## MT-33-02: Kontakt aufnehmen und Prüfcode vergleichen
1. Im Abschnitt „Server“ „Jetzt Kontakt aufnehmen“ anklicken.
2. Erwartet: „Der Server hat geantwortet.“, der letzte Kontakt ist die aktuelle Zeit.
3. Am Server die Geräteliste ansehen (Verwalter-Gerät, `GET /api/geraete`). Erwartet: dieses Gerät steht mit der Bezeichnung „Dieses Gerät“ und dem Prüfcode aus Schritt 2 von MT-33-01 (ohne Leerzeichen) in der Liste, „Tage ohne Kontakt“ ist 0.

## MT-33-03: Ein zweites Gerät mit einer Einladung verbinden
1. Am Verwalter-Gerät eine Einladung erzeugen (`POST /api/geraete/einladung`, signiert; bis die Seite dafür gebaut ist, mit dem Werkzeug des Verwaltungs-PCs) und den Einladungscode (32 Zeichen) notieren.
2. Auf einem zweiten Gerät (anderer Browser oder privates Fenster) den Abschnitt „Server“ öffnen, den Einladungscode eingeben, „Mit dem Server verbinden“ anklicken.
3. Erwartet: „Mit dem Server verbunden.“ (ohne „Verwalter-Gerät“).
4. Denselben Einladungscode auf einem dritten Gerät eingeben. Erwartet: Fehlermeldung, die Einladung ist ungültig, abgelaufen oder schon benutzt.
5. Den Einrichtungscode auf einem vierten Gerät eingeben. Erwartet: „Die Einrichtung ist abgeschlossen. Eine Einladung eines Verwalter-Geräts ist nötig.“

## MT-33-04: Server nicht erreichbar
1. Am verbundenen Gerät die Netzverbindung trennen (oder den Server anhalten).
2. „Jetzt Kontakt aufnehmen“ anklicken.
3. Erwartet: rote Meldung „Der Server ist nicht erreichbar.“; der letzte Kontakt bleibt unverändert; die App arbeitet mit dem vorhandenen Bestand weiter.

## MT-33-05: Sperre durch den Verein
Voraussetzung: die App wurde mit `VITE_SPERRE=an` gebaut (in der Testfassung ist die Sperre immer aus; dann nur Schritt 1–2 und 5).
1. Am Verwalter-Gerät das zweite Gerät sperren (`POST /api/geraete/sperren` mit seiner Gerätekennung).
2. Am zweiten Gerät „Jetzt Kontakt aufnehmen“ anklicken. Erwartet: rote Meldung „Dieses Gerät ist vom Verein gesperrt.“; bei gebauter Sperre zeigt die App „Dieses Gerät ist gesperrt, die Daten wurden gelöscht.“
3. Am Verwalter-Gerät das Gerät wieder entsperren (`/api/geraete/entsperren`).
4. Am zweiten Gerät „Jetzt Kontakt aufnehmen“ erneut anklicken. Erwartet in der Testfassung: „Der Server hat geantwortet.“ (mit gebauter Sperre sind die Daten gelöscht und eine neue Einladung ist nötig).
5. Am ersten Gerät „Vom Server trennen“ anklicken und bestätigen. Erwartet: „Vom Server getrennt.“, der Abschnitt zeigt wieder das Eingabefeld für den Code; die Daten auf dem Gerät bleiben.

## MT-33-06: Kein Link „Tester einladen“ in der Testfassung
1. Die Testfassung im Testbereich des Webspace öffnen und den Kopf der Testseite ansehen.
2. Erwartet: neben „App neu starten“, „App vollständig zurücksetzen“ und „Bericht senden“ gibt es keinen Link „Tester einladen“.
