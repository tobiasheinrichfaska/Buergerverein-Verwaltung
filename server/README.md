# Sicherungs- und Austauschserver (PHP)

Kleiner Server für ein Webspace-Paket mit PHP und MySQL/MariaDB: Die Geräte halten den Bestand verschlüsselt, der Server ist nur **sichernder Austauschpunkt**. Er speichert undurchsichtige Blöcke, **liest keine Inhalte und prüft keine Fachregeln**.

Voraussetzungen: PHP 8.2 oder neuer mit `pdo_mysql` (Betrieb) bzw. `pdo_sqlite` (Entwicklung), `openssl`. Kein Composer, kein Node zur Laufzeit.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `public/api.php` | der einzige Eingang; Routen aus dem Pfad nach `/api.php` oder `/api` |
| `public/.htaccess`, `public/.user.ini` | nur Umschreibung `/api/...` → `api.php` und Kopfzeilen; keine Geheimnisse |
| `src/` | `App` (Ablauf und Routen), `Anfrage`/`Antwort`/`Inhalt`, `Pruefer` (ECDSA), `Geraete`, `Pakete`, `Dateiablage`, `Ratenbegrenzung`, `Datenbank` (Verbindung), `Migrationen` (Schema in nummerierten Schritten) |
| `config.example.php` | Vorlage; die echte `config.php` liegt **außerhalb der Dokumentwurzel** und wird nie eingecheckt |
| `bin/einrichtungscode.php`, `bin/installieren.php` | Einrichtungscode samt Hash erzeugen; Tabellen anlegen (macht die API beim ersten Aufruf auch selbst) |
| `tests/run.php` | Tests: `php server/tests/run.php` (eigene Assert-Funktion, kein Composer nötig; letzter Test startet `php -S` und spricht echtes HTTP) |

## Schnittstelle (JSON, alles hinter `/api`)

Jede Anfrage außer `POST /geraete/anmelden` und der Einladung per Einrichtungscode trägt vier Kopfzeilen:

- `X-Geraet`: Gerätekennung (32 Kleinbuchstaben/Ziffern hex)
- `X-Zaehler`: ganze Zahl, je Gerät **streng wachsend** (sonst 409)
- `X-Einmalwert`: 8–64 Zeichen `A-Za-z0-9_-`
- `X-Signatur`: ECDSA P-256 / SHA-256, Base64 oder Base64url; DER **oder** rohes `r||s` (64 Byte, wie WebCrypto es liefert)

Signiert wird der UTF-8-Text, Zeilen durch LF getrennt:

```
bv-anfrage:1
<METHODE>
<Pfad ohne /api, mit ?Abfrage falls vorhanden>
<SHA-256 des Körpers in Hex, leerer Körper = Hash des leeren Strings>
<X-Zaehler>
<X-Einmalwert>
```

Der Server kennt nur den öffentlichen Schlüssel (SPKI, Base64). Unbekanntes Gerät oder falsche Signatur: 401. Gesperrtes Gerät: auf **jeden** Aufruf HTTP 403 mit genau `{"gesperrt":true}`. Jeder gültige Aufruf setzt den letzten Kontakt (Serverzeit).

