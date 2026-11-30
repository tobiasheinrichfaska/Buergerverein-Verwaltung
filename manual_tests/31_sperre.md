# Sperre mit Löschen

Stand 21.11.2026. Beschluss (des Projekts, 21.11.2026, ändert den vom 20.11.2026): **Die Frist von 10 Tagen löscht, sie sperrt nicht.**
Ein Gerät, das 10 Tage ohne Kontakt zum Server war (Serverzeit), löscht beim Start seine Daten (Bestand, Dokumente,
Schlüsselbund, lokale Benutzer), bleibt aber am Server eingeschrieben und **nicht gesperrt**: es zeigt „Die Daten dieses Geräts
wurden gelöscht …“ und eine Anmeldung, nach der es sich den Stand neu holt (siehe `42_wiederbefuellen.md`). Dasselbe gilt für eine
zurückgestellte Uhr und für „noch nie Kontakt“. **Gesperrt** wird weiterhin nur vom Verein (Geräteübersicht, Server antwortet
„gesperrt“): dann werden die Daten gelöscht und das Gerät zeigt die Sperrseite. Warnung ab Tag 7. Nicht übermittelte Änderungen
gehen beim Löschen verloren (gewollt). Getestet wird eine Fassung, die mit `VITE_SPERRE=fake npm run build` (Entwicklung,
Server-Attrappe meldet sich immer, sperrt nie) oder mit `VITE_SPERRE=an npm run build` (kein Server erreichbar) gebaut wurde.
Die Zeiten sind in der Browser-Konsole von Hand zu setzen (Schlüssel `geraet:letzterKontakt` in der IndexedDB `bv-ablage`).
In der Testfassung ist die Sperre immer aus.

## MT-31-01: Standardfassung und Testfassung sperren nie

**Einstieg:** [Beispielverein (Werkseinstellung)](start:beispielverein)

**Voraussetzungen:** Fassung ohne `VITE_SPERRE` oder die Testfassung.

**Schritte:**

1. Den letzten Kontakt auf vor 40 Tagen setzen und die App neu laden.
   - **Danach:** Keine Warnleiste, keine Sperrseite, die Daten sind da.
2. Eine Minute warten, den Tab in den Hintergrund und zurück holen.
   - **Danach:** Weiterhin nichts; es wird nichts gelöscht.

## MT-31-02: Warnung ab Tag 7 mit „Jetzt abgleichen“

**Voraussetzungen:** Fassung mit `VITE_SPERRE=an` (kein Server erreichbar), Mitglieder und ein Dokument im Bestand.

**Schritte:**

1. Den letzten Kontakt auf vor 6 Tagen setzen, App neu laden.
   - **Danach:** Keine Warnleiste.
2. Auf vor 8 Tagen setzen, App neu laden.
   - **Danach:** Gelbe Leiste „In 2 Tagen werden die Daten auf diesem Gerät gelöscht …“ mit Knopf „Jetzt abgleichen“; die App ist bedienbar.
3. „Jetzt abgleichen“ tippen.
   - **Danach:** „Der Vereinsserver ist nicht erreichbar.“; die Daten sind noch da.
4. Dasselbe mit der Fassung `VITE_SPERRE=fake`.
   - **Danach:** Nach „Jetzt abgleichen“ verschwindet die Leiste.

## MT-31-03: Tag 10 und später löscht der Start ohne Rückfrage, sperrt aber nicht

**Voraussetzungen:** Fassung mit `VITE_SPERRE=an`, Bestand, Dokumente und Benutzer vorhanden, das Gerät ist am Vereinsserver angemeldet.

**Schritte:**

1. Den letzten Kontakt auf vor 10 Tagen setzen, App neu laden.
   - **Danach:** Sofort die Seite „Daten gelöscht“ mit „Die Daten dieses Geräts wurden gelöscht, weil es zu lange keinen Kontakt zum Server hatte.“, der Zeit der Löschung und einer Anmeldung (Benutzername, Passphrase, „Anmelden und Stand holen“). **Nicht** „Dieses Gerät ist gesperrt“. Kein Beispielverein, keine Daten.