| Route | Zweck |
|---|---|
| `POST /geraete/einladung` | Einladung (7 Tage, einmal). Entweder signiert von einem Verwalter-Gerät (`{"verwalter":false}`) oder ohne Signatur mit `{"einrichtungscode":"…"}` — nur solange es kein aktives Verwalter-Gerät gibt. Antwort `{einladungscode, gueltigBis}` |
| `POST /geraete/anmelden` | `{einladungscode, geraetId, oeffentlicherSchluessel, pruefcode, bezeichnung?}`; nur P-256-Schlüssel. Der Server legt den SHA-256 des Schlüssels in der Geräteliste offen, damit der Verwalter den Prüfcode vergleichen kann |
| `POST /geraete/lebenszeichen` | setzt den Kontakt, liefert `serverzeit` (für Karenzzeit und Uhr-Zurückstellung) |
| `POST /geraete/sperren`, `/entsperren` | `{geraetId}`, nur Verwalter-Gerät |
| `GET /geraete` | Geräteübersicht für Verwalter (letzter Kontakt, Tage ohne Kontakt, gesperrt) und `protokoll`: die letzten 50 Einträge des Serverprotokolls (Rechteauszug, Löschaufträge, Signaturen, Ausführung) |
| `POST /pakete` | `{block: Base64 (≤ 256 KB entpackt), signatur}` → `{nr, kennung, neu}`; lückenlose globale Nummer; gleicher Block (SHA-256) gibt dieselbe Nummer zurück (200 statt 201). Die Signatur des Pakets speichert der Server unverändert, die Geräte prüfen sie |
| `GET /pakete?seit=N&limit=K` | Pakete mit Nummer > N (höchstens 500, Antwort weich auf ca. 8 MB begrenzt); `mehr` zeigt Fortsetzung an |
| `PUT /dokumente/<sha256>` | Bytes (`application/octet-stream`, ≤ 10 MB); Server prüft, dass der SHA-256 der Bytes die Kennung ist (sonst 422) |
| `GET`, `HEAD /dokumente/<sha256>` | Abruf / Existenz; `DELETE` nur Verwalter-Gerät |
| `PUT /vollstaende/<jjjj-mm-tt>` | verschlüsselter Vollstand (≤ 64 MB); derselbe Tag wird ersetzt |
| `GET /vollstaende`, `GET /vollstaende/<id>` | Liste (neueste zuerst) / Abruf |
| `POST /geraete/rechteauszug` | Z6, nur Verwalter-Gerät: `{eintraege: [{geraetId, benutzer, datenschutz}]}` ersetzt den Rechteauszug (welches Gerät gehört welchem Benutzer, darf er „Datenschutz“ schreiben) |
| `POST /schwaerzungen` | Z6: `{auftrag, signatur}` — Löschauftrag `bv-schwaerzung:1` unterschreiben (Signatur über `bv-schwaerzung-signatur:1\n<SHA-256 des Auftrags>`). Mit zwei gültigen Signaturen zweier Geräte **verschiedener** Benutzer, beide im Auszug berechtigt, wird sofort ausgeführt: Pakete durch die vorher als Dokument abgelegten geschwärzten Kopien ersetzen (gleiche Nummer), Dokumente und Vollstände löschen. 403 `nicht-berechtigt`, 400 `signatur-falsch`/`auftrag-ungueltig`, 422 `kopie-fehlt`/`paket-anders`/`paket-unbekannt`. Als `ausgefuehrt` gilt ein Auftrag erst, wenn auch die Dateien gelöscht sind; scheitert das, holen es die Wiederholung oder `GET /schwaerzungen` nach. Sonst ändert eine Wiederholung nichts |
| `GET /schwaerzungen` | Z6: die Aufträge (neueste zuerst, höchstens 50) mit Zustand und Signaturen |

### F′: Benutzer, Schreibsperre, Vorschläge (Beschluss 21.11.2026)

Neben dem Gerät gibt es jetzt **Benutzer** mit einem **Leserecht** und einem **Schreibrecht** (Schreiben schließt Lesen ein) und **eine Schreibsperre für die ganze App**: nur ihr Halter darf Pakete anfügen. Schalter `benutzerrechte` in `config.php` (Standard **aus**, dann gilt alles wie bisher; die F′-Routen unten gelten immer): an = Lesen braucht eine Anmeldung mit Leserecht, Schreiben die Sperre. Ein Gerät braucht trotzdem sein Gerätekonto (signierte Anfrage); die Anmeldung kommt als Kopfzeile `X-Sitzung` dazu und gilt nur für dieses Gerät.

| Route | Wer | Zweck |
|---|---|---|
| `POST /benutzer`, `GET /benutzer`, `POST /benutzer/rechte`, `POST /benutzer/entfernen` | Verwalter-Gerät | Benutzer anlegen `{name, auth, lesen, schreiben, bund}`, auflisten, Rechte setzen, entfernen |
| `POST /benutzer/anmelden` | Gerät | `{name, auth}`: nur bei richtigem Geheimnis kommt `{sitzung, gueltigBis, lesen, schreiben, bund}`; 5 Versuche je Minute und Benutzer (429) |
| `POST /benutzer/passphrase`, `POST /benutzer/abmelden` | Anmeldung | neue Passphrase `{authAlt, authNeu, bund}`; Abmelden |
| `GET /sperre` | Leser | Stand der Sperre `{frei \| art, benutzer, seit, bis, …}`, Kopf (höchste Paketnummer); mit `X-Sperrmarke`: `meine {gueltig, aufgehoben}` |
| `POST /sperre` | Schreiber | `{art: online \| offline, stand, bis?}`: nimmt die Sperre (nur wenn `stand` = Kopf, sonst 409 `nicht-aktuell`); belegt: 423 mit dem Halter. Antwort: `marke`, `epoche`, `basisNr` |
| `POST /sperre/signal`, `/sperre/freigeben` | Halter | Lebenszeichen `{marke}` (409 `sperre-verloren`, wenn jemand anders sie hat); zurückgeben |
| `POST /sperre/aufheben` | Schreiber | hebt die Sperre eines anderen auf (Serverprotokoll) |
| `POST /vorschlaege`, `GET /vorschlaege?seit=N`, `DELETE /vorschlaege/<nr>` | früherer Halter / Schreiber | was der Halter einer aufgehobenen Sperre noch hat (Kopfzeile `X-Sperrmarke` der alten Sperre), als verschlüsselte Blöcke abseits der Pakete |

- **Online-Sperre:** der Halter sendet Lebenszeichen; 5 Minuten nach dem letzten (auch ein Schreibzugriff zählt) darf jeder andere sie nehmen. Hat niemand sie genommen, belebt das nächste Lebenszeichen oder Paket sie wieder. **Offline-Sperre:** bleibt, bis sie zurückgegeben oder aufgehoben wird; `bis` (höchstens 8 Tage voraus) ist nur das geplante Ende. Die Zeit zählt der Server.
- `POST /pakete` braucht `X-Sperrmarke` (der Halter, dasselbe Gerät). `PUT /vollstaende/<tag>` braucht `X-Bis-Nr` (= Kopf) und entweder die Marke oder eine bestehende Offline-Sperre (der Kopf bewegt sich dann nicht). Danach räumt der Server die Vollstände auf: behalten wird der neueste Vollstand je Tag der letzten 4 Tage, je Woche der letzten 4 Wochen, je Monat der letzten 12 Monate (höchstens 20). **Pakete löscht er nicht** (Entscheidung 27.11.2026, Befund SRV-1/ABG-1): Ein Paket dürfte erst weg, wenn jedes nicht gesperrte Gerät es schon übernommen hat oder ein zweites Gerät einen Vollstand bestätigt hat, der es enthält. Beides kann der Server nicht feststellen. `seit` beim Abruf ist kein Nachweis für den Stand eines Geräts (beim Beitreten und bei der Suche nach Umschlägen liest ein Gerät auch weiter vorn), und eine Prüfmarke ist ein verschlüsselter Vorgang. Der Speicher wächst dadurch mit; das ist so gewollt. `GET /pakete` nennt weiter `aelteste`: Fehlen die ersten Pakete trotzdem (etwa nach dem Einspielen einer Teilsicherung oder bei einem älteren Serverstand), meldet das Gerät „kann nicht weiter abgleichen“ und braucht einen bestätigten Vollstand.
- **Schlüssel (Weg A):** Das Gerät leitet aus der Passphrase ein **Anmeldegeheimnis** ab (getrennt vom Schlüssel, der den Datenschlüssel einwickelt); der Server speichert nur einen Hash davon und gibt den eingewickelten Schlüssel (`bund`, für ihn undurchsichtig, höchstens 4 KB) nur bei richtiger Anmeldung heraus. Er sieht weder Passphrase noch Datenschlüssel. Wer eine Datenbankkopie hat, kann das Passwort offline raten: starke Passphrasen.
- Neue Tabellen: `benutzer`, `sitzungen`, `schreibsperre`, `aufgehobene_sperren`, `vorschlaege`; Spalten `vollstaende.bis_nr` und `schwaerzungen.dateien_geloescht`.