2. App noch einmal neu laden.
   - **Danach:** Dieselbe Seite; es kommt keine andere Anmeldung und kein Beispielverein.
3. In den IndexedDB-Datenbanken `bv-ablage` und `bvv-vault` (der Tresor) nachsehen.
   - **Danach:** Bestand, Dokumentdateien, Ausgangsliste, Vereinsschlüssel und der Schlüsselbund (`bundle` in `bvv-vault`, Objektspeicher `vault`; `blobs` ist leer) sowie die Benutzerliste sind weg; Geräteschlüssel, Gerätekennung, die Serveranmeldung (`geraet:serverAnmeldung`) und die Geräteschlüssel der anderen Geräte (`geraet:vertrauensanker`) sind noch da, ebenso `geraet:geloeschtWegenSperre` mit der Zeit. `geraet:gesperrtVomServer` gibt es **nicht**.
4. Ohne Server (Gerät nicht am Server angemeldet): dasselbe wiederholen.
   - **Danach:** Die Seite sagt „Dieses Gerät ist am Vereinsserver nicht angemeldet. Neue Einladung nötig.“ und zeigt keine Anmeldung.

## MT-31-04: Zurückgestellte Uhr

**Voraussetzungen:** Fassung mit `VITE_SPERRE=an`, Kontakt vor 1 Tag.

**Schritte:**

1. App öffnen, die Uhr des Geräts um zwei Tage zurückstellen, App neu laden.
   - **Danach:** Seite „Daten gelöscht“ mit „… weil die Uhr des Geräts zurückgestellt wurde.“ und der Anmeldung (wie MT-31-03), Daten gelöscht, Gerät nicht gesperrt.
2. Dasselbe mit der Fassung `VITE_SPERRE=fake`.
   - **Danach:** Es wird nichts gelöscht, weil der Server erreichbar ist und die Zeit wieder vertraut wird.

## MT-31-05: Server meldet „gesperrt“

**Voraussetzungen:** Fassung mit Server; bis dahin zusätzlich durch `tests/io/serverKontakt.test.ts` und `tests/io/wiederbefuellen.integration.test.ts` abgedeckt.

**Schritte:**

1. Das Gerät in der Geräteübersicht des Vereins sperren, die App öffnen (oder in den Vordergrund holen).
   - **Danach:** Beim ersten Kontakt Seite „Dieses Gerät ist gesperrt, die Daten wurden gelöscht“, auch bei frischem Kontakt; nicht übermittelte Änderungen sind weg. Keine Anmeldung.
2. Ein Gerät, das schon wegen der Frist gelöscht hatte (Seite „Daten gelöscht“), wird jetzt vom Verein gesperrt; dort „Anmelden und Stand holen“ eingeben.
   - **Danach:** „Dieses Gerät ist vom Verein gesperrt.“ und beim nächsten Laden die Sperrseite; es werden keine Daten geholt.
3. Das Gerät im Verein wieder freischalten.
   - **Danach:** Eine neue Einladung ist nötig (neues Gerät), danach holt es sich den Stand wie in MT-42.

## MT-31-06: Speicher beim Start nicht lesbar

**Voraussetzungen:** Chrome oder Edge, die App über eine Webadresse geöffnet (gilt auch bei ausgeschalteter Sperre).

**Schritte:**

1. In den Browser-Einstellungen für diese Adresse das Speichern von Websitedaten blockieren und die App neu laden.
   - **Danach:** Keine weiße Seite, sondern „Der Speicher dieses Geräts ist nicht lesbar“ mit Grund und „Erneut versuchen“; keine Anmeldung, nichts wurde gelöscht. (Verweigert der Browser die Seite ganz, ist dieser Fall hier nicht auslösbar.)
2. Websitedaten wieder erlauben, „Erneut versuchen“ wählen (oder neu laden).
   - **Danach:** Die Anmeldung erscheint, der Bestand ist unverändert.