Fehler sind nur `{"fehler":"<kurzer-code>"}`, nie Interna. Ratenbegrenzung steht in der Datenbank (je Gerät 300/Minute, je Adresse 600/Minute, ohne Anmeldung 20/Minute je Adresse; 429 mit `Retry-After`). **Hinter einem Reverse-Proxy** sieht der Server nur `REMOTE_ADDR` (kein `X-Forwarded-For`): alle Clients teilen sich dann eine Adresse und damit auch die Grenze von 20/Minute ohne Anmeldung. Die Anmeldung (`/benutzer/anmelden`, `/benutzer/passphrase`) zählt nur **Fehlversuche**, je Benutzername **und** Gerät (5 pro Minute, danach 429, auch bei richtigem Geheimnis); Fehlversuche anderer Geräte sperren niemanden aus. Jeder Versuch wird vor der Prüfung gezählt (ein richtiges Geheimnis nimmt seine Zählung zurück), gleichzeitige Versuche umgehen die Grenze also nicht. Benutzernamen gelten genau so, wie sie angelegt sind, auch wo MariaDB Groß- und Kleinschreibung nicht unterscheidet. Signierte Routen ohne `X-Geraet`/`X-Signatur` oder von einem unbekannten Gerät werden mit 401 abgelehnt, **bevor** der Body gelesen wird. Optional begrenzt `speicher_grenze_bytes` in `config.php` (Standard `0` = aus) die Summe aller gespeicherten Dokumente und Vollstände; wird sie überschritten, antworten Schreibzugriffe mit 413 `zu-gross` (Pakete zählen nicht). Nimmt die Platte (oder der Temp-Ordner) weniger Bytes an als gesendet, antwortet der Server mit 507 `speicher-voll` und speichert nichts; die vorhandene Datei bleibt. Ein Dokument, dessen Datei nicht die gespeicherte Größe hat, gilt als fehlend (404) und wird beim nächsten Senden neu geschrieben. Zeitstempel sind immer Serverzeit. Kein CORS: ein `Origin`, das nicht zum `Host` passt, wird mit 403 abgelehnt, es werden keine CORS-Kopfzeilen gesendet. Erlaubt sind nur GET, HEAD, POST, PUT, DELETE.

## Schema-Migrationen

Das Schema steht nur in `src/Migrationen.php`, in der geordneten Liste `liste()` (Nummer, Name, Funktion). Die Tabelle `schema_version` merkt sich, welche Nummern gelaufen sind. `api.php` fragt je Anfrage nur `MAX(version)` ab und migriert nur, wenn die Datenbank unter der höchsten Nummer der Liste liegt.

**Eine Änderung am Schema hinzufügen:**

1. In `Migrationen.php` eine neue Funktion `m2(PDO $pdo)` schreiben und in `liste()` als nächste Nummer eintragen (`2 => ['name' => '…', 'aufruf' => self::m2(...)]`). Eine schon ausgelieferte Nummer nie ändern.
2. Die Funktion muss **wiederholbar** sein (`CREATE TABLE IF NOT EXISTS`, Spalte erst prüfen, bevor `ALTER TABLE`), weil MySQL/MariaDB DDL nicht zurückrollen kann.
3. Nur vorbereitete Anweisungen, keinen benannten Parameter doppelt in einer Anweisung (prüft `tests/build/serverSql.test.ts`), portables SQL für SQLite und MariaDB.
4. Einen Test in `tests/run.php` ergänzen und `php server/tests/run.php` laufen lassen (SQLite; mit `BV_TEST_DSN` auch MariaDB).

**Ablauf und Gleichzeitigkeit:** Jede Migration läuft unter SQLite in einer Transaktion zusammen mit ihrem Eintrag in `schema_version` (alles oder nichts). Unter MySQL/MariaDB gibt es wegen der impliziten Commits von DDL keine Transaktion; dort wird der Eintrag erst nach Erfolg geschrieben, und eine Namenssperre (`GET_LOCK`) hält gleichzeitige Anfragen auseinander. Scheitert eine Migration, bleibt die Version stehen und die nächste Anfrage versucht es erneut; ist sie in der Zwischenzeit von einer anderen Anfrage eingetragen worden, gilt sie als erledigt.

## Einrichtung auf einem PHP-Webspace

1. **Eigene Subdomain** für die Live-Instanz (und eine zweite für Test), Dokumentwurzel der Subdomain auf den Ordner `public/` legen. **Die Dokumentwurzel MUSS `public/` sein**, nicht der Ordner darüber (sonst wären `config.php`, `src/` und `storage/` über das Web erreichbar; `server/.htaccess` ist nur ein Notnetz). **Auf nginx wird `.htaccess` ignoriert:** dort `config.php` und `storage/` ausdrücklich sperren (z. B. `location ~ ^/(config\.php|storage/) { deny all; }`) und die Umschreibung `/api/…` → `api.php` selbst einrichten. Alles andere (`src/`, `config.php`, `storage/`) liegt eine Ebene darüber und ist nicht über das Web erreichbar. Lässt das Paket keine freie Dokumentwurzel zu, `src/`, `config.php` und `storage/` in einen Ordner **über** der Wurzel legen und die `require`-Pfade in `public/api.php` anpassen.
2. **MySQL-Datenbank** im Kundenbereich des Anbieters anlegen, `config.example.php` nach `config.php` kopieren, DSN (`mysql:host=…;dbname=…;charset=utf8mb4`), Benutzer und Passwort eintragen. Die Zugangsdaten stehen nur dort.
3. **Einrichtungscode:** am eigenen Rechner `php server/bin/einrichtungscode.php` ausführen, den Code notieren (nur für die erste Geräteeinrichtung) und nur den Hash in `config.php` eintragen. Das erste Gerät lässt sich damit als Verwalter einladen; danach funktioniert der Code nicht mehr, solange ein aktives Verwalter-Gerät existiert (Wiederherstellung, wenn alle gesperrt sind). **Empfehlung:** `einrichtungscode_hash` nach der ersten Einrichtung aus `config.php` entfernen (leer lassen); bei Bedarf (Wiederherstellung) einen neuen Code erzeugen und den Hash wieder eintragen.
4. Die Tabellen entstehen beim ersten Aufruf von selbst (Tabelle `schema_version`, siehe „Schema-Migrationen“) oder mit `php server/bin/installieren.php`.
4b. **Tests gegen MariaDB/MySQL:** `php server/tests/run.php` nimmt SQLite. Mit den Umgebungsvariablen `BV_TEST_DSN`, `BV_TEST_USER`, `BV_TEST_PASS` läuft derselbe Satz gegen eine Wegwerf-Datenbank (alle Tabellen werden vor jedem Test gelöscht; nie die echte Datenbank angeben). Zuletzt 468 Prüfungen ok auf MariaDB 10.11.
4a. **Rechte am Server:** `config.example.php` enthält `'benutzerrechte' => false`. Bei `false` darf jedes angemeldete Gerät lesen und schreiben, die Rechte und die Schreibsperre gelten nur in der Oberfläche. Auf `true` setzen, sobald Benutzer angelegt sind: dann verlangt der Server fürs Lesen ein Leserecht und fürs Schreiben die Schreibsperre.
5. `storage/` für den PHP-Benutzer beschreibbar anlegen (Rechte 0700), **nicht** unter `public/`. Der Server legt dort selbst eine `.htaccess` mit `Require all denied` (und `Deny from all` für alte Apache-Versionen) an; unter nginx gilt das nicht (siehe Schritt 1). Eine SQLite-Datei bekommt die Rechte 0600.
6. HTTPS erzwingen (Zertifikat des Anbieters für die Subdomain); die `.htaccess` setzt HSTS.

## Umgebung prüfen

`bin/umgebung-pruefen.php` ist ein eigenständiges Prüfskript (eine Datei, ohne Datenbank, Konfiguration und übrigen Servercode). Es misst PHP-Version, Erweiterungen, Passwort-Hashing (bcrypt, Argon2id) samt Zeiten, Grenzen (`max_execution_time`, `memory_limit`, …), HTTPS-Erkennung, den `__Host-`-Cookie und die Laufzeit beim Ausliefern eines größeren Bestands. Es schreibt nichts außer einer kurzen Temp-Datei, die es sofort wieder löscht, und gibt keine Pfade, Umgebungsvariablen oder `phpinfo()` aus.

1. In der Datei `ZUGANGSCODE` (oben) auf einen eigenen, mindestens 12 Zeichen langen Wert ändern. Solange der Platzhalter `HIER-AENDERN` steht, verweigert das Skript die Ausführung. Den Code nicht einchecken.
2. Die Datei per Upload auf den Webspace legen, z. B. nach `public/` der Test-Subdomain.
3. Im Browser `https://<subdomain>/umgebung-pruefen.php?code=<Ihr Code>` aufrufen (auf der Kommandozeile: `php umgebung-pruefen.php --code=<Ihr Code>`). Für den Cookie-Test unten den Link „zweiter Aufruf“ öffnen.
4. Den Block „Ergebnis für die Planung“ kopieren.
5. Die Datei sofort wieder vom Server **LÖSCHEN**.

## Sicherheitshinweise und Grenzen

- **Schwärzen (Z6):** Der Server kann nicht lesen, also nicht selbst schwärzen. Er tauscht auf einen von zwei Geräten zweier Benutzer unterschriebenen Auftrag hin Pakete gegen geschwärzte Kopien aus und löscht Dokumente und Vollstände. Ob ein Gerät „Datenschutz“ darf, weiß er nur aus dem Rechteauszug eines Verwalter-Geräts (er muss ihm glauben). Die alten Bytes eines ersetzten Pakets nimmt er nicht wieder an. Sicherungen der Datenbank, die vorher gemacht wurden, enthalten die alten (verschlüsselten) Pakete weiter.
- Der Server sieht nur Chiffretext, Gerätekennungen, Größen und Zeiten. Wer den Server übernimmt, kann Pakete verwerfen, aber nicht lesen; die Geräte prüfen die Signaturen der Pakete selbst.
- Wiederholungsschutz: Zähler je Gerät (streng wachsend, in der Datenbank). Der Einmalwert ist Teil der Signatur, wird aber nicht gesondert gespeichert.
- Dokumentpfade bestehen nur aus 64 Hex-Zeichen, Vollstandpfade aus geprüften Datumsangaben; Anfragetext fließt nie in einen Pfad. Alle Datenbankzugriffe nutzen vorbereitete Anweisungen.
- Das Leserecht auf Dokumente erzwingt dieser Stand nicht (jedes angemeldete, nicht gesperrte Gerät darf lesen); der Plan sieht dafür später ein Recht und einen eigenen Schlüssel vor.
- **Besonderheiten des Webspace-Anbieters, noch zu prüfen:** `open_basedir` muss `storage/` und das temporäre Verzeichnis zulassen (Ablage von Dokumenten und der Zwischenspeicher für große Bodies); `upload_max_filesize`/`post_max_size` gelten für `php://input` bei PUT nicht, wohl aber Grenzen des Webservers (`LimitRequestBody`, Zeitlimit `max_execution_time`, FastCGI-Zeitlimit) — ein 64-MB-Vollstand kann daran scheitern; dann Vollstände in Teilen oder kleiner anlegen. `.htaccess`-Anweisungen, die das Paket nicht zulässt, führen zu einem 500 für die ganze Subdomain (dann die Zeile entfernen). Mehrere Subdomains im selben Paket teilen sich denselben Unix-Benutzer (siehe Anbieter): getrennte Pakete oder zumindest getrennte `open_basedir` und Speicherordner je Instanz.
- Sicherungen der Datenbank und von `storage/` macht der Betrieb (Sicherung des Anbieters oder Abzug am Verwaltungs-PC); die Vollstände der Geräte sind zusätzlich da.
- `tests/run.php` läuft auf SQLite und, mit `BV_TEST_DSN`, gegen MariaDB 10.11 (siehe oben); das SQL ist bewusst schlicht gehalten (eigener Zähler statt `MAX()+1`, keine Besonderheiten eines Anbieters), ein Probelauf gegen die Datenbank des gewählten Anbieters steht aus.
